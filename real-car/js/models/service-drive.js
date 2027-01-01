/* Real Car — js/models/service-drive.js: the paved drive from a street to
 * the forecourt of a business. Classic script; needs three.js, and the
 * world's road graph (RC.data.graph) to find the edge of the road.
 *
 * One row in RC.data.serviceDrives (data/placements.js) gives one drive:
 *   { lot: { x, z }, width, lotY, surface, wear }
 *   lot    middle of the edge of the forecourt that faces the street
 *   width  of the drive in metres, 6 when left out
 *   lotY   height of the forecourt, 0.025 when left out
 *   surface 'concrete' (when left out), 'asphalt', 'gravel' or 'paving'
 *   wear   true: two darker wheel tracks
 * The road is the nearest one straight across from lot. The rest follows
 * by itself: roads.js drops the kerb there, world/placement.js adds the
 * drive, and the satnav leads along it. A forecourt edge at least 5.5 m
 * behind the kerb leaves room for the slope behind the pavement; when it is
 * nearer, the slope ends on the forecourt. Keep the drive 5 m from a zebra
 * and from the corner of a street: there the kerb is not dropped for it.
 *
 * RC.models.serviceDrive(row)  the drive as a group for the world's root, or
 *                              null when no road lies across from lot
 *   .plan(row)                 { x, z, inX, inZ, width, length, kerb, cls }:
 *                              the middle of the mouth at the road's edge,
 *                              the direction to the lot, and the distance
 *   .covers(x, z, room)        whether a point lies on a drive or in front
 *                              of its mouth, room metres around it included:
 *                              for lamps, trees and parked cars
 */
