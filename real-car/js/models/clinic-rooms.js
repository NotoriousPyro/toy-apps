/* Real Car — js/models/clinic-rooms.js: the clinic he can walk into, and what
 * it shares with the other landmarks that have a door and floors of their own
 * (station-rooms.js).
 *
 * RC.models.civicRooms = { landmark(spec), build(premises, k) }
 *
 * landmark wraps RC.models.buildings[spec.name]: the building is turned so
 * that its door is in the wall facing its own +z (set it down with rotationY
 * +PI/2 to face +x), its near walls become real ones with a hole at every
 * window, and userData.premises lets js/shop-access.js open it. Load after
 * civic-detail.js, house-stairs.js and building-access.js. */
window.RC = window.RC || {};
(function () {
  'use strict';
  var models = RC.models;
  if (!models || !models.buildings) return;

  var T = 0.25;               /* the outer walls */
  var DOOR = 0.48, DOOR_H = 2.08;
  var WIDE = 1.1, LANDING = 1.1;
  var mats = {};

  function mat(colour) {
    return mats[colour] || (mats[colour] = new THREE.MeshStandardMaterial({
      color: colour, roughness: 0.75, emissive: colour,
      /* the ceiling is lit by nothing but its own lamps */
      emissiveIntensity: colour === '#f4f2ea' ? 0.55 : 0.08
    }));
  }

  function box(group, w, h, d, material, x, y, z, rx) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y + h / 2, z);
    mesh.rotation.x = rx || 0;
    group.add(mesh);
    return mesh;
  }

  /* one mesh a material */
  function merged(group) {
    var by = new Map(), out = new THREE.Group();
    group.children.forEach(function (m) {
      if (!by.has(m.material)) by.set(m.material, { pos: [], nor: [] });
      var to = by.get(m.material), geo = m.geometry.toNonIndexed();
      m.updateMatrix();
      geo.applyMatrix4(m.matrix);
      for (var i = 0; i < geo.attributes.position.array.length; i++) {
        to.pos.push(geo.attributes.position.array[i]);
        to.nor.push(geo.attributes.normal.array[i]);
      }
      geo.dispose();
      m.geometry.dispose();
    });
    by.forEach(function (part, material) {
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(part.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(part.nor, 3));
      var mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      out.add(mesh);
    });
    return out;
  }

  var behindGlass = null;

  /* what is seen from the street is one draw a floor: the colours go into
     the corners, and the signs keep their own */
  function flattened(floor) {
    var pos = [], nor = [], col = [], plain = [];
    floor.children.forEach(function (m) {
      if (m.material.map) return;
      plain.push(m);
      var at = m.geometry.attributes.position.array, n = m.geometry.attributes.normal.array;
      var c = m.material.color;
      for (var i = 0; i < at.length; i += 3) {
        pos.push(at[i], at[i + 1], at[i + 2]);
        nor.push(n[i], n[i + 1], n[i + 2]);
        col.push(c.r, c.g, c.b);
      }
    });
    plain.forEach(function (m) { floor.remove(m); m.geometry.dispose(); });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    behindGlass = behindGlass || new THREE.MeshLambertMaterial({
      vertexColors: true, emissive: 0x2a2a28 });
    floor.add(new THREE.Mesh(geo, behindGlass));
    return floor;
  }

  /* the four walls: at(a) is a point a metres along, its outer face `half`
     from the middle */
  function faces(W, D) {
    return [{ nx: 0, nz: 1, len: W, half: D / 2 }, { nx: 0, nz: -1, len: W, half: D / 2 },
      { nx: 1, nz: 0, len: D - 2 * T, half: W / 2 }, { nx: -1, nz: 0, len: D - 2 * T, half: W / 2 }];
  }

  /* a wall between y0 and y1 with the holes left open */
  function wall(group, face, y0, y1, depth, thick, material, holes) {
    var line = face.half - depth - thick / 2;
    function piece(a, b, c, d) {
      if (b - a < 0.005 || d - c < 0.005) return;
      var at = (a + b) / 2, out = line * (face.nx || face.nz);
      box(group, face.nz ? b - a : thick, d - c, face.nz ? thick : b - a, material,
        face.nz ? at : out, c, face.nz ? out : at);
    }
    var cuts = [-face.len / 2, face.len / 2];
    holes.forEach(function (h) { cuts.push(h.a, h.b); });
    cuts.sort(function (a, b) { return a - b; });
    for (var i = 1; i < cuts.length; i++) {
      var a = Math.max(-face.len / 2, cuts[i - 1]), b = Math.min(face.len / 2, cuts[i]);
      if (b - a < 0.005) continue;
      var done = y0;
      holes.filter(function (h) { return h.a < b - 0.001 && h.b > a + 0.001 && h.y1 > y0 && h.y0 < y1; })
        .sort(function (p, q) { return p.y0 - q.y0; })
        .forEach(function (h) {
          piece(a, b, done, Math.min(h.y0, y1));
          done = Math.max(done, h.y1);
        });
      piece(a, b, done, y1);
    }
  }

  /* the windows and the door of one wall, as holes */
  function holesOf(premises, face) {
    var out = premises.panes.filter(function (p) { return p.nx === face.nx && p.nz === face.nz; })
      .map(function (p) {
        var at = face.nz ? p.x : p.z;
        return { a: at - p.w / 2, b: at + p.w / 2, y0: p.y - p.h / 2, y1: p.y + p.h / 2, at: at, pane: p };
      });
    if (face.nz === 1) {
      out.push({ a: -DOOR, b: DOOR, y0: 0, y1: premises.plan.floorY + DOOR_H });
    }
    return out;
  }

  function layout(W, D, floorY, storey, floors) {
    var x0 = -W / 2 + T, x1 = x0 + WIDE;
    var zTop = -D / 2 + T + LANDING, zBottom = zTop + Math.max(4.2, storey * 1.35);
    var out = { side: -1, levels: [0], flights: [], openings: [], landings: [] };
    for (var k = 1; k < floors; k++) {
      out.levels.push(k * storey - floorY);
      var from = out.levels[k - 1], to = out.levels[k];
      out.flights.push({ x0: x0, x1: x1, zBottom: zBottom, zTop: zTop, from: from, to: to,
        steps: Math.ceil((to - from) / 0.2) });
      out.openings.push({ level: k, x0: x0, z0: zTop, x1: x1, z1: zBottom });
    }
    return out;
  }

  function lettered(text, w, bg) {
    var kit = models.buildings.kit;
    var canvas = kit.canvas(512, 96, function (g, cw, ch) {
      g.fillStyle = bg; g.fillRect(0, 0, cw, ch);
      g.fillStyle = '#f7f5ee';
      g.font = 'bold 54px Arial, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, cw / 2, ch / 2 + 3);
    });
    if (!canvas) return null;
    return new THREE.Mesh(new THREE.PlaneGeometry(w, w * 96 / 512),
      new THREE.MeshBasicMaterial({ map: kit.texture(canvas) }));
  }

  /* floor k, the ground floor 0, as js/homes.js draws it */
  function build(premises, k) {
    var plan = premises.plan, up = plan.stairs, spec = premises.spec;
    if (k < 0 || k >= up.levels.length) return null;
    var W = premises.w, D = premises.d, F = plan.floorY;
    var base = k ? F + up.levels[k] : 0;          /* where the group stands */
    var floor = F + up.levels[k] - base;          /* its floor within the group */
    var H = spec.storey - (k ? 0.14 : F + 0.14);
    var fixed = new THREE.Group(), colliders = [], signs = [], lamps = [];
    var x0 = -W / 2 + T, x1 = W / 2 - T, z0 = -D / 2 + T, z1 = D / 2 - T;
    var room = {
      x0: x0, x1: x1, z0: z0, z1: z1, height: H,
      well: { x0: x0, x1: x0 + WIDE, z0: up.flights[0].zTop, z1: up.flights[0].zBottom },
      /* a box standing on y above the floor; solid ones stop him */
      put: function (w, h, d, colour, x, y, z, solid) {
        box(fixed, w, h, d, mat(colour), x, floor + y, z);
        if (solid) colliders.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, top: y + h });
      },
      /* a wall across the room at z, with a wide doorway in its middle */
      divide: function (z, colour) {
        [[x0, -1.5], [1.5, x1]].forEach(function (c) {
          room.put(c[1] - c[0], H - 0.02, 0.14, colour, (c[0] + c[1]) / 2, 0, z, true);
        });
        [-1.5, 1.5].forEach(function (x) { room.put(0.1, 2.3, 0.2, '#6b543c', x, 0, z); });
        room.put(3.1, 0.1, 0.2, '#6b543c', 0, 2.3, z);
        room.put(3, H - 2.42, 0.14, colour, 0, 2.4, z);
      },
      sign: function (text, w, bg, x, y, z, turn) {
        signs.push({ text: text, w: w, bg: bg, x: x, y: floor + y, z: z, turn: turn || 0 });
      }
    };

    /* floor and ceiling, open over the stairs */
    function slab(y, thick, colour, hole) {
      (hole ? [[x0, hole.x0, z0, z1], [hole.x1, x1, z0, z1], [hole.x0, hole.x1, z0, hole.z0],
        [hole.x0, hole.x1, hole.z1, z1]] : [[x0, x1, z0, z1]]).forEach(function (c) {
        if (c[1] - c[0] > 0.01 && c[3] - c[2] > 0.01) {
          box(fixed, c[1] - c[0], thick, c[3] - c[2], mat(colour), (c[0] + c[1]) / 2, y, (c[2] + c[3]) / 2);
        }
      });
    }
    slab(floor - (k ? 0.12 : 0.04), k ? 0.123 : 0.045, spec.floors[k], k ? up.openings[k - 1] : null);
    slab(floor + H - 0.02, 0.02, '#f4f2ea', up.openings[k]);
    /* the joints of the floor, clear of the stairwell */
    for (var tz = z0 + 1.5; tz < z1; tz += 1.5) {
      var from = tz > room.well.z0 - 0.1 && tz < room.well.z1 + 0.1 ? room.well.x1 : x0;
      box(fixed, x1 - from, 0.003, 0.025, mat('#6f6a62'), (from + x1) / 2, floor + 0.004, tz);
    }

    /* the walls' paint, open at the windows, and the panes' frames within */
    var windows = [];
    faces(W, D).forEach(function (face) {
      var holes = holesOf(premises, face).map(function (h) {
        return Object.assign({}, h, { y0: h.y0 - base, y1: h.y1 - base });
      });
      wall(fixed, face, floor, floor + H, T, 0.02, mat(spec.paint[k]), holes);
      holes.forEach(function (h) {
        if (!h.pane || h.y0 < floor - 0.2 || h.y0 > floor + H - 0.5) return;
        var s = face.nx || face.nz, line = s * (face.half - T - 0.04);
        box(fixed, face.nz ? h.b - h.a + 0.16 : 0.12, 0.05, face.nz ? 0.12 : h.b - h.a + 0.16,
          mat('#f3f0e8'), face.nz ? h.at : line, h.y0 - 0.05, face.nz ? line : h.at);
        windows.push([face.nz ? h.at : s * (face.half - T), face.nz ? s * (face.half - T) : h.at,
          h.b - h.a, h.y1 - h.y0, h.y0 - floor]);
      });
    });
    [[-W / 2, W / 2, z0 - T, z0], [-W / 2, x0, z0, z1], [x1, W / 2, z0, z1],
      [-W / 2, k ? W / 2 : -DOOR, z1, z1 + T], [k ? W / 2 : DOOR, W / 2, z1, z1 + T]].forEach(function (c) {
      if (c[1] > c[0]) colliders.push({ x0: c[0], x1: c[1], z0: c[2], z1: c[3], top: H });
    });

    /* the stairs of all floors stand in the ground floor's group */
    if (!k) {
      models.houseStairs.build({ colliders: colliders, box: function (w, h, d, x, y, z, look) {
        box(fixed, w, h, d, mat(look.css), x, F + y, z, look.rx);
      } }, up, { wood: '#8a6440' });
    } else {
      var well = up.openings[k - 1];
      colliders.push({ x0: well.x1 - 0.04, x1: well.x1 + 0.02, z0: well.z0, z1: well.z1, top: 1.01 });
      if (!up.openings[k]) colliders.push({ x0: well.x0, x1: well.x1, z0: well.z1 - 0.03, z1: well.z1 + 0.03, top: 1.01 });
    }

    [-1, 1].forEach(function (sx) {
      [-1, 1].forEach(function (sz) {
        var x = sx * W / 5, z = sz * D / 4;
        box(fixed, 1.2, 0.05, 0.4, mat('#fff3d6'), x, floor + H - 0.07, z);
        lamps.push({ p: [x, H - 0.2, z], power: 2 });
      });
    });

    spec.furnish[k](room);

    var g = merged(fixed);
    g.name = spec.name + '-floor-' + k;
    g.position.y = base;
    signs.forEach(function (s) {
      var m = lettered(s.text, s.w, s.bg);
      if (!m) return;
      m.position.set(s.x, s.y, s.z);
      m.rotation.y = s.turn;
      g.add(m);
    });
    g.userData = { floorY: F + up.levels[k], height: H, colliders: colliders, doors: [], windows: windows,
      valuables: [], pieces: [], supports: [], opening: k ? up.openings[k - 1] : null,
      rooms: [{ x0: x0, x1: x1, z0: z0, z1: z1, lamps: lamps }] };
    return g;
  }

  /* the models are merged by colour, so the flat door painted on the front
     is taken out of the mesh, triangle by triangle */
  function cutDoor(body, spec, D) {
    body.updateMatrixWorld(true);
    var back = new THREE.Matrix4().copy(body.matrixWorld).invert(), v = new THREE.Vector3();
    body.traverse(function (mesh) {
      if (!mesh.isMesh) return;
      var geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
      var pos = geo.attributes.position, to = back.clone().multiply(mesh.matrixWorld), keep = [];
      for (var i = 0; i < pos.count; i += 3) {
        var inDoor = true;
        for (var j = i; j < i + 3; j++) {
          v.fromBufferAttribute(pos, j).applyMatrix4(to);
          inDoor = inDoor && Math.abs(v.x) < spec.door / 2 + 0.01 && v.y < 3.01 &&
            v.z > D / 2 - 0.01 && v.z < D / 2 + 0.13;
        }
        if (!inDoor) keep.push(i, i + 1, i + 2);
      }
      if (keep.length === pos.count) return;
      var out = new THREE.BufferGeometry();
      Object.keys(geo.attributes).forEach(function (name) {
        var from = geo.attributes[name], n = from.itemSize;
        var array = new from.array.constructor(keep.length * n);
        keep.forEach(function (at, k) {
          for (var c = 0; c < n; c++) array[k * n + c] = from.array[at * n + c];
        });
        out.setAttribute(name, new THREE.BufferAttribute(array, n, from.normalized));
      });
      mesh.geometry = out;
    });
  }

  /* (x, z) turned a quarter, so that +x faces +z */
  function turned(p) {
    return Object.assign({}, p, { x: -p.z, z: p.x, nx: -p.nz || 0, nz: p.nx || 0 });
  }

  function open(shell, spec) {
    var kit = models.buildings.kit, data = shell.userData;
    var was = data.size, W = was.z, D = was.x, H = was.height, F = spec.floorY;
    var panes = data.civicDetail.windows.map(turned);
    data.civicDetail.windows = panes;
    data.size = { x: W, z: D, height: H };
    data.doorSide = '+z';
    if (data.canopy) data.canopy.side = '+z';
    var plan = { commercial: true, floorY: F, front: { x: 0, z: D / 2 }, doors: [], windows: [],
      outline: [[-W / 2, D / 2], [W / 2, D / 2], [W / 2, -D / 2], [-W / 2, -D / 2]],
      stairs: layout(W, D, F, spec.storey, spec.floors.length) };
    panes.forEach(function (p) { plan.windows.push([p.x, p.z, p.w, p.h, p.y - p.h / 2]); });
    var premises = data.premises = { trade: spec.name.toUpperCase(), spec: spec, w: W, d: D, panes: panes,
      plan: plan, room: { x0: -W / 2 + T, x1: W / 2 - T, z0: -D / 2 + T, z1: D / 2 - T, corner: 0,
        height: spec.storey - F - 0.14 },
      jambs: [{ x0: -W / 2, x1: -DOOR, z0: D / 2 - T, z1: D / 2 },
        { x0: DOOR, x1: W / 2, z0: D / 2 - T, z1: D / 2 }] };
    premises.build = function (k) { return build(premises, k); };
    premises.stand = function () {
      var all = new THREE.Group();
      for (var k = 0; k < spec.floors.length; k++) all.add(flattened(build(premises, k)));
      return all;
    };

    shell.levels.forEach(function (level, n) {
      var body = level.object, inner = new THREE.Group();
      while (body.children.length) inner.add(body.children[0]);
      inner.rotation.y = -Math.PI / 2;
      body.add(inner);
      /* what a level says of itself turns with it: a car stops at this too */
      ['size', 'doorSide', 'canopy'].forEach(function (key) {
        if (data[key]) body.userData[key] = data[key];
      });
      /* the painted block gives way to real walls */
      var solid = null;
      inner.children.forEach(function (m) {
        var p = m.geometry && m.geometry.parameters;
        if (p && p.width === D && p.height === H && p.depth === W) solid = m;
      });
      cutDoor(body, spec, D);
      if (!n && solid) {
        inner.remove(solid);
        var skin = new THREE.MeshStandardMaterial({ color: spec.wall, roughness: 0.8 });
        var shut = new THREE.Group();
        faces(W, D).forEach(function (face) {
          wall(shut, face, 0, H, 0, T - 0.02, skin, holesOf(premises, face));
        });
        merged(shut).children.forEach(function (m) { m.castShadow = true; body.add(m); });
        body.traverse(function (o) {
          if (o.name !== 'window-glass') return;
          o.material.transparent = true;
          o.material.opacity = 0.22;
          o.material.depthWrite = false;
          o.material.side = THREE.DoubleSide;
        });
      }
      var hinge = kit.door(plan, { trim: '#f3f0e8', door: spec.leaf, plain: true }, mat('#f3f0e8'),
        n === 2 ? 'far' : 'full', function (w, h, d, material, x, y, z) {
          body.add(kit.box(w, h, d, material, x, y, z));
        });
      body.add(hinge);
    });
    return shell;
  }

  function landmark(spec) {
    var make = models.buildings[spec.name];
    models.buildings[spec.name] = function () {
      var shell = make.apply(this, arguments);
      return shell.userData.civicDetail ? open(shell, spec) : shell;
    };
    if (RC.buildingAccess) {
      RC.buildingAccess.provide('buildings.' + spec.name, function (shell) {
        return shell.userData.premises ? { premises: shell.userData.premises } : null;
      });
    }
  }

  models.civicRooms = { landmark: landmark, build: build };

  /* ---- the clinic: reception and waiting room, treatment rooms above ---- */

  function chair(room, x, z, back, colour) {
    room.put(0.5, 0.45, 0.5, '#5b6166', x, 0, z, true);
    room.put(0.5, 0.08, 0.5, colour, x, 0.45, z);
    room.put(0.5, 0.45, 0.08, colour, x, 0.53, z + back * 0.21);
  }
  function plant(room, x, z) {
    room.put(0.35, 0.4, 0.35, '#8a4b32', x, 0, z, true);
    room.put(0.55, 0.35, 0.55, '#3f7a3a', x, 0.4, z);
    room.put(0.35, 0.35, 0.35, '#4f8f45', x, 0.75, z);
  }
  function desk(room, x, z, facing) {
    room.put(1.5, 0.05, 0.75, '#b9976c', x, 0.72, z);
    room.put(1.44, 0.72, 0.66, '#8d7a62', x, 0, z, true);
    room.put(0.55, 0.36, 0.05, '#1d2226', x, 0.86, z + facing * 0.18);
    room.put(0.08, 0.1, 0.08, '#1d2226', x, 0.77, z + facing * 0.18);
    room.put(0.42, 0.02, 0.16, '#2a2d30', x, 0.77, z - facing * 0.1);
    chair(room, x, z - facing * 0.75, -facing, '#33485c');
  }

  landmark({
    name: 'clinic', storey: 3.5, floorY: 0.08, wall: '#e9e6dc', leaf: '#3f6f8f', door: 2.4,
    floors: ['#6f8a90', '#7d9282'], paint: ['#cfe0dd', '#d8e0cc'],
    furnish: [function (room) {
      /* reception across the back, clear of the stairs on the left */
      room.put(3.6, 1.05, 0.7, '#e8e4da', 1.6, 0, room.z0 + 2.2, true);
      room.put(3.7, 0.06, 0.8, '#2f6f7f', 1.6, 1.05, room.z0 + 2.2);
      room.put(0.5, 0.34, 0.05, '#1d2226', 1, 1.11, room.z0 + 2.1);
      chair(room, 1.6, room.z0 + 1.3, -1, '#33485c');
      for (var s = 0; s < 3; s++) {
        room.put(2.4, 0.04, 0.35, '#b9976c', 1.6, 0.9 + s * 0.45, room.z0 + 0.2);
        for (var i = 0; i < 9; i++) {
          room.put(0.08, 0.3, 0.26, ['#b3262a', '#2f5d8a', '#3f7a46', '#c9a13b'][(i + s) % 4],
            0.6 + i * 0.24, 0.94 + s * 0.45, room.z0 + 0.2);
        }
      }
      room.sign('RECEPTION', 2.2, '#1f6f7f', 1.6, 2.6, room.z0 + 0.04);
      /* the waiting room: two rows facing each other, a table of magazines */
      [-1, 0, 1, 2, 3].forEach(function (i) {
        chair(room, room.x1 - 0.4, i * 0.65 + 1, 0, '#2f7f8f');
        if (i < 2) chair(room, -2.6 + i * 0.65, room.z1 - 1, 1, '#2f7f8f');
      });
      room.put(1, 0.04, 0.6, '#b9976c', 3.6, 0.42, 2.3);
      room.put(0.8, 0.42, 0.4, '#6b543c', 3.6, 0, 2.3, true);
      room.put(0.24, 0.02, 0.3, '#b3262a', 3.4, 0.46, 2.3);
      room.put(0.24, 0.02, 0.3, '#2f5d8a', 3.8, 0.46, 2.35);
      room.put(0.9, 1.5, 0.35, '#dfe3e4', room.x1 - 0.2, 0, room.z0 + 1, true);
      plant(room, room.x1 - 0.45, room.z1 - 0.45);
      plant(room, -2.6, room.z0 + 0.5);
      room.put(0.03, 0.9, 1.4, '#f4f6f6', room.x1 - 0.04, 1.2, -2);
    }, function (room) {
      /* two treatment rooms off the landing */
      var wx = -2.6;
      room.put(room.x1 - wx, room.height, 0.12, '#d6ded8', (wx + room.x1) / 2, 0, 0, true);
      [[room.z0, -5.9], [-4.5, 2.4], [3.8, room.z1]].forEach(function (a) {
        room.put(0.12, room.height, a[1] - a[0], '#d6ded8', wx, 0, (a[0] + a[1]) / 2, true);
      });
      [-1, 1].forEach(function (s) {
        var mid = s * 4.4;
        /* couch with its paper sheet and pillow */
        room.put(0.75, 0.55, 1.9, '#8b9094', room.x1 - 0.7, 0, mid, true);
        room.put(0.8, 0.14, 1.95, '#2f7f8f', room.x1 - 0.7, 0.55, mid);
        room.put(0.6, 0.02, 1.5, '#f4f6f6', room.x1 - 0.7, 0.69, mid + 0.15);
        room.put(0.55, 0.14, 0.4, '#ffffff', room.x1 - 0.7, 0.69, mid - 0.65);
        /* curtain on its rail */
        room.put(0.05, 0.05, 2.4, '#b9bec2', room.x1 - 1.5, 2.1, mid);
        room.put(0.06, 1.8, 0.6, '#6fa8b8', room.x1 - 1.5, 0.3, mid - 0.9);
        /* basin and cupboards */
        room.put(1.6, 0.9, 0.6, '#f0eee6', 0.4, 0, s * 0.38, true);
        room.put(0.45, 0.04, 0.35, '#8b9094', 0.1, 0.9, s * 0.38);
        room.put(0.05, 0.25, 0.05, '#b9bec2', 0.1, 0.94, s * 0.2);
        room.put(1.6, 0.6, 0.32, '#f0eee6', 0.4, 1.55, s * 0.22);
        desk(room, -1.2, mid + s * 1.4, s);
        /* drip stand and a lamp */
        room.put(0.04, 1.7, 0.04, '#b9bec2', room.x1 - 0.35, 0, mid - s * 1.3);
        room.put(0.18, 0.26, 0.06, '#cfe4ee', room.x1 - 0.35, 1.55, mid - s * 1.3);
        room.sign(s < 0 ? 'TREATMENT 1' : 'TREATMENT 2', 1.3, '#1f6f7f', wx - 0.08, 2.4,
          s < 0 ? -5.2 : 3.1, -Math.PI / 2);
      });
      [0, 1, 2].forEach(function (i) { chair(room, -3.2, -1.4 + i * 0.65, 0, '#2f7f8f'); });
      plant(room, -3.2, room.z1 - 0.45);
    }]
  });
})();
