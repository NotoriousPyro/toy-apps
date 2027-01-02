/* Real Car — js/models/house-gardens.js: the town's front gardens and
 * backyards, laid out on the plots of world/city-lots.js. Borders and low
 * hedges by the street; behind the house some of a patio with table and
 * chairs, vegetable beds, a shed, a tree, a washing line, and open lawn.
 *
 * RC.models.houseGardens = { plan(parcels, keep), build(parcels, keep, fences) }
 *   keep   spots { x0, x1, z0, z1 } in the world that stay clear
 *   fences boxes of what already borders a plot: no hedge is set in one
 *   plan   -> [{ id, district, upkeep, items: [{ kind, x, z, w, d, turn }] }]
 *          in the world's x and z; the same plots give the same gardens
 *   build  -> [Group], one to a piece of town. userData.solids holds the
 *          sheds and tree trunks. The small things are left out far off. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.houseGardens = (function () {
  'use strict';

  var PIECE = 50;          /* m, one group of meshes */
  var SMALL_SEEN = 110;    /* m, beyond which flowers and furniture are left out */

  function random(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function seedOf(id) {
    var h = 2166136261;
    for (var i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  function overlap(a, b) {
    return a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
  }

  /* ---- what goes where ---- */

  function garden(lot, taken, fences) {
    var r = random(seedOf(lot.id));
    var centre = lot.district === 'centre';
    var upkeep = centre ? (r() < 0.75 ? 'neat' : 'plain') : ['neat', 'plain', 'plain', 'wild'][Math.floor(r() * 4)];
    var items = [], mine = [];
    var turn = lot.rotationY;

    /* kind, middle and size in the plot's own frame */
    function put(kind, x, z, w, d, flat) {
      var a = lot.toWorld(x - w / 2, z - d / 2), b = lot.toWorld(x + w / 2, z + d / 2);
      var box = { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) };
      var local = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
      var reserved = [lot.path, lot.drive, lot.pool].some(function (k) { return k && overlap(local, k); });
      if (reserved || taken.some(function (k) { return overlap(box, k); }) ||
          kind === 'hedge' && fences.some(function (k) { return overlap(box, k); }) ||
          !flat && mine.some(function (k) { return overlap(local, k); })) return false;
      if (!flat) mine.push(local);
      var at = lot.toWorld(x, z);
      items.push({ kind: kind, x: at.x, z: at.z, w: w, d: d, turn: turn });
      return true;
    }

    var f = lot.footprint, front = lot.path.z1 - f.z1, door = (lot.path.x0 + lot.path.x1) / 2;

    /* under the front windows, each side of the door */
    if (front >= 1.2) {
      [[f.x0 + 0.1, door - 1.1], [door + 1.1, f.x1 - 0.1]].forEach(function (side) {
        var long = side[1] - side[0];
        if (long < 1) return;
        var kind = upkeep === 'neat' ? (r() < 0.6 ? 'flowers' : 'shrubs') :
          upkeep === 'wild' ? 'weeds' : r() < 0.5 ? 'shrubs' : null;
        if (kind) put(kind, (side[0] + side[1]) / 2, f.z1 + 0.45, long, 0.6);
      });
    }
    /* along the pavement, and a tree where there is room */
    if (front >= 3) {
      var edge = lot.path.z1 - 0.45;
      if (upkeep !== 'wild' && r() < 0.5) {
        [[f.x0, door - 1.2], [door + 1.2, f.x1]].forEach(function (side) {
          if (side[1] - side[0] > 1.2) put('hedge', (side[0] + side[1]) / 2, edge, side[1] - side[0], 0.5);
        });
      }
      if (!centre && front >= 5 && r() < 0.6) {
        var x = r() < 0.5 ? f.x0 + 1 : f.x1 - 1;
        put('tree', x, f.z1 + front * 0.55, 0.5, 0.5);
      }
    }

    var yard = lot.yard;
    if (yard && yard.z1 - yard.z0 >= 2.5) {
      var x0 = yard.x0 + 0.3, x1 = yard.x1 - 0.3, far = yard.z0 + 0.3, deep = yard.z1 - yard.z0;
      var wide = x1 - x0, flip = r() < 0.5 ? 1 : -1;
      /* across(0..1) runs from one side fence to the other */
      function across(t, w) { return (flip > 0 ? x0 + w / 2 + t * (wide - w) : x1 - w / 2 - t * (wide - w)); }
      if (upkeep !== 'wild' ? r() < 0.75 : r() < 0.3) {
        var pw = Math.min(4, wide * 0.55), pd = Math.min(2.8, deep - 1);
        if (put('patio', across(0, pw), f.z0 - pd / 2 - 0.05, pw, pd)) {
          put('table', across(0, pw), f.z0 - pd / 2 - 0.05, 1.8, 1.6, true);
        }
      }
      var picks = ['shed', 'beds', 'tree', 'line', 'bench', 'flowers']
        .map(function (kind) { return [r(), kind]; })
        .sort(function (a, b) { return a[0] - b[0]; })
        .slice(0, 2 + (deep >= 6 ? 1 : 0))
        .map(function (p) { return p[1]; });
      picks.forEach(function (kind) {
        if (kind === 'shed' && deep >= 3.5) {
          var sx = across(1, 2.6);
          /* nothing is set against its door afterwards */
          if (put('shed', sx, far + 1.1, 2.6, 2.2)) mine.push({ x0: sx - 1.3, x1: sx + 1.3, z0: far + 2.2, z1: far + 3 });
        }
        else if (kind === 'beds') {
          var w = Math.min(3.2, wide * 0.4);
          put(upkeep === 'wild' ? 'weeds' : 'beds', across(0.1, w), far + 0.9, w, 1.8);
        } else if (kind === 'tree') put('tree', across(r(), 0.5), far + 0.8, 0.5, 0.5);
        else if (kind === 'line' && wide >= 5) put('line', across(0.5, 3.4), yard.z0 + deep * 0.45, 3.4, 0.4);
        else if (kind === 'bench') put('bench', across(0.75, 1.6), far + 0.4, 1.6, 0.6);
        else if (kind === 'flowers') put(upkeep === 'wild' ? 'weeds' : 'flowers', across(0.5, wide * 0.6), far + 0.35, wide * 0.6, 0.6);
      });
      /* the back of the plot, closed here and there */
      for (var t = 0; t < 1; t += 1.6 / wide) {
        if (r() < (upkeep === 'neat' ? 0.6 : 0.35)) put('shrubs', across(t, 1.2), far + 0.35, 1.2, 0.6);
      }
    }
    return { id: lot.id, district: lot.district, upkeep: upkeep, items: items };
  }

  function plan(parcels, keep, fences) {
    var houses = parcels.map(function (lot) {
      var f = lot.footprint, a = lot.toWorld(f.x0, f.z0), b = lot.toWorld(f.x1, f.z1);
      return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) };
    });
    var taken = houses.concat(keep || []);
    return parcels.map(function (lot) {
      var made = garden(lot, taken, fences || []);
      /* a neighbour's plot may overlap this one: nothing stands twice */
      made.items.forEach(function (it) {
        var across = Math.abs(Math.sin(it.turn)) > 0.5;
        var w = across ? it.d : it.w, d = across ? it.w : it.d;
        taken.push({ x0: it.x - w / 2, x1: it.x + w / 2, z0: it.z - d / 2, z1: it.z + d / 2 });
      });
      return made;
    });
  }

  /* ---- drawing it ---- */

  var solid = null, boxShape = null, blobShape = null, leafShape = null;

  /* one colour-per-corner mesh from many boxes and rough balls */
  function Batch() {
    this.position = [];
    this.normal = [];
    this.color = [];
    this.index = [];
  }
  Batch.prototype.add = function (shape, colour, matrix) {
    var p = shape.attributes.position, n = shape.attributes.normal;
    var v = new THREE.Vector3(), turn = new THREE.Matrix3().getNormalMatrix(matrix);
    var c = new THREE.Color(colour);
    var shade = shape.userData.shade;      /* leaves: light and dark, place by place */
    var from = this.position.length / 3, corners = shape.index;
    for (var j = 0; j < (corners || p).count; j++) this.index.push(from + (corners ? corners.getX(j) : j));
    for (var i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(matrix);
      this.position.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(turn).normalize();
      this.normal.push(v.x, v.y, v.z);
      var k = shade ? shade[i] : 1;
      this.color.push(c.r * k, c.g * k, c.b * k);
    }
  };
  function packed(Type, one, values) {
    var out = new Type(values.length);
    for (var i = 0; i < values.length; i++) out[i] = Math.round(Math.min(1, values[i]) * one);
    return new THREE.BufferAttribute(out, 3, true);
  }
  Batch.prototype.mesh = function () {
    if (!this.position.length) return null;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    /* whole numbers are near enough, and half the memory */
    geo.setAttribute('normal', packed(Int16Array, 32767, this.normal));
    geo.setAttribute('color', packed(Uint16Array, 65535, this.color));
    geo.setIndex(this.index);
    var m = new THREE.Mesh(geo, solid);
    m.castShadow = m.receiveShadow = true;
    return m;
  };

  var GREENS = [0x36522a, 0x435f2f, 0x2f4826, 0x4d6634];
  var BLOOMS = [0xd94f5c, 0xe8c145, 0xe9e4da, 0x9b6bc4, 0xe27a3a];

  function draw(item, big, small, ox, oz, r) {
    var base = new THREE.Matrix4().makeRotationY(item.turn).setPosition(item.x - ox, 0, item.z - oz);
    var w = item.w, d = item.d;
    function place(into, shape, colour, sx, sy, sz, x, y, z, rx, ry, rz) {
      var m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)),
        new THREE.Vector3(sx, sy, sz));
      into.add(shape, colour, m.premultiply(base));
    }
    function box(into, colour, sx, sy, sz, x, y, z, rx, ry, rz) {
      place(into, boxShape, colour, sx, sy, sz, x, y, z, rx, ry, rz);
    }
    function blob(into, colour, sx, sy, sz, x, y, z) {
      place(into, sx > 0.15 ? leafShape : blobShape, colour, sx, sy, sz, x, y, z, r() * 3, r() * 6, 0);
    }
    function pick(list) { return list[Math.floor(r() * list.length)]; }
    var i, n, x;

    if (item.kind === 'flowers' || item.kind === 'shrubs' || item.kind === 'weeds') {
      if (item.kind !== 'weeds') {
        box(big, 0x4a3526, w, 0.07, d, 0, 0.035, 0);
        box(big, 0x8f8a80, w + 0.12, 0.1, 0.08, 0, 0.05, d / 2 + 0.04);
      }
      n = Math.max(2, Math.round(w / (item.kind === 'shrubs' ? 0.65 : 0.34)));
      for (i = 0; i < n; i++) {
        x = -w / 2 + (i + 0.5) * w / n;
        var z = (r() - 0.5) * d * 0.4;
        if (item.kind === 'shrubs') {
          var s = 0.26 + r() * 0.16;
          blob(big, pick(GREENS), s, s * 1.1, s * 0.9, x, s * 0.75, z);
        } else if (item.kind === 'weeds') {
          for (var k = 0; k < 3; k++) {
            var h = 0.15 + r() * 0.35;
            box(small, pick([0x66702f, 0x84803f, 0x4f6a2c]), 0.03, h, 0.03, x + (r() - 0.5) * 0.3, h / 2,
              (r() - 0.5) * d, (r() - 0.5) * 0.8, 0, (r() - 0.5) * 0.8);
          }
        } else {
          blob(small, pick(GREENS), 0.17, 0.13, 0.17, x, 0.16, z);
          var bloom = pick(BLOOMS);
          for (var j = 0; j < 3; j++) {
            blob(small, bloom, 0.055, 0.045, 0.055, x + (r() - 0.5) * 0.24, 0.27 + r() * 0.05, z + (r() - 0.5) * 0.24);
          }
        }
      }
    } else if (item.kind === 'hedge') {
      for (x = -w / 2 + 0.24; x < w / 2 - 0.1; x += 0.4) {
        blob(big, pick(GREENS), 0.33, 0.34, d * 0.55, x, 0.29, (r() - 0.5) * 0.06);
      }
    } else if (item.kind === 'tree') {
      var tall = 2 + r() * 0.8, leaf = pick(GREENS);
      box(big, 0x5a4332, 0.24, tall, 0.24, 0, tall / 2, 0);
      box(small, 0x5a4332, 0.1, 0.9, 0.1, 0.25, tall * 0.9, 0, 0, 0, -0.7);
      blob(big, leaf, 1.25, 1.05, 1.25, 0, tall + 0.7, 0);
      blob(big, pick(GREENS), 0.85, 0.75, 0.85, 0.65, tall + 0.4, 0.25);
      blob(big, pick(GREENS), 0.8, 0.8, 0.8, -0.55, tall + 1.15, -0.2);
    } else if (item.kind === 'shed') {
      var shed = RC.models.outbuildings.plan('shed', w, d);
      RC.models.outbuildings.walls(shed, pick([0x7a5b3e, 0x5f6b55, 0x8a6f52]), 0xd9d2c0, 0x3d3f42)
        .forEach(function (b) { box(big, b[0], b[1], b[2], b[3], b[4], b[5] + b[2] / 2, b[6]); });
    } else if (item.kind === 'patio') {
      var stone = pick([0xa8a29a, 0x9c7b66, 0xb3ac9b]);
      var across = Math.max(2, Math.round(w / 0.7)), along = Math.max(2, Math.round(d / 0.7));
      for (i = 0; i < across; i++) {
        for (n = 0; n < along; n++) {
          box(big, new THREE.Color(stone).multiplyScalar(0.9 + r() * 0.18), w / across - 0.03, 0.05, d / along - 0.03,
            -w / 2 + (i + 0.5) * w / across, 0.025, -d / 2 + (n + 0.5) * d / along);
        }
      }
    } else if (item.kind === 'table') {
      var paint = pick([0xe8e6df, 0x3b4045, 0x8a6a48]);
      box(small, paint, 0.85, 0.04, 0.85, 0, 0.74, 0);
      box(small, paint, 0.08, 0.72, 0.08, 0, 0.38, 0);
      [-1, 1].forEach(function (side) {
        var cx = side * 0.68;
        box(small, paint, 0.42, 0.04, 0.42, cx, 0.46, 0);
        box(small, paint, 0.04, 0.45, 0.42, cx + side * 0.2, 0.72, 0);
        [-0.17, 0.17].forEach(function (a) {
          [-0.17, 0.17].forEach(function (b) { box(small, paint, 0.035, 0.45, 0.035, cx + a, 0.23, b); });
        });
      });
    } else if (item.kind === 'beds') {
      [-1, 1].forEach(function (side) {
        var z = side * d * 0.27;
        box(big, 0x7b5a3a, w, 0.24, 0.62, 0, 0.12, z);
        box(small, 0x3c2a1e, w - 0.1, 0.02, 0.52, 0, 0.25, z);
        var crop = pick(GREENS), fruit = r() < 0.5;
        for (x = -w / 2 + 0.2; x < w / 2 - 0.1; x += 0.3) {
          blob(small, crop, 0.11, 0.1, 0.13, x, 0.32, z + (r() - 0.5) * 0.1);
          if (fruit) blob(small, 0xc23b2a, 0.035, 0.035, 0.035, x + 0.06, 0.34, z + 0.1);
        }
      });
    } else if (item.kind === 'line') {
      [-1, 1].forEach(function (side) {
        box(big, 0x8d9094, 0.07, 1.8, 0.07, side * w / 2, 0.9, 0);
        box(small, 0x8d9094, 0.06, 0.05, 0.5, side * w / 2, 1.8, 0);
      });
      box(small, 0xd8d8d8, w, 0.012, 0.012, 0, 1.76, 0);
      for (x = -w / 2 + 0.3; x < w / 2 - 0.5; x += 0.55 + r() * 0.3) {
        var long = 0.35 + r() * 0.5;
        box(small, pick([0xe9e4da, 0x5f7fa8, 0xb2474e, 0x6f9a6a, 0x4a4a52]), 0.3 + r() * 0.2, long, 0.012,
          x + 0.2, 1.75 - long / 2, 0, (r() - 0.5) * 0.15, 0, 0);
      }
    } else if (item.kind === 'bench') {
      box(small, 0x8a6a48, w, 0.06, 0.45, 0, 0.45, 0);
      box(small, 0x8a6a48, w, 0.28, 0.05, 0, 0.74, -0.24, -0.12, 0, 0);
      [-1, 1].forEach(function (side) {
        box(small, 0x2f3134, 0.06, 0.45, 0.42, side * (w / 2 - 0.1), 0.225, 0);
        box(small, 0x2f3134, 0.05, 0.45, 0.05, side * (w / 2 - 0.1), 0.65, -0.23);
      });
    }
  }

  /* a ragged ball, lit as a round mass and not facet by facet */
  function foliage() {
    var geo = new THREE.IcosahedronGeometry(1, 1), p = geo.attributes.position;
    var n = geo.attributes.normal, shade = [], v = new THREE.Vector3();
    for (var i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      /* the same for each face that meets at a corner */
      var h = Math.sin(v.x * 91.7 + v.y * 47.3 + v.z * 63.1) * 43758.5453;
      h -= Math.floor(h);
      n.setXYZ(i, v.x, v.y, v.z);
      p.setXYZ(i, v.x * (0.8 + h * 0.4), v.y * (0.8 + h * 0.4), v.z * (0.8 + h * 0.4));
      shade.push(0.65 + h * 0.6 + v.y * 0.18);
    }
    geo.userData.shade = shade;
    return geo;
  }

  function build(parcels, keep, fences) {
    if (!solid) {
      solid = new THREE.MeshLambertMaterial({ vertexColors: true });
      boxShape = new THREE.BoxGeometry(1, 1, 1);
      blobShape = new THREE.IcosahedronGeometry(1, 0);
      leafShape = foliage();
    }
    var pieces = {};
    plan(parcels, keep, fences).forEach(function (made) {
      var r = random(seedOf(made.id) ^ 0x9e3779b9);
      made.items.forEach(function (item) {
        var i = Math.floor(item.x / PIECE), j = Math.floor(item.z / PIECE), key = i + ',' + j;
        var piece = pieces[key] || (pieces[key] = { x: (i + 0.5) * PIECE, z: (j + 0.5) * PIECE,
          big: new Batch(), small: new Batch(), solids: [], sheds: [] });
        draw(item, piece.big, piece.small, piece.x, piece.z, r);
        if (item.kind === 'shed') {
          piece.sheds.push(RC.models.outbuildings.spec('shed', item.x, item.z, item.turn, item.w, item.d,
            { door: 0x6e4f36, trim: 0xd9d2c0 }));
        }
        if (item.kind === 'shed' || item.kind === 'tree') {
          var across = Math.abs(Math.sin(item.turn)) > 0.5, shed = item.kind === 'shed';
          piece.solids.push({ x: item.x - piece.x, z: item.z - piece.z,
            hx: shed ? (across ? item.d : item.w) / 2 : 0.18, hz: shed ? (across ? item.w : item.d) / 2 : 0.18,
            hollow: shed });
        }
      });
    });
    return Object.keys(pieces).map(function (key) {
      var piece = pieces[key], group = new THREE.Group();
      group.name = 'house-gardens';
      group.position.set(piece.x, 0, piece.z);
      group.userData.solids = piece.solids;
      group.userData.sheds = piece.sheds;
      var big = piece.big.mesh(), small = piece.small.mesh();
      if (big) group.add(big);
      if (small) {
        var near = new THREE.LOD();
        near.addLevel(small, 0);
        near.addLevel(new THREE.Object3D(), SMALL_SEEN);
        group.add(near);
      }
      return group;
    });
  }

  return { plan: plan, build: build };
})();
