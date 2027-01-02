/* Real Car — the vehicles left lying in a LAN game (../vehicle-respawn.js).
 * The host alone times those the others can see: the aircraft, the cars and
 * tanks of the map, and the car or tank each friend last left. It counts
 * everybody, and tells them what is gone so that all see the same. A guest
 * still times what only they can see, such as a car left before their last.
 * A dedicated city is its own host (lan-host/dedicated/vehicles.js).
 *
 * What is gone is named by whose it was and where it stood, so that word of
 * an old one never takes a newer one.
 *
 * RC.lanRespawn = { init(), host(), hidden(mesh), watched(at), left(),
 *                   cleared(mesh) }
 * left() is what the friends left, as ../vehicle-respawn.js lists it. */
window.RC = window.RC || {};
RC.lanRespawn = (function () {
  'use strict';

  var CAR = 0, TANK = 1;
  var AHEAD = 0.5;              /* the cosine of a friend's view */

  function lan() { return RC.lan && RC.lan.id ? RC.lan : null; }
  function host() { return !!lan() && lan().role === 'host'; }

  /* is it for this machine to leave that mesh alone? the host times it */
  function hidden(mesh) {
    return !!lan() && !host() && mesh === RC.lanVehicles.last();
  }

  /* does a friend have it before their eyes? */
  function watched(at) {
    return host() && lan().peers.some(function (id) {
      var p = RC.lanMotion.player(id);
      if (!p) return false;
      var dx = at.x - p.x, dz = at.z - p.z, far = Math.hypot(dx, dz);
      return far < RC.vehicleRespawn.sight() && far > 0 && (-Math.sin(p.h) * dx - Math.cos(p.h) * dz) / far > AHEAD;
    });
  }

  function tell(kind, seat, at, to) {
    lan().send('gone', [kind, seat, Math.round(at.x * 100), Math.round(at.z * 100)], to);
  }

  function left() {
    if (!host()) return [];
    var out = RC.lanVehicles.abandoned().map(function (v) {
      return { key: v.mesh, at: v.mesh.position, home: null, busy: false,
        clear: function () {
          var at = v.mesh.position.clone();
          RC.lanVehicles.retire(v.driver);
          tell(CAR, Number(v.driver), at);
        } };
    });
    (RC.lanTanks ? RC.lanTanks.abandoned() : []).forEach(function (t) {
      /* its owner discards it, and everybody hears that it is gone */
      out.push({ key: t.tank, at: t.tank.state.pos, home: null, busy: false,
        clear: function () { tell(TANK, t.seat, t.tank.state.pos, t.seat); } });
    });
    return out;
  }

  /* the host has cleared one of their own: the friends hold a copy of the last */
  function cleared(mesh) {
    if (!host() || mesh !== RC.lanVehicles.last()) return;
    RC.lanVehicles.retire(1);     /* or a friend who joins later is sent it */
    tell(CAR, 1, mesh.position);
  }

  function gone(d) {
    var kind = d[0], seat = d[1], x = d[2] / 100, z = d[3] / 100;
    function there(at) { return Math.hypot(at.x - x, at.z - z) < 3; }
    if (kind === TANK) {
      var tank = RC.tankDrive.tank;
      if (seat === lan().id && tank && there(tank.state.pos)) RC.tankDrive.retire();
      return;
    }
    if (seat !== lan().id) return RC.lanVehicles.retire(seat);
    RC.player.unattended().forEach(function (v) {
      if (there(v.mesh.position)) RC.player.retire(v);
    });
  }

  function init() {
    var net = RC.lan;
    net.define('gone', { valid: function (d) {
      return Array.isArray(d) && d.length === 4 && d.every(Number.isInteger) &&
        (d[0] === CAR || d[0] === TANK) && d[1] >= 1 && (net.dedicated ? d[1] <= 1e9 : d[1] <= 4) &&
        Math.abs(d[2]) <= 200000 && Math.abs(d[3]) <= 200000 ? d : null;
    } });
    net.on('gone', function (d, from) { if (lan() && !host() && from === 1) gone(d); });
  }

  return { init: init, host: host, hidden: hidden, watched: watched, left: left, cleared: cleared };
})();
