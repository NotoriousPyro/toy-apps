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

  function measureProbe(model, size, lampY) {
    model.updateMatrixWorld(true);
    var frontZ = -size.z / 2, rearZ = size.z / 2;
    function lamp(side) {
      var fractions = [0.22, 0.17, 0.12];
      for (var i = 0; i < fractions.length; i++) {
        var x = side * size.x * fractions[i];
        var hit = surfaceProbe(model, x, lampY, frontZ - 0.6, 1);
        /* reject hits far behind the nose (ray passed over the fascia) */
        if (hit && hit.z < frontZ + size.z * 0.25) {
          return { x: x, y: lampY, z: hit.z, nx: hit.nx, nz: hit.nz };
        }
      }
      return { x: side * size.x * 0.22, y: lampY, z: -size.z * 0.47, nx: 0, nz: -1 };
    }
    function plates() {
      /* raised from 0.20 to 0.34 of the height: at 0.20 the plate hung
         under the bumper line; step down only when a ray misses */
      var fractions = [0.34, 0.30, 0.26, 0.22];
      for (var i = 0; i < fractions.length; i++) {
        var y = size.height * fractions[i];
        var rear = surfaceProbe(model, 0, y, rearZ + 0.6, -1);
        var front = surfaceProbe(model, 0, y, frontZ - 0.6, 1);
        if (rear && front) return { y: y, rearZ: rear.z, frontZ: front.z };
      }
      return { y: size.height * 0.34, rearZ: rearZ, frontZ: frontZ };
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

  var lampFixCache = {};   /* colormap uuid -> { tex, seamTex } */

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
    shader.fragmentShader = 'varying vec3 vLampPos;\n' +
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
          '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= lampLens;');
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

  /* Paint-only copy of the colormap with the window-seam bleed removed.
   * The scan's paint UVs at the glass boundaries (the rear window base
   * above the trunk, the windscreen base) run along the ragged paint/glass
   * atlas boundary, so the paint samples the seal's near-black chromatic
   * texels and a black bar reads on the trunk from behind on foot. Paint
   * texels are neutralized gray at prep time, so a chromatic texel inside
   * the paint footprint is glass bleed: those, and only those, are
   * diffusion-inpainted from neutral neighbours - the same diffusion
   * inpaintedColormap uses for the lamp footprint. Built from the inpainted
   * colormap and assigned to the paint material only, so the window and
   * its seal keep the inpainted colormap untouched. Cached per colormap
   * next to the lamp copy. */
  function paintSeamColormap(origTex, paintMesh) {
    var img = origTex.image;
    var TS = img.width;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = TS;
    var ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, TS, TS);
    var imageData = ctx.getImageData(0, 0, TS, TS);
    var d = imageData.data;
    function chroma(i) {
      var r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
      return Math.max(r, g, b) - Math.min(r, g, b);
    }
    function lum(i) {
      return 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    }
    function bleed(i) { return chroma(i) > 5 && lum(i) < 110; }
    var foot = new Uint8Array(TS * TS);
    var geo = paintMesh.geometry, uv = geo.attributes.uv, idx = geo.index;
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
    var dil = dilateMask(foot, TS, 2);
    var bad = new Uint8Array(TS * TS);
    for (var i = 0; i < TS * TS; i++) {
      if (dil[i] && bleed(i)) bad[i] = 1;
    }
    /* pre-fill from neutral neighbours, then diffuse inward; chromatic
       texels never feed the fill, so glass cannot bleed back in */
    for (var y = 1; y < TS - 1; y++) {
      for (var x = 1; x < TS - 1; x++) {
        var i2 = y * TS + x;
        if (!bad[i2]) continue;
        var sum = [0, 0, 0], cnt = 0;
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (nb) {
          var j = (y + nb[1]) * TS + (x + nb[0]);
          if (chroma(j) > 5) return;
          sum[0] += d[j * 4]; sum[1] += d[j * 4 + 1]; sum[2] += d[j * 4 + 2];
          cnt++;
        });
        if (cnt) {
          d[i2 * 4] = sum[0] / cnt;
          d[i2 * 4 + 1] = sum[1] / cnt;
          d[i2 * 4 + 2] = sum[2] / cnt;
        }
      }
    }
    for (var it = 0; it < 80; it++) {
      var next = new Float32Array(TS * TS * 3);
      for (var y2 = 1; y2 < TS - 1; y2++) {
        for (var x2 = 1; x2 < TS - 1; x2++) {
          var i3 = y2 * TS + x2;
          if (!bad[i3]) continue;
          next[i3 * 3] = d[i3 * 4];
          next[i3 * 3 + 1] = d[i3 * 4 + 1];
          next[i3 * 3 + 2] = d[i3 * 4 + 2];
          var acc = [0, 0, 0], cnt2 = 0;
          [i3 - TS, i3 + TS, i3 - 1, i3 + 1].forEach(function (j2) {
            if (chroma(j2) > 5) return;
            acc[0] += d[j2 * 4]; acc[1] += d[j2 * 4 + 1]; acc[2] += d[j2 * 4 + 2];
            cnt2++;
          });
          if (cnt2) {
            next[i3 * 3] = acc[0] / cnt2;
            next[i3 * 3 + 1] = acc[1] / cnt2;
            next[i3 * 3 + 2] = acc[2] / cnt2;
          }
        }
      }
      for (var y3 = 1; y3 < TS - 1; y3++) {
        for (var x3 = 1; x3 < TS - 1; x3++) {
          var i4 = y3 * TS + x3;
          if (!bad[i4]) continue;
          for (var ch2 = 0; ch2 < 3; ch2++) d[i4 * 4 + ch2] = next[i4 * 3 + ch2];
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
    parts.paint.material.emissive.setRGB(1, 0.021, 0.021);
    parts.paint.material.onBeforeCompile = shaderFn;   /* the same shape on the body around it */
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

  function playerPaint(shader) {
    lampShader(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <output_fragment>', reflection +
        'float rim = 1.0 - smoothstep(0.0, 0.32, abs(ray.y - 0.16));\n' +
        /* The roof, hood and boot catch the sky face-on too, as the other
           cars' paint does; the flanks and the glass are left as they were. */
        'float shine = 0.1 * smoothstep(0.0, 0.3, ray.y);\n' +
        'outgoingLight = mix(outgoingLight * (0.60 + 0.34 * ray.y), env, coat + shine + 0.052 * rim * smoothstep(-0.18, 0.12, vLampPos.y));\n' +
        '#include <output_fragment>')
      /* Filmic tone mapping washes bright reds toward white. Set the lens
         colour after it, retaining the existing idle/brake emissive signal. */
      .replace('#include <tonemapping_fragment>', [
        '#include <tonemapping_fragment>',
        'float brake = smoothstep(1.0, 3.0, emissive.r);',
        'float inset = 1.0 - smoothstep(-0.045, 0.0, lampD);',
        'float bar = 1.0 - smoothstep(0.012, 0.04, abs(vLampPos.y - 0.065));',
        'vec3 lens = mix(vec3(0.22, 0.002, 0.005), vec3(1.0, 0.005, 0.002), brake);',
        'lens *= 0.45 + 0.55 * inset;',
        'lens += vec3(0.24, 0.044, 0.018) * bar * inset * (0.18 + brake);',
        'gl_FragColor.rgb = mix(gl_FragColor.rgb, lens, lampLens);'
      ].join('\n'));
  }

  function playerGlass(shader) {
    shader.vertexShader = 'varying vec3 vBodyPos;\n' +
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvBodyPos = position;');
    shader.fragmentShader = 'varying vec3 vBodyPos;\n' +
      shader.fragmentShader.replace('#include <output_fragment>', reflection + [
        'float glass = smoothstep(0.15, 0.24, vBodyPos.y);',
        'vec3 tint = outgoingLight * vec3(0.12, 0.2, 0.26);',
        'float rear = smoothstep(0.45, 0.75, vBodyPos.z);',
        'float curve = vBodyPos.y + 0.18 * vBodyPos.x * vBodyPos.x;',
        'float band = smoothstep(0.26, 0.59, curve);',
        'float seal = 1.0 - smoothstep(0.54, 0.69, abs(vBodyPos.x));',
        'vec3 pane = mix(tint, env, 0.06 + 1.45 * coat);',
        'pane *= mix(vec3(1.0), vec3(1.25, 1.06, 0.87) * (0.22 + band) * (0.4 + 0.6 * seal), rear);',
        'float wire = abs(fract(curve * 22.0) - 0.5);',
        /* Fade heater wires before they alias in chase view. */
        'float detail = 1.0 - smoothstep(0.01, 0.034, fwidth(curve));',
        'pane *= 1.0 - 0.32 * rear * seal * detail * (1.0 - smoothstep(0.03, 0.13, wire));',
        'float pillar = 1.0 - smoothstep(0.042, 0.055, abs(vBodyPos.z - 0.13));',
        'float rearPost = abs(vBodyPos.z + 0.97 * vBodyPos.y - 1.23);',
        'pillar = max(pillar, (1.0 - smoothstep(0.06, 0.085, rearPost)) * (1.0 - seal));',
        'pane *= 1.0 - 0.88 * pillar;',
        'outgoingLight = mix(outgoingLight, pane, glass);',
        '#include <output_fragment>'
      ].join('\n'));
  }

  /* Waits for the async jpeg colormap, then gives the lamp meshes their
   * clean shape and swaps the whole car onto the inpainted colormap so the
   * footprint blend matches the surrounding paint. Keeps the stock lamps
   * when the colormap never arrives. */
  function refineRearLamps(group) {
    var parts = lampParts(group);
    if (!parts) return;
    pollColormap(parts, function (origTex) {
      if (origTex.userData.lampFixCopy) return;   /* already refined */
      shareLampPaint(parts, playerPaint);
      swapToInpainted(group, parts, origTex);
      /* Player car only: the paint material takes the seam-cleaned copy.
         The lamps share that material (one skin), and the copy differs
         from the inpainted colormap only at glass-seal bleed texels
         inside the paint footprint, so the lens and brake lights are
         unchanged. */
      var entry = lampFixCache[origTex.uuid];
      if (!entry) return;
      if (!entry.seamTex) {
        entry.seamTex = paintSeamColormap(entry.tex, parts.paint);
        entry.seamTex.userData.lampFixCopy = true;
      }
      parts.paint.material.map = entry.seamTex;
      parts.paint.material.needsUpdate = true;
    });
  }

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

  /* The same rear-lamp refinement as the player car, for the traffic and
   * parked sedans built in vehicles.js. It runs at build time, not when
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

  /* Trace the packed shell once. The seams sit on the fixed panel edges
   * just outside the detachable lid. Keep the surround out of the plate
   * group so garage lettering only replaces the two plate faces. */
  var rearTrimGeometry;
  function rearTrim(model) {
    if (rearTrimGeometry) return rearTrimGeometry;
    var positions = [];
    function append(geometry) {
      var source = geometry.index ? geometry.toNonIndexed() : geometry;
      var xyz = source.attributes.position.array;
      for (var i = 0; i < xyz.length; i++) positions.push(xyz[i]);
    }
    function seam(points) {
      var curve = new THREE.CatmullRomCurve3(points);
      append(new THREE.TubeGeometry(curve, points.length * 2, 0.007, 6, false));
    }
    function rear(x, y) {
      var hit = surfaceProbe(model, x, y, 3, -1);
      return new THREE.Vector3(x, y, hit.z + 0.003);
    }
    var bumper = [], lid = [];
    for (var i = -12; i <= 12; i++) {
      bumper.push(rear(i * 0.06, 0.705));
      lid.push(rear(i * 0.037, 0.785));
    }
    [-1, 1].forEach(function (side) {
      var x = side * 0.48;
      var edge = [rear(x, 0.81), rear(x, 0.94)];
      x = side * 0.505;
      edge.push(rear(x, 1.02));
      for (var j = 0; j <= 9; j++) {
        var ray = new THREE.Raycaster(new THREE.Vector3(x, 2, 2.095 - j * 0.05),
          new THREE.Vector3(0, -1, 0));
        var point = ray.intersectObject(model, true)[0].point;
        point.y += 0.003;
        edge.push(point);
      }
      lid = side < 0 ? edge.reverse().concat(lid) : lid.concat(edge);
    });
    seam(lid);
    seam(bumper);

    /* A bevelled lip stands proud of the lettering on the curved bumper. */
    var rim = new THREE.Shape();
    rim.moveTo(-0.31, -0.105);
    rim.lineTo(0.31, -0.105);
    rim.lineTo(0.34, 0.105);
    rim.lineTo(-0.34, 0.105);
    var well = new THREE.Path();
    well.moveTo(-0.27, -0.085);
    well.lineTo(-0.27, 0.085);
    well.lineTo(0.27, 0.085);
    well.lineTo(0.27, -0.085);
    rim.holes.push(well);
    var frame = new THREE.ExtrudeGeometry(rim, {
      depth: 0.061, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1
    });
    append(frame.translate(0, 0.545, 2.195));
    rearTrimGeometry = new THREE.BufferGeometry();
    rearTrimGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    rearTrimGeometry.computeVertexNormals();
    return rearTrimGeometry;
  }

  /* Under the plate, a few corners of the rear bumper take their colour from
   * a dark spot of the picture and look like a hole. Give them the plain
   * paint of those around them. */
  function mendBumper(paint) {
    var p = paint.geometry.attributes.position, uv = paint.geometry.attributes.uv;
    for (var i = 0; i < p.count; i++) {
      if (p.getZ(i) > 2.19 && Math.abs(p.getX(i)) < 0.12 && p.getY(i) < -0.3 &&
          uv.getX(i) < 0.05) {
        uv.setXY(i, 0.8258, 0.3867);
        uv.needsUpdate = true;
      }
    }
  }

  /* The scan's glass and trim meet the paint along its triangles: teeth at the
   * foot of the side windows and ragged windscreen posts. Cut the window
   * mesh along a straight belt line, give what is below it to the paint, and
   * stand a straight painted post beside the windscreen. In the skin's
   * coordinates: */
  var BELT = 0.237;                /* foot of the windows */
  var POST = [                     /* a windscreen post, foot and head */
    [0.65, 0.23, -0.9], [0.48, 0.61, -0.255]
  ];
  var POST_RADIUS = 0.032;
  var windowCuts = null;

  function cutWindows(glass, paint) {
    function read(geo) {
      var a = geo.attributes, index = geo.index, list = [];
      for (var i = 0, n = index ? index.count : a.position.count; i < n; i++) {
        var v = index ? index.getX(i) : i;
        list.push([a.position.getX(v), a.position.getY(v), a.position.getZ(v),
          a.normal.getX(v), a.normal.getY(v), a.normal.getZ(v), a.uv.getX(v), a.uv.getY(v)]);
      }
      return list;
    }
    /* the part of a polygon where d >= 0; the rest goes to `others` */
    function cut(poly, d, others) {
      var inside = [], rest = [];
      poly.forEach(function (b, i) {
        var a = poly[(i + poly.length - 1) % poly.length], da = d(a), db = d(b);
        if (da * db < 0) {
          var t = da / (da - db);
          var m = a.map(function (v, k) { return v + t * (b[k] - v); });
          inside.push(m);
          rest.push(m);
        }
        if (db >= 0) inside.push(b);
        if (db <= 0) rest.push(b);
      });
      if (rest.length >= 3 && rest.some(function (p) { return d(p) < 0; })) others.push(rest);
      return inside.some(function (p) { return d(p) > 0; }) ? inside : [];
    }
    var kept = read(glass), polys = [], painted = [];
    for (var t = 0; t < kept.length; t += 3) polys.push(kept.slice(t, t + 3));
    [-1, 1].forEach(function (side) {
      function flank(p) { return side * p[0] - 0.52; }
      var left = [];
      polys.forEach(function (poly) {
        var part = cut(poly, flank, left);
        if (part.length) part = cut(part, function (p) { return BELT - p[1]; }, left);
        if (part.length) painted.push(part);
      });
      polys = left;
    });
    /* a straight post each side of the windscreen */
    var posts = [];
    [-1, 1].forEach(function (side) {
      var foot = new THREE.Vector3(side * POST[0][0], POST[0][1], POST[0][2]);
      var along = new THREE.Vector3(side * POST[1][0], POST[1][1], POST[1][2]).sub(foot);
      var bar = new THREE.CylinderGeometry(POST_RADIUS, POST_RADIUS, along.length(), 10)
        .toNonIndexed();
      bar.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0), along.clone().normalize()));
      bar.translate(foot.x + along.x / 2, foot.y + along.y / 2, foot.z + along.z / 2);
      posts = posts.concat(read(bar));
      bar.dispose();
    });
    function fan(list) {
      var out = [];
      list.forEach(function (poly) {
        for (var i = 2; i < poly.length; i++) out.push(poly[0], poly[i - 1], poly[i]);
      });
      return out;
    }
    function build(list) {
      var geo = new THREE.BufferGeometry();
      [['position', 0, 3], ['normal', 3, 3], ['uv', 6, 2]].forEach(function (a) {
        var array = [];
        list.forEach(function (v) { for (var i = 0; i < a[2]; i++) array.push(v[a[1] + i]); });
        geo.setAttribute(a[0], new THREE.Float32BufferAttribute(array, a[2]));
      });
      return geo;
    }
    /* what moves to the paint takes the colour of a plain bit of door */
    var skin = read(paint), plain = skin[0], near = Infinity;
    skin.forEach(function (v) {
      var far = Math.pow(Math.abs(v[0]) - 0.78, 2) + v[1] * v[1] + v[2] * v[2];
      if (far < near) { near = far; plain = v; }
    });
    var moved = fan(painted).concat(posts).map(function (v) { return v.slice(0, 6).concat(plain[6], plain[7]); });
    return { glass: build(fan(polys)), paint: build(skin.concat(moved)) };
  }

  /* The windscreen's foot is as ragged where it meets the bonnet. As on the
   * road, a black plastic cowl lies over the join. Across the car: x, then
   * [y, z] of its front edge, its ridge and its back edge, on the skin. */
  var COWL = [
    [0, [0.228, -1.09], [0.258, -1.02], [0.285, -0.94]],
    [0.2, [0.228, -1.09], [0.255, -1.02], [0.280, -0.94]],
    [0.4, [0.218, -1.10], [0.236, -1.03], [0.270, -0.94]],
    [0.55, [0.200, -1.07], [0.232, -0.98], [0.262, -0.88]],
    [0.67, [0.205, -0.96], [0.237, -0.89], [0.250, -0.84]]
  ];
  var cowlGeometry = null;

  function cowl(paint) {
    if (!cowlGeometry) {
      var across = COWL.slice(1).reverse().map(function (c) {
        return [-c[0], c[1], c[2], c[3]];
      }).concat(COWL);
      var at = [];
      var point = function (i, j) { at.push(across[i][0], across[i][j][0], across[i][j][1]); };
      for (var i = 0; i + 1 < across.length; i++) {
        for (var j = 1; j < 3; j++) {
          point(i, j); point(i, j + 1); point(i + 1, j + 1);
          point(i, j); point(i + 1, j + 1); point(i + 1, j);
        }
      }
      cowlGeometry = new THREE.BufferGeometry();
      cowlGeometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
      cowlGeometry.computeVertexNormals();
    }
    var mesh = new THREE.Mesh(cowlGeometry, standard({ color: 0x08090a, roughness: 0.85 }));
    mesh.name = 'cowl';
    mesh.position.copy(paint.position);
    mesh.castShadow = mesh.receiveShadow = true;
    paint.parent.add(mesh);
  }

  function cleanWindows(model) {
    var glass, paint;
    model.traverse(function (o) {
      if (o.isMesh && o.name === 'body') glass = o;
      if (o.isMesh && o.name === 'body-paint') paint = o;
    });
    if (!glass || !paint) return;
    windowCuts = windowCuts || cutWindows(glass.geometry, paint.geometry);
    /* a copy each: the lamp and normal passes write into it */
    glass.geometry = windowCuts.glass.clone();
    paint.geometry = windowCuts.paint.clone();
    cowl(paint);
  }

  function packedSedan(options) {
    options = options || {};
    var color = options.color === undefined ? 0x9e2a2b : options.color;
    var model = RC.assets.buildModel('sedan', {});
    cleanWindows(model);
    /* Per-instance paint: the prep-split body-paint mesh carries the body
     * panels (colormap texels neutralized to gray at prep time), so the
     * requested color multiplies them with the photo shading preserved.
     * Materials are created per buildModel call, so the tint never leaks
     * into other instances; a jpeg colormap still loading keeps the color
     * (the runtime builder only resets its own 0xcccccc sentinel). */
    model.traverse(function (o) {
      if (o.isMesh && o.name === 'body-paint') {
        o.material.color.set(color);
        o.material.roughness = 0.3;    /* a tight sun highlight, not chalk */
        mendBumper(o);
      }
      if (o.isMesh && o.name === 'body') {
        o.material.onBeforeCompile = playerGlass;
        /* see-through glass always, not only when somebody is inside:
           the cabin fittings show through the pane */
        if (RC.models.vehicleGlass) RC.models.vehicleGlass.apply(o.material, 'position');
      }
    });
    /* The packed body carries taillight faces of its own (split out at
     * prep time so traffic brake lights work). They are part of the body
     * shell, so they stay in place as the player car's taillights: taking
     * them out leaves a hole. One merged mesh carries both sides (brake
     * lights always fire together; one mesh keeps the body-paint split
     * draw-neutral). Named and lit below. */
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
      while (holder.children.length) spin.add(holder.children[0]);
      pivot.add(spin);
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
    var lampY = size.height * 0.42;

    /* Lamps and plates sit ON the body surface, found by probing the
     * model with rays along Z: the bounding-box extremes float in front
     * of a curved fascia and fixed offsets clip through it (ragged
     * shards). The geometry is identical for every instance, so the
     * probe results are cached per size signature. */
    var probe = probeCache[size.x.toFixed(2) + 'x' + size.z.toFixed(2) +
      'x' + size.height.toFixed(2)];
    if (!probe) {
      probe = probeCache[size.x.toFixed(2) + 'x' + size.z.toFixed(2) +
        'x' + size.height.toFixed(2)] = measureProbe(model, size, lampY);
    }

    /* Headlights: emissive lamps plus two spotlights, parameters pinned by
     * RC.data.atmosphere.headlights; targets reach 18 m ahead. The cone
     * is narrow and aimed down the road so the beam pools on the asphalt
     * instead of washing the signal heads hanging over it. */
    var hp = (RC.data && RC.data.atmosphere && RC.data.atmosphere.headlights) || {};
    var lampMaterial = standard({
      color: 0xfff4d6,
      emissive: hp.emissiveColor === undefined ? 0xfff6dd : hp.emissiveColor,
      emissiveIntensity: 1.2,
      roughness: 0.2
    });
    var headlights = [-1, 1].map(function (side) {
      var p = side < 0 ? probe.lampL : probe.lampR;
      var lamp = box(group, 0.30, 0.13, 0.05, lampMaterial,
        p.x + p.nx * 0.02, p.y, p.z + p.nz * 0.02,
        side < 0 ? 'headlight_L' : 'headlight_R');
      lamp.rotation.y = Math.atan2(p.nx, p.nz);
      return lamp;
    });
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
      color: 0x8f0f18, emissive: 0xff1828, emissiveIntensity: 1.0, roughness: 0.25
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
    group.add(shadow);

    var plates = new THREE.Group();
    plates.name = 'license_plates';
    var plateMaterialForCar = plateMaterial(options.plate || 'RC 01', 0.44 / 0.28);
    var frontPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.28), plateMaterialForCar);
    frontPlate.name = 'license_plate_front';
    frontPlate.position.set(0, probe.plateY, probe.plateFrontZ - 0.01);
    frontPlate.rotation.y = Math.PI;
    plates.add(frontPlate);
    var trim = new THREE.Mesh(rearTrim(model), standard({ color: 0x30282a, roughness: 0.55 }));
    trim.name = 'rear-panel-trim';
    group.add(trim);
    if (RC.models.exhaustTips) RC.models.exhaustTips.fit(group);
    var rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.17),
      plateMaterial(options.plate || 'RC 01', 0.54 / 0.17));
    rearPlate.name = 'license_plate_rear';
    rearPlate.position.set(0, 0.545, 2.244);
    plates.add(rearPlate);
    group.add(plates);

    group.userData.wheels = wheels;
    group.userData.headlights = headlights;
    group.userData.headlightSpots = spots;
    group.userData.taillights = taillights;
    group.userData.licensePlate = plates;
    smoothPaintNormals(model);
    refineRearLamps(group);
    return group;
  }

  function sedan(options) {
    return packedAvailable() ? packedSedan(options) : primitiveSedan(options);
  }

  window.RC.models.sedan = sedan;
  /* Shared with vehicles.js: the same refinement for traffic and parked
   * sedans, applied at build time so parked-car merging carries it. */
  sedan.refineSharedLamps = refineSharedLamps;
  /* the painted windscreen post of each side, foot and head at +x */
  sedan.windscreenPost = { ends: POST, radius: POST_RADIUS };
  sedan.fairFlanks = fairFlanks;
}());
