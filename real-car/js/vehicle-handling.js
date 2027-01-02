/* Real Car — how each kind of car drives, for the player at its wheel and
 * for traffic pulling away.
 *
 * RC.vehicleHandling.of(mesh) -> profile. A model names its kind in
 * mesh.userData.handling ('compact', 'sports', ...); else its own name
 * tells. No mesh, or one not known, drives as the sedan.
 *
 * accel  on the throttle curve      lag    s until the throttle is fully in
 * drag   air resistance
 * top    highest speed it may reach steer  lock left at speed
 * rate   how fast the wheels turn   grip   of the tyres
 * bias   share of braking in front  cg     m, height of the weight
 * turnIn resistance to turning      recovery  how strongly a slide is caught
 * driven the axle the engine turns */
window.RC = window.RC || {};
RC.vehicleHandling = (function () {
  'use strict';

  var PROFILES = {
    compact: { driven: 'front', accel: 1.1, lag: 0.12, drag: 1, top: 1, steer: 1.14, rate: 1.2,
      grip: 1.03, bias: 0.78, cg: 0.55, turnIn: 0.85, recovery: 1.25 },
    sedan: { driven: 'rear', accel: 1.14, lag: 0.15, drag: 0.95, top: 1.06, steer: 1.05, rate: 1.08,
      grip: 1.03, bias: 0.8, cg: 0.55, turnIn: 1, recovery: 1.25 },
    sports: { driven: 'rear', accel: 1.55, lag: 0.08, drag: 0.8, top: 1.2, steer: 1.25, rate: 1.4,
      grip: 1.16, bias: 0.72, cg: 0.46, turnIn: 0.9, recovery: 1.15 },
    van: { driven: 'rear', accel: 0.9, lag: 0.35, drag: 1.25, top: 0.94, steer: 0.88, rate: 0.8,
      grip: 0.94, bias: 0.82, cg: 0.8, turnIn: 1.25, recovery: 1 },
    police: { driven: 'rear', accel: 1.35, lag: 0.1, drag: 0.85, top: 1.15, steer: 1.12, rate: 1.2,
      grip: 1.1, bias: 0.76, cg: 0.55, turnIn: 1, recovery: 1.3 },
    truck: { driven: 'rear', accel: 0.9, lag: 0.45, drag: 1.1, top: 0.9, steer: 0.9, rate: 0.75,
      grip: 0.95, bias: 0.82, cg: 0.9, turnIn: 1.3, recovery: 1 },
    /* weighs and corners as a truck; its turbo diesel answers the pedal
       sooner, and its pull comes from js/firetruck-drive.js */
    firetruck: { driven: 'rear', accel: 0.9, lag: 0.2, drag: 1.1, top: 0.9, steer: 0.9, rate: 0.75,
      grip: 0.95, bias: 0.82, cg: 0.9, turnIn: 1.3, recovery: 1 },
    /* js/motorbike.js brings its own figures; these leave them alone */
    bike: { accel: 1, lag: 0, drag: 1, top: 1, steer: 1, rate: 1,
      grip: 1, bias: 0.8, cg: 0.55, turnIn: 1, recovery: 1 }
  };
  var NAMES = { van: 'van', 'police-cruiser': 'police', ambulance: 'truck', 'fire-truck': 'firetruck',
    motorbike: 'bike' };

  function profile(kind) { return PROFILES[kind] || PROFILES.sedan; }
  function of(mesh) {
    return profile(mesh && (mesh.userData && mesh.userData.handling || NAMES[mesh.name]));
  }

  return { of: of, profile: profile, PROFILES: PROFILES };
})();
