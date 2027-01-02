/* Real Car — upper loot: small valuables upstairs, beside what the
 * furniture already carries (models/upper-furnishings.js).
 *
 * RC.upperLoot = {
 *   place(floor)       sets a few things down on clear surfaces of a floor
 *                      from models/upper-rooms.js and adds them to its
 *                      userData.valuables, the same ones every time
 *   supported(floor, v)  false when what v stood on is gone
 *   key(homeId, level)   the floor's name for RC.loot; 0 is the ground floor
 * }
 * Needs three.js and models/loot.js. */
window.RC = window.RC || {};
RC.upperLoot = (function () {
  'use strict';

  var ITEMS = [['laptop', 'Laptop'], ['jewellery', 'Jewellery box'], ['camera', 'Camera'], ['cash', 'Cash'],
    ['necklace', 'Necklace'], ['electronics', 'Phone'], ['wristwatch', 'Wristwatch']];
  var MOST = 3;              /* added to a floor, one to a room */
  var ray = null;

  function meshes(floor) {
    var all = [];
    floor.traverse(function (o) { if (o.isMesh && !o.isInstancedMesh) all.push(o); });
    return all;
  }

  /* the first surface below `from` (floor metres), as a height, or null */
  function under(floor, list, x, from, z, far) {
    ray = ray || new THREE.Raycaster();
    ray.set(floor.localToWorld(new THREE.Vector3(x, from, z)), new THREE.Vector3(0, -1, 0));
    ray.far = far;
    var hit = ray.intersectObjects(list, false)[0];
    return hit ? floor.worldToLocal(hit.point.clone()).y : null;
  }

  /* the height of a clear, flat place for something this size, or null:
     whatever already stands there makes it uneven */
  function clear(floor, list, x, z, top, size) {
    var at = under(floor, list, x, top + 0.45, z, 0.75);
    if (at === null || at < 0.35 || at > 1.15) return null;
    var w = size.x / 2 + 0.02, d = size.z / 2 + 0.02;
    var flat = [[-w, -d], [w, -d], [-w, d], [w, d], [0, -d], [0, d]].every(function (c) {
      var y = under(floor, list, x + c[0], top + 0.45, z + c[1], 0.75);
      return y !== null && Math.abs(y - at) < 0.015;
    });
    return flat ? at : null;
  }

  function seed(text) {
    var n = 0;
    for (var i = 0; i < text.length; i++) n = (n * 31 + text.charCodeAt(i)) >>> 0;
    return n;
  }

  function place(floor) {
    var job = placing(floor), step;
    do step = job.next(); while (!step.done);
  }

  /* the same, yielding between the tries: each casts many rays */
  function* placing(floor) {
    var models = RC.models && RC.models.loot, data = floor.userData;
    if (!models) return;
    floor.updateMatrixWorld(true);
    var list = meshes(floor), n = seed(data.kind + '/' + data.floorY.toFixed(2)), rooms = {}, added = 0;
    var supports = data.supports.slice();
    for (var i = 0; i < supports.length && added < MOST; i++) {
      var s = supports[(i + n) % supports.length];
      if (rooms[s.room] || s.room === 'bath') continue;
      var item = ITEMS[(n + added) % ITEMS.length], object = models[item[0]]();
      var size = object.userData.size, found = null;
      for (var f of [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.25], [0.5, 0.75]]) {
        yield;
        var x = s.x0 + f[0] * (s.x1 - s.x0), z = s.z0 + f[1] * (s.z1 - s.z0);
        var y = clear(floor, list, x, z, s.top, size);
        if (y !== null) { found = [x, y, z]; break; }
      }
      if (!found) continue;
      object.position.set(found[0], found[1], found[2]);
      object.name = 'valuable-' + item[0];
      floor.add(object);
      data.valuables.push({ kind: item[0], name: item[1], room: s.room, object: object });
      rooms[s.room] = true;
      added++;
    }
    floor.updateMatrixWorld(true);
  }

  function supported(floor, v) {
    var list = meshes(floor).filter(function (m) {
      for (var o = m; o && o !== floor; o = o.parent) if (o === v.object) return false;
      return true;
    });
    var p = v.object.position;
    return under(floor, list, p.x, p.y + 0.03, p.z, 0.15) !== null;
  }

  function key(homeId, level) { return level ? homeId + '/' + level : homeId; }

  return { place: place, placing: placing, supported: supported, key: key };
})();
