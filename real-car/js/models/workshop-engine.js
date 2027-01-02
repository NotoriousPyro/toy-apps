/* Real Car — what is under the bonnet, built only while the workshop looks
 * there. It is fitted to the opening the car's own bonnet leaves, so every
 * model gets a bay of its size.
 *
 * RC.models.workshopEngine.build(bay, parts) -> THREE.Group
 *   bay    { half, cowl, nose, top(z), edge(z), side(z) }  the opening, in the
 *          car model's metres (-Z ahead): the height of the bonnet's crown and
 *          of its side edge over it, and how far out that edge is
 *   parts  { turbo, intercooler }  what is fitted or on trial
 *   userData.anchors  name -> Vector3 in the same metres: engine, intake,
 *          cooling, battery, fluids and, when there, turbo, intercooler */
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

  function build(bay, parts) {
    parts = parts || {};
    var bins = {}, anchors = {};
    var W = bay.half, L = bay.cowl - bay.nose;

    /* one mesh for each material */
    function put(name, geometry, x, y, z, rx, ry, rz) {
      var g = geometry.index ? geometry.toNonIndexed() : geometry;
      var m = new THREE.Matrix4().compose(new THREE.Vector3(x || 0, y || 0, z || 0),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)),
        new THREE.Vector3(1, 1, 1));
      g.applyMatrix4(m);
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
    var floor = Math.min(under(0, 0), under(0.5, 0), under(1, 0)) - 0.4;

    /* the tub: nothing is seen through it */
    box('paint', 2 * W, 0.02, L, 0, floor, z(0.5));
    [-1, 1].forEach(function (s) {
      /* the walls keep inside the bonnet's edge all the way to the nose */
      for (var i = 0; i < WALLS; i++) {
        var v = (i + 0.5) / WALLS, long = L / WALLS + 0.01;
        /* the narrower and lower end of the piece decides */
        var ends = [z(i / WALLS), z((i + 1) / WALLS)];
        var wx = s * Math.min(bay.side(ends[0]), bay.side(ends[1]));
        var wy = Math.min(bay.edge(ends[0]), bay.edge(ends[1])) - 0.05, h = Math.max(0.02, wy - floor);
        box('paint', 0.025, h, long, wx, floor + h / 2, z(v));
        box('black', 0.05, 0.012, long, wx * 0.965, floor + h, z(v));   /* the channel */
        bolt(wx * 0.965, floor + h + 0.006, z(v));
      }
      /* strut tower with its three nuts */
      var ty = under(0.22, 0.12);
      can('paint', 0.13, ty - floor, x(s * 0.8), (ty + floor) / 2, z(0.22), 0, 0, 24, 0.095);
      can('black', 0.055, 0.025, x(s * 0.8), ty + 0.012, z(0.22));
      can('steel', 0.018, 0.03, x(s * 0.8), ty + 0.035, z(0.22), 0, 0, 6);
      [0, 2.1, 4.2].forEach(function (a) {
        bolt(x(s * 0.8) + Math.cos(a) * 0.075, ty, z(0.22) + Math.sin(a) * 0.075);
      });
    });
    var fire = under(0, 0.03) - floor;
    box('felt', 2 * W, fire, 0.025, 0, floor + fire / 2, bay.cowl - 0.012);
    box('black', 2 * W, 0.03, 0.09, 0, under(0.03, 0.05), z(0.04));              /* cowl panel */
    for (var s = -14; s <= 14; s++) box('paint', 0.012, 0.006, 0.06, s * W / 16, under(0.03, 0.033), z(0.04));

    /* radiator across the nose, with its tanks, fan and cap */
    var rTop = under(0.93, 0.09), rH = rTop - floor - 0.04, rY = floor + 0.04 + rH / 2, rz = z(0.9);
    box('black', 1.28 * W, rH, 0.025, 0, rY, rz - 0.012);
    for (var f = 0; f <= 34; f++) box('alloy', 0.006, rH - 0.04, 0.046, x(-0.6 + f * 1.2 / 34), rY, rz);
    box('plastic', 1.34 * W, 0.045, 0.075, 0, rTop, rz);
    [-1, 1].forEach(function (k) {
      box('plastic', 0.07, rH, 0.075, x(k * 0.68), rY, rz);
      bolt(x(k * 0.55), rTop + 0.023, rz);
    });
    can('steel', 0.032, 0.02, x(-0.45), rTop + 0.03, rz);
    put('plastic', new THREE.TorusGeometry(0.15, 0.02, 8, 28), x(0.18), rTop - 0.05, z(0.79), Math.PI / 2);
    for (var b = 0; b < 7; b++) {
      var a = b * Math.PI * 2 / 7;
      box('black', 0.12, 0.006, 0.05, x(0.18) + Math.cos(a) * 0.07, rTop - 0.06, z(0.79) + Math.sin(a) * 0.07, 0.3, -a, 0);
    }
    can('plastic', 0.045, 0.04, x(0.18), rTop - 0.05, z(0.79));
    anchors.cooling = new THREE.Vector3(0, rTop, rz);

    /* the engine, across the car: block, head, cover */
    var eTop = under(0.46, 0.085), ex = x(-0.04), ez = z(0.45);
    var eW = Math.min(0.62, 1.05 * W), eD = Math.min(0.36, 0.44 * L);
    box('cast', eW, eTop - floor - 0.15, eD, ex, (floor + eTop - 0.15) / 2, ez);
    box('alloy', eW * 0.98, 0.075, eD * 0.92, ex, eTop - 0.11, ez);
    box('plastic', eW * 0.9, 0.06, eD * 0.74, ex, eTop - 0.045, ez);
    box('plastic', eW * 0.62, 0.028, eD * 0.5, ex, eTop - 0.006, ez);
    for (var r = 0; r < 5; r++) box('alloy', eW * 0.5, 0.006, 0.012, ex, eTop + 0.01, ez + (r - 2) * eD * 0.085);
    box('red', eW * 0.13, 0.008, eD * 0.28, ex - eW * 0.37, eTop - 0.012, ez);   /* badge */
    can('black', 0.035, 0.03, ex + eW * 0.38, eTop, ez);                          /* oil filler */
    box('yellow', 0.028, 0.008, 0.009, ex + eW * 0.38, eTop + 0.018, ez);
    [-1, 1].forEach(function (k) {
      [-1, 1].forEach(function (m) { bolt(ex + k * eW * 0.41, eTop - 0.016, ez + m * eD * 0.31); });
    });
    for (var n = 0; n < 7; n++) {
      bolt(ex - eW * 0.45 + n * eW * 0.15, eTop - 0.072, ez + eD * 0.44);
    }
    anchors.engine = new THREE.Vector3(ex, eTop, ez);

    /* intake: a plenum toward the scuttle and four runners into the head */
    var pz = z(0.18), py = under(0.18, 0.1);
    can('plastic', 0.055, eW * 0.86, ex, py, pz, 0, Math.PI / 2);
    for (var i = 0; i < 4; i++) {
      var rx = ex - eW * 0.33 + i * eW * 0.22;
      pipe('alloy', 0.026, [[rx, py, pz], [rx, under(0.24, 0.065), z(0.25)], [rx, eTop - 0.08, ez + eD * 0.42]]);
      can('steel', 0.03, 0.012, rx, py, pz, 0, Math.PI / 2);
    }
    anchors.intake = new THREE.Vector3(ex, py, pz);

    /* air filter box with its lid and clips, and the duct to the plenum */
    var ax = x(-0.72), ay = under(0.6, 0.15), az = z(0.6);
    box('black', 0.36 * W, 0.13, 0.3 * L, ax, ay - 0.04, az);
    box('plastic', 0.38 * W, 0.045, 0.32 * L, ax, ay + 0.045, az);
    for (var g = -2; g <= 2; g++) box('black', 0.3 * W, 0.008, 0.014, ax, ay + 0.07, az + g * 0.045 * L);
    [-1, 1].forEach(function (k) { box('steel', 0.012, 0.06, 0.028, ax + k * 0.19 * W, ay + 0.02, az); });
    hose(0.042, [[ax, ay + 0.02, az + 0.16 * L], [x(-0.72), under(0.3, 0.12), z(0.28)],
      [ex - eW * 0.52, py, pz]]);
    can('alloy', 0.05, 0.07, ex - eW * 0.49, py, pz, 0, Math.PI / 2);

    /* coolant hoses, top and bottom */
    hose(0.028, [[x(0.35), rTop - 0.03, rz + 0.03], [x(0.3), under(0.72, 0.07), z(0.72)],
      [ex + eW * 0.25, eTop - 0.1, ez - eD * 0.52]]);
    hose(0.028, [[x(-0.35), floor + 0.1, rz + 0.04], [x(-0.38), floor + 0.14, z(0.7)],
      [ex - eW * 0.35, floor + 0.17, ez - eD * 0.52]]);

    /* accessory belt on the end of the engine, over its pulleys */
    var bx = ex + eW * 0.5 + 0.035;
    var wheels = [[eTop - 0.17, ez + eD * 0.27, 0.06], [eTop - 0.06, ez - eD * 0.2, 0.045],
      [eTop - 0.2, ez - eD * 0.38, 0.07]];
    wheels.forEach(function (p) {
      can('steel', p[2], 0.032, bx, p[0], p[1], 0, Math.PI / 2, 28);
      can('black', p[2] * 0.62, 0.04, bx, p[0], p[1], 0, Math.PI / 2, 24);
      can('steel', 0.012, 0.05, bx, p[0], p[1], 0, Math.PI / 2, 6);
    });
    pipe('rubber', 0.011, [
      [bx + 0.012, wheels[0][0] + 0.07, wheels[0][1]], [bx + 0.012, wheels[1][0] + 0.056, wheels[1][1]],
      [bx + 0.012, wheels[2][0] + 0.04, wheels[2][1] - 0.075], [bx + 0.012, wheels[2][0] - 0.08, wheels[2][1]],
      [bx + 0.012, wheels[0][0] - 0.07, wheels[0][1] + 0.01], [bx + 0.012, wheels[0][0], wheels[0][1] + 0.07]
    ], true);
    can('alloy', 0.065, 0.11, bx - 0.085, wheels[1][0] - 0.02, wheels[1][1], 0, Math.PI / 2);   /* alternator */
    for (var c = 0; c < 6; c++) {
      can('black', 0.067, 0.006, bx - 0.125 + c * 0.015, wheels[1][0] - 0.02, wheels[1][1], 0, Math.PI / 2);
    }

    /* battery, strapped down, with both leads */
    var qx = x(0.72), qy = under(0.58, 0.12), qz = z(0.58);
    box('black', 0.34 * W, 0.18, 0.28 * L, qx, qy - 0.09, qz);
    box('plastic', 0.35 * W, 0.025, 0.29 * L, qx, qy + 0.01, qz);
    box('steel', 0.37 * W, 0.012, 0.03, qx, qy + 0.027, qz);
    [[-1, 'red'], [1, 'black']].forEach(function (t) {
      var tz = qz + t[0] * 0.08 * L;
      can('brass', 0.017, 0.035, qx - 0.09 * W, qy + 0.035, tz);
      box(t[1], 0.055, 0.028, 0.045, qx - 0.09 * W, qy + 0.055, tz);
    });
    pipe('red', 0.012, [[qx - 0.09 * W, qy + 0.055, qz - 0.08 * L], [x(0.5), qy + 0.04, z(0.5)],
      [x(0.53), under(0.36, 0.1), z(0.36)], [x(0.66), under(0.36, 0.1), z(0.36)]]);
    box('plastic', 0.22 * W, 0.07, 0.15 * L, x(0.74), under(0.38, 0.14), z(0.38));   /* fuses */
    box('black', 0.2 * W, 0.012, 0.13 * L, x(0.74), under(0.38, 0.1), z(0.38));
    pipe('black', 0.012, [[qx - 0.09 * W, qy + 0.055, qz + 0.08 * L], [x(0.86), qy - 0.03, z(0.72)],
      [x(0.94), floor + 0.1, z(0.74)]]);
    anchors.battery = new THREE.Vector3(qx, qy, qz);

    /* coolant, washer and brake fluid */
    var ky = under(0.76, 0.11);
    can('bottle', 0.07, 0.09, x(0.72), ky - 0.025, z(0.77));
    can('coolant', 0.072, 0.05, x(0.72), ky - 0.055, z(0.77));
    can('black', 0.032, 0.025, x(0.72), ky + 0.033, z(0.77), 0, 0, 12);
    hose(0.009, [[x(0.72), ky + 0.02, z(0.77) + 0.065], [x(0.5), under(0.85, 0.08), z(0.85)],
      [x(0.3), rTop + 0.01, rz]]);
    var wy = under(0.82, 0.15);
    can('bottle', 0.035, 0.2, x(-0.84), wy - 0.09, z(0.83));
    can('blue', 0.04, 0.028, x(-0.84), wy + 0.02, z(0.83));
    var my = under(0.1, 0.11), mx = x(-0.5);
    can('black', 0.09, 0.05, mx, my - 0.04, z(0.08), Math.PI / 2);                  /* servo */
    can('alloy', 0.026, 0.14, mx, my - 0.04, z(0.15), Math.PI / 2);
    box('bottle', 0.09, 0.045, 0.07, mx, my, z(0.14));
    can('yellow', 0.028, 0.022, mx, my + 0.033, z(0.14), 0, 0, 12);
    [0, 1].forEach(function (k) {
      pipe('steel', 0.005, [[mx + 0.03, my - 0.04, z(0.16 + k * 0.04)], [x(-0.62), my - 0.07, z(0.1 + k * 0.03)],
        [x(-0.96), floor + 0.12, z(0.12 + k * 0.03)]]);
    });
    anchors.fluids = new THREE.Vector3(x(0.72), ky, z(0.77));

    /* the harness along the scuttle, clipped, with its branches */
    var hy = under(0.07, 0.085);
    pipe('black', 0.018, [[x(-0.95), hy - 0.08, z(0.12)], [x(-0.6), hy, z(0.04)], [x(0), hy, z(0.06)],
      [x(0.6), hy, z(0.04)], [x(0.93), hy - 0.07, z(0.14)]]);
    [-0.6, -0.2, 0.2, 0.6].forEach(function (u) { box('steel', 0.012, 0.045, 0.045, x(u), hy, z(0.052)); });
    [-0.22, 0.0, 0.18].forEach(function (u) {
      pipe('black', 0.008, [[x(u), hy, z(0.06)], [x(u) + 0.03, under(0.28, 0.05), z(0.28)],
        [x(u) + 0.02, eTop - 0.02, ez + eD * 0.34]]);
      box('plastic', 0.03, 0.022, 0.04, x(u) + 0.02, eTop - 0.018, ez + eD * 0.34);
    });
    hose(0.013, [[ex + eW * 0.2, eTop - 0.03, ez], [x(0.34), under(0.25, 0.09), z(0.22)],
      [x(0.46), floor + 0.2, z(0.03)]]);

    if (parts.turbo) {
      var tx = x(0.45), ty = under(0.27, 0.11), tz = z(0.27);
      put('heat', new THREE.TorusGeometry(0.062, 0.038, 12, 28), tx, ty, tz, Math.PI / 2);
      can('alloy', 0.042, 0.075, tx, ty + 0.005, tz);
      can('black', 0.026, 0.012, tx, ty + 0.044, tz);
      can('steel', 0.01, 0.016, tx, ty + 0.05, tz, 0, 0, 6);
      for (var h = 0; h < 6; h++) bolt(tx + Math.cos(h * 1.047) * 0.062, ty + 0.038, tz + Math.sin(h * 1.047) * 0.062);
      hose(0.032, [[tx, ty, tz + 0.09], [x(0.47), under(0.45, 0.1), z(0.48)], [x(0.42), under(0.7, 0.14), z(0.72)],
        [x(0.4), under(0.84, 0.16), z(0.84)]], parts.intercooler ? 'alloy' : 'blue');
      anchors.turbo = new THREE.Vector3(tx, ty, tz);
    }
    if (parts.intercooler) {
      var iy = under(0.96, 0.11), iz = z(0.955);
      box('black', 1.0 * W, 0.15, 0.03, 0, iy - 0.08, iz);
      for (var q = 0; q <= 26; q++) box('alloy', 0.007, 0.15, 0.045, x(-0.48 + q * 0.96 / 26), iy - 0.08, iz);
      [-1, 1].forEach(function (k) { can('alloy', 0.045, 0.16, x(k * 0.54), iy - 0.08, iz); });
      hose(0.032, [[x(-0.54), iy - 0.01, iz], [x(-0.5), under(0.75, 0.09), z(0.72)],
        [ex - eW * 0.55, under(0.35, 0.07), z(0.33)], [ex - eW * 0.44, py + 0.03, pz]], 'blue');
      anchors.intercooler = new THREE.Vector3(0, iy, iz);
    }

    var group = new THREE.Group();
    group.name = 'engine-bay';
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
      mesh.name = 'bay-' + name;
      mesh.receiveShadow = true;
      group.add(mesh);
    });
    group.userData.anchors = anchors;
    return group;
  }

  return { build: build, material: material };
})();
