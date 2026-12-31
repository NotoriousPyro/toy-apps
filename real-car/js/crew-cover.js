/* Crew movement in world metres. choose(feet, threat, shooter) returns
 * {path, cover, peek} or null. Walk path to its last point (cover), then
 * step to peek. Recheck reachable for the next leg, hidden at the refuge,
 * and clear from the actual raised muzzle before firing. Threat is a world
 * chest point, shooter the crew figure. Run the search on decisions only. */
window.RC = window.RC || {};
RC.crewCover = (function () {
  'use strict';

  var RANGE = 25, BODY = 0.36, MUZZLE = 1.55;

  /* Clip the segment against each axis of an oriented footprint. */
  function crosses(a, b, o, pad) {
    var lo = 0, hi = 1;
    function clip(x, d, half) {
      half += pad;
      if (Math.abs(d) < 1e-7) return Math.abs(x) <= half;
      var t = (-half - x) / d, u = (half - x) / d;
      lo = Math.max(lo, Math.min(t, u));
      hi = Math.min(hi, Math.max(t, u));
      return lo <= hi;
    }
    var x = a.x - o.x, z = a.z - o.z, dx = b.x - a.x, dz = b.z - a.z;
    return clip(x * o.cos - z * o.sin, dx * o.cos - dz * o.sin, o.hx) &&
      clip(x * o.sin + z * o.cos, dx * o.sin + dz * o.cos, o.hz);
  }

  function nearby(p, range) {
    var solids = RC.car.solidsNear(p.x, p.z, range);
    /* Passing traffic obstructs a walk, but is too transient for cover. */
    function add(mesh) {
      if (!mesh || !mesh.visible) return;
      var pos = mesh.position, size = mesh.userData.size;
      if (Math.hypot(pos.x - p.x, pos.z - p.z) > range + 6) return;
      solids.push({ x: pos.x, z: pos.z, cos: Math.cos(mesh.rotation.y),
        sin: Math.sin(mesh.rotation.y), hx: size ? size.x / 2 : 1, hz: size ? size.z / 2 : 2.3 });
    }
    add(RC.car.mesh);
    if (RC.traffic) RC.traffic.vehicles.forEach(function (v) { if (!v.dead) add(v.mesh); });
    return solids;
  }

  function open(a, b, solids) {
    return !solids.some(function (o) { return crosses(a, b, o, BODY); });
  }

  function reachable(a, b) {
    return open(a, b, nearby(a, Math.hypot(b.x - a.x, b.z - a.z) + BODY));
  }

  function refuge(o) {
    return o.obj && o.obj.visible && (o.obj.userData.wheels || Math.min(o.hx, o.hz) >= 2);
  }

  /* A footprint alone cannot tell a bonnet from a roof, or an open door
     from masonry. Check the actual visible triangles at chest and raised weapon height. */
  function shields(o, feet, threat) {
    var ray = new THREE.Raycaster();
    var meshes = [];
    o.obj.updateWorldMatrix(true, true);
    o.obj.traverseVisible(function (m) {
      if (m.isMesh && !m.userData.weaponEffect) meshes.push(m);
    });
    function blocked(height) {
      ray.ray.origin.set(feet.x, (feet.y || 0) + height, feet.z);
      ray.ray.direction.subVectors(threat, ray.ray.origin);
      ray.far = ray.ray.direction.length();
      ray.ray.direction.normalize();
      return ray.intersectObjects(meshes, false).some(function (hit) {
        var mat = hit.object.material;
        if (Array.isArray(mat)) mat = mat[hit.face.materialIndex];
        return mat.visible && mat.depthWrite;
      });
    }
    return blocked(1.2) && blocked(MUZZLE);
  }

  function hidden(feet, threat) {
    return RC.car.solidsNear(feet.x, feet.z, 2).some(function (o) {
      return refuge(o) && crosses(feet, threat, o, 0) && shields(o, feet, threat);
    });
  }

  function clear(muzzle, threat, shooter, candidates) {
    return !RC.weapons.policeCover(muzzle, new THREE.Vector3().copy(threat), shooter, false, false, candidates);
  }

  function choose(from, threat, shooter) {
    var solids = nearby(from, RANGE + 4), choices = [];
    function corner(o, x, z, dx, dz, depth) {
      function point(offset) {
        var u = x + dx * offset, v = z + dz * offset;
        return new THREE.Vector3(o.x + u * o.cos + v * o.sin, 0, o.z - u * o.sin + v * o.cos);
      }
      var inset = o.obj.userData.wheels ? depth : Math.min(1.4, depth);
      var cover = point(-inset), peek = point(0.85);
      if (!crosses(cover, threat, o, 0) || crosses(peek, threat, o, 0.16) ||
          !open(cover, peek, solids)) return;
      var direct = open(from, cover, solids);
      if (!direct && !open(from, peek, solids)) return;
      var first = direct ? cover : peek;
      var length = Math.hypot(first.x - from.x, first.z - from.z);
      if (!direct) length += peek.distanceTo(cover);
      if (length > RANGE) return;
      choices.push({ o: o, cover: cover, peek: peek, length: length, direct: direct });
    }
    solids.forEach(function (o) {
      if (!refuge(o)) return;
      for (var sx = -1; sx <= 1; sx += 2) {
        for (var sz = -1; sz <= 1; sz += 2) {
          corner(o, sx * o.hx, sz * (o.hz + 0.8), sx, 0, o.hx);
          corner(o, sx * (o.hx + 0.8), sz * o.hz, 0, sz, o.hz);
        }
      }
    });
    choices.sort(function (a, b) { return a.length - b.length; });
    for (var i = 0; i < choices.length; i++) {
      var c = choices[i], cover = c.cover, peek = c.peek;
      cover.y = RC.car.groundHeight(cover.x, cover.z);
      peek.y = RC.car.groundHeight(peek.x, peek.z);
      if (!shields(c.o, cover, threat)) continue;
      var eye = peek.clone();
      eye.y += MUZZLE;
      if (clear(eye, threat, shooter)) {
        return { cover: cover, peek: peek, path: c.direct ? [cover] : [peek, cover] };
      }
    }
    return null;
  }

  return { choose: choose, reachable: reachable, hidden: hidden, clear: clear };
})();
