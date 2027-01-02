/* Real Car — js/world/building-lod.js: which triangles of a block of distant
 * buildings (block-batches.js) reduced graphics can do without, and from how
 * far. Walls and roofs are broad and stay, so rooflines and colours hold;
 * trim strips and undersides go. Glass, pictured fronts and lit openings are
 * not touched. High scenery detail keeps everything.
 *
 * RC.buildingLod = { level(d, now) -> 0 | 1 | 2, keep(p, i, level) } */
window.RC = window.RC || {};
RC.buildingLod = (function () {
  'use strict';

  /* m from the camera (divided by its zoom) where levels 1 and 2 begin */
  var STARTS = { high: null, low: [220, 280], off: [170, 210] };
  var WIDTH = [0, 0.22, 0.6];   /* m: narrower triangles are trim at this level */
  var TALL = 4;                 /* m: a mast or column this high stays */
  var MARGIN = 10;              /* m either side of a start, against flicker */
  var starts = null;

  if (RC.graphicsQuality) RC.graphicsQuality.onChange(function (quality) { set(quality.scenery); });

  function set(fineness) { starts = STARTS[fineness] || null; }

  /* out beyond a start by the margin to simplify, back inside it to restore */
  function level(d, now) {
    if (!starts) return 0;
    var n = now || 0;
    while (n < starts.length && d > starts[n] + MARGIN) n++;
    while (n > 0 && d < starts[n - 1] - MARGIN) n--;
    return n;
  }

  /* is the triangle at p[i] .. p[i + 8] drawn at this level? */
  function keep(p, i, level) {
    if (!level) return true;
    var ux = p[i + 3] - p[i], uy = p[i + 4] - p[i + 1], uz = p[i + 5] - p[i + 2];
    var vx = p[i + 6] - p[i], vy = p[i + 7] - p[i + 1], vz = p[i + 8] - p[i + 2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    var twice = Math.hypot(nx, ny, nz);
    if (!twice || ny < -0.7 * twice) return false;          /* seen from below only */
    var longest = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz),
      Math.hypot(vx - ux, vy - uy, vz - uz));
    if (Math.max(Math.abs(uy), Math.abs(vy), Math.abs(vy - uy)) >= TALL) return true;
    return twice / longest >= WIDTH[level];
  }

  return { level: level, keep: keep, set: set };
})();
