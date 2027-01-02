/* Real Car — js/sounds/engine-families.js: which recorded engine a vehicle
 * has, by its model and the engine fitted to it.
 *
 * RC.engineFamilies = { FAMILIES, of(mesh, parts) -> name }
 *
 * set     the loops, assets/audio/engines/<set>/ (engine-bank.js loads them)
 * pitch   how much higher or lower they are played than the revs say
 * low     Hz under which the engine is thinned out, 0 for none
 * tone    how far the low-pass is opened, times the stock car's
 * level   loudness, times the stock car's
 * pull    how much louder again under full load
 * Classic script, self-registers on window.RC. */
window.RC = window.RC || {};
RC.engineFamilies = (function () {
  'use strict';

  var FAMILIES = {
    everyday: { set: 'stock', pitch: 1, low: 0, tone: 1, level: 1, pull: 0 },
    light: { set: 'variants/light', pitch: 1.3, low: 70, tone: 1.25, level: 0.9, pull: 0.25 },
    muscle: { set: 'variants/muscle', pitch: 0.95, low: 0, tone: 0.9, level: 1.2, pull: 0.35 },
    sports: { set: 'variants/sports', pitch: 1.1, low: 60, tone: 1.6, level: 1.05, pull: 0.2 },
    heavy: { set: 'variants/heavy', pitch: 0.82, low: 0, tone: 0.55, level: 1.25, pull: 0.15 }
  };
  /* by how the model drives (vehicle-handling.js) */
  var BY_KIND = { compact: 'light', sports: 'muscle', police: 'sports', bike: 'sports',
    van: 'heavy', truck: 'heavy' };

  function of(mesh, parts) {
    var handling = RC.vehicleHandling;
    var kind = 'sedan';
    if (handling && mesh) {
      var profile = handling.of(mesh);
      for (var k in handling.PROFILES) if (handling.PROFILES[k] === profile) kind = k;
    }
    var family = BY_KIND[kind] || 'everyday';
    /* cams made to rev, or a big turbo, change what an ordinary car is */
    var fitted = parts || {};
    if ((family === 'everyday' || family === 'light') &&
        (fitted.cams === 'cams-race' || /-[23]$/.test(fitted.turbo && fitted.stage || ''))) family = 'sports';
    return family;
  }

  return { FAMILIES: FAMILIES, of: of };
})();
