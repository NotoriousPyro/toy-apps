/* Real Car — js/flight-approach.js: what the air does to a fixed wing that is
 * slow or slowing: lift used, drag, flaps, brakes and the stall.
 *
 * A wing stalls by the angle it meets the air at, here as the share of its
 * greatest lift it is asked for: load × (stalling speed / airspeed)². Flaps
 * lower the stalling speed, a loaded turn raises it, unloading lowers it.
 *
 * RC.flightApproach.forces(s) with s = { airspeed (m/s), roll (rad), grounded,
 * power (0..1), braking, pull, push, guided, flaps (0, 1 half, 2 full), dt,
 * wing (the aircraft's figures), state (keeps stallTime and stalled) }
 * returns { drag (m/s² against the motion), sink (m/s the wing drops),
 * stall: null, or { pitch, rate } the nose falls to,
 * warning: the wing is near its stall, buffet: 0..1 how hard it shudders }.
 * .stallSpeed(wing, flaps) in m/s */
window.RC = window.RC || {};
RC.flightApproach = (function () {
  'use strict';

  var WARN = 0.9;          /* of the greatest lift: horn and shudder */
  var HOLD = 1.2, DEEP = 1.3;  /* s past it, or this far past, and the nose drops */

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function stallSpeed(w, flaps) {
    return w.stall - (w.stall - w.flapStall) * (flaps || 0) / 2;
  }

  /* g: a banked turn takes more lift, pulling in it more still, and pushing
     the stick forward unloads the wing */
  function load(s) {
    if (s.guided) return 1;
    var w = s.wing;
    var turn = 1 + (1 / Math.max(0.2, Math.cos(s.roll)) - 1) * w.loadShare;
    if (s.push) return turn * 0.5;
    return turn * (s.pull ? 1 + 0.5 * Math.min(1, Math.abs(s.roll) / w.bank) : 1);
  }

  function forces(s) {
    var w = s.wing, state = s.state, closed = s.braking && s.power === 0, v = s.airspeed;
    var slow = stallSpeed(w, s.flaps) / Math.max(v, 1);
    var used = s.grounded ? 0 : load(s) * slow * slow;
    state.stallTime = used > 1 ? (state.stallTime || 0) + s.dt : 0;
    if (used > DEEP || state.stallTime > HOLD) state.stalled = true;
    else if (used < WARN) state.stalled = false;
    return {
      drag: (w.drag + w.flapDrag * (s.flaps || 0) / 2) * v * v +
        w.induced * Math.pow(Math.min(used, 1.5), 2) +
        (s.grounded ? 0.5 + (closed ? w.brake : 0) : closed ? w.airbrake : 0),
      sink: used > 1 ? (1 - 1 / used) * (state.stalled ? 14 : 6) : 0,
      stall: state.stalled ? { pitch: -0.35, rate: 0.6 } : null,
      warning: used > WARN,
      buffet: clamp((used - WARN) / 0.3, 0, 1)
    };
  }

  return { forces: forces, stallSpeed: stallSpeed };
})();
