/* Real Car — js/models/sedan.js: the player sedan model.
 * Classic script; defines window.RC.models.sedan. Needs
 * js/vendor/three.min.js (window.THREE); works standalone.
 *
 * Models: when js/assets/models.js is loaded (RC.assets.buildModel), the
 * factory builds the packed sedan (CC0, see ASSETS.md; packed by
 * tools/pack-assets.py from tools/prep-mint-car.py output, already scaled
 * to meters and facing -Z) with per-instance body paint tinted through
 * the prep-split body-paint material (its colormap texels are
 * neutralized to gray, so material.color multiplies them into the
 * requested color), working headlights (emissive lamps + spotlights tuned
 * by RC.data.atmosphere.headlights), visible wheels on steering/spinning
 * pivots and a soft contact shadow under the body. Headlights follow
 * RC.daycycle.isNight() when present; until then the live core sun at or
 * below RC.data.atmosphere.dusk.sun.intensity is the on-trigger, so bright
 * day keeps them off. Without models.js it falls back to the primitive
 * builder below, so the game runs identically until index.html loads the
 * packed scripts.
 *
 * Conventions: units are
 * meters, +Y up, north = -Z; the vehicle faces -Z at rotation.y = 0 and
 * its origin is at the ground center of the footprint.
 * userData.size = {x, z, height} in meters: x = width along X, z = length
 * along Z, height along Y.
 * userData.wheels lists the four wheel pivots; each pivot carries
 * userData.steerable, userData.spin (the spinning part), userData.radius,
 * userData.axle ('front'/'rear') and userData.side ('left'/'right').
 * userData.headlights / userData.taillights list the emissive lamp meshes,
 * userData.headlightSpots the two headlight spotlights, and
 * userData.updateLights re-applies the day/night trigger. The opt-in
 * userData.headlightPool carries the weak road beam and its night flag.
 * car.js calls updateLights at init, reset and every update.
 * userData.licensePlate is the plate group.
 * A 'contact-shadow' plane under
 * the body keeps the car visibly grounded from the chase view.
 * doorSide is omitted: the sedan has doors on both sides (+X/-X) and
 * faces -Z, so there is no single entrance side to declare.
 * Materials are created per call (the standard() helper inside the
 * factory), so a per-instance tint or dispose never leaks into other
 * instances; no module-level material caches. Packed-model textures are
 * cached inside js/assets/models.js.
 * THREE is only touched inside function bodies, never at top level, so
 * script order never matters. Textures are canvas-generated in this
 * file — no external images (file:// rule).
 */
