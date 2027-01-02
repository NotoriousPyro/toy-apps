/* Real Car — what moves on another player's car: the emergency lamps, the
 * brake lamps and the road wheels. A car's row (vehicles.js) ends with
 * [lamps, front wheels' angle in milliradians (left is positive), speed in
 * cm/s (reverse is negative)], where lamps packs the siren on bit 0 and the
 * brake lamps on bit 1. */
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
    var lamps = driven && mesh.userData.sirenActive ? 1 : 0;
    /* his own brake lamps, as car.js lightBrakes shows them; a car left
       standing (driven 0) says nothing, so no lamp stays on after him */
    if (driven && RC.car && RC.car.braking && RC.car.braking()) lamps |= 2;
    return [lamps, Math.round(steer * 1000),
      driven ? Math.round((speed || 0) * 100) : 0];
  }

  /* c is a drawn car of vehicles.js: { mesh, row, at, burnt } */
  function update(c, driver, dt, now) {
    var mesh = c.mesh, r = c.row;
    var flags = r[10] | 0;                 /* a row may predate the packing */
    var siren = !!(flags & 1) && !c.burnt;
    /* every frame while on, for the flash, and once more to put it out */
    if (siren || mesh.userData.sirenActive) {
      mesh.userData.sirenActive = siren;
      RC.police.signal(mesh, driver * 0.3, siren, now / 1000);
    }
    /* the brake lamps on bit 1: bright while he holds the pedal, dim when he
       releases it, dark on a wreck — written on a change only */
    var braking = !!(flags & 2) && !c.burnt;
    if (!!c.braking !== braking) {
      c.braking = braking;
      if (RC.traffic && RC.traffic.lightBrakes) RC.traffic.lightBrakes(c, braking);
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
