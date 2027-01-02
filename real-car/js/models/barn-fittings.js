/* Real Car — js/models/barn-fittings.js: what stands inside a barn.
 *
 * RC.models.barnFittings = { build(near) } -> { group, data }
 *
 * Timber framing, stalls along both ends of the long side, a hayloft that
 * reaches both hoist doors, the stair up to it and the hay. near: everything;
 * else only the large shapes, as seen from 60 m and more.
 *
 * The barn's own frame (models/residential-detail.js): x along its 20 m,
 * z across its 12 m, doors in the walls at z = +-6, y = 0 on the ground.
 * data = { solids: [{x0,x1,z0,z1,y0,y1}]  what cannot be walked through
 *          floors: [{x0,x1,z0,z1,y}]        what can be stood on
 *          stair:  {x0,x1,z0,y0,z1,y1}      from its foot to its head
 *          doors:  [{x0,x1,z,height}] } */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.barnFittings = (function () {
  'use strict';

  var INNER_X = 9.82, INNER_Z = 5.82;
  var FLOOR = 0.12, LOFT = 5.45;
  var AISLE = 2.1;                          /* clear from door to door, each side of x = 0 */
  var STALL = 6.8, PARTITIONS = [-4.8, -2.4, 0, 2.4, 4.8];
  var LOFT_EDGE = -2.6;                     /* the loft runs from here to the +x wall */
  var STAIR = { x0: -3.85, x1: -2.75, z0: 4.8, y0: FLOOR, z1: -2.2, y1: LOFT };
  var COLOURS = { earth: '#7d6a51', straw: '#c2a15c', hay: '#b99a4e', twine: '#6d5a2e',
    beam: '#6b4c33', board: '#9a7650', gate: '#84603f', iron: '#45474a' };

  /* trodden earth: light and dark grains, about one to 4 cm, tiled every 2.5 m */
  function grain() {
    var canvas = RC.models.buildings.kit.makeCanvas(64, 64, function (g) {
      for (var y = 0; y < 64; y++) {
        for (var x = 0; x < 64; x++) {
          var v = 195 + ((x * 73 + y * 151 + x * y * 37) % 61);
          g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
          g.fillRect(x, y, 1, 1);
        }
      }
    });
    if (!canvas) return null;
    var t = RC.models.buildings.kit.texFrom(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(INNER_X / 1.25, INNER_Z / 1.25);
    return t;
  }

  function build(near) {
    var kit = RC.models.buildings.kit, parts = {};
    var data = { solids: [], floors: [], stair: STAIR,
      doors: [-6, 6].map(function (z) { return { x0: -2.05, x1: 2.05, z: z, height: 4 }; }) };

    /* a box standing on y; solid: it cannot be walked through */
    function put(colour, w, h, d, x, y, z, solid) {
      var box = kit.box(w, h, d, null, x, y, z);
      (parts[colour] || (parts[colour] = [])).push(box);
      if (solid) data.solids.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y0: y, y1: y + h });
      return box;
    }
    /* a timber between two points of a cross wall's plane (x, y), at z */
    function brace(x0, y0, x1, y1, z, thick) {
      put('beam', Math.hypot(x1 - x0, y1 - y0), thick, thick, (x0 + x1) / 2, (y0 + y1) / 2 - thick / 2, z)
        .rotation.z = Math.atan2(y1 - y0, x1 - x0);
    }
    function floor(x0, x1, z0, z1, y) { data.floors.push({ x0: x0, x1: x1, z0: z0, z1: z1, y: y }); }
    function bale(x, y, z, turned) {
      var w = turned ? 0.48 : 0.95, d = turned ? 0.95 : 0.48;
      put('hay', w, 0.42, d, x, y, z, true);
      if (near) [-0.24, 0.24].forEach(function (k) {
        put('twine', turned ? w + 0.012 : 0.03, 0.43, turned ? 0.03 : d + 0.012,
          x + (turned ? 0 : k), y, z + (turned ? k : 0));
      });
    }

    put('earth', 2 * INNER_X, FLOOR, 2 * INNER_Z, 0, 0, 0);
    floor(-INNER_X, INNER_X, -INNER_Z, INNER_Z, FLOOR);

    /* the frame: posts against the walls, a rail above the windows, the
       plate the roof stands on */
    [-1, 1].forEach(function (s) {
      PARTITIONS.forEach(function (z) { put('beam', 0.18, 5.4, 0.18, s * (INNER_X - 0.09), 0, z, true); });
      [2.25, 4.4, 8.6].forEach(function (x) {
        [-1, 1].forEach(function (k) { put('beam', 0.18, 5.4, 0.18, k * x, 0, s * (INNER_Z - 0.09), true); });
      });
      [3.4, 5.22].forEach(function (y) {
        put('beam', 0.1, 0.18, 2 * INNER_Z, s * (INNER_X - 0.05), y, 0);
        [-1, 1].forEach(function (k) {       /* clear of the doorway below */
          var from = y < 4 ? 2.16 : 0.75, long = INNER_X - from;
          put('beam', long, 0.18, 0.1, k * (from + long / 2), y, s * (INNER_Z - 0.05));
        });
      });
    });

    /* tie beams over the open end, rafters and collars under the roof */
    [-7, -4.6].forEach(function (x) { put('beam', 0.18, 0.22, 2 * INNER_Z, x, 5.18, 0); });
    if (near) [-4.5, -2.25, 0, 2.25, 4.5].forEach(function (z) {
      [-1, 1].forEach(function (s) {
        brace(s * 9.9, 5.35, s * 6.95, 7.92, z, 0.16);
        brace(s * 6.95, 7.92, 0, 9.33, z, 0.16);
        brace(s * 9.75, 4.2, s * 8.6, 5.25, z, 0.12);
      });
      put('beam', 13.9, 0.14, 0.14, 0, 7.85, z);
    });

    /* the loft: boards on joists, an edge beam on posts beside the aisle */
    var wide = INNER_X - LOFT_EDGE, middle = (INNER_X + LOFT_EDGE) / 2;
    put('board', wide, 0.07, 2 * INNER_Z, middle, LOFT - 0.07, 0);
    floor(LOFT_EDGE, INNER_X, -INNER_Z, INNER_Z, LOFT);
    for (var z = -5.4; z <= 5.41; z += near ? 1.2 : 5.4) put('beam', wide, 0.2, 0.12, middle, LOFT - 0.27, z);
    [LOFT_EDGE + 0.25, AISLE + 0.25].forEach(function (x) {
      put('beam', 0.2, 0.24, 2 * INNER_Z, x, LOFT - 0.51, 0);
      [-3, 0, 3].forEach(function (z) { put('beam', 0.18, LOFT - 0.5, 0.18, x, 0, z, true); });
    });

    /* the stair, open, from near one door up to the landing */
    var run = STAIR.z0 - STAIR.z1, rise = STAIR.y1 - STAIR.y0, long = Math.hypot(run, rise);
    var tilt = Math.atan2(rise, run), mx = (STAIR.x0 + STAIR.x1) / 2, mz = (STAIR.z0 + STAIR.z1) / 2;
    var width = STAIR.x1 - STAIR.x0;
    [STAIR.x0, STAIR.x1].forEach(function (x) {
      put('beam', 0.07, 0.26, long, x, STAIR.y0 + rise / 2 - 0.2, mz).rotation.x = tilt;
    });
    put('beam', 0.06, 0.07, long, STAIR.x0, STAIR.y0 + rise / 2 + 0.95, mz).rotation.x = tilt;
    var steps = 28;
    for (var i = 1; near && i <= steps; i++) {
      put('board', width, 0.05, run / steps + 0.02, mx, STAIR.y0 + rise * i / steps - 0.05,
        STAIR.z0 - run * (i - 0.5) / steps);
      if (i % 6 === 2) {
        put('beam', 0.07, 1.0, 0.07, STAIR.x0, STAIR.y0 + rise * i / steps, STAIR.z0 - run * (i - 0.5) / steps);
      }
    }
    data.solids.push({ x0: STAIR.x0 - 0.05, x1: STAIR.x0 + 0.03, z0: STAIR.z1, z1: STAIR.z0, y0: 0, y1: LOFT });
    var head = STAIR.z1 - 1.3, across = LOFT_EDGE - STAIR.x0;
    put('board', across, 0.07, 1.3, STAIR.x0 + across / 2, LOFT - 0.07, STAIR.z1 - 0.65);
    floor(STAIR.x0, LOFT_EDGE, head, STAIR.z1, LOFT);
    [STAIR.x0 + 0.06, STAIR.x0 + across / 2].forEach(function (x) {
      put('beam', 0.14, LOFT - 0.07, 0.14, x, 0, head + 0.07, true);
    });
    /* rails round the open edges; open where the landing meets the loft */
    [[-INNER_Z, head], [STAIR.z1, INNER_Z]].forEach(function (span) {
      var d = span[1] - span[0];
      put('beam', 0.07, 0.08, d, LOFT_EDGE + 0.04, LOFT + 0.95, span[0] + d / 2);
      data.solids.push({ x0: LOFT_EDGE, x1: LOFT_EDGE + 0.08, z0: span[0], z1: span[1], y0: LOFT, y1: LOFT + 1.03 });
      for (var k = 0, n = Math.ceil(d / 1.4); near && k <= n; k++) {
        put('beam', 0.08, 0.95, 0.08, LOFT_EDGE + 0.04, LOFT, span[0] + d * k / n);
      }
    });
    put('beam', across, 0.08, 0.07, STAIR.x0 + across / 2, LOFT + 0.95, head + 0.04);
    put('beam', 0.07, 0.08, 1.3, STAIR.x0 + 0.04, LOFT + 0.95, STAIR.z1 - 0.65);
    if (near) [head + 0.04, STAIR.z1].forEach(function (z) {
      put('beam', 0.08, 0.95, 0.08, STAIR.x0 + 0.04, LOFT, z);
    });

    /* stalls at both ends: boarded partitions, and a half door to each */
    [-1, 1].forEach(function (s) {
      var deep = INNER_X - STALL;
      function boards(w, d, x, z) {
        put('board', w, 1.25, d, x, 0.08, z, true);
        put('beam', w + 0.04, 0.09, d + 0.04, x, 1.33, z);
      }
      PARTITIONS.forEach(function (z) {
        boards(deep, 0.08, s * (STALL + deep / 2), z);
        put('beam', 0.16, 2.5, 0.16, s * STALL, 0, z, true);
        if (near) [0.5, 1.0, 1.5, 2.0, 2.5].forEach(function (k) {   /* the joints */
          put('gate', 0.025, 1.24, 0.095, s * (STALL + k), 0.085, z);
        });
      });
      put('beam', 0.14, 0.16, PARTITIONS[4] - PARTITIONS[0] + 0.16, s * STALL, 2.4, 0);
      for (var b = 0; b + 1 < PARTITIONS.length; b++) {
        var at = (PARTITIONS[b] + PARTITIONS[b + 1]) / 2;
        boards(0.08, 0.57, s * STALL, at - 0.835);
        boards(0.08, 0.57, s * STALL, at + 0.835);
        put('gate', 0.07, 1.15, 1.08, s * STALL, 0.14, at, true);
        put('straw', deep - 0.2, 0.05, 2.2, s * (STALL + deep / 2), FLOOR, at);
        if (near) {
          [0.28, 1.12].forEach(function (y) { put('iron', 0.09, 0.07, 0.9, s * STALL, y, at); });
          put('beam', 0.35, 0.3, 0.9, s * (INNER_X - 0.36), 0.75, at);              /* manger */
          put('hay', 0.28, 0.12, 0.8, s * (INNER_X - 0.36), 1.05, at);
        }
      }
    });

    /* hay: stacked in the loft, never in front of a hoist door; a few below */
    [-1, 1].forEach(function (s) {
      for (var i = 0; i < 4; i++) bale(8.9 - i * 0.05, LOFT + 0, s * (5.3 - i * 0.52));
      for (i = 0; i < 3; i++) bale(8.9, LOFT + 0.42, s * (5.05 - i * 0.52));
      bale(8.9, LOFT + 0.84, s * 4.8);
      [2.0, 3.0, 4.0].forEach(function (x) { bale(x, LOFT, s * 5.3); });
      bale(2.5, LOFT + 0.42, s * 5.3);
      bale(-1.9, LOFT, s * 4.4, true);
      bale(-1.9, LOFT, s * 3.35, true);
      bale(-1.9, LOFT + 0.42, s * 3.9, true);
      /* on the floor, beside the doors */
      bale(3.7, FLOOR, s * 5.2);
      bale(4.72, FLOOR, s * 5.2);
      bale(4.2, FLOOR + 0.42, s * 5.2);
    });
    for (var j = 0; j < 5; j++) bale(5.2 - (j % 2) * 0.1, LOFT, -1.6 + j * 0.52);
    bale(5.2, LOFT + 0.42, -1.1);
    bale(5.2, LOFT + 0.42, 0);
    bale(-5.2, FLOOR, -5.1);
    bale(-5.2, FLOOR + 0.42, -5.1);
    bale(-5.6, FLOOR, -4.4, true);

    /* one mesh a colour. They can fill the screen, so each is matt, the
       cheapest to draw, and takes no shadows; a little light of its own
       stands for what the walls throw back */
    var group = new THREE.Group();
    group.name = 'barn-fittings';
    Object.keys(parts).forEach(function (colour) {
      var material = kit.matte(COLOURS[colour]);
      material.emissive = new THREE.Color(COLOURS[colour]);
      material.emissiveIntensity = 0.1;
      if (colour === 'earth') material.map = grain();
      var position = [], normal = [], uv = [];
      parts[colour].forEach(function (box) {
        var geo = box.geometry.toNonIndexed();
        box.updateMatrix();
        geo.applyMatrix4(box.matrix);
        position.push.apply(position, geo.attributes.position.array);
        uv.push.apply(uv, geo.attributes.uv.array);
        normal.push.apply(normal, geo.attributes.normal.array);
        geo.dispose();
        box.geometry.dispose();
      });
      var merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      merged.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
      merged.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      var mesh = new THREE.Mesh(merged, material);
      group.add(mesh);
    });
    return { group: group, data: data };
  }

  return { build: build };
})();
