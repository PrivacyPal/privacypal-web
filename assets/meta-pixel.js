/* Meta Pixel: PrivacyPal (ID 1308351507879059)
   Loaded from every page via <script src=".../assets/meta-pixel.js"> in <head>,
   right after assets/consent.js and assets/google-tag.js. Meta's fbevents.js
   is fetched only when the visitor's cookie level is All (advertising); see
   consent.js for the level that runs before a choice.

   fbq() always exists, so a page can call fbq('track', 'Lead') etc. at any
   time. Calls queue on this page and reach Meta only once advertising is
   allowed. Lowering the choice later revokes the pixel on the open page, and
   consent.js deletes _fbp and _fbc.

   Pages carry no <noscript> pixel image: a browser without JavaScript cannot
   be asked, so it sends nothing to Meta. */
(function(w, d){
  'use strict';
  var ID = '1308351507879059';
  var C = w.PPConsent;

  /* Meta's own queue stub, without the script fetch. */
  if (!w.fbq){
    var n = w.fbq = function(){ n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
    if (!w._fbq) w._fbq = n;
    n.push = n;
    n.loaded = true;
    n.version = '2.0';
    n.queue = [];
  }

  w.fbq('init', ID);
  w.fbq('track', 'PageView');

  if (!C){
    if (w.console) w.console.warn('meta-pixel.js: assets/consent.js must load first; the Meta Pixel stays off on this page.');
    return;
  }

  var loaded = false;
  function sync(){
    var ok = C.allows('advertising');
    if (loaded){ w.fbq('consent', ok ? 'grant' : 'revoke'); return; }
    if (!ok) return;
    loaded = true;
    var t = d.createElement('script');
    t.async = true;
    t.src = 'https://connect.facebook.net/en_US/fbevents.js';
    var first = d.getElementsByTagName('script')[0];
    if (first && first.parentNode) first.parentNode.insertBefore(t, first);
    else (d.head || d.documentElement).appendChild(t);
  }

  sync();
  C.onChange(sync);
})(window, document);
