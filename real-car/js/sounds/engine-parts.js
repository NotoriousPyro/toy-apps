/* Real Car — js/sounds/engine-parts.js: what fitted parts do to the engine
 * that is heard. They change the engine itself (its valve timing, squeeze,
 * pipes and silencer), so they sound in its own pulses.
 *
 * RC.engineParts = { of(motor, parts) -> motor }
 * motor  as js/sounds/engine-families.js has it; handed back as it is for a
 *        stock car, and the same object for the same parts every time
 * parts  { slot: partId } as js/tuning-parts.js fits them
 * No DOM, no audio. */
window.RC = window.RC || {};
RC.engineParts = (function () {
  'use strict';

  var made = new WeakMap();        /* motor -> { levels: its tuned motor } */

  /* 0 stock, 1 sports or the only one there is, 2 race */
  function level(id) { return !id ? 0 : /-race$/.test(id) ? 2 : 1; }

  /* a valve's [opens, shuts], held open longer */
  function wider(window, before, after) { return [window[0] - before, window[1] + after]; }

  function tuned(motor, l) {
    return Object.assign({}, motor, {
      /* cams open earlier and shut later, and overlap into a lope at idle */
      exhaust: wider(motor.exhaust, 7 * l.cams, 6 * l.cams),
      inlet: wider(motor.inlet, 6 * l.cams, 10 * l.cams),
      lope: motor.lope + l.cams,
      compression: motor.compression + 0.6 * l.pistons,
      /* a freer intake is heard breathing */
      draw: motor.draw + 0.3 * l.intake,
      /* a manifold's branches are shorter */
      runner: motor.runner.map(function (m) { return m * (1 - 0.07 * l.manifold); }),
      /* a free silencer lets more and higher through, a turbine in the way
         takes the edge off the pulses */
      loud: motor.loud * (1 + 0.3 * l.exhaust) * (l.turbo ? 0.75 : 1),
      leak: motor.leak + 0.135 * l.exhaust,
      muffle: motor.muffle * (1 + 0.25 * l.exhaust) * (l.turbo ? 0.8 : 1)
    });
  }

  function of(motor, parts) {
    var p = parts || {};
    var l = { cams: level(p.cams), pistons: level(p.pistons), manifold: level(p.manifold),
      intake: Math.max(level(p.intake), level(p.filter)), exhaust: level(p.exhaust),
      turbo: level(p.turbo) };
    var key = Object.keys(l).map(function (k) { return l[k]; }).join('');
    if (!+key) return motor;
    var mine = made.get(motor);
    if (!mine) made.set(motor, mine = {});
    return mine[key] || (mine[key] = tuned(motor, l));
  }

  return { of: of };
})();
