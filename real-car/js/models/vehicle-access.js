/* Vehicle-local front door points for boarding and extraction.
 * get(car, -1 left / +1 right) returns null for vehicles without doors.
 * Keep the result for one interaction. swing(0..1) moves the real panel
 * and refreshes the grip. The caller checks the approach against the world. */
RC.models.vehicleAccess = (function () {
  'use strict';

  // Handle centres from road-cars.js, before grounding. The packed sedan
  // has no raised handle, so its new pull is mounted on the painted skin.
  var grips = {
    player_sedan: [0.08, -0.045], 'traffic-sedan': [0.784, 0.09],
    'police-cruiser': [0.804, 0.06], van: [0.864, 0.05],
    ambulance: [0.964, -0.72], 'fire-truck': [1.304, -2.28]
  };
  var fittings = new WeakMap(), shapes = {};
  var finish = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.32 });

  // One shared draw per door for the hinge pins, inner card and pull. The
  // sedan's plain card is a draw of its own, for a fitted cabin to hide:
  // `card` true builds that alone, false all but it.
  function hardware(kind, side, grip, bottom, card) {
    var key = kind + side + card;
    if (shapes[key]) return shapes[key];
    var positions = [], colors = [], colour = new THREE.Color();
    function box(x, y, z, w, h, d, tint) {
      var g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
      var a = g.attributes.position;
      colour.setHex(tint);
      for (var i = 0; i < a.count; i++) {
        positions.push(side * x + a.getX(i), y + a.getY(i), z + a.getZ(i));
        colors.push(colour.r, colour.g, colour.b);
      }
    }
    var length = grip.z + 0.15, steel = 0x9ea5ac, dark = 0x20252c;
    var inset = kind === 'ambulance' ? 0.14 : 0.085;
    if (card !== false) {
      box(-inset, bottom / 2, length / 2, 0.055, -bottom - 0.07, length - 0.08, dark);
      box(-inset - 0.04, bottom * 0.48, length * 0.54, 0.065, 0.048, length * 0.51, 0x454952);
      box(-inset - 0.032, bottom * 0.23, length * 0.28, 0.018, 0.021, 0.12, steel);
    }
    if (card !== true) [bottom + 0.1, -0.09].forEach(function (y) {
      box(-inset / 2 - 0.034, y, 0.039, inset, 0.052, 0.052, 0x4c5057);
      box(-0.04, y, 0.017, 0.026, 0.082, 0.026, steel);
    });
    if (kind === 'player_sedan' && card !== true) {
      var x = side * grip.x;
      box(x - 0.036, grip.y, grip.z, 0.023, 0.056, 0.188, dark);
      [-0.073, 0.073].forEach(function (dz) {
        box(x - 0.018, grip.y, grip.z + dz, 0.04, 0.025, 0.024, steel);
      });
      box(x, grip.y, grip.z, 0.023, 0.026, 0.169, steel);
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    /* parked cars merge their meshes, and that reads uv */
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3 * 2), 2));
    geo.computeVertexNormals();
    return shapes[key] = geo;
  }

  // The inner card of a road car's door that is not yet split off.
  function card(car, side, hinge) {
    var at = car.userData.grip || grips[car.name];
    if (!at) return null;
    var grip = new THREE.Vector3(0, at[0] - hinge[1], at[1] - hinge[2]);
    var mesh = new THREE.Mesh(hardware(car.name, side, grip, 0.35 - hinge[1], true), finish);
    mesh.name = 'door-lining';
    mesh.position.fromArray(hinge);
    mesh.userData.noDent = true;
    return mesh;
  }

  // Called once by sedanParts, before the damage system measures the panels.
  function fit(car, pivots) {
    var kind = car.name, packed = kind === 'player_sedan', at = car.userData.grip || grips[kind];
    if (!at) return;
    [-1, 1].forEach(function (side) {
      var pivot = side < 0 ? pivots.doorLeft : pivots.doorRight;
      if (!pivot) return;
      var hinge = pivot.position, bottom = (packed ? -0.47 : kind === 'fire-truck' ? 1 : 0.35) - hinge.y;
      var grip = new THREE.Vector3(0, at[0] - hinge.y, at[1] - hinge.z);
      // The atlas handle has two raised end caps. Keep their vertex ids
      // so that a later dent moves the hand with the surviving handle.
      var ends = [];
      if (!packed) pivot.children.forEach(function (mesh) {
        if (mesh.name !== 'body') return;
        var pos = mesh.geometry.attributes.position;
        for (var i = 0; i < pos.count; i++) {
          if (Math.abs(pos.getY(i) - at[0]) > 0.014 || Math.abs(pos.getZ(i) - at[1]) > 0.086) continue;
          if (side * (pos.getX(i) - hinge.x) > side * grip.x || !ends.length) grip.x = pos.getX(i) - hinge.x;
          ends.push({ mesh: mesh, index: i });
        }
      });
      if (packed) {
        var ray = new THREE.Raycaster(new THREE.Vector3(side * 1.3, at[0], at[1]), new THREE.Vector3(-side, 0, 0));
        var skin = pivot.children.find(function (o) { return o.name.endsWith('body-paint'); });
        var hits = [];
        if (skin) {
          hits = ray.intersectObject(new THREE.Mesh(skin.geometry, skin.material));
        }
        grip.x = (hits.length ? hits[0].point.x : hinge.x) - hinge.x + side * 0.037;
      }
      var trim = new THREE.Mesh(hardware(kind, side, grip, bottom, packed ? false : undefined), finish);
      trim.name = 'door-fittings';
      pivot.add(trim);
      var plain = null;
      if (packed) {
        plain = new THREE.Mesh(hardware(kind, side, grip, bottom, true), finish);
        plain.name = 'door-plain-card';
        pivot.add(plain);
      }
      fittings.set(pivot, { grip: grip, bottom: bottom, trim: trim, plain: plain, original: trim.geometry,
        kind: kind, side: side, packed: packed, ends: ends.filter(function (e) {
          return Math.abs(e.mesh.geometry.attributes.position.getX(e.index) - hinge.x - grip.x) < 0.002;
        }) });
    });
  }

  /* A detailed cab replaces the plain inner card, not the hinges or pull.
     Traffic keeps the original combined draw until somebody fits a cab. */
  function detail(pivot, on) {
    var info = fittings.get(pivot);
    if (!info) return;
    if (info.plain) info.plain.visible = !on;
    if (!info.packed) {
      info.trim.geometry = on ? hardware(info.kind, info.side, info.grip, info.bottom, false) : info.original;
    }
  }

  function get(car, side) {
    if (!car || (side !== -1 && side !== 1)) return null;
    var name = side < 0 ? 'doorLeft' : 'doorRight';
    var pivot = car.getObjectByName(name);
    if (!pivot && grips[car.name]) {
      if (car.userData.unmerge) car.userData.unmerge();
      var parts = car.name === 'player_sedan' ? RC.models.sedanParts.attach(car) : RC.models.sedanParts.attachRoad(car);
      pivot = parts && parts[name];
    }
    var info = fittings.get(pivot);
    if (!info) return null;
    var grip = info.grip.clone(), start = pivot.rotation.y;
    if (info.ends.length) {
      var v = new THREE.Vector3();
      grip.set(0, 0, 0);
      info.ends.forEach(function (e) {
        grip.add(v.fromBufferAttribute(e.mesh.geometry.attributes.position, e.index).add(e.mesh.position));
      });
      grip.divideScalar(info.ends.length);
    }
    var model = pivot.parent, hinge = pivot.position, cabin = model.getObjectByName('sedan-interior');
    var fireSeat = RC.models.firetruckCabin && RC.models.firetruckCabin.point(car, model, side);
    var fleetSeat = RC.models.fleetCabins && RC.models.fleetCabins.point(car, model, side);
    var fleetPlace = RC.models.fleetCabins && RC.models.fleetCabins.place(car);
    var rim = fleetPlace && fleetPlace.rim && new THREE.Vector3(
      fleetPlace.rim.x, fleetPlace.rim.y, fleetPlace.rim.z);
    if (rim && fleetPlace.frame !== model) {
      car.updateWorldMatrix(true, true);
      fleetPlace.frame.localToWorld(rim);
      model.worldToLocal(rim);
    }
    var access = car.userData.access || model.userData.access;
    var step = access && new THREE.Vector3(side * access.step[0], access.step[1], access.step[2]);
    var handhold = access && new THREE.Vector3(side * access.handhold[0], access.handhold[1], access.handhold[2]);
    var seat = fireSeat || fleetSeat || (cabin ? new THREE.Vector3(side * 0.4, -0.185, -0.18) :
      new THREE.Vector3(hinge.x * 0.53, hinge.y + info.bottom + 0.24, hinge.z + grip.z * 0.78));
    if (cabin && !fireSeat && !fleetSeat) { cabin.updateMatrix(); seat.applyMatrix4(cabin.matrix); }
    var sill = new THREE.Vector3(hinge.x - side * 0.07, hinge.y + info.bottom, seat.z);
    // Stand behind the swept arc with room for the feet and hips.
    var approach = new THREE.Vector3(hinge.x + side * 0.46, 0, hinge.z + grip.z + 0.39);
    var local = new THREE.Matrix4();
    var result = { pivot: pivot, hinge: new THREE.Vector3(), handle: new THREE.Vector3(),
      seat: new THREE.Vector3(), rim: rim ? new THREE.Vector3() : null,
      step: step ? new THREE.Vector3() : null, handhold: handhold ? new THREE.Vector3() : null,
      sill: new THREE.Vector3(), approach: new THREE.Vector3(), swing: swing };
    function swing(k) {
      local.identity();
      for (var node = model; node !== car; node = node.parent) {
        if (node.matrixAutoUpdate) node.updateMatrix();
        local.premultiply(node.matrix);
      }
      result.hinge.copy(hinge).applyMatrix4(local);
      result.seat.copy(seat).applyMatrix4(local);
      if (result.rim) result.rim.copy(rim).applyMatrix4(local);
      if (result.step) result.step.copy(step).applyMatrix4(local);
      if (result.handhold) result.handhold.copy(handhold).applyMatrix4(local);
      result.sill.copy(sill).applyMatrix4(local);
      result.approach.copy(approach).applyMatrix4(local).y = 0;
      result.missing = !pivot.visible || !pivot.parent;
      if (result.missing) { result.handle = null; return; }
      if (!result.handle) result.handle = new THREE.Vector3();
      var open = Math.max(side * start, 1.15);
      pivot.rotation.y = start + (side * open - start) * Math.min(1, Math.max(0, k));
      pivot.updateMatrix();
      result.handle.copy(grip).applyMatrix4(pivot.matrix).applyMatrix4(local);
    }
    swing(0);
    return result;
  }

  return { card: card, fit: fit, detail: detail, get: get };
})();
