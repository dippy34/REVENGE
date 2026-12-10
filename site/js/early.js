/* early.js: loaded blocking in <head> so it runs before first paint.
   Marks JS as available, decides whether the boot screen plays (so the
   menu never flashes underneath it), whether this page was reached
   through one of our own transitions (so the power-on curtain is there
   from the very first frame), and which effects tier the page starts on
   (html[data-fx], so a weak device never paints the heavy version first).
   Keep this file tiny.

   On curiovale.com the first page a tab opens goes to the cover first
   (cover/: a picture for ten seconds, then back here; js/cover.js). Once
   per tab (sessionStorage), never inside a frame (the about:blank tab's
   frame comes from a tab that had it), and never when storage is blocked,
   which could not remember it and would loop. This page hides itself
   until the cover takes over, and hit.js does not count it. */
/* Page console (js/debug.js), off unless switched on at diag/ or with
   ?debug in the address (?nodebug switches it off). The hooks go in here,
   before any other script runs, so no failed file, request or error is
   missed; debug.js only draws the log. */
(function () {
  'use strict';
  var on = false;
  try {
    if (/[?&]nodebug(?:[=&#]|$)/.test(location.search)) localStorage.removeItem('dbg');
    else if (/[?&]debug(?:[=&#]|$)/.test(location.search)) localStorage.setItem('dbg', '1');
    on = localStorage.getItem('dbg') === '1';
  } catch (e) { on = /[?&]debug(?:[=&#]|$)/.test(location.search); }
  if (!on) return;

  var log = window.__dbg = [];
  var t0 = Date.now();
  function add(kind, text) {
    var e = { t: Date.now() - t0, kind: kind, text: text };
    log.push(e);
    if (window.__dbgShow) window.__dbgShow(e);
  }
  window.__dbgAdd = add;
  function errText(e) { return e ? (e.name || 'Error') + ': ' + (e.message || e) : 'unknown error'; }
  function abs(u) { try { return new URL(u, location.href).href; } catch (e) { return String(u); } }

  // where this page really is: a security-policy 'self' only matches this origin
  var where = 'page ' + location.href + ' | origin ' + location.origin + ' | base ' + document.baseURI;
  if (window.top !== window) {
    var top = '(other site, hidden)';
    try { top = window.top.location.href; } catch (e) { /* cross-origin */ }
    where += ' | inside a frame, top page: ' + top;
  }
  if (window.opener) where += ' | opened by another tab';
  add('info', where);

  // a file the page asked for that did not load (script, style, image...)
  window.addEventListener('error', function (ev) {
    var t = ev.target;
    if (t && t !== window && t.tagName) {
      add('fail', 'file did not load: <' + t.tagName.toLowerCase() + '> ' + (t.currentSrc || t.src || t.href || '(no address)'));
    } else {
      add('error', 'script error: ' + (ev.message || 'unknown') + (ev.filename ? ' at ' + ev.filename + ':' + ev.lineno + ':' + ev.colno : ''));
    }
  }, true);
  window.addEventListener('unhandledrejection', function (ev) { add('error', 'unhandled promise failure: ' + errText(ev.reason)); });
  document.addEventListener('securitypolicyviolation', function (ev) {
    add('fail', 'blocked by the page security policy (' + (ev.effectiveDirective || ev.violatedDirective) + ', ' + (ev.disposition || 'enforce') + '): ' + (ev.blockedURI || 'inline') +
      ' | page ' + ev.documentURI + (ev.sourceFile ? ' | from ' + ev.sourceFile + ':' + ev.lineNumber : '') +
      (ev.statusCode != null ? ' | page status ' + ev.statusCode : '') + ' | policy: ' + String(ev.originalPolicy || '').replace(/.*?(connect-src[^;]*).*/, '$1'));
  });

  // every fetch: failures and non-OK answers are logged with the exact URL
  var ok = 0;
  if (window.fetch) {
    var f0 = window.fetch;
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || String(input);
      var method = (init && init.method) || (input && input.method) || 'GET';
      var s = Date.now();
      return f0.apply(this, arguments).then(function (res) {
        if (!res.ok && res.type !== 'opaque') add('fail', 'fetch ' + method + ' ' + abs(url) + ' -> HTTP ' + res.status + ' (' + (Date.now() - s) + ' ms)');
        else add('ok', 'fetch ' + method + ' ' + url + ' -> ' + res.status + ' (' + (Date.now() - s) + ' ms)', ++ok);
        return res;
      }, function (err) {
        if (!(err && err.name === 'AbortError')) add('fail', 'fetch ' + method + ' ' + abs(url) + ' -> no response after ' + (Date.now() - s) + ' ms: ' + errText(err));
        throw err;
      });
    };
  }
  if (window.XMLHttpRequest) {
    var X = XMLHttpRequest.prototype, open0 = X.open, send0 = X.send;
    X.open = function (m, u) { this.__d = { m: m, u: u }; return open0.apply(this, arguments); };
    X.send = function () {
      var x = this, d = x.__d || {}, s = Date.now();
      x.addEventListener('loadend', function () {
        if (x.status === 0) add('fail', 'xhr ' + d.m + ' ' + d.u + ' -> no response after ' + (Date.now() - s) + ' ms');
        else if (x.status >= 400) add('fail', 'xhr ' + d.m + ' ' + d.u + ' -> HTTP ' + x.status);
        else add('ok', 'xhr ' + d.m + ' ' + d.u + ' -> ' + x.status);
      });
      return send0.apply(this, arguments);
    };
  }
  if (window.WebSocket) {
    var W = window.WebSocket;
    var Wrap = function (url, p) {
      var ws = p === undefined ? new W(url) : new W(url, p), opened = false, s = Date.now();
      ws.addEventListener('open', function () { opened = true; add('ok', 'websocket opened ' + url); });
      ws.addEventListener('close', function (ev) {
        if (!opened) add('fail', 'websocket ' + url + ' refused after ' + (Date.now() - s) + ' ms, code ' + ev.code + (ev.reason ? ' ' + ev.reason : ''));
        else if (ev.code !== 1000 && ev.code !== 1005) add('fail', 'websocket ' + url + ' dropped, code ' + ev.code + (ev.reason ? ' ' + ev.reason : ''));
      });
      return ws;
    };
    Wrap.prototype = W.prototype;
    ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(function (k) { Wrap[k] = W[k]; });
    window.WebSocket = Wrap;
  }

  var me = document.currentScript && document.currentScript.src;
  var sc = document.createElement('script');
  sc.src = me ? me.replace(/early\.js(\?.*)?$/, 'debug.js') : '/js/debug.js';
  document.head.appendChild(sc);
})();

(function () {
  'use strict';

  if (/(^|\.)curiovale\.com$/i.test(location.hostname) && window.top === window) {
    var fresh = false;
    try {
      if (sessionStorage.getItem('cover') !== '1') {
        sessionStorage.setItem('cover', '1');
        sessionStorage.setItem('cover.to', location.pathname + location.search + location.hash);
        fresh = sessionStorage.getItem('cover') === '1';
      }
    } catch (e) { fresh = false; }
    if (fresh) {
      document.documentElement.className += ' to-cover';
      document.documentElement.style.visibility = 'hidden';
      location.replace('/cover/');
      return;
    }
  }

  var root = document.documentElement;
  root.classList.add('js');

  var calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // fx.js sets this one-shot flag (a timestamp) right before it navigates
  // here. A stale one, left by a page that never read it, is ignored.
  var arrived = false;
  try {
    var at = +sessionStorage.getItem('fx.in');
    if (at) {
      sessionStorage.removeItem('fx.in');
      arrived = Math.abs(Date.now() - at) < 5000;
    }
  } catch (e) { /* blocked */ }

  // Boot plays on the first visit to the menu only. If storage is blocked
  // we cannot remember the visit, so we skip it rather than replay it.
  var boot = false;
  if (root.getAttribute('data-page') === 'menu' && !calm) {
    var seen = true;
    try { seen = localStorage.getItem('boot') === '1'; } catch (e) { /* blocked */ }
    boot = !seen;
  }

  if (boot) root.classList.add('boot');
  else if (arrived && !calm) root.classList.add('fx-in');

  /* ---------- effects tier ---------- */

  // high = everything, mid = lighter, low = near-still. Order of authority:
  // ?fx=low|mid|high|auto in the URL (kept as the override; auto clears
  // it), the stored
  // override (fx.tier.force), the measured tier cached by fx.js (fx.tier,
  // for 3 days and the same screen class), and on a first visit a guess
  // from device hints. fx.js measures and corrects it after load.
  // xlow (extra low) is only ever picked: it runs as low with html.fx-xlow
  var TIERS = { high: 1, mid: 1, low: 1, xlow: 1 };
  var MAX_AGE = 3 * 864e5;
  var force = null, tier = null, src = 'hint', ls = null, weak = false;
  try { ls = window.localStorage; } catch (e) { /* blocked */ }

  var q = /[?&]fx=(xlow|low|mid|high|auto)(?:&|#|$)/.exec(location.search);
  if (q && ls) {
    try {
      // auto: forget the override and the measurement, measure again
      if (q[1] === 'auto') { ls.removeItem('fx.tier.force'); ls.removeItem('fx.tier'); }
      else ls.setItem('fx.tier.force', q[1]);
    } catch (e) { /* full or blocked */ }
  }
  if (q && q[1] !== 'auto') force = q[1];
  else if (!q && ls) {
    try { force = ls.getItem('fx.tier.force'); } catch (e) { force = null; }
  }
  if (!TIERS[force]) force = null;

  // phone / tablet-or-laptop / large, from the screen rather than the
  // window, so resizing a window does not count as a new device
  var sw = (window.screen && screen.width) || window.innerWidth || 0;
  var sh = (window.screen && screen.height) || window.innerHeight || 0;
  var sc = Math.min(sw, sh) < 600 ? 's' : Math.max(sw, sh) <= 1440 ? 'm' : 'l';

  // Device hints, each worth a point or two; none decides on its own.
  function mq(s) { return !!(window.matchMedia && window.matchMedia(s).matches); }
  var nav = navigator, score = 0;
  var cores = nav.hardwareConcurrency || 0, mem = nav.deviceMemory || 0;
  if (cores && cores <= 2) score -= 2; else if (cores && cores <= 4) score -= 1;
  if (mem && mem <= 2) score -= 2; else if (mem && mem <= 4) score -= 1;
  if (nav.connection && nav.connection.saveData) score -= 2;
  if (mq('(prefers-reduced-transparency: reduce)')) score -= 1;
  if (mq('(pointer: coarse)') && Math.min(sw, sh) < 600) score -= 1;
  var guess = score >= -1 ? 'high' : score >= -3 ? 'mid' : 'low';

  if (force) {
    tier = force;
    src = 'force';
  } else if (ls) {
    try {
      var c = JSON.parse(ls.getItem('fx.tier') || 'null');
      if (c && TIERS[c.tier] && c.sc === sc && Date.now() - c.at < MAX_AGE && c.at <= Date.now() + 6e4) {
        tier = c.tier;
        src = 'cache';
        weak = !!c.weak; // measured where no canvas ran; fx.js checks again
      }
    } catch (e) { /* bad entry: measure again */ }
  }
  if (!tier) tier = guess;
  if (tier === 'xlow') {
    // extra low: the low tier, and nothing moves (no boot, no curtain)
    tier = 'low';
    root.classList.add('fx-xlow');
    root.classList.remove('boot', 'fx-in');
  }

  root.setAttribute('data-fx', tier);
  // read once by fx.js, which owns the tier from here on
  root._fxBoot = { tier: tier, src: src, hint: score, guess: guess, sc: sc, weak: weak };
})();
