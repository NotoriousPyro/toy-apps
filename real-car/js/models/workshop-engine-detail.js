/* Real Car — js/models/workshop-engine-detail.js: the shaped hardware of the
 * open engine bay. The bay shell and its reference points live in
 * workshop-engine.js; everything bolted into it is built here from shaped
 * pieces — castings with rounded edges, cover edges, recesses, gaskets and
 * feet instead of flat slabs, grooved pulleys with the belt seated in the
 * groove, a fan shroud round the radiator fan, and necks where every hose
 * and wire lands. All of it emits into the same kit bins, so the bay still
 * welds to one mesh per material and shares the bay's materials.
 *
 * RC.models.workshopEngineDetail = { radiator, engine, belt, battery, fluids,
 *   harness, and for the tests: groovedPulley, radiatorCore }
 *
 * Positions are the car model's metres, -Z ahead, like the kit's. Each
 * assembly takes the kit and a ref of the reference points workshop-engine.js
 * computed, so the stock coordinates stay in one place. Classic script,
 * self-registers on window.RC. No THREE at load time.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.workshopEngineDetail = (function () {
  'use strict';

  /* A box with rounded vertical edges, within its w x h x d envelope. */
  function roundBox(k, mat, w, h, d, x, y, z, r) {
    r = Math.min(r === undefined ? 0.02 : r, w / 2 - 0.001, d / 2 - 0.001);
    k.box(mat, w - 2 * r, h, d, x, y, z);
    k.box(mat, w, h, d - 2 * r, x, y, z);
    [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(function (c) {
      k.can(mat, r, h, x + c[0] * (w / 2 - r), y, z + c[1] * (d / 2 - r), 0, 0, 12);
    });
  }

  /* A cover edge: raised bars round a top face at height y. `skip` names the
   * edges to leave open ('front' is -z, 'rear' +z, 'left' -x, 'right' +x). */
  function lipFrame(k, mat, w, d, x, y, z, t, h, skip) {
    t = t || 0.014; h = h || 0.012; skip = skip || {};
    if (!skip.rear) k.box(mat, w, h, t, x, y + h / 2, z + d / 2 - t / 2);
    if (!skip.front) k.box(mat, w, h, t, x, y + h / 2, z - d / 2 + t / 2);
    if (!skip.left) k.box(mat, t, h, d - 2 * t, x - w / 2 + t / 2, y + h / 2, z);
    if (!skip.right) k.box(mat, t, h, d - 2 * t, x + w / 2 - t / 2, y + h / 2, z);
  }

  /* A recessed panel on a vertical face: a proud frame round a dark inset.
   * axis 'x' or 'z' is the face normal, sign its outward direction. */
  function recessPanel(k, o) {
    var w = o.w, h = o.h, s = o.sign || 1, mat = o.mat || 'cast';
    if (o.axis === 'z') {
      k.box('black', w - 0.028, h - 0.028, 0.006, o.x, o.y, o.z - s * 0.004);
      k.box(mat, w, 0.014, 0.008, o.x, o.y + h / 2 - 0.007, o.z + s * 0.004);
      k.box(mat, w, 0.014, 0.008, o.x, o.y - h / 2 + 0.007, o.z + s * 0.004);
      k.box(mat, 0.014, h - 0.028, 0.008, o.x - w / 2 + 0.007, o.y, o.z + s * 0.004);
      k.box(mat, 0.014, h - 0.028, 0.008, o.x + w / 2 - 0.007, o.y, o.z + s * 0.004);
    } else {
      k.box('black', 0.006, h - 0.028, w - 0.028, o.x - s * 0.004, o.y, o.z);
      k.box(mat, 0.008, 0.014, w, o.x + s * 0.004, o.y + h / 2 - 0.007, o.z);
      k.box(mat, 0.008, 0.014, w, o.x + s * 0.004, o.y - h / 2 + 0.007, o.z);
      k.box(mat, 0.008, h - 0.028, 0.014, o.x + s * 0.004, o.y, o.z - w / 2 + 0.007);
      k.box(mat, 0.008, h - 0.028, 0.014, o.x + s * 0.004, o.y, o.z + w / 2 - 0.007);
    }
  }

  /* A thin gasket frame between two castings, in the x-z plane at y. */
  function gasket(k, w, d, x, y, z, t, mat) {
    t = t || 0.006; mat = mat || 'black';
    k.box(mat, w, t, t * 1.6, x, y, z - d / 2 + t);
    k.box(mat, w, t, t * 1.6, x, y, z + d / 2 - t);
    k.box(mat, t * 1.6, t, d - 2 * t, x - w / 2 + t, y, z);
    k.box(mat, t * 1.6, t, d - 2 * t, x + w / 2 - t, y, z);
  }

  /* Restrained contact shading: a thin near-black pad where a part meets the
   * bay, so mounted hardware sits instead of floating. y is the pad centre. */
  function contactPad(k, x, y, z, w, d) {
    k.box('felt', w, 0.004, d, x, y, z);
  }

  /* A grooved pulley on a shaft along x: rim, dark groove band, two flanges
   * and a hub bolt. A belt of radius 0.011 running in the plane x seats on
   * the rim between the flanges. */
  function groovedPulley(k, x, y, z, r, wide) {
    wide = wide || 0.026;
    k.can('steel', r, wide, x, y, z, 0, Math.PI / 2, 24);
    k.can('black', r - 0.002, wide * 0.45, x, y, z, 0, Math.PI / 2, 24);
    [-1, 1].forEach(function (s) {
      k.can('steel', r + 0.005, 0.005, x + s * (wide / 2 + 0.0025), y, z, 0, Math.PI / 2, 24);
    });
    k.can('steel', 0.013, wide + 0.016, x, y, z, 0, Math.PI / 2, 6);
    k.can('black', 0.018, 0.005, x + wide / 2 + 0.01, y, z, 0, Math.PI / 2, 6);
  }

  /* A hose neck: the stub a hose lands on, with its clamp ring. dir is the
   * axis the stub points along ('x', 'y' or 'z'). */
  function hoseNeck(k, mat, x, y, z, r, len, dir) {
    var rx = dir === 'z' ? Math.PI / 2 : 0, rz = dir === 'x' ? Math.PI / 2 : 0;
    k.can(mat || 'alloy', r, len || 0.04, x, y, z, rx, rz, 14);
    k.can('steel', r + 0.004, 0.008, x, y, z, rx, rz, 14);
  }

  /* The fan shroud: a ring in the x-y plane at z round the fan, with four
   * arms reaching forward to the radiator face at backZ (backZ < z). */
  function shroud(k, x, y, z, r, backZ, mat) {
    mat = mat || 'plastic';
    var seg = 16;
    for (var i = 0; i < seg; i++) {
      var am = (i + 0.5) / seg * Math.PI * 2;
      var len = 2 * r * Math.sin(Math.PI / seg) + 0.004;
      k.box(mat, 0.022, len, 0.05, x + Math.cos(am) * r, y + Math.sin(am) * r, z, 0, 0, am);
    }
    var arm = Math.max(0.02, z - 0.025 - backZ);
    [Math.PI / 4, 3 * Math.PI / 4, 5 * Math.PI / 4, 7 * Math.PI / 4].forEach(function (a) {
      k.box('steel', 0.018, 0.018, arm, x + Math.cos(a) * r, y + Math.sin(a) * r, z - 0.025 - arm / 2);
    });
  }

  /* The radiator core: horizontal fin rows and vertical tubes, all reaching
   * back from the face plane z towards the engine (+z), never forward of it. */
  function radiatorCore(k, x, y, z, w, h, deep) {
    var fins = Math.max(6, Math.round(h / 0.028));
    for (var i = 0; i <= fins; i++) {
      k.box('alloy', w, 0.004, deep * 0.9, x, y - h / 2 + i * h / fins, z + deep * 0.45);
    }
    var tubes = Math.max(8, Math.round(w / 0.05));
    for (var j = 0; j <= tubes; j++) {
      k.box('brass', 0.008, h, deep * 0.86, x - w / 2 + j * w / tubes, y, z + deep * 0.43);
    }
  }

  /* The radiator across the nose: cored depth, rounded tanks, cap, straps,
   * legs to the floor, the fan in its shroud, and both coolant hoses landed
   * on necks and routed round the fan. r carries W, floor, rTop, rH, rY, rz,
   * fanX, fanY, fanZ, fanR, engine {ex, ez, eTop, eW, eD}, bay, front, x, z,
   * under. Returns the rz it built at: the whole radiator stands back to
   * where its front corners clear the real skin. */
  function radiator(k, r) {
    var W = r.W, floor = r.floor, rTop = r.rTop, rH = r.rH, rY = r.rY, rz = r.rz;
    var x = r.x, z = r.z, under = r.under, eng = r.engine;
    /* the paint's half width over the radiator's whole depth: core and tanks
       keep their height, depth and tank round, but never reach past it */
    var paint = Infinity;
    for (var d = -0.04; d <= 0.06 + 1e-9; d += 0.02) paint = Math.min(paint, r.bay.side(rz + d));
    paint += 0.015;
    var coreW = Math.min(1.28 * W, 2 * (paint - 0.06));
    var tw = Math.min(1.34 * W - 0.075, 2 * (paint - 0.0375 - 0.01));
    var sx = Math.min(0.68 * W, paint - 0.035 - 0.01);
    /* stand back to where every front corner clears the skin round it */
    var front = r.front || function () { return r.bay.nose; }, set = 0;
    function corner(cx, cy, reach) {
      set = Math.max(set, front(cx, cy) + reach - rz);
    }
    [-1, 1].forEach(function (s) {
      corner(s * coreW / 2, rY + rH / 2, 0.01);
      corner(s * coreW / 2, rY - rH / 2, 0.01);
      [rTop, floor + 0.0375].forEach(function (ty) {
        corner(s * (tw / 2 + 0.0375), ty + 0.0225, 0.0375);
        corner(s * (tw / 2 + 0.0375), ty - 0.0225, 0.0375);
      });
      corner(s * (sx + 0.035), rY + rH / 2, 0.0375);
      corner(s * (sx + 0.035), rY - rH / 2, 0.0375);
      corner(s * (sx + 0.025), floor + 0.04, 0.03);
      corner(s * (0.55 * W + 0.01), rTop + 0.025, 0.0425);
    });
    corner(x(-0.45) + 0.032, rTop + 0.04, 0.01);
    corner(x(-0.45) - 0.032, rTop + 0.04, 0.01);
    /* never back into the fan: the shroud's arms need their reach */
    rz += Math.max(0, Math.min(set, r.fanZ - 0.07 - rz));
    /* the front face stays behind where a charge cooler's brackets reach */
    k.select('radiator');
    k.box('black', coreW, rH, 0.01, 0, rY, rz - 0.005);
    /* a high capacity one: a deeper core between alloy tanks */
    var tank = r.uprated ? 'alloy' : 'plastic';
    radiatorCore(k, 0, rY, rz, coreW, rH - 0.04, r.uprated ? 0.065 : 0.05);
    /* top and bottom tanks, rounded at their ends */
    [rTop, floor + 0.0375].forEach(function (ty) {
      k.box(tank, tw, 0.045, 0.075, 0, ty, rz);
      [-1, 1].forEach(function (s) {
        k.can(tank, 0.0375, 0.045, s * tw / 2, ty, rz, 0, 0, 12);
      });
    });
    /* filler neck and cap */
    k.can('plastic', 0.026, 0.02, x(-0.45), rTop + 0.025, rz, 0, 0, 12);
    k.can('steel', 0.032, 0.02, x(-0.45), rTop + 0.03, rz, 0, 0, 12);
    /* side tanks with ribs, straps over the top tank, legs to the floor */
    [-1, 1].forEach(function (s) {
      k.box(tank, 0.07, rH, 0.075, s * sx, rY, rz);
      for (var i = -1; i <= 1; i++) {
        k.box(tank, 0.07, 0.012, 0.075, s * sx, rY + i * rH * 0.3, rz);
      }
      k.box('steel', 0.05, 0.04, 0.06, s * sx, floor + 0.02, rz);
      contactPad(k, s * sx, floor + 0.002, rz, 0.05, 0.06);
      k.box('steel', 0.02, 0.05, 0.085, x(s * 0.55), rTop, rz);
      k.bolt(x(s * 0.55), rTop + 0.023, rz);
    });
    k.select();
    /* hose necks on the tank faces: top hose, bottom hose, steam hose */
    hoseNeck(k, 'plastic', x(0.35), rTop - 0.005, rz + 0.0525, 0.026, 0.03, 'z');
    hoseNeck(k, 'plastic', x(-0.35), floor + 0.0375, rz + 0.0525, 0.024, 0.03, 'z');
    hoseNeck(k, 'plastic', x(0.15), rTop, rz + 0.05, 0.012, 0.025, 'z');
    /* the fan, facing the core, in its shroud */
    var fr = r.fanR, fx = r.fanX, fy = r.fanY, fz = r.fanZ;
    shroud(k, fx, fy, fz, fr + 0.015, rz + 0.045, 'plastic');
    k.can('plastic', 0.045, 0.04, fx, fy, fz, Math.PI / 2, 0, 16);
    for (var b = 0; b < 7; b++) {
      var a = b * Math.PI * 2 / 7;
      k.box('black', fr * 0.9, 0.032, 0.008,
        fx + Math.cos(a) * fr * 0.5, fy + Math.sin(a) * fr * 0.5, fz, 0, 0, a + 0.4);
    }
    [0, 2.1, 4.2].forEach(function (a) {
      k.box('plastic', fr + 0.015, 0.012, 0.008,
        fx + Math.cos(a) * (fr + 0.015) / 2, fy + Math.sin(a) * (fr + 0.015) / 2, fz + 0.026, 0, 0, a);
    });
    k.can('steel', 0.03, 0.05, fx, fy, fz + 0.045, Math.PI / 2, 0, 12);
    /* coolant hoses, from the necks to the engine's thermostat and pump */
    k.hose(0.028, [[x(0.35), rTop - 0.005, rz + 0.0675],
      [x(0.34), under(0.7, 0.06), z(0.7)],
      [eng.ex + eng.eW * 0.25, eng.eTop - 0.1, eng.ez - eng.eD * 0.5 - 0.07]]);
    k.hose(0.026, [[x(-0.35), floor + 0.0375, rz + 0.0675],
      [x(-0.38), floor + 0.14, z(0.7)],
      [eng.ex - eng.eW * 0.35, floor + 0.17, eng.ez - eng.eD * 0.5 - 0.055]]);
    return rz;
  }

  /* The engine across the car: sump, block with core plugs and a recessed
   * end panel, head gasket, head with its cover edge and bolts, the cam cover
   * with its raised edge, top plate, ribs, badge and filler, two mounts, and
   * the thermostat and pump necks the coolant hoses land on. r carries floor,
   * ex, ez, eTop, eW, eD. Every envelope matches the stock slab stack. */
  function engine(k, r) {
    var ex = r.ex, ez = r.ez, eTop = r.eTop, eW = r.eW, eD = r.eD, floor = r.floor;
    var blockTop = eTop - 0.15;
    /* sump and block */
    k.box('cast', eW * 0.72, 0.07, eD * 0.72, ex, floor + 0.035, ez);
    contactPad(k, ex, floor + 0.002, ez, eW * 0.74, eD * 0.74);
    k.can('steel', 0.013, 0.012, ex, floor + 0.03, ez - eD * 0.36 - 0.004, Math.PI / 2, 0, 6);
    var blockH = blockTop - floor - 0.07;
    roundBox(k, 'cast', eW, blockH, eD, ex, floor + 0.07 + blockH / 2, ez, 0.03);
    [-1, 1].forEach(function (s) {
      for (var i = -1; i <= 1; i++) {
        k.can('steel', 0.017, 0.01, ex + i * eW * 0.26, floor + 0.07 + blockH * 0.45,
          ez + s * eD / 2, Math.PI / 2, 0, 12);
      }
    });
    recessPanel(k, { w: eD * 0.55, h: blockH * 0.45, x: ex - eW / 2, y: floor + 0.07 + blockH * 0.5,
      z: ez, axis: 'x', sign: -1, mat: 'cast' });
    /* head gasket, head, its cover edge (open at the runner side) and bolts */
    gasket(k, eW * 0.96, eD * 0.9, ex, blockTop + 0.001, ez, 0.005, 'black');
    roundBox(k, 'alloy', eW * 0.98, 0.075, eD * 0.92, ex, eTop - 0.11, ez, 0.02);
    lipFrame(k, 'alloy', eW * 0.98, eD * 0.92, ex, eTop - 0.0725, ez, 0.012, 0.01, { rear: true });
    for (var n = 0; n < 7; n++) {
      k.bolt(ex - eW * 0.45 + n * eW * 0.15, eTop - 0.072, ez + eD * 0.44);
    }
    /* the cam cover: lower casting, raised edge plate, top plate and ribs */
    roundBox(k, 'plastic', eW * 0.9, 0.06, eD * 0.74, ex, eTop - 0.045, ez, 0.025);
    roundBox(k, 'plastic', eW * 0.86, 0.012, eD * 0.64, ex, eTop - 0.009, ez - eD * 0.02, 0.02);
    roundBox(k, 'plastic', eW * 0.62, 0.028, eD * 0.5, ex, eTop - 0.006, ez, 0.015);
    for (var i = 0; i < 5; i++) {
      k.box('alloy', eW * 0.5, 0.006, 0.012, ex, eTop + 0.01, ez + (i - 2) * eD * 0.085);
    }
    k.box('red', eW * 0.1, 0.008, eD * 0.28, ex - eW * 0.38, eTop + 0.001, ez);
    k.can('black', 0.035, 0.03, ex + eW * 0.38, eTop, ez);
    k.can('plastic', 0.042, 0.01, ex + eW * 0.38, eTop - 0.001, ez, 0, 0, 12);
    k.box('yellow', 0.028, 0.008, 0.009, ex + eW * 0.38, eTop + 0.018, ez);
    [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(function (c) {
      k.bolt(ex + c[0] * eW * 0.4, eTop - 0.003, ez + c[1] * eD * 0.25);
    });
    /* mounts: a post, arm and rubber puck at the front and back of the block */
    [[-1, -1], [1, 1]].forEach(function (c) {
      var px = ex + c[0] * eW * 0.3, pz = ez + c[1] * (eD * 0.5 + 0.03);
      k.box('steel', 0.035, 0.09, 0.035, px, floor + 0.045, pz);
      contactPad(k, px, floor + 0.002, pz, 0.05, 0.05);
      k.box('steel', 0.03, 0.025, 0.05, px, floor + 0.09, pz - c[1] * 0.025);
      k.can('rubber', 0.02, 0.03, px, floor + 0.09, pz - c[1] * 0.045, Math.PI / 2, 0, 10);
    });
    /* thermostat housing and water pump neck on the block's front face */
    k.box('alloy', 0.07, 0.05, 0.06, ex + eW * 0.25, eTop - 0.1, ez - eD * 0.5 - 0.01);
    hoseNeck(k, 'alloy', ex + eW * 0.25, eTop - 0.1, ez - eD * 0.5 - 0.055, 0.024, 0.03, 'z');
    k.box('alloy', 0.06, 0.05, 0.05, ex - eW * 0.35, floor + 0.17, ez - eD * 0.5 - 0.005);
    hoseNeck(k, 'alloy', ex - eW * 0.35, floor + 0.17, ez - eD * 0.5 - 0.045, 0.022, 0.03, 'z');
  }

  /* The accessory belt on the end of the engine: each wheel on a boss from
   * the block face, grooved pulleys, the belt seated in the grooves, and the
   * alternator outboard on the rear wheel's shaft. r carries bx, wheels
   * ([y, z, r] each), ex, eW. */
  function belt(k, r) {
    var bx = r.bx, wheels = r.wheels, faceX = r.ex + r.eW / 2;
    wheels.forEach(function (p) {
      var len = Math.max(0.01, bx - 0.013 - faceX);
      k.can('cast', 0.024, len, faceX + len / 2, p[0], p[1], 0, Math.PI / 2, 12);
      groovedPulley(k, bx, p[0], p[1], p[2], 0.026);
    });
    k.pipe('rubber', 0.011, [
      [bx, wheels[0][0] + wheels[0][2] + 0.008, wheels[0][1]],
      [bx, wheels[1][0] + wheels[1][2] + 0.008, wheels[1][1]],
      [bx, wheels[2][0] + 0.038, wheels[2][1] - wheels[2][2] - 0.002],
      [bx, wheels[2][0] - wheels[2][2] - 0.008, wheels[2][1]],
      [bx, wheels[0][0] - wheels[0][2] - 0.008, wheels[0][1] + 0.01],
      [bx, wheels[0][0], wheels[0][1] + wheels[0][2] + 0.008]
    ], true);
    /* the alternator on the rear wheel's shaft, outboard of the belt */
    var a = wheels[0];
    k.can('steel', 0.012, 0.04, bx + 0.03, a[0], a[1], 0, Math.PI / 2, 6);
    k.can('alloy', 0.065, 0.09, bx + 0.095, a[0], a[1], 0, Math.PI / 2, 20);
    for (var c = 0; c < 6; c++) {
      k.can('black', 0.067, 0.006, bx + 0.055 + c * 0.014, a[0], a[1], 0, Math.PI / 2, 20);
    }
    k.can('black', 0.05, 0.015, bx + 0.145, a[0], a[1], 0, Math.PI / 2, 16);
  }

  /* The battery on its tray and legs, strapped down, with both leads, the
   * fuse box on its bracket to the wall, and a ground lug. r carries qx, qy,
   * qz, W, L, floor, bay, x, z, under. */
  function battery(k, r) {
    var qx = r.qx, qy = r.qy, qz = r.qz, W = r.W, L = r.L, floor = r.floor;
    var x = r.x, z = r.z, under = r.under, bay = r.bay;
    var sideAt = r.sideAt;
    var cw = 0.34 * W, cd = 0.28 * L;
    k.box('steel', cw + 0.02, 0.02, cd + 0.02, qx, qy - 0.19, qz);
    [-1, 1].forEach(function (s) {
      var lh = Math.max(0.02, qy - 0.2 - floor);
      k.box('steel', 0.03, lh, 0.03, qx + s * cw * 0.35, floor + lh / 2, qz);
      contactPad(k, qx + s * cw * 0.35, floor + 0.002, qz, 0.05, 0.05);
    });
    roundBox(k, 'black', cw, 0.18, cd, qx, qy - 0.09, qz, 0.02);
    roundBox(k, 'plastic', 0.35 * W, 0.025, 0.29 * L, qx, qy + 0.01, qz, 0.015);
    k.box('steel', 0.37 * W, 0.012, 0.03, qx, qy + 0.027, qz);
    [-1, 1].forEach(function (s) {
      k.box('steel', 0.012, 0.05, 0.03, qx + s * 0.172 * W, qy - 0.01, qz);
    });
    [[-1, 'red'], [1, 'black']].forEach(function (t) {
      var tz = qz + t[0] * 0.08 * L;
      k.can('brass', 0.017, 0.035, qx - 0.09 * W, qy + 0.035, tz);
      k.box(t[1], 0.055, 0.028, 0.045, qx - 0.09 * W, qy + 0.055, tz);
    });
    k.pipe('red', 0.012, [[qx - 0.09 * W, qy + 0.055, qz - 0.08 * L], [x(0.5), qy + 0.04, z(0.5)],
      [x(0.53), under(0.36, 0.1), z(0.36)], [x(0.66), under(0.36, 0.1), z(0.36)]]);
    /* fuse box, on a bracket to the wall */
    var fy = under(0.38, 0.14);
    k.box('plastic', 0.22 * W, 0.07, 0.15 * L, x(0.74), fy, z(0.38));
    k.box('black', 0.2 * W, 0.012, 0.13 * L, x(0.74), under(0.38, 0.1), z(0.38));
    var edge = x(0.74) + 0.11 * W, wall = sideAt(fy, z(0.38)) - 0.0125;
    var gap = Math.max(0.015, wall - edge);
    k.box('steel', gap, 0.025, 0.06, edge + gap / 2, fy, z(0.38));
    /* the ground lead to its lug on the wall */
    var lw = sideAt(floor + 0.1, z(0.74)) - 0.0125;
    k.pipe('black', 0.012, [[qx - 0.09 * W, qy + 0.055, qz + 0.08 * L], [x(0.86), qy - 0.03, z(0.72)],
      [lw - 0.006, floor + 0.1, z(0.74)]]);
    k.box('steel', 0.012, 0.04, 0.03, lw - 0.006, floor + 0.1, z(0.74));
    k.can('steel', 0.011, 0.014, lw - 0.007, floor + 0.1, z(0.74), 0, Math.PI / 2, 6);
    k.can('black', 0.016, 0.004, lw - 0.001, floor + 0.1, z(0.74), 0, Math.PI / 2, 12);
  }

  /* Coolant, washer and brake fluid: the bottle on its cradle with the level
   * sensor wire and steam hose, the washer bottle on a foot with its pump and
   * hose, and the servo against the firewall with its lines and valve block.
   * r carries ky, wy, my, mx, hy, floor, W, L, bay, rTop, rz, x, z, under. */
  function fluids(k, r) {
    var x = r.x, z = r.z, under = r.under, floor = r.floor, bay = r.bay;
    var sideAt = r.sideAt;
    var ky = r.ky, wy = r.wy, my = r.my, mx = r.mx, hy = r.hy;
    /* coolant bottle on its cradle, with the level sensor and steam hose */
    var bx = x(0.72), bz = z(0.79);
    k.can('bottle', 0.06, 0.09, bx, ky - 0.025, bz);
    k.can('coolant', 0.062, 0.05, bx, ky - 0.055, bz);
    k.can('black', 0.032, 0.025, bx, ky + 0.033, bz, 0, 0, 12);
    k.box('steel', 0.14, 0.015, 0.05, bx, ky - 0.072, bz);
    var edge = bx + 0.06, wall = sideAt(ky - 0.072, bz) - 0.0125;
    var gap = Math.max(0.015, wall - edge);
    k.box('steel', gap, 0.02, 0.04, edge + gap / 2, ky - 0.072, bz);
    k.can('black', 0.012, 0.02, bx + 0.045, ky - 0.04, bz + 0.045);
    k.pipe('black', 0.004, [[bx + 0.045, ky - 0.04, bz + 0.055],
      [x(0.5), ky - 0.03, z(0.7)], [x(0.42), under(0.5, 0.1), z(0.5)],
      [x(0.5), hy - 0.01, z(0.2)], [x(0.6), hy, z(0.052)]]);
    k.hose(0.009, [[bx, ky + 0.02, bz + 0.06], [x(0.5), under(0.85, 0.08), z(0.85)],
      [x(0.15), r.rTop, r.rz + 0.0625]]);
    /* washer bottle on a foot, with its pump and hose to the loom; it stands
       back to where its cap clears the skin over it */
    var front = r.front || function () { return bay.nose; };
    var wx = x(-0.84), wz = z(0.83), wzFoot = wz;
    [[wx + 0.04, wy + 0.034], [wx - 0.04, wy + 0.034], [wx + 0.035, wy - 0.19],
      [wx - 0.035, wy - 0.19], [wx + 0.035, wy + 0.01], [wx - 0.035, wy + 0.01]]
      .forEach(function (c) { wzFoot = Math.max(wzFoot, front(c[0], c[1]) + 0.04); });
    wz = Math.max(wz, wzFoot);
    k.can('bottle', 0.035, 0.2, wx, wy - 0.09, wz);
    k.can('blue', 0.04, 0.028, wx, wy + 0.02, wz);
    var fh = Math.max(0.02, wy - 0.19 - floor);
    k.can('plastic', 0.028, fh, wx, floor + fh / 2, wz);
    contactPad(k, wx, floor + 0.002, wz, 0.08, 0.08);
    k.can('black', 0.016, 0.03, wx + 0.03, wy - 0.15, wz, 0, Math.PI / 2, 10);
    k.hose(0.006, [[wx + 0.045, wy - 0.15, wz], [x(-0.7), wy - 0.1, z(0.7)],
      [x(-0.6), under(0.45, 0.12), z(0.45)], [x(-0.45), hy + 0.01, z(0.15)],
      [x(-0.6), hy, z(0.052)]]);
    /* brake servo against the firewall, with its lines and valve block */
    k.can('black', 0.09, 0.05, mx, my - 0.04, z(0.08), Math.PI / 2);
    k.can('alloy', 0.026, 0.14, mx, my - 0.04, z(0.15), Math.PI / 2);
    k.box('bottle', 0.09, 0.045, 0.07, mx, my, z(0.14));
    k.can('yellow', 0.028, 0.022, mx, my + 0.033, z(0.14), 0, 0, 12);
    var fw = bay.cowl - 0.0245, sz = z(0.08) + 0.025;
    var bg = Math.max(0.01, fw - sz);
    k.box('steel', 0.07, 0.07, bg, mx, my - 0.04, sz + bg / 2);
    k.box('alloy', 0.04, 0.03, 0.05, x(-0.62), my - 0.07, z(0.115));
    [0, 1].forEach(function (i) {
      k.pipe('steel', 0.005, [[mx + 0.03, my - 0.04, z(0.16 + i * 0.04)],
        [x(-0.62), my - 0.07, z(0.1 + i * 0.03)], [x(-0.96), floor + 0.12, z(0.12 + i * 0.03)]]);
      k.box('steel', 0.014, 0.014, 0.014, x(-0.62), my - 0.07, z(0.1 + i * 0.03));
    });
  }

  /* The harness along the scuttle, clipped, with end connectors, its branches
   * landing on plugs on the cover, and the small hose down to the scuttle.
   * r carries hy, eTop, ex, ez, eW, eD, floor, x, z, under. */
  function harness(k, r) {
    var x = r.x, z = r.z, under = r.under, hy = r.hy;
    var eTop = r.eTop, ex = r.ex, ez = r.ez, eW = r.eW, eD = r.eD, floor = r.floor;
    k.pipe('black', 0.018, [[x(-0.95), hy - 0.08, z(0.12)], [x(-0.6), hy, z(0.04)], [x(0), hy, z(0.06)],
      [x(0.6), hy, z(0.04)], [x(0.93), hy - 0.07, z(0.14)]]);
    [-0.6, -0.2, 0.2, 0.6].forEach(function (u) {
      k.box('steel', 0.012, 0.045, 0.045, x(u), hy, z(0.052));
    });
    k.box('plastic', 0.03, 0.025, 0.035, x(-0.95), hy - 0.08, z(0.12));
    k.box('plastic', 0.03, 0.025, 0.035, x(0.93), hy - 0.07, z(0.14));
    [-0.22, 0.0, 0.18].forEach(function (u) {
      k.pipe('black', 0.008, [[x(u), hy, z(0.06)], [x(u) + 0.03, under(0.28, 0.05), z(0.28)],
        [x(u) + 0.02, eTop - 0.02, ez + eD * 0.34]]);
      k.box('plastic', 0.03, 0.022, 0.03, x(u) + 0.02, eTop - 0.018, ez + eD * 0.34);
      k.box('plastic', 0.012, 0.006, 0.012, x(u) + 0.02, eTop - 0.004, ez + eD * 0.34);
    });
    k.hose(0.013, [[ex + eW * 0.2, eTop - 0.03, ez], [x(0.34), under(0.25, 0.09), z(0.22)],
      [x(0.46), floor + 0.2, z(0.03)]]);
  }

  return {
    groovedPulley: groovedPulley, radiatorCore: radiatorCore,
    radiator: radiator, engine: engine, belt: belt, battery: battery,
    fluids: fluids, harness: harness
  };
})();
