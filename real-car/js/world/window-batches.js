/* Real Car — js/world/window-batches.js: the plain panes that stand in a
 * house's window openings until its rooms are made (world/building-stream.js),
 * drawn one mesh to a block. They are opaque and share one material, which
 * lights them by where they are in the town, so they look as before. A house
 * that is damaged or hidden, or has its rooms, is cut out of the block in the
 * same frame. Only drawing is concerned.
 *
 * RC.windowBatches = { add(building, pane), before(camera), after() }
 * add     a building and its stand-in mesh; it joins once it is in the town
 * before  each frame, after scenery-quality.js has said what is drawn */
window.RC = window.RC || {};
RC.windowBatches = (function () {
  'use strict';

  var CELL = 150;             /* m, the side of a block */
  var waiting = [], cells = new Map(), hidden = [], root = null;

  function add(building, pane) { waiting.push({ building: building, pane: pane }); }

  /* into its block, which is then made anew */
  function place(house) {
    var at = house.building.position;
    var key = Math.floor(at.x / CELL) + ',' + Math.floor(at.z / CELL);
    if (!cells.has(key)) cells.set(key, { houses: [], mesh: null, made: false });
    var cell = cells.get(key);
    cell.houses.push(house);
    cell.made = false;
  }

  /* one mesh of the block's panes in the town's coordinates, every house cut
     out to begin with */
  function build(cell) {
    var position = [];
    cell.houses.forEach(function (house) {
      house.pane.updateWorldMatrix(true, false);
      var geometry = house.pane.geometry.index ? house.pane.geometry.toNonIndexed() :
        house.pane.geometry.clone();
      var points = geometry.applyMatrix4(house.pane.matrixWorld).attributes.position.array;
      house.from = position.length;
      for (var i = 0; i < points.length; i++) position.push(points[i]);
      house.to = position.length;
      house.shown = false;
      geometry.dispose();
    });
    cell.whole = new Float32Array(position);
    var drawn = new THREE.BufferGeometry();
    drawn.setAttribute('position', new THREE.BufferAttribute(cell.whole.slice(), 3));
    drawn.computeBoundingSphere();
    drawn.attributes.position.array.fill(0);
    if (cell.mesh) {
      cell.mesh.geometry.dispose();
      cell.mesh.geometry = drawn;
    } else {
      cell.mesh = new THREE.Mesh(drawn, cell.houses[0].pane.material);
      cell.mesh.name = 'window-batch';
      cell.mesh.matrixAutoUpdate = false;
      cell.mesh.raycast = function () {};
      root.add(cell.mesh);
    }
    cell.count = 0;
    cell.mesh.visible = false;
    cell.made = true;
  }

  function wanted(house) {
    var damage = RC.buildingDamage, building = house.building;
    if (damage && (damage.harmed(building) || damage.fallen(building))) return false;
    for (var o = house.pane; o.parent; o = o.parent) if (!o.visible) return false;
    return true;
  }

  /* cut a house into or out of its block */
  function show(cell, house, yes) {
    if (house.shown === yes) return;
    house.shown = yes;
    var attribute = cell.mesh.geometry.attributes.position;
    if (yes) attribute.array.set(cell.whole.subarray(house.from, house.to), house.from);
    else attribute.array.fill(0, house.from, house.to);
    attribute.needsUpdate = true;
    cell.count += yes ? 1 : -1;
    cell.mesh.visible = cell.count > 0;
  }

  function before(camera) {
    /* the player's camera alone: mirrors and maps draw each house */
    var own = !RC.camera || camera === RC.camera.camera;
    if (root) root.visible = own;
    if (!own) return;
    for (var i = waiting.length - 1; i >= 0; i--) {
      var house = waiting[i];
      if (!house.building.parent) continue;
      if (!root) {
        root = new THREE.Group();
        root.name = 'window-batches';
        house.building.parent.add(root);
      }
      place(house);
      waiting.splice(i, 1);
    }
    cells.forEach(function (cell) {
      if (!cell.made) build(cell);
      cell.houses.forEach(function (house) {
        var batched = wanted(house);
        show(cell, house, batched);
        if (!batched) return;
        house.pane.visible = false;
        hidden.push(house.pane);
      });
    });
  }

  function after() {
    for (var i = 0; i < hidden.length; i++) hidden[i].visible = true;
    hidden.length = 0;
  }

  return { add: add, before: before, after: after };
})();
