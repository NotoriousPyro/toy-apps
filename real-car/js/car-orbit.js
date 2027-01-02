/* Real Car — the view circling a car: all the way round as often as he
 * likes, and back behind it, the short way, once he has left it alone.
 * And how far out it stands: two ends to pick between, and everything
 * between them on the wheel or a pinch.
 *
 * RC.carOrbit = { WAIT, turn(yaw, by), settle(value, idle, dt),
 *                 ends(size), clamp(d, ends) }
 *   turn    the angle after turning by `by`, kept within half a turn
 *   settle  a yaw or pitch offset on its way back: untouched until nothing
 *           has moved the view for WAIT ms
 *   ends    { near, far } in metres for a car of this userData.size: a
 *           longer car stands further off, so it fills the same picture
 *   clamp   a distance kept within those ends */
window.RC = window.RC || {};
RC.carOrbit = (function () {
  'use strict';

  var WAIT = 1500;        /* ms of quiet before the view goes back */
  var RATE = 3;           /* 1/s, eases in */
  var LEAST = 0.4;        /* rad/s, so that it arrives */

  /* The two ends of the chase distance, for a car of REFERENCE metres
     long; a longer car stands further off in the same proportion. */
  var NEAR = 4.5, FAR = 15, REFERENCE = 4.4;

  function ends(size) {
    var k = size && size.z ? Math.min(1.8, Math.max(0.75, size.z / REFERENCE)) : 1;
    return { near: NEAR * k, far: FAR * k };
  }

  function clamp(d, e) {
    return Math.min(e.far, Math.max(e.near, d));
  }

  function turn(yaw, by) {
    var a = yaw + by;
    return Math.atan2(Math.sin(a), Math.cos(a));
  }

  function settle(value, idle, dt) {
    if (idle < WAIT || !value) return value;
    var step = Math.max(Math.abs(value) * (1 - Math.exp(-RATE * dt)), LEAST * dt);
    return Math.abs(value) <= step ? 0 : value - (value > 0 ? step : -step);
  }

  return { WAIT: WAIT, turn: turn, settle: settle, ends: ends, clamp: clamp };
})();
