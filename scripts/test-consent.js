/**
 * assets/consent.js with the trackers it governs (assets/google-tag.js and
 * assets/meta-pixel.js), exercised together against a stub window.
 *
 *   node --test scripts/test-consent.js
 *   npm test
 *
 * Same approach as test-referral.js: the files we ship are evaluated as they
 * are, in a vm with a hand-built window, document, localStorage and cookie jar,
 * in the order a page loads them. No build step, no dependency.
 *
 * The cookie jar behaves like a browser on the one point that matters here:
 * a cookie is only deleted by an expiring write with the domain it was set
 * on. Google and Meta set theirs on .privacypal.ai, not on the host.
 *
 * What matters, in order:
 *   first visit   US and most countries: All, both trackers on the first hit;
 *                 EU, EEA and UK time zones: nothing from Google or Meta until
 *                 a choice, gtag/fbq still work
 *   choices       All fetches both, Minimum fetches Google only, None nothing
 *   persistence   the choice is stored, expires after 12 months, versioned
 *   lowering      trackers stop on the page and their cookies are deleted
 *   GPC           advertising off (Minimum; None in the EU), no banner; a
 *                 hand-made choice wins
 *   other tabs    a choice made in another tab applies here
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'assets', f), 'utf8');
const CONSENT = read('consent.js');
const GOOGLE = read('google-tag.js');
const META = read('meta-pixel.js');

const GA_ID = 'G-0QN2Z18HP0';
const GTAG_URL = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
const FB_URL = 'https://connect.facebook.net/en_US/fbevents.js';
const KEY = 'pp_consent';
const DAY = 24 * 60 * 60 * 1000;

function fakeStorage(seed = {}, { throwOnAccess = false } = {}) {
  const map = new Map(Object.entries(seed));
  const guard = () => {
    if (throwOnAccess) throw new Error('storage blocked');
  };
  return {
    getItem(k) { guard(); return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { guard(); map.set(k, String(v)); },
    removeItem(k) { guard(); map.delete(k); },
    _map: map
  };
}

function saved(level, ts = Date.now(), v = 1) {
  return { [KEY]: JSON.stringify({ v, level, ts }) };
}

/**
 * A cookie jar keyed by name and domain. `seed` is [name, domain] pairs, where
 * domain is '' for a host-only cookie or '.privacypal.ai' for a domain cookie.
 */
function cookieJar(host, seed = []) {
  const jar = new Map(seed.map(([name, domain]) => [name + '|' + (domain || host), 'x']));
  return {
    get cookie() {
      return Array.from(jar.keys()).map((k) => k.split('|')[0] + '=x').join('; ');
    },
    set cookie(str) {
      const parts = str.split(';').map((s) => s.trim());
      const [name, value] = parts[0].split('=');
      const attrs = Object.fromEntries(parts.slice(1).map((p) => {
        const i = p.indexOf('=');
        return i < 0 ? [p.toLowerCase(), true] : [p.slice(0, i).toLowerCase(), p.slice(i + 1)];
      }));
      const domain = attrs.domain ? '.' + String(attrs.domain).replace(/^\./, '') : host;
      const dying = attrs['max-age'] === '0' || (attrs.expires && new Date(attrs.expires) < new Date());
      // A browser refuses a domain the page is not on.
      if (attrs.domain && !('.' + host).endsWith(domain)) return;
      if (dying) jar.delete(name + '|' + domain);
      else jar.set(name + '|' + domain, value);
    },
    names() {
      return Array.from(jar.keys()).map((k) => k.split('|')[0]).sort();
    }
  };
}

/**
 * Load the page head the way every tracked page does: consent.js, then
 * google-tag.js, then meta-pixel.js. Options vary what the browser brings.
 */
