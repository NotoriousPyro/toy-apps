/* Real Car — how the warhead's dust meets the town: the front goes round the
 * buildings in its way instead of through them, comes on thinner behind them,
 * and dust stands up where one comes down.
 *
 * RC.warheadDust = { start(at), stop(), bend(angle, out, t, seed),
 *                    plumes(t, eddies, add) }
 * bend    where a puff of the front is, `out` m along `angle` from the blast:
 *         { x, z, lift (m over the street), share (of its dust) }
 * plumes  add(x, y, z, size, alpha, seed) for each puff over a collapse; y is
 *         over the street */
window.RC = window.RC || {};
RC.warheadDust = (function () {
  'use strict';

  var REACH = 500;               /* m, buildings further off are not looked at */
  var WAKE = 35;                 /* m behind a building it takes to close again */
  var SHADE = 0.45;              /* of the dust gets on past a building */
  var PLUMES = 32, RISES = 9;    /* one budget for all collapses; s each lasts */
  var LAG = 22;                  /* m it loses going round one */
  var origin = null, blocks = [], plumes = [];
  var ways = new Map();          /* angle -> the first building out that way */

  function start(at) {
    origin = { x: at.x, z: at.z };
    plumes = [];
    ways.clear();
    var registry = RC.buildingRegistry;
    blocks = registry ? registry.near(new THREE.Vector3(at.x, at.y || 0, at.z), REACH).map(function (entry) {
      return entry.box;
    }) : [];
  }

  function stop() {
    origin = null;
    blocks = [];
    plumes = [];
    ways.clear();
  }

  /* the first building on the way out along (dx, dz), however far */
  function inWay(dx, dz) {
    var first = null;
    for (var i = 0; i < blocks.length; i++) {
      var box = blocks[i], enter = 0, leave = Infinity;
      [[origin.x, dx, box.min.x, box.max.x], [origin.z, dz, box.min.z, box.max.z]].forEach(function (axis) {
        var a = (axis[2] - axis[0]) / (axis[1] || 1e-9), b = (axis[3] - axis[0]) / (axis[1] || 1e-9);
        enter = Math.max(enter, Math.min(a, b));
        leave = Math.min(leave, Math.max(a, b));
      });
      /* a blast inside a building is not shut in by it */
      if (enter > 0 && enter < leave && (!first || enter < first.enter)) {
        first = { enter: enter, leave: leave, box: box };
      }
    }
    return first;
  }

  function bend(angle, out, t, seed) {
    var dx = Math.cos(angle), dz = Math.sin(angle);
    var here = { x: origin.x + dx * out, z: origin.z + dz * out, lift: 0, share: 1 };
    var hit = ways.get(angle);
    if (hit === undefined) ways.set(angle, hit = inWay(dx, dz));
    if (!hit || hit.enter >= out) return here;
    var box = hit.box;
    /* to the nearer side of it, across the way it was going */
    var across = ((box.min.x + box.max.x) / 2 - origin.x) * -dz + ((box.min.z + box.max.z) / 2 - origin.z) * dx;
    var half = (Math.abs(dz) * (box.max.x - box.min.x) + Math.abs(dx) * (box.max.z - box.min.z)) / 2;
    var side = (across > 0 ? -1 : 1) * Math.max(0, half - Math.abs(across));
    var past = Math.max(0, out - hit.leave), closing = Math.exp(-past / WAKE);
    var depth = hit.leave - hit.enter || 1, over = Math.max(0, Math.min(1, (out - hit.enter) / depth));
    var lag = Math.min(LAG, out - hit.enter) * closing;
    here.x += -dz * side * closing - dx * lag;
    here.z += dx * side * closing - dz * lag;
    /* it climbs the face it strikes and settles again behind */
    here.lift = Math.min(box.max.y - box.min.y, 14) * (past ? closing : over);
    here.share = SHADE + (1 - SHADE) * (1 - closing) * 0.6;
    return here;
  }

  function plumesAt(t, eddies, add) {
    plumes.forEach(function (p) {
      if (p.t === null) p.t = t;
      var age = (t - p.t) / RISES;
      if (age >= 1) return;
      for (var i = 0; i < 3; i++) {
        var seed = p.seed + i * 13.7, swirl = eddies ? 2.5 * Math.sin(t * 1.7 + seed) : 0;
        var size = p.size * (0.5 + age) * (1 - 0.15 * i);
        add(p.x + Math.cos(seed) * p.size * 0.5 + swirl, p.y * (1 - age) + size * 0.4 + 9 * age * i,
          p.z + Math.sin(seed) * p.size * 0.5 - swirl, size, 0.7 * Math.min(1, age * 8) * (1 - age), seed);
      }
    });
  }

  function collapsed(event) {
    var d = event.detail;
    if (!origin || !d.bays.length || plumes.length >= PLUMES) return;
    var x = 0, z = 0;
    d.bays.forEach(function (b) { x += (b.x0 + b.x1) / 2; z += (b.z0 + b.z1) / 2; });
    var at = d.body.localToWorld(new THREE.Vector3(x / d.bays.length, 0, z / d.bays.length));
    plumes.push({ x: at.x, z: at.z, y: 3 * d.level, t: null, seed: at.x * 7.1 + at.z,
      size: 5 + Math.min(7, Math.sqrt(d.bays.length) * 2) });
  }

  if (window.addEventListener) window.addEventListener('rc:structure-removed', collapsed);

  return { start: start, stop: stop, bend: bend, plumes: plumesAt };
})();
