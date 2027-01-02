/* Real Car — the automatic gearbox: which gear, how fast the engine turns in
 * it and how much of its pull reaches the road. The road and the workshop's
 * preview both work from these.
 *
 * RC.transmission = {
 *   of(mesh, fitted, setup, parts) its box: the fitted one's id, else stock
 *                                (js/data/transmissions.js), a race box as set
 *                                up (js/transmission-setup.js); parts: the
 *                                fitted { flywheel, clutch } ids
 *   engine(box)                  the engine behind it, shaped as PETROL below
 *   wheelRadius(mesh)            m, of the wheels it stands on
 *   rpm(box, gear, speed, r)     engine speed at that road speed (m/s) on
 *                                wheels of radius r (m)
 *   speed(box, gear, rpm, r)     and the other way round
 *   create()                     { gear, rpm, load, ... } of one running box
 *   ratio(s, box)                the ratio that one is in now
 *   reach(box, s, dt, r)         m/s at the tyre the engine can have the
 *                                wheels at after dt seconds
 *                                a cvt box has no gears: gear 1 and 2 stand
 *                                for its shortest and tallest ratio
 *   step(s, box, dt, drive) -> factor on the pull; drive = { road: m/s over
 *                                the ground, wheel: m/s at the tyre, throttle
 *                                0..1, radius, reverse }
 * }
 * A box may bring its own engine, shaped as PETROL below, and its own accel()
 * (js/firetruck-drive.js).
 * No DOM, no THREE. */
