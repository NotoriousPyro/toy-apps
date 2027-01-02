/* Real Car — starting again in a LAN game, after death or arrest. The player's
 * own machine puts him back in his car on a spawn spot (police.js), far
 * from where he left it. It says so, so that the host does not take the
 * jump for a false report and send him back.
 *
 * RC.lanStartAgain = { init(), tell() }
 *
 * [x, z] in centimetres: where the car now stands. */
window.RC = window.RC || {};
RC.lanStartAgain = (function () {
  'use strict';

  var NEAR = 3;            /* m from a spawn spot */

  function valid(d) {
    return Array.isArray(d) && d.length === 2 && d.every(Number.isSafeInteger) ? d : null;
  }

  /* host: forget where this driver's car was, but only for a spawn spot */
  function allow(d, from) {
    var x = d[0] / 100, z = d[1] / 100;
    if (RC.data.pois.respawns.some(function (s) { return Math.hypot(s.x - x, s.z - z) <= NEAR; })) {
      RC.lanVehicles.startedAgain(from);
    }
  }

  function tell() {
    var lan = RC.lan;
    if (!lan || !lan.id) return;
    var p = RC.car.state.pos, d = [Math.round(p.x * 100), Math.round(p.z * 100)];
    if (lan.role === 'host') allow(d, 1);
    else lan.send('respawn', d);
  }

  function init() {
    RC.lan.define('respawn', { valid: valid });
    RC.lan.on('respawn', function (d, from) {
      if (RC.lan.role === 'host') allow(d, from);
    });
  }

  return { init: init, tell: tell };
})();
