/* Real Car — tuning audio: what the driven car's turbo is doing, as the
 * engine sound takes it (js/sounds/engine-boost.js). The shaft, the pressure
 * and the air are the drivetrain's own (RC.tuningEngine.state); here a lift
 * or the shut of a gear change is told apart as one release. A car without a
 * turbo, and one nobody drives, has none of it.
 *
 * RC.tuningAudio = { turbo(engine, now) -> { stage, rotor, boost, flow,
 *                                            vents, vented } }
 * engine  RC.tuningEngine.state, or a LAN friend's likeness of it, or null
 * now     { t: audio clock s, rpm, load, driving } */
window.RC = window.RC || {};
RC.tuningAudio = (function () {
  'use strict';

  var LEAST = 0.3;         /* pressure under which nothing is heard let go */
  var APART = 0.3;         /* s: a lift and a shift together are one */

  var seen = null;         /* the counts of the last frame */
  var vents = 0, vented = 0, letGo = -1;

  function turbo(engine, now) {
    var parts = engine && engine.parts || {};
    if (!parts.turbo || !now.driving) {
      seen = null;
      return { stage: 0, rotor: 0, boost: 0, flow: 0, vents: vents, vented: vented };
    }
    var boost = engine.boost || 0;
    if (seen) {
      var shifted = engine.shifts !== seen.shifts && engine.shift === 'up';
      var held = engine.valve !== undefined ? engine.valve : seen.boost;
      if ((shifted || engine.releases !== seen.releases) && held > LEAST && now.t - letGo >= APART) {
        letGo = now.t;
        vents++;
        vented = held;
      }
    }
    seen = { shifts: engine.shifts, releases: engine.releases, boost: boost };
    return { stage: +(/\d$/.exec(parts.stage || '') || [0])[0], rotor: engine.rotor || 0, boost: boost,
      flow: engine.flow !== undefined ? engine.flow : RC.tuningEngine.airflow(now.rpm, now.load, boost),
      vents: vents, vented: vented };
  }

  return { turbo: turbo };
})();
