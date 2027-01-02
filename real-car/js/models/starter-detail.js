/* Real Car — js/models/starter-detail.js: the starter car's wheels: a tyre
 * with sidewall shoulders, a dished alloy with its hub and brake disc, and
 * the caliper that stands still while they turn.
 *
 * RC.models.starterDetail = { wheel(radius, out) }
 * out     +1 or -1: the way along x the wheel's face looks
 * wheel  -> { spin: [meshes that roll], caliper: mesh }, about the hub, the
 *        axle along x. Geometry and materials are shared by every wheel.
 * The tyre is radius * WIDTH to each side of the hub, which the workshop's
 * treads and rims count on (js/models/workshop-running-gear.js). */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.starterDetail = (function () {
  'use strict';

  var WIDTH = 0.325;                 /* the tyre's half width, of its radius */
  var RIM = 0.66, HUB = 0.17, DISC = 0.52;        /* radii, of the tyre's */
  var SPOKES = 5, AROUND = 48;
  var made = {}, materials = null;

  /* a profile of [radius, x] turned about the axle */
  function turned(profile) {
    return new THREE.LatheGeometry(profile.map(function (p) {
      return new THREE.Vector2(p[0], p[1]);
    }), AROUND).rotateZ(-Math.PI / 2);
  }

  /* several geometries as one */
  function merged(list) {
    var position = [], normal = [];
    list.forEach(function (g) {
      var flat = g.index ? g.toNonIndexed() : g;
      Array.prototype.push.apply(position, flat.attributes.position.array);
      Array.prototype.push.apply(normal, flat.attributes.normal.array);
      if (flat !== g) flat.dispose();
      g.dispose();
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    return out;
  }

  /* a flat plate in the wheel's plane, from (radius, angle) corners, `thick`
     along the axle, its outer face at x */
  function plate(corners, thick, x) {
    var shape = new THREE.Shape(corners.map(function (c) {
      return new THREE.Vector2(c[0] * Math.cos(c[1]), c[0] * Math.sin(c[1]));
    }));
    return new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 1 })
      .rotateY(Math.PI / 2).translate(x - thick, 0, 0);
  }

  /* built facing +x, for a tyre of radius 1 */
  function parts() {
    var w = WIDTH;
    /* bead, bulging wall, shoulder, and three grooves in the tread */
    var half = [[RIM, w * 0.80], [0.72, w * 0.97], [0.82, w * 1.02], [0.91, w * 0.98],
      [0.965, w * 0.87], [0.995, w * 0.70], [1, w * 0.36], [0.97, w * 0.32], [1, w * 0.28]];
    var across = half.map(function (p) { return [p[0], -p[1]]; }).concat(
      [[1, -w * 0.02], [0.97, 0], [1, w * 0.02]], half.slice().reverse());
    var tyre = turned(across);

    /* the rim's barrel and lip, and the spokes dishing in to the hub */
    var alloy = [turned([[RIM - 0.07, -w * 0.75], [RIM - 0.07, w * 0.62], [RIM - 0.045, w * 0.80],
      [RIM - 0.01, w * 0.86], [RIM + 0.015, w * 0.80]])];
    for (var s = 0; s < SPOKES; s++) {
      var a = s / SPOKES * Math.PI * 2 + Math.PI / 2;
      [-1, 1].forEach(function (twin) {
        var spoke = plate([[HUB, a + twin * 0.10], [RIM - 0.06, a + twin * 0.085],
          [RIM - 0.06, a + twin * 0.19], [HUB, a + twin * 0.42]], 0.07, 0);
        var at = spoke.attributes.position;
        for (var i = 0; i < at.count; i++) {
          var r = Math.hypot(at.getY(i), at.getZ(i));
          at.setX(i, at.getX(i) + w * (0.52 + 0.24 * (r - HUB) / (RIM - HUB)));
        }
        spoke.computeVertexNormals();
        alloy.push(spoke);
      });
      var nut = a + Math.PI / SPOKES;
      alloy.push(new THREE.CylinderGeometry(0.022, 0.022, 0.05, 6).rotateZ(Math.PI / 2)
        .translate(w * 0.60, 0.11 * Math.sin(nut), -0.11 * Math.cos(nut)));
    }
    alloy.push(turned([[HUB + 0.04, w * 0.36], [HUB + 0.02, w * 0.56], [0.08, w * 0.58],
      [0.07, w * 0.72], [0.001, w * 0.74]]));

    var disc = [turned([[HUB, w * 0.10], [DISC, w * 0.10], [DISC, w * 0.22], [HUB, w * 0.22]]),
      turned([[HUB, w * 0.22], [HUB, w * 0.40]])];
    /* dark behind the spokes, so the well is not seen through the wheel */
    var back = turned([[0.001, -w * 0.60], [RIM - 0.07, -w * 0.60]]);

    /* over the disc's trailing edge, high up */
    var arc = [], from = Math.PI - 1.35, to = Math.PI - 0.15;   /* -z is ahead */
    for (var i = 0; i <= 6; i++) arc.push([DISC + 0.07, from + (to - from) * i / 6]);
    for (var j = 6; j >= 0; j--) arc.push([DISC - 0.16, from + (to - from) * j / 6]);
    var caliper = plate(arc, w * 0.40, w * 0.40);

    return { tyre: merged([tyre, back]), alloy: merged(alloy), disc: merged(disc),
      caliper: merged([caliper]) };
  }

  function look() {
    function of(color, roughness, metalness) {
      return new THREE.MeshStandardMaterial({ color: color, roughness: roughness,
        metalness: metalness, side: THREE.DoubleSide });
    }
    return { tyre: of(0x17181a, 0.92, 0), alloy: of(0xc3c8ce, 0.32, 0.6),
      disc: of(0x6d7075, 0.45, 0.7), caliper: of(0x9aa0a8, 0.45, 0.5) };
  }

  function wheel(radius, out) {
    materials = materials || look();
    var key = radius.toFixed(3) + (out < 0 ? 'L' : 'R');
    var set = made[key];
    if (!set) {
      set = made[key] = parts();
      Object.keys(set).forEach(function (name) {
        /* the left side is the right one turned round, its caliper still aft */
        if (out < 0) set[name].rotateY(Math.PI);
        if (out < 0 && name === 'caliper') set[name].scale(1, 1, -1);
        set[name].scale(radius, radius, radius);
      });
    }
    function mesh(name) {
      var m = new THREE.Mesh(set[name], materials[name]);
      m.name = 'wheel-' + name;
      return m;
    }
    return { spin: ['tyre', 'alloy', 'disc'].map(mesh), caliper: mesh('caliper') };
  }

  return { wheel: wheel };
})();
