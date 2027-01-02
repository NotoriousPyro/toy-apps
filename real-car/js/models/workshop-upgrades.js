/* Real Car — the parts that change in the engine bay, and the local view of
 * the part being considered. The bay and all positions are in the car model's
 * metres, with -Z ahead, just like models/workshop-engine.js.
 *
 * RC.models.workshopUpgrades.build(bay, parts, slot) -> THREE.Group
 *   parts  the fitted or proposed slot map
 *   slot   the selected catalogue slot; its fine outline and, for internals,
 *          its sectioned assembly are built into this group
 *   userData.anchors  component positions for the workshop camera
 *   userData.selection  slot -> { box, face }: the bounds of what was built
 *          for it and the direction its visible face looks
 *   userData.cutaway  whether this build contains the internal assembly
 * RC.models.workshopUpgrades.largest  the biggest version of every slot, so
 *   one view can be sized for all of a part's versions */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.workshopUpgrades = (function () {
  'use strict';

  var lineMaterial = null;
  var LARGEST = { filter: 'filter-race', intake: 'intake-race', manifold: 'manifold-race',
    ecu: 'ecu-race', turbo: 'turbo-conversion', stage: 'turbo-stage-3',
    intercooler: 'intercooler-race', cams: 'cams-race', pistons: 'pistons-race',
    balancing: 'balancing', oilcooler: 'oilcooler-race' };

  function level(parts, slot) {
    var id = parts && parts[slot];
    if (!id) return 0;
    if (id === true) return 1;
    if (slot === 'stage') {
      var match = /^turbo-stage-(\d+)$/.exec(id);
      return match ? Number(match[1]) : 0;
    }
    if (slot === 'turbo') return id === 'turbo-conversion' ? 1 : 0;
    if (slot === 'balancing') return id === 'balancing' ? 1 : 0;
    if (/-race$/.test(id)) return 2;
    if (/-sports$/.test(id)) return 1;
    return 1;
  }

  function ink() {
    if (!lineMaterial) {
      lineMaterial = new THREE.LineBasicMaterial({ color: 0xf0b712,
        transparent: true, opacity: 0.72, depthWrite: false });
    }
    return lineMaterial;
  }

  function build(bay, parts, slot) {
    parts = parts || {};
    var k = RC.models.workshopEngine.kit(bay), anchors = {};
    var put = k.put, box = k.box, can = k.can, pipe = k.pipe, hose = k.hose, bolt = k.bolt;
    var x = k.x, z = k.z, under = k.under, W = k.W, L = k.L;

    /* These are the same engine reference points as the stock bay. Keeping
       them here lets every feed end on the actual head, plenum or radiator. */
    var eTop = under(0.46, 0.085), ex = x(-0.04), ez = z(0.45);
    var eW = Math.min(0.62, 1.05 * W), eD = Math.min(0.36, 0.44 * L);
    var pz = z(0.18), py = under(0.18, 0.1);
    var ax = x(-0.72), ay = under(0.6, 0.15), az = z(0.6);
    var throttleX = ex - eW * 0.49;

    k.select('filter');
    /* The air box is a real replacement, not an extra box over the stock
       one. The lid colour and the element change with the catalogue level. */
    var filterLevel = level(parts, 'filter');
    var filterW = 0.36 * W * (1 + filterLevel * 0.08);
    var filterD = 0.3 * L * (1 + filterLevel * 0.06);
    box('black', filterW, 0.13 + filterLevel * 0.012, filterD, ax, ay - 0.04, az);
    box(filterLevel === 1 ? 'blue' : filterLevel === 2 ? 'red' : 'plastic',
      filterW + 0.02 * W, 0.045, filterD + 0.02 * L, ax, ay + 0.045 + filterLevel * 0.006, az);
    for (var f = -2; f <= 2; f++) {
      box(filterLevel ? 'alloy' : 'black', filterW * 0.84, 0.008, 0.014,
        ax, ay + 0.07 + filterLevel * 0.006, az + f * 0.045 * L);
    }
    [-1, 1].forEach(function (s) {
      box('steel', 0.012, 0.06, 0.028, ax + s * filterW * 0.53, ay + 0.02, az);
      bolt(ax + s * filterW * 0.53, ay + 0.052, az);
    });
    /* The air-box mounting feet stay connected to the bay wall. */
    [-1, 1].forEach(function (s) {
      box('steel', 0.025, 0.025, filterD * 0.7, ax + s * filterW * 0.58, ay - 0.1, az);
      bolt(ax + s * filterW * 0.58, ay - 0.085, az - filterD * 0.25);
      bolt(ax + s * filterW * 0.58, ay - 0.085, az + filterD * 0.25);
    });
    can('alloy', 0.047 + filterLevel * 0.004, 0.07, ax, ay + 0.02, az + filterD * 0.53,
      Math.PI / 2, 0, 16);
    anchors.filter = new THREE.Vector3(ax, ay + 0.04, az);

    /* The intake duct runs from that air box to a throttle body on the
       plenum. Sports and race parts have a larger bore and different
       couplers, but keep the same connected route. */
    k.select('intake');
    var intakeLevel = level(parts, 'intake');
    var intakeR = 0.042 + intakeLevel * 0.005;
    hose(intakeR, [[ax, ay + 0.02, az + filterD * 0.53],
      [x(-0.72), under(0.3, 0.12), z(0.28)], [throttleX - 0.035, py, pz]],
      intakeLevel === 2 ? 'black' : 'rubber');
    can(intakeLevel === 1 ? 'blue' : intakeLevel === 2 ? 'red' : 'alloy',
      0.05 + intakeLevel * 0.005, 0.07 + intakeLevel * 0.008,
      throttleX, py, pz, 0, Math.PI / 2, 18);
    can('black', 0.032 + intakeLevel * 0.003, 0.012,
      throttleX + 0.042, py, pz, 0, Math.PI / 2, 16);
    box('steel', 0.018, 0.09, 0.025, throttleX, py - 0.055, pz);
    bolt(throttleX, py - 0.1, pz);
    anchors.intake = new THREE.Vector3(throttleX, py, pz);

    /* The manifold owns the plenum and its four runners. Its flange bolts
       and support bracket make the change readable from the open bonnet. */
    k.select('manifold');
    var manifoldLevel = level(parts, 'manifold');
    var plenumR = 0.055 + manifoldLevel * 0.007;
    var plenumMat = manifoldLevel === 1 ? 'alloy' : manifoldLevel === 2 ? 'black' : 'plastic';
    can(plenumMat, plenumR, eW * (0.86 + manifoldLevel * 0.04), ex, py, pz,
      0, Math.PI / 2, 20);
    for (var i = 0; i < 4; i++) {
      var rx = ex - eW * 0.33 + i * eW * 0.22;
      pipe(manifoldLevel === 2 ? 'steel' : 'alloy', 0.026 + manifoldLevel * 0.003,
        [[rx, py, pz], [rx, under(0.24, 0.065), z(0.25)],
          [rx, eTop - 0.08, ez + eD * 0.42]]);
      can(manifoldLevel ? 'blue' : 'steel', 0.03 + manifoldLevel * 0.003, 0.012,
        rx, py, pz, 0, Math.PI / 2, 14);
      bolt(rx, eTop - 0.065, ez + eD * 0.44);
    }
    box('steel', 0.025, 0.12, 0.035, ex + eW * 0.43, py - 0.06, pz);
    bolt(ex + eW * 0.43, py - 0.12, pz);
    anchors.manifold = new THREE.Vector3(ex, py, pz);

    /* A stock ECU is present too, so selecting Stock has a real component
       to show. It sits beside the fuse box and battery, where the open
       bonnet leaves it visible; the upgrade changes cover and connectors. */
    k.select('ecu');
    var ecuLevel = level(parts, 'ecu');
    var ux = x(0.52), uy = under(0.38, 0.14), uz = z(0.38);
    box('steel', 0.23 + ecuLevel * 0.015, 0.018, 0.18, ux, uy - 0.055, uz);
    box(ecuLevel === 1 ? 'blue' : ecuLevel === 2 ? 'red' : 'black',
      0.2 + ecuLevel * 0.015, 0.075 + ecuLevel * 0.008, 0.15, ux, uy, uz);
    box('alloy', 0.16 + ecuLevel * 0.01, 0.008, 0.11, ux, uy + 0.043 + ecuLevel * 0.004, uz);
    for (var c = 0; c < 2 + ecuLevel; c++) {
      can('plastic', 0.018, 0.035, ux - 0.065 + c * 0.065, uy - 0.005, uz + 0.09,
        Math.PI / 2, 0, 12);
    }
    [-1, 1].forEach(function (s) {
      bolt(ux + s * 0.085, uy + 0.052, uz - 0.055);
      box('steel', 0.018, 0.08, 0.025, ux + s * 0.12, uy - 0.02, uz);
    });
    k.select();
    hose(0.012, [[ux, uy - 0.01, uz + 0.1], [x(0.42), under(0.3, 0.08), z(0.3)],
      [x(0.18), under(0.25, 0.06), z(0.25)], [ex + eW * 0.2, eTop - 0.02, ez + eD * 0.34]]);
    anchors.ecu = new THREE.Vector3(ux, uy + 0.04, uz);

    /* Turbo conversion and its stages share one assembly. Stage changes the
       compressor, charge pipe and supports; the oil and water feeds stay
       attached to the engine rather than floating beside it. */
    var turboLevel = level(parts, 'turbo'), stageLevel = level(parts, 'stage');
    if (turboLevel) {
      var tx = x(0.45), ty = under(0.27, 0.11), tz = z(0.27);
      var compressorR = 0.042 + stageLevel * 0.006;
      k.select('turbo');
      put('heat', new THREE.TorusGeometry(0.062 + stageLevel * 0.004,
        0.038 + stageLevel * 0.002, 10, 24), tx, ty, tz, Math.PI / 2);
      if (stageLevel) k.select('turbo', 'stage');
      can(stageLevel >= 3 ? 'red' : 'alloy', compressorR, 0.075 + stageLevel * 0.008,
        tx, ty + 0.005, tz, 0, 0, 20);
      can('black', 0.026 + stageLevel * 0.002, 0.012, tx, ty + 0.044 + stageLevel * 0.004, tz,
        0, 0, 16);
      can('steel', 0.01, 0.016, tx, ty + 0.05 + stageLevel * 0.004, tz, 0, 0, 6);
      k.select('turbo');
      for (var h = 0; h < 6; h++) {
        bolt(tx + Math.cos(h * 1.047) * 0.062, ty + 0.038, tz + Math.sin(h * 1.047) * 0.062);
      }
      /* Oil feed and drain, plus a bracket back to the block. */
      pipe('steel', 0.007, [[ex + eW * 0.28, eTop - 0.04, ez], [x(0.35), under(0.2, 0.06), z(0.2)],
        [tx, ty + 0.065, tz]]);
      hose(0.012, [[tx, ty - 0.055, tz], [x(0.38), under(0.35, 0.16), z(0.35)],
        [ex + eW * 0.25, eTop - 0.16, ez]]);
      box('steel', 0.025, 0.16, 0.03, tx + 0.075, ty - 0.07, tz);
      bolt(tx + 0.075, ty - 0.15, tz);
      if (stageLevel >= 2) {
        box('steel', 0.02, 0.02, 0.22, tx - 0.07, ty + 0.02, tz + 0.08);
        bolt(tx - 0.07, ty + 0.02, tz + 0.18);
      }
      k.select();
      if (!parts.intercooler) {
        hose(0.032 + stageLevel * 0.003, [[tx, ty + 0.02, tz + 0.09], [x(0.47), under(0.45, 0.1), z(0.48)],
          [x(0.15), under(0.32, 0.08), z(0.32)], [throttleX + 0.04, py + 0.02, pz]],
          stageLevel >= 2 ? 'alloy' : 'blue');
      }
      anchors.turbo = new THREE.Vector3(tx, ty, tz);
      if (stageLevel) anchors.stage = new THREE.Vector3(tx, ty + 0.055 + stageLevel * 0.004, tz);
    }

    anchors.intercooler = RC.models.workshopCooling.build(k, level(parts, 'intercooler'),
      turboLevel ? [x(0.45), under(0.27, 0.11) + 0.02, z(0.27) + 0.09] : null,
      [throttleX + 0.04, py + 0.03, pz]);

    /* the oil cooler makes way for a fitted charge cooler */
    anchors.oilcooler = RC.models.workshopOilCooler.build(k, level(parts, 'oilcooler'), null,
      level(parts, 'intercooler') ? k.target('intercooler').box : null);

    /* Hidden parts get a small sectioned assembly only while one of them is
       selected. It is local to the engine, not a second engine in the bay. */
    var internal = slot === 'cams' || slot === 'pistons' || slot === 'balancing';
    if (internal) {
      var camLevel = level(parts, 'cams'), pistonLevel = level(parts, 'pistons');
      var balanceLevel = level(parts, 'balancing');
      var sectionY = eTop + 0.025;
      box('black', eW * 0.84, 0.025, eD * 0.82, ex, sectionY, ez);
      box('alloy', eW * 0.8, 0.035, eD * 0.76, ex, sectionY + 0.028, ez);
      for (var b = 0; b < 4; b++) {
        k.select('pistons');
        var px = ex - eW * 0.3 + b * eW * 0.2;
        can('black', 0.038, 0.012, px, sectionY + 0.05, ez, 0, 0, 18);
        var pistonY = sectionY + 0.105 + (b % 2) * 0.018;
        can(pistonLevel ? 'steel' : 'alloy', 0.032 + pistonLevel * 0.002, 0.045,
          px, pistonY, ez, 0, 0, 18);
        can(pistonLevel === 2 ? 'red' : 'black', 0.033 + pistonLevel * 0.002, 0.008,
          px, pistonY + 0.025, ez, 0, 0, 18);
        pipe('steel', 0.008, [[px, pistonY - 0.022, ez],
          [px + eW * 0.025, sectionY + 0.025, ez + 0.018]]);
        k.select('cams');
        /* The cam lobes and the valves below them. */
        [-1, 1].forEach(function (s) {
          var camZ = ez + s * eD * 0.23;
          can(camLevel ? 'steel' : 'cast', 0.025 + camLevel * 0.005, 0.018,
            px, sectionY + 0.22, camZ, 0, Math.PI / 2, 14);
          pipe('steel', 0.005, [[px, sectionY + 0.2, camZ], [px, sectionY + 0.07, camZ]]);
          can('alloy', 0.014, 0.035, px, sectionY + 0.12, camZ, 0, 0, 12);
        });
        k.select('balancing');
        box(balanceLevel ? 'steel' : 'cast', 0.045, 0.035, 0.07,
          px, sectionY + 0.005, ez + (b % 2 ? 0.035 : -0.035), 0, 0, b * 0.35);
        if (balanceLevel) can('black', 0.008, 0.04, px, sectionY + 0.005, ez, 0, Math.PI / 2, 10);
      }
      k.select('cams');
      [-1, 1].forEach(function (s) {
        can('steel', 0.012, eW * 0.76, ex, sectionY + 0.22, ez + s * eD * 0.23,
          0, Math.PI / 2, 14);
      });
      k.select('balancing');
      can('steel', 0.018, eW * 0.8, ex, sectionY + 0.005, ez, 0, Math.PI / 2, 16);
      k.select();
      anchors.cams = new THREE.Vector3(ex, sectionY + 0.22, ez - eD * 0.23);
      anchors.pistons = new THREE.Vector3(ex, sectionY + 0.11, ez);
      anchors.balancing = new THREE.Vector3(ex, sectionY + 0.005, ez);
    } else {
      /* The camera still has a sensible fallback before a section is built. */
      anchors.cams = new THREE.Vector3(ex, eTop + 0.03, ez - eD * 0.2);
      anchors.pistons = new THREE.Vector3(ex, eTop + 0.03, ez);
      anchors.balancing = new THREE.Vector3(ex, eTop - 0.08, ez);
    }

    var group = new THREE.Group();
    group.name = 'engine-upgrades';
    k.finish(group, 'upgrade');

    /* what of each part was built, and the side of it there is to see */
    var selection = {};
    Object.keys(anchors).forEach(function (name) {
      var target = k.target(name);
      if (target) selection[name] = { box: target.box,
        face: name === 'intercooler' || name === 'oilcooler' ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0) };
    });

    /* One fine outline along the shapes of the current target. It does not
       recolour the whole material batch or add a light to the mobile scene. */
    var target = k.target(slot);
    if (target) {
      var edge = new THREE.BufferGeometry();
      edge.setAttribute('position', new THREE.Float32BufferAttribute(target.edges, 3));
      var line = new THREE.LineSegments(edge, ink());
      line.name = 'target-' + slot;
      line.renderOrder = 4;
      group.add(line);
      group.userData.outline = line;
    }
    group.userData.selection = selection;
    group.userData.anchors = anchors;
    group.userData.cutaway = internal;
    return group;
  }

  return { build: build, level: level, largest: LARGEST };
})();
