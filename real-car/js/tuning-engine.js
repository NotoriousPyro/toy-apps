/* Real Car — tuning engine: what the fitted engine and turbo parts do to
 * the pull, rev by rev. Each part adds its own torque curve; a turbo adds
 * boost, which takes time to build and drops when the throttle is lifted
 * or a gear changes. Bigger stages spool later and slower and pull harder
 * at the top. Boost heats the intake air and costs pull unless an
 * intercooler carries the heat off. A stock car gives exactly 1.
 *
 * RC.tuningEngine = {
 *   use(parts)      the driven car's { slot: partId } (js/garage.js)
 *   step(dt, rpm, load, gear) -> factor on the stock pull (js/car.js)
 *   torque(rpm, boost, parts) -> the same factor for any parts, cold
 *   curve(parts)    [{ rpm, torque, boost }] at full throttle, for previews
 *   reset()
 *   state           live { parts, rpm, load, gear, boost (0..1), bar, heat (0..1),
 *                   turbo, shifts, shift ('up'|'down'|null, the last one),
 *                   releases } — shifts and releases only count up, so
 *                   sounds and effects see each one by comparing
 * }
 * No DOM, no THREE. */
window.RC = window.RC || {};
RC.tuningEngine = (function () {
  'use strict';

  /* Shares added to stock torque at these engine speeds. The automatic
     box works the engine mostly between 2000 and 4500 rpm. */
  var RPM = [700, 2000, 3000, 4000, 5000, 6500];
  var CURVES = {
    'intake-sports': [0, 0.02, 0.035, 0.05, 0.055, 0.045],
    'intake-race': [-0.01, 0.01, 0.05, 0.08, 0.09, 0.08],
    'filter-sports': [0, 0.005, 0.01, 0.012, 0.015, 0.015],
    'filter-race': [0, 0.008, 0.015, 0.025, 0.03, 0.03],
    'manifold-sports': [0.01, 0.03, 0.035, 0.015, 0.005, 0],
    'manifold-race': [0, 0.025, 0.055, 0.04, 0.02, 0.01],
    'exhaust-sports': [0.01, 0.03, 0.045, 0.045, 0.035, 0.03],
    'exhaust-race': [-0.01, 0.02, 0.05, 0.07, 0.07, 0.06],
    'ecu-sports': [0.02, 0.03, 0.04, 0.045, 0.045, 0.04],
    'ecu-race': [0.02, 0.04, 0.06, 0.07, 0.075, 0.07],
    'cams-sports': [-0.02, 0, 0.04, 0.07, 0.08, 0.07],
    'cams-race': [-0.06, -0.035, 0.03, 0.11, 0.14, 0.13],
    'pistons-sports': [0.015, 0.025, 0.025, 0.02, 0.015, 0.01],
    'pistons-race': [0.02, 0.035, 0.045, 0.045, 0.035, 0.03],
    'balancing': [0, 0.005, 0.01, 0.025, 0.035, 0.045],
    'intercooler-sports': [0, 0.01, 0.02, 0.02, 0.02, 0.02],
    'intercooler-race': [0, 0.015, 0.035, 0.045, 0.045, 0.04]
  };

  /* from/full: rpm where boost starts and is complete. rise: s to build.
     gain: torque added at full boost. off: torque lost off boost, the
     price of the lower compression. bar: what a gauge would read. */
  var TURBOS = [
    { from: 1100, full: 2200, rise: 0.3, gain: 0.07, off: 0, bar: 0.4 },
    { from: 1500, full: 2800, rise: 0.5, gain: 0.17, off: 0, bar: 0.6 },
    { from: 2000, full: 3500, rise: 0.8, gain: 0.32, off: 0.03, bar: 0.9 },
    { from: 2500, full: 4200, rise: 1.2, gain: 0.5, off: 0.06, bar: 1.3 }
  ];
  /* The ECU brings boost in sooner and quicker. */
  var ECU = { 'ecu-sports': { rise: 0.85, rpm: 150 }, 'ecu-race': { rise: 0.7, rpm: 300 } };
  /* Share of the charge heat each cooler lets through. */
  var COOLING = { 'intercooler-sports': 0.5, 'intercooler-race': 0.2 };
  var HEAT_TAU = 12, HEAT_FADE = 0.35;
  var FALL_TAU = 0.12;
  var SHIFT_KEEP = 0.5;      /* share of boost left after a gear change */
  var STAGES = { 'turbo-stage-1': 1, 'turbo-stage-2': 2, 'turbo-stage-3': 3 };

  var state = { rpm: 700, load: 0, gear: 1, boost: 0, bar: 0, heat: 0, turbo: false,
    shifts: 0, shift: null, releases: 0 };
  var fitted = {};

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function at(curve, rpm) {
    if (rpm <= RPM[0]) return curve[0];
    for (var i = 1; i < RPM.length; i++) {
      if (rpm <= RPM[i]) {
        return curve[i - 1] + (curve[i] - curve[i - 1]) * (rpm - RPM[i - 1]) / (RPM[i] - RPM[i - 1]);
      }
    }
    return curve[curve.length - 1];
  }

  /* The turbo these parts make, or null. */
  function turboOf(parts) {
    if (!parts.turbo) return null;
    var t = TURBOS[STAGES[parts.stage] || 0], e = ECU[parts.ecu];
    return e ? { from: t.from - e.rpm, full: t.full - e.rpm, rise: t.rise * e.rise,
      gain: t.gain, off: t.off, bar: t.bar } : t;
  }

  /* Boost the exhaust can hold at this engine speed, 0..1. */
  function spool(t, rpm) {
    var s = clamp((rpm - t.from) / (t.full - t.from), 0, 1);
    return s * s * (3 - 2 * s);
  }

  function torque(rpm, boost, parts, heat) {
    parts = parts || fitted;
    var sum = 1;
    for (var slot in parts) {
      if (CURVES[parts[slot]]) sum += at(CURVES[parts[slot]], rpm);
    }
    var t = turboOf(parts);
    if (t) sum += t.gain * boost * (1 - HEAT_FADE * (heat || 0)) - t.off * (1 - boost);
    return sum;
  }

  function curve(parts) {
    parts = parts || fitted;
    var t = turboOf(parts), out = [];
    for (var rpm = 1000; rpm <= 6500; rpm += 250) {
      var boost = t ? spool(t, rpm) : 0;
      out.push({ rpm: rpm, torque: torque(rpm, boost, parts), boost: boost });
    }
    return out;
  }

  function use(parts) {
    fitted = parts || {};
    state.parts = fitted;
    if (!fitted.turbo) state.boost = state.bar = state.heat = 0;
    state.turbo = !!fitted.turbo;
  }

  function step(dt, rpm, load, gear) {
    var t = turboOf(fitted);
    var lifted = state.load > 0.5 && load <= 0;
    if (gear !== state.gear) {
      state.shift = gear > state.gear ? 'up' : 'down';
      state.shifts++;
      state.boost *= SHIFT_KEEP;
    }
    if (lifted && state.boost > 0.3) state.releases++;
    state.rpm = rpm;
    state.load = load;
    state.gear = gear;
    if (t) {
      var want = load * spool(t, rpm);
      var tau = want > state.boost ? t.rise / 2 : FALL_TAU;
      state.boost += (want - state.boost) * (1 - Math.exp(-dt / tau));
      var cool = COOLING[fitted.intercooler];
      var hot = state.boost * (cool === undefined ? 1 : cool);
      state.heat += (hot - state.heat) * (1 - Math.exp(-dt / HEAT_TAU));
      state.bar = state.boost * t.bar;
    }
    return torque(rpm, state.boost, fitted, state.heat);
  }

  function reset() {
    state.rpm = 700;
    state.load = state.boost = state.bar = state.heat = 0;
    state.gear = 1;
    state.shift = null;
  }

  return { state: state, use: use, step: step, torque: function (rpm, boost, parts) {
    return torque(rpm, boost, parts);
  }, curve: curve, reset: reset };
})();
