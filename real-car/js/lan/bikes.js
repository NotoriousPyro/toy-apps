/* Real Car — the motorbike in a LAN game: friends see who rides it.
 *
 * There is one motorbike in the town. While a friend rides it, their copy
 * (vehicles.js) is drawn with them astride, leaning into the turns, and our
 * own parked one is put away. Where they get off, ours stands.
 *
 * RC.lanBikes = { init(), update(dt) } — update after lanVehicles and the
 * walking figures (world.js). */
window.RC = window.RC || {};
RC.lanBikes = (function () {
  'use strict';

  var riders = {};          /* by seat: { heading, lean } */
  var away = false;         /* our parked bike is put away */

  function entry() { return RC.motorbike.entry; }

  function dismount(id) {
    delete riders[id];
    var a = RC.lanWorld.avatar(id);
    if (a) RC.player.unseatRider(a.root, a.rig);
  }

  function bring(spot) {
    var e = entry();
    away = false;
    RC.player.stow(e.x, e.z, false);
    if (spot) RC.player.lay(e.x, e.z, spot.x, spot.z, spot.h, 0);
  }

  function sit(id, mesh, dt) {
    var r = riders[id] || (riders[id] = { heading: mesh.rotation.y, lean: 0 });
    var turn = mesh.rotation.y - r.heading;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn)) / Math.max(dt, 0.001);
    r.heading = mesh.rotation.y;
    /* into the turn: heading grows to the left, and so does the lean */
    var want = Math.max(-0.32, Math.min(0.32, turn * 0.4));
    r.lean += (want - r.lean) * Math.min(1, dt * 6);
    r.spot = { x: mesh.position.x, z: mesh.position.z, h: mesh.rotation.y };
    var lean = mesh.userData.lean || mesh;
    lean.rotation.z = r.lean;
    if (mesh.userData.kickstand) mesh.userData.kickstand.visible = false;
    var a = RC.lanWorld.avatar(id);
    if (!a) return;
    /* off with whatever he did on foot: the gun in his hand, a crouch */
    RC.lanArms.restore(a);
    a.fight.restore();
    a.crouch.restore();
    RC.player.seatRider(a.root, a.rig, lean);
    a.root.visible = a.label.visible = true;
    a.shadow.visible = false;
    a.label.position.set(mesh.position.x, mesh.position.y + 2.05, mesh.position.z);
  }

  function update(dt) {
    if (!RC.lan.id) return;
    var ridden = {}, any = false;
    RC.lanVehicles.bikes().forEach(function (b) {
      if (b.driven) {
        ridden[b.driver] = any = true;
        sit(b.driver, b.mesh, dt);
        return;
      }
      /* got off, or it burnt: our own bike takes the copy's place */
      var spot = { x: b.mesh.position.x, z: b.mesh.position.z, h: b.mesh.rotation.y };
      if (riders[b.driver]) dismount(b.driver);
      bring(spot);
      if (b.burnt) RC.player.burn(entry().x, entry().z);
      RC.lanVehicles.forget(b.driver);
    });
    Object.keys(riders).forEach(function (id) { if (!ridden[id]) dismount(Number(id)); });
    if (any && !away) away = RC.player.stow(entry().x, entry().z, true);
    else if (!any && away) bring(null);
  }

  function init() {
    var lan = RC.lan;
    lan.define('bikeat', { valid: function (d) {
      return Array.isArray(d) && d.length === 3 && d.every(function (v) {
        return Number.isInteger(v) && Math.abs(v) <= 200000;
      }) ? d : null;
    } });
    lan.on('bikeat', function (d, from) {
      if (lan.role === 'guest' && from === 1) bring({ x: d[0] / 100, z: d[1] / 100, h: d[2] / 1000 });
    });
    /* a late friend is told where it was left */
    lan.on('join', function (id) {
      var at = RC.player.parkedAt(entry().x, entry().z);
      if (at) lan.send('bikeat', [Math.round(at.x * 100), Math.round(at.z * 100), Math.round(at.h * 1000)], id);
    });
    lan.on('leave', function (id) {
      var r = riders[id];
      if (!r) return;
      dismount(id);
      bring(r.spot);          /* it stays where they were last seen on it */
    });
    lan.on('end', function () {
      Object.keys(riders).forEach(function (id) { dismount(Number(id)); });
      if (away) bring(null);
    });
  }

  return { init: init, update: update };
})();
