/* Real Car — js/models/exhaust-flames.js: a highly tuned car spits pulses of
 * flame from its tailpipes on a hard upshift and when the throttle is snapped
 * shut after a hard pull. Stock and mildly tuned cars stay clean, cruising
 * never pops and a wreck is quiet. The pulse itself is drawn by
 * js/models/exhaust-plume.js from each outlet's own axis and bore.
 *
 * RC.models.exhaustFlames = { update(dt), burning() -> outlets showing,
 *   bursts() -> bursts started (the LAN counter), pulses() -> ignition
 *   pulses fired, on(mesh) -> { pop, update, clear, burning } for a friend's
 *   car on a LAN }
 * js/car.js calls update once per frame. Intensity, duration and the uneven
 * secondary bursts after a lift come from the recent load, the rpm, the
 * fitted parts and the boost; each pulse, at its onset, calls
 * RC.audio.exhaustPop(mesh, intensity, rpm) once when that exists. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.exhaustFlames = (function () {
  'use strict';

  var HARD = 0.8;           /* throttle that counts as hard driven */
  var SHIFT_RPM = 2800, LIFT_RPM = 3000;
  var REST = 0.45;          /* s at least between two bursts */
  var MIN_TUNE = 1.05;      /* torque factor at 4500 rpm below which nothing pops */
  var FULL_TUNE = 1.3;      /* …and at which a pulse is at full strength */

  var seen = { shifts: 0, load: 0, rpm: 0, hold: 0 };
  var car = null, handle = null, queue = [], age = 0, rest = 0;
  var made = 0, fired = 0, seed = 1;

  function rand() {
    seed = seed * 16807 % 2147483647;
    return (seed - 1) / 2147483646;
  }

  /* how far this build is past stock, 0..1 */
  function tune(engine) {
    var t = engine.torque(4500, 1);
    return Math.max(0, Math.min(1, (t - MIN_TUNE) / (FULL_TUNE - MIN_TUNE)));
  }

  /* 0..1 from the tune, the revs and the boost right now */
  function intensity(engine, s) {
    var rpm = Math.max(0, Math.min(1, (s.rpm - 2000) / 4000));
    var boost = Math.max(0, Math.min(1, s.boost || 0));
    return tune(engine) * Math.min(1, 0.45 + 0.35 * rpm + 0.3 * boost);
  }

  function duration(power) { return 0.07 + 0.09 * power; }

  function pop(at, power) {
    queue.push({ at: at, power: power, dur: duration(power), fired: false });
  }

  /* one sharp pulse on a shift; a lift adds uneven secondaries behind it */
  function burst(power, lifted) {
    made++;
    rest = REST;
    age = 0;
    queue = [];
    pop(0, power);
    if (lifted) {
      var n = 1 + Math.floor(power * 2.4 * rand()), at = 0;
      for (var k = 0; k < n; k++) {
        at += 0.05 + 0.2 * rand();
        pop(at, power * (0.45 + 0.55 * rand()));
      }
    }
  }

  function sound(mesh, power, rpm) {
    if (RC.audio && RC.audio.exhaustPop) RC.audio.exhaustPop(mesh, power, rpm);
  }

  function out() {
    queue = [];
    if (handle) handle.hide();
  }

  function fit(mesh) {
    if (handle) handle.clear();
    car = mesh;
    handle = RC.models.exhaustPlume ? RC.models.exhaustPlume.mount(mesh) : null;
  }

  /* the car he drives with its engine running, or null */
  function running() {
    var ps = RC.player && RC.player.state;
    if (!ps || ps.mode !== 'driving') return null;
    var mesh = ps.car && ps.car.mesh || RC.car.mesh;
    return mesh && RC.car.health.state(mesh) === 'ok' ? mesh : null;
  }

  function update(dt) {
    var engine = RC.tuningEngine;
    if (!engine) return;
    var s = engine.state, mesh = running();
    var shifted = s.shifts !== seen.shifts && s.shift === 'up' &&
      seen.hold > HARD && seen.rpm > SHIFT_RPM;
    var lifted = seen.hold > HARD && s.load === 0 && seen.rpm > LIFT_RPM;
    seen.shifts = s.shifts;
    seen.rpm = s.rpm;
    seen.hold = Math.max(s.load, seen.hold - dt * 1.5);   /* the recent load */
    rest -= dt;
    if (!mesh) {
      out();
      car = null;
      return;
    }
    var power = intensity(engine, s);
    if ((shifted || lifted) && rest <= 0 && power > 0.05) {
      if (mesh !== car || !handle) fit(mesh);
      burst(power, lifted && !shifted);
    }
    if (!queue.length) {
      if (handle && car === mesh) handle.hide();
      return;
    }
    if (mesh !== car) {
      out();
      return;
    }
    age += dt;
    var active = null;
    queue.forEach(function (p) {
      if (!p.fired && age >= p.at) {
        p.fired = true;
        fired++;                                     /* one ignition pulse */
        sound(mesh, p.power, s.rpm);
      }
      if (age >= p.at && age < p.at + p.dur) active = p;
    });
    var last = queue[queue.length - 1];
    if (!active) {
      if (age >= last.at + last.dur) out();
      else if (handle) handle.hide();
      return;
    }
    if (!handle) fit(mesh);
    if (!handle) return;
    var speed = RC.car && RC.car.state ? Math.abs(RC.car.state.speed || 0) : 0;
    handle.light((age - active.at) / active.dur, active.power,
      Math.min(0.3, speed * 0.015));
  }

  /* one pulse at a time on another car's pipes: a friend's, on a LAN */
  function on(mesh) {
    var handle = RC.models.exhaustPlume ? RC.models.exhaustPlume.mount(mesh) : null;
    var left = 0, power = 0.8, dur = duration(0.8), running = false;
    return {
      pop: function (intensity) {
        power = Math.max(0, Math.min(1, intensity == null ? 0.8 : intensity));
        dur = duration(power);
        left = dur;
        running = true;
        fired++;
        sound(mesh, power);                          /* rpm unknown remotely */
        if (handle) handle.light(0, power, 0);
      },
      update: function (dt) {
        if (!running) return;
        if (left < 0) { running = false; left = 0; if (handle) handle.hide(); return; }
        /* shown for one frame at least, however long the frame */
        left -= dt;
        if (left <= 0) left = -1e-9;
        else if (handle) handle.light(1 - left / dur, power, 0);
      },
      clear: function () { running = false; left = 0; if (handle) handle.hide(); },
      burning: function () { return handle ? handle.burning() : 0; }
    };
  }

  return {
    on: on,
    bursts: function () { return made; },
    pulses: function () { return fired; },
    update: update,
    burning: function () { return handle ? handle.burning() : 0; }
  };
})();
