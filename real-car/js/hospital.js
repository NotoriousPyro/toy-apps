/* The lobby stays in the world. Only the two centre leaves move. */
RC.hospital = (function () {
  'use strict';
  var building, leaves, travel = 0;

  function locate(scene) {
    if (building && building.parent && building.parent.parent === scene) return true;
    var world = scene.getObjectByName('world');
    building = world && world.getObjectByName('hospital');
    if (!building) return false;
    leaves = [];
    building.traverse(function (o) {
      if (o.userData.slide) leaves.push(o);
    });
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
  }

  function inLobby(p) {
    if (!building || !p) return false;
    var front = building.position.z + building.userData.size.z / 2;
    return Math.abs(p.x - building.position.x) < 8.9 && p.z < front && p.z > front - 5.8;
  }

  return {
    update: update,
    inLobby: inLobby,
    handover: function (scene) { if (locate(scene)) slide(1); }
  };
})();
