/* Real Car — js/models/bank.js: the town's bank branch, one can walk in.
 *
 * RC.models.bank.create() -> THREE.Group, origin on the ground in the
 * middle, front on +Z, metres. userData.size, .entrance, .solids (what
 * stops a car) and .blocks (what stops a walker) as the town reads them.
 *
 * RC.models.bank.update(dt)  doors, roof and damage; once a frame
 * RC.models.bank.loot()      the cash there is to take: [{ id, kind:
 *                            'drawer' | 'vault', position (world), taken }]
 * RC.models.bank.take(id)    true once: that cash leaves the shelf
 * RC.models.bank.vaultDoor() where one stands at the vault door, or null
 * RC.models.bank.reset()     all of it back, doors shut
 * RC.models.bank.vaultLocked whoever runs the robbery may keep it shut */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.bank = (function () {
  'use strict';

  var W = 14, D = 11, H = 4.4, T = 0.3;
  var DOOR = 2.4;              /* width of the way in */
  var COUNTER = -0.4;          /* z of the tellers' counter */
  var GATE = 4.6;              /* x from which one passes the counter */
  var VAULT = { x: -3.6, z: -2.8 };   /* its front wall ends at x, stands at z */
  var TALLEST = 60;            /* m: nothing in town reaches higher */
  var bank = null;

  function material(colour, extra) {
    /* a little light of their own: no lamp in the scene reaches indoors */
    var o = { color: colour, emissive: colour, emissiveIntensity: 0.16 };
    for (var k in extra) o[k] = extra[k];
    return new THREE.MeshLambertMaterial(o);
  }

  /* boxes gathered by material, one mesh for each: cheap to draw */
  function collector() {
    var sets = [];
    function set(mat) {
      for (var i = 0; i < sets.length; i++) if (sets[i].mat === mat) return sets[i];
      sets.push({ mat: mat, list: [] });
      return sets[sets.length - 1];
    }
    function add(mat, geometry, x, y, z, rx, ry, rz) {
      var g = geometry.toNonIndexed();
      geometry.dispose();
      if (rx) g.rotateX(rx);
      if (ry) g.rotateY(ry);
      if (rz) g.rotateZ(rz);
      g.translate(x, y, z);
      set(mat).list.push(g);
    }
    return {
      box: function (mat, w, h, d, x, y, z) { add(mat, new THREE.BoxGeometry(w, h, d), x, y, z); },
      tube: function (mat, r, h, x, y, z, rx, rz) {
        add(mat, new THREE.CylinderGeometry(r, r, h, 16), x, y, z, rx, 0, rz);
      },
      ring: function (mat, r, t, x, y, z) { add(mat, new THREE.TorusGeometry(r, t, 8, 24), x, y, z); },
      into: function (parent, name) {
        sets.forEach(function (s) {
          var merged = new THREE.BufferGeometry();
          ['position', 'normal', 'uv'].forEach(function (key) {
            var size = key === 'uv' ? 2 : 3, total = 0;
            s.list.forEach(function (g) { total += g.attributes[key].array.length; });
            var out = new Float32Array(total), at = 0;
            s.list.forEach(function (g) { out.set(g.attributes[key].array, at); at += g.attributes[key].array.length; });
            merged.setAttribute(key, new THREE.BufferAttribute(out, size));
          });
          s.list.forEach(function (g) { g.dispose(); });
          var mesh = new THREE.Mesh(merged, s.mat);
          mesh.name = name;
          mesh.receiveShadow = true;
          mesh.castShadow = !s.mat.transparent;
          parent.add(mesh);
        });
      }
    };
  }

  function sign(parent, text, w, h, x, y, z, back, ink) {
    var canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = Math.round(512 * h / w);
    var g = canvas.getContext('2d');
    g.fillStyle = back;
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.strokeStyle = ink;
    g.lineWidth = 4;
    g.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
    g.fillStyle = ink;
    g.font = 'bold ' + Math.round(canvas.height * 0.6) + 'px Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, canvas.width / 2, canvas.height / 2 + 2, canvas.width - 40);
    var map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    var mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: map }));
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  /* bundles of notes with their paper bands, about (0, 0, 0) */
  function cash(mats, across, deep, high) {
    var c = collector(), group = new THREE.Group();
    for (var i = 0; i < across; i++) {
      for (var j = 0; j < deep; j++) {
        for (var k = 0; k < high - (i + j) % 2; k++) {
          var x = (i - (across - 1) / 2) * 0.19, z = (j - (deep - 1) / 2) * 0.1, y = 0.022 + k * 0.045;
          c.box(mats.note, 0.17, 0.042, 0.08, x, y, z);
          c.box(mats.band, 0.04, 0.045, 0.083, x, y, z);
        }
      }
    }
    c.into(group, 'bank-cash');
    return group;
  }

  function create() {
    var root = new THREE.Group();
    root.name = 'bank';
    var m = {
      stone: material(0xd8cfba), base: material(0x6f6a61), trim: material(0xf1ead9),
      floor: material(0xb9b2a4), tile: material(0x8f887c), inner: material(0xe6e0d0),
      wood: material(0x6b4427), top: material(0x33363a), brass: material(0xc29a4a),
      steel: material(0x8d949b), dark: material(0x33383e), green: material(0x2f5a46),
      leaf: material(0x3f7a44), pot: material(0x9a5a3a), seat: material(0x7a2f2c),
      roof: material(0x55585a), note: material(0x6f9b6a), band: material(0xf3efe0),
      light: new THREE.MeshBasicMaterial({ color: 0xfff6dd }),
      glass: new THREE.MeshLambertMaterial({ color: 0xa9cfd8, transparent: true, opacity: 0.22,
        depthWrite: false, side: THREE.DoubleSide })
    };
    var c = collector(), front = D / 2, back = -D / 2, i, x;

    /* floor, step and tiles */
    c.box(m.floor, W, 0.08, D, 0, 0.0, 0);
    for (x = -6; x <= 6; x += 2) {
      for (var z = -4.5; z <= 4.5; z += 1.8) c.box(m.tile, 0.9, 0.082, 0.9, x + (Math.round(z / 1.8) % 2 ? 0.9 : 0), 0.0, z);
    }
    c.box(m.base, 4.2, 0.07, 1.3, 0, 0.0, front + 0.65);
    c.box(m.base, 2.6, 0.06, 5, 0, 0.0, front + 3.8);                  /* to the pavement */

    /* side and back walls, plinth outside */
    [-1, 1].forEach(function (s) {
      c.box(m.stone, T, H, D, s * (W / 2 - T / 2), H / 2, 0);
      c.box(m.base, T + 0.08, 0.6, D + 0.08, s * (W / 2 - T / 2), 0.3, 0);
      /* windows painted to the side: dark panes in pale frames */
      [-2.6, 2.2].forEach(function (at) {
        c.box(m.trim, 0.06, 1.9, 2.1, s * (W / 2 + 0.02), 2.2, at);
        c.box(m.dark, 0.08, 1.66, 1.86, s * (W / 2 + 0.03), 2.2, at);
        c.box(m.trim, 0.1, 1.66, 0.08, s * (W / 2 + 0.04), 2.2, at);
      });
    });
    c.box(m.stone, W, H, T, 0, H / 2, back + T / 2);
    c.box(m.base, W + 0.08, 0.6, T + 0.08, 0, 0.3, back + T / 2);

    /* the front: two shop windows and the doorway */
    var fz = front - T / 2;
    [-1, 1].forEach(function (s) {
      c.box(m.stone, 1.0, H, T, s * (W / 2 - 0.5), H / 2, fz);          /* corner */
      c.box(m.stone, 1.0, H, T, s * (DOOR / 2 + 0.5), H / 2, fz);       /* by the door */
      var mid = s * (DOOR / 2 + 1 + (W / 2 - 1 - DOOR / 2 - 1) / 2), wide = W / 2 - 2 - DOOR / 2;
      c.box(m.stone, wide, 0.8, T, mid, 0.4, fz);
      c.box(m.base, wide, 0.6, T + 0.08, mid, 0.3, fz);
      c.box(m.stone, wide, H - 3.2, T, mid, 3.2 + (H - 3.2) / 2, fz);
      c.box(m.glass, wide, 2.4, 0.04, mid, 2.0, fz);
      c.box(m.trim, wide + 0.1, 0.12, T + 0.14, mid, 0.82, fz);
      c.box(m.dark, 0.07, 2.4, 0.09, mid, 2.0, fz);
      c.box(m.dark, wide, 0.07, 0.09, mid, 2.6, fz);
      /* columns */
      c.box(m.trim, 0.55, 0.3, 0.45, s * (DOOR / 2 + 0.5), 0.15, front + 0.14);
      c.tube(m.trim, 0.19, 3.0, s * (DOOR / 2 + 0.5), 1.8, front + 0.14);
      c.box(m.trim, 0.55, 0.2, 0.45, s * (DOOR / 2 + 0.5), 3.38, front + 0.14);
    });
    c.box(m.stone, DOOR, H - 2.75, T, 0, 2.75 + (H - 2.75) / 2, fz);
    c.box(m.trim, DOOR + 0.2, 0.14, T + 0.1, 0, 2.75, fz);
    c.box(m.trim, W + 0.3, 0.22, 0.7, 0, 3.6, front);                  /* cornice */
    /* an automatic teller beside the door, outside */
    var atm = W / 2 - 0.5;                                  /* on the corner pier */
    c.box(m.green, 0.86, 1.9, 0.14, atm, 0.95, front + 0.07);
    c.box(m.dark, 0.6, 0.4, 0.05, atm, 1.35, front + 0.15);
    c.box(m.steel, 0.6, 0.06, 0.16, atm, 0.98, front + 0.18);
    c.into(root, 'bank-shell');
    sign(root, 'TOWN BANK', 5.2, 0.62, 0, 4.02, front + 0.02, '#1f3d31', '#e9cf8c');
    sign(root, 'CASH', 0.7, 0.2, atm, 1.7, front + 0.15, '#e9cf8c', '#1f3d31');

    /* roof: hidden from within so that the view can look in */
    var roof = new THREE.Group(), r = collector();
    r.box(m.roof, W + 0.2, 0.25, D + 0.2, 0, H + 0.12, 0);
    [-1, 1].forEach(function (s) {
      r.box(m.trim, W + 0.3, 0.3, 0.25, 0, H + 0.35, s * (D / 2));
      r.box(m.trim, 0.25, 0.3, D + 0.3, s * (W / 2), H + 0.35, 0);
    });
    r.box(m.steel, 1.4, 0.6, 1.1, -3, H + 0.55, -2);
    for (x = -4.5; x <= 4.5; x += 3) {
      r.box(m.light, 1.2, 0.04, 0.3, x, H - 0.02, 2.4);
      r.box(m.light, 1.2, 0.04, 0.3, x, H - 0.02, -2.4);
    }
    r.into(roof, 'bank-roof');
    root.add(roof);

    /* ---- the hall ---- */
    var f = collector();
    /* counter with three tellers' windows */
    var left = -W / 2 + T, long = GATE - left, centre = left + long / 2;
    f.box(m.wood, long, 1.05, 0.55, centre, 0.55, COUNTER);
    f.box(m.top, long + 0.04, 0.07, 0.7, centre, 1.11, COUNTER);
    f.box(m.brass, long, 0.04, 0.02, centre, 0.3, COUNTER + 0.29);
    f.box(m.brass, long, 0.06, 0.06, centre, 2.2, COUNTER);
    for (x = left + 0.05; x <= GATE; x += (long - 0.1) / 6) f.tube(m.brass, 0.025, 1.1, x, 1.66, COUNTER);
    var tellers = [left + long / 6, centre, left + long * 5 / 6];
    tellers.forEach(function (at) {
      f.box(m.glass, long / 3 - 0.55, 0.85, 0.025, at, 1.78, COUNTER);
      f.box(m.brass, 0.5, 0.012, 0.24, at, 1.15, COUNTER + 0.14);
      /* her side: screen, keys, the open drawer and a chair */
      f.box(m.dark, 0.5, 0.32, 0.04, at + 0.55, 1.38, COUNTER - 0.14);
      f.box(m.dark, 0.4, 0.02, 0.14, at + 0.55, 1.16, COUNTER - 0.28);
      f.box(m.wood, 0.7, 0.03, 0.34, at, 0.86, COUNTER - 0.42);
      [-0.34, 0, 0.34].forEach(function (dx) { f.box(m.wood, 0.02, 0.09, 0.34, at + dx, 0.9, COUNTER - 0.42); });
      f.box(m.seat, 0.48, 0.09, 0.46, at, 0.52, COUNTER - 1.15);
      f.box(m.seat, 0.48, 0.55, 0.08, at, 0.86, COUNTER - 1.36);
      f.tube(m.steel, 0.04, 0.5, at, 0.25, COUNTER - 1.15);
    });
    /* customers: benches, a table with slips, queue posts, plants */
    [-1, 1].forEach(function (s) {
      f.box(m.seat, 0.55, 0.14, 2.2, s * (W / 2 - 0.75), 0.46, 2.6);
      f.box(m.seat, 0.12, 0.55, 2.2, s * (W / 2 - 0.45), 0.8, 2.6);
      [-0.95, 0.95].forEach(function (dz) { f.box(m.dark, 0.5, 0.4, 0.08, s * (W / 2 - 0.75), 0.2, 2.6 + dz); });
      f.tube(m.pot, 0.26, 0.5, s * (W / 2 - 0.8), 0.29, front - 0.9);
      f.tube(m.leaf, 0.34, 0.5, s * (W / 2 - 0.8), 0.9, front - 0.9);
      f.tube(m.leaf, 0.2, 0.4, s * (W / 2 - 0.8), 1.3, front - 0.9);
    });
    f.box(m.wood, 1.3, 0.07, 0.6, -3.4, 1.05, 3.6);
    f.tube(m.steel, 0.06, 1.0, -3.4, 0.53, 3.6);
    f.box(m.band, 0.22, 0.02, 0.3, -3.7, 1.1, 3.6);
    f.box(m.band, 0.22, 0.02, 0.3, -3.2, 1.1, 3.55);
    [0.4, 1.7, 3.0].forEach(function (at) {
      [2.4].forEach(function (px) {
        f.tube(m.brass, 0.03, 0.95, px, 0.52, at);
        f.tube(m.brass, 0.14, 0.04, px, 0.06, at);
      });
    });
    f.box(m.seat, 0.05, 0.07, 2.6, 2.4, 0.9, 1.7);
    /* manager's desk behind the counter */
    f.box(m.wood, 1.6, 0.07, 0.8, 4.4, 0.78, -3.9);
    [-0.7, 0.7].forEach(function (dx) { f.box(m.wood, 0.1, 0.75, 0.7, 4.4 + dx, 0.38, -3.9); });
    f.box(m.dark, 0.55, 0.35, 0.05, 4.2, 1.02, -4.0);
    f.box(m.seat, 0.55, 0.9, 0.1, 4.4, 0.75, -4.7);
    for (i = 0; i < 4; i++) f.box(m.steel, 0.55, 1.35, 0.55, 1.2 + i * 0.6, 0.72, back + T + 0.3);

    /* ---- the vault: a strong room in the back left corner ---- */
    var side = VAULT.x, wall = VAULT.z, gap0 = -5.6, gap1 = -4.2;
    f.box(m.steel, 0.3, 3.0, wall - back - T, side, 1.5, (wall + back + T) / 2);
    f.box(m.steel, gap0 - left, 3.0, 0.3, (left + gap0) / 2, 1.5, wall);
    f.box(m.steel, side - gap1, 3.0, 0.3, (side + gap1) / 2, 1.5, wall);
    f.box(m.steel, gap1 - gap0, 0.6, 0.3, (gap0 + gap1) / 2, 2.7, wall);
    f.box(m.steel, side - left, 0.16, wall - back - T, (left + side) / 2, 3.05, (wall + back + T) / 2);
    /* deposit boxes on its walls, shelves for the money */
    for (i = 0; i < 6; i++) {
      for (var k = 0; k < 4; k++) {
        f.box(m.brass, 0.05, 0.24, 0.3, left + 0.04, 1.2 + k * 0.28, back + T + 0.35 + i * 0.34);
        f.box(m.dark, 0.06, 0.03, 0.06, left + 0.07, 1.2 + k * 0.28, back + T + 0.35 + i * 0.34);
      }
    }
    f.box(m.dark, 2.0, 0.05, 0.6, -5, 0.9, back + T + 0.32);
    f.box(m.dark, 2.0, 0.05, 0.6, -5, 1.45, back + T + 0.32);
    [-6, -4].forEach(function (px) { f.box(m.dark, 0.06, 1.5, 0.6, px, 0.75, back + T + 0.32); });
    f.into(root, 'bank-fittings');
    sign(root, 'TELLERS', 1.7, 0.3, centre, 2.55, COUNTER + 0.04, '#1f3d31', '#e9cf8c');
    sign(root, 'VAULT', 0.9, 0.22, (gap0 + gap1) / 2, 2.72, wall + 0.16, '#33383e', '#e9cf8c');

    /* the round door, hung on its left */
    var vault = new THREE.Group(), v = collector(), radius = 0.85;
    v.tube(m.steel, radius, 0.22, radius, 0, 0, Math.PI / 2);
    v.ring(m.dark, radius * 0.8, 0.04, radius, 0, 0.12);
    v.ring(m.brass, 0.28, 0.035, radius, 0, 0.2);
    for (i = 0; i < 3; i++) {
      v.box(m.brass, 0.56, 0.05, 0.05, radius, 0, 0.2);
      v.box(m.brass, 0.05, 0.56, 0.05, radius, 0, 0.2);
    }
    for (i = 0; i < 8; i++) {
      v.tube(m.dark, 0.05, 0.06, radius + Math.cos(i * Math.PI / 4) * radius * 0.9,
        Math.sin(i * Math.PI / 4) * radius * 0.9, 0.13, Math.PI / 2);
    }
    v.into(vault, 'bank-vault-door');
    vault.position.set((gap0 + gap1) / 2 - radius, 1.2, wall + 0.27);
    root.add(vault);

    /* glass doors that draw apart */
    var leaves = [-1, 1].map(function (s) {
      var leaf = new THREE.Group(), l = collector(), w = DOOR / 2;
      l.box(m.glass, w - 0.1, 2.55, 0.03, 0, 1.33, 0);
      [-1, 1].forEach(function (e) { l.box(m.dark, 0.07, 2.66, 0.07, e * (w / 2 - 0.035), 1.37, 0); });
      l.box(m.dark, w, 0.12, 0.07, 0, 0.11, 0);
      l.box(m.dark, w, 0.08, 0.07, 0, 2.66, 0);
      l.tube(m.brass, 0.022, 0.6, -s * (w / 2 - 0.16), 1.15, 0.07);
      l.into(leaf, 'bank-door');
      leaf.position.set(s * w / 2, 0, front - T - 0.04);
      leaf.userData.home = leaf.position.x;
      leaf.userData.way = s;
      root.add(leaf);
      return leaf;
    });

    /* ---- the money ---- */
    var loot = [];
    function pile(id, kind, x, y, z, across, deep, high) {
      var mesh = cash(m, across, deep, high);
      mesh.position.set(x, y, z);
      root.add(mesh);
      loot.push({ id: id, kind: kind, mesh: mesh, taken: false });
    }
    tellers.forEach(function (at, n) { pile('drawer-' + (n + 1), 'drawer', at, 0.875, COUNTER - 0.42, 3, 2, 2); });
    pile('vault-1', 'vault', -5.45, 0.93, back + T + 0.32, 4, 4, 4);
    pile('vault-2', 'vault', -4.55, 0.93, back + T + 0.32, 4, 4, 3);
    pile('vault-3', 'vault', -5.0, 1.48, back + T + 0.32, 6, 3, 3);

    /* ---- what is solid ---- */
    function block(x0, x1, z0, z1) {
      return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2 };
    }
    var shell = [
      block(-W / 2, -W / 2 + T, back, front), block(W / 2 - T, W / 2, back, front),
      block(-W / 2, W / 2, back, back + T),
      block(-W / 2, -DOOR / 2, front - T, front), block(DOOR / 2, W / 2, front - T, front)
    ];
    var inside = [
      block(left, GATE, COUNTER - 0.3, COUNTER + 0.32),
      block(side - 0.15, side + 0.15, back + T, wall + 0.15),
      block(left, gap0, wall - 0.15, wall + 0.15), block(gap1, side, wall - 0.15, wall + 0.15),
      block(W / 2 - 1.05, W / 2 - T, 1.5, 3.7), block(-W / 2 + T, -W / 2 + 1.05, 1.5, 3.7),
      block(3.6, 5.2, -4.3, -3.5), block(-4.05, -2.75, 3.3, 3.9),
      /* the queue rope, the cabinets and the plant pots */
      block(2.3, 2.5, 0.26, 3.14), block(0.92, 3.28, back + T, back + T + 0.58),
      block(W / 2 - 1.06, W / 2 - 0.54, front - 1.16, front - 0.64),
      block(-W / 2 + 0.54, -W / 2 + 1.06, front - 1.16, front - 0.64),
      /* the manager's chair, the money shelves in the vault */
      block(4.12, 4.68, -4.75, -4.65), block(-6.05, -3.95, back + T, back + T + 0.62)
    ].concat(tellers.map(function (at) {
      /* a teller's chair by its back only, so one still gets along the counter */
      return block(at - 0.24, at + 0.24, COUNTER - 1.36, COUNTER - 1.2);
    }));
    var shut = block(gap0, gap1, wall - 0.15, wall + 0.15);

    root.userData.size = { x: W, z: D, height: H + 0.5 };
    root.userData.doorSide = '+z';
    root.userData.entrance = new THREE.Vector3(0, 0, front + 1.3);
    root.userData.solids = shell;
    if (RC.businessParts) RC.businessParts.attach(root, 'bank');
    var parts = { solids: shell.slice(), root: root, roof: roof, leaves: leaves, vault: vault, loot: loot,
      walls: shell.concat(inside), shut: shut, open: 0, swing: 0, stamp: 0, ruined: false };
    root.userData.blocks = parts.walls.concat([shut]);
    root.userData.blockStamp = 0;
    bank = parts;
    return root;
  }

  /* what stops a walker changed: player.js reads it again */
  function walls(closed) {
    bank.root.userData.blocks = closed ? bank.walls.concat([bank.shut]) : bank.walls;
    bank.root.userData.blockStamp = ++bank.stamp;
  }

  function near(x, z, reach) {
    var ps = RC.player && RC.player.state;
    if (!ps || !ps.pos || ps.mode !== 'foot') return false;
    var p = bank.root.worldToLocal(new THREE.Vector3(ps.pos.x, 0, ps.pos.z));
    return Math.hypot(p.x - x, p.z - z) < reach;
  }

  function inside() {
    return !!bank && near(0, 0, 9) && (function () {
      var ps = RC.player.state.pos;
      var p = bank.root.worldToLocal(new THREE.Vector3(ps.x, 0, ps.z));
      return Math.abs(p.x) < W / 2 && p.z < D / 2 && p.z > -D / 2;
    })();
  }

  function update(dt) {
    if (!bank || !bank.root.parent || bank.ruined) return;
    var damage = RC.buildingDamage;
    if (damage && damage.fallen(bank.root)) {
      /* down: the rubble stops people now, and the money is under it */
      bank.ruined = true;
      bank.root.userData.blocks = null;
      bank.root.userData.blockStamp = ++bank.stamp;
      bank.root.userData.solids.length = 0;
      RC.car.refreshObstacles();
      return;
    }
    var open = near(0, D / 2, 2.8) ? Math.min(1, bank.open + dt * 2.5) : Math.max(0, bank.open - dt * 1.6);
    if (open !== bank.open) {
      bank.open = open;
      bank.leaves.forEach(function (leaf) {
        leaf.position.x = leaf.userData.home + leaf.userData.way * open * (DOOR / 2 - 0.12);
      });
    }
    var want = !api.vaultLocked && near((bank.shut.x), VAULT.z + 0.6, 2.2) ? 1 : 0;
    /* once open it stays so: nobody is to be shut in */
    var swing = bank.swing;
    if (want || swing > 0) swing = Math.min(1, swing + dt * 0.9);
    if (swing !== bank.swing) {
      if (bank.swing < 0.6 && swing >= 0.6) walls(false);
      bank.swing = swing;
      bank.vault.rotation.y = -swing * 1.9;
    }
    bank.roof.visible = !inside();
  }

  function loot() {
    if (!bank || bank.ruined) return [];
    bank.root.updateMatrixWorld(true);
    return bank.loot.map(function (l) {
      return { id: l.id, kind: l.kind, taken: l.taken, position: l.mesh.getWorldPosition(new THREE.Vector3()) };
    });
  }

  function take(id) {
    var found = bank && !bank.ruined && bank.loot.find(function (l) { return l.id === id && !l.taken; });
    if (!found) return false;
    found.taken = true;
    found.mesh.visible = false;
    return true;
  }

  function reset() {
    if (!bank) return;
    if (bank.ruined) {
      /* a new round: the town is whole again */
      bank.ruined = false;
      Array.prototype.push.apply(bank.root.userData.solids, bank.solids);
      RC.car.refreshObstacles();
    }
    bank.loot.forEach(function (l) { l.taken = false; l.mesh.visible = true; });
    bank.open = bank.swing = 0;
    bank.leaves.forEach(function (leaf) { leaf.position.x = leaf.userData.home; });
    bank.vault.rotation.y = 0;
    bank.roof.visible = true;
    api.vaultLocked = false;
    walls(true);
  }

  /* For world/indoor-visibility.js: the town shows through the shop windows
     and doors of the front and, with the roof lifted off for the view, over
     the walls. The side windows are painted on. */
  function shelter(eye) {
    if (!bank || bank.ruined) return null;
    var at = bank.root.worldToLocal(eye.clone()), x = W / 2, z = D / 2;
    if (!(Math.abs(at.x) < x - T && Math.abs(at.z) < z - T && at.y > 0 && at.y < H)) return null;
    var openings = [];
    function add(x0, y0, z0, x1, y1, z1) {
      openings.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1))
        .applyMatrix4(bank.root.matrixWorld));
    }
    add(1 - x, 0, z - T, x - 1, 3.2, z);
    if (!bank.roof.visible) {
      [-1, 1].forEach(function (s) {
        add(-x, H, s * z, x, H + TALLEST, s * z);
        add(s * x, H, -z, s * x, H + TALLEST, z);
      });
    }
    return { building: bank.root, keep: [], openings: openings };
  }

  /* where one stands to work at the vault door */
  function vaultDoor() {
    if (!bank || bank.ruined) return null;
    bank.root.updateMatrixWorld(true);
    return bank.root.localToWorld(new THREE.Vector3(bank.shut.x, 1, VAULT.z + 0.6));
  }

  var api = { create: create, update: update, loot: loot, take: take, reset: reset, inside: inside,
    vaultDoor: vaultDoor, shelter: shelter,
    vaultLocked: false };
  return api;
})();
