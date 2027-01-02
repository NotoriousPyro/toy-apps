/* Real Car — js/world/outer-suburb-yards.js: what people have made of the
 * ground round the Mill Lane houses (world/outer-suburb.js): back yards with
 * washing, bins, sheds, seats and beds, fences mended with what there was,
 * worn paths, a patched lane and a few older cars.
 *
 * RC.outerSuburbYards = {
 *   yards     [{ id, kind, x0, x1, z0, z1, style }] one to a plot
 *   cars      the cars it adds to RC.data.parkedCars
 *   build()   a Group; userData.solids holds the fences,
 *             userData.sheds the sheds' doors and rooms to place
 * }
 * The same town every time. Loads after outer-suburb.js and
 * data/parkedCars.js, before the world is built; needs three.js to build. */
window.RC = window.RC || {};
RC.outerSuburbYards = (function () {
  'use strict';

  function random(seed) {
    var n = (seed ^ 0x2545f491) >>> 0;
    return function () {
      n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
      return n / 4294967296;
    };
  }

  /* x0, x1, z0, z1 behind each house, and what its people are like */
  var YARDS = [];
  function yard(style, x0, x1, z0, z1, block) {
    YARDS.push({ id: 'yard-' + YARDS.length, kind: 'yard', style: style, block: block, x0: x0, x1: x1, z0: z0, z1: z1 });
  }
  /* the two terraces, backs to the south */
  yard('repair', -28, -18, 130, 146, 'west');
  yard('wash', -18, -7.8, 130, 146, 'west');
  yard('neat', -7.8, 3, 130, 146, 'west');
  yard('wash', 34, 44, 130, 147, 'east');
  yard('neat', 44, 54.3, 130, 147, 'east');
  yard('junk', 54.3, 64.5, 130, 147, 'east');
  /* the houses south of the lane */
  yard('wash', -34, -19, 192, 208, 'south');
  yard('junk', -19, -1, 192, 208, 'south');
  yard('neat', -1, 17, 192, 208, 'south');
  yard('repair', 17, 35, 192, 208, 'south');
  yard('grow', 35, 51, 192, 208, 'south');
  /* behind the flats: one shared yard each */
  yard('wash', 58, 70, 192, 208, 'flats');
  yard('junk', 58, 70, 209, 226, 'flats');
  /* the spare ground between the east terrace and the lane */
  yard('grow', 32, 45, 150, 163, 'spare');
  yard('repair', 47, 66, 150, 163, 'spare');

  var CARS = [
    [-19, 175.4, Math.PI / 2, 0x7d8a8f], [17, 175.4, -Math.PI / 2, 0x8a6a52],
    [52, 158, 0.15, 0x6f7f6a], [62, 158.5, -0.08, 0x9a9486], [62, 200, Math.PI, 0x6d4a47]
  ].map(function (c) {
    return { x: c[0], z: c[1], rotationY: c[2], model: 'vehicles.sedan', variant: c[3] };
  });

  var data = RC.data;
  if (data && data.parkedCars) Array.prototype.push.apply(data.parkedCars, CARS);

  /* ---- building ---- */

  /* every piece goes into one list of coloured corners: one mesh to a block */
  function Batch() { this.pos = []; this.nor = []; this.col = []; this.uv = []; }
  Batch.prototype.add = function (geo, x, y, z, css, turn, tilt, roll) {
    var g = geo.index ? geo.toNonIndexed() : geo;
    if (turn || tilt || roll) {
      g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt || 0, turn || 0, roll || 0, 'YXZ')));
    }
    g.translate(x, y, z);
    var p = g.attributes.position, n = g.attributes.normal, c = new THREE.Color(css);
    for (var i = 0; i < p.count; i++) {
      var flat = Math.abs(n.getY(i)) > 0.5, side = Math.abs(n.getX(i)) > Math.abs(n.getZ(i));
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.col.push(c.r, c.g, c.b);
      this.uv.push((side && !flat ? p.getZ(i) : p.getX(i)) / 3, (flat ? p.getZ(i) : p.getY(i)) / 3);
    }
    g.dispose();
  };
  Batch.prototype.box = function (w, h, d, x, y, z, css, turn, tilt, roll) {
    this.add(new THREE.BoxGeometry(w, h, d), x, y, z, css, turn, tilt, roll);
  };
  /* a patch on the ground, ragged at the edge */
  Batch.prototype.patch = function (x, z, w, d, y, css, r) {
    var shape = new THREE.Shape();
    for (var i = 0; i < 14; i++) {
      var a = i / 14 * Math.PI * 2, k = 0.82 + r() * 0.3;
      var px = Math.max(-1, Math.min(1, Math.cos(a) * 1.35 * k)) * w / 2;
      var pz = Math.max(-1, Math.min(1, Math.sin(a) * 1.35 * k)) * d / 2;
      if (i) shape.lineTo(px, pz); else shape.moveTo(px, pz);
    }
    this.add(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), x, y, z, css);
  };
  Batch.prototype.mesh = function (material) {
    var geo = new THREE.BufferGeometry();
    [['position', this.pos, 3], ['normal', this.nor, 3], ['color', this.col, 3], ['uv', this.uv, 2]]
      .forEach(function (a) { geo.setAttribute(a[0], new THREE.Float32BufferAttribute(a[1], a[2])); });
    var mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  };

  function grain() {
    if (typeof document === 'undefined') return null;
    var c = document.createElement('canvas'), r = random(11);
    c.width = c.height = 128;
    var g = c.getContext('2d');
    g.fillStyle = '#e4e4e4';
    g.fillRect(0, 0, 128, 128);
    for (var i = 0; i < 2600; i++) {
      g.fillStyle = ['#ffffff', '#bdbdbd', '#d0d0d0', '#a8a8a8'][i % 4];
      g.fillRect(r() * 128, r() * 128, 1 + r() * 2, 1 + r() * 2);
    }
    var t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  var WOOD = ['#7b5f42', '#8e7354', '#6a543f', '#9a8566'], CLOTH = ['#d9d4c8', '#a8423a', '#3f6294', '#d3a646', '#6f8d6a', '#c9c0d6'];
  function one(list, r) { return list[Math.floor(r() * list.length)]; }

  /* boards, sheets and odd panels, some gone, from (x, z) along x or z */
  function fence(out, solids, x, z, long, alongX, r) {
    for (var at = 0; at < long - 0.3; at += 1.8) {
      var w = Math.min(1.75, long - at), mid = at + w / 2;
      var fx = alongX ? x + mid : x, fz = alongX ? z : z + mid, turn = alongX ? 0 : Math.PI / 2;
      var dx = alongX ? 1 : 0, dz = 1 - dx, kind = r();
      if (kind < 0.08) continue;                              /* a gap */
      var high = 1.25 + r() * 0.35;
      [-w / 2, w / 2].forEach(function (end) {
        out.box(0.09, high + 0.12, 0.09, fx + dx * end, (high + 0.12) / 2, fz + dz * end, '#55422f');
      });
      if (kind < 0.62) {
        var wood = one(WOOD, r);
        for (var s = -w / 2 + 0.11; s < w / 2; s += 0.19) {
          out.box(0.15, high - r() * 0.12, 0.03, fx + dx * s, high / 2, fz + dz * s,
            r() < 0.1 ? one(WOOD, r) : wood, turn, 0, r() < 0.07 ? 0.14 : 0);
        }
      } else if (kind < 0.86) {
        /* corrugated sheet, rusting */
        var rust = r() < 0.5;
        for (var k = -w / 2 + 0.06; k < w / 2; k += 0.12) {
          out.box(0.11, high, Math.round(k * 25) % 2 ? 0.035 : 0.065, fx + dx * k, high / 2, fz + dz * k,
            Math.round(k * 25) % 2 ? (rust ? '#86502f' : '#8b9297') : (rust ? '#6b4430' : '#6f767c'), turn);
        }
      } else {
        out.box(w, high * 0.85, 0.05, fx, high / 2, fz, one(['#4f6d86', '#b9b2a0', '#5d7257'], r), turn, 0, (r() - 0.5) * 0.08);
      }
      solids.push({ x: fx, z: fz, hx: alongX ? w / 2 : 0.06, hz: alongX ? 0.06 : w / 2 });
    }
  }

  function bin(out, x, z, turn, r) {
    var body = one(['#2c4a36', '#33373b', '#274a72'], r), c = Math.cos(turn), s = Math.sin(turn);
    out.box(0.58, 0.9, 0.66, x, 0.53, z, body, turn);
    out.box(0.64, 0.07, 0.74, x, 1.01, z, body, turn, r() < 0.2 ? -0.35 : 0);
    [-0.26, 0.26].forEach(function (w) {
      out.add(new THREE.CylinderGeometry(0.1, 0.1, 0.07, 10).rotateZ(Math.PI / 2),
        x + c * w + s * 0.28, 0.1, z - s * w + c * 0.28, '#151617', turn);
    });
  }

  /* two posts, a sagging line and what hangs on it */
  function laundry(out, x0, x1, z, r) {
    var long = x1 - x0;
    [x0, x1].forEach(function (x) {
      out.box(0.08, 2, 0.08, x, 1, z, '#8c9094');
      out.box(0.06, 0.06, 0.7, x, 1.98, z, '#8c9094');
    });
    [-0.28, 0.28].forEach(function (dz) {
      out.box(long, 0.012, 0.012, (x0 + x1) / 2, 1.9, z + dz, '#d8d8d8');
      for (var x = x0 + 0.4; x < x1 - 0.5; x += 0.25) {
        if (r() > 0.35) continue;
        var w = 0.35 + r() * 0.45, h = 0.35 + r() * 0.7;
        out.box(w, h, 0.018, x + w / 2, 1.89 - h / 2, z + dz, one(CLOTH, r), (r() - 0.5) * 0.1, (r() - 0.5) * 0.18);
        x += w;
      }
    });
  }

  function chair(out, x, z, turn, css) {
    var c = Math.cos(turn), s = Math.sin(turn);
    out.box(0.48, 0.06, 0.46, x, 0.45, z, css, turn);
    out.box(0.48, 0.5, 0.05, x - s * 0.22, 0.73, z - c * 0.22, css, turn, -0.1);
    [[-0.2, -0.19], [0.2, -0.19], [-0.2, 0.19], [0.2, 0.19]].forEach(function (p) {
      out.box(0.05, 0.43, 0.05, x + c * p[0] + s * p[1], 0.215, z - s * p[0] + c * p[1], '#3b3d40', turn);
    });
  }

  function seating(out, x, z, r, neat) {
    out.box(0.8, 0.05, 0.8, x, 0.68, z, neat ? '#e9e6dd' : one(WOOD, r), r());
    out.box(0.08, 0.66, 0.08, x, 0.34, z, '#555a5e');
    var css = neat ? '#e9e6dd' : one(['#b8b3a4', '#7d3f36', '#4c6a4d'], r);
    chair(out, x - 0.75, z + r() * 0.2, Math.PI / 2, css);
    chair(out, x + 0.75, z - r() * 0.3, -Math.PI / 2 + (neat ? 0 : r()), css);
    if (neat) {
      out.box(0.05, 1.5, 0.05, x, 1.4, z, '#d8d8d8');
      out.add(new THREE.ConeGeometry(1.15, 0.38, 10), x, 2.3, z, one(['#a8423a', '#2f6a8c', '#d3a646'], r));
    }
  }

  function plant(out, x, y, z, size, r, bloom) {
    out.add(new THREE.IcosahedronGeometry(size, 0), x, y + size * 0.6, z, one(['#4d6b2f', '#5f7d38', '#3f5a2c'], r), r() * 3);
    if (bloom) out.add(new THREE.IcosahedronGeometry(size * 0.45, 0), x, y + size * 1.45, z, one(['#c2476a', '#e0b23c', '#e8e2ee'], r));
  }

  function bed(out, x, z, w, d, r) {
    out.box(w, 0.28, d, x, 0.14, z, one(WOOD, r));
    out.box(w - 0.14, 0.02, d - 0.14, x, 0.29, z, '#4a3626');
    for (var px = x - w / 2 + 0.3; px < x + w / 2 - 0.2; px += 0.42) {
      for (var pz = z - d / 2 + 0.28; pz < z + d / 2 - 0.15; pz += 0.4) plant(out, px, 0.27, pz, 0.11 + r() * 0.07, r, r() < 0.15);
    }
  }

  /* a shed he can walk into (models/outbuilding-rooms.js), its door to the
     house; sheds gets what places it */
  function shed(sheds, x, z, r) {
    var wall = one(['#6f5a43', '#7b8388', '#5c6e59'], r);
    var tarp = r() < 0.6 ? [['#35679a', 1.1, 0.05, 0.9, -0.5, 2.37, -0.2]] : [];
    sheds.push(RC.models.outbuildings.spec('shed', x, z, Math.PI, 2.4, 1.8,
      { wall: wall, roof: '#6d5747', door: '#3f3a33', trim: '#463a2c' }, tarp));
  }

  /* pallets, timber, tyres and a ladder: work half done */
  function works(out, x, z, r) {
    for (var i = 0; i < 2 + r() * 3; i++) {
      for (var b = -0.5; b <= 0.5; b += 0.25) out.box(0.18, 0.04, 1.1, x + b, 0.1 + i * 0.16, z, one(WOOD, r), 0.1 * i);
    }
    for (var t = 0; t < 6; t++) out.box(2.2, 0.06, 0.14, x + 2 + r() * 0.15, 0.05 + t * 0.065, z + (t % 3) * 0.16, one(WOOD, r), r() * 0.1);
    for (var k = 0; k < 3; k++) {
      out.add(new THREE.TorusGeometry(0.28, 0.11, 6, 14).rotateX(Math.PI / 2), x - 1.5, 0.12 + k * 0.2, z + 0.9, '#1c1d1f');
    }
    /* the ladder lies where it was put down: there is nothing to lean it on */
    [-0.22, 0.22].forEach(function (side) { out.box(0.05, 0.07, 2.4, x + 0.6 + side, 0.06, z + 2.1, '#a9adb1'); });
    for (var step = 0; step < 7; step++) out.box(0.44, 0.04, 0.05, x + 0.6, 0.07, z + 1.1 + step * 0.33, '#a9adb1');
  }

  var GROUND = { neat: '#57803a', wash: '#7b7a52', repair: '#7d6e58', junk: '#716a55', grow: '#6a7440' };

  function dress(out, solids, sheds, y, seed) {
    var r = random(seed), w = y.x1 - y.x0, d = y.z1 - y.z0, cx = (y.x0 + y.x1) / 2;
    /* the houses of the south row and the flats look north and west */
    function at(fx, fz) { return [y.x0 + fx * w, y.z0 + fz * d]; }
    out.patch(cx, y.z0 + d / 2, w - 0.2, d, 0.012 + (seed % 3) * 0.001, GROUND[y.style], r);
    /* the path trodden from the house to the back */
    var px = y.x0 + w * (0.4 + r() * 0.2);
    for (var z = y.z0; z < y.z1 - 1; z += 1.1) {
      px += (r() - 0.5) * 0.35;
      out.patch(px, z + 0.6, 0.9, 1.5, 0.02 + r() * 0.002, y.style === 'neat' ? '#b7ad9a' : '#8d7c61', r);
    }
    var left = y.x0 + 2.4, right = y.x1 - 2.4, p;
    /* what grows by itself, and thickest along the fences */
    for (var g = 0; y.style !== 'neat' && g < 70; g++) {
      var gx = y.x0 + 0.2 + r() * (w - 0.4), gz = y.z0 + 0.5 + r() * (d - 0.8);
      if (g < 45) gx = g % 2 ? y.x0 + 0.15 + r() * 0.5 : y.x1 - 0.15 - r() * 0.5;
      out.add(new THREE.ConeGeometry(0.07 + r() * 0.1, 0.12 + r() * 0.2, 5), gx, 0.07, gz,
        one(['#5f6b32', '#717c3d', '#4f5f2e'], r), r() * 3);
    }
    bin(out, y.x0 + 0.7, y.z0 + 0.9, Math.PI / 2, r);
    if (r() < 0.6) bin(out, y.x0 + 0.7, y.z0 + 1.75, Math.PI / 2 + 0.1, r);
    if (y.style === 'wash') {
      laundry(out, y.x0 + 1.2, y.x1 - 1.4, y.z0 + d * 0.55, r);
      p = at(0.72, 0.2); seating(out, Math.min(right, p[0]), p[1], r, false);
      bed(out, left, y.z1 - 1.5, 2.6, 1.1, r);
      shed(sheds, right, y.z1 - 1.7, r);
    } else if (y.style === 'neat') {
      p = at(0.25, 0.22);
      out.box(3.4, 0.05, 2.8, left + 0.3, 0.035, p[1], '#b9b3a6');
      seating(out, left + 0.3, p[1], r, true);
      bed(out, right, y.z0 + d * 0.45, 1.4, 3.2, r);
      for (var f = y.x0 + 0.8; f < y.x1 - 0.6; f += 0.75) plant(out, f, 0, y.z1 - 0.7, 0.24 + r() * 0.14, r, true);
      shed(sheds, left, y.z1 - 2.4, r);
    } else if (y.style === 'repair') {
      works(out, left + 0.4, y.z0 + d * 0.5, r);
      shed(sheds, right, y.z1 - 1.7, r);
      out.patch(right - 0.6, y.z0 + 3, 3, 3.4, 0.022, '#63605a', r);
      chair(out, right - 0.4, y.z0 + 3, r() * 6, '#7d3f36');
      /* a trailer being mended */
      p = at(0.65, 0.68);
      solids.push({ x: p[0], z: p[1], hx: 0.9, hz: 1.2 });
      out.box(1.5, 0.35, 2.2, p[0], 0.62, p[1], '#4f6d86', 0.2);
      out.box(1.38, 0.02, 2.08, p[0], 0.8, p[1], '#33373b', 0.2);
      out.box(0.07, 0.07, 1.3, p[0] + 0.33, 0.5, p[1] + 1.65, '#555a5e', 0.2);
      out.box(1.66, 0.09, 0.09, p[0], 0.36, p[1], '#555a5e', 0.2);          /* the axle */
      [-0.85, 0.85].forEach(function (side) {
        out.add(new THREE.TorusGeometry(0.24, 0.1, 6, 14).rotateY(Math.PI / 2),
          p[0] + side * Math.cos(0.2), 0.34, p[1] - side * Math.sin(0.2), '#1c1d1f', 0.2);
      });
    } else if (y.style === 'junk') {
      shed(sheds, left, y.z1 - 1.6, r);
      works(out, right - 1.4, y.z1 - 5, r);
      /* a sofa put out, and its cushion on the ground */
      solids.push({ x: right, z: y.z0 + 2.9, hx: 0.95, hz: 0.55 });
      out.box(1.9, 0.4, 0.8, right, 0.32, y.z0 + 3, '#6b5a52', 0.25);
      out.box(1.9, 0.6, 0.24, right - 0.08, 0.7, y.z0 + 2.7, '#5e4e47', 0.25);
      out.box(0.6, 0.16, 0.6, right - 1.5, 0.1, y.z0 + 3.6, '#5e4e47', 1);
      laundry(out, y.x0 + 1.5, y.x0 + 5, y.z0 + d * 0.48, r);
      for (var j = 0; j < 14; j++) plant(out, y.x0 + 0.6 + r() * (w - 1.2), 0, y.z1 - 0.5 - r() * 2, 0.16 + r() * 0.22, r, false);
      /* a bathtub that never left, crates and a child's frame swing */
      p = at(0.28, 0.5);
      solids.push({ x: p[0], z: p[1], hx: 0.8, hz: 0.6 });
      out.box(1.7, 0.45, 0.75, p[0], 0.25, p[1], '#dcd8cc', 0.5);
      out.box(1.45, 0.02, 0.52, p[0], 0.485, p[1], '#6d7265', 0.5);
      for (var k = 0; k < 7; k++) {
        out.box(0.5, 0.34, 0.4, p[0] + 2 + (k % 3) * 0.55, 0.18 + Math.floor(k / 3) * 0.35, p[1] + 1.6 + r() * 0.15,
          one(['#a8423a', '#3f6294', '#9a8566'], r), r() * 0.4);
      }
    } else {
      for (var row = 0; row < 3 && y.z0 + 3 + row * 3.2 < y.z1 - 1; row++) {
        bed(out, left + 0.4, y.z0 + 3 + row * 3.2, 3, 1.2, r);
        bed(out, right - 0.4, y.z0 + 3 + row * 3.2, 3, 1.2, r);
      }
      out.add(new THREE.CylinderGeometry(0.34, 0.34, 0.9, 14), y.x1 - 0.7, 0.45, y.z1 - 0.8, '#2f5a7c');
      for (var t = 0; t < 3; t++) {
        out.add(new THREE.TorusGeometry(0.24, 0.1, 6, 14).rotateX(Math.PI / 2), left + t * 0.9, 0.1, y.z0 + 1.2, '#1c1d1f');
        plant(out, left + t * 0.9, 0.05, y.z0 + 1.2, 0.18, r, true);
      }
    }
  }

  /* the lane and the cut through: patches, seams, holes and drain covers */
  function paving(out) {
    var r = random(5);
    (RC.outerSuburb ? RC.outerSuburb.lanes : []).forEach(function (l) {
      var alongX = l.x1 - l.x0 > l.z1 - l.z0;
      var long = alongX ? l.x1 - l.x0 : l.z1 - l.z0, wide = alongX ? l.z1 - l.z0 : l.x1 - l.x0;
      for (var s = 2; s < long - 3; s += 3 + r() * 6) {
        var across = 0.8 + r() * (wide - 1.6);
        var x = alongX ? l.x0 + s : l.x0 + across, z = alongX ? l.z0 + across : l.z0 + s;
        var pick = r(), w = 0.8 + r() * 2.2, d = 0.6 + r() * 1.2;
        if (pick < 0.55) out.patch(x, z, alongX ? w : d, alongX ? d : w, 0.043, one(['#3d3e41', '#48494b', '#6b6a68'], r), r);
        else if (pick < 0.75) out.patch(x, z, 0.5 + r() * 0.6, 0.4 + r() * 0.5, 0.045, '#262628', r);
        else if (pick < 0.88) out.box(alongX ? w * 1.6 : 0.05, 0.004, alongX ? 0.05 : w * 1.6, x, 0.046, z, '#242527', (r() - 0.5) * 0.4);
        else out.add(new THREE.CircleGeometry(0.34, 14).rotateX(-Math.PI / 2), x, 0.047, z, '#55504a');
      }
    });
    /* worn ways in to the cars on the spare ground, and under the rest */
    CARS.forEach(function (c) {
      out.patch(c.x, c.z, Math.abs(Math.sin(c.rotationY)) > 0.7 ? 5.4 : 2.8,
        Math.abs(Math.sin(c.rotationY)) > 0.7 ? 2.6 : 5.6, 0.028, '#77705f', r);
    });
    out.patch(57, 164.5, 13, 5, 0.019, '#7a715e', r);
  }

  function build() {
    var root = new THREE.Group();
    root.name = 'outer-suburb-yards';
    var solids = root.userData.solids = [];
    root.userData.sheds = [];
    var material = new THREE.MeshStandardMaterial({ vertexColors: true, map: grain(), roughness: 0.93,
      side: THREE.DoubleSide });
    var blocks = {};
    function block(name) { return blocks[name] || (blocks[name] = new Batch()); }
    YARDS.forEach(function (y, i) {
      var out = block(y.block), r = random(i * 97 + 3);
      dress(out, solids, root.userData.sheds, y, i * 31 + 7);
      /* the fence to the next plot, and across the far end */
      if (y.block !== 'spare') {
        fence(out, solids, y.x0, y.z0 + 0.4, y.z1 - y.z0 - 0.4, false, r);
        if (!YARDS[i + 1] || YARDS[i + 1].block !== y.block || y.block === 'flats') {
          fence(out, solids, y.x1, y.z0 + 0.4, y.z1 - y.z0 - 0.4, false, r);
        }
        /* the far end, with a way out through it */
        var half = (y.x1 - y.x0) / 2;
        fence(out, solids, y.x0, y.z1, half - 0.7, true, r);
        fence(out, solids, y.x0 + half + 0.7, y.z1, half - 0.7, true, r);
        out.box(1.2, 1.1, 0.05, y.x0 + half - 0.15, 0.6, y.z1 + 0.45, '#5a4a36', -0.9);   /* its gate, open */
      }
    });
    paving(block('lane'));
    /* bins put out by the lane */
    var r = random(23);
    [-31, -13, 5, 23.5, 41].forEach(function (x) { bin(block('lane'), x, 174.4, Math.PI + (r() - 0.5) * 0.5, r); });
    Object.keys(blocks).forEach(function (name) {
      var mesh = blocks[name].mesh(material);
      mesh.name = 'yards-' + name;
      root.add(mesh);
    });
    return root;
  }

  return { yards: YARDS, cars: CARS, build: build };
})();
