/* The ambulance cot with a patient on it (original work, built in code).
 *
 *   var s = RC.models.patientStretcher.create(variant)
 *   scene.add(s.root)     origin on the ground under the middle of the cot;
 *                         the head end points to -Z, as an ambulance's nose does
 *   s.transfer(t)         pickup: 0 the patient lies on a board on the road
 *                         beside the lowered cot (+X side), 1 strapped onto the
 *                         raised cot, ready to roll
 *   s.dock(ambulance)     stands the cot behind the ambulance, in line with it,
 *                         and hangs its open rear doorway on the ambulance
 *   s.load(t)             after dock: 0 behind the bumper, 1 inside, doors shut
 *   s.handover(t)         at the hospital, after dock: load() backwards
 *   s.dispose()           takes the cot and the doors away again
 *
 * The caller moves t over a few seconds (2 to 3 looks right) and may move
 * s.root to roll the cot about. Meters, +Y up.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.patientStretcher = (function () {
  'use strict';

  var UP = 0.72;       /* frame height rolling: clears the rear bumper */
  var DOWN = 0.22;     /* frame height for taking the patient on */
  var WHEEL = 0.075;
  var LEG = UP - WHEEL;
  var BEDDING = 0.13;  /* frame to the top of the mattress */
  var HALF = 0.98;     /* half the length of the cot */
  var BESIDE = 0.92;   /* the board on the road, from the middle of the cot */
  var BEHIND = 1.25;   /* middle of the cot behind the bumper before loading */
  var INSIDE = -1.3;   /* and once it is in */

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function smooth(v) { v = clamp01(v); return v * v * (3 - 2 * v); }

  function create(variant) {
    var owned = [];
    function mat(color, rough, metal) {
      var m = new THREE.MeshStandardMaterial({ color: color, roughness: rough, metalness: metal || 0 });
      owned.push(m);
      return m;
    }
    var steel = mat(0xb9c0c4, 0.35, 0.8), dark = mat(0x1d2023, 0.8), pad = mat(0x25282d, 0.65),
      sheet = mat(0xe9ebe6, 0.85), blanket = mat(0xa8262c, 0.92), orange = mat(0xd9791c, 0.6),
      belt = mat(0x17181a, 0.7);
    blanket.side = THREE.DoubleSide;

    function mesh(parent, geometry, material, x, y, z) {
      owned.push(geometry);
      var m = new THREE.Mesh(geometry, material);
      m.position.set(x || 0, y || 0, z || 0);
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
      return m;
    }
    function box(parent, w, h, d, material, x, y, z) {
      return mesh(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z);
    }
    /* a tube along x, y or z */
    function tube(parent, r, len, axis, material, x, y, z) {
      var m = mesh(parent, new THREE.CylinderGeometry(r, r, len, 10), material, x, y, z);
      if (axis === 'x') m.rotation.z = Math.PI / 2;
      if (axis === 'z') m.rotation.x = Math.PI / 2;
      return m;
    }

    var root = new THREE.Group();
    root.name = 'patient-stretcher';
    var sled = new THREE.Group();     /* all that slides into the ambulance */
    var deck = new THREE.Group();     /* all that rises with the frame */
    root.add(sled);
    sled.add(deck);

    [-1, 1].forEach(function (side) {
      tube(deck, 0.022, HALF * 2, 'z', steel, side * 0.29, 0, 0);
      tube(deck, 0.014, 1.1, 'z', steel, side * 0.33, 0.16, 0.05);   /* side rail */
      [-0.48, 0.58].forEach(function (z) { tube(deck, 0.012, 0.17, 'y', steel, side * 0.33, 0.08, z); });
    });
    [-HALF, -0.5, 0, 0.5, HALF].forEach(function (z) { tube(deck, 0.018, 0.58, 'x', steel, 0, 0, z); });
    box(deck, 0.56, 0.02, HALF * 2 - 0.04, dark, 0, 0.03, 0);
    box(deck, 0.55, 0.09, HALF * 2 - 0.06, pad, 0, 0.085, 0);
    box(deck, 0.42, 0.07, 0.30, sheet, 0, BEDDING + 0.025, -0.74);     /* pillow */

    /* two leg frames; both fold back, away from the vehicle */
    var legs = [-0.75, 0.35].map(function (z) {
      var pivot = new THREE.Group();
      pivot.position.z = z;
      sled.add(pivot);
      var wheels = [];
      [-1, 1].forEach(function (side) {
        tube(pivot, 0.018, LEG, 'y', steel, side * 0.26, -LEG / 2, 0);
        var wheel = new THREE.Group();
        wheel.position.set(side * 0.29, -LEG, 0);
        pivot.add(wheel);
        tube(wheel, WHEEL, 0.045, 'x', dark);
        tube(wheel, 0.028, 0.055, 'x', steel);
        wheels.push(wheel);
      });
      tube(pivot, 0.014, 0.52, 'x', steel, 0, -LEG * 0.6, 0);
      [-1, 1].forEach(function (side) {     /* braces up to the frame */
        var run = 0.26, drop = LEG * 0.6;
        var brace = tube(pivot, 0.012, Math.sqrt(run * run + drop * drop), 'y', steel,
          side * 0.26, -drop / 2, run / 2);
        brace.rotation.x = -Math.atan2(run, drop);
      });
      return { z: z, pivot: pivot, wheels: wheels };
    });

    /* the board and the patient on it; origin on the underside, head to -Z */
    var bed = new THREE.Group();
    sled.add(bed);
    box(bed, 0.46, 0.035, 1.86, orange, 0, 0.018, 0);
    var body = new THREE.Group();
    bed.add(body);
    var figure = patient(variant || 0);
    body.add(figure.group);
    body.updateMatrixWorld(true);
    cover(figure.skin || figure.group);

    /* the packed person, laid on the back with the arms along the sides */
    function patient(n) {
      var src = null, made = null;
      var person = n === 'dad' ? RC.models.characters.dadHurt() : RC.models.characters.pedestrian(n);
      person.traverse(function (o) { if (o.isMesh && !src) src = o; });
      if (src && src.geometry && src.geometry.getIndex()) made = RC.models.characters.skin(src, person.name);
      var lay = new THREE.Group();
      lay.rotation.x = Math.PI / 2;           /* head to +Z, face up */
      if (made) {
        made.pivot.position.copy(src.position);
        made.pivot.quaternion.copy(src.quaternion);
        made.pivot.scale.copy(src.scale);
        src.parent.add(made.pivot);
        src.parent.remove(src);
        src.geometry.dispose();
        made.rig.armL.rotation.z = 0.04;
        made.rig.armR.rotation.z = -0.04;
        /* lying down, the feet point: the toes do not stand straight up */
        [made.rig.footL, made.rig.footR].forEach(function (f) { if (f) f.rotation.x = -0.95; });
      }
      lay.add(person);
      var turn = new THREE.Group();
      turn.rotation.y = Math.PI;              /* head to -Z */
      turn.add(lay);
      turn.updateMatrixWorld(true);
      var bounds = measured(made ? made.skinned : turn);
      turn.position.set(-(bounds.min.x + bounds.max.x) / 2, 0.035 - bounds.min.y,
        -(bounds.min.z + bounds.max.z) / 2);
      return { group: turn, skin: made && made.skinned };
    }

    /* every vertex where the pose puts it, in world axes */
    function points(o, visit) {
      var v = new THREE.Vector3();
      o.updateMatrixWorld(true);
      o.traverse(function (m) {
        if (!m.isMesh) return;
        if (m.isSkinnedMesh) m.skeleton.update();
        var n = m.geometry.getAttribute('position').count;
        for (var i = 0; i < n; i++) visit(m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld));
      });
    }
    function measured(o) {
      var b = new THREE.Box3();
      points(o, function (v) { b.expandByPoint(v); });
      return b;
    }

    /* A blanket from the chest to the feet, draped over what lies under it,
       and two straps over the blanket. */
    function cover(skin) {
      var NX = 17, NZ = 31, z0 = -0.36, z1 = 1.04, half = 0.37;
      var high = [], i, j;
      for (i = 0; i < NX * NZ; i++) high[i] = 0.05;
      var need;
      /* half the width of the blanket along row j: narrower towards the feet */
      function wide(j) { return half * (1 - 0.18 * smooth((j / (NZ - 1) - 0.45) / 0.55)); }
      points(skin, function (v) {
        var c = Math.round((v.z - z0) / (z1 - z0) * (NZ - 1));
        var a = Math.round((v.x / wide(c) + 1) / 2 * (NX - 1));
        a = Math.max(1, Math.min(NX - 2, a));      /* the hem itself lies low */
        for (var da = -1; da <= 1; da++) {
          for (var dc = -1; dc <= 1; dc++) {
            var x = a + da, z = c + dc;
            if (x < 0 || x >= NX || z < 0 || z >= NZ) continue;
            high[z * NX + x] = Math.max(high[z * NX + x], v.y + 0.042);
          }
        }
      });
      need = high.slice();
      /* cloth spans the hollows: between arm and side, between the legs;
         towards the toes each foot shows for itself */
      for (j = 0; j < NZ * 0.65; j++) {
        var row = high.slice(j * NX, (j + 1) * NX);
        for (i = 1; i < NX - 1; i++) {
          high[j * NX + i] = Math.max(row[i],
            Math.min(Math.max.apply(null, row.slice(0, i)), Math.max.apply(null, row.slice(i + 1))));
        }
      }
      for (var pass = 0; pass < 5; pass++) {
        var was = high.slice();
        for (j = 1; j < NZ - 1; j++) {
          for (i = 1; i < NX - 1; i++) {
            var k = j * NX + i;
            high[k] = Math.max(was[k], (was[k - 1] + was[k + 1] + was[k - NX] + was[k + NX]) / 4);
          }
        }
      }
      /* and falls away from what it lies on, to the sides and past the
         toes, in a slope and not as a wall */
      function fall(k, from, step) { high[k] = Math.max(high[k], high[from] - step); }
      for (j = 0; j < NZ; j++) {
        for (i = 1; i < NX; i++) fall(j * NX + i, j * NX + i - 1, 0.045);
        for (i = NX - 2; i >= 0; i--) fall(j * NX + i, j * NX + i + 1, 0.045);
      }
      for (j = 1; j < NZ; j++) {
        for (i = 0; i < NX; i++) fall(j * NX + i, (j - 1) * NX + i, 0.075);
      }
      for (j = NZ - 2; j >= 0; j--) {
        for (i = 0; i < NX; i++) fall(j * NX + i, (j + 1) * NX + i, 0.035);
      }
      /* round over the sides and the end, never into what lies under it */
      for (j = 0; j < NZ; j++) {
        for (i = 0; i < NX; i++) {
          var k2 = j * NX + i;
          var cap = Math.min(0.055 + (1 - Math.abs(i / (NX - 1) * 2 - 1)) * 0.5,
            0.04 + (NZ - 1 - j) * 0.032);
          high[k2] = Math.max(need[k2], Math.min(high[k2], cap));
        }
      }
      function at(i, j) {
        /* tucked in at the sides and at the foot */
        if (i === 0 || i === NX - 1 || j === NZ - 1) return 0.04;
        return high[j * NX + i];
      }
      function strip(j0, j1, lift, material) {
        var pos = [], index = [], rows = j1 - j0 + 1;
        for (var j = j0; j <= j1; j++) {
          for (var i = 0; i < NX; i++) {
            pos.push((i / (NX - 1) * 2 - 1) * wide(j), at(i, j) + lift, z0 + (z1 - z0) * j / (NZ - 1));
          }
        }
        for (var r = 0; r < rows - 1; r++) {
          for (var c = 0; c < NX - 1; c++) {
            var q = r * NX + c;
            index.push(q, q + NX, q + 1, q + 1, q + NX, q + NX + 1);
          }
        }
        var g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setIndex(index);
        g.computeVertexNormals();
        mesh(bed, g, material);
      }
      strip(0, NZ - 1, 0, blanket);
      strip(0, 2, 0.006, sheet);      /* turned-down sheet at the chest */
      strip(7, 9, 0.008, belt);
      strip(19, 21, 0.008, belt);
    }

    var height = UP;
    function setFrame(h, travel, bumper) {
      height = h;
      deck.position.y = h;
      legs.forEach(function (leg) {
        var a = Math.acos(clamp01((h - WHEEL) / LEG));
        if (bumper !== undefined) {
          /* a leg frame folds as it reaches the bumper */
          a = Math.max(a, smooth((bumper + 0.4 - (travel + leg.z)) / 0.4) * Math.PI / 2);
        }
        leg.pivot.position.y = h;
        leg.pivot.rotation.x = -a;
        leg.wheels.forEach(function (w) { w.rotation.x = a; });
      });
    }

    function transfer(t) {
      t = clamp01(t);
      sled.position.set(0, 0, 0);
      var across = smooth(t / 0.55);
      var rise = smooth((t - 0.55) / 0.45);
      setFrame(DOWN + (UP - DOWN) * rise);
      var rest = height + BEDDING;
      /* lifted off the road, over the edge of the cot, set down */
      bed.position.set(BESIDE * (1 - across),
        rest * across + Math.sin(Math.PI * across) * 0.22, 0);
      if (across >= 1) bed.position.y = rest;
    }

    var doors = null, bumper = 0;

    /* The body is one closed skin, so the doorway is cut out of it while the
       doors are open, and the compartment stands behind the cut. */
    function hangDoors(ambulance) {
      var z = bumper - 0.13, g = new THREE.Group();
      g.name = 'patient-doorway';
      var fitted = RC.models.emergencySeats && RC.models.emergencySeats.of(ambulance);
      var ownRoom = fitted && fitted.drawsCompartment;
      var wall = mat(0xe4e7e2, 0.8), floor = mat(0x5d6368, 0.75), white = mat(0xf1f3ee, 0.35, 0.1),
        glass = mat(0x1c262d, 0.15, 0.4), seat = mat(0x2f4f78, 0.7), green = mat(0x2f7d55, 0.6),
        lamp = mat(0xffffff, 0.5);
      wall.emissive.set(0x3a3c3a);
      lamp.emissive.set(0xfff6e0);
      var room = new THREE.Group();
      g.add(room);
      var front = -0.35, deep = z - front, mid = (z + front) / 2;
      box(room, 1.66, 0.04, deep, floor, 0, 0.60, mid);
      box(room, 1.66, 0.04, deep, wall, 0, 2.15, mid);
      [-1, 1].forEach(function (side) {
        if (!ownRoom || side < 0) box(room, 0.03, 1.56, deep, wall, side * 0.83, 1.38, mid);
      });
      box(room, 1.66, 1.56, 0.03, wall, 0, 1.38, front);
      box(room, 0.5, 0.36, 0.02, glass, 0, 1.62, front + 0.02);           /* to the cab */
      box(room, 0.24, 0.02, deep - 0.5, lamp, 0, 2.12, mid);
      if (!ownRoom) {
        box(room, 0.30, 0.36, 1.7, seat, -0.66, 0.80, 0.95);              /* bench */
        box(room, 0.09, 0.42, 1.7, seat, -0.77, 1.30, 0.95);
        box(room, 0.28, 0.40, 1.9, white, 0.67, 1.88, 0.90);              /* lockers */
        [0.3, 0.9, 1.5].forEach(function (d) { box(room, 0.012, 0.30, 0.02, steel, 0.52, 1.88, d); });
        box(room, 0.16, 0.34, 0.36, blanket, 0.73, 1.34, 0.55);
        box(room, 0.14, 0.28, 0.30, dark, 0.74, 1.36, 1.15);              /* monitor */
        tube(room, 0.07, 0.5, 'y', green, 0.72, 0.90, 0.1);               /* oxygen */
      }
      tube(room, 0.015, deep - 0.6, 'z', steel, -0.3, 2.05, mid);
      box(room, 1.66, 0.05, 0.05, steel, 0, 0.60, z);
      var leaves = [-1, 1].map(function (side) {
        var hinge = new THREE.Group();
        hinge.position.set(side * 0.86, 0, z + 0.05);
        g.add(hinge);
        box(hinge, 0.85, 1.55, 0.045, white, -side * 0.425, 1.375, 0);
        box(hinge, 0.56, 0.48, 0.055, glass, -side * 0.43, 1.68, 0);
        box(hinge, 0.85, 0.07, 0.05, blanket, -side * 0.425, 1.06, 0);
        return { side: side, hinge: hinge };
      });

      var skins = [];
      ambulance.traverse(function (o) { if (o.isMesh) skins = skins.concat(o.material); });
      ambulance.add(g);
      ambulance.updateMatrixWorld(true);
      var cut = [[0, 0, -1, z - 0.3], [1, 0, 0, -0.81], [-1, 0, 0, -0.81], [0, 1, 0, -2.13], [0, -1, 0, 0.62]]
        .map(function (c) {
          return new THREE.Plane(new THREE.Vector3(c[0], c[1], c[2]), c[3]).applyMatrix4(ambulance.matrixWorld);
        });
      var isCut = false;
      function setCut(on) {
        if (on === isCut) return;
        isCut = on;
        if (on) RC.core.renderer.localClippingEnabled = true;
        skins.forEach(function (m) {
          m.clippingPlanes = on ? cut : null;
          m.clipIntersection = on;
          m.needsUpdate = true;
        });
      }
      return {
        group: g,
        open: function (k) {
          g.visible = k > 0.001;
          setCut(k > 0.001);
          leaves.forEach(function (l) { l.hinge.rotation.y = l.side * k * 2.3; });
        },
        remove: function () {
          setCut(false);
          ambulance.remove(g);
        }
      };
    }

    function dock(ambulance) {
      if (doors) doors.remove();
      bumper = ambulance.userData.size.z / 2;
      doors = hangDoors(ambulance);
      ambulance.updateMatrixWorld(true);
      root.position.set(0, 0, bumper + BEHIND).applyMatrix4(ambulance.matrixWorld);
      ambulance.getWorldQuaternion(root.quaternion);
      load(0);
    }

    function load(t) {
      if (!doors) return;
      t = clamp01(t);
      var travel = (INSIDE - BEHIND) * smooth((t - 0.05) / 0.77);
      sled.position.set(0, 0, travel);
      setFrame(UP, travel, -BEHIND);
      bed.position.set(0, UP + BEDDING, 0);
      /* behind shut doors there is nothing to draw */
      sled.visible = t < 0.999;
      doors.open(1 - smooth((t - 0.83) / 0.17));
    }

    /* the ambulance is whole again, as before dock() */
    function shut() {
      if (doors) doors.remove();
      doors = null;
    }

    function dispose() {
      if (root.parent) root.parent.remove(root);
      if (doors) doors.remove();
      doors = null;
      owned.forEach(function (o) { o.dispose(); });
    }

    /* where things are now, in the cot's own frame: the middle of the
       board and its underside, the frame, and how far the cot has slid in */
    function where() {
      return { board: bed.position.x, under: bed.position.y, frame: height,
        travel: sled.position.z, shown: sled.visible, bumper: -BEHIND };
    }

    transfer(1);
    return {
      root: root,
      transfer: transfer,
      dock: dock,
      load: load,
      where: where,
      shut: shut,
      handover: function (t) { load(1 - clamp01(t)); },
      dispose: dispose
    };
  }

  /* Draws a doorway once, cut and all, so that the first dock() in a round
     does not stall on new shaders. What it built is kept: disposing of it
     would throw the shaders away again. */
  var warm = null;
  function warmUp(cam) {
    if (warm || !RC.models.vehicles) return;
    var scene = RC.core.scene, car = RC.car.state;
    var ambulance = RC.models.vehicles.ambulance(), cot = create(0);
    ambulance.position.copy(car.pos);
    ambulance.rotation.y = car.heading;
    scene.add(ambulance, cot.root);
    cot.dock(ambulance);
    cot.load(0.3);
    RC.core.renderer.render(scene, cam);
    cot.load(1);
    scene.remove(ambulance, cot.root);
    warm = [ambulance, cot];
  }

  return { create: create, warmUp: warmUp };
})();
