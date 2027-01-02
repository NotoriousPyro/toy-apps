/* Real Car — js/world/road-details.js: where pipes and cables were dug up,
 * the road was filled again with newer asphalt and the joint sealed with
 * tar: a square round some manholes, a narrow trench from others to the
 * gutter. Everything lies on the drawn road mesh, inside one lane, clear of
 * the painted marks.
 *
 * RC.roadDetails = { build(opts) -> { mesh, cuts } }
 *   opts = { covers (from RC.models.streetIronwork), marks, hash(n) }
 *   a cut is { edge, d0, d1, lat0, lat1 }
 *
 * Classic script; needs THREE, RC.roadProfile and RC.roadMesh when built.
 */
window.RC = window.RC || {};
RC.roadDetails = (function () {
  'use strict';

  var HOLE = 0.40;                  /* the manhole's frame */
  var SEAL = 0.035;                 /* tar along the joint */
  var LIFT = 0.003;                 /* under the iron's 4 mm */
  var STEP = 0.3;
  var COLLAR = 0.58;                /* half the square a trench starts from */

  function build(opts) {
    var P = RC.roadProfile, M = RC.roadMesh;
    var marks = opts.marks || [], cuts = [];
    var pos = [], uv = [], colour = [], index = [];

    function vertex(s, d, lat, tone) {
      var x = s.ax + s.ux * d + s.nx * lat, z = s.az + s.uz * d + s.nz * lat;
      pos.push(x, M.surfaceY(s, d, lat) + LIFT, z);
      uv.push(x / 8, z / 8);
      colour.push(tone, tone, tone);
      return pos.length / 3 - 1;
    }
    /* a strip of quads between two rows of [d, lat] of the same length;
       up is the side it is seen from, whichever way the rows run */
    function strip(s, a, b, tone) {
      var first = null;
      for (var i = 0; i < a.length; i++) {
        var p = vertex(s, a[i][0], a[i][1], tone), q = vertex(s, b[i][0], b[i][1], tone);
        if (first !== null) {
          [[first, first + 1, q], [first, q, p]].forEach(function (t) {
            var ax = pos[t[1] * 3] - pos[t[0] * 3], az = pos[t[1] * 3 + 2] - pos[t[0] * 3 + 2];
            var bx = pos[t[2] * 3] - pos[t[0] * 3], bz = pos[t[2] * 3 + 2] - pos[t[0] * 3 + 2];
            if (az * bx - ax * bz < 0) t.reverse();
            index.push(t[0], t[1], t[2]);
          });
        }
        first = p;
      }
    }
    function line(from, to) {
      var n = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / STEP));
      var out = [];
      for (var i = 0; i <= n; i++) {
        out.push([from[0] + (to[0] - from[0]) * i / n, from[1] + (to[1] - from[1]) * i / n]);
      }
      return out;
    }
    /* corners of a cut, round once and back to the first */
    function box(d0, d1, lat0, lat1) {
      return [[d0, lat0], [d1, lat0], [d1, lat1], [d0, lat1], [d0, lat0]];
    }
    function seal(s, d0, d1, lat0, lat1) {
      var outer = box(d0, d1, lat0, lat1);
      var inner = box(d0 + SEAL, d1 - SEAL, lat0 + SEAL, lat1 - SEAL);
      for (var k = 0; k < 4; k++) {
        var a = line(outer[k], outer[k + 1]), n = a.length - 1, b = [];
        for (var i = 0; i <= n; i++) {
          b.push([inner[k][0] + (inner[k + 1][0] - inner[k][0]) * i / n,
            inner[k][1] + (inner[k + 1][1] - inner[k][1]) * i / n]);
        }
        strip(s, a, b, 0.22);
      }
    }
    function clear(s, d0, d1, lat) {
      for (var d = d0; d <= d1 + 1.5; d += 1.5) {
        var at = Math.min(d, d1);
        var x = s.ax + s.ux * at + s.nx * lat, z = s.az + s.uz * at + s.nz * lat;
        for (var i = 0; i < marks.length; i++) {
          if (Math.hypot(marks[i].x - x, marks[i].z - z) < 3) return false;
        }
      }
      return true;
    }

    /* round the manhole: from the circle of its frame out to the square */
    function square(s, c, halfD, halfLat) {
      var rim = [], edge = [], n = 48;
      for (var i = 0; i <= n; i++) {
        var a = i / n * Math.PI * 2, x = Math.cos(a), y = Math.sin(a);
        var out = Math.min((halfD - SEAL) / Math.abs(x || 1e-9), (halfLat - SEAL) / Math.abs(y || 1e-9));
        rim.push([c.d + x * HOLE, c.lat + y * HOLE]);
        edge.push([c.d + x * out, c.lat + y * out]);
      }
      strip(s, rim, edge, 0.62);
      seal(s, c.d - halfD, c.d + halfD, c.lat - halfLat, c.lat + halfLat);
    }
    /* from the square round the manhole to near the gutter, short of the
       edge line */
    function trench(s, c, wide) {
      var side = Math.sign(c.lat);
      var from = c.lat + side * (COLLAR - SEAL), to = side * (s.halfW - 0.65);
      var lat0 = Math.min(from, to), lat1 = Math.max(from, to);
      var a = line([c.d - wide + SEAL, lat0], [c.d - wide + SEAL, lat1]);
      var b = line([c.d + wide - SEAL, lat0], [c.d + wide - SEAL, lat1]);
      strip(s, a, b, 0.62);
      seal(s, c.d - wide, c.d + wide, lat0, lat1);
      return [lat0, lat1];
    }

    opts.covers.forEach(function (c, i) {
      var s = P.segmentFor(c.edge[0], c.edge[1]), pick = opts.hash(i * 29 + 5);
      if (pick >= 0.7) return;
      if (pick < 0.4) {
        var halfD = 0.65 + opts.hash(i * 31 + 2) * 0.5, halfLat = 0.6 + opts.hash(i * 37 + 3) * 0.25;
        if (!clear(s, c.d - halfD, c.d + halfD, c.lat)) return;
        square(s, c, halfD, halfLat);
        cuts.push({ edge: c.edge, d0: c.d - halfD, d1: c.d + halfD,
          lat0: c.lat - halfLat, lat1: c.lat + halfLat });
      } else {
        var wide = 0.26 + opts.hash(i * 41 + 7) * 0.1;
        if (!clear(s, c.d - COLLAR, c.d + COLLAR, c.lat)) return;
        square(s, c, COLLAR, COLLAR);
        var lat = trench(s, c, wide);
        cuts.push({ edge: c.edge, d0: c.d - COLLAR, d1: c.d + COLLAR,
          lat0: c.lat - COLLAR, lat1: c.lat + COLLAR });
        cuts.push({ edge: c.edge, d0: c.d - wide, d1: c.d + wide, lat0: lat[0], lat1: lat[1] });
      }
    });

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    var material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9,
      metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    if (RC.textures && RC.textures.asphalt) material.map = RC.textures.asphalt();
    var mesh = new THREE.Mesh(geo, material);
    mesh.name = 'road-repairs';
    mesh.receiveShadow = true;
    mesh.userData.profileShaped = true;   /* at the road's height: no drape */
    return { mesh: mesh, cuts: cuts };
  }

  return { build: build };
})();
