/* Real Car — what may be set up on a race gearbox, and the box that results.
 *
 * RC.transmissionSetup = {
 *   values(box)              { ratios, final, upRpm, downRpm, shiftTime } of a
 *                            box as it is sold
 *   limits(box, values, key, i) -> { min, max, step } of one figure, beside
 *                            the others (i: which gear, for 'ratios')
 *   set(box, values, key, i, value) -> new values, that one figure inside its
 *                            limits and the downshift still below the upshift
 *   clean(box, values)       anything, as a save may hold it, made sensible
 *   apply(box, values)       the box as it drives with them
 * }
 * box: a race gearbox of RC.data.gearboxes. No DOM, no THREE. */
window.RC = window.RC || {};
RC.transmissionSetup = (function () {
  'use strict';

  var RATIO_SPAN = 0.25;       /* how far a ratio may go from the sold one */
  var RATIO_GAP = 0.05;        /* every gear is at least this much shorter */
  var CLOSEST_STEP = 0.55;     /* and the next keeps at least this share */
  var HUNT_MARGIN = 300;       /* rpm between the landing revs and a downshift */
  var REDLINE_MARGIN = 200;    /* the box changes up by itself here */
  var FINAL = { min: 3.5, max: 7, step: 0.1 };
  var UP = { min: 3500, step: 100 };
  var DOWN = { min: 1500, max: 4000, step: 100 };
  var TIME = { min: 0.05, max: 0.4, step: 0.01 };
  var RATIO_STEP = 0.05;

  function round(n) { return Math.round(n * 100) / 100; }

  function clamp(n, range) { return round(Math.max(range.min, Math.min(range.max, n))); }

  function values(box) {
    return { ratios: box.ratios.slice(), final: box.final, upRpm: box.upRpm,
      downRpm: box.downRpm || RC.transmission.DOWN_RPM, shiftTime: box.shiftTime };
  }

  /* the smallest share of its revs the engine keeps through an upshift */
  function tightest(ratios) {
    return ratios.slice(1).reduce(function (least, r, i) { return Math.min(least, r / ratios[i]); }, 1);
  }

  function ratioRange(box, ratios, i) {
    var min = box.ratios[i] * (1 - RATIO_SPAN), max = box.ratios[i] * (1 + RATIO_SPAN);
    if (i > 0) {
      min = Math.max(min, ratios[i - 1] * CLOSEST_STEP);
      max = Math.min(max, ratios[i - 1] - RATIO_GAP);
    }
    if (i < ratios.length - 1) {
      min = Math.max(min, ratios[i + 1] + RATIO_GAP);
      max = Math.min(max, ratios[i + 1] / CLOSEST_STEP);
    }
    return { min: Math.ceil(min * 100 - 1e-6) / 100, max: Math.floor(max * 100 + 1e-6) / 100,
      step: RATIO_STEP };
  }

  function limits(box, v, key, i) {
    if (key === 'ratios') return ratioRange(box, v.ratios, i);
    if (key === 'final') return FINAL;
    if (key === 'shiftTime') return TIME;
    if (key === 'upRpm') {
      return { min: UP.min, max: RC.transmission.REDLINE - REDLINE_MARGIN, step: UP.step };
    }
    var lands = v.upRpm * tightest(v.ratios) - HUNT_MARGIN;
    return { min: DOWN.min, step: DOWN.step,
      max: Math.min(DOWN.max, Math.floor(lands / DOWN.step) * DOWN.step) };
  }

  function settled(box, v) {
    v.downRpm = clamp(v.downRpm, limits(box, v, 'downRpm'));
    return v;
  }

  function set(box, v, key, i, value) {
    var out = { ratios: v.ratios.slice(), final: v.final, upRpm: v.upRpm, downRpm: v.downRpm,
      shiftTime: v.shiftTime };
    var to = clamp(value, limits(box, out, key, i));
    if (key === 'ratios') out.ratios[i] = to;
    else out[key] = to;
    return settled(box, out);
  }

  function clean(box, saved) {
    var out = values(box), from = saved || {};
    function number(n) { return typeof n === 'number' && isFinite(n); }
    ['final', 'upRpm', 'downRpm', 'shiftTime'].forEach(function (key) {
      if (number(from[key])) out[key] = key === 'downRpm' ? from[key] : clamp(from[key], limits(box, out, key));
    });
    var ratios = from.ratios;
    if (Array.isArray(ratios) && ratios.length === box.ratios.length && ratios.every(number)) {
      /* first to top, each against the one before: together they were valid */
      var fits = ratios.every(function (r, i) {
        var own = box.ratios[i];
        return r >= own * (1 - RATIO_SPAN) - 0.01 && r <= own * (1 + RATIO_SPAN) + 0.01 &&
          (!i || r <= ratios[i - 1] - RATIO_GAP + 1e-6 && r >= ratios[i - 1] * CLOSEST_STEP - 0.01);
      });
      if (fits) out.ratios = ratios.slice();
    }
    return settled(box, out);
  }

  var made = new WeakMap();    /* saved values -> their box: asked every frame */

  function apply(box, saved) {
    var known = made.get(saved);
    if (known && known.sold === box) return known.tuned;
    var v = clean(box, saved), tuned = Object.assign({}, box, v);
    /* a shorter gear turns more of the engine into pull at the road */
    tuned.pull = v.ratios.map(function (r, i) {
      return r * v.final / (box.ratios[i] * box.final);
    });
    made.set(saved, { sold: box, tuned: tuned });
    return tuned;
  }

  return { values: values, limits: limits, set: set, clean: clean, apply: apply };
})();
