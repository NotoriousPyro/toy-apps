/* Real Car — js/models/road-detail.js: close-range depth for the kit cars'
 * atlas-only features.
 *
 * road-cars.js and street-variants.js draw lamps and grilles as flat
 * patches lying on the body skin; up close they read as stickers. The
 * helpers here give the same patches relief — a dark surround with a lens
 * domed out of it, a frame standing proud round a grille seated below it —
 * while every triangle still lands in the same merged parts, so draw
 * calls, geometry sharing between cars of a kind and the far LOD are
 * untouched.
 *
 * RC.models.roadDetail = { lampUnit, grilleUnit }
 *   lampUnit(skin, lensPart, trimPart, s0, s1, y0, y1, art, o)
 *     the lens patch (art) into lensPart, its dark surround into trimPart
 *     (pass the same part for both when the lens is not emissive).
 *   grilleUnit(skin, part, s0, s1, y0, y1, art, o)
 *     frame and grille together into part.
 * s0, s1, y0, y1 are exactly what Skin.patch takes (places on the
 * outline, heights in meters, each a number or a function); o carries
 * patch options plus grow [ds, dy], lift (frame or lens edge height),
 * bow (lens dome) and seat (grille height below the frame).
 *
 * Loaded before road-cars.js. Without it the kit keeps its flat patches.
 * Needs three.js only through the skin and part objects it is given. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.roadDetail = (function () {
  'use strict';

  function call(f, t) { return typeof f === 'function' ? f(t) : f; }

  /* the patch range grown by [ds, dy]: s in outline places (clamped at
   * the middle of the nose or tail, where the mirrored halves meet), y
   * in meters. Numbers stay numbers, functions stay functions. */
  function grown(s0, s1, y0, y1, ds, dy) {
    function wrap(f, d, lo) {
      return typeof f === 'function' ? function (t) { return Math.max(lo, call(f, t) + d); }
        : Math.max(lo, f + d);
    }
    return [wrap(s0, -ds, 0), wrap(s1, ds, 0), wrap(y0, -dy, -1e9), wrap(y1, dy, -1e9)];
  }

  /* f + d, keeping functions functions */
  function plus(f, d) {
    return typeof f === 'function' ? function (t) { return call(f, t) + d; } : f + d;
  }

  function options(o, cols, rows) {
    o = Object.assign({}, o);
    o.cols = Math.max(o.cols || 6, cols);
    o.rows = Math.max(o.rows || 2, rows);
    return o;
  }

  /* A lamp: a dark surround grown round the lens, and the lens itself
   * domed out of the surround — its edges just above the surround, its
   * middle higher still, so the unit reads as glass sitting in a housing
   * instead of a picture on the paint. */
  function lampUnit(skin, lensPart, trimPart, s0, s1, y0, y1, art, o) {
    o = o || {};
    var grow = o.grow || [0.15, 0.012], base = o.lift === undefined ? 0.008 : o.lift,
      bow = o.bow === undefined ? 0.010 : o.bow;
    var g = grown(s0, s1, y0, y1, grow[0], grow[1]);
    if (trimPart === undefined) trimPart = lensPart;
    var so = options(o, 6, 2);
    so.lift = Math.max(0.002, base - 0.002);   /* flush dark border, under the lens edges */
    skin.patch(trimPart, g[0], g[1], g[2], g[3], 'gap', so);
    var lo = options(o, 6, 4);
    lo.lift = function (u, v) {
      return base + bow * Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
    };
    skin.patch(lensPart, s0, s1, y0, y1, art, lo);
  }

  /* A grille: four dark strips framing the opening, standing proud of the
   * skin, and the grille itself seated below the frame top — the opening
   * reads as a recess with a surround rather than a black rectangle.
   * Strips, not a grown patch: a solid grown patch would cover the
   * recessed grille it frames. */
  function grilleUnit(skin, part, s0, s1, y0, y1, art, o) {
    o = o || {};
    var grow = o.grow || [0.15, 0.014], frame = o.lift === undefined ? 0.012 : o.lift,
      seat = o.seat === undefined ? 0.004 : o.seat;
    var g = grown(s0, s1, y0, y1, grow[0], grow[1]);
    var fo = options(o, 6, 1);
    fo.lift = frame;
    skin.patch(part, g[0], g[1], y1, plus(y1, grow[1]), 'gap', fo);   /* top */
    skin.patch(part, g[0], g[1], plus(y0, -grow[1]), y0, 'gap', fo);   /* bottom */
    skin.patch(part, g[0], s0, y0, y1, 'gap', fo);                     /* left */
    skin.patch(part, s1, g[1], y0, y1, 'gap', fo);                     /* right */
    var go = options(o, 6, 2);
    go.lift = seat;
    skin.patch(part, s0, s1, y0, y1, art, go);
  }

  return { lampUnit: lampUnit, grilleUnit: grilleUnit };
})();
