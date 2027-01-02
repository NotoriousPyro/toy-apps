/* Real Car — what a crash does to the car he drives (his own or a taken one):
 * the skin folds where it was struck, lamps and windows break, and what
 * comes off keeps clear of posts and lies in its own shadow. Mounts, loose
 * panels and wheels are car.js's; this adds to them.
 *
 * RC.vehicleDamage.hit(vehicle, at, inward, speed)
 *   at      {x, y, z} world, on the skin of the car
 *   inward  {x, z} world, the way the blow goes into the car
 *   speed   closing speed, m/s
 *   -> the deepest new dent, m
 * RC.vehicleDamage.beams(rig, vehicle) puts out the beams of broken lamps
 * RC.vehicleDamage.repair(vehicle)  the car as it was
 * RC.vehicleDamage.clear()          every car
 * RC.vehicleDamage.shadow(part) / collide(part) / drop(part) for loose parts */
window.RC = window.RC || {};
RC.vehicleDamage = (function () {
  'use strict';

  var MASS = 1300;
  var LAMP_SPEED = 4, GLASS_SPEED = 9;
  var LAMP_REACH = 0.55;          /* m from the blow */
  /* { car, broken: {frontL..}, lamps: [], cracks: [], folds: [], panes: [] };
     folds and panes are the blows that made the dents and cracked the glass */
  var cars = [];
  var FOLDS = 32, PANES = 6;      /* kept to restore by; a car is wrecked long before */
  var brokenLamp = null, crackInk = null, shade = null;

  function recordOf(car) {
    for (var i = 0; i < cars.length; i++) if (cars[i].car === car) return cars[i];
    var r = { car: car, broken: {}, lamps: [], cracks: [], folds: [], panes: [] };
    cars.push(r);
    return r;
  }

  function shown(o, top) {
    while (o && o !== top) {
      if (!o.visible) return false;
      o = o.parent;
    }
    return true;
  }

  /* Which of the four lamps a corner of a triangle belongs to, in the car's
     frame: forward is -z. */
  function quarter(v) { return (v.z < 0 ? 'front' : 'rear') + (v.x < 0 ? 'L' : 'R'); }

  /* The lamps of a car as triangles, by quarter: whole lamp meshes, and on
     the road cars the head lamps painted into the 'body' mesh (their places
     in the atlas: js/models/road-cars.js ART). */
  function lampsOf(vehicle) {
    var found = {}, toCar = vehicle.matrixWorld.clone().invert();
    vehicle.traverse(function (o) {
      if (!o.isMesh || o.name === 'brokenLamp') return;
      var lamp = /^(head|tail)light([_-]|$)/.test(o.name) && !/pool|spot/.test(o.name);
      var painted = o.name === 'body' && o.parent.userData.paint;
      if (!lamp && !painted) return;
      for (var p = o; p && p !== vehicle; p = p.parent) {
        if (!p.visible && /^(doorLeft|doorRight|hood|trunk|bumper)$/.test(p.name)) return;
      }
      var pos = o.geometry.attributes.position, uv = o.geometry.attributes.uv;
      var index = o.geometry.index, count = index ? index.count : pos.count;
      var local = new THREE.Matrix4().multiplyMatrices(toCar, o.matrixWorld);
      for (var t = 0; t + 2 < count; t += 3) {
        var ids = [0, 1, 2].map(function (k) { return index ? index.getX(t + k) : t + k; });
        if (painted && !ids.every(function (i) {
          var y = (1 - uv.getY(i)) * 1024;
          return y >= 64 && y <= 192;
        })) continue;
        var corners = ids.map(function (i) {
          return new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(local);
        });
        var mid = corners[0].clone().add(corners[1]).add(corners[2]).divideScalar(3);
        var q = found[quarter(mid)] || (found[quarter(mid)] = { box: new THREE.Box3(), parts: [] });
        corners.forEach(function (v) { q.box.expandByPoint(v); });
        var part = q.parts.filter(function (x) { return x.mesh === o; })[0];
        if (!part) q.parts.push(part = { mesh: o, ids: [] });
        part.ids.push.apply(part.ids, ids);
      }
    });
    return found;
  }

  /* A dead lens laid over each broken lamp, as the skin is now. The lamp
     meshes and their shared materials stay as they are. */
  function coverLamps(r, lamps) {
    r.lamps.forEach(function (o) {
      if (o.parent) o.parent.remove(o);
      o.geometry.dispose();
    });
    r.lamps = [];
    // Each triangle has its own vertices and face normal. Use the common
    // car shader instead of compiling a flat-shaded variant on impact.
    brokenLamp = brokenLamp || new THREE.MeshStandardMaterial({ color: 0x16181a, roughness: 0.35,
      metalness: 0.6, side: THREE.DoubleSide, polygonOffset: true,
      polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    Object.keys(r.broken).forEach(function (name) {
      if (!lamps[name]) return;
      lamps[name].parts.forEach(function (part) {
        var pos = part.mesh.geometry.attributes.position, at = [];
        part.ids.forEach(function (i) { at.push(pos.getX(i), pos.getY(i), pos.getZ(i)); });
        var geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
        geo.computeVertexNormals();
        var cover = new THREE.Mesh(geo, brokenLamp);
        cover.name = 'brokenLamp';
        cover.raycast = function () {};
        part.mesh.add(cover);
        r.lamps.push(cover);
      });
    });
  }

  /* Break the lamps within reach of the blow; how many broke just now. */
  function breakLamps(vehicle, local, speed) {
    var lamps = lampsOf(vehicle), r = null, broke = 0;
    cars.forEach(function (c) { if (c.car === vehicle) r = c; });
    if (speed >= LAMP_SPEED) {
      Object.keys(lamps).forEach(function (name) {
        var box = lamps[name].box;
        var flat = new THREE.Vector3(local.x, (box.min.y + box.max.y) / 2, local.z);
        if (box.distanceToPoint(flat) > LAMP_REACH) return;
        r = r || recordOf(vehicle);
        if (r.broken[name]) return;
        r.broken[name] = true;
        broke++;
      });
    }
    if (r) coverLamps(r, lamps);    /* also after a later dent moved them */
    return broke;
  }

  /* The beams (car.js's rig, after it has lit them): a broken head lamp
     throws none. */
  function beams(rig, vehicle) {
    for (var i = 0; i < cars.length; i++) {
      if (cars[i].car !== vehicle) continue;
      var broken = cars[i].broken;
      rig.children.forEach(function (o) {
        if (o.isSpotLight && ((o.name === 'headlight-spot_L' && broken.frontL) ||
            (o.name === 'headlight-spot_R' && broken.frontR))) o.intensity = 0;
        if (o.userData.headlightPool && broken.frontL && broken.frontR) o.visible = false;
      });
    }
  }

  /* Is this a window, not paint or trim? The road cars' glass is a patch of
     their atlas; the sedan's is in its unpainted 'body' meshes, above the
     window sills. */
  function glazing(vehicle, hit) {
    var o = hit.object;
    if (o.name === 'glass') return true;
    if (!/^(body-)?body$/.test(o.name)) return false;
    if (o.parent.userData.paint) {
      if (!hit.uv) return false;
      var x = hit.uv.x * 1024, y = (1 - hit.uv.y) * 1024;
      return (x >= 336 && x < 384 && y < 64) || (x < 512 && y >= 544 && y < 672);
    }
    return hit.point.y - vehicle.getWorldPosition(new THREE.Vector3()).y > 0.95;
  }

  /* A star of cracks on the window nearest the blow, if one is there. */
  function crackGlass(vehicle, at, inward, before) {
    if (!before && RC.cheats && RC.cheats.protectsVehicle(vehicle)) return false;
    var into = new THREE.Vector3(inward.x, 0, inward.z).normalize();
    var side = new THREE.Vector3(into.z, 0, -into.x);
    var ray = new THREE.Raycaster();
    ray.set(new THREE.Vector3(at.x, at.y + 0.62, at.z).addScaledVector(into, -1.5), into);
    ray.far = 3.5;
    var hit = ray.intersectObject(vehicle, true).filter(function (h) {
      return h.face && h.object.isMesh && shown(h.object, vehicle) && h.object.name !== 'crashDent';
    })[0];
    if (!hit || !glazing(vehicle, hit)) return false;
    var n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    if (n.dot(into) > 0) n.negate();
    var right = new THREE.Vector3().crossVectors(n, side.set(0, 1, 0)).normalize();
    if (!right.lengthSq()) right.set(1, 0, 0);
    var up = new THREE.Vector3().crossVectors(right, n).normalize();
    var points = [], rim = [];
    for (var i = 0; i < 9; i++) {
      var a = i / 9 * Math.PI * 2 + Math.random() * 0.4, r = 0.13 + Math.random() * 0.17;
      var tip = right.clone().multiplyScalar(Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r * 0.6);
      points.push(new THREE.Vector3(), tip);
      rim.push(tip.clone().multiplyScalar(0.45));
    }
    rim.forEach(function (p, k) { points.push(p, rim[(k + 1) % rim.length]); });
    crackInk = crackInk || new THREE.LineBasicMaterial({ color: 0xdfe8ee, transparent: true, opacity: 0.8 });
    var star = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), crackInk);
    star.name = 'crashDent';
    star.raycast = function () {};
    var home = hit.object.parent;
    home.updateWorldMatrix(true, false);
    star.position.copy(hit.point).addScaledVector(n, 0.012);
    home.worldToLocal(star.position);
    star.quaternion.copy(home.getWorldQuaternion(new THREE.Quaternion()).invert());
    home.add(star);
    var r = recordOf(vehicle), into3 = into.clone().transformDirection(vehicle.matrixWorld.clone().invert());
    r.cracks.push(star);
    if (r.panes.length < PANES) {
      r.panes.push(rounded(vehicle.worldToLocal(new THREE.Vector3(at.x, at.y, at.z)), into3));
    }
    return true;
  }

  function hit(vehicle, at, inward, speed) {
    if (!vehicle || !RC.panelDeformation || RC.cheats && RC.cheats.protectsVehicle(vehicle)) return 0;
    vehicle.updateWorldMatrix(true, true);
    var toCar = vehicle.matrixWorld.clone().invert();
    var point = new THREE.Vector3(at.x, at.y, at.z);
    var local = point.clone().applyMatrix4(toCar);
    var way = new THREE.Vector3(inward.x, 0, inward.z).transformDirection(toCar);
    /* The bumper absorbs most of a parking knock. Ramp back to the
       full folding energy for hard hits without changing the impulse. */
    var absorbed = Math.max(0, 1 - speed / 10);
    var depth = RC.panelDeformation.hit(vehicle, local, way,
      0.5 * MASS * speed * speed * (1 - absorbed * absorbed));
    if (depth > 0) {
      var folds = recordOf(vehicle).folds;
      if (folds.length < FOLDS) {
        folds.push(rounded(local, way).concat(Math.round(0.5 * MASS * speed * speed * (1 - absorbed * absorbed))));
      }
      vehicle.userData.panelDrag = Math.min(0.35, (vehicle.userData.panelDrag || 0) + depth);
    }
    var glass = 0;
    glass += breakLamps(vehicle, local, speed);
    if (speed >= GLASS_SPEED && crackGlass(vehicle, at, inward)) glass++;
    /* a damaged car draws its own meshes: no shared batch or far twin */
    if (depth > 0 || glass) vehicle.userData.damaged = true;
    if (glass && RC.impactDebris) {
      RC.impactDebris.emit('glass', point, { x: -inward.x, y: 0, z: -inward.z }, speed);
    }
    return depth;
  }

  function rounded(a, b) {
    return [a.x, a.y, a.z, b.x, b.y, b.z].map(function (v) { return Math.round(v * 1000) / 1000; });
  }

  /* What the blows have left on a car, small enough to send; null while sound. */
  function of(vehicle) {
    for (var i = 0; i < cars.length; i++) {
      var r = cars[i];
      if (r.car !== vehicle) continue;
      return { folds: r.folds, lamps: Object.keys(r.broken), panes: r.panes, drag: vehicle.userData.panelDrag || 0 };
    }
    return null;
  }

  /* Puts what of() told onto a sound car, with no new blow: no glass flies,
     and the damage cheat does not mend it. */
  function restore(vehicle, told) {
    vehicle.updateWorldMatrix(true, true);
    var r = recordOf(vehicle);
    told.folds.forEach(function (f) {
      RC.panelDeformation.hit(vehicle, { x: f[0], y: f[1], z: f[2] }, { x: f[3], y: f[4], z: f[5] }, f[6]);
    });
    r.folds = told.folds.slice();
    told.lamps.forEach(function (name) { r.broken[name] = true; });
    coverLamps(r, lampsOf(vehicle));
    told.panes.forEach(function (p) {
      var at = vehicle.localToWorld(new THREE.Vector3(p[0], p[1], p[2]));
      var into = new THREE.Vector3(p[3], p[4], p[5]).transformDirection(vehicle.matrixWorld);
      crackGlass(vehicle, at, into, true);
    });
    r.panes = told.panes.slice();
    if (told.drag) vehicle.userData.panelDrag = told.drag;
    vehicle.userData.damaged = true;
  }

  function repair(vehicle) {
    if (RC.panelDeformation) RC.panelDeformation.repair(vehicle);
    delete vehicle.userData.damaged;
    delete vehicle.userData.panelDrag;
    for (var i = cars.length - 1; i >= 0; i--) {
      if (cars[i].car !== vehicle) continue;
      cars[i].lamps.concat(cars[i].cracks).forEach(function (c) {
        if (c.parent) c.parent.remove(c);
        c.geometry.dispose();
      });
      cars.splice(i, 1);
    }
  }

  function clear() {
    cars.slice().forEach(function (r) { repair(r.car); });
  }

  /* ---- what has come off ---- */

  /* The sun's shadow map is too coarse for a wheel: a soft patch under it. */
  function shadow(part) {
    if (!shade) {
      var c = document.createElement('canvas');
      c.width = c.height = 64;
      var g = c.getContext('2d'), fade = g.createRadialGradient(32, 32, 4, 32, 32, 31);
      fade.addColorStop(0, 'rgba(0,0,0,0.6)');
      fade.addColorStop(0.6, 'rgba(0,0,0,0.35)');
      fade.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = fade;
      g.fillRect(0, 0, 64, 64);
      shade = { geometry: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
        material: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true,
          depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }) };
    }
    var p = part.mesh.position;
    if (!part.blob) {
      part.blob = new THREE.Mesh(shade.geometry, shade.material);
      part.blob.raycast = function () {};
      part.mesh.parent.add(part.blob);
    }
    var floor = RC.car.groundHeight(p.x, p.z), high = Math.max(0, p.y - floor - part.half);
    var size = 0.95 / (1 + high * 0.6);
    part.blob.scale.set(size, 1, size);
    part.blob.position.set(p.x, floor + 0.02, p.z);
  }

  function drop(part) {
    if (part.blob && part.blob.parent) part.blob.parent.remove(part.blob);
    part.blob = null;
  }

  /* Porch posts and piers of the homes, which stop no car but do stop a
     bumper: [x, z, radius] in the house's frame. */
  function posts(shell) {
    var plan = shell.userData.plan, x = plan.front.x, z = plan.front.z;
    switch (shell.userData.kind) {
      case 'cottage': return [[x - 1.2, z + 1.45, 0.12], [x + 1.2, z + 1.45, 0.12]];
      case 'bungalow': return [-5.1, -2.1, 2.1, 5.1].map(function (px) { return [px, z + 1.65, 0.4]; });
      case 'farmhouse': return [-0.95, 1.5, 3.7, 5.95].map(function (px) { return [px, 3.95, 0.12]; });
      case 'ranch': return [[x - 1.05, z + 0.5, 0.11], [x + 1.05, z + 0.5, 0.11]];
    }
    return [];
  }

  /* Push a loose part off any post it has run into: its box, as it lies
     and turns, against the post's circle; the speed into it is spent. */
  function collide(part) {
    var m = part.mesh, homes = (RC.homes && RC.homes.list) || [];
    for (var i = 0; i < homes.length; i++) {
      var shell = homes[i].shell;
      if (Math.abs(shell.position.x - m.position.x) > 12 ||
          Math.abs(shell.position.z - m.position.z) > 12) continue;
      if (!part.box) {
        var keep = m.quaternion.clone(), at = m.position.clone();
        m.position.set(0, 0, 0);
        m.quaternion.identity();
        part.box = new THREE.Box3().setFromObject(m);
        m.position.copy(at);
        m.quaternion.copy(keep);
      }
      shell.updateWorldMatrix(true, false);
      var list = posts(shell);
      for (var j = 0; j < list.length; j++) {
        if (RC.structuralParts && RC.structuralParts.gone(shell, j)) continue;
        var post = shell.localToWorld(new THREE.Vector3(list[j][0], 0, list[j][1]));
        post.y = Math.max(post.y + 0.1, m.position.y);
        var r = list[j][2], inv = m.quaternion.clone().invert();
        var rel = post.clone().sub(m.position).applyQuaternion(inv);
        var near = part.box.clampPoint(rel, new THREE.Vector3());
        var push = near.applyQuaternion(m.quaternion).add(m.position).sub(post);
        push.y = 0;
        var d = push.length();
        if (d >= r) continue;
        if (d < 0.01) push.set(m.position.x - post.x, 0, m.position.z - post.z), d = 0;
        push.normalize();
        m.position.addScaledVector(push, r - d);
        var into = part.vx * push.x + part.vz * push.z;
        if (into < 0) {
          part.vx -= 1.3 * into * push.x;
          part.vz -= 1.3 * into * push.z;
        }
      }
    }
  }

  return { of: of, restore: restore, crack: crackGlass, record: recordOf, hit: hit, beams: beams, repair: repair, clear: clear, shadow: shadow, collide: collide, drop: drop };
})();
