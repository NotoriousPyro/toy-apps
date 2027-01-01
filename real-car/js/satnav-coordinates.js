/* Real Car — satnav coordinates: a destination typed or pasted as X and Z.
 *
 * RC.satnavCoordinates.parse(text)  -> { x, z } or { error }
 * RC.satnavCoordinates.mount(host, { onPoint })  a field and its button;
 *   onPoint({ x, z }) once what he typed is a place on the map. Returns
 *   { destroy() } */
window.RC = window.RC || {};
RC.satnavCoordinates = (function () {
  'use strict';

  var N = '([+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+))';
  var X = 'X\\s*[:=]?\\s*' + N, Z = 'Z\\s*[:=]?\\s*' + N, SEP = '\\s*(?:[,;]\\s*|\\s)\\s*';
  var HOW = 'Type X and Z, such as -99, 455.';
  var CSS =
    '.satnav-xz{display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:8px 8px 0;pointer-events:auto}' +
    '.satnav-xz input{flex:1 1 130px;min-width:0;min-height:44px;box-sizing:border-box;padding:0 10px;' +
      'border:1px solid #ffffff40;border-radius:8px;background:#0e1b28;color:#fff;font:16px sans-serif}' +
    '.satnav-xz button{min-height:44px;padding:0 14px;border:1px solid #ffffff40;border-radius:8px;' +
      'background:#22384b;color:#fff;font:700 15px sans-serif;cursor:pointer}' +
    '.satnav-xz p{flex-basis:100%;margin:0;color:#ffa79c;font:14px/1.3 sans-serif}' +
    '.satnav-xz p:empty{display:none}';

  function parse(text) {
    /* the minus signs a phone or a web page puts there */
    var s = String(text).replace(/[\u2212\u2012\u2013\u2014\ufe63\uff0d]/g, '-').trim().toUpperCase()
      .replace(/^\((.*)\)$/, '$1').trim();
    var m = s.match(new RegExp('^' + X + SEP + '?' + Z + '$')), x, z;
    if (m) { x = +m[1]; z = +m[2]; }
    else if ((m = s.match(new RegExp('^' + Z + SEP + '?' + X + '$')))) { z = +m[1]; x = +m[2]; }
    else if ((m = s.match(new RegExp('^' + N + SEP + N + '$')))) { x = +m[1]; z = +m[2]; }
    else return { error: HOW };
    var edge = RC.satnav.edge;
    if (Math.abs(x) > edge || Math.abs(z) > edge) {
      return { error: 'That is off the map: X and Z go from -' + edge + ' to ' + edge + '.' };
    }
    return { x: x, z: z };
  }

  function mount(host, options) {
    if (!document.getElementById('satnav-xz-style')) {
      var style = document.createElement('style');
      style.id = 'satnav-xz-style';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    var form = document.createElement('form');
    form.className = 'satnav-xz';
    form.noValidate = true;
    form.innerHTML = '<input type="text" aria-label="Coordinates X, Z" placeholder="X, Z  e.g. -99, 455" ' +
      'autocomplete="off" spellcheck="false"><button type="submit">Show</button><p role="alert"></p>';
    host.insertBefore(form, host.firstChild);
    var input = form.querySelector('input'), error = form.querySelector('p');
    input.oninput = function () { error.textContent = ''; };
    form.onsubmit = function (e) {
      e.preventDefault();
      var at = parse(input.value);
      error.textContent = at.error || '';
      if (at.error) return;
      input.blur();               /* puts a phone's keyboard away */
      options.onPoint(at);
    };
    return { destroy: function () { form.remove(); } };
  }

  return { parse: parse, mount: mount };
})();
