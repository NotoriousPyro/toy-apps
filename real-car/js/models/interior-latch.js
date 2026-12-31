/* Real Car — js/models/interior-latch.js: the lever handles, spindle, latch
 * bolt and strike plate of an inside door, and how they move.
 *
 * RC.models.interiorLatch.create(door) -> latch
 *   door.width      of the doorway from the hinge, m (the leaf is 1 cm less)
 *   door.hand       'left' or 'right': the side the hinge is on, as in the
 *                   leaf's own frame (below)
 *   door.thickness  of the leaf, m (0.04)
 *   door.height     of the handles above the floor, m (1.0)
 *
 * Everything is in the leaf's own frame: the hinge at x 0, the leaf running
 * along +x, its middle at z 0, the floor at y 0.
 *   latch.leaf      add to the leaf: it swings with it
 *   latch.frame     add where the leaf hangs when shut: it stays put
 *   latch.use()     somebody presses the handle to open the door
 *   latch.update(dt, angle)  every frame, angle = radians the leaf is from shut
 *   latch.ready     true once the bolt is drawn: now the leaf may swing
 *   latch.dispose() frees it; take both groups out of the scene yourself
 *
 * A pressed handle stays down until the door has left the frame, then springs
 * back. A door pushed shut draws its bolt on the strike plate and lets it
 * snap into the plate's hole when home, the handle still. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.interiorLatch = (function () {
  'use strict';

  var TURN = 0.7;          /* rad the lever goes down */
  var THROW = 0.011;       /* m the bolt stands out of the edge */
  var BACKSET = 0.065;     /* m from the leaf's edge to the spindle */
  var PRESS = 7, BACK = 5; /* of the whole turn a second */
  var CLEAR = 0.12;        /* rad open: the bolt is past the plate */

  function create(door) {
    var thick = door.thickness || 0.04, height = door.height || 1.0;
    var edge = door.width - 0.005;          /* the leaf's free edge */
    var jamb = door.width - 0.008;          /* the face of the frame */
    var near = door.hand === 'right' ? 1 : -1;  /* the face that leads in closing */
    var own = [];

    function material(colour, shine) {
      var m = new THREE.MeshPhongMaterial({ color: colour, shininess: shine,
        specular: 0x444444 });
      own.push(m);
      return m;
    }
    var steel = material(0x6b6e73, 60), dark = material(0x1b1c1e, 10), paint = material(0xd9d4c8, 10);

    function add(parent, geo, mat, x, y, z) {
      var mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      own.push(geo);
      return mesh;
    }
    function box(parent, w, h, d, mat, x, y, z) {
      return add(parent, new THREE.BoxGeometry(w, h, d), mat, x, y, z);
    }
    /* a round bar lying along the axis given */
    function bar(parent, r, len, mat, x, y, z, axis) {
      var geo = new THREE.CylinderGeometry(r, r, len, 20);
      if (axis === 'x') geo.rotateZ(Math.PI / 2);
      else geo.rotateX(Math.PI / 2);
      return add(parent, geo, mat, x, y, z);
    }

    var leaf = new THREE.Group(), frame = new THREE.Group();
    leaf.name = 'door-latch';
    frame.name = 'door-strike';
    var x = edge - BACKSET, face = thick / 2;

    /* the handles turn together on one spindle through the leaf */
    var spindle = new THREE.Group();
    spindle.position.set(x, height, 0);
    leaf.add(spindle);
    bar(spindle, 0.005, thick + 0.09, dark, 0, 0, 0);
    [-1, 1].forEach(function (k) {
      /* rose and its two screws stay, neck and lever turn */
      bar(leaf, 0.027, 0.008, steel, x, height, k * (face + 0.004));
      [-1, 1].forEach(function (s) {
        bar(leaf, 0.0032, 0.002, dark, x + s * 0.019, height, k * (face + 0.0085));
      });
      bar(spindle, 0.0105, 0.04, steel, 0, 0, k * (face + 0.028));
      bar(spindle, 0.0095, 0.108, steel, -0.054, 0, k * (face + 0.048), 'x');
      [0, -0.108].forEach(function (end) {
        add(spindle, new THREE.SphereGeometry(end ? 0.0095 : 0.0108, 16, 10), steel,
          end, 0, k * (face + 0.048));
      });
    });

    /* the plate let into the leaf's edge, and the bolt out of it: slanted on
       the side that meets the frame first */
    box(leaf, 0.0016, 0.15, thick * 0.64, steel, edge + 0.0008, height, 0);
    [-0.062, 0.062].forEach(function (y) {
      bar(leaf, 0.0034, 0.001, dark, edge + 0.0018, height + y, 0, 'x');
    });
    var half = thick * 0.22;
    var outline = new THREE.Shape();           /* seen from above: x, z */
    outline.moveTo(-0.012, -half);
    outline.lineTo(0.002, -half);
    outline.lineTo(THROW, -half * 0.35);
    outline.lineTo(THROW, half);
    outline.lineTo(-0.012, half);
    outline.closePath();
    var wedge = new THREE.ExtrudeGeometry(outline, { depth: 0.028, bevelEnabled: false });
    wedge.rotateX(Math.PI / 2);
    wedge.translate(0, 0.014, 0);
    if (near > 0) {                            /* mirrored: turn the faces back */
      wedge.scale(1, 1, -1);
      var p = wedge.attributes.position;
      for (var i = 0; i < p.count; i += 3) {
        for (var c = 0; c < 3; c++) {
          var t = p.array[(i + 1) * 3 + c];
          p.array[(i + 1) * 3 + c] = p.array[(i + 2) * 3 + c];
          p.array[(i + 2) * 3 + c] = t;
        }
      }
      wedge.computeVertexNormals();
    }
    var bolt = add(leaf, wedge, steel, edge, height, 0);

    /* the strike plate on the frame, with the bolt's hole, its lip curled out
       on the side the door comes from, and the timber that carries it where
       the leaf stands proud of the frame */
    var across = thick * 0.8, holeZ = thick * 0.5, holeY = 0.034;
    box(frame, 0.012, 0.12, thick * 0.55, paint, jamb + 0.0062, height, thick * 0.24);
    var sx = jamb - 0.0008;
    [-1, 1].forEach(function (k) {
      box(frame, 0.0016, (0.11 - holeY) / 2, across, steel,
        sx, height + k * (holeY / 2 + (0.11 - holeY) / 4), 0);
      box(frame, 0.0016, holeY, (across - holeZ) / 2, steel,
        sx, height, k * (holeZ / 2 + (across - holeZ) / 4));
      bar(frame, 0.0034, 0.001, dark, sx - 0.0012, height + k * 0.043, 0, 'x');
    });
    box(frame, 0.0004, holeY, holeZ, dark, jamb - 0.0001, height, 0);
    box(frame, 0.0016, 0.048, 0.009, steel, sx + 0.0016, height, near * (across / 2 + 0.0038))
      .rotation.y = -near * 0.42;

    var latch = { leaf: leaf, frame: frame, ready: false };
    var turn = 0, held = false, drawn = 0, was = 0;

    latch.use = function () { held = true; };
    latch.update = function (dt, angle) {
      angle = Math.abs(angle);
      if (held && angle > CLEAR) held = false;
      turn = held ? Math.min(1, turn + PRESS * dt) : Math.max(0, turn - BACK * dt);
      /* coming home, the slant rides up the plate's lip */
      var pushed = angle < was && angle > 0.004 && angle < CLEAR ? 1 : 0;
      if (angle > was || angle <= 0.004 || angle >= CLEAR) {
        drawn = Math.max(0, drawn - 14 * dt);
      } else if (pushed) drawn = Math.min(1, drawn + 14 * dt);
      was = angle;
      spindle.rotation.z = turn * TURN;
      bolt.position.x = edge - Math.max(turn, drawn) * THROW;
      latch.ready = turn > 0.95;
    };
    latch.dispose = function () {
      own.forEach(function (o) { o.dispose(); });
    };
    latch.update(0, 0);
    return latch;
  }

  return { create: create };
})();
