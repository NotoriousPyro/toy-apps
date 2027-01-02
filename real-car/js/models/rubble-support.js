/* Real Car — support for the loose pieces of js/models/fractured-wall.js.
 * A fragment rests on the floor or on the actual oriented top below its
 * centre of mass. Unstable pieces tip towards a face or slip off an edge;
 * a later blow wakes only the nearby sleeping pieces.
 *
 * RC.models.rubbleSupport = {
 *   halfHeight(p)                 vertical half extent of the oriented box
 *   support(wall, p)              { y, other, edge, floor } for its centre
 *   settle(p, support, dt)        { sleep, slide } without straightening it
 *   insert(wall, p)               put a sleeping piece in the local hash
 *   wake(wall, at, impulse, speed) wake at most 32 nearby pieces
 *   stray(p)                      a cut-off sliver, not a real fragment
 * }
 * Positions and sizes are in the building's frame. wall.settled and
 * wall.moving remain owned by fractured-wall.js. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.rubbleSupport = (function () {
  'use strict';

  var EPS = 0.0001, MAX_NEAR = 96, MAX_WAKE = 32;
  var matrix = new THREE.Matrix4(), quaternion = new THREE.Quaternion();
  var origin = new THREE.Vector3(), direction = new THREE.Vector3();

  function rotation(p) {
    return matrix.makeRotationFromEuler(p.rotation || new THREE.Euler());
  }

  function halfHeight(p) {
    var e = rotation(p).elements, s = p.size;
    return Math.abs(e[1]) * s.x / 2 + Math.abs(e[5]) * s.y / 2 + Math.abs(e[9]) * s.z / 2;
  }

  function key(at) { return Math.floor(at.x * 2) * 4096 + Math.floor(at.z * 2); }
  function radius(p) { return Math.hypot(p.size.x, p.size.z) / 2; }

  /* A small, fixed neighbourhood: large boards reach further, but one
     fragment never scans the town's whole debris list. */
  function near(wall, at, reach, take) {
    var x = Math.floor(at.x * 2), z = Math.floor(at.z * 2), scanned = 0;
    for (var i = -reach; i <= reach; i++) {
      for (var j = -reach; j <= reach; j++) {
        var stack = wall.settled.get((x + i) * 4096 + z + j);
        if (!stack) continue;
        for (var k = 0; k < stack.length && scanned < 256; k++) {
          var b = stack[k];
          scanned++;
          if (b && !b.discarded && b.sleeping !== false && b.position && b.size) take(b);
        }
      }
    }
  }

  function floor(wall, p) {
    var data = wall.body.userData, size = data.size;
    var indoors = Math.abs(p.position.x) < size.x / 2 && Math.abs(p.position.z) < size.z / 2;
    if (indoors) return data.floorY || data.plan && data.plan.floorY || 0;
    if (RC.car && typeof RC.car.groundHeight === 'function') {
      wall.body.updateWorldMatrix(true, false);
      var at = wall.body.localToWorld(p.position.clone());
      return RC.car.groundHeight(at.x, at.z) - wall.body.position.y;
    }
    return 0;
  }

  /* Highest intersection of a vertical ray with b, in world-building y.
     The ray starts above both oriented boxes, so the first hit is the top,
     not the underside of a fragment already overlapping another. */
  function top(b, x, z, fromY) {
    quaternion.setFromEuler(b.rotation || new THREE.Euler()).invert();
    origin.set(x - b.position.x, fromY - b.position.y, z - b.position.z).applyQuaternion(quaternion);
    direction.set(0, -1, 0).applyQuaternion(quaternion);
    var lo = [-b.size.x / 2, -b.size.y / 2, -b.size.z / 2];
    var hi = [b.size.x / 2, b.size.y / 2, b.size.z / 2];
    var o = [origin.x, origin.y, origin.z], d = [direction.x, direction.y, direction.z];
    var nearT = -Infinity, farT = Infinity;
    for (var a = 0; a < 3; a++) {
      if (Math.abs(d[a]) < EPS) {
        if (o[a] < lo[a] || o[a] > hi[a]) return null;
        continue;
      }
      var t0 = (lo[a] - o[a]) / d[a], t1 = (hi[a] - o[a]) / d[a];
      if (t0 > t1) { var swap = t0; t0 = t1; t1 = swap; }
      nearT = Math.max(nearT, t0); farT = Math.min(farT, t1);
      if (nearT > farT) return null;
    }
    var t = nearT >= 0 ? nearT : farT;
    if (t < 0 || !isFinite(t)) return null;
    var hit = origin.addScaledVector(direction, t);
    return { y: fromY - t, edge: Math.min(b.size.x / 2 - Math.abs(hit.x), b.size.z / 2 - Math.abs(hit.z)) };
  }

  function support(wall, p) {
    var half = halfHeight(p), base = floor(wall, p) + half;
    var best = { y: base, other: null, edge: Infinity, floor: base }, found = [];
    var reach = Math.min(4, Math.ceil((radius(p) + 1.5) * 2));
    near(wall, p.position, reach, function (b) {
      /* a ray straight down misses what is farther aside than its corners
         reach: ruled out here, or a fall costs milliseconds a step */
      var dx = b.position.x - p.position.x, dz = b.position.z - p.position.z, s = b.size;
      if (b !== p && dx * dx + dz * dz <= (s.x * s.x + s.y * s.y + s.z * s.z) / 4) found.push(b);
    });
    if (found.length > MAX_NEAR) {
      found.sort(function (a, b) {
        return a.position.distanceToSquared(p.position) - b.position.distanceToSquared(p.position);
      });
      found.length = MAX_NEAR;
    }
    found.forEach(function (b) {
      var from = Math.max(p.position.y + half, b.position.y + halfHeight(b)) + 0.05;
      var hit = top(b, p.position.x, p.position.z, from);
      /* A surface above the centre of mass is a side collision, not support. */
      if (!hit || hit.y > p.position.y + 0.08) return;
      var y = hit.y + half;
      if (y > best.y) best = { y: y, other: b, edge: hit.edge, floor: base };
    });
    return best;
  }

  /* Turn the nearest local face towards vertical over several frames. This
     keeps the fragment on the measured surface while it tips, rather than
     zeroing two Euler angles when its velocity happens to fall below a threshold. */
  function settle(p, held, dt) {
    var slide = new THREE.Vector3();
    if (held.other && held.edge < 0.025) {
      slide.subVectors(p.position, held.other.position); slide.y = 0;
      if (slide.lengthSq() < EPS) slide.set(1, 0, 0); else slide.normalize();
      slide.multiplyScalar(0.45);
      return { sleep: false, slide: slide };
    }
    var e = rotation(p).elements;
    var dots = [Math.abs(e[1]), Math.abs(e[5]), Math.abs(e[9])];
    var axis = dots[0] > dots[1] ? (dots[0] > dots[2] ? 0 : 2) : (dots[1] > dots[2] ? 1 : 2);
    if (dots[axis] < 0.94) {
      var local = axis === 0 ? new THREE.Vector3(e[0], e[1], e[2]) :
        axis === 1 ? new THREE.Vector3(e[4], e[5], e[6]) : new THREE.Vector3(e[8], e[9], e[10]);
      local.normalize();
      var up = new THREE.Vector3(0, local.y < 0 ? -1 : 1, 0);
      var align = new THREE.Quaternion().setFromUnitVectors(local, up);
      var current = new THREE.Quaternion().setFromEuler(p.rotation);
      var target = align.multiply(current);
      current.slerp(target, Math.min(1, dt * 9));
      p.rotation.setFromQuaternion(current);
      if (p.spin) p.spin.multiplyScalar(0.82);
      return { sleep: false, slide: slide };
    }
    return { sleep: true, slide: slide };
  }

  function insert(wall, p) {
    if (p.settledKey !== undefined) return;
    var k = p.settledKey = key(p.position);
    if (!wall.settled.has(k)) wall.settled.set(k, []);
    wall.settled.get(k).push(p);
    p.sleeping = true;
  }

  function remove(wall, p) {
    var k = p.settledKey;
    if (k === undefined) return;
    var stack = wall.settled.get(k);
    if (stack) {
      var at = stack.indexOf(p);
      if (at >= 0) stack.splice(at, 1);
      if (!stack.length) wall.settled.delete(k);
    }
    p.settledKey = undefined;
  }

  function wake(wall, at, impulse, speed) {
    var reachDistance = Math.min(2.5, 0.45 + speed * 0.045), found = [];
    near(wall, at, Math.min(4, Math.ceil(reachDistance * 2)), function (b) {
      var distance = b.position.distanceTo(at);
      if (distance <= reachDistance && Math.abs(b.position.y - at.y) < 1.5) found.push({ p: b, d: distance });
    });
    found.sort(function (a, b) { return a.d - b.d; });
    found.length = Math.min(found.length, MAX_WAKE);
    found.forEach(function (row) {
      var p = row.p, strength = 1 - row.d / reachDistance;
      remove(wall, p);
      p.sleeping = false; p.wait = 0;
      var away = p.position.clone().sub(at); away.y = 0;
      if (away.lengthSq() < EPS) away.set(1, 0, 0); else away.normalize();
      p.velocity.copy(impulse).multiplyScalar(speed * 0.08 * strength).addScaledVector(away, 0.35 * strength);
      p.velocity.y = Math.max(p.velocity.y, 0.25 + 0.35 * strength);
      p.spin.set(1.7 * strength, 2.3 * strength, -1.9 * strength);
      wall.moving.push(p);
    });
    return found.length;
  }

  /* Partitioning at an opening can leave a long, thin triangle or a narrow
     cut edge. Below 0.012 m² with one edge under 6 cm it is a sliver, not a
     course. Chunks small in both directions stay as real debris. */
  function stray(p) {
    if (!p.size || !p.face) return false;
    var width = p.size.getComponent(p.face.axis), height = p.size.y;
    var short = Math.min(width, height), long = Math.max(width, height);
    return !(width > 0 && height > 0) || short < 0.06 && long > 0.1 && width * height < 0.012;
  }

  return { halfHeight: halfHeight, support: support, settle: settle,
    insert: insert, wake: wake, stray: stray };
})();
