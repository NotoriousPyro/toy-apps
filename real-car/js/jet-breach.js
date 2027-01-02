/* Real Car — how far a jet carries into the hospital's upper floors: the room
 * behind the torn facade opens, its partitions and fittings in the way are
 * gone, the edges of the floor and ceiling slabs break off and drop.
 *
 * All in the building's own frame.
 * RC.jetBreach.plan(at, nx, nz, half, size) -> { level, room, bite, carve } | null
 *   at: where it struck, nx, nz: the face's way out, half: half the hole, m
 *   room: [[x0, x1, z0, z1]] opened on storey `level`, deeper in the middle
 *   bite: [x0, x1, z0, z1] of floor gone from storeys `level` and `level + 1`
 * .opened(list, level, x0, x1, z0, z1)  no wall left in that patch?
 * .holed(list, k, x, z)                 no floor k there any more?
 * .carve(floor, level, list)            cuts a built storey, strews rubble */
window.RC = window.RC || {};
RC.jetBreach = (function () {
  'use strict';

  var HIGH = 4, FLOORS = 6, DEEPEST = 10;

  function rect(face, nx, nz, from, to, along, half) {
    /* from, to: metres in from the face */
    var a = face - from, b = face - to;
    if (nz) {
      return [along - half, along + half,
        Math.min(a * nz, b * nz), Math.max(a * nz, b * nz)];
    }
    return [Math.min(a * nx, b * nx), Math.max(a * nx, b * nx), along - half, along + half];
  }

  function plan(at, nx, nz, half, size) {
    var level = Math.min(FLOORS - 1, Math.floor(at.y / HIGH));
    if (level < 1) return null;         /* reception is hospital.js's room */
    var face = nx ? size.x / 2 : size.z / 2, along = nx ? at.z : at.x;
    var deep = Math.max(1.5, Math.min(DEEPEST, (half - 1.5) * 3.3));
    var bite = Math.min(2.4, 0.6 + deep * 0.2);
    var room = [], carve = [], base = level * HIGH;
    var seed = along * 3.7 + level;
    function jag() { seed += 1.7; var s = Math.sin(seed * 12.9898) * 43758.5453; return s - Math.floor(s); }
    [[-0.8, 0.45, 1], [0.45, 0.75, 0.75], [0.75, 1, 0.45]].forEach(function (s) {
      var from = s[0] < 0 ? s[0] : s[0] * deep, to = s[1] * deep, wide = half * s[2];
      room.push(rect(face, nx, nz, from, to, along, wide));
      /* torn: each course of it a little wider or narrower */
      for (var i = 0; i < 4; i++) {
        var r = rect(face, nx, nz, from, to + jag() * 0.5 - 0.25, along, wide + jag() * 0.5 - 0.25);
        carve.push([r[0], r[1], base + 0.04 + i * 0.95, base + 0.04 + (i + 1) * 0.95, r[2], r[3]]);
      }
    });
    /* the slabs, under it and over it, in uneven teeth */
    [base, base + HIGH].forEach(function (y) {
      for (var i = 0; i < 5; i++) {
        var w = half * 2 / 5;
        var r = rect(face, nx, nz, -0.8, bite * (0.75 + jag() * 0.5), along - half + w * (i + 0.5), w / 2);
        carve.push([r[0], r[1], y - 0.3, y + 0.12, r[2], r[3]]);
      }
    });
    return { level: level, room: room, carve: carve,
      bite: rect(face, nx, nz, -0.8, bite, along, half),
      /* the way in, and where the face is */
      nx: nx, nz: nz, face: face, along: along, half: half, deep: deep };
  }

  function opened(list, level, x0, x1, z0, z1) {
    return list.some(function (h) {
      return h.level === level && h.room.some(function (r) {
        return x0 >= r[0] && x1 <= r[1] && z0 >= r[2] && z1 <= r[3];
      });
    });
  }

  function holed(list, k, x, z) {
    return list.some(function (h) {
      var b = h.bite;
      return (k === h.level || k === h.level + 1) && x > b[0] && x < b[1] && z > b[2] && z < b[3];
    });
  }

  var concrete = null;

  /* 0..1, the same every time a floor is rebuilt */
  function scatter(n) {
    var s = Math.sin(n * 12.9898 + 4.1) * 43758.5453;
    return s - Math.floor(s);
  }

  /* broken slab and wall lying where it fell, and slab hanging off the edge */
  function rubble(floor, h) {
    concrete = concrete || new THREE.MeshStandardMaterial({ color: 0x9b968c, roughness: 0.95 });
    var base = h.level * HIGH, bite = Math.min(2.4, 0.6 + h.deep * 0.2);
    function lump(w, t, d, inward, along, y, tip, turn) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, t, d), concrete);
      var a = h.face - inward;
      m.position.set(h.nx ? a * h.nx : h.along + along, y, h.nz ? a * h.nz : h.along + along);
      m.rotation.order = 'YXZ';
      m.rotation.set(tip, Math.atan2(h.nx, h.nz) + turn, 0);
      floor.add(m);
    }
    for (var i = 0; i < 26; i++) {
      var s = 0.14 + (i * 7 % 5) * 0.08;
      var u = scatter(i * 2), v = scatter(i * 2 + 1);
      lump(s * 1.8, s * 0.7, s * 1.2, bite + 0.3 + u * u * Math.max(0.5, h.deep - bite),
        (v - 0.5) * h.half * 1.6, base + s * 0.3, scatter(i + 60) * 0.5, i * 1.9);
    }
    [-0.55, 0.15, 0.7].forEach(function (p, n) {
      lump(h.half * 0.35, 0.16, 1.1, bite - 0.25 - n * 0.1, p * h.half, base - 0.42, 0.75 - n * 0.12, 0.1 * (n - 1));
    });
  }

  function cut(mesh, boxes) {
    var work = RC.buildingDamage.carve(mesh.geometry, mesh.matrixWorld, boxes), step;
    do step = work.next(); while (!step.done);
    if (!step.value) return;
    step.value.took.dispose();
    mesh.geometry.dispose();
    mesh.geometry = step.value.keep;
  }

  /* Blackened where it tore through: the darkest at the broken edges and
     the far end, where no daylight reaches. */
  function scorch(mesh, holes) {
    var color = mesh.geometry.attributes.color, at = mesh.geometry.attributes.position;
    if (!color) return;
    var v = new THREE.Vector3();
    for (var i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld);
      var k = 1;
      holes.forEach(function (h) {
        var y = v.y - h.level * HIGH;
        if (y < -0.4 || y > HIGH + 0.2) return;
        var inward = h.face - (h.nx ? v.x * h.nx : v.z * h.nz);
        var aside = Math.abs((h.nx ? v.z : v.x) - h.along);
        var out = Math.max(0, inward - h.deep, aside - h.half);
        if (out < 1.5) k = Math.min(k, 0.3 + 0.25 * out + 0.2 * Math.max(0, 1 - inward / h.deep));
      });
      if (k < 1) color.setXYZ(i, color.getX(i) * k, color.getY(i) * k, color.getZ(i) * k);
    }
  }

  /* `floor` is not yet in the scene, so its matrixWorld is the building's frame */
  function carve(floor, level, list) {
    var mine = list.filter(function (h) { return Math.abs(h.level - level) <= 1; });
    if (!mine.length) return;
    var boxes = [].concat.apply([], mine.map(function (h) { return h.carve; }));
    floor.updateMatrixWorld(true);
    var meshes = [];
    floor.traverse(function (o) { if (o.isMesh) meshes.push(o); });
    meshes.forEach(function (mesh) { cut(mesh, boxes); scorch(mesh, mine); });
    mine.forEach(function (h) { if (h.level === level) rubble(floor, h); });
  }

  return { plan: plan, opened: opened, holed: holed, carve: carve };
})();
