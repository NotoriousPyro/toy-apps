/* Real Car — js/vehicle-respawn.js: vehicles somebody used and walked away
 * from. One left empty for five minutes of play, as a wreck or away from
 * where it belongs, is cleared: an aircraft or a car of the map stands at its
 * usual spot again, whole; a car taken out of traffic and the army's tank are
 * simply gone. Coming near it starts the five minutes again, and nothing
 * happens to it while it is in view. His own car and bought cars stay.
 *
 * In a LAN game the host looks after all that others can see
 * (lan/vehicle-respawn.js).
 *
 * RC.vehicleRespawn = { update(dt), reset() } */
window.RC = window.RC || {};
RC.vehicleRespawn = (function () {
  'use strict';

  var LIMIT = 300;          /* s */
  var NEAR = 30;            /* m: somebody this close has not left it */
  var CLEAR = 8;            /* m round its spot with nobody and nothing on it */
  var STEP = 1;

  var left = new Map();     /* by vehicle: s it has been left */
  var since = 0;

  function flat(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }

  /* how far anything can be made out just now: the camera's reach, less in
     fog or falling weather; from an aeroplane that is most of the town */
  function sight() {
    var camera = RC.camera && RC.camera.camera;
    var fog = RC.core && RC.core.scene && RC.core.scene.fog;
    return Math.min(camera && camera.far || 2200, fog && fog.far || Infinity);
  }

  function lan() { return RC.lan && RC.lan.id ? RC.lan : null; }

  function people() {
    var list = [RC.player.state.pos];
    if (lan() && RC.lanMotion) {
      lan().peers.forEach(function (id) {
        var at = RC.lanMotion.player(id);
        if (at) list.push(at);
      });
    }
    return list;
  }

  /* in view here, or of a friend in a LAN game */
  function visible(at) {
    if (lan() && RC.lanRespawn && RC.lanRespawn.watched(at)) return true;
    var camera = RC.camera && RC.camera.camera;
    if (!camera || camera.position.distanceTo(at) > sight()) return false;
    camera.updateMatrixWorld();
    var view = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    return new THREE.Frustum().setFromProjectionMatrix(view)
      .intersectsSphere(new THREE.Sphere(new THREE.Vector3(at.x, at.y + 1, at.z), 5));
  }

  function taken(spot, own) {
    function on(p) { return !!p && flat(p, spot) < CLEAR; }
    if (people().some(on)) return true;
    var others = (RC.traffic && RC.traffic.vehicles || []).slice();
    if (RC.car && RC.car.mesh && RC.car.mesh.visible) others.push(RC.car.mesh.position);
    (RC.player.props || []).forEach(function (p) { if (p.mesh !== own && !p.away) others.push(p.mesh.position); });
    RC.flight.crafts().forEach(function (c) { if (c.mesh !== own) others.push(c.mesh.position); });
    return others.some(on);
  }

  /* what stands about that could be cleared: { key, at, home, busy, clear } */
  function abandoned() {
    var out = [], net = lan() && RC.lanRespawn, guest = lan() && lan().role !== 'host';
    if (!guest) {
      RC.flight.crafts().forEach(function (c, i) {
        var at = c.mesh.position;
        if (!c.burnt && at.distanceTo(c.home) < 3) return;
        out.push({ key: c, at: at, home: c.home,
          busy: c === RC.flight.craft || !!c.remote || !!c.mesh.userData.aiPilot,
          clear: function () {
            RC.flight.stand(c);
            if (lan() && RC.lanAircraft) RC.lanAircraft.retired(i);
          } });
      });
    }
    /* the host also returns what a friend's doings left lying in the town */
    (RC.player.unattended ? RC.player.unattended(!!net && !guest) : []).forEach(function (v) {
      if (net && net.hidden(v.mesh)) return;
      /* an ambulance job may be waiting for the standby one */
      var job = v.entry && v.entry.standby && RC.ambulanceJobs && RC.ambulanceJobs.active;
      out.push({ key: v.mesh, at: v.mesh.position, home: v.entry, busy: !!job,
        clear: function () {
          if (net) net.cleared(v.mesh);
          RC.player.retire(v);
          if (v.entry && lan() && RC.lanState) RC.lanState.retired(v.entry);
        } });
    });
    var drive = RC.tankDrive, tank = drive && drive.tank;
    if (tank && !guest) {
      out.push({ key: tank, at: tank.group.position, home: null, busy: drive.active(), clear: drive.retire });
    }
    return net ? out.concat(net.left()) : out;
  }

  function update(dt) {
    since += dt;
    if (since < STEP) return;
    var step = since;
    since = 0;
    var still = new Map(), who = people();
    abandoned().forEach(function (v) {
      var used = v.busy || who.some(function (p) { return flat(p, v.at) < NEAR; });
      var time = used ? 0 : (left.get(v.key) || 0) + step;
      if (time >= LIMIT && !visible(v.at) && !(v.home && (visible(v.home.y === undefined ?
          { x: v.home.x, y: 0, z: v.home.z } : v.home) || taken(v.home, v.key.mesh || v.key)))) {
        v.clear();
        return;
      }
      still.set(v.key, time);
    });
    left = still;
  }

  function reset() {
    left = new Map();
    since = 0;
  }

  return { update: update, reset: reset, sight: sight };
})();
