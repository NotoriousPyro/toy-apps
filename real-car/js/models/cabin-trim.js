/* Real Car — js/models/cabin-trim.js: the moulded trim of the fitted cabin.
 *
 * RC.cabinTrim = { centre(), doorCard(side), pillar(foot, head, radius) }
 * centre     centre stack, switches, gear selector, handbrake and floor mats,
 *            in cockpit coordinates (models/cockpit.js)
 * doorCard   inner trim of a front door, side -1 left or 1 right, in the car
 *            model's metres: a child of the door, it swings and goes with it
 * pillar     inner trim over a windscreen post, its ends (THREE.Vector3)
 *            run on into the dashboard and the roof lining */
window.RC = window.RC || {};
RC.cabinTrim = (function () {
  'use strict';

  var CARD_X = 0.735;                 /* inner face of a door card */
  var PILLAR_RUN = 0.07;              /* how far the trim passes each end of its post */

  function part(name) {
    var group = new THREE.Group();
    group.name = name;
    return group;
  }

  /* nothing in here stops a bullet or takes a dent */
  function finish(group, deep) {
    RC.models.cockpit.weld(group, deep);
    group.traverse(function (o) {
      if (!o.isMesh) return;
      o.raycast = function () {};
      o.userData.noDent = true;
    });
    return group;
  }

  function add(group, w, h, d, r, material, x, y, z) {
    var mesh = RC.models.cockpit.rounded(w, h, d, r, material, x, y, z);
    group.add(mesh);
    return mesh;
  }

  function centre() {
    var m = RC.cabinMaterials(), g = part('cabin-console');
    var x = 0.1;                      /* midway between the seats */
    var floor = RC.models.cockpit.footwell;

    /* the stack leans from the tunnel up into the dash */
    var stack = part('');
    stack.position.set(x, 0.65, -0.79);
    stack.rotation.x = -0.3;
    g.add(stack);
    add(stack, 0.27, 0.27, 0.09, 0.025, m.plastic, 0, 0, 0);
    [-0.07, 0, 0.07].forEach(function (at) {          /* climate dials */
      var knob = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.027, 0.028, 20), m.satin);
      knob.rotation.x = Math.PI / 2;
      knob.position.set(at, 0.045, 0.056);
      stack.add(knob);
      add(stack, 0.005, 0.018, 0.004, 0.002, m.lamp, at, 0.056, 0.071);
    });
    [-0.084, -0.042, 0, 0.042, 0.084].forEach(function (at) {   /* switches */
      add(stack, 0.034, 0.03, 0.016, 0.005, m.rubber, at, -0.035, 0.05);
      add(stack, 0.016, 0.004, 0.003, 0.001, m.lamp, at, -0.027, 0.059);
    });

    add(g, 0.23, 0.44 - floor, 1.12, 0.05, m.plastic, x, 0.25 + floor / 2, -0.24);  /* tunnel */
    add(g, 0.2, 0.012, 0.27, 0.005, m.satin, x, 0.47, -0.42);           /* selector plate */
    add(g, 0.11, 0.05, 0.14, 0.022, m.rubber, x, 0.49, -0.42);          /* its boot */
    var lever = add(g, 0.022, 0.13, 0.022, 0.008, m.satin, x, 0.56, -0.41);
    lever.rotation.x = 0.16;
    add(g, 0.058, 0.07, 0.065, 0.027, m.rubber, x, 0.635, -0.397);      /* knob */
    var brake = add(g, 0.035, 0.035, 0.22, 0.014, m.rubber, x + 0.05, 0.52, -0.06);
    brake.rotation.x = 0.3;
    [-0.15, -0.07].forEach(function (z) {                              /* cup holders */
      var cup = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.006, 8, 24), m.satin);
      cup.rotation.x = Math.PI / 2;
      cup.position.set(x - 0.05, 0.472, z);
      g.add(cup);
    });
    add(g, 0.2, 0.08, 0.34, 0.035, m.cloth, x, 0.49, 0.2);              /* armrest */

    [-0.28, 0.48].forEach(function (seat) {                            /* floor mats */
      add(g, 0.44, 0.014, 0.5, 0.006, m.cloth, seat, floor + 0.055, -0.56);
      [-0.68, -0.6, -0.52, -0.44].forEach(function (z) {
        add(g, 0.3, 0.008, 0.028, 0.003, m.rubber, seat, floor + 0.064, z);
      });
    });
    return finish(g, true);
  }

  function doorCard(side, bounds) {
    var m = RC.cabinMaterials(), g = part('door-card');
    var face = bounds ? Math.abs(bounds.x) : CARD_X;
    var midY = bounds ? (bounds.bottom + bounds.top) / 2 : -0.11;
    var midZ = bounds ? (bounds.front + bounds.back) / 2 : -0.35;
    var sy = bounds ? (bounds.top - bounds.bottom) / 0.64 : 1;
    var sz = bounds ? (bounds.back - bounds.front) / 0.86 : 1;
    /* `in` metres further into the cabin than the card's face. The optional
       bounds stretch the same moulding to the real door, not another shell. */
    function x(inward) { return side * (face - inward); }
    function y(at) { return midY + (at + 0.11) * sy; }
    function z(at) { return midZ + (at + 0.35) * sz; }
    function h(at) { return at * sy; }
    function d(at) { return at * sz; }
    add(g, 0.04, h(0.64), d(0.86), 0.018, m.plastic, x(-0.02), y(-0.11), z(-0.35));
    add(g, 0.018, h(0.22), d(0.62), 0.008, m.cloth, x(0.003), y(0.03), z(-0.33));   /* insert */
    add(g, 0.05, h(0.05), d(0.86), 0.022, m.plastic, x(0.005), y(0.185), z(-0.35)); /* sill roll */
    add(g, 0.014, h(0.022), d(0.86), 0.006, m.rubber, x(-0.012), y(0.218), z(-0.35));/* glass seal */
    add(g, 0.09, h(0.055), d(0.46), 0.022, m.plastic, x(0.035), y(-0.1), z(-0.22)); /* armrest */
    add(g, 0.016, h(0.012), d(0.2), 0.005, m.rubber, x(0.065), y(-0.07), z(-0.3));  /* window switches */
    add(g, 0.012, h(0.006), d(0.03), 0.002, m.lamp, x(0.065), y(-0.062), z(-0.36));
    add(g, 0.012, h(0.06), d(0.17), 0.005, m.rubber, x(0.006), y(0.085), z(-0.56)); /* handle cup */
    add(g, 0.022, h(0.022), d(0.12), 0.009, m.satin, x(0.022), y(0.085), z(-0.555));/* handle */
    var radius = Math.min(sy, sz);
    var speaker = new THREE.Mesh(new THREE.CircleGeometry(0.095 * radius, 32), m.rubber);
    speaker.rotation.y = -side * Math.PI / 2;
    speaker.position.set(x(0.002), y(-0.27), z(-0.6));
    g.add(speaker);
    [0.096, 0.055].forEach(function (r) {
      var ring = new THREE.Mesh(new THREE.TorusGeometry(r * radius, 0.005, 8, 32), m.satin);
      ring.rotation.y = Math.PI / 2;
      ring.position.set(x(0.004), y(-0.27), z(-0.6));
      g.add(ring);
    });
    add(g, 0.05, h(0.1), d(0.5), 0.02, m.plastic, x(0.008), y(-0.32), z(-0.16));    /* pocket */
    return finish(g);
  }

  function pillar(foot, head, radius) {
    var along = head.clone().sub(foot), length = along.length() + 2 * PILLAR_RUN;
    /* broad at the dash, slimmer at the roof */
    var trim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.2, radius * 1.65, length, 16),
      RC.cabinMaterials().headlining);
    trim.position.copy(foot).addScaledVector(along, 0.5);
    trim.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize());
    trim.raycast = function () {};
    return trim;
  }

  return { centre: centre, doorCard: doorCard, pillar: pillar };
})();
