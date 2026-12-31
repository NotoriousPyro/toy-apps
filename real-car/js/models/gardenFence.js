/* Low timber picket fence for front gardens, painted white.
 *
 * RC.models.gardenFence.picket(length, opening)
 *   length    metres between the outer faces of the end posts, default 10
 *   opening   optional gap for a path: { at, width }, metres along the run
 *             from its middle and clear width between the gate posts
 *
 * Returns a new group: metres, +Y up, origin on the ground in the middle of
 * the run. It runs along Z like nature.fence; the boards face +X, the rails
 * and posts are on -X, so turn +X to the street. Runs that meet at a corner
 * may share its post: end both on the outer faces.
 *
 * One draw call each. All runs share one material, and runs of the same
 * length and opening share their geometry too, so never dispose either.
 * Each solid part has an empty child named 'fence' with userData.size: cars
 * hit those as they hit nature.fence, and the opening stays free. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.gardenFence = (function () {
  'use strict';

  var POST = 0.1, POST_H = 1.0, POST_GAP = 2.2;
  var BOARD = 0.075, BOARD_D = 0.02, BOARD_H = 0.88, PITCH = 0.135;
  var RAIL = 0.07, RAIL_D = 0.04;
  var FRONT = 0.03;                       /* m: back of the boards, on +X */
  var LAWN = 0.05;                        /* m: boards end above the grass */

  var material = null, geometries = {};

  function hash(n) {
    var h = Math.sin(n * 12.9898) * 43758.5453;
    return h - Math.floor(h);
  }

  /* Collects flat faces; the paint is dirtier near the ground. */
  function builder() {
    var position = [], color = [], index = [];
    function face(points, tone) {
      var first = position.length / 3;
      points.forEach(function (p) {
        var clean = Math.min(1, 0.72 + p[1] * 0.9) * tone;
        position.push(p[0], p[1], p[2]);
        color.push(0.80 * clean, 0.79 * clean, 0.74 * clean);
      });
      for (var i = 2; i < points.length; i++) index.push(first, first + i - 1, first + i);
    }
    /* outline is [z, y], counter-clockwise from +X */
    function prism(x0, x1, outline, tone) {
      face(outline.map(function (p) { return [x1, p[1], p[0]]; }), tone);
      face(outline.map(function (p) { return [x0, p[1], p[0]]; }).reverse(), tone);
      outline.forEach(function (p, i) {
        var q = outline[(i + 1) % outline.length];
        if (p[1] <= LAWN && q[1] <= LAWN) return;      /* never seen from below */
        face([[x1, p[1], p[0]], [x0, p[1], p[0]], [x0, q[1], q[0]], [x1, q[1], q[0]]], tone);
      });
    }
    function box(x0, x1, y0, y1, z0, z1, tone) {
      prism(x0, x1, [[z1, y0], [z0, y0], [z0, y1], [z1, y1]], tone);
    }
    return { face: face, prism: prism, box: box,
      done: function () {
        var geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
        geometry.setIndex(index);
        geometry.computeVertexNormals();
        return geometry;
      } };
  }

  function post(b, z) {
    var h = POST / 2, x = -h, cap = h + 0.015, top = POST_H + 0.03;
    b.box(x, h, 0, POST_H, z - h, z + h, 1);
    b.box(-cap, cap, POST_H, top, z - cap, z + cap, 1);
    var peak = [0, top + 0.05, z];
    var ring = [[cap, top, z + cap], [cap, top, z - cap], [-cap, top, z - cap], [-cap, top, z + cap]];
    ring.forEach(function (p, i) { b.face([p, ring[(i + 1) % 4], peak], 1); });
  }

  /* One stretch from z0 to z1, with a post at both ends. */
  function stretch(b, z0, z1) {
    var from = z0 + POST / 2, to = z1 - POST / 2;
    var bays = Math.max(1, Math.ceil((to - from) / POST_GAP));
    for (var i = 0; i <= bays; i++) post(b, from + (to - from) * i / bays);
    [0.24, 0.64].forEach(function (y) {
      b.box(FRONT - RAIL_D, FRONT, y, y + RAIL, from, to, 0.93);
    });
    for (var k = 0; k < bays; k++) {
      var a = from + (to - from) * k / bays + POST / 2;
      var room = (to - from) / bays - POST;
      var count = Math.max(1, Math.floor((room + PITCH - BOARD) / PITCH - 0.4));
      for (var n = 0; n < count; n++) {
        var seed = z0 * 7.3 + k * 31 + n + 1;
        var z = a + room * (n + 0.5) / count + (hash(seed) - 0.5) * 0.008;
        var top = BOARD_H + (hash(seed + 0.3) - 0.5) * 0.014, w = BOARD / 2;
        b.prism(FRONT, FRONT + BOARD_D,
          [[z + w, LAWN], [z - w, LAWN], [z - w, top - 0.06], [z, top], [z + w, top - 0.06]],
          0.92 + hash(seed + 0.7) * 0.1);
      }
    }
  }

  function picket(length, opening) {
    length = Math.max(1, Number(length) || 10);
    var half = length / 2, parts = [[-half, half]];
    if (opening) {
      var at = Number(opening.at) || 0, gap = (Number(opening.width) || 1.6) / 2;
      parts = [[-half, at - gap], [at + gap, half]].filter(function (p) {
        return p[1] - p[0] >= 2 * POST;         /* no room for two posts: leave it open */
      });
    }
    var key = JSON.stringify(parts);
    if (!geometries[key]) {
      var b = builder();
      parts.forEach(function (p) { stretch(b, p[0], p[1]); });
      geometries[key] = b.done();
    }
    if (!material) {
      material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
    }
    var group = new THREE.Group();
    var mesh = new THREE.Mesh(geometries[key], material);
    mesh.name = 'garden-fence';
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    parts.forEach(function (p) {
      var solid = new THREE.Object3D();
      solid.name = 'fence';
      solid.position.z = (p[0] + p[1]) / 2;
      solid.userData.size = { x: 0.18, z: p[1] - p[0], height: POST_H + 0.08 };
      group.add(solid);
    });
    group.name = 'gardenFence';
    group.userData.size = { x: 0.18, z: length, height: POST_H + 0.08 };
    return group;
  }

  return { picket: picket };
})();
