/* Real Car — js/workshop-service.js: the illustrated service, plate and
 * paint views of the workshop panel. js/garage.js owns the panel, the
 * rules and the money; this module only draws what the real state says,
 * and writes to the DOM only when that state changes (refreshPanel runs
 * every frame the workshop is open).
 *
 * RC.workshopService = {
 *   build(hosts)                 hosts from the panel: { pane, plateInput,
 *                                cleanPlate, wearSteps }; returns the condition card root
 *   refresh(data)                data from js/garage.js refreshPanel:
 *                                { damage, condition, cost, repairable, marks }
 *   swatch(button, colour, name) turn a respray swatch button into a painted
 *                                material card (js/garage-paint.js calls this
 *                                when the module is loaded)
 *   markSwatches(from, to)       tag the current and the tried finish
 * }
 * The plate preview mirrors the input as he types; the car's plate changes
 * only when Set plate applies it (js/garage.js doPlate), and a respray is
 * tried on the car and reverted on Cancel by js/garage-paint.js.
 */
window.RC = window.RC || {};
RC.workshopService = (function () {
  'use strict';

  var card = null, els = {}, last = '', lastPlate = null, input = null, swatches = [];
  var cleanPlate = null, wearSteps = 0;   /* js/garage.js's own, given to build */

  function el(tag, cls, parent, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }

  function hex(colour) {
    return '#' + ('00000' + colour.toString(16)).slice(-6);
  }

  /* a lighter and a darker shade of a paint colour, for the bay light */
  function shade(colour, up) {
    var r = (colour >> 16) & 255, g = (colour >> 8) & 255, b = colour & 255;
    function mix(c) { return Math.round(up ? c + (255 - c) * 0.45 : c * 0.55); }
    return 'rgb(' + mix(r) + ',' + mix(g) + ',' + mix(b) + ')';
  }

  /* the scratch marks of the first n wear steps, on the body panels */
  function markPaths(n) {
    var out = '';
    for (var i = 0; i < n; i++) {
      var y = Math.round((19 + i * 0.9) * 10) / 10;
      out += '<path d="M9 ' + y + 'l7 -2M25 ' + (y + 1) + 'l10 -2M43 ' + (y - 1) + 'l8 -2"/>';
    }
    return out;
  }

  /* the condition card: the car side with the wear its damage steps give,
   * the condition and what the repair costs */
  function buildCard(pane) {
    card = el('div', 'ws-svc-card', pane);
    card.id = 'workshop-service-card';
    el('div', 'ws-caption', card, 'Workshop job sheet');
    var top = el('div', 'ws-svc-top', card);
    els.condition = el('div', 'ws-svc-condition', top, '100%');
    var bar = el('div', 'ws-svc-bar', top);
    els.bar = el('div', 'ws-svc-bar-fill', bar);
    var art = el('div', 'ws-svc-art', card);
    /* the same side silhouette the model strip uses */
    var side = '';
    if (RC.workshopArt && RC.workshopArt.carSide) {
      side = RC.workshopArt.carSide().replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
    }
    var car = el('div', 'ws-svc-car', art);
    car.innerHTML = '<svg viewBox="0 0 64 34" aria-hidden="true" focusable="false">' +
      '<g transform="translate(0,3)">' + side + '</g></svg>';
    els.marks = el('div', 'ws-svc-marks', art);
    drawMarks(0);
    els.wear = el('div', 'ws-svc-wear', card, 'No wear marks');
    els.repair = el('div', 'ws-svc-repair', card, 'No damage to repair');
    return card;
  }

  function drawMarks(n) {
    var html = '<svg viewBox="0 0 64 34" aria-hidden="true" focusable="false">' +
      '<g class="ws-svc-scratches">' + markPaths(n) + '</g></svg>';
    if (els.marks._html !== html) {
      els.marks.innerHTML = html;
      els.marks._html = html;
    }
  }

  /* the plate preview: the same cream and bold text as the car's plate;
   * the input itself turns into a dark field so the two never look alike */
  function buildPlate(plateInput) {
    input = plateInput;
    if (!input || !input.parentNode) return;
    input.classList.add('ws-svc-input');
    var pre = el('div', 'ws-svc-plate');
    pre.id = 'workshop-plate-preview';
    input.parentNode.insertBefore(pre, input);
    els.plate = el('span', 'ws-svc-plate-text', pre, '');
    input.addEventListener('input', function () { drawPlate(input.value); });
    drawPlate(input.value);
  }

  function drawPlate(text) {
    if (!els.plate) return;
    var t = cleanPlate(text);
    if (lastPlate === t) return;
    lastPlate = t;
    els.plate.textContent = t || '\u2014';
    if (els.plate.parentNode) {
      els.plate.parentNode.classList.toggle('ws-svc-plate-empty', !t);
    }
  }

  function build(hosts) {
    if (!hosts || !hosts.pane) return null;
    cleanPlate = hosts.cleanPlate;
    wearSteps = hosts.wearSteps;
    buildCard(hosts.pane);
    buildPlate(hosts.plateInput);
    return card;
  }

  /* data from js/garage.js refreshPanel; writes only when it changed */
  function refresh(data) {
    if (!card || !data) return;
    var typed = input ? input.value : '';
    var sig = JSON.stringify([data, typed]);
    if (sig === last) return;
    last = sig;
    var condition = Math.max(0, Math.min(100, Math.round(data.condition)));
    els.condition.textContent = condition + '%';
    els.bar.style.width = condition + '%';
    if (els.bar.parentNode) els.bar.parentNode.classList.toggle('ws-svc-low', condition < 50);
    var marks = data.marks;
    drawMarks(marks);
    els.wear.textContent = marks ? marks + ' of ' + wearSteps + ' wear marks' : 'No wear marks';
    els.repair.textContent = data.repairable ? 'Repair \u2014 $' + data.cost : 'No damage to repair';
    els.repair.classList.toggle('ws-svc-repair-off', !data.repairable);
    drawPlate(typed);
  }

  /* a respray swatch as a painted panel under the bay lights: the colour
   * lit from above, a strip light across it, its name and state */
  function swatch(button, colour, name) {
    if (!button) return;
    var c = hex(colour);
    button.classList.add('ws-svc-swatch');
    button.textContent = '';
    var art = el('span', 'ws-svc-swatch-art', button);
    art.innerHTML = '<svg viewBox="0 0 64 40" aria-hidden="true" focusable="false">' +
      '<defs><linearGradient id="ws-svc-g' + colour + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="' + shade(colour, true) + '"/>' +
      '<stop offset="0.55" stop-color="' + c + '"/>' +
      '<stop offset="1" stop-color="' + shade(colour, false) + '"/>' +
      '</linearGradient></defs>' +
      '<rect x="2" y="2" width="60" height="36" rx="1" fill="url(#ws-svc-g' + colour + ')"/>' +
      '<ellipse cx="32" cy="7" rx="24" ry="4" fill="#ffffff" opacity="0.20"/>' +
      '<path d="M8 34L30 4h10L18 34z" fill="#ffffff" opacity="0.13"/>' +
      '<rect x="2" y="2" width="60" height="36" rx="1" fill="none" stroke="#000000" stroke-opacity="0.35"/>' +
      '</svg>';
    el('span', 'ws-svc-swatch-name', button, name);
    var tag = el('span', 'ws-state ws-svc-tag', button, '');
    swatches.push({ button: button, colour: colour, tag: tag });
  }

  /* the finish the car wears and the one being tried on it */
  function markSwatches(from, to) {
    for (var i = 0; i < swatches.length; i++) {
      var s = swatches[i], tag = s.tag;
      var trying = to !== from && s.colour === to;
      var current = s.colour === from;
      var text = trying ? 'Trying' : current ? 'Current' : '';
      if (s._tag !== text) {
        tag.textContent = text;
        s._tag = text;
      }
      tag.className = 'ws-state ws-svc-tag' +
        (trying ? ' ws-svc-trying' : current ? ' ws-svc-current' : '');
      s.button.classList.toggle('ws-svc-on', trying || current);
    }
  }

  return {
    build: build,
    refresh: refresh,
    swatch: swatch,
    markSwatches: markSwatches
  };
})();
