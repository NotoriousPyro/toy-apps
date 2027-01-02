/* Real Car — tuning engine: what the fitted engine and turbo parts do to
 * the pull, rev by rev. Each part adds its own torque curve; a turbo adds
 * boost. The exhaust spins its rotor up, which has inertia and coasts down
 * slowly; the pressure it makes is held down by the wastegate and is lost
 * at once when the throttle shuts, as for the moment of a gear change.
 * Bigger stages spool later, slower and longer and pull harder at the top. Boost heats the intake air and costs pull unless an
 * intercooler carries the heat off. A stock car gives exactly 1.
 *
 * RC.tuningEngine = {
 *   use(parts)      the driven car's { slot: partId } (js/garage.js)
 *   step(dt, rpm, load, gear) -> factor on the stock pull (js/car.js)
 *   torque(rpm, boost, parts) -> the same factor for any parts, cold
 *   curve(parts)    [{ rpm, torque, boost }] at full throttle, for previews
 *   airflow(rpm, load, boost) -> 0..1, what the intake draws
 *   reset()
 *   state           live { parts, rpm, load, gear, boost (0..1, the pressure), bar,
 *                   rotor (0..1 of top speed), flow (0..1, intake air),
 *                   valve (pressure stored at the last closing), heat (0..1),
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
     coast: s for the rotor to lose most of its speed with nothing driving it.
     gain: torque added at full boost. off: torque lost off boost, the
     price of the lower compression. bar: what a gauge would read. */
  var TURBOS = [
    { from: 1100, full: 2200, rise: 0.3, coast: 1.0, gain: 0.07, off: 0, bar: 0.4 },
    { from: 1500, full: 2800, rise: 0.5, coast: 1.3, gain: 0.17, off: 0, bar: 0.6 },
    { from: 2000, full: 3500, rise: 0.8, coast: 1.7, gain: 0.32, off: 0.03, bar: 0.9 },
    { from: 2500, full: 4200, rise: 1.2, coast: 2.2, gain: 0.5, off: 0.06, bar: 1.3 }
  ];
  /* The ECU brings boost in sooner and quicker. */
  var ECU = { 'ecu-sports': { rise: 0.85, rpm: 150 }, 'ecu-race': { rise: 0.7, rpm: 300 } };
  /* Share of the charge heat each cooler lets through. */
  var COOLING = { 'intercooler-sports': 0.5, 'intercooler-race': 0.2 };
  var HEAT_TAU = 12, HEAT_FADE = 0.35;
  var FALL_TAU = 0.12, FILL_TAU = 0.06;  /* s, pressure in the intake pipes */
  /* rotor speed at which the wastegate holds full pressure; above it the
     rotor and the air still gain with the revs */
  var REG = 0.85;
  var SHIFT_CUT = 0.18;      /* s the throttle is shut for a gear change */
  var STAGES = { 'turbo-stage-1': 1, 'turbo-stage-2': 2, 'turbo-stage-3': 3 };

  var state = { rpm: 700, load: 0, gear: 1, boost: 0, bar: 0, heat: 0, turbo: false,
    rotor: 0, flow: 0, valve: 0, shifts: 0, shift: null, releases: 0 };
  var fitted = {}, built = '{}', cut = 0;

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
      coast: t.coast, gain: t.gain, off: t.off, bar: t.bar } : t;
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

  function airflow(rpm, load, boost) {
    return clamp(rpm / 6500, 0, 1) * (load > 0 ? 0.35 + 0.25 * load + 0.4 * boost : 0.12);
  }

  /* a turbo at rest: nothing is left over from another build or car */
  function still() {
    state.boost = state.bar = state.rotor = state.flow = state.valve = cut = 0;
  }

  function use(parts) {
    fitted = parts || {};
    state.parts = fitted;
    var now = JSON.stringify(fitted);
    if (now !== built) { still(); state.heat = 0; built = now; }
    state.turbo = !!fitted.turbo;
  }

  function step(dt, rpm, load, gear) {
    var t = turboOf(fitted);
    var lifted = state.load > 0.5 && load <= 0;
    var shifted = gear !== state.gear;
    if (shifted) {
      state.shift = gear > state.gear ? 'up' : 'down';
      state.shifts++;
      cut = SHIFT_CUT;
    }
    if (lifted || shifted) state.valve = state.boost;
    if (lifted && state.valve > 0.3) state.releases++;
    state.rpm = rpm;
    state.load = load;
    state.gear = gear;
    var open = cut > 0 ? 0 : load;
    cut = Math.max(0, cut - dt);
    if (t) {
      var over = clamp((rpm - t.full) / (6500 - t.full), 0, 1);
      var drive = open * (REG * spool(t, rpm) + (1 - REG) * over);
      var tau = drive > state.rotor ? t.rise / 2 : t.coast;
      state.rotor += (drive - state.rotor) * (1 - Math.exp(-dt / tau));
      var want = Math.min(open, state.rotor / REG);
      tau = want > state.boost ? FILL_TAU : FALL_TAU;
      state.boost += (want - state.boost) * (1 - Math.exp(-dt / tau));
      state.flow = airflow(rpm, open, state.boost);
      var cool = COOLING[fitted.intercooler];
      var hot = state.boost * (cool === undefined ? 1 : cool);
      state.heat += (hot - state.heat) * (1 - Math.exp(-dt / HEAT_TAU));
      state.bar = state.boost * t.bar;
    }
    return torque(rpm, state.boost, fitted, state.heat);
  }

  function reset() {
    still();
    state.rpm = 700;
    state.load = state.heat = 0;
    state.gear = 1;
    state.shift = null;
  }

  return { state: state, use: use, step: step, torque: function (rpm, boost, parts) {
    return torque(rpm, boost, parts);
  }, curve: curve, airflow: airflow, reset: reset };
})();
