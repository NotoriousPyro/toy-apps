/* Real Car — js/sounds/engine-perspective.js: how the engine's three sources
 * sound from where the camera is. The tail pipe leads behind the car, intake
 * and block at the bonnet; inside the cabin the air paths are filtered and
 * the block still comes through. The sources are only weighed and filtered,
 * never played twice, so the note runs on through every change of view.
 *
 * RC.enginePerspective = { hear(at, car), from(camera, mesh),
 *   create(ac, buses, dest) }
 * hear    pure. at: the listener in the car's own metres (-Z is its nose);
 *         car: { size: { x, z, height }, enclosed, open (0..1, its doors) }
 *         -> { gain: { outlet, intake, block }, hz: { the same }, cabin 0..1 }
 * from    hear() for a three.js camera and a car's model
 * create  puts engine-acoustics.js' buses through one filter and one level
 *         each on the way to dest: { update(heard, t), nodes } */
window.RC = window.RC || {};
RC.enginePerspective = (function () {
  'use strict';

  var SOURCES = ['outlet', 'intake', 'block'];
  var STOCK = { x: 1.8, z: 4.5, height: 1.45 };
  /* levels at the two ends of the car; round its sides they pass evenly */
  var NOSE = { outlet: 0.55, intake: 1.4, block: 1.35 };
  var TAIL = { outlet: 1.2, intake: 0.5, block: 0.8 };
  var CABIN = { outlet: 0.8, intake: 0.6, block: 1.1 };
  var OPEN_HZ = 18000;                  /* nothing is taken away */
  var CABIN_HZ = { outlet: 600, intake: 900, block: 2000 };
  /* the cabin, as shares of the car's width and length */
  var CABIN_X = 0.45, CABIN_Z = 0.28;
  var EDGE = 0.3;                       /* m over which one gets in or out */
  var DOOR_WIDE = 1.15;                 /* rad, as models/vehicle-access.js opens one */
  var DOOR_LETS = 0.6;                  /* of the outside, through an open door */
  var EASE = 0.08;                      /* s */

  function clamp(v) { return Math.min(1, Math.max(0, v)); }

  function within(distance, half) { return clamp((half + EDGE - Math.abs(distance)) / EDGE); }

  function hear(at, car) {
    var size = car.size || STOCK;
    var flat = Math.hypot(at.x, at.z);
    var back = flat ? (1 + at.z / flat) / 2 : 0.5;
    var inside = !car.enclosed ? 0 : within(at.x, size.x * CABIN_X) *
      within(at.z, size.z * CABIN_Z) * within(at.y - size.height / 2, size.height / 2);
    var cabin = inside * (1 - DOOR_LETS * clamp(car.open || 0));
    var out = { gain: {}, hz: {}, cabin: cabin };
    SOURCES.forEach(function (name) {
      var outside = NOSE[name] + (TAIL[name] - NOSE[name]) * back;
      out.gain[name] = outside + (CABIN[name] - outside) * cabin;
      /* by octaves, as the ear has it */
      out.hz[name] = OPEN_HZ * Math.pow(CABIN_HZ[name] / OPEN_HZ, cabin);
    });
    return out;
  }

  /* how far the widest front door stands open; one torn off is all open */
  function doorsOpen(mesh) {
    return ['doorLeft', 'doorRight'].reduce(function (most, name) {
      var door = mesh.getObjectByName(name);
      if (!door) return most;
      return Math.max(most, door.visible ? Math.abs(door.rotation.y) / DOOR_WIDE : 1);
    }, 0);
  }

  function from(camera, mesh) {
    mesh.updateWorldMatrix(true, false);
    return hear(mesh.worldToLocal(camera.position.clone()), {
      size: mesh.userData.size,
      enclosed: !mesh.userData.lean,    /* a motorbike has no cabin */
      open: doorsOpen(mesh)
    });
  }

  function create(ac, buses, dest) {
    var paths = {}, nodes = [];
    SOURCES.forEach(function (name) {
      var filter = ac.createBiquadFilter(), level = ac.createGain();
      filter.type = 'lowpass';
      filter.frequency.value = OPEN_HZ;
      filter.Q.value = -3;              /* dB: no peak at the corner */
      buses[name].disconnect();
      buses[name].connect(filter);
      filter.connect(level);
      level.connect(dest);
      paths[name] = { filter: filter, level: level };
      nodes.push(filter, level);
    });

    function update(heard, t) {
      SOURCES.forEach(function (name) {
        paths[name].level.gain.setTargetAtTime(heard.gain[name], t, EASE);
        paths[name].filter.frequency.setTargetAtTime(heard.hz[name], t, EASE);
      });
    }

    return { update: update, nodes: nodes };
  }

  return { hear: hear, from: from, create: create };
})();
