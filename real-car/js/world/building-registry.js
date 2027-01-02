/* Real Car — js/world/building-registry.js: every building once, by a number
 * that is the same on every machine and by where it stands. The number is
 * made of the building's place, so it does not depend on what a browser has
 * built, or in which order. The places are kept in a grid, so that whoever
 * needs the buildings about a point looks at those only.
 *
 * RC.buildingRegistry = { id(x, z), at(id), idOf(obj), find(id), of(body), near(point,
 *                         radius), catalogue(), clear() }
 * id         of what stands at x, z
 * idOf       of a building, or of a solid or level of detail of one; -1 if
 *            it is none
 * find       the building's solid in the scene, or null
 * of, near   an entry { id, body, solids, box }: solids are what cars and
 *            blasts meet, box its bounds in the world with all that sticks
 *            out. near gives those whose box is within radius of the point
 * catalogue  Map id -> { x, z, half, model } out of the layout data alone,
 *            for the dedicated server: half is from its middle to its corner
 *            (m, rounded up)
 * clear      something was built: look again */
window.RC = window.RC || {};
RC.buildingRegistry = (function () {
  'use strict';

  var CELL = 2, OFF = 5000, SPAN = 10000;   /* 0.5 m, out to 2.5 km */
  var SQUARE = 32;                          /* m, of the grid */
  /* the placements that building-damage.js can break */
  var MODELS = /^(buildings\.(house|home|shop|frontage|blueHouse|station|clinic|hospital|airportHangar|townGarage)|townDealer\.showroom|bank\.create|shops\.cashAndCarry|nature\.(barn|silo))$/;
  var HALF = 13;                            /* of all but these */
  var LARGE = { 'buildings.hospital': 39, 'buildings.station': 18, 'townDealer.showroom': 16,
    'buildings.airportHangar': 15 };
  /* built by a model of its own, not placed: the airfield's two
     (test/building-registry.test.js) */
  var FIXED = [
    { model: 'airport-terminal', x: 30, z: 400 },
    { model: 'control-tower', x: 48, z: 418 }
  ];

  var made = null, index = null;

  function id(x, z) {
    return (Math.round(x * CELL) + OFF) * SPAN + Math.round(z * CELL) + OFF;
  }

  /* where what has that number stands */
  function at(n) {
    return { x: (Math.floor(n / SPAN) - OFF) / CELL, z: (n % SPAN - OFF) / CELL };
  }

  function catalogue() {
    if (made) return made;
    made = new Map();
    function add(p) { made.set(id(p.x, p.z), { x: p.x, z: p.z, half: LARGE[p.model] || HALF, model: p.model }); }
    RC.data.placements.forEach(function (p) { if (MODELS.test(p.model)) add(p); });
    FIXED.forEach(add);
    return made;
  }

  function idAt(body) {
    var p = body.getWorldPosition(new THREE.Vector3());
    return id(p.x, p.z);
  }

  /* a solid's box as cars meet it, in the world */
  function bounds(solid) {
    var size = solid.userData.size;
    return new THREE.Box3(new THREE.Vector3(-size.x / 2, 0, -size.z / 2),
      new THREE.Vector3(size.x / 2, size.height || 5, size.z / 2)).applyMatrix4(solid.matrixWorld);
  }

  function squares(x0, x1, z0, z1, visit) {
    for (var i = Math.floor(x0 / SQUARE); i <= Math.floor(x1 / SQUARE); i++) {
      for (var j = Math.floor(z0 / SQUARE); j <= Math.floor(z1 / SQUARE); j++) visit(i + ',' + j);
    }
  }

  function scan() {
    index = { ids: new Map(), bodies: new Map(), grid: new Map() };
    RC.core.scene.updateMatrixWorld();
    RC.core.scene.traverse(function (o) {
      if (!RC.buildingDamage.covers(o) || !o.userData.size) return;
      var body = RC.buildingDamage.bodyOf(o), entry = index.bodies.get(body);
      if (!entry) {
        /* what is drawn reaches further than the walls: canopies, porches */
        entry = { id: idAt(body), body: body, solids: [], box: new THREE.Box3().setFromObject(body) };
        index.bodies.set(body, entry);
        index.ids.set(entry.id, entry);
      }
      entry.solids.push(o);
      entry.box.union(bounds(o));
    });
    index.bodies.forEach(function (entry) {
      var box = entry.box;
      squares(box.min.x, box.max.x, box.min.z, box.max.z, function (key) {
        if (!index.grid.has(key)) index.grid.set(key, []);
        index.grid.get(key).push(entry);
      });
    });
  }

  function idOf(obj) {
    if (!obj) return -1;
    if (RC.buildingDamage.covers(obj)) return idAt(RC.buildingDamage.bodyOf(obj));
    var entry = of(obj);                         /* a building of several solids */
    return entry ? entry.id : -1;
  }

  /* what is not in the index is no building: whoever builds one says clear(),
     so a car that hits a tree never has the whole town walked again */
  function of(body) {
    if (!index) scan();
    return index.bodies.get(body) || null;
  }

  function find(n) {
    if (!index) scan();
    var entry = index.ids.get(n);
    return entry ? entry.solids[0] : null;
  }

  function near(point, radius) {
    if (!index) scan();
    var found = new Set();
    squares(point.x - radius, point.x + radius, point.z - radius, point.z + radius, function (key) {
      (index.grid.get(key) || []).forEach(function (entry) {
        if (entry.box.distanceToPoint(point) <= radius) found.add(entry);
      });
    });
    return Array.from(found);
  }

  function clear() { index = null; }

  return { id: id, at: at, idOf: idOf, find: find, of: of, near: near, catalogue: catalogue, clear: clear };
})();
