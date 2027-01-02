/* Real Car — the view circling a car: all the way round as often as he
 * likes, and back behind it, the short way, once he has left it alone.
 * And how far out it stands: two ends to pick between, and everything
 * between them on the wheel or a pinch; and how high, which follows.
 *
 * RC.carOrbit = { WAIT, turn(yaw, by), settle(value, idle, dt),
 *                 ends(size), clamp(d, ends), height(d, size) }
 *   turn    the angle after turning by `by`, kept within half a turn
 *   settle  a yaw or pitch offset on its way back: untouched until nothing
 *           has moved the view for WAIT ms
 *   ends    { near, usual, far } in metres for a car of this userData.size:
 *           a longer or taller car stands further off, so that all of it shows
 *   height  of the eye above the road at that distance: just over the
 *           roof, lower close in and a little higher far out
 *   clamp   a distance kept within those ends */
window.RC = window.RC || {};
RC.carOrbit = (function () {
  'use strict';

  var WAIT = 1500;        /* ms of quiet before the view goes back */
  var RATE = 3;           /* 1/s, eases in */
  var LEAST = 0.4;        /* rad/s, so that it arrives */

  /* The chase distance, for a car of REFERENCE metres long; a longer car
     stands further off in the same proportion. */
  var NEAR = 4.2, USUAL = 5.2, FAR = 10, REFERENCE = 4.4;
  var ROOF = 1.45;        /* m, a saloon's: nothing is framed lower than that */
  var OVER = 0.65;        /* m the eye is above the roof at the usual distance */
  var RISE = 0.18;        /* m up for each metre further out */
  var BACKED = 0.4;       /* and for each metre a wall pushes it past the near end */
  var TALL = 1.4;         /* m further off for each metre of roof above a saloon's */

  function scale(size) {
    return size && size.z ? Math.min(1.8, Math.max(0.75, size.z / REFERENCE)) : 1;
  }

  function roof(size) { return Math.max(ROOF, size && size.height || 0); }
  /* the eye is high over a tall car: from further off its tyres stay in */
  function back(size) { return (roof(size) - ROOF) * TALL; }

  function ends(size) {
    var k = scale(size), b = back(size);
    return { near: NEAR * k + b, usual: USUAL * k + b, far: FAR * k + b };
  }

  function height(d, size) {
    var at = (d - back(size)) / scale(size);
    return roof(size) + OVER + (Math.min(FAR, Math.max(NEAR, at)) - USUAL) * RISE +
      Math.max(0, NEAR - at) * BACKED;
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

  return { WAIT: WAIT, turn: turn, settle: settle, ends: ends, clamp: clamp, height: height };
})();
