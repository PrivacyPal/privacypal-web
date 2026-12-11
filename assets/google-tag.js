/* Google Analytics 4 · PrivacyPal (ID G-0QN2Z18HP0)
   Loaded from every page via <script src=".../assets/google-tag.js"> in <head>,
   right after assets/consent.js. Google's gtag.js is fetched only when the
   visitor's cookie level includes analytics (All or Minimum); see consent.js
   for the level that runs before a choice.

   gtag() always exists, so a page can call gtag('event', 'generate_lead') etc.
   at any time. Without consent those calls stay in this page's dataLayer and
   go nowhere.

   Google Consent Mode carries the choice into the tag: analytics storage
   follows analytics; ad storage, ad user data, ad personalization and Google
   signals are granted only at All.

   A choice made on the open page applies at once:
   - Granting before gtag.js has loaded rewrites the queued defaults in place
     (gtag.js has not read them yet), so the first hit already carries the
     visitor's consent, then fetches gtag.js.
   - Granting after it loaded sends a consent update.
   - Lowering below Minimum sets ga-disable first, so not one more hit goes
     out, then sends the update; consent.js then deletes the cookies.
   Google signals keep the value they had when the tag loaded until the next
   page; at Minimum ad storage is denied either way. */
(function(w, d){
  'use strict';
  var ID = 'G-0QN2Z18HP0';
  var DISABLE = 'ga-disable-' + ID;
  var C = w.PPConsent;

  w.dataLayer = w.dataLayer || [];
  if (typeof w.gtag !== 'function') w.gtag = function(){ w.dataLayer.push(arguments); };
  var gtag = w.gtag;

  function on(category){ return !!(C && C.allows(category)); }
  function signals(){
    var ads = on('advertising') ? 'granted' : 'denied';
    return {
      analytics_storage: on('analytics') ? 'granted' : 'denied',
      ad_storage: ads,
      ad_user_data: ads,
      ad_personalization: ads
    };
  }
  function adFeatures(){
    return { allow_google_signals: on('advertising'), allow_ad_personalization_signals: on('advertising') };
  }
  function refresh(target, next){
    for (var k in next) if (Object.prototype.hasOwnProperty.call(next, k)) target[k] = next[k];
  }

  /* Held by reference: until gtag.js loads, these objects are what it will read. */
  var defaults = signals();
  var features = adFeatures();
  gtag('consent', 'default', defaults);
  gtag('set', features);
  gtag('js', new Date());
  gtag('config', ID);

  if (!C && w.console) w.console.warn('google-tag.js: assets/consent.js must load first; Google Analytics stays off on this page.');

  var loaded = false;
  function load(){
    refresh(defaults, signals());
    refresh(features, adFeatures());
    loaded = true;
    var s = d.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
    (d.head || d.documentElement).appendChild(s);
  }

  w[DISABLE] = !on('analytics');
  if (on('analytics')) load();

  if (C) C.onChange(function(){
    var ok = on('analytics');
    if (!ok) w[DISABLE] = true;
    if (loaded) gtag('consent', 'update', signals());
    if (ok){
      w[DISABLE] = false;
      if (!loaded) load();
    }
  });
})(window, document);
