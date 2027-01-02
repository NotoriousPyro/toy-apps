/* The room side of a hole in an outer wall, built from the broken pieces
   themselves: round their ragged outline the masonry or lath lies bare, the
   plaster is spalled further back and the paper further still, torn and
   curling; what came off lies on the floor of the room, thrown the way the
   blow went.

   RC.models.breachLining = { add(o) } is a job to step over several frames.
   It draws into o.tri(a, b, c, css, shade):
   o.pieces all the wall's pieces, o.gone those broken out, o.inset(face) the
   metres from facade to plaster, o.floors the room floors, o.rooms the ground
   floor's room rectangles, o.timber, o.paper(face, u, y) the wall covering's
   colour or null,
   o.opening(face, u, y) true over a window of the room, o.gather(face) a job that readies what those two are asked, o.skip(piece) for the front doorway.

   Points are in the building's own coordinates. Everything is seeded by where
   it is, so a second blow leaves what was torn before as it was. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.breachLining = (function () {
  'use strict';

  var PLASTER = '#b3aa9a', FIBRE = '#d3cdbd', BACKING = '#ddd5c2', DUST = '#b9ae9c';
  var BRICK = ['#8a4632', '#9b5a41', '#7c3d2c'], MORTAR = '#a89f90';
  var WOOD = ['#b08a58', '#96703f', '#c4a372'], DARK = '#3a2b1e';
  var CELL = 0.04;         /* m, the grain of the torn edge */
  var REACH = 0.36;        /* m from a hole, as far as the paper tears */
  var PATCH = 0.17;        /* m, how far apart its bays and points lie */
  var COURSE = 0.075;      /* m, a course of brick; laths lie closer */
  var BRICK_LONG = 0.23;
  var LATH = 0.05;
  var CHUNKS = 110;        /* most lumps on the floor of one building */
  var CURLS = 40;          /* most hanging strips of paper */

  function random(a, b, c) {
    var seed = a * 127.1 + b * 311.7 + c * 74.7;
    return function () {
      var s = Math.sin(seed += 1.618) * 43758.5453;
      return s - Math.floor(s);
    };
  }

  function pick(rnd, list) { return list[Math.floor(rnd() * list.length)]; }

  /* one face of the wall: u runs along it, d from the facade into the room */
  function wallOf(face, pieces, gone) {
    var axis = face.axis, inward = -(face.nx || face.nz);
    function inside(list, u, y) {
      return list.some(function (p) {
        return u > p.lo[axis] && u < p.hi[axis] && y > p.lo[1] && y < p.hi[1];
      });
    }
    var own = [];
    pieces.forEach(function (p) { if (p.face.i === face.i) own.push(p); });
    var out = own.filter(function (p) { return gone.has(p); });
    var kept = own.filter(function (p) { return !gone.has(p); });
    /* over the header the wall is not built of pieces, and stays */
    var header = 0, from = Infinity, to = -Infinity;
    own.forEach(function (p) {
      header = Math.max(header, p.hi[1]);
      from = Math.min(from, p.lo[axis]);
      to = Math.max(to, p.hi[axis]);
    });
    return {
      inward: inward, axis: axis,
      /* wall that still stands: nothing is drawn over windows or open air */
      solid: function (u, y) {
        if (y <= header) return inside(kept, u, y);
        /* not over a window that reaches higher than the pieces do */
        return u > from && u < to && inside(own, u, header - 0.02);
      },
      out: out,
      at: function (u, y, d) {
        var v = [0, y, 0];
        v[axis] = u;
        v[2 - axis] = face.plane + inward * d;
        return v;
      }
    };
  }

  function quad(o, a, b, c, d, css, shade) {
    o.tri(a, b, c, css, shade);
    o.tri(a, c, d, css, shade);
  }

  /* smooth noise, 0..1, over the face of a wall */
  function noise(u, y, salt) {
    var i = Math.floor(u / PATCH), j = Math.floor(y / PATCH);
    var s = u / PATCH - i, t = y / PATCH - j;
    function at(a, b) { return random(a, b, salt)(); }
    var low = at(i, j) + (at(i + 1, j) - at(i, j)) * s, high = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * s;
    return low + (high - low) * t;
  }

  /* metres from (u, y) to the nearest of the broken pieces within REACH, and
     where that is; most pieces are told apart by one side alone */
  function nearest(wall, u, y) {
    var far = REACH * REACH, atU = 0, atY = 0, axis = wall.axis, out = wall.out;
    for (var i = 0; i < out.length; i++) {
      var lo = out[i].lo, hi = out[i].hi;
      var du = u < lo[axis] ? lo[axis] - u : u > hi[axis] ? u - hi[axis] : 0;
      if (du * du >= far) continue;
      var dy = y < lo[1] ? lo[1] - y : y > hi[1] ? y - hi[1] : 0;
      var square = du * du + dy * dy;
      if (square >= far) continue;
      far = square;
      atU = u < lo[axis] ? lo[axis] : u > hi[axis] ? hi[axis] : u;
      atY = y < lo[1] ? lo[1] : y > hi[1] ? hi[1] : y;
    }
    return { far: far < REACH * REACH ? Math.sqrt(far) : Infinity, u: atU, y: atY };
  }

  /* The face of the wall left round a hole, in small cells with ragged
     corners: bare where the plaster spalled, then plaster where only the
     paper tore away, then the torn edge with its curls and cracks. */
  function* surface(o, wall, face, depth, count) {
    yield* o.gather(face);
    var lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    wall.out.forEach(function (p) {
      lo = [Math.min(lo[0], p.lo[wall.axis]), Math.min(lo[1], p.lo[1])];
      hi = [Math.max(hi[0], p.hi[wall.axis]), Math.max(hi[1], p.hi[1])];
    });
    var paper = null;
    function corner(i, j, lift) {
      var r = random(i, j, face.i);
      return wall.at(i * CELL + (r() - 0.5) * CELL * 0.8, Math.max(o.floors[0], j * CELL + (r() - 0.5) * CELL * 0.8),
        depth + lift);
    }
    for (var j = Math.floor((lo[1] - REACH) / CELL); j * CELL < hi[1] + REACH; j++) {
      yield;
      var y = (j + 0.5) * CELL;
      if (y < o.floors[0]) continue;
      for (var i = Math.floor((lo[0] - REACH) / CELL); i * CELL < hi[0] + REACH; i++) {
        var u = (i + 0.5) * CELL;
        if (!wall.solid(u, y)) continue;
        var near = nearest(wall, u, y);
        var spall = 0.015 + 0.13 * noise(u, y, 1), tear = spall + 0.015 + 0.15 * noise(u, y, 2);
        if (near.far > tear + CELL / 2 || o.opening(face, u, y)) continue;
        var rnd = random(i, j, face.i + 5), css, shade = 1, lift = 0.002;
        if (near.far < spall) {
          css = bare(o.timber, u, y, rnd);
        } else if (near.far < tear) {
          css = PLASTER;
          shade = 0.86 + 0.14 * noise(u, y, 3);
          lift = 0.004;
        } else {
          paper = o.paper(face, u, y);
          css = paper ? FIBRE : DUST;
          lift = 0.003;
        }
        quad(o, corner(i, j, lift), corner(i + 1, j, lift), corner(i + 1, j + 1, lift), corner(i, j + 1, lift), css, shade);
        if (near.far < tear) continue;
        /* away from the hole */
        var nu = (u - near.u) / near.far, ny = (y - near.y) / near.far, from = { u: u, y: y };
        if (paper && count.curls < CURLS && rnd() < 0.22) {
          count.curls++;
          curl(o, wall, from, nu, ny, depth, paper, rnd);
        }
        if (rnd() < 0.04) crack(o, wall, from, nu, ny, depth, rnd);
      }
    }
  }

  /* courses of brick in their mortar, or laths over the dark of the cavity */
  function bare(timber, u, y, rnd) {
    var step = timber ? LATH : COURSE, row = Math.floor(y / step), into = y / step - row;
    if (timber) return into < 0.35 ? DARK : WOOD[row % WOOD.length];
    var along = u / BRICK_LONG + (row % 2) / 2;
    return into < 0.2 || along - Math.floor(along) < 0.12 ? MORTAR : BRICK[Math.floor(rnd() * BRICK.length)];
  }

  /* one broken edge of a piece, from a to b: the cut end of what the wall is
     built of, through to the facade, with the lip of the plaster on it */
  function section(o, wall, piece, a, b, nu, ny, depth) {
    var rnd = random(a[0] + b[0], a[1] + b[1], piece.face.i + nu * 3 + ny * 7);
    function p(q, d) { return wall.at(q[0], Math.max(o.floor, q[1]), d); }
    quad(o, p(a, 0), p(b, 0), p(b, depth - 0.015), p(a, depth - 0.015),
      o.timber ? pick(rnd, WOOD) : pick(rnd, BRICK), 0.55 + 0.2 * rnd());
    quad(o, p(a, depth - 0.015), p(b, depth - 0.015), p(b, depth + 0.004), p(a, depth + 0.004), PLASTER, 0.7);
    /* a snapped board or a stud end standing out of the break */
    if (o.timber && rnd() < 0.3) {
      var u = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2, len = 0.08 + 0.16 * rnd();
      o.tri(wall.at(u + ny * 0.02, y + nu * 0.02, depth - 0.02), wall.at(u - ny * 0.02, y - nu * 0.02, depth - 0.02),
        wall.at(u - nu * len, Math.max(o.floor, y - ny * len - 0.04), depth + 0.03 * rnd()), pick(rnd, WOOD), 1);
    }
  }

  /* a strip of paper come away from its torn edge, rolling out into the room
     and sagging under its own weight: its back first, then the face of it */
  function curl(o, wall, from, nu, ny, depth, paper, rnd) {
    var length = 0.12 + 0.2 * rnd(), out = 0.05 + 0.07 * rnd(), half = 0.035 + 0.05 * rnd();
    function at(side, back, sag, lift) {
      return wall.at(from.u - ny * half * side - nu * back, Math.max(o.floors[0] + 0.005, from.y + nu * half * side - ny * back - sag),
        depth + 0.005 + lift);
    }
    var root = [at(1, 0, 0, 0), at(-1, 0, 0, 0)];
    var mid = [at(0.9, length * 0.35, length * 0.2, out), at(-0.9, length * 0.35, length * 0.2, out)];
    var tip = [at(0.6, length * 0.5, length * 0.75, out * 0.7), at(-0.4, length * 0.4, length * 0.65, out)];
    quad(o, root[0], root[1], mid[1], mid[0], BACKING, 1);
    quad(o, mid[0], mid[1], tip[1], tip[0], paper, 0.8);
  }

  function crack(o, wall, from, nu, ny, depth, rnd) {
    var u = from.u, y = from.y, width = 0.006;
    for (var i = 0; i < 6; i++) {
      var u1 = u + nu * (0.07 + 0.05 * rnd()) + (rnd() - 0.5) * 0.1 * (ny ? 1 : 0.3);
      var y1 = y + ny * (0.07 + 0.05 * rnd()) + (rnd() - 0.5) * 0.12 * (nu ? 1 : 0.3);
      if (!wall.solid(u1, y1) || y1 < o.floors[0]) return;
      o.tri(wall.at(u - ny * width, y - nu * width, depth + 0.004),
        wall.at(u + ny * width, y + nu * width, depth + 0.004), wall.at(u1, y1, depth + 0.004), '#4a443c', 1);
      u = u1;
      y = y1;
      width *= 0.8;
    }
  }

  /* lumps of what the wall was made of, on the floor under and beyond */
  function debris(o, wall, piece, depth, count) {
    var rnd = random(piece.col, piece.row, piece.face.i);
    var floor = floorUnder(o.floors, piece.lo[1] + 0.1);
    for (var n = 0; n < 2 && count.chunks < CHUNKS; n++, count.chunks++) {
      var u = piece.lo[wall.axis] + rnd() * (piece.hi[wall.axis] - piece.lo[wall.axis]);
      var start = wall.at(u, floor, depth + 0.05);
      var run = 0.08 + 1.7 * rnd() * rnd(), spread = (rnd() - 0.5) * (0.25 + run * 0.5);
      var at = [start[0] + o.travel.x * run - o.travel.z * spread, floor,
        start[2] + o.travel.z * run + o.travel.x * spread];
      keepIndoors(o.rooms, start, at);
      var board = o.timber && rnd() < 0.3;
      var size = 0.025 + 0.06 * rnd() * rnd(), turn = rnd() * 6.283;
      var long = board ? size * 5 : size, wide = board ? size * 0.5 : size * 0.8;
      var c = Math.cos(turn), s = Math.sin(turn);
      var base = [[1, 0], [-0.4, 0.9], [-0.7, -0.6]].map(function (k) {
        return [at[0] + k[0] * long * c - k[1] * wide * s, floor + 0.003, at[2] + k[0] * long * s + k[1] * wide * c];
      });
      var top = [at[0], floor + (board ? size * 0.7 : size), at[2]];
      var css = rnd() < 0.4 ? PLASTER : pick(rnd, o.timber ? WOOD : BRICK);
      for (var k = 0; k < 3; k++) o.tri(base[k], base[(k + 1) % 3], top, css, 1 - k * 0.17);
    }
  }

  /* what is thrown stops at the walls of the room it came into */
  function keepIndoors(rooms, start, at) {
    var room = (rooms || []).filter(function (r) {
      return start[0] > r.x0 - 0.2 && start[0] < r.x1 + 0.2 && start[2] > r.z0 - 0.2 && start[2] < r.z1 + 0.2;
    })[0];
    if (!room) return;
    at[0] = Math.max(room.x0 + 0.08, Math.min(room.x1 - 0.08, at[0]));
    at[2] = Math.max(room.z0 + 0.08, Math.min(room.z1 - 0.08, at[2]));
  }

  /* the way the pieces of this face were thrown, into the room */
  function travel(wall, face, gone) {
    var x = -(face.nx || 0), z = -(face.nz || 0), vx = 0, vz = 0;
    gone.forEach(function (p) {
      if (p.face.i !== face.i || !p.velocity) return;
      vx += p.velocity.x;
      vz += p.velocity.z;
    });
    /* only the sideways part counts: some pieces bounce back out */
    var along = wall.axis ? vz : vx, through = Math.abs(wall.axis ? vx : vz);
    var slant = Math.max(-0.8, Math.min(0.8, along / (through + Math.abs(along) + 0.001)));
    return wall.axis ? { x: x, z: slant } : { x: slant, z: z };
  }

  function* add(o) {
    var gone = new Set(o.gone), walls = new Map(), count = { curls: 0, chunks: 0 };
    for (var n = 0; n < o.gone.length; n++) {
      var p = o.gone[n];
      if (n % 16 === 15) yield;
      if (o.skip(p)) continue;
      var face = p.face, wall = walls.get(face.i);
      if (!wall) {
        walls.set(face.i, wall = wallOf(face, o.pieces, gone));
        wall.face = face;
        wall.travel = travel(wall, face, o.gone);
      }
      var u0 = p.lo[wall.axis], u1 = p.hi[wall.axis], y0 = p.lo[1], y1 = p.hi[1];
      var um = (u0 + u1) / 2, ym = (y0 + y1) / 2;
      var depth = o.inset(face);
      var own = Object.assign({}, o, { travel: wall.travel,
        floor: floorUnder(o.floors, y1) });
      edgesOf(own, wall, p, [[[u0, y1], [u1, y1], 0, 1, um, y1 + 0.03], [[u0, y0], [u1, y0], 0, -1, um, y0 - 0.03],
        [[u0, y0], [u0, y1], -1, 0, u0 - 0.03, ym], [[u1, y0], [u1, y1], 1, 0, u1 + 0.03, ym]], depth);
      debris(own, wall, p, depth, count);
    }
    for (var behind of walls.values()) yield* surface(o, behind, behind.face, o.inset(behind.face), count);
  }

  /* a section for each side of a piece that still has wall beyond it:
     [from, to, the way to that wall, a spot in it] */
  function edgesOf(o, wall, piece, edges, depth) {
    edges.forEach(function (e) {
      if (e[1][1] > o.floor && wall.solid(e[4], e[5])) section(o, wall, piece, e[0], e[1], e[2], e[3], depth);
    });
  }

  /* the highest room floor not above y */
  function floorUnder(floors, y) {
    return floors.reduce(function (best, f) { return f <= y ? Math.max(best, f) : best; }, floors[0]);
  }

  return { add: add };
})();
