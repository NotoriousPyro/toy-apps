/* Real Car — how much translucent smoke one view may cost. What a slow
 * graphics chip pays for is every pixel of every layer, so the limit is in
 * screenfuls: a puff that fills the view costs one.
 *
 * RC.smokeBudget = { LIMITS, allot(level, share, camera) -> view }
 *   level  RC.effectsQuality.particles: 0 off, 1 low, 2 high
 *   share  this source's part of the level's limit, 0..1
 *   view   { take(x, y, z, radius) -> 0..1, newest(list, sphere) -> fits,
 *          used, count }: how strongly to draw that puff; 0 for one out of
 *          sight or over the limit. Ask for what matters most first.
 *          newest() asks for a list kept oldest first from its end, so a new
 *          burst shows and the fading ones give way; sphere(puff) is
 *          [x, y, z, radius], or null for one that costs nothing.
 * Sources ask through RC.effectsQuality.smoke(share, camera).
 *
 * Burning cars and houses are drawn sheet by sheet, and share their detail:
 * .column(danger) -> { x, z, danger }, one per fire or wreck; keep x and z
 *   where it stands. .drop(column) when it is gone; .columns() counts them.
 * .detail(column, camera) -> { flame, smoke }, 0..1 of its own sheets: all of
 *   them for the nearest that still threatens, less for each one after, little
 *   smoke where another column stands in the same spot, none far off. */
window.RC = window.RC || {};
RC.smokeBudget = (function () {
  'use strict';

  var LIMITS = [{ screens: 0, puffs: 0 }, { screens: 4.5, puffs: 200 }, { screens: 12, puffs: 520 }];

  function allot(level, share, camera) {
    var screens = LIMITS[level].screens * share, puffs = Math.round(LIMITS[level].puffs * share);
    var m = null, tanX = 1, tanY = 1;
    if (camera) {
      camera.updateMatrixWorld();
      m = camera.matrixWorldInverse.copy(camera.matrixWorld).invert().elements;
      tanY = Math.tan(camera.fov * Math.PI / 360) / (camera.zoom || 1);
      tanX = tanY * camera.aspect;
    }
    /* the part of -1..1 that c ± h covers */
    function span(c, h) { return Math.max(0, Math.min(1, c + h) - Math.max(-1, c - h)); }
    var view = {
      used: 0, count: 0,
      take: function (x, y, z, radius) {
        if (view.count >= puffs || view.used >= screens) return 0;
        var area = 0;
        if (m) {
          var depth = -(m[2] * x + m[6] * y + m[10] * z + m[14]);
          if (depth <= 0) return 0;
          var near = Math.max(depth, radius * 0.5);
          area = span((m[0] * x + m[4] * y + m[8] * z + m[12]) / (near * tanX), radius / (near * tanX)) *
            span((m[1] * x + m[5] * y + m[9] * z + m[13]) / (near * tanY), radius / (near * tanY)) / 4;
          if (area <= 0) return 0;
        }
        /* the one that reaches the limit comes in part, so none pops */
        var fit = area > 0 ? Math.min(1, (screens - view.used) / area) : 1;
        view.used += area * fit;
        view.count++;
        return fit;
      },
      newest: function (list, sphere) {
        var fits = new Array(list.length);
        for (var i = list.length - 1; i >= 0; i--) {
          var s = sphere(list[i]);
          fits[i] = s ? view.take(s[0], s[1], s[2], s[3]) : 1;
        }
        return fits;
      }
    };
    return view;
  }

  var FULL = 60, GONE = 320, SAME = 2.5;    /* m */
  var columns = [];

  function column(danger) {
    var c = { x: 0, z: 0, danger: !!danger };
    columns.push(c);
    return c;
  }

  function drop(c) {
    var i = columns.indexOf(c);
    if (i >= 0) columns.splice(i, 1);
  }

  function detail(c, camera) {
    if (!camera) return { flame: 1, smoke: 1 };
    var eye = camera.position;
    function far(o) { return Math.hypot(o.x - eye.x, o.z - eye.z); }
    var mine = far(c), index = columns.indexOf(c), rank = 0, merged = false;
    if (mine > GONE) return { flame: 0, smoke: 0 };
    for (var i = 0; i < columns.length; i++) {
      var o = columns[i], d = far(o);
      if (o === c || d > GONE) continue;
      if (o.danger !== c.danger ? !o.danger : d > mine || d === mine && i > index) continue;
      rank++;
      if (Math.hypot(o.x - c.x, o.z - c.z) < SAME) merged = true;
    }
    var share = 1 / (1 + 0.7 * rank) * Math.min(1, FULL / mine);
    return { flame: share, smoke: merged ? share * 0.25 : share };
  }

  /* n sheets at that share, not under `least` of them while any are drawn */
  function part(n, share, least) {
    return share > 0 ? Math.max(Math.min(least, n), Math.ceil(n * share)) : 0;
  }

  return { LIMITS: LIMITS, allot: allot, column: column, drop: drop, detail: detail, part: part,
    columns: function () { return columns.length; } };
})();
