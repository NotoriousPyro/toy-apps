/* Real Car — js/models/street-ironwork.js: cast-iron manhole covers set
 * into the asphalt, slotted drain grates in the gutter and the inlet
 * slot in the kerb face behind each grate.
 * Classic script; defines window.RC.models.streetIronwork. Needs
 * THREE, RC.roadProfile and RC.roadMesh when build() is called.
 *
 *   layout(opts)  where everything goes: {covers, inlets}. Pure data.
 *                 opts = {graph, patchHalf(id), laneOffset, marks,
 *                 hash(n)}. A cover is {x, y, z, rot, edge, d, lat};
 *                 an inlet is {x, y, z, edge, d, lat, side, grade, fall,
 *                 low, kerb}. y is the drawn road surface at that point,
 *                 grade the road's rise per metre towards edge[1] there,
 *                 fall the {x, z} way water runs along the gutter (null
 *                 on the level), low true where water collects.
 *   build(opts)   {group, covers, inlets}; the last layout also stays
 *                 in .covers and .inlets for other road work.
 *
 * Everything shares one material and one atlas (colour and relief), and
 * each kind is a single mesh.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.streetIronwork = (function () {
  'use strict';

  var COVER_R = 0.40;                  /* frame included */
  var GRATE_L = 0.90, GRATE_W = 0.44;  /* along and across the road */
  var GRATE_IN = 0.23;                 /* grate centre inside the kerb */
  var SLOT_H = 0.085;                  /* opening in the kerb face */
  var LIFT = 0.004;                    /* above the asphalt: flush */
  var GRATE_LIFT = 0.014;              /* over the edge line, which ends here */
  var ATLAS_W = 512, ATLAS_H = 256;

  var api = { covers: [], inlets: [], layout: layout, build: build };
  var material = null;

  function layout(opts) {
    var P = RC.roadProfile, graph = opts.graph, hash = opts.hash;
    var marks = opts.marks || [], covers = [], inlets = [];

    function clearOfPaint(x, z, r) {
      for (var i = 0; i < marks.length; i++) {
        var dx = marks[i].x - x, dz = marks[i].z - z;
        if (dx * dx + dz * dz < r * r) return false;
      }
      return true;
    }
    /* a dropped kerb at a crossing or a drive has no face for a drain */
    function fullKerb(s, d, side) {
      var roads = RC.roads;
      if (!roads || !roads.sidewalkTop) return true;
      for (var k = -1; k <= 1; k++) {
        var at = d + k * GRATE_L / 2, lat = side * (s.halfW + 0.1);
        if (roads.sidewalkTop(s.ax + s.ux * at + s.nx * lat,
          s.az + s.uz * at + s.nz * lat) < roads.sidewalkHeight - 0.005) return false;
      }
      return true;
    }
    function point(s, d, lat) {
      return {
        x: s.ax + s.ux * d + s.nx * lat, z: s.az + s.uz * d + s.nz * lat,
        y: RC.roadMesh.surfaceY(s, d, lat), d: d, lat: lat, edge: s.edge
      };
    }

    function drain(s, d, side, low) {
      var kerb = s.cls !== 'country';
      /* with no kerb to stand against, wholly on the asphalt */
      var p = point(s, d, side * (s.halfW - GRATE_IN - (kerb ? 0 : 0.2)));
      if (!clearOfPaint(p.x, p.z, 3) || (kerb && !fullKerb(s, d, side))) return;
      p.side = side;
      p.low = low;
      p.kerb = kerb;
      p.grade = (P.centerHeight(s, d + 0.5) - P.centerHeight(s, d - 0.5));
      var way = Math.abs(p.grade) < 0.002 ? 0 : p.grade > 0 ? -1 : 1;
      p.fall = way ? { x: s.ux * way, z: s.uz * way } : null;
      inlets.push(p);
    }

    for (var ei = 0; ei < graph.edges.length; ei++) {
      var e = graph.edges[ei];
      if (e.class !== 'street' && e.class !== 'arterial') continue;
      var s = P.segmentFor(e.a, e.b);
      if (!s) continue;
      var from = opts.patchHalf(e.a), to = s.len - opts.patchHalf(e.b);
      if (to - from < 14) continue;
      /* a hump sheds its water to both its feet */
      var feet = s.bumpA > 0 ? [Math.max(from + 2, s.flat + 1.5),
        Math.min(to - 2, s.len - s.flat - 1.5)] : [];

      for (var d = from + 8 + hash(ei * 3 + 1) * 16; d < to - 8;
        d += 24 + hash(ei * 13 + Math.floor((d - from) * 3)) * 22) {
        var lat = (hash(ei * 7 + Math.floor((d - from) * 5)) < 0.5 ? -1 : 1) * opts.laneOffset;
        var c = point(s, d, lat);
        if (!clearOfPaint(c.x, c.z, 2.5)) continue;
        c.rot = hash(ei * 11 + Math.floor((d - from) * 7)) * Math.PI * 2;
        covers.push(c);
      }

      for (var side = -1; side <= 1; side += 2) {
        feet.forEach(function (foot) { drain(s, foot, side, true); });
        for (var g = from + 4 + hash(ei * 17 + side) * 5; g < to - 3;
          g += 26 + hash(ei * 19 + side + Math.floor(g)) * 10) {
          if (feet.some(function (f) { return Math.abs(f - g) < 8; })) continue;
          drain(s, g, side, false);
        }
      }
    }
    /* the dips out of town: a pair of gullies at the bottom of each */
    graph.edges.forEach(function (e) {
      var s = e.class === 'country' && P.segmentFor(e.a, e.b);
      if (!s || s.bumpA >= 0) return;
      for (var side = -1; side <= 1; side += 2) drain(s, s.len / 2, side, true);
    });

    return { covers: covers, inlets: inlets };
  }

  /* ---------------- atlas: cover | grate over kerb slot ------------ */

  function noise(x, y) {
    var n = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  /* Each painter returns [grey, relief]: sRGB tone and height 0..1. */
  function coverTexel(x, z) {
    var r = Math.sqrt(x * x + z * z) * COVER_R, a = Math.atan2(z, x);
    if (r > 0.385) return [38, 0.2];                       /* joint in the asphalt */
    if (r > 0.330) {                                       /* frame ring */
      var b = (((a / (Math.PI / 2)) % 1) + 1) % 1;
      var off = Math.hypot((b - 0.5) * (Math.PI / 2) * 0.357, r - 0.357);
      if (off < 0.009) return [off < 0.004 ? 52 : 128, off < 0.004 ? 0.45 : 0.95]; /* bolts */
      return [96, 0.72];
    }
    if (r > 0.315) return [22, 0.05];                      /* seam round the lid */
    if (r > 0.285) return [102, 0.75];
    if (r > 0.270) return [52, 0.35];
    var px = x * COVER_R, pz = z * COVER_R;
    /* two lifting slots, each with its bar */
    if (Math.abs(Math.abs(pz) - 0.215) < 0.022 && Math.abs(px) < 0.05) {
      return Math.abs(px) < 0.008 ? [92, 0.6] : [14, 0];
    }
    if (r < 0.095) {                                       /* centre boss */
      if (r > 0.078) return [108, 0.8];
      return Math.abs((((pz + 1) / 0.032) % 1) - 0.5) < 0.22 && Math.abs(px) < 0.052
        ? [112, 0.85] : [60, 0.4];
    }
    /* tread: rows of raised studs set on the diagonal */
    var u = (px + pz) / 0.062, v = (px - pz) / 0.062;
    var fu = Math.abs(u - Math.floor(u) - 0.5), fv = Math.abs(v - Math.floor(v) - 0.5);
    return fu < 0.31 && fv < 0.31 ? [94, 0.7] : [50, 0.3];
  }

  function grateTexel(x, z) {                              /* metres from centre */
    var ex = GRATE_L / 2 - Math.abs(x), ez = GRATE_W / 2 - Math.abs(z);
    var edge = Math.min(ex, ez);
    if (edge < 0.012) return [36, 0.2];
    if (edge < 0.055) {
      var bolt = Math.hypot(ex - 0.034, ez - 0.034);
      return bolt < 0.012 ? [bolt < 0.005 ? 48 : 125, 0.9] : [94, 0.72];
    }
    var f = (((x + GRATE_L / 2 - 0.055) / 0.0878) % 1 + 1) % 1;
    if (f < 0.42 || Math.abs(z) < 0.012) return [f < 0.07 ? 128 : 100, 0.72];
    /* down the hole: one wall catches a little light, then black */
    var wall = f < 0.58 ? 30 : 9;
    return [Math.max(5, wall - (z + GRATE_W / 2) * 14), f < 0.58 ? 0.25 : 0];
  }

  function slotTexel(x, y) {            /* x along from centre, y 0..1 up */
    if (Math.abs(x) > GRATE_L / 2 - 0.04 || y > 0.8 || y < 0.1) {
      return [y > 0.86 || y < 0.05 ? 70 : 100, 0.75];
    }
    if (Math.abs(Math.abs(x) - 0.14) < 0.012) return [72, 0.55];
    return [6 + (1 - y) * 20, 0];
  }

  function atlas() {
    var color = new Uint8Array(ATLAS_W * ATLAS_H * 4);
    var relief = new Float32Array(ATLAS_W * ATLAS_H);
    var x, y;
    for (y = 0; y < ATLAS_H; y++) {
      for (x = 0; x < ATLAS_W; x++) {
        var t;
        if (x < 256) t = coverTexel((x + 0.5) / 128 - 1, (y + 0.5) / 128 - 1);
        else if (y < 128) {
          t = grateTexel(((x - 256 + 0.5) / 256 - 0.5) * GRATE_L,
            ((y + 0.5) / 128 - 0.5) * GRATE_W);
        } else {
          t = slotTexel(((x - 256 + 0.5) / 256 - 0.5) * GRATE_L, (y - 128 + 0.5) / 128);
        }
        var i = y * ATLAS_W + x;
        var grain = t[0] > 20 ? (noise(x, y) - 0.5) * 16 + (noise(x >> 4, y >> 4) - 0.5) * 18 : 0;
        var rust = t[0] > 30 ? noise((x >> 3) + 91, (y >> 3) + 17) * 9 : 0;
        color[i * 4] = Math.max(0, Math.min(255, t[0] + grain + rust));
        color[i * 4 + 1] = Math.max(0, Math.min(255, t[0] + grain));
        color[i * 4 + 2] = Math.max(0, Math.min(255, t[0] + grain - rust * 0.5));
        color[i * 4 + 3] = 255;
        relief[i] = t[1];
      }
    }
    var normal = new Uint8Array(ATLAS_W * ATLAS_H * 4);
    for (y = 0; y < ATLAS_H; y++) {
      for (x = 0; x < ATLAS_W; x++) {
        var k = y * ATLAS_W + x;
        var gx = relief[k + (x < ATLAS_W - 1 ? 1 : 0)] - relief[k - (x > 0 ? 1 : 0)];
        var gy = relief[k + (y < ATLAS_H - 1 ? ATLAS_W : 0)] - relief[k - (y > 0 ? ATLAS_W : 0)];
        var nx = -gx * 1.4, ny = -gy * 1.4, len = Math.sqrt(nx * nx + ny * ny + 1);
        normal[k * 4] = (nx / len * 0.5 + 0.5) * 255;
        normal[k * 4 + 1] = (ny / len * 0.5 + 0.5) * 255;
        normal[k * 4 + 2] = (1 / len * 0.5 + 0.5) * 255;
        normal[k * 4 + 3] = 255;
      }
    }
    return { color: color, normal: normal };
  }

  /* mipmapped and anisotropic, so thin slots do not shimmer far away */
  function texture(data, srgb) {
    var t = new THREE.DataTexture(data, ATLAS_W, ATLAS_H, THREE.RGBAFormat);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  }

  function sharedMaterial() {
    if (material) return material;
    var a = atlas();
    material = new THREE.MeshStandardMaterial({
      map: texture(a.color, true), normalMap: texture(a.normal, false),
      roughness: 0.55, metalness: 0.35,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
    });
    return material;
  }

  /* ---------------- geometry --------------------------------------- */

  /* A grid of cols x rows quads; at(u, v) gives [x, y, z, s, t]. */
  function sheet(out, cols, rows, at, flip) {
    for (var i = 0; i < cols; i++) {
      for (var j = 0; j < rows; j++) {
        var q = [at(i / cols, j / rows), at((i + 1) / cols, j / rows),
          at((i + 1) / cols, (j + 1) / rows), at(i / cols, (j + 1) / rows)];
        var order = flip ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        for (var k = 0; k < 6; k++) {
          var v = q[order[k]];
          out.pos.push(v[0], v[1], v[2]);
          out.uv.push(v[3], v[4]);
        }
      }
    }
  }

  function mesh(out, name) {
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
    geo.computeVertexNormals();
    var m = new THREE.Mesh(geo, sharedMaterial());
    m.name = name;
    m.receiveShadow = true;
    return m;
  }

  function build(opts) {
    var P = RC.roadProfile, M = RC.roadMesh, found = layout(opts);
    var covers = { pos: [], uv: [] }, drains = { pos: [], uv: [] };

    found.covers.forEach(function (c) {
      var s = P.segmentFor(c.edge[0], c.edge[1]);
      /* u runs round, v runs out from the middle */
      sheet(covers, 24, 2, function (u, v) {
        var a = u * Math.PI * 2, r = v * COVER_R;
        var x = Math.cos(a) * r, z = Math.sin(a) * r;
        var d = c.d + x * s.ux + z * s.uz, lat = c.lat + x * s.nx + z * s.nz;
        var tx = Math.cos(a - c.rot) * v, tz = Math.sin(a - c.rot) * v;
        return [c.x + x, M.surfaceY(s, d, lat) + LIFT, c.z + z,
          (tx + 1) / 4, (tz + 1) / 2];
      }, true);
    });

    found.inlets.forEach(function (p) {
      var s = P.segmentFor(p.edge[0], p.edge[1]);
      sheet(drains, 4, 2, function (u, v) {
        var d = p.d + (u - 0.5) * GRATE_L, lat = p.lat + (v - 0.5) * GRATE_W;
        return [s.ax + s.ux * d + s.nx * lat,
          M.surfaceY(s, d, lat) + GRATE_LIFT,
          s.az + s.uz * d + s.nz * lat, 0.5 + u / 2, v / 2];
      }, false);
      if (!p.kerb) return;
      /* the opening in the kerb face, turned to the carriageway */
      var face = p.side * (s.halfW - 0.004);
      sheet(drains, 4, 1, function (u, v) {
        var d = p.d + (u - 0.5) * GRATE_L;
        return [s.ax + s.ux * d + s.nx * face,
          M.surfaceY(s, d, face) + LIFT + v * SLOT_H,
          s.az + s.uz * d + s.nz * face, 0.5 + u / 2, 0.5 + v / 2];
      }, p.side < 0);
    });

    var group = new THREE.Group();
    group.name = 'street-ironwork';
    /* already at the road's height: RC.roadMesh.drape must leave it be */
    group.userData.profileShaped = true;
    group.add(mesh(covers, 'manholes'), mesh(drains, 'manholes-drains'));
    api.covers = found.covers;
    api.inlets = found.inlets;
    return { group: group, covers: found.covers, inlets: found.inlets };
  }

  return api;
})();
