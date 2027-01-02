/* RC.panelDeformation.hit(vehicle, point, direction, joules)
 * Point (metres) and inward impulse direction are in the vehicle root's
 * frame. Returns the deepest additional displacement in metres. Apply
 * before releasing a mount. repair(vehicle) puts back the original meshes.
 */
window.RC = window.RC || {};
RC.panelDeformation = (function () {
  'use strict';

  var damaged = new WeakMap();
  // Beyond the inner door skin or the crash bar the mount must yield.
  var LIMIT = 0.18;

  // The road-car atlas combines trim, windows and sometimes paint in one
  // draw. Preserve the glass swatch and the cabin art (road-cars.js).
  function glazing(uv, i) {
    var x = uv.getX(i) * 1024, y = (1 - uv.getY(i)) * 1024;
    return (x >= 336 && x < 384 && y < 64) || (x < 512 && y >= 544 && y < 672);
  }

  function smooth(t) {
    return t * t * (3 - 2 * t);
  }

  function hit(vehicle, point, direction, joules) {
    if (!(joules > 0) || !Number.isFinite(joules)) return 0;
    var axis = new THREE.Vector3().copy(direction);
    if (!axis.lengthSq()) return 0;
    axis.normalize();
    var center = new THREE.Vector3().copy(point);
    // Plastic work grows with both depth and the area drawn into a fold.
    var strength = Math.min(1, Math.sqrt(joules / 65000));
    var radius = 0.31 + 0.43 * strength, depth = 0.165 * strength;
    var inverse = 1 / (radius * radius);
    vehicle.updateWorldMatrix(true, true);
    var worldToCar = vehicle.matrixWorld.clone().invert();
    var records = damaged.get(vehicle), peak = 0;
    var delta = new THREE.Vector3(), position = new THREE.Vector3();
    var normal = new THREE.Vector3(), original = new THREE.Vector3();

    // Cockpit view may hide the whole exterior. Still dent attached panels.
    vehicle.traverse(function (mesh) {
      if (!mesh.isMesh) return;
      // The packed sedan has separate glass in 'body'. Its detachable
      // panel meshes retain the body-paint suffix under their own pivots.
      var atlas = mesh.name === 'body' && mesh.parent.userData.paint;
      // Packed rear lamps are triangles cut from the continuous painted skin.
      // Lamps, grille and plate laid on the shell (sedan.js) fold with it.
      if (!atlas && !mesh.userData.onBody && !/(^|-)body-paint$|^taillight_[LR]+$/.test(mesh.name)) return;
      if (!mesh.parent.visible && /^(doorLeft|doorRight|hood|trunk|bumper)$/.test(mesh.parent.name)) return;
      var geometry = mesh.geometry, attrs = geometry.attributes;
      var local = new THREE.Matrix4().multiplyMatrices(worldToCar, mesh.matrixWorld);
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      if (geometry.boundingBox.clone().applyMatrix4(local).distanceToPoint(center) >= radius) return;

      var toMesh = local.clone().invert();
      var toCarNormal = new THREE.Matrix3().getNormalMatrix(local);
      var toMeshNormal = new THREE.Matrix3().getNormalMatrix(toMesh);
      var record = records && records.get(mesh), changed = false;
      for (var i = 0; i < attrs.position.count; i++) {
        if (atlas && glazing(attrs.uv, i)) continue;
        position.fromBufferAttribute(attrs.position, i).applyMatrix4(local);
        delta.subVectors(position, center);
        var falloff = 1 - delta.lengthSq() * inverse;
        if (falloff <= 0) continue;
        var rest = record ? record.original : geometry;
        original.fromBufferAttribute(rest.attributes.position, i).applyMatrix4(local);
        var used = original.distanceTo(position);
        // Feather the door into the sill and glass seal around the cabin.
        var cabin = smooth(THREE.MathUtils.clamp((1.22 - Math.abs(original.z)) / 0.26, 0, 1));
        var limit = LIMIT - 0.065 * cabin;
        var seal = THREE.MathUtils.clamp((0.96 - original.y) / 0.19, 0, 1);
        var sill = THREE.MathUtils.clamp((original.y - 0.385) / 0.17, 0, 1);
        var mask = 1 - cabin * (1 - smooth(seal) * smooth(sill));
        var capacity = Math.max(0, limit - used);
        var compression = Math.exp(-depth * falloff * falloff * falloff / limit);
        var amount = capacity * (1 - compression) * mask;
        if (amount < 0.00001) continue;
        if (!record) {
          // Shared road-car buffers and baked sedan cuts must stay pristine.
          if (!records) damaged.set(vehicle, records = new Map());
          record = { original: geometry, bent: geometry.clone() };
          records.set(mesh, record);
          mesh.geometry = record.bent;
          attrs = mesh.geometry.attributes;
        }

        // One continuous field across hinges, UV splits and paint seams.
        // Transform normal by the inverse transpose of I + axis * grad(d).
        // This keeps the original smooth shading and sharp trim boundaries
        // even on unindexed triangles, unlike rebuilding all face normals.
        var slope = -6 * depth * falloff * falloff * inverse * compression *
          capacity / limit * mask;
        normal.fromBufferAttribute(attrs.normal, i).applyNormalMatrix(toCarNormal);
        delta.multiplyScalar(slope);
        delta.y += 6 * cabin * capacity * (1 - compression) *
          (sill * (1 - sill) / 0.17 - seal * (1 - seal) / 0.19);
        normal.addScaledVector(delta, -normal.dot(axis) / (1 + delta.dot(axis)));
        normal.applyNormalMatrix(toMeshNormal);
        attrs.normal.setXYZ(i, normal.x, normal.y, normal.z);
        position.addScaledVector(axis, amount).applyMatrix4(toMesh);
        attrs.position.setXYZ(i, position.x, position.y, position.z);
        peak = Math.max(peak, amount);
        changed = true;
      }
      if (changed) {
        attrs.position.needsUpdate = attrs.normal.needsUpdate = true;
        mesh.geometry.computeBoundingBox();
        mesh.geometry.computeBoundingSphere();
      }
    });
    return peak;
  }

  function repair(vehicle) {
    var records = damaged.get(vehicle);
    if (!records) return;
    records.forEach(function (record, mesh) {
      if (mesh.geometry === record.bent) mesh.geometry = record.original;
      record.bent.dispose();
    });
    damaged.delete(vehicle);
  }

  /* The car's own copy of a mesh's geometry, for whatever else bends it
     (js/models/roof-crush.js): one copy, so one repair() restores both. */
  function writable(vehicle, mesh) {
    var records = damaged.get(vehicle);
    if (!records) damaged.set(vehicle, records = new Map());
    var record = records.get(mesh);
    if (!record) {
      records.set(mesh, record = { original: mesh.geometry, bent: mesh.geometry.clone() });
      mesh.geometry = record.bent;
    }
    return record;
  }

  return { hit: hit, repair: repair, writable: writable };
})();
