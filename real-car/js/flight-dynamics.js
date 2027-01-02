/* Real Car — js/flight-dynamics.js: how the aeroplane and the jet answer
 * their controls. js/flight.js moves them and handles what they run into.
 *
 * RC.flightDynamics.wing(c)          the figures of this aircraft
 * RC.flightDynamics.fly(c, k, dt, floor)  one step; returns the climb in m/s
 * and leaves c.yaw, c.pitch and c.roll (rad, any bank) and c.air, the
 * velocity {x, y, z} through the air in m/s
 * c.flaps: 0 up, 1 half, 2 full.
 * k = { more, less, up, down: held; keys: -1, 0, 1 from keys or buttons,
 * stick: -1..1 as far as it is pushed, yaw: pedals -1, 0, 1 } (+1 = right) */
window.RC = window.RC || {};
RC.flightDynamics = (function () {
  'use strict';

  var G = 9.81;
  /* How a fixed wing flies: thrust and drag, the speeds it lifts off and
     stalls at, wheel brakes, roll rate, how tightly a bank turns
     it, how fast pulling takes a banked one round, the steepest climb and descent, and the sink a landing bears. */
  /* Stalling speeds, clean and with full flaps: the aeroplane's are a Cessna
     Skyhawk's (48 and 40 knots); the jet's are a light jet trainer's scaled
     down to this short runway. loadShare: how much of a turn's g its wing
     takes (the jet's tail and computer spare it most). bank: the reference
     bank at which pulling adds half again the wing's load. */
  var PROP = { steer: 9, curve: 1, thrust: 7, drag: 0.0016, top: 58, rotate: 27, stall: 24.7, flapStall: 20.5,
    flapDrag: 0.0012, induced: 0.8, loadShare: 1, bank: 0.6, brake: 6, airbrake: 1.2,
    roll: 1.8, pull: 0.4, turn: 1, climb: 0.24, sink: -0.11, flare: -0.11, pitch: 0.3, hard: -4.5,
    ceiling: 160, easy: 35, homeBank: 0.75, ahead: 0, grace: 10 };
  var JET = { steer: 18, curve: 1.6, thrust: 15, drag: 0.0021, top: 84, rotate: 34, stall: 31, flapStall: 26,
    flapDrag: 0.0016, induced: 2.2, loadShare: 0.4, bank: 0.6, brake: 14, airbrake: 5,
    roll: 3.6, pull: 0.6, turn: 1.4, climb: 0.42, sink: -0.17, flare: -0.07, pitch: 0.6, hard: -6,
    ceiling: 230, easy: 48, homeBank: 1.15, ahead: 1.5, grace: 4 };
  function wing(c) { return c.mesh.userData && c.mesh.userData.jet ? JET : PROP; }

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function toward(v, want, step) { return v < want ? Math.min(want, v + step) : Math.max(want, v - step); }

  /* A key is all or nothing, so its pull comes on in a quarter of a second
     and goes a little quicker; a stick says for itself how far. */
  function command(c, k, dt) {
    var keys = k.keys || 0;
    if (keys * c.keyTurn < 0) c.keyTurn = 0;
    c.keyTurn = toward(c.keyTurn || 0, keys, (keys ? 4 : 6) * dt);
    return clamp(c.keyTurn + (k.stick || 0), -1, 1);
  }

  function wrap(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

  /* Left and right roll it for as long as they are held, right round if he
     likes. Left alone it levels itself slowly, so a short press is an easy
     turn; on its back (past STAYS) it stays there until he rolls it out.
     Flying home, it banks as far as it is asked and no further. */
  var STAYS = 1.9, LEVELS = 0.3;
  function roll(c, w, k, turn, dt) {
    if (c.guided) {
      var off = wrap(-turn * w.homeBank - c.roll);
      c.roll = wrap(c.roll + clamp(off, -w.roll * dt, w.roll * dt));
    } else if (turn) {
      /* the first touch of a key rolls it softly, so a tap is a nudge */
      var soft = k.keys && !k.stick ? 0.35 + 0.65 * Math.abs(c.keyTurn) : 1;
      c.roll = wrap(c.roll - turn * w.roll * soft * dt);
    } else if (Math.abs(c.roll) < STAYS) c.roll = toward(c.roll, 0, LEVELS * dt);
  }

  /* The nose. With the wings level Up and Down climb and sink as gently as a
     landing needs; banked, Up pulls it round the turn; on its back Up and
     Down change places, as the tail then pushes the other way. */
  function pitch(c, w, k, air, low, dt) {
    var pull = k.up ? 1 : k.down ? -1 : 0;
    var over = Math.cos(c.roll), side = Math.sin(c.roll);
    var least = low ? w.flare * (c.flaps ? 0.65 : 1) : w.sink;
    if (air.stall) c.pitch = toward(c.pitch, air.stall.pitch, air.stall.rate * dt);
    else if (!pull || c.guided) {
      var want = k.up ? w.climb : k.down ? least : 0;
      if (c.mesh.position.y > w.ceiling) want = Math.min(want, 0);
      c.pitch = toward(c.pitch, want, w.pitch * dt);
    } else {
      var top = c.mesh.position.y > w.ceiling ? 0 : w.climb;
      c.pitch = toward(c.pitch, pull * over > 0 ? top : least, w.pitch * Math.abs(over) * dt);
      c.yaw += pull * w.pull * side * dt;
    }
  }

  /* Where it is going follows where it points, a moment behind. */
  function travel(c, dt) {
    var flat = c.speed * Math.cos(c.pitch);
    var nose = { x: -Math.sin(c.yaw) * flat, y: c.speed * Math.sin(c.pitch), z: -Math.cos(c.yaw) * flat };
    var lag = c.grounded || !c.air ? 1 : 1 - Math.exp(-6 * dt);
    var v = c.air || { x: 0, y: 0, z: 0 };
    c.air = { x: v.x + (nose.x - v.x) * lag, y: v.y + (nose.y - v.y) * lag, z: v.z + (nose.z - v.z) * lag };
  }

  function fly(c, k, dt, floor) {
    var w = wing(c), p = c.mesh.position, vy = 0;
    var turn = command(c, k, dt), yaw = k.yaw || 0;
    /* a tap moves the throttle a little, a held key soon runs it through */
    c.powerHeld = k.more || k.less ? (c.powerHeld || 0) + dt : 0;
    c.power = clamp(c.power + ((k.more ? 1 : 0) - (k.less ? 1 : 0)) * (c.powerHeld > 0.4 ? 0.7 : 0.2) * dt, 0, 1);
    if (c.guided) c.flaps = 0;
    var air = RC.flightApproach.forces({ airspeed: c.speed, roll: c.roll, grounded: c.grounded,
      power: c.power, braking: k.less, pull: k.up, push: k.down, guided: c.guided, flaps: c.flaps,
      dt: dt, wing: w, state: c });
    c.buffet = air.buffet;
    c.warned = air.warning;
    c.speed = clamp(c.speed + (Math.pow(c.power, w.curve) * w.thrust - air.drag -
      (c.grounded ? 0 : G * Math.sin(c.pitch))) * dt, 0, w.top);
    if (c.grounded) {
      c.roll = 0;
      c.yaw -= clamp(turn + yaw, -1, 1) * Math.min(c.speed, w.steer) / 12 * dt;
      /* the nose comes up only once there is air enough under the wings */
      c.pitch = toward(c.pitch, k.up && c.speed > w.rotate - 3 ? 0.17 : 0, 0.25 * dt);
      if (c.speed > w.rotate && c.pitch > 0.08) c.grounded = false;
      travel(c, dt);
    } else {
      roll(c, w, k, turn, dt);
      /* a descent it can land from; near the ground a jet flares itself */
      pitch(c, w, k, air, p.y - floor < 14, dt);
      /* the lift leans with the wings and takes the aircraft round with it */
      var lean = c.guided ? Math.tan(clamp(c.roll, -w.homeBank, w.homeBank)) : 1.5 * Math.sin(c.roll);
      c.yaw += (G * lean * w.turn / Math.max(c.speed, 18) - yaw * 0.25) * dt;
      travel(c, dt);
      /* on its side or its back the wings hold less of it up */
      vy = c.air.y - air.sink - Math.max(0, 0.5 - Math.cos(c.roll)) * 2;
    }
    c.climb = vy;
    return vy;
  }

  return { wing: wing, fly: fly };
})();
