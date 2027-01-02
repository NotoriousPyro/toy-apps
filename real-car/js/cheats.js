/* Session-only switches. The host publishes settings and grants in LAN, and
   in a dedicated city its owner. */
window.RC = window.RC || {};
RC.cheats = (function () {
  'use strict';

  var invincible = false, infiniteAmmo = false, vehicleDamage = true;
  var lan = RC.lan;

  function editable() {
    return !lan || lan.role !== 'guest' || !!lan.owner;
  }

  function publish(grant, peer) {
    /* a city passes its owner's switches on to the others */
    if (!lan || lan.role !== 'host' && !lan.owner) return;
    /* a fourth, only while it is on: no damage to vehicles */
    var switches = [invincible, infiniteAmmo, grant];
    if (!vehicleDamage) switches.push(true);
    lan.send('cheats', switches, peer);
  }

  /* With vehicle damage off: is this a car or aircraft that a player drives
     or flies here? Asked where damage is done, each time. A friend's car is
     drawn here as a copy, and is his. */
  function protectsVehicle(mesh) {
    if (vehicleDamage || !mesh) return false;
    if (mesh.userData && mesh.userData.lanGhost) return true;
    if (RC.flight && RC.flight.active()) return mesh === RC.flight.craft.mesh;
    var ps = RC.player && RC.player.state;
    if (!ps || ps.mode !== 'driving' && ps.mode !== 'tank') return false;
    return mesh === (ps.car && ps.car.mesh || RC.car.mesh);
  }

  function set(name, value) {
    if (!editable()) return;
    if (name === 'invincible') invincible = !!value;
    else if (name === 'infiniteAmmo') infiniteAmmo = !!value;
    else if (name === 'vehicleDamage') vehicleDamage = !!value;
    else return;
    publish(false);
  }

  function grant() {
    if (!editable()) return;
    RC.weapons.grantAll();
    publish(true);
  }

  if (lan) {
    lan.define('cheats', { valid: function (data) {
      return Array.isArray(data) && (data.length === 3 || data.length === 4) &&
        data.every(function (value) { return typeof value === 'boolean'; }) ? data : null;
    } });
    lan.on('cheats', function (data, from) {
      if (lan.role !== 'guest' || from !== 1) return;
      invincible = data[0];
      infiniteAmmo = data[1];
      vehicleDamage = !data[3];
      if (data[2]) RC.weapons.grantAll();
    });
    lan.on('join', function (peer) { publish(false, peer); });
    lan.on('end', function () {
      invincible = infiniteAmmo = false;
      vehicleDamage = true;
    });
  }

  /* Find firm ground outside the wreck and nearby static obstacles. */
  function escape(position, heading, reach) {
    for (var step = 0; step < 6; step++) {
      for (var i = 0; i < 8; i++) {
        var angle = heading + Math.PI * i / 4;
        var x = position.x + Math.cos(angle) * (reach + step * 2);
        var z = position.z - Math.sin(angle) * (reach + step * 2);
        var blocked = RC.car.solidsNear(x, z, 2).some(function (solid) {
          var dx = x - solid.x, dz = z - solid.z;
          return Math.abs(dx * solid.cos - dz * solid.sin) < solid.hx + 0.6 &&
            Math.abs(dx * solid.sin + dz * solid.cos) < solid.hz + 0.6;
        });
        if (!blocked) return new THREE.Vector3(x, 0, z);
      }
    }
    return RC.world.startPose().pos.clone();
  }

  /* his own purse only; saved like any other money */
  function addCash() {
    if (!editable()) return false;
    try { window.giveCash(1000000); }
    catch (e) { return false; }      /* more than can be counted exactly */
    return true;
  }

  return {
    editable: editable, set: set, grant: grant, escape: escape, addCash: addCash,
    protectsVehicle: protectsVehicle,
    get vehicleDamage() { return vehicleDamage; },
    get invincible() { return invincible; },
    get infiniteAmmo() { return infiniteAmmo; }
  };
})();
