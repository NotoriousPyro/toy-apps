/* Real Car — js/locomotion.js: how a walker changes direction and pace.
 * He moves the way he faces, so he never drifts sideways. At a walk he
 * turns on the spot; at a run he swings round in a short arc; asked to
 * go back from a run he first brakes on a planted foot, then turns.
 *
 * RC.locomotion.turn(heading, want, speed, tight, dt)
 *   -> { heading, share }: the new heading, and how much of the wanted
 *      pace to go for meanwhile. tight (a room, a stair): pivot, and do
 *      not carry on the wrong way into the furniture.
 * RC.locomotion.pace(speed, target, dt) -> the new speed */
window.RC = window.RC || {};
RC.locomotion = (function () {
  'use strict';

  var ACCEL = 14, BRAKE = 24;        /* m/s^2 */
  var PIVOT = 12, ARC = 5.5;         /* rad/s: standing or walking; sprinting */
  var WALKING = 2.2, SPRINT = 6.5;   /* m/s */
  var ABOUT = 2.4;                   /* rad: this far round is going back */
  var EASY = 0.9;                    /* rad: up to here no pace is lost */

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function wrap(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

  function turn(heading, want, speed, tight, dt) {
    var off = wrap(want - heading), left = Math.abs(off);
    if (left > ABOUT && speed > WALKING) return { heading: heading, share: 0 };
    var fast = tight ? 0 : clamp((speed - WALKING) / (SPRINT - WALKING), 0, 1);
    var step = (PIVOT + (ARC - PIVOT) * fast) * dt;
    var share = tight ? Math.max(0, Math.cos(off)) :
      clamp((ABOUT - left) / (ABOUT - EASY), 0, 1);
    return { heading: heading + clamp(off, -step, step), share: share };
  }

  function pace(speed, target, dt) {
    /* from standing or going his way he gathers speed; anything else brakes */
    if (target * speed >= 0 && Math.abs(target) > Math.abs(speed)) {
      return speed + clamp(target - speed, -ACCEL * dt, ACCEL * dt);
    }
    return speed + clamp(target - speed, -BRAKE * dt, BRAKE * dt);
  }

  return { turn: turn, pace: pace };
})();
