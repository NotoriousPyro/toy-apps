/* Real Car — the homes and farm buildings close up.
 *
 * RC.models.residentialDetail = {
 *   barn(), silo(), blueHouse()       the whole building, three levels of detail
 *   drains(level, corners, top, band) downpipes, and their splash stones, for a house being built
 * }
 *
 * Covered: buildings.house (every variant and height) and buildings.home
 * (cottage, bungalow, farmhouse, ranch) get drains(); buildings.blueHouse,
 * nature.barn and nature.silo are built here.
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
          fit(this.wall(u - w / 2, u + w / 2, y, y + h, room, 0.012));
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

    [[front, 10], [back, 10], [sides[0], 6], [sides[1], 6]].forEach(function (f) {
      f[0].wall(-f[1], f[1], 0, 5.5, red);
      f[0].part(2 * f[1] + 0.16, 0.5, 0.16, stone, 0, 0.25, 0);
    });
    /* the gambrel: steep sides, a flatter top */
    var bend = 7, knee = 8.15, ridge = 9.6, eaveY = 5.35;
    [front, back].forEach(function (f) {
      t.sheet([f.at(-10, 5.5, 0), f.at(10, 5.5, 0), f.at(bend, knee - 0.1, 0), f.at(0, ridge - 0.1, 0),
        f.at(-bend, knee - 0.1, 0)], red);
    });

    /* roof: tin, boards under it and round its edges */
    [-1, 1].forEach(function (s) {
      [[[10.6, eaveY], [bend, knee]], [[bend, knee], [0, ridge]]].forEach(function (run) {
        var lo = run[0], hi = run[1];
        var a = [s * lo[0], lo[1], s * 6.55], b = [s * lo[0], lo[1], -s * 6.55];
        var c = [s * hi[0], hi[1], -s * 6.55], d = [s * hi[0], hi[1], s * 6.55];
        t.sheet([a, b, c, d], roof, true);
        t.sheet([a, d, c, b].map(function (p) { return [p[0], p[1] - 0.09, p[2]]; }), dark);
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
        f[0].part(0.06, high - 0.5, 0.035, batten, u, (high + 0.5) / 2, 0.015);
      }
    });

    /* at both ends: the pair of sliding doors on their rail, and over them
       the hay loft door and the hoist beam */
    [front, back].forEach(function (end) {
    end.part(4.1, 4.0, 0.05, dark, 0, 2.0, 0.02);
    end.part(8.4, 0.09, 0.12, iron, 0, 4.22, 0.14);
    [-1, 1].forEach(function (s) {
      var u = s * 1.07;
      end.part(2.06, 4.0, 0.09, red, u, 2.06, 0.1);
      [0.18, 2.06, 3.95].forEach(function (y) { end.part(2.06, 0.17, 0.05, white, u, y, 0.17); });
      [-0.945, 0.945].forEach(function (k) { end.part(0.17, 3.94, 0.05, white, u + k, 2.06, 0.17); });
      [[0.18, 2.06], [2.06, 3.95]].forEach(function (y, i) {
        var rise = y[1] - y[0], brace = end.part(Math.hypot(1.8, rise), 0.14, 0.04, white, u, (y[0] + y[1]) / 2, 0.165);
        brace.rotation.order = 'YXZ';
        brace.rotation.z = (i ? -s : s) * Math.atan2(rise, 1.8);
      });
      if (t.far) return;
      end.part(0.08, 0.5, 0.05, iron, u - s * 0.75, 2.05, 0.22);
      [-0.6, 0.6].forEach(function (k) { end.part(0.1, 0.3, 0.06, iron, u + k, 4.14, 0.18); });
    });

    /* hay loft door and the hoist beam over it */
    end.part(1.5, 1.35, 0.06, dark, 0, 6.15, 0.03);
    [-0.37, 0.37].forEach(function (u) { end.part(0.68, 1.25, 0.05, red, u, 6.15, 0.08); });
    [-0.76, 0.76].forEach(function (u) { end.part(0.12, 1.5, 0.1, white, u, 6.15, 0.08); });
    [5.44, 6.86].forEach(function (y) { end.part(1.64, 0.12, 0.12, white, 0, y, 0.09); });
    end.part(0.18, 0.2, 1.1, timber, 0, 8.2, 0.5);
    if (t.near) {
      end.part(0.025, 0.55, 0.025, iron, 0, 7.85, 0.95);
      end.part(0.14, 0.2, 0.06, iron, 0, 7.52, 0.95);
    }
    });

    /* windows: stalls along the sides, two and a door at the back */
    sides.forEach(function (f) {
      [-3.6, -1.2, 1.2, 3.6].forEach(function (u) { f.window(u, 2.0, 0.9, 1.0, white, room, glass); });
    });
    [-6.5, 6.5].forEach(function (u) {
      front.window(u, 1.9, 1.2, 1.1, white, room, glass);
      back.window(u, 1.9, 1.2, 1.1, white, room, glass);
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

    kit.merge(g);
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
    t.mesh(new THREE.CylinderGeometry(4.96, 4.96, 18, sides, 1, true), concrete).position.y = 9;
    t.mesh(new THREE.CylinderGeometry(5.15, 5.2, 0.45, sides), paint('#8d887e', 0.95)).position.y = 0.22;
    var dome = t.mesh(new THREE.SphereGeometry(5.02, sides, 10, 0, Math.PI * 2, 0, Math.PI / 2), steel);
    dome.position.y = 18;
    dome.scale.y = 0.96;
    ring(t, 5.02, 0.12, 18, iron, sides);
    if (!t.far) {
      for (var y = 1.4; y < 17.5; y += 1.35) ring(t, 4.99, 0.035, y, iron, sides);     /* hoops */
      t.mesh(new THREE.CylinderGeometry(0.4, 0.5, 0.5, 10), iron).position.y = 22.9;
      for (var k = 0; k < 12; k++) {                                                  /* seams of the dome */
        var rib = t.mesh(new THREE.TorusGeometry(5.02, 0.03, 4, 12, Math.PI / 2), iron);
        rib.position.y = 18;
        rib.scale.y = 0.96;
        rib.rotation.y = k / 12 * Math.PI * 2;
      }
    }
    var front = t.face(0, -1, 4.94);
    front.part(1.3, 2.1, 0.16, iron, 0, 1.5, 0.06);
    front.part(1.06, 1.86, 0.08, dark, 0, 1.46, 0.15);
    front.part(0.12, 0.3, 0.08, steel, 0.35, 1.45, 0.22);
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
    g.userData.size = { x: 10, z: 10, height: 23 };
    g.userData.doorSide = '-z';
    return g;
  }

  /* ---- the blue house: 14 x 12, walls 6, the door on -z ---- */

  function blueLevel(band) {
    var g = new THREE.Group();
    var t = tools(g, band);
    var blue = paint('#3f73c4', 0.8, texture('clapboards', 1.6, clapboards));
    var roof = paint('#6a6b73', 0.85, texture('shingles', 2.4, shingles));
    var white = paint('#f0ede4', 0.6), dark = paint('#2c2f34', 0.8), brass = paint('#c9a960', 0.3);
    var soffit = paint('#8a6f66', 0.9);   /* the ground light turns white boards green */
    var brick = paint('#a0604c', 0.9, texture('stone', 0.7, stonework));
    var stone = paint('#b3ac9d', 0.95, texture('stone', 1.4, stonework));
    var room = roomMat();
    var glass = g.userData.glass = { at: [], uv: [] };
    var faces = [[t.face(0, -1, 6), 7, [-4, 4], [-4, 0, 4]], [t.face(0, 1, 6), 7, [-4, 0, 4], [-4, 0, 4]],
      [t.face(1, 0, 7), 6, [-2.8, 2.8], [-2.8, 2.8]], [t.face(-1, 0, 7), 6, [-2.8, 2.8], [-2.8, 2.8]]];
    faces.forEach(function (f, n) {
      var face = f[0], half = f[1];
      face.wall(-half, half, 0, 6, blue);
      face.part(2 * half + 0.14, 0.42, 0.14, stone, 0, 0.21, 0);
      face.part(2 * half + 0.1, 0.16, 0.1, white, 0, 3.12, 0.02);      /* between the floors */
      face.part(2 * half + 0.2, 0.28, 0.14, white, 0, 5.86, 0.04);     /* under the eaves */
      [-1, 1].forEach(function (s) { face.part(0.24, 5.5, 0.12, white, s * (half - 0.1), 3.17, 0.04); });
      [[f[2], 1.55, 1.6, 1.4], [f[3], 3.9, 1.4, 1.25]].forEach(function (row) {
        var y = row[1], w = row[2], h = row[3], leaf = w * 0.36;
        row[0].forEach(function (u) {
          face.window(u, y, w, h, white, room, glass);
          if (!t.near) return;
          [-1, 1].forEach(function (s) {                               /* shutters */
            var at = u + s * (w / 2 + 0.13 + leaf / 2);
            face.part(leaf, h + 0.06, 0.05, dark, at, y + h / 2, 0.04);
            for (var k = y + 0.12; k < y + h - 0.05; k += 0.16) face.part(leaf - 0.08, 0.035, 0.03, dark, at, k, 0.08);
          });
        });
      });
    });

    /* roof: ridge from side to side, shingled, with its gutters */
    var eave = 6 - 0.6 * 0.5, top = 9.08;
    [-1, 1].forEach(function (s) {
      var a = [s * 7.35, eave, s * 6.6], b = [-s * 7.35, eave, s * 6.6];
      var c = [-s * 7.35, top, 0], d = [s * 7.35, top, 0];
      t.sheet([b, a, d, c], roof);
      t.sheet([a, b, c, d].map(function (p) { return [p[0], p[1] - 0.1, p[2]]; }), soffit);
      t.put(14.7, 0.16, 0.14, white, 0, eave - 0.17, s * 6.6);
      [-7.35, 7.35].forEach(function (x) {
        var verge = t.put(0.08, 0.2, Math.hypot(6.6, top - eave), white, x, (eave + top) / 2 - 0.17, s * 3.3);
        verge.rotation.x = s * Math.atan2(top - eave, 6.6);
      });
    });
    t.sheet([[7, 6, 6], [7, 6, -6], [7, top - 0.08, 0]], blue);
    t.sheet([[-7, 6, -6], [-7, 6, 6], [-7, top - 0.08, 0]], blue);
    t.put(14.7, 0.1, 0.24, dark, 0, top - 0.03, 0);
    t.put(0.9, 3.2, 0.9, brick, 3.5, 7.4, 2);
    t.put(1.06, 0.14, 1.06, stone, 3.5, 10.6, 2);
    if (!t.far) t.put(0.3, 0.34, 0.3, dark, 3.5, 10.74, 2);

    /* front door under a small gabled hood, a step and a lamp */
    var front = faces[0][0];
    front.part(1.4, 2.4, 0.08, paint('#e8e4da', 0.55), 0, 1.2, 0.04);
    [-0.8, 0.8].forEach(function (u) { front.part(0.18, 2.56, 0.16, white, u, 1.28, 0.08); });
    front.part(1.9, 0.18, 0.2, white, 0, 2.58, 0.1);
    if (!t.far) {
      [[-0.3, 0.6], [0.3, 0.6], [-0.3, 1.65], [0.3, 1.65]].forEach(function (p) {
        front.part(0.42, 0.8, 0.02, white, p[0], p[1], 0.09);
      });
      front.part(0.09, 0.09, 0.09, brass, 0.52, 1.12, 0.13);
      front.part(0.16, 0.24, 0.14, dark, 1.2, 1.9, 0.07);
    }
    [-1, 1].forEach(function (s) {
      var hood = t.put(1.3, 0.09, 0.95, roof, s * 0.56, 2.9, -6.48);
      hood.rotation.z = -s * 0.36;
      front.part(0.09, 0.09, 0.8, white, s * 1.0, 2.66, 0.4);
    });
    t.put(1.9, 0.14, 0.75, stone, 0, 0, -6.42);                       /* the step */

    drains(g, [[-6.72, -6], [6.72, -6], [-6.72, 6], [6.72, 6]], 5.6, band);
    kit.merge(g);
    g.userData.size = { x: 14, z: 12, height: 6 };
    g.userData.doorSide = '-z';
    g.userData.overhang = { porch: 0.96, roof: 0.6 };
    return g;
  }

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
    blueHouse: function () { return whole('blueHouse', blueLevel); },
    drains: drains
  };
})();
