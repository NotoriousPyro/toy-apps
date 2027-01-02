/* Real Car — js/models/bunker-structure.js: how the army bunker breaks. Its
 * reinforced lining, its roof slabs and its steel doors are parts that wear
 * under a blast as the walls of a house do (building-damage.js), only they
 * hold far more, and a slab comes down once what bears it is mostly gone.
 * Nothing here reaches through the earth: a part is hurt from its open side.
 *
 * RC.models.bunkerStructure = { create(plan, sees), draw(part, dressing) }
 * plan     [{ kind: 'wall', a: [x, z], b: [x, z], y0, y1, n: [x, z], out }
 *           | { kind: 'roof', x0, z0, x1, z1, y }
 *           | { kind: 'door', name, x, z, hx, hz, y1, holds }], in the site's
 *          frame; n: towards the open side, out: it stands in daylight
 * sees     (x, z, x2, z2) -> nothing fixed stands between
 * create   -> { strike({ x, y, z }, radius, joules, skip) -> the parts that
 *               broke, with .wore (any part wore) and .near (a part stood in
 *               reach and in sight, wore or not) on the list; skip(part)
 *               leaves a part alone. broken(part), reset(), worn() }
 * draw     a THREE.Group of what is left where a wall or slab was: broken
 *          concrete round the torn earth, and what fell. dressing is the
 *          material it wears */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.bunkerStructure = (function () {
  'use strict';

  var HOLDS = { wall: 260000, roof: 320000 };  /* J: a house wall is a tenth */
  var SHRUG = 30000;             /* J it takes without harm, as a house does */
  var BEARS = 2.6;               /* m about a slab's middle: the walls under it */
  var OPEN = 0.1;                /* m off a face, on its open side */
  var COVERED = 0.6;             /* m over a face indoors: above is the ground */
  var EARTH = 0x6b5138, BROKEN = 0x85827a, BAR = 0x5a3526;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* the point of a part nearest p, just off its face; null from behind */
  function nearest(part, p) {
    if (part.kind === 'wall') {
      if (!part.out && p.y > part.y1 + COVERED) return null;
      if ((p.x - part.a[0]) * part.n[0] + (p.z - part.a[1]) * part.n[1] <= 0) return null;
      var dx = part.b[0] - part.a[0], dz = part.b[1] - part.a[1];
      var t = clamp(((p.x - part.a[0]) * dx + (p.z - part.a[1]) * dz) / (dx * dx + dz * dz), 0.05, 0.95);
      return { x: part.a[0] + dx * t + part.n[0] * OPEN, y: clamp(p.y, part.y0, part.y1),
        z: part.a[1] + dz * t + part.n[1] * OPEN };
    }
    if (part.kind === 'roof') {
      if (p.y >= part.y) return null;
      return { x: clamp(p.x, part.x0 + OPEN, part.x1 - OPEN), y: part.y,
        z: clamp(p.z, part.z0 + OPEN, part.z1 - OPEN) };
    }
    /* a door, from either side */
    if (p.y > part.y1 + COVERED) return null;
    var x = clamp(p.x, part.x - part.hx, part.x + part.hx), z = clamp(p.z, part.z - part.hz, part.z + part.hz);
    var away = Math.hypot(p.x - x, p.z - z) || 1;
    return { x: x + (p.x - x) / away * OPEN, y: clamp(p.y, 0, part.y1), z: z + (p.z - z) / away * OPEN };
  }

  function middle(part) {
    return part.kind === 'wall' ? { x: (part.a[0] + part.b[0]) / 2, z: (part.a[1] + part.b[1]) / 2 } :
      { x: (part.x0 + part.x1) / 2, z: (part.z0 + part.z1) / 2 };
  }

  function create(plan, sees) {
    var taken = new Map(), gone = new Set();
    var bearing = new Map();
    plan.forEach(function (roof) {
      if (roof.kind !== 'roof') return;
      var m = middle(roof);
      bearing.set(roof, plan.filter(function (w) {
        if (w.kind !== 'wall' || w.out) return false;
        var at = middle(w);
        return Math.hypot(at.x - m.x, at.z - m.z) < BEARS;
      }));
    });

    /* slabs that have lost most of what bore them */
    function settle(broke) {
      bearing.forEach(function (walls, roof) {
        if (gone.has(roof) || walls.length < 2) return;
        var lost = walls.filter(function (w) { return gone.has(w); }).length;
        if (lost * 2 <= walls.length) return;
        gone.add(roof);
        broke.push(roof);
      });
      return broke;
    }

    function strike(p, radius, joules, skip) {
      var broke = [];
      plan.forEach(function (part) {
        if (gone.has(part) || (skip && skip(part))) return;
        var near = nearest(part, p);
        if (!near) return;
        var far = Math.hypot(near.x - p.x, near.y - p.y, near.z - p.z);
        var load = joules * (1 - far / radius) - SHRUG;
        if (load <= 0) {
          /* in reach and in sight, though too light to wear it */
          if (far < radius && !broke.near && sees(p.x, p.z, near.x, near.z)) broke.near = true;
          return;
        }
        if (!sees(p.x, p.z, near.x, near.z)) return;
        broke.near = true;
        var worn = (taken.get(part) || 0) + load;
        taken.set(part, worn);
        broke.wore = true;
        if (worn < (part.holds || HOLDS[part.kind])) return;
        gone.add(part);
        broke.push(part);
      });
      return broke.length ? settle(broke) : broke;
    }

    /* whether lining still stands beside a wall, on the same face: at its a
       end and at its b end */
    function beside(wall) {
      return [wall.a, wall.b].map(function (end) {
        return plan.some(function (w) {
          return w !== wall && w.kind === 'wall' && !gone.has(w) && w.y0 === wall.y0 &&
            w.n[0] === wall.n[0] && w.n[1] === wall.n[1] &&
            [w.a, w.b].some(function (p) { return Math.hypot(p[0] - end[0], p[1] - end[1]) < 0.01; });
        });
      });
    }

    return { strike: strike, beside: beside, broken: function (part) { return gone.has(part); },
      worn: function () { return taken.size > 0; },
      reset: function () { taken.clear(); gone.clear(); } };
  }

  /* ---- what is left ---- */

  function noise(a, b) {
    var n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return n - Math.floor(n);
  }

  /* Each face one colour, shaded by the way it looks: nothing in the bunker
     is lit by lamps once it is broken. */
  function faceted(g, colorOf, shade, seed) {
    var flat = g.index ? g.toNonIndexed() : g;
    flat.computeVertexNormals();
    var n = flat.attributes.position.count, nor = flat.attributes.normal, col = [], color = new THREE.Color();
    for (var i = 0; i < n; i += 3) {
      var look = 0.65 + 0.25 * Math.abs(nor.getY(i)) + 0.1 * Math.abs(nor.getX(i));
      color.setHex(colorOf(i)).multiplyScalar(shade * look * (0.75 + 0.5 * noise(seed + i, 7)));
      for (var k = 0; k < 3; k++) col.push(color.r, color.g, color.b);
    }
    flat.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return flat;
  }

  /* A torn surface over the rectangle at(u, v, deep): its edge stays put, the
     inside goes up to `most` m back. */
  function torn(at, most, seed, shade) {
    var NU = 9, NV = 8, pos = [], uv = [], idx = [];
    for (var j = 0; j <= NV; j++) {
      for (var i = 0; i <= NU; i++) {
        var out = !i || !j || i === NU || j === NV;
        var deep = out ? 0 : most * (0.55 + 0.45 * noise(i + seed, j));
        var jag = out ? 0 : 0.6;
        pos.push.apply(pos, at((i + (noise(j, i + seed) - 0.5) * jag) / NU,
          (j + (noise(i * 3, j + seed) - 0.5) * jag) / NV, deep));
        uv.push(i / 3, j / 3);
      }
    }
    for (j = 0; j < NV; j++) {
      for (i = 0; i < NU; i++) {
        var c = j * (NU + 1) + i, d = c + NU + 1;
        idx.push(c, c + 1, d + 1, c, d + 1, d);
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return faceted(g, function () { return EARTH; }, shade, seed);
  }

  /* one broken block of concrete, or a stub of its steel */
  function lump(w, h, d, hex, shade, seed) {
    var g = new THREE.BoxGeometry(w, h, d), at = g.attributes.position;
    for (var i = 0; i < at.count; i++) {
      /* the corners knocked about, the same at each that meets */
      var k = (at.getX(i) > 0 ? 1 : 0) + (at.getY(i) > 0 ? 2 : 0) + (at.getZ(i) > 0 ? 4 : 0);
      var f = 0.55 + 0.6 * noise(seed, k);
      at.setXYZ(i, at.getX(i) * f, at.getY(i) * f, at.getZ(i) * f);
    }
    return faceted(g, function () { return hex; }, shade, seed);
  }

  /* the loose geometries, each where it was put, as one */
  function joined(pieces) {
    var all = new THREE.BufferGeometry();
    ['position', 'normal', 'uv', 'color'].forEach(function (name) {
      var values = [];
      pieces.forEach(function (p) {
        var own = p.geometry.attributes[name].array;
        for (var i = 0; i < own.length; i++) values.push(own[i]);
      });
      all.setAttribute(name, new THREE.Float32BufferAttribute(values, name === 'uv' ? 2 : 3));
    });
    return all;
  }

  /* One mesh of what is left of a part. beside: as create().beside tells it. */
  function draw(part, material, beside) {
    var pieces = [], shade = part.out ? 1 : 0.6, i, seed;
    function add(geometry) {
      var m = new THREE.Mesh(geometry);
      pieces.push(m);
      return m;
    }
    function done() {
      pieces.forEach(function (p) {
        p.updateMatrix();
        p.geometry.applyMatrix4(p.matrix);
      });
      var mesh = new THREE.Mesh(joined(pieces), material);
      mesh.receiveShadow = true;
      pieces.forEach(function (p) { p.geometry.dispose(); });
      return mesh;
    }
    function drop(x, y, z, size, hex, n) {
      var m = add(lump(size * 1.3, size * 0.6, size, hex, shade, seed + n));
      m.position.set(x, y, z);
      m.rotation.set((noise(n, 1) - 0.5) * 0.9, noise(n, 2) * 6.3, (noise(n, 3) - 0.5) * 0.9);
    }
    /* a rusty bar from the concrete at p, out towards q, bent half way */
    function bar(p, q, n) {
      var from = new THREE.Vector3().fromArray(p), to = new THREE.Vector3().fromArray(q);
      var mid = from.clone().lerp(to, 0.5);
      mid.x += (noise(n, 4) - 0.5) * 0.25;
      mid.y -= 0.1 * noise(n, 5);
      mid.z += (noise(n, 6) - 0.5) * 0.25;
      [[from, mid], [mid, to]].forEach(function (end) {
        var along = end[1].clone().sub(end[0]);
        var m = add(lump(0.035, along.length() * 1.25, 0.035, BAR, 1, seed + n));
        m.position.copy(end[0]).addScaledVector(along, 0.5);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize());
      });
    }
    if (part.kind === 'wall') {
      var dx = part.b[0] - part.a[0], dz = part.b[1] - part.a[1];
      var nx = part.n[0], nz = part.n[1], high = part.y1 - part.y0;
      var turn = Math.atan2(-dz, dx);
      seed = part.a[0] * 7 + part.a[1] * 13;
      var at = function (u, v, deep) {
        return [part.a[0] + dx * u - nx * deep, part.y0 + high * v, part.a[1] + dz * u - nz * deep];
      };
      add(torn(at, 0.5, seed, shade));
      /* the broken edge of the lining that still stands: thin shards lying in
         the tear, and along the ceiling where one is over it */
      var long = Math.hypot(dx, dz);
      function shard(u, v, wide, tall, n) {
        var m = add(lump(wide, tall, 0.08, BROKEN, shade, seed + n));
        m.position.fromArray(at(u, v, 0.05));
        m.rotation.set(0, turn, (noise(n, 8) - 0.5) * 0.35);
      }
      for (i = 0; i < 6; i++) {
        var wide = 0.1 + 0.18 * noise(i, seed), tall = high / 6 * (0.9 + 0.5 * noise(seed, i));
        if (beside[0]) shard(wide / 2 / long, (i + 0.5) / 6, wide, tall, i);
        if (beside[1]) shard(1 - wide / 2 / long, (i + 0.5) / 6, wide, tall, i + 6);
        var deep = 0.08 + 0.14 * noise(i + 5, seed);
        if (!part.out) shard((i + 0.5) / 6, 1 - deep / 2 / high, long / 6 * 1.1, deep, i + 12);
      }
      for (i = 0; i < 16; i++) {
        var u = 0.06 + 0.88 * noise(seed, i), out = 0.1 + 0.7 * noise(i, seed) * noise(i, 3);
        var size = 0.1 + 0.28 * noise(seed + i, 4);
        drop(part.a[0] + dx * u + nx * out, size * 0.2, part.a[1] + dz * u + nz * out, size, BROKEN, i);
      }
      /* the reinforcement, bent out from the edges */
      for (i = 0; i < 4; i++) {
        var side = i % 2, v = 0.2 + 0.2 * i;
        if (beside[side]) bar(at(side, v, 0.08), at(side ? 0.65 : 0.35, v - 0.15 * noise(i, seed), 0.02), i);
      }
      return done();
    }
    var w = part.x1 - part.x0, d = part.z1 - part.z0;
    seed = part.x0 * 7 + part.z0 * 13;
    /* the hole overhead, and the earth and slab that came out of it */
    add(torn(function (u, v, deep) { return [part.x0 + w * u, part.y + deep, part.z0 + d * v]; }, 0.8, seed, shade));
    var heap = Math.min(0.8, part.y * 0.3);
    function rise(u, v) { return 0.03 + heap * Math.sin(Math.PI * clamp(u, 0, 1)) * Math.sin(Math.PI * clamp(v, 0, 1)); }
    add(torn(function (u, v) {
      return [part.x0 + w * u, rise(u, v) * (0.85 + 0.3 * noise(u * 9 + seed, v * 9)), part.z1 - d * v];
    }, 0, seed + 5, shade));
    /* the slab itself, in pieces all over it */
    for (i = 0; i < 26; i++) {
      var pu = 0.08 + 0.84 * noise(seed, i), pv = 0.08 + 0.84 * noise(i, seed);
      var piece = (i < 4 ? 0.6 : 0.16 + 0.22 * noise(i, 9)) * Math.min(1, w);
      drop(part.x0 + w * pu, rise(pu, 1 - pv) + piece * 0.15, part.z0 + d * pv, piece, BROKEN, i);
    }
    for (i = 0; i < 3; i++) {
      var bu = 0.2 + 0.3 * i;
      bar([part.x0 + w * bu, part.y + 0.05, part.z0], [part.x0 + w * bu, part.y - 0.5, part.z0 + d * 0.35], i);
    }
    return done();
  }

  return { create: create, draw: draw };
})();
