/* Real Car — js/models/hospital-rooms.js: what stands in the hospital's rooms.
 * Classic script; needs three.js. The storeys are built elsewhere
 * (js/hospital-floors.js), which asks for each one's furniture.
 *
 * RC.models.hospitalRooms.build(level, rooms) -> THREE.Group, in the
 *   hospital's own coordinates, to be added as it is
 * stages(level, rooms) makes the same in steps, as a generator.
 *   level   0 reception (signs only), 1..5 the storeys above
 *   rooms   [{ floor, y, x0, x1, z0, z1, door: { x, z, nx, nz } }]; those of
 *           other floors are passed over. (nx, nz) points into the room.
 *   userData.colliders  [{ x, z, hx, hz }] the furniture, seen from above
 *   userData.rooms      [{ name, object, colliders }]
 *
 * One object per room, named as the room, so that damage can take a room away.
 * A room far from the camera is not drawn. */
(function () {
  'use strict';
  var models = RC.models;

  /* metres: beyond this a room behind its windows is not worth drawing */
  var FAR = 48;
  var solidMat, glowMat;
  function materials() {
    if (solidMat) return;
    solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.04 });
    /* the ceiling lamps light the rooms: no light of its own for each */
    solidMat.onBeforeCompile = function (shader) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <output_fragment>',
        'outgoingLight += diffuseColor.rgb * vec3(0.30, 0.29, 0.26);\n#include <output_fragment>');
    };
    glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  }

  /* boxes, cylinders and balls, merged into one mesh */
  function Batch() { this.pos = []; this.nor = []; this.col = []; this.index = []; }
  var shapes = {}, tint, turned;
  Batch.prototype.add = function (shape, x, y, z, w, h, d, css) {
    if (!shapes.box) {
      shapes.box = new THREE.BoxGeometry();
      shapes.round = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
      shapes.ball = new THREE.SphereGeometry(0.5, 7, 5);
      tint = new THREE.Color();
      turned = new THREE.Vector3();
    }
    var a = shapes[shape].attributes, first = this.pos.length / 3, i;
    tint.set(css);
    for (i = 0; i < a.position.count; i++) {
      this.pos.push(x + w * a.position.getX(i), y + h * (a.position.getY(i) + 0.5), z + d * a.position.getZ(i));
      turned.set(a.normal.getX(i) / w, a.normal.getY(i) / h, a.normal.getZ(i) / d).normalize();
      this.nor.push(turned.x, turned.y, turned.z);
      var shade = 0.86 + 0.14 * turned.y;
      this.col.push(tint.r * shade, tint.g * shade, tint.b * shade);
    }
    var index = shapes[shape].index;
    for (i = 0; i < index.count; i++) this.index.push(first + index.getX(i));
  };
  Batch.prototype.mesh = function (material) {
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return new THREE.Mesh(g, material);
  };

  var STEEL = '#aeb7bc', DARK = '#2c3439', WHITE = '#f4f3ee', LINEN = '#e9edf0';
  var BLUE = '#2f6f87', TEAL = '#6fa9a4', WOOD = '#b98b5e', RED = '#b3262f';
  var BLANKETS = ['#8fb3cc', '#9dc2b0', '#c3b1cf'], CURTAINS = ['#5f9ea0', '#7d9cc0', '#8aa878'];

  /* A piece stands with its back to -Z of its own frame and faces +Z; turn
     is in quarter turns. draw(shape, x, y, z, w, h, d, css) is in that frame. */
  function pen(batch, glow, x, z, turn) {
    var c = [1, 0, -1, 0][turn & 3], s = [0, 1, 0, -1][turn & 3];
    function on(target) {
      return function (u, y, v, w, h, d, css, shape) {
        var side = turn & 1;
        target.add(shape || 'box', x + u * c + v * s, y, z - u * s + v * c,
          side ? d : w, h, side ? w : d, css);
      };
    }
    var draw = on(batch);
    draw.glow = on(glow);
    return draw;
  }

  var pieces = {
    /* head at -Z; 1.0 wide, 2.1 long */
    bed: { w: 1.04, d: 2.16, top: 1.05, make: function (p, n) {
      [-0.4, 0.4].forEach(function (u) {
        [-0.88, 0.88].forEach(function (v) {
          p(u, 0, v, 0.12, 0.08, 0.12, DARK, 'round');
          p(u, 0.08, v, 0.06, 0.32, 0.06, STEEL, 'round');
        });
      });
      p(0, 0.38, 0, 0.92, 0.1, 2.02, STEEL);
      p(0, 0.48, 0, 0.88, 0.17, 1.98, WHITE);
      p(0, 0.65, -0.72, 0.64, 0.12, 0.38, LINEN);
      p(0, 0.65, 0.3, 0.92, 0.05, 1.34, BLANKETS[n % 3]);
      p(0, 0.655, -0.34, 0.93, 0.055, 0.2, WHITE);
      p(0, 0.5, 0.975, 0.93, 0.2, 0.04, BLANKETS[n % 3]);
      p(0, 0.35, -1.04, 1.02, 0.7, 0.06, TEAL);
      p(0, 0.35, 1.04, 1.02, 0.45, 0.06, TEAL);
      /* side rails: two bars on three posts */
      [-0.49, 0.49].forEach(function (u) {
        p(u, 0.9, -0.2, 0.035, 0.035, 1.1, STEEL);
        p(u, 0.76, -0.2, 0.025, 0.025, 1.1, STEEL);
        [-0.72, -0.2, 0.32].forEach(function (v) { p(u, 0.46, v, 0.03, 0.46, 0.03, STEEL); });
      });
      p(0, 0.48, 1.08, 0.28, 0.2, 0.015, WHITE);
    } },
    couch: { w: 0.8, d: 1.9, top: 0.85, make: function (p) {
      p(0, 0, 0, 0.6, 0.5, 1.5, WHITE);
      [-0.45, -0.05, 0.35].forEach(function (v) { p(0, 0.32, v, 0.62, 0.012, 0.014, STEEL); });
      p(0, 0.5, 0.18, 0.72, 0.14, 1.46, BLUE);
      p(0, 0.5, -0.72, 0.72, 0.26, 0.36, BLUE);
      p(0, 0.642, 0.2, 0.56, 0.006, 1.4, LINEN);
    } },
    monitor: { w: 0.5, d: 0.5, top: 1.5, make: function (p) {
      p(0, 0, 0, 0.44, 0.04, 0.44, DARK, 'round');
      p(0, 0.04, 0, 0.05, 1.08, 0.05, STEEL, 'round');
      p(0, 0.8, 0.02, 0.34, 0.04, 0.26, STEEL);
      p(0, 1.12, 0, 0.44, 0.34, 0.12, WHITE);
      p.glow(0, 1.16, 0.064, 0.36, 0.26, 0.006, '#0b1c22');
      /* the traces */
      [['#4dff88', 1.35], ['#4fd8ff', 1.27], ['#ffd84d', 1.2]].forEach(function (row) {
        for (var i = 0; i < 9; i++) {
          p.glow(-0.14 + i * 0.027, row[1] + (i % 4 === 2 ? 0.025 : 0), 0.07, 0.027, 0.008, 0.002, row[0]);
        }
        p.glow(0.14, row[1] - 0.012, 0.07, 0.05, 0.034, 0.002, row[0]);
      });
    } },
    drip: { w: 0.44, d: 0.44, top: 1.9, make: function (p) {
      p(0, 0, 0, 0.44, 0.04, 0.06, STEEL);
      p(0, 0, 0, 0.06, 0.04, 0.44, STEEL);
      p(0, 0.04, 0, 0.03, 1.82, 0.03, STEEL, 'round');
      p(0, 1.84, 0, 0.3, 0.02, 0.02, STEEL);
      p(0.11, 1.56, 0, 0.11, 0.25, 0.05, '#cfe4ee');
      p(0.11, 1.57, 0.027, 0.07, 0.1, 0.002, WHITE);
      p(0.11, 0.7, 0, 0.008, 0.86, 0.008, LINEN);
    } },
    locker: { w: 0.5, d: 0.46, top: 0.82, make: function (p) {
      p(0, 0, 0, 0.5, 0.78, 0.46, WOOD);
      p(0, 0.78, 0, 0.54, 0.04, 0.5, WHITE);
      p(0, 0.55, 0.232, 0.44, 0.18, 0.008, WHITE);
      p(0, 0.65, 0.242, 0.16, 0.02, 0.014, DARK);
      p(0.1, 0.82, 0, 0.08, 0.13, 0.08, '#bfe0ee', 'round');
      p(-0.11, 0.82, 0.04, 0.17, 0.035, 0.22, BLUE);
    } },
    cabinet: { w: 1.2, d: 0.5, top: 2.05, make: function (p, n) {
      p(0, 0, 0, 1.2, 0.92, 0.5, WHITE);
      p(0, 0.92, 0, 1.24, 0.04, 0.54, STEEL);
      [-0.3, 0.3].forEach(function (u) {
        p(u, 0.08, 0.253, 0.56, 0.8, 0.008, '#dfe3e2');
        p(u * 0.2, 0.55, 0.265, 0.02, 0.18, 0.018, DARK);
      });
      /* open shelves of bottles and boxes above */
      [-0.59, 0.59].forEach(function (u) { p(u, 1.35, -0.09, 0.02, 0.7, 0.32, WHITE); });
      p(0, 1.35, -0.245, 1.2, 0.7, 0.01, '#d5dcdc');
      [1.35, 1.68, 2.03].forEach(function (y) { p(0, y, -0.09, 1.2, 0.02, 0.32, WHITE); });
      var colours = ['#d8a24a', WHITE, '#5b8fc4', '#c8565d', '#78a96b'];
      for (var i = 0; i < 14; i++) {
        var tall = i % 3 ? 0.17 : 0.25, round = (i + n) % 2;
        p(-0.5 + (i % 7) * 0.166, i < 7 ? 1.37 : 1.7, -0.08, round ? 0.08 : 0.12, tall, round ? 0.08 : 0.14,
          colours[(i * 3 + n) % 5], round ? 'round' : 'box');
      }
      p(-0.32, 0.96, 0.02, 0.24, 0.12, 0.2, '#5b8fc4');
      p(0.28, 0.96, 0.02, 0.36, 0.025, 0.26, STEEL);
      p(0.24, 0.985, 0.02, 0.03, 0.03, 0.18, DARK);
    } },
    chair: { w: 0.56, d: 0.56, top: 0.9, make: function (p, n) {
      [-0.22, 0.22].forEach(function (u) {
        [-0.22, 0.2].forEach(function (v) { p(u, 0, v, 0.035, 0.42, 0.035, STEEL, 'round'); });
        p(u, 0.42, -0.23, 0.03, 0.46, 0.03, STEEL);
      });
      var css = n % 2 ? BLUE : '#3f7f72';
      p(0, 0.42, 0, 0.52, 0.07, 0.48, css);
      p(0, 0.62, -0.23, 0.5, 0.28, 0.05, css);
    } },
    station: { w: 3, d: 0.9, top: 1.15, make: function (p) {
      p(0, 0, 0.2, 3, 1.05, 0.22, WOOD);
      p(0, 1.05, 0.22, 3.08, 0.05, 0.36, WHITE);
      p(0, 0.25, 0.315, 2.9, 0.12, 0.008, TEAL);
      p(0, 0.72, -0.1, 3, 0.04, 0.55, WHITE);
      [-1.47, 1.47].forEach(function (u) { p(u, 0, -0.05, 0.06, 1.05, 0.7, WOOD); });
      [-0.8, 0.7].forEach(function (u) {
        p(u, 0.76, -0.02, 0.22, 0.02, 0.16, DARK);
        p(u, 0.78, 0.02, 0.05, 0.12, 0.04, DARK);
        p(u, 0.86, -0.02, 0.5, 0.32, 0.04, DARK);
        p.glow(u, 0.885, -0.043, 0.45, 0.27, 0.004, '#a9d4e8');
        for (var i = 0; i < 4; i++) p.glow(u - 0.06, 0.93 + i * 0.05, -0.047, 0.26, 0.012, 0.002, '#2b5a72');
        p(u, 0.76, -0.28, 0.4, 0.02, 0.14, '#454d52');
      });
      /* folders, a telephone, a pot of pens */
      [RED, BLUE, '#d8a24a', '#78a96b'].forEach(function (css, i) {
        p(0.02 + i * 0.07, 0.76, -0.02, 0.055, 0.3, 0.24, css);
      });
      p(-0.25, 0.76, -0.18, 0.18, 0.06, 0.2, DARK);
      p(1.2, 0.76, -0.16, 0.08, 0.11, 0.08, TEAL, 'round');
    } },
    trolley: { w: 0.72, d: 0.48, top: 1, make: function (p) {
      [-0.3, 0.3].forEach(function (u) {
        [-0.18, 0.18].forEach(function (v) {
          p(u, 0, v, 0.09, 0.08, 0.09, DARK, 'round');
          p(u, 0.08, v, 0.03, 0.82, 0.03, STEEL, 'round');
        });
      });
      [0.24, 0.56, 0.88].forEach(function (y) { p(0, y, 0, 0.7, 0.03, 0.46, STEEL); });
      p(-0.18, 0.91, 0, 0.2, 0.1, 0.3, RED);
      p(0.1, 0.91, -0.08, 0.16, 0.07, 0.12, WHITE);
      p(0.18, 0.91, 0.1, 0.22, 0.03, 0.09, BLUE);
      p(0, 0.59, 0, 0.46, 0.12, 0.3, WHITE);
      p(0, 0.27, 0, 0.5, 0.18, 0.32, TEAL);
    } },
    sink: { w: 0.62, d: 0.46, top: 1.1, make: function (p) {
      p(0, 0, -0.08, 0.18, 0.74, 0.18, WHITE);
      p(0, 0.74, 0, 0.6, 0.14, 0.44, WHITE);
      p(0, 0.881, 0.03, 0.44, 0.004, 0.28, '#b9cbd0');
      p(0, 0.88, -0.17, 0.04, 0.16, 0.04, STEEL, 'round');
      p(0, 1.02, -0.11, 0.035, 0.035, 0.15, STEEL);
      /* mirror and soap */
      p(0, 1.18, -0.215, 0.5, 0.62, 0.02, STEEL);
      p(0, 1.21, -0.2, 0.44, 0.56, 0.006, '#b5d3de');
      p(0.42, 1.1, -0.19, 0.12, 0.22, 0.08, WHITE);
    } },
    plant: { w: 0.5, d: 0.5, top: 1.2, make: function (p) {
      p(0, 0, 0, 0.34, 0.34, 0.34, '#9a5b42', 'round');
      p(0, 0.34, 0, 0.04, 0.4, 0.04, '#6b5138', 'round');
      [[0, 0.55, 0], [0.12, 0.7, 0.05], [-0.11, 0.74, -0.04], [0.03, 0.82, -0.1], [-0.04, 0.88, 0.09], [0.04, 0.98, 0]]
        .forEach(function (at, i) {
          p(at[0], at[1], at[2], 0.26, 0.22, 0.26, i % 2 ? '#4f7d45' : '#5f9150', 'ball');
        });
    } }
  };

  /* flat on a wall: a poster, a clock, a chart board, a sharps bin */
  var wallPieces = {
    chart: function (p) {
      p(0, 1.25, 0.012, 0.9, 0.62, 0.02, STEEL);
      p(0, 1.275, 0.026, 0.85, 0.57, 0.006, WHITE);
      for (var i = 0; i < 6; i++) {
        p(-0.1, 1.36 + i * 0.07, 0.031, 0.5, 0.012, 0.002, '#3a5568');
        p(0.28, 1.35 + i * 0.07, 0.031, 0.08, 0.035, 0.002, ['#c8565d', '#78a96b', '#d8a24a'][i % 3]);
      }
    },
    poster: function (p, n) {
      p(0, 1.15, 0.01, 0.6, 0.82, 0.012, WHITE);
      p(0, 1.8, 0.018, 0.52, 0.11, 0.004, [BLUE, RED, '#3f7f72'][n % 3]);
      p(0, 1.34, 0.018, 0.16, 0.36, 0.004, '#e0a58a');
      p(0, 1.71, 0.018, 0.08, 0.07, 0.004, '#e0a58a');
      for (var i = 0; i < 3; i++) p(0, 1.18 + i * 0.045, 0.018, 0.46, 0.014, 0.004, DARK);
    },
    gas: function (p) {
      p(0, 1.22, 0.03, 1.1, 0.24, 0.06, LINEN);
      [['#2f9e62', -0.35], ['#e4e7e8', -0.17], ['#d8c13a', 0.01]].forEach(function (o) {
        p(o[1], 1.28, 0.068, 0.09, 0.09, 0.02, o[0]);
      });
      p(0.33, 1.27, 0.066, 0.2, 0.11, 0.014, WHITE);
      p(0.35, 1.52, 0.09, 0.18, 0.035, 0.12, STEEL);
      p.glow(0.35, 1.508, 0.1, 0.14, 0.012, 0.08, '#fff2c8');
    }
  };

  function overlaps(a, b) { return a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0; }

  /* The side of a room a door is on: 0 the -Z wall, 1 the -X, 2 +Z, 3 +X,
     which is also the turn of a piece standing with its back to that wall. */
  function sideOf(room, door) {
    var far = [Math.abs(door.z - room.z0), Math.abs(door.x - room.x0), Math.abs(door.z - room.z1), Math.abs(door.x - room.x1)];
    return far.indexOf(Math.min.apply(null, far));
  }

  function furnishRoom(room, n, height) {
    var solid = new Batch(), glow = new Batch(), colliders = [], taken = [];
    var doors = room.doors || [];
    /* the floor in front of every door, and the way from door to door */
    var mid = { x: (room.x0 + room.x1) / 2, z: (room.z0 + room.z1) / 2 };
    var clear = [];
    doors.forEach(function (door) {
      var side = sideOf(room, door), half = (door.width || 1.2) / 2 + 0.15;
      var inX = side === 1 ? 1 : side === 3 ? -1 : 0, inZ = side === 0 ? 1 : side === 2 ? -1 : 0;
      var ax = door.x + inX * 1.3, az = door.z + inZ * 1.3;
      function lane(x0, z0, x1, z1, wide) {
        clear.push({ x0: Math.min(x0, x1) - wide, x1: Math.max(x0, x1) + wide,
          z0: Math.min(z0, z1) - wide, z1: Math.max(z0, z1) + wide });
      }
      lane(door.x, door.z, ax, az, half);
      /* on to the middle of the room, first straight in */
      lane(ax, az, inX ? mid.x : ax, inX ? az : mid.z, 0.55);
      lane(inX ? mid.x : ax, inX ? az : mid.z, mid.x, mid.z, 0.55);
    });

    var wide = room.x1 - room.x0, deep = room.z1 - room.z0;
    /* walls in order of preference: the ones without a door first */
    var walls = [0, 2, 1, 3].sort(function (a, b) {
      var has = function (s) { return doors.some(function (d) { return sideOf(room, d) === s; }) ? 1 : 0; };
      return has(a) - has(b);
    });
    function spot(side, u, out) {
      return side === 0 ? { x: room.x0 + u, z: room.z0 + out } : side === 2 ? { x: room.x1 - u, z: room.z1 - out } :
        side === 1 ? { x: room.x0 + out, z: room.z1 - u } : { x: room.x1 - out, z: room.z0 + u };
    }
    function length(side) { return side & 1 ? deep : wide; }
    function rect(x, z, w, d, turn) {
      var hx = (turn & 1 ? d : w) / 2, hz = (turn & 1 ? w : d) / 2;
      return { x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz };
    }
    function fits(box) {
      return box.x0 >= room.x0 && box.x1 <= room.x1 && box.z0 >= room.z0 && box.z1 <= room.z1 &&
        !clear.concat(taken).some(function (other) { return overlaps(box, other); });
    }
    function place(piece, x, z, turn) {
      piece.make(pen(solid, glow, x, z, turn), n + colliders.length);
      var box = rect(x, z, piece.w, piece.d, turn);
      taken.push(box);
      colliders.push({ x0: box.x0, x1: box.x1, z0: box.z0, z1: box.z1, top: piece.top, room: room.name });
    }
    /* a piece with its back to a wall, at the first place it fits */
    var glazed = room.windows || [];
    function against(name, prefer) {
      var piece = pieces[name], order = prefer === undefined ? walls : [prefer].concat(walls);
      for (var i = 0; i < order.length; i++) {
        var side = order[i];
        if (piece.top > 1.6 && glazed.indexOf(side) >= 0) continue;
        for (var u = piece.w / 2 + 0.08; u <= length(side) - piece.w / 2; u += 0.2) {
          var at = spot(side, u, piece.d / 2 + 0.06);
          if (!fits(rect(at.x, at.z, piece.w, piece.d, side))) continue;
          place(piece, at.x, at.z, side);
          return { side: side, u: u };
        }
      }
      return null;
    }
    var hung = [];
    function hang(name) {
      var half = name === 'gas' ? 0.6 : name === 'chart' ? 0.5 : 0.35;
      for (var i = 0; i < walls.length; i++) {
        var side = walls[i];
        if (glazed.indexOf(side) >= 0) continue;
        for (var u = half + 0.15; u <= length(side) - half - 0.1; u += 0.3) {
          var at = spot(side, u, 0.01), box = rect(at.x, at.z, half * 2, 0.9, side);
          if (hung.concat(clear).some(function (o) { return overlaps(box, o); })) continue;
          if (taken.some(function (o, k) { return colliders[k].top > 1.15 && overlaps(box, o); })) continue;
          wallPieces[name](pen(solid, glow, at.x, at.z, side), n);
          hung.push(box);
          return;
        }
      }
    }

    /* a bed with its things, head to the wall */
    function bay(side, u, curtain) {
      var bed = pieces.bed, at = spot(side, u, bed.d / 2 + 0.12);
      if (!fits(rect(at.x, at.z, bed.w, bed.d, side))) return false;
      place(bed, at.x, at.z, side);
      var p = pen(solid, glow, spot(side, u, 0.01).x, spot(side, u, 0.01).z, side);
      if (glazed.indexOf(side) < 0) wallPieces.gas(p);
      [['locker', -0.86], ['monitor', 0.84]].forEach(function (o) {
        var piece = pieces[o[0]], by = spot(side, u + o[1], piece.d / 2 + 0.08);
        if (fits(rect(by.x, by.z, piece.w, piece.d, side))) place(piece, by.x, by.z, side);
      });
      var drip = spot(side, u + 0.74, 0.85);
      if (fits(rect(drip.x, drip.z, 0.44, 0.44, side))) place(pieces.drip, drip.x, drip.z, side);
      if (curtain) {
        /* drawn back along a rail at one side of the bed: cloth, no obstacle */
        var rail = Math.min(2.25, height - 0.35), edge = pen(solid, glow, at.x, at.z, side);
        edge(-1.22, rail, -0.05, 0.03, 0.03, 2.3, STEEL);
        edge(0, rail, 1.1, 2.47, 0.03, 0.03, STEEL);
        [-1.22, 1.22].forEach(function (x) { edge(x, rail, 1.1, 0.02, height - rail, 0.02, STEEL); });
        for (var i = 0; i < 9; i++) {
          edge(-1.22 + (i % 2) * 0.07, 0.32, -1.08 + i * 0.075, 0.035, rail - 0.32, 0.085, CURTAINS[n % 3]);
        }
      }
      return true;
    }

    var kind = room.kind;
    if (kind === 'ward') {
      var beds = 0;
      walls.forEach(function (side) {
        for (var u = 1.35; u <= length(side) - 1.15 && beds < 6; u += 0.2) {
          if (bay(side, u, true)) { beds++; u += 2.5; }
        }
      });
      against('sink');
      against('chair');
      against('chair');
      hang('chart');
    } else if (kind === 'exam') {
      against('couch');
      against('cabinet');
      against('sink');
      against('monitor');
      against('trolley');
      against('chair');
      against('chair');
      hang('poster');
      hang('chart');
    } else if (kind === 'treatment') {
      var done = false;
      walls.forEach(function (side) {
        for (var u = 1.35; u <= length(side) - 1.15 && !done; u += 0.2) done = bay(side, u, true);
      });
      against('trolley');
      against('trolley');
      against('cabinet');
      against('cabinet');
      against('sink');
      hang('poster');
    } else if (kind === 'nurses') {
      /* the counter stands out in the room, its work side to the back wall */
      var s = walls[0], c = spot(s, length(s) / 2, 1.5);
      if (fits(rect(c.x, c.z, pieces.station.w, pieces.station.d, s))) {
        place(pieces.station, c.x, c.z, s);
        [-0.8, 0.7].forEach(function (off) {
          var seat = spot(s, length(s) / 2 + (s === 0 || s === 3 ? off : -off), 0.72);
          if (fits(rect(seat.x, seat.z, 0.56, 0.56, s))) place(pieces.chair, seat.x, seat.z, s);
        });
      } else against('station');
      against('cabinet');
      against('cabinet');
      against('trolley');
      against('plant');
      hang('chart');
      hang('chart');
    } else {
      walls.forEach(function (side) {
        for (var k = 0; k < 4; k++) against('chair', side);
      });
      against('plant');
      against('plant');
      hang('poster');
      hang('poster');
    }

    /* ceiling: lamp panels in a grid, and an air vent */
    var lx = Math.max(1, Math.round(wide / 3.2)), lz = Math.max(1, Math.round(deep / 3.2));
    for (var i = 0; i < lx; i++) for (var j = 0; j < lz; j++) {
      var px = room.x0 + (i + 0.5) * wide / lx, pz = room.z0 + (j + 0.5) * deep / lz;
      solid.add('box', px, height - 0.03, pz, 1.22, 0.03, 0.62, STEEL);
      glow.add('box', px, height - 0.036, pz, 1.14, 0.006, 0.54, '#fffdf2');
    }
    for (var v = 0; v < 5; v++) {
      solid.add('box', room.x0 + 0.7, height - 0.02, room.z0 + 0.5 + v * 0.09, 0.6, 0.02, 0.05, '#8d979c');
    }

    var near = new THREE.Group();
    near.add(solid.mesh(solidMat));
    if (glow.index.length) near.add(glow.mesh(glowMat));
    near.position.set(-mid.x, 0, -mid.z);
    var object = new THREE.LOD();
    object.name = room.name;
    object.position.set(mid.x, 0, mid.z);
    object.addLevel(near, 0);
    object.addLevel(new THREE.Group(), FAR);
    return { name: room.name, object: object, colliders: colliders };
  }

  /* The boards under the ceiling, readable from both sides: every text of a
     floor on one picture, all of them in one mesh. */
  function signs(specs, height) {
    var rows = specs.length, pos = [], uv = [], index = [];
    var canvas = typeof document !== 'undefined' && document.createElement('canvas');
    var c = canvas && canvas.getContext && (canvas.width = 512, canvas.height = 96 * rows, canvas.getContext('2d'));
    var rods = new Batch(), group = new THREE.Group();
    specs.forEach(function (spec, i) {
      if (c) {
        c.fillStyle = '#155468';
        c.fillRect(0, 96 * i, 512, 96);
        c.fillStyle = '#ffffff';
        c.font = 'bold 46px Arial, sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(spec.text, 256, 96 * i + 50, 488);
      }
      var across = !((spec.turn || 0) & 1), wide = spec.wide || 1.6, half = wide / 2, y = 2.45, hanger = height - y - 0.15;   /* low enough for the indoor camera */
      var top = 1 - i / rows, bottom = 1 - (i + 1) / rows;
      [1, -1].forEach(function (facing) {
        var first = pos.length / 3;
        [[-half, -0.15, 0, bottom], [half, -0.15, 1, bottom], [half, 0.15, 1, top], [-half, 0.15, 0, top]].forEach(function (v) {
          var along = v[0] * facing, out = 0.012 * facing;
          pos.push(spec.x + (across ? along : out), y + v[1], spec.z + (across ? out : -along));
          uv.push(v[2], v[3]);
        });
        index.push(first, first + 1, first + 2, first, first + 2, first + 3);
      });
      rods.add('box', spec.x, y - 0.15, spec.z, across ? wide : 0.02, 0.3, across ? 0.02 : wide, '#103f4e');
      [-half + 0.2, half - 0.2].forEach(function (u) {
        rods.add('box', spec.x + (across ? u : 0), y + 0.15, spec.z + (across ? 0 : u), 0.02, hanger, 0.02, STEEL);
      });
    });
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    var material = new THREE.MeshBasicMaterial({ color: 0x155468 });
    if (c) {
      var map = new THREE.CanvasTexture(canvas);
      map.encoding = THREE.sRGBEncoding;
      material = new THREE.MeshBasicMaterial({ map: map });
    }
    group.add(new THREE.Mesh(geometry, material), rods.mesh(solidMat));
    return group;
  }

  /* floor: { height, rooms: [{ name, kind, x0, z0, x1, z1, doors: [{ x, z,
     width }], windows: sides 0 -Z, 1 -X, 2 +Z, 3 +X }], signs: [{ text, x,
     z, turn }] } */
  function* furnish(floor) {
    materials();
    var g = new THREE.Group();
    g.name = 'hospital-rooms';
    var data = g.userData = { rooms: [], colliders: [] };
    for (var n = 0; n < floor.rooms.length; n++) {
      var made = furnishRoom(floor.rooms[n], n, floor.height);
      g.add(made.object);
      data.rooms.push(made);
      data.colliders.push.apply(data.colliders, made.colliders);
      yield;
    }
    if (floor.signs && floor.signs.length) g.add(signs(floor.signs, floor.height));
    return g;
  }

  /* ---- what the hospital is for, storey by storey ---- */
  var STOREYS = [null,
    { title: 'EXAMINATION', kind: 'exam', name: 'EXAM' },
    { title: 'TREATMENT', kind: 'treatment', name: 'TREATMENT' },
    { title: 'WARD A', kind: 'ward', name: 'WARD' },
    { title: 'WARD B', kind: 'ward', name: 'WARD' },
    { title: 'WARD C', kind: 'ward', name: 'WARD' }];
  var TITLES = { nurses: "NURSES' STATION", waiting: 'WAITING ROOM' };

  /* the floor plan of storey k, from its rooms as hospital-floors.js has them */
  function planOf(rooms, k) {
    var storey = STOREYS[k];
  /* on the wall that faces whoever comes off the stairs, beside the door */
    var signs = [{ text: 'FLOOR ' + k + ' \u00b7 ' + storey.title, x: -1.9, z: 19.06, turn: 0 }];
    var planned = rooms.map(function (r, i) {
      var x = (r.x0 + r.x1) / 2, front = r.z0 > 0 && Math.abs(x) < 18;
      /* the middle of the front is straight ahead of the stairs */
      var kind = front && Math.abs(x) < 6 ? 'nurses' : front && x > 6 ? 'waiting' : storey.kind;
      var name = TITLES[kind] || storey.name + ' ' + (k * 100 + i + 1)  /* as on its door */;
      var door = r.door, windows = [];
      if (r.z0 <= -24.9) windows.push(0);
      if (r.x0 <= -29.9) windows.push(1);
      if (r.z1 >= 24.9) windows.push(2);
      if (r.x1 >= 29.9) windows.push(3);
      /* beside the way in, sticking out into the corridor: read on walking up,
         and not over the head of somebody going through the door */
      signs.push({ text: name, x: door.x - door.nx * 0.65 + Math.abs(door.nz),
        z: door.z - door.nz * 0.65 + Math.abs(door.nx), turn: door.nx ? 0 : 1, wide: 1.2 });
      return { name: name, kind: kind, x0: r.x0 + 0.1, x1: r.x1 - 0.1, z0: r.z0 + 0.1, z1: r.z1 - 0.1,
        doors: [{ x: door.x + door.nx * 0.1, z: door.z + door.nz * 0.1, width: 1.4 }], windows: windows };
    });
    return { height: 3.9, rooms: planned, signs: signs };
  }

  /* build(), a room at a time: yields between them, returns the group */
  function* stages(level, rooms) {
    var mine = rooms.filter(function (r) { return r.floor === level; }), made;
    if (level === 0) {
      /* by the stairs in reception: where to go */
      made = yield* furnish({ height: 3.9, rooms: [], signs: [
        { text: 'EXAMINATION 1 \u00b7 TREATMENT 2  \u2191', x: -1.1, z: 19.4 },
        { text: 'WARDS 3 TO 5  \u2191', x: 1.1, z: 19.4 }] });
    } else {
      made = yield* furnish(planOf(mine, level));
      made.position.y = mine[0].y;
    }
    made.userData.colliders = made.userData.colliders.map(function (b) {
      return { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, hx: (b.x1 - b.x0) / 2, hz: (b.z1 - b.z0) / 2 };
    });
    return made;
  }

  function build(level, rooms) {
    var job = stages(level, rooms), step;
    do step = job.next(); while (!step.done);
    return step.value;
  }

  models.hospitalRooms = { build: build, stages: stages };
})();
