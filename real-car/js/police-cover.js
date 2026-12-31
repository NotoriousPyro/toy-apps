/* Call choose(root, threat) on a decision, with the last observed muzzle
   in world coordinates. Walk path to cover, duck, then step to peek to
   shoot. Recheck valid(root, threat) when the threat or scene changes,
   reachable before each step and clear from the posed muzzle before firing.
   Release the reservation on disengagement or death. Stagger decisions
   across officers, rechecking at 2 Hz and immediately when flanked. */
window.RC = window.RC || {};
RC.policeCover = (function () {
  'use strict';
  var held = new Map(), RANGE = 16;
  var HEAD = 0.78, CHEST = 0.5, MUZZLE = 1.55;

  function gap(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
  function lift(p, h) { return new THREE.Vector3(p.x, p.y + h, p.z); }

  function free(root, p) {
    var ok = true;
    held.forEach(function (r, other) {
      if (other !== root && (gap(p, r.cover) < 1 || gap(p, r.peek) < 1)) ok = false;
    });
    return ok;
  }

  /* A window painted on a wall still hits the weapon ray. Match the
     facade tile used by the car's paintedWindow test. On packed cars
     glass shares a mesh with metal: only trust the lower body. */
  function car(obj) { return obj === RC.car.mesh || !!obj.userData.wheels; }

  function solid(hit, obj) {
    if (!hit) return false;
    var m = hit.object, mat = Array.isArray(m.material) ? m.material[hit.face.materialIndex] : m.material;
    if (!mat || mat.transparent || !mat.depthWrite || /glass|window|pane\b|windshield/i.test(m.name + ' ' + mat.name)) return false;
    while (m && m !== obj) m = m.parent;
    if (!m) return false;
    var p = obj.worldToLocal(hit.point.clone());
    if (car(obj)) return p.y < (/^(ambulance|fire-truck)$/.test(obj.name) ? 1.35 : 1.02);
    var map = mat.map;
    if (map && hit.uv && map.wrapS === THREE.RepeatWrapping && map.image && map.image.width === 128) {
      var u = hit.uv.x * map.repeat.x * 2, v = hit.uv.y * map.repeat.y * 2;
      u = (u - Math.floor(u)) * 64;
      v = (v - Math.floor(v)) * 64;
      if (u > 12 && u < 52 && v > 12 && v < 56) return false;
    }
    var plan = obj.userData.plan;
    return !(plan && plan.windows && plan.windows.some(function (w) {
      var bottom = (obj.userData.floorY || 0) + w[4];
      return p.y >= bottom && p.y <= bottom + w[3] &&
        Math.hypot(p.x - w[0], p.z - w[1]) <= w[2] / 2 + 0.1;
    }));
  }

  /* Reject misses cheaply before running the scene-wide weapon query. */
  function intersects(r, threat) {
    var meshes = [];
    r.obj.updateWorldMatrix(true, true);
    r.obj.traverseVisible(function (o) {
      if (o.isMesh && !o.userData.weaponEffect) meshes.push(o);
    });
    /* One peek is shared by nearby hiding places. Reject a sightline
       through this same wall before asking about the whole street. */
    var eye = lift(r.peek, MUZZLE), aim = threat.clone().sub(eye);
    var shot = new THREE.Raycaster(eye, aim.clone().normalize(), 0, aim.length());
    if (shot.intersectObjects(meshes, false).some(function (hit) {
      var m = hit.object.material;
      if (Array.isArray(m)) m = m[hit.face.materialIndex];
      return m && m.visible && m.depthWrite;
    })) return false;
    var side = new THREE.Vector3(r.cover.z - threat.z, 0, threat.x - r.cover.x).setLength(0.2);
    return [[HEAD, 0], [CHEST, 0], [CHEST, 1], [CHEST, -1]].every(function (spot) {
      var dir = lift(r.cover, spot[0]).addScaledVector(side, spot[1]).sub(threat);
      var length = dir.length();
      var ray = new THREE.Raycaster(threat, dir.normalize(), 0, length);
      return ray.intersectObjects(meshes, false).some(function (hit) { return solid(hit, r.obj); });
    });
  }

  function protectedAt(root, threat, r, candidates, pose) {
    function stops(h, region) {
      var point = pose ? pose[region](new THREE.Vector3()) : lift(r.cover, h);
      return solid(RC.weapons.policeCover(threat, point, root, false, false, candidates), r.obj);
    }
    return stops(HEAD, 'head') && stops(CHEST, 'chest') && !RC.weapons.policeCover(lift(r.peek, MUZZLE), threat, root, false, false, candidates);
  }

  function reachable(a, b) {
    if (!RC.crewCover.reachable(a, b)) return false;
    /* The traffic walk test does not include stationary roadblocks. */
    return !RC.police.roadblocks.some(function (v) {
      var mesh = v.mesh, size = mesh.userData.size;
      var x = mesh.worldToLocal(a.clone()), y = mesh.worldToLocal(b.clone());
      var box = new THREE.Box3(new THREE.Vector3(-size.x / 2 - 0.36, -5, -size.z / 2 - 0.36),
        new THREE.Vector3(size.x / 2 + 0.36, 5, size.z / 2 + 0.36));
      if (box.containsPoint(x)) return true;
      var hit = new THREE.Ray(x, y.clone().sub(x).normalize()).intersectBox(box, new THREE.Vector3());
      return hit && hit.distanceTo(x) <= x.distanceTo(y);
    });
  }

  function intact(obj) {
    return obj.parent && obj.visible && (!car(obj) || RC.car.health.state(obj) === 'ok');
  }

  function valid(root, threat, pose) {
    var r = held.get(root);
    if (!r) return false;
    var obj = r.obj;
    if (intact(obj) && obj.position.distanceTo(r.start) < 0.1 &&
        Math.abs(obj.rotation.y - r.yaw) < 0.03 && reachable(r.cover, r.peek) &&
        intersects(r, threat) && protectedAt(root, threat, r, RC.weapons.coverCandidates(r.cover, threat, 5), pose)) return true;
    held.delete(root);
    return false;
  }

  function choose(root, threat) {
    held.delete(root);
    var from = root.getWorldPosition(new THREE.Vector3()), options = [];
    var solids = RC.car.solidsNear(from.x, from.z, RANGE);
    function vehicle(v) {
      var m = v.mesh;
      if (v.dead || !m || Math.abs(v.speed || 0) > 0.3 || gap(from, m.position) > RANGE + 3) return;
      var size = m.userData.size || (m === RC.car.mesh && { x: 2, z: 4.6 });
      if (!size) return;
      solids.push({ obj: m, x: m.position.x, z: m.position.z, hx: size.x / 2, hz: size.z / 2,
        cos: Math.cos(m.rotation.y), sin: Math.sin(m.rotation.y) });
    }
    RC.traffic.vehicles.forEach(vehicle);
    RC.police.roadblocks.forEach(vehicle);
    if (RC.player.state.mode === 'foot') vehicle({ mesh: RC.car.mesh, speed: RC.car.state.speed });
    var seen = new Set();
    solids.forEach(function (o) {
      if (!o.obj || !intact(o.obj) || (!car(o.obj) && Math.max(o.hx, o.hz) < 1)) return;
      var key = [o.obj.id, o.x, o.z, o.hx, o.hz].join(':');
      if (seen.has(key)) return;
      seen.add(key);
      function point(x, z) {
        var p = new THREE.Vector3(o.x + x * o.cos + z * o.sin, 0, o.z - x * o.sin + z * o.cos);
        p.y = RC.car.groundHeight(p.x, p.z);
        return p;
      }
      function edge(x, z, dx, dz, half) {
        /* Stay on the far face and step sideways past its corner. */
        var p = point(x, z), centre = point(x - dx * half, z - dz * half);
        if ((centre.x - o.x) * (threat.x - o.x) + (centre.z - o.z) * (threat.z - o.z) >= 0) return;
        var peek = point(x + dx * 0.8, z + dz * 0.8);
        /* A pane can interrupt the wall a step back from a solid corner. */
        if (!free(root, peek)) return;
        function offer(inset) {
          var cover = point(x - dx * inset, z - dz * inset);
          if (gap(from, cover) > RANGE || !free(root, cover)) return;
          options.push({ obj: o.obj, cover: cover, peek: peek, score: gap(from, cover) + gap(from, p) * 0.2 });
        }
        offer(Math.min(1.45, half));
        if (half > 2 && car(o.obj)) offer(half);
        if (half > 2 && !car(o.obj)) {
          offer(0.8);
          offer(2.2);
        }
      }
      for (var i = -1; i <= 1; i += 2) for (var j = -1; j <= 1; j += 2) {
        edge(i * o.hx, j * (o.hz + 0.7), i, 0, o.hx);
        edge(i * (o.hx + 0.7), j * o.hz, 0, j, o.hz);
      }
    });
    var candidates;
    options.sort(function (a, b) { return a.score - b.score; });
    for (var i = 0; i < options.length; i++) {
      var r = options[i];
      if (!reachable(r.cover, r.peek)) continue;
      if (reachable(from, r.cover)) r.path = [r.cover];
      else if (gap(from, r.peek) + gap(r.peek, r.cover) <= RANGE && reachable(from, r.peek)) r.path = [r.peek, r.cover];
      else continue;
      if (!intersects(r, threat)) continue;
      if (!candidates) candidates = RC.weapons.coverCandidates(from, threat, RANGE + 5);
      if (!protectedAt(root, threat, r, candidates)) continue;
      r.start = r.obj.position.clone();
      r.yaw = r.obj.rotation.y;
      held.set(root, r);
      return r;
    }
    return null;
  }

  return { choose: choose, valid: valid, reachable: reachable,
    release: function (root) { held.delete(root); }, reset: function () { held.clear(); },
    head: HEAD, chest: CHEST, muzzle: MUZZLE };
})();
