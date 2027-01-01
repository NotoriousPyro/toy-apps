/* Real Car — js/knockdown.js: what a tank goes through.
 *
 * RC.knockdown = {
 *   hit(hull, speed)  breaks what the hull { x, z, heading, hx, hz } overlaps:
 *                     lamp and signal poles and sidewalk props tip over, a
 *                     fence or guardrail loses a stretch, a timber wall gets
 *                     a hole. True when something gave way.
 *   inHull(hull, box) whether a box { x, z, cos, sin, hx, hz } overlaps it
 *   update(dt)        what was hit goes on falling
 *   reset()           everything stands again }
 */
window.RC = window.RC || {};
RC.knockdown = (function () {
  'use strict';

  var FLAT = 1.5, FALL = 0.7;       /* rad it ends at, s it takes */
  var GAP = 2.2;                    /* m, half the stretch a fence loses */
  var WEIGHT = 60000, PUNCH = 6;    /* kg; m/s it breaks a wall with, however slow */
  var PROPS = { signPost: 1, hydrant: 1, bollard: 1, litterBin: 1 };
  var RUNS = { fence: 'z', guardrail: 'x' };   /* the local axis they run along */
  var falling = [], undo = [];

  function axes(b) {
    return [[b.cos, -b.sin], [b.sin, b.cos]];
  }

  function inHull(hull, box) {
    var a = axes({ cos: Math.cos(hull.heading), sin: Math.sin(hull.heading) }), b = axes(box);
    var dx = box.x - hull.x, dz = box.z - hull.z;
    function along(u, v) { return Math.abs(u[0] * v[0] + u[1] * v[1]); }
    return a.concat(b).every(function (n) {
      return along([dx, dz], n) <= hull.hx * along(a[0], n) + hull.hz * along(a[1], n) +
        box.hx * along(b[0], n) + box.hz * along(b[1], n);
    });
  }

  /* the turn that lays something over towards (dx, dz) */
  function lay(dx, dz, arm) {
    var axis = new THREE.Vector3(dz, 0, -dx).normalize();
    /* a lamp's or signal's arm (heading arm) swings round as it falls, so
       that it ends flat on the ground, not stuck in it or up in the air */
    var swing = arm === undefined ? 0 : Math.atan2(dx, dz) - arm;
    swing -= Math.PI * Math.round(swing / Math.PI);
    return function (angle) {
      var q = new THREE.Quaternion().setFromAxisAngle(axis, angle);
      if (!swing) return q;
      return q.multiply(new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0), swing * Math.min(1, angle / FLAT)));
    };
  }

  function fall(apply) {
    falling.push({ apply: apply, t: 0 });
  }

  function standing(obj) {
    var at = obj.position.clone(), turned = obj.quaternion.clone();
    return function (q) {
      obj.position.copy(at);
      obj.quaternion.copy(q ? q.clone().multiply(turned) : turned);
      obj.updateMatrix();
      obj.updateMatrixWorld(true);
    };
  }

  function prop(obj, dx, dz) {
    var pose = standing(obj), turn = lay(dx, dz);
    obj.userData.down = true;
    fall(function (angle) { pose(turn(angle)); });
    undo.push(function () { delete obj.userData.down; pose(null); });
  }

  /* The run is taken out and put back as the parts left standing and the
     stretch that was hit, which falls. */
  function cut(obj, hull, dx, dz) {
    var make = obj.name === 'fence' ? RC.models.nature.fence : RC.models.street.guardrail;
    var axis = RUNS[obj.name], length = obj.userData.size[axis];
    obj.updateMatrixWorld(true);
    var at = obj.worldToLocal(new THREE.Vector3(hull.x, 0, hull.z))[axis];
    var from = Math.max(-length / 2, at - GAP), to = Math.min(length / 2, at + GAP);
    if (to <= from) return false;
    if (from + length / 2 < 1) from = -length / 2;
    if (length / 2 - to < 1) to = length / 2;
    var parts = [];
    function part(a, b) {
      if (b - a < 0.5) return null;
      var piece = make(b - a), middle = new THREE.Vector3();
      middle[axis] = (a + b) / 2;
      piece.position.copy(obj.localToWorld(middle));
      piece.rotation.y = obj.rotation.y;
      obj.parent.add(piece);
      piece.updateMatrixWorld(true);
      parts.push(piece);
      return piece;
    }
    part(-length / 2, from);
    part(to, length / 2);
    var hit = part(from, to);
    if (hit) {
      /* over sideways, not along its own run */
      var run = new THREE.Vector3();
      run[axis] = 1;
      run.applyQuaternion(obj.quaternion);
      var side = run.x * dz - run.z * dx < 0 ? -1 : 1;
      prop(hit, -run.z * side, run.x * side);
    }
    obj.userData.down = true;
    obj.visible = false;
    undo.push(function () {
      delete obj.userData.down;
      obj.visible = true;
      parts.forEach(function (p) { p.parent.remove(p); });
    });
    return true;
  }

  function wall(o, hull, dx, dz, speed) {
    var u = (hull.x - o.x) * o.cos - (hull.z - o.z) * o.sin;
    var v = (hull.x - o.x) * o.sin + (hull.z - o.z) * o.cos;
    u = Math.max(-o.hx, Math.min(o.hx, u));
    v = Math.max(-o.hz, Math.min(o.hz, v));
    var go = Math.max(Math.abs(speed), PUNCH);
    return RC.vehicleBreach.strike(o.obj,
      { x: o.x + u * o.cos + v * o.sin, z: o.z - u * o.sin + v * o.cos, nx: -dx, nz: -dz },
      { x: hull.x, z: hull.z, vx: dx * go, vz: dz * go, heading: hull.heading,
        hx: hull.hx, hz: hull.hz }, WEIGHT) !== null;
  }

  function hit(hull, speed) {
    var way = speed < 0 ? -1 : 1;
    var dx = -Math.sin(hull.heading) * way, dz = -Math.cos(hull.heading) * way;
    var broke = false, changed = false;
    RC.car.solidsNear(hull.x, hull.z, 7).forEach(function (o) {
      if (!inHull(hull, o)) return;
      var obj = o.obj;
      if (o.door && o.door.smash) {                    /* a garden boundary */
        if (o.door.smash(Infinity, dx, dz)) broke = true;
      } else if (o.key && typeof o.key === 'string' || obj && obj.userData.poles) {
        var tip = RC.world.tipPole(o.x, o.z);
        if (!tip) return;
        var turn = lay(dx, dz, tip.arm);
        fall(function (angle) { tip(turn(angle)); });
        broke = changed = true;
      } else if (!obj || obj.userData.down) {
        return;
      } else if (PROPS[obj.name]) {
        prop(obj, dx, dz);
        broke = changed = true;
      } else if (RUNS[obj.name]) {
        if (cut(obj, hull, dx, dz)) broke = changed = true;
      } else if (RC.vehicleBreach && !o.inner && wall(o, hull, dx, dz, speed)) {
        broke = true;
      }
    });
    if (changed) RC.car.refreshSolids();
    if (broke && RC.audio && RC.audio.crash) RC.audio.crash(0.6);
    return broke;
  }

  function update(dt) {
    falling = falling.filter(function (f) {
      f.t = Math.min(1, f.t + dt / FALL);
      f.apply(FLAT * f.t * f.t);
      return f.t < 1;
    });
  }

  function reset() {
    if (!undo.length && !falling.length) return;
    falling = [];
    while (undo.length) undo.pop()();
    if (RC.world.standPoles) RC.world.standPoles();
    RC.car.refreshSolids();
  }

  return { hit: hit, inHull: inHull, update: update, reset: reset };
})();
