/* Real Car — js/models/starter-body.js: the starter car's own body, built from
 * its lines instead of a scan.
 *
 * RC.models.starterBody = { build(), belt, post, glassLine, front, plates }
 * front  the pockets of the nose, where models/sedan.js puts lamps, grille,
 *        intake and plate; plates, where both number plates sit
 * build  -> { paint, glass, lamps, reverse, indicatorLeft, indicatorRight,
 *        reflectors }: BufferGeometries (position, normal, uv). paint is every
 *        painted panel; glass is the windows, black trim, seams and chrome,
 *        told apart by uv.x (TEXEL); lamps the red tail and brake lenses of
 *        both sides; the rest the other lenses at the tail.
 *
 * Coordinates are the packed sedan's before grounding: -Z ahead, the road at
 * y = -0.78, the axles at AXLES. Panels are cut out of it later along the
 * planes of models/sedan-parts.js. Needs three.js. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.starterBody = (function () {
  'use strict';

  var NOSE = -2.24, TAIL = 2.23;
  var AXLES = [-1.267, 1.277], AXLE_Y = -0.445, ARCH = 0.40;
  var BOTTOM = -0.55;
  var BELT = 0.237;                  /* foot of the windows */
  var B_PILLAR = 0.13;
  var SCREEN_FOOT = -0.82;           /* where the windscreen posts stand */
  var RAKE = 1.7;                    /* the windscreen: metres back per metre up */
  var BOW = 0.21;                    /* how far its middle is ahead of its posts */
  var DECK_FOOT = 1.56;              /* foot of the rear window posts */
  var WINDOW_TOP = 0.84;             /* of the way from belt to roof edge */
  /* uv.x of the glass geometry */
  var WELD = 0.012;                  /* vertices this close are one point */
  var TEXEL = { glass: 1 / 6, black: 0.5, chrome: 5 / 6 };

  /* a smooth line through [z, value] knots */
  function line(knots) {
    return function (z) {
      var n = knots.length, i = 1;
      if (z <= knots[0][0]) return knots[0][1];
      if (z >= knots[n - 1][0]) return knots[n - 1][1];
      while (knots[i][0] < z) i++;
      var a = knots[i - 1], b = knots[i], h = b[0] - a[0], t = (z - a[0]) / h;
      function slope(k) {
        var p = knots[Math.max(0, k - 1)], q = knots[Math.min(n - 1, k + 1)];
        var left = (knots[k][1] - p[1]) / (knots[k][0] - p[0] || 1);
        var right = (q[1] - knots[k][1]) / (q[0] - knots[k][0] || 1);
        if (!k) return right;
        if (k === n - 1) return left;
        /* flat at a peak, so a line never overshoots its knots */
        return left * right <= 0 ? 0 : 2 * left * right / (left + right);
      }
      var t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * h * slope(i - 1) +
        (3 * t2 - 2 * t3) * b[1] + (t3 - t2) * h * slope(i);
    };
  }

  /* half width: full over both axles, drawn in a little at the doors */
  var width = line([[NOSE, 0.76], [-1.98, 0.84], [-1.30, 0.865], [-0.45, 0.835],
    [0.45, 0.838], [1.28, 0.872], [1.90, 0.835], [TAIL, 0.76]]);
  /* the shoulder crease, one line from the front wing to the rear haunch */
  var shoulder = line([[NOSE, -0.07], [-1.95, 0.035], [-1.27, 0.10], [-0.70, 0.14],
    [0.50, 0.165], [1.28, 0.20], [2.0, 0.185], [TAIL, 0.16]]);
  /* where the side turns into bonnet, window sill or boot lid */
  var edge = line([[NOSE, -0.005], [-2.05, 0.085], [-1.55, 0.17], [-1.05, 0.225],
    [-0.88, BELT], [1.38, BELT], [DECK_FOOT, 0.305], [1.90, 0.31], [TAIL, 0.25]]);
  function inset(z) { return 0.085 + 0.015 * Math.max(0, Math.min(1, (Math.abs(z) - 1.4) / 0.6)); }
  function edgeX(z) { return width(z) - inset(z); }

  function lower(z) {
    var y = BOTTOM + 0.07 * Math.max(0, Math.abs(z) - 1.85) / 0.4;
    AXLES.forEach(function (axle) {
      var d = z - axle;
      if (Math.abs(d) < ARCH) y = Math.max(y, AXLE_Y + Math.sqrt(ARCH * ARCH - d * d));
    });
    return y;
  }

  /* the flank at station z, sill to shoulder, as [x, y] */
  function flank(z) {
    var w = width(z), s = shoulder(z);
    return [[w - 0.045, BOTTOM - 0.02], [w - 0.012, -0.50], [w - 0.022, -0.43],
      [w - 0.040, -0.31], [w - 0.012, -0.14], [w, 0.0], [w - 0.008, s]];
  }

  /* how far out the flank is at height y */
  function flankX(z, y) {
    var p = flank(z), s = shoulder(z);
    if (y > s) {
      var t = Math.min(1, (y - s) / (edge(z) - s || 1));
      return p[6][0] + (edgeX(z) - p[6][0]) * t * t;
    }
    for (var i = 1; i < p.length; i++) {
      if (y <= p[i][1]) {
        var a = p[i - 1], b = p[i];
        return a[0] + (b[0] - a[0]) * Math.max(0, (y - a[1]) / (b[1] - a[1]));
      }
    }
    return p[6][0];
  }

  /* ---- the shape of the two ends ---- */

  var END = 0.55;                    /* how far in from each end the body turns */
  var LIP = 0.05;                   /* how wide the wall of a pocket is */

  /* the fittings of both ends: half sizes w and h round (x, y), mirrored
     when x is not 0; sweep lifts the outer end. A pocket is either sunk
     `depth` into the curve or has a flat floor `floor` behind the bumper. */
  var FRONT = {
    lamp: { x: 0.50, y: -0.125, w: 0.165, h: 0.062, sweep: 0.22, depth: 0.035 },
    grille: { x: 0, y: -0.13, w: 0.27, h: 0.055, depth: 0.045 },
    intake: { x: 0, y: -0.415, w: 0.46, h: 0.036, depth: 0.06 },
    /* last, so its floor stays flat where the other walls reach into it */
    plate: { x: 0, y: -0.30, w: 0.235, h: 0.068, floor: 0.022 }
  };
  var REAR = {
    lamp: { x: 0.57, y: 0.085, w: 0.17, h: 0.062, depth: 0.012 },
    plate: { x: 0, y: -0.23, w: 0.29, h: 0.098, floor: 0.062 },
    /* round the tailpipe's mouth (models/exhaust-tips.js), on its side only */
    exhaust: { x: 0.5, y: -0.46, w: 0.07, h: 0.065, floor: 0.135, side: 1 }
  };

  /* how far each end stands behind its bumper, by height: chin, lip, bumper,
     the shelf over it, and the edge of the bonnet or boot lid */
  var noseProfile = line([[-0.55, 0.075], [-0.47, 0.025], [-0.42, 0.035], [-0.35, 0.004],
    [-0.28, 0], [-0.22, 0.028], [-0.14, 0.04], [-0.06, 0.055], [0.0, 0.085], [0.06, 0.14],
    [0.25, 0.17]]);
  var tailProfile = line([[-0.55, 0.11], [-0.47, 0.055], [-0.38, 0.006], [-0.31, 0],
    [-0.24, 0.018], [-0.08, 0.04], [0.03, 0.055], [0.14, 0.05], [0.22, 0.028], [0.30, 0.08]]);

  function clamp01(v) { return Math.max(0, Math.min(1, v)); }

  /* how far the skin of one end stands back at (x, y) */
  function setback(fittings, profile, x, y) {
    var across = Math.abs(x) / 0.8;
    var back = profile(y) + 0.07 * across * across + 0.17 * Math.pow(across, 6);
    Object.keys(fittings).forEach(function (name) {
      var f = fittings[name], dx = Math.abs(x) - f.x;
      if (f.side && x * f.side < 0) return;
      var wide = Math.abs(dx) - f.w, high = Math.abs(y - f.y - (f.sweep || 0) * dx) - f.h;
      /* rounded at the corners and eased at both ends of the wall */
      var far = Math.hypot(Math.max(0, wide), Math.max(0, high));
      var t = clamp01(1 - far / LIP), inside = t * t * (3 - 2 * t);
      back += inside * (f.floor === undefined ? f.depth : f.floor - back);
    });
    return back;
  }

  /* moves a point of the straight-sided body onto the shaped ends */
  function rounded(p) {
    var x = p[0], y = p[1], z = p[2];
    var front = clamp01((NOSE + END - z) / END), back = clamp01((z - TAIL + END) / END);
    var turn = Math.max(front, back);
    if (!turn) return [x, y, z];
    /* the lid behind the face's top edge goes back with that edge, unsheared */
    var brim = edge(front ? NOSE : TAIL) + 0.03;
    var moved = Math.pow(turn, 1.5) *
      setback(front ? FRONT : REAR, front ? noseProfile : tailProfile, x, Math.min(y, brim));
    /* and the corners draw in, so the side runs round into the face */
    x *= 1 - 0.07 * turn * turn * turn * Math.pow(Math.min(1, Math.abs(x) / 0.8), 4);
    return [x, y, front ? z + moved : z - moved];
  }

  /* ---- a sheet of quads ---- */

  function Sheets() { this.position = []; this.normal = []; this.uv = []; this.index = []; }

  /* rows of points; out is a direction the front face looks in */
  Sheets.prototype.add = function (rows, out, texel) {
    var g = new THREE.BufferGeometry(), positions = [], indices = [];
    var across = rows[0].length;
    rows.forEach(function (row) { row.forEach(function (p) { positions.push(p[0], p[1], p[2]); }); });
    for (var i = 0; i + 1 < rows.length; i++) {
      for (var j = 0; j + 1 < across; j++) {
        var a = i * across + j, b = a + 1, c = a + across, d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    var A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), facing = 0;
    var aim = new THREE.Vector3().fromArray(out);
    for (var t = 0; t < indices.length; t += 3) {
      A.fromArray(positions, indices[t] * 3);
      B.fromArray(positions, indices[t + 1] * 3).sub(A);
      C.fromArray(positions, indices[t + 2] * 3).sub(A);
      facing += B.cross(C).dot(aim);
    }
    if (facing < 0) {
      for (var k = 0; k < indices.length; k += 3) {
        var swap = indices[k + 1];
        indices[k + 1] = indices[k + 2];
        indices[k + 2] = swap;
      }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    this.append(g, texel);
  };

  Sheets.prototype.append = function (g, texel) {
    var from = this.position.length / 3, p = g.attributes.position, n = g.attributes.normal;
    for (var i = 0; i < p.count; i++) {
      this.position.push(p.getX(i), p.getY(i), p.getZ(i));
      this.normal.push(n.getX(i), n.getY(i), n.getZ(i));
      this.uv.push(texel || 0, 0.5);
    }
    var index = g.index;
    for (var j = 0, count = index ? index.count : p.count; j < count; j++) {
      this.index.push(from + (index ? index.getX(j) : j));
    }
    g.dispose();
  };

  Sheets.prototype.geometry = function () {
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.index);
    return g;
  };

  /* Sheets that meet at a gentle angle near the ends share their normals, so
     the light runs round each corner. */
  Sheets.prototype.weld = function () {
    var near = new Map(), p = this.position, n = this.normal, welded = n.slice();
    function key(i, j, k) { return i + ',' + j + ',' + k; }
    function cell(i) { return [0, 1, 2].map(function (a) { return Math.floor(p[i * 3 + a] / WELD); }); }
    var ends = [];
    for (var v = 0; v < p.length / 3; v++) {
      if (p[v * 3 + 2] > NOSE + END && p[v * 3 + 2] < TAIL - END) continue;
      ends.push(v);
      var at = key.apply(null, cell(v));
      if (!near.has(at)) near.set(at, []);
      near.get(at).push(v);
    }
    ends.forEach(function (v) {
      var c = cell(v), sum = [0, 0, 0];
      for (var i = -1; i <= 1; i++) for (var j = -1; j <= 1; j++) for (var k = -1; k <= 1; k++) {
        (near.get(key(c[0] + i, c[1] + j, c[2] + k)) || []).forEach(function (o) {
          var apart = Math.hypot(p[o * 3] - p[v * 3], p[o * 3 + 1] - p[v * 3 + 1], p[o * 3 + 2] - p[v * 3 + 2]);
          var alike = n[o * 3] * n[v * 3] + n[o * 3 + 1] * n[v * 3 + 1] + n[o * 3 + 2] * n[v * 3 + 2];
          if (apart < WELD && alike > 0.5) for (var a = 0; a < 3; a++) sum[a] += n[o * 3 + a];
        });
      }
      var length = Math.hypot(sum[0], sum[1], sum[2]) || 1;
      for (var a = 0; a < 3; a++) welded[v * 3 + a] = sum[a] / length;
    });
    this.normal = welded;
  };

  function range(from, to, n) {
    var list = [];
    for (var i = 0; i <= n; i++) list.push(from + (to - from) * i / n);
    return list;
  }

  /* a round bar through the points: seals, seams, handles of light */
  function bar(sheets, points, radius, texel) {
    var curve = new THREE.CatmullRomCurve3(points.map(function (p) {
      return new THREE.Vector3(p[0], p[1], p[2]);
    }), false, 'centripetal');
    sheets.append(new THREE.TubeGeometry(curve, points.length * 2, radius, 5, false), texel);
  }

  /* ---- the sides ---- */

  /* close together over the arches, so their rims are round */
  function stations() {
    var list = range(NOSE, TAIL, 90);
    AXLES.forEach(function (axle) {
      range(-1, 1, 24).forEach(function (t) { list.push(axle + ARCH * Math.sin(t * Math.PI / 2)); });
    });
    /* no two nearly on top of each other: their slivers would ripple the light */
    return list.sort(function (a, b) { return a - b; }).filter(function (z, i, all) {
      return !i || i === all.length - 1 || (z - all[i - 1] > 0.012 && all[all.length - 1] - z > 0.012);
    });
  }

  function sides(paint, trim) {
    var zs = stations();
    [-1, 1].forEach(function (side) {
      var body = [], crease = [];
      zs.forEach(function (z) {
        var foot = lower(z), s = shoulder(z), column = [];
        range(0, 1, 14).forEach(function (t) {
          var y = foot + (s - foot) * t;
          column.push(rounded([side * flankX(z, y), y, z]));
        });
        body.push(column);
        crease.push(range(0, 1, 4).map(function (t) {
          var y = s + (edge(z) - s) * t;
          return rounded([side * flankX(z, y), y, z]);
        }));
      });
      /* two sheets, so the shoulder keeps its sharp line of light */
      paint.add(body, [side, 0, 0]);
      paint.add(crease, [side, 0.6, 0]);
      /* the return under the sill and round each arch, and the dark well:
         black, as the cabin's lining shows on the back of anything painted */
      trim.add(zs.map(function (z) {
        var y = lower(z), x = flankX(z, y);
        return [rounded([side * x, y, z]), rounded([side * (x - 0.07), y + 0.004, z])];
      }), [0, -1, 0], TEXEL.black);
      AXLES.forEach(function (axle) {
        var angles = range(-1.45, 1.45, 16);
        function at(r, x) {
          return angles.map(function (a) {
            return [side * x, AXLE_Y + r * Math.cos(a), axle + r * Math.sin(a)];
          });
        }
        trim.add([at(ARCH, width(axle) - 0.07), at(ARCH, 0.56)], [0, -1, 0], TEXEL.black);
        trim.add([at(ARCH, 0.56), at(0.02, 0.56)], [side, 0, 0], TEXEL.black);
        /* the moulding over the tyre */
        bar(trim, range(-1.36, 1.36, 14).map(function (a) {
          var z = axle + ARCH * Math.sin(a), y = AXLE_Y + ARCH * Math.cos(a);
          return [side * flankX(z, y), y, z];
        }), 0.014, TEXEL.black);
      });
      /* a dark sill between the arches */
      trim.add(range(AXLES[0] + ARCH, AXLES[1] - ARCH, 8).map(function (z) {
        return [[side * (flankX(z, -0.50) + 0.004), -0.485, z],
          [side * (flankX(z, -0.55) + 0.006), -0.555, z],
          [side * (width(z) - 0.12), -0.58, z]];
      }), [side, -0.3, 0], TEXEL.black);
    });
  }

  /* ---- bonnet, boot lid and the faces at the ends ---- */

  /* fine enough for the walls of the pockets */
  var ACROSS = range(-1, 1, 110);

  /* the top at station z, s across from edge to edge */
  function top(s, z) {
    var crown = z < 0 ? 0.055 : 0.028, ridge = z < 0 ? 0.012 : 0.006;
    var a = Math.abs(s);
    return [s * edgeX(z), edge(z) + crown * (1 - s * s) +
      ridge * Math.max(0, 1 - Math.abs(a - 0.68) / 0.09), z];
  }

  /* the windscreen's foot and the rear window's, across the car */
  function screenFoot(x) { var s = x / 0.73; return SCREEN_FOOT - BOW * (1 - s * s); }
  function deckFoot(x) { var s = x / 0.73; return DECK_FOOT + 0.10 * (1 - s * s); }

  function lids(paint) {
    paint.add(range(0, 1, 26).map(function (t) {
      return ACROSS.map(function (s) {
        var z = NOSE + (screenFoot(s * 0.75) - NOSE) * t;
        return rounded(top(s, z));
      });
    }), [0, 1, 0]);
    paint.add(range(0, 1, 16).map(function (t) {
      return ACROSS.map(function (s) {
        var from = deckFoot(s * 0.74);
        return rounded(top(s, from + (TAIL - from) * t));
      });
    }), [0, 1, 0]);
  }

  /* the face closing one end: rows from under the bumper up to the lid */
  function face(paint, z, dir) {
    var foot = lower(z), rows = range(0, 1, 56).map(function (t) {
      return ACROSS.map(function (s) {
        var high = top(s, z)[1], y = foot + (high - foot) * t;
        var x = s * (y > edge(z) ? edgeX(z) : flankX(z, y));
        return rounded([x, y, z]);
      });
    });
    paint.add(rows, [0, 0, dir]);
  }

  /* ---- the greenhouse ---- */

  /* the roof edge seen from the side: post, roof, rear post */
  var roof = line([[SCREEN_FOOT, BELT + 0.004], [-0.55, 0.39], [-0.30, 0.537],
    [-0.12, 0.605], [0.25, 0.638], [0.70, 0.625], [1.00, 0.555], [1.30, 0.40],
    [DECK_FOOT, BELT + 0.07]]);
  function roofX(z) {
    return edgeX(z) - (edgeX(z) - 0.545) * Math.min(1, (roof(z) - BELT) / 0.38);
  }

  /* a point of the side of the greenhouse, v of the way from belt to roof */
  function pane(side, z, v) {
    var high = roof(z), belt = z > 1.38 ? edge(z) : BELT;
    var x = edgeX(z) + (roofX(z) - edgeX(z)) * v + 0.022 * Math.sin(Math.PI * v);
    return [side * x, belt + (high - belt) * v, z];
  }

  /* the windows' ends, by v: the front one leans with the windscreen, the
     rear one stops at a wide rear post */
  function frontEdge(v) {
    var z = SCREEN_FOOT + 0.085;
    for (var i = 0; i < 8; i++) z = SCREEN_FOOT + 0.085 + RAKE * (roof(z) - BELT) * v * 0.9;
    return z;
  }
  function rearEdge(v) { return 1.24 - 0.22 * v * v; }

  function strip(sheets, side, from, to, v0, v1, texel) {
    sheets.add(range(0, 1, 14).map(function (t) {
      return range(0, 1, 6).map(function (u) {
        var v = v0 + (v1 - v0) * u;
        return pane(side, from(v) + (to(v) - from(v)) * t, v);
      });
    }), [side, 0.2, 0], texel);
  }

  function fixed(z) { return function () { return z; }; }

  /* the rubber round a window */
  function seal(trim, side, from, to) {
    function at(z, v) { var p = pane(side, z, v); p[0] += side * 0.003; return p; }
    var ring = [];
    range(0, WINDOW_TOP, 5).forEach(function (v) { ring.push(at(from(v), v)); });
    range(0, 1, 10).forEach(function (t) {
      if (t > 0) ring.push(at(from(WINDOW_TOP) + (to(WINDOW_TOP) - from(WINDOW_TOP)) * t, WINDOW_TOP));
    });
    range(WINDOW_TOP, 0, 5).forEach(function (v, i) { if (i) ring.push(at(to(v), v)); });
    range(1, 0, 10).forEach(function (t, i) { if (i) ring.push(at(from(0) + (to(0) - from(0)) * t, 0)); });
    bar(trim, ring, 0.011, TEXEL.black);
  }

  function greenhouse(paint, trim) {
    [-1, 1].forEach(function (side) {
      var front = [frontEdge, fixed(B_PILLAR - 0.045)], rear = [fixed(B_PILLAR + 0.045), rearEdge];
      strip(trim, side, front[0], front[1], 0, WINDOW_TOP, TEXEL.glass);
      strip(trim, side, rear[0], rear[1], 0, WINDOW_TOP, TEXEL.glass);
      seal(trim, side, front[0], front[1]);
      seal(trim, side, rear[0], rear[1]);
      /* mirror triangle and B-pillar black, the rest painted */
      strip(trim, side, fixed(SCREEN_FOOT), frontEdge, 0, WINDOW_TOP, TEXEL.black);
      strip(trim, side, front[1], rear[0], 0, WINDOW_TOP, TEXEL.black);
      strip(paint, side, rearEdge, fixed(DECK_FOOT), 0, WINDOW_TOP);
      strip(paint, side, fixed(SCREEN_FOOT), fixed(DECK_FOOT), WINDOW_TOP, 1);
    });

    var SPAN = range(-1, 1, 24);
    function crown(z) { return 0.022 * Math.min(1, (roof(z) - BELT) / 0.12); }
    /* windscreen and rear window: bowed sheets between the posts */
    function screen(from, to, ahead, dir) {
      trim.add(range(from, to, 12).map(function (z) {
        var end = pane(1, z, 1);
        return SPAN.map(function (s) {
          return [s * end[0], end[1] + crown(z) * (1 - s * s), z + ahead * (1 - s * s)];
        });
      }), [0, 1, dir], TEXEL.glass);
    }
    screen(SCREEN_FOOT, -0.17, -BOW, -1);
    screen(0.86, DECK_FOOT, 0.10, 1);
    paint.add(range(0, 1, 14).map(function (t) {
      return SPAN.map(function (s) {
        var ahead = -BOW * (1 - s * s), behind = 0.10 * (1 - s * s);
        var z = -0.17 + ahead + (0.86 + behind - (-0.17 + ahead)) * t;
        var at = -0.17 + (0.86 + 0.17) * t, end = pane(1, at, 1);
        return [s * end[0], end[1] + (0.022 + 0.012 * Math.sin(Math.PI * t)) * (1 - s * s), z];
      });
    }), [0, 1, 0]);

    /* the black cowl over the windscreen's foot, and the seals of both ends */
    trim.add(SPAN.map(function (s) {
      var x = s * 0.72, z = screenFoot(s * 0.73);
      var y = top(x / edgeX(z), z)[1];
      return [[x, y + 0.004, z - 0.075], [x, y + 0.022, z], [x, y + 0.004, z + 0.07]];
    }), [0, 1, 0], TEXEL.black);
    [[-0.17, -BOW], [0.86, 0.10], [DECK_FOOT, 0.10]].forEach(function (at) {
      var end = pane(1, at[0], 1);
      bar(trim, SPAN.map(function (s) {
        return [s * end[0], end[1] + 0.022 * (1 - s * s) + 0.002, at[0] + at[1] * (1 - s * s)];
      }), 0.009, TEXEL.black);
    });
  }

  /* the round windscreen posts; the cabin's trim wraps them from inside */
  function posts(paint) {
    [-1, 1].forEach(function (side) {
      bar(paint, post.ends.map(function (p) { return [side * p[0], p[1], p[2]]; }), post.radius);
    });
  }

  /* ---- shut lines, handles' shadows, mirrors, mouldings ---- */

  function fittings(paint, trim) {
    [-1, 1].forEach(function (side) {
      function on(z, y) { return [side * (flankX(z, y) + 0.001), y, z]; }
      function gap(points) { bar(trim, points, 0.005, TEXEL.black); }
      /* front door: the planes sedan-parts.js cuts it on */
      gap([on(-0.83, -0.47), on(-0.83, -0.2), on(-0.83, 0.05), on(-0.81, 0.23)]);
      gap([on(B_PILLAR, -0.47), on(B_PILLAR, -0.2), on(B_PILLAR, 0.05), on(B_PILLAR, 0.23)]);
      gap(range(-0.83, 0.94, 12).map(function (z) { return on(z, -0.47); }));
      /* rear door, round the arch */
      gap([on(0.94, -0.47), on(0.90, -0.30), on(0.97, -0.08), on(1.10, 0.08), on(1.13, 0.23)]);
      /* a chrome line under the windows */
      bar(trim, range(SCREEN_FOOT + 0.06, 1.30, 20).map(function (z) {
        return [side * (edgeX(z) + 0.006), BELT - 0.006, z];
      }), 0.008, TEXEL.chrome);
      /* the rear door's handle; the front one is the door's own fitting */
      bar(trim, [on(0.72, 0.085), on(0.80, 0.085), on(0.88, 0.085)].map(function (p) {
        return [p[0] + side * 0.012, p[1], p[2]];
      }), 0.017, TEXEL.chrome);

      /* bonnet and boot lid */
      bar(trim, range(-2.02, -1.09, 10).map(function (z) {
        var p = rounded(top(side * 0.63 / edgeX(z), z));
        return [p[0], p[1] + 0.002, p[2]];
      }), 0.005, TEXEL.black);
      bar(trim, range(1.62, 2.12, 8).map(function (z) {
        var p = rounded(top(side * 0.49 / edgeX(z), z));
        return [p[0], p[1] + 0.002, p[2]];
      }), 0.005, TEXEL.black);

      /* a mirror on a short stalk */
      var shell = new THREE.SphereGeometry(1, 14, 10);
      shell.scale(0.075, 0.062, 0.10);
      shell.translate(side * 0.86, 0.29, -0.62);
      paint.append(shell);
      bar(trim, [[side * 0.74, 0.245, -0.64], [side * 0.82, 0.27, -0.62]], 0.022, TEXEL.black);
      trim.add([[[side * 0.805, 0.328, -0.519], [side * 0.915, 0.328, -0.519]],
        [[side * 0.805, 0.255, -0.519], [side * 0.915, 0.255, -0.519]]], [0, 0, 1], TEXEL.chrome);
    });
  }

  /* the tail's own trim: diffuser, the bar over the plate and the shut line */
  function tail(trim) {
    function at(x, y, proud) { var p = rounded([x, y, TAIL]); p[2] += proud; return p; }
    /* fine enough to follow the exhaust's recess */
    trim.add(range(-0.52, -0.40, 8).map(function (y) {
      return range(-0.66, 0.66, 66).map(function (u) { return at(u, y, 0.006); });
    }), [0, 0, 1], TEXEL.black);
    bar(trim, range(-0.34, 0.34, 10).map(function (x) { return at(x, -0.12, 0.012); }), 0.012, TEXEL.chrome);
    /* the shut line under the boot lid */
    bar(trim, range(-0.49, 0.49, 12).map(function (x) { return at(x, 0.012, 0.002); }), 0.005, TEXEL.black);
  }

  /* A lamp cluster runs round its corner: u is metres along it, out over
     the tail from the middle, then on forward along the flank. */
  var WRAP = 0.24;                   /* m of it on the flank */
  function cluster(side, u, y, proud) {
    var corner = flankX(TAIL, y), p;
    if (u <= corner) {
      p = rounded([side * u, y, TAIL]);
      p[2] += proud;
    } else {
      var z = TAIL - (u - corner);
      p = rounded([side * flankX(z, y), y, z]);
      p[0] += side * proud;
    }
    return p;
  }

  /* the part of a cluster from u0 to u1 between two heights, each a function
     of how far out it is */
  function lens(sheets, side, u0, u1, low, high, proud, texel) {
    sheets.add(range(0, 1, 5).map(function (t) {
      return range(u0, u1, 22).map(function (u) {
        var out = clamp01((u - 0.41) / 0.5);
        return cluster(side, u, low(out) + (high(out) - low(out)) * t, proud);
      });
    }), [side * 0.6, 0, 1], texel);
  }

  function lamps(red, trim, reverse, indicators, reflectors) {
    function under(out) { return 0.035 + 0.035 * out; }
    function split(out) { return 0.076 + 0.026 * out; }
    function over(out) { return 0.136 + 0.012 * out; }
    [-1, 1].forEach(function (side) {
      var end = flankX(TAIL, 0.1) + WRAP;
      lens(trim, side, 0.40, end + 0.012, function (o) { return under(o) - 0.012; },
        function (o) { return over(o) + 0.012; }, 0.006, TEXEL.black);
      lens(red, side, 0.414, end, function (o) { return split(o) + 0.004; }, over, 0.012);
      lens(reverse, side, 0.414, 0.55, under, function (o) { return split(o) - 0.004; }, 0.012);
      lens(indicators[side], side, 0.556, end, under, function (o) { return split(o) - 0.004; }, 0.012);
      /* low in the bumper */
      lens(reflectors, side, 0.46, 0.66, function () { return -0.375; },
        function () { return -0.345; }, 0.008);
    });
  }

  /* number-plate surround, the rear glass's sides and the valance's fins */
  function rearTrim(trim) {
    function at(x, y, proud) { var p = rounded([x, y, TAIL]); p[2] += proud; return p; }
    [-1, 1].forEach(function (side) {
      bar(trim, range(0.86, DECK_FOOT, 8).map(function (z) {
        var end = pane(1, z, 1);
        return [side * end[0], end[1] + 0.002, z];
      }), 0.009, TEXEL.black);
    });
    [-0.28, -0.14, 0, 0.14].forEach(function (x) {
      bar(trim, range(-0.52, -0.42, 3).map(function (y) { return at(x, y, 0.02); }), 0.01, TEXEL.black);
    });
    bar(trim, range(-0.62, 0.62, 62).map(function (x) { return at(x, -0.40, 0.008); }), 0.007, TEXEL.chrome);
  }

  var built = null;
  function build() {
    if (!built) {
      var paint = new Sheets(), trim = new Sheets(), red = new Sheets(), reverse = new Sheets();
      var indicators = { '-1': new Sheets(), 1: new Sheets() }, reflectors = new Sheets();
      sides(paint, trim);
      lids(paint);
      face(paint, NOSE, -1);
      face(paint, TAIL, 1);
      posts(paint);
      greenhouse(paint, trim);
      fittings(paint, trim);
      tail(trim);
      rearTrim(trim);
      lamps(red, trim, reverse, indicators, reflectors);
      paint.weld();
      built = { paint: paint.geometry(), glass: trim.geometry(), lamps: red.geometry(),
        reverse: reverse.geometry(), indicatorLeft: indicators['-1'].geometry(),
        indicatorRight: indicators[1].geometry(), reflectors: reflectors.geometry() };
    }
    /* a copy each: dents and the lamp signals write into them */
    var copies = {};
    Object.keys(built).forEach(function (name) { copies[name] = built[name].clone(); });
    return copies;
  }

  var postFoot = pane(1, SCREEN_FOOT + 0.02, 1), postHead = pane(1, -0.17, 1);
  var post = { ends: [postFoot, postHead], radius: 0.032 };

  /* the middle of the floor of a plate's pocket */
  var plates = {
    front: { y: FRONT.plate.y, z: NOSE + FRONT.plate.floor },
    rear: { y: REAR.plate.y, z: TAIL - REAR.plate.floor }
  };

  return { build: build, belt: BELT, post: post, texel: TEXEL, front: FRONT, plates: plates,
    glassLine: { belt: BELT, pillar: B_PILLAR, screen: postFoot[2],
      rake: (postHead[2] - postFoot[2]) / (postHead[1] - postFoot[1]) } };
})();
