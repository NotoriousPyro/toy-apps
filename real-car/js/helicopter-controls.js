/* Real Car — js/helicopter-controls.js: how a helicopter answers its
 * controls. js/flight.js moves it and handles what it runs into, and what a
 * broken rotor does to it.
 *
 * RC.helicopterControls.fly(c, k, dt, hurt)  one step; returns the climb in
 * m/s. k is what js/flight-dynamics.js takes; hurt(c, damage, dt) is called
 * for a damaged rotor before the controls act.
 * RC.helicopterControls.readiness(c)  how near the rotor is to lifting,
 * 0..1: at 1 it does.
 *
 * The cyclic (keys and stick) banks and pitches the airframe, progressively;
 * the pedals (k.yaw) swing the nose on their own, so it pivots over its spot;
 * up and down are the collective. Banked, it eases sideways, and with way on
 * it turns; nosed down it gathers speed, nosed up it brakes. Lift thins as
 * the airframe leans, so a steep manoeuvre sinks until it is levelled or
 * given collective. Sideways speed rides in c.slideX/c.slideZ, which
 * js/flight.js moves and js/aircraft-contact.js feels like any other way it
 * goes. */
window.RC = window.RC || {};
RC.helicopterControls = (function () {
  'use strict';

  var G = 9.81, CEILING = 160;
  var LIFT_SPIN = 0.9;                          /* share of full rotor speed */
  var BANK = 0.85, ROLL_RATE = 2.4;            /* rad of bank, and rad/s toward it */
  var PITCH_FWD = 0.5, PITCH_BACK = 0.42, PITCH_RATE = 1.8;
  var YAW_RATE = 1.3, PEDAL_RATE = 6;           /* pedals: rad/s, and onset per s */
  var TURN_GAIN = 3, TURN_MIN = 20;             /* a bank turns it: gain, speed floor */
  var WAY = 12;                                 /* m/s from which a bank turns it fully */
  var SLIDE = 0.8, SLIDE_DRAG = 2.2;            /* bank sideways: pull per g, drag /s */
  var PITCH_ACC = 2, DRAG = 0.11, COAST = 6, BRAKE = 5;
  var TOP = 30, REVERSE = -8;
  var LIFT_UP = 2.4, LIFT_DOWN = 0.3, VDRAG = 2.2;   /* collective in g, vertical drag /s */

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function toward(v, want, step) { return v < want ? Math.min(want, v + step) : Math.max(want, v - step); }

  /* A key is all or nothing, so its pull comes on in a fifth of a second
     and goes a little quicker; a stick says for itself how far. The pedals
     come on the same way, on their own channel. */
  function command(c, k, dt) {
    var keys = k.keys || 0;
    if (keys * c.keyTurn < 0) c.keyTurn = 0;
    c.keyTurn = toward(c.keyTurn || 0, keys, (keys ? 5 : 6) * dt);
    var pedal = k.yaw || 0;
    if (pedal * (c.keyYaw || 0) < 0) c.keyYaw = 0;
    c.keyYaw = toward(c.keyYaw || 0, pedal, PEDAL_RATE * dt);
    return clamp(c.keyTurn + (k.stick || 0), -1, 1);
  }

  function readiness(c) { return Math.min(1, c.spin / LIFT_SPIN); }

  function fly(c, k, dt, hurt) {
    var p = c.mesh.position, turn = command(c, k, dt);
    c.power = 1;
    c.slideX = c.slideX || 0;
    c.slideZ = c.slideZ || 0;
    var previousClimb = c.climb, damage = c.mesh.userData.rotorDamage;
    var up = readiness(c) >= 1 && (!damage || damage.lift > 0.75);
    if (damage) hurt(c, damage, dt);

    /* The collective sets what the rotor lifts with, in g; the airframe
       leaning spills part of it sideways, so a steep bank or nose sinks
       until it is levelled or given more collective. */
    /* hands off the collective, it makes up for the nose: forward flight
       holds its height, a bank does not */
    var lift = !up ? 0 : k.up ? LIFT_UP : k.down ? LIFT_DOWN : 1 / Math.cos(c.pitch);
    if (damage) lift *= damage.lift;
    if (p.y > CEILING) lift = Math.min(lift, 1);
    var lean = Math.cos(c.roll) * Math.cos(c.pitch);
    c.climb = clamp(c.climb + ((lift * lean - 1) * G - c.climb * VDRAG) * dt, -32, 8);

    if (c.grounded && c.climb > 0.5) c.grounded = false;
    if (c.grounded) {
      c.climb = Math.max(0, c.climb);
      c.speed = c.pitch = c.roll = c.slideX = c.slideZ = 0;
      return 0;
    }
    if (damage && damage.failed) {
      /* no control left: it keeps its way, rolls over and drops */
      c.climb = Math.max(-32, previousClimb - G * dt);
      c.pitch = toward(c.pitch, -0.55, 0.5 * dt);
      c.roll = toward(c.roll, c.lean > 0 ? 1.2 : -1.2, 0.8 * dt);
      return c.climb;
    }

    /* The cyclic: bank and nose come on progressively and level again when
       the hand lets go. */
    c.roll = toward(c.roll, c.lean - turn * BANK, ROLL_RATE * dt);
    c.pitch = toward(c.pitch, (k.more ? -PITCH_FWD : k.less ? PITCH_BACK : 0) + c.nod, PITCH_RATE * dt);

    /* The pedals swing the nose on their own; a bank with way on also
       turns the course, the steeper the quicker. At a hover it does not:
       it only eases sideways. */
    c.yaw -= (c.keyYaw || 0) * YAW_RATE * dt;
    var way = clamp(Math.abs(c.speed) / WAY, 0, 1);
    c.yaw += G * Math.tan(c.roll) / Math.max(Math.abs(c.speed), TURN_MIN) * TURN_GAIN * way * dt;

    /* The tilted rotor pulls the way it leans: nosed down it gathers speed,
       banked it eases sideways; both run out as the airframe levels. Let go
       and it coasts to a hover; the pedals alone never move it off its spot. */
    c.speed += (-G * Math.sin(c.pitch) * PITCH_ACC - DRAG * c.speed) * dt;
    if (k.less && c.speed > 0) c.speed -= BRAKE * dt;
    if (!k.more && !k.less) {
      if (c.speed > 0) c.speed = Math.max(0, c.speed - COAST * dt);
      else if (c.speed < 0) c.speed = Math.min(0, c.speed + COAST * dt);
      if (Math.abs(c.speed) < 0.4 && Math.abs(c.pitch) < 0.05) c.speed = 0;
    }
    c.speed = clamp(c.speed, REVERSE, TOP);
    var pull = -G * Math.sin(c.roll) * SLIDE;
    c.slideX += (Math.cos(c.yaw) * pull - c.slideX * SLIDE_DRAG) * dt;
    c.slideZ += (-Math.sin(c.yaw) * pull - c.slideZ * SLIDE_DRAG) * dt;
    if (!turn && Math.abs(c.roll) < 0.05 &&
        Math.abs(c.slideX) < 0.15 && Math.abs(c.slideZ) < 0.15) c.slideX = c.slideZ = 0;
    return c.climb;
  }

  return { fly: fly, readiness: readiness };
})();