(function () {
  window.RC = window.RC || {};
  window.RC.models = window.RC.models || {};

  function packedAvailable() {
    return !!(RC.assets && typeof RC.assets.buildModel === 'function');
  }

  function headlightsAreOn() {
    if (RC.daycycle && typeof RC.daycycle.isNight === 'function') {
      try { return !!RC.daycycle.isNight(); } catch (e) { /* use fallback */ }
    }
    var atmosphere = RC.data && RC.data.atmosphere;
    var dusk = atmosphere && atmosphere.dusk && atmosphere.dusk.sun;
    var sun = RC.core && RC.core.sun;
    if (dusk && typeof dusk.intensity === 'number' && sun &&
        typeof sun.intensity === 'number') {
      return sun.intensity <= dusk.intensity;
    }
    return false;  /* no sun information: assume bright day */
  }

  function standard(parameters) {
    return new THREE.MeshStandardMaterial(parameters);
  }

  function box(parent, width, height, depth, material, x, y, z, name) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.name = name;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function arch(parent, x, z, material, name, radius, tube) {
    var mesh = new THREE.Mesh(
      new THREE.TorusGeometry(radius, tube, 6, 16, Math.PI),
      material
    );
    mesh.name = name;
    mesh.rotation.y = Math.PI / 2;
    mesh.position.set(x, 0.34, z);
    parent.add(mesh);
    return mesh;
  }

  function beam(parent, a, b, thickness, material, name) {
    var start = new THREE.Vector3(a[0], a[1], a[2]);
    var end = new THREE.Vector3(b[0], b[1], b[2]);
    var direction = new THREE.Vector3().subVectors(end, start);
    var mesh = new THREE.Mesh(
      new THREE.BoxGeometry(thickness, direction.length(), thickness),
      material
    );
    mesh.name = name;
    mesh.position.copy(start).add(end).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    parent.add(mesh);
    return mesh;
  }

  function cabinGeometry() {
    var vertices = [
      -0.79, 0.80, -0.95,  0.79, 0.80, -0.95,
       0.79, 0.80,  1.30, -0.79, 0.80,  1.30,
      -0.66, 1.36, -0.55,  0.66, 1.36, -0.55,
       0.66, 1.36,  0.85, -0.66, 1.36,  0.85
    ];
    var indices = [
      0, 2, 3, 0, 1, 2,
      0, 5, 1, 0, 4, 5,
      1, 6, 2, 1, 5, 6,
      2, 7, 3, 2, 6, 7,
      3, 4, 0, 3, 7, 4,
      4, 6, 5, 4, 7, 6
    ];
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    var flat = geometry.toNonIndexed();
    flat.computeVertexNormals();
    geometry.dispose();
    return flat;
  }

  function plateMaterial(text, aspect) {
    aspect = aspect || 4;
    var canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = Math.round(512 / aspect);
    var context = canvas.getContext('2d');
    var cw = canvas.width;
    var ch = canvas.height;
    context.fillStyle = '#f4f1e8';
    context.fillRect(0, 0, cw, ch);
    context.strokeStyle = '#222222';
    context.lineWidth = 12;
    context.strokeRect(6, 6, cw - 12, ch - 12);
    context.fillStyle = '#111111';
    /* As tall as the plate allows. A long text gets narrower letters
       first, then smaller ones. */
    var size = Math.min(ch * 0.95, cw * 0.3), room = cw - 52;
    context.font = 'bold ' + size + 'px sans-serif';
    size *= Math.min(1, room / context.measureText(text).width / 0.7);
    context.font = 'bold ' + size + 'px sans-serif';
    context.textAlign = 'center';
    context.fillText(text, cw / 2, ch / 2 + size * 0.36, room);
    var texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return standard({ map: texture, roughness: 0.55, metalness: 0.05 });
  }

  function wheel(name, x, z, steerable, materials) {
    var radius = 0.34;
    var pivot = new THREE.Group();
    pivot.name = name;
    pivot.position.set(x, radius, z);

    var spin = new THREE.Group();
    spin.name = name + '_spin';
    pivot.add(spin);

    var tire = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, 0.22, 16),
      materials.tire
    );
    tire.name = name + '_tire';
    tire.rotation.z = Math.PI / 2;
    spin.add(tire);

    var hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.19, 0.236, 12),
      materials.hub
    );
    hub.name = name + '_hub';
    hub.rotation.z = Math.PI / 2;
    spin.add(hub);

    pivot.userData.steerable = steerable;
    pivot.userData.spin = spin;
    pivot.userData.radius = radius;
    pivot.userData.axle = steerable ? 'front' : 'rear';
    pivot.userData.side = x < 0 ? 'left' : 'right';
    return pivot;
  }

  function primitiveSedan(options) {
    options = options || {};
    var group = new THREE.Group();
    group.name = 'player_sedan';
    group.userData.size = { x: 1.8, z: 4.5, height: 1.45 };

    var materials = {
      paint: standard({
        color: options.color === undefined ? 0x9e2a2b : options.color,
        roughness: 0.26,
        metalness: 0.12
      }),
      dark: standard({ color: 0x202326, roughness: 0.72, metalness: 0.18 }),
      glass: standard({
        color: 0x1e3242,
        roughness: 0.1,
        metalness: 0.3,
        side: THREE.DoubleSide,
        flatShading: true
      }),
      tire: standard({ color: 0x151515, roughness: 0.92, metalness: 0.02 }),
      hub: standard({ color: 0xb8bec4, roughness: 0.28, metalness: 0.72 }),
      headlight: standard({
        color: 0xfff4d6,
        emissive: 0xffe6a3,
        emissiveIntensity: 1.4,
        roughness: 0.2
      }),
      taillight: standard({
        color: 0x8f0f18,
        emissive: 0xff1828,
        emissiveIntensity: 1.1,
        roughness: 0.25
      })
    };

    var body = new THREE.Group();
    body.name = 'body';
    group.add(body);
    box(body, 1.66, 0.16, 4.18, materials.dark, 0, 0.34, 0, 'chassis');
    box(body, 1.72, 0.50, 4.44, materials.paint, 0, 0.57, 0, 'body_shell');
    box(body, 1.66, 0.14, 1.30, materials.paint, 0, 0.85, -1.53, 'hood');
    box(body, 1.66, 0.14, 0.90, materials.paint, 0, 0.85, 1.74, 'trunk');
    box(body, 1.72, 0.14, 0.06, materials.paint, 0, 0.39, -2.22, 'front_bumper');
    box(body, 1.72, 0.14, 0.06, materials.paint, 0, 0.39, 2.22, 'rear_bumper');
    box(body, 0.62, 0.15, 0.02, materials.dark, 0, 0.66, -2.23, 'grille');

    var headlights = [
      box(body, 0.40, 0.17, 0.05, materials.headlight, -0.56, 0.70, -2.225, 'headlight_L'),
      box(body, 0.40, 0.17, 0.05, materials.headlight, 0.56, 0.70, -2.225, 'headlight_R')
    ];
    var taillights = [
      box(body, 0.34, 0.16, 0.05, materials.taillight, -0.60, 0.69, 2.225, 'taillight_L'),
      box(body, 0.34, 0.16, 0.05, materials.taillight, 0.60, 0.69, 2.225, 'taillight_R')
    ];

    var cabin = new THREE.Group();
    cabin.name = 'cabin';
    group.add(cabin);
    var glass = new THREE.Mesh(cabinGeometry(), materials.glass);
    glass.name = 'glass';
    cabin.add(glass);
    box(cabin, 1.34, 0.09, 1.42, materials.paint, 0, 1.405, 0.15, 'roof');

    [-1, 1].forEach(function (side) {
      var suffix = side < 0 ? 'L' : 'R';
      beam(cabin, [side * 0.79, 0.80, -0.95], [side * 0.66, 1.36, -0.55],
        0.055, materials.paint, 'pillar_A_' + suffix);
      beam(cabin, [side * 0.79, 0.80, 1.30], [side * 0.66, 1.36, 0.85],
        0.055, materials.paint, 'pillar_C_' + suffix);
      beam(cabin, [side * 0.79, 0.80, 0.35], [side * 0.66, 1.36, 0.25],
        0.055, materials.paint, 'pillar_B_' + suffix);
      beam(body, [side * 0.76, 0.76, -0.88], [side * 0.86, 0.76, -0.88],
        0.035, materials.paint, 'mirror_stalk_' + suffix);
      box(body, 0.12, 0.09, 0.18, materials.dark, side * 0.88, 0.76, -0.88,
        'mirror_' + suffix);
      box(body, 0.025, 0.035, 0.18, materials.hub, side * 0.87, 0.77, -0.20,
        'handle_front_' + suffix);
      box(body, 0.025, 0.035, 0.18, materials.hub, side * 0.87, 0.77, 0.75,
        'handle_rear_' + suffix);
      arch(body, side * 0.865, -1.38, materials.paint, 'arch_front_' + suffix, 0.41, 0.04);
      arch(body, side * 0.865, -1.38, materials.dark, 'arch_front_liner_' + suffix, 0.365, 0.025);
      arch(body, side * 0.865, 1.38, materials.paint, 'arch_rear_' + suffix, 0.41, 0.04);
      arch(body, side * 0.865, 1.38, materials.dark, 'arch_rear_liner_' + suffix, 0.365, 0.025);
    });

    var plates = new THREE.Group();
    plates.name = 'license_plates';
    body.add(plates);
    var plateMaterialForCar = plateMaterial(options.plate || 'RC 01', 0.52 / 0.14);
    var frontPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.14), plateMaterialForCar);
    frontPlate.name = 'license_plate_front';
    frontPlate.position.set(0, 0.43, -2.256);
    frontPlate.rotation.y = Math.PI;
    plates.add(frontPlate);
    var rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.14), plateMaterialForCar);
    rearPlate.name = 'license_plate_rear';
    rearPlate.position.set(0, 0.55, 2.256);
    plates.add(rearPlate);

    var wheels = [
      wheel('wheel_FL', -0.79, -1.38, true, materials),
      wheel('wheel_FR', 0.79, -1.38, true, materials),
      wheel('wheel_RL', -0.79, 1.38, false, materials),
      wheel('wheel_RR', 0.79, 1.38, false, materials)
    ];
    wheels.forEach(function (item) { group.add(item); });

    group.userData.body = body;
    group.userData.cabin = cabin;
    group.userData.glass = glass;
    group.userData.wheels = wheels;
    group.userData.headlights = headlights;
    group.userData.taillights = taillights;
    group.userData.licensePlate = plates;
    var headlightBase = materials.headlight.emissiveIntensity;
    group.userData.updateLights = function () {
      materials.headlight.emissiveIntensity = headlightsAreOn() ? headlightBase : 0.05;
    };
    group.userData.updateLights();

    group.traverse(function (object) {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });

    /* Soft contact shadow blob under the body, same recipe as the packed
     * sedan below: the road sits at y = 0.02 and carries a draw-time
     * polygonOffset, so the plane sits above the road and pushes closer
     * in depth to win the tie. Added after the shadow traverse so the
     * blob itself casts and receives nothing. */
    var size = group.userData.size;
    var shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(size.x * 1.5, size.z * 1.45),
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

    return group;
  }

  /* ---- packed model (js/assets/models.js) ---- */

  /* Soft radial blob under the body: keeps the car visibly grounded from
   * the chase view, where the sun shadow mostly hides under the body.
   * The body hides the dark center from that angle, so the gradient stays
   * strong out to the silhouette edge (~0.7 of the radius) and only fades
   * in the rim that peeks out around the car. */
  function contactShadowTexture(wheels, width, length) {
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    var context = canvas.getContext('2d');
    var gradient = context.createRadialGradient(64, 64, 8, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    gradient.addColorStop(0.7, 'rgba(0, 0, 0, 0.45)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
    /* Concentrate occlusion at each tyre on the same ground plane. */
    if (wheels) wheels.forEach(function (wheel) {
      var center = wheel.getWorldPosition(new THREE.Vector3());
      context.save();
      context.translate(64 + 128 * center.x / width, 64 + 128 * center.z / length);
      context.scale(128 * 0.24 / width, 128 * 0.39 / length);
      var patch = context.createRadialGradient(0, 0, 0, 0, 0, 1);
      patch.addColorStop(0, 'rgba(0, 0, 0, 0.95)');
      patch.addColorStop(0.35, 'rgba(0, 0, 0, 0.65)');
      patch.addColorStop(1, 'rgba(0, 0, 0, 0)');
      context.fillStyle = patch;
      context.fillRect(-1, -1, 2, 2);
      context.restore();
    });
    var texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  /* Centers the model on the origin, grounds it, measures userData.size
   * and enables shadows (except the contact-shadow plane). */
  function packedFinish(group) {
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
    group.traverse(function (object) {
      if (object.isMesh && object.name !== 'contact-shadow') {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
  }

  /* Surface probe results for the packed sedan, cached per size signature
   * (the packed geometry is identical for every instance, so the rays only
   * run once). */
  var probeCache = {};

  function surfaceProbe(model, x, y, fromZ, dir) {
    var ray = new THREE.Raycaster(
      new THREE.Vector3(x, y, fromZ), new THREE.Vector3(0, 0, dir), 0, 4);
    var hits = ray.intersectObject(model, true);
    if (!hits.length) return null;
    var h = hits[0];
    var n = h.face ? h.face.normal : null;
    var nx = n ? n.x : 0, nz = n ? n.z : (dir > 0 ? -1 : 1);
    /* flip the normal to point back toward the ray origin */
    if (nz * dir > 0) { nx = -nx; nz = -nz; }
    var l = Math.sqrt(nx * nx + nz * nz) || 1;
    return { z: h.point.z, nx: nx / l, nz: nz / l };
  }

  function measureProbe(model, size, lampY, plateY) {
    model.updateMatrixWorld(true);
    var frontZ = -size.z / 2, rearZ = size.z / 2;
    function lamp(side) {
      var x = side * RC.models.starterBody.front.lamp.x;
      var hit = surfaceProbe(model, x, lampY, frontZ - 0.6, 1);
      if (hit) return { x: x, y: lampY, z: hit.z, nx: hit.nx, nz: hit.nz };
      return { x: x, y: lampY, z: -size.z * 0.47, nx: 0, nz: -1 };
    }
    function plates() {
      var front = surfaceProbe(model, 0, plateY, frontZ - 0.6, 1);
      var rear = surfaceProbe(model, 0, plateY, rearZ + 0.6, -1);
      return { y: plateY, rearZ: rear ? rear.z : rearZ, frontZ: front ? front.z : frontZ };
    }
    var pl = plates();
    return {
      lampL: lamp(-1), lampR: lamp(1),
      plateY: pl.y, plateFrontZ: pl.frontZ, plateRearZ: pl.rearZ
    };
  }

  /* ---- rear lamp and trunk shading refinement (build-time, draw-neutral) ----
   *
   * The packed photogrammetry sedan carries two defects this repairs without
   * changing triangle or draw counts. The taillight triangles were classified
   * per triangle at prep time, so the lamp patches have ragged asymmetric
   * boundaries and stray fragments; the mesh keeps its exact footprint (it
   * plugs holes in the body shell) and the lamp shape is defined per vertex
   * instead, the material blending body paint outside it. The scan's vertex
   * normals carry low-frequency waves that read as a crumpled trunk lid from
   * the chase camera; a position-welded blur of the normal field irons them
   * out. */

  var lampFixCache = {};   /* colormap uuid -> { tex } */

  function vkey(x, y, z) { return x.toFixed(4) + ',' + y.toFixed(4) + ',' + z.toFixed(4); }
  function vsub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function vdot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function vnorm(a) {
    var l = Math.sqrt(vdot(a, a)) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  }

  /* The lamp shape is drawn per pixel, not per triangle or vertex: the scan's
   * triangles there are 10 cm wide, so any mask they carry stays jagged. One
   * rounded rectangle in model space (seen from behind, mirrored left/right)
   * is painted on the lamp mesh AND on the body around it, so it does not
   * matter where the lamp triangles end. */
  function lampShader(shader) {
    shader.vertexShader = 'varying vec3 vLampPos;\n' +
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n\tvLampPos = position;');
    shader.fragmentShader = 'uniform float uPaintFill;\nvarying vec3 vLampPos;\n' +
      /* signed distance to the lamp outline, metres, negative inside */
      'float lampDist() {\n' +
      '\tvec2 q = abs(vec2(abs(vLampPos.x) - 0.655, vLampPos.y - 0.05)) - vec2(0.135, 0.06);\n' +
      '\treturn length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.03;\n}\n' +
      shader.fragmentShader
        .replace('#include <map_fragment>',
          '#include <map_fragment>\n\tfloat lampD = lampDist();\n' +
          /* The scan's flanks carry blotches: plain paint from sill to window. */
          '\tfloat panel = smoothstep(0.70, 0.78, abs(vLampPos.x)) * (1.0 - smoothstep(1.55, 1.85, abs(vLampPos.z)));\n' +
          '\tpanel *= 1.0 - smoothstep(0.20, 0.32, vLampPos.y);\n' +
          '\tfloat arch = length(vLampPos.yz - vec2(-0.445, -1.267));\n' +
          '\tpanel = max(panel, smoothstep(0.74, 0.82, abs(vLampPos.x)) * (1.0 - smoothstep(0.46, 0.64, arch)));\n' +
          '\tdiffuseColor.rgb = mix(diffuseColor.rgb, diffuse * 0.72, panel);\n' +
          /* Lift dark scan creases across the hood and front fenders only. */
          '\tfloat frontZ = 1.0 - smoothstep(-0.90, -0.50, vLampPos.z);\n' +
          '\tfloat hoodPaint = frontZ * (1.0 - smoothstep(0.76, 0.88, abs(vLampPos.x))) * smoothstep(-0.20, 0.0, vLampPos.y);\n' +
          '\tfloat fenderPaint = frontZ * smoothstep(0.58, 0.70, abs(vLampPos.x)) * smoothstep(-0.50, -0.32, vLampPos.y);\n' +
          '\tfenderPaint *= 1.0 - smoothstep(0.32, 0.50, vLampPos.y);\n' +
          '\tfloat baseLum = max(dot(diffuse, vec3(0.299, 0.587, 0.114)), 0.001);\n' +
          '\tfloat paintLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));\n' +
          '\tfloat darkCrease = 1.0 - smoothstep(0.70, 1.0, paintLum / baseLum);\n' +
          '\tfloat frontPaint = max(hoodPaint, fenderPaint) * darkCrease;\n' +
          '\tdiffuseColor.rgb = mix(diffuseColor.rgb, diffuse, frontPaint);\n' +
          '\tfloat lampAA = max(fwidth(lampD), 0.002);\n' +
          '\tfloat lampBezel = 1.0 - smoothstep(-lampAA, lampAA, lampD - 0.012);\n' +
          '\tlampBezel *= step(1.6, vLampPos.z);   // the rear end only\n' +
          '\tfloat lampLens = (1.0 - smoothstep(-lampAA, lampAA, lampD)) * step(1.6, vLampPos.z);\n' +
          '\tdiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), lampBezel);\n' +
          '\tdiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.02, 0.03), lampLens);')
        .replace('#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= lampLens;\n' +
          /* The drive-in bay's fill light, driven through uPaintFill by
             js/workshop-lighting.js: the paint's own colour, weighted to
             dark paint, never on the lenses (their emissive and the brake
             signal own those fragments). */
          '\tfloat fillLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));\n' +
          '\ttotalEmissiveRadiance += diffuseColor.rgb * (clamp(0.7 - 0.4 * fillLum, 0.3, 0.7) * uPaintFill) * (1.0 - lampLens);');
  }

  function rasterUVTriangle(mask, TS, flipY, a, b, c) {
    function px(u, v) {
      var x = u * TS, y = (flipY ? 1 - v : v) * TS;
      return [((x % TS) + TS) % TS, ((y % TS) + TS) % TS];
    }
    var A = px(a[0], a[1]), B = px(b[0], b[1]), C = px(c[0], c[1]);
    var minx = Math.floor(Math.min(A[0], B[0], C[0])) - 1;
    var maxx = Math.ceil(Math.max(A[0], B[0], C[0])) + 1;
    var miny = Math.floor(Math.min(A[1], B[1], C[1])) - 1;
    var maxy = Math.ceil(Math.max(A[1], B[1], C[1])) + 1;
    var v0x = B[0] - A[0], v0y = B[1] - A[1];
    var v1x = C[0] - A[0], v1y = C[1] - A[1];
    var den = v0x * v1y - v1x * v0y;
    if (Math.abs(den) < 1e-12) return;
    for (var y = miny; y <= maxy; y++) {
      for (var x = minx; x <= maxx; x++) {
        var v2x = x + 0.5 - A[0], v2y = y + 0.5 - A[1];
        var wb = (v2x * v1y - v1x * v2y) / den;
        var wc = (v0x * v2y - v2x * v0y) / den;
        var wa = 1 - wb - wc;
        if (wa < -0.002 || wb < -0.002 || wc < -0.002) continue;
        var xi = ((x % TS) + TS) % TS, yi = ((y % TS) + TS) % TS;
        mask[yi * TS + xi] = 1;
      }
    }
  }

  function dilateMask(mask, TS, r) {
    var out = new Uint8Array(TS * TS);
    for (var y = 0; y < TS; y++) {
      for (var x = 0; x < TS; x++) {
        if (!mask[y * TS + x]) continue;
        for (var dy = -r; dy <= r; dy++) {
          for (var dx = -r; dx <= r; dx++) {
            var yy = y + dy, xx = x + dx;
            if (yy >= 0 && yy < TS && xx >= 0 && xx < TS) out[yy * TS + xx] = 1;
          }
        }
      }
    }
    return out;
  }

  /* Inpainted copy of the colormap: the texels under the taillight footprint
   * keep the photo's red lens fragments (protected at prep time), which read
   * as dark red stains once the lamp shape no longer covers them. Diffusion
   * inpainting from the surrounding paint texels blends the footprint into
   * the body. Cached per colormap; the edit is instance-independent. */
  function inpaintedColormap(origTex, lampMeshes) {
    var img = origTex.image;
    var TS = img.width;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = TS;
    var ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, TS, TS);
    var imageData = ctx.getImageData(0, 0, TS, TS);
    var d = imageData.data;
    var foot = new Uint8Array(TS * TS);
    lampMeshes.forEach(function (m) {
      var g = m.geometry, uv = g.attributes.uv, idx = g.index;
      var n = idx ? idx.count / 3 : uv.count / 3;
      for (var t = 0; t < n; t++) {
        var ia = idx ? idx.getX(t * 3) : t * 3;
        var ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        var ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        rasterUVTriangle(foot, TS, origTex.flipY,
          [uv.getX(ia), uv.getY(ia)],
          [uv.getX(ib), uv.getY(ib)],
          [uv.getX(ic), uv.getY(ic)]);
      }
    });
    var dil = dilateMask(foot, TS, 3);
    /* pre-fill from non-dilated neighbours, then diffuse inward */
    for (var y = 1; y < TS - 1; y++) {
      for (var x = 1; x < TS - 1; x++) {
        var i = y * TS + x;
        if (!dil[i]) continue;
        var sum = [0, 0, 0], cnt = 0;
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (nb) {
          var j = (y + nb[1]) * TS + (x + nb[0]);
          if (dil[j]) return;
          sum[0] += d[j * 4]; sum[1] += d[j * 4 + 1]; sum[2] += d[j * 4 + 2];
          cnt++;
        });
        if (cnt) {
          d[i * 4] = sum[0] / cnt;
          d[i * 4 + 1] = sum[1] / cnt;
          d[i * 4 + 2] = sum[2] / cnt;
        }
      }
    }
    for (var it = 0; it < 80; it++) {
      var next = new Float32Array(TS * TS * 3);
      for (var y2 = 1; y2 < TS - 1; y2++) {
        for (var x2 = 1; x2 < TS - 1; x2++) {
          var i2 = y2 * TS + x2;
          if (!dil[i2]) continue;
          for (var ch = 0; ch < 3; ch++) {
            next[i2 * 3 + ch] = (d[(i2 - TS) * 4 + ch] + d[(i2 + TS) * 4 + ch] +
              d[(i2 - 1) * 4 + ch] + d[(i2 + 1) * 4 + ch]) / 4;
          }
        }
      }
      for (var y3 = 1; y3 < TS - 1; y3++) {
        for (var x3 = 1; x3 < TS - 1; x3++) {
          var i3 = y3 * TS + x3;
          if (!dil[i3]) continue;
          for (var ch2 = 0; ch2 < 3; ch2++) d[i3 * 4 + ch2] = next[i3 * 3 + ch2];
        }
      }
    }
    ctx.putImageData(imageData, 0, 0);
    var tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = origTex.flipY;
    tex.wrapS = origTex.wrapS;
    tex.wrapT = origTex.wrapT;
    return tex;
  }

  /* The lamp meshes and the body-paint mesh of one built car. */
  function lampParts(group) {
    var lampMeshes = [], paintMesh = null;
    group.traverse(function (o) {
      if (!o.isMesh) return;
      if (o.name.indexOf('taillight') === 0) lampMeshes.push(o);
      if (o.name === 'body-paint') paintMesh = o;
    });
    return lampMeshes.length && paintMesh ?
      { lamps: lampMeshes, paint: paintMesh } : null;
  }

  /* One skin, one material: the lamp triangles take the body's own
   * material, so the shader paints the lens over both without a seam. */
  function shareLampPaint(parts, shaderFn) {
    parts.lamps.forEach(function (m) {
      m.material.dispose();
      m.material = parts.paint.material;
    });
    var paint = parts.paint.material;
    paint.emissive.setRGB(1, 0.021, 0.021);
    /* The same shape on the body around it. The bay's fill rides a uniform
       (js/workshop-lighting.js), never this material's emissive, which the
       lamps and the brake signal own; the handle hangs on the material and
       is re-attached at every compile. The cache key keeps the shader
       shape's distinction, as the bare onBeforeCompile source did. */
    var fill = paint.userData.paintFill = { value: 0 };
    paint.onBeforeCompile = function (shader, renderer) {
      shaderFn(shader, renderer);
      shader.uniforms.uPaintFill = fill;
    };
    paint.customProgramCacheKey = function () { return 'sedanLamp:' + shaderFn.toString(); };
  }

  /* Waits for the async jpeg colormap, then runs done(tex). Gives up
   * after ~4 s, keeping the stock lamps when the colormap never arrives. */
  function pollColormap(parts, done) {
    var tries = 0;
    (function poll() {
      var mat = parts.paint.material;
      var tex = mat && mat.map;
      if (tex && tex.image && tex.image.complete !== false) { done(tex); return; }
      if (++tries > 40) return;
      setTimeout(poll, 100);
    })();
  }

  /* Swaps the whole car onto the inpainted colormap so the old lamp
   * footprint blends into the surrounding paint. */
  function swapToInpainted(group, parts, origTex) {
    if (origTex.userData.lampFixCopy) return;   /* already refined */
    var entry = lampFixCache[origTex.uuid];
    if (!entry) {
      entry = lampFixCache[origTex.uuid] = {
        tex: inpaintedColormap(origTex, parts.lamps)
      };
      entry.tex.userData.lampFixCopy = true;
    }
    group.traverse(function (o) {
      if (o.isMesh && o.material && o.material.map === origTex) {
        o.material.map = entry.tex;
        o.material.needsUpdate = true;
      }
    });
  }

  /* Reflect a soft road/horizon/sky gradient in the clear coat and glass.
     The fog colour follows the day cycle. No scene capture. */
  var reflection = [
    'vec3 eye = normalize(vViewPosition);',
    'vec3 ray = inverseTransformDirection(reflect(-eye, normal), viewMatrix);',
    'float grazing = 1.0 - clamp(dot(eye, normal), 0.0, 1.0);',
    'float coat = 0.032 + 0.26 * grazing * grazing * grazing;',
    'vec3 horizon = vec3(0.68, 0.8, 0.93);',
    '#ifdef USE_FOG',
    '  horizon = fogColor;',
    '#endif',
    'vec3 road = horizon * vec3(0.11, 0.1, 0.09);',
    'vec3 sky = horizon * mix(vec3(1.55), vec3(0.19, 0.44, 0.86), smoothstep(0.0, 0.85, ray.y));',
    'vec3 env = mix(road, sky, smoothstep(-0.06, 0.12, ray.y) * smoothstep(0.0, 0.12, dot(eye, normal)));'
  ].join('\n') + '\n';

  /* lampShader for a car whose paint geometry was moved into car space
   * (refineSharedLamps below): subtract the offset again so the lens
   * constants still land on the lamps. */
  function offsetLampShader(off) {
    var line = 'vLampPos = position - vec3(' + off.x.toFixed(4) + ',' +
      off.y.toFixed(4) + ',' + off.z.toFixed(4) + ');';
    return function (shader) {
      lampShader(shader);
      shader.vertexShader = shader.vertexShader.replace('vLampPos = position;', line);
    };
  }

  /* Rear-lamp refinement for the traffic and parked sedans built in
   * vehicles.js, which still wear the scanned shell. It runs at build time, not when
   * the colormap arrives: world.js merges a parked car's same-material
   * meshes into one part right after the builder returns, and only a lamp
   * that already shares the body paint joins that part (the world
   * taillight batch never sees it). The lamp shader reads raw geometry
   * positions while that merge bakes car space, so the paint meshes'
   * geometry moves into car space here (the mesh position compensates and
   * the car looks identical) and the shader wrapper subtracts the offset. */
  function refineSharedLamps(group, model) {
    var parts = lampParts(group);
    if (!parts) return;
    var off = model.position.clone();
    shareLampPaint(parts, offsetLampShader(off));
    /* Smooth before the geometry move: the signature then matches the
     * player car's, so the blur is computed once and cached. */
    smoothPaintNormals(model);
    parts.lamps.concat([parts.paint]).forEach(function (m) {
      m.geometry.translate(off.x, off.y, off.z);
      m.position.sub(off);
    });
    pollColormap(parts, function (origTex) {
      swapToInpainted(group, parts, origTex);
    });
  }

  /* Position-welded repair of the body-paint skin: relax the folded front
   * panels, then blur the scan's low-frequency normal waves. The result is
   * deterministic per geometry content and every packed sedan build carries
   * the same geometry, so it is computed once and copied into later builds
   * (signature: vertex count and first vertex per mesh). */
  var smoothCache = {};

  function frontRelaxWeight(e) {
    var x = e.p[0], y = e.p[1], z = e.p[2], n = e.n;
    var w = (1 - THREE.MathUtils.smoothstep(z, -0.85, -0.55)) *
      THREE.MathUtils.smoothstep(y, -0.55, -0.35);
    if (e.arch) return 0;
    /* Keep the fitted wheel lips and the inward-facing wheel well fixed. */
    if (Math.abs(x) > 0.73 && z > -1.85 && z < -0.55 && n[1] < 0.25 &&
        n[0] * Math.sign(x) < 0.65) return 0;
    return w;
  }

  /* Four small Laplacian steps fair the visible outer front skin along its
   * own triangles. UVs stay untouched, and a 3 cm clamp protects panel gaps
   * and lamp seating. Normals are rebuilt only where the skin moved. */
  function relaxFrontPaint(meshes, uniq, meshIds) {
    var neighbors = uniq.map(function () { return {}; });
    meshes.forEach(function (mesh, mi) {
      var ids = meshIds[mi], index = mesh.geometry.index;
      var count = index ? index.count : mesh.geometry.attributes.position.count;
      for (var t = 0; t < count; t += 3) {
        var a = ids[index ? index.getX(t) : t];
        var b = ids[index ? index.getX(t + 1) : t + 1];
        var c = ids[index ? index.getX(t + 2) : t + 2];
        neighbors[a][b] = neighbors[a][c] = true;
        neighbors[b][a] = neighbors[b][c] = true;
        neighbors[c][a] = neighbors[c][b] = true;
      }
    });
    var weights = uniq.map(frontRelaxWeight);
    var points = uniq.map(function (e) { return e.p.slice(); });
    var original = points.map(function (p) { return p.slice(); });
    for (var iteration = 0; iteration < 4; iteration++) {
      var next = points.map(function (p) { return p.slice(); });
      uniq.forEach(function (e, i) {
        if (!weights[i]) return;
        var avg = [0, 0, 0], count = 0, list = neighbors[i];
        Object.keys(list).forEach(function (key) {
          var p = points[+key];
          avg[0] += p[0]; avg[1] += p[1]; avg[2] += p[2]; count++;
        });
        if (!count) return;
        var w = 0.35 * weights[i];
        next[i][0] = points[i][0] + (avg[0] / count - points[i][0]) * w;
        next[i][1] = points[i][1] + (avg[1] / count - points[i][1]) * w;
        next[i][2] = points[i][2] + (avg[2] / count - points[i][2]) * w;
      });
      points = next;
    }
    uniq.forEach(function (e, i) {
      var d = vsub(points[i], original[i]), dist = Math.sqrt(vdot(d, d));
      if (dist > 0.03) {
        var scale = 0.03 / dist;
        points[i] = [original[i][0] + d[0] * scale,
          original[i][1] + d[1] * scale, original[i][2] + d[2] * scale];
      }
      e.p = points[i];
      e.posIdx.forEach(function (at) {
        at[0].setXYZ(at[1], e.p[0], e.p[1], e.p[2]);
      });
    });
    meshes.forEach(function (mesh) {
      mesh.geometry.computeVertexNormals();
      mesh.geometry.attributes.position.needsUpdate = true;
    });
    uniq.forEach(function (e, i) {
      var w = weights[i];
      if (!w) return;
      var acc = [0, 0, 0];
      e.idx.forEach(function (at) {
        acc[0] += at[0].getX(at[1]);
        acc[1] += at[0].getY(at[1]);
        acc[2] += at[0].getZ(at[1]);
      });
      var computed = vnorm(acc), base = e.n;
      e.n = vnorm([base[0] * (1 - w) + computed[0] * w,
        base[1] * (1 - w) + computed[1] * w,
        base[2] * (1 - w) + computed[2] * w]);
    });
  }

  /* The scan's flanks are wavy, and the paint's reflection of road and sky
   * draws every wave as a dent. A door skin has one profile from sill to
   * window and one sweep from nose to tail, so give each side exactly that:
   * the lean from the height alone, the plan curve from the length alone.
   * Where the skin turns over into bonnet or roof it keeps its own. */
  function fairFlanks(points, normals) {
    function profile(axis, part, step) {
      var bins = {};
      points.forEach(function (p, i) {
        var n = normals[i];
        if (Math.abs(p[0]) < 0.6 || n[0] * Math.sign(p[0]) < 0.65) return;
        var k = Math.floor(p[axis] / step), b = bins[k] = bins[k] || { sum: 0, count: 0 };
        b.sum += n[part];
        b.count++;
      });
      function mean(k) { return bins[k] && bins[k].sum / bins[k].count; }
      return function (at, own) {
        /* over three bins either way, nearer ones count for more */
        var t = at / step - 0.5, sum = 0, weight = 0;
        for (var k = Math.floor(t) - 2; k <= Math.floor(t) + 3; k++) {
          if (!bins[k]) continue;
          var w = Math.max(0, 3 - Math.abs(k - t));
          sum += mean(k) * w;
          weight += w;
        }
        return weight ? sum / weight : own;
      };
    }
    var lean = profile(1, 1, 0.08), sweep = profile(2, 2, 0.2);
    return normals.map(function (n, i) {
      var p = points[i], side = Math.sign(p[0]);
      var w = THREE.MathUtils.smoothstep(Math.abs(p[0]), 0.6, 0.73) *
        THREE.MathUtils.smoothstep(n[0] * side, 0.45, 0.8);
      if (!w) return n;
      var y = lean(p[1], n[1]), z = sweep(p[2], n[2]);
      var x = side * Math.sqrt(Math.max(0.1, 1 - y * y - z * z));
      return vnorm([n[0] + (x - n[0]) * w, n[1] + (y - n[1]) * w, n[2] + (z - n[2]) * w]);
    });
  }

  function smoothPaintNormals(model) {
    var meshes = [];
    /* body and lamps together: they are one skin, a seam would show */
    model.traverse(function (o) {
      if (o.isMesh && (o.name === 'body-paint' || o.name.indexOf('taillight') === 0)) meshes.push(o);
    });
    if (!meshes.length || meshes[0].geometry.userData.normalsSmoothed) return;
    meshes[0].geometry.userData.normalsSmoothed = true;
    var sig = meshes.map(function (m) {
      var p = m.geometry.attributes.position;
      return p.count + ':' + p.getX(0).toFixed(3) + ',' + p.getY(0).toFixed(3) + ',' + p.getZ(0).toFixed(3);
    }).join('|');
    var cached = smoothCache[sig];
    if (cached) {
      meshes.forEach(function (m, i) {
        /* Restore the fitted arches as well as the shading. */
        m.geometry.attributes.position.array.set(cached[i].position);
        m.geometry.attributes.position.needsUpdate = true;
        m.geometry.attributes.normal.array.set(cached[i].normal);
        m.geometry.attributes.normal.needsUpdate = true;
      });
      return;
    }
    var R = 0.06, REAR_R = 0.22;   /* the trunk's waves are wider than the panel gaps elsewhere */
    var weld = {}, uniq = [], meshIds = [];
    meshes.forEach(function (mesh) {
      var pos = mesh.geometry.attributes.position, nrm = mesh.geometry.attributes.normal;
      var ids = [];
      meshIds.push(ids);
      for (var i = 0; i < pos.count; i++) {
        /* Fit both upper lips around their wheel pivots in model space.
           Taper inward to clear the tyre. */
        var front = pos.getZ(i) < 0;
        var axle = front ? -1.267 : 1.277, height = front ? -0.445 : -0.447;
        var x = Math.abs(pos.getX(i)), y = pos.getY(i) - height, z = pos.getZ(i) - axle;
        /* Sweep the lower bumper corners up behind the rear wheels.
           Keep the central plate recess and upper fascia fixed. */
        if (!front && z > 0.32 && x > 0.3 && y < 0.35) {
          var corner = THREE.MathUtils.smoothstep(x, 0.3, 0.67) *
            THREE.MathUtils.smoothstep(z, 0.32, 0.76);
          pos.setY(i, pos.getY(i) + corner * (0.35 - y) * 0.68);
        }
        var radius = Math.sqrt(y * y + z * z), archVertex = false;
        if (x > 0.62 && y > 0.18 && radius > 0.32 && radius < 0.43) {
          archVertex = true;
          var lip = 0.35 + 0.04 * THREE.MathUtils.smoothstep(x, 0.75, 0.86);
          /* The front scan doubles back behind the outer rim. Bring
             the folded strip forward to meet the surrounding skin. */
          if (front && x > 0.77) {
            pos.setX(i, Math.sign(pos.getX(i)) * 0.855);
            /* Weld near-duplicate angles that leave hairline backfaces. */
            var angle = Math.round(Math.atan2(z, y) / 0.15) * 0.15;
            y = radius * Math.cos(angle);
            z = radius * Math.sin(angle);
            lip = 0.39;
          }
          pos.setY(i, y * lip / radius + height);
          pos.setZ(i, z * lip / radius + axle);
        }
        var k = vkey(pos.getX(i), pos.getY(i), pos.getZ(i));
        var e = weld[k];
        if (!e) {
          e = weld[k] = { p: [pos.getX(i), pos.getY(i), pos.getZ(i)], n: [0, 0, 0],
            idx: [], posIdx: [], arch: false, ui: uniq.length };
          uniq.push(e);
        }
        ids.push(e.ui);
        e.arch = e.arch || archVertex;
        e.n[0] += nrm.getX(i); e.n[1] += nrm.getY(i); e.n[2] += nrm.getZ(i);
        e.idx.push([nrm, i]);
        e.posIdx.push([pos, i]);
      }
      pos.needsUpdate = true;
      nrm.needsUpdate = true;
    });
    uniq.forEach(function (e) { e.n = vnorm(e.n); });
    relaxFrontPaint(meshes, uniq, meshIds);
    var cell = REAR_R, grid = {};
    uniq.forEach(function (e, ui) {
      var k = Math.floor(e.p[0] / cell) + ',' + Math.floor(e.p[1] / cell) + ',' + Math.floor(e.p[2] / cell);
      (grid[k] = grid[k] || []).push(ui);
    });
    var out = uniq.map(function (e) {
      var acc = [0, 0, 0], wsum = 0, r = e.p[2] > 1.3 ? REAR_R : R;
      /* Continue the broad blur along the doors and arches, excluding the
         inward-facing wheel well so it cannot darken the side panel. */
      var side = Math.abs(e.p[0]) > 0.73 && e.p[2] > -1.85 && e.p[2] < 1.87;
      if (side) r = REAR_R;
      var cx = Math.floor(e.p[0] / cell), cy = Math.floor(e.p[1] / cell), cz = Math.floor(e.p[2] / cell);
      for (var dx = -1; dx <= 1; dx++) {
        for (var dy = -1; dy <= 1; dy++) {
          for (var dz = -1; dz <= 1; dz++) {
            var list = grid[(cx + dx) + ',' + (cy + dy) + ',' + (cz + dz)];
            if (!list) continue;
            list.forEach(function (vi) {
              var o = uniq[vi];
              if (side && o.n[0] * Math.sign(e.p[0]) < 0.65) return;
              var dd = vsub(o.p, e.p);
              var dist = Math.sqrt(vdot(dd, dd));
              if (dist > r) return;
              var w = 1 - dist / r;
              acc[0] += o.n[0] * w; acc[1] += o.n[1] * w; acc[2] += o.n[2] * w;
              wsum += w;
            });
          }
        }
      }
      return wsum > 0 ? vnorm(acc) : e.n;
    });
    out = fairFlanks(uniq.map(function (e) { return e.p; }), out);
    uniq.forEach(function (e, ui) {
      e.idx.forEach(function (at) { at[0].setXYZ(at[1], out[ui][0], out[ui][1], out[ui][2]); });
    });
    smoothCache[sig] = meshes.map(function (m) {
      return { position: m.geometry.attributes.position.array.slice(),
        normal: m.geometry.attributes.normal.array.slice() };
    });
  }

  /* Cheap weak-mode headlights: one additive road mesh instead of two
   * per-fragment spotlights. The gradient starts at the bumper and fades
   * ahead, with soft sides. Built only when the own-car factory asks. */
  function headlightPoolMesh(frontZ) {
    var canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    var g = canvas.getContext('2d');
    /* Each beam starts at its own lamp, spreads and meets the other one
       ahead, as the spotlights do. x and z are metres on the road; the
       first 2 m of the mesh lie under the car. */
    var img = g.createImageData(128, 128);
    for (var py = 0; py < 128; py++) {
      var z = (127.5 - py) / 128 * 30 - 2;
      var along = Math.max(0, Math.min(1, z / 3)) *
        Math.max(0, Math.min(1, (28 - z) / 16));
      var spread = 0.32 + 0.05 * Math.max(0, z);
      for (var px = 0; px < 128; px++) {
        var x = (px + 0.5) / 128 * 7 - 3.5;
        var l = (x + 0.65) / spread, r = (x - 0.65) / spread;
        var side = Math.min(1, Math.exp(-l * l / 2) + Math.exp(-r * r / 2));
        var rim = 1 - Math.pow(Math.abs(x) / 3.5, 4);
        var at = (py * 128 + px) * 4;
        img.data[at] = 255;
        img.data[at + 1] = 218;
        img.data[at + 2] = 150;
        img.data[at + 3] = 255 * 0.75 * along * side * rim;
      }
    }
    g.putImageData(img, 0, 0);
    var texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    var material = new THREE.MeshBasicMaterial({
      map: texture, transparent: true, opacity: 1,
      blending: THREE.AdditiveBlending, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
    });
    var pool = new THREE.Mesh(new THREE.PlaneGeometry(7, 30), material);
    pool.name = 'headlight-pool';
    pool.userData.headlightPool = true;
    pool.userData.night = false;
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(0, 0.05, frontZ - 13);
    pool.visible = false;
    return pool;
  }

  /* Geometry that hugs the body: a plane whose vertices are projected onto
   * the scanned shell with rays along its normal, so lamps, grille and
   * plate follow the curved fascia instead of floating off it like boards.
   * Rays that miss (the element reaches past the body) tuck the vertex
   * behind the surface, where the body hides it. The shell is identical for
   * every instance, so the projected geometry is cached per size. */
  var decalCache = {};
  var RAY = 0.6;      /* m each side of a piece that its rays search */
  /* only the triangles of `mesh` that reach into `box` (world), sharing its
     corners: a ray that stays in the box hits the same, without testing the
     whole shell */
  function within(mesh, box) {
    var pos = mesh.geometry.attributes.position, index = mesh.geometry.index;
    var count = index ? index.count : pos.count, keep = [];
    var tri = new THREE.Box3(), corner = new THREE.Vector3();
    for (var i = 0; i < count; i += 3) {
      tri.makeEmpty();
      for (var k = i; k < i + 3; k++) {
        tri.expandByPoint(corner.fromBufferAttribute(pos, index ? index.getX(k) : k)
          .applyMatrix4(mesh.matrixWorld));
      }
      if (!tri.intersectsBox(box)) continue;
      for (var j = i; j < i + 3; j++) keep.push(index ? index.getX(j) : j);
    }
    var part = new THREE.BufferGeometry();
    part.setAttribute('position', pos);
    part.setIndex(keep);
    var out = new THREE.Mesh(part, mesh.material);
    out.matrixWorld.copy(mesh.matrixWorld);
    return out;
  }

  function conformPlane(key, w, h, segW, segH, cx, cy, cz, nx, nz, out, model, sig, sweep) {
    var cacheKey = sig + '|' + key;
    var cached = decalCache[cacheKey];
    if (cached) return cached.clone();
    var n = new THREE.Vector3(nx, 0, nz).normalize();
    var up = new THREE.Vector3(0, 1, 0);
    var right = new THREE.Vector3().crossVectors(up, n).normalize();
    var geo = new THREE.PlaneGeometry(w, h, segW, segH);
    var pos = geo.attributes.position;
    var ray = new THREE.Raycaster();
    var v = new THREE.Vector3(), dir = n.clone().negate();
    var target = null;
    model.traverse(function (o) {
      if (!target && o.isMesh && o.name === 'body-paint') target = o;
    });
    /* where each corner lies flat, and the space its ray crosses */
    var flat = [], reach = new THREE.Box3();
    for (var i = 0; i < pos.count; i++) {
      v.set(cx, cy, cz)
        .addScaledVector(right, pos.getX(i))
        .addScaledVector(up, pos.getY(i) + (sweep || 0) * pos.getX(i));
      flat.push(v.clone());
      reach.expandByPoint(v.clone().addScaledVector(n, RAY));
      reach.expandByPoint(v.clone().addScaledVector(n, -RAY));
    }
    var shell = target && !target.children.length ? within(target, reach.expandByScalar(0.01)) : target || model;
    for (i = 0; i < pos.count; i++) {
      v.copy(flat[i]);
      ray.set(v.clone().addScaledVector(n, RAY), dir);
      ray.far = 2 * RAY;
      var hits = ray.intersectObject(shell, true);
      if (hits.length) {
        v.copy(hits[0].point).addScaledVector(n, out);
      } else {
        v.addScaledVector(n, -0.04);
      }
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    decalCache[cacheKey] = geo;
    return geo.clone();
  }

  /* The starter car's nose, seated on the probed body surface so nothing
   * projects like a block: shaped lenses in dark inset housings with
   * reflectors and amber indicators, a grille opening with dark slats, a
   * lower intake and a recessed plate mount. Every piece is
   * conformPlane geometry, hugging the fascia, so the lamps and the plate
   * sit flush from the side. The lens meshes keep the names the damage rig
   * breaks, and the lens material keeps the emissive contract updateLights
   * drives. Returns the lenses, their material and the lamp anchors with
   * the nose contour, which the full body redesign that follows starts
   * from (also left on group.userData.nose). */
  function buildNose(group, model, probe, size, hp) {
    hp = hp || {};
    var frontZ = -size.z / 2;
    var lampY = probe.lampL.y;
    var sig = size.x.toFixed(2) + 'x' + size.z.toFixed(2) + 'x' + size.height.toFixed(2);
    function decal(key, w, h, segW, segH, material, name, p, out, sweep) {
      var mesh = new THREE.Mesh(
        conformPlane(key, w, h, segW, segH, p.x, p.y, p.z, p.nx, p.nz, out, model, sig, sweep),
        material);
      mesh.name = name;
      mesh.userData.onBody = true;     /* dents with the paint under it */
      material.polygonOffset = true;
      material.polygonOffsetFactor = -2;
      material.polygonOffsetUnits = -2;
      group.add(mesh);
      return mesh;
    }
    function at(x, y) {
      var hit = surfaceProbe(model, x, y, frontZ - 0.6, 1);
      return hit ? { x: x, y: y, z: hit.z, nx: hit.nx, nz: hit.nz }
        : { x: x, y: y, z: frontZ, nx: 0, nz: -1 };
    }
    var dark = standard({ color: 0x101214, roughness: 0.5, metalness: 0.4 });
    var black = standard({ color: 0x0b0c0e, roughness: 0.7, metalness: 0.2 });
    var slat = standard({ color: 0x24272b, roughness: 0.4, metalness: 0.6 });
    var silver = standard({ color: 0xcfd4d8, roughness: 0.25, metalness: 0.9 });

    /* the lens face: a rounded rectangle with a reflector band, drawn once;
       dark glass by day, warmed by its emissive at night */
    var lensCanvas = document.createElement('canvas');
    lensCanvas.width = 128;
    lensCanvas.height = 64;
    var lc = lensCanvas.getContext('2d');
    lc.clearRect(0, 0, 128, 64);
    var grad = lc.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, '#cdd8de');
    grad.addColorStop(0.55, '#9fb0ba');
    grad.addColorStop(1, '#5f6f7a');
    lc.fillStyle = grad;
    lc.beginPath();
    if (lc.roundRect) lc.roundRect(2, 2, 124, 60, 16);
    else lc.rect(2, 2, 124, 60);
    lc.fill();
    /* the bowl's top lip shadows the glass: the lamp reads recessed */
    lc.fillStyle = 'rgba(16,22,26,0.6)';
    lc.fillRect(6, 4, 116, 11);
    lc.fillStyle = '#dfe8ee';
    lc.fillRect(10, 28, 108, 6);
    lc.fillStyle = '#7d8f9a';
    lc.fillRect(10, 40, 108, 3);
    var lensTexture = new THREE.CanvasTexture(lensCanvas);
    lensTexture.colorSpace = THREE.SRGBColorSpace;
    var lensMaterial = standard({
      map: lensTexture, transparent: true,
      emissive: hp.emissiveColor === undefined ? 0xfff6dd : hp.emissiveColor,
      emissiveMap: lensTexture, emissiveIntensity: 1.2,
      roughness: 0.12, metalness: 0.3, depthWrite: false
    });
    var amber = standard({ color: 0xffa030, emissive: 0xff8c1a,
      emissiveIntensity: 0.35, roughness: 0.3 });

    var pockets = RC.models.starterBody.front;
    var lamps = [-1, 1].map(function (side) {
      var p = side < 0 ? probe.lampL : probe.lampR;
      var tag = side < 0 ? 'L' : 'R';
      /* the plane's own x runs with the car's -x on the nose */
      var sweep = -side * pockets.lamp.sweep;
      /* dark housing a little larger than the lens reads as the inset bowl */
      decal('housing' + tag, 0.33, 0.124, 8, 3, dark, 'lamp-housing_' + tag, p, 0.002, sweep);
      decal('reflector' + tag, 0.29, 0.09, 8, 3, silver, 'lamp-reflector_' + tag, p, 0.003, sweep);
      var lens = decal('lens' + tag, 0.29, 0.085, 8, 3, lensMaterial, 'headlight_' + tag, p, 0.004, sweep);
      /* the amber indicator at the outer edge of the housing */
      var ex = p.x + side * 0.138;
      var edge = { x: ex, y: p.y + pockets.lamp.sweep * 0.138, z: p.z, nx: p.nx, nz: p.nz };
      decal('indicator' + tag, 0.035, 0.085, 1, 2, amber, 'lamp-indicator_' + tag, edge, 0.005, sweep);
      return lens;
    });

    /* grille opening between the lamps, with dark slats */
    var g = at(0, probe.plateY + pockets.grille.y - pockets.plate.y);
    decal('grille', 0.51, 0.10, 12, 3, black, 'grille', g, 0.002);
    for (var s = -1; s <= 1; s++) {
      var sp = { x: 0, y: g.y + s * 0.03, z: g.z, nx: g.nx, nz: g.nz };
      decal('slat' + s, 0.47, 0.012, 12, 1, slat, 'grille-slat', sp, 0.004);
    }
    /* lower intake in the bumper */
    var intake = at(0, probe.plateY + pockets.intake.y - pockets.plate.y);
    decal('intake', 0.92, 0.072, 16, 2, black, 'lower-intake', intake, 0.002);
    /* the dark floor of the front plate's recess */
    var mount = { x: 0, y: probe.plateY, z: probe.plateFrontZ, nx: 0, nz: -1 };
    var floor = decal('mount', 0.47, 0.15, 6, 2, dark, 'plate-mount', mount, 0.002);
    /* no depth offset of its own: with one it covers the plate from any side */
    floor.material = dark.clone();
    floor.material.polygonOffset = false;

    /* anchors and contour for the full body redesign that follows */
    var contour = [];
    [-0.42, -0.30, -0.15, 0, 0.15, 0.30, 0.42].forEach(function (f) {
      [lampY, size.height * 0.24].forEach(function (y) {
        var p = at(f * size.x, y);
        contour.push({ x: p.x, y: p.y, z: p.z });
      });
    });
    var anchors = {
      lamps: [-1, 1].map(function (side) {
        var p = side < 0 ? probe.lampL : probe.lampR;
        return { side: side,
          point: new THREE.Vector3(p.x, p.y, p.z),
          normal: new THREE.Vector3(p.nx, 0, p.nz) };
      }),
      plate: { y: probe.plateY, z: probe.plateFrontZ },
      grille: { y: g.y, z: g.z },
      contour: contour
    };
    group.userData.nose = anchors;
    return { lamps: lamps, lensMaterial: lensMaterial, anchors: anchors };
  }

  /* The starter car's own paint and glass (geometry: models/starter-body.js). */
  function paintShader(shader) {
    shader.vertexShader = 'varying vec3 vBodyPos;\n' +
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvBodyPos = position;');
    shader.fragmentShader = 'varying vec3 vBodyPos;\nuniform float uPaintFill;\n' +
      shader.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n' +
        /* the drive-in bay's fill light (js/workshop-lighting.js) */
        'float fillLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));\n' +
        'totalEmissiveRadiance += diffuseColor.rgb * (clamp(0.7 - 0.4 * fillLum, 0.3, 0.7) * uPaintFill);')
      .replace('#include <output_fragment>', reflection +
        'float rim = 1.0 - smoothstep(0.0, 0.32, abs(ray.y - 0.16));\n' +
        /* the roof, bonnet and boot catch the sky face-on too */
        'float shine = 0.1 * smoothstep(0.0, 0.3, ray.y);\n' +
        'outgoingLight = mix(outgoingLight * (0.68 + 0.28 * ray.y), env, coat + shine + 0.052 * rim * smoothstep(-0.18, 0.12, vBodyPos.y));\n' +
        '#include <output_fragment>');
  }

  function paintMaterial(color) {
    /* both faces: the inside shows through an open door */
    var paint = standard({ color: color, roughness: 0.3, metalness: 0.15, side: THREE.DoubleSide });
    var fill = paint.userData.paintFill = { value: 0 };
    paint.onBeforeCompile = function (shader) {
      paintShader(shader);
      shader.uniforms.uPaintFill = fill;
    };
    paint.customProgramCacheKey = function () { return 'starterPaint'; };
    return paint;
  }

  function glassShader(shader) {
    shader.fragmentShader = shader.fragmentShader.replace('#include <output_fragment>', reflection + [
      'float glass = 1.0 - step(0.33, vMapUv.x);',
      'vec3 pane = mix(outgoingLight * vec3(0.12, 0.2, 0.26), env, 0.06 + 1.45 * coat);',
      'outgoingLight = mix(outgoingLight, pane, glass);',
      '#include <output_fragment>'
    ].join('\n'));
  }

  /* glass, black trim and chrome side by side, picked by uv.x */
  function glassMaterial() {
    var map = new THREE.DataTexture(new Uint8Array([
      150, 168, 180, 255, 10, 11, 13, 255, 205, 210, 216, 255]), 3, 1);
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;
    var material = standard({ map: map, roughness: 0.15, metalness: 0.4, side: THREE.DoubleSide });
    material.onBeforeCompile = glassShader;
    /* see-through glass always, not only when somebody is inside:
       the cabin fittings show through the pane */
    if (RC.models.vehicleGlass) RC.models.vehicleGlass.apply(material, 'position');
    return material;
  }

  /* Puts the authored body in the place of the packed model's scanned one. */
  function fitBody(model, color) {
    var shape = RC.models.starterBody.build();
    model.traverse(function (o) {
      if (!o.isMesh) return;
      var geometry = o.name === 'body' ? shape.glass : o.name === 'body-paint' ? shape.paint :
        o.name.indexOf('taillight') === 0 ? shape.lamps : null;
      if (!geometry) return;
      o.geometry = geometry;
      o.position.set(0, 0, 0);
      if (o.name === 'body') {
        o.material = glassMaterial();
        o.userData.onBody = true;        /* seals and seams dent with the paint */
      }
      if (o.name === 'body-paint') o.material = paintMaterial(color);
    });
  }

  function packedSedan(options) {
    options = options || {};
    var color = options.color === undefined ? 0x9e2a2b : options.color;
    var model = RC.assets.buildModel('sedan', {});
    fitBody(model, color);
    /* One mesh carries both tail lamps: brake lights always fire
     * together. Named and lit below. */
    var modelLamps = [];
    model.traverse(function (o) {
      if (o.isMesh && o.name.indexOf('taillight') === 0) modelLamps.push(o);
    });
    var group = new THREE.Group();
    group.name = 'player_sedan';
    group.add(model);
    model.updateMatrixWorld(true);

    /* Wheel pivots behind the car.js contract: steering rotates the pivot,
     * rolling spins the inner group around X. */
    var wheels = [];
    [['wheel-front-left', true, 'front', 'left'],
     ['wheel-front-right', true, 'front', 'right'],
     ['wheel-back-left', false, 'rear', 'left'],
     ['wheel-back-right', false, 'rear', 'right']].forEach(function (d) {
      var holder = model.getObjectByName(d[0]);
      if (!holder) return;
      var pivot = new THREE.Group();
      pivot.name = d[0];
      /* The prepped wheels are re-origined to their centers at the correct
       * track width, so the pivot sits exactly on the holder position. */
      pivot.position.copy(holder.position);
      var spin = new THREE.Group();
      spin.name = d[0] + '-spin';
      /* the scanned wheel gives its size, and authored parts take its place */
      var scanned = new THREE.Box3().setFromObject(holder).getSize(new THREE.Vector3());
      var parts = RC.models.starterDetail.wheel(scanned.y / 2, d[3] === 'left' ? -1 : 1);
      parts.spin.forEach(function (part) { spin.add(part); });
      pivot.add(spin, parts.caliper);
      model.add(pivot);
      model.remove(holder);
      model.updateMatrixWorld(true);
      var bounds = new THREE.Box3().setFromObject(spin);
      var size = bounds.getSize(new THREE.Vector3());
      pivot.userData.steerable = d[1];
      pivot.userData.spin = spin;
      pivot.userData.radius = size.y / 2;
      pivot.userData.axle = d[2];
      pivot.userData.side = d[3];
      wheels.push(pivot);
    });

    packedFinish(group);
    var size = group.userData.size;
    var frontZ = -size.z / 2;
    /* the body's heights, from where packedFinish put it on the road */
    var body = RC.models.starterBody, lift = model.position.y;
    var lampY = body.front.lamp.y + lift, plateY = body.front.plate.y + lift;

    /* Lamps and plates sit ON the body surface, found by probing the
     * model with rays along Z: the bounding-box extremes float in front
     * of a curved fascia and fixed offsets clip through it (ragged
     * shards). The geometry is identical for every instance, so the
     * probe results are cached per size signature. */
    var probe = probeCache[size.x.toFixed(2) + 'x' + size.z.toFixed(2) +
      'x' + size.height.toFixed(2)];
    if (!probe) {
      probe = probeCache[size.x.toFixed(2) + 'x' + size.z.toFixed(2) +
        'x' + size.height.toFixed(2)] = measureProbe(model, size, lampY, plateY);
    }

    /* Headlights: emissive lamps plus two spotlights, parameters pinned by
     * RC.data.atmosphere.headlights; targets reach 18 m ahead. The cone
     * is narrow and aimed down the road so the beam pools on the asphalt
     * instead of washing the signal heads hanging over it. */
    var hp = (RC.data && RC.data.atmosphere && RC.data.atmosphere.headlights) || {};
    var nose = buildNose(group, model, probe, size, hp);
    var lampMaterial = nose.lensMaterial;
    var headlights = nose.lamps;
    var spots = [-1, 1].map(function (side) {
      var p = side < 0 ? probe.lampL : probe.lampR;
      var spot = new THREE.SpotLight(
        hp.color === undefined ? 0xfff2d0 : hp.color,
        hp.intensity === undefined ? 20 : hp.intensity,
        hp.distance === undefined ? 45 : hp.distance,
        hp.angle === undefined ? 0.15 : hp.angle,
        0.5, 0.8
      );
      spot.name = side < 0 ? 'headlight-spot_L' : 'headlight-spot_R';
      spot.position.set(p.x + p.nx * 0.06, p.y, p.z + p.nz * 0.06);
      spot.target.position.set(p.x * 0.5, 0, frontZ - 18);
      group.add(spot);
      group.add(spot.target);
      return spot;
    });

    var pool = options.headlightPool && RC.core && RC.core.weak ?
      headlightPoolMesh(frontZ) : null;
    if (pool) {
      group.add(pool);
      group.userData.headlightPool = pool;
    }

    var lampBase = lampMaterial.emissiveIntensity;
    var spotIntensities = spots.map(function (spot) { return spot.intensity; });
    group.userData.updateLights = function () {
      var on = headlightsAreOn();
      var weak = !!(RC.core && RC.core.weak);
      lampMaterial.emissiveIntensity = on ? lampBase : 0.05;
      spots.forEach(function (spot, i) {
        /* Non-weak machines keep both spots in the shader, dark by day.
           Weak machines use the pool instead: live spots rebuild every
           shader at nightfall and cost more per fragment than one mesh. */
        spot.visible = !weak;
        spot.intensity = on && !weak ? spotIntensities[i] : 0;
      });
      if (pool) {
        pool.userData.night = on;
        pool.visible = on;
      }
    };
    group.userData.updateLights();

    var tailMaterial = standard({
      color: 0x4a060c, emissive: 0x7a0a12, emissiveIntensity: 1.0, roughness: 0.15, metalness: 0.3
    });
    tailMaterial.side = THREE.DoubleSide;
    var taillights = modelLamps.map(function (lamp) {
      /* The packed lamp is one merged mesh for both sides; the primitive
       * fallback below still builds two. */
      lamp.name = lamp.name === 'taillight-left' ? 'taillight_L'
        : lamp.name === 'taillight-right' ? 'taillight_R' : 'taillight_LR';
      lamp.material = tailMaterial;
      return lamp;
    });

    /* Soft contact shadow blob under the body, same recipe as the packed
     * traffic vehicles (vehicles.js packedFinish). The road surface sits
     * at y = 0.02 and carries a draw-time polygonOffset (-2/-4, roads.js),
     * so a plane at the same height with no offset of its own loses the
     * depth tie and never shows - which is why the car read as floating
     * in weak mode, where no sun shadow grounds it. Sit above the road
     * and push closer in depth so the patch wins. */
    var shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(size.x * 1.5, size.z * 1.45),
      new THREE.MeshBasicMaterial({
        map: contactShadowTexture(wheels, size.x * 1.5, size.z * 1.45), transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8
      })
    );
    shadow.name = 'contact-shadow';
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    shadow.renderOrder = 1;
    shadow.userData.lodPersistent = true;   /* the far copy has none */
    group.add(shadow);

    var plates = new THREE.Group();
    plates.name = 'license_plates';
    var plateMaterialForCar = plateMaterial(options.plate || 'RC 01', 0.44 / 0.13);
    /* flush on its recessed mount, offset in depth so it never flickers */
    plateMaterialForCar.polygonOffset = true;
    plateMaterialForCar.polygonOffsetFactor = -4;
    plateMaterialForCar.polygonOffsetUnits = -4;
    var frontPlate = new THREE.Mesh(conformPlane('plate', 0.44, 0.13, 4, 2,
      0, probe.plateY, probe.plateFrontZ, 0, -1, 0.004, model,
      size.x.toFixed(2) + 'x' + size.z.toFixed(2) + 'x' + size.height.toFixed(2)),
      plateMaterialForCar);
    frontPlate.name = 'license_plate_front';
    frontPlate.userData.onBody = true;
    plates.add(frontPlate);
    if (RC.models.exhaustTips) RC.models.exhaustTips.fit(group);
    var rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.17),
      plateMaterial(options.plate || 'RC 01', 0.54 / 0.17));
    rearPlate.name = 'license_plate_rear';
    rearPlate.position.set(0, body.plates.rear.y + lift,
      body.plates.rear.z + 0.006 + model.position.z);
    plates.add(rearPlate);
    group.add(plates);

    group.userData.wheels = wheels;
    group.userData.headlights = headlights;
    group.userData.headlightSpots = spots;
    group.userData.taillights = taillights;
    group.userData.licensePlate = plates;
    fitSignals(group, model, body.plates.rear);
    return group;
  }

  /* The lamps at the tail other than the red ones, and the plate's own.
     userData.signals(reversing) lights them. The indicators stay dark: the
     driver has no way to say where he will turn. */
  function fitSignals(group, model, plate) {
    var shape = RC.models.starterBody.build();
    function lens(name, geometry, color, emissive) {
      var mesh = new THREE.Mesh(geometry, standard({ color: color, emissive: emissive,
        emissiveIntensity: 0, roughness: 0.15, metalness: 0.2, side: THREE.DoubleSide }));
      mesh.name = name;
      mesh.userData.onBody = true;
      model.add(mesh);
      return mesh;
    }
    var reverse = lens('lamp-reverse', shape.reverse, 0xd9dde2, 0xffffff);
    lens('lamp-indicator_left', shape.indicatorLeft, 0xc96a10, 0xff8c1a);
    lens('lamp-indicator_right', shape.indicatorRight, 0xc96a10, 0xff8c1a);
    var reflectors = lens('reflectors', shape.reflectors, 0x8c0d12, 0xff2018);
    reflectors.material.emissiveIntensity = 0.12;
    var light = standard({ color: 0xcfd4da, emissive: 0xfff3dc, emissiveIntensity: 0 });
    [-0.13, 0.13].forEach(function (x) {
      var mesh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.014, 0.016), light);
      mesh.name = 'plate-light';
      mesh.position.set(x, plate.y + 0.096, plate.z + 0.018);
      /* on the body, not among the plates: those are all lettered */
      mesh.userData.onBody = true;
      model.add(mesh);
    });
    group.userData.signals = function (reversing) {
      reverse.material.emissiveIntensity = reversing ? 0.9 : 0;
      light.emissiveIntensity = headlightsAreOn() ? 1 : 0;
    };
  }

  function sedan(options) {
    return packedAvailable() ? packedSedan(options) : primitiveSedan(options);
  }

  window.RC.models.sedan = sedan;
  /* Shared with vehicles.js: the same refinement for traffic and parked
   * sedans, applied at build time so parked-car merging carries it. */
  sedan.refineSharedLamps = refineSharedLamps;
  /* the painted windscreen post of each side, foot and head at +x */
  sedan.windscreenPost = RC.models.starterBody.post;
  /* where the side windows sit, for rolling one down (vehicle-glass.js):
     the belt line under them, the B-pillar behind the front pane, and the
     windscreen post's foot and lean ahead of it */
  sedan.glassLine = RC.models.starterBody.glassLine;
  sedan.fairFlanks = fairFlanks;
  /* the shaped nose: lenses, housings, grille, intake and plate mount */
  sedan.buildNose = buildNose;
  sedan.conformPlane = conformPlane;
}());
