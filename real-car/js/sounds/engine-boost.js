/* Real Car — js/sounds/engine-boost.js: what a turbo adds at the intake,
 * sample by sample. The air it moves rushes, its shaft is heard faintly as
 * fast as it turns, plainer while it spins up, and the charge caught by a
 * shutting throttle is let go: a big one flutters back through the blades, a
 * small one is one breath. A bigger stage sounds lower and rushes harder. With the shaft at rest and nothing
 * to let go it is silent.
 *
 * It runs where engine-cycle.js runs, and allocates nothing while it does.
 *
 * RC.engineBoost = { create(rate) -> { tune(c), run(noise) -> sample } }
 * c      { rotor: 0..1 of top speed, boost: 0..1, flow: 0..1 intake air,
 *          stage: 0..3, vents: releases so far, vented: 0..1 the pressure of
 *          the last }
 * noise  white, -1..1 */
(function (root) {
  'use strict';
  var RC = root.RC = root.RC || {};

  var SHAFT = 2400;             /* Hz of the shaft's tone at full speed, about */
  var HUM = 0.012;              /* its level at full speed with full air */
  var SPOOL = 0.12;             /* and what spinning up adds */
  var SPOOL_TAU = 0.6;          /* s behind the shaft that "spinning up" is judged */
  var GLIDE = 0.05;             /* s the levels take to follow */
  var FLUTTERS = 0.75;          /* pressure over which a release flutters */
  var FLUTTER = [30, 16];       /* Hz, slowing as the pressure goes */
  var VENT_TAU = 0.14;          /* s a release dies away in */

  function pole(hz, rate) { return 1 - Math.exp(-2 * Math.PI * hz / rate); }

  /* noise between two corners: low is its low-pass state's [under, over] */
  function band(x, state, under, over) {
    state[0] += under * (x - state[0]);
    state[1] += over * (x - state[1]);
    return state[0] - state[1];
  }

  function create(rate) {
    var follow = pole(1 / (2 * Math.PI * GLIDE), rate), fade = Math.exp(-1 / (VENT_TAU * rate));
    var rushing = [0, 0], venting = [0, 0];
    var recent = pole(1 / (2 * Math.PI * SPOOL_TAU), rate), rotor = 0, lagged = 0;
    var under = 0, over = 0, ventUnder = 0, ventOver = 0;
    var hz = 0, whistle = 0, rush = 0, toHz = 0, toWhistle = 0, toRush = 0;
    var phase = 0, beat = 0, vent = 0, pressure = 0, seen = null;

    function tune(c) {
      var stage = c.stage || 0;
      rotor = c.rotor;
      toHz = SHAFT * (0.25 + 0.75 * c.rotor) * (1 - 0.07 * stage);
      toWhistle = HUM * c.rotor * c.rotor * c.flow;
      toRush = c.boost * c.flow * (0.7 + 0.14 * stage);
      under = pole(1100 + 2800 * c.flow, rate);
      over = pole(500 + 1200 * c.flow, rate);
      if (seen !== null && c.vents !== seen) {
        pressure = c.vented;
        vent = 0.9 * pressure;
        beat = 0;
        /* the more there was, the lower its tail */
        ventUnder = pole(3200 - 1400 * pressure, rate);
        ventOver = pole(900 - 400 * pressure, rate);
      }
      seen = c.vents;
    }

    function run(noise) {
      hz += follow * (toHz - hz);
      lagged += recent * (rotor - lagged);
      whistle += follow * (toWhistle + SPOOL * rotor * Math.max(0, rotor - lagged) - whistle);
      rush += follow * (toRush - rush);
      phase += hz / rate;
      if (phase >= 1) phase -= 1;
      var out = whistle * Math.sin(2 * Math.PI * phase) + rush * band(noise, rushing, under, over);
      if (vent > 1e-4) {
        var pulse = 1;
        if (pressure > FLUTTERS) {
          beat += (FLUTTER[1] + (FLUTTER[0] - FLUTTER[1]) * vent / pressure) / rate;
          pulse = Math.pow(0.5 + 0.5 * Math.cos(2 * Math.PI * beat), 3) * 1.6;
        }
        out += vent * pulse * band(noise, venting, ventUnder, ventOver);
        vent *= fade;
      }
      return out;
    }

    return { tune: tune, run: run };
  }

  RC.engineBoost = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
