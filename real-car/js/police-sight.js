/* Ground patrol vision. Headings in radians, -Z forward. Search reads
   confirmed positions only. Radar samples the same rays on demand. */
window.RC = window.RC || {};
RC.policeSight = (function () {
  'use strict';

  var cones = [], memory = new WeakMap(), lastSeen = null, visible = false;
  var ray = new THREE.Raycaster(), direction = new THREE.Vector3();
  var interval = 0.16, next = 0;

  function reset() {
    cones.length = 0;
    memory = new WeakMap();
    lastSeen = null;
    visible = false;
    next = 0;
  }

  /* The driver's seat moves with the body, even in a skid. A dismounted
     officer takes his eyes with him. Follow the spine during the stride. */
  function locate(c, root, rig, walking) {
    if (c.unit.pose && c.unit.pose.active) c.unit.pose.head(c.eye);
    else if (rig) {
      var height = rig.armL.position.y + 0.2 / rig.spine.getWorldScale(direction).y;
      rig.spine.localToWorld(c.eye.set(0, height, 0));
    } else if (walking) root.localToWorld(c.eye.set(0, 1.56, 0));
    else root.localToWorld(c.eye.copy(RC.data.tuning.camera.cockpitEye));
    root.getWorldDirection(direction);
    c.yaw = Math.atan2(direction.x, direction.z);
    c.halfAngle = walking ? 1.05 : 0.86;
    c.source = root;
  }

  /* Reject whole buildings before visiting their meshes. The car grid
     represents some houses by anonymous wall strips, so include the
     actual shells too. Their openings, doors and floors matter here. */
  function obstacles(c) {
    var list = [], seen = new Set(), eye = c.eye;
    function add(root, x, z, radius) {
      if (!root || root === c.source || !root.parent || !root.visible || seen.has(root)) return;
      var dx = x - eye.x, dz = z - eye.z;
      if (dx * dx + dz * dz > (c.range + radius) * (c.range + radius)) return;
      seen.add(root);
      list.push({ root: root, dx: dx, dz: dz, radius: radius });
    }
    function vehicle(v) {
      if (v.mesh) add(v.mesh, v.mesh.position.x, v.mesh.position.z, 7);
    }
    RC.car.solidsNear(eye.x, eye.z, c.range).forEach(function (o) {
      if (!o.obj) return;
      /* the garage stops a car with unseen boxes: look at the building */
      if (o.obj.name === 'garage-wall') {
        var b = o.obj.parent.parent;
        add(b, b.position.x, b.position.z, 14);
      } else add(o.obj, o.x, o.z, Math.hypot(o.hx, o.hz));
    });
    RC.homes.list.forEach(function (h) {
      var p = h.shell.position;
      add(h.shell, p.x, p.z, 16);
      add(h.inside, p.x, p.z, 16);
    });
    vehicle(RC.car);
    RC.player.props.forEach(vehicle);
    RC.traffic.vehicles.forEach(vehicle);
    RC.traffic.wrecks.forEach(vehicle);
    RC.police.roadblocks.forEach(vehicle);
    return list.sort(function (a, b) { return a.dx * a.dx + a.dz * a.dz - b.dx * b.dx - b.dz * b.dz; });
  }

  function opaque(hit) {
    var mesh = hit.object, mat = mesh.material;
    if (Array.isArray(mat)) mat = mat[hit.face.materialIndex];
    return mat && mat.visible && mat.depthWrite && !(mat.transparent && mat.opacity < 0.75) &&
      !/glass|window-pane|windshield/i.test(mesh.name + ' ' + mat.name);
  }

  function distance(c, point, ignore) {
    direction.subVectors(point, c.eye);
    var length = direction.length(), flat = Math.hypot(direction.x, direction.z);
    var x = direction.x / (flat || 1), z = direction.z / (flat || 1);
    ray.set(c.eye, direction.normalize());
    ray.far = length;
    if (!c.blocks) c.blocks = obstacles(c);
    for (var i = 0; i < c.blocks.length; i++) {
      var b = c.blocks[i], along = b.dx * x + b.dz * z;
      if (b.root === ignore || along < -b.radius || along > ray.far + b.radius ||
          Math.abs(b.dx * z - b.dz * x) > b.radius) continue;
      if (!b.meshes) {
        b.meshes = [];
        b.root.updateWorldMatrix(true, true);
        b.root.traverseVisible(function (o) {
          if (o.isMesh && !o.userData.weaponEffect && !/^parked-car-/.test(o.name)) b.meshes.push(o);
        });
      }
      /* the camera's way: a big mesh is tried a stretch of it at a time */
      var hits = RC.camera && RC.camera.meshHits ? RC.camera.meshHits(b.meshes, ray) :
        ray.intersectObjects(b.meshes, false);
      var hit = hits.find(opaque);
      if (hit) ray.far = Math.min(ray.far, hit.distance);
    }
    /* garden walls, panels and hedges (js/world/garden-boundaries.js) */
    var wall = RC.gardenBoundaries && RC.gardenBoundaries.hidden(c.eye, ray.ray.at(ray.far, direction));
    return wall === null || wall === undefined ? ray.far : Math.min(ray.far, wall);
  }

  function sees(c, point, ignore) {
    var dx = c.eye.x - point.x, dz = c.eye.z - point.z;
    var len = c.eye.distanceTo(point);
    if (len > c.range || dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw) <
        Math.hypot(dx, dz) * Math.cos(c.halfAngle)) return false;
    return distance(c, point, ignore) >= len - 0.01;
  }

  /* from above it looks all round, further than a man on the road */
  function lookDown(c, root, crouched) {
    c.eye.copy(root.position).y += 0.4;
    c.source = root;
    c.yaw = 0;
    c.halfAngle = Math.PI;
    c.range = (RC.daycycle.isNight() ? 90 : 150) * crouched;
  }

  function witness(unit, point, ignore, range) {
    var cone = { unit: unit, eye: new THREE.Vector3() };
    if (unit.air) lookDown(cone, unit.mesh, 1);
    else {
      locate(cone, unit.root || unit.mesh, unit.rig, !!unit.root);
      cone.range = Math.min(range, rangeAt(point));
    }
    return sees(cone, point, ignore);
  }

  /* World-space arc, ordered from yaw - halfAngle to yaw + halfAngle.
     Include the exact bearing to the target between regular samples. */
  function outline(c) {
    if (c.arc) return c.arc;
    var angles = [], step = c.halfAngle / 12;
    for (var i = -12; i <= 12; i++) angles.push(i * step);
    if (c.visible) {
      var offset = Math.atan2(c.eye.x - c.lastSeen.x, c.eye.z - c.lastSeen.z) - c.yaw;
      offset = Math.atan2(Math.sin(offset), Math.cos(offset));
      angles.splice(Math.ceil(offset / step) + 12, 0, offset);
    }
    c.arc = angles.map(function (a) {
      var p = new THREE.Vector3(-Math.sin(c.yaw + a), c.slope, -Math.cos(c.yaw + a))
        .setLength(c.range).add(c.eye);
      var far = distance(c, p, c.ignore);
      return p.sub(c.eye).setLength(far).add(c.eye);
    });
    return c.arc;
  }

  function rangeAt(pos) {
    if (!RC.daycycle.isNight()) return 65;
    var light = RC.world.lampExposure(pos.x, pos.z);
    var shop = RC.data.pois.shop.building;
    // The shop's illuminated display window faces west, onto 2nd Ave.
    var depth = shop.x - 6 - pos.x, across = pos.z - (shop.z - 2.4);
    if (depth >= 0) light = Math.max(light, 1 - (depth / 16) ** 2 - (across / 8) ** 2);
    return 38 + 22 * light;
  }

  /* them: a friend in a LAN game, {pos, foot, crouch}, instead of the player */
  function update(time, units, fireCruiser, officer, fireRig, them) {
    if (time < next) return;
    next = time + interval;
    cones.length = 0;
    visible = false;
    if (!units.length) return;
    var ps = RC.player.state, foot = them ? them.foot : ps.mode === 'foot';
    var pose = !them && foot && RC.player.crouch();
    var pos = them ? them.pos : ps.mode !== 'driving' ? ps.pos : RC.car.state.pos;
    var car = !them && !foot && (ps.car && ps.car.mesh || RC.car.mesh);
    var target = pose ? pose.chest(new THREE.Vector3()) : pos.clone();
    if (!pose) target.y += them && them.crouch ? 0.8 : foot ? 1.3 : 1;
    var head = pose && pose.head(new THREE.Vector3());
    var range = rangeAt(pos) * (pose ? 1 - 0.35 * pose.amount : 1);
    units.forEach(function (v) {
      var out = v === fireCruiser && officer && officer.visible;
      var root = out ? officer : v.onFoot ? v.root : v.mesh;
      if (!root || !root.parent || !root.visible || v.dead || v.officerDown ||
          v.officerOut || v.arresting || (v.balance && v.balance.owns)) return;
      var c = memory.get(v);
      if (!c) {
        c = { unit: v, eye: new THREE.Vector3(), lastSeen: null, seenAt: -Infinity, glimpse: -Infinity };
        memory.set(v, c);
      }
      if (v.air) {
        lookDown(c, root, pose ? 1 - 0.35 * pose.amount : 1);
      } else {
        locate(c, root, out ? fireRig : v.rig, out || v.onFoot);
        c.range = range;
      }
      var sample = target;
      c.ignore = car;
      c.arc = c.blocks = null;
      cones.push(c);
      var clear = sees(c, target, car);
      if (!clear && head && sees(c, head, car)) {
        clear = true;
        sample = head;
      }
      /* A fleeting distant glimpse needs corroboration. A broken line
         never updates the remembered position, even between glimpses. */
      var flat = Math.hypot(sample.x - c.eye.x, sample.z - c.eye.z);
      c.slope = (sample.y - c.eye.y) / Math.max(1, flat);
      c.visible = clear && (c.eye.distanceTo(sample) < 12 || time - c.glimpse <= 0.45);
      if (clear) c.glimpse = time;
      if (!c.visible) return;
      c.seenAt = time;
      c.lastSeen = pos.clone();
      c.lastSeen.y = sample.y;
      lastSeen = c.lastSeen;
      visible = true;
    });
  }

  return {
    due: function (time) { return time >= next; },
    detected: function (unit) { return cones.some(function (c) { return c.unit === unit && c.visible; }); },
    update: update, reset: reset, cones: cones, sees: sees, witness: witness, outline: outline,
    get visible() { return visible; },
    get lastSeen() { return lastSeen; }
  };
})();
