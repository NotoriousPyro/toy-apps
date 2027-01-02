/* Real Car — js/building-restoration.js: a building left alone for five
 * minutes of play stands whole again, with its glass, furniture and walls,
 * and what lay about it is gone. Each building keeps its own time. It waits
 * while anybody could watch it happen or is in the way, and a wrecked town
 * comes back one building at a time. In a LAN game the host decides.
 *
 * RC.buildingRestoration = { touch(body), update(dt), restore(body), clear() }
 * touch    building-damage.js, army-bunker.js: this one has just been harmed;
 *          what mends by its own plan has that as userData.mend()
 * restore  now, whoever looks; false when nothing of it was broken */
window.RC = window.RC || {};
RC.buildingRestoration = (function () {
  'use strict';

  var QUIET = 300;        /* s without harm */
  var LOOK = 1;           /* s between looks for one that is due */
  var FRIEND = 80;        /* m: where a friend looks is not known here */
  var AROUND = 6;         /* m beyond its walls: its rubble, marks and fires */
  var CLEAR = 2;          /* m beyond its walls that must be empty */

  var harmed = new Map();  /* body -> the clock at its last harm */
  var clock = 0, next = 0;

  function touch(body) { harmed.set(body, clock); }

  /* is (x, z) on the building, or within m of its walls? */
  function on(body, x, z, m) {
    var at = body.worldToLocal(new THREE.Vector3(x, body.position.y, z));
    var size = body.userData.size, plan = body.userData.plan;
    var xs = plan ? plan.outline.map(function (c) { return c[0]; }) : [-size.x / 2, size.x / 2];
    var zs = plan ? plan.outline.map(function (c) { return c[1]; }) : [-size.z / 2, size.z / 2];
    return at.x > Math.min.apply(null, xs) - m && at.x < Math.max.apply(null, xs) + m &&
      at.z > Math.min.apply(null, zs) - m && at.z < Math.max.apply(null, zs) + m;
  }

  /* how far anything can be made out just now: the camera's reach, less in
     fog or falling weather — vehicle-respawn.js sight(), the same measure
     the vehicles use. The old fixed 420 m was the fog of the day; in clear
     air a ruin 500-1500 m off is plainly visible and must wait. */
  function sight() {
    if (RC.vehicleRespawn && typeof RC.vehicleRespawn.sight === 'function') {
      return RC.vehicleRespawn.sight();
    }
    var camera = RC.camera && RC.camera.camera;
    var fog = RC.core && RC.core.scene && RC.core.scene.fog;
    return Math.min(camera && camera.far || 1600, fog && fog.far || Infinity);
  }

  function seen(body) {
    var camera = RC.camera.camera, size = body.userData.size;
    var middle = body.getWorldPosition(new THREE.Vector3());
    var high = size.height || 5;
    middle.y += high / 2;
    var radius = Math.hypot(size.x, high, size.z) / 2 + AROUND;
    if (camera.position.distanceTo(middle) - radius > sight()) return false;
    camera.updateMatrixWorld();
    var view = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    return view.intersectsSphere(new THREE.Sphere(middle, radius));
  }

  /* everybody and every vehicle, as {x, z} */
  function about(body) {
    var list = [], at = body.getWorldPosition(new THREE.Vector3()), size = body.userData.size;
    var ps = RC.player.state;
    list.push(ps.mode === 'driving' ? RC.car.state.pos : ps.pos, RC.car.state.pos);
    [RC.traffic && RC.traffic.vehicles, RC.traffic && RC.traffic.wrecks,
      RC.police && RC.police.roadblocks, RC.player.props].forEach(function (vehicles) {
      (vehicles || []).forEach(function (v) { if (v.mesh && v.mesh.parent) list.push(v.mesh.position); });
    });
    /* the army's tanks, and one he took and left */
    ((RC.armyResponse && RC.armyResponse.units) || []).concat(RC.tankDrive || [])
      .forEach(function (u) { if (u.tank) list.push(u.tank.state.pos); });
    /* and what friends drive or have left standing */
    if (RC.lanVehicles) RC.lanVehicles.meshes(function (mesh) { list.push(mesh.position); });
    if (RC.lanTanks) RC.lanTanks.tanks().forEach(function (t) { list.push(t.state.pos); });
    if (RC.pedestrians) {
      RC.pedestrians.near(at.x, at.z, Math.hypot(size.x, size.z) / 2 + CLEAR).forEach(function (w) {
        list.push(w.root ? w.root.position : w);
      });
    }
    return list;
  }

  function friends() {
    var lan = RC.lan;
    if (!lan || !lan.id || !RC.lanMotion) return [];
    return lan.peers.map(function (id) { return RC.lanMotion.player(id); }).filter(Boolean);
  }

  function wanted(body) {
    if (RC.buildingDamage.busy(body) || seen(body)) return false;
    var at = body.getWorldPosition(new THREE.Vector3());
    return !about(body).some(function (p) { return p && on(body, p.x, p.z, CLEAR); }) &&
      !friends().some(function (p) { return Math.hypot(p.x - at.x, p.z - at.z) < FRIEND; });
  }

  /* what the damage left in the street and on the walls goes with it */
  function sweep(body) {
    function near(p) { return on(body, p.x, p.z, AROUND); }
    if (RC.car.sweepMarks) RC.car.sweepMarks(near);
    if (RC.blast && RC.blast.sweep) RC.blast.sweep(near);
    if (RC.impactDebris && RC.impactDebris.sweep) RC.impactDebris.sweep(near);
    if (RC.warheadWave && RC.warheadWave.sweep) RC.warheadWave.sweep(near);
  }

  function restore(body) {
    harmed.delete(body);
    var mend = body.userData.mend;
    if (!(mend ? mend() : RC.buildingDamage.restore(body))) return false;
    sweep(body);
    return true;
  }

  function update(dt) {
    clock += dt;
    if (clock < next || (RC.lan && RC.lan.id && RC.lan.role === 'guest')) return;
    next = clock + LOOK;
    /* one a look, the longest quiet first */
    var due = Array.from(harmed).filter(function (e) { return clock - e[1] >= QUIET; })
      .sort(function (a, b) { return a[1] - b[1]; });
    for (var i = 0; i < due.length; i++) {
      if (!wanted(due[i][0])) continue;
      RC.buildingRestoration.restore(due[i][0]);   /* lan/state.js tells the friends */
      return;
    }
  }

  function clear() { harmed.clear(); clock = next = 0; }

  return { touch: touch, update: update, restore: restore, clear: clear };
})();
