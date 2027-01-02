/* Rotor contact in world metres. Each blade sweeps a ribbon between poses.
   Keep the unwrapped angle: the tail can turn more than once per frame. */
window.RC = window.RC || {};
RC.rotorStrike = (function () {
  'use strict';
  var V = THREE.Vector3, cells = null, cellSize = 24;
  var debris = [], ray = new THREE.Ray(), point = new V(), bounds = new THREE.Box3();

  function handles(obj) {
    return !!(obj && obj.userData.size && (RC.buildingDamage.covers(obj) ||
      /^(airport-terminal|control-tower|airportHangar|hangar|barn|silo)$/.test(obj.name)));
  }

  function index() {
    cells = new Map();
    RC.core.scene.traverse(function (o) {
      var size = o.userData.size;
      if (!handles(o)) return;
      if (o.parent && o.parent.isLOD) o = o.parent;
      var p = o.getWorldPosition(new V()), r = Math.hypot(size.x, size.z) / 2 + 3;
      for (var x = Math.floor((p.x - r) / cellSize); x <= (p.x + r) / cellSize; x++) {
        for (var z = Math.floor((p.z - r) / cellSize); z <= (p.z + r) / cellSize; z++) {
          var key = x + ',' + z;
          if (!cells.has(key)) cells.set(key, new Set());
          cells.get(key).add(o);
        }
      }
    });
  }

  function nearby(a, b) {
    if (!cells) index();
    var list = new Set();
    for (var x = Math.floor((Math.min(a.x, b.x) - 7) / cellSize); x <= (Math.max(a.x, b.x) + 7) / cellSize; x++) {
      for (var z = Math.floor((Math.min(a.z, b.z) - 7) / cellSize); z <= (Math.max(a.z, b.z) + 7) / cellSize; z++) {
        var cell = cells.get(x + ',' + z);
        if (cell) cell.forEach(function (o) {
          var size = o.userData.size;
          // The hangar's driving bounds stop at the spring of the barrel roof.
          var roof = o.name === 'airportHangar' ? size.x / 2 + 0.4 : 0;
          if (o.parent && Math.min(a.y, b.y) < o.position.y + (size.height || 6) + roof + 8) list.add(o);
        });
      }
    }
    return list;
  }

  // Narrow the actual drawn surface to triangles in the swept disc's box.
  function surfaces(list, area, centre, reach) {
    var faces = [], a = new V(), b = new V(), c = new V();
    var tri = new THREE.Triangle(a, b, c);
    list.forEach(function (body) {
      var root = body.isLOD ? body.levels[0].object : body;
      root.updateWorldMatrix(true, false);
      var size = body.userData.size;
      if (size) {
        var near = body.worldToLocal(centre.clone());
        var dx = Math.max(0, Math.abs(near.x) - size.x / 2 - 2);
        var dz = Math.max(0, Math.abs(near.z) - size.z / 2 - 2);
        if (dx * dx + dz * dz > reach * reach) return;
      }
      root.updateWorldMatrix(false, true);
      root.traverse(function (o) {
        if (!o.isMesh || o.isInstancedMesh || o.userData.weaponEffect || o.userData.ruin) return;
        var g = o.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        if (!bounds.copy(g.boundingBox).applyMatrix4(o.matrixWorld).intersectsBox(area)) return;
        var pos = g.attributes.position, idx = g.index;
        function vertex(v, i) {
          v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(o.matrixWorld);
        }
        var end = Math.min((idx || pos).count, g.drawRange.start + g.drawRange.count);
        for (var i = g.drawRange.start; i + 2 < end; i += 3) {
          vertex(a, i); vertex(b, i + 1); vertex(c, i + 2);
          bounds.set(a, a).expandByPoint(b).expandByPoint(c);
          if (!area.intersectsBox(bounds) || !area.intersectsTriangle(tri)) continue;
          if (tri.closestPointToPoint(centre, point).distanceToSquared(centre) > reach * reach) continue;
          faces.push({ body: body, box: bounds.clone(),
            a: a.clone(), b: b.clone(), c: c.clone() });
        }
      });
    });
    return faces;
  }

  function crosses(start, end, a, b, c) {
    ray.origin.copy(start);
    ray.direction.subVectors(end, start);
    return ray.intersectTriangle(a, b, c, false, point) && start.distanceToSquared(point) <= start.distanceToSquared(end);
  }

  function contact(a, b, c, d, faces) {
    bounds.set(a, a).expandByPoint(b).expandByPoint(c).expandByPoint(d);
    for (var i = 0; i < faces.length; i++) {
      var f = faces[i];
      if (!bounds.intersectsBox(f.box)) continue;
      // Test edges in both directions, including a roof corner cutting
      // through the middle of the blade as the whole aircraft descends.
      if (crosses(a, b, f.a, f.b, f.c) || crosses(b, c, f.a, f.b, f.c) ||
          crosses(c, d, f.a, f.b, f.c) || crosses(d, a, f.a, f.b, f.c) ||
          crosses(f.a, f.b, a, b, c) || crosses(f.b, f.c, a, b, c) || crosses(f.c, f.a, a, b, c) ||
          crosses(f.a, f.b, a, c, d) || crosses(f.b, f.c, a, c, d) || crosses(f.c, f.a, a, c, d)) {
        return { point: point.clone(), body: f.body, normal: THREE.Triangle.getNormal(f.a, f.b, f.c, new V()) };
      }
    }
  }

  /* The broken-off span `from`..`to` (metres from the hub) as one to four
     pieces of blade: its section, the painted tip where the span reaches
     it, and ragged ends showing the pale core. Each mesh lies along its own
     x, with `mid` its place on the blade. */
  var core = null;

  function pieces(b, from, to) {
    var half = (b.tail ? 0.13 : 0.24) / 2, thick = (b.tail ? 0.02 : 0.03) / 2;
    var paint = b.full - (b.tail ? 0.13 : 0.3);
    var count = Math.min(4, Math.ceil((to - from) / 1.2));
    var cuts = [from];
    for (var i = 1; i < count; i++) cuts.push(from + (to - from) * (i + (Math.random() - 0.5) * 0.5) / count);
    cuts.push(to);
    if (!core) core = new THREE.MeshStandardMaterial({ color: '#c9b98f', roughness: 0.95, side: THREE.DoubleSide });
    /* thick near the front edge, running out thin behind */
    var section = [[-1, 0], [-0.5, 1], [0.1, 0.8], [1, 0.12], [1, -0.12], [0.1, -0.8], [-0.5, -1]];
    var list = [];
    for (var n = 0; n < count; n++) list.push(piece(cuts[n], cuts[n + 1]));
    return list;

    function piece(a, z) {
      var mid = (a + z) / 2, bite = Math.min((z - a) * 0.3, half * 2.4);
      function ring(r, ragged) {
        return section.map(function (s) {
          return [r - mid + (ragged ? (Math.random() - 0.5) * 2 * bite : 0), s[1] * thick, s[0] * half];
        });
      }
      var whole = z >= b.full - 1e-3;
      var rings = [ring(a, true)], at = [a];
      if (paint > a + bite && paint < z - bite) { rings.push(ring(paint, false)); at.push(paint); }
      rings.push(ring(z, !whole));
      at.push(z);
      var position = [], faces = [[], [], []];      /* skin, paint, core */
      function triangle(kind, p, q, r) { faces[kind].push(p, q, r); }
      for (var k = 0; k + 1 < rings.length; k++) {
        var kind = (at[k] + at[k + 1]) / 2 > paint ? 1 : 0;
        for (var j = 0; j < section.length; j++) {
          var next = (j + 1) % section.length;
          triangle(kind, rings[k][j], rings[k + 1][j], rings[k + 1][next]);
          triangle(kind, rings[k][j], rings[k + 1][next], rings[k][next]);
        }
      }
      [0, rings.length - 1].forEach(function (end) {
        var broken = end === 0 || !whole, edge = rings[end];
        var centre = [edge.reduce(function (sum, p) { return sum + p[0]; }, 0) / edge.length, 0, 0];
        for (var j = 0; j < edge.length; j++) {
          triangle(broken ? 2 : 1, centre, edge[j], edge[(j + 1) % edge.length]);
        }
      });
      var geometry = new THREE.BufferGeometry(), start = 0;
      faces.forEach(function (corners, kind) {
        if (!corners.length) return;
        corners.forEach(function (p) { position.push(p[0], p[1], p[2]); });
        geometry.addGroup(start, corners.length, kind);
        start += corners.length;
      });
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      geometry.computeVertexNormals();
      var mesh = new THREE.Mesh(geometry, [b.panel.material, b.tip.material, core]);
      mesh.castShadow = true;
      return { mesh: mesh, mid: mid };
    }
  }

  function shorten(b, radius, hit, velocity) {
    if (b.radius - radius <= 0) return;
    if (hit && debris.length < 24) {
      var side = new V().crossVectors(hit.radial, hit.axis);
      var basis = new THREE.Matrix4().makeBasis(hit.radial, hit.axis, side);
      pieces(b, radius, b.radius).forEach(function (part) {
        if (debris.length >= 24) { part.mesh.geometry.dispose(); return; }
        part.mesh.position.copy(hit.hub).addScaledVector(hit.radial, part.mid);
        part.mesh.quaternion.setFromRotationMatrix(basis);
        part.mesh.rotateY((Math.random() - 0.5) * 0.9);    /* knocked askew */
        RC.core.scene.add(part.mesh);
        /* the outer pieces leave faster */
        var v = velocity.clone().clampLength(0, 13).multiplyScalar(0.6 + 0.4 * part.mid / b.radius)
          .addScaledVector(hit.normal, 3 + 2 * Math.random());
        debris.push({ mesh: part.mesh, v: v, age: 0 });
      });
    }
    b.radius = radius;
    fit(b);
  }

  function fit(b) {
    var axis = b.tail ? 'y' : 'x';
    var end = Math.min(b.radius, b.end);
    b.panel.visible = end > b.start;
    b.panel.scale[axis] = Math.max(0, end - b.start) / (b.end - b.start);
    b.panel.position[axis] = b.sign * (b.start + end) / 2;
    b.tip.visible = b.radius === b.full;
  }

  function create(mesh, blades, main, tail) {
    var previous = new V(), current = new V(), before = new THREE.Quaternion(), after = new THREE.Quaternion();
    var ready = false, damage = {};
    function reset() {
      ready = false;
      Object.assign(damage, { lift: 1, yaw: 1, imbalance: 0, failed: false, last: null });
      blades.forEach(function (b) { b.radius = b.full; fit(b); });
    }
    reset();

    function strike(b, hit, hub, direction, rate, dt) {
      var radius = Math.min(b.radius, hit.point.distanceTo(hub));
      hit.radial = direction.clone();
      hit.axis = b.axis;
      hit.hub = hub.clone();
      var velocity = current.clone().sub(previous).divideScalar(dt)
        .addScaledVector(new V().crossVectors(b.axis, direction), rate * radius);
      if (hit.normal.dot(velocity) > 0) hit.normal.negate();
      var closing = -hit.normal.dot(velocity);
      // A tangential scrape sheds a short tip. A deep bite loads the hub.
      var energy = 0.5 * (b.tail ? 2 : 22) * (0.12 * velocity.lengthSq() + 0.88 * closing * closing);
      var failed = !b.tail && (energy > 180000 || radius < 2.1 && rate > 24);
      /* protected, the blades are thrown off the blow but stay whole */
      var spared = RC.cheats && RC.cheats.protectsVehicle(mesh);
      if (spared) failed = false;
      var cut = failed ? b.start : Math.max(b.start, Math.min(radius - 0.12, b.end));
      if (!spared) shorten(b, cut, hit, velocity);
      if (failed) blades.forEach(function (other) {
        if (other === b || other.tail || other.radius <= other.start) return;
        var radial = direction.clone().applyAxisAngle(b.axis, other.angle - b.angle);
        var tangent = new V().crossVectors(b.axis, radial).multiplyScalar(rate);
        shorten(other, other.start, { hub: hit.hub, axis: b.axis, radial: radial, normal: hit.normal }, tangent);
      });
      var lift = 0, yaw = 0, bias = new V();
      blades.forEach(function (part) {
        var left = (part.radius - part.start) / (part.full - part.start);
        if (part.tail) yaw += left * left / 2;
        else {
          lift += left * left / 3;
          bias.x += Math.cos(part.angle) * left;
          bias.z += Math.sin(part.angle) * left;
        }
      });
      damage.lift = lift;
      damage.yaw = yaw;
      damage.imbalance = Math.min(1, bias.length() + (1 - yaw) * 0.4 + (1 - lift) * 0.3);
      damage.failed = lift < 0.4;
      damage.last = { point: hit.point, normal: hit.normal, energy: energy, tail: b.tail };
      RC.buildingDamage.rotor(hit.body, hit.point, hit.normal, energy);
      if (RC.impactDebris) RC.impactDebris.emit('metal', hit.point, hit.normal, Math.min(26, Math.sqrt(energy / 200)));
      if (RC.audio && RC.audio.crash) RC.audio.crash(Math.min(1, energy / 85000));
    }

    function sweep(group, isTail, rate, dt, list) {
      var centre = group.position, radius = isTail ? 0.9 : 5.2;
      var start = centre.clone().applyQuaternion(before).add(previous);
      var finish = centre.clone().applyQuaternion(after).add(current);
      var area = new THREE.Box3();
      var normal = isTail ? new V(1, 0, 0) : new V(0, 1, 0);
      // A level rotor occupies only a thin slab, even at full RPM.
      var n = normal.clone().applyQuaternion(after);
      var margin = 0.08 + radius * before.angleTo(after);
      ['x', 'y', 'z'].forEach(function (k) {
        var span = radius * Math.sqrt(Math.max(0, 1 - n[k] * n[k])) + margin;
        area.min[k] = Math.min(start[k], finish[k]) - span;
        area.max[k] = Math.max(start[k], finish[k]) + span;
      });
      var reach = 0;
      blades.forEach(function (blade) {
        if (blade.tail === isTail) reach = Math.max(reach, blade.radius);
      });
      var mid = start.clone().lerp(finish, 0.5);
      var faces = surfaces(list, area, mid, reach + 0.5 * start.distanceTo(finish) + margin);
      if (!faces.length) return;
      var arc = rate * dt, end = isTail ? group.rotation.x : group.rotation.y;
      var steps = Math.min(128, Math.ceil(Math.max(arc / (isTail ? 0.23 : 0.12), start.distanceTo(finish) / 0.16)));
      var q = new THREE.Quaternion(), hub = new V(), dir = new V(), inner = new V(), outer = new V();
      var a = new V(), b = new V(), base = new V();
      for (var i = 0; i < blades.length; i++) {
        var part = blades[i];
        if (part.tail !== isTail || part.radius <= part.start) continue;
        for (var j = 0; j <= steps; j++) {
          var t = j / steps, angle = end - arc * (1 - t) + part.angle;
          q.slerpQuaternions(before, after, t);
          hub.copy(centre).applyQuaternion(q).add(base.lerpVectors(previous, current, t));
          if (isTail) dir.set(0, Math.cos(angle), Math.sin(angle));
          else dir.set(Math.cos(angle), 0, -Math.sin(angle));
          dir.applyQuaternion(q);
          inner.copy(hub).addScaledVector(dir, part.start);
          outer.copy(hub).addScaledVector(dir, part.radius);
          var hit = j && contact(a, b, outer, inner, faces);
          if (hit) {
            part.axis = normal.clone().applyQuaternion(q);
            strike(part, hit, hub, dir, rate, dt);
            break;
          }
          a.copy(inner); b.copy(outer);
        }
      }
    }

    function update(dt, rate) {
      mesh.getWorldPosition(current);
      mesh.getWorldQuaternion(after);
      // Reset placement is not flight. Bound the grid visit after teleports.
      if (!ready || previous.distanceToSquared(current) > 32 * 32) {
        previous.copy(current);
        before.copy(after);
        ready = true;
      }
      if (dt > 0 && rate > 1 && mesh.parent && RC.buildingDamage && RC.core && RC.core.scene) {
        var list = nearby(previous, current);
        if (list.size) {
          if (damage.lift) sweep(main, false, rate, dt, list);
          if (damage.yaw) sweep(tail, true, 4.3 * rate, dt, list);
        }
      }
      previous.copy(current);
      before.copy(after);
    }
    /* Plain data for another screen, and its way back onto a mesh there:
       the look and the numbers only, no debris and no impact. */
    function state() {
      return { blades: blades.map(function (b) { return b.radius; }), lift: damage.lift,
        yaw: damage.yaw, imbalance: damage.imbalance, failed: damage.failed };
    }
    function apply(s) {
      blades.forEach(function (b, i) { b.radius = s.blades[i]; fit(b); });
      Object.assign(damage, { lift: s.lift, yaw: s.yaw, imbalance: s.imbalance, failed: s.failed, last: null });
    }
    return { update: update, damage: damage, reset: reset, state: state, apply: apply };
  }

  function update(dt) {
    for (var i = debris.length - 1; i >= 0; i--) {
      var p = debris[i];
      p.age += dt;
      if (p.age > 4) {
        p.mesh.parent.remove(p.mesh);
        p.mesh.geometry.dispose();
        debris.splice(i, 1);
      } else if (p.mesh.position.y > 0.08) {
        p.v.y -= 9.81 * dt;
        p.mesh.position.addScaledVector(p.v, dt);
        p.mesh.rotation.z += dt * 9;
        p.mesh.rotation.x += dt * 6;
        p.mesh.position.y = Math.max(0.08, p.mesh.position.y);
        if (p.mesh.position.y === 0.08) {       /* and lies flat */
          p.mesh.rotation.x = p.mesh.rotation.z = 0;
        }
      }
    }
  }

  return { create: create, update: update, pieces: pieces, handles: handles, surfaces: surfaces, contact: contact, clear: function () { cells = null; update(5); } };
})();
