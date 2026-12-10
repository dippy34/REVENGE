/* debug.js: the page console. Loaded by early.js only when it is switched
   on (diag/, or ?debug in the address). early.js collects the entries;
   this draws them in a panel at the bottom of the page: every failed
   file, request and websocket with its exact address, script errors, and
   loads the page security policy blocked. Successful requests are
   counted, and listed when "show ok" is ticked. */
(function () {
  'use strict';
  var log = window.__dbg || [];
  var showOk = false;
  var box, list, head, open = true;

  function css(e, o) { for (var k in o) e.style[k] = o[k]; return e; }
  function mk(tag, text, style) {
    var e = document.createElement(tag);
    if (text != null) e.textContent = text;
    if (style) css(e, style);
    return e;
  }
  function btn(text, fn) {
    var b = mk('button', text, { font: 'inherit', color: '#e8edf2', background: '#1b2330', border: '1px solid #33445a', borderRadius: '4px', padding: '2px 8px', marginLeft: '6px', cursor: 'pointer' });
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }

  function counts() {
    var f = 0, o = 0;
    log.forEach(function (e) { if (e.kind === 'ok') o++; else if (e.kind !== 'info') f++; });
    return { fail: f, ok: o };
  }

  function title() {
    var c = counts();
    head.firstChild.textContent = 'page console: ' + c.fail + ' problem' + (c.fail === 1 ? '' : 's') + ', ' + c.ok + ' ok';
    head.firstChild.style.color = c.fail ? '#ff7b72' : '#7ee787';
  }

  function line(e) {
    if (e.kind === 'ok' && !showOk) return null;
    var color = e.kind === 'ok' ? '#7ee787' : e.kind === 'info' ? '#79c0ff' : e.kind === 'error' ? '#e3b341' : '#ff7b72';
    var d = mk('div', (e.t / 1000).toFixed(1) + 's ' + e.kind.toUpperCase() + ' ' + e.text,
      { color: color, borderTop: '1px solid #1d2530', padding: '2px 0', wordBreak: 'break-all', whiteSpace: 'pre-wrap' });
    return d;
  }

  function redraw() {
    list.textContent = '';
    log.forEach(function (e) { var d = line(e); if (d) list.appendChild(d); });
    if (!list.firstChild) list.appendChild(mk('div', 'nothing has failed on this page yet', { color: '#8a96a3' }));
    title();
  }

  function report() {
    return ['page console report', 'page: ' + location.href, 'browser: ' + navigator.userAgent, 'time: ' + new Date().toString(), '']
      .concat(log.map(function (e) { return (e.t / 1000).toFixed(1) + 's ' + e.kind.toUpperCase() + ' ' + e.text; })).join('\n');
  }

  function copy(b) {
    var text = report();
    var done = function () { b.textContent = 'copied'; setTimeout(function () { b.textContent = 'copy'; }, 1500); };
    var fallback = function () {
      var ta = mk('textarea');
      ta.value = text;
      css(ta, { position: 'fixed', top: '0', left: '0', opacity: '0' });
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      if (ok) done(); else b.textContent = 'copy failed';
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  }

  function build() {
    box = mk('div', null, {
      position: 'fixed', left: '0', right: '0', bottom: '0', zIndex: '2147483647',
      background: 'rgba(11,13,16,.96)', color: '#d8dde3', borderTop: '2px solid #33445a',
      font: '12px/1.4 ui-monospace, Menlo, Consolas, monospace', maxHeight: '40vh', display: 'flex', flexDirection: 'column'
    });
    head = mk('div', null, { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px', padding: '4px 8px' });
    head.appendChild(mk('b', ''));
    head.appendChild(mk('span', null, { flex: '1' }));
    var okB = btn('show ok', function () { showOk = !showOk; okB.textContent = showOk ? 'hide ok' : 'show ok'; redraw(); });
    var cpB = btn('copy', function () { copy(cpB); });
    var hideB = btn('hide', function () { open = !open; list.style.display = open ? '' : 'none'; hideB.textContent = open ? 'hide' : 'show'; });
    var offB = btn('off', function () {
      try { localStorage.removeItem('dbg'); } catch (e) { /* blocked */ }
      box.remove();
    });
    [okB, cpB, hideB, offB].forEach(function (b) { head.appendChild(b); });
    list = mk('div', null, { overflow: 'auto', padding: '0 8px 6px' });
    box.appendChild(head);
    box.appendChild(list);
    document.body.appendChild(box);
    redraw();

    window.__dbgShow = function (e) {
      var d = line(e);
      if (d) {
        if (list.firstChild && !/^\d/.test(list.firstChild.textContent)) list.textContent = '';
        list.appendChild(d);
        list.scrollTop = list.scrollHeight;
      }
      title();
    };
  }

  if (document.body) build();
  else document.addEventListener('DOMContentLoaded', build);
})();
