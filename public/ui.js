// Tiny DOM helpers. Everything user-supplied goes through textContent, never innerHTML.
(function () {
  function h(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'style' && typeof v === 'object') {
        Object.keys(v).forEach(function (s) { if (s.indexOf('--') === 0) el.style.setProperty(s, v[s]); else el.style[s] = v[s]; });
      } else if (k === 'class') el.className = v;
      else if (k.indexOf('on') === 0) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, kid) {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) { kid.forEach(function (k) { add(el, k); }); return; }
    el.appendChild(typeof kid === 'object' ? kid : document.createTextNode(String(kid)));
  }
  // "In *Elf*, who..." -> italic titles
  function rich(text) {
    var out = [];
    String(text).split(/\*([^*]+)\*/).forEach(function (part, i) { out.push(i % 2 ? h('i', null, part) : part); });
    return out;
  }
  function half(n) { // 1.5 -> "1½", 0.5 -> "½"
    var whole = Math.floor(n + 1e-9), frac = n - whole > 0.25;
    return (whole || !frac ? String(whole) : '') + (frac ? '½' : '');
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }
  function api(body, opts) {
    var url = window.TRIVIA_CONFIG.apiUrl;
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), keepalive: !!(opts && opts.keepalive) })
      .then(function (r) { return r.json(); });
  }
  window.UI = { h: h, rich: rich, half: half, plural: plural, api: api };
})();
