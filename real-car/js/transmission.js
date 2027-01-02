/* Real Car — the automatic gearbox: which gear, how fast the engine turns in
 * it and how much of its pull reaches the road. The road and the workshop's
 * preview both work from these.
 *
 * RC.transmission = {
 *   of(mesh, fitted)             its box: the fitted one's id, else stock
 *                                (js/data/transmissions.js)
 *   rpm(box, gear, speed, r)     engine speed at that road speed (m/s) on
 *                                wheels of radius r (m)
 *   speed(box, gear, rpm, r)     and the other way round
 *   create()                     { gear, rpm, load, ... } of one running box
 *   step(s, box, dt, drive) -> factor on the pull; drive = { road: m/s over
 *                                the ground, wheel: m/s at the tyre, throttle
 *                                0..1, radius, reverse }
 * }
 * No DOM, no THREE. */
window.RC = window.RC || {};
RC.transmission = (function () {
  'use strict';

  var IDLE = 700, REDLINE = 6500;
  var STALL = 1400;          /* rpm the converter lets it rise by at a start */
  var SHIFT_PULL = 0.35;     /* share of pull left while a change is made */
  var DWELL = 0.7;           /* s in a gear before the next change */
  /* [rpm, share of the best pull]: weak when lugging, and at the very top */
  var PULL = [[700, 0.9], [1800, 0.96], [2800, 1.03], [5500, 1.03], [6500, 0.97]];

  function of(mesh, fitted) {
    if (fitted && RC.data.gearboxes[fitted]) return RC.data.gearboxes[fitted];
    var profile = RC.vehicleHandling.of(mesh), all = RC.vehicleHandling.PROFILES;
    var kind = Object.keys(all).find(function (k) { return all[k] === profile; });
    return RC.data.transmissions[kind] || RC.data.transmissions.sedan;
  }

  /* engine rpm for each m/s of road speed */
  function perMps(box, gear, radius) {
    return box.ratios[gear - 1] * box.final * 60 / (2 * Math.PI * radius);
  }

  function rpm(box, gear, speed, radius) {
    return Math.abs(speed) * perMps(box, gear, radius);
  }

  function speed(box, gear, revs, radius) {
    return revs / perMps(box, gear, radius);
  }

  function share(revs) {
    for (var i = 1; i < PULL.length; i++) {
      if (revs <= PULL[i][0]) {
        var a = PULL[i - 1], b = PULL[i];
        return a[1] + (b[1] - a[1]) * Math.max(0, revs - a[0]) / (b[0] - a[0]);
      }
    }
    return PULL[PULL.length - 1][1];
  }

  function create() {
    return { gear: 1, rpm: IDLE, load: 0, shift: 0, held: DWELL };
  }

  function change(s, box, gear) {
    s.gear = gear;
    s.shift = box.shiftTime;
    s.held = 0;
  }

  function step(s, box, dt, drive) {
    var top = box.ratios.length, road = Math.abs(drive.road), r = drive.radius;
    var throttle = drive.throttle;
    /* how hard he has been asking: quick to rise, slow to forget */
    s.load += (throttle - s.load) * (1 - Math.exp(-dt / (throttle > s.load ? 0.25 : 2)));
    s.shift = Math.max(0, s.shift - dt);
    s.held += dt;
    s.gear = Math.min(s.gear, top);
    if (drive.reverse || road < 1) {
      s.gear = 1;
      s.shift = 0;
    } else if (!s.shift) {
      /* a light foot shifts early, a heavy one holds the gear */
      var up = 2400 + (box.upRpm - 2400) * s.load * s.load;
      var down = 1300 + 900 * s.load;
      var now = rpm(box, s.gear, road, r);
      var lower = s.gear > 1 ? rpm(box, s.gear - 1, road, r) : Infinity;
      var over = now > REDLINE - 200;
      if (s.gear < top && (over || s.held >= DWELL && throttle > 0 && now >= up &&
        rpm(box, s.gear + 1, road, r) > down + 100)) change(s, box, s.gear + 1);
      /* down when it lugs, or for more pull when he floors it; never into a
         gear that would shift straight back up */
      else if (s.held >= DWELL && lower < Math.min(up - 400, REDLINE - 600) &&
        (now < down || throttle >= 1 && s.load > 0.8 && now < 2600)) change(s, box, s.gear - 1);
    }
    var wheels = rpm(box, s.gear, drive.wheel, r);
    var want = Math.max(IDLE, wheels, s.gear === 1 && !drive.reverse ? IDLE + STALL * throttle : 0);
    want = Math.min(REDLINE, want);
    /* the revs take the length of the change to meet the new gear */
    s.rpm += (want - s.rpm) * (s.shift ? Math.min(1, dt * 3 / box.shiftTime) : 1);
    if (drive.reverse) return 1;
    /* the limiter, in top gear: there is nothing left to change into */
    if (s.gear === top && rpm(box, top, road, r) >= REDLINE) return 0;
    return share(s.rpm) * (s.shift ? SHIFT_PULL : 1);
  }

  return { of: of, rpm: rpm, speed: speed, create: create, step: step, IDLE: IDLE, REDLINE: REDLINE };
})();
