/* Real Car — how each kind of car drives, for the player at its wheel and
 * for traffic pulling away.
 *
 * RC.vehicleHandling.of(mesh) -> profile. A model names its kind in
 * mesh.userData.handling ('compact', 'sports', ...); else its own name
 * tells. No mesh, or one not known, drives as the sedan.
 *
 * accel  on the throttle curve      lag    s until the throttle is fully in
 * drag   air resistance             gear   speeds the gearbox shifts at
 * top    highest speed it may reach steer  lock left at speed
 * rate   how fast the wheels turn   grip   of the tyres
 * bias   share of braking in front  cg     m, height of the weight
 * turnIn resistance to turning      recovery  how strongly a slide is caught */
window.RC = window.RC || {};
RC.vehicleHandling = (function () {
  'use strict';

  var PROFILES = {
    compact: { accel: 1.1, lag: 0.12, drag: 1, gear: 0.95, top: 1, steer: 1.14, rate: 1.2,
      grip: 1.03, bias: 0.78, cg: 0.55, turnIn: 0.85, recovery: 1.25 },
    sedan: { accel: 1.14, lag: 0.15, drag: 0.95, gear: 1.04, top: 1.06, steer: 1.05, rate: 1.08,
      grip: 1.03, bias: 0.8, cg: 0.55, turnIn: 1, recovery: 1.25 },
    sports: { accel: 1.55, lag: 0.08, drag: 0.8, gear: 1.2, top: 1.2, steer: 1.25, rate: 1.4,
      grip: 1.16, bias: 0.72, cg: 0.46, turnIn: 0.9, recovery: 1.15 },
    van: { accel: 0.9, lag: 0.35, drag: 1.25, gear: 0.92, top: 0.94, steer: 0.88, rate: 0.8,
      grip: 0.94, bias: 0.82, cg: 0.8, turnIn: 1.25, recovery: 1 },
    police: { accel: 1.35, lag: 0.1, drag: 0.85, gear: 1.12, top: 1.15, steer: 1.12, rate: 1.2,
      grip: 1.1, bias: 0.76, cg: 0.55, turnIn: 1, recovery: 1.3 },
    truck: { accel: 0.9, lag: 0.45, drag: 1.1, gear: 0.9, top: 0.9, steer: 0.9, rate: 0.75,
      grip: 0.95, bias: 0.82, cg: 0.9, turnIn: 1.3, recovery: 1 },
    /* js/motorbike.js brings its own figures; these leave them alone */
    bike: { accel: 1, lag: 0, drag: 1, gear: 1, top: 1, steer: 1, rate: 1,
      grip: 1, bias: 0.8, cg: 0.55, turnIn: 1, recovery: 1 }
  };
  var NAMES = { van: 'van', 'police-cruiser': 'police', ambulance: 'truck', 'fire-truck': 'truck',
    motorbike: 'bike' };

  function of(mesh) {
    var named = mesh && (mesh.userData && mesh.userData.handling || NAMES[mesh.name]);
    return PROFILES[named] || PROFILES.sedan;
  }

  return { of: of, PROFILES: PROFILES };
})();
