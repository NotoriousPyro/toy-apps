/* Real Car — engine state: what the engine is doing, for its sound. The
 * pedal gives a load that moves smoothly on the audio clock, a gear change
 * takes it away for a moment and lets it catch again, and a shut throttle
 * with the car still turning the engine is overrun. The revs are the
 * gearbox's own, standing still too. Only sound is concerned.
 *
 * RC.engineState = { read(now) -> { rpm, load, overrun, shifted }, reset() }
 * now   { t: audio seconds, rpm, pedal: 0..1, gear, speed: m/s } */
window.RC = window.RC || {};
RC.engineState = (function () {
  'use strict';

  var ON = 0.06, OFF = 0.12;        /* s, the load comes and goes */
  var CUT = 0.12, CATCH = 0.16;     /* s, a change unloads, then reconnects */
  var last = null;

  function clamp(v) { return Math.max(0, Math.min(1, v)); }
  function reset() { last = null; }

  function read(now) {
    var t = now.t, pedal = clamp(now.pedal || 0), gear = now.gear || 1;
    /* a first frame, or one after a long silence, starts where things are */
    if (!last || t - last.t > 0.5 || t < last.t) last = { t: t, load: pedal, gear: gear, shiftAt: -1 };
    var dt = t - last.t, shifted = gear === last.gear ? null : gear > last.gear ? 'up' : 'down';
    if (shifted) last.shiftAt = t;
    last.load += (pedal - last.load) * (1 - Math.exp(-dt / (pedal > last.load ? ON : OFF)));
    last.t = t;
    last.gear = gear;
    var since = last.shiftAt < 0 ? Infinity : t - last.shiftAt;
    var load = last.load * clamp((since - CUT) / CATCH);
    var rpm = Math.max(800, Math.min(6000, now.rpm || 800));
    /* rolling with the revs up and nothing asked of it */
    var overrun = (1 - load) * clamp((rpm - 1000) / 900) * clamp((Math.abs(now.speed || 0) - 0.5) / 2);
    if (rpm < 850 && load < 0.05) rpm = 800 + 15 * Math.sin(2 * Math.PI * 4 * t);
    return { rpm: rpm, load: load, overrun: overrun, shifted: shifted };
  }

  return { read: read, reset: reset };
})();