(function () {
  'use strict';

  var RC = window.RC = window.RC || {};
  RC.models = RC.models || {};

  var PAVEMENT = 3;           /* width of a sidewalk, as in roads.js */
  var KERB_TOP = 0.15, KERB_LOW = 0.026;
  var RISE = 1.4;             /* slope from the dropped kerb, as in roads.js */
  var FALL = 2.5;             /* slope from the pavement down to the lot */
  var LIFT = 0.006;           /* over the pavement below it */
  var EDGE = 0.15;            /* stone along each side */
  var FLARE = 1.8, FLARE_LENGTH = 2.6;   /* wider mouth where there is no kerb */
  var LOT_Y = 0.025;
  var ROADS = { street: 1, arterial: 1, country: 1 };

  function plan(row) {
    var graph = RC.data && RC.data.graph, best = null;
    if (!graph || !row || !row.lot) return null;
    graph.edges.forEach(function (e) {
      var a = graph.nodes[e.a], b = graph.nodes[e.b], half = RC.roads.widths[e.class] / 2;
      if (!a || !b || !ROADS[e.class]) return;
      var dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
      if (!len) return;
      var along = ((row.lot.x - a.x) * dx + (row.lot.z - a.z) * dz) / len;
      if (along < 0 || along > len) return;
      var x = a.x + dx * along / len, z = a.z + dz * along / len;
      var inX = row.lot.x - x, inZ = row.lot.z - z, far = Math.hypot(inX, inZ);
      if (far <= half || (best && far - half >= best.length)) return;
      inX /= far; inZ /= far;
      best = { x: x + inX * half, z: z + inZ * half, inX: inX, inZ: inZ,
        width: row.width || 6, length: far - half,
        kerb: e.class !== 'country', cls: e.class };
    });
    return best;
  }

  var SURFACES = { concrete: '#8b8981', asphalt: '#57585b', gravel: '#96897a', paving: '#8d6f63' };
  var shared = {};
  function material(surface) {
    surface = SURFACES[surface] ? surface : 'concrete';
    if (shared[surface]) return shared[surface];
    var map = null, c = document.createElement('canvas'), g = c.getContext('2d'), seed = 41;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    c.width = c.height = 512;                  /* 3 m of brushed concrete */
    g.fillStyle = SURFACES[surface];
    g.fillRect(0, 0, 512, 512);
    for (var i = 0; i < 60; i++) {
      var x = 60 + rnd() * 392, y = 60 + rnd() * 392, r = 20 + rnd() * 40, light = rnd() < 0.45;
      var f = g.createRadialGradient(x, y, 0, x, y, r);
      f.addColorStop(0, light ? 'rgba(225,222,210,0.08)' : 'rgba(70,68,60,0.09)');
      f.addColorStop(1, light ? 'rgba(225,222,210,0)' : 'rgba(70,68,60,0)');
      g.fillStyle = f;
      g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    for (i = 0; i < 9000; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(40,38,34,0.13)' : 'rgba(255,253,244,0.13)';
      g.fillRect(rnd() * 512, rnd() * 512, 1 + rnd() * 6, 1);
    }
    g.fillStyle = 'rgba(52,50,45,0.6)';        /* joint between two slabs */
    if (surface === 'concrete') {
      g.fillRect(0, 0, 512, 3);
      g.fillRect(0, 0, 3, 512);
    } else if (surface === 'paving') {         /* bricks, half a brick shifted */
      for (var row = 0; row < 16; row++) {
        g.fillRect(0, row * 32, 512, 2);
        for (var brick = 0; brick < 8; brick++) g.fillRect(brick * 64 + row % 2 * 32, row * 32, 2, 32);
      }
    } else {                                   /* loose or rolled stones */
      var big = surface === 'gravel' ? 5 : 2;
      for (i = 0; i < 4200; i++) {
        g.fillStyle = rnd() < 0.5 ? 'rgba(35,32,28,0.4)' : 'rgba(225,218,204,0.35)';
        g.fillRect(rnd() * 508, rnd() * 508, 1 + rnd() * big, 1 + rnd() * big);
      }
    }
    map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    var weak = !!(RC.core && RC.core.weak);
    map.anisotropy = weak ? 1 : 8;
    var o = { map: map, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 };
    if (!weak) o.roughness = 0.95;
    shared[surface] = weak ? new THREE.MeshLambertMaterial(o) : new THREE.MeshStandardMaterial(o);
    return shared[surface];
  }

  /* Rows across the drive, from the road to the lot:
     [distance from the kerb, height, half width]. */
  function profile(p, lotY) {
    var half = p.width / 2, end = lotY + 0.004, rows = [];
    if (p.kerb) {
      var foot = PAVEMENT + FALL;
      rows.push([0, KERB_LOW + LIFT, half], [RISE, KERB_TOP + LIFT, half], [PAVEMENT, KERB_TOP + LIFT, half]);
      for (var i = 1; i <= 5; i++) {           /* rounded at both ends */
        var t = i / 5, k = t * t * (3 - 2 * t);
        rows.push([PAVEMENT + FALL * t, (KERB_TOP + LIFT) * (1 - k) + end * k, half]);
      }
      if (p.length > foot) rows.push([p.length + 0.05, end, half]);
    } else {
      for (var j = 0; j <= 6; j++) {
        var u = j / 6, d = Math.min(p.length, FLARE_LENGTH) * u;
        rows.push([d, KERB_LOW * (1 - u) + end * u, half + FLARE * (1 - u) * (1 - u)]);
      }
      if (p.length > FLARE_LENGTH) rows.push([p.length + 0.05, end, half]);
    }
    return rows;
  }

  function serviceDrive(row) {
    var p = plan(row);
    if (!p) return null;
    var rows = profile(p, row.lotY === undefined ? LOT_Y : row.lotY);
    var pos = [], nor = [], uv = [], col = [], mid = p.length / 2;
    var A = new THREE.Vector3(), B = new THREE.Vector3(), N = new THREE.Vector3();

    /* four corners [x, height, distance], seen from the outside */
    function quad(q, tone) {
      A.set(q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]);
      B.set(q[3][0] - q[0][0], q[3][1] - q[0][1], q[3][2] - q[0][2]);
      N.crossVectors(A, B).normalize();
      [0, 1, 2, 0, 2, 3].forEach(function (i) {
        pos.push(q[i][0], q[i][1], q[i][2] - mid);
        nor.push(N.x, N.y, N.z);
        uv.push((q[i][0] + p.width / 2) / 3, (q[i][2] + q[i][1]) / 3);
        col.push(tone, tone, tone);
      });
    }
    /* where the strips across the drive meet: stone, and the wheel tracks */
    function across(half) {
      var tracks = row.wear ? [-1.05, -0.55, 0.55, 1.05] : [];
      return [-half, EDGE - half].concat(tracks, [half - EDGE, half]);
    }
    for (var i = 0; i + 1 < rows.length; i++) {
      var a = rows[i], b = rows[i + 1];
      var ax = across(a[2]), bx = across(b[2]), last = ax.length - 2;
      for (var k = 0; k <= last; k++) {
        quad([[ax[k], a[1], a[0]], [bx[k], b[1], b[0]], [bx[k + 1], b[1], b[0]], [ax[k + 1], a[1], a[0]]],
          k === 0 || k === last ? 0.8 : row.wear && k % 2 === 0 ? 0.8 : 1);
      }
      /* the sides go down to the grass, or to the pavement they lie on */
      var on = p.kerb && a[0] < PAVEMENT;
      var a0 = on ? a[1] - LIFT : 0, b0 = on ? b[1] - LIFT : 0;
      quad([[-a[2], a0, a[0]], [-b[2], b0, b[0]], [-b[2], b[1], b[0]], [-a[2], a[1], a[0]]], 0.7);
      quad([[b[2], b0, b[0]], [a[2], a0, a[0]], [a[2], a[1], a[0]], [b[2], b[1], b[0]]], 0.7);
    }
    var r = rows[0];
    quad([[r[2], 0, 0], [-r[2], 0, 0], [-r[2], r[1], 0], [r[2], r[1], 0]], 0.7);

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    var mesh = new THREE.Mesh(geo, material(row.surface));
    mesh.name = 'service-drive';
    mesh.userData.kind = 'sidewalk';           /* wheels and feet stand on it */
    mesh.receiveShadow = true;

    /* the satnav knows a drive by this name and size, z along it */
    var group = new THREE.Group();
    group.name = 'driveway';
    group.userData.size = { x: p.width, z: p.length, height: 0 };
    group.position.set(p.x + p.inX * mid, 0, p.z + p.inZ * mid);
    group.rotation.y = Math.atan2(p.inX, p.inZ);
    group.add(mesh);
    return group;
  }

  var plans = null;           /* of all rows, kept from the first question on */
  serviceDrive.plan = plan;
  serviceDrive.covers = function (x, z, room) {
    room = room || 0;
    plans = plans || ((RC.data && RC.data.serviceDrives) || []).map(plan).filter(Boolean);
    return plans.some(function (p) {
      var dx = x - p.x, dz = z - p.z, inward = dx * p.inX + dz * p.inZ;
      var side = Math.abs(dx * p.inZ - dz * p.inX);
      return inward > -3 - room && inward < p.length + room && side < p.width / 2 + 1 + room;
    });
  };
  RC.models.serviceDrive = serviceDrive;
})();
