/* Real Car — what moves on another player's car: the emergency lamps and
 * the road wheels. A car's row (vehicles.js) ends with [siren, front wheels'
 * angle in milliradians (left is positive), speed in cm/s (reverse is
 * negative)]. */
RC.lanVehicleVisuals = (function () {
  'use strict';

  var STALE = 500;          /* ms without a row: the wheels stop */

  function front(w, i) {
    return w.userData.front === undefined ? i < 2 : w.userData.front;
  }

  /* the three fields, read off the car its driver sees */
  function fields(mesh, driven, speed) {
    var wheels = mesh.userData.wheels || [], steer = 0;
    for (var i = 0; i < wheels.length; i++) {
      if (front(wheels[i], i)) { steer = wheels[i].rotation.y; break; }
    }
    return [driven && mesh.userData.sirenActive ? 1 : 0, Math.round(steer * 1000),
      driven ? Math.round((speed || 0) * 100) : 0];
  }

  /* c is a drawn car of vehicles.js: { mesh, row, at, burnt } */
  function update(c, driver, dt, now) {
    var mesh = c.mesh, r = c.row;
    var siren = !!r[10] && !c.burnt;
    /* every frame while on, for the flash, and once more to put it out */
    if (siren || mesh.userData.sirenActive) {
      mesh.userData.sirenActive = siren;
      RC.police.signal(mesh, driver * 0.3, siren, now / 1000);
    }
    var wheels = mesh.userData.wheels;
    if (!wheels || c.burnt) return;
    var roll = now - c.at < STALE ? r[12] / 100 * dt : 0;
    for (var i = 0; i < wheels.length; i++) {
      var w = wheels[i], spin = w.userData.spin || w;
      if (spin === w && w.rotation.order !== 'YXZ') w.rotation.reorder('YXZ');
      if (front(w, i)) w.rotation.y += (r[11] / 1000 - w.rotation.y) * Math.min(1, dt * 12);
      spin.rotation.x -= roll / (w.userData.radius || 0.33);
    }
  }

  return { fields: fields, update: update };
})();
