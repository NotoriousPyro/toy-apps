/* Real Car — js/sounds/engine-resonance.js: what the metal of the engine does
 * with what hits it. Combustion rings the block's heavy modes; valves landing
 * on their seats ring the light ones of the head and cover. Each dies away.
 * It runs where engine-cycle.js runs, and allocates nothing while it does.
 *
 * RC.engineResonance = { create(rate, ring, simple) -> (knock, tick) -> sample }
 * ring  Hz of the block's lowest mode (engine-geometry.js); the other block
 *       modes keep their distance from it. simple keeps only the lowest block
 *       mode for a nearby voice. */
(function (root) {
  'use strict';
  var RC = root.RC = root.RC || {};

  /* times the ring (block) or Hz (head), sharpness, and how much of each
     blow it takes */
  var BLOCK = [[1, 3, 2.2], [2.3, 5, 1.0], [6, 6, 0.4]];
  var HEAD = [[2300, 4, 0.06], [3700, 5, 0.025]];

  /* a struck resonance: a band-pass that rings */
  function mode(hz, q, rate) {
    var w = 2 * Math.PI * hz / rate, alpha = Math.sin(w) / (2 * q), a0 = 1 + alpha;
    var b = alpha / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - alpha) / a0;
    var x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return function (x) {
      var y = b * (x - x2) - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      return y;
    };
  }

  function create(rate, ring, simple) {
    function set(list, base) {
      var modes = list.map(function (m) { return mode(Math.min(base * m[0], rate * 0.4), m[1], rate); });
      return function (x) {
        var sum = 0;
        for (var i = 0; i < modes.length; i++) sum += list[i][2] * modes[i](x);
        return sum;
      };
    }
    if (simple) {
      var nearby = set(BLOCK.slice(0, 1), ring);
      return function (knock) { return nearby(knock); };
    }
    var block = set(BLOCK, ring), head = set(HEAD, 1);
    return function (knock, tick) { return block(knock) + head(tick); };
  }

  RC.engineResonance = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
