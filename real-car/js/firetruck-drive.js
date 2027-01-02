/* Real Car — the fire engine's drivetrain, after a Pierce Impel pumper: a
 * 450 hp Cummins L9 diesel on an Allison 3000 EVS six-speed automatic.
 * js/transmission.js runs it like any other box.
 *
 * RC.data.transmissions.firetruck, with what a petrol car's box leaves to
 * the defaults:
 *   engine        its revs and shift points (see js/transmission.js)
 *   accel(revs, box, gear, wheelRevs, radius, mass) -> m/s^2 of the whole
 *                 truck at full pedal, in place of a car's throttle curve.
 *                 The mass counts here and nowhere else.
 * Pure data and sums: no DOM, no THREE. */
window.RC = window.RC || {};
RC.data = RC.data || {};
(function () {
  'use strict';

  /* [rpm, Nm]: 1250 lb-ft from 1200 rpm, 450 hp at 2100, then the governor */
  var TORQUE = [[700, 1150], [1000, 1500], [1200, 1695], [1400, 1695], [1800, 1610],
    [2100, 1527], [2300, 0]];
  var REACHES_ROAD = 0.85;   /* share left after gearbox, axle and pumps */
  var CONVERTER = 1.8;       /* times the torque, with the truck held still */
  var LAUNCH = 2.2;          /* m/s^2, as much as its tyres and axles are given */

  function torque(revs) {
    for (var i = 1; i < TORQUE.length; i++) {
      if (revs <= TORQUE[i][0]) {
        var a = TORQUE[i - 1], b = TORQUE[i];
        return a[1] + (b[1] - a[1]) * Math.max(0, revs - a[0]) / (b[0] - a[0]);
      }
    }
    return 0;
  }

  RC.data.transmissions.firetruck = {
    ratios: [3.49, 1.86, 1.41, 1.00, 0.75, 0.65], final: 5.38, upRpm: 2070, shiftTime: 0.3,
    engine: {
      redline: 2300,         /* where the governor has let go */
      stall: 800,            /* rpm over idle the converter allows at a start */
      spinUp: 2500, spinDown: 1800,     /* rpm a second: a heavy flywheel */
      cruise: 1500,          /* shifts up here under a light foot */
      down: [900, 100],      /* shifts down under this, and this much more floored */
      kick: 1300,            /* floored, it takes the lower gear under this */
      shiftPull: 0.75,       /* a powershift hardly lets go */
      curve: [[700, 1]]      /* the torque curve above says how it pulls */
    },
    accel: function (revs, box, gear, wheelRevs, radius, mass) {
      /* only first gear goes through the converter's slip; later ones are locked */
      var slip = gear === 1 ? Math.max(0, 1 - wheelRevs / revs) : 0;
      var force = torque(revs) * (1 + (CONVERTER - 1) * slip) *
        box.ratios[gear - 1] * box.final * REACHES_ROAD / radius;
      return Math.min(LAUNCH, force / mass);
    }
  };
})();
