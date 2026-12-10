/* diag.js: the troubleshooter (diag/). Requests everything the site
   needs, from this device, and says for each request exactly what
   happened: the URL, the HTTP status, how long it took, what came back,
   and the browser's own error text when it failed.

   It does not use the rest of the site's scripts, so it still works when
   they are what fails. Nothing is sent anywhere; "copy report" puts the
   text on the clipboard for the owner to paste.

   Also switches the page console (js/debug.js) on and off: a log at the
   bottom of every page of the site that lists each failed file, request,
   script error and blocked load as it happens. */
(function () {
  'use strict';

  var HOSTS = [
    'curiovale.com',
    'www.curiovale.com',
    '631cb8a9.157-180-67-116.sslip.io',
    'kyriestudy.com'
  ];
  var PAGES = ['/', '/cover/', '/youtube/', '/games/', '/proxy/', '/proxy/media/',
    '/music/', '/chat/', '/ghost/', '/stats/', '/rx/'];
  var APIS = [
    ['/api/ai/status', 'json'],
    ['/proxy/config.json', 'json'],
    ['/games/semag.json', 'json'],
    ['/jsgh/gn-math/assets@main/zones.json', 'json']
  ];
  var TIMEOUT = 12000;

  var $ = function (id) { return document.getElementById(id); };
  var rows = [];      // every check, in the order it was listed
  var runId = 0;

  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /* ---------- results table ---------- */

  function section(title) {
    var h = el('h2', null, title);
    var t = el('table');
    $('out').appendChild(h);
    $('out').appendChild(t);
    return t;
  }

  function addRow(table, what) {
    var r = { what: what, state: 'wait', ms: null, detail: '', why: '' };
    var tr = el('tr', 'wait');
    r.tds = [el('td', 'st', '...'), el('td', 'what'), el('td', 'ms')];
    r.tds[1].textContent = what;
    r.tr = tr;
    r.tds.forEach(function (td) { tr.appendChild(td); });
    table.appendChild(tr);
    rows.push(r);
    return r;
  }

  function finish(r, state, detail, why, ms) {
    r.state = state;
    r.detail = detail || '';
    r.why = why || '';
    r.ms = ms;
    r.tr.className = state;
    r.tds[0].textContent = state === 'ok' ? 'OK' : state === 'warn' ? 'WARN' : 'FAIL';
    r.tds[1].textContent = r.what + (detail ? '  ->  ' + detail : '');
    if (why) r.tds[1].appendChild(el('span', 'why', why));
    r.tds[2].textContent = ms == null ? '' : Math.round(ms) + ' ms';
    summary();
  }

  /* ---------- one request ---------- */

  function expectFor(url) {
    var p = url.split('?')[0];
    if (/\.js$/.test(p)) return 'javascript';
    if (/\.css$/.test(p)) return 'css';
    if (/\.json$/.test(p)) return 'json';
    if (/\.svg$/.test(p)) return 'svg';
    if (/\.(png|jpe?g|webp|gif|ico)$/.test(p)) return 'image';
    if (/\/$/.test(p) || /\.html$/.test(p)) return 'html';
    return null;
  }

  function why(err, ms, timedOut) {
    if (timedOut) return 'No answer within ' + TIMEOUT / 1000 + ' s. The network or a filter is holding the request.';
    var name = (err && err.name) || 'Error';
    var msg = (err && err.message) || String(err);
    var s = 'Browser error: ' + name + ': ' + msg + '. ';
    if (ms < 120) s += 'It failed instantly, before any network round trip: something on this device refused it (a content filter, Screen Time or other restriction, or the domain name could not be looked up).';
    else s += 'It failed after ' + Math.round(ms) + ' ms: the connection was cut or refused on the way (network filter, DNS, or the server).';
    return s;
  }

  // GET url and judge the answer. expect: html | javascript | css | json |
  // svg | image | null. check(text) may return an error string.
  function probe(r, url, opt) {
    opt = opt || {};
    var t0 = now();
    var ctl = window.AbortController ? new AbortController() : null;
    var timedOut = false;
    var timer = setTimeout(function () { timedOut = true; if (ctl) ctl.abort(); }, TIMEOUT);
    var init = { cache: 'no-store', credentials: 'omit', redirect: 'follow' };
    if (opt.mode) init.mode = opt.mode;
    if (ctl) init.signal = ctl.signal;
    return fetch(url, init).then(function (res) {
      var ct = (res.headers.get('content-type') || '').toLowerCase();
      return res.text().then(function (text) {
        clearTimeout(timer);
        var ms = now() - t0;
        var d = 'HTTP ' + res.status + (ct ? ', ' + ct.split(';')[0] : '') + ', ' + text.length + ' chars';
        var finalUrl = res.url || url;
        var want = new URL(url, location.href);
        var got = null;
        try { got = new URL(finalUrl); } catch (e) { /* opaque */ }
        if (got && got.host !== want.host) {
          return finish(r, 'fail', d + ', ended at ' + finalUrl,
            'Redirected to another site (' + got.host + '). A filter sent this request somewhere else.', ms);
        }
        if (!res.ok) {
          var hint = res.status === 404 ? 'The server says this file does not exist.'
            : res.status >= 500 ? 'The server had an error answering this.'
            : res.status === 403 ? 'Forbidden: the server or a filter refused it.'
            : 'The server did not return this normally.';
          return finish(r, 'fail', d + (got && got.href !== want.href ? ', ended at ' + finalUrl : ''), hint, ms);
        }
        var exp = opt.expect === undefined ? expectFor(want.pathname) : opt.expect;
        var typeOk = !exp || ct.indexOf(exp) >= 0 ||
          (exp === 'image' && ct.indexOf('image/') === 0) ||
          (exp === 'svg' && ct.indexOf('image/svg') === 0);
        if (!typeOk) {
          var peek = text.replace(/\s+/g, ' ').slice(0, 160);
          return finish(r, 'fail', d + ', starts: ' + peek,
            'Wrong kind of file came back (expected ' + exp + '). Something replaced the real file, probably a filter or block page.', ms);
        }
        var bad = opt.check ? opt.check(text) : null;
        if (bad) return finish(r, 'fail', d, bad, ms);
        finish(r, 'ok', d, '', ms);
        return text;
      });
    }).catch(function (err) {
      clearTimeout(timer);
      var ms = now() - t0;
      finish(r, 'fail', 'no response', why(err, ms, timedOut), ms);
    });
  }

  function wsProbe(r, path) {
    return new Promise(function (done) {
      var t0 = now(), ws, settled = false;
      var url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + path;
      function end(state, d, w) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { ws.close(); } catch (e) { /* closed */ }
        finish(r, state, d, w, now() - t0);
        done();
      }
      var timer = setTimeout(function () { end('fail', 'no answer', 'The WebSocket did not open within 10 s. The proxy cannot work without it.'); }, 10000);
      try { ws = new WebSocket(url); } catch (e) { return end('fail', 'could not start', 'Browser error: ' + e.name + ': ' + e.message); }
      ws.onopen = function () { end('ok', 'opened ' + url, ''); };
      ws.onclose = function (ev) {
        var ms = now() - t0;
        end('fail', 'closed with code ' + ev.code + (ev.reason ? ' (' + ev.reason + ')' : ''),
          'The WebSocket was refused' + (ms < 120 ? ' instantly: most likely a filter or restriction on this device, or nothing answering at that address.' :' after ' + Math.round(ms) + ' ms (network filter or server). The proxy needs this to work.'));
      };
    });
  }

  // Runs jobs a few at a time so a slow one does not hold up the rest.
  function pool(jobs, n) {
    var i = 0;
    function next() {
      if (i >= jobs.length) return Promise.resolve();
      var job = jobs[i++];
      return Promise.resolve().then(job).then(next, next);
    }
    var lanes = [];
    for (var k = 0; k < n; k++) lanes.push(next());
    return Promise.all(lanes);
  }

  /* ---------- environment ---------- */

  function storageOk(kind) {
    try {
      var s = window[kind];
      s.setItem('diag.t', '1');
      var ok = s.getItem('diag.t') === '1';
      s.removeItem('diag.t');
      return ok ? 'works' : 'does not keep values';
    } catch (e) { return 'blocked (' + e.name + ')'; }
  }

  function envList() {
    var n = navigator, c = n.connection || {};
    return [
      ['page', location.href],
      ['time', new Date().toString()],
      ['browser', n.userAgent],
      ['online', String(n.onLine)],
      ['connection', [c.effectiveType, c.type, c.saveData ? 'save-data' : ''].filter(Boolean).join(', ') || 'unknown'],
      ['secure page', String(window.isSecureContext)],
      ['cookies', String(n.cookieEnabled)],
      ['localStorage', storageOk('localStorage')],
      ['sessionStorage', storageOk('sessionStorage')],
      ['WebSocket', typeof WebSocket === 'function' ? 'present' : 'missing'],
      ['WebAssembly', typeof WebAssembly === 'object' ? 'present' : 'missing'],
      ['service worker', 'serviceWorker' in n ? 'present' : 'missing'],
      ['screen', (screen.width || '?') + 'x' + (screen.height || '?') + ' @' + (window.devicePixelRatio || 1)],
      ['page console', debugOn() ? 'on' : 'off']
    ];
  }

  function showEnv(list) {
    var box = $('env');
    box.textContent = '';
    box.appendChild(el('h2', null, 'this device'));
    var dl = el('dl');
    list.forEach(function (p) { dl.appendChild(el('dt', null, p[0])); dl.appendChild(el('dd', null, p[1])); });
    box.appendChild(dl);
  }

  /* ---------- summary and report ---------- */

  function summary() {
    var fail = rows.filter(function (r) { return r.state === 'fail'; });
    var wait = rows.filter(function (r) { return r.state === 'wait'; }).length;
    var s = $('sum');
    s.textContent = '';
    var head = el('div', fail.length ? 'bad' : 'good',
      (wait ? 'checking... ' + (rows.length - wait) + '/' + rows.length + ' done. ' : 'done. ') +
      (fail.length ? fail.length + ' failed:' : 'nothing has failed' + (wait ? ' so far.' : '.')));
    s.appendChild(head);
    fail.slice(0, 12).forEach(function (r) { s.appendChild(el('div', 'bad', '- ' + r.what)); });
    if (fail.length > 12) s.appendChild(el('div', 'bad', '- and ' + (fail.length - 12) + ' more, below'));
    $('report').value = report();
  }

  function report() {
    var lines = ['631cb8a9 diag report', ''];
    envList().forEach(function (p) { lines.push(p[0] + ': ' + p[1]); });
    lines.push('');
    var fail = rows.filter(function (r) { return r.state === 'fail' || r.state === 'warn'; });
    lines.push(fail.length ? 'FAILED (' + fail.length + '):' : 'FAILED: none');
    fail.forEach(function (r) {
      lines.push(r.state.toUpperCase() + ' ' + r.what + ' [' + (r.ms == null ? '-' : Math.round(r.ms) + 'ms') + '] ' + r.detail);
      if (r.why) lines.push('     ' + r.why);
    });
    lines.push('');
    lines.push('OK (' + rows.filter(function (r) { return r.state === 'ok'; }).length + '):');
    rows.forEach(function (r) {
      if (r.state === 'ok') lines.push('ok ' + r.what + ' [' + Math.round(r.ms) + 'ms] ' + r.detail);
    });
    var wait = rows.filter(function (r) { return r.state === 'wait'; });
    if (wait.length) lines.push('', 'STILL WAITING: ' + wait.map(function (r) { return r.what; }).join(', '));
    return lines.join('\n');
  }

  /* ---------- the run ---------- */

  function sameOriginRefs(html, pageUrl) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var out = [];
    var nodes = doc.querySelectorAll('script[src], link[rel~="stylesheet"][href], link[rel~="icon"][href], img[src]');
    for (var i = 0; i < nodes.length; i++) {
      var a = nodes[i].getAttribute('src') || nodes[i].getAttribute('href');
      try {
        var u = new URL(a, pageUrl);
        if (u.origin === location.origin) out.push(u.pathname + u.search);
      } catch (e) { /* bad URL */ }
    }
    return out;
  }

  function run() {
    var my = ++runId;
    rows = [];
    $('out').textContent = '';
    showEnv(envList());

    // 1. the domains, each asked for a tiny file that must come back
    //    exactly, so a filter's block page cannot pass for it
    var tDom = section('domains (can this device reach each address?)');
    var domJobs = HOSTS.map(function (h) {
      var r = addRow(tDom, 'https://' + h + '/diag/ping.json' + (h === location.host ? '  (this site)' : ''));
      return function () {
        return probe(r, 'https://' + h + '/diag/ping.json', {
          mode: 'cors', expect: 'json',
          check: function (t) { return t.indexOf('631cb8a9-ping') < 0 ? 'Got an answer, but not from this site: something in between replaced it.' : null; }
        });
      };
    });

    // 2. every page, then every file each page loads
    var tPages = section('pages');
    var tFiles = section('files the pages load (scripts, styles, icons)');
    var seen = {};
    var fileJobs = [];
    var pageJobs = PAGES.map(function (p) {
      var r = addRow(tPages, p);
      return function () {
        return probe(r, p, { expect: 'html' }).then(function (html) {
          if (my !== runId || typeof html !== 'string') return;
          sameOriginRefs(html, new URL(p, location.href).href).forEach(function (f) {
            if (seen[f]) return;
            seen[f] = 1;
            var fr = addRow(tFiles, f);
            fileJobs.push(function () { return probe(fr, f); });
          });
        });
      };
    });

    // 3. the APIs and data files the pages fetch, and the proxy socket
    var tApi = section('APIs and data');
    var apiJobs = APIS.map(function (a) {
      var r = addRow(tApi, a[0]);
      return function () { return probe(r, a[0], { expect: a[1] }); };
    });
    var wr = addRow(tApi, 'WebSocket /proxy/wisp/');
    apiJobs.push(function () { return wsProbe(wr, '/proxy/wisp/'); });

    summary();
    pool(domJobs.concat(pageJobs, apiJobs), 6).then(function () {
      if (my !== runId) return;
      return pool(fileJobs, 6);
    }).then(function () {
      if (my === runId) summary();
    });
  }

  /* ---------- page console switch ---------- */

  function debugOn() {
    try { return localStorage.getItem('dbg') === '1'; } catch (e) { return false; }
  }
  function showDebug() {
    var on = debugOn();
    $('dbg').textContent = on ? 'turn off page console' : 'turn on page console';
    $('dbg-note').textContent = on
      ? 'Page console is ON: every page of this site now shows a log at the bottom listing each failed file, request and script error. Open the page that breaks and look there.'
      : 'Page console is off. Turn it on to see, on every page of this site, a live list of exactly what fails while you use it.';
  }

  $('dbg').addEventListener('click', function () {
    try {
      if (debugOn()) localStorage.removeItem('dbg');
      else localStorage.setItem('dbg', '1');
    } catch (e) {
      $('dbg-note').textContent = 'Could not switch it: storage is blocked here (' + e.name + '). Add ?debug to any page address instead.';
      return;
    }
    showDebug();
    showEnv(envList());
  });

  $('copy').addEventListener('click', function () {
    var ta = $('report');
    ta.value = report();
    var done = function () { $('copy').textContent = 'copied'; setTimeout(function () { $('copy').textContent = 'copy report'; }, 1500); };
    var fallback = function () {
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      try { if (document.execCommand('copy')) return done(); } catch (e) { /* no */ }
      $('copy').textContent = 'select the text below and copy it';
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(done, fallback);
    else fallback();
  });

  $('run').addEventListener('click', run);
  showDebug();
  run();
})();
