/* PrivacyPal cookie consent: the one place a visitor's cookie choice lives.

   LOAD ORDER. Every page that measures anything loads this file first, in
   <head>, before the trackers it governs:

     <script src="assets/consent.js"></script>
     <!-- Google tag (gtag.js) -->
     <script src="assets/google-tag.js"></script>
     <!-- Meta Pixel Code -->
     <script src="assets/meta-pixel.js"></script>

   THREE CHOICES, THREE REAL EFFECTS.

     all      essential + analytics + advertising
     minimum  essential + analytics
     none     essential

     essential    pp_consent (this file) and the progress the AE Academy and
                  partner program keep on the device. Always on.
     analytics    Google Analytics 4 (_ga, _ga_<id>) and the partner referral
                  code (pp_ref, assets/referral.js).
     advertising  Meta Pixel (_fbp, _fbc) and Google ad storage (_gcl_*).

   BEFORE A CHOICE, the level depends on where the visitor is:
     United States and most countries   all. The card shows as a notice with
                                         All marked; closing it keeps All.
     EU, EEA and UK (OPT_IN_ZONES)       none. The law there requires a yes
                                         before analytics or ad cookies; the
                                         card asks, nothing is marked.
   GitHub Pages has no server-side location, so the device's time zone
   decides. google-tag.js, meta-pixel.js and referral.js ask PPConsent before
   they fetch or store anything, and listen for changes, so a choice made on
   the page applies at once, without a reload.

   Lowering a choice deletes what the dropped categories set (OWNED below),
   at the moment of the change and again on every page load, so a cookie
   written by a script that was already running cannot outlive the choice.

   STORAGE. localStorage pp_consent = { v, level, ts }. The banner returns
   after 12 months, or for everyone when VERSION changes: bump VERSION when a
   new vendor or category is added, and update cookies.html to match. When
   localStorage is blocked the choice holds for the current page only.

   GLOBAL PRIVACY CONTROL. GPC is an opt-out of advertising (a "sale" or
   "share" under California, Colorado and the other state laws that require
   honoring it). A browser that sends it starts at minimum (none in the
   opt-in zones) and sees no banner. A choice made by hand replaces it.

   UI. The banner and the settings card are the same small card, built and
   styled here so it reads the same on every page, whatever stylesheet the
   page carries (v3.css, family.css, the academy). Hooks for pages:
     data-pp-consent-open         opens the card (the footer "Cookie settings")
     data-pp-consent-set="<lvl>"  a button that sets a level (cookies.html);
                                  gets aria-pressed for the current level
     data-pp-consent-status       text describing the current choice
   A page with data-pp-consent-set controls of its own gets no floating
   banner. The card hides in print, so PDF renders never carry it.

   API, window.PPConsent:
     level()           'all' | 'minimum' | 'none' (the regional default until a choice)
     decided()         true once the visitor has chosen; GPC is not a choice
     optIn             true in the EU, EEA and UK time zones
     allows(category)  'essential' | 'analytics' | 'advertising'
     set(level)        save and apply a choice
     onChange(fn)      fn(level, previous) after a change, in this tab or another
     open(), close()   the settings card
     reset()           forget the choice (testing and support)
*/
(function(w, d){
  'use strict';
  if (w.PPConsent) return;

  var KEY = 'pp_consent';
  var VERSION = 1;
  var MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
  var BANNER_DELAY_MS = 700;

  var LEVELS = {
    all:     { essential: true, analytics: true,  advertising: true  },
    minimum: { essential: true, analytics: true,  advertising: false },
    none:    { essential: true, analytics: false, advertising: false }
  };
  var LABELS = { all: 'All', minimum: 'Minimum', none: 'None' };

  /* What each optional category writes, so it can be removed when the
     category is switched off. Names are listed in cookies.html. */
  var OWNED = {
    analytics:   { cookies: [/^_ga$/, /^_ga_/, /^_gid$/, /^_gat/], storage: ['pp_ref'] },
    advertising: { cookies: [/^_fbp$/, /^_fbc$/, /^_gcl_/], storage: [] }
  };

  function has(obj, key){ return Object.prototype.hasOwnProperty.call(obj, key); }

  /* Root prefix, derived from this script's own src, so links built here
     resolve from any directory depth (the same trick as v3.js). */
  var ROOT = (function(){
    var s = d.currentScript;
    var src = (s && s.getAttribute && s.getAttribute('src')) || '';
    var m = src.match(/^(.*?)assets\/consent\.js/);
    return m ? m[1] : '';
  })();

  var gpc = !!(w.navigator && w.navigator.globalPrivacyControl === true);

  /* ---------------- Where the visitor is ---------------- */

  /* The EU and EEA (ePrivacy Directive art. 5(3)) and the UK (PECR reg. 6)
     require consent before analytics or advertising cookies are set, and a
     choice marked in advance is not consent. These are their time zones,
     including outlying regions, the Crown Dependencies, Gibraltar and the
     legacy aliases. An unreadable time zone counts as outside them. */
  var OPT_IN_ZONES = (
    /* EU */
    'Europe/Amsterdam Europe/Athens Europe/Berlin Europe/Bratislava Europe/Brussels Europe/Bucharest ' +
    'Europe/Budapest Europe/Busingen Europe/Copenhagen Europe/Dublin Europe/Helsinki Europe/Lisbon ' +
    'Europe/Ljubljana Europe/Luxembourg Europe/Madrid Europe/Malta Europe/Mariehamn Europe/Nicosia ' +
    'Europe/Paris Europe/Prague Europe/Riga Europe/Rome Europe/Sofia Europe/Stockholm Europe/Tallinn ' +
    'Europe/Vienna Europe/Vilnius Europe/Warsaw Europe/Zagreb Asia/Nicosia Asia/Famagusta ' +
    'Atlantic/Azores Atlantic/Madeira Atlantic/Canary Africa/Ceuta America/Cayenne America/Guadeloupe ' +
    'America/Marigot America/Martinique Indian/Mayotte Indian/Reunion ' +
    /* EEA */
    'Atlantic/Reykjavik Europe/Oslo Arctic/Longyearbyen Europe/Vaduz ' +
    /* UK, Crown Dependencies, Gibraltar */
    'Europe/London Europe/Belfast Europe/Guernsey Europe/Isle_of_Man Europe/Jersey Europe/Gibraltar ' +
    /* legacy aliases */
    'GB GB-Eire Eire Iceland Poland Portugal'
  ).split(' ');

  var optIn = (function(){
    var tz = '';
    try { tz = String(w.Intl.DateTimeFormat().resolvedOptions().timeZone || ''); } catch (e) {}
    return OPT_IN_ZONES.indexOf(tz) >= 0;
  })();

  /* What runs before the visitor chooses. */
  function fallback(){
    if (optIn) return 'none';
    return gpc ? 'minimum' : 'all';
  }

  /* ---------------- Stored choice ---------------- */

  function read(){
    var raw;
    try { raw = w.localStorage.getItem(KEY); } catch (e) { return null; }
    if (!raw) return null;
    var s;
    try { s = JSON.parse(raw); } catch (e) { return null; }
    if (!s || typeof s !== 'object' || s.v !== VERSION) return null;
    if (typeof s.level !== 'string' || !has(LEVELS, s.level)) return null;
    var ts = Number(s.ts);
    var now = Date.now();
    if (!isFinite(ts) || now - ts > MAX_AGE_MS || ts - now > 24 * 60 * 60 * 1000) return null;
    return { level: s.level, ts: ts };
  }

  function write(choice){
    try {
      w.localStorage.setItem(KEY, JSON.stringify({ v: VERSION, level: choice.level, ts: choice.ts }));
    } catch (e) { /* storage blocked: the choice holds for this page */ }
  }

  var choice = read();

  function level(){ return choice ? choice.level : fallback(); }
  function decided(){ return !!choice; }
  function allows(category){
    var l = LEVELS[level()];
    return !!(l && has(l, category) && l[category] === true);
  }

  /* ---------------- Cleanup ---------------- */

  function cookieNames(){
    var raw;
    try { raw = String(d.cookie || ''); } catch (e) { return []; }
    var out = [];
    raw.split(';').forEach(function(part){
      var name = part.split('=')[0].replace(/^\s+|\s+$/g, '');
      if (name) out.push(name);
    });
    return out;
  }

  /* A cookie can only be removed with the domain it was set on. Google and
     Meta set theirs on the registrable domain (.privacypal.ai), so expire on
     the bare host and on every parent domain above it. */
  function expire(name){
    var host = String((w.location && w.location.hostname) || '');
    var attrs = [''];
    if (host && !/^[\d.]+$/.test(host) && host.indexOf(':') < 0){
      var parts = host.split('.');
      for (var i = 0; i < parts.length - 1; i++){
        var dom = parts.slice(i).join('.');
        attrs.push('; domain=' + dom, '; domain=.' + dom);
      }
    }
    attrs.forEach(function(a){
      try { d.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/' + a; } catch (e) {}
    });
  }

  function sweep(){
    Object.keys(OWNED).forEach(function(category){
      if (allows(category)) return;
      var own = OWNED[category];
      cookieNames().forEach(function(name){
        for (var i = 0; i < own.cookies.length; i++){
          if (own.cookies[i].test(name)){ expire(name); break; }
        }
      });
      own.storage.forEach(function(key){
        try { w.localStorage.removeItem(key); } catch (e) {}
      });
    });
  }

  /* ---------------- Change ---------------- */

  var listeners = [];

  function notify(previous){
    var now = level();
    listeners.slice().forEach(function(fn){
      try { fn(now, previous); } catch (e) { if (w.console) w.console.error(e); }
    });
  }

  /* Trackers hear about the change before their cookies go. Deleting first
     would let a running tag see its cookie vanish and start a new session,
     with a hit, before it learns consent is gone. */
  function settle(previous){
    var changed = level() !== previous;
    if (changed) notify(previous);
    sweep();
    if (changed){
      /* A script that was mid-write when consent dropped can leave a cookie
         behind; a second pass catches it. */
      setTimeout(sweep, 1500);
    }
    syncControls();
  }

  function set(next){
    if (typeof next !== 'string' || !has(LEVELS, next)) throw new Error('PPConsent: unknown level "' + next + '"');
    var previous = level();
    choice = { level: next, ts: Date.now() };
    write(choice);
    settle(previous);
  }

  function reset(){
    var previous = level();
    choice = null;
    try { w.localStorage.removeItem(KEY); } catch (e) {}
    settle(previous);
  }

  function onChange(fn){
    if (typeof fn === 'function') listeners.push(fn);
  }

  /* Another tab changed the choice: apply it here too. */
  if (w.addEventListener){
    w.addEventListener('storage', function(e){
      if (e && e.key !== null && e.key !== KEY) return;
      var previous = level();
      choice = read();
      settle(previous);
      if (choice) close();
    });
  }

  /* Enforce the current choice before any tracker runs. */
  sweep();

  /* ---------------- Card (banner and settings) ---------------- */

  var CSS =
    "@font-face{font-family:'PPC Grotesk';src:url('" + ROOT + "assets/fonts/OverusedGrotesk-VF.woff2') format('woff2');font-weight:300 900;font-display:swap}" +
    ".ppc{position:fixed;left:20px;bottom:20px;z-index:90;width:356px;max-width:calc(100vw - 24px);" +
      "font-family:'Overused Grotesk','PPC Grotesk',system-ui,-apple-system,'Segoe UI',sans-serif;color:#3a4763;" +
      "-webkit-font-smoothing:antialiased;text-align:left;" +
      "opacity:0;transform:translateY(12px);visibility:hidden;pointer-events:none;" +
      "transition:opacity .42s cubic-bezier(.2,.7,.2,1),transform .42s cubic-bezier(.2,.7,.2,1),visibility 0s linear .42s}" +
    ".ppc.is-open{opacity:1;transform:none;visibility:visible;pointer-events:auto;transition-delay:0s}" +
    ".ppc *,.ppc *::before,.ppc *::after{box-sizing:border-box}" +
    ".ppc p{margin:0;padding:0}" +
    ".ppc-card{position:relative;background:rgba(255,255,255,.95);-webkit-backdrop-filter:blur(18px) saturate(1.5);backdrop-filter:blur(18px) saturate(1.5);" +
      "border:1px solid rgba(1,32,78,.09);border-radius:16px;padding:15px 15px 12px;" +
      "box-shadow:0 22px 60px -26px rgba(1,32,78,.34),0 2px 8px rgba(1,32,78,.05)}" +
    ".ppc-eyebrow{display:flex;align-items:center;gap:8px;font-family:'IBM Plex Mono',ui-monospace,'SF Mono',Menlo,monospace;" +
      "font-size:10.5px;font-weight:500;letter-spacing:.1em;text-transform:uppercase;color:#68758e;line-height:1;margin-bottom:9px!important}" +
    ".ppc-dot{flex:none;width:6px;height:6px;border-radius:50%;background:#028391;box-shadow:0 0 0 3px rgba(2,131,145,.14)}" +
    ".ppc-text{font-size:13.5px;line-height:1.5;color:#3a4763;margin-bottom:12px!important;padding-right:14px!important}" +
    ".ppc-gpc{display:none;font-size:12px;line-height:1.45;color:#02707c;margin:-4px 0 11px!important}" +
    ".ppc.has-gpc .ppc-gpc{display:block}" +
    ".ppc-options{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}" +
    ".ppc-opt{all:unset;box-sizing:border-box;cursor:pointer;display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0;" +
      "padding:9px 10px 8px;border-radius:10px;background:#fff;border:1px solid #e8e6dc;" +
      "font-family:inherit;transition:border-color .15s,background-color .15s,box-shadow .15s}" +
    ".ppc-opt b{display:flex;align-items:center;gap:5px;font-size:13.5px;font-weight:600;line-height:1.2;color:#01204e}" +
    ".ppc-opt small{display:block;font-size:11px;font-weight:400;line-height:1.3;color:#68758e}" +
    ".ppc-opt:hover{border-color:#028391}" +
    ".ppc-opt:hover b{color:#02707c}" +
    ".ppc-opt:focus-visible{outline:2px solid #028391;outline-offset:2px}" +
    ".ppc-opt[aria-pressed='true']{border-color:#028391;background:rgba(2,131,145,.06);box-shadow:inset 0 0 0 1px #028391}" +
    ".ppc-check{display:none;flex:none;width:12px;height:12px;color:#028391}" +
    ".ppc-opt[aria-pressed='true'] .ppc-check{display:inline-block}" +
    ".ppc-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:11px!important;font-size:12px;line-height:1.3;color:#68758e}" +
    ".ppc-foot a{color:#68758e;text-decoration:underline;text-decoration-color:rgba(104,117,142,.45);text-underline-offset:3px}" +
    ".ppc-foot a:hover{color:#02707c;text-decoration-color:currentColor}" +
    ".ppc-saved{color:#02707c;opacity:0;transition:opacity .2s}" +
    ".ppc.is-saved .ppc-saved{opacity:1}" +
    ".ppc-close{all:unset;box-sizing:border-box;position:absolute;top:9px;right:9px;width:26px;height:26px;border-radius:8px;" +
      "display:none;align-items:center;justify-content:center;color:#68758e;cursor:pointer;transition:background-color .15s,color .15s}" +
    ".ppc-close svg{width:14px;height:14px}" +
    ".ppc-close:hover{background:#f6f5ef;color:#01204e}" +
    ".ppc-close:focus-visible{outline:2px solid #028391;outline-offset:1px}" +
    ".ppc[data-mode='settings'] .ppc-close,.ppc[data-mode='notice'] .ppc-close{display:flex}" +
    "@media (max-width:560px){.ppc{left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom));width:auto;max-width:none}" +
      ".ppc-text{font-size:13px}.ppc-opt{padding:8px 8px 7px}.ppc-opt b{font-size:13px}.ppc-opt small{font-size:10.5px}}" +
    "@media (prefers-reduced-motion:reduce){.ppc{transform:none;transition:opacity .2s,visibility 0s linear .2s}}" +
    "@media print{.ppc{display:none!important}}";

  var CHECK = '<svg class="ppc-check" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7"/></svg>';
  var CROSS = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>';

  var COPY = {
    ask: { eyebrow: 'Cookies · your call', text: 'You decide what this site measures. Your choice stays on this device and applies on every page.' },
    notice: { eyebrow: 'Cookies · your call', text: 'This site uses analytics and ad cookies, set to All. Pick a level to change it. Your choice stays on this device.' },
    settings: { eyebrow: 'Cookie settings', text: 'Change your choice any time. It applies right away, on every page.' }
  };

  function option(lvl, sub){
    return '<button type="button" class="ppc-opt" data-pp-consent-set="' + lvl + '" aria-pressed="false">' +
      '<b>' + LABELS[lvl] + CHECK + '</b><small>' + sub + '</small></button>';
  }

  var card = null;
  var hideTimer = null;

  function build(){
    if (card) return card;
    if (!d.body) return null;
    if (!d.getElementById('pp-consent-style')){
      var style = d.createElement('style');
      style.id = 'pp-consent-style';
      style.textContent = CSS;
      (d.head || d.documentElement).appendChild(style);
    }
    card = d.createElement('section');
    card.className = 'ppc';
    card.setAttribute('aria-label', 'Cookie choices');
    card.setAttribute('aria-hidden', 'true');
    card.innerHTML =
      '<div class="ppc-card">' +
        '<button type="button" class="ppc-close" data-ppc-close aria-label="Close cookie settings">' + CROSS + '</button>' +
        '<p class="ppc-eyebrow"><span class="ppc-dot" aria-hidden="true"></span><span data-ppc-eyebrow></span></p>' +
        '<p class="ppc-text" data-ppc-text></p>' +
        '<p class="ppc-gpc">' + gpcText() + '</p>' +
        '<div class="ppc-options" role="group" aria-label="Cookie level">' +
          option('all', 'Analytics + ads') +
          option('minimum', 'Analytics only') +
          option('none', 'Essentials only') +
        '</div>' +
        '<p class="ppc-foot"><a href="' + ROOT + 'cookies.html">Cookie policy</a><span class="ppc-saved" aria-live="polite"></span></p>' +
      '</div>';
    d.body.appendChild(card);
    syncControls();
    return card;
  }

  /* settings once chosen; before that, a question in the opt-in zones and a
     notice of what is running everywhere else. */
  function mode(){ return decided() ? 'settings' : (optIn ? 'ask' : 'notice'); }

  function show(m){
    if (!build()) return;
    clearTimeout(hideTimer);
    var copy = COPY[m] || COPY.ask;
    card.setAttribute('data-mode', m);
    card.querySelector('[data-ppc-eyebrow]').textContent = copy.eyebrow;
    card.querySelector('[data-ppc-text]').textContent = copy.text;
    card.querySelector('[data-ppc-close]').setAttribute('aria-label',
      m === 'notice' ? 'Keep ' + LABELS[level()] + ' and close' : 'Close cookie settings');
    card.classList.toggle('has-gpc', gpc && !decided());
    card.classList.remove('is-saved');
    card.setAttribute('aria-hidden', 'false');
    /* next frame, so the entrance transition runs */
    (w.requestAnimationFrame || setTimeout)(function(){ card.classList.add('is-open'); });
  }

  function open(){
    show(mode());
    var target = card && (card.querySelector('.ppc-opt[aria-pressed="true"]') || card.querySelector('.ppc-opt'));
    if (target && target.focus) setTimeout(function(){ try { target.focus({ preventScroll: true }); } catch (e) { target.focus(); } }, 60);
  }

  function close(){
    clearTimeout(hideTimer);
    if (!card) return;
    var focused = d.activeElement && card.contains(d.activeElement);
    card.classList.remove('is-open');
    card.setAttribute('aria-hidden', 'true');
    if (focused && d.activeElement && d.activeElement.blur) d.activeElement.blur();
  }

  /* Closing the notice keeps what is running and saves it, so the banner
     stops returning. With GPC the level came from the browser: nothing is
     saved. */
  function dismiss(){
    if (card && card.getAttribute('data-mode') === 'notice' && !decided() && !gpc) set(level());
    close();
  }

  function dateText(ts){
    try { return new Date(ts).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }); }
    catch (e) { return new Date(ts).toDateString(); }
  }

  function gpcText(){
    return 'Your browser sends Global Privacy Control, so ' +
      (optIn ? 'this site runs at None until you choose.' : 'advertising is off: this site runs at Minimum until you choose.');
  }

  function statusText(){
    if (choice) return 'Your choice: ' + LABELS[choice.level] + ', saved on this device on ' + dateText(choice.ts) + '.';
    if (gpc) return gpcText();
    return optIn ? 'No choice saved yet, so this site runs with essentials only.' : 'No choice saved yet, so this site runs at All.';
  }

  /* Every set-button on the page (the card's and any page's own) shows the
     level that is running; every status slot describes it. In the opt-in
     zones nothing is marked until the visitor chooses. */
  function syncControls(){
    if (!d.querySelectorAll) return;
    var current = (decided() || !optIn) ? level() : '';
    Array.prototype.forEach.call(d.querySelectorAll('[data-pp-consent-set]'), function(btn){
      btn.setAttribute('aria-pressed', btn.getAttribute('data-pp-consent-set') === current ? 'true' : 'false');
    });
    Array.prototype.forEach.call(d.querySelectorAll('[data-pp-consent-status]'), function(el){
      el.textContent = statusText();
    });
  }

  function chosen(btn){
    var next = btn.getAttribute('data-pp-consent-set');
    if (!has(LEVELS, next)) return;
    set(next);
    if (card && card.contains(btn)){
      var saved = card.querySelector('.ppc-saved');
      if (saved) saved.textContent = 'Saved: ' + LABELS[next];
      card.classList.add('is-saved');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(close, 1100);
    }
  }

  /* Clicks on the cookie controls are handled at the very start of the
     event's path (window, capture phase, registered before any tag loads) and
     go no further. No other script on the page learns what was chosen: Meta's
     automatic button-click events, in particular, would otherwise report a
     click on "None" while consent was still All. */
  if (w.addEventListener){
    w.addEventListener('click', function(e){
      var t = e.target;
      if (!t || !t.closest) return;
      var setter = t.closest('[data-pp-consent-set]');
      var closer = t.closest('[data-ppc-close]');
      var opener = t.closest('[data-pp-consent-open]');
      var inCard = card && card.contains(t);
      if (!setter && !closer && !opener && !inCard) return;
      if (e.stopImmediatePropagation) e.stopImmediatePropagation(); else e.stopPropagation();
      if (setter){ e.preventDefault(); chosen(setter); return; }
      if (closer){ dismiss(); return; }
      if (opener){
        /* A modified click opens the policy page in a new tab, as a link. */
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (e.button && e.button !== 0)) return;
        e.preventDefault();
        open();
      }
    }, true);
  }
  if (d.addEventListener){
    d.addEventListener('keydown', function(e){
      if ((e.key === 'Escape' || e.key === 'Esc') && card && card.classList.contains('is-open') && card.getAttribute('data-mode') !== 'ask') dismiss();
    });
  }

  function boot(){
    syncControls();
    var ownControls = d.querySelector && d.querySelector('[data-pp-consent-set]');
    if (!decided() && !gpc && !ownControls){
      setTimeout(function(){ if (!decided()) show(mode()); }, BANNER_DELAY_MS);
    }
  }

  if (d.readyState === 'loading' && d.addEventListener) d.addEventListener('DOMContentLoaded', boot);
  else boot();

  w.PPConsent = {
    level: level,
    decided: decided,
    allows: allows,
    set: set,
    onChange: onChange,
    open: open,
    close: close,
    reset: reset,
    gpc: gpc,
    optIn: optIn,
    KEY: KEY,
    VERSION: VERSION,
    LEVELS: Object.keys(LEVELS)
  };
})(window, document);
