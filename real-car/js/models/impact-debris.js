/* Loose pieces after a strike. emit(kind, point, normal, speed, velocity)
 * takes world coordinates, outward normal, closing speed in m/s and
 * optional velocity of the breaking surface. Returns pieces placed.
 * A kind places no more than it can show for SEEN seconds: a piece more
 * would only take the place of one nobody has seen yet. */
window.RC = window.RC || {};
RC.impactDebris = (function () {
  'use strict';

  var types = {
    masonry: { face: 0xaa9481, edge: 0xe3c7a4, size: [0.14, 0.075, 0.11], bounce: 0.23 },
    glass:   { face: 0x83c6d7, edge: 0xecffff, size: [0.105, 0.008, 0.06], bounce: 0.32 },
    timber:  { face: 0x92512b, edge: 0xf3bc79, size: [0.27, 0.035, 0.054], bounce: 0.18 },
    metal:   { face: 0x526373, edge: 0xd4dbe3, size: [0.145, 0.018, 0.09], bounce: 0.41 }
  };
  var shadeGeo = new THREE.CircleGeometry(1, 10).rotateX(-Math.PI / 2);
  var shadeMat = new THREE.MeshBasicMaterial({
    color: 0x151015, transparent: true, opacity: 0.32, depthWrite: false
  });
  var shadowPos = new THREE.Vector3(), shadowSize = new THREE.Vector3();
  var batches = [], capacity = 12;
  var SEEN = 0.5;          /* s a piece flies before another may take its place */
  var up = new THREE.Vector3(0, 1, 0), corner = new THREE.Vector3();
  var matrix = new THREE.Matrix4(), flat = new THREE.Quaternion();

  /* A chipped prism. The freshly broken rim is lighter than the skin.
     Retain its corners for contact, including when a splinter lands on end. */
  function batch(kind, type, variant) {
    var verts = [], colors = [], corners = [];
    var count = (kind === 'glass' ? 3 : 5) + variant;
    if (kind === 'masonry') count += 4;
    var face = new THREE.Color(type.face), edge = new THREE.Color(type.edge);
    function tri(a, b, c, color) {
      [a, b, c].forEach(function (p) {
        verts.push(p.x, p.y, p.z);
        colors.push(color.r, color.g, color.b);
      });
    }
    for (var i = 0; i < count; i++) {
      var angle = (i + 0.16 * Math.sin(i * 11)) * 2 * Math.PI / count;
      var x = Math.cos(angle) * type.size[0] / 2, z = Math.sin(angle) * type.size[2] / 2;
      if (kind === 'masonry' && i % 2) {
        x *= 0.64;
        z *= 0.79;
      }
      if (kind === 'timber') {
        // Long fibres with a split at the end.
        x = [0.41, 0.19, 0.54, -0.46, -0.31, -0.55][i] * type.size[0];
        z = [-0.48, -0.12, 0.39, 0.51, 0.04, -0.43][i] * type.size[2];
      }
      var y = type.size[1] / 2;
      corners.push(new THREE.Vector3(x, -y, z),
        new THREE.Vector3(x * 0.88, y * (1 + 0.28 * Math.sin(i * 4)), z * 0.94));
    }
    var bottom = new THREE.Vector3(0, -type.size[1] / 2, 0);
    var top = new THREE.Vector3(0, type.size[1] / 2, 0);
    for (var j = 0; j < corners.length; j += 2) {
      var k = (j + 2) % corners.length;
      var a = corners[j], b = corners[j + 1], c = corners[k], d = corners[k + 1];
      tri(a, b, c, edge);
      tri(c, b, d, edge);
      var tint = face.clone().multiplyScalar(j % 4 ? 0.72 : 1.08);
      tri(bottom, a, c, tint);
      tri(top, d, b, tint);
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    var glass = kind === 'glass';
    var mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: glass ? 0.13 : kind === 'metal' ? 0.36 : 0.86,
      metalness: kind === 'metal' ? 0.65 : 0, transparent: glass, opacity: glass ? 0.47 : 1
    }), capacity);
    mesh.name = 'impact-' + kind;
    mesh.raycast = function () {};
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    RC.core.scene.add(mesh);
    var shade = new THREE.InstancedMesh(shadeGeo, shadeMat, capacity);
    shade.count = 0;
    shade.frustumCulled = false;
    shade.raycast = mesh.raycast;
    RC.core.scene.add(shade);
    var group = { mesh: mesh, shade: shade, corners: corners, pieces: [], next: 0, type: type };
    batches.push(group);
    return group;
  }

  // Register even the empty meshes before the menu collects shaders.
  function init() {
    if (batches.length) return;
    Object.keys(types).forEach(function (kind) {
      var type = types[kind];
      type.groups = [batch(kind, type, 0), batch(kind, type, 1)];
      type.fresh = 0;
    });
  }

  function write(group, p) {
    matrix.compose(p.pos, p.q, p.scale);
    group.mesh.setMatrixAt(p.index, matrix);
    group.mesh.instanceMatrix.needsUpdate = true;
    group.shade.count = group.mesh.count;
    shadowPos.copy(p.pos);
    shadowPos.y = p.floor + 0.002;
    shadowSize.fromArray(group.type.size).multiplyScalar(p.rest ? p.scale.x * 0.54 : 0);
    matrix.compose(shadowPos, flat.setFromAxisAngle(up, p.yaw), shadowSize);
    group.shade.setMatrixAt(p.index, matrix);
    group.shade.instanceMatrix.needsUpdate = true;
  }

  /* Use the same footprints as the crash solver, including parked cars
     and the mission ambulance. Traffic positions can lead their meshes. */
  function blockers(point) {
    var boxes = RC.car.solidsNear(point.x, point.z, 2, function (o) {
      return !o.obj || o.obj.userData.wheels;
    });
    function add(mesh, pos, heading) {
      if (!mesh || Math.hypot(pos.x - point.x, pos.z - point.z) > 10) return;
      var size = mesh.userData.size || { x: 1.9, z: 4.5 };
      boxes.push({ x: pos.x, z: pos.z, hx: size.x / 2, hz: size.z / 2,
        cos: Math.cos(heading), sin: Math.sin(heading) });
    }
    var player = RC.player.state, car = RC.car.state;
    add((player.car && player.car.mesh) || RC.car.mesh, car.pos, car.heading);
    RC.traffic.vehicles.concat(RC.traffic.wrecks || [], RC.car.standing(), RC.police.roadblocks || [], RC.player.props || []).forEach(function (v) {
      if (v.mesh) add(v.mesh, v.x == null ? v.mesh.position : v, v.mesh.rotation.y);
    });
    return boxes;
  }

  function emit(kind, point, normal, speed, velocity) {
    var type = types[kind];
    if (!type || !type.groups || !(speed > 0) || !RC.core.scene) return 0;
    var n = new THREE.Vector3().copy(normal).normalize();
    if (!n.lengthSq()) return 0;
    var side = new THREE.Vector3(n.z, 0, -n.x);
    if (!side.lengthSq()) side.x = 1;
    side.normalize();
    var room = Math.floor(type.groups.length * capacity - type.fresh);
    if (room <= 0) return 0;
    var cars = blockers(point);
    var strength = Math.min(1, speed / 20), made = 0;
    var amount = Math.min(room, 3 + Math.round(8 * strength));
    for (var i = 0; i < amount; i++) {
      var g = type.groups[i % 2];
      var scale = 0.56 + Math.random() * 0.87;
      var radius = (g.mesh.geometry.boundingSphere.radius + g.mesh.geometry.boundingSphere.center.length()) * scale;
      var pos = new THREE.Vector3(), sign = Math.random() < 0.5 ? -1 : 1;
      /* A bumper may cover the strike. Try the nearest free patch on
         either side along the surface, never the far side of the wall. */
      for (var step = 0; step < 18; step++) {
        var offset = sign * (step % 2 ? -1 : 1) * (Math.floor(step / 2) * 0.18 + Math.random() * 0.17);
        pos.copy(point).addScaledVector(n, radius + 0.02).addScaledVector(side, offset);
        if (!cars.some(function (car) {
          var dx = pos.x - car.x, dz = pos.z - car.z;
          return Math.abs(dx * car.cos - dz * car.sin) < car.hx + radius &&
            Math.abs(dx * car.sin + dz * car.cos) < car.hz + radius;
        })) break;
      }
      if (step === 18) continue;
      pos.y = Math.max(pos.y, RC.car.groundHeight(pos.x, pos.z) + radius);
      var index = g.next;
      g.next = (index + 1) % capacity;
      var p = g.pieces[index] || (g.pieces[index] = {
        index: index, pos: new THREE.Vector3(), v: new THREE.Vector3(),
        axis: new THREE.Vector3(), scale: new THREE.Vector3(), q: new THREE.Quaternion()
      });
      p.pos.copy(pos);
      p.scale.setScalar(scale);
      p.axis.randomDirection();
      p.q.setFromAxisAngle(p.axis, Math.random() * 6.28);
      p.spin = (5 + 15 * Math.random()) * (0.5 + strength);
      p.v.copy(n).multiplyScalar(0.35 + strength * Math.random() * 2.6);
      p.v.addScaledVector(side, Math.sign(offset) * Math.random() * (0.5 + 1.5 * strength));
      if (velocity) p.v.addScaledVector(velocity, 0.15);
      p.v.addScaledVector(n, Math.max(0, 0.25 - p.v.dot(n)));
      p.v.y += 0.6 + Math.random() * 2.2 * strength;
      p.v.clampLength(0, 4.5);
      p.floor = p.yaw = 0;
      p.patch = null;
      p.rest = false;
      p.sleep = false;
      g.mesh.count = Math.max(g.mesh.count, index + 1);
      write(g, p);
      made++;
    }
    type.fresh += made;
    return made;
  }

  function advance(g, p, dt) {
    if (p.sleep) return;
    if (!p.rest) {
      p.v.y -= 9.81 * dt;
      p.pos.addScaledVector(p.v, dt);
      p.q.multiply(flat.setFromAxisAngle(p.axis, p.spin * dt));
    } else {
      flat.setFromAxisAngle(up, p.yaw);
      p.q.rotateTowards(flat, dt * 9);
      p.sleep = p.q.angleTo(flat) < 0.001;
    }
    var low = Infinity;
    for (var i = 0; i < g.corners.length; i++) {
      low = Math.min(low, corner.copy(g.corners[i]).applyQuaternion(p.q).y);
    }
    // Kerbs use collision height, but thin shards need the raised asphalt.
    var floor = RC.car.groundHeight(p.pos.x, p.pos.z);
    if (!floor && p.pos.y < 0.3) {
      if (!p.patch || p.patch.distanceToSquared(p.pos) > 0.04) {
        p.patch = p.pos.clone();
        var road = RC.world.nearestRoad(p.pos);
        p.paved = road && road.dist <= RC.roads.widths[road.class] / 2;
      }
      if (p.paved) floor = RC.roads.surfaceY;
    }
    p.floor = floor;
    floor -= low * p.scale.x;
    if (p.rest || p.pos.y < floor) {
      p.pos.y = floor;
      if (!p.rest && p.v.y < 0) {
        p.v.y *= -g.type.bounce;
        p.v.x *= 0.55;
        p.v.z *= 0.55;
        p.spin *= 0.46;
        if (p.v.y < 0.38) {
          p.rest = true;
          corner.set(1, 0, 0).applyQuaternion(p.q);
          p.yaw = Math.atan2(-corner.z, corner.x);
        }
      }
    }
  }

  function update(dt) {
    var steps = Math.ceil(dt * 60);
    Object.keys(types).forEach(function (kind) {
      var type = types[kind];
      type.fresh = Math.max(0, type.fresh - 2 * capacity * dt / SEEN);
    });
    batches.forEach(function (g) {
      for (var i = 0; i < g.mesh.count; i++) {
        var p = g.pieces[i];
        if (p.sleep) continue;
        for (var j = 0; j < steps; j++) advance(g, p, dt / steps);
        write(g, p);
      }
    });
  }

  /* pieces lying where near(position) says so shrink to nothing */
  function sweep(near) {
    batches.forEach(function (g) {
      for (var i = 0; i < g.mesh.count; i++) {
        var p = g.pieces[i];
        if (!near(p.pos)) continue;
        p.scale.set(0, 0, 0);
        p.sleep = false;
        write(g, p);
        p.sleep = true;
      }
    });
  }

  function clear() {
    batches.forEach(function (g) { g.mesh.count = g.shade.count = g.next = 0; });
  }

  return { init: init, emit: emit, update: update, clear: clear, sweep: sweep };
})();
