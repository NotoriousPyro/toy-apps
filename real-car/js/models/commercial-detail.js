/* Real Car — js/models/commercial-detail.js: the business buildings close up:
 * the corner shop, cash and carry, bank, town garage and car showroom get
 * window reveals, plinths, copings, roof plant and their back doors, pipes,
 * meters and bins.
 *
 * Each factory is wrapped, so load this after the model files. The parts are
 * ordinary meshes inside the building, so damage cuts them with the wall they
 * sit on. One mesh per distance band: full up close, the roof line and pipes
 * farther out, nothing beyond.
 *
 * RC.models.commercialDetail = { kinds, add(building, kind) } */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.commercialDetail = (function () {
  'use strict';

  var NEAR = 90, FAR = 220;   /* m */
  var METAL = 0x8d949b, DARK = 0x2b3035, STONE = 0x8f877a, PALE = 0xe4ddcc, BRASS = 0xb08d4f;

  /* Boxes and drums gathered into one coloured mesh. `far` ones also make
     the simpler mesh seen from a distance. */
  function collector() {
    var near = { at: [], normal: [], colour: [] }, far = { at: [], normal: [], colour: [] };
    var paint = new THREE.Color();
    function put(geo, colour, keep) {
      var flat = geo.index ? geo.toNonIndexed() : geo;
      paint.set(colour);
      (keep ? [near, far] : [near]).forEach(function (to) {
        var p = flat.attributes.position.array, n = flat.attributes.normal.array;
        for (var i = 0; i < p.length; i += 3) {
          to.at.push(p[i], p[i + 1], p[i + 2]);
          to.normal.push(n[i], n[i + 1], n[i + 2]);
          to.colour.push(paint.r, paint.g, paint.b);
        }
      });
      if (flat !== geo) flat.dispose();
      geo.dispose();
    }
    function box(colour, w, h, d, x, y, z, keep) {
      put(new THREE.BoxGeometry(w, h, d).translate(x, y, z), colour, keep);
    }
    function drum(colour, r, h, x, y, z, keep) {
      put(new THREE.CylinderGeometry(r, r, h, 10).translate(x, y, z), colour, keep);
    }
    function mesh(data, material) {
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(data.at, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(data.normal, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(data.colour, 3));
      var m = new THREE.Mesh(geo, material);
      m.castShadow = m.receiveShadow = true;
      return m;
    }
    return { box: box, drum: drum, near: near, far: far, mesh: mesh };
  }

  /* One wall, in its own terms: u along it (to the right seen from outside),
     y up, out from its face. `at` is the face's distance from the middle. */
  function wall(c, side, at) {
    var turn = { '+z': [1, 0, 0, 1], '-z': [-1, 0, 0, -1], '+x': [0, -1, 1, 0], '-x': [0, 1, -1, 0] }[side];
    function place(colour, w, h, d, u, y, out, keep) {
      var x = turn[0] * u + turn[2] * (at + out), z = turn[1] * u + turn[3] * (at + out);
      c.box(colour, turn[0] ? w : d, h, turn[0] ? d : w, x, y, z, keep);
    }
    return {
      box: function (colour, w, h, d, u, y, out, keep) {
        place(colour, w, h, d, u, y, out === undefined ? d / 2 : out, keep);
      },
      /* rainwater pipe from the gutter to the ground */
      pipe: function (u, top) {
        place(DARK, 0.11, top - 0.16, 0.11, u, top / 2 + 0.08, 0.09, true);
        place(DARK, 0.3, 0.26, 0.22, u, top - 0.08, 0.11, true);
        place(DARK, 0.13, 0.12, 0.36, u, 0.14, 0.2);
        for (var y = 0.9; y < top - 0.5; y += 1.3) place(METAL, 0.17, 0.05, 0.14, u, y, 0.07);
      },
      /* a sill under and a head over an opening of w by h, and its jambs */
      reveal: function (colour, u, y, w, h) {
        place(colour, w + 0.34, 0.09, 0.2, u, y - h / 2 - 0.045, 0.1);
        place(colour, w + 0.22, 0.14, 0.12, u, y + h / 2 + 0.07, 0.06);
        [-1, 1].forEach(function (s) { place(colour, 0.09, h, 0.09, u + s * (w / 2 + 0.045), y, 0.045); });
      },
      /* a steel door with its frame, hood, handle, step and lamp */
      door: function (colour, u) {
        place(DARK, 1.16, 2.3, 0.07, u, 1.15, 0.035);
        place(colour, 0.96, 2.16, 0.05, u, 1.1, 0.085);
        place(METAL, 0.84, 0.3, 0.012, u, 0.22, 0.116);
        place(METAL, 0.05, 0.22, 0.06, u + 0.34, 1.08, 0.14);
        place(DARK, 1.5, 0.08, 0.6, u, 2.42, 0.3);
        place(STONE, 1.4, 0.09, 0.62, u, 0.045, 0.31);
        place(PALE, 0.22, 0.12, 0.14, u, 2.62, 0.07);
      },
      meter: function (u) {
        place(METAL, 0.5, 0.64, 0.2, u, 1.15, 0.1);
        place(DARK, 0.22, 0.16, 0.012, u, 1.26, 0.207);
        place(DARK, 0.05, 0.83, 0.05, u - 0.14, 0.42, 0.05);
      },
      vent: function (u, y, w, h) {
        place(METAL, w, h, 0.07, u, y, 0.035);
        for (var i = 0; i < 5; i++) place(DARK, w - 0.12, h / 13, 0.03, u, y - h * 0.36 + i * h * 0.18, 0.08);
      },
      /* a wheeled bin with its lid */
      bin: function (colour, u) {
        place(colour, 0.9, 1, 0.72, u, 0.6, 0.48);
        place(DARK, 0.98, 0.09, 0.8, u, 1.15, 0.48);
        [-0.36, 0.36].forEach(function (k) { place(DARK, 0.1, 0.2, 0.5, u + k, 0.1, 0.48); });
      },
      /* a lamp on the wall over a door or a pavement */
      lamp: function (u, y) {
        place(DARK, 0.07, 0.07, 0.3, u, y, 0.15);
        place(DARK, 0.34, 0.13, 0.24, u, y - 0.04, 0.4);
        place(PALE, 0.24, 0.04, 0.16, u, y - 0.12, 0.4);
      }
    };
  }

  /* the stone lip round a flat roof, its top at y */
  function coping(c, colour, w, d, y) {
    [-1, 1].forEach(function (s) {
      c.box(colour, w + 0.16, 0.14, 0.34, 0, y - 0.07, s * (d / 2 - 0.09), true);
      c.box(colour, 0.34, 0.14, d - 0.52, s * (w / 2 - 0.09), y - 0.07, 0, true);
    });
  }
  /* an air conditioning unit standing on a roof at y */
  function cooler(c, x, y, z) {
    c.box(DARK, 1.5, 0.12, 1, x, y + 0.06, z, true);
    c.box(METAL, 1.4, 0.68, 0.92, x, y + 0.46, z, true);
    [-0.33, 0.33].forEach(function (k) {
      c.drum(DARK, 0.27, 0.04, x + k, y + 0.82, z);
      c.drum(METAL, 0.07, 0.06, x + k, y + 0.84, z);
    });
    for (var i = 0; i < 4; i++) c.box(DARK, 1.2, 0.045, 0.02, x, y + 0.26 + i * 0.13, z + 0.47);
  }
  function flue(c, x, y, z, h) {
    c.drum(METAL, 0.13, h, x, y + h / 2, z, true);
    c.drum(DARK, 0.2, 0.08, x, y + h + 0.06, z, true);
  }
  /* courses of stone along the foot of a wall from u0 to u1 */
  function plinth(side, u0, u1, h) {
    var n = Math.max(1, Math.round((u1 - u0) / 0.9)), step = (u1 - u0) / n;
    for (var i = 0; i < n; i++) {
      side.box(i % 3 === 1 ? 0x817a6e : STONE, step - 0.025, h, 0.07, u0 + step * (i + 0.5), h / 2);
    }
  }

  var BUILDERS = {
    /* 10 x 12, walls 5, shop front on +Z; the other walls carry windows
       painted two rows high, one every bay of about 3 m. The model is
       authored in this frame and placements.js turns it (-pi/2), so every
       part below stands where it stood before the turn. */
    shop: function (c) {
      var walls = { '-z': [6, 10], '+x': [5, 12], '-x': [5, 12] };
      Object.keys(walls).forEach(function (name) {
        var side = wall(c, name, walls[name][0]), width = walls[name][1];
        var bays = Math.round(width / 3), bay = width / bays;
        for (var i = 0; i < bays; i++) {
          var u = -width / 2 + bay * (i + 0.5);
          for (var row = 0; row < 2; row++) {
            /* the sign on this wall stands where these would */
            if (name === '+x' && row === 1 && Math.abs(u) < 3) continue;
            side.reveal(PALE, u, row * 2.5 + 1.25, bay / 2, 2.5 * 36 / 64);
            /* the pane inside the frame, as the painted facade had it */
            var pw = bay / 2 - 0.04, ph = 2.5 * 36 / 64 - 0.04, py = row * 2.5 + 1.25;
            side.box(0x3a4a5a, pw, ph, 0.02, u, py, 0.01);
            side.box(0x596774, pw, ph * 0.45, 0.02, u, py + ph * 0.275, 0.02);
          }
        }
        plinth(side, -width / 2, width / 2, 0.38);
        side.box(0xb89a72, width, 0.14, 0.07, 0, 2.5);
        [-1, 1].forEach(function (s) { side.pipe(s * (width / 2 - 0.2), 5); });
      });
      var back = wall(c, '-z', 6);
      back.door(0x2f5d3a, -10 / 6);
      back.meter(10 / 6);
      var west = wall(c, '-x', 5);
      west.bin(0x35573f, 3);
      west.bin(0x4a4f55, -3);

      /* the shop front: stall riser, glazing bars, awning valance and the
         paving from the door; the hinged leaf itself is the model's */
      var front = wall(c, '+z', 6);
      var glass = -2.2;           /* the window's middle along the wall */
      front.box(0x2f5d3a, 5.3, 0.86, 0.12, glass, 0.43);
      [-1.74, 0, 1.74].forEach(function (k) {
        front.box(0xb7a474, 1.5, 0.6, 0.02, glass + k, 0.45, 0.13);
        front.box(0x254a34, 1.36, 0.46, 0.02, glass + k, 0.45, 0.15);
      });
      /* the awning's striped valance, and the arms that hold it */
      for (var v = 0; v < 15; v++) front.box(v % 2 ? PALE : 0xc94f4f, 0.5, 0.24, 0.04, -5.1 + v * 0.5, 2.7, 1.85);
      [-5.28, 2.08].forEach(function (u) {
        front.box(DARK, 0.05, 0.05, 1.8, u, 2.72);
        front.box(DARK, 0.05, 0.5, 0.05, u, 2.95, 0.04);
      });
      /* paving from the door to the pavement */
      for (var slab = 0; slab < 6; slab++) front.box(slab % 2 ? 0xaaa89f : 0xb4b2a9, 1.8, 0.05, 0.96, 2.8, 0.025, 1.18 + slab);
      front.box(PALE, 5.4, 0.09, 0.34, glass, 0.9);
      [-2.62, -0.86, 0.86, 2.62].forEach(function (k) { front.box(PALE, 0.08, 2.3, 0.09, glass + k, 2.1, 0.24); });
      front.box(PALE, 5.3, 0.07, 0.09, glass, 2.75, 0.24);
      front.box(STONE, 2, 0.08, 0.7, 2.8, 0.04);
      [-1, 1].forEach(function (s) { front.pipe(s * 4.8, 5); });
      front.lamp(4.2, 2.9);

      coping(c, 0xcdb795, 10.4, 12.4, 5.74);
      cooler(c, 2, 5.6, -2.6);
      cooler(c, -0.4, 5.6, -2.6);
      flue(c, -3, 5.6, 1.5, 0.7);
      c.box(0x5b6064, 1.3, 0.22, 1.3, 2.2, 5.71, 2, true);
      c.box(0x9fc0cc, 1.1, 0.08, 1.1, 2.2, 5.86, 2, true);
    },

    /* 10 x 8, walls 4.35, shop windows on +Z and +X */
    'cash-and-carry': function (c) {
      var back = wall(c, '-z', 4), left = wall(c, '-x', 5), front = wall(c, '+z', 4), right = wall(c, '+x', 5);
      /* the delivery side: a roller shutter and what waits beside it */
      left.box(DARK, 3.2, 3, 0.08, -0.6, 1.5);
      for (var i = 0; i < 17; i++) left.box(i % 2 ? METAL : 0xa4abb1, 2.94, 0.155, 0.05, -0.6, 0.12 + i * 0.165, 0.105);
      left.box(METAL, 3.3, 0.34, 0.3, -0.6, 3.07);
      [-2.35, 1.15].forEach(function (u) { left.box(0xe0b42c, 0.16, 1, 0.16, u, 0.5, 0.35); });
      left.box(STONE, 3.4, 0.07, 1.1, -0.6, 0.035);
      [[2.3, 0.14], [2.3, 0.33], [2.34, 0.52]].forEach(function (p) {
        left.box(0x9c7a4c, 1.1, 0.13, 0.9, p[0], p[1] - 0.07, 0.55);
      });
      left.lamp(-0.6, 3.75);
      [-2.6, 2.4].forEach(function (u) {
        left.box(0x7f9aa4, 1.1, 0.6, 0.03, u, 3.6);
        left.reveal(PALE, u, 3.6, 1.1, 0.6);
      });
      plinth(left, -4, -2.4, 0.5);
      plinth(left, 1.25, 4, 0.5);
      back.bin(0x2f5a46, -0.2);
      back.bin(0x4a4f55, 0.9);
      back.meter(-4.1);
      [-1, 1].forEach(function (s) {
        back.pipe(s * 4.8, 4.35);
        left.pipe(s * 3.8, 4.35);
      });
      front.pipe(-4.85, 4.35);
      right.pipe(3.85, 4.35);
      coping(c, 0xbfae8c, 10.3, 8.3, 4.94);
      cooler(c, 1.4, 4.8, -1.6);
      cooler(c, 1.4, 4.8, 0.6);
      flue(c, 3.8, 4.8, -2.8, 0.8);
      c.box(METAL, 0.5, 0.3, 3, -0.4, 4.95, -0.6, true);
    },

    /* 14 x 11, walls 4.4, glass and doorway on +Z */
    bank: function (c) {
      var front = wall(c, '+z', 5.5), back = wall(c, '-z', 5.5);
      /* cut stone on the corner piers and dentils under the cornice */
      var y, x;
      for (y = 0.68; y < 3.3; y += 0.34) {
        front.box(PALE, 0.94, 0.28, 0.05, -6.5, y);
        ['+x', '-x'].forEach(function (name) {
          var side = wall(c, name, 7);
          [-5.05, 5.05].forEach(function (u) { side.box(PALE, Math.round(y / 0.34) % 2 ? 0.9 : 0.65, 0.28, 0.05, u, y); });
        });
      }
      for (x = -6.8; x <= 6.8; x += 0.4) front.box(PALE, 0.2, 0.16, 0.24, x, 3.41);
      front.lamp(-2.35, 3.05);
      front.lamp(2.35, 3.05);
      ['+x', '-x'].forEach(function (name) {
        var side = wall(c, name, 7), s = name === '+x' ? -1 : 1;
        /* a head and a sill to the two windows of this side */
        [-2.6, 2.2].forEach(function (z) {
          side.reveal(PALE, s * z, 2.2, 2.1, 1.9);
          side.box(0xd8cfba, 2.6, 0.14, 0.24, s * z, 3.4);
        });
        side.pipe(-5.25, 4.4);
        side.pipe(5.25, 4.4);
      });
      /* the back: barred windows, the staff door and the services */
      [-4.4, 4.4].forEach(function (u) {
        back.box(0x33383e, 1.5, 1.1, 0.05, u, 2.4);
        back.reveal(PALE, u, 2.4, 1.5, 1.1);
        for (var i = -3; i <= 3; i++) back.box(METAL, 0.035, 1.1, 0.035, u + i * 0.2, 2.4, 0.13);
      });
      back.door(0x2f5a46, 0);
      back.vent(2, 3.1, 0.9, 0.5);
      back.meter(-2);
      back.box(DARK, 0.16, 0.12, 0.34, -1.1, 3.2);
      coping(c, PALE, 14.3, 11.3, 5.03);
      cooler(c, 2.6, 4.65, -2);
      cooler(c, 4.4, 4.65, -2);
      flue(c, -5, 4.65, -3.6, 0.9);
    },

    /* 20 x 10, walls 5.5, bays and office on +Z */
    'town-garage': function (c) {
      var back = wall(c, '-z', 5), left = wall(c, '-x', 10), right = wall(c, '+x', 10);
      back.door(0x3d4a57, -7.4);
      [-3, 1, 5].forEach(function (u) {
        back.box(0x44525c, 2, 0.8, 0.04, u, 3.4);
        back.reveal(0xb9b4a6, u, 3.4, 2, 0.8);
        [-0.5, 0, 0.5].forEach(function (k) { back.box(0xb9b4a6, 0.05, 0.8, 0.03, u + k, 3.4, 0.05); });
      });
      back.vent(7.8, 2.6, 1.2, 0.9);
      back.meter(8.9);
      back.meter(-9);
      [-0.9, -0.2, 0.5].forEach(function (u) {
        c.drum(u > 0 ? 0x2d5f8a : 0x7a3327, 0.3, 0.9, -u, 0.45, -5.42);
        c.drum(DARK, 0.31, 0.04, -u, 0.92, -5.42);
      });
      back.bin(0x4a4f55, 3);
      [-9.75, 0, 9.75].forEach(function (u) { back.pipe(u, 5.5); });
      left.pipe(-4.75, 5.5);
      right.pipe(4.75, 5.5);
      coping(c, 0x3b4147, 20, 10, 5.58);
      cooler(c, -5.5, 5.2, -2);
      flue(c, -8, 5.2, -3, 1.2);
      flue(c, -1, 5.2, -3.4, 0.9);
      c.box(METAL, 4.2, 0.34, 0.5, -2.6, 5.42, -2, true);
    },

    /* 30 x 12, roof top 6.49, glass on +Z, shutter and exit at the back */
    showroom: function (c) {
      var back = wall(c, '-z', 6), i;
      /* ribbed cladding, clear of the shutter and the exit */
      for (i = -14.4; i <= 14.4; i += 1.2) {
        if (Math.abs(i + 8) < 3 || Math.abs(i - 8) < 1.5) continue;
        back.box(0xaab0b3, 0.12, 4.55, 0.06, -i, 2.5);
      }
      ['+x', '-x'].forEach(function (name) {
        var side = wall(c, name, 14.98), s = name === '+x' ? 1 : -1;
        [2.6, 3.8, 5].forEach(function (z) { side.box(0xaab0b3, 0.12, 4.55, 0.05, s * z, 2.5); });
        plinth(side, s > 0 ? 2 : -6, s > 0 ? 6 : -2, 0.45);
        side.pipe(s * 5.7, 4.75);
      });
      [-14.6, 14.6, -3].forEach(function (x) { back.pipe(-x, 4.75); });
      back.lamp(-8, 3.4);
      back.lamp(8, 4.4);
      back.meter(-12.6);
      back.bin(0x263442, 2);
      back.bin(0x4a4f55, 3.1);
      coping(c, 0xb7c2ca, 30.7, 12.7, 6.57);
      [-9, -6, 5].forEach(function (x) { cooler(c, x, 6.49, -2); });
      [-1, 9].forEach(function (x) {
        c.box(0x5b6064, 2.4, 0.22, 1.6, x, 6.6, 1.5, true);
        c.box(0x9fc0cc, 2.2, 0.08, 1.4, x, 6.75, 1.5, true);
      });
      c.box(METAL, 6, 0.36, 0.6, -6.5, 6.67, -3.6, true);
      flue(c, 12, 6.49, -3.5, 0.9);
    }
  };

  function add(building, kind) {
    var build = BUILDERS[kind];
    if (!building || !build) return building;
    var c = collector();
    build(c);
    var material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.08 });
    var bands = new THREE.LOD();
    bands.name = 'commercial-detail';
    var close = c.mesh(c.near, material), distant = c.mesh(c.far, material);
    close.name = distant.name = 'commercial-detail';
    bands.addLevel(close, 0);
    bands.addLevel(distant, NEAR);
    bands.addLevel(new THREE.Group(), FAR);
    var shells = RC.models.buildings;
    if (shells && shells.kit) shells.kit.undersides(bands);
    building.add(bands);
    return building;
  }

  [['buildings', 'shop', 'shop'], ['buildings', 'townGarage', 'town-garage'],
    ['shops', 'cashAndCarry', 'cash-and-carry'], ['bank', 'create', 'bank'],
    ['townDealer', 'showroom', 'showroom']].forEach(function (entry) {
    var models = RC.models[entry[0]], make = models && models[entry[1]];
    if (typeof make !== 'function') return;
    models[entry[1]] = function () {
      return add(make.apply(this, arguments), entry[2]);
    };
  });

  return { kinds: Object.keys(BUILDERS), add: add };
})();
