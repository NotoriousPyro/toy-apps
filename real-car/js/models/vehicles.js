/* Real Car — js/models/vehicles.js: the traffic vehicle models.
 * Classic script; defines window.RC.models.vehicles = {van, ambulance,
 * firetruck, cruiser, sedan(color), crashPart(kind, color)}. Needs js/vendor/three.min.js
 * (window.THREE); works standalone.
 *
 * Models: js/models/road-cars.js builds the bodies in code (original work,
 * no scans); this file adds siren lamps, plate, contact shadow and size.
 * The primitive box builders below are the far view of the same vehicles on
 * weak machines (car-lod.js), and stand in when road-cars.js is missing.
 *
 * Conventions: units are
 * meters, +Y up, north = -Z; every vehicle faces -Z at rotation.y = 0
 * with its origin at the ground center (finish() centers the built
 * bounds and puts their bottom at Y=0).
 * userData.size = {x, z, height} in meters, measured from the built
 * bounds: x = width along X, z = length along Z, height along Y.
 * userData.wheels lists the wheel pivots (userData.front marks the
 * front axle); emergency vehicles carry their light bar materials in
 * userData.lightbar (group in userData.lightbarGroup), the firetruck
 * its beacons in userData.beacons.
 * doorSide is omitted: doors are on both sides (+X/-X) and vehicles
 * face -Z, so there is no single entrance side to declare.
 * Materials are created per call, so a per-instance tint or dispose never
 * leaks into other instances; no module-level material caches. Geometry and
 * the picture atlas of the bodies are shared inside road-cars.js.
 * THREE is only touched inside function bodies, never at top level, so
 * script order never matters. No external images (file:// rule).
 */
