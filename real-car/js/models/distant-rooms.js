/* Real Car — js/models/distant-rooms.js: the rooms of a house as they are
 * seen through its windows while the furnished ones (interiors.js,
 * upper-rooms.js) are not drawn: the same plans, walls, stairs and furniture
 * in the same places and colours, in plain shapes and without small things.
 *
 * RC.models.distantRooms.create(kind, plan, lofts) -> mesh, one draw call,
 *   in the house's own coordinates
 *   mesh.userData.show(ground, upper) draws all of it, or just the ground
 *   floor, what lies above it, or nothing
 *   lofts   small rooms no plan has, behind a dormer or in the garage:
 *           [{ x, z, y, w, h, d, win: [w, h, sill], garage }], x, z on the wall
 * Every house of a kind shares the shapes. After dark some rooms are lit. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.distantRooms = (function () {
  'use strict';

  var CELL = 1.3;               /* m, how finely light falls over a big face */
  var SMALL = 0.03;             /* m2, the side of a thing too small to make */
  var PICTURES = { screen: '#15191d', laptop: '#2b3036', books: '#5f4636', cover: '#7f8f96', mirror: '#b9c8cc',
    rugA: '#b08a72', rugB: '#8f9a90', rugC: '#a89a80', oven: '#26282a', burners: '#26282a', clock: '#e9e4d8' };
  var LIT = 0.55;               /* the share of rooms with a lamp on */
  var made = {}, material = null;

  function linear(css) { var c = new THREE.Color(css); return [c.r, c.g, c.b]; }

  /* A box, without its thin edges and the side it stands on. */
  function cube(w, h, d, stands) {
    var size = [w, h, d], g = { pos: [], nor: [], idx: [] };
    for (var axis = 0; axis < 3; axis++) {
      for (var s = -1; s <= 1; s += 2) {
        var u = (axis + 1) % 3, v = (axis + 2) % 3;
        if (Math.min(size[u], size[v]) < 0.03 || (stands && axis === 1 && s < 0)) continue;
        var nu = Math.ceil(size[u] / CELL), nv = Math.ceil(size[v] / CELL), base = g.pos.length / 3;
        for (var j = 0; j <= nv; j++) {
          for (var i = 0; i <= nu; i++) {
            var p = [0, 0, 0], n = [0, 0, 0];
            p[axis] = s * size[axis] / 2;
            p[u] = (i / nu - 0.5) * size[u];
            p[v] = (j / nv - 0.5) * size[v];
            n[axis] = s;
            g.pos.push(p[0], p[1], p[2]);
            g.nor.push(n[0], n[1], n[2]);
            if (!i || !j) continue;
            var c = base + j * (nu + 1) + i, a = c - nu - 2, b = a + 1, e = c - 1;
            if (s > 0) g.idx.push(a, b, c, a, c, e); else g.idx.push(a, c, b, a, e, c);
          }
        }
      }
    }
    return g;
  }

  /* The workshop of interiors.js, making plain shapes instead. */
  function workshop() {
    var s = new RC.models.interiors.Shop();
    s.coarse = CELL;
    s.lamps = [];
    s.put = function (g, x, y, z, o, css) {
      var m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(o.rx || 0, o.ry || 0, o.rz || 0)).setPosition(x, y, z);
      m.premultiply(s.stack[s.stack.length - 1]);
      var turn = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3(), pos = [], nor = [];
      for (var i = 0; i < g.pos.length; i += 3) {
        v.fromArray(g.pos, i).applyMatrix4(m).toArray(pos, i);
        v.fromArray(g.nor, i).applyMatrix3(turn).normalize().toArray(nor, i);
      }
      s.parts.push({ pos: pos, nor: nor, idx: g.idx, css: linear(css || o.css || '#ffffff'), glow: o.glow || 0 });
    };
    function small(w, h, d) {
      var a = [w, h, d].sort(function (p, q) { return p - q; });
      /* so are mouldings, spindles and legs, however long */
      return a[1] * a[2] < SMALL || (a[0] < 0.05 && a[1] < 0.13);
    }
    s.box = function (w, h, d, x, y, z, o) {
      if (!small(w, h, d)) s.put(cube(w, h, d, y < 0.02 && y > -0.02), x, y + h / 2, z, o);
    };
    s.cyl = function (r0, r1, h, x, y, z, o) {
      if (!small(2 * r0, h, 2 * r0)) s.three(new THREE.CylinderGeometry(r1, r0, h, 6), x, y + h / 2, z, o);
    };
    s.ball = function (r, x, y, z, o) {
      if (r * r * 4 < SMALL) return;
      var g = new THREE.SphereGeometry(r, 6, 4);
      s.three(g.scale(o.sx || 1, o.sy || 1, o.sz || 1), x, y, z, o);
    };
    s.lathe = function (points, x, y, z, o) {
      var wide = Math.max.apply(null, points.map(function (p) { return p[0]; }));
      var high = points.map(function (p) { return p[1]; }), low = Math.min.apply(null, high);
      s.cyl(wide * 0.75, wide, Math.max.apply(null, high) - low, x, y + low, z, o);
    };
    s.pic = function (w, h, x, y, z, art, o) {
      if (!small(w, h, 0.03)) s.three(new THREE.PlaneGeometry(w, h), x, y, z, o || {}, PICTURES[art] || '#9aa9a6');
    };
    s.three = function (geo, x, y, z, o, css) {
      s.put({ pos: geo.attributes.position.array, nor: geo.attributes.normal.array, idx: geo.index.array }, x, y, z, o, css);
    };
    /* flat fields and leaves as they are, anything finer as its box */
    s.add = function (g, x, y, z, o) {
      var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (var i = 0; i < g.pos.length; i++) {
        lo[i % 3] = Math.min(lo[i % 3], g.pos[i]);
        hi[i % 3] = Math.max(hi[i % 3], g.pos[i]);
      }
      var size = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
      if (small(size[0], size[1], size[2])) return;
      var css = o.art && PICTURES[o.art];
      /* a leaf: two points and its middle, from both sides */
      if (g.pos.length === 54) g = { pos: g.pos, nor: g.nor, idx: [1, 9, 11, 9, 16, 11, 1, 11, 9, 9, 11, 16] };
      var flat = Math.min(size[0], size[1], size[2]) < 0.001 || g.pos.length <= 54;
      if (flat) return s.put(g, x, y, z, o, css);
      var box = cube(size[0], size[1], size[2]);
      for (i = 0; i < box.pos.length; i++) box.pos[i] += (lo[i % 3] + hi[i % 3]) / 2;
      s.put(box, x, y, z, o, css);
    };
    return s;
  }

  /* Light on the parts, and which rooms have a lamp on tonight. Heights are
     above the floor of the storey, which lies at y in the house. */
  /* the slow part, so it can be left and taken up between any two pieces */
  function* lit(parts, rooms, y, random) {
    rooms.forEach(function (r) { r.on = !random || random() < LIT; });
    for (var n = 0; n < parts.length; n++) {
      var p = parts[n];
      RC.models.interiors.light(p, rooms);
      for (var i = 0; i < p.pos.length; i += 3) {
        /* never black: a curtain's back has the street's light on it */
        for (var c = 0; c < 3; c++) p.day[i + c] = Math.max(p.day[i + c], p.css[c] * 0.2);
        var room = RC.models.interiors.roomAt(rooms, p.pos[i] + p.nor[i] * 0.05, p.pos[i + 2] + p.nor[i + 2] * 0.05);
        if (!room.on) {
          p.lamp[i] = p.css[0] * 0.011;
          p.lamp[i + 1] = p.css[1] * 0.014;
          p.lamp[i + 2] = p.css[2] * 0.02;
        }
        p.pos[i + 1] += y;
      }
      yield;
    }
    return parts;
  }

  function room(x0, z0, x1, z1) {
    return { x0: x0, z0: z0, x1: x1, z1: z1, windows: [], lamps: [], blockers: [], bright: 1, lit: 1 };
  }

  /* daylight comes in at four places of a window */
  function opening(r, x, z, w, h, sill, nx, nz) {
    var p = [];
    [[-0.25, 0.3], [0.25, 0.3], [-0.25, 0.75], [0.25, 0.75]].forEach(function (k) {
      p.push([x + nz * k[0] * w, sill + h * k[1], z - nx * k[0] * w]);
    });
    r.windows.push({ p: p, n: [-nx, -nz], area: w * h });
  }

  /* One storey of a street house, from the parts of its real rooms. */
  function* storey(plan, k) {
    var X = plan.outline[1][0], Z = plan.front.z, s = workshop();
    var up = RC.models.upperRooms.build(plan, k, function (x, y, z, w, h, d, css, round) {
      /* nobody sees the seams of the boards, or what lies in the facade */
      if (h < 0.004 && y < 0.02) return;
      var x0 = Math.max(x - w / 2, 0.1 - X), x1 = Math.min(x + w / 2, X - 0.1);
      var z0 = Math.max(z - d / 2, 0.1 - Z), z1 = Math.min(z + d / 2, Z - 0.1);
      if (x1 - x0 < 0.001 || z1 - z0 < 0.001) return;
      if (round) return w * d > SMALL ? s.ball(0.5, x, y + h / 2, z, { sx: w, sy: h, sz: d, css: css }) : null;
      s.box(x1 - x0, h, z1 - z0, (x0 + x1) / 2, y, (z0 + z1) / 2, { css: css });
    });
    up.children.forEach(function (o) {
      o.updateMatrix();
      if (o.userData.item) RC.models.interiors.piece(o.userData.item, s, o.matrix);
    });
    var data = up.userData;
    var rooms = data.rooms.map(function (r) {
      var out = room(r.x0, r.z0, r.x1, r.z1);
      out.bright = 0.45;          /* pale rooms: from outside they lie in the shade */
      out.lamps = r.lamps;
      return out;
    });
    data.windows.forEach(function (w) {
      var side = Math.abs(w[0]) > X - 0.01, nx = side ? Math.sign(w[0]) : 0, nz = side ? 0 : Math.sign(w[1]);
      opening(RC.models.interiors.roomAt(rooms, w[0], w[1]), w[0], w[1], w[2] / 3, w[3], w[4], nx, nz);
    });
    return yield* lit(s.parts, rooms, data.floorY);
  }

  /* A room under the roof, or the garage: what the pane shows of it. */
  function* loft(o, random) {
    var s = workshop(), z1 = o.z - 0.1, z0 = o.z - o.d, w = o.w, mid = (z0 + z1) / 2, d = z1 - z0;
    var wall = { css: o.garage ? '#cfc9bd' : '#ddd3bf' }, wood = { css: '#8d6a48' };
    s.box(w, 0.04, d, o.x, -0.04, mid, { css: o.garage ? '#8e8a83' : '#a47a52' });
    s.box(w, 0.04, d, o.x, o.h, mid, { css: '#efe9dc' });
    s.box(w, o.h, 0.04, o.x, 0, z0 - 0.02, wall);
    [-1, 1].forEach(function (k) { s.box(0.04, o.h, d, o.x + k * (w / 2 + 0.02), 0, mid, wall); });
    if (o.garage) {
      [0.5, 1.15, 1.8].forEach(function (y) { s.box(w - 0.3, 0.05, 0.5, o.x, y, z0 + 0.26, wood); });
      [[-1.05, 0.6, '#9a4a38'], [-0.35, 0.5, '#4f6f86'], [0.4, 0.55, '#c2a05a'], [1.05, 0.45, '#5d6b58']].forEach(function (b) {
        s.box(b[1], 0.36, 0.4, o.x + b[0], 1.2, z0 + 0.27, { css: b[2] });
        s.box(b[1] * 0.8, 0.3, 0.36, o.x - b[0], 1.85, z0 + 0.27, { css: b[2] });
      });
    } else {
      s.box(w * 0.5, 0.42, 0.45, o.x - w * 0.2, 0, z0 + 0.3, wood);
      s.box(w * 0.4, 0.3, 0.4, o.x - w * 0.18, 0.42, z0 + 0.3, { css: '#c9b48a' });
      s.box(0.3, o.h * 0.75, 0.28, o.x + w * 0.3, 0, z0 + 0.25, { css: '#6d7f72' });
    }
    var r = room(o.x - w / 2, z0, o.x + w / 2, z1);
    r.lamps.push({ p: [o.x, o.h - 0.15, mid], power: 0.6 });
    opening(r, o.x, o.z, o.win[0], o.win[1], o.win[2], 0, 1);
    return yield* lit(s.parts, [r], o.y, random);
  }

  function shape(parts) {
    var n = 0, e = 0, v = 0, t = 0;
    parts.forEach(function (p) { n += p.pos.length; e += p.idx.length; });
    var pos = new Float32Array(n), day = new Float32Array(n), lamp = new Float32Array(n), idx = new Uint32Array(e);
    parts.forEach(function (p) {
      pos.set(p.pos, v); day.set(p.day, v); lamp.set(p.lamp, v);
      for (var i = 0; i < p.idx.length; i++) idx[t++] = p.idx[i] + v / 3;
      v += p.pos.length;
    });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(day, 3));
    geo.setAttribute('lampTint', new THREE.BufferAttribute(lamp, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    return geo;
  }

  function* shapes(kind, plan, lofts) {
    var seed = 5;
    for (var i = 0; i < kind.length; i++) seed = (seed * 31 + kind.charCodeAt(i)) % 2147483647;
    function random() { seed = seed * 16807 % 2147483647; return seed / 2147483647; }
    random(); random();
    var s = workshop(), rooms = RC.models.interiors.sketch(kind, s), upper = [];
    rooms.forEach(function (r) { r.blockers = []; });
    /* the sides of the stairwell, between the ceiling and the floor above */
    if (plan.stairs) RC.models.houseStairs.band(plan.stairs, 2.6, plan.slots).children.forEach(function (m) {
      var g = m.geometry.parameters;
      s.put(cube(g.width, g.height, g.depth), m.position.x, m.position.y, m.position.z, { css: '#cfccc4', glow: 0.5 });
    });
    /* Match the lamps in furnished rooms. Only garages and dormers have
       their own lighting and no detailed replacement. Keep their indices
       between the two floors so any combination is one draw range. */
    var ground = yield* lit(s.parts, rooms, plan.floorY), extra = [];
    for (var k = 1; plan.stairs && k < plan.stairs.levels.length; k++) upper = upper.concat(yield* storey(plan, k));
    for (var j = 0; lofts && j < lofts.length; j++) extra = extra.concat(yield* loft(lofts[j], random));
    var geo = shape(ground.concat(extra, upper)), count = 0;
    function group(parts, index) {
      var start = count;
      parts.forEach(function (p) { count += p.idx.length; });
      if (count > start) geo.addGroup(start, count - start, index);
    }
    group(ground, 0);
    group(extra, 2);
    group(upper, 1);
    return geo;
  }

  /* one house's rooms, made a step at a time: returns the mesh */
  function* job(kind, plan, lofts) {
    var interiors = RC.models.interiors;
    if (!material) {
      material = new THREE.MeshBasicMaterial({ vertexColors: true });
      material.onBeforeCompile = function (shader) {
        shader.uniforms.nightMix = interiors.night;
        shader.vertexShader = 'attribute vec3 lampTint; uniform float nightMix;\n' +
          shader.vertexShader.replace('#include <color_vertex>', 'vColor = mix(color, lampTint, nightMix);');
      };
    }
    if (!made[kind]) made[kind] = yield* shapes(kind, plan, lofts);
    /* the shapes are shared, what is drawn of them is each house's own */
    var geo = new THREE.BufferGeometry(), of = made[kind];
    Object.keys(of.attributes).forEach(function (name) { geo.setAttribute(name, of.attributes[name]); });
    geo.setIndex(of.index);
    of.groups.forEach(function (g) { geo.addGroup(g.start, g.count, g.materialIndex); });
    var mesh = new THREE.Mesh(geo, material);
    mesh.name = 'distant-rooms';
    mesh.onBeforeRender = interiors.followDay;
    mesh.raycast = function () {};      /* a wall stands before them */
    mesh.userData.show = function (ground, upper) {
      /* the groups stay right when a ruin cuts the shapes (building-damage.js) */
      var from = Infinity, to = 0;
      mesh.geometry.groups.forEach(function (g) {
        if ((g.materialIndex === 0 && !ground) || (g.materialIndex === 1 && !upper)) return;
        from = Math.min(from, g.start);
        to = Math.max(to, g.start + g.count);
      });
      mesh.visible = to > from;
      if (mesh.visible) mesh.geometry.setDrawRange(from, to - from);
    };
    return mesh;
  }

  /* all at once */
  function create(kind, plan, lofts) {
    var work = job(kind, plan, lofts), step;
    do step = work.next(); while (!step.done);
    return step.value;
  }

  /* shapes that no other house will ask for */
  function forget(kind) { delete made[kind]; }

  return { create: create, job: job, forget: forget };
})();
