/* Real Car — what is under the bonnet, built only while the workshop looks
 * there. It is fitted to the opening the car's own bonnet leaves, so every
 * model gets a bay of its size. The shell (tub, walls, towers, scuttle) and
 * the reference points are built here; the hardware bolted into it — shaped
 * castings, pulleys, hoses, bottles, the harness — is built by
 * workshop-engine-detail.js from these same reference points.
 *
 * RC.models.workshopEngine.build(bay, parts, slot) -> THREE.Group
 *   bay    { half, cowl, nose, top(z), edge(z), side(z) }  the opening, in the
 *          car model's metres (-Z ahead): the height of the bonnet's crown and
 *          of its side edge over it, and how far out that edge is
 *   parts  the fitted or proposed slot map
 *   slot   the selected catalogue slot, for its outline or internal view
 *   userData.anchors  name -> Vector3 in the same metres: engine, cooling,
 *          battery, fluids and the selected hardware's component anchors
 *   userData.selection  slot -> { box: Box3, face: Vector3 } of that hardware
 *
 * RC.models.workshopEngine.kit(bay) -> shapes to build a bay with; what is
 *   put between select(slot, ...) and select() is measured, and target(slot)
 *   -> { box, edges: [x, y, z, ...] line ends along its shapes } or undefined */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.workshopEngine = (function () {
  'use strict';

  var LOOK = {
    paint: [0x343a42, 0.55, 0.4], felt: [0x34363a, 1, 0], black: [0x17191c, 0.62, 0.1],
    plastic: [0x2b2f35, 0.38, 0.15], rubber: [0x101010, 0.85, 0], alloy: [0xaeb4ba, 0.42, 0.85],
    cast: [0x767b80, 0.68, 0.7], steel: [0xd6dade, 0.25, 0.95], red: [0xb3201a, 0.4, 0.1],
    yellow: [0xf0b712, 0.4, 0.1], blue: [0x1766c4, 0.35, 0.1], coolant: [0xd8506e, 0.25, 0],
    bottle: [0xd9dcd6, 0.22, 0], brass: [0xb08a4a, 0.35, 0.9], heat: [0x8d7c68, 0.5, 0.85]
  };
  var materials = null;
  var WALLS = 6;          /* pieces along each side of the bay */

  function material(name) {
    if (!materials) materials = {};
    if (!materials[name]) {
      var l = LOOK[name];
      materials[name] = new THREE.MeshStandardMaterial({ color: l[0], roughness: l[1], metalness: l[2] });
      materials[name].name = 'bay-' + name;
      /* the work lamp over an open bay: the car's own flanks shade it */
      materials[name].emissive.setHex(l[0]).multiplyScalar(0.28);
    }
    return materials[name];
  }

  /* What a bay is built with: shapes placed in it, welded by finish() into
     one mesh for each material, named prefix-material, added to group. */
  function kit(bay) {
    var bins = {}, targets = {}, selected = [];

    /* the lines along a shape's creases; fins and bolt heads would only
       turn an outline into a blot */
    function trace(g, target) {
      g.computeBoundingBox();
      target.box.union(g.boundingBox);
      var size = g.boundingBox.getSize(new THREE.Vector3()).toArray().sort(function (a, b) { return a - b; });
      if (size[0] < 0.012 || size[1] < 0.02) return;
      var edges = new THREE.EdgesGeometry(g, 40);
      Array.prototype.push.apply(target.edges, edges.attributes.position.array);
      edges.dispose();
    }
    function select() { selected = Array.prototype.slice.call(arguments); }
    var W = bay.half, L = bay.cowl - bay.nose;

    /* one mesh for each material */
    function put(name, geometry, x, y, z, rx, ry, rz) {
      var g = geometry.index ? geometry.toNonIndexed() : geometry;
      if (g !== geometry) geometry.dispose();
      var m = new THREE.Matrix4().compose(new THREE.Vector3(x || 0, y || 0, z || 0),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)),
        new THREE.Vector3(1, 1, 1));
      g.applyMatrix4(m);
      selected.forEach(function (slot) {
        trace(g, targets[slot] || (targets[slot] = { box: new THREE.Box3(), edges: [] }));
      });
      (bins[name] = bins[name] || []).push(g);
    }
    function box(name, w, h, d, x, y, z, rx, ry, rz) {
      put(name, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
    }
    function can(name, r, h, x, y, z, rx, rz, sides, r2) {
      put(name, new THREE.CylinderGeometry(r2 === undefined ? r : r2, r, h, sides || 18), x, y, z, rx, 0, rz);
    }
    function pipe(name, r, points, closed) {
      var curve = new THREE.CatmullRomCurve3(points.map(function (p) {
        return new THREE.Vector3(p[0], p[1], p[2]);
      }), !!closed);
      put(name, new THREE.TubeGeometry(curve, points.length * 10, r, 10, !!closed));
      return curve;
    }
    /* a worm-drive clip round a hose, a little way along it */
    function clamp(curve, t, r) {
      var p = curve.getPointAt(t), dir = curve.getTangentAt(t);
      var ring = new THREE.TorusGeometry(r, 0.005, 6, 18);
      ring.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir));
      put('steel', ring, p.x, p.y, p.z);
      box('steel', 0.012, 0.012, 0.012, p.x, p.y + r + 0.004, p.z);
    }
    function hose(r, points, name) {
      var c = pipe(name || 'rubber', r, points);
      clamp(c, 0.07, r + 0.002);
      clamp(c, 0.93, r + 0.002);
    }
    function bolt(x, y, z) {
      can('steel', 0.012, 0.012, x, y + 0.006, z, 0, 0, 6);
      can('black', 0.017, 0.004, x, y, z, 0, 0, 12);
    }
    /* across -1..1, along 0 (cowl) .. 1 (nose) */
    function x(u) { return u * W; }
    function z(v) { return bay.cowl - v * L; }
    /* `down` metres under the bonnet */
    function under(v, down) { return bay.top(z(v)) - down; }
    function finish(group, prefix) {
      Object.keys(bins).forEach(function (name) {
        var positions = [], normals = [];
        bins[name].forEach(function (g) {
          Array.prototype.push.apply(positions, g.attributes.position.array);
          Array.prototype.push.apply(normals, g.attributes.normal.array);
          g.dispose();
        });
        var merged = new THREE.BufferGeometry();
        merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        var mesh = new THREE.Mesh(merged, material(name));
        mesh.name = prefix + '-' + name;
        mesh.receiveShadow = true;
        group.add(mesh);
      });
    }
    return { W: W, L: L, put: put, box: box, can: can, pipe: pipe, hose: hose, bolt: bolt,
      x: x, z: z, under: under, finish: finish, select: select,
      side: bay.side, edge: bay.edge, top: bay.top, bay: bay,
      sideAt: bay.sideAt || function (y, z) { return bay.side(z); },
      front: bay.front || function () { return bay.nose; },
      target: function (slot) { return targets[slot]; } };
  }

  function build(bay, parts, slot) {
    parts = parts || {};
    var k = kit(bay), anchors = {};
    var box = k.box, can = k.can, bolt = k.bolt;
    var x = k.x, z = k.z, under = k.under, W = k.W, L = k.L;
    var floor = Math.min(under(0, 0), under(0.5, 0), under(1, 0)) - 0.4;
    bay.floorY = floor;

    /* the pieces along each side: they overlap their neighbours but never
       reach past the opening; each stands in height steps that follow the
       skin's sideways limit, so the lower steps tuck in with the body */
    var front = k.front, sideAt = k.sideAt, pieces = [];
    var SEG = 3;          /* height steps a wall follows the body's tuck-in with */
    var END = 0.05;       /* one skin-grid cell: a flat box end keeps a cell of
                             clearance against a skin that curls away over it */
    for (var i = 0; i < WALLS; i++) {
      var z0 = Math.min(z(i / WALLS) + 0.005, bay.cowl),
        z1 = Math.max(z((i + 1) / WALLS) - 0.005, bay.nose);
      var e = Math.min(bay.edge(z0), bay.edge(z1)), wy = e - 0.05, segs = [];
      for (var g = 0; g < SEG; g++) {
        var y0 = floor + (wy - floor) * g / SEG, y1 = floor + (wy - floor) * (g + 1) / SEG;
        if (y1 - y0 < 0.02) continue;
        /* the width the skin allows at this height over the piece's length:
           low down the body tucks in below the belt line, so the lower
           steps stand in where the plan width would poke through */
        var w = Infinity;
        [y0, (y0 + y1) / 2, y1].forEach(function (y) {
          [z0, (z0 + z1) / 2, z1].forEach(function (zz) {
            w = Math.min(w, sideAt(y, zz));
          });
        });
        if (w < 0.02) continue;
        var cx = Math.min(w * 0.965, w - 0.014);
        /* the front end stops at the real skin over the segment's outer
           corners, which a rounded nose draws back by height and by side */
        var zf = bay.nose;
        [-1, 1].forEach(function (s) {
          zf = Math.max(zf, front(s * (w + 0.0125), y1) + END,
            front(s * (w + 0.0125), y0) + END,
            front(s * (w + 0.0125), (y0 + y1) / 2) + END,
            front(s * (cx + 0.025), y1 + 0.012) + END,
            front(s * (cx + 0.017), y1 + 0.018) + END);
        });
        var z1s = Math.max(z1, zf + 0.008);
        if (z0 - z1s < 0.02) continue;
        segs.push([y0, y1, w, cx, z1s]);
      }
      if (segs.length) pieces.push([z0, segs]);
    }
    /* the tub: nothing is seen through it. Its floor follows the lowest
       wall step, so its front corners stay inside the nose instead of
       squaring off at the bay's widest point */
    pieces.forEach(function (p) {
      var b = p[1][0];
      box('paint', 2 * (b[2] + 0.0125), 0.02, p[0] - b[4], 0, floor, (p[0] + b[4]) / 2);
    });
    [-1, 1].forEach(function (s) {
      pieces.forEach(function (p) {
        p[1].forEach(function (seg, gi) {
          var y0 = seg[0], y1 = seg[1], w = seg[2], cx = seg[3], z1s = seg[4];
          var long = p[0] - z1s, zc = (p[0] + z1s) / 2;
          box('paint', 0.025, y1 - y0, long, s * w, (y0 + y1) / 2, zc);
          if (gi === p[1].length - 1) {
            /* the channel and its bolt cap the top step */
            box('black', 0.05, 0.012, long, s * cx, y1, zc);
            bolt(s * cx, y1 + 0.006, zc);
          }
        });
      });
      /* strut tower with its three nuts */
      var ty = under(0.22, 0.12);
      can('paint', 0.13, ty - floor, x(s * 0.8), (ty + floor) / 2, z(0.22), 0, 0, 24, 0.095);
      can('black', 0.055, 0.025, x(s * 0.8), ty + 0.012, z(0.22));
      can('steel', 0.018, 0.03, x(s * 0.8), ty + 0.035, z(0.22), 0, 0, 6);
      [0, 2.1, 4.2].forEach(function (a) {
        bolt(x(s * 0.8) + Math.cos(a) * 0.075, ty, z(0.22) + Math.sin(a) * 0.075);
      });
    });
    var fire = under(0, 0.03) - floor, fw = bay.cowl - 0.012;
    /* the firewall follows the skin by height too: its lower corner used
       to cross the body where it tucks in at the cowl */
    for (var g = 0; g < SEG; g++) {
      var fy0 = floor + fire * g / SEG, fy1 = floor + fire * (g + 1) / SEG;
      var hw = Infinity;
      [fy0, (fy0 + fy1) / 2, fy1].forEach(function (y) { hw = Math.min(hw, sideAt(y, fw)); });
      box('felt', 2 * (hw - 0.0125), fy1 - fy0, 0.025, 0, (fy0 + fy1) / 2, fw);
    }
    var cy = under(0.03, 0.05), cw = Math.min(W, sideAt(cy, z(0.04)));
    box('black', 2 * cw, 0.03, 0.09, 0, cy, z(0.04));              /* cowl panel */
    for (var s = -14; s <= 14; s++) {
      box('paint', 0.012, 0.006, 0.06, s * cw / 16, under(0.03, 0.033), z(0.04));
    }

    /* the hardware, shaped by the detail module from these reference points */
    var D = RC.models.workshopEngineDetail;
    var rTop = under(0.93, 0.09), rH = rTop - floor - 0.04, rY = floor + 0.04 + rH / 2, rz = z(0.9);
    var eTop = under(0.46, 0.085), ex = x(-0.04), ez = z(0.45);
    var eW = Math.min(0.62, 1.05 * W), eD = Math.min(0.36, 0.44 * L);
    var eng = { ex: ex, ez: ez, eTop: eTop, eW: eW, eD: eD };
    var ky = under(0.76, 0.11), qy = under(0.58, 0.12), hy = under(0.07, 0.085);

    rz = D.radiator(k, { uprated: !!(parts && parts.radiator), W: W, floor: floor, rTop: rTop, rH: rH, rY: rY, rz: rz,
      fanX: x(0.1), fanY: rY, fanZ: z(0.79), fanR: Math.min(0.15, rH * 0.42),
      engine: eng, bay: bay, front: front, x: x, z: z, under: under }) || rz;
    /* the cooler ahead of it fits between this face and the skin */
    bay.radiatorFront = rz - 0.01;
    bay.radiatorBox = k.target('radiator').box;
    anchors.cooling = new THREE.Vector3(0, rTop, rz);

    D.engine(k, { floor: floor, ex: ex, ez: ez, eTop: eTop, eW: eW, eD: eD });
    anchors.engine = new THREE.Vector3(ex, eTop, ez);

    D.belt(k, { bx: ex + eW * 0.5 + 0.035, ex: ex, eW: eW,
      wheels: [[eTop - 0.17, ez + eD * 0.27, 0.06], [eTop - 0.06, ez - eD * 0.2, 0.045],
        [eTop - 0.2, ez - eD * 0.38, 0.07]] });

    D.battery(k, { qx: x(0.72), qy: qy, qz: z(0.58), W: W, L: L, floor: floor,
      bay: bay, sideAt: k.sideAt, x: x, z: z, under: under });
    anchors.battery = new THREE.Vector3(x(0.72), qy, z(0.58));

    D.fluids(k, { ky: ky, wy: under(0.82, 0.15), my: under(0.1, 0.11), mx: x(-0.5),
      hy: hy, floor: floor, W: W, L: L, bay: bay, sideAt: k.sideAt, rTop: rTop, rz: rz, front: front,
      x: x, z: z, under: under });
    anchors.fluids = new THREE.Vector3(x(0.72), ky, z(0.79));

    D.harness(k, { hy: hy, eTop: eTop, ex: ex, ez: ez, eW: eW, eD: eD, floor: floor,
      x: x, z: z, under: under });

    var group = new THREE.Group();
    group.name = 'engine-bay';
    k.finish(group, 'bay');
    var upgrades = RC.models.workshopUpgrades.build(bay, parts, slot);
    group.add(upgrades);
    Object.keys(upgrades.userData.anchors).forEach(function (name) {
      anchors[name] = upgrades.userData.anchors[name];
    });
    group.userData.cutaway = upgrades.userData.cutaway;
    group.userData.outline = upgrades.userData.outline;
    group.userData.anchors = anchors;
    group.userData.selection = upgrades.userData.selection;
    /* the radiator is the bay's own, uprated or not */
    anchors.radiator = anchors.cooling;
    group.userData.selection.radiator = { box: k.target('radiator').box,
      face: new THREE.Vector3(0, 1, 0) };
    return group;
  }

  return { build: build, kit: kit, material: material };
})();
