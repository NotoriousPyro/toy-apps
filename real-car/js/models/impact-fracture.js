/* Real Car — js/models/impact-fracture.js: a falling section that hits the
 * ground or a floor too hard parts along a seam, into two of the same
 * material and thickness. js/structural-debris.js says when, and lets each
 * half go on by itself.
 *
 * RC.models.impactFracture.split(root, part, speed) -> [part, part] or null
 *   root    the group that was let go; its meshes stay its own children, so
 *           that whoever holds it moves, batches and removes them as before
 *   part    what of it is hitting: root itself, or a half from before
 *   speed   m/s into what it hit
 * A half has the { position, quaternion, children, parent, userData } of a
 * thing that falls; follow() puts its meshes where it has got to. Needs
 * RC.buildingDamage.carve. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.impactFracture = (function () {
  'use strict';

  var SHEET = 6;                /* m/s: masonry, tiles and plaster give at */
  var TIMBER = 8.5;             /* m/s: wood alone holds to */
  var LONG = 2.4;               /* m: shorter than this stays whole */
  var SEAM = 0.38;              /* the seam lies this far from either end, at least */

  function strength(meshes) {
    var wood = RC.roofDebris && RC.roofDebris.wood();
    return meshes.every(function (m) { return m.material === wood; }) ? TIMBER : SHEET;
  }

  function matrixOf(o) {
    return new THREE.Matrix4().compose(o.position, o.quaternion, new THREE.Vector3(1, 1, 1));
  }

  /* the carving is written to be spread over frames: a section is small */
  function carve(geo, matrix, box) {
    var work = RC.buildingDamage.carve(geo, matrix, [box]), step;
    do step = work.next(); while (!step.done);
    return step.value;
  }

  /* a weak place differs from section to section, the same in every game */
  function seam(low, high, at) {
    var v = Math.sin(at.x * 12.9898 + at.y * 4.1414 + at.z * 78.233) * 43758.5453;
    return low + (high - low) * (SEAM + (v - Math.floor(v)) * (1 - 2 * SEAM));
  }

  /* one side of the seam: its meshes keep their place within it */
  function half(root, part, meshes) {
    var back = matrixOf(part).invert().multiply(matrixOf(root));
    var held = meshes.map(function (m) { return back.clone().multiply(m.matrix); });
    var made = {
      position: part.position.clone(), quaternion: part.quaternion.clone(),
      children: meshes, userData: root.userData,
      get parent() { return root.parent; },
      follow: function () {
        var to = matrixOf(root).invert().multiply(matrixOf(made));
        meshes.forEach(function (m, i) {
          m.matrix.multiplyMatrices(to, held[i]);
          m.matrixWorldNeedsUpdate = true;
        });
      }
    };
    return made;
  }

  function split(root, part, speed) {
    var meshes = part.children.slice();
    if (!RC.buildingDamage || !meshes.length || !meshes.every(function (m) { return m.isMesh; }) ||
        speed <= strength(meshes)) return null;
    /* into the part's own frame, where the seam is cut square to its length */
    var into = matrixOf(part).invert().multiply(matrixOf(root));
    var bounds = new THREE.Box3();
    var places = meshes.map(function (m) {
      if (m.matrixAutoUpdate) m.updateMatrix();
      var place = into.clone().multiply(m.matrix);
      m.geometry.computeBoundingBox();
      bounds.union(m.geometry.boundingBox.clone().applyMatrix4(place));
      return place;
    });
    var size = bounds.getSize(new THREE.Vector3()).toArray();
    var axis = size.indexOf(Math.max.apply(null, size));
    if (size[axis] < LONG) return null;
    var box = [-Infinity, Infinity, -Infinity, Infinity, -Infinity, Infinity];
    box[axis * 2] = seam(bounds.min.getComponent(axis), bounds.max.getComponent(axis), part.position);

    var sides = [[], []], cut = [];
    meshes.forEach(function (m, i) {
      var parts = carve(m.geometry, places[i], box);
      if (!parts) { sides[0].push(m); return; }
      [parts.keep, parts.took].forEach(function (geo, side) {
        if (!geo.attributes.position.count) { geo.dispose(); return; }
        var piece = new THREE.Mesh(geo, m.material);
        piece.castShadow = m.castShadow;
        piece.receiveShadow = m.receiveShadow;
        piece.matrix.copy(m.matrix);
        sides[side].push(piece);
      });
      cut.push(m);
    });
    /* all of it on one side of the seam: nothing was made, nothing to undo */
    if (!sides[0].length || !sides[1].length) return null;
    cut.forEach(function (m) {
      root.remove(m);
      m.geometry.dispose();
    });
    sides[0].concat(sides[1]).forEach(function (m) {
      /* from here on the matrix alone says where it is */
      m.matrixAutoUpdate = false;
      if (m.parent !== root) root.add(m);
    });
    return sides.map(function (side) { return half(root, part, side); });
  }

  return { split: split };
})();
