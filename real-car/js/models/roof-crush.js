/* What a helicopter does to the car it comes down on or runs into, and to
 * itself: the roof, bonnet or flank folds where it was struck, with the
 * pillars and glass there, and a hard arrival bends its skids.
 *
 * RC.roofCrush = {
 *   touch(t)   one contact of this frame, from js/aircraft-contact.js
 *   update(dt) ends the contacts that have broken off
 * }
 * Bent meshes belong to RC.panelDeformation, so its repair() restores them.
 */
window.RC = window.RC || {};
RC.roofCrush = (function () {
  'use strict';

  var G = 9.81;
  var SOFT = 2.5, SIDE = 3, FULL = 4.5;  /* m/s met at */
  var DEPTH = 0.26;                      /* m, all a roof gives */
  var OVER = 1.15, HELD = 1.5;           /* times its own weight, for s */
  var SQUASH = 0.08;                     /* m, what that weight leaves */
  var open = new Map();                  /* vehicle -> this contact so far */

  function smooth(t) {
    t = Math.max(0, Math.min(1, t));
    return t * t * (3 - 2 * t);
  }

  function depthAt(severity, from) {
    return severity > from ? DEPTH * Math.min(1, 0.3 + 0.7 * (severity - from) / (FULL - from)) : 0;
  }

  /* not what turns, shines or lies on the road, nor what the driver looks at from his seat */
  function solid(mesh, vehicle) {
    if (!mesh.isMesh || mesh.isInstancedMesh || mesh.name === 'crashDent') return false;
    for (var o = mesh; o && o !== vehicle; o = o.parent) {
      if (o.userData.lightOverlay || /wheel|rotor|blade|pivot-|cockpit|shadow|pool/i.test(o.name)) {
        return false;
      }
    }
    return true;
  }

  function corners(vehicle, each) {
    vehicle.updateWorldMatrix(true, true);
    var toCar = vehicle.matrixWorld.clone().invert(), p = new THREE.Vector3();
    vehicle.traverse(function (mesh) {
      if (!solid(mesh, vehicle)) return;
      var local = new THREE.Matrix4().multiplyMatrices(toCar, mesh.matrixWorld);
      var at = mesh.geometry.attributes.position;
      each(mesh, local, at.count, function (i) { return p.fromBufferAttribute(at, i).applyMatrix4(local); });
    });
  }

  /* Moves every corner by shift(p, out) (m, vehicle frame), never further
     than `limit` from where it was built. Returns whether any moved. */
  function bend(vehicle, shift, limit) {
    if (RC.cheats && RC.cheats.protectsVehicle(vehicle)) return false;
    var any = false, out = new THREE.Vector3(), was = new THREE.Vector3();
    corners(vehicle, function (mesh, local, count, point) {
      var moves = [];
      for (var i = 0; i < count; i++) {
        var p = point(i);
        out.set(0, 0, 0);
        shift(p, out);
        if (out.lengthSq() > 1e-8) moves.push([i, p.clone().add(out)]);
      }
      if (!moves.length) return;
      var record = RC.panelDeformation.writable(vehicle, mesh);
      var geo = record.bent, at = geo.attributes.position, back = local.clone().invert();
      moves.forEach(function (m) {
        was.fromBufferAttribute(record.original.attributes.position, m[0]).applyMatrix4(local);
        var far = m[1].distanceTo(was);
        if (far > limit) m[1].sub(was).multiplyScalar(limit / far).add(was);
        m[1].applyMatrix4(back);
        at.setXYZ(m[0], m[1].x, m[1].y, m[1].z);
      });
      /* new normals only where it folded: the rest keeps its smooth skin */
      if (geo.attributes.normal) {
        var kept = geo.attributes.normal.array.slice();
        geo.computeVertexNormals();
        var now = geo.attributes.normal, fresh = now.array.slice();
        now.array.set(kept);
        moves.forEach(function (m) {
          for (var k = 0; k < 3; k++) now.array[m[0] * 3 + k] = fresh[m[0] * 3 + k];
        });
        now.needsUpdate = true;
      }
      at.needsUpdate = true;
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      any = true;
    });
    return any;
  }

  /* whatever is on top at (x, z) of the car goes down: roof, bonnet or boot */
  function press(car, x, z, depth) {
    var top = -Infinity;
    corners(car, function (mesh, local, count, point) {
      for (var i = 0; i < count; i++) {
        var p = point(i);
        if (p.y > top && Math.hypot(p.x - x, p.z - z) < 0.6) top = p.y;
      }
    });
    return bend(car, function (p, out) {
      var near = 1 - (Math.pow(p.x - x, 2) + Math.pow(p.z - z, 2)) / 1.1;
      if (near > 0) out.y = -depth * near * near * smooth((p.y - top + 0.55) / 0.4);
    }, DEPTH);
  }

  /* a blow from the side, around `at` (vehicle frame) going `way` */
  function push(vehicle, at, way, depth) {
    return bend(vehicle, function (p, out) {
      var near = 1 - p.distanceToSquared(at) / 1.2;
      if (near > 0) out.copy(way).multiplyScalar(depth * near * near);
    }, DEPTH);
  }

  function marked(vehicle) {
    vehicle.userData.damaged = true;   /* no shared batch or far twin */
    if (RC.vehicleDamage && RC.vehicleDamage.record) RC.vehicleDamage.record(vehicle);
  }

  function inside(vehicle, world) {
    vehicle.updateWorldMatrix(true, false);
    return vehicle.worldToLocal(world);
  }

  function direction(vehicle, x, z) {
    var back = vehicle.getWorldQuaternion(new THREE.Quaternion()).invert();
    return new THREE.Vector3(x, 0, z).applyQuaternion(back).normalize();
  }

  /* the helicopter's skid gives on the side that took it */
  function gear(craft, t, depth) {
    var at = inside(craft, new THREE.Vector3(t.x, t.y, t.z));
    var side = at.x < 0 ? -1 : 1;
    return bend(craft, function (p, out) {
      var weight = smooth(0.5 + side * p.x / 1.6);
      out.y = -depth * weight * smooth(p.y / 0.6);
      if (p.y < 0.6) out.x = side * depth * 0.6 * smooth(side * p.x);
    }, DEPTH * 1.5);
  }

  function blow(t) {
    var car = t.vehicle, craft = t.craft;
    var depth = depthAt(t.severity, t.side && !t.support ? SIDE : SOFT);
    if (t.side && !t.support) {
      var at = inside(car, new THREE.Vector3(t.x, t.y, t.z));
      /* low down the flank folds as in any crash; higher, pillars and glass */
      if (at.y < 0.95 && RC.vehicleDamage) {
        RC.vehicleDamage.hit(car, { x: t.x, y: t.y, z: t.z }, { x: -t.way.x, z: -t.way.z }, t.severity * 2);
      } else if (push(car, at, direction(car, -t.way.x, -t.way.z), depth)) marked(car);
      if (craft) push(craft, inside(craft, new THREE.Vector3(t.x, t.y, t.z)),
        direction(craft, t.way.x, t.way.z), depth * 0.6);
      return;
    }
    var size = car.userData.size || {};
    var c = Math.cos(car.rotation.y), s = Math.sin(car.rotation.y);
    var x = t.support ? t.support.x : 0, z = t.support ? t.support.z : 0;
    if (press(car, x, z, depth)) marked(car);
    /* the side window nearest a hard blow stars */
    if (t.severity >= 3.4 && RC.vehicleDamage && RC.vehicleDamage.crack) {
      var out = (x < 0 ? -1 : 1), half = (size.x || 1.9) / 2;
      RC.vehicleDamage.crack(car, { x: car.position.x + c * out * half + s * z,
        y: t.y - 0.9, z: car.position.z - s * out * half + c * z }, { x: -c * out, z: s * out });
    }
    if (craft && t.severity > SOFT) gear(craft, t, depth);
  }

  function touch(t) {
    if (!t.vehicle || !RC.panelDeformation) return;
    var was = open.get(t.vehicle);
    if (!was) open.set(t.vehicle, was = { worst: 0, held: 0, idle: 0, squashed: false });
    was.idle = 0;
    var hard = t.side && !t.support ? SIDE : SOFT;
    var depth = depthAt(t.severity, hard);
    /* once per arrival, again only for a worse one: resting adds nothing */
    if (depth > was.worst + 0.02) {
      was.worst = depth;
      blow(t);
      if (RC.car && RC.car.health) RC.car.health.damage(t.vehicle, (t.severity - hard) * 10);
    }
    was.held = t.load > t.mass * G * OVER ? was.held + (t.dt || 0) : 0;
    if (was.held > HELD && !was.squashed && t.support) {
      was.squashed = true;
      if (press(t.vehicle, t.support.x, t.support.z, SQUASH)) marked(t.vehicle);
    }
  }

  function update(dt) {
    open.forEach(function (was, vehicle) {
      was.idle += dt;
      if (was.idle > 0.8) open.delete(vehicle);
    });
  }

  return { touch: touch, update: update };
})();