function page({
  storage = fakeStorage(),
  cookies = [],
  host = 'www.privacypal.ai',
  gpc = false,
  tz = 'America/New_York', // null: the browser cannot report one
  withConsent = true
} = {}) {
  const fetched = [];
  const timers = [];
  const winListeners = {};
  const jar = cookieJar(host, cookies);
  const warnings = [];

  const scriptTag = { parentNode: { insertBefore: (el) => fetched.push(el.src) } };
  const document = {
    readyState: 'loading', // the card never builds in these tests
    currentScript: { getAttribute: () => 'assets/consent.js' },
    head: { appendChild: (el) => fetched.push(el.src) },
    documentElement: { appendChild: (el) => fetched.push(el.src) },
    createElement: () => ({}),
    getElementsByTagName: () => [scriptTag],
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    get cookie() { return jar.cookie; },
    set cookie(v) { jar.cookie = v; }
  };
  const window = {
    document,
    localStorage: storage,
    location: { hostname: host },
    navigator: gpc ? { globalPrivacyControl: true } : {},
    Intl: {
      DateTimeFormat: () => ({
        resolvedOptions() {
          if (tz === null) throw new Error('no time zone');
          return { timeZone: tz };
        }
      })
    },
    console: { warn: (m) => warnings.push(m), error() {} },
    addEventListener(type, fn) { (winListeners[type] = winListeners[type] || []).push(fn); }
  };
  const sandbox = {
    window, document, JSON, Date, Number, isFinite, Object, Array, Error,
    setTimeout: (fn) => timers.push(fn),
    clearTimeout() {}
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  if (withConsent) vm.runInContext(CONSENT, sandbox);
  vm.runInContext(GOOGLE, sandbox);
  vm.runInContext(META, sandbox);

  return {
    w: window,
    consent: window.PPConsent,
    fetched,
    jar,
    storage,
    warnings,
    /** Run the delayed second sweep. */
    flush() { timers.splice(0).forEach((fn) => fn()); },
    /** Another tab wrote pp_consent. */
    otherTab(value) {
      storage._map.set(KEY, value);
      (winListeners.storage || []).forEach((fn) => fn({ key: KEY }));
    },
    /** gtag commands as plain arrays (JSON round trip: vm objects carry the
        sandbox's prototypes, which strict deepEqual would reject). */
    gtagCalls() { return plain(window.dataLayer.map((args) => Array.from(args))); },
    /** fbq commands as plain arrays. */
    fbqCalls() { return plain(window.fbq.queue.map((args) => Array.from(args))); }
  };
}

function plain(v) { return JSON.parse(JSON.stringify(v)); }

/* What gtag.js reads first. Before it loads, a grant rewrites these queued
   commands in place, so the first hit already carries it. */
const queuedDefault = (p) => p.gtagCalls().find((c) => c[0] === 'consent' && c[1] === 'default')[2];
const queuedFeatures = (p) => p.gtagCalls().find((c) => c[0] === 'set')[1];

/** A visitor in the EU, EEA or UK: nothing runs until they choose. */
const EU = { tz: 'Europe/Paris' };

const TRACKERS = [
  ['_ga', '.privacypal.ai'],
  ['_ga_0QN2Z18HP0', '.privacypal.ai'],
  ['_fbp', '.privacypal.ai'],
  ['_fbc', '.privacypal.ai'],
  ['_gcl_au', '.privacypal.ai'],
  ['unrelated', '']
];

/* ------------------------------------------------------------------ *
 * First visit
 * ------------------------------------------------------------------ */

test('first visit in the US: All, both trackers fetched, every signal granted from the first hit', () => {
  const p = page();
  assert.equal(p.consent.decided(), false);
  assert.equal(p.consent.optIn, false);
  assert.equal(p.consent.level(), 'all');
  assert.deepEqual(p.fetched.sort(), [FB_URL, GTAG_URL].sort());
  assert.equal(p.w['ga-disable-' + GA_ID], false);
  assert.deepEqual(queuedDefault(p), {
    analytics_storage: 'granted', ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted'
  });
  assert.deepEqual(queuedFeatures(p), { allow_google_signals: true, allow_ad_personalization_signals: true });
});

test('the EU, EEA and UK time zones ask first; everywhere else, or an unknown zone, starts at All', () => {
  for (const tz of ['Europe/Paris', 'Europe/Berlin', 'Europe/Dublin', 'Europe/London', 'Atlantic/Reykjavik',
    'Europe/Oslo', 'Atlantic/Canary', 'Indian/Reunion', 'Asia/Nicosia', 'Europe/Jersey']) {
    const p = page({ tz });
    assert.equal(p.consent.optIn, true, tz);
    assert.equal(p.consent.level(), 'none', tz);
  }
  for (const tz of ['America/New_York', 'America/Los_Angeles', 'America/Chicago', 'Pacific/Honolulu',
    'America/Toronto', 'America/Sao_Paulo', 'Asia/Tokyo', 'Australia/Sydney', 'Europe/Zurich', 'Europe/Istanbul', '', null]) {
    const p = page({ tz });
    assert.equal(p.consent.optIn, false, String(tz));
    assert.equal(p.consent.level(), 'all', String(tz));
  }
});

test('in the US, None on the first page stops both trackers and deletes their cookies', () => {
  const p = page({ cookies: TRACKERS });
  p.consent.set('none');
  assert.deepEqual(p.jar.names(), ['unrelated']);
  assert.equal(p.w['ga-disable-' + GA_ID], true);
  assert.deepEqual(p.fbqCalls().pop(), ['consent', 'revoke']);
});

test('first visit in the EU: no choice, essentials only, nothing fetched from Google or Meta', () => {
  const p = page(EU);
  assert.equal(p.consent.decided(), false);
  assert.equal(p.consent.level(), 'none');
  assert.equal(p.consent.allows('essential'), true);
  assert.equal(p.consent.allows('analytics'), false);
  assert.equal(p.consent.allows('advertising'), false);
  assert.deepEqual(p.fetched, []);
  assert.equal(p.w['ga-disable-' + GA_ID], true);
});

test('first visit in the EU: gtag() and fbq() exist, so page code never throws', () => {
  const p = page(EU);
  p.w.gtag('event', 'select_content', { item_id: 'x' });
  p.w.fbq('track', 'ViewContent', {});
  assert.deepEqual(p.fetched, []);
});

test('in the EU, consent mode defaults are denied before the config command', () => {
  const calls = page(EU).gtagCalls();
  const i = calls.findIndex((c) => c[0] === 'consent' && c[1] === 'default');
  const j = calls.findIndex((c) => c[0] === 'config');
  assert.ok(i >= 0 && j > i);
  assert.deepEqual(calls[i][2], {
    analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'
  });
});

/* ------------------------------------------------------------------ *
 * The three choices
 * ------------------------------------------------------------------ */

test('All fetches Google Analytics and the Meta Pixel, and grants every signal', () => {
  const p = page(EU);
  p.consent.set('all');
  assert.deepEqual(p.fetched.sort(), [FB_URL, GTAG_URL].sort());
  assert.equal(p.w['ga-disable-' + GA_ID], false);
  assert.deepEqual(queuedDefault(p), {
    analytics_storage: 'granted', ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted'
  });
  assert.deepEqual(queuedFeatures(p), { allow_google_signals: true, allow_ad_personalization_signals: true });
});

test('Minimum fetches Google Analytics only, with ad signals denied', () => {
  const p = page(EU);
  p.consent.set('minimum');
  assert.deepEqual(p.fetched, [GTAG_URL]);
  assert.deepEqual(queuedDefault(p), {
    analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'
  });
  assert.deepEqual(queuedFeatures(p), { allow_google_signals: false, allow_ad_personalization_signals: false });
});

test('after gtag.js has loaded, a change goes out as a consent update', () => {
  const p = page({ storage: fakeStorage(saved('minimum')) });
  p.consent.set('all');
  const update = p.gtagCalls().filter((c) => c[0] === 'consent' && c[1] === 'update').pop();
  assert.equal(update[2].ad_storage, 'granted');
  assert.equal(p.fetched.filter((u) => u === GTAG_URL).length, 1, 'fetched once');
});

test('None fetches nothing', () => {
  const p = page(EU);
  p.consent.set('none');
  assert.equal(p.consent.decided(), true);
  assert.deepEqual(p.fetched, []);
});

test('an unknown level is refused', () => {
  const p = page();
  assert.throws(() => p.consent.set('some'), /unknown level/);
  assert.throws(() => p.consent.set('__proto__'), /unknown level/);
  assert.equal(p.consent.decided(), false);
});

/* ------------------------------------------------------------------ *
 * Persistence
 * ------------------------------------------------------------------ */

test('a choice is stored as { v, level, ts }', () => {
  const p = page();
  p.consent.set('minimum');
  const stored = JSON.parse(p.storage._map.get(KEY));
  assert.equal(stored.v, 1);
  assert.equal(stored.level, 'minimum');
  assert.ok(Math.abs(stored.ts - Date.now()) < 5000);
});

test('a returning visitor at All gets both trackers on load, with no banner needed', () => {
  const p = page({ storage: fakeStorage(saved('all')) });
  assert.equal(p.consent.decided(), true);
  assert.deepEqual(p.fetched.sort(), [FB_URL, GTAG_URL].sort());
  const defaults = p.gtagCalls().find((c) => c[0] === 'consent' && c[1] === 'default');
  assert.equal(defaults[2].analytics_storage, 'granted');
});

test('a choice older than 12 months is asked again', () => {
  const p = page({ ...EU, storage: fakeStorage(saved('all', Date.now() - 366 * DAY)) });
  assert.equal(p.consent.decided(), false);
  assert.deepEqual(p.fetched, []);
  assert.equal(page({ storage: fakeStorage(saved('all', Date.now() - 364 * DAY)) }).consent.decided(), true);
});

test('another version, a future date or a corrupt record is no choice', () => {
  for (const seed of [
    saved('all', Date.now(), 2),
    saved('all', Date.now() + 30 * DAY),
    saved('everything'),
    { [KEY]: 'not json' },
    { [KEY]: '"all"' },
    { [KEY]: JSON.stringify({ v: 1, level: 'all' }) }
  ]) {
    const p = page({ ...EU, storage: fakeStorage(seed) });
    assert.equal(p.consent.decided(), false, JSON.stringify(seed));
    assert.deepEqual(p.fetched, []);
  }
});

test('blocked storage: the choice still applies to the page and nothing throws', () => {
  const p = page({ ...EU, storage: fakeStorage({}, { throwOnAccess: true }) });
  p.consent.set('minimum');
  assert.equal(p.consent.level(), 'minimum');
  assert.deepEqual(p.fetched, [GTAG_URL]);
});

/* ------------------------------------------------------------------ *
 * Lowering a choice
 * ------------------------------------------------------------------ */

test('All to None on the page: trackers stop and their cookies are deleted', () => {
  const storage = fakeStorage({ ...saved('all'), pp_ref: JSON.stringify({ code: 'X', ts: Date.now() }) });
  const p = page({ storage, cookies: TRACKERS });
  p.consent.set('none');
  assert.deepEqual(p.jar.names(), ['unrelated']);
  assert.equal(p.storage._map.has('pp_ref'), false);
  assert.equal(p.w['ga-disable-' + GA_ID], true);
  assert.deepEqual(p.fbqCalls().pop(), ['consent', 'revoke']);
  const update = p.gtagCalls().filter((c) => c[0] === 'consent' && c[1] === 'update').pop();
  assert.equal(update[2].analytics_storage, 'denied');
});

test('All to Minimum: advertising cookies go, analytics cookies and the referral code stay', () => {
  const storage = fakeStorage({ ...saved('all'), pp_ref: JSON.stringify({ code: 'X', ts: Date.now() }) });
  const p = page({ storage, cookies: TRACKERS });
  p.consent.set('minimum');
  assert.deepEqual(p.jar.names(), ['_ga', '_ga_0QN2Z18HP0', 'unrelated']);
  assert.equal(p.storage._map.has('pp_ref'), true);
  assert.equal(p.w['ga-disable-' + GA_ID], false);
  assert.deepEqual(p.fbqCalls().pop(), ['consent', 'revoke']);
});

test('lowering to None disables GA before the consent update is queued', () => {
  const p = page({ storage: fakeStorage(saved('all')) });
  const disabledAtPush = [];
  const push = p.w.dataLayer.push.bind(p.w.dataLayer);
  p.w.dataLayer.push = (args) => { disabledAtPush.push([args[0], args[1], p.w['ga-disable-' + GA_ID]]); return push(args); };
  p.consent.set('none');
  assert.deepEqual(plain(disabledAtPush), [['consent', 'update', true]]);
});

test('trackers hear about a change while their cookies still exist, then the cookies go', () => {
  const p = page({ storage: fakeStorage(saved('all')), cookies: TRACKERS });
  let seen = null;
  p.consent.onChange(() => { seen = p.jar.names(); });
  p.consent.set('none');
  assert.ok(seen.includes('_ga'), 'listener ran before the sweep');
  assert.deepEqual(p.jar.names(), ['unrelated']);
});

test('raising the choice again re-grants the pixel already on the page', () => {
  const p = page({ storage: fakeStorage(saved('all')) });
  p.consent.set('none');
  p.consent.set('all');
  assert.deepEqual(p.fbqCalls().slice(-2), [['consent', 'revoke'], ['consent', 'grant']]);
  assert.equal(p.fetched.filter((u) => u === FB_URL).length, 1, 'fetched once');
});

test('every page load sweeps what the current choice does not allow', () => {
  const p = page({ storage: fakeStorage(saved('none')), cookies: TRACKERS });
  assert.deepEqual(p.jar.names(), ['unrelated']);
});

test('host-only and parent-domain copies are both deleted', () => {
  const p = page({
    host: 'privacypal.ai',
    storage: fakeStorage(saved('none')),
    cookies: [['_ga', ''], ['_ga', '.privacypal.ai'], ['_fbp', '']]
  });
  assert.deepEqual(p.jar.names(), []);
});

test('a tracker cookie written after the change is caught by the second sweep', () => {
  const p = page({ storage: fakeStorage(saved('all')) });
  p.consent.set('none');
  p.jar.cookie = '_ga=late; path=/; domain=privacypal.ai';
  assert.deepEqual(p.jar.names(), ['_ga']);
  p.flush();
  assert.deepEqual(p.jar.names(), []);
});

/* ------------------------------------------------------------------ *
 * Change notifications
 * ------------------------------------------------------------------ */

test('onChange gets (level, previous), only when the level changes', () => {
  const p = page(EU);
  const seen = [];
  p.consent.onChange((now, before) => seen.push([now, before]));
  p.consent.set('none'); // undecided already runs at none
  p.consent.set('all');
  p.consent.set('all');
  p.consent.set('minimum');
  assert.deepEqual(seen, [['all', 'none'], ['minimum', 'all']]);
});

test('a choice made in another tab applies here', () => {
  const p = page(EU);
  p.otherTab(JSON.stringify({ v: 1, level: 'all', ts: Date.now() }));
  assert.equal(p.consent.level(), 'all');
  assert.deepEqual(p.fetched.sort(), [FB_URL, GTAG_URL].sort());
});

test('reset() forgets the choice and returns to the regional default', () => {
  const p = page({ ...EU, storage: fakeStorage(saved('all')), cookies: TRACKERS });
  p.consent.reset();
  assert.equal(p.consent.decided(), false);
  assert.equal(p.storage._map.has(KEY), false);
  assert.deepEqual(p.jar.names(), ['unrelated']);
  const us = page({ storage: fakeStorage(saved('none')) });
  us.consent.reset();
  assert.equal(us.consent.level(), 'all');
  assert.deepEqual(us.fetched.sort(), [FB_URL, GTAG_URL].sort());
});

/* ------------------------------------------------------------------ *
 * Global Privacy Control
 * ------------------------------------------------------------------ */

test('GPC in the US switches advertising off: Minimum, Google Analytics only, ad signals denied', () => {
  const p = page({ gpc: true, cookies: TRACKERS });
  assert.equal(p.consent.gpc, true);
  assert.equal(p.consent.level(), 'minimum');
  assert.equal(p.consent.decided(), false);
  assert.deepEqual(p.fetched, [GTAG_URL]);
  assert.equal(queuedDefault(p).ad_storage, 'denied');
  assert.deepEqual(p.jar.names(), ['_ga', '_ga_0QN2Z18HP0', 'unrelated']);
});

test('GPC in the EU starts at None and fetches nothing', () => {
  const p = page({ ...EU, gpc: true });
  assert.equal(p.consent.level(), 'none');
  assert.deepEqual(p.fetched, []);
});

test('with GPC, a choice made by hand takes its place', () => {
  const eu = page({ ...EU, gpc: true });
  eu.consent.set('minimum');
  assert.deepEqual(eu.fetched, [GTAG_URL]);
  const us = page({ gpc: true });
  us.consent.set('all');
  assert.deepEqual(us.fetched.sort(), [FB_URL, GTAG_URL].sort());
});

/* ------------------------------------------------------------------ *
 * A page that forgot assets/consent.js
 * ------------------------------------------------------------------ */

test('without consent.js the trackers stay off and say why', () => {
  const p = page({ withConsent: false, storage: fakeStorage(saved('all')) });
  assert.deepEqual(p.fetched, []);
  assert.equal(p.w['ga-disable-' + GA_ID], true);
  assert.equal(typeof p.w.gtag, 'function');
  assert.equal(typeof p.w.fbq, 'function');
  assert.equal(p.warnings.length, 2);
});
