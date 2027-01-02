/* Real Car — js/models/shop-upper-floors.js: the stairs of the business
 * blocks (models/city-frontages.js) and the rooms over them: flats, offices
 * or the grocer's stockroom and staff room.
 *
 * RC.models.shopUpperFloors = { layout(room, floorY, storeys),
 *   stairs(room), build(premises, k) }
 *
 * layout   plan.stairs for the shop, as models/house-stairs.js has it: the
 *          flights stand against a side wall without shop windows
 * stairs   draws them in the shop; room is that of models/shop-interiors.js
 * build    the rooms of floor k, as models/upper-rooms.js returns a house's.
 *          Windows are where premises.upper says the front has them.
 * Needs buildings.js, house-stairs.js and upper-furnishings.js. */
(function () {
  'use strict';
  var models = window.RC.models;

  var GROUND = 3.7, STOREY = 3;
  var WIDE = 1.05, RUN = 4.2, LANDING = 1;
  var HALL = 2.4;        /* m from the stairs' wall to the rooms' partition */
  var INSET = 0.15;      /* outer face of the building to the plaster */
  var DOOR = 0.94;
  var mats = {};

  function mat(colour) {
    return mats[colour] || (mats[colour] = new THREE.MeshStandardMaterial({
      color: colour, roughness: 0.8, emissive: colour, emissiveIntensity: 0.25
    }));
  }

  function layout(room, floorY, storeys) {
    var side = room.corner < 0 ? 1 : -1;
    var x0 = side < 0 ? room.x0 : room.x1 - WIDE, x1 = x0 + WIDE;
    var zTop = room.z0 + LANDING, zBottom = zTop + RUN;
    var out = { side: side, levels: [0], flights: [], openings: [], landings: [] };
    for (var k = 1; k < storeys; k++) {
      out.levels.push(GROUND - floorY + (k - 1) * STOREY);
      var from = out.levels[k - 1], to = out.levels[k];
      out.flights.push({ x0: x0, x1: x1, zBottom: zBottom, zTop: zTop,
        from: from, to: to, steps: Math.ceil((to - from) / 0.2) });
      out.openings.push({ level: k, x0: x0, z0: zTop, x1: x1, z1: zBottom });
    }
    return out;
  }

  /* a box standing on y; rx tips it about its middle */
  function box(group, w, h, d, colour, x, y, z, rx) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(colour));
    mesh.position.set(x, y + h / 2, z);
    mesh.rotation.x = rx || 0;
    group.add(mesh);
    return mesh;
  }

  function stairs(room, plan) {
    models.houseStairs.build({
      colliders: room.colliders,
      box: function (w, h, d, x, y, z, look) {
        box(room.group, w, h, d, look.css, x, plan.floorY + y, z, look.rx);
      }
    }, plan.stairs, { wood: '#8a6440' });
  }

  /* one mesh a colour */
  function merged(group) {
    var by = new Map(), out = new THREE.Group();
    group.children.forEach(function (m) {
      if (!by.has(m.material)) by.set(m.material, { pos: [], nor: [] });
      var to = by.get(m.material), geo = m.geometry.toNonIndexed();
      m.updateMatrix();
      geo.applyMatrix4(m.matrix);
      to.pos.push.apply(to.pos, geo.attributes.position.array);
      to.nor.push.apply(to.nor, geo.attributes.normal.array);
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

  /* the widest gap between the side windows nearest the middle: the wall
     between the two rooms meets the outer wall there */
  function between(windows, x) {
    var at = windows.filter(function (w) { return Math.abs(w[0] - x) < 0.01; })
      .map(function (w) { return w[1]; })
      .filter(function (z, i, all) { return all.indexOf(z) === i; })
      .sort(function (a, b) { return a - b; });
    var best = 0, near = Infinity;
    for (var i = 1; i < at.length; i++) {
      var mid = (at[i - 1] + at[i]) / 2;
      if (Math.abs(mid) < near) { near = Math.abs(mid); best = mid; }
    }
    return Math.round(best * 100) / 100;
  }

  function build(premises, k) {
    var plan = premises.plan, up = plan.stairs, upper = premises.upper;
    if (!up || k < 1 || k >= up.levels.length) return null;
    var UF = models.upperFurnishings;
    var flat = upper.kind < 2, office = upper.kind === 2;
    var theme = UF.themeOf(upper.variant + k);
    var X = upper.w / 2 - INSET, Z = upper.d / 2 - INSET;
    var y = up.levels[k], H = STOREY - 0.14;
    /* everything below is laid out with the stairs at -x, then mirrored */
    var m = up.side < 0 ? 1 : -1;
    var g = new THREE.Group(), fixed = new THREE.Group();
    g.name = 'upper-shop-' + k;
    g.position.y = plan.floorY + y;
    var data = g.userData = { floorY: g.position.y, height: H, rooms: [], windows: [],
      doors: [], colliders: [], supports: [], valuables: [], pieces: [] };
    var well = data.opening = data.well = up.openings[k - 1];
    var panes = new THREE.MeshStandardMaterial({ color: '#a9c6d6', roughness: 0.05, metalness: 0.5,
      transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide,
      forceSinglePass: true });
    var glass = [];
    var px = -X + HALL, cross = between(upper.windows, m * upper.w / 2);
    var paint = flat ? theme.wall[0] : office ? '#dfe3e4' : '#cfcabd';
    var floor = flat ? theme.wood : office ? '#5d6670' : '#8d8a83';

    function put(w, h, d, colour, x, y0, z) { return box(fixed, w, h, d, colour, x * m, y0, z); }
    function bounds(x, z, w, d, top) {
      return { x0: x * m - w / 2, x1: x * m + w / 2, z0: z - d / 2, z1: z + d / 2, top: top };
    }
    function solid(x, z, w, d, top) {
      var b = bounds(x, z, w, d, top);
      data.colliders.push(b);
      return b;
    }
    /* furniture of our own, which cannot be walked through */
    function thing(w, h, d, colour, x, y0, z) {
      put(w, h, d, colour, x, y0, z);
      solid(x, z, w, d, y0 + h);
    }

    /* floor and ceiling, open over the stairs */
    function slab(bottom, thick, colour, hole) {
      function panel(a, b, c, d) {
        if (b - a > 0.01 && d - c > 0.01) box(fixed, b - a, thick, d - c, colour, (a + b) / 2, bottom, (c + d) / 2);
      }
      if (!hole) return panel(-X, X, -Z, Z);
      panel(-X, hole.x0, -Z, Z);
      panel(hole.x1, X, -Z, Z);
      panel(hole.x0, hole.x1, -Z, hole.z0);
      panel(hole.x0, hole.x1, hole.z1, Z);
    }
    slab(-0.12, 0.123, floor, well);
    slab(H, 0.02, '#eeebe3', up.openings[k]);

    function room(name, x0, x1, z0, z1) {
      var r = bounds((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, H);
      r.name = r['function'] = name;
      r.windows = []; r.bright = 1; r.lit = 1;
      var lx = (r.x0 + r.x1) / 2, lz = (r.z0 + r.z1) / 2;
      r.lamps = [{ p: [lx, H - 0.08, lz], power: 2 }];
      box(fixed, 0.5, 0.05, 0.5, '#fff3d6', lx, H - 0.05, lz);
      data.rooms.push(r);
      return r;
    }
    var hall = room('landing', -X, px, -Z, Z);
    var front = room(flat ? 'family' : office ? 'study' : 'stock', px, X, cross, Z);
    var back = room(flat ? 'bedroom' : office ? 'meeting' : 'staff', px, X, -Z, cross);

    /* the outer walls, with a hole at every window of the front */
    var here = upper.windows.filter(function (w) {
      return w[4] > plan.floorY + y - 0.2 && w[4] < plan.floorY + y + STOREY - 0.5;
    });
    [['z', 1], ['z', -1], ['x', 1], ['x', -1]].forEach(function (f) {
      var alongX = f[0] === 'z', sign = f[1];
      var edge = (alongX ? Z : X) * sign, face = (alongX ? upper.d : upper.w) / 2 * sign;
      var half = alongX ? X : Z;
      function piece(a, b, y0, y1, colour, out, thick) {
        if (b - a < 0.01 || y1 - y0 < 0.01) return;
        var at = (a + b) / 2, line = edge + sign * (out || 0);
        box(fixed, alongX ? b - a : thick || 0.04, y1 - y0, alongX ? thick || 0.04 : b - a,
          colour, alongX ? at : line, y0, alongX ? line : at);
      }
      var holes = here.filter(function (w) { return Math.abs(w[alongX ? 1 : 0] - face) < 0.01; })
        .map(function (w) {
          var at = w[alongX ? 0 : 1], sill = w[4] - plan.floorY - y;
          return { a: at - w[2] / 2, b: at + w[2] / 2, y0: sill, y1: sill + w[3], w: w };
        }).sort(function (a, b) { return a.a - b.a; });
      var done = -half;
      holes.forEach(function (o) {
        piece(done, o.a, 0, H, paint, 0.02);
        piece(o.a, o.b, 0, o.y0, paint, 0.02);
        piece(o.a, o.b, o.y1, H, paint, 0.02);
        done = o.b;
        /* the reveal through the wall, and its sill */
        piece(o.a - 0.05, o.a, o.y0, o.y1, '#f3f0e8', 0.07, INSET);
        piece(o.b, o.b + 0.05, o.y0, o.y1, '#f3f0e8', 0.07, INSET);
        piece(o.a - 0.05, o.b + 0.05, o.y1, o.y1 + 0.05, '#f3f0e8', 0.07, INSET);
        piece(o.a - 0.08, o.b + 0.08, o.y0 - 0.05, o.y0, '#f3f0e8', 0.03, 0.2);
        /* the glass, seen from in here */
        var pane = new THREE.Mesh(new THREE.PlaneGeometry(o.b - o.a, o.y1 - o.y0), panes);
        var line = edge + sign * 0.1;
        pane.position.set(alongX ? (o.a + o.b) / 2 : line, (o.y0 + o.y1) / 2, alongX ? line : (o.a + o.b) / 2);
        pane.rotation.y = alongX ? 0 : Math.PI / 2;
        glass.push(pane);
        data.windows.push([alongX ? o.w[0] : edge, alongX ? edge : o.w[1], o.w[2], o.w[3], o.y0]);
      });
      piece(done, half, 0, H, paint, 0.02);
      data.colliders.push(alongX ?
        { x0: -X, x1: X, z0: Math.min(edge, edge + sign * 0.2), z1: Math.max(edge, edge + sign * 0.2), top: H } :
        { x0: Math.min(edge, edge + sign * 0.2), x1: Math.max(edge, edge + sign * 0.2), z0: -Z, z1: Z, top: H });
    });

    /* the guard round the well; the flights themselves stand in the shop */
    var rail = -X + WIDE;
    solid(rail, (well.z0 + well.z1) / 2, 0.06, well.z1 - well.z0, 1.01);
    if (!up.openings[k]) solid(-X + WIDE / 2, well.z1, WIDE, 0.06, 1.01);

    /* the partition with a door to each room, and the wall between them */
    function wall(a, b) {
      thing(0.12, H, b - a, paint, px, 0, (a + b) / 2);
    }
    function doorway(r, hinge, dir) {
      var far = hinge + dir * DOOR, top = 2.03;
      put(0.12, H - top, DOOR, paint, px, top, (hinge + far) / 2);
      [hinge, far].forEach(function (z) { put(0.16, top, 0.05, '#f3f0e8', px, 0, z); });
      var leaf = new THREE.Group(), door = new THREE.Group();
      box(leaf, DOOR - 0.04, top - 0.03, 0.045, '#f1ebdd', m * DOOR / 2, 0.015, 0);
      [-1, 1].forEach(function (s) {
        box(leaf, 0.07, 0.07, 0.07, '#c39a55', m * (DOOR - 0.1), 0.95, s * 0.055);
      });
      door.add(merged(leaf));
      door.position.set(m * (px + 0.08), 0, hinge);
      g.add(door);
      data.doors.push({ room: r.name, object: door, width: DOOR, closed: -dir * m * Math.PI / 2,
        collider: solid(px + 0.08 + DOOR / 2, hinge, DOOR, 0.05, top),
        shut: bounds(px + 0.08, (hinge + far) / 2, 0.05, DOOR, top) });
    }
    var near = cross + 0.25, rear = cross - 0.25;
    wall(-Z, rear - DOOR);
    wall(rear, near);
    wall(near + DOOR, Z);
    doorway(front, near, 1);
    doorway(back, rear, -1);
    thing(X - px, H, 0.12, paint, (px + X) / 2, 0, cross);

    /* ---- furniture. The wall between the rooms has no window: the tall
       things stand there. s is +1 in the front room, -1 in the back one */
    var jobs = [], mid = (px + X) / 2 + 0.3, wide = X - px;
    function wallZ(s) { return cross + s * 0.07; }
    function deep(s) { return Math.abs(s * Z - wallZ(s)); }
    /* a piece of a household's, its back at (x, z), facing s */
    function home(item, r, x, z, s) {
      var M = new THREE.Matrix4().makeRotationY(s > 0 ? 0 : Math.PI).setPosition(m * x, 0, z);
      var made = UF.place(item, M, data.rooms, H, r);
      g.add(made.group);
      jobs.push.apply(jobs, made.jobs);
      data.colliders.push.apply(data.colliders, made.colliders);
    }
    function chair(x, z, away) {
      [-1, 1].forEach(function (a) {
        [-1, 1].forEach(function (b) { put(0.04, 0.42, 0.04, '#22262a', x + a * 0.17, 0, z + b * 0.17); });
        put(0.03, 0.22, 0.03, '#22262a', x + a * 0.15, 0.47, z + away * 0.18);
      });
      put(0.42, 0.06, 0.42, '#3d5a73', x, 0.42, z);
      put(0.4, 0.3, 0.05, '#3d5a73', x, 0.67, z + away * 0.18);
      solid(x, z, 0.42, 0.42, 0.97);
    }
    function table(w, d, x, z, colour) {
      put(w, 0.05, d, colour, x, 0.72, z);
      [-1, 1].forEach(function (a) {
        [-1, 1].forEach(function (b) { put(0.06, 0.72, 0.06, '#3a3d40', x + a * (w / 2 - 0.08), 0, z + b * (d / 2 - 0.08)); });
      });
      solid(x, z, w, d, 0.77);
    }
    /* counter with a sink and cupboards above, against the wall between */
    function kitchen(x, s) {
      var z = wallZ(s) + s * 0.3;
      thing(1.8, 0.88, 0.6, theme.unit || '#c9c4b8', x, 0, z);
      put(1.86, 0.04, 0.64, '#3c3a37', x, 0.88, z);
      put(0.5, 0.02, 0.4, '#b9bec2', x - 0.4, 0.915, z);
      put(0.04, 0.22, 0.04, '#b9bec2', x - 0.4, 0.92, z - s * 0.24);
      put(0.5, 0.02, 0.45, '#17181a', x + 0.45, 0.915, z);
      put(1.8, 0.65, 0.32, theme.unit || '#c9c4b8', x, 1.45, wallZ(s) + s * 0.16);
    }

    if (flat) {
      /* a living room with its kitchen to the front, a bedroom behind */
      home(['sofa', { w: 2, css: theme.sofa, pillows: [theme.quilt, '#e8dfcf'], throw: '#8b4f3a' }],
        front, px + 2.3, wallZ(1), 1);
      home(['coffeeTable', { css: theme.joinery, w: 1.1 }], front, px + 2.3, cross + 1.75, 1);
      home(['rug', { w: 2.4, d: 1.7, art: theme.rug }], front, px + 2.3, cross + 1.7, 1);
      home(['tv', { w: 1.3, css: theme.joinery }], front, px + 2.3, Z - 0.1, -1);
      kitchen(X - 1, 1);
      home(['plant', { h: 1.1 }], front, X - 0.4, Z - 0.4, -1);
      home(['bed', { w: 1.5, css: theme.joinery, quilt: theme.quilt, soft: '#d6cdbb',
        throw: '#c9854e', pillow: theme.quilt }], back, mid, wallZ(-1), -1);
      home(['nightstand', { css: theme.joinery, item: null }], back, mid - 1.1, wallZ(-1), -1);
      home(['wardrobe', { w: 1.1, css: theme.joinery }], back, X - 0.75, wallZ(-1), -1);
      home(['rug', { w: 2.2, d: 1.2, art: theme.rug }], back, mid, -Z + 1, 1);
      home(['plant', { h: 0.9 }], back, X - 0.4, -Z + 0.4, 1);
    } else if (office) {
      [px + 1.5, X - 1.1].forEach(function (x) {
        var z = cross + deep(1) * 0.55;
        table(1.4, 0.7, x, z, '#b9976c');
        put(0.52, 0.32, 0.04, '#1d2226', x, 0.9, z + 0.15);
        put(0.08, 0.14, 0.08, '#1d2226', x, 0.77, z + 0.16);
        put(0.42, 0.02, 0.15, '#2a2d30', x, 0.77, z - 0.15);
        chair(x, z - 0.65, -1);
      });
      for (var c = 0; c < 4; c++) {
        thing(0.5, 1.3, 0.45, '#8b9094', px + 1.6 + c * 0.53, 0, wallZ(1) + 0.23);
        put(0.18, 0.03, 0.02, '#43484d', px + 1.6 + c * 0.53, 1.05, wallZ(1) + 0.46);
      }
      var tz = -Z + deep(-1) * 0.5;
      table(2.2, 1.1, mid, tz, '#7a5a3a');
      [-0.65, 0, 0.65].forEach(function (dx) {
        chair(mid + dx, tz - 0.9, -1);
        chair(mid + dx, tz + 0.9, 1);
      });
      put(1.8, 1.05, 0.04, '#f4f6f6', mid, 0.9, wallZ(-1) - 0.02);
      [0, 1, 2].forEach(function (i) { put(1.1 - i * 0.2, 0.04, 0.01, '#33485c', mid - 0.2, 1.7 - i * 0.22, wallZ(-1) - 0.046); });
    } else {
      /* racks of crates and cartons in the front, the staff room behind */
      var CARTONS = ['#b08d5b', '#c29f6d', '#9a7748', '#4f7a46', '#a5492f'];
      var racks = [cross + 0.4, cross + deep(1) - 0.45];
      racks.forEach(function (z, i) {
        var from = px + (i ? 0.2 : 1.3), long = X - 0.15 - from;
        for (var post = 0; post <= 3; post++) put(0.05, 1.8, 0.5, '#5b6166', from + post * long / 3, 0, z);
        for (var s = 0; s < 3; s++) {
          put(long, 0.04, 0.5, '#5b6166', from + long / 2, 0.15 + s * 0.68, z);
          for (var b = 0; b * 0.55 < long - 0.5; b++) {
            var n = b + s * 3 + i + k;
            put(0.45, 0.25 + (n % 3) * 0.08, 0.4, CARTONS[n % 5], from + 0.3 + b * 0.55, 0.19 + s * 0.68, z);
          }
        }
        solid(from + long / 2, z, long, 0.5, 1.8);
      });
      for (var l = 0; l < 4; l++) {
        thing(0.45, 1.8, 0.45, '#4c6a7d', px + 1.6 + l * 0.48, 0, wallZ(-1) - 0.23);
        put(0.04, 0.14, 0.02, '#d8dcdf', px + 1.76 + l * 0.48, 1.1, wallZ(-1) - 0.46);
      }
      kitchen(X - 1, -1);
      var z = -Z + deep(-1) * 0.42;
      table(1.3, 0.8, mid, z, '#d8d2c4');
      chair(mid - 0.95, z, 0);
      chair(mid + 0.95, z, 0);
      chair(mid, z - 0.7, -1);
    }
    /* on the landing, by the front windows */
    home(['plant', { h: 1.15 }], hall, -X + 0.4, Z - 0.4, -1);
    if (!flat) {
      var bz = Z - 0.28;
      thing(1.1, 0.45, 0.4, '#6b543c', -X + 1.35, 0, bz);
    } else {
      home(['rug', { w: 1.2, d: 1.8, art: theme.rug }], hall, -X + 1.7, cross, 1);
    }

    UF.bakeJobs(jobs, data.rooms, H);
    g.add(merged(fixed));
    glass.forEach(function (pane) { g.add(pane); });
    return g;
  }

  models.shopUpperFloors = { layout: layout, stairs: stairs, build: build };
})();
