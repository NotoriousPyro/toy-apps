/* Real Car — js/models/terminal-fittings.js: the fitted interior of the
 * airport terminal, and the see-through glazing that shows it off.
 *
 * RC.models.terminalFittings = { build(opts), Builder }
 *
 * build({w, d, h}) returns the fittings of the w x d terminal hall in the
 * terminal's own frame (origin at the ground centre of the footprint):
 *   { group, colliders, route, gate, door }
 * colliders are the solid furniture bounds {x0, x1, z0, z1, top}; route
 * lists the clear rectangles from the west door to the south gate; gate
 * and door name the openings the shell leaves for them. The access work
 * (door controls, the gate opening, walking routes) builds on these.
 *
 * This module also wraps RC.models.airport.terminal — load it AFTER
 * js/models/civic-detail.js. The civic detail lays real panes on the
 * terminal's bay-5 grid; this wrapper makes that pane material
 * transparent, so the fitted hall shows through the windows. The material
 * is created per built terminal, so no other building's glass changes.
 *
 * Builder is the shared vertex-coloured geometry builder — all the small
 * fittings merge into one draw call. tower-cabin.js reuses it.
 *
 * Classic script; needs THREE. Canvas text falls back to plain boards
 * without a document (the node tests run that way). */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};
  var models = RC.models = RC.models || {};

  /* ---- the shared builder: boxes and quads into one geometry ---- */
  /* Vertex colours are baked per part, so differently coloured pieces
   * share one draw. UVs are emitted because building-damage.js reads
   * them off 'window-glass' meshes. */
  function Builder() { this.pos = []; this.nor = []; this.col = []; this.uv = []; }

  Builder.prototype.vert = function (x, y, z, nx, ny, nz, c, u, v) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.col.push(c.r, c.g, c.b);
    this.uv.push(u, v);
  };

  /* Quad from centre, right and up vectors; the winding gives the normal
   * cross(right, up), which the caller passes explicitly. */
  Builder.prototype.quadN = function (cx, cy, cz, rx, ry, rz, ux, uy, uz, w, h, nx, ny, nz, c) {
    var hw = w / 2, hh = h / 2;
    var ax = cx - rx * hw - ux * hh, ay = cy - ry * hw - uy * hh, az = cz - rz * hw - uz * hh;
    var bx = cx + rx * hw - ux * hh, by = cy + ry * hw - uy * hh, bz = cz + rz * hw - uz * hh;
    var dx = cx - rx * hw + ux * hh, dy = cy - ry * hw + uy * hh, dz = cz - rz * hw + uz * hh;
    var ex = cx + rx * hw + ux * hh, ey = cy + ry * hw + uy * hh, ez = cz + rz * hw + uz * hh;
    this.vert(ax, ay, az, nx, ny, nz, c, 0, 0);
    this.vert(bx, by, bz, nx, ny, nz, c, 1, 0);
    this.vert(ex, ey, ez, nx, ny, nz, c, 1, 1);
    this.vert(ax, ay, az, nx, ny, nz, c, 0, 0);
    this.vert(ex, ey, ez, nx, ny, nz, c, 1, 1);
    this.vert(dx, dy, dz, nx, ny, nz, c, 0, 1);
  };

  /* Axis-aligned box, centre (cx, cy, cz); optional rotation.y = ry. */
  Builder.prototype.box = function (sx, sy, sz, cx, cy, cz, css, ry) {
    var c = new THREE.Color(css);
    var cos = ry ? Math.cos(ry) : 1, sin = ry ? Math.sin(ry) : 0;
    function rot(x, y, z) { return [x * cos + z * sin, y, -x * sin + z * cos]; }
    var hx = sx / 2, hy = sy / 2, hz = sz / 2;
    var faces = [
      [hx, 0, 0, 0, 0, -1, 0, 1, 0, sz, sy, 1, 0, 0],
      [-hx, 0, 0, 0, 0, 1, 0, 1, 0, sz, sy, -1, 0, 0],
      [0, hy, 0, 1, 0, 0, 0, 0, -1, sx, sz, 0, 1, 0],
      [0, -hy, 0, 1, 0, 0, 0, 0, 1, sx, sz, 0, -1, 0],
      [0, 0, hz, 1, 0, 0, 0, 1, 0, sx, sy, 0, 0, 1],
      [0, 0, -hz, -1, 0, 0, 0, 1, 0, sx, sy, 0, 0, -1]
    ];
    for (var f = 0; f < faces.length; f++) {
      var q = faces[f];
      var ctr = rot(q[0], q[1], q[2]), r = rot(q[3], q[4], q[5]),
        u = rot(q[6], q[7], q[8]), n = rot(q[11], q[12], q[13]);
      this.quadN(cx + ctr[0], cy + ctr[1], cz + ctr[2],
        r[0], r[1], r[2], u[0], u[1], u[2], q[9], q[10],
        n[0], n[1], n[2], c);
    }
  };

  Builder.prototype.geometry = function () {
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  };

  /* ---- canvas text boards (departure signage) ---- */
  function makeCanvas(w, h, draw) {
    if (typeof document === 'undefined') return null;
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    return c;
  }

  function texFrom(canvas) {
    var t = new THREE.CanvasTexture(canvas);
    if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  /* A lit sign board: canvas text, readable day and night (departure
   * boards are lit in a real terminal). Plain coloured board without a
   * document. */
  function signMesh(text, w, h, bg, fg) {
    var cv = makeCanvas(256, 64, function (g, cw, ch) {
      g.fillStyle = bg; g.fillRect(0, 0, cw, ch);
      g.strokeStyle = fg; g.lineWidth = 3; g.strokeRect(1.5, 1.5, cw - 3, ch - 3);
      g.fillStyle = fg;
      g.font = 'bold ' + Math.floor(ch * 0.5) + 'px sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, cw / 2, ch / 2 + ch * 0.04);
    });
    var m;
    if (cv) {
      var t = texFrom(cv);
      m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, metalness: 0.05,
        emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.35 });
    } else {
      m = new THREE.MeshStandardMaterial({ color: bg, roughness: 0.6,
        emissive: bg, emissiveIntensity: 0.35 });
    }
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  }

  /* ---- the hall ---- */
  /* Interior half extents with 0.3 m walls; the shell (airport.js) cuts
   * its openings on the civic-detail bay-5 grid. */
  function build(opts) {
    opts = opts || {};
    var W = opts.w || 20, D = opts.d || 15;
    var ix = W / 2 - 0.3, iz = D / 2 - 0.3;      /* 9.7, 7.2 */
    var b = new Builder(), colliders = [];
    function put(sx, sy, sz, css, x, yBase, z, solid, ry) {
      b.box(sx, sy, sz, x, yBase + sy / 2, z, css, ry);
      if (solid) colliders.push({ x0: x - sx / 2, x1: x + sx / 2,
        z0: z - sz / 2, z1: z + sz / 2, top: yBase + sy });
    }

    /* the floor: pale terrazzo, walker-flat */
    put(2 * ix, 0.04, 2 * iz, '#c4beb0', 0, 0, 0);

    /* check-in desks along the north wall, monitors toward the hall */
    for (var i = 0; i < 4; i++) {
      var x = -6 + i * 4, z = -iz + 0.85;         /* -6.35 */
      put(2.2, 1.0, 0.7, '#7a5a3a', x, 0, z, true);
      put(2.3, 0.06, 0.8, '#d8d2c4', x, 1.0, z);
      put(0.55, 0.38, 0.06, '#2c3034', x, 1.06, z - 0.22);
      b.quadN(x, 1.25, z - 0.18, 1, 0, 0, 0, 1, 0, 0.47, 0.3, 0, 0, 1,
        new THREE.Color('#9fc3dd'));             /* screen face */
      /* desk number board on the wall band above the ribbon windows */
      put(0.5, 0.3, 0.05, '#1f3a5f', x, 5.0, -iz + 0.08);
      put(0.3, 0.07, 0.02, '#f0ece0', x, 5.11, -iz + 0.11);
      put(0.45, 0.1, 0.45, '#3a3f45', x, 0.45, z - 0.62);     /* clerk chair */
      put(0.45, 0.5, 0.08, '#3a3f45', x, 0.55, z - 0.82);
    }
    /* queue posts with belts in front of the desks (thin decor, not solid) */
    for (var p = 0; p < 5; p++) {
      var px = -7 + p * 3.5;
      put(0.07, 0.95, 0.07, '#8a8f96', px, 0, -4.6);
      if (p < 4) put(3.4, 0.04, 0.02, '#3a3f45', px + 1.75, 0.82, -4.6);
    }

    /* passenger seating: bench blocks south of the through route and
       clear of the gate corridor — one small block by the west windows,
       two along the south side */
    [[-8.0, 4.5, 3], [1.5, 4.5, 4], [6.5, 4.5, 4]].forEach(function (c) {
      var cx = c[0], cz = c[1], n = c[2], wide = n * 1.03 + 0.14;
      put(wide, 0.35, 1.1, '#4a4f55', cx, 0, cz, true);
      for (var s = 0; s < n; s++) {
        var sx = cx - (n - 1) * 1.03 / 2 + s * 1.03 - 0.0;
        put(0.92, 0.12, 0.5, '#2f5d8a', sx, 0.35, cz - 0.25);   /* cushion */
        put(0.92, 0.55, 0.1, '#2f5d8a', sx, 0.47, cz + 0.45);   /* back */
      }
    });

    /* hanging rods for the departure board (above head height) */
    [-3.5, 0.5].forEach(function (rx) {
      put(0.05, 2.05, 0.05, '#5a5f66', rx, 3.95, 0);
    });

    var group = new THREE.Group();

    /* the ceiling under the roof slab, with its lamp strips: no sun
       reaches it and the hemisphere light gives down-faces its ground
       colour, so it carries a soft warm light of its own instead of
       reading as a dark hole over the hall */
    var cb = new Builder();
    cb.box(2 * ix, 0.06, 2 * iz, 0, 5.91, 0, '#e4ded2');
    [[-4.5, -3.5], [4.5, -3.5], [-4.5, 3.5], [4.5, 3.5]].forEach(function (p) {
      cb.box(1.8, 0.05, 0.5, p[0], 5.86, p[1], '#fff3d6');
    });
    var ceil = new THREE.Mesh(cb.geometry(), new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.9, metalness: 0.0,
      emissive: '#fff1dc', emissiveIntensity: 0.32
    }));
    ceil.receiveShadow = true;
    ceil.castShadow = false;
    group.add(ceil);

    var mesh = new THREE.Mesh(b.geometry(), new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.75, metalness: 0.03,
      /* no sun reaches inside: the colours carry a little light of their
         own, as a lit terminal does — and it reads lit after dark too */
      emissive: '#3a362e', emissiveIntensity: 0.5
    }));
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    group.add(mesh);

    /* departure signage: lit boards, one over the through route facing
       the west door, one on the south wall over the gate */
    var dep = signMesh('DEPARTURES', 4.6, 0.9, '#1f3a5f', '#ffd23f');
    dep.position.set(-1.5, 3.5, 0);
    dep.rotation.y = -Math.PI / 2;               /* faces -X, the door */
    group.add(dep);
    var gate = signMesh('GATE', 2.2, 0.7, '#1f3a5f', '#ffd23f');
    gate.position.set(-5.0, 3.2, iz - 0.03);
    gate.rotation.y = Math.PI;                   /* faces -Z, into the hall */
    group.add(gate);

    /* the clear way: in at the west door, east along the hall, then
       south to the gate on the +Z wall at x -5 — the pier between two
       ribbon windows, facing the apron and the runway (the access work
       cuts the opening there) */
    var route = [
      { x0: -ix, x1: -3.8, z0: -1.3, z1: 1.3 },
      { x0: -6.2, x1: -3.8, z0: 1.3, z1: iz }
    ];
    return {
      group: group,
      colliders: colliders,
      route: route,
      gate: { side: '+z', x: -5.0, w: 2.4 },
      door: { side: '-x', z: 0, w: 2.4 }
    };
  }

  /* ---- see-through glazing ---- */
  /* The civic detail module wraps airport.terminal and lays real panes
   * on the bay-5 grid; its pane material is created per built terminal.
   * Make that instance transparent so the hall shows through — no other
   * building's glass is touched, and that module's file stays untouched. */
  function seeThrough() {
    var ap = models.airport;
    if (!ap || typeof ap.terminal !== 'function' || ap.terminal.seeThrough) return;
    var orig = ap.terminal;
    var wrapped = function () {
      var obj = orig.apply(this, arguments);
      if (obj && obj.traverse) {
        obj.traverse(function (o) {
          var cd = o.userData && o.userData.civicDetail;
          if (o.isMesh && cd && cd.kind === 'glazing' &&
              cd.building === 'airport-terminal' && o.material) {
            var m = o.material;
            m.transparent = true;
            m.opacity = 0.38;
            m.depthWrite = false;
            m.needsUpdate = true;
          }
        });
      }
      return obj;
    };
    wrapped.seeThrough = true;
    ap.terminal = wrapped;
  }
  seeThrough();

  models.terminalFittings = { build: build, Builder: Builder };
})();
