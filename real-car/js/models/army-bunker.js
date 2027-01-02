/* Real Car — js/models/army-bunker.js: the old army bunker under a grass
 * mound: its plan, its rooms and what can be seen of it from the fields.
 * js/army-bunker.js brings it to life (doors, guards, key card).
 *
 *   var site = RC.models.armyBunker.build();     a THREE.Group, not placed
 *
 * Meters, +Y up, floor and ground at y = 0, not to be turned: +Z is south,
 * where the way in is. In site.userData:
 *   size       { x, z, height } of the mound
 *   solids     [{ x, z, hx, hz }] all that stands fixed, in site coordinates
 *   rooms      [{ name, x0, z0, x1, z1, h, lamps }], open floors
 *   lamps      [{ p: [x, y, z], power }]
 *   doors      { front, vault, back }: { leaf, box, slide: [x, z] }; a leaf
 *              runs into the wall beside it, box is where it stands shut
 *   card, cardLight, beacons, warhead   the parts that change in play
 *   structure  what can break, as bunker-structure.js takes it
 *   mound      the earth over it all, which sinks where a roof falls
 *
 * Plan, all from ROOMS: a trench in the south side leads to the blast door
 * and a tunnel, across the hall lies the vault behind its own door, west the
 * quarters and the stores, east the command room and a way out in the east
 * side. Whatever is not a room is earth: walls, ceilings, what stops people
 * and light all follow from the same list.
 *
 * The rooms are lit by their lamps, worked out once for each corner of the
 * surfaces (vertex colours on an unlit material), so they cost no lights. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.armyBunker = (function () {
  'use strict';

  var SITE = { x: -440, z: 430 };   /* the middle of the mound in the world */

  /* name, x0, z0, x1, z1, ceiling; ceiling 0 is open to the sky */
  var ROOMS = [
    ['trench', -2.6, 17, 2.6, 26, 0],
    ['porch', -1.7, 13.6, 1.7, 17, 2.9],
    ['front', -0.95, 13, 0.95, 13.6, 2.3],
    ['tunnel', -1.7, 6, 1.7, 13, 2.9],
    ['mouth', -1.7, 5.6, 1.7, 6, 2.6],
    ['hall', -12, 2.4, 12, 5.6, 3.2],
    ['quartersDoor', -8, 2, -6.6, 2.4, 2.2],
    ['quarters', -12, -5.5, -2.1, 2, 3],
    ['commandDoor', 7, 2, 8.4, 2.4, 2.2],
    ['command', 2.1, -5.5, 12, 2, 3],
    ['storesDoor', -8, 5.6, -6.4, 6, 2.3],
    ['stores', -12, 6, -2.1, 11.5, 3],
    ['passage', -1.7, -5.5, 1.7, 2.4, 3],
    ['vaultDoor', -1.1, -6.3, 1.1, -5.5, 2.5],
    ['vault', -6, -15, 6, -6.3, 4.7],
    ['backWay', 12, 2.8, 14.6, 5.2, 2.6],
    ['back', 14.6, 3.1, 15, 4.9, 2.3],
    ['backPorch', 15, 2.8, 16.5, 5.2, 2.6],
    ['backTrench', 16.5, 2.1, 23, 5.9, 0]
  ];
  var LAMPS = [
    [0, 2.75, 15.4, 1.1], [0, 2.75, 10.8, 1.6], [0, 2.75, 7.4, 1.6],
    [-9.5, 3.05, 4, 2], [-4, 3.05, 4, 2], [4, 3.05, 4, 2], [9.5, 3.05, 4, 2],
    [-9.5, 2.85, -2, 2], [-4.6, 2.85, -2, 2],
    [4.8, 2.85, -2, 2], [9.4, 2.85, -2, 2],
    [-9.2, 2.85, 8.8, 1.9], [-4.6, 2.85, 8.8, 1.9],
    [0, 2.85, -0.6, 1.6], [0, 2.85, -4, 1.8],
    [-3.6, 4.5, -8.6, 3.2], [3.6, 4.5, -8.6, 3.2], [-3.6, 4.5, -12.8, 3.2], [3.6, 4.5, -12.8, 3.2],
    [13.3, 2.45, 4, 1]
  ];
  var PIECE = 2.4;      /* m: the widest stretch of lining that breaks as one */
  var CORE = { x0: -13.5, z0: -16.5, x1: 14, z1: 16 };   /* under the flat top */
  var SLOPE = 8, TOP = 6.4;
  var WARM = [1, 0.9, 0.74], DARK = [0.055, 0.06, 0.06];

  var CONCRETE = 0x9a978c, GREEN = 0x59684f, FLOOR = 0x6d6b65, STEEL = 0x68706c;
  var OLIVE = 0x4d5638, RUST = 0x7c4a2d, YELLOW = 0xd9a81c, BLACK = 0x1d1e1e, WOOD = 0x86683f;

  function hash(a, b) {
    var n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return n - Math.floor(n);
  }

  /* ---- the plan ---- */

  function roomAt(x, z) {
    for (var i = 0; i < ROOMS.length; i++) {
      var r = ROOMS[i];
      if (x > r[1] && x < r[3] && z > r[2] && z < r[4]) return r;
    }
    return null;
  }

  /* m from the flat top outwards */
  function out(x, z) {
    return Math.hypot(Math.max(CORE.x0 - x, 0, x - CORE.x1), Math.max(CORE.z0 - z, 0, z - CORE.z1));
  }

  function height(x, z) {
    var t = out(x, z) / SLOPE;
    if (t >= 1) return 0;
    var h = TOP * Math.cos(t * Math.PI / 2);
    return h + 0.5 * (1 - t) * (Math.sin(x * 0.31 + 1) * Math.cos(z * 0.27) + 0.4 * Math.sin(x * 0.9 + z * 0.7));
  }

  /* from v0 to v1 in equal parts no wider than a piece */
  function cuts(v0, v1) {
    var n = Math.max(1, Math.ceil((v1 - v0) / PIECE - 1e-6)), out = [];
    for (var i = 0; i <= n; i++) out.push(v0 + (v1 - v0) * i / n);
    return out;
  }

  /* a stretch of wall from a to b, seen from its open side, as the pieces it
     is drawn and breaks in: [[from, to]]. Lower than a lintel it holds. */
  function lining(list, a, b, y0, y1, n, out) {
    var at = cuts(0, Math.hypot(b[0] - a[0], b[1] - a[1])), long = at[at.length - 1];
    function point(u) { return [a[0] + (b[0] - a[0]) * u / long, a[1] + (b[1] - a[1]) * u / long]; }
    return at.slice(1).map(function (u, i) {
      var from = point(at[i]), to = point(u);
      if (y1 - y0 >= 0.8) list.push({ kind: 'wall', a: from, b: to, y0: y0, y1: y1, n: n, out: out });
      return [from, to];
    });
  }

  function slabs(list, x0, z0, x1, z1, y) {
    var xs = cuts(x0, x1), zs = cuts(z0, z1), out = [];
    for (var i = 0; i + 1 < xs.length; i++) {
      for (var k = 0; k + 1 < zs.length; k++) {
        var slab = { kind: 'roof', x0: xs[i], x1: xs[i + 1], z0: zs[k], z1: zs[k + 1], y: y };
        if (slab.x1 - slab.x0 > 0.9 && slab.z1 - slab.z0 > 0.9) list.push(slab);
        out.push(slab);
      }
    }
    return out;
  }

  function lines(list, step, low, high) {
    var all = list.slice();
    for (var v = low; v < high + 0.01; v += step) {
      if (!list.some(function (w) { return Math.abs(w - v) < step * 0.4; })) all.push(v);
    }
    return all.sort(function (a, b) { return a - b; }).filter(function (v, i, s) {
      return !i || v - s[i - 1] > 1e-6;
    });
  }

  /* The plan as cells between all the edges of the rooms. */
  function cells() {
    var ex = [], ez = [];
    ROOMS.forEach(function (r) { ex.push(r[1], r[3]); ez.push(r[2], r[4]); });
    var steps = [3.2, 5.6, 7.4];
    steps.forEach(function (s) {
      ex.push(CORE.x0 - s, CORE.x1 + s);
      ez.push(CORE.z0 - s, CORE.z1 + s);
    });
    var xs = lines(ex, 1e3, 0, -1), zs = lines(ez, 1e3, 0, -1), grid = [];
    for (var i = 0; i + 1 < xs.length; i++) {
      grid[i] = [];
      for (var k = 0; k + 1 < zs.length; k++) {
        var x = (xs[i] + xs[i + 1]) / 2, z = (zs[k] + zs[k + 1]) / 2, room = roomAt(x, z);
        grid[i][k] = room || (out(x, z) < 7.4 ? 'earth' : null);
      }
    }
    return { xs: xs, zs: zs, grid: grid };
  }

  /* The earth, as few boxes as a simple sweep gives. */
  function earth(plan) {
    var done = {}, list = [], g = plan.grid, nx = g.length, nz = g[0].length;
    function free(i, k) { return i < nx && k < nz && g[i][k] === 'earth' && !done[i + ',' + k]; }
    for (var i = 0; i < nx; i++) {
      for (var k = 0; k < nz; k++) {
        if (!free(i, k)) continue;
        var k1 = k, i1 = i;
        while (free(i, k1 + 1)) k1++;
        for (var ok = true; ok;) {
          for (var c = k; c <= k1 && ok; c++) ok = free(i1 + 1, c);
          if (ok) i1++;
        }
        for (var a = i; a <= i1; a++) for (var b = k; b <= k1; b++) done[a + ',' + b] = true;
        list.push(solid(plan.xs[i], plan.zs[k], plan.xs[i1 + 1], plan.zs[k1 + 1]));
      }
    }
    return list;
  }

  function solid(x0, z0, x1, z1) {
    return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2 };
  }

  /* does the way from a to b on the plan cross a box? */
  function crosses(ax, az, bx, bz, o) {
    var lo = 0, hi = 1;
    function clip(p, d, half) {
      if (Math.abs(d) < 1e-9) return Math.abs(p) < half;
      var t = (-half - p) / d, u = (half - p) / d;
      lo = Math.max(lo, Math.min(t, u));
      hi = Math.min(hi, Math.max(t, u));
      return lo < hi;
    }
    return clip(ax - o.x, bx - ax, o.hx - 0.001) && clip(az - o.z, bz - az, o.hz - 0.001);
  }

  /* ---- a mesh that grows piece by piece ---- */

  function Shape(light) {
    this.pos = []; this.uv = []; this.col = []; this.nor = []; this.idx = [];
    this.light = light;
  }

  var tint = null;
  Shape.prototype.vertex = function (p, n, uv, color, glow) {
    tint = tint || new THREE.Color();
    tint.setHex(color);
    var l = glow ? [glow, glow, glow] : this.light ? this.light(p, n) : [1, 1, 1];
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.uv.push(uv[0], uv[1]);
    this.col.push(tint.r * l[0], tint.g * l[1], tint.b * l[2]);
    return this.pos.length / 3 - 1;
  };

  /* A flat piece from corner o along u and v, seen from the side u x v
     points to. cell: largest step between corners; opt { glow, uv }. */
  Shape.prototype.face = function (o, u, v, color, cell, opt) {
    opt = opt || {};
    var lu = Math.hypot(u[0], u[1], u[2]), lv = Math.hypot(v[0], v[1], v[2]);
    if (lu < 1e-4 || lv < 1e-4) return;
    var n = [(u[1] * v[2] - u[2] * v[1]) / lu / lv, (u[2] * v[0] - u[0] * v[2]) / lu / lv,
      (u[0] * v[1] - u[1] * v[0]) / lu / lv];
    var nu = Math.max(1, Math.ceil(lu / (cell || 9))), nv = Math.max(1, Math.ceil(lv / (cell || 9)));
    var first = this.pos.length / 3;
    for (var j = 0; j <= nv; j++) {
      for (var i = 0; i <= nu; i++) {
        var a = i / nu, b = j / nv;
        var p = [o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b];
        var uv = opt.uv ? [opt.uv[0] + (opt.uv[2] - opt.uv[0]) * a, opt.uv[1] + (opt.uv[3] - opt.uv[1]) * b] :
          Math.abs(n[1]) > 0.7 ? [p[0] / 2.4, p[2] / 2.4] :
            [(Math.abs(n[0]) > 0.7 ? p[2] : p[0]) / 2.4, p[1] / 2.4];
        this.vertex(p, n, uv, color, opt.glow);
      }
    }
    for (j = 0; j < nv; j++) {
      for (i = 0; i < nu; i++) {
        var c = first + j * (nu + 1) + i, d = c + nu + 1;
        this.idx.push(c, c + 1, d + 1, c, d + 1, d);
      }
    }
  };

  /* A box standing on y, middle at x, z. */
  Shape.prototype.box = function (x, y, z, w, h, d, color, opt) {
    var x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, y1 = y + h, cell = 0.9;
    this.face([x0, y, z1], [w, 0, 0], [0, h, 0], color, cell, opt);
    this.face([x1, y, z0], [-w, 0, 0], [0, h, 0], color, cell, opt);
    this.face([x1, y, z1], [0, 0, -d], [0, h, 0], color, cell, opt);
    this.face([x0, y, z0], [0, 0, d], [0, h, 0], color, cell, opt);
    this.face([x0, y1, z1], [w, 0, 0], [0, 0, -d], color, cell, opt);
    if (y > 0.03) this.face([x0, y, z0], [w, 0, 0], [0, 0, d], color, cell, opt);
  };

  /* A round bar from a to b; radii may differ; ends closed. */
  Shape.prototype.tube = function (a, b, r0, r1, color, sides, opt) {
    opt = opt || {};
    var A = new THREE.Vector3().fromArray(a), B = new THREE.Vector3().fromArray(b);
    var w = B.clone().sub(A), len = w.length();
    w.divideScalar(len);
    var u = Math.abs(w.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    u.cross(w).normalize();
    var v = w.clone().cross(u), n = sides || 8, rings = Math.max(1, Math.ceil(len / 1.2)), first = this.pos.length / 3;
    var slope = (r0 - r1) / len;
    for (var j = 0; j <= rings; j++) {
      for (var i = 0; i <= n; i++) {
        var t = i / n * Math.PI * 2, r = r0 + (r1 - r0) * j / rings;
        var d = u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v, Math.sin(t));
        var p = A.clone().addScaledVector(w, len * j / rings).addScaledVector(d, r);
        d.addScaledVector(w, slope).normalize();
        this.vertex(p.toArray(), d.toArray(), [i / n, len * j / rings / 2.4], color, opt.glow);
      }
    }
    for (j = 0; j < rings; j++) {
      for (i = 0; i < n; i++) {
        var c = first + j * (n + 1) + i, e = c + n + 1;
        this.idx.push(c, c + 1, e + 1, c, e + 1, e);
      }
    }
    var self = this;
    [[A, r0, -1], [B, r1, 1]].forEach(function (end) {
      if (end[1] < 0.01) return;
      var normal = w.clone().multiplyScalar(end[2]).toArray();
      var mid = self.vertex(end[0].toArray(), normal, [0.5, 0.5], color, opt.glow);
      for (var i = 0; i <= n; i++) {
        var t = i / n * Math.PI * 2;
        var p = end[0].clone().addScaledVector(u, Math.cos(t) * end[1]).addScaledVector(v, Math.sin(t) * end[1]);
        self.vertex(p.toArray(), normal, [0.5 + Math.cos(t) * 0.2, 0.5 + Math.sin(t) * 0.2], color, opt.glow);
        if (!i) continue;
        if (end[2] > 0) self.idx.push(mid, mid + i, mid + i + 1);
        else self.idx.push(mid, mid + i + 1, mid + i);
      }
    });
  };

  Shape.prototype.mesh = function (material, name) {
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    var m = new THREE.Mesh(g, material);
    m.name = name;
    return m;
  };

  /* ---- pictures ---- */

  function canvas(w, h, paint, repeat) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    paint(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c);
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  /* cast against boards: seams, pores and water marks, 2.4 m to a side */
  function concrete() {
    return canvas(512, 512, function (g, w, h) {
      g.fillStyle = '#dcdcdc';
      g.fillRect(0, 0, w, h);
      for (var i = 0; i < 7000; i++) {
        var v = hash(i, 1) < 0.5 ? 150 : 250;
        g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.16)';
        g.fillRect(hash(i, 2) * w, hash(i, 3) * h, 1 + hash(i, 4) * 4, 1 + hash(i, 5) * 3);
      }
      for (var s = 0; s < 26; s++) {
        var x = hash(s, 6) * w, y = hash(s, 7) * h, r = 20 + hash(s, 8) * 60;
        [-w, 0, w].forEach(function (dx) {
          var stain = g.createRadialGradient(x + dx, y, 0, x + dx, y, r);
          stain.addColorStop(0, 'rgba(70,66,58,0.06)');
          stain.addColorStop(1, 'rgba(70,66,58,0)');
          g.fillStyle = stain;
          g.fillRect(x + dx - r, y - r, r * 2, r * 2);
        });
      }
      for (var b = 0; b < 4; b++) {
        g.fillStyle = 'rgba(40,40,38,0.3)';
        g.fillRect(0, b * h / 4, w, 2);
        g.fillStyle = 'rgba(255,255,255,0.22)';
        g.fillRect(0, b * h / 4 + 2, w, 1);
        for (var p = 0; p < 30; p++) {
          g.fillStyle = 'rgba(45,44,40,0.35)';
          g.fillRect(hash(p, b) * w, b * h / 4 + hash(b, p) * h / 4, 2, 2);
        }
      }
    }, true);
  }

  /* All boards and notices in one picture; SIGNS gives the place of each. */
  var SIGNS = {
    keepOut: [0, 0, 512, 320], danger: [512, 0, 512, 320], map: [0, 320, 512, 384],
    left: [512, 320, 512, 128], right: [512, 448, 512, 128], vault: [512, 576, 512, 160],
    exit: [512, 736, 256, 128], hazard: [0, 704, 512, 64], number: [768, 736, 256, 128],
    stores: [0, 768, 256, 96], quarters: [256, 768, 256, 96], command: [0, 864, 256, 96],
    screen: [256, 864, 256, 160], note: [512, 864, 256, 160]
  };

  function signs() {
    return canvas(1024, 1024, function (g) {
      function plate(name, back, edge) {
        var r = SIGNS[name];
        g.save();
        g.beginPath();
        g.rect(r[0], r[1], r[2], r[3]);
        g.clip();
        g.translate(r[0], r[1]);
        g.fillStyle = back;
        g.fillRect(0, 0, r[2], r[3]);
        if (edge) {
          g.strokeStyle = edge;
          g.lineWidth = 8;
          g.strokeRect(10, 10, r[2] - 20, r[3] - 20);
        }
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        return r;
      }
      function write(text, size, color, x, y, wide) {
        g.fillStyle = color;
        g.font = 'bold ' + size + 'px "Arial Narrow", Arial, sans-serif';
        g.fillText(text, x, y, wide);
      }
      function wear(r, n) {
        for (var i = 0; i < n; i++) {
          g.fillStyle = hash(i, n) < 0.5 ? 'rgba(96,56,30,0.35)' : 'rgba(60,60,50,0.2)';
          var s = 1 + hash(i, 4) * 9;
          g.fillRect(hash(i, 2) * r[2], hash(i, 3) * r[3], s, s * (1 + 2 * hash(i, 5)));
        }
        g.restore();
      }
      var r = plate('keepOut', '#c9c5b2', '#8d2a20');
      write('MILITARY AREA', 62, '#8d2a20', 256, 80, 460);
      write('KEEP OUT', 92, '#26241f', 256, 178, 460);
      write('TRESPASSERS MAY BE FIRED UPON', 26, '#26241f', 256, 262, 450);
      wear(r, 260);
      r = plate('danger', '#caa73a', '#26241f');
      write('DANGER', 92, '#26241f', 256, 90, 460);
      write('UNEXPLODED', 58, '#26241f', 256, 184, 450);
      write('AMMUNITION', 58, '#26241f', 256, 248, 450);
      wear(r, 260);
      r = plate('map', '#b9ad8a', '#4a4433');
      g.strokeStyle = '#6d6446';
      g.lineWidth = 2;
      for (var i = 0; i < 9; i++) {
        g.beginPath();
        for (var a = 0; a <= 40; a++) {
          var t = a / 40 * Math.PI * 2, q = 24 + i * 17 + 9 * Math.sin(t * 3 + i * 0.5);
          g.lineTo(300 + Math.cos(t) * q * 1.3, 200 + Math.sin(t) * q);
        }
        g.stroke();
      }
      g.strokeStyle = '#8d2a20';
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(20, 90); g.lineTo(190, 130); g.lineTo(230, 300); g.lineTo(490, 330);
      g.stroke();
      g.beginPath();
      g.arc(300, 200, 26, 0, 7);
      g.stroke();
      wear(r, 60);
      [['left', '\u25C4 QUARTERS  \u00B7  STORES'], ['right', 'COMMAND  \u00B7  EXIT \u25BA']].forEach(function (s) {
        r = plate(s[0], '#d5d1bf');
        write(s[1], 50, '#2c3325', 256, 66, 480);
        wear(r, 60);
      });
      r = plate('vault', '#8d2a20', '#e3ddc8');
      write('VAULT', 74, '#e3ddc8', 256, 62, 460);
      write('KEY CARD ONLY', 38, '#e3ddc8', 256, 120, 440);
      wear(r, 40);
      r = plate('exit', '#1f6b3c', '#dfe8d8');
      write('EXIT', 76, '#e9f2e2', 128, 68, 220);
      wear(r, 14);
      r = plate('hazard', '#d9a81c');
      g.fillStyle = '#1d1e1e';
      for (var h = -1; h < 9; h++) {
        g.beginPath();
        g.moveTo(h * 64, 64); g.lineTo(h * 64 + 32, 64); g.lineTo(h * 64 + 96, 0); g.lineTo(h * 64 + 64, 0);
        g.fill();
      }
      wear(r, 60);
      r = plate('number', '#59684f');
      write('B-7', 104, '#d5d1bf', 128, 70, 220);
      wear(r, 24);
      [['stores', 'STORES'], ['quarters', 'QUARTERS'], ['command', 'COMMAND']].forEach(function (s) {
        r = plate(s[0], '#d5d1bf');
        write(s[1], 48, '#2c3325', 128, 50, 230);
        wear(r, 24);
      });
      r = plate('screen', '#04140a');
      g.strokeStyle = '#4dff8c';
      g.lineWidth = 2;
      [20, 42, 64].forEach(function (q) { g.beginPath(); g.arc(80, 80, q, 0, 7); g.stroke(); });
      g.beginPath();
      g.moveTo(80, 80); g.lineTo(130, 40);
      g.stroke();
      g.textAlign = 'left';
      ['SITE B-7', 'VAULT: LOCKED', 'FRONT: OK', 'POWER 74%', '> _'].forEach(function (s, n) {
        g.fillStyle = '#4dff8c';
        g.font = '15px monospace';
        g.fillText(s, 156, 28 + n * 25, 96);
      });
      g.restore();
      r = plate('note', '#e0dac2');
      ['STANDING ORDERS', '1. Vault stays shut.', '2. Card stays on', '   the command desk.', '3. Nobody gets in.'].forEach(function (s, n) {
        g.textAlign = 'left';
        g.fillStyle = '#33302a';
        g.font = (n ? '' : 'bold ') + '21px monospace';
        g.fillText(s, 18, 26 + n * 27, 226);
      });
      wear(r, 12);
    });
  }

  function crop(name) {
    var r = SIGNS[name];
    return [r[0] / 1024, 1 - (r[1] + r[3]) / 1024, (r[0] + r[2]) / 1024, 1 - r[1] / 1024];
  }

  /* wire mesh of the fence, and rags on the camouflage net */
  function wire() {
    return canvas(128, 128, function (g) {
      g.strokeStyle = '#8c8f88';
      g.lineWidth = 3;
      for (var i = -4; i < 8; i++) {
        g.beginPath();
        g.moveTo(i * 32, 0); g.lineTo(i * 32 + 128, 128);
        g.moveTo(i * 32 + 128, 0); g.lineTo(i * 32, 128);
        g.stroke();
      }
    }, true);
  }

  function net() {
    return canvas(256, 256, function (g, w, h) {
      ['#3f4a2a', '#59633a', '#6b6540', '#364025', '#4b5a30'].forEach(function (color, c) {
        g.fillStyle = color;
        for (var i = 0; i < 46; i++) {
          var x = hash(i, c) * w, y = hash(c, i + 9) * h;
          [-w, 0, w].forEach(function (dx) {
            [-h, 0, h].forEach(function (dy) {
              g.beginPath();
              g.ellipse(x + dx, y + dy, 7 + hash(i, c + 3) * 14, 4 + hash(i, c + 4) * 7, hash(i, c + 5) * 3, 0, 7);
              g.fill();
            });
          });
        }
      });
    }, true);
  }

  /* ---- light ---- */

  function lighting(solids) {
    return function (p, n) {
      var x = p[0] + n[0] * 0.06, y = p[1] + n[1] * 0.06, z = p[2] + n[2] * 0.06, sum = 0;
      for (var i = 0; i < LAMPS.length; i++) {
        var l = LAMPS[i], dx = l[0] - x, dy = l[1] - y, dz = l[2] - z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > 130) continue;
        var d = Math.sqrt(d2), facing = (dx * n[0] + dy * n[1] + dz * n[2]) / d;
        var share = l[3] * (0.16 + Math.max(0, facing)) / (d2 + 0.9);
        if (share < 0.004) continue;
        for (var k = 0; k < solids.length; k++) if (crosses(x, z, l[0], l[2], solids[k])) break;
        if (k === solids.length) sum += share;
      }
      sum = 2.1 * sum / (1 + 0.55 * sum);
      return [DARK[0] + WARM[0] * sum, DARK[1] + WARM[1] * sum, DARK[2] + WARM[2] * sum];
    };
  }

  /* ---- rooms ---- */

  function shell(s, plan, structure) {
    var g = plan.grid, xs = plan.xs, zs = plan.zs, CELL = 0.8, DADO = 1.15;
    function wall(ax, az, bx, bz, y0, y1) {
      var long = Math.hypot(bx - ax, bz - az);
      lining(structure, [ax, az], [bx, bz], y0, y1, [(az - bz) / long, (bx - ax) / long], false);
      /* painted to breast height, as every barracks is */
      var bands = y0 < 0.01 ? [y0, 0.12, DADO, y1] : [y0, y1];
      var long = Math.hypot(bx - ax, bz - az);
      lining(structure, [ax, az], [bx, bz], y0, y1, [(az - bz) / long, (bx - ax) / long], false).forEach(function (p) {
        var d = [p[1][0] - p[0][0], 0, p[1][1] - p[0][1]];
        for (var i = 0; i + 1 < bands.length; i++) {
          var color = bands.length === 2 || i === 2 ? CONCRETE : i ? GREEN : BLACK;
          s.face([p[0][0], bands[i], p[0][1]], d, [0, bands[i + 1] - bands[i], 0], color, CELL);
        }
      });
    }
    for (var i = 0; i < g.length; i++) {
      for (var k = 0; k < g[i].length; k++) {
        var r = g[i][k];
        if (!Array.isArray(r) || !r[5]) continue;
        var x0 = xs[i], x1 = xs[i + 1], z0 = zs[k], z1 = zs[k + 1], h = r[5];
        s.face([x0, 0.012, z1], [x1 - x0, 0, 0], [0, 0, z0 - z1], FLOOR, CELL);
        slabs(structure, x0, z0, x1, z1, h).forEach(function (c) {
          s.face([c.x0, h, c.z0], [c.x1 - c.x0, 0, 0], [0, 0, c.z1 - c.z0], CONCRETE, CELL);
        });
        [[g[i][k - 1], x0, z0, x1, z0], [g[i][k + 1], x1, z1, x0, z1],
          [g[i - 1] && g[i - 1][k], x0, z1, x0, z0], [g[i + 1] && g[i + 1][k], x1, z0, x1, z1]].forEach(function (e) {
          if (e[0] === 'earth' || !e[0]) wall(e[1], e[2], e[3], e[4], 0, h);
          else if (e[0][5] && e[0][5] < h) wall(e[1], e[2], e[3], e[4], e[0][5], h);
        });
      }
    }
  }

  /* A notice on a wall: middle, the way it faces, width. */
  function notice(s, name, x, y, z, nx, nz, w, opt) {
    var r = SIGNS[name], h = w * r[3] / r[2], ux = nz, uz = -nx;
    s.face([x - ux * w / 2 + nx * 0.02, y - h / 2, z - uz * w / 2 + nz * 0.02], [ux * w, 0, uz * w], [0, h, 0],
      0xffffff, 0.8, { uv: crop(name), glow: opt && opt.glow });
  }

  function furnish(s, board, blocks) {
    function block(x, z, w, d) { blocks.push(solid(x - w / 2, z - d / 2, x + w / 2, z + d / 2)); }
    function crate(x, y, z, w, h, d, color) {
      s.box(x, y, z, w, h, d, color);
      s.box(x, y + h * 0.12, z, w + 0.03, 0.06, d + 0.03, BLACK);
      s.box(x, y + h * 0.8, z, w + 0.03, 0.06, d + 0.03, BLACK);
    }
    function barrel(x, z, color) {
      s.tube([x, 0.01, z], [x, 0.88, z], 0.29, 0.29, color, 14);
      [0.29, 0.58].forEach(function (y) { s.tube([x, y, z], [x, y + 0.035, z], 0.305, 0.305, color, 14); });
      block(x, z, 0.5, 0.5);
    }

    /* lamps in their cages */
    LAMPS.forEach(function (l) {
      var high = l[1] + 0.15;
      s.box(l[0], high - 0.05, l[2], 0.24, 0.05, 1.02, STEEL);
      s.tube([l[0], high - 0.11, l[2] - 0.45], [l[0], high - 0.11, l[2] + 0.45], 0.045, 0.045, 0xfff3d6, 8, { glow: 2.4 });
      for (var i = -2; i <= 2; i++) s.box(l[0], high - 0.18, l[2] + i * 0.2, 0.2, 0.014, 0.014, BLACK);
    });

    /* pipes and cables under the ceiling of the ways */
    [[2.62, 0.07, RUST], [2.8, 0.045, STEEL], [2.95, 0.055, 0x6b7a5c]].forEach(function (p, i) {
      s.tube([-12, p[0], 5.42 - i * 0.02], [12, p[0], 5.42 - i * 0.02], p[1], p[1], p[2], 8);
    });
    for (var c = -11; c <= 11; c += 2.75) s.box(c, 2.5, 5.5, 0.05, 0.55, 0.2, BLACK);
    s.tube([-1.55, 2.55, 6], [-1.55, 2.55, 13], 0.06, 0.06, RUST, 8);
    s.tube([1.55, 2.7, -5.4], [1.55, 2.7, 2.4], 0.05, 0.05, STEEL, 8);

    /* quarters: bunks along the west wall and by the north one, lockers, a table */
    [[-11, -3.9], [-11, -1.2], [-8.4, -3.9]].forEach(function (b) {
      var x = b[0], z = b[1];
      [[-0.44, -0.98], [0.44, -0.98], [-0.44, 0.98], [0.44, 0.98]].forEach(function (q) {
        s.box(x + q[0], 0.01, z + q[1], 0.05, 1.75, 0.05, STEEL);
      });
      [0.42, 1.32].forEach(function (y) {
        s.box(x, y, z, 0.88, 0.06, 1.96, STEEL);
        s.box(x, y + 0.06, z, 0.82, 0.13, 1.9, 0x8c8a78);
        s.box(x, y + 0.19, z + 0.22, 0.84, 0.03, 1.46, OLIVE);
        s.box(x, y + 0.19, z - 0.74, 0.56, 0.1, 0.32, 0xb9b5a4);
      });
      block(x, z, 0.94, 2.02);
    });
    for (var n = 0; n < 5; n++) {
      var lx = -5.6 + n * 0.62;
      s.box(lx, 0.01, -5.24, 0.58, 1.9, 0.46, n === 3 ? 0x55604a : 0x606b55);
      s.box(lx, 1.55, -5, 0.3, 0.02, 0.02, BLACK);
      s.box(lx, 1.62, -5, 0.3, 0.02, 0.02, BLACK);
      s.box(lx + 0.2, 0.95, -5, 0.03, 0.14, 0.03, BLACK);
    }
    block(-4.36, -5.24, 3.1, 0.5);
    s.box(-4.4, 0.72, -1.4, 1.5, 0.05, 0.8, WOOD);
    [[-0.65, -0.3], [0.65, -0.3], [-0.65, 0.3], [0.65, 0.3]].forEach(function (q) {
      s.box(-4.4 + q[0], 0.01, -1.4 + q[1], 0.06, 0.71, 0.06, WOOD);
    });
    s.box(-4.4, 0.42, -2.15, 1.4, 0.05, 0.26, WOOD);
    s.box(-4.4, 0.42, -0.65, 1.4, 0.05, 0.26, WOOD);
    [-0.55, 0.55].forEach(function (q) {
      s.box(-4.4 + q, 0.01, -2.15, 0.06, 0.41, 0.22, WOOD);
      s.box(-4.4 + q, 0.01, -0.65, 0.06, 0.41, 0.22, WOOD);
    });
    s.tube([-4.7, 0.77, -1.3], [-4.7, 0.87, -1.3], 0.045, 0.05, 0xc9c4b2, 10);
    s.tube([-4.1, 0.77, -1.6], [-4.1, 0.87, -1.6], 0.045, 0.05, 0x3f5d74, 10);
    block(-4.4, -1.4, 1.5, 1.76);

    /* command: the desk with the card, radios, the map on its table */
    s.box(10.4, 0.7, -4.2, 2, 0.06, 0.95, WOOD);
    s.box(9.7, 0.01, -4.2, 0.5, 0.69, 0.85, OLIVE);
    s.box(11.1, 0.01, -4.2, 0.5, 0.69, 0.85, OLIVE);
    s.box(10.95, 0.76, -4.4, 0.46, 0.38, 0.4, 0x8a8a78);
    s.box(10.3, 0.76, -4.5, 0.34, 0.02, 0.24, 0xd9d4c0);
    s.tube([9.65, 0.76, -4.45], [9.65, 0.8, -4.45], 0.1, 0.09, BLACK, 12);
    s.tube([9.65, 0.8, -4.45], [9.75, 1.15, -4.45], 0.015, 0.015, BLACK, 6);
    s.tube([9.75, 1.16, -4.45], [9.82, 1.07, -4.38], 0.03, 0.1, 0x2f4a35, 12);
    block(10.4, -4.2, 2, 0.95);
    for (var q2 = 0; q2 < 4; q2++) {
      var rz = -4.6 + q2 * 0.74;
      s.box(2.4, 0.01, rz, 0.56, 1.85, 0.7, q2 % 2 ? 0x505a4b : 0x586351);
      for (var row = 0; row < 4; row++) {
        s.box(2.69, 0.35 + row * 0.38, rz, 0.02, 0.3, 0.6, 0x2b302a);
        for (var led = 0; led < 4; led++) {
          var on = hash(row * 7 + led, q2);
          s.box(2.705, 0.5 + row * 0.38, rz - 0.21 + led * 0.14, 0.012, 0.03, 0.03,
            on < 0.4 ? 0x45e06a : on < 0.6 ? 0xffb52e : 0x3a3f39, on < 0.6 ? { glow: 1.6 } : null);
        }
        s.tube([2.7, 0.41 + row * 0.38, rz + 0.18], [2.73, 0.41 + row * 0.38, rz + 0.18], 0.035, 0.03, STEEL, 8);
      }
    }
    block(2.4, -3.49, 0.6, 2.95);
    s.box(6.6, 0.01, -1.9, 1.9, 0.86, 1.25, OLIVE);
    s.box(6.6, 0.87, -1.9, 2.1, 0.05, 1.45, WOOD);
    board.face([5.65, 0.925, -1.28], [1.9, 0, 0], [0, 0, -1.25], 0xffffff, 0.7, { uv: crop('map') });
    block(6.6, -1.9, 2.1, 1.45);
    notice(board, 'map', 6.6, 1.75, -5.5, 0, 1, 2.4);
    board.face([10.76, 0.8, -4.19], [0.38, 0, 0], [0, 0.28, 0], 0xffffff, 1, { uv: crop('screen'), glow: 1.3 });
    s.box(10.4, 0.42, -5, 0.46, 0.06, 0.44, 0x33362f);
    s.box(10.4, 0.5, -5.2, 0.44, 0.5, 0.05, 0x33362f);
    s.tube([10.4, 0.01, -5], [10.4, 0.42, -5], 0.03, 0.03, STEEL, 6);
    notice(board, 'note', 12, 1.55, -2.6, -1, 0, 0.62);

    /* stores: crates, drums, the generator with its pipe */
    [[-11.3, 10.7, 1.1, 0.7, 0.9], [-10, 10.8, 1.2, 0.8, 0.8], [-8.6, 10.75, 1.1, 0.6, 0.9]].forEach(function (k, i) {
      crate(k[0], 0.01, k[1], k[2], k[3], k[4], i === 1 ? OLIVE : WOOD);
      block(k[0], k[1], k[2], k[4]);
    });
    crate(-11.2, 0.72, 10.7, 0.95, 0.6, 0.8, OLIVE);
    crate(-10, 0.82, 10.8, 0.9, 0.45, 0.7, WOOD);
    crate(-11.4, 0.01, 8.2, 0.8, 0.5, 1.4, OLIVE);
    block(-11.4, 8.2, 0.8, 1.4);
    [[-6.9, 11.05], [-6.25, 11.1], [-6.6, 10.45]].forEach(function (b, i) { barrel(b[0], b[1], i ? 0x5a6440 : RUST); });
    s.box(-3.5, 0.01, 9.2, 1.3, 0.22, 2.5, BLACK);
    s.box(-3.5, 0.23, 9.7, 0.95, 0.85, 1.35, 0x4d5b45);
    for (var f = 0; f < 6; f++) s.box(-3.5, 0.36 + f * 0.11, 9.7, 1, 0.04, 1.1, BLACK);
    s.tube([-3.5, 0.66, 9.05], [-3.5, 0.66, 8.15], 0.36, 0.36, STEEL, 16);
    s.tube([-3.5, 1.08, 10.1], [-3.5, 2.95, 10.1], 0.08, 0.08, RUST, 10);
    s.box(-3.5, 1.08, 9.5, 0.4, 0.22, 0.5, 0x3a4236);
    s.box(-2.3, 1.1, 7.2, 0.3, 0.8, 0.6, 0x5e6960);
    block(-3.5, 9.2, 1.3, 2.5);

    /* vault: racks along the sides, the cradle in the middle */
    [[-5.55, -9], [-5.55, -12.4], [5.55, -9], [5.55, -12.4]].forEach(function (k) {
      [0.35, 1.15, 1.95].forEach(function (y) { s.box(k[0], y, k[1], 0.8, 0.06, 2.4, STEEL); });
      [-1.17, 1.17].forEach(function (q) {
        s.box(k[0] - 0.36, 0.01, k[1] + q, 0.06, 2.5, 0.06, STEEL);
        s.box(k[0] + 0.36, 0.01, k[1] + q, 0.06, 2.5, 0.06, STEEL);
      });
      for (var i = 0; i < 6; i++) {
        var y = [0.41, 1.21, 2.01][i % 3];
        if (hash(i, k[0] + k[1]) < 0.8) crate(k[0], y, k[1] - 0.6 + (i > 2 ? 1.2 : 0), 0.56, 0.42, 0.95, i % 2 ? OLIVE : 0x5d6b4a);
      }
      block(k[0], k[1], 0.84, 2.44);
    });
    s.box(0, 0.01, -11, 1.6, 0.16, 3, BLACK);
    [-0.85, 0.85].forEach(function (q) {
      s.box(0, 0.17, -11 + q, 1.1, 0.5, 0.18, YELLOW);
      s.box(-0.44, 0.67, -11 + q, 0.2, 0.2, 0.18, YELLOW);
      s.box(0.44, 0.67, -11 + q, 0.2, 0.2, 0.18, YELLOW);
    });
    block(0, -11, 1.6, 3);
    /* yellow and black on the floor round it and at the two big doors */
    function stripe(x, z, w, d) {
      var along = w > d, long = Math.max(w, d), n = Math.round(long / 2.4) || 1, uv = crop('hazard');
      for (var i = 0; i < n; i++) {
        if (along) board.face([x - w / 2 + w * i / n, 0.018, z + d / 2], [w / n, 0, 0], [0, 0, -d], 0xffffff, 0.8, { uv: uv });
        else board.face([x + w / 2, 0.018, z + d / 2 - d * i / n], [0, 0, -d / n], [-w, 0, 0], 0xffffff, 0.8, { uv: uv });
      }
    }
    stripe(0, -8.7, 4.8, 0.22);
    stripe(0, -13.3, 4.8, 0.22);
    stripe(-2.4, -11, 0.22, 4.4);
    stripe(2.4, -11, 0.22, 4.4);
    stripe(0, -4.9, 3.2, 0.24);
    stripe(0, 14.4, 3.2, 0.24);

    notice(board, 'left', -3.3, 1.95, 2.4, 0, 1, 1.9);
    notice(board, 'right', 3.3, 1.95, 2.4, 0, 1, 1.9);
    notice(board, 'number', 1.7, 1.75, 9.4, -1, 0, 0.9);
    notice(board, 'quarters', -7.3, 2.45, 2.4, 0, 1, 1);
    notice(board, 'command', 7.7, 2.45, 2.4, 0, 1, 1);
    notice(board, 'stores', -7.2, 2.5, 5.6, 0, -1, 0.9);
    notice(board, 'vault', -1.7, 1.75, -3.5, 1, 0, 1.3);
    notice(board, 'exit', 12, 2.88, 4, -1, 0, 0.7, { glow: 1 });
    /* the big doors hang from rails and run in steel frames */
    [[13.72, 2.52, 1.7, 0.95, 2.3, 13.6], [-5.28, 2.7, 1.7, 1.1, 2.5, -5.5]].forEach(function (r) {
      s.box(0, r[1], r[0], r[2] * 2, 0.11, 0.14, BLACK);
      [-1, 1].forEach(function (q) { s.box(q * (r[3] + 0.05), 0.01, r[5] + 0.02, 0.1, r[4], 0.05, STEEL); });
      s.box(0, r[4], r[5] + 0.02, r[3] * 2 + 0.2, 0.1, 0.05, STEEL);
    });
    /* the reader beside the vault door */
    s.box(1.45, 1.1, -5.44, 0.2, 0.32, 0.1, 0x2b302a);
    s.box(1.45, 1.16, -5.385, 0.13, 0.03, 0.02, BLACK);
  }

  /* ---- outside ---- */

  function mound(outer, structure) {
    var ex = [-2.6, -1.7, 1.7, 2.6, 16.5, 15, CORE.x0, CORE.x1], ez = [17, 13.6, 2.1, 2.8, 5.2, 5.9, CORE.z0, CORE.z1];
    var xs = lines(ex, 1.6, CORE.x0 - SLOPE, CORE.x1 + SLOPE + 0.01), zs = lines(ez, 1.6, CORE.z0 - SLOPE, CORE.z1 + SLOPE + 0.01);
    var g = new THREE.BufferGeometry(), pos = [], uv = [], col = [], idx = [], nz = zs.length;
    xs.forEach(function (x) {
      zs.forEach(function (z) {
        pos.push(x, height(x, z), z);
        uv.push(x / 8, z / 8);
        var v = 0.86 + 0.24 * hash(Math.round(x * 3), Math.round(z * 3));
        col.push(v * 0.98, v, v * 0.86);
      });
    });
    function open(x, z) { var r = roomAt(x, z); return !!r && !r[5]; }
    for (var i = 0; i + 1 < xs.length; i++) {
      for (var k = 0; k + 1 < nz; k++) {
        var x = (xs[i] + xs[i + 1]) / 2, z = (zs[k] + zs[k + 1]) / 2;
        if (open(x, z)) {
          [[0, -1, i, k, i + 1, k], [0, 1, i + 1, k + 1, i, k + 1], [-1, 0, i, k + 1, i, k], [1, 0, i + 1, k, i + 1, k + 1]].forEach(function (e) {
            var nx = x + e[0] * (xs[i + 1] - xs[i]) / 2 + e[0] * 0.05, nzz = z + e[1] * (zs[k + 1] - zs[k]) / 2 + e[1] * 0.05;
            if (open(nx, nzz)) return;
            var room = roomAt(nx, nzz), from = room ? room[5] : 0;
            var ax = xs[e[2]], az = zs[e[3]], bx = xs[e[4]], bz = zs[e[5]];
            wallUp(ax, az, bx, bz, from, height(ax, az), height(bx, bz), e);
          });
          continue;
        }
        var a = i * nz + k, b = a + 1, c = a + nz, d = c + 1;
        if (Math.max(pos[a * 3 + 1], pos[b * 3 + 1], pos[c * 3 + 1], pos[d * 3 + 1]) <= 0) continue;
        idx.push(a, b, d, a, d, c);
      }
    }
    /* trench walls and the front over the doors, with a coping on top */
    function wallUp(ax, az, bx, bz, from, ha, hb, e) {
      ha += 0.14; hb += 0.14;
      if (Math.max(ha, hb) < 0.2) return;
      var first = outer.pos.length / 3, n = [-e[0], 0, -e[1]];
      lining(structure, [ax, az], [bx, bz], from, Math.min(ha, hb), [n[0], n[2]], true);
      [[ax, from, az], [bx, from, bz], [bx, hb, bz], [ax, ha, az]].forEach(function (p) {
        outer.vertex(p, n, [(p[0] + p[2]) / 2.4, p[1] / 2.4], p[1] < 0.1 ? 0x6f7060 : CONCRETE);
      });
      outer.idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
      var o = [e[0] * 0.3, 0, e[1] * 0.3];
      first = outer.pos.length / 3;
      [[ax, ha, az], [bx, hb, bz], [bx + o[0], hb, bz + o[2]], [ax + o[0], ha, az + o[2]]].forEach(function (p) {
        outer.vertex(p, [0, 1, 0], [p[0] / 2.4, p[2] / 2.4], 0xa8a598);
      });
      outer.idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    var map = RC.textures.grass();
    var m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: map, vertexColors: true, color: new THREE.Color(0.86, 0.54, 0.42) }));
    m.name = 'bunker-mound';
    m.castShadow = m.receiveShadow = true;
    return m;
  }

  /* The net over a trench lies on the grass at both sides, sags between and
     is held up in front by two poles. across: the way the trench is wide. */
  function netting(x0, z0, x1, z1, across, trench, material) {
    var geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 14, 14);
    geo.rotateX(-Math.PI / 2);
    var p = geo.attributes.position, uv = geo.attributes.uv, mid = (trench[0] + trench[1]) / 2, half = (trench[1] - trench[0]) / 2;
    for (var i = 0; i < p.count; i++) {
      var x = p.getX(i) + (x0 + x1) / 2, z = p.getZ(i) + (z0 + z1) / 2;
      var off = Math.abs((across === 'x' ? x : z) - mid) / half, y = height(x, z) + 0.16;
      if (off < 1.08) y = Math.max(y, 2.75) - 0.42 * (1 - Math.min(1, off * off));
      /* uneven hems */
      var hem = uv.getX(i) * (1 - uv.getX(i)) * uv.getY(i) * (1 - uv.getY(i)) === 0;
      p.setXYZ(i, p.getX(i) + (hem ? 0.5 * (hash(i, 4) - 0.5) : 0), y + 0.1 * hash(i, 3), p.getZ(i) + (hem ? 0.5 * (hash(i, 5) - 0.5) : 0));
    }
    geo.computeVertexNormals();
    for (i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (x1 - x0) / 2.2, uv.getY(i) * (z1 - z0) / 2.2);
    var m = new THREE.Mesh(geo, material);
    m.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
    m.castShadow = true;
    m.name = 'bunker-net';
    return m;
  }

  /* What sticks out of the mound: air shafts and a mast with a red lamp. */
  function topside(outer) {
    [[-7, 7], [6.5, -2], [-2.5, -11]].forEach(function (p) {
      var y = height(p[0], p[1]) - 0.2;
      outer.tube([p[0], y, p[1]], [p[0], y + 1.1, p[1]], 0.24, 0.24, 0x65705c, 12);
      outer.tube([p[0], y + 1.22, p[1]], [p[0], y + 1.42, p[1]], 0.44, 0.12, 0x5b6552, 12);
      [0, 1, 2].forEach(function (i) {
        var a = i * 2.1;
        outer.box(p[0] + Math.cos(a) * 0.2, y + 1.05, p[1] + Math.sin(a) * 0.2, 0.04, 0.2, 0.04, 0x454d40);
      });
    });
    /* the poles of the nets, a rope from each to a peg */
    [[-2.45, 22.3, -3.6, 25.6], [2.45, 22.3, 3.6, 25.6], [20.5, 2.25, 23.6, 1], [20.5, 5.75, 23.6, 7]].forEach(function (p) {
      outer.tube([p[0], 0, p[1]], [p[0], 2.85, p[1]], 0.045, 0.04, 0x6b5a3c, 8);
      outer.tube([p[0], 2.75, p[1]], [p[2], 0.05, p[3]], 0.012, 0.012, 0xa89a72, 5);
    });
    var h = height(9, -9) - 0.2;
    outer.tube([9, h, -9], [9, h + 5.4, -9], 0.055, 0.03, 0x5d625c, 8);
    [2.6, 3.6, 4.6].forEach(function (y, i) { outer.tube([8.3 + i * 0.12, h + y, -9], [9.7 - i * 0.12, h + y, -9], 0.018, 0.018, 0x5d625c, 6); });
  }

  /* ---- doors ---- */

  function leaf(w, h, t, parts, style) {
    var s = new Shape(function (p, n) { var l = 0.5 + 0.22 * n[1] + 0.12 * n[2]; return [l, l * 0.93, l * 0.82]; });
    s.box(0, 0.02, 0, w, h, t, style.color);
    [-1, 1].forEach(function (side) {
      var z = side * (t / 2 + 0.02);
      [0.18, h * 0.5, h - 0.24].forEach(function (y) { s.box(0, y, z, w - 0.16, 0.12, 0.05, style.trim); });
      [-1, 1].forEach(function (q) { s.box(q * (w / 2 - 0.12), 0.1, z, 0.12, h - 0.2, 0.05, style.trim); });
      for (var i = 0; i < 6; i++) {
        s.tube([-w / 2 + 0.2 + i * (w - 0.4) / 5, h * 0.5 + 0.06, z], [-w / 2 + 0.2 + i * (w - 0.4) / 5, h * 0.5 + 0.06, z + side * 0.05], 0.025, 0.02, BLACK, 8);
      }
      if (!style.wheel) return;
      var at = z + side * 0.13;
      s.tube([0, h * 0.55, z], [0, h * 0.55, at], 0.05, 0.05, BLACK, 10);
      for (i = 0; i < 16; i++) {
        var a = i / 16 * Math.PI * 2, b = (i + 1) / 16 * Math.PI * 2;
        s.tube([Math.cos(a) * 0.3, h * 0.55 + Math.sin(a) * 0.3, at], [Math.cos(b) * 0.3, h * 0.55 + Math.sin(b) * 0.3, at], 0.024, 0.024, 0xb0aea2, 6);
        if (i % 4 === 0) s.tube([0, h * 0.55, at], [Math.cos(a) * 0.3, h * 0.55 + Math.sin(a) * 0.3, at], 0.018, 0.018, 0xb0aea2, 6);
      }
    });
    var m = s.mesh(parts.inside, 'bunker-door');
    m.castShadow = true;
    return m;
  }

  /* a finned casing about as long as a man, nose to -Z */
  function warhead(light) {
    var s = new Shape(light), y = 0.93, z = -11, g = new THREE.Group();
    s.tube([0, y, z - 0.75], [0, y, z + 0.6], 0.33, 0.33, 0x6b7358, 20);
    s.tube([0, y, z - 1.05], [0, y, z - 0.75], 0.25, 0.33, 0x6b7358, 20);
    s.tube([0, y, z - 1.32], [0, y, z - 1.05], 0.08, 0.25, 0x8d2a20, 20);
    s.tube([0, y, z + 0.6], [0, y, z + 1.15], 0.33, 0.17, 0x596048, 20);
    s.tube([0, y, z - 0.5], [0, y, z - 0.42], 0.337, 0.337, YELLOW, 20);
    s.tube([0, y, z + 0.34], [0, y, z + 0.42], 0.337, 0.337, YELLOW, 20);
    s.box(0, y + 0.12, z + 0.98, 0.03, 0.42, 0.42, 0x4b523e);
    s.box(0, y - 0.54, z + 0.98, 0.03, 0.42, 0.42, 0x4b523e);
    s.box(0.36, y - 0.015, z + 0.98, 0.42, 0.03, 0.42, 0x4b523e);
    s.box(-0.36, y - 0.015, z + 0.98, 0.42, 0.03, 0.42, 0x4b523e);
    s.box(0, y + 0.32, z - 0.05, 0.22, 0.05, 0.34, 0x2b302a);
    return { shape: s, group: g };
  }

  /* ---- all of it ---- */

  function build() {
    var site = new THREE.Group(), plan = cells(), walls = earth(plan), furniture = [];
    site.name = 'army-bunker';
    var light = lighting(walls);
    var rough = concrete(), pictures = signs();
    /* the same kind of material as the insides of the houses */
    var parts = { inside: new THREE.MeshBasicMaterial({ map: rough, vertexColors: true }),
      boards: new THREE.MeshBasicMaterial({ map: pictures, vertexColors: true }) };

    var rooms = new Shape(light), board = new Shape(light), structure = [];
    shell(rooms, plan, structure);
    furnish(rooms, board, furniture);
    var inside = new THREE.Group();
    inside.name = 'bunker-inside';
    inside.add(rooms.mesh(parts.inside, 'bunker-rooms'), board.mesh(parts.boards, 'bunker-boards'));

    var bomb = warhead(light);
    bomb.group.name = 'bunker-warhead';
    bomb.group.add(bomb.shape.mesh(parts.inside, 'bunker-warhead-body'));
    inside.add(bomb.group);

    /* the card on the desk, small but bright */
    var card = new Shape(light);
    card.box(10.02, 0.765, -4.02, 0.12, 0.012, 0.078, 0xf2f0e6, { glow: 1.1 });
    card.box(10.02, 0.778, -4.045, 0.12, 0.003, 0.02, 0xc0281c, { glow: 1.2 });
    var cardMesh = card.mesh(parts.inside, 'bunker-key-card');
    inside.add(cardMesh);

    /* red lamps that turn on with the alarm, and the light of the reader */
    function glow(paint, name) {
      var s = new Shape();
      paint(s);
      var m = s.mesh(new THREE.MeshBasicMaterial({ map: rough, vertexColors: true }), name);
      inside.add(m);
      return m;
    }
    var beacons = glow(function (s) {
      [[-11.88, 2.7, 4], [11.7, 2.35, 2.52], [0, 2.8, 5.88], [1.6, 2.35, -4.6], [0, 4.2, -14.85]].forEach(function (p) {
        s.tube([p[0], p[1], p[2]], [p[0], p[1] + 0.16, p[2]], 0.09, 0.07, 0xffffff, 10);
      });
    }, 'bunker-beacons');
    var cardLight = glow(function (s) { s.box(1.45, 1.33, -5.385, 0.05, 0.05, 0.02, 0xffffff); }, 'bunker-reader-light');

    function door(w, h, t, style, x, z, turn, slide) {
      var m = leaf(w, h, t, parts, style);
      m.position.set(x, 0, z);
      m.rotation.y = turn;
      site.add(m);
      var hx = turn ? t / 2 : w / 2, hz = turn ? w / 2 : t / 2;
      return { leaf: m, home: { x: x, z: z }, slide: slide, box: { x: x, z: z, hx: hx, hz: hz } };
    }
    var doors = {
      front: door(2.2, 2.4, 0.16, { color: 0x5c6650, trim: 0x474f3e, wheel: true }, 0, 13.72, 0, [2.05, 0]),
      vault: door(2.5, 2.6, 0.3, { color: 0x7b807c, trim: YELLOW, wheel: true }, 0, -5.28, 0, [-2.4, 0]),
      back: door(2, 2.35, 0.12, { color: 0x5c6650, trim: 0x474f3e }, 14.5, 4, Math.PI / 2, [0, 1.95])
    };

    var outer = new Shape();
    var hill = mound(outer, structure);
    site.add(hill);
    topside(outer);
    var face = outer.mesh(new THREE.MeshLambertMaterial({ map: rough, vertexColors: true }), 'bunker-front');
    face.castShadow = face.receiveShadow = true;
    site.add(face, inside);

    var rags = new THREE.MeshLambertMaterial({ map: net(), alphaTest: 0.5, side: THREE.DoubleSide });
    site.add(netting(-5, 16, 5, 22.6, 'x', [-2.6, 2.6], rags));
    site.add(netting(15.6, -0.2, 20.8, 8.2, 'z', [2.1, 5.9], rags));

    var red = new Shape();
    var top = height(9, -9) + 5.2;
    red.tube([9, top, -9], [9, top + 0.16, -9], 0.07, 0.05, 0xff2a1a, 8, { glow: 1.6 });
    site.add(red.mesh(new THREE.MeshBasicMaterial({ map: rough, vertexColors: true, fog: false }), 'bunker-mast-lamp'));

    var HOLDS = { front: 240000, vault: 900000, back: 240000 };   /* J, steel */
    Object.keys(doors).forEach(function (name) {
      var b = doors[name].box;
      structure.push({ kind: 'door', name: name, x: b.x, z: b.z, hx: b.hx, hz: b.hz,
        y1: 2.4, holds: HOLDS[name] });
    });

    var lamps = LAMPS.map(function (l) { return { p: [l[0], l[1], l[2]], power: l[3] }; });
    site.userData = {
      size: { x: CORE.x1 - CORE.x0 + 2 * SLOPE, z: CORE.z1 - CORE.z0 + 2 * SLOPE, height: TOP },
      walls: walls,
      solids: walls.concat(furniture),
      /* the doors' own footprints, solid to cars and to him while shut */
      leaves: Object.keys(doors).map(function (n) { return doors[n].box; }),
      rooms: ROOMS.filter(function (r) { return r[5]; }).map(function (r) {
        return { name: r[0], x0: r[1], z0: r[2], x1: r[3], z1: r[4], h: r[5] };
      }),
      lamps: lamps, doors: doors, inside: inside, card: cardMesh, cardLight: cardLight,
      beacons: beacons, warhead: bomb.group, structure: structure, mound: hill
    };
    return site;
  }

  /* One notice on two posts, facing +Z, as they stand in the fields. */
  function sign(name) {
    var pictures = sign.picture || (sign.picture = signs()), g = new THREE.Group();
    var s = new Shape();
    notice(s, name, 0, 1.45, 0.04, 0, 1, 1.5);
    var front = s.mesh(new THREE.MeshLambertMaterial({ map: pictures, vertexColors: true }), 'army-sign-face');
    var p = new Shape();
    p.box(0, 0.98, 0, 1.5, 0.94, 0.03, 0x8b8a80);
    p.tube([-0.6, -0.1, -0.05], [-0.62, 2, -0.05], 0.035, 0.035, 0x6d675c, 8);
    p.tube([0.6, -0.1, -0.05], [0.6, 2.02, -0.05], 0.035, 0.035, 0x6d675c, 8);
    var back = p.mesh(new THREE.MeshLambertMaterial({ map: sign.rough || (sign.rough = concrete()), vertexColors: true }), 'army-sign-posts');
    front.castShadow = back.castShadow = true;
    g.add(front, back);
    g.name = 'army-sign';
    return g;
  }

  /* A run of old wire fence along +X from the origin, some posts leaning. */
  function fence(length) {
    var g = new THREE.Group(), p = new Shape(), n = Math.round(length / 3);
    for (var i = 0; i <= n; i++) {
      var x = length * i / n, lean = (hash(i, length) - 0.5) * 0.3;
      p.tube([x, -0.1, 0], [x + lean, 2, lean * 0.6], 0.04, 0.04, 0x73756c, 6);
    }
    var posts = p.mesh(new THREE.MeshLambertMaterial({ map: sign.rough || (sign.rough = concrete()), vertexColors: true }), 'army-fence-posts');
    var geo = new THREE.PlaneGeometry(length, 1.75, n * 2, 1);
    var at = geo.attributes.position, uv = geo.attributes.uv;
    for (i = 0; i < at.count; i++) {
      at.setZ(i, (hash(i, 7) - 0.5) * 0.14);
      if (at.getY(i) > 0) at.setY(i, at.getY(i) - hash(i, 8) * 0.18);
      uv.setXY(i, uv.getX(i) * length / 0.5, uv.getY(i) * 3.5);
    }
    geo.computeVertexNormals();
    var mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: wire(), alphaTest: 0.35, side: THREE.DoubleSide }));
    mesh.position.set(length / 2, 0.95, 0);
    mesh.name = 'army-fence-wire';
    posts.castShadow = true;
    g.add(posts, mesh);
    g.name = 'army-fence';
    g.userData.solids = [{ x: length / 2, z: 0, hx: length / 2, hz: 0.06 }];
    return g;
  }

  /* Two worn ruts through the grass along [x, z] points, in the world. */
  function track(points) {
    var curve = new THREE.CatmullRomCurve3(points.map(function (p) { return new THREE.Vector3(p[0], 0, p[1]); }));
    var length = curve.getLength(), n = Math.round(length / 2.5), pos = [], uv = [], idx = [], col = [];
    for (var i = 0; i <= n; i++) {
      var c = curve.getPointAt(i / n), t = curve.getTangentAt(i / n);
      var fade = Math.min(1, i / 3, (n - i) / 6) * (0.55 + 0.45 * hash(i, 2));
      [-1.35, 1.35].forEach(function (s, k) {
        pos.push(c.x - t.z * s, 0.02, c.z + t.x * s);
        uv.push(k, i * 2.5 / 2.7);
        col.push(1, 1, 1, fade);
      });
      if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2);
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    g.setIndex(idx);
    g.computeVertexNormals();
    var map = canvas(128, 256, function (c2, w, h) {
      for (var i = 0; i < 2600; i++) {
        var rut = hash(i, 1) < 0.5 ? 0.24 : 0.76;
        var x = (rut + (hash(i, 2) + hash(i, 3) - 1) * 0.17) * w, y = hash(i, 4) * h, v = 70 + hash(i, 5) * 60;
        c2.fillStyle = 'rgba(' + Math.round(v * 1.15) + ',' + Math.round(v) + ',' + Math.round(v * 0.72) + ',0.3)';
        c2.beginPath();
        c2.ellipse(x, y, 2 + hash(i, 6) * 4, 3 + hash(i, 7) * 6, 0, 0, 7);
        c2.fill();
      }
    }, true);
    var m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: map, vertexColors: true, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    if (m.geometry.attributes.normal.getY(0) < 0) m.material.side = THREE.BackSide;
    m.receiveShadow = true;
    m.name = 'army-track';
    return m;
  }

  /* Where scrub grows round the mound, in the world: it hides the two ways
     in from everywhere but close by. For the bushes of world/placement.js. */
  function scrub() {
    var spots = [];
    for (var i = 0; i < 30; i++) {
      var a = i / 30 * Math.PI * 2 + 0.07, dx = Math.cos(a) * 23.5, dz = Math.sin(a) * 25.5;
      if (Math.abs(dx) < 5 && dz > 0 || Math.abs(dz - 4) < 4 && dx > 0) continue;
      spots.push({ x: SITE.x + dx + (i * 7 % 5) - 2, z: SITE.z + dz + (i * 3 % 5) - 2 });
    }
    [[-6, 29], [5.8, 28.5], [-8.5, 31.5], [8.8, 32], [25.6, 0], [25.8, 8.2], [29, 3.4]].forEach(function (p) {
      spots.push({ x: SITE.x + p[0], z: SITE.z + p[1], scale: 1.2 });
    });
    return spots;
  }

  return { SITE: SITE, scrub: scrub, build: build, sign: sign, fence: fence, track: track, crosses: crosses };
})();
