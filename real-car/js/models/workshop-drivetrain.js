/* Real Car — the transmission the workshop shows under the car while it
 * looks at the gearbox: the housing where it sits, the gears inside it
 * through the open sides (the local cutaway), and the driveline out to
 * the wheels that drive. The housing is the one made for the car's kind
 * (js/data/transmissions.js), the gear count is the ratio count of the
 * box on trial, and a proposed box glows amber until it is bought; a
 * rejected pick or a cancellation takes it all off again. Built for the
 * visit only, on the driven car's own nodes.
 *
 * RC.models.workshopDrivetrain.update(dt, mesh, state)   every frame
 * RC.models.workshopDrivetrain.close()
 * The car's anatomy and the parts on trial come from
 * js/models/workshop-running-gear.js, which also owns the cutaway; the
 * case and the train inside it are drawn by
 * js/models/workshop-gearbox-details.js, the differential on the driven
 * axle by js/models/workshop-differential.js.
 *
 * Which wheels drive is as in real life: a hatch pulls from the front,
 * a sedan, a coupe and a van push from the back.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.workshopDrivetrain = (function () {
  'use strict';

  /* the housing each kind of car takes, in metres */
  var HOUSING = {
    van: { w: 0.36, h: 0.30, l: 0.66 },
    sedan: { w: 0.30, h: 0.25, l: 0.58 },
    sports: { w: 0.27, h: 0.21, l: 0.52 },
    compact: { w: 0.34, h: 0.27, l: 0.48 }
  };
  var now = null;
  var amber = null;

  var SLOTS = { transmission: true, flywheel: true, clutch: true, differential: true };
  /* what each fitted flywheel and clutch looks like: thickness in metres */
  var FLYWHEEL = { stock: { skin: 'cast', t: 0.050 },
    'flywheel-sports': { skin: 'steel', t: 0.032 },
    'flywheel-race': { skin: 'steel', t: 0.018, holes: 8 } };
  var CLUTCH = { stock: 'cast', 'clutch-sports': 'yellow', 'clutch-race': 'blue' };

  /* a box on trial, not yet bought: it glows until it is paid for */
  function proposed() {
    if (!amber) {
      amber = new THREE.MeshStandardMaterial({ color: 0xffb340, roughness: 0.4, metalness: 0.6 });
      amber.name = 'workshop-proposed';
      amber.emissive.setHex(0xff9a1e).multiplyScalar(0.55);
    }
    return amber;
  }

  function resolve(name) {
    return name === 'proposed' ? proposed() : RC.models.workshopRunningGear.material(name);
  }

  function kindOf(state, parts) {
    var id = parts.transmission;
    var box = id && RC.data.gearboxes && RC.data.gearboxes[id];
    if (box) return box.kind;
    if (RC.tuningParts && RC.tuningParts.takes && state.car) {
      return RC.tuningParts.takes(state.car.model);
    }
    return 'sedan';
  }

  function ratiosOf(kind, parts) {
    var id = parts.transmission;
    var box = id && RC.data.gearboxes && RC.data.gearboxes[id];
    if (box) return box.ratios;
    var stock = RC.data.transmissions && RC.data.transmissions[kind];
    return (stock || RC.data.transmissions.sedan).ratios;
  }

  function onTrial(state, parts, slot) {
    return !!parts[slot] && parts[slot] !== (state.fitted || {})[slot];
  }

  /* the bellhousing ahead of the box, cut open to show the flywheel, the
     clutch plate and the pressure plate, drawn apart along the shaft so
     each one shows; end: the box's face */
  function bellhousing(b, state, parts, w, y, end) {
    var l = 0.30, r = 0.115, gap = 0.085, front = end - l;
    var wheel = FLYWHEEL[parts.flywheel] || FLYWHEEL.stock;
    var wheelSkin = onTrial(state, parts, 'flywheel') ? 'proposed' : wheel.skin;
    var plateSkin = onTrial(state, parts, 'clutch') ? 'proposed' : CLUTCH[parts.clutch] || CLUTCH.stock;
    var face = front + 0.025 + wheel.t;
    function disc(skin, radius, t, z) { b.can(skin, radius, t, 0, y, z, Math.PI / 2, 0, 28); }
    [-1, 1].forEach(function (s) { b.box('cast', w, 0.016, l, 0, y + s * (r + 0.014), end - l / 2); });
    disc(wheelSkin, r, wheel.t, face - wheel.t / 2);
    for (var i = 0; i < (wheel.holes || 0); i++) {
      var a = i * Math.PI * 2 / wheel.holes;
      b.can('cast', 0.016, 0.004, Math.cos(a) * r * 0.68, y + Math.sin(a) * r * 0.68,
        face - wheel.t - 0.002, Math.PI / 2, 0, 12);
    }
    disc(plateSkin, r * 0.88, 0.016, face + gap);
    disc('steel', r * 0.9, 0.022, face + 2 * gap);
    disc('steel', 0.022, end - front, (front + end) / 2);
  }

  function remove(group) {
    if (!group) return;
    if (group.parent) group.parent.remove(group);
    group.traverse(function (o) {
      if (!o.isMesh) return;
      o.geometry.dispose();
      if (o.userData.ownMaterial) o.material.dispose();
    });
  }

  function close() {
    if (!now) return;
    remove(now.group);
    now = null;
  }

  /* the housing with its sides open, the gears on their shafts inside,
     and the driveline out to the driven wheels */
  function build(state, parts, car, wheels) {
    var rg = RC.models.workshopRunningGear;
    var kind = kindOf(state, parts);
    var drive = RC.vehicleHandling.profile(kind).driven;
    var dims = HOUSING[kind] || HOUSING.sedan;
    var ratios = ratiosOf(kind, parts);
    var skin = onTrial(state, parts, 'transmission') ? 'proposed' : 'cast';
    var size = car.userData && car.userData.size || { x: 1.8, z: 4.5, height: 1.45 };
    var b = rg.builder(resolve), line = rg.builder(resolve), bell = rg.builder(resolve);

    var zs = wheels.map(function (w) { return w.z; });
    var frontZ = Math.min.apply(null, zs), rearZ = Math.max.apply(null, zs);
    var radius = wheels.length ? wheels[0].radius : 0.33;
    /* where it sits: a transaxle between the front wheels, otherwise in
       the middle tunnel, where the workshop camera looks */
    var zc = drive === 'front' ? frontZ + 0.32 : -0.08 * size.z;
    var bottom = 0.13, top = bottom + dims.h * 0.8;
    var w = dims.w, l = dims.l;

    /* the shaped case and the train inside it (workshop-gearbox-details.js);
       the shaft heights come back so the attachments meet them */
    var box = RC.data.gearboxes[parts.transmission] || {};
    var io = RC.models.workshopGearboxDetails.build(b, {
      w: w, l: l, zc: zc, bottom: bottom, top: top, skin: skin,
      ratios: ratios, cvt: !!box.cvt
    });

    /* the differential: on the rear axle, or in a transaxle just behind
       the box, where its output shaft reaches it */
    var diff = RC.models.workshopDifferential, dif = rg.builder(resolve);
    var axleY = drive === 'rear' ? radius * 0.85 : io.yOut;
    var axleZ = drive === 'rear' ? rearZ : zc + l / 2 + 0.12;
    var ends = diff.build(dif, { y: axleY, z: axleZ, part: parts[diff.SLOT],
      trial: onTrial(state, parts, diff.SLOT) });

    if (drive === 'rear') {
      /* the prop shaft back to the pinion, and half shafts out */
      line.pipe('steel', 0.026, [[0, io.yOut, zc + l / 2], [0, axleY, ends.noseZ]]);
    }
    wheels.forEach(function (wh) {
      if (wh.z !== (drive === 'rear' ? rearZ : frontZ)) return;
      var x0 = Math.sign(wh.x) * ends.half, x1 = wh.x * 0.82;
      if (drive === 'rear') {
        line.pipe('steel', 0.022, [[x0, axleY, rearZ], [x1, axleY, rearZ]]);
      } else {
        line.pipe('steel', 0.022, [[x0, axleY, axleZ],
          [wh.x * 0.6, radius * 0.9, (axleZ + frontZ) / 2],
          [x1, radius * 0.85, frontZ]]);
      }
    });

    /* a car that drives itself through a CVT's belt has no clutch to show */
    if (!box.cvt) {
      bellhousing(bell, state, parts, w, io.yIn, zc - l / 2);
    }

    var g = new THREE.Group();
    g.name = 'workshop-drivetrain';
    /* the focus measures the housing, while the attachment shafts stay in view */
    g.add(b.group('workshop-gearbox', 'workshop-drivetrain'));
    g.add(line.group('workshop-driveline'));
    g.add(dif.group('workshop-differential'));
    g.add(bell.group('workshop-bellhousing'));
    car.add(g);
    return g;
  }

  function update(dt, mesh, state) {
    var car = state && state.mesh || mesh;
    if (!state || !state.open || !car || !SLOTS[state.slot] ||
        !RC.models.workshopRunningGear || !RC.models.workshopGearboxDetails ||
        !RC.data.gearboxes) {
      if (now) close();
      return;
    }
    if (now && now.car !== car) close();
    var rg = RC.models.workshopRunningGear;
    var parts = rg.shown(state);
    var key = kindOf(state, parts) + Object.keys(SLOTS).map(function (slot) {
      return '|' + (parts[slot] || 'stock') + (onTrial(state, parts, slot) ? ' trial' : '');
    }).join('');
    if (now && now.key === key) return;
    close();
    var wheels = rg.wheels(car);
    if (!wheels.length) return;
    now = { car: car, key: key, group: build(state, parts, car, wheels) };
  }

  return { update: update, close: close };
})();
