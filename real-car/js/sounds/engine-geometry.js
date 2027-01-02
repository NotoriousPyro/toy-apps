/* Real Car — js/sounds/engine-geometry.js: what an engine's dimensions and
 * timing come to, crank degree by crank degree, for engine-cycle.js to read.
 * It is loaded ahead of the kernel, on the audio thread too, and is worked
 * out once for each engine.
 *
 * RC.engineGeometry = { tables(spec), displacement(spec), ring(spec) }
 * spec          bore, stroke, rod (centre to centre): mm; compression;
 *               exhaust, inlet: [opens, shuts], crank degrees after the
 *               firing top dead centre; burn: degrees the flame takes; fire
 * tables        one cylinder's { burn, blow, push, suck, rise, tick },
 *               Float32Array over 0..720 degrees after it fires
 * displacement  litres, all cylinders
 * ring          Hz the block rings at: lower the bigger the cylinders */
(function (root) {
  'use strict';
  var RC = root.RC = root.RC || {};

  var CYCLE = 720;                  /* crank degrees in four strokes */
  var SPARK = 8;                    /* degrees the flame starts before the top */

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* litres one piston sweeps */
  function swept(spec) { return Math.PI / 4 * spec.bore * spec.bore * spec.stroke / 1e6; }

  function displacement(spec) { return swept(spec) * spec.fire.length; }

  /* 190 Hz for a half litre cylinder, and as its width goes from there */
  function ring(spec) { return 190 * Math.cbrt(0.5 / swept(spec)); }

  /* cylinder volume over the swept volume, by the crank and its rod */
  function volume(deg, spec) {
    var a = deg * Math.PI / 180, s = Math.sin(a), rod = 2 * spec.rod / spec.stroke;
    var down = (1 - Math.cos(a) + rod - Math.sqrt(rod * rod - s * s)) / 2;
    return 1 / (spec.compression - 1) + down;
  }

  /* 0..1..0 over a valve's window, without a corner at either end */
  function lift(deg, open, shut) {
    if (deg <= open || deg >= shut) return 0;
    var s = Math.sin(Math.PI * (deg - open) / (shut - open));
    return s * s;
  }

  function tables(spec) {
    var burn = new Float32Array(CYCLE + 1), blow = new Float32Array(CYCLE + 1),
      push = new Float32Array(CYCLE + 1), suck = new Float32Array(CYCLE + 1),
      rise = new Float32Array(CYCLE + 1), tick = new Float32Array(CYCLE + 1);
    var EVO = spec.exhaust[0], EVC = spec.exhaust[1], IVO = spec.inlet[0], IVC = spec.inlet[1];
    var top = volume(0, spec), most = 0, i;
    for (i = 0; i <= CYCLE; i++) {
      var d = i % CYCLE, dv = (volume(d + 1, spec) - volume(d - 1, spec)) / 2 * 100;
      if (d < 180) {
        /* the flame takes its time; the gas then expands */
        var burnt = 1 - Math.exp(-5 * Math.pow((d + SPARK) / spec.burn, 3));
        burn[i] = burnt * Math.pow(top / volume(d, spec), 1.3);
        most = Math.max(most, burn[i]);
      }
      if (d > EVO && d < EVC) {
        /* the exhaust valve cracks open on what is left of the pressure */
        var open = clamp((d - EVO) / 30, 0, 1);
        blow[i] = open * open * (3 - 2 * open) * Math.exp(-(d - EVO) / 45);
        push[i] = Math.max(0, -dv) * lift(d, EVO, EVC);
      }
      suck[i] = Math.max(0, dv) * lift(d, IVO, IVC);
      /* the valves landing on their seats */
      tick[i] = lift(d, EVC - 6, EVC + 2) - lift(d, IVC - 6, IVC + 2);
    }
    for (i = 0; i <= CYCLE; i++) burn[i] /= most;
    for (i = 0; i < CYCLE; i++) rise[i] = Math.max(0, burn[i + 1] - burn[i]) * 12;
    return { burn: burn, blow: blow, push: push, suck: suck, rise: rise, tick: tick };
  }

  RC.engineGeometry = { tables: tables, displacement: displacement, ring: ring };
})(typeof window !== 'undefined' ? window : globalThis);
