/* Real Car — js/world/garden-boundaries.js: what encloses the gardens of the
 * town's houses (city-lots.js): walls, fences and hedges along the side,
 * rear and front lines, a gate on each front path and the drive left open.
 * Built in short pieces, so that a car takes out only what it hits.
 *
 * RC.gardenBoundaries = {
 *   layout   { pieces: [{ x, z, dx, dz, length, style }],   middle, direction
 *              gates: [{ x, z, dx, dz, length, style, id }] }  x, z: hinge
 *   build(root)   the meshes, and the solids car.js and walkers collect
 *   update(dt)    once a frame while playing: the interact key at a gate,
 *                 swinging, falling, and mending what nobody is looking at
 *   hint()        null, or { label: 'Open' | 'Close' } at a gate
 *   hidden(a, b)  m from a towards b to the first standing wall, panel or
 *                 hedge that hides what is behind it, or null
 *   clear()       every piece stands and every gate is shut again
 *   railFell(i, way) tell friends a suburb railing went down (outer-suburb.js)
 *   init()        the LAN messages, for lan/world.js: gates, broken pieces and
 *                 those railings are the same for everybody
 * } */
window.RC = window.RC || {};
RC.gardenBoundaries = (function () {
  'use strict';

  var PIECE = 2.4, LINES = [-500, -400, -300, -200, -100], ARTERIAL = -300;
  var REACH = 1.7, OPEN = 1.75, MEND = 120, UNSEEN = 70;
  /* height, half thickness, the closing speed that breaks it (m/s); opaque
     ones hide what is behind them. Gates are all of bars or pickets, and the
     other styles have gaps to look through. He stands with the middle of his
     head 1.71 m up and crouches with it at 1.09 m: a low brick wall covers him
     only crouched, a tall one or a panel also standing. */
  var STYLES = {
    picket: { h: 1.0, t: 0.06, strength: 2.5, gate: 'picket' },
    rail: { h: 1.1, t: 0.05, strength: 4, gate: 'metal' },
    lowBrick: { h: 1.25, t: 0.13, strength: 6, gate: 'metal', opaque: true },
    lowHedge: { h: 0.9, t: 0.28, strength: 2, gate: 'metal', opaque: true },
    panel: { h: 1.8, t: 0.07, strength: 3, opaque: true },
    brick: { h: 1.8, t: 0.13, strength: 7.5, opaque: true },
    hedge: { h: 1.5, t: 0.32, strength: 3, opaque: true }
  };
  var FRONT = ['picket', 'rail', 'lowBrick', 'lowHedge'];
  var BACK = ['panel', 'panel', 'brick', 'hedge'];

  function hash(text) {
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    return (h ^ (h >>> 13)) >>> 0;
  }

  /* ---- where they run ---- */

  function worldRect(lot, r) {
    var a = lot.toWorld(r.x0, r.z0), b = lot.toWorld(r.x1, r.z1);
    return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) };
  }

  function layout(parcels, data) {
    var homes = parcels.filter(function (p) { return p.built && p.kind !== 'shop' && p.kind !== 'frontage'; });
    var keep = [], runs = [], pieces = [], gates = [];
    parcels.forEach(function (p) {
      keep.push(worldRect(p, p.footprint));
      if (p.drive) keep.push(worldRect(p, p.drive));
    });
    (data.placements || []).forEach(function (p) {
      if (p.model === 'nature.tree') keep.push({ x0: p.x - 0.5, x1: p.x + 0.5, z0: p.z - 0.5, z1: p.z + 0.5 });
    });
    /* not on a road or pavement, not through a house, a drive or a tree */
    function blocked(x0, z0, x1, z1) {
      var ax = Math.min(x0, x1), bx = Math.max(x0, x1), az = Math.min(z0, z1), bz = Math.max(z0, z1);
      var road = LINES.some(function (l) {
        var clear = (l === ARTERIAL ? 8 : 6) + 3;
        return ax < l + clear && bx > l - clear || az < l + clear && bz > l - clear;
      });
      return road || keep.some(function (k) {
        return ax < k.x1 - 0.05 && bx > k.x0 + 0.05 && az < k.z1 - 0.05 && bz > k.z0 + 0.05;
      });
    }
    /* one straight run in the world, less what a neighbour already has */
    function run(a, b, style, lot) {
      var alongX = Math.abs(b.x - a.x) > Math.abs(b.z - a.z);
      var at = alongX ? a.z : a.x;
      var from = alongX ? Math.min(a.x, b.x) : Math.min(a.z, b.z);
      var to = alongX ? Math.max(a.x, b.x) : Math.max(a.z, b.z);
      var free = [[from, to]];
      runs.forEach(function (r) {
        if (r.alongX !== alongX || Math.abs(r.at - at) > 0.75) return;
        free = free.reduce(function (out, f) {
          if (r.to <= f[0] || r.from >= f[1]) out.push(f);
          else {
            if (r.from > f[0]) out.push([f[0], r.from]);
            if (r.to < f[1]) out.push([r.to, f[1]]);
          }
          return out;
        }, []);
      });
      free.forEach(function (f) {
        if (f[1] - f[0] < 0.4) return;
        runs.push({ alongX: alongX, at: at, from: f[0], to: f[1] });
        var n = Math.ceil((f[1] - f[0]) / PIECE - 0.01), len = (f[1] - f[0]) / n;
        for (var i = 0; i < n; i++) {
          var s = f[0] + i * len, e = s + len, m = (s + e) / 2;
          if (blocked(alongX ? s : at - 0.05, alongX ? at - 0.05 : s,
            alongX ? e : at + 0.05, alongX ? at + 0.05 : e)) continue;
          pieces.push({ x: alongX ? m : at, z: alongX ? at : m, dx: alongX ? 1 : 0, dz: alongX ? 0 : 1,
            length: len, style: style, lot: lot });
        }
      });
    }

    homes.forEach(function (lot) {
      var h = hash(lot.id), front = FRONT[h % 4], back = BACK[(h >>> 4) % 4];
      var f = lot.footprint;
      /* the plot in its own frame */
      var left = lot.yard ? lot.yard.x0 : f.x0 - 1.4, right = lot.yard ? lot.yard.x1 : f.x1 + 1.4;
      var rear = lot.yard ? lot.yard.z0 : f.z0, line = lot.path.z1 - 0.3;
      function at(x, z) { return lot.toWorld(x, z); }
      function side(ax, az, bx, bz, style) { run(at(ax, az), at(bx, bz), style, lot.id); }
      side(left, rear, right, rear, back);
      side(left, rear, left, line, back);
      side(right, rear, right, line, back);
      var gate = [lot.path.x0, lot.path.x1];
      var gaps = [gate].concat(lot.drive ? [[lot.drive.x0 - 0.1, right]] : [])
        .sort(function (a, b) { return a[0] - b[0]; });
      var t = left;
      gaps.forEach(function (g) {
        if (g[0] - t > 0.4) side(t, line, g[0], line, front);
        t = Math.max(t, g[1]);
      });
      if (right - t > 0.4) side(t, line, right, line, front);
      var hinge = at(gate[0], line), end = at(gate[1], line);
      var length = gate[1] - gate[0];
      if (!blocked(hinge.x, hinge.z, end.x, end.z)) {
        gates.push({ x: hinge.x, z: hinge.z, dx: (end.x - hinge.x) / length, dz: (end.z - hinge.z) / length,
          /* it swings into the garden */
          inX: at(0, -1).x - lot.x, inZ: at(0, -1).z - lot.z,
          length: length, style: STYLES[front].gate, h: STYLES[front].h, id: lot.id });
      }
    });
    return { pieces: pieces, gates: gates };
  }

  var made = RC.cityLots ? layout(RC.cityLots.parcels, RC.data) : { pieces: [], gates: [] };

  /* ---- what they look like ---- */

  var materials = null;
  function canvasMap(size, draw) {
    if (typeof document === 'undefined') return null;
    var c = document.createElement('canvas');
    c.width = c.height = size;
    var seed = 7, g = c.getContext('2d');
    draw(g, function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; });
    var map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 4;
    return map;
  }

  function surfaces() {
    if (materials) return materials;
    var brick = canvasMap(256, function (g, rnd) {         /* 0.9 m: 12 courses */
      g.fillStyle = '#b9b0a2';
      g.fillRect(0, 0, 256, 256);
      for (var row = 0; row < 12; row++) {
        for (var i = -1; i < 4; i++) {
          var tone = rnd();
          g.fillStyle = 'rgb(' + Math.round(130 + tone * 45) + ',' + Math.round(62 + tone * 28) + ',' +
            Math.round(48 + tone * 18) + ')';
          g.fillRect(i * 64 + (row % 2) * 32 + 2, row * 21.33 + 2, 60, 17.5);
        }
      }
    });
    var leaf = canvasMap(256, function (g, rnd) {          /* 0.8 m of leaves */
      g.fillStyle = '#2f4a22';
      g.fillRect(0, 0, 256, 256);
      var greens = ['#4e7434', '#5f8a3e', '#3d5f2b', '#719a4a', '#456a30'];
      for (var i = 0; i < 1300; i++) {
        g.fillStyle = greens[Math.floor(rnd() * greens.length)];
        g.beginPath();
        g.ellipse(rnd() * 256, rnd() * 256, 3 + rnd() * 5, 2 + rnd() * 3, rnd() * 3.14, 0, 6.3);
        g.fill();
      }
    });
    var weak = !!(RC.core && RC.core.weak);
    function material(map) {
      var o = { vertexColors: true, map: map };
      return weak ? new THREE.MeshLambertMaterial(o) : new THREE.MeshStandardMaterial(o);
    }
    materials = { plain: material(null), brick: material(brick), hedge: material(leaf) };
    materials.wood = materials.plain;
    return materials;
  }

  /* boxes into one set of arrays; u runs along the piece, v up */
  function buffers() { return { position: [], normal: [], uv: [], color: [], index: [] }; }

  var colour = null;
  function box(out, cx, cz, dx, dz, length, y0, y1, half, hex, tile, jitter) {
    colour = (colour || new THREE.Color()).setHex(hex);
    var ax = dx * length / 2, az = dz * length / 2, bx = -dz * half, bz = dx * half;
    function p(a, y, b) { return [cx + a * ax + b * bx, y, cz + a * az + b * bz]; }
    var j = jitter || 0;
    function face(points, nx, ny, nz, uvs, tone) {
      var first = out.position.length / 3;
      for (var i = 0; i < 4; i++) {
        out.position.push.apply(out.position, points[i]);
        out.normal.push(nx, ny, nz);
        out.uv.push(uvs[i][0] / tile, uvs[i][1] / tile);
        out.color.push(colour.r * tone, colour.g * tone, colour.b * tone);
      }
      out.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    var s = (cx * dx + cz * dz) - length / 2, e = s + length, t = j ? (cx + cz) % 1 : 0;
    var top = y1 + j * Math.sin((cx + cz) * 5);
    var along = [[s + t, y0], [e + t, y0], [e + t, top], [s + t, top]];
    face([p(-1, y0, 1), p(1, y0, 1), p(1, top, 1), p(-1, top, 1)], -dz, 0, dx, along, 1);
    face([p(1, y0, -1), p(-1, y0, -1), p(-1, top, -1), p(1, top, -1)], dz, 0, -dx, along, 0.92);
    face([p(-1, top, 1), p(1, top, 1), p(1, top, -1), p(-1, top, -1)], 0, 1, 0,
      [[s, 0], [e, 0], [e, 2 * half], [s, 2 * half]], 1.06);
    var end = [[0, y0], [2 * half, y0], [2 * half, top], [0, top]];
    face([p(1, y0, 1), p(1, y0, -1), p(1, top, -1), p(1, top, 1)], dx, 0, dz, end, 0.85);
    face([p(-1, y0, -1), p(-1, y0, 1), p(-1, top, 1), p(-1, top, -1)], -dx, 0, -dz, end, 0.85);
  }

  /* timber and leaves let a bullet through; brick and iron do not */
  var SOFT = { wood: true, hedge: true };
  var SURFACE = { picket: 'wood', rail: 'plain', metal: 'plain', panel: 'wood',
    lowBrick: 'brick', brick: 'brick', lowHedge: 'hedge', hedge: 'hedge' };

  /* One piece or gate leaf: middle at x, z, running along dx, dz. */
  function shape(out, style, x, z, dx, dz, length, h) {
    var s = STYLES[style], i, n, step;
    h = h || s.h;
    function part(off, len, y0, y1, half, hex, tile, jitter) {
      box(out, x + dx * off, z + dz * off, dx, dz, len, y0, y1, half, hex, tile || 1, jitter);
    }
    if (style === 'brick' || style === 'lowBrick') {
      part(0, length, 0, h - 0.07, 0.11, 0xffffff, 0.9);
      part(0, length, h - 0.07, h, 0.15, 0xe8e2d4, 0.9);
      return;
    }
    if (style === 'hedge' || style === 'lowHedge') {
      part(0, length, 0, h - 0.04, s.t, 0xffffff, 0.8, 0.05);
      return;
    }
    if (style === 'panel') {
      n = Math.max(2, Math.round(length / 0.16));
      step = (length - 0.1) / n;
      for (i = 0; i < n; i++) {
        part(-length / 2 + 0.1 + (i + 0.5) * step, step - 0.008, 0.05, h - 0.08, 0.018,
          i % 3 === 1 ? 0x87674a : i % 3 ? 0x93714f : 0x7c5e43);
      }
      part(0, length, h - 0.08, h - 0.02, 0.04, 0x6d5039);
      part(-length / 2 + 0.05, 0.1, 0, h, 0.055, 0x5f4632);
      return;
    }
    var timber = style === 'picket', paint = timber ? 0xe9e6dc : 0x24272b;
    var pitch = timber ? 0.14 : 0.125, width = timber ? 0.08 : 0.022;
    n = Math.max(2, Math.floor((length - 0.1) / pitch));
    step = (length - 0.1) / n;
    for (i = 0; i < n; i++) {
      part(-length / 2 + 0.1 + (i + 0.5) * step, width, 0.07, h - (timber ? 0.06 : 0.03),
        timber ? 0.012 : 0.011, paint);
    }
    [0.22, h - 0.25].forEach(function (y) { part(0, length, y, y + 0.05, 0.022, paint); });
    part(-length / 2 + 0.05, 0.09, 0, h + 0.05, 0.045, paint);
  }

  function geometry(out) {
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(out.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(out.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(out.color, 3));
    g.setIndex(out.index);
    return g;
  }

  /* ---- in the world ---- */

  var holder = null, chunks = [], states = [], leaves = [], falling = [], broken = [];

  function build(root) {
    if (!made.pieces.length) return;
    var mats = surfaces(), by = {};
    holder = new THREE.Group();
    holder.name = 'garden-boundaries';
    holder.userData.solids = [];
    chunks = []; states = []; leaves = []; falling = []; broken = [];
    made.pieces.forEach(function (p, i) {
      var key = Math.floor(p.x / 100) + ':' + Math.floor(p.z / 100) + ':' + SURFACE[p.style];
      var c = by[key] || (by[key] = { out: buffers(), surface: SURFACE[p.style], parts: 0,
        x: Math.floor(p.x / 100) * 100 + 50, z: Math.floor(p.z / 100) * 100 + 50 });
      var from = c.out.index.length;
      shape(c.out, p.style, p.x, p.z, p.dx, p.dz, p.length);
      var s = { i: i, piece: p, chunk: c, from: from, to: c.out.index.length, down: false, age: 0,
        part: c.parts++ };
      states.push(s);
      var t = STYLES[p.style].t;
      holder.userData.solids.push({ x: p.x, z: p.z,
        hx: p.dx ? p.length / 2 : t, hz: p.dx ? t : p.length / 2,
        gone: function () { return s.down; },
        /* a car or a tank at it: true when it gave way */
        smash: function (speed, wayX, wayZ) {
          if (s.down || speed < STYLES[p.style].strength) return false;
          breakPiece(s, wayX, wayZ);
          /* heard() pushes it (dz, -dx) for 1, which is its -1 side */
          tell([1, s.i, s.side < 0 ? 1 : 0]);
          return true;
        } });
    });
    Object.keys(by).forEach(function (key) {
      var c = by[key];
      c.mesh = new THREE.Mesh(geometry(c.out), mats[c.surface]);
      /* a group for each piece: over sloping land RC.roadMesh.drape swaps
         the geometry for one without an index, and the groups then say
         where each piece's corners went */
      states.forEach(function (s) {
        if (s.chunk === c) c.mesh.geometry.addGroup(s.from, s.to - s.from, 0);
      });
      c.mesh.name = 'garden-run';
      c.mesh.userData.softCover = !!SOFT[c.surface];
      c.mesh.castShadow = c.mesh.receiveShadow = !(RC.core && RC.core.weak);
      holder.add(c.mesh);
      chunks.push(c);
    });
    made.gates.forEach(function (g, i) {
      var out = buffers(), mid = g.length / 2;
      /* built shut along +x of its pivot */
      shape(out, g.style, mid, 0, 1, 0, g.length - 0.04, g.h);
      var pivot = new THREE.Group();
      pivot.position.set(g.x, 0, g.z);
      var shut = Math.atan2(-g.dz, g.dx);
      pivot.rotation.y = shut;
      var mesh = new THREE.Mesh(geometry(out), mats.plain);
      mesh.name = 'garden-gate';
      mesh.userData.softCover = !!SOFT[SURFACE[g.style]];
      pivot.add(mesh);
      holder.add(pivot);
      /* turning +y takes the leaf from (dx, dz) towards (dz, -dx) */
      var turn = g.dz * g.inX - g.dx * g.inZ > 0 ? 1 : -1;
      var leaf = { i: i, gate: g, pivot: pivot, shut: shut, turn: turn, open: 0, want: 0 };
      leaves.push(leaf);
      holder.userData.solids.push({ x: g.x + g.dx * mid, z: g.z + g.dz * mid,
        hx: Math.abs(g.dx) > 0.5 ? mid : 0.05, hz: Math.abs(g.dx) > 0.5 ? 0.05 : mid,
        gone: function () { return leaf.open > 0.8; } });
    });
    root.add(holder);
  }

  /* the piece's triangles in its run shrink to nothing */
  function gap(s) {
    var g = s.chunk.mesh.geometry, part = g.groups[s.part];
    var attribute = g.index || g.attributes.position, size = attribute.itemSize;
    var from = part.start * size, to = from + part.count * size;
    s.filled = { attribute: attribute, from: from, was: attribute.array.slice(from, to) };
    attribute.array.fill(0, from, to);
    attribute.needsUpdate = true;
  }

  function breakPiece(s, wayX, wayZ) {
    var c = s.chunk, p = s.piece;
    s.down = true;
    s.age = 0;
    s.side = p.dx * wayZ - p.dz * wayX < 0 ? -1 : 1;
    gap(s);
    /* the same piece on its own, tipping over at its foot */
    var out = buffers();
    shape(out, p.style, 0, 0, p.dx, p.dz, p.length);
    var fallen = new THREE.Mesh(geometry(out), surfaces()[c.surface]);
    var land = RC.roadProfile;
    fallen.position.set(p.x, land && land.ready ? land.groundAt(p.x, p.z) : 0, p.z);
    fallen.userData.softCover = !!SOFT[c.surface];
    holder.add(fallen);
    s.fallen = fallen;
    s.way = { axis: new THREE.Vector3(p.dx, 0, p.dz), angle: s.side * 1.45, t: 0 };
    falling.push(s);
    broken.push(s);
    /* not heard from across town */
    var me = RC.player && RC.player.state && RC.player.state.pos;
    if (RC.audio && RC.audio.crash && (!me || Math.hypot(p.x - me.x, p.z - me.z) < 60)) RC.audio.crash(0.3);
  }

  function mend(s) {
    s.filled.attribute.array.set(s.filled.was, s.filled.from);
    s.filled.attribute.needsUpdate = true;
    holder.remove(s.fallen);
    s.fallen.geometry.dispose();
    s.down = false;
    broken.splice(broken.indexOf(s), 1);
    falling = falling.filter(function (f) { return f !== s; });
  }

  function clear() {
    while (broken.length) mend(broken[0]);
    leaves.forEach(function (l) {
      l.open = l.want = 0;
      l.pivot.rotation.y = l.shut;
    });
    prev = false;
  }

  /* ---- what hides ---- */

  function hidden(a, b) {
    var x0 = Math.min(a.x, b.x) - 2, x1 = Math.max(a.x, b.x) + 2;
    var z0 = Math.min(a.z, b.z) - 2, z1 = Math.max(a.z, b.z) + 2;
    var best = null;
    made.pieces.forEach(function (p, i) {
      var style = STYLES[p.style];
      if (p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1 || !style.opaque || states[i] && states[i].down) return;
      /* where the line of sight crosses the piece's own line */
      var from = (a.x - p.x) * -p.dz + (a.z - p.z) * p.dx;
      var to = (b.x - p.x) * -p.dz + (b.z - p.z) * p.dx;
      if (from * to >= 0) return;
      var f = from / (from - to);
      var along = (a.x + (b.x - a.x) * f - p.x) * p.dx + (a.z + (b.z - a.z) * f - p.z) * p.dz;
      if (Math.abs(along) > p.length / 2 || a.y + (b.y - a.y) * f > style.h) return;
      var far = f * Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      if (best === null || far < best) best = far;
    });
    return best;
  }

  /* ---- the gates ---- */

  var prev = false, hintEl = null;

  function playing() { return !RC.app || RC.app.getState() === 'play'; }

  function at(leaf) {
    return { x: leaf.gate.x + leaf.gate.dx * leaf.gate.length / 2,
      z: leaf.gate.z + leaf.gate.dz * leaf.gate.length / 2 };
  }

  function near() {
    var ps = RC.player && RC.player.state;
    if (!holder || !ps || ps.mode !== 'foot' || !playing() || RC.player.down ||
        (RC.arrest && RC.arrest.active)) return null;
    var best = null, reach = REACH;
    leaves.forEach(function (l) {
      var m = at(l), d = Math.hypot(m.x - ps.pos.x, m.z - ps.pos.z);
      if (d < reach) { reach = d; best = l; }
    });
    return best;
  }

  function hint() {
    var l = near();
    return l ? { label: l.want ? 'Close' : 'Open' } : null;
  }

  function show(text) {
    if (typeof document === 'undefined' || !document.body) return;
    if (!hintEl) {
      if (!text) return;
      hintEl = document.createElement('div');
      hintEl.id = 'gate-hint';
      hintEl.style.cssText = 'position:fixed;left:50%;bottom:22%;transform:translateX(-50%);' +
        'padding:6px 14px;border-radius:8px;background:rgba(12,16,24,.78);color:#fff;' +
        'font:600 15px system-ui,sans-serif;pointer-events:none;z-index:30';
      document.body.appendChild(hintEl);
    }
    if (hintEl.textContent !== text) hintEl.textContent = text;
    hintEl.style.display = text ? '' : 'none';
  }

  function toggle(leaf) {
    var ps = RC.player.state, m = at(leaf);
    /* not shut on himself */
    if (leaf.want && Math.hypot(m.x - ps.pos.x, m.z - ps.pos.z) < 0.5) return;
    leaf.want = leaf.want ? 0 : 1;
    tell([0, leaf.i, leaf.want]);
  }

  function update(dt) {
    /* a few a frame: a guest takes no more than so many a second */
    for (var n = 0; n < 2 && due.length; n++) RC.lan.send('garden', due[0][1], due.shift()[0]);
    if (!holder) return;
    var keys = RC.core && RC.core.input && RC.core.input.keys;
    var map = RC.data.inputMap && RC.data.inputMap.keys;
    var code = map && map.interact && map.interact[0] || 'KeyE';
    var down = !!(keys && keys[code]);
    var leaf = near();
    /* the key's other uses come first */
    var taken = leaf && [RC.burglary, RC.garage, RC.fenceShop, RC.dealership].some(function (m) {
      return m && m.hint && m.hint();
    });
    if (down && !prev && leaf && !taken) toggle(leaf);
    prev = down;
    /* a touch screen played with the keyboard shows no buttons (keys-play) */
    var phone = RC.player && RC.player.touch && RC.player.touch() &&
      !(typeof document !== 'undefined' && document.body &&
        document.body.classList.contains('keys-play'));
    show(leaf && !taken && !phone ? code.replace('Key', '') + ' · ' + (leaf.want ? 'Close' : 'Open') + ' gate' : '');

    leaves.forEach(function (l) {
      if (l.open === l.want) return;
      l.open = l.want ? Math.min(1, l.open + dt * 2) : Math.max(0, l.open - dt * 2);
      l.pivot.rotation.y = l.shut + l.turn * OPEN * l.open;
    });
    falling = falling.filter(function (s) {
      s.way.t = Math.min(1, s.way.t + dt / 0.6);
      s.fallen.quaternion.setFromAxisAngle(s.way.axis, s.way.angle * s.way.t * s.way.t);
      return s.way.t < 1;
    });

    var eye = RC.player && RC.player.state && RC.player.state.pos;
    if (!eye) return;
    chunks.forEach(function (c) { c.mesh.visible = Math.hypot(c.x - eye.x, c.z - eye.z) < 260; });
    leaves.forEach(function (l) {
      l.pivot.visible = Math.abs(l.gate.x - eye.x) < 120 && Math.abs(l.gate.z - eye.z) < 120;
    });
    if (RC.lan && RC.lan.role === 'guest') return;         /* the host mends */
    /* nobody looking: neither he nor, in a LAN game, a friend */
    var eyes = [eye].concat(RC.lanPopulation ? RC.lanPopulation.watchers() : []);
    function unseen(p) {
      return eyes.every(function (e) { return Math.hypot(p.x - e.x, p.z - e.z) > UNSEEN; });
    }
    for (var i = broken.length - 1; i >= 0; i--) {
      var s = broken[i];
      s.age += dt;
      if (s.age > MEND && unseen(s.piece)) {
        tell([2, s.i, 0]);
        mend(s);
      }
    }
  }

  /* ---- friends ---- */

  /* [0, gate, open] [1, piece, side it fell to] [2, piece, 0] mended
     [3, suburb railing, side it fell to] */
  function tell(message) {
    if (RC.lan && RC.lan.id) RC.lan.send('garden', message);
  }

  var due = [];                /* [friend, message] still to tell */
  var visiting = false;        /* in another's town */

  function heard(m) {
    if (m[0] === 3) {
      if (RC.models.outerSuburb) RC.models.outerSuburb.lay(m[1], m[2] ? 1 : -1);
      return;
    }
    if (!holder) return;
    if (m[0] === 0) {
      if (leaves[m[1]]) leaves[m[1]].want = m[2];
      return;
    }
    var s = states[m[1]];
    if (!s) return;
    if (m[0] === 1 && !s.down) {
      var way = m[2] ? 1 : -1;
      breakPiece(s, way * s.piece.dz, -way * s.piece.dx);
    } else if (m[0] === 2 && s.down) mend(s);
  }

  /* everything as built, here: before hearing how it is there */
  function wipe() {
    clear();
    if (RC.models && RC.models.outerSuburb) RC.models.outerSuburb.reset();
  }

  /* a newcomer, or one who started over, hears what is open and broken */
  function catchUp(id) {
    if (RC.lan.role !== 'host') return;
    due = due.filter(function (d) { return d[0] !== id; });
    leaves.forEach(function (l) { if (l.want) due.push([id, [0, l.i, 1]]); });
    broken.forEach(function (s) { due.push([id, [1, s.i, s.side < 0 ? 1 : 0]]); });
    var rails = RC.models.outerSuburb ? RC.models.outerSuburb.fallen() : [];
    rails.forEach(function (r) { due.push([id, [3, r[0], r[1] > 0 ? 1 : 0]]); });
  }

  function init() {
    var lan = RC.lan;
    lan.define('garden', { relay: true, valid: function (m) {
      return Array.isArray(m) && m.length === 3 && m.every(Number.isInteger) && m[0] >= 0 && m[0] <= 3 &&
        m[1] >= 0 && m[1] < 20000 && (m[2] === 0 || m[2] === 1) ? m : null;
    } });
    lan.on('garden', heard);
    lan.on('join', catchUp);
    lan.on('again', function (d, from) { catchUp(from); });
    lan.on('fresh', function () { if (lan.role === 'guest') wipe(); });
    lan.on('welcome', function () {
      visiting = true;
      wipe();
    });
    lan.on('end', function () {
      due = [];
      if (visiting) wipe();      /* his own town again */
      visiting = false;
    });
  }

  function railFell(i, way) { tell([3, i, way > 0 ? 1 : 0]); }

  return { layout: made, hidden: hidden, build: build, update: update, hint: hint, clear: clear, railFell: railFell, init: init };
})();
