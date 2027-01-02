/* Real Car — the hospital's standby ambulance in a LAN game: there is one.
 *
 * While a friend drives it, their copy (vehicles.js) is what is seen here and
 * our own is put away, so none stays behind in the bay. Where they get out,
 * ours stands, to be taken by whoever comes next.
 *
 * RC.lanStandby = { init(), update(), restocked() } — update after
 * lanVehicles. restocked(): the host's stands in its bay again. */
window.RC = window.RC || {};
RC.lanStandby = (function () {
  'use strict';

  var driven = {};          /* by seat: where it was last seen with them */
  var away = false;         /* ours is put away */

  function entry() {
    return RC.data.parkedCars.filter(function (e) { return e.standby; })[0];
  }

  function bring(spot) {
    var e = entry();
    away = false;
    RC.player.stow(e.x, e.z, false);
    if (spot) RC.player.lay(e.x, e.z, spot.x, spot.z, spot.h, 0);
  }

  function update() {
    if (!RC.lan.id) return;
    var any = false;
    RC.lanVehicles.standby().forEach(function (c) {
      var spot = { x: c.mesh.position.x, z: c.mesh.position.z, h: c.mesh.rotation.y };
      if (c.driven) {
        driven[c.driver] = spot;
        any = true;
        return;
      }
      /* got out, or it burnt: our own takes the copy's place, at once where
         they said and not where the copy has glided to */
      delete driven[c.driver];
      bring(c.at);
      if (c.burnt) RC.player.burn(entry().x, entry().z);
      RC.lanVehicles.forget(c.driver);
    });
    var e = entry();
    if (any && !away) away = RC.player.stow(e.x, e.z, true);
    else if (!any && away) bring(null);
  }

  function restocked() {
    var net = RC.lan;
    if (net.id && net.role === 'host') net.send('ambulanceat', []);
  }

  function init() {
    var lan = RC.lan;
    lan.define('ambulanceat', { valid: function (d) {
      return Array.isArray(d) && (d.length === 0 || d.length === 3) && d.every(function (v) {
        return Number.isInteger(v) && Math.abs(v) <= 200000;
      }) ? d : null;
    } });
    lan.on('ambulanceat', function (d, from) {
      if (lan.role !== 'guest' || from !== 1) return;
      var e = entry();
      if (d.length) bring({ x: d[0] / 100, z: d[1] / 100, h: d[2] / 1000 });
      else RC.player.standBack(e.x, e.z);
    });
    /* a late friend is told where it was left */
    lan.on('join', function (id) {
      var e = entry(), at = RC.player.parkedAt(e.x, e.z);
      if (at) lan.send('ambulanceat', [Math.round(at.x * 100), Math.round(at.z * 100), Math.round(at.h * 1000)], id);
    });
    lan.on('leave', function (id) {
      var spot = driven[id];
      if (!spot) return;
      delete driven[id];
      bring(spot);          /* it stays where they were last seen in it */
    });
    lan.on('end', function () {
      driven = {};
      if (away) bring(null);
    });
  }

  return { init: init, update: update, restocked: restocked };
})();
