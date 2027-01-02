/* Real Car — the homes and farm buildings close up.
 *
 * RC.models.residentialDetail = {
 *   barn(), silo()                    the whole building, three levels of detail
 *   drains(level, corners, top, band) downpipes, and their splash stones, for a house being built
 * }
 *
 * Covered: buildings.house (every variant and height) and buildings.home
 * (cottage, bungalow, farmhouse, ranch) get drains(); nature.barn
 * and nature.silo are built here.
 *
 * Every part is an ordinary mesh of its building, so building-damage.js takes
 * it down with the piece of wall it sits on. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.residentialDetail = (function () {
  'use strict';

  var kit;                          /* RC.models.buildings.kit */
  var textures = {};

  /* Painted once, shared by every building. Pale, so a material colour
     gives the paint; one tile is `metres` across. */
  function texture(name, metres, draw) {
    if (name in textures) return textures[name];
    var cv = kit.makeCanvas(256, 256, function (g) {
      var seed = 7;
      draw(g, function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; });
    });
    if (!cv) return (textures[name] = null);
    var t = kit.texFrom(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / metres, 1 / metres);
    return (textures[name] = t);
  }
  function speckle(g, rnd, n, w, h) {
    for (var i = 0; i < n; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.09)' : 'rgba(255,255,255,0.22)';
      g.fillRect(rnd() * 256, rnd() * 256, w * (0.5 + rnd()), h * (0.5 + rnd()));
    }
  }
  function boards(g, rnd) {               /* upright boards, 25 cm */
    g.fillStyle = '#ececec';
    g.fillRect(0, 0, 256, 256);
    for (var x = 0; x < 256; x += 32) {
      g.fillStyle = 'rgba(0,0,0,' + (rnd() * 0.16).toFixed(2) + ')';
      g.fillRect(x, 0, 32, 256);
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(x, 0, 2, 256);
    }
    speckle(g, rnd, 900, 1.5, 14);
  }
  function clapboards(g, rnd) {           /* lapped boards, 20 cm */
    g.fillStyle = '#eeeeee';
    g.fillRect(0, 0, 256, 256);
    for (var y = 0; y < 256; y += 32) {
      var shade = g.createLinearGradient(0, y, 0, y + 32);
      shade.addColorStop(0, 'rgba(0,0,0,0.42)');
      shade.addColorStop(0.16, 'rgba(0,0,0,0.04)');
      shade.addColorStop(1, 'rgba(255,255,255,0.18)');
      g.fillStyle = shade;
      g.fillRect(0, y, 256, 32);
    }
    speckle(g, rnd, 700, 12, 1);
  }
  function shingles(g, rnd) {
    g.fillStyle = '#d8d8d8';
    g.fillRect(0, 0, 256, 256);
    for (var y = 0; y < 256; y += 32) {
      for (var x = (y / 32) % 2 * 16 - 32; x < 256; x += 32) {
        g.fillStyle = 'rgba(0,0,0,' + (rnd() * 0.3).toFixed(2) + ')';
        g.fillRect(x, y, 31, 30);
      }
      g.fillStyle = 'rgba(0,0,0,0.5)';
      g.fillRect(0, y + 30, 256, 2);
    }
    speckle(g, rnd, 1200, 3, 3);
  }
  function stonework(g, rnd) {
    g.fillStyle = '#8c8c8c';
    g.fillRect(0, 0, 256, 256);
    for (var y = 0; y < 256; y += 51) {
      for (var x = -rnd() * 60; x < 256;) {
        var w = 45 + rnd() * 55, v = 190 + Math.floor(rnd() * 60);
        g.fillStyle = 'rgb(' + v + ',' + v + ',' + (v - 8) + ')';
        g.fillRect(x + 3, y + 3, w - 5, 46);
        x += w;
      }
    }
    speckle(g, rnd, 900, 3, 3);
  }
  function staves(g, rnd) {               /* poured concrete rings */
    g.fillStyle = '#e4e4e4';
    g.fillRect(0, 0, 256, 256);
    for (var x = 0; x < 256; x += 64) {
      g.fillStyle = 'rgba(0,0,0,0.22)';
      g.fillRect(x, 0, 2, 256);
    }
    for (var i = 0; i < 40; i++) {        /* rain runs */
      g.fillStyle = 'rgba(70,55,35,' + (0.04 + rnd() * 0.1).toFixed(2) + ')';
      g.fillRect(rnd() * 256, rnd() * 180, 2 + rnd() * 6, 40 + rnd() * 120);
    }
    speckle(g, rnd, 1500, 2, 2);
  }
  function indoors(g) {                   /* a curtained window, seen from outside */
    g.fillStyle = '#1c2228';
    g.fillRect(0, 0, 256, 256);
    [0, 188].forEach(function (x) {
      g.fillStyle = '#cfc6b0';
      g.fillRect(x, 0, 68, 256);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      for (var i = 8; i < 68; i += 17) g.fillRect(x + i, 0, 6, 256);
    });
  }

  function paint(css, rough, map) {
    var m = kit.mat(css, rough);
    if (map) m.map = map;
    return m;
  }

  /* Tools for one level of one building. */
  function tools(g, band) {
    var t = { near: band === 'full', far: band === 'far' };
    t.put = function (w, h, d, material, x, y, z) {
      var b = kit.box(w, h, d, material, x, y, z);
      g.add(b);
      return b;
    };
    t.mesh = function (geo, material) {
      var m = kit.prep(new THREE.Mesh(geo, material));
      g.add(m);
      return m;
    };
    /* flat polygons, counter-clockwise from the front; the map in metres,
       running level along u and up along v */
    t.sheet = function (corners, material, flip) {
      var a = new THREE.Vector3().fromArray(corners[0]);
      var n = new THREE.Vector3().fromArray(corners[1]).sub(a)
        .cross(new THREE.Vector3().fromArray(corners[2]).sub(a)).normalize();
      var u = new THREE.Vector3(0, 1, 0).cross(n);
      if (u.lengthSq() < 1e-6) u.set(1, 0, 0);
      u.normalize();
      var v = n.clone().cross(u), pos = [], uv = [], nor = [];
      for (var i = 1; i + 1 < corners.length; i++) {
        [corners[0], corners[i], corners[i + 1]].forEach(function (c) {
          var p = new THREE.Vector3().fromArray(c);
          pos.push(p.x, p.y, p.z);
          nor.push(n.x, n.y, n.z);
          p.sub(a);
          if (flip) uv.push(p.dot(v), p.dot(u));
          else uv.push(p.dot(u), p.dot(v));
        });
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      return t.mesh(geo, material);
    };
    /* A wall face: nx, nz outward, `off` from the middle; u runs along it. */
    t.face = function (nx, nz, off) {
      function at(u, y, out) { return [nx * (off + out) + nz * u, y, nz * (off + out) - nx * u]; }
      return {
        at: at,
        part: function (w, h, d, material, u, y, out) {
          var p = at(u, y, out);
          var m = t.put(w, h, d, material, p[0], p[1] - h / 2, p[2]);
          m.rotation.y = Math.atan2(nx, nz);
          return m;
        },
        /* a wall from u0 to u1 with openings [u0, u1, y0, y1] left in it;
           out < 0 with `back`: its inner face */
        pierced: function (u0, u1, y0, y1, holes, material, out, back) {
          var cuts = [y0, y1];
          holes.forEach(function (h) {
            [h[2], h[3]].forEach(function (y) { if (y > y0 && y < y1 && cuts.indexOf(y) < 0) cuts.push(y); });
          });
          cuts.sort(function (a, b) { return a - b; });
          var me = this;
          function face(a, b, lo, hi) {
            if (b - a < 0.001) return;
            if (!back) me.wall(a, b, lo, hi, material, out);
            else t.sheet([at(b, lo, out), at(a, lo, out), at(a, hi, out), at(b, hi, out)], material);
          }
          for (var i = 0; i + 1 < cuts.length; i++) {
            var lo = cuts[i], hi = cuts[i + 1], from = u0;
            holes.filter(function (h) { return h[2] <= lo && h[3] >= hi; })
              .sort(function (a, b) { return a[0] - b[0]; })
              .forEach(function (h) { face(from, h[0], lo, hi); from = h[1]; });
            face(from, u1, lo, hi);
          }
        },
        /* upright rectangle, and triangle under a gable */
        wall: function (u0, u1, y0, y1, material, out) {
          return t.sheet([at(u0, y0, out || 0), at(u1, y0, out || 0), at(u1, y1, out || 0), at(u0, y1, out || 0)], material);
        },
        gable: function (half, y0, y1, material) {
          return t.sheet([at(-half, y0, 0), at(half, y0, 0), at(0, y1, 0)], material);
        },
        /* A window that reads as set into the wall: a room behind the glass,
           a deep frame, a sill that sheds the rain and a lintel. The glass
           itself is collected in `glass` (buildings.glaze). */
        window: function (u, y, w, h, trim, room, glass) {
          if (room) fit(this.wall(u - w / 2, u + w / 2, y, y + h, room, 0.012));
          [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]].forEach(function (c) {
            var p = at(u + (c[0] - 0.5) * w, y + c[1] * h, 0.1);
            glass.at.push(p[0], p[1], p[2]);
            glass.uv.push(0.25 + 0.5 * c[0], 0.25 + 0.5625 * c[1]);
          });
          var me = this;
          [-1, 1].forEach(function (s) { me.part(0.1, h, 0.17, trim, u + s * (w / 2 + 0.05), y + h / 2, 0.085); });
          me.part(w + 0.34, 0.14, 0.2, trim, u, y + h + 0.07, 0.09);
          me.part(w + 0.3, 0.07, 0.26, trim, u, y - 0.035, 0.12);
          if (t.far) return;
          me.part(0.045, h, 0.04, trim, u, y + h / 2, 0.11);
          me.part(w, 0.045, 0.04, trim, u, y + h * 0.55, 0.11);
        }
      };
    };
    return t;
  }

  /* the window's room takes the whole picture, whatever its size */
  function roomMat() {
    var t = texture('room', 1, indoors);
    if (t) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return paint('#ffffff', 0.9, t);
  }
  function fit(mesh) {
    var uv = mesh.geometry.attributes.uv;
    [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1].forEach(function (v, i) { uv.array[i] = v; });
  }

  /* ---- the barn: 20 x 12, the doors on -z ---- */

  /* Every gap in the barn's walls as [x0, x1, y0, y1, z0, z1], for what is
     seen out of it (world/indoor-visibility.js): the holes of the four walls,
     the hay loft doors and the gap under the eaves. */
  function barnOpenings(walls, hatch) {
    var gaps = [];
    walls.forEach(function (w, n) {
      var at = n % 2 ? 1 : -1;                   /* front, back, +x, -x */
      w[2].forEach(function (h) {
        var door = h[2] === 0;
        if (n < 2) gaps.push({ box: [h[0], h[1], h[2], h[3], at * 6, at * 6], door: door ? at : 0 });
        else gaps.push({ box: [-at * 10, -at * 10, h[2], h[3], h[0], h[1]], door: 0 });
      });
    });
    [-1, 1].forEach(function (s) {
      gaps.push({ box: [hatch[0], hatch[1], hatch[2], hatch[3], s * 6, s * 6], door: 0 });
      gaps.push({ box: [s * 10, s * 10, 5.35, 5.9, -6.55, 6.55], door: 0 });
    });
    return gaps;
  }

  function barnLevel(band) {
    var g = new THREE.Group();
    var t = tools(g, band);
    var red = paint('#9a4430', 0.86, texture('boards', 2, boards));
    var roof = paint('#8b8f90', 0.55, texture('boards', 2, boards));
    var batten = paint('#873b2a', 0.86);
    var tin = paint('#777c7e', 0.55);
    var white = paint('#e9e4d6', 0.75), dark = paint('#3b2a24', 0.9), iron = paint('#43464a', 0.5);
    var stone = paint('#b0a595', 0.95, texture('stone', 0.9, stonework));
    var timber = paint('#5d4432', 0.9), room = roomMat();
    var glass = g.userData.glass = { at: [], uv: [] };
    var front = t.face(0, -1, 6), back = t.face(0, 1, 6), sides = [t.face(1, 0, 10), t.face(-1, 0, 10)];
    /* Close enough to look in, the windows and doorways are openings with
       the inside of the walls behind them; far off the walls are whole. */
    var open = !t.far, DEEP = 0.18;
    var planks = kit.matte('#a98660');
    planks.map = texture('boards', 2, boards) || null;
    planks.emissive = new THREE.Color('#a98660').multiplyScalar(0.1);
    var sideHoles = [-3.6, -1.2, 1.2, 3.6].map(function (u) { return [u - 0.45, u + 0.45, 2, 3]; });
    var endHoles = [-6.5, 6.5].map(function (u) { return [u - 0.6, u + 0.6, 1.9, 3]; });
    var doorway = [-2.05, 2.05, 0, 4], hatch = [-0.72, 0.72, 5.5, 6.8];
    var walls = [[front, 10, endHoles.concat([doorway])], [back, 10, endHoles.concat([doorway])],
      [sides[0], 6, sideHoles], [sides[1], 6, sideHoles]];

    walls.forEach(function (w, n) {
      var f = w[0], half = w[1], holes = open ? w[2] : [];
      f.pierced(-half, half, 0, 5.5, holes, red, 0);
      (n < 2 && open ? [-1, 1] : [0]).forEach(function (s) {
        var long = s ? half + 0.08 - 2.05 : 2 * half + 0.16;
        f.part(long, 0.5, 0.16, stone, s * (2.05 + long / 2), 0.25, 0);
      });
      if (!open) return;
      f.pierced(DEEP - half, half - DEEP, 0, 5.5, holes, planks, -DEEP, true);
      holes.forEach(function (h) {          /* the thickness of the wall */
        var u = (h[0] + h[1]) / 2, wide = h[1] - h[0], high = h[3] - h[2], mid = (h[2] + h[3]) / 2;
        [h[0] - 0.015, h[1] + 0.015].forEach(function (side) { f.part(0.03, high, DEEP, timber, side, mid, -DEEP / 2); });
        f.part(wide, 0.03, DEEP, timber, u, h[3] + 0.015, -DEEP / 2);
        if (h[2] > 0) f.part(wide, 0.03, DEEP, timber, u, h[2] - 0.015, -DEEP / 2);
      });
    });
    /* the gambrel: steep sides, a flatter top */
    var bend = 7, knee = 8.15, ridge = 9.6, eaveY = 5.35;
    [front, back].forEach(function (f) {
      if (!open) {
        t.sheet([f.at(-10, 5.5, 0), f.at(10, 5.5, 0), f.at(bend, knee - 0.1, 0), f.at(0, ridge - 0.1, 0),
          f.at(-bend, knee - 0.1, 0)], red);
        return;
      }
      /* either side of the hay loft door, and over it; outside and in */
      [[0, red], [-DEEP, planks]].forEach(function (face) {
        var out = face[0], top = hatch[3];
        var edge = 10 - (10 - bend) * (top - 5.5) / (knee - 0.1 - 5.5);
        [[[-10, 5.5], [hatch[0], 5.5], [hatch[0], top], [-edge, top]],
          [[hatch[1], 5.5], [10, 5.5], [edge, top], [hatch[1], top]],
          [[-edge, top], [edge, top], [bend, knee - 0.1], [0, ridge - 0.1], [-bend, knee - 0.1]]].forEach(function (shape) {
          var corners = shape.map(function (p) { return f.at(p[0], p[1], out); });
          if (out) corners.reverse();
          t.sheet(corners, face[1]);
        });
      });
    });

    /* roof: tin, boards under it and round its edges */
    [-1, 1].forEach(function (s) {
      [[[10.6, eaveY], [bend, knee]], [[bend, knee], [0, ridge]]].forEach(function (run) {
        var lo = run[0], hi = run[1];
        var a = [s * lo[0], lo[1], s * 6.55], b = [s * lo[0], lo[1], -s * 6.55];
        var c = [s * hi[0], hi[1], -s * 6.55], d = [s * hi[0], hi[1], s * 6.55];
        t.sheet([a, b, c, d], roof, true);
        t.sheet([a, d, c, b].map(function (p) { return [p[0], p[1] - 0.09, p[2]]; }), open ? planks : dark);
        var long = Math.hypot(lo[0] - hi[0], hi[1] - lo[1]), mx = s * (lo[0] + hi[0]) / 2;
        var my = (lo[1] + hi[1]) / 2, tilt = -s * Math.atan2(hi[1] - lo[1], lo[0] - hi[0]);
        [-6.55, 6.55].forEach(function (z) {
          t.put(long, 0.22, 0.08, white, mx, my - 0.17, z).rotation.z = tilt;
        });
        if (!t.near) return;
        for (var z = -6.2; z <= 6.21; z += 0.62) {                      /* standing seams */
          t.put(long, 0.05, 0.035, tin, mx, my - 0.01, z).rotation.z = tilt;
        }
      });
      t.put(0.08, 0.2, 13.1, white, s * 10.6, eaveY - 0.17, 0);
      if (!t.near) return;
      for (var z = -5.4; z <= 5.41; z += 0.9) t.put(0.55, 0.14, 0.1, timber, s * 10.27, 5.3, z);   /* rafter tails */
    });
    t.put(0.34, 0.12, 13.2, iron, 0, ridge - 0.02, 0);

    /* corner boards, and battens over the joints */
    [[front, 10], [back, 10], [sides[0], 6], [sides[1], 6]].forEach(function (f, n) {
      [-1, 1].forEach(function (s) { f[0].part(0.22, 5.0, 0.09, white, s * (f[1] - 0.09), 3, 0.03); });
      if (!t.near) return;
      for (var u = -f[1] + 0.75; u < f[1] - 0.4; u += 0.5) {
        if (n < 2 && Math.abs(u) < 2.5) continue;
        var x = Math.abs(u), high = n > 1 ? 5.36 : -0.22 + (x > bend ?
          knee - (x - bend) / (10 - bend) * (knee - 5.5) : ridge - x / bend * (ridge - knee));
        /* a batten stops at a window and starts again over it */
        var pieces = [[0.5, high]];
        (n > 1 ? sideHoles : endHoles).forEach(function (h) {
          if (u > h[0] - 0.08 && u < h[1] + 0.08) pieces = [[0.5, h[2] - 0.04], [h[3] + 0.14, high]];
        });
        pieces.forEach(function (p) {
          f[0].part(0.06, p[1] - p[0], 0.035, batten, u, (p[0] + p[1]) / 2, 0.015);
        });
      }
    });

    /* at both ends: the pair of sliding doors on their rail, and over them
       the hay loft door and the hoist beam. Each leaf is a group of its own,
       closed, that can be moved: a door along its rail by userData.slide, a
       loft shutter about its outer edge (userData.hinge). */
    var leaves = [];
    function leaf(name, nz) {
      var group = new THREE.Group();
      group.name = name;
      var own = tools(group, band);
      leaves.push(group);
      return { group: group, face: own.face(0, nz, 6) };
    }
    [front, back].forEach(function (end, n) {
      var nz = n ? 1 : -1;
      end.part(8.4, 0.09, 0.12, iron, 0, 4.22, 0.14);
      [-1, 1].forEach(function (s) {
        var u = s * 1.07, door = leaf('barn-door', nz), face = door.face;
        door.group.userData.slide = s * nz * 2.1;        /* metres along x */
        door.group.userData.slideSide = nz;              /* which end wall */
        face.part(2.12, 4.0, 0.09, red, u, 2.06, 0.1);
        [0.18, 2.06, 3.95].forEach(function (y) { face.part(2.06, 0.17, 0.05, white, u, y, 0.17); });
        [-0.945, 0.945].forEach(function (k) { face.part(0.17, 3.94, 0.05, white, u + k, 2.06, 0.17); });
        [[0.18, 2.06], [2.06, 3.95]].forEach(function (y, i) {
          var rise = y[1] - y[0], brace = face.part(Math.hypot(1.8, rise), 0.14, 0.04, white, u, (y[0] + y[1]) / 2, 0.165);
          brace.rotation.order = 'YXZ';
          brace.rotation.z = (i ? -s : s) * Math.atan2(rise, 1.8);
        });
        if (t.far) return;
        face.part(0.08, 0.5, 0.05, iron, u - s * 0.75, 2.05, 0.22);
        [-0.6, 0.6].forEach(function (k) { face.part(0.1, 0.3, 0.06, iron, u + k, 4.14, 0.18); });
      });

      /* hay loft door and the hoist beam over it */
      [-1, 1].forEach(function (s) {
        var shutter = leaf('barn-hatch', nz);
        shutter.group.userData.hinge = { x: s * nz * 0.72, z: nz * 6.08 };
        shutter.face.part(0.72, 1.3, 0.05, red, s * 0.36, 6.15, 0.08);
      });
      [-0.76, 0.76].forEach(function (u) { end.part(0.12, 1.5, 0.1, white, u, 6.15, 0.08); });
      [5.44, 6.86].forEach(function (y) { end.part(1.64, 0.12, 0.12, white, 0, y, 0.09); });
      end.part(0.18, 0.2, 1.1, timber, 0, 8.2, 0.5);
      if (t.near) {
        end.part(0.025, 0.55, 0.025, iron, 0, 7.85, 0.95);
        end.part(0.14, 0.2, 0.06, iron, 0, 7.52, 0.95);
      }
    });

    /* windows: stalls along the sides, two beside each door. Far off they
       are pictures of a dim room, nearer one looks through them. */
    var picture = open ? null : room;
    sides.forEach(function (f) {
      [-3.6, -1.2, 1.2, 3.6].forEach(function (u) { f.window(u, 2.0, 0.9, 1.0, white, picture, glass); });
    });
    [-6.5, 6.5].forEach(function (u) {
      front.window(u, 1.9, 1.2, 1.1, white, picture, glass);
      back.window(u, 1.9, 1.2, 1.1, white, picture, glass);
    });
    /* cupola on the ridge, louvred, with a weathervane */
    t.put(1.5, 1.15, 1.5, white, 0, ridge - 0.25, 0);
    [[0, 1], [0, -1], [1, 0], [-1, 0]].forEach(function (d) {
      var f = t.face(d[0], d[1], 0.75);
      f.part(0.9, 0.62, 0.04, dark, 0, ridge + 0.45, 0.01);
      if (t.near) [-0.2, -0.05, 0.1, 0.25].forEach(function (y) { f.part(0.9, 0.05, 0.08, white, 0, ridge + 0.45 + y, 0.04); });
    });
    var cap = t.mesh(new THREE.ConeGeometry(1.32, 0.8, 4), iron);
    cap.position.y = ridge + 1.3;
    cap.rotation.y = Math.PI / 4;
    if (!t.far) {
      t.put(0.04, 0.8, 0.04, iron, 0, ridge + 1.65, 0);
      t.put(0.7, 0.05, 0.02, iron, 0, ridge + 2.2, 0);
      t.put(0.18, 0.18, 0.02, iron, 0.38, ridge + 2.14, 0);
    }

    function first(mesh) { mesh.renderOrder = -1; }
    kit.merge(g);
    leaves.forEach(function (group) {
      kit.merge(group);
      g.add(group);
    });
    if (open && RC.models.barnFittings) {
      var inside = RC.models.barnFittings.build(t.near);
      g.add(inside.group);
      /* Seen from inside, these cover the town behind the walls. Drawn
         first, they spare the graphics card shading it under them. */
      inside.group.children.forEach(first);
      g.children.forEach(function (c) { if (c.material === planks) first(c); });
      if (t.near) g.userData.fittings = inside.data;
    }
    if (open) g.userData.openings = barnOpenings(walls, hatch);
    g.userData.size = { x: 20, z: 12, height: ridge };
    g.userData.doorSide = '-z';
    g.userData.overhang = { x: 0.6, z: 1.1 };
    return g;
  }

  /* ---- the silo: 10 m across, 18 m of concrete and a dome ---- */

  function ring(t, r, tube, y, material, sides) {
    var m = t.mesh(new THREE.TorusGeometry(r, tube, 4, sides), material);
    m.rotation.x = Math.PI / 2;
    m.position.y = y;
    return m;
  }

  function siloLevel(band) {
    var g = new THREE.Group();
    var t = tools(g, band);
    var sides = t.far ? 14 : 32;
    var tex = texture('staves', 3, staves);
    if (tex) tex.repeat.set(10, 6);       /* the cylinder's own map runs 0..1 */
    var concrete = paint('#b4b2aa', 0.9, tex);
    var steel = paint('#a9b1b5', 0.4), iron = paint('#50565a', 0.55), dark = paint('#23282b', 0.9);
    /* far off it is a whole drum; nearer, the hatch is a hole in it with a
       service room behind */
    var HALF = 0.111, ROOM = 2.6;
    function drum(r, y0, y1, material, gap) {
      t.mesh(new THREE.CylinderGeometry(r, r, y1 - y0, sides, 1, true, gap ? Math.PI + HALF : 0,
        gap ? Math.PI * 2 - HALF * 2 : Math.PI * 2), material).position.y = (y0 + y1) / 2;
    }
    if (t.far) drum(4.96, 0, 18, concrete);
    else {
      drum(4.96, 0, 2.1, concrete, true);
      drum(4.96, 2.1, 18, concrete);
      var lining = concrete.clone();
      lining.side = THREE.BackSide;
      drum(4.9, 0, 2.1, lining, true);
      drum(4.9, 2.1, ROOM, lining);
    }
    t.mesh(new THREE.CylinderGeometry(5.15, 5.2, 0.14, sides), paint('#8d887e', 0.95)).position.y = 0.07;
    var dome = t.mesh(new THREE.SphereGeometry(5.02, sides, 10, 0, Math.PI * 2, 0, Math.PI / 2), steel);
    dome.position.y = 18;
    dome.scale.y = 0.96;
    ring(t, 5.02, 0.12, 18, iron, sides);
    if (!t.far) {
      for (var y = 1.4; y < 17.5; y += 1.35) {                                           /* hoops */
        var hoopRing = ring(t, 4.99, 0.035, y, iron, sides);
        if (y > 2.1) continue;
        hoopRing.geometry = new THREE.TorusGeometry(4.99, 0.035, 4, sides, Math.PI * 2 - HALF * 2);
        hoopRing.rotation.z = Math.PI * 1.5 + HALF;                                      /* open at the hatch */
      }
      t.mesh(new THREE.CylinderGeometry(0.4, 0.5, 0.5, 10), iron).position.y = 22.9;
      for (var k = 0; k < 12; k++) {                                                  /* seams of the dome */
        var rib = t.mesh(new THREE.TorusGeometry(5.02, 0.03, 4, 12, Math.PI / 2), iron);
        rib.position.y = 18;
        rib.scale.y = 0.96;
        rib.rotation.y = k / 12 * Math.PI * 2;
      }
    }
    var front = t.face(0, -1, 4.94), hatch = null;
    if (t.far) front.part(1.3, 2.1, 0.16, iron, 0, 1.05, 0.06);
    else {
      [-0.61, 0.61].forEach(function (u) { front.part(0.12, 2.16, 0.2, iron, u, 1.08, 0.02); });
      front.part(1.34, 0.14, 0.2, iron, 0, 2.17, 0.02);
      /* the leaf hangs on its hinge and swings out */
      hatch = new THREE.Group();
      hatch.name = 'silo-hatch';
      hatch.position.set(0.55, 0, -5.04);
      hatch.userData.swing = -1.9;
      [[1.08, 1.9, 0.07, dark, -0.54, 0.14, 0], [0.9, 0.08, 0.04, iron, -0.54, 0.6, -0.05],
        [0.9, 0.08, 0.04, iron, -0.54, 1.6, -0.05], [0.08, 0.3, 0.07, steel, -0.93, 1.0, -0.06]].forEach(function (p) {
        hatch.add(kit.box(p[0], p[1], p[2], p[3], p[4], p[5], p[6]));
      });
      /* the service room: control cabinet, pipes, ladder, sacks and a lamp */
      var lid = t.mesh(new THREE.CircleGeometry(4.9, sides), paint('#77746c', 0.95));
      lid.rotation.x = Math.PI / 2;
      lid.position.y = ROOM;
      var cabinet = paint('#5b6a58', 0.6), sack = paint('#b39a6a', 0.95), lamp = paint('#fff2c4', 0.4);
      lamp.emissive = new THREE.Color('#ffe6a0');
      concrete.emissive = new THREE.Color('#15130f');
      t.put(1.3, 1.6, 0.45, cabinet, -1.4, 0.14, 4.3);
      [-1.7, -1.4, -1.1].forEach(function (x, i) { t.put(0.14, 0.14, 0.05, i ? steel : lamp, x, 1.3, 4.06); });
      [0.5, 0.95].forEach(function (x) {
        t.mesh(new THREE.CylinderGeometry(0.12, 0.12, ROOM, 10), steel).position.set(x, ROOM / 2, 4.6);
        t.mesh(new THREE.TorusGeometry(0.2, 0.035, 6, 14), iron).position.set(x, 1.15, 4.42);
      });
      [-0.25, 0.25].forEach(function (z) { t.put(0.06, ROOM, 0.06, iron, 4.65, 0.14, z + 1); });
      if (t.near) for (var r = 0.45; r < ROOM; r += 0.3) t.put(0.04, 0.04, 0.5, iron, 4.65, r, 1);
      [[-3.6, 0.14, 1.2], [-3.75, 0.14, 0.4], [-3.65, 0.5, 0.8], [-3.5, 0.14, 2.0]].forEach(function (p) {
        t.put(0.55, 0.36, 0.75, sack, p[0], p[1], p[2]);
      });
      t.put(0.9, 0.08, 0.3, lamp, 0, ROOM - 0.1, 0);
    }
    /* the chute the silage comes down, with its hatches */
    var side = t.face(1, 0, 4.9);
    side.part(0.9, 17, 0.45, steel, 0, 9.3, 0.18);
    if (!t.far) for (y = 2.5; y < 17; y += 2.4) side.part(0.62, 0.75, 0.06, iron, 0, y, 0.42);
    /* ladder, caged above a man's head */
    var lad = t.face(-1, 0, 4.98);
    [-0.25, 0.25].forEach(function (u) { lad.part(0.05, 17.8, 0.05, iron, u, 9.1, 0.18); });
    if (t.near) {
      for (y = 0.55; y < 18; y += 0.3) lad.part(0.5, 0.03, 0.03, iron, 0, y, 0.18);
      for (y = 2.8; y < 18; y += 1.2) {
        var hoop = t.mesh(new THREE.TorusGeometry(0.44, 0.04, 4, 10, Math.PI), iron);
        var at = lad.at(0, y, 0.2);
        hoop.position.set(at[0], at[1], at[2]);
        hoop.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
      }
      [-0.42, 0, 0.42].forEach(function (u) { lad.part(0.05, 15.4, 0.05, iron, u, 10.4, u ? 0.34 : 0.64); });
      lad.part(0.9, 0.5, 0.9, iron, 0, 18.6, -0.75);                  /* the roof hatch */
    }
    kit.merge(g);
    if (hatch) { kit.merge(hatch); g.add(hatch); }
    g.userData.size = { x: 10, z: 10, height: 23 };
    g.userData.doorSide = '-z';
    return g;
  }

  /* ---- the blue house: 14 x 12, walls 6, the door on -z ---- */

  /* ---- what every house has ---- */

  /* corners: [x, z] of a front or back wall (z its face), where a pipe comes
     down from `top`. Nothing is added to the far level. */
  function drains(g, corners, top, band) {
    if (band === 'far') return;
    kit = RC.models.buildings.kit;
    var t = tools(g, band);
    var pipe = paint('#d8d6cf', 0.45), splash = paint('#a59d8f', 0.95);
    corners.forEach(function (c) {
      var out = c[1] < 0 ? -1 : 1, z = c[1] + out * 0.09;
      t.put(0.085, top - 0.28, 0.085, pipe, c[0], 0.28, z);
      if (band !== 'full') return;
      t.put(0.16, 0.18, 0.15, pipe, c[0], top - 0.06, z);
      var shoe = t.put(0.085, 0.09, 0.28, pipe, c[0], 0.21, z + out * 0.1);
      shoe.rotation.x = out * 0.75;
      t.put(0.3, 0.06, 0.4, splash, c[0], 0, z + out * 0.24);      /* splash stone */
      for (var y = 1.4; y < top - 0.4; y += 1.5) t.put(0.13, 0.04, 0.11, pipe, c[0], y, z - out * 0.01);
    });
  }

  function whole(name, level) {
    kit = RC.models.buildings.kit;
    var lod = kit.lod(name, level);
    kit.undersides(lod);                 /* or the white eaves and sills glow grass green */
    if (lod.userData.glass) kit.glaze(lod);
    return lod;
  }

  return {
    barn: function () { return whole('barn', barnLevel); },
    silo: function () { return whole('silo', siloLevel); },
    drains: drains
  };
})();
