/* The lobby stays in the world. Only the two centre leaves move. */
RC.hospital = (function () {
  'use strict';
  var building, leaves, inner, travel = 0, back = 0;

  function locate(scene) {
    if (building && building.parent && building.parent.parent === scene) return true;
    var world = scene.getObjectByName('world');
    building = world && world.getObjectByName('hospital');
    if (!building) return false;
    leaves = [];
    inner = [];
    building.traverse(function (o) {
      if (o.userData.slide) leaves.push(o);
      if (o.userData.stairDoor) inner.push(o);
    });
    back = 0;
    travel = 0;
    return true;
  }

  function slide(amount) {
    travel = amount;
    leaves.forEach(function (leaf) {
      leaf.position.x = leaf.userData.slide * travel;
    });
  }

  function update(scene, player, dt) {
    if (!locate(scene)) return;
    var p = player.pos, b = building.position;
    var near = player.mode === 'foot' && Math.abs(p.x - b.x) < 3.6 &&
      Math.abs(p.z - (b.z + building.userData.size.z / 2 - 1.04)) < 3.8;
    var job = RC.ambulanceJobs && RC.ambulanceJobs.state;
    var open = near || (job && (job.phase === 'wheel' || job.phase === 'unload'));
    var next = open ? Math.min(1, travel + dt * 2.5) : Math.max(0, travel - dt * 1.6);
    if (next !== travel) slide(next);
    /* the pair to the stairs, at the back of reception */
    var at = Math.abs(p.x - b.x) < 2.6 && Math.abs(p.z - (b.z + building.userData.size.z / 2 - 5.8)) < 2.2 &&
      player.mode === 'foot';
    var then = Math.max(0, Math.min(1, back + (at ? dt * 2.5 : -dt * 1.6)));
    if (then === back) return;
    back = then;
    inner.forEach(function (leaf) { leaf.position.x = leaf.userData.stairDoor * (0.69 + back * 1.3); });
  }

  var CEILING = 3.85;   /* m: reception's, as models/buildings.js builds it */

  function inLobby(p) {
    if (!building || !p) return false;
    var front = building.position.z + building.userData.size.z / 2;
    /* where it has come down there is no room to be in */
    if (RC.buildingDamage && RC.buildingDamage.fallenAt(building, p.x, p.z)) return false;
    return Math.abs(p.x - building.position.x) < 8.9 && p.z < front && p.z > front - 5.8;
  }

  /* For world/indoor-visibility.js: reception shows the town only through
     its glass front; the stairs behind it lead to no window of this height. */
  function shelter(eye) {
    if (!inLobby(eye) || !(eye.y > 0 && eye.y < CEILING)) return null;
    var x = building.position.x, front = building.position.z + building.userData.size.z / 2;
    var floors = building.parent.getObjectByName('hospital-floors');
    return { building: building, keep: floors ? [floors] : [], openings: [new THREE.Box3(
      new THREE.Vector3(x - 8.9, 0, front - 1.2), new THREE.Vector3(x + 8.9, CEILING, front))] };
  }

  return {
    update: update,
    inLobby: inLobby,
    shelter: shelter,
    handover: function (scene) { if (locate(scene)) slide(1); }
  };
})();
