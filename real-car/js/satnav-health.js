/* His health, and the ring round the satnav that shows it.
   Shots, blasts, moving cars and fists take it; after a few quiet seconds it
   comes back, much faster inside the hospital. At nothing he dies. */
window.RC = window.RC || {};
RC.satnavHealth = (function () {
  'use strict';

  var FULL = 100, LOW = 30, QUIET = 6, REGEN = 5, TREAT = 40;
  var value = FULL, quiet = QUIET, ring, arc, badge, placed = '', frame = 0;

  function hurt(amount) {
    if (!(amount > 0) || value <= 0) return;
    value = Math.max(0, value - amount);
    quiet = 0;
    paint();
    if (value) return;
    var p = RC.player.state;
    RC.app.die((p.mode === 'driving' ? RC.car.state.pos : p.pos).clone());
  }

  function update(dt, treated) {
    quiet += dt;
    if (value > 0 && value < FULL && (treated || quiet >= QUIET)) {
      value = Math.min(FULL, value + (treated ? TREAT : REGEN) * dt);
    }
    paint();
    if (!ring || frame++ % 10 === 0) place();
  }

  function set(n) {
    value = n;
    quiet = QUIET;
    paint();
  }

  function paint() {
    if (!ring) return;
    var n = Math.ceil(value);
    if (badge.textContent === '\u2665 ' + n) return;
    badge.textContent = '\u2665 ' + n;
    badge.setAttribute('aria-label', 'Health ' + n);
    arc.style.strokeDasharray = n + ' 100';
    var state = n <= LOW ? 'low' : n <= 60 ? 'hurt' : '';
    ring.setAttribute('class', 'health-ring ' + state);
    badge.className = 'health-value ' + state;
  }

  function svg(tag, attrs, parent) {
    var node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    parent.appendChild(node);
    return node;
  }

  /* round the little map, wherever the layout has put it */
  function place() {
    var map = document.querySelector('.minimap-canvas');
    if (!map) return;
    if (!ring) {
      ring = svg('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' }, map.parentNode);
      var circle = { cx: 50, cy: 50, r: 46, pathLength: 100, fill: 'none' };
      svg('circle', circle, ring).setAttribute('class', 'health-track');
      arc = svg('circle', circle, ring);
      arc.setAttribute('class', 'health-arc');
      badge = document.createElement('span');
      map.parentNode.appendChild(badge);
      paint();
    }
    var size = map.offsetWidth;
    var at = [map.offsetLeft, map.offsetTop, size, map.offsetHeight].join();
    if (at === placed) return;
    placed = at;
    /* r 46 of 100 lies just outside the map's edge */
    var out = size * 100 / 86;
    ring.style.width = ring.style.height = out + 'px';
    ring.style.left = map.offsetLeft - (out - size) / 2 + 'px';
    ring.style.top = map.offsetTop - (out - size) / 2 + 'px';
    badge.style.left = map.offsetLeft + size / 2 + 'px';
    badge.style.top = map.offsetTop + map.offsetHeight + 'px';
  }

  return {
    hurt: hurt, update: update,
    reset: function () { set(FULL); },
    empty: function () { set(0); },
    get value() { return value; }
  };
})();
