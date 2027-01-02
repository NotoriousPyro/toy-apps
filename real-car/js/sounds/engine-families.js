/* Real Car — js/sounds/engine-families.js: which engine a vehicle has, by
 * its model. Fitted parts never swap the engine — the car keeps its own
 * voice and the parts show in the revs, the load and the breathing.
 *
 * RC.engineFamilies = { FAMILIES, of(mesh, parts) -> name }
 *
 * motor   the engine engine-cycle.js runs (see its spec and that of
 *         engine-geometry.js). The vehicles are fictional, so each is
 *         assumed to have what its like on a real road has. The revs it
 *         turns are the gearbox's (js/transmission.js), not named here.
 * level   loudness, times the stock car's
 * Classic script, self-registers on window.RC. */
window.RC = window.RC || {};
RC.engineFamilies = (function () {
  'use strict';

  /* firing order and the exhaust bank of each cylinder, cylinder 1 first */
  /* inline four, 1-3-4-2 */
  var FOUR = { fire: [0, 540, 180, 360], bank: [0, 0, 0, 0] };
  /* parallel twin with its cranks a quarter turn apart: 270, then 450 */
  var TWIN = { fire: [0, 270], bank: [0, 0] };
  /* 60 degree V6, 1-4-2-5-3-6, even, the banks in turn */
  var VEE_SIX = { fire: [0, 240, 480, 120, 360, 600], bank: [0, 0, 0, 1, 1, 1] };
  /* cross-plane V8, 1-8-4-3-6-5-7-2, odd cylinders on one side: each bank
     fires unevenly, which is the burble */
  var CROSS_EIGHT = { fire: [0, 630, 270, 180, 450, 360, 540, 90], bank: [0, 1, 0, 1, 0, 1, 0, 1] };
  /* V8 diesel, 1-3-7-2-6-5-4-8, one to four on one side */
  var DIESEL_EIGHT = { fire: [0, 270, 90, 540, 450, 360, 180, 630], bank: [0, 0, 0, 0, 1, 1, 1, 1] };
  /* inline six, 1-5-3-6-2-4 */
  var STRAIGHT_SIX = { fire: [0, 480, 240, 600, 120, 360], bank: [0, 0, 0, 0, 0, 0] };

  /* valve timing and burn: [exhaust], [inlet], degrees the flame takes */
  var MILD = { exhaust: [130, 370], inlet: [350, 580], burn: 45, diesel: false };
  var KEEN = { exhaust: [124, 378], inlet: [342, 592], burn: 40, diesel: false };
  var OIL = { exhaust: [138, 368], inlet: [355, 565], burn: 28, diesel: true };

  function motor(layout, timing, own) {
    /* as stock: js/sounds/engine-parts.js changes these */
    return Object.assign({ draw: 1, loud: 1, leak: 0.08, lope: 1 }, layout, timing, own);
  }

  var FAMILIES = {
    /* 2.0 petrol */
    everyday: { level: 1, motor: motor(FOUR, MILD, { bore: 86, stroke: 86, rod: 143,
      compression: 10, runner: [2.1], muffle: 1500, rough: 0.07, respond: 0.02 }) },
    /* 1.4 petrol */
    light: { level: 0.9, motor: motor(FOUR, MILD, { bore: 74.5, stroke: 80, rod: 133,
      compression: 10.5, runner: [1.8], muffle: 2100, rough: 0.06, respond: 0.018 }) },
    /* 5.7 V8, lumpy at idle */
    muscle: { level: 1.2, motor: motor(CROSS_EIGHT, KEEN, { bore: 99.5, stroke: 92, rod: 155,
      compression: 10.5, runner: [1.9, 2.35], muffle: 1300, rough: 0.14, respond: 0.025 }) },
    /* 3.7 V6 */
    police: { level: 1.05, motor: motor(VEE_SIX, KEEN, { bore: 95.5, stroke: 86.7, rod: 153,
      compression: 10.8, runner: [2, 2.3], muffle: 2400, rough: 0.05, respond: 0.018 }) },
    /* 2.2 turbo diesel */
    van: { level: 1.1, motor: motor(FOUR, OIL, { bore: 86, stroke: 94.6, rod: 154,
      compression: 15.7, runner: [2.6], muffle: 1000, rough: 0.08, respond: 0.06 }) },
    /* 6.7 V8 turbo diesel */
    ambulance: { level: 1.2, motor: motor(DIESEL_EIGHT, OIL, { bore: 99, stroke: 108, rod: 176,
      compression: 16.2, runner: [2.8, 3.2], muffle: 900, rough: 0.07, respond: 0.09 }) },
    /* the pumper's 8.9 litre six (js/firetruck-drive.js) */
    pumper: { level: 1.3, motor: motor(STRAIGHT_SIX, OIL, { bore: 114, stroke: 145, rod: 216,
      compression: 16.6, runner: [3.4], muffle: 800, rough: 0.06, respond: 0.15 }) },
    /* 700 twin, as the two cylinders the bike shows */
    bike: { level: 0.95, motor: motor(TWIN, KEEN, { bore: 80, stroke: 69.6, rod: 117,
      compression: 11, runner: [1.1], muffle: 3000, rough: 0.09, respond: 0.012 }) }
  };
  /* by how the model drives (vehicle-handling.js) */
  var BY_KIND = { compact: 'light', sports: 'muscle', police: 'police', bike: 'bike',
    van: 'van', truck: 'ambulance', firetruck: 'pumper' };

  function of(mesh, parts) {
    var handling = RC.vehicleHandling;
    var kind = 'sedan';
    if (handling && mesh) {
      var profile = handling.of(mesh);
      for (var k in handling.PROFILES) if (handling.PROFILES[k] === profile) kind = k;
    }
    /* Fitted parts change this engine (js/sounds/engine-parts.js), not which
       engine it is: swapping in another car's would change its identity. */
    return BY_KIND[kind] || 'everyday';
  }

  return { FAMILIES: FAMILIES, of: of };
})();
