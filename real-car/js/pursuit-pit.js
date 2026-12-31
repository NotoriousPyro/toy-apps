/* Real Car — the PIT: one cruiser draws up to a rear quarter of the fleeing
 * car, turns into it for a moment and lets go. Whether that spins him is up
 * to the collision and the tyres: nothing here touches his car.
 *
 * RC.pursuitPit.update(dt, world) picks the cruiser and judges the attempt;
 * RC.pursuitPit.drive(v, dt) moves it, in place of police.js's steering.
 *   world { time, allowed, car (RC.car.state), cruisers, clear(x, z, v),
 *           begin(v), end(v, struck) } */
window.RC = window.RC || {};
RC.pursuitPit = (function () {
  'use strict';

  var START = 28;            /* m: a cruiser this near may set out */
  var SPEED = 8;             /* m/s: he must be moving at least this fast */
  var BACK = 3.6, OUT = 2.6; /* m behind and beside him where it draws up */
  var TOUCH = 5.6;           /* m between middles when the two are touching */
  var LINE_UP = 9;           /* s to draw up before it gives up */
  var STRIKE = 1.4;          /* s of turning in before that counts as missed */
  var PRESS = 0.35;          /* s it leans on him once they touch */
  var LEAVE = 1.2;           /* s of falling back and away after */
  var TRIES = 3, TOP = 42;   /* strikes an attempt; m/s */
  var ACCEL = 7, BRAKE = 10, TURN = 1.2;

  var job = null;

  function reset() { job = null; }

  /* shot tyres, a dead engine or a burning car: that one cannot do this */
  function fit(v) { return !RC.aiVehicleDamage || !v.mesh || RC.aiVehicleDamage.mobile(v.mesh); }

  /* where the cruiser is, seen from his car: along is ahead, out is towards
     the side it came up on */
  function seen(v, car, side) {
    var fx = -Math.sin(car.heading), fz = -Math.cos(car.heading);
    var dx = v.x - car.pos.x, dz = v.z - car.pos.z;
    return { fx: fx, fz: fz, along: dx * fx + dz * fz, out: (dz * fx - dx * fz) * side };
  }

  /* room to draw up on that flank, and to get there */
  function open(world, v, side) {
    var car = world.car, fx = -Math.sin(car.heading), fz = -Math.cos(car.heading);
    for (var along = -BACK - 2; along <= 10; along += 3) {
      var x = car.pos.x + fx * along - fz * side * OUT, z = car.pos.z + fz * along + fx * side * OUT;
      if (!world.clear(x, z, v)) return false;
    }
    return true;
  }

  function pick(world) {
    var car = world.car, best = null, nearest = START;
    world.cruisers.forEach(function (v) {
      if (v.dead || v.skid || v.officerOut || v.officerDown || !fit(v) ||
          (v.directPursuit && v.directMode !== 'intercept') ||
          (typeof v.ramUntil === 'number' && world.time < v.ramUntil)) return;
      var at = seen(v, car, 1), d = Math.hypot(v.x - car.pos.x, v.z - car.pos.z);
      /* coming along behind or beside, the same way */
      if (d >= nearest || at.along > 2 || v.fx * at.fx + v.fz * at.fz < 0.6) return;
      var side = at.out >= 0 ? 1 : -1;
      if (!open(world, v, side)) {
        side = -side;
        if (!open(world, v, side)) return;
      }
      best = { v: v, side: side };
      nearest = d;
    });
    return best;
  }

  function finish(world, struck) {
    var v = job.v;
    job = null;
    world.end(v, struck);
  }

  function update(dt, world) {
    if (job && (job.v.directMode !== 'pit' || job.v.dead ||
        world.cruisers.indexOf(job.v) < 0)) job = null;
    if (job && (job.v.officerDown || !fit(job.v))) { job.world = world; finish(world, true); }
    if (!job) {
      if (!world.allowed || world.car.speed < SPEED) return false;
      var found = pick(world);
      if (!found) return false;
      world.begin(found.v);
      found.v.directMode = 'pit';
      job = { v: found.v, side: found.side, world: world, phase: 'line', t: 0, set: 0, touched: 0, tries: 0 };
      return true;
    }
    job.world = world;
    job.t += dt;
    var car = world.car, v = job.v, at = seen(v, car, job.side);
    var struck = job.phase === 'leave' || job.touched > 0;
    if (!world.allowed || (!struck && car.speed < SPEED) || v.skid) {
      finish(world, struck);
      return false;
    }
    if (job.phase === 'line') {
      /* in place, and steady for a moment */
      job.set = Math.abs(at.along + BACK) < 1.3 && Math.abs(at.out - OUT) < 0.7 ? job.set + dt : 0;
      if (job.set > 0.25) { job.phase = 'strike'; job.t = 0; job.tries++; }
      else if (job.t > LINE_UP) finish(world, false);
    } else if (job.phase === 'strike') {
      if (car.contact && Math.hypot(at.along, at.out) < TOUCH) job.touched += dt;
      if (job.touched > 0) job.since = (job.since || 0) + dt;
      /* never a long shove from behind: a moment, touching or not */
      if (job.touched >= PRESS || job.since >= PRESS + 0.15) { job.phase = 'leave'; job.t = 0; job.since = 0; }
      /* he braked, swerved or ran: draw up again */
      else if (!job.touched && (job.t > STRIKE || at.out > OUT + 2.5 || Math.abs(at.along + BACK) > 7)) {
        if (job.tries >= TRIES) finish(world, false);
        else { job.phase = 'line'; job.t = job.set = 0; }
      }
    } else if (job.t > LEAVE) finish(world, true);
    return !!job;
  }

  function toward(from, to, most) { return from + Math.max(-most, Math.min(most, to - from)); }

  function drive(v, dt) {
    if (!job || job.v !== v) return;
    var world = job.world, car = world.car, at = seen(v, car, job.side);
    var pace = Math.max(0, car.speed), want, sideways;
    if (job.phase === 'leave') {
      want = pace - 6;
      sideways = 2.5;
    } else if (job.phase === 'strike') {
      want = pace + 1.5;
      sideways = -6;
    } else {
      want = pace + Math.max(-6, Math.min(9, (-BACK - at.along) * 1.3));
      sideways = Math.max(-3, Math.min(3, (OUT - at.out) * 1.4));
      /* still astern of him: get out to the side before closing up */
      if (at.out < 1.9 && at.along < -BACK) want = Math.min(want, pace + Math.max(0, -at.along - 8));
    }
    want = Math.max(0, Math.min(TOP, want));
    /* a damaged one pulls and stops only as well as it still can */
    v.speed = RC.aiVehicleDamage && v.mesh ?
      RC.aiVehicleDamage.speed(v.mesh, v.speed, want, ACCEL, BRAKE, dt,
        RC.models.wheelDamage.effects(v.mesh)) :
      toward(v.speed, want, (want > v.speed ? ACCEL : BRAKE) * dt);
    /* his heading, and the lean that moves it sideways so fast */
    var lean = Math.asin(Math.max(-0.45, Math.min(0.45, sideways / Math.max(v.speed, 8))));
    var heading = Math.atan2(-v.fx, -v.fz);
    var off = car.heading - job.side * lean - heading;
    heading = toward(heading, heading + Math.atan2(Math.sin(off), Math.cos(off)), TURN * dt);
    var fx = -Math.sin(heading), fz = -Math.cos(heading);
    /* something stands where it is heading: give it up, do not drive through */
    var look = 3 + v.speed * 0.45;
    if (job.phase !== 'leave' && !world.clear(v.x + fx * look, v.z + fz * look, v)) {
      v.speed = toward(v.speed, 0, BRAKE * dt);
      finish(world, job.touched > 0);
    }
    v.fx = fx;
    v.fz = fz;
    v.x += fx * v.speed * dt;
    v.z += fz * v.speed * dt;
    v.gear = 1;
    v.wheelAngle = 0;
    if (v.mesh) {
      v.mesh.position.set(v.x, 0, v.z);
      v.mesh.rotation.y = heading + (v.knockYaw || 0);
    }
  }

  return { update: update, drive: drive, reset: reset,
    get phase() { return job ? job.phase : ''; } };
})();
