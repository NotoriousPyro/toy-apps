/* Keep every AI driver subject to the same condition as the vehicle it
   occupies. Condition belongs to the mesh, so handing over the keys
   never restores traction or engine power. */
window.RC = window.RC || {};
RC.aiVehicleDamage = (function () {
  'use strict';

  function canRoll(wheels) {
    // An AI driver pulls up on a bare hub instead of staying in service.
    return !wheels || wheels.can !== false && !wheels.lost.length;
  }

  function mobile(mesh) {
    return !!mesh && canRoll(RC.models.wheelDamage.effects(mesh)) && RC.car.health.state(mesh) === 'ok';
  }

  function power(mesh) {
    var health = RC.car.health;
    var body = Math.max(0, Math.min(1, health.of(mesh) / health.max));
    return Math.min(0.45 + body * 0.55, 1 - Math.min(0.35, mesh.userData.panelDrag || 0));
  }

  function speed(mesh, current, target, acceleration, brake, dt, wheels) {
    var motor = power(mesh);
    var drive = wheels ? wheels.drive : 1;
    var stopping = wheels ? wheels.brake : 1;
    if (!canRoll(wheels) || RC.car.health.state(mesh) !== 'ok') target = 0;
    else {
      target *= Math.sqrt(motor);
      if (wheels) target = Math.min(target, wheels.maxSpeed);
    }
    var next = current < target ? Math.min(target, current + acceleration * motor * drive * dt) :
      Math.max(target, current - brake * stopping * dt);
    var drag = (wheels ? wheels.drag : 0) + (mesh.userData.panelDrag || 0) * 2;
    return Math.max(0, next - drag * Math.min(1, next / 7) * dt);
  }

  return { mobile: mobile, power: power, speed: speed };
})();
