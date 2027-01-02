/* Real Car — js/models/tower-cabin.js: the furnished control cabin inside
 * the airport tower's glazed cab.
 *
 * RC.models.towerCabin = { build(opts) }
 *
 * build({r, floorY}) returns the cabin fittings in the tower's own frame
 * (the frame the finished controlTower() group is in):
 *   { group, colliders, shaftOpening, floorY, radius }
 * The console faces +Z — the runway (z 468..492) and the apron lie south
 * of the tower at (48, 418) — with the chair behind it, so the controller
 * looks over the instruments through the glass. Nothing stands against
 * the glass ring and nothing enters the middle disc: shaftOpening names
 * the clear circle the access work cuts the cabin floor opening in (the
 * climb up the shaft comes out there). colliders are the solid furniture
 * bounds {x0, x1, z0, z1, top} for that work.
 *
 * Load AFTER js/models/terminal-fittings.js — the shared vertex-coloured
 * Builder (one draw call for all the small fittings) comes from there.
 * Classic script; needs THREE. */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};
  var models = RC.models = RC.models || {};

  function build(opts) {
    var tf = models.terminalFittings;
    var Builder = tf && tf.Builder;
    if (!Builder) return null;
    opts = opts || {};
    var R = opts.r || 3.2, F = opts.floorY === undefined ? 9.25 : opts.floorY;
    var b = new Builder(), colliders = [];
    function put(sx, sy, sz, css, x, yBase, z, solid) {
      b.box(sx, sy, sz, x, yBase + sy / 2, z, css);
      if (solid) colliders.push({ x0: x - sx / 2, x1: x + sx / 2,
        z0: z - sz / 2, z1: z + sz / 2, top: yBase + sy });
    }

    /* the console: a U opening toward the middle of the cab, its desk
       between the chair and the south glass, over which the runway shows */
    put(2.6, 0.78, 0.7, '#5a6470', 0, F, 2.35, true);          /* main desk */
    put(2.7, 0.06, 0.8, '#8a929c', 0, F + 0.78, 2.35);         /* desk top */
    [-1, 1].forEach(function (s) {
      put(0.7, 0.78, 1.2, '#5a6470', s * 1.55, F, 1.75, true); /* side wings */
      put(0.8, 0.06, 1.3, '#8a929c', s * 1.55, F + 0.78, 1.75);
    });

    /* instruments on the desk top, screens toward the chair */
    [-0.8, 0, 0.8].forEach(function (x) {
      put(0.55, 0.32, 0.05, '#1c2833', x, F + 0.84, 2.5);
      b.quadN(x, F + 1.0, 2.46, -1, 0, 0, 0, 1, 0, 0.47, 0.24, 0, 0, -1,
        new THREE.Color('#7fb2d9'));                            /* screen face */
    });
    put(0.4, 0.25, 0.3, '#3a3f45', 1.05, F + 0.84, 2.2);        /* radio stack */
    put(0.5, 0.06, 0.25, '#e8e4d8', -1.05, F + 0.84, 2.2);      /* strip bay */
    for (var i = 0; i < 3; i++) {
      put(0.12, 0.02, 0.2, '#f0ece0', -1.2 + i * 0.15, F + 0.9, 2.2);
    }

    /* the chair, behind the console, facing the runway (+Z) */
    put(0.14, 0.45, 0.14, '#3a3f45', 0, F, 1.75);               /* column */
    put(0.5, 0.12, 0.5, '#2f3a46', 0, F + 0.45, 1.75, true);   /* seat */
    put(0.5, 0.55, 0.08, '#2f3a46', 0, F + 0.57, 1.46);         /* back */

    var group = new THREE.Group();
    var mesh = new THREE.Mesh(b.geometry(), new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.7, metalness: 0.05,
      /* the cab's own light: no sun reaches in through the tinted glass,
         and the cabin reads lit when the beacon burns after dark */
      emissive: '#3a362e', emissiveIntensity: 0.5
    }));
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    group.add(mesh);

    return {
      group: group,
      colliders: colliders,
      /* the clear middle: the access work cuts the floor opening here */
      shaftOpening: { x: 0, z: 0, r: 1.4 },
      floorY: F,
      radius: R
    };
  }

  models.towerCabin = { build: build };
})();
