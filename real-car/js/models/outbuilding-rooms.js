/* Real Car — js/models/outbuilding-rooms.js: garden sheds and home garages
 * he can walk into. Each is a building of its own, which a blow breaks and a
 * repair restores (building-damage.js, building-parts.js); what stands far
 * off is drawn together with its neighbours (world/block-batches.js). The
 * fittings are built on approach. js/homes.js swings the door and keeps him
 * out of the walls.
 *
 * RC.models.outbuildings = { plan(kind, w, d),
 *   spec(kind, x, z, turn, w, d, paint, extras), place(root, spec, beside) }
 *   paint   { wall, roof, door, trim }; wall and roof may be a material
 *   extras  more boxes of it, [[colour, w, h, d, x, y of its foot, z]]
 * Local frame: middle of the floor, the door in the wall at +z. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.outbuildings = (function () {
  'use strict';

  var TILE = 1.4,         /* m, one repeat of a wall's picture */
      T = 0.1,            /* wall thickness */
      DOOR = 0.5,         /* half the doorway with its frame */
      FLOOR = 0.02, FAR = 60;
  var pane = null, lining = null;

  function plan(kind, w, d) {
    var shed = kind === 'shed';
    var door = shed ? -0.5 : -w / 2 + T + DOOR + 0.02;
    var made = { kind: kind, outbuilding: true, w: w, d: d, height: shed ? 2.25 : 2.55, floorY: FLOOR,
      outline: [[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]],
      front: { x: door, z: d / 2 },
      /* in a garage, in the middle of the big door beside the leaf */
      window: { x0: shed ? 0.3 : 0.28, x1: shed ? 1.0 : 0.88, y0: 1.15, y1: 1.7 } };
    made.furnish = function* () { yield fittings(made); };
    return made;
  }

  /* [colour, w, h, d, x, bottom, z]: walls with a doorway and a window, floor
     and roof */
  function walls(p, colour, trim, roof) {
    var w = p.w, d = p.d, H = p.height, out = [], o = p.window;
    var left = p.front.x - DOOR, right = p.front.x + DOOR, z = d / 2 - T / 2;
    function box(c, x0, x1, y0, y1, z0, z1) {
      if (x1 - x0 > 0.005 && y1 - y0 > 0.005) out.push([c, x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, y0, (z0 + z1) / 2]);
    }
    function front(x0, x1, y0, y1) { box(colour, x0, x1, y0, y1, d / 2 - T, d / 2); }
    box(colour, -w / 2, w / 2, 0, H, -d / 2, -d / 2 + T);
    box(colour, -w / 2, -w / 2 + T, 0, H, -d / 2 + T, d / 2 - T);
    box(colour, w / 2 - T, w / 2, 0, H, -d / 2 + T, d / 2 - T);
    front(-w / 2, left, 0, H);
    front(left, right, 2.1, H);
    front(right, o.x0, 0, H);
    front(o.x0, o.x1, 0, o.y0);
    front(o.x0, o.x1, o.y1, H);
    front(o.x1, w / 2, 0, H);
    /* window frame and the door's architrave */
    [[o.x0 - 0.04, o.x1 + 0.04, o.y0 - 0.05, o.y0], [o.x0 - 0.04, o.x1 + 0.04, o.y1, o.y1 + 0.05],
      [o.x0 - 0.05, o.x0, o.y0, o.y1], [o.x1, o.x1 + 0.05, o.y0, o.y1],
      [left - 0.05, left + 0.02, 0, 2.15], [right - 0.02, right + 0.05, 0, 2.15],
      [left - 0.05, right + 0.05, 2.1, 2.17]].forEach(function (r) {
      box(trim, r[0], r[1], r[2], r[3], z + T / 2, z + T / 2 + 0.025);
    });
    box(0x8b867c, -w / 2, w / 2, 0, FLOOR, -d / 2, d / 2);
    box(roof, -w / 2 - 0.12, w / 2 + 0.12, H, H + 0.12, -d / 2 - 0.12, d / 2 + 0.14);
    return out;
  }

  function kit() { return RC.models.buildings.kit; }
  function hex(c) { return typeof c === 'number' ? '#' + ('00000' + c.toString(16)).slice(-6) : c; }

  /* a picture on a wall is laid by the metre, not once to a box */
  function byTheMetre(mesh) {
    var at = mesh.geometry.attributes.position, n = mesh.geometry.attributes.normal, uv = mesh.geometry.attributes.uv;
    for (var i = 0; i < uv.count; i++) {
      var flat = Math.abs(n.getY(i)) > 0.5, side = Math.abs(n.getX(i)) > 0.5;
      uv.setXY(i, ((side ? at.getZ(i) : at.getX(i)) + mesh.position.x) / TILE,
        ((flat ? at.getZ(i) : at.getY(i)) + mesh.position.y) / TILE);
    }
  }

  /* ---- what is inside ---- */

  function fittings(p) {
    var K = kit(), w = p.w, d = p.d, group = new THREE.Group(), colliders = [];
    var x0 = -w / 2 + T, x1 = w / 2 - T, z0 = -d / 2 + T, z1 = d / 2 - T;
    function put(bw, bh, bd, colour, x, y, z) {
      group.add(K.box(bw, bh, bd, K.mat(colour, 0.8), x, FLOOR + y, z));
    }
    function solid(ax0, az0, ax1, az1, top) { colliders.push({ x0: ax0, z0: az0, x1: ax1, z1: az1, top: top }); }
    var wood = '#8a6a45', dark = '#4c3a28', steel = '#7d858c';

    /* a boarded ceiling, lifted out of the black under the roof */
    lining = lining || new THREE.MeshLambertMaterial({ color: '#a8987c', emissive: '#4d4538' });
    group.add(K.box(x1 - x0, 0.02, z1 - z0, lining, 0, p.height - 0.02, 0));

    /* shelves along the back, with tins and boxes on them */
    var long = Math.min(w - 0.5, 2.0), sx = x1 - long / 2 - 0.05, sz = z0 + 0.17;
    [0.45, 1.0, 1.55].forEach(function (y, row) {
      put(long, 0.035, 0.32, wood, sx, y, sz);
      for (var i = 0; i < 4; i++) {
        put(0.18 + (i + row) % 2 * 0.1, 0.14 + (i * 2 + row) % 3 * 0.05, 0.2,
          ['#b5493d', '#3f6f8f', '#c7a24b', '#5d7a4a'][(i + row) % 4], sx - long / 2 + (i + 0.5) * long / 4, y + 0.035, sz);
      }
    });
    [-1, 1].forEach(function (s) { put(0.04, 1.6, 0.32, dark, sx + s * (long / 2), 0, sz); });
    solid(sx - long / 2 - 0.02, z0, sx + long / 2 + 0.02, z0 + 0.33, 1.6);

    /* a workbench against the right wall, tools hung over it */
    var bz = z0 + 0.4 + Math.min(1.1, d - 1.1) / 2, bl = Math.min(1.1, d - 1.1);
    put(0.42, 0.05, bl, wood, x1 - 0.21, 0.82, bz);
    [-1, 1].forEach(function (s) { put(0.36, 0.82, 0.05, dark, x1 - 0.2, 0, bz + s * (bl / 2 - 0.05)); });
    put(0.14, 0.1, 0.26, '#b5493d', x1 - 0.2, 0.87, bz - 0.15);
    for (var t = 0; t < 4; t++) {
      var tz = bz - bl / 2 + (t + 0.5) * bl / 4;
      put(0.02, 0.34, 0.035, wood, x1 - 0.012, 1.25, tz);
      put(0.025, 0.09, 0.13, steel, x1 - 0.015, 1.59, tz);
    }
    solid(x1 - 0.43, bz - bl / 2, x1, bz + bl / 2, 0.9);

    /* a garage has room for the mower and a stack of tyres too */
    if (p.kind === 'garage') {
      var mz = z0 + 0.95;
      put(0.5, 0.22, 0.75, '#3f7a3a', x0 + 0.38, 0.1, mz);
      put(0.24, 0.18, 0.26, '#2b2b2b', x0 + 0.38, 0.32, mz);
      [-0.27, 0.27].forEach(function (a) {
        [-0.3, 0.3].forEach(function (b) { put(0.07, 0.18, 0.18, '#1d1d1d', x0 + 0.38 + a, 0, mz + b); });
        put(0.03, 0.03, 0.55, steel, x0 + 0.38 + a * 0.7, 0.85, mz + 0.55);
        put(0.03, 0.6, 0.03, steel, x0 + 0.38 + a * 0.7, 0.28, mz + 0.35);
      });
      solid(x0, mz - 0.4, x0 + 0.68, mz + 0.4, 0.9);
      for (var n = 0; n < 4; n++) {
        put(0.62, 0.2, 0.62, '#222325', x1 - 0.34, n * 0.21, bz + bl / 2 + 0.38);
        put(0.3, 0.205, 0.3, steel, x1 - 0.34, n * 0.21, bz + bl / 2 + 0.38);
      }
      solid(x1 - 0.66, bz + bl / 2 + 0.06, x1, bz + bl / 2 + 0.7, 0.85);
    }

    /* the walls, as walls() draws them; the doorway stays open */
    solid(-w / 2, -d / 2, w / 2, z0, 3);
    solid(-w / 2, z0, x0, d / 2, 3);
    solid(x1, z0, w / 2, d / 2, 3);
    solid(-w / 2, z1, p.front.x - DOOR, d / 2, 3);
    solid(p.front.x + DOOR, z1, w / 2, d / 2, 3);

    K.merge(group);
    group.userData = { floorY: FLOOR, height: p.height, colliders: colliders, doors: [], windows: [],
      valuables: [], pieces: [],
      rooms: [{ x0: x0, x1: x1, z0: z0, z1: z1, lamps: [{ p: [0, p.height - 0.2, 0], power: 1.5 }] }] };
    return group;
  }

  /* ---- setting one down ---- */

  /* a building of its own, x, z and turn in the caller's frame */
  function spec(kind, x, z, turn, w, d, paint, extras) {
    return { plan: plan(kind, w, d), x: x, z: z, turn: turn, paint: paint, extras: extras || [] };
  }

  function shell(s) {
    var K = kit(), p = s.plan, paint = { trim: hex(s.paint.trim), door: hex(s.paint.door), plain: true };
    var boxes = walls(p, hex(s.paint.wall), paint.trim, hex(s.paint.roof)).concat(s.extras);
    return K.lod('outbuilding', function (band) {
      var g = new THREE.Group(), built = new THREE.Group();
      boxes.forEach(function (b) {
        var pictured = typeof b[0] === 'object';
        var mesh = K.box(b[1], b[2], b[3], pictured ? b[0] : K.mat(hex(b[0]), 0.85), b[4], b[5], b[6]);
        if (pictured) byTheMetre(mesh);
        built.add(mesh);
      });
      g.add(K.merge(built) || built);
      if (band === 'far') {
        g.add(K.box(2 * DOOR, 2.1, 0.06, K.mat(paint.door, 0.7), p.front.x, 0, p.d / 2 - 0.08));
        return g;
      }
      var frame = new THREE.Group();
      var hinge = K.door(p, paint, null, 'near', function (w, h, d, material, x, y, z) {
        frame.add(K.box(w, h, d, material, x, y, z));
      });
      var o = p.window;
      pane = pane || new THREE.MeshStandardMaterial({ color: '#9fc0d4', transparent: true, opacity: 0.28,
        roughness: 0.1, side: THREE.DoubleSide, depthWrite: false });
      var glass = new THREE.Mesh(new THREE.PlaneGeometry(o.x1 - o.x0, o.y1 - o.y0), pane);
      glass.position.set((o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2, p.d / 2 - T / 2);
      K.merge(frame);
      g.add(frame, hinge, glass);
      return g;
    });
  }

  /* beside: the house in whose frame the spec is; each stands or falls alone */
  function place(root, s, beside) {
    var made = shell(s), p = s.plan;
    if (made.levels.length > 2) {
      made.levels[2].distance = FAR;
      made.levels[1].distance = FAR - 1;
    }
    made.position.set(s.x, 0, s.z);
    made.rotation.y = s.turn;
    if (beside) {
      beside.updateMatrixWorld(true);
      made.position.applyMatrix4(beside.matrix);
      made.rotation.y += beside.rotation.y;
    }
    var o = p.window;
    p.windows = [[(o.x0 + o.x1) / 2, p.d / 2, o.x1 - o.x0, o.y1 - o.y0, o.y0]];
    /* size: no grass grows up through its floor */
    made.userData = { plan: p, floorY: p.floorY, jambs: s.jambs, wallHeight: p.height,
      size: { x: p.w, z: p.d, height: p.height }, doorSize: { w: 2 * DOOR, h: 2.1 },
      /* sheds and garages alike are framed in timber, which a car can go through */
      construction: { walls: 'timber', windows: 'shopfront', doors: 'timber' } };
    made.userData.frontDoor = kit().doorControl(made, p);
    root.add(made);
    if (RC.buildingDamage) RC.buildingDamage.prepare(made);
    if (RC.blockBatches) RC.blockBatches.add(made);
    if (RC.homes) RC.homes.add(p.kind + ' ' + made.position.x.toFixed(2) + ',' + made.position.z.toFixed(2), p.kind, made);
    return made;
  }

  return { plan: plan, spec: spec, place: place };
})();
