/* Real Car — js/models/fracture-edges.js: the torn edge of a wall that still
 * stands. A wall is drawn as a sheet; where a piece of it has gone, this
 * closes the border with its thickness: what it is built of outside, plaster
 * inside, ragged where it parted.
 *
 * RC.models.fractureEdges.between(before, after, timber) -> BufferGeometry
 *   with position, normal, uv and color, in the frame of the two, or null.
 *   before and after are the sheet as it was and what is left of it.
 *   Openings it had before are left as they were.
 * RC.models.fractureEdges.material()   what to draw it with */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.fractureEdges = (function () {
  'use strict';

  var UPRIGHT = 0.35;     /* a wall's normal is nearer level than this */
  var BROAD = 1;          /* m² in one plane: narrower is trim, not wall */
  var PROBE = 0.02;       /* m beyond an edge, to see what lies there */
  var STEP = 0.3;         /* m between the teeth of the tear */
  var MOST = 400;         /* teeth on one mesh, on any machine */
  var DEPTH = { masonry: 0.2, timber: 0.12 };
  var CORE = { masonry: 0x8c4f3d, timber: 0xb58d58 }, PLASTER = 0xd9d3c5;
  var shared = null;

  function hash(a, b) {
    var x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  /* the upright triangles of a geometry, together by the plane they lie in */
  function planes(geometry) {
    var at = geometry.attributes.position, index = geometry.index, map = new Map();
    var total = index ? index.count : at.count;
    for (var i = 0; i + 2 < total; i += 3) {
      var tri = new THREE.Triangle();
      [tri.a, tri.b, tri.c].forEach(function (v, k) {
        v.fromBufferAttribute(at, index ? index.getX(i + k) : i + k);
      });
      var area = tri.getArea();
      if (area < 1e-6) continue;
      var n = tri.getNormal(new THREE.Vector3());
      if (Math.abs(n.y) > UPRIGHT) continue;
      var key = [n.x, n.y, n.z, n.dot(tri.a)].map(function (v) { return Math.round(v * 50); }).join();
      var plane = map.get(key);
      if (!plane) map.set(key, plane = { normal: n, list: [], area: 0 });
      plane.list.push(tri);
      plane.area += area;
    }
    return map;
  }

  function cell(x, y, z) { return Math.floor(x) + '/' + Math.floor(y) + '/' + Math.floor(z); }

  /* a plane's triangles by every metre cube their bounds reach into */
  function cells(list) {
    var map = new Map(), box = new THREE.Box3();
    list.forEach(function (tri) {
      box.setFromPoints([tri.a, tri.b, tri.c]);
      for (var x = Math.floor(box.min.x - PROBE); x <= box.max.x + PROBE; x++) {
        for (var y = Math.floor(box.min.y - PROBE); y <= box.max.y + PROBE; y++) {
          for (var z = Math.floor(box.min.z - PROBE); z <= box.max.z + PROBE; z++) {
            var key = cell(x, y, z);
            if (!map.has(key)) map.set(key, []);
            map.get(key).push(tri);
          }
        }
      }
    });
    return map;
  }

  /* asked for every tooth of every edge: only the triangles close by answer */
  function covered(plane, point) {
    plane.cells = plane.cells || cells(plane.list);
    var near = plane.cells.get(cell(point.x, point.y, point.z));
    return !!near && near.some(function (tri) { return tri.containsPoint(point); });
  }

  /* the stretches of edge where wall was and is no more: [a, b, out, normal] */
  function torn(before, after) {
    var was = planes(before), list = [];
    planes(after).forEach(function (plane, key) {
      var whole = was.get(key);
      /* nothing gone from this plane, or trim */
      if (!whole || whole.area < BROAD || plane.area > whole.area - 0.01) return;
      plane.list.forEach(function (tri) {
        [[tri.a, tri.b, tri.c], [tri.b, tri.c, tri.a], [tri.c, tri.a, tri.b]].forEach(function (e) {
          var along = e[1].clone().sub(e[0]), long = along.length();
          if (long < 0.02) return;
          along.divideScalar(long);
          var out = along.clone().cross(plane.normal).normalize();
          if (out.dot(e[2].clone().sub(e[0])) > 0) out.negate();
          var steps = Math.ceil(long / STEP);
          for (var s = 0; s < steps; s++) {
            var a = e[0].clone().addScaledVector(along, long * s / steps);
            var b = e[0].clone().addScaledVector(along, long * (s + 1) / steps);
            var beyond = a.clone().add(b).multiplyScalar(0.5).addScaledVector(out, PROBE);
            if (!covered(plane, beyond) && covered(whole, beyond)) list.push([a, b, out, plane.normal]);
          }
        });
      });
    });
    return list;
  }

  function between(before, after, timber) {
    var edges = torn(before, after);
    if (!edges.length) return null;
    var kind = timber ? 'timber' : 'masonry', depth = DEPTH[kind];
    var position = [], normal = [], color = [];
    var core = new THREE.Color(CORE[kind]), plaster = new THREE.Color(PLASTER);
    /* ragged, but the same at a shared end so the strip stays closed */
    function deep(p, share) {
      return depth * share * (0.8 + 0.4 * hash(p.x * 7 + p.z * 13, p.y * 11 + share));
    }
    edges.slice(0, MOST).forEach(function (edge) {
      var a = edge[0], b = edge[1], out = edge[2], n = edge[3];
      function ring(p, share) { return p.clone().addScaledVector(n, share ? -deep(p, share) : 0); }
      [[0, 0.55, core], [0.55, 1, plaster]].forEach(function (band) {
        var q = [ring(a, band[0]), ring(b, band[0]), ring(b, band[1]), ring(a, band[1])];
        var face = new THREE.Triangle(q[0], q[1], q[2]).getNormal(new THREE.Vector3());
        var order = face.dot(out) >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        order.forEach(function (i) {
          position.push(q[i].x, q[i].y, q[i].z);
          normal.push(out.x, out.y, out.z);
          color.push(band[2].r, band[2].g, band[2].b);
        });
      });
    });
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(position.length / 3 * 2), 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    return geometry;
  }

  function material() {
    shared = shared || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    return shared;
  }

  return { between: between, material: material };
})();