(function () {
  'use strict';

  window.RC = window.RC || {};
  window.RC.models = window.RC.models || {};

  function material(color, roughness, metalness, emissive, emissiveIntensity) {
    var options = {
      color: color,
      roughness: roughness === undefined ? 0.55 : roughness,
      metalness: metalness === undefined ? 0.05 : metalness
    };
    if (emissive !== undefined) {
      options.emissive = emissive;
      options.emissiveIntensity = emissiveIntensity === undefined ? 1 : emissiveIntensity;
    }
    return new THREE.MeshStandardMaterial(options);
  }

  function palette(bodyColor) {
    return {
      body: material(bodyColor, 0.34, 0.12),
      dark: material(0x252b31, 0.72, 0.08),
      rubber: material(0x111418, 0.96, 0),
      hub: material(0x8d989f, 0.32, 0.70),
      glass: material(0x4a6f7d, 0.12, 0.25),
      white: material(0xf2f3ee, 0.48, 0.08),
      red: material(0xc83932, 0.45, 0.12),
      yellow: material(0xf2b82e, 0.50, 0.08),
      chrome: material(0xb8c1c5, 0.28, 0.75),
      headlight: material(0xfff1bd, 0.25, 0.10, 0xfff1bd, 1.1),
      taillight: material(0x9e1720, 0.30, 0.10, 0xff1b24, 0.85),
      redLight: material(0x8f1422, 0.25, 0.10, 0xff1838, 1.5),
      blueLight: material(0x102c74, 0.25, 0.10, 0x175cff, 1.5),
      amberLight: material(0xb56a12, 0.25, 0.10, 0xffa51f, 1.1)
    };
  }

  /* Boxes use their bottom Y coordinate, keeping the ground at Y=0. */
  function box(parent, width, height, depth, mat, x, bottom, z, name) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
    mesh.position.set(x || 0, (bottom || 0) + height / 2, z || 0);
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  function cylinder(parent, radius, length, mat, x, y, z, segments) {
    var mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, length, segments || 12),
      mat
    );
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function wheel(parent, m, x, z, radius, width, front, side) {
    var pivot = new THREE.Group();
    pivot.name = (front ? 'front-' : 'rear-') + side + '-wheel';
    pivot.position.set(x, radius, z);
    pivot.userData.front = !!front;

    var tire = cylinder(pivot, radius, width, m.rubber, 0, 0, 0, 16);
    tire.rotation.z = Math.PI / 2;
    tire.name = 'tire';
    var hub = cylinder(pivot, radius * 0.46, width + 0.018, m.hub, 0, 0, 0, 12);
    hub.rotation.z = Math.PI / 2;
    hub.name = 'hub';
    parent.add(pivot);
    return pivot;
  }

  function wheelSet(parent, m, halfTrack, frontZ, rearZ, radius, width) {
    return [
      wheel(parent, m, -halfTrack, frontZ, radius, width, true, 'left'),
      wheel(parent, m, halfTrack, frontZ, radius, width, true, 'right'),
      wheel(parent, m, -halfTrack, rearZ, radius, width, false, 'left'),
      wheel(parent, m, halfTrack, rearZ, radius, width, false, 'right')
    ];
  }

  function finish(group, name, wheels) {
    group.name = name;
    group.rotation.y = 0;
    group.updateMatrixWorld(true);

    /* Center the complete bounds on the origin and put their bottom at Y=0. */
    var bounds = new THREE.Box3().setFromObject(group);
    var center = bounds.getCenter(new THREE.Vector3());
    var groundY = bounds.min.y;
    group.children.forEach(function (child) {
      child.position.x -= center.x;
      child.position.y -= groundY;
      child.position.z -= center.z;
    });
    group.updateMatrixWorld(true);

    /* x = width along X, z = length along Z, height along Y. */
    bounds.setFromObject(group);
    var size = bounds.getSize(new THREE.Vector3());
    group.userData.size = { x: size.x, z: size.z, height: size.y };
    group.userData.wheels = wheels;
    return group;
  }

  function addLights(group, m, frontZ, rearZ, width, y) {
    box(group, width * 0.90, 0.14, 0.12, m.dark, 0, 0.27, frontZ - 0.02, 'front-bumper');
    box(group, width * 0.90, 0.14, 0.12, m.dark, 0, 0.27, rearZ + 0.02, 'rear-bumper');
    box(group, 0.36, 0.16, 0.055, m.headlight, -width * 0.32, y, frontZ - 0.07, 'headlight-left');
    box(group, 0.36, 0.16, 0.055, m.headlight, width * 0.32, y, frontZ - 0.07, 'headlight-right');
    box(group, 0.36, 0.16, 0.055, m.taillight, -width * 0.32, y, rearZ + 0.07, 'taillight-left');
    box(group, 0.36, 0.16, 0.055, m.taillight, width * 0.32, y, rearZ + 0.07, 'taillight-right');
    box(group, 0.58, 0.17, 0.035, m.dark, 0, y - 0.02, frontZ - 0.075, 'grille');
    box(group, 0.42, 0.12, 0.035, m.white, 0, 0.48, rearZ + 0.07, 'license-plate');
  }

  function addLightbar(group, m, y, z, width) {
    var bar = new THREE.Group();
    bar.name = 'lightbar';
    bar.position.set(0, y, z);
    box(bar, width, 0.08, 0.34, m.dark, 0, 0, 0, 'lightbar-base');
    box(bar, width * 0.43, 0.14, 0.30, m.redLight, -width * 0.25, 0.08, 0, 'lightbar-red');
    box(bar, width * 0.43, 0.14, 0.30, m.blueLight, width * 0.25, 0.08, 0, 'lightbar-blue');
    group.add(bar);

    /* The array is directly flashable; named entries help consumers. */
    var lights = [m.redLight, m.blueLight];
    lights.red = m.redLight;
    lights.blue = m.blueLight;
    group.userData.lightbar = lights;
    group.userData.lightbarGroup = bar;
    return bar;
  }

  function sideCross(group, m, x, y, z, side) {
    box(group, 0.04, 0.58, 0.16, m.red, x, y - 0.29, z, side + '-cross-vertical');
    box(group, 0.04, 0.16, 0.58, m.red, x, y - 0.08, z, side + '-cross-horizontal');
  }

  /* the far stand-in of each street body: overall length, the cabin's
     length and middle (z) and how much lower its roof sits */
  var FAR = { sedan: [4.5, 1.90, 0.05, 0], hatch: [3.9, 2.20, 0.40, -0.03],
    coupe: [4.75, 1.60, 0.35, 0.14], estate: [4.75, 2.80, 0.62, 0] };

  function makeSedan(color, police, body) {
    var m = palette(police ? 0x20262d : color);
    var group = new THREE.Group();
    var shape = FAR[body] || FAR.sedan, long = shape[1], mid = shape[2], low = shape[3];
    var length = police ? 4.75 : shape[0];
    var width = police ? 1.86 : 1.8;
    var wheels = wheelSet(
      group, m, police ? 0.88 : 0.86, -1.35, 1.35, 0.34, police ? 0.20 : 0.18
    );

    box(group, width - 0.12, 0.20, length - 0.20, m.dark, 0, 0.25, 0, 'chassis');
    box(group, width, 0.46, length - 0.32, m.body, 0, 0.38, 0, 'body');
    box(group, width, 0.46, 0.30, m.body, 0, 0.38, -length / 2 + 0.10, 'front-fascia');
    box(group, width, 0.46, 0.30, m.body, 0, 0.38, length / 2 - 0.10, 'rear-fascia');
    box(group, width - 0.08, 0.14, 1.05, m.body, 0, 0.84, -length / 2 + 0.75, 'hood');
    var back = mid + long / 2, deck = length / 2 - 0.1 - back;
    if (deck > 0.2) box(group, width - 0.08, 0.12, deck, m.body, 0, 0.84, back + deck / 2, 'trunk');
    box(group, width - 0.26, 0.50 - low, long, m.body, 0, 0.80, mid, 'cabin');
    box(group, width - 0.40, 0.10, long - 0.35, m.body, 0, 1.30 - low, mid, 'roof');
    box(group, width - 0.46, 0.38 - low, 0.06, m.glass, 0, 0.87, mid - long / 2 - 0.04, 'windshield');
    box(group, width - 0.46, 0.34 - low, 0.06, m.glass, 0, 0.88, back, 'rear-window');
    [-1, 1].forEach(function (side) {
      var name = side < 0 ? 'left' : 'right', x = side * (width / 2 - 0.14);
      box(group, 0.045, 0.34 - low, long - 0.55, m.glass, x, 0.88, mid, name + '-window');
      box(group, 0.045, 0.34 - low, 0.42, m.glass, x, 0.88, back - 0.22, name + '-rear-quarter-window');
    });
    addLights(group, m, -length / 2 - 0.03, length / 2 + 0.03, width, 0.64);

    if (police) {
      box(group, 0.035, 0.55, 1.45, m.white, -width / 2 - 0.02, 0.43, 0.12, 'left-police-door');
      box(group, 0.035, 0.55, 1.45, m.white, width / 2 + 0.02, 0.43, 0.12, 'right-police-door');
      box(group, width - 0.20, 0.06, 1.65, m.white, 0, 1.40, 0.05, 'police-roof');
      box(group, 0.16, 0.16, 0.12, m.headlight, -width * 0.36, 1.02, -0.88, 'spotlight-left');
      box(group, 0.16, 0.16, 0.12, m.headlight, width * 0.36, 1.02, -0.88, 'spotlight-right');
      addLightbar(group, m, 1.49, 0.05, 1.05);
    } else {
      box(group, 0.12, 0.10, 0.20, m.body, -width / 2 - 0.02, 1.00, -0.72, 'left-mirror');
      box(group, 0.12, 0.10, 0.20, m.body, width / 2 + 0.02, 1.00, -0.72, 'right-mirror');
    }

    return finish(group, police ? 'police-cruiser' : 'traffic-sedan', wheels);
  }

  function makeVan(color, emergency) {
    var m = palette(color);
    var group = new THREE.Group();
    var length = emergency ? 5.7 : 5.2;
    var width = emergency ? 2.08 : 2.0;
    var cabZ = emergency ? -1.95 : -1.75;
    var cabDepth = emergency ? 1.8 : 1.7;
    var cargoZ = emergency ? 0.90 : 0.85;
    var cargoDepth = emergency ? 3.9 : 3.5;
    var cabHeight = emergency ? 1.50 : 1.25;
    var cargoHeight = emergency ? 1.85 : 1.72;
    var wheels = wheelSet(
      group, m, emergency ? 1.00 : 0.96, emergency ? -1.95 : -1.80,
      emergency ? 1.85 : 1.70, 0.38, 0.24
    );

    box(group, width - 0.14, 0.24, length - 0.20, m.dark, 0, 0.25, 0, 'chassis');
    box(group, width - 0.04, cabHeight, cabDepth, m.body, 0, 0.45, cabZ, 'cab');
    box(group, width, cargoHeight, cargoDepth, m.body, 0, 0.45, cargoZ, 'cargo-body');
    box(group, width - 0.12, 0.42, 0.60, m.body, 0, 0.45, -length / 2 + 0.30, 'hood');
    box(group, width - 0.02, 0.12, cabDepth, m.body, 0, 0.45 + cabHeight, cabZ, 'cab-roof');
    box(group, width + 0.02, 0.12, cargoDepth, m.body, 0, 0.45 + cargoHeight, cargoZ, 'cargo-roof');

    box(group, width - 0.28, emergency ? 0.72 : 0.62, 0.055, m.glass, 0,
      emergency ? 1.00 : 0.95, -length / 2 - 0.035, 'windshield');
    box(group, 0.045, emergency ? 0.62 : 0.52, 0.95, m.glass,
      -width / 2 - 0.005, emergency ? 1.05 : 1.00, cabZ, 'left-cab-window');
    box(group, 0.045, emergency ? 0.62 : 0.52, 0.95, m.glass,
      width / 2 + 0.005, emergency ? 1.05 : 1.00, cabZ, 'right-cab-window');

    box(group, 0.035, cargoHeight - 0.35, 0.045, m.dark,
      -width / 2 - 0.02, 0.55, cargoZ - cargoDepth / 2 + 0.18, 'left-cargo-seam');
    box(group, 0.035, cargoHeight - 0.35, 0.045, m.dark,
      width / 2 + 0.02, 0.55, cargoZ - cargoDepth / 2 + 0.18, 'right-cargo-seam');
    box(group, 0.04, 0.10, cargoDepth - 0.25, m.dark,
      -width / 2 - 0.025, 0.78, cargoZ, 'left-rub-rail');
    box(group, 0.04, 0.10, cargoDepth - 0.25, m.dark,
      width / 2 + 0.025, 0.78, cargoZ, 'right-rub-rail');
    box(group, width - 0.12, cargoHeight - 0.25, 0.06, m.body,
      0, 0.55, length / 2 + 0.035, 'rear-doors');
    box(group, 0.035, cargoHeight - 0.35, 0.07, m.dark,
      0, 0.60, length / 2 + 0.07, 'rear-door-seam');
    box(group, 0.62, 0.38, 0.04, m.glass, -0.48, 1.40, length / 2 + 0.075, 'left-rear-window');
    box(group, 0.62, 0.38, 0.04, m.glass, 0.48, 1.40, length / 2 + 0.075, 'right-rear-window');
    addLights(group, m, -length / 2 - 0.06, length / 2 + 0.06, width, 0.78);

    var roofY = 0.45 + Math.max(cabHeight, cargoHeight) + 0.12;
    if (emergency) {
      box(group, 0.04, 0.18, cargoDepth - 0.20, m.red,
        -width / 2 - 0.03, 1.00, cargoZ, 'left-ambulance-stripe');
      box(group, 0.04, 0.18, cargoDepth - 0.20, m.red,
        width / 2 + 0.03, 1.00, cargoZ, 'right-ambulance-stripe');
      box(group, 0.04, 0.18, cabDepth - 0.15, m.red,
        -width / 2 - 0.03, 1.00, cabZ, 'left-cab-stripe');
      box(group, 0.04, 0.18, cabDepth - 0.15, m.red,
        width / 2 + 0.03, 1.00, cabZ, 'right-cab-stripe');
      sideCross(group, m, -width / 2 - 0.055, 1.55, cargoZ + 0.35, 'left');
      sideCross(group, m, width / 2 + 0.055, 1.55, cargoZ + 0.35, 'right');
      box(group, 0.16, 0.58, 0.04, m.red, 0, 1.26, length / 2 + 0.11, 'rear-cross-vertical');
      box(group, 0.58, 0.16, 0.04, m.red, 0, 1.47, length / 2 + 0.11, 'rear-cross-horizontal');
      addLightbar(group, m, 0.45 + cabHeight + 0.15, cabZ, 1.25);
    } else {
      box(group, 0.55, 0.12, 0.65, m.dark, 0, roofY, cargoZ, 'roof-vent');
      box(group, 0.08, 0.06, 0.22, m.chrome, -width / 2 - 0.04, 1.05, cabZ + 0.40, 'left-door-handle');
      box(group, 0.08, 0.06, 0.22, m.chrome, width / 2 + 0.04, 1.05, cabZ + 0.40, 'right-door-handle');
    }

    return finish(group, emergency ? 'ambulance' : 'van', wheels);
  }

  function primitiveFiretruck() {
    var m = palette(0xc83932);
    var group = new THREE.Group();
    var wheels = wheelSet(group, m, 1.06, -2.65, 1.35, 0.43, 0.28);
    var extraLeft = wheel(group, m, -1.06, 2.55, 0.43, 0.28, false, 'left');
    var extraRight = wheel(group, m, 1.06, 2.55, 0.43, 0.28, false, 'right');
    extraLeft.name = 'rear-2-left-wheel';
    extraRight.name = 'rear-2-right-wheel';
    wheels.push(extraLeft, extraRight);

    box(group, 2.18, 0.28, 7.0, m.dark, 0, 0.25, 0, 'chassis');
    box(group, 2.15, 1.65, 1.90, m.body, 0, 0.45, -2.75, 'cab');
    box(group, 2.12, 0.55, 0.70, m.body, 0, 0.45, -3.35, 'hood');
    box(group, 2.25, 1.85, 5.10, m.body, 0, 0.45, 0.75, 'rear-body');
    box(group, 2.18, 0.14, 1.90, m.body, 0, 2.10, -2.75, 'cab-roof');
    box(group, 2.28, 0.14, 5.10, m.body, 0, 2.30, 0.75, 'rear-roof');
    box(group, 1.85, 0.65, 0.055, m.glass, 0, 1.15, -3.73, 'windshield');
    box(group, 0.045, 0.55, 0.95, m.glass, -1.11, 1.22, -2.75, 'left-cab-window');
    box(group, 0.045, 0.55, 0.95, m.glass, 1.11, 1.22, -2.75, 'right-cab-window');
    box(group, 0.04, 0.20, 4.75, m.white, -1.16, 1.05, 0.75, 'left-fire-stripe');
    box(group, 0.04, 0.20, 4.75, m.white, 1.16, 1.05, 0.75, 'right-fire-stripe');
    box(group, 0.04, 0.20, 1.55, m.white, -1.11, 1.05, -2.75, 'left-cab-stripe');
    box(group, 0.04, 0.20, 1.55, m.white, 1.11, 1.05, -2.75, 'right-cab-stripe');
    addLights(group, m, -3.74, 3.48, 2.20, 0.88);

    for (var i = 0; i < 6; i++) {
      box(group, 0.30, 0.85, 0.04, i % 2 ? m.white : m.yellow,
        -0.90 + i * 0.36, 0.65, 3.36, 'rear-chevron-' + i);
    }
    box(group, 0.04, 1.45, 0.06, m.dark, 0, 0.55, 3.39, 'rear-door-seam');

    var ladder = new THREE.Group();
    ladder.name = 'ladder';
    ladder.position.set(0, 2.52, 0.75);
    box(ladder, 0.08, 0.10, 4.40, m.chrome, -0.58, 0, 0, 'ladder-left-rail');
    box(ladder, 0.08, 0.10, 4.40, m.chrome, 0.58, 0, 0, 'ladder-right-rail');
    for (var j = 0; j < 9; j++) {
      box(ladder, 1.24, 0.07, 0.08, m.chrome, 0, 0, -1.92 + j * 0.48, 'ladder-rung-' + j);
    }
    box(ladder, 0.10, 0.16, 0.12, m.dark, -0.58, -0.14, -1.95, 'ladder-left-support');
    box(ladder, 0.10, 0.16, 0.12, m.dark, 0.58, -0.14, -1.95, 'ladder-right-support');
    box(ladder, 0.10, 0.16, 0.12, m.dark, -0.58, -0.14, 1.95, 'ladder-left-rear-support');
    box(ladder, 0.10, 0.16, 0.12, m.dark, 0.58, -0.14, 1.95, 'ladder-right-rear-support');
    group.add(ladder);
    group.userData.ladder = ladder;

    box(group, 0.32, 0.18, 0.32, m.redLight, -0.65, 2.24, -2.80, 'red-beacon');
    box(group, 0.32, 0.18, 0.32, m.amberLight, 0.65, 2.24, -2.80, 'amber-beacon');
    group.userData.beacons = [m.redLight, m.amberLight];

    return finish(group, 'fire-truck', wheels);
  }

  /* ---- full models (js/models/road-cars.js) ---- */

  /* Shared soft box-shaped texture for the contact shadow under each
   * vehicle. Created lazily on first use; one texture serves every
   * instance. The
   * sun shadow mostly hides under the body from the chase view, so
   * without this blob the vehicle reads as floating. */
  var contactShadowTex = null;
  function contactShadowTexture() {
    if (contactShadowTex) return contactShadowTex;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    var context = canvas.getContext('2d');
    /* only the soft shadow of a box that stands outside the picture */
    context.shadowColor = 'rgba(0, 0, 0, 0.72)';
    context.shadowBlur = 20;
    context.shadowOffsetX = 256;
    context.fillRect(18 - 256, 14, 92, 100);
    contactShadowTex = new THREE.CanvasTexture(canvas);
    contactShadowTex.colorSpace = THREE.SRGBColorSpace;
    return contactShadowTex;
  }

  /* Centers the built bounds on the origin, puts their bottom at Y=0,
   * measures userData.size, adds a soft contact shadow blob under the
   * body and enables shadows on every mesh except that blob. */
  function roadFinish(group, name) {
    group.name = name;
    group.updateMatrixWorld(true);
    var bounds = new THREE.Box3().setFromObject(group);
    var center = bounds.getCenter(new THREE.Vector3());
    var groundY = bounds.min.y;
    group.children.forEach(function (child) {
      child.position.x -= center.x;
      child.position.y -= groundY;
      child.position.z -= center.z;
    });
    group.updateMatrixWorld(true);
    bounds.setFromObject(group);
    var size = bounds.getSize(new THREE.Vector3());
    group.userData.size = { x: size.x, z: size.z, height: size.y };
    /* Soft contact shadow blob under the body, sized from the measured
     * footprint. Sits above the road surface (which carries a
     * polygonOffset depth bias) and pushes itself closer in depth so
     * it wins the depth test against the road. Excluded from the
     * shadow-map pass below. */
    var shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(group.children[0].userData.width * 1.42, size.z * 1.18),
      new THREE.MeshBasicMaterial({
        map: contactShadowTexture(), transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8
      })
    );
    shadow.name = 'contact-shadow';
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    shadow.renderOrder = 1;
    group.add(shadow);
    group.traverse(function (object) {
      if (object.isMesh && object.name !== 'contact-shadow') {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    return group;
  }

  function emissive(color, emissiveColor) {
    return new THREE.MeshStandardMaterial({
      color: color, emissive: emissiveColor, emissiveIntensity: 1, roughness: 0.4
    });
  }

  /* Low roof bar on a dark base; traffic.js and police.js flash its lamps. */
  function addRoofBar(model, y, z, half) {
    var bar = new THREE.Group();
    bar.name = 'lightbar';
    bar.position.set(0, y, z);
    var red = emissive(0x3a0d0d, 0xff2a1a);
    var blue = emissive(0x0d1a3a, 0x2a5aff);
    var dark = material(0x15181b, 0.6, 0.1);
    box(bar, 2 * half + 0.02, 0.045, 0.28, dark, 0, 0, 0, 'siren-mount');
    [[red, -1, 'red'], [blue, 1, 'blue']].forEach(function (d) {
      var lens = box(bar, half - 0.03, 0.10, 0.25, d[0], d[1] * (half + 0.03) / 2, 0.045, 0, 'lightbar-' + d[2]);
      /* narrower at the top and swept back at the end */
      var p = lens.geometry.attributes.position;
      for (var i = 0; i < p.count; i++) {
        if (p.getY(i) > 0) p.setZ(i, p.getZ(i) * 0.72);
        if (p.getX(i) * d[1] > 0) p.setX(i, p.getX(i) - d[1] * (p.getY(i) > 0 ? 0.05 : 0));
      }
      lens.geometry.computeVertexNormals();
    });
    box(bar, 0.055, 0.075, 0.22, dark, 0, 0.045, 0, 'siren-speaker');
    model.add(bar);
    return { group: bar, red: red, blue: blue };
  }

  /* Two roof beacons whose materials traffic.js flashLights alternates. */
  function addBeacons(model, y, z) {
    var red = emissive(0x3a0d0d, 0xff2a1a);
    var amber = emissive(0x3a2a08, 0xffa61a);
    [[-1, red, 'red-beacon'], [1, amber, 'amber-beacon']].forEach(function (d) {
      var lamp = cylinder(model, 0.11, 0.17, d[1], d[0] * 0.72, y + 0.085, z, 14);
      lamp.name = d[2];
    });
    return [red, amber];
  }

  /* Null when road-cars.js is missing: the caller takes the box model. */
  function roadCar(kind, name, color) {
    if (!RC.models.roadCars) return null;
    var model = RC.models.roadCars.build(kind, color), data = model.userData;
    var group = new THREE.Group();
    group.add(model);
    if (RC.vehicleCabins) {
      /* not in userData: a clone would try to write the meshes out */
      group.crew = RC.vehicleCabins.fit(model, kind);
    }
    group.userData.wheels = data.wheels;
    group.userData.headlights = data.headlights;
    group.userData.paint = data.paint;
    group.userData.screen = data.screen;
    group.userData.access = data.access;
    group.userData.cabinKind = kind;
    if (data.bar) {
      var bar = addRoofBar(model, data.bar[0], data.bar[1], data.barHalf || 0.56);
      group.userData.lightbar = { red: bar.red, blue: bar.blue };
      group.userData.lightbarGroup = bar.group;
    }
    if (data.beacon) group.userData.beacons = addBeacons(model, data.beacon[0], data.beacon[1]);
    if (kind === 'cruiser') addCruiserPlate(model);
    roadFinish(group, name);
    /* mirrors reach out over the body: they do not count for passing */
    group.userData.size.x = data.width;
    /* what shows through the glass; the lorries have cabs of their own */
    if (RC.models.sedanParts) RC.models.sedanParts.furnish(group);
    return group;
  }

  function van() {
    var full = roadCar('van', 'van');
    if (!full) return makeVan(0x6f8792, false);
    if (RC.carLod) {
      RC.carLod.attach(full, function (c) { return makeVan(c || 0x5a6f96, false); });
    }
    return full;
  }

  function ambulance() {
    var full = roadCar('ambulance', 'ambulance');
    if (!full) return makeVan(0xf1f3ee, true);
    if (RC.carLod) {
      RC.carLod.attach(full, function (c) { return makeVan(c || 0xf1f3ee, true); });
    }
    return full;
  }

  var cruiserPlateMap;
  var PLATE_COUNT = 8;
  var nextPlate = 0;
  function addCruiserPlate(group) {
    if (!cruiserPlateMap) {
      var canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 112 * PLATE_COUNT;
      var ctx = canvas.getContext('2d');
      for (var unit = 1; unit <= PLATE_COUNT; unit++) {
        ctx.fillStyle = '#181d22';
        ctx.fillRect(0, 0, 256, 112);
        ctx.fillStyle = '#f4f1e8';
        ctx.fillRect(9, 9, 238, 94);
        ctx.strokeStyle = '#49515a';
        ctx.lineWidth = 3;
        ctx.strokeRect(15, 15, 226, 82);
        ctx.fillStyle = '#142637';
        ctx.font = 'bold 62px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('PD 0' + unit, 128, 59);
        [27, 229].forEach(function (x) {
          ctx.beginPath();
          ctx.arc(x, 56, 4, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.translate(0, 112);
      }
      cruiserPlateMap = new THREE.CanvasTexture(canvas);
      cruiserPlateMap.colorSpace = THREE.SRGBColorSpace;
    }
    var mat = new THREE.MeshStandardMaterial({
      map: cruiserPlateMap, roughness: 0.55,
      emissiveMap: cruiserPlateMap, emissive: 0xffffff, emissiveIntensity: 0.12
    });
    /* In the dark panel between the tail lamps.
       Only the outward (+Z) face carries text. Sample the dark corner
       on the other faces so the trim and plate share one draw call. */
    var plate = box(group, 0.42, 0.184, 0.03, mat, 0, 0.65, 2.292, 'license_plate_rear');
    /* Canvas rows run top-down, UVs bottom-up. Only the geometry
       selects a number, so every cruiser shares the same texture. */
    var row = PLATE_COUNT - 1 - nextPlate;
    nextPlate = (nextPlate + 1) % PLATE_COUNT;
    var uv = plate.geometry.attributes.uv;
    for (var i = 0; i < uv.count; i++) {
      if (plate.geometry.attributes.normal.getZ(i) < 1) uv.setXY(i, 0, 0);
      else uv.setY(i, (row + uv.getY(i)) / PLATE_COUNT);
    }
  }

  function cruiser() {
    var full = roadCar('cruiser', 'police-cruiser');
    if (!full) return makeSedan(0x20262d, true);
    if (RC.carLod) {
      RC.carLod.attach(full, function (c) { return makeSedan(c || 0x20262d, true); });
    }
    return full;
  }

  function firetruck() {
    var full = roadCar('firetruck', 'fire-truck');
    if (!full) return primitiveFiretruck();
    if (RC.carLod) {
      RC.carLod.attach(full, function () { return primitiveFiretruck(); });
    }
    return full;
  }

  /* The street cars share the sedan's name, so doors, damage, traffic and
     LAN treat them alike. userData.colour says which body and paint:
     7 * body + paint, as traffic.js and lan send it. */
  var PAINTS = [0x4f86c6, 0xb8bcc0, 0x2e3438, 0x8c3a3a, 0x3f6b4f, 0xd9d4c7, 0x6a4f8c];
  var BODIES = ['sedan', 'hatch', 'coupe', 'estate'];

  function street(body, color) {
    var paint = color === undefined ? 0x4f86c6 : color;
    var full = roadCar(body, 'traffic-sedan', paint);
    if (!full) return makeSedan(paint, false, body);
    var own = RC.models.streetVariants && RC.models.streetVariants[body];
    if (own) Object.assign(full.userData, own, { variant: body });
    full.userData.colour = PAINTS.length * BODIES.indexOf(body) + Math.max(0, PAINTS.indexOf(paint));
    if (RC.carLod) {
      RC.carLod.attach(full, function (c) { return makeSedan(c || paint, false, body); });
    }
    return full;
  }

  function sedan(color) { return street('sedan', color); }
  function hatch(color) { return street('hatch', color); }
  function coupe(color) { return street('coupe', color); }
  function estate(color) { return street('estate', color); }

  /* Loose panels in vehicle coordinates. Door and trunk rest on their base;
     the other parts pivot around a fastener or axle. */
  function crashPart(kind, color) {
    var g = new THREE.Group();
    g.name = 'loose-' + kind;
    var paint = material(color === undefined ? 0x4f86c6 : color, 0.42, 0.18);
    var trim = material(0x23272d, 0.74);
    var steel = material(0xa9b2ba, 0.36, 0.42);
    function oval(mat, x, y, z, rx, ry, rz) {
      var mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), mat);
      mesh.scale.set(rx, ry, rz);
      mesh.position.set(x, y, z);
      g.add(mesh);
    }
    /* Base-centre origin for the shell kinds: centre the built bounds on
       X/Z and put their bottom at Y=0, so the part rests on the ground
       when it breaks off and tumbles. */
    function recenter() {
      var bb = new THREE.Box3().setFromObject(g);
      var c = bb.getCenter(new THREE.Vector3());
      g.children.forEach(function (m) {
        m.position.x -= c.x;
        m.position.z -= c.z;
        m.position.y -= bb.min.y;
      });
    }
    if (kind === 'mirror') {
      /* Right stalk. Reflect the group on X for the driver's side. */
      box(g, 0.12, 0.04, 0.055, trim, 0.055, -0.02, 0).rotation.z = 0.28;
      oval(paint, 0.167, 0.048, -0.013, 0.125, 0.072, 0.065);
      oval(trim, 0.167, 0.048, 0.016, 0.12, 0.068, 0.036);
      oval(material(0xa8cde1, 0.14, 0.22), 0.167, 0.048, 0.031, 0.109, 0.057, 0.028);
    } else if (kind === 'wheel') {
      /* The axle is local X. Both faces remain visible when it tumbles. */
      var tire = cylinder(g, 0.322, 0.196, material(0x16171a, 0.94), 0, 0, 0, 32);
      tire.rotation.z = Math.PI / 2;
      [-0.064, 0, 0.064].forEach(function (x) {
        var tread = new THREE.Mesh(new THREE.TorusGeometry(0.296, 0.032, 8, 32), tire.material);
        tread.rotation.y = Math.PI / 2;
        tread.position.x = x;
        g.add(tread);
      });
      [-1, 1].forEach(function (side) {
        var lip = new THREE.Mesh(new THREE.TorusGeometry(0.208, 0.014, 6, 28), steel);
        lip.rotation.y = Math.PI / 2;
        lip.position.x = side * 0.1;
        g.add(lip);
        cylinder(g, 0.195, 0.01, trim, side * 0.099, 0, 0, 24).rotation.z = Math.PI / 2;
        cylinder(g, 0.15, 0.025, steel, side * 0.11, 0, 0, 12).rotation.z = Math.PI / 2;
      });
      for (var i = 0; i < 5; i++) {
        var a = i * Math.PI * 2 / 5;
        cylinder(g, 0.014, 0.249, trim, 0, Math.sin(a) * 0.072, Math.cos(a) * 0.072, 8).rotation.z = Math.PI / 2;
        box(g, 0.225, 0.406, 0.045, steel, 0, -0.203, 0).rotation.x = i * Math.PI / 5;
      }
    } else if (kind === 'bumper') {
      /* Left mounting tab at the origin, returns wrapping towards +Z. */
      var outline = new THREE.Shape();
      outline.moveTo(-0.16, 0.25);
      outline.quadraticCurveTo(-0.16, -0.15, 0.09, -0.15);
      outline.lineTo(1.39, -0.15);
      outline.quadraticCurveTo(1.64, -0.15, 1.64, 0.25);
      outline.lineTo(1.53, 0.25);
      outline.quadraticCurveTo(1.53, -0.01, 1.37, -0.01);
      outline.lineTo(0.11, -0.01);
      outline.quadraticCurveTo(-0.05, -0.01, -0.05, 0.25);
      outline.closePath();
      function fascia(mat, top, depth, bevel) {
        var strip = new THREE.Mesh(new THREE.ExtrudeGeometry(outline, {
          depth: depth, curveSegments: 6, bevelSegments: 2, bevelSize: bevel, bevelThickness: 0.01
        }), mat);
        strip.rotation.x = Math.PI / 2;
        strip.position.y = top;
        g.add(strip);
      }
      fascia(paint, 0.015, 0.245, 0.009);
      fascia(trim, -0.24, 0.045, 0.016);
      box(g, 0.89, 0.115, 0.02, trim, 0.74, -0.205, -0.15);
      for (var j = 0; j < 3; j++) {
        box(g, 0.84, 0.009, 0.017, steel, 0.74, -0.185 + j * 0.032, -0.16);
      }
      [-1, 1].forEach(function (side) {
        box(g, 0.09, 0.06, 0.13, trim, 0.74 + side * 0.7, -0.04, 0.044);
      });
    } else if (kind === 'hood') {
      /* Rear hinge at z=0. Crown, taper and buckle the leading corner. */
      var skin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.036, 1.12, 12, 1, 8), paint);
      g.add(skin);
      skin.position.set(0, 0, -0.56);
      var v = skin.geometry.attributes.position;
      for (var k = 0; k < v.count; k++) {
        var u = v.getX(k) / 0.78, t = 0.5 - v.getZ(k) / 1.12;
        var crease = Math.max(0, u + t - 1.38);
        v.setXYZ(k, v.getX(k) * (1 - 0.09 * t), v.getY(k) - 0.068 * u * u -
          0.12 * t * t + crease * 0.49 - 0.065 * Math.max(0, 1 - Math.abs(u + t - 1.31) * 6), v.getZ(k) + 0.065 * u * u * t + crease * 0.16);
      }
      skin.geometry.computeVertexNormals();
      [-1, 1].forEach(function (side) {
        box(g, 0.055, 0.042, 0.72, trim, side * 0.32, -0.094, -0.41).rotation.x = -0.11;
        box(g, 0.085, 0.04, 0.14, steel, side * 0.54, -0.081, -0.045);
      });
    } else if (kind === 'door') {
      /* Front door shell, sedan scale: outer skin, inner card, beltline,
         window frame with glass, handle and hinge pads. */
      box(g, 0.05, 0.58, 0.95, paint, 0.045, 0.04, 0);           /* outer skin */
      box(g, 0.09, 0.56, 0.94, trim, -0.024, 0.04, 0);          /* inner card */
      var inset = material(0x515760, 0.88);
      oval(inset, -0.064, 0.39, 0, 0.022, 0.17, 0.42);
      oval(trim, -0.085, 0.46, -0.2, 0.012, 0.049, 0.11);
      box(g, 0.018, 0.02, 0.13, steel, -0.097, 0.45, -0.2);
      oval(trim, -0.098, 0.32, 0.045, 0.061, 0.05, 0.255);
      oval(inset, -0.103, 0.35, 0.045, 0.059, 0.024, 0.25);
      box(g, 0.16, 0.03, 0.97, trim, 0, 0.60, 0);
      box(g, 0.14, 0.04, 0.95, trim, 0, 0, 0);
      /* Rake the leading edge of both glass and frame back to the roof. */
      var glass = box(g, 0.02, 0.32, 0.87, material(0x416575, 0.20, 0.28),
        0.045, 0.63, 0);
      var pane = glass.geometry.attributes.position;
      for (var n = 0; n < pane.count; n++) {
        if (pane.getY(n) > 0 && pane.getZ(n) < 0) pane.setZ(n, -0.195);
      }
      box(g, 0.05, 0.40, 0.05, trim, 0.045, 0.59, -0.335).rotation.x = Math.atan(0.75);
      box(g, 0.05, 0.34, 0.05, trim, 0.045, 0.63, 0.45);
      box(g, 0.05, 0.04, 0.72, trim, 0.045, 0.94, 0.115);
      oval(trim, 0.069, 0.51, 0.28, 0.009, 0.038, 0.098);
      oval(steel, 0.079, 0.52, 0.28, 0.015, 0.018, 0.09);
      [0.15, 0.45].forEach(function (y) {
        box(g, 0.06, 0.05, 0.06, steel, 0, y, -0.47);             /* hinge pads */
      });
      recenter();
    } else if (kind === 'trunk') {
      /* Trunk lid shell, sedan scale: crowned skin, underside ribs,
         edge trim, latch, hinge pads and a plate recess. */
      var lid = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.035, 0.72, 12, 1, 6), paint);
      g.add(lid);
      lid.position.set(0, 0.0475, 0);
      var lv = lid.geometry.attributes.position;
      for (var q = 0; q < lv.count; q++) {
        var lu = lv.getX(q) / 0.78, lw = lv.getZ(q) / 0.36;
        lv.setY(q, lv.getY(q) - 0.045 * lu * lu - 0.02 * lw * lw);
      }
      lid.geometry.computeVertexNormals();
      [-0.55, 0.55].forEach(function (x) {
        box(g, 0.05, 0.04, 0.66, trim, x, -0.025, 0);             /* underside ribs */
      });
      box(g, 1.1, 0.06, 0.05, trim, 0, -0.025, 0);                /* cross rib */
      [-0.77, 0.77].forEach(function (x) {
        box(g, 0.025, 0.035, 0.72, trim, x, -0.025, 0);               /* edge trim */
      });
      box(g, 0.14, 0.05, 0.08, steel, 0, -0.03, 0.29);            /* latch */
      [-0.45, 0.45].forEach(function (x) {
        box(g, 0.10, 0.05, 0.06, steel, x, -0.04, -0.315);         /* hinge pads */
      });
      box(g, 1.50, 0.21, 0.045, paint, 0, -0.17, 0.34);            /* rear lip */
      box(g, 0.52, 0.14, 0.014, trim, 0, -0.145, 0.366);
      box(g, 0.43, 0.10, 0.012, steel, 0, -0.125, 0.376);
      box(g, 0.86, 0.02, 0.024, steel, 0, -0.005, 0.37);
      recenter();
    } else {
      throw new Error('Unknown crash part: ' + kind);
    }
    var size = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3());
    g.userData.size = { x: size.x, z: size.z, height: size.y };
    return g;
  }

  window.RC.models.vehicles = {
    /* the one-shape saloon that stands for a car far off (js/car-lod.js) */
    standIn: function (color) { return makeSedan(color); },
    crashPart: crashPart,
    van: van,
    ambulance: ambulance,
    firetruck: firetruck,
    cruiser: cruiser,
    sedan: sedan, hatch: hatch, coupe: coupe, estate: estate
  };
}());
