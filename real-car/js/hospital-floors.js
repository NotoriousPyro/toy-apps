/* The hospital behind reception: a stair hall, one stairwell through all six
   floors, and on each floor above a ring corridor with rooms along the
   windows. Coordinates are the building's own; floor k is at y = 4k. Each
   floor is built once and only those next to him are drawn.

   Where the building has come down, so have the floors, walls, doors and
   furniture up there: what stands is what RC.buildingDamage.storeysAt says,
   which is the same for friends. Rebuilt, it is all back. */
RC.hospitalFloors = (function () {
  'use strict';
  var FLOORS = 6, HIGH = 4, BODY = 0.28, THICK = 0.2;
  var FRONT = 19.2;           /* reception's back wall */
  var TOP = 16.4, BACK = 12.9, END = 11;   /* the flights, the landing's end */
  var TREADS = 12, FLIGHT = 2.85, FLIGHT_X = 1.575, NOSING = 0.6;   /* a flight's treads */
  var DOOR = 1.4, LAMP = '#fffef5';
  /* m from its middle along x or z: seen from SEEN, made ready from PREPARE,
     so that its floors are there before he is, SLICE ms a frame */
  var SEEN = 45, PREPARE = 100, SLICE = 4;

  var rooms = [], walls = [], windows = [];
  (function plan() {
    function wall(level, x0, x1, z0, z1) {
      walls[level].push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2 });
    }
    /* a wall along x or z with one doorway in its middle */
    function doorway(level, alongX, at, a, b, mid) {
      var t = THICK / 2;
      [[a, mid - DOOR / 2], [mid + DOOR / 2, b]].forEach(function (s) {
        if (alongX) wall(level, s[0], s[1], at - t, at + t);
        else wall(level, at - t, at + t, s[0], s[1]);
      });
    }
    for (var k = 0; k < FLOORS; k++) {
      walls[k] = [];
      /* the stairwell, and the rail between its two flights */
      wall(k, -3.2, -3, END - 0.2, TOP);
      wall(k, 3, 3.2, END - 0.2, TOP);
      wall(k, -3, 3, END - 0.2, END);
      wall(k, -0.15, 0.15, BACK, TOP);
    }
    wall(0, -3.2, -3, TOP, FRONT);
    wall(0, 3, 3.2, TOP, FRONT);
    wall(0, -3, -1.4, FRONT - 0.1, FRONT + 0.1);
    wall(0, 1.4, 3, FRONT - 0.1, FRONT + 0.1);
    var X = [-30, -18, -6, 6, 18, 30], Z = [-19.2, -6.4, 6.4, 19.2];
    for (var level = 1; level < FLOORS; level++) {
      /* the outside walls */
      wall(level, -30, 30, 24.7, 25);
      wall(level, -30, 30, -25, -24.7);
      wall(level, -30, -29.7, -25, 25);
      wall(level, 29.7, 30, -25, 25);
      /* the core between the corridors */
      wall(level, -19.2, -3.2, TOP - THICK, TOP);
      wall(level, 3.2, 19.2, TOP - THICK, TOP);
      wall(level, -19.2, -19, -16.4, TOP);
      wall(level, 19, 19.2, -16.4, TOP);
      wall(level, -19.2, 19.2, -16.4, -16.2);
      [[FRONT, 25, 1], [-25, -FRONT, -1]].forEach(function (row) {
        var face = row[2] > 0 ? row[0] : row[1];
        for (var i = 0; i < 5; i++) {
          /* the corner rooms' doors stay within the corridor */
          var mid = Math.max(-20.8, Math.min(20.8, (X[i] + X[i + 1]) / 2));
          doorway(level, true, face, X[i], X[i + 1], mid);
          if (i) wall(level, X[i] - 0.1, X[i] + 0.1, row[0], row[1]);
          rooms.push({ floor: level, y: level * HIGH, x0: X[i], x1: X[i + 1], z0: row[0], z1: row[1],
            door: { x: mid, z: face, nx: 0, nz: row[2] } });
        }
      });
      [[-30, -22, -1], [22, 30, 1]].forEach(function (row) {
        var face = row[2] > 0 ? row[0] : row[1];
        for (var i = 0; i < 3; i++) {
          doorway(level, false, face, Z[i], Z[i + 1], (Z[i] + Z[i + 1]) / 2);
          rooms.push({ floor: level, y: level * HIGH, x0: row[0], x1: row[1], z0: Z[i], z1: Z[i + 1],
            door: { x: face, z: (Z[i] + Z[i + 1]) / 2, nx: row[2], nz: 0 } });
        }
        [0, 1, 2, 3].forEach(function (i) { wall(level, row[0], row[1], Z[i] - 0.1, Z[i] + 0.1); });
      });
    }
    /* the panes of the painted front: 15 bays of 4 m, 13 down each side */
    for (var n = 0; n < 15; n++) windows.push({ side: 'z', at: -28 + 4 * n, half: 1 });
    for (var m = 0; m < 13; m++) windows.push({ side: 'x', at: -25 + (m + 0.5) * 50 / 13, half: 25 / 26 });
  })();

  /* is there still a storey k at (x, z), in the building's own frame? */
  function up(x, z, k) {
    var damage = RC.buildingDamage;
    if (!damage || !damage.storeysAt || !building) return true;
    var top = damage.storeysAt(building, building.position.x + x, building.position.z + z);
    return top === null || k < top;
  }

  /* every floor or tread at a point, lowest first */
  function surfaces(x, z) {
    var holes = breaches();
    var fittings = RC.models && RC.models.civicFittings;
    return allSurfaces(x, z).filter(function (s) {
      return up(x, z, Math.floor(s / HIGH + 1e-6)) &&
        !(holes.length && s % HIGH === 0 && RC.jetBreach.holed(holes, s / HIGH, x, z)) &&
        /* a flight or landing that came down is not walked on */
        !(fittings && fittings.surfaceGone && fittings.surfaceGone(building, x, z, s));
    });
  }

  /* where an aeroplane has broken in */
  function breaches() {
    var damage = RC.buildingDamage;
    return damage && damage.breaches && building ? damage.breaches(building) : [];
  }

  function allSurfaces(x, z) {
    var list = [], k;
    if (Math.abs(x) < 3 && z > END && z < TOP) {
      for (k = 0; k < FLOORS - 1; k++) {
        if (z < BACK) list.push(k * HIGH + HIGH / 2);
        else if (x < 0) list.push(k * HIGH + HIGH / 2 * (TOP - z) / (TOP - BACK));
        else list.push(k * HIGH + HIGH / 2 * (1 + (z - BACK) / (TOP - BACK)));
      }
    } else if (Math.abs(x) < 3 && z >= TOP && z < FRONT + 1) {
      for (k = 0; k < FLOORS; k++) list.push(k * HIGH);
    } else if (Math.abs(x) < 30 && Math.abs(z) < 25) {
      for (k = 1; k < FLOORS; k++) list.push(k * HIGH);
    }
    return list;
  }

  function nearest(list, y) {
    return list.reduce(function (best, s) {
      return best === null || Math.abs(s - y) < Math.abs(best - y) ? s : best;
    }, null);
  }

  function solid(level, x, z, r) {
    var holes = breaches();
    return walls[level].some(function (w) {
      if (!(Math.abs(x - w.x) < w.hx + r && Math.abs(z - w.z) < w.hz + r)) return false;
      /* came down with that part of the floor */
      if (!up(Math.max(w.x - w.hx, Math.min(w.x + w.hx, x)), Math.max(w.z - w.hz, Math.min(w.z + w.hz, z)), level)) {
        return false;
      }
      /* broken away where he would touch it */
      return !(holes.length && RC.jetBreach.opened(holes, level,
        Math.max(x - r, w.x - w.hx), Math.min(x + r, w.x + w.hx),
        Math.max(z - r, w.z - w.hz), Math.min(z + r, w.z + w.hz)));
    });
  }

  /* the height he stands at after going to x, z from height y; null if he can't */
  function stand(x, z, y) {
    var level = Math.max(0, Math.min(FLOORS - 1, Math.floor((y + 0.6) / HIGH)));
    if (solid(level, x, z, BODY)) return null;
    var s = nearest(surfaces(x, z), y);
    return s !== null && Math.abs(s - y) < 0.35 ? s : null;
  }

  /* ---- him ---- */

  var building = null, on = false, y = 0, last = { x: 0, z: 0 };

  /* falling: { speed, drop }; stranded: no way down from where he is */
  var falling = null, stranded = false;

  function reset() { on = false; y = 0; falling = null; stranded = false; show(); }

  function find() {
    if (building && building.parent) return building;
    var scene = RC.hospitalFloors.scene, world = scene && scene.getObjectByName('world');
    building = world && world.getObjectByName('hospital') || null;
    return building;
  }


  var CLEAR = DOOR - BODY - 0.01;   /* from the middle, still free of the jambs */

  /* true when the step from `from` to `pos` was ruled here */
  function move(from, pos) {
    if (!find()) { if (on) reset(); return false; }
    var bx = building.position.x, bz = building.position.z;
    var x = from.x - bx, z = from.z - bz, tx = pos.x - bx, tz = pos.z - bz;
    /* put somewhere else: he is no longer on the stairs */
    if (on && Math.hypot(from.x - last.x, from.z - last.z) > 1.5) reset();
    if (falling) {                    /* nothing to push against */
      pos.x = from.x;
      pos.z = from.z;
      return true;
    }
    if (!on) {
      /* anywhere in the doorway, however reception's walls led him there */
      if (!(Math.abs(z - FRONT) < 0.5 && tz < FRONT && Math.abs(x) < DOOR + 0.2 && up(tx, tz, 0))) return false;
      on = true;
      y = 0;
      /* at a jamb: inside the door's walls he could go neither on nor back */
      x = Math.max(-CLEAR, Math.min(CLEAR, x));
    }
    var n = Math.max(1, Math.ceil(Math.hypot(tx - x, tz - z) / 0.08));
    var dx = (tx - x) / n, dz = (tz - z) / n;
    for (var i = 0; i < n; i++) {
      var s = stand(x + dx, z, y);
      if (s !== null) { x += dx; y = s; }
      else if (offEdge(x + dx, z)) { x += dx; fall(); break; }
      s = stand(x, z + dz, y);
      if (s !== null) { z += dz; y = s; }
      else if (offEdge(x, z + dz)) { z += dz; fall(); break; }
      /* a shoulder on the jamb on his way out: round it into the doorway */
      else if (dz > 0 && y < 0.05 && z > FRONT - 0.5 && Math.abs(x) > CLEAR && Math.abs(x) < DOOR + 0.1) {
        x -= Math.sign(x) * Math.min(dz, Math.abs(x) - CLEAR);
      }
    }
    pos.x = bx + x;
    pos.z = bz + z;
    last = { x: pos.x, z: pos.z };
    if (z >= FRONT && y < 0.05) on = false;
    return true;
  }

  function floorAt(x, z) {
    if (!on) return null;
    if (falling) return y;
    var s = nearest(surfaces(x - building.position.x, z - building.position.z), y);
    return s !== null && Math.abs(s - y) < 0.7 ? s : y;
  }

  /* among the flights and their landings, where the floors are open */
  function inStairHall() {
    var x = last.x - building.position.x, z = last.z - building.position.z;
    return Math.abs(x) < 3 && z < TOP;
  }

  function onStairs() {
    if (!on) return false;
    var x = last.x - building.position.x, z = last.z - building.position.z;
    return Math.abs(x) < 3 && z > BACK && z < TOP;
  }

  /* The tread frame of the flight at (x, z), as homes.stairAt gives it:
     the left one climbs from the ground floor's side, the right one from the
     half landing. y is his height; left out, it is the player's own. */
  function stairAt(wx, wz, atY) {
    var own = atY === undefined;
    if ((own && !on) || !find()) return null;
    if (own) atY = y;
    var x = wx - building.position.x, z = wz - building.position.z;
    if (Math.abs(x) >= 3 || z <= BACK || z >= TOP) return null;
    var left = x < 0, from = left ? 0 : HIGH / 2;
    var k = Math.floor((atY - from + 0.3) / HIGH);
    if (k < 0 || k > FLOORS - 2) return null;
    var base = k * HIGH + from, rise = HIGH / 2 / TREADS, run = (TOP - BACK) / TREADS;
    return {
      x: building.position.x + (left ? -FLIGHT_X : FLIGHT_X),
      z: building.position.z + (left ? TOP : BACK),
      dx: 0, dz: left ? -1 : 1, base: base, rise: rise, run: run,
      steps: TREADS + 1, half: FLIGHT / 2,
      /* the treads as drawn, and the landing level with the floor above it */
      height: function (index) {
        if (index <= 0) return base;
        return index > TREADS ? base + HIGH / 2 : base + rise * (index - 1 + NOSING);
      }
    };
  }

  /* Brings the eye along the line from his head to where it wants to be, and
     stops it short of walls, treads and ceilings. */
  function view(head, eye) {
    var bx = building.position.x, bz = building.position.z, keep = 0;
    var level = Math.max(0, Math.min(FLOORS - 1, Math.floor((y + 0.6) / HIGH)));
    var length = head.distanceTo(eye), n = Math.max(1, Math.ceil(length / 0.08));
    for (var i = 1; i <= n; i++) {
      var t = i / n, px = head.x + (eye.x - head.x) * t - bx, pz = head.z + (eye.z - head.z) * t - bz;
      var py = head.y + (eye.y - head.y) * t;
      /* in reception the room is that of hospital.js */
      var lobby = py < 3.75 && pz >= FRONT && pz < 24.6 && Math.abs(px) < 8.6;
      if (!lobby && (solid(level, px, pz, 0.12) || surfaces(px, pz).some(function (s) {
        return py > s - 0.22 && py < s + 0.15;
      }) || py > y + 3.7 && !(Math.abs(px) < 3 && pz < TOP))) break;
      keep = t;
    }
    eye.lerpVectors(head, eye.clone(), keep);
  }

  /* ---- what is seen ---- */

  var group = null, floors = [], doors = [], materials = {};
  var making = null;           /* the floor being built */

  /* The lamps burn at any hour, so the shade is painted on by the way a
     face looks: the world's sun and green ground never get in here. */
  function shaded(geometry, glows) {
    var normal = geometry.attributes.normal, colors = new Float32Array(normal.count * 3);
    for (var i = 0; i < normal.count; i++) {
      var up = normal.getY(i), k = glows ? 1 :
        up > 0.5 ? 0.92 : up < -0.5 ? 0.8 : Math.abs(normal.getX(i)) > 0.5 ? 0.7 : 0.84;
      colors.fill(k, i * 3, i * 3 + 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
  }

  function material(color) {
    return materials[color] || (materials[color] = new THREE.MeshBasicMaterial({ color: color, vertexColors: true }));
  }

  /* boxes of one colour become one mesh */
  function batch() {
    var parts = {};
    return {
      box: function (color, w, h, d, x, yy, z, tilt) {
        /* in pieces, so that part of a floor or wall can come down */
        var g = new THREE.BoxGeometry(w, h, d, Math.ceil(w / PIECE), 1, Math.ceil(d / PIECE)).toNonIndexed();
        if (tilt) g.rotateX(tilt);
        g.translate(x, yy, z);
        (parts[color] || (parts[color] = [])).push(g);
      },
      into: function (parent) {
        Object.keys(parts).forEach(function (color) {
          var out = new THREE.BufferGeometry();
          ['position', 'normal'].forEach(function (name) {
            var size = parts[color].reduce(function (n, g) { return n + g.attributes[name].array.length; }, 0);
            var array = new Float32Array(size), at = 0;
            parts[color].forEach(function (g) {
              array.set(g.attributes[name].array, at);
              at += g.attributes[name].array.length;
            });
            out.setAttribute(name, new THREE.BufferAttribute(array, 3));
          });
          parts[color].forEach(function (g) { g.dispose(); });
          parent.add(new THREE.Mesh(shaded(out, color === LAMP), material(color)));
        });
      }
    };
  }

  function sign(text, w) {
    if (typeof document === 'undefined') return new THREE.Group();
    var c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    var g = c.getContext('2d');
    g.fillStyle = '#1f5a78'; g.fillRect(0, 0, 256, 64);
    g.fillStyle = '#fff'; g.font = 'bold 34px sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 128, 34);
    return new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c) }));
  }

  var PIECE = 2.5;      /* m */
  var WALL = '#c4c4b8', TRIM = '#56737d', LINO = '#6f8581', CEIL = '#e6e6df',
    TREAD = '#8d9092', NOSE = '#3f4a50', RAIL = '#5d6a70', LEAF = '#7fa3b5';

  /* one outside wall with an opening at each painted window */
  function outside(b, side, at, base) {
    var half = side === 'z' ? 30 : 25;
    var holes = windows.filter(function (w) { return w.side === side; });
    function piece(a, z, yy, h) {
      if (z - a <= 0.01) return;
      if (side === 'z') b.box(WALL, z - a, h, 0.12, (a + z) / 2, base + yy, at);
      else b.box(WALL, 0.12, h, z - a, at, base + yy, (a + z) / 2);
    }
    piece(-half, half, 0, 1);
    piece(-half, half, 3.25, 0.65);
    var x = -half;
    holes.forEach(function (w) {
      piece(x, w.at - w.half, 1, 2.25);
      x = w.at + w.half;
      var mid = side === 'z' ? [w.at, at] : [at, w.at];
      var wide = side === 'z';
      b.box(TRIM, wide ? w.half * 2 : 0.24, 0.07, wide ? 0.24 : w.half * 2, mid[0], base + 0.98, mid[1]);
      b.box(TRIM, wide ? 0.06 : 0.14, 2.25, wide ? 0.14 : 0.06, mid[0], base + 1, mid[1]);
    });
    piece(x, half, 1, 2.25);
  }

  /* box() takes a middle height here: every call gives the foot */
  function footed(b) {
    var raw = b.box;
    b.box = function (color, w, h, d, x, yy, z, tilt) { raw(color, w, h, d, x, yy + h / 2, z, tilt); };
    return b;
  }

  function flights(b, k) {
    var base = k * HIGH, rise = HIGH / 2 / TREADS, run = (TOP - BACK) / TREADS;
    for (var i = 0; i < TREADS; i++) {
      [[-FLIGHT_X, TOP - (i + 0.5) * run, i, 1], [FLIGHT_X, BACK + (i + 0.5) * run, i + TREADS, -1]]
        .forEach(function (s) {
          var top = base + rise * (s[2] + NOSING);
          b.box(TREAD, FLIGHT, rise + 0.12, run, s[0], top - rise - 0.12, s[1]);
          b.box(NOSE, FLIGHT, 0.015, 0.06, s[0], top - 0.012, s[1] + s[3] * (run / 2 - 0.03));
        });
    }
    b.box(TREAD, 6, 0.16, BACK - END, 0, base + HIGH / 2 - 0.16, (BACK + END) / 2);
    var slope = Math.atan2(HIGH / 2, TOP - BACK), long = Math.hypot(HIGH / 2, TOP - BACK);
    /* a solid slab under each flight, and a string along both its sides */
    [[-1.575, slope, 0], [1.575, -slope, 2]].forEach(function (s) {
      var mid = base + s[2] + 1, z = (TOP + BACK) / 2;
      b.box(WALL, 2.85, 0.2, long, s[0], mid - 0.38, z, s[1]);
      [-1.4, 1.4].forEach(function (side) { b.box(RAIL, 0.07, 0.34, long, s[0] + side, mid - 0.2, z, s[1]); });
    });
    /* rails on the well side */
    [[-0.22, slope, 1], [0.22, -slope, 3]].forEach(function (s) {
      b.box(RAIL, 0.07, 0.07, long, s[0], base + s[2] + 0.97, (TOP + BACK) / 2, s[1]);
      for (var p = 0; p < 4; p++) {
        var z = BACK + 0.15 + p * (TOP - BACK - 0.3) / 3;
        var h = s[2] === 1 ? HIGH / 2 * (TOP - z) / (TOP - BACK) : HIGH / 2 * (1 + (z - BACK) / (TOP - BACK));
        b.box(RAIL, 0.05, 1, 0.05, s[0], base + h, z);
      }
    });
  }

  /* a floor, in steps so that no frame has to make all of it */
  function* stages(level) {
    var f = new THREE.Group(), b = footed(batch()), base = level * HIGH;
    f.name = 'hospital-floor-' + level;
    /* what only somebody on this storey, or on the stairs, can see */
    var fittings = new THREE.Group();
    fittings.name = 'hospital-fittings';
    f.add(fittings);
    walls[level].forEach(function (w) {
      var outer = level && (Math.abs(w.x) > 29.5 || Math.abs(w.z) > 24.5) && (w.hx > 20 || w.hz > 20);
      if (outer) return;
      if (Math.abs(w.x) < 0.01 && w.hx < 0.2) return;   /* the rail in the well */
      b.box(WALL, w.hx * 2, 3.9, w.hz * 2, w.x, base, w.z);
      b.box(TRIM, w.hx * 2 + 0.03, 0.14, w.hz * 2 + 0.03, w.x, base, w.z);
      b.box(TRIM, w.hx * 2 + 0.03, 0.08, w.hz * 2 + 0.03, w.x, base + 0.95, w.z);
    });
    if (level === 0) {
      b.box(LINO, 6, 0.03, FRONT - END, 0, -0.02, (FRONT + END) / 2);
      b.box(CEIL, 6, 0.08, FRONT - TOP, 0, 3.88, (FRONT + TOP) / 2);
      /* the store under the upper flight */
      b.box(WALL, 2.85, 2.1, 0.1, 1.575, 0, TOP - 0.1);
      b.box(LEAF, 1.1, 2.05, 0.04, 1.575, 0, TOP - 0.03);
      b.box(NOSE, 0.16, 0.04, 0.08, 1.95, 1.02, TOP);
    } else {
      [['z', 24.9], ['z', -24.9], ['x', 29.9], ['x', -29.9]].forEach(function (s) {
        outside(b, s[0], s[1], base);
      });
      /* floor and ceiling, open over the stairwell */
      [[-30, -3, -25, 25], [3, 30, -25, 25], [-3, 3, -25, END], [-3, 3, TOP, 25]].forEach(function (r) {
        b.box(LINO, r[1] - r[0], 0.06, r[3] - r[2], (r[0] + r[1]) / 2, base - 0.048, (r[2] + r[3]) / 2);
        b.box(CEIL, r[1] - r[0], 0.05, r[3] - r[2], (r[0] + r[1]) / 2, base + 3.89, (r[2] + r[3]) / 2);
      });
      rooms.filter(function (r) { return r.floor === level; }).forEach(function (r, i) {
        var d = r.door, alongX = d.nz !== 0;
        b.box(WALL, alongX ? DOOR : THICK, 1.6, alongX ? THICK : DOOR, d.x, base + 2.3, d.z);
        /* the frame, standing a little proud of the wall */
        [-1, 1].forEach(function (s) {
          var by = s * (DOOR / 2 + 0.03);
          b.box(TRIM, alongX ? 0.1 : THICK + 0.08, 2.36, alongX ? THICK + 0.08 : 0.1,
            d.x + (alongX ? by : 0), base, d.z + (alongX ? 0 : by));
        });
        b.box(TRIM, alongX ? DOOR + 0.16 : THICK + 0.08, 0.1, alongX ? THICK + 0.08 : DOOR + 0.16, d.x, base + 2.3, d.z);
        var leaf = new THREE.Mesh(shaded(new THREE.BoxGeometry(DOOR - 0.04, 2.28, 0.06)), material(LEAF));
        var pivot = new THREE.Group();
        leaf.position.set((DOOR - 0.04) / 2, 1.14, 0);
        pivot.add(leaf);
        /* a handle on each side and a little window to see who is there */
        [[0.16, 0.04, 0.14, 1.04, NOSE], [0.32, 0.5, 0.08, 1.65, NOSE]].forEach(function (p, n) {
          var part = new THREE.Mesh(shaded(new THREE.BoxGeometry(p[0], p[1], p[2])), material(p[4]));
          part.position.set(n ? (DOOR - 0.04) / 2 : DOOR - 0.22, p[3], 0);
          pivot.add(part);
        });
        pivot.position.set(d.x - (alongX ? DOOR / 2 : 0), base, d.z + (alongX ? 0 : DOOR / 2));
        var shut = alongX ? 0 : Math.PI / 2;
        /* swings into the room */
        var swing = alongX ? -d.nz : -d.nx;
        pivot.rotation.y = shut;
        fittings.add(pivot);
        doors.push({ pivot: pivot, level: level, x: d.x, z: d.z, shut: shut, swing: swing, open: 0 });
        var plate = sign(String(level * 100 + i + 1), 0.7);
        plate.position.set(d.x - d.nx * 0.12, base + 2.6, d.z - d.nz * 0.12);
        plate.rotation.y = Math.atan2(-d.nx, -d.nz);
        fittings.add(plate);
      });
      [[-16, 17.8], [-8, 17.8], [0, 17.8], [8, 17.8], [16, 17.8], [-16, -17.8], [0, -17.8], [16, -17.8],
        [-20.6, -9], [-20.6, 9], [20.6, -9], [20.6, 9]].forEach(function (p) {
        b.box(LAMP, 1.4, 0.04, 0.5, p[0], base + 3.84, p[1]);
      });
    }
    if (level < FLOORS - 1) flights(b, level);
    else {
      b.box(CEIL, 6, 0.05, TOP - END, 0, base + 3.89, (TOP + END) / 2);
      /* the top landing ends here */
      b.box(RAIL, 2.85, 0.07, 0.07, -1.575, base + 1, TOP - 0.05);
    }
    yield;
    var floorSign = sign(level ? 'FLOOR ' + level : 'STAIRS', 1.6);
    /* downstairs it is beside the doorway, in reception */
    floorSign.position.set(level ? 0 : 2.35, base + (level ? 2.9 : 2.25), level ? END + 0.02 : FRONT + 0.13);
    if (!level) floorSign.scale.setScalar(0.6);
    f.add(floorSign);
    b.into(f);
    yield;
    var furnish = RC.models && RC.models.hospitalRooms;
    if (furnish) {
      var made = yield* furnish.stages(level, rooms.filter(function (r) { return r.floor === level; }));
      if (made) {
        fittings.add(made);
        if (!solidFurniture[level]) Array.prototype.push.apply(walls[level], made.userData.colliders || []);
        solidFurniture[level] = true;
      }
    }
    yield;
    if (ruined) prune(f, level);
    /* a flight or landing that came down is not drawn either */
    cutFallen(f, fallenBoxes());
    var holes = breaches();
    if (holes.length) {
      RC.jetBreach.carve(f, level, holes);
      doors.forEach(function (d) {
        if (d.level === level && RC.jetBreach.opened(holes, level, d.x, d.x, d.z, d.z)) d.pivot.visible = false;
      });
    }
    return f;
  }

  var solidFurniture = [];

  /* takes out of storey `level` every triangle over a bay that has lost it */
  function prune(f, level) {
    /* not yet in the scene: its matrixWorld is the building's own frame */
    f.updateMatrixWorld(true);
    var p = new THREE.Vector3(), meshes = [];
    f.traverse(function (o) { if (o.isMesh) meshes.push(o); });
    meshes.forEach(function (mesh) {
      var g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
      var at = g.attributes.position, keep = [];
      for (var i = 0; i + 2 < at.count; i += 3) {
        var x = 0, z = 0;
        for (var j = 0; j < 3; j++) {
          p.fromBufferAttribute(at, i + j).applyMatrix4(mesh.matrixWorld);
          x += p.x / 3;
          z += p.z / 3;
        }
        if (up(x, z, level)) keep.push(i, i + 1, i + 2);
      }
      if (keep.length === at.count) return;
      var out = new THREE.BufferGeometry();
      Object.keys(g.attributes).forEach(function (name) {
        var from = g.attributes[name], n = from.itemSize;
        var array = new from.array.constructor(keep.length * n);
        keep.forEach(function (v, k) {
          for (var c = 0; c < n; c++) array[k * n + c] = from.array[v * n + c];
        });
        out.setAttribute(name, new THREE.BufferAttribute(array, n, from.normalized));
      });
      mesh.geometry = out;
      mesh.visible = keep.length > 0;
    });
    /* a door goes whole */
    doors.forEach(function (d) {
      if (d.level === level && !up(d.x, d.z, level)) d.pivot.visible = false;
    });
  }

  /* the flights and landings that have come down, as js/models/civic-fittings.js
     records them: boxes in the building's frame over what is drawn of each */
  function fallenBoxes() {
    var fittings = RC.models && RC.models.civicFittings;
    return fittings && fittings.fallen && building ? fittings.fallen(building) : [];
  }

  /* the same as one string, for spotting a change between two looks */
  function fallenShape() {
    return fallenBoxes().map(function (b) { return b.join(','); }).join(';');
  }

  /* takes out of a floor every triangle inside a box that has come down.
     Called while the floor is built, not yet in the scene, so its matrices
     are the building's own frame, as the boxes are. */
  function cutFallen(f, boxes) {
    if (!boxes.length) return;
    f.updateMatrixWorld(true);
    var p = new THREE.Vector3(), meshes = [];
    f.traverse(function (o) { if (o.isMesh) meshes.push(o); });
    meshes.forEach(function (mesh) {
      var g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
      var at = g.attributes.position, keep = [];
      for (var i = 0; i + 2 < at.count; i += 3) {
        var x = 0, y = 0, z = 0;
        for (var j = 0; j < 3; j++) {
          p.fromBufferAttribute(at, i + j).applyMatrix4(mesh.matrixWorld);
          x += p.x / 3; y += p.y / 3; z += p.z / 3;
        }
        var gone = boxes.some(function (b) {
          return x > b[0] && x < b[1] && y > b[2] && y < b[3] && z > b[4] && z < b[5];
        });
        if (!gone) keep.push(i, i + 1, i + 2);
      }
      if (keep.length === at.count) return;
      var out = new THREE.BufferGeometry();
      Object.keys(g.attributes).forEach(function (name) {
        var from = g.attributes[name], n = from.itemSize;
        var array = new from.array.constructor(keep.length * n);
        keep.forEach(function (v, k) {
          for (var c = 0; c < n; c++) array[k * n + c] = from.array[v * n + c];
        });
        out.setAttribute(name, new THREE.BufferAttribute(array, n, from.normalized));
      });
      mesh.geometry = out;
      mesh.visible = keep.length > 0;
    });
  }

  /* ---- when it comes down ---- */

  var seen = null, shape = '', down = '', ruined = false, broken = 0;

  /* the storeys standing over the plan, as one string; '' while whole */
  function standingShape() {
    var damage = RC.buildingDamage, list = '', any = false;
    if (!damage || !damage.storeysAt) return '';
    for (var x = -28; x <= 28; x += 4) {
      for (var z = -23; z <= 23; z += 4.6) {
        var top = damage.storeysAt(building, building.position.x + x, building.position.z + z);
        if (top !== null) any = true;
        list += (top === null ? FLOORS : top) + ',';
      }
    }
    return any ? list : '';
  }

  /* can he still get from (x, z) on storey `level` down the stairs? */
  function wayDown(x, z, level) {
    for (var k = 0; k < level; k++) if (!up(-1.575, 14.6, k) || !up(1.575, 14.6, k)) return false;
    if (Math.abs(x) < 3 && z > END && z < TOP) return true;
    if (!up(0, 17.8, level)) return false;
    var STEP = 0.5, todo = [[Math.round(x / STEP), Math.round(z / STEP)]], been = {};
    while (todo.length) {
      var c = todo.pop(), cx = c[0] * STEP, cz = c[1] * STEP;
      if (Math.abs(cx) < 3 && cz > TOP - 0.5 && cz < FRONT) return true;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
        var i = c[0] + d[0], j = c[1] + d[1], nx = i * STEP, nz = j * STEP, key = i + ',' + j;
        if (been[key] || Math.abs(nx) > 30 || Math.abs(nz) > 25) return;
        been[key] = true;
        /* furniture can be squeezed past */
        if (!solid(level, nx, nz, 0.1) && up(nx, nz, level)) todo.push([i, j]);
      });
    }
    return false;
  }

  /* A broken edge: only somebody with no stairs left goes over it. */
  function offEdge(x, z) {
    var level = Math.floor((y + 0.6) / HIGH);
    return stranded && level > 0 && Math.abs(x) < 29.5 && Math.abs(z) < 24.5 && !up(x, z, level) &&
      !solid(level, x, z, BODY);
  }

  function fall() {
    if (!falling) falling = { speed: 0, from: y };
    stranded = false;
  }

  /* the highest floor under height `from` at (x, z); 0 is the ground */
  function below(x, z, from) {
    return surfaces(x, z).reduce(function (best, s) { return s < from - 0.5 && s > best ? s : best; }, 0);
  }

  function hurt(drop) {
    var floors = Math.round(drop / HIGH);
    if (floors && RC.weapons && RC.weapons.playerBlastHarm) {
      RC.weapons.playerBlastHarm(1 - Math.min(0.8, 0.2 + floors * 0.15),
        { x: building.position.x, z: building.position.z }, 1);
    }
  }

  function drop(player, dt) {
    var x = player.pos.x - building.position.x, z = player.pos.z - building.position.z;
    var to = below(x, z, falling.from);
    falling.speed += 9.81 * dt;
    y = Math.max(to, y - falling.speed * dt);
    if (y > to) return;
    var height = falling.from - to;
    falling = null;
    last = { x: player.pos.x, z: player.pos.z };
    /* on the ground there is only the stair hall to walk out of */
    if (to > 0) stranded = !wayDown(x, z, Math.round(to / HIGH));
    else if (!(Math.abs(x) < 3 && z >= TOP && z < FRONT && up(x, z, 0))) bringOut(player);
    else if (z >= FRONT) on = false;
    hurt(height);
  }

  /* Down in the rubble: out in front of the nearest side, clear of it. */
  function bringOut(player) {
    var pos = player.pos, bx = building.position.x, bz = building.position.z;
    var x = pos.x - bx, z = pos.z - bz;
    var heap = RC.buildingDamage.footprint && RC.buildingDamage.footprint(building) || [];
    function free(px, pz) {
      return !heap.some(function (b) { return Math.abs(px - b.x) < b.hx + 0.6 && Math.abs(pz - b.z) < b.hz + 0.6; });
    }
    var out = [[0, 1], [0, -1], [1, 0], [-1, 0]].map(function (side) {
      var px = side[0] ? side[0] * 33 : x, pz = side[1] ? side[1] * 28 : z;
      for (var n = 0; n < 12 && !free(px, pz); n++) { px += side[0] * 1.5; pz += side[1] * 1.5; }
      return { x: px, z: pz, far: Math.hypot(px - x, pz - z) };
    }).sort(function (a, b) { return a.far - b.far; })[0];
    reset();
    pos.x = bx + out.x;
    pos.z = bz + out.z;
    pos.y = RC.car && RC.car.groundHeight ? RC.car.groundHeight(pos.x, pos.z) : 0;
    if (RC.camera && RC.camera.snap) {
      RC.camera.snap({ pos: pos, heading: player.heading || 0, speed: 0 });
    }
  }

  function settle(player) {
    var damage = RC.buildingDamage, version = damage && damage.version ? damage.version() : 0;
    if (version === seen) return;
    seen = version;
    var now = standingShape();
    var holes = breaches().length;
    var fell = fallenShape();
    if (now === shape && holes === broken && fell === down) return;
    broken = holes;
    shape = now;
    down = fell;
    ruined = !!now;
    floors.forEach(function (f) {
      group.remove(f);
      f.traverse(function (o) { if (o.isMesh) o.geometry.dispose(); });
    });
    floors = [];
    doors = [];
    making = null;
    if (!on) return;
    var x = player.pos.x - building.position.x, z = player.pos.z - building.position.z;
    var level = Math.max(0, Math.min(FLOORS - 1, Math.floor((y + 0.6) / HIGH)));
    var under = nearest(surfaces(x, z), y);
    if (under === null || Math.abs(under - y) > 0.7) fall();
    else stranded = y > 0.5 && !wayDown(x, z, level);
  }

  function show() {
    if (!group) return;
    var level = Math.floor((y + 0.6) / HIGH);
    var holes = breaches();
    /* off the stairs, a whole floor or ceiling hides what stands on the
       others; their walls and flights still show down the stairwell */
    var apart = on && !ruined && !holes.length && !falling && !inStairHall();
    floors.forEach(function (f, k) {
      /* and what can be seen into from the street */
      f.visible = (on ? Math.abs(k - level) <= 1 : k === 0) ||
        holes.some(function (h) { return Math.abs(k - h.level) <= 1; });
      f.getObjectByName('hospital-fittings').visible = !apart || k === level;
    });
  }

  /* Takes the floors still missing further: by a slice, by a whole floor
     where damage shows, all of them once he is on the stairs. */
  function advance() {
    var end = performance.now() + SLICE, damaged = ruined || broken || down;
    while (floors.length < FLOORS) {
      if (!making) making = stages(floors.length);
      var step = making.next();
      if (step.done) {
        making = null;
        floors.push(step.value);
        group.add(step.value);
        if (RC.app && RC.app.warm) RC.app.warm(step.value);
        if (damaged && !on) return;
      } else if (!on && !damaged && performance.now() >= end) return;
    }
  }

  /* built as he comes to the hospital, doors follow him */
  function update(scene, player, dt) {
    RC.hospitalFloors.scene = scene;
    if (!find()) return;
    /* put somewhere else, as after dying up there: no longer on a floor */
    if (on && (player.mode !== undefined && player.mode !== 'foot' ||
        Math.hypot(player.pos.x - last.x, player.pos.z - last.z) > 1.5)) reset();
    if (group) settle(player);
    if (falling) drop(player, Math.min(dt, 0.1));
    var dx = player.pos.x - building.position.x, dz = player.pos.z - building.position.z;
    /* a hole is seen from any distance: without the floors behind it the
       sky would show through the building */
    var away = Math.max(Math.abs(dx), Math.abs(dz)), reach = breaches().length ? Infinity : SEEN;
    if (away > Math.max(reach, PREPARE)) {
      if (group) group.visible = false;
      return;
    }
    if (!group || group.parent !== building.parent) {
      group = new THREE.Group();
      group.name = 'hospital-floors';
      group.position.copy(building.position);
      group.quaternion.copy(building.quaternion);
      group.scale.copy(building.scale);
      floors = [];
      doors = [];
      making = null;
      building.parent.add(group);
      seen = null;
      shape = '';
      down = '';
      ruined = false;
      broken = 0;
      settle(player);
    }
    group.visible = away <= reach;
    advance();
    var level = Math.floor((y + 0.6) / HIGH);
    doors.forEach(function (d) {
      var near = on && d.level === level && Math.hypot(dx - d.x, dz - d.z) < 2.2;
      var next = Math.max(0, Math.min(1, d.open + (near ? dt * 2.5 : -dt * 1.5)));
      if (next === d.open) return;
      d.open = next;
      d.pivot.rotation.y = d.shut + d.swing * next * 1.5;
    });
    show();
  }

  /* a piece of a wall or a doorway, in the world */
  function gap(x0, x1, z0, z1, base, high) {
    var at = building.position;
    return new THREE.Box3(new THREE.Vector3(at.x + x0, at.y + base, at.z + z0),
      new THREE.Vector3(at.x + x1, at.y + base + high, at.z + z1)).expandByScalar(0.2);
  }

  /* For world/indoor-visibility.js: above the ground floor the town shows
     through the windows of the room the eye is in, and through open doors;
     in the ground floor's stair hall only by way of reception.
     With anything broken, say nothing: it is all drawn. */
  function shelter(eye) {
    if (!on || !group || falling || ruined || broken) return null;
    var x = eye.x - building.position.x, y = eye.y - building.position.y, z = eye.z - building.position.z;
    var level = Math.floor(y / HIGH);
    var openings = [];
    /* the ground floor's stair hall has no window: only the way to reception */
    if (level === 0 && Math.abs(x) < 3 && z > END && z < FRONT) {
      openings.push(gap(-DOOR, DOOR, FRONT, FRONT, 0, 2.3));
    } else if (level < 1 || level >= FLOORS || Math.abs(x) > 29.7 || Math.abs(z) > 24.7) return null;
    rooms.forEach(function (r) {
      if (r.floor !== level || x < r.x0 || x > r.x1 || z < r.z0 || z > r.z1) return;
      [r.z0, r.z1].forEach(function (side) {
        if (Math.abs(side) === 25) openings.push(gap(r.x0, r.x1, side, side, level * HIGH, HIGH));
      });
      [r.x0, r.x1].forEach(function (side) {
        if (Math.abs(side) === 30) openings.push(gap(side, side, r.z0, r.z1, level * HIGH, HIGH));
      });
    });
    doors.forEach(function (d) {
      if (!d.open) return;
      var across = d.shut ? 0 : DOOR / 2, deep = d.shut ? DOOR / 2 : 0;
      openings.push(gap(d.x - across, d.x + across, d.z - deep, d.z + deep, d.level * HIGH, 2.3));
    });
    return { building: building, keep: [group], openings: openings };
  }

  return {
    shelter: shelter,
    rooms: rooms,
    move: move,
    stand: stand,
    stairAt: stairAt,
    floorAt: floorAt,
    surfaces: surfaces,
    view: view,
    update: update,
    reset: reset,
    get active() { return on; },
    get upstairs() { return on && y > 0.5; },
    get height() { return on ? y : 0; },
    get stairs() { return onStairs(); },
    get group() { return on ? group : null; }
  };
})();
