/* Real Car — what the warhead's flash does to every vehicle within its
 * central blast (warhead-impact.js): a wreck at once, with no burn and no
 * explosion of its own. Wrecking is immediate; the charred look follows a few
 * cars a frame, the nearest first, and only the nearest of all keep smoking.
 * In a LAN game the host wrecks the town's cars and a guest the one he drives.
 *
 * RC.warheadVehicles = { update(), reset(), state: { waiting } } */
window.RC = window.RC || {};
RC.warheadVehicles = (function () {
  'use strict';

  var PER_FRAME = 4;           /* wrecks charred a frame */
  var SMOKING = 8;             /* wrecks of one blast that smoke on */
  var waiting = [];            /* { root, plain } still to be charred */

  /* every car there is, each once */
  function vehicles(own) {
    var ps = RC.player && RC.player.state;
    var list = [ps && ps.car && ps.car.mesh || RC.car.mesh];
    if (!own) {
      list = list.concat(RC.car.health.all(), RC.car.mesh,
        ((RC.traffic && RC.traffic.vehicles) || []).map(function (v) { return v.mesh; }),
        ((RC.player && RC.player.props) || []).map(function (p) { return p.mesh; }),
        RC.tankDamage ? RC.tankDamage.hulls() : []);
    }
    return list.filter(function (root, i) {
      return root && root.parent && root.visible && list.indexOf(root) === i;
    });
  }

  function source(event) {
    var wrecked = [];
    return vehicles(event.own).map(function (root) {
      var p = root.getWorldPosition(new THREE.Vector3());
      /* a tank is long: its nearest point counts */
      var at = root.userData.near ? root.userData.near(event.at) : { x: p.x, y: p.y + 0.8, z: p.z };
      return { at: at, die: function () {
        if (!RC.car.health.wreck(root)) return;
        wrecked.push({ root: root, d: Math.hypot(at.x - event.at.x, at.z - event.at.z) });
        queue(wrecked);
      } };
    });
  }

  /* this blast's wrecks, behind what is still waiting from others */
  function queue(wrecked) {
    waiting = waiting.filter(function (w) { return w.of !== wrecked; });
    wrecked.slice().sort(function (a, b) { return a.d - b.d; }).forEach(function (w, i) {
      waiting.push({ of: wrecked, root: w.root, plain: i >= SMOKING });
    });
  }

  function update() {
    waiting.splice(0, PER_FRAME).forEach(function (w) {
      RC.car.health.dress(w.root, { plain: w.plain });
    });
  }

  if (RC.warheadImpact) RC.warheadImpact.add(source);

  return { update: update, reset: function () { waiting = []; },
    get state() { return { waiting: waiting.length }; } };
})();