window.RC = window.RC || {};
RC.transmission = (function () {
  'use strict';

  var IDLE = 700, REDLINE = 6500;
  var WHEEL_RADIUS = 0.33;    /* m, where a car does not say */
  var DWELL = 0.7;           /* s in a gear before the next change */
  var VARY = 3;              /* 1/s, how quickly a cvt moves its ratio */
  var LIMIT_MARGIN = 200;    /* rpm short of the redline it moves on at */
  /* the petrol car engine every box has behind it unless it brings its own */
  var PETROL = {
    redline: REDLINE,
    stall: 1400,             /* rpm the converter lets it rise by at a start */
    spinUp: 5000, spinDown: 3500,  /* rpm a second while not locked to the wheels */
    cruise: 2400,            /* shifts up here under a light foot */
    down: [1300, 900],       /* shifts down under this, and this much more floored */
    kick: 2600,              /* floored, it takes the lower gear under this */
    shiftPull: 0.35,         /* share of pull left while a change is made */
    /* [rpm, share of the best pull]: weak when lugging, and at the very top */
    curve: [[700, 0.9], [1800, 0.96], [2800, 1.03], [5500, 1.03], [6500, 0.97]]
  };

  /* How much of a flywheel's inertia a lighter one keeps. */
  var FLYWHEELS = { 'flywheel-sports': 0.75, 'flywheel-race': 0.55 };
  /* shift: share of the box's change time. pull: share of pull kept while it
     changes. stall: rpm it lets the engine rise by at a start. */
  var CLUTCHES = {
    'clutch-sports': { shift: 0.8, pull: 0.45, stall: 1700 },
    'clutch-race': { shift: 0.6, pull: 0.55, stall: 2100 }
  };
  /* The engine's turning parts weigh on the car as this share of its mass
     in first gear, and less by the square of the ratio higher up. */
  var ROTATING = 0.12;

  function engineOf(box) { return box.engine || PETROL; }

  /* the box with the fitted flywheel and clutch behind it */
  function clutched(box, parts) {
    var inertia = parts && FLYWHEELS[parts.flywheel];
    var clutch = parts && !box.cvt && CLUTCHES[parts.clutch];
    if (!inertia && !clutch) return box;
    var engine = Object.assign({}, engineOf(box));
    if (inertia) {
      engine.inertia = inertia;
      engine.spinUp /= inertia;
      engine.spinDown /= inertia;
    }
    if (clutch) {
      engine.stall = clutch.stall;
      engine.shiftPull = clutch.pull;
    }
    return Object.assign({}, box, { engine: engine, shiftTime: box.shiftTime * (clutch ? clutch.shift : 1) });
  }

  /* what less inertia leaves over to drive the car with; 1 as sold */
  function lightness(engine, box, ratio) {
    var weight = ROTATING * Math.pow(ratio / box.ratios[0], 2);
    return (1 + weight) / (1 + weight * (engine.inertia || 1));
  }

  function of(mesh, fitted, setup, parts) {
    var stock = stockOf(mesh), box = fitted && RC.data.gearboxes[fitted];
    /* a box with an engine of its own (js/firetruck-drive.js) stays */
    if (stock.accel) return stock;
    if (!box) return clutched(stock, parts);
    return clutched(box.race && setup ? RC.transmissionSetup.apply(box, setup) : box, parts);
  }

  function stockOf(mesh) {
    var profile = RC.vehicleHandling.of(mesh), all = RC.vehicleHandling.PROFILES;
    var kind = Object.keys(all).find(function (k) { return all[k] === profile; });
    return RC.data.transmissions[kind] || RC.data.transmissions.sedan;
  }

  function wheelRadius(mesh) {
    var data = mesh && mesh.userData || {}, wheels = data.wheels;
    /* his own car's body carries no wheel list: js/car.js notes the size */
    return data.tyreRadius || wheels && wheels[0] && wheels[0].userData.radius || WHEEL_RADIUS;
  }

  /* engine rpm for each m/s of road speed */
  function geared(box, ratio, radius) {
    return ratio * box.final * 60 / (2 * Math.PI * radius);
  }

  function perMps(box, gear, radius) {
    return geared(box, box.ratios[gear - 1], radius);
  }

  /* the ratio the box is in now */
  function ratioOf(s, box) {
    return box.cvt ? s.ratio || box.ratios[0] : box.ratios[s.gear - 1];
  }

  function rpm(box, gear, speed, radius) {
    return Math.abs(speed) * perMps(box, gear, radius);
  }

  function speed(box, gear, revs, radius) {
    return revs / perMps(box, gear, radius);
  }

  function share(curve, revs) {
    for (var i = 1; i < curve.length; i++) {
      if (revs <= curve[i][0]) {
        var a = curve[i - 1], b = curve[i];
        return a[1] + (b[1] - a[1]) * Math.max(0, revs - a[0]) / (b[0] - a[0]);
      }
    }
    return curve[curve.length - 1][1];
  }

  function create() {
    return { gear: 1, ratio: 0, rpm: IDLE, load: 0, shift: 0, held: DWELL, coupled: false };
  }

  function change(s, box, gear) {
    s.gear = gear;
    s.shift = box.shiftTime;
    s.held = 0;
  }

  /* change up or down, or stay */
  function pickGear(s, box, drive) {
    var top = box.ratios.length, road = Math.abs(drive.road), r = drive.radius;
    var throttle = drive.throttle, engine = engineOf(box), redline = engine.redline;
    if (drive.reverse || road < 1) {
      s.gear = 1;
      s.shift = 0;
    } else if (!s.shift) {
      /* a light foot shifts early, a heavy one holds the gear */
      var up = engine.cruise + (box.upRpm - engine.cruise) * s.load * s.load;
      var floored = box.downRpm || engine.down[0] + engine.down[1];
      var down = engine.down[0] + (floored - engine.down[0]) * s.load;
      var kick = engine.kick + floored - engine.down[0] - engine.down[1];
      var now = rpm(box, s.gear, road, r);
      var lower = s.gear > 1 ? rpm(box, s.gear - 1, road, r) : Infinity;
      var over = now > redline - 200;
      if (s.gear < top && (over || s.held >= DWELL && throttle > 0 && now >= up &&
        rpm(box, s.gear + 1, road, r) > down + 100)) change(s, box, s.gear + 1);
      /* down when it lugs, or for more pull when he floors it; never into a
         gear that would shift straight back up */
      else if (s.held >= DWELL && lower < Math.min(up - 400, redline - 600) &&
        (now < down || throttle >= 1 && s.load > 0.8 && now < kick)) change(s, box, s.gear - 1);
    }
  }

  /* A cvt holds the engine where the foot asks and lets the road speed rise
     under it, moving its ratio between the two ends. */
  function vary(s, box, dt, drive) {
    var road = Math.abs(drive.road), low = box.ratios[0], high = box.ratios[1];
    var target = low, ratio = ratioOf(s, box);
    s.gear = 1;
    s.shift = 0;
    if (!drive.reverse && road >= 1) {
      var revs = box.cruiseRpm + (box.upRpm - box.cruiseRpm) * s.load * s.load;
      var turning = road * geared(box, 1, drive.radius);
      target = Math.max(high, Math.min(low, revs / turning));
      /* at speed it may not lag behind into the limiter */
      ratio = Math.min(ratio, Math.max(high, (engineOf(box).redline - LIMIT_MARGIN) / turning));
    }
    s.ratio = ratio + (target - ratio) * (1 - Math.exp(-VARY * dt));
  }

  function step(s, box, dt, drive) {
    var top = box.ratios.length, road = Math.abs(drive.road), r = drive.radius;
    var throttle = drive.throttle, engine = engineOf(box), redline = engine.redline;
    /* how hard he has been asking: quick to rise, slow to forget */
    s.load += (throttle - s.load) * (1 - Math.exp(-dt / (throttle > s.load ? 0.25 : 2)));
    s.shift = Math.max(0, s.shift - dt);
    s.held += dt;
    s.gear = Math.min(s.gear, top);
    if (box.cvt) vary(s, box, dt, drive);
    else pickGear(s, box, drive);
    var wheels = Math.abs(drive.wheel) * geared(box, ratioOf(s, box), r);
    var want = Math.max(IDLE, wheels, s.gear === 1 && !drive.reverse ? IDLE + engine.stall * throttle : 0);
    want = Math.min(redline, want);
    /* the revs take the length of the change to meet the new gear. Slipping,
       the engine takes its time; once it has met the wheels it turns with
       them, however fast the brakes stop them */
    if (s.shift) s.rpm += (want - s.rpm) * Math.min(1, dt * 3 / box.shiftTime);
    else if (s.coupled && want === wheels) s.rpm = want;
    else s.rpm += Math.max(-engine.spinDown * dt, Math.min(engine.spinUp * dt, want - s.rpm));
    s.coupled = !s.shift && s.rpm === wheels;
    if (drive.reverse) return 1;
    /* the limiter, in top gear: there is nothing left to change into */
    if ((box.cvt || s.gear === top) && rpm(box, top, road, r) >= redline) return 0;
    var pull = share(engine.curve, s.rpm), light = lightness(engine, box, ratioOf(s, box));
    if (box.cvt) return Math.min(pull, box.pullLimit) * light;
    return pull * light * (s.shift ? engine.shiftPull : 1) * (box.pull ? box.pull[s.gear - 1] : 1);
  }

  function reach(box, s, dt, radius) {
    var engine = engineOf(box);
    return Math.min(engine.redline, s.rpm + engine.spinUp * dt) / geared(box, ratioOf(s, box), radius);
  }

  return { of: of, engine: engineOf, wheelRadius: wheelRadius, rpm: rpm, speed: speed, reach: reach, create: create, ratio: ratioOf, step: step, IDLE: IDLE, REDLINE: REDLINE,
    DOWN_RPM: PETROL.down[0] + PETROL.down[1] };
})();
