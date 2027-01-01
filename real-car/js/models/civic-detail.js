/* Real Car — js/models/civic-detail.js: the civic, transport and military
 * exteriors in real geometry, integrated with the live constructors.
 *
 * Classic script; defines window.RC.models.civicDetail. Needs
 * js/vendor/three.min.js (window.THREE); works standalone — no other RC
 * file is needed to build the meshes. Load AFTER js/models/buildings.js,
 * js/models/airport.js and js/models/army-bunker.js: the module wraps
 * their factories, so the world (which looks factories up by name when
 * it builds) gets the detailed version of every civic building.
 *
 * Coverage (category boundaries agreed with the residential and
 * commercial detail owners on the board): hospital, clinic, station,
 * airport hangar, airport terminal, control tower, army bunker.
 * Houses, homes and farm buildings belong to residential-detail.js;
 * shops, offices, garages, the dealership, the bank and warehouses to
 * commercial-detail.js.
 *
 * Conventions: units meters,
 * +Y up, north = -Z. The wrapped factories keep their own frame, name,
 * userData.size {x, z, height}, doorSide, canopy and overhang — this
 * module only ADDS detail inside the returned object. Materials are
 * created PER CALL. THREE is only touched inside function bodies. No
 * canvas textures here — plain colours only, so the module also builds
 * with no document (tests, headless probes).
 *
 * Where the detail goes (frame rate): facade detail (window units,
 * cornices, ribs, entrance trim) is added to the FULL LOD band only —
 * past 60 m the painted facade already reads the same. Roof detail
 * (parapets, HVAC, penthouse, vents) goes to the full AND mid bands,
 * because it is what you see from the air. The far band is untouched.
 * Every addition is one merged geometry per material class, so a
 * building costs a handful of draw calls, not one per window.
 *
 * Breakable supports: the real glazing is emitted as pane quads (six
 * vertices each) in a mesh named 'window-glass' under the full band —
 * the same contract js/models/buildings.js uses for the houses, so
 * js/building-damage.js reads the panes as breakable glass by itself.
 * All other detail meshes carry userData.civicDetail = {kind, building}
 * and the logical parts are listed in RC.models.civicDetail.parts(name)
 * for the structural-damage owner to consume.
 *
 * Shared interfaces (posted to the floor, furnishing and damage owners):
 *   RC.models.civicDetail.floors(name)   slab heights in the building's
 *                                        own frame, e.g. the hospital's
 *                                        [0, 4, 8, 12, 16, 20, 24]
 *   RC.models.civicDetail.windows(name)  the real panes as
 *                                        [{x, y, z, nx, nz, w, h}]
 *   RC.models.civicDetail.parts(name)    [{kind, building, floor, bay,
 *                                        x, y, z}] logical detail parts
 *   RC.models.civicDetail.inventory      the coverage list
 * The same records sit on each built object as userData.civicDetail.
 * The hospital's window grid matches its painted shell exactly: storeys
 * of 4 m, panes spanning y+1.0..y+3.25 of each storey, bays every 4 m
 * on the 60 m faces and 13 bays on the 50 m faces, so the walkable
 * storeys (js/hospital-floors.js) and the rooms (js/models/
 * hospital-rooms.js) line up with what you see from the street.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.civicDetail = (function () {
  'use strict';

  /* ---- the night weight, shared with the day cycle ---- */
  /* daycycle.js drives RC.models.buildings.setNight(k) every frame with
   * the continuous night weight; wrapping it here lets this module's
   * materials darken exactly like the walls they sit on. */
  var nightUniform = { value: 0 };
  var nightWrapped = false;
  function wrapSetNight() {
    var b = RC.models.buildings;
    if (nightWrapped || !b || typeof b.setNight !== 'function') return;
    nightWrapped = true;
    var orig = b.setNight;
    b.setNight = function (k) { nightUniform.value = k; return orig(k); };
  }

  /* ---- geometry builder: boxes and quads into one merged geometry ---- */
  /* Vertex colours are baked per part (the same pattern as
   * buildings.js mergeStaticParts), so differently coloured pieces
   * share one draw. UVs are emitted because building-damage.js reads
   * them off 'window-glass' meshes. */
  function Builder() { this.pos = []; this.nor = []; this.col = []; this.uv = []; }

  Builder.prototype.vert = function (x, y, z, nx, ny, nz, c, u, v) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.col.push(c.r, c.g, c.b);
    this.uv.push(u, v);
  };

  /* Quad from center, right and up vectors; the winding gives the
   * normal cross(right, up), which the caller passes explicitly. */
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

  /* Axis-aligned box, center (cx, cy, cz); optional rotation.y = ry. */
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

  /* ---- wall frames: a face of a box building ---- */
  /* face = {nx, nz, hw, hd}: the wall plane sits at distance hw along X
   * (x faces) or hd along Z (z faces) from the building's center.
   * point(along, out) maps face coordinates to the building frame:
   * along runs along the wall, out protrudes along the normal. */
  function facePoint(face, along, out) {
    return {
      x: face.nx * (face.hw + out) + along * face.nz,
      z: face.nz * (face.hd + out) - along * face.nx
    };
  }

  /* Box mounted on a wall: w along the wall, h up, t thick, its near
   * face `out` meters proud of the wall. yBase is the bottom. */
  function wallBox(b, face, along, yBase, w, h, t, out, css) {
    var p = facePoint(face, along, out + t / 2);
    var sx = face.nx ? t : w, sz = face.nz ? t : w;
    b.box(sx, h, sz, p.x, yBase + h / 2, p.z, css);
  }

  /* Vertical pane quad on a wall, center (along, yCenter), `out` proud. */
  function wallQuad(b, face, along, yCenter, w, h, out, css) {
    var p = facePoint(face, along, out);
    var c = new THREE.Color(css);
    /* right = tangent (nz, -nx); cross(right, up) = (nx, 0, nz) */
    b.quadN(p.x, yCenter, p.z, face.nz, 0, -face.nx, 0, 1, 0, w, h,
      face.nx, 0, face.nz, c);
  }

  /* Glass shows the sky toward its top, as the painted panes behind it do;
   * one flat colour reads as a black hole. Recolours the quad just added. */
  function reflect(b, yCenter) {
    var low = new THREE.Color('#3b566e'), high = new THREE.Color('#a9c0d4');
    for (var i = b.col.length / 3 - 6; i < b.col.length / 3; i++) {
      var c = b.pos[i * 3 + 1] > yCenter ? high : low;
      b.col[i * 3] = c.r; b.col[i * 3 + 1] = c.g; b.col[i * 3 + 2] = c.b;
    }
  }

  /* ---- the painted-window grid, replicated exactly ---- */
  /* buildings.js facadeMat tiles one window bay per `bay` meters both
   * ways; the pane fills the middle half of the bay horizontally and
   * v 0.25..0.8125 of the storey vertically (center 0.53125, height
   * 0.5625). building-damage.js reads the same numbers off the walls,
   * so real units placed on this grid sit exactly over the painted
   * panes and the two never double-image. */
  function gridSpec(faceW, faceH, bay) {
    var cols = Math.max(1, Math.round(faceW / bay));
    var rows = Math.max(1, Math.round(faceH / bay));
    var bayW = faceW / cols, floorH = faceH / rows;
    return {
      cols: cols, rows: rows, bayW: bayW, floorH: floorH,
      paneW: bayW / 2, paneH: floorH * 0.5625,
      along: function (i) { return (i + 0.5) * bayW - faceW / 2; },
      yCenter: function (j) { return (j + 0.53125) * floorH; }
    };
  }

  /* One real window unit: recessed pane, frame ring, sill, lintel.
   * style = {frame, sill, glass, skip(along, yCenter, i, j)} */
  function windowUnit(b, gb, face, spec, i, j, style, reg, name) {
    var along = spec.along(i), yc = spec.yCenter(j);
    if (style.skip && style.skip(along, yc, i, j)) return;
    var pw = spec.paneW, ph = spec.paneH;
    var frame = style.frame || '#e8e6df', sill = style.sill || '#cfccc4';
    var fw = 0.14, ft = 0.10;
    /* pane first (into the glass builder), 5 cm proud, inside the ring */
    wallQuad(gb, face, along, yc, pw, ph, 0.05, style.glass || '#3a4a5a');
    reflect(gb, yc);
    /* frame ring, 2..12 cm proud, so the pane reads recessed */
    wallBox(b, face, along - pw / 2 - fw / 2, yc - ph / 2 - fw, fw, ph + 2 * fw, ft, 0.02, frame);
    wallBox(b, face, along + pw / 2 + fw / 2, yc - ph / 2 - fw, fw, ph + 2 * fw, ft, 0.02, frame);
    wallBox(b, face, along, yc + ph / 2, pw, fw, ft, 0.02, frame);
    wallBox(b, face, along, yc - ph / 2 - fw, pw, fw, ft, 0.02, frame);
    /* sill and lintel */
    wallBox(b, face, along, yc - ph / 2 - fw - 0.09, pw + 0.36, 0.09, 0.26, 0, sill);
    wallBox(b, face, along, yc + ph / 2 + fw, pw + 0.30, 0.12, 0.18, 0, frame);
    var p = facePoint(face, along, 0.05);
    reg.windows.push({ x: p.x, y: yc, z: p.z, nx: face.nx, nz: face.nz, w: pw, h: ph });
    reg.parts.push({ kind: 'window', building: name, floor: j, bay: i,
      x: p.x, y: yc, z: p.z });
  }

  function windowGrid(b, gb, face, faceW, faceH, bay, style, reg, name) {
    var spec = gridSpec(faceW, faceH, bay);
    for (var j = 0; j < spec.rows; j++) {
      for (var i = 0; i < spec.cols; i++) {
        windowUnit(b, gb, face, spec, i, j, style, reg, name);
      }
    }
    return spec;
  }

  /* ---- materials, per call, following the day cycle's night weight ---- */
  function nightTint(shader, scale) {
    shader.uniforms.civicNight = nightUniform;
    shader.fragmentShader = 'uniform float civicNight;\n' +
      shader.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\n\tdiffuseColor.rgb *= mix(1.0, ' +
        scale.toFixed(2) + ', civicNight);');
  }

  function detailMat(scale, lambert) {
    var m = lambert ?
      new THREE.MeshLambertMaterial({ vertexColors: true }) :
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.03 });
    m.onBeforeCompile = function (shader) { nightTint(shader, scale); };
    return m;
  }

  function glassMat(scale) {
    var m = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.25, metalness: 0.1
    });
    m.onBeforeCompile = function (shader) { nightTint(shader, scale); };
    return m;
  }

  /* ---- assembly ---- */
  var registry = {};
  var FLOORS = {
    'hospital': [0, 4, 8, 12, 16, 20, 24],
    'clinic': [0, 3.5, 7],
    'station': [0, 3, 6, 9],
    'airportHangar': [0, 3.5, 7],
    'airport-terminal': [0, 6],
    'control-tower': [0, 9.25, 11.25]
  };

  function bands(obj) {
    if (obj.isLOD && obj.levels && obj.levels.length) {
      return { full: obj.levels[0].object,
        mid: obj.levels[1] ? obj.levels[1].object : null, lod: true };
    }
    return { full: obj, mid: null, lod: false };
  }

  /* or the ground light turns white sills and rims grass green; the mark
   * lets building-damage.js give a fallen piece its paint back */
  function ground(mesh) {
    var tintOf = RC.models.buildings && RC.models.buildings.undersideTint;
    if (!tintOf) return;
    var n = mesh.geometry.attributes.normal, c = mesh.geometry.attributes.color;
    for (var i = 0; i < n.count; i++) {
      var t = tintOf(n.getY(i));
      c.setXYZ(i, c.getX(i) * t[0], c.getY(i) * t[1], c.getZ(i) * t[2]);
    }
    mesh.userData.undersideTint = true;
  }

  function addMesh(parent, builder, name, kind, scale, lambert) {
    if (!builder.pos.length) return null;
    var mesh = new THREE.Mesh(builder.geometry(), detailMat(scale, lambert));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.civicDetail = { kind: kind, building: name };
    ground(mesh);
    parent.add(mesh);
    return mesh;
  }

  function addGlass(parent, builder, name, scale) {
    if (!builder.pos.length) return null;
    var mesh = new THREE.Mesh(builder.geometry(), glassMat(scale));
    mesh.name = 'window-glass'; /* building-damage.js reads these as panes */
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.userData.civicDetail = { kind: 'glazing', building: name };
    parent.add(mesh);
    return mesh;
  }

  /* build(fb, gb, rb, reg) fills the facade, glass and roof builders. */
  function assemble(obj, name, scale, build) {
    var b = bands(obj);
    var fb = new Builder(), gb = new Builder(), rb = new Builder();
    var reg = { parts: [], windows: [] };
    build(fb, gb, rb, reg);
    addMesh(b.full, fb, name, 'facade', scale, false);
    addGlass(b.full, gb, name, scale);
    if (rb.pos.length) {
      addMesh(b.full, rb, name, 'roof', scale, false);
      if (b.mid) addMesh(b.mid, rb, name, 'roof', scale, true);
    }
    obj.userData.civicDetail = {
      parts: reg.parts, windows: reg.windows, floors: FLOORS[name] || null
    };
    registry[name] = reg;
  }

  /* ---- hospital: 60 x 50, walls 24, six 4 m storeys ---- */
  function hospitalDetail(obj) {
    assemble(obj, 'hospital', 0.55, function (fb, gb, rb, reg) {
      var W = 60, D = 50, H = 24, bay = 4;
      var faces = [
        { nx: 0, nz: 1, hw: W / 2, hd: D / 2, w: W, skip: function (along, yc, i, j) {
          /* ground floor is the emergency entrance's own structure;
           * row 1 behind the canopy slab (26 m wide, y 5.5..6) would
           * intersect it */
          return j === 0 || (j === 1 && Math.abs(along) <= 13.5);
        } },
        { nx: 0, nz: -1, hw: W / 2, hd: D / 2, w: W },
        { nx: 1, nz: 0, hw: W / 2, hd: D / 2, w: D },
        { nx: -1, nz: 0, hw: W / 2, hd: D / 2, w: D }
      ];
      faces.forEach(function (face) {
        windowGrid(fb, gb, face, face.w, H, bay,
          { frame: '#f0eee6', sill: '#cfccc4', glass: '#3a4a5a', skip: face.skip },
          reg, 'hospital');
      });
      /* floor cornices mark each storey line, inside and out */
      [4, 8, 12, 16, 20].forEach(function (y) {
        faces.forEach(function (face) {
          if (face.nz === 1 && y === 4) {
            /* the entrance fascia owns the middle of the +Z face here */
            [-1, 1].forEach(function (s) {
              wallBox(fb, face, s * 21.75, y - 0.09, 16.5, 0.18, 0.16, 0, '#d5d1c6');
            });
            return;
          }
          wallBox(fb, face, 0, y - 0.09, face.w, 0.18, 0.16, 0, '#d5d1c6');
          reg.parts.push({ kind: 'cornice', building: 'hospital', floor: y,
            x: 0, y: y, z: 0 });
        });
      });
      /* roof, seen from the air: parapet, penthouse, HVAC, vents, sock */
      var top = H + 0.5; /* the roof slab's upper face */
      rb.box(W + 0.3, 0.6, 0.3, 0, top + 0.3, (D + 0.6) / 2 - 0.15, '#c8c4ba');
      rb.box(W + 0.3, 0.6, 0.3, 0, top + 0.3, -(D + 0.6) / 2 + 0.15, '#c8c4ba');
      rb.box(0.3, 0.6, D + 0.3, (W + 0.6) / 2 - 0.15, top + 0.3, 0, '#c8c4ba');
      rb.box(0.3, 0.6, D + 0.3, -(W + 0.6) / 2 + 0.15, top + 0.3, 0, '#c8c4ba');
      /* stair penthouse with a red cross, clear of the helipad (|x|,|z| < 9) */
      rb.box(6, 3, 5, 18, top + 1.5, -15, '#ddd9cf');
      rb.box(6.4, 0.2, 5.4, 18, top + 3.1, -15, '#c8c4ba');
      rb.box(1.2, 2.2, 0.12, 18, top + 1.1, -12.44, '#4a5560');
      rb.quadN(18, top + 2.1, -12.43, 1, 0, 0, 0, 1, 0, 0.5, 1.6, 0, 0, 1, new THREE.Color('#c0281c'));
      rb.quadN(18, top + 2.1, -12.43, 1, 0, 0, 0, 1, 0, 1.6, 0.5, 0, 0, 1, new THREE.Color('#c0281c'));
      reg.parts.push({ kind: 'roof', building: 'hospital', floor: 6, bay: -1,
        x: 18, y: top, z: -15 });
      [[-15, -10], [12, 8]].forEach(function (p) {
        rb.box(3, 1.2, 2, p[0], top + 0.6, p[1], '#b8b4a8');
        rb.box(2.4, 0.08, 1.6, p[0], top + 1.24, p[1], '#3a3f45');
      });
      [[-24, -20], [24, -20], [-24, 20], [24, 20]].forEach(function (p) {
        rb.box(0.5, 0.9, 0.5, p[0], top + 0.45, p[1], '#9a968c');
        rb.box(0.7, 0.12, 0.7, p[0], top + 0.96, p[1], '#7a766c');
      });
      /* windsock by the helipad corner */
      rb.box(0.08, 3, 0.08, -12, top + 1.5, 12, '#d8d4ca');
      rb.box(0.4, 0.4, 1.4, -12, top + 2.9, 12.8, '#e07b39');
    });
  }

  /* ---- clinic: 18 x 14, walls 7, two storeys, pale walls ---- */
  function clinicDetail(obj) {
    assemble(obj, 'clinic', 0.29, function (fb, gb, rb, reg) {
      var W = 18, D = 14, H = 7, bay = 3.2;
      var faces = [
        { nx: 1, nz: 0, hw: W / 2, hd: D / 2, w: D, skip: function (along) {
          /* door, its canopy and the red cross own the middle */
          return Math.abs(along) <= 2.5;
        } },
        { nx: -1, nz: 0, hw: W / 2, hd: D / 2, w: D },
        { nx: 0, nz: 1, hw: W / 2, hd: D / 2, w: W },
        { nx: 0, nz: -1, hw: W / 2, hd: D / 2, w: W }
      ];
      faces.forEach(function (face) {
        windowGrid(fb, gb, face, face.w, H, bay,
          { frame: '#ffffff', sill: '#d8d4c8', glass: '#3a4a5a', skip: face.skip },
          reg, 'clinic');
      });
      /* storey line, skipping the entrance canopy on +X */
      faces.forEach(function (face) {
        if (face.nx === 1) {
          [-1, 1].forEach(function (s) {
            wallBox(fb, face, s * 4.8, 3.41, 4.4, 0.18, 0.14, 0, '#e2dfd6');
          });
          return;
        }
        wallBox(fb, face, 0, 3.41, face.w, 0.18, 0.14, 0, '#e2dfd6');
      });
      /* canopy fascia with a white cross, facing +X */
      fb.box(0.12, 0.5, 3.6, W / 2 + 2.26, 3.3, 0, '#155468');
      fb.quadN(W / 2 + 2.33, 3.3, 0, 0, 0, -1, 0, 1, 0, 0.16, 0.34, 1, 0, 0, new THREE.Color('#ffffff'));
      fb.quadN(W / 2 + 2.33, 3.3, 0, 0, 0, -1, 0, 1, 0, 0.34, 0.16, 1, 0, 0, new THREE.Color('#ffffff'));
      /* roof: parapet lip, one HVAC, a vent */
      var top = H + 0.5;
      rb.box(W + 0.2, 0.4, 0.24, 0, top + 0.2, (D + 0.4) / 2 - 0.12, '#c8c4b8');
      rb.box(W + 0.2, 0.4, 0.24, 0, top + 0.2, -(D + 0.4) / 2 + 0.12, '#c8c4b8');
      rb.box(0.24, 0.4, D + 0.2, (W + 0.4) / 2 - 0.12, top + 0.2, 0, '#c8c4b8');
      rb.box(0.24, 0.4, D + 0.2, -(W + 0.4) / 2 + 0.12, top + 0.2, 0, '#c8c4b8');
      rb.box(2, 1, 1.6, -4, top + 0.5, -3, '#b8b4a8');
      rb.box(1.6, 0.08, 1.2, -4, top + 1.04, -3, '#3a3f45');
      rb.box(0.4, 0.8, 0.4, 5, top + 0.4, 4, '#9a968c');
    });
  }

  /* ---- station: 28 x 22, walls 9, three storeys, platform on +X ---- */
  function stationDetail(obj) {
    assemble(obj, 'station', 0.55, function (fb, gb, rb, reg) {
      var W = 28, D = 22, H = 9, bay = 3.5;
      var faces = [
        { nx: 1, nz: 0, hw: W / 2, hd: D / 2, w: D, skip: function (along, yc, i, j) {
          /* row 1 sits behind the platform canopy and its sign;
           * the door (row 0) and the clock (row 2) own the middle */
          if (j === 1) return true;
          return Math.abs(along) < 2.2;
        } },
        { nx: -1, nz: 0, hw: W / 2, hd: D / 2, w: D },
        { nx: 0, nz: 1, hw: W / 2, hd: D / 2, w: W },
        { nx: 0, nz: -1, hw: W / 2, hd: D / 2, w: W }
      ];
      faces.forEach(function (face) {
        windowGrid(fb, gb, face, face.w, H, bay,
          { frame: '#f5f0e0', sill: '#b8a888', glass: '#3a4a5a', skip: face.skip },
          reg, 'station');
      });
      /* storey lines; on +X the door head and the sign own the middle */
      [3, 6].forEach(function (y) {
        faces.forEach(function (face) {
          if (face.nx === 1) {
            var half = y === 3 ? 1.6 : 4.5;
            [-1, 1].forEach(function (s) {
              var w = D / 2 - half;
              wallBox(fb, face, s * (half + w / 2), y - 0.09, w, 0.18, 0.14, 0, '#c9b896');
            });
            return;
          }
          wallBox(fb, face, 0, y - 0.09, face.w, 0.18, 0.14, 0, '#c9b896');
        });
      });
      /* platform furniture, full band only: canopy valance, lamps, benches */
      fb.box(0.1, 0.35, D - 4, W / 2 + 5, 4.32, 0, '#7a6a4a');
      [-6, 6].forEach(function (z) {
        fb.box(0.1, 3.5, 0.1, W / 2 + 3.5, 2.05, z, '#5a4a3a');
        fb.box(0.5, 0.25, 0.3, W / 2 + 3.5, 3.9, z, '#5a4a3a');
        fb.box(0.4, 0.12, 0.22, W / 2 + 3.5, 3.78, z, '#f5f0e0');
      });
      [-4, 4].forEach(function (z) {
        fb.box(1.8, 0.08, 0.5, W / 2 + 2.3, 0.75, z, '#6a4a2a');
        fb.box(1.8, 0.5, 0.08, W / 2 + 2.3, 0.83, z + (z > 0 ? 0.21 : -0.21), '#6a4a2a');
        [-0.8, 0.8].forEach(function (dx) {
          fb.box(0.08, 0.45, 0.4, W / 2 + 2.3 + dx, 0.3, z, '#4a3a2a');
        });
      });
      /* roof: parapet around the main block, chimneys, vents */
      var top = H + 0.5;
      rb.box(W + 0.3, 0.5, 0.26, 0, top + 0.25, (D + 0.6) / 2 - 0.13, '#8a7a5a');
      rb.box(W + 0.3, 0.5, 0.26, 0, top + 0.25, -(D + 0.6) / 2 + 0.13, '#8a7a5a');
      rb.box(0.26, 0.5, D + 0.3, (W + 0.6) / 2 - 0.13, top + 0.25, 0, '#8a7a5a');
      rb.box(0.26, 0.5, D + 0.3, -(W + 0.6) / 2 + 0.13, top + 0.25, 0, '#8a7a5a');
      [-10, 10].forEach(function (x) {
        rb.box(0.8, 1.6, 0.8, x, top + 0.8, -6, '#8a7a5a');
        rb.box(1.0, 0.15, 1.0, x, top + 1.67, -6, '#6a5a3a');
      });
      rb.box(0.5, 0.7, 0.5, 6, top + 0.35, 6, '#9a968c');
    });
  }

  /* ---- airport hangar: 25 x 18, walls 7, barrel roof ---- */
  function hangarDetail(obj) {
    assemble(obj, 'airportHangar', 0.55, function (fb, gb, rb, reg) {
      var W = 25, D = 18, H = 7, bay = 4;
      var faces = [
        { nx: 0, nz: 1, hw: W / 2, hd: D / 2, w: W, skip: function (along) {
          /* the ribbed door (16 m) and the HANGAR sign own the middle */
          return Math.abs(along) < 8.5;
        } },
        { nx: 0, nz: -1, hw: W / 2, hd: D / 2, w: W },
        { nx: 1, nz: 0, hw: W / 2, hd: D / 2, w: D },
        { nx: -1, nz: 0, hw: W / 2, hd: D / 2, w: D }
      ];
      faces.forEach(function (face) {
        windowGrid(fb, gb, face, face.w, H, bay,
          { frame: '#c8ccd0', sill: '#9aa0a8', glass: '#4a5a6a', skip: face.skip },
          reg, 'airportHangar');
      });
      /* wall ribs on the three plain faces, full and mid bands */
      var ribFaces = [faces[1], faces[2], faces[3]];
      [fb, rb].forEach(function (b) {
        ribFaces.forEach(function (face) {
          for (var along = -face.w / 2 + 1.2; along <= face.w / 2 - 1.2; along += 2.4) {
            if (face.nx === -1 && Math.abs(along - 5.4) < 1.0) continue; /* personnel door */
            wallBox(b, face, along, 0, 0.14, H, 0.10, 0, '#9aa0a8');
          }
        });
      });
      /* personnel door on -X, between two window columns */
      var doorFace = faces[3];
      wallBox(fb, doorFace, 5.4, 0, 1.2, 2.4, 0.12, 0.02, '#4a5260');
      wallBox(fb, doorFace, 5.4, 2.4, 1.5, 0.12, 0.16, 0.02, '#c8ccd0');
      wallBox(fb, doorFace, 5.4, 2.62, 0.3, 0.15, 0.2, 0.1, '#f5f0e0');
      reg.parts.push({ kind: 'entrance', building: 'airportHangar', floor: 0,
        bay: -1, x: -W / 2, y: 0, z: 5.4 });
      /* roof: eave trim and two vent cups on the barrel's crown */
      var R = W / 2 + 0.4, crown = H + R;
      rb.box(0.3, 0.3, D + 0.8, R, H + 0.15, 0, '#7a8088');
      rb.box(0.3, 0.3, D + 0.8, -R, H + 0.15, 0, '#7a8088');
      [-5, 5].forEach(function (z) {
        rb.box(0.9, 0.7, 0.9, 0, crown + 0.35, z, '#8a9098');
        rb.box(1.1, 0.15, 1.1, 0, crown + 0.77, z, '#6a7078');
      });
    });
  }

  /* ---- airport terminal: 20 x 15, walls 6, pale, entrance on -X ---- */
  function terminalDetail(obj) {
    assemble(obj, 'airport-terminal', 0.29, function (fb, gb, rb, reg) {
      var W = 20, D = 15, H = 6, bay = 5;
      var faces = [
        { nx: -1, nz: 0, hw: W / 2, hd: D / 2, w: D, skip: function () {
          /* door, framed windows, canopy and sign already own -X */
          return true;
        } },
        { nx: 1, nz: 0, hw: W / 2, hd: D / 2, w: D },
        { nx: 0, nz: 1, hw: W / 2, hd: D / 2, w: W },
        { nx: 0, nz: -1, hw: W / 2, hd: D / 2, w: W }
      ];
      faces.forEach(function (face) {
        windowGrid(fb, gb, face, face.w, H, bay,
          { frame: '#f0ece0', sill: '#b8b4a8', glass: '#3a4a5a', skip: face.skip },
          reg, 'airport-terminal');
      });
      /* entrance canopy trim: fascia, column bases, downlights */
      fb.box(0.12, 0.35, 5.2, -W / 2 - 2.26, 3.42, 0, '#8a867c');
      [-2, 2].forEach(function (z) {
        fb.box(0.35, 0.25, 0.35, -W / 2 - 2.05, 0.125, z, '#9a968c');
        fb.box(0.3, 0.06, 0.3, -W / 2 - 1.2, 3.31, z * 0.75, '#f5f0e0');
      });
      /* roof: HVAC, vent, hatch — inside the parapet ring */
      var top = H + 0.3;
      [[-4, -3], [5, 3]].forEach(function (p) {
        rb.box(2.4, 1, 1.8, p[0], top + 0.5, p[1], '#b8b4a8');
        rb.box(1.9, 0.08, 1.4, p[0], top + 1.04, p[1], '#3a3f45');
      });
      rb.box(0.3, 1.2, 0.3, 8, top + 0.6, -5, '#9a968c');
      rb.box(1.2, 0.25, 1.2, 0, top + 0.12, 5, '#8a867c');
    });
  }

  /* ---- control tower: shaft r=3, glazed cab 9.25..11.25 ---- */
  function towerDetail(obj) {
    assemble(obj, 'control-tower', 0.29, function (fb, gb, rb, reg) {
      /* shaft fins, below the cab floor ring (y 9) */
      for (var i = 0; i < 8; i++) {
        var a = (i / 8) * Math.PI * 2;
        fb.box(0.3, 8.4, 0.12, Math.cos(a) * 3.05, 4.6, Math.sin(a) * 3.05,
          '#c8c4b8', -a);
      }
      /* entrance canopy on -X over the door (door top 2.4) */
      fb.box(1.8, 0.14, 2.6, -3.9, 2.67, 0, '#8a867c');
      [-1.1, 1.1].forEach(function (z) {
        fb.box(0.06, 2.6, 0.06, -4.6, 1.3, z, '#5a5f66');
      });
      /* cab floor ring trim, just under the glazing */
      for (var k = 0; k < 8; k++) {
        var b = ((k + 0.5) / 8) * Math.PI * 2;
        fb.box(0.18, 0.25, 0.9, Math.cos(b) * 3.28, 9.12, Math.sin(b) * 3.28,
          '#8a867c', -b);
      }
      /* two dishes on the roof disc (top 11.55), clear of mast and beacon */
      [[1.7, -0.9], [-1.7, 0.9]].forEach(function (p) {
        rb.box(0.07, 0.5, 0.07, p[0], 11.8, p[1], '#5a5f66');
        rb.box(0.7, 0.1, 0.7, p[0], 12.1, p[1], '#d9d5c8', 0.5);
      });
      reg.parts.push({ kind: 'roof', building: 'control-tower', floor: 2,
        bay: -1, x: 0, y: 11.55, z: 0 });
    });
  }

  /* ---- army bunker: portal frame at the trench mouth (z = 17) ---- */
  function bunkerDetail(obj) {
    assemble(obj, 'army-bunker', 0.55, function (fb, gb, rb, reg) {
      /* the porch opens onto the trench at z 17, x +/-1.7, 2.9 high;
       * the working door leaves belong to js/army-bunker.js — frame only */
      fb.box(0.4, 3.4, 0.6, -1.95, 1.7, 17.0, '#4a4f55');
      fb.box(0.4, 3.4, 0.6, 1.95, 1.7, 17.0, '#4a4f55');
      fb.box(4.7, 0.5, 0.6, 0, 3.15, 17.0, '#4a4f55');
      /* warning stripes on a board beside the portal */
      fb.box(0.08, 0.9, 0.5, 2.6, 1.9, 16.85, '#d9b23a');
      for (var i = 0; i < 3; i++) {
        fb.box(0.09, 0.15, 0.5, 2.6, 1.95 + i * 0.25, 16.85, '#2a2a2a');
      }
      /* caged lamps above the lintel, lenses toward the trench (+Z) */
      [-1.2, 1.2].forEach(function (x) {
        fb.box(0.25, 0.2, 0.3, x, 3.55, 17.05, '#3a3f45');
        fb.quadN(x, 3.62, 17.21, 1, 0, 0, 0, 1, 0, 0.18, 0.14, 0, 0, 1,
          new THREE.Color('#f5e6c0'));
      });
      reg.parts.push({ kind: 'entrance', building: 'army-bunker', floor: 0,
        bay: -1, x: 0, y: 0, z: 17 });
    });
  }

  /* ---- wrapping the live constructors ---- */
  function wrap(owner, key, detail) {
    if (!owner || typeof owner[key] !== 'function') return false;
    var orig = owner[key];
    owner[key] = function () {
      var obj = orig.apply(this, arguments);
      if (obj) {
        try { detail(obj); } catch (e) { /* the plain building still stands */ }
      }
      return obj;
    };
    return true;
  }

  var INVENTORY = [
    { name: 'hospital', category: 'civic', factory: 'buildings.hospital' },
    { name: 'clinic', category: 'civic', factory: 'buildings.clinic' },
    { name: 'station', category: 'transport', factory: 'buildings.station' },
    { name: 'airportHangar', category: 'transport', factory: 'buildings.airportHangar' },
    { name: 'airport-terminal', category: 'transport', factory: 'airport.terminal' },
    { name: 'control-tower', category: 'transport', factory: 'airport.controlTower' },
    { name: 'army-bunker', category: 'military', factory: 'armyBunker.build' }
  ];

  wrapSetNight();
  var wrapped = [];
  if (RC.models.buildings) {
    [['hospital', hospitalDetail], ['clinic', clinicDetail],
      ['station', stationDetail], ['airportHangar', hangarDetail]
    ].forEach(function (pair) {
      if (wrap(RC.models.buildings, pair[0], pair[1])) wrapped.push('buildings.' + pair[0]);
    });
  }
  if (RC.models.airport) {
    if (wrap(RC.models.airport, 'terminal', terminalDetail)) wrapped.push('airport.terminal');
    if (wrap(RC.models.airport, 'controlTower', towerDetail)) wrapped.push('airport.controlTower');
  }
  if (RC.models.armyBunker && wrap(RC.models.armyBunker, 'build', bunkerDetail)) {
    wrapped.push('armyBunker.build');
  }

  return {
    inventory: INVENTORY,
    wrapped: wrapped,
    floors: function (name) { return FLOORS[name] || null; },
    windows: function (name) { return registry[name] ? registry[name].windows : []; },
    parts: function (name) { return registry[name] ? registry[name].parts : []; }
  };
})();
