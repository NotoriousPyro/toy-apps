/* Mast signal in metres, base centred on the pole, arm along +X.
 * trafficLight() faces +Z. Pass '-z' for the street placement convention.
 * Shared geometry and lens maps are immutable. Each signal owns its
 * materials so red/yellow/green can be switched by emissiveIntensity. */
(function () {
  'use strict';
  window.RC = window.RC || {};
  RC.models = RC.models || {};
  var body, reversed, lens, glass;

  /* Bake the fittings into one vertex-coloured mesh for instancing. */
  /* Scale the assembly about its hanger, keeping the pole and mounting
     height fixed. The lit disc needs to span several pixels on approach. */
  var headScale = 1.2;
  function headY(y) { return 5.475 + (y - 5.475) * headScale; }

  function housing() {
    var positions = [], normals = [], colors = [];
    var steel = 0x87949e, iron = 0x46515a, shell = 0x242a31, black = 0x101319;
    function add(geo, color, x, y, z) {
      var c = new THREE.Color(color);
      var p = geo.attributes.position, n = geo.attributes.normal;
      var count = geo.index ? geo.index.count : p.count;
      for (var i = 0; i < count; i++) {
        var j = geo.index ? geo.index.getX(i) : i;
        positions.push(p.getX(j) + x, p.getY(j) + y, p.getZ(j) + z);
        normals.push(n.getX(j), n.getY(j), n.getZ(j));
        colors.push(c.r, c.g, c.b);
      }
      geo.dispose();
    }
    function post(top, bottom, height, y, color) {
      add(new THREE.CylinderGeometry(top, bottom, height, 12), color, 0, y, 0);
    }
    post(0.25, 0.28, 0.12, 0.06, iron);
    post(0.145, 0.19, 0.62, 0.43, steel);
    post(0.15, 0.15, 0.065, 0.74, iron);
    post(0.085, 0.122, 5.21, 3.345, steel);
    post(0.101, 0.101, 0.058, 5.95, iron);
    post(0.123, 0.123, 0.29, 5.74, iron);
    add(new THREE.CylinderGeometry(0.064, 0.101, 3.7, 12).rotateZ(-Math.PI / 2),
      steel, 1.85, 5.74, 0);
    add(new THREE.CylinderGeometry(0.035, 0.035, 1.23, 8).rotateZ(-1.02),
      steel, 0.54, 5.38, 0);
    post(0.11, 0.11, 0.13, 5.055, iron);

    function panel(w, h, depth, radius, y, z, color) {
      var s = new THREE.Shape(), a = w / 2, b = h / 2, r = radius;
      s.moveTo(-a + r, -b);
      s.lineTo(a - r, -b);
      s.quadraticCurveTo(a, -b, a, -b + r);
      s.lineTo(a, b - r);
      s.quadraticCurveTo(a, b, a - r, b);
      s.lineTo(-a + r, b);
      s.quadraticCurveTo(-a, b, -a, b - r);
      s.lineTo(-a, -b + r);
      s.quadraticCurveTo(-a, -b, -a + r, -b);
      add(new THREE.ExtrudeGeometry(s, { depth: depth, bevelEnabled: false, curveSegments: 3 }),
        color, 3.4, y, z);
    }
    add(new THREE.CylinderGeometry(0.087, 0.087, 0.18, 12), iron, 3.4, 5.74, 0);
    add(new THREE.CylinderGeometry(0.038, 0.038, 0.36, 10), iron, 3.4, 5.51, 0);
    var headStart = positions.length;
    panel(0.68, 1.63, 0.032, 0.105, 4.66, 0.047, new THREE.Color(0xffbf34).multiplyScalar(1.7));
    panel(0.62, 1.57, 0.015, 0.08, 4.66, 0.079, black);
    /* Continuous rear mounting channel and bolted cross straps. */
    add(new THREE.BoxGeometry(0.076, 1.46, 0.05), iron, 3.4, 4.66, -0.16);
    for (var row = -1; row <= 1; row++) {
      var y = 4.66 + row * 0.475;
      add(new THREE.BoxGeometry(0.36, 0.06, 0.042), iron, 3.4, y, -0.165);
      [-1, 1].forEach(function (side) {
        add(new THREE.CylinderGeometry(0.016, 0.016, 0.013, 6).rotateX(Math.PI / 2),
          steel, 3.4 + side * 0.14, y, -0.19);
      });
      panel(0.444, 0.465, 0.246, 0.045, y, -0.145, shell);
      panel(0.423, 0.443, 0.025, 0.044, y, 0.101, iron);
      add(new THREE.CylinderGeometry(0.198, 0.207, 0.038, 28).rotateX(Math.PI / 2),
        black, 3.4, y, 0.145);
      /* Open lower sector keeps the light readable from below. */
      var hood = new THREE.CylinderGeometry(0.196, 0.204, 0.245, 20, 1, true, 1.18, 3.923);
      hood.rotateX(Math.PI / 2);
      var v = hood.attributes.position;
      for (var k = 0; k < v.count; k++) {
        if (v.getZ(k) > 0) v.setZ(k, 0.035 + v.getY(k) * 0.45);
      }
      add(hood, shell, 3.4, y, 0.268);
      [-1, 1].forEach(function (side) {
        add(new THREE.BoxGeometry(0.026, 0.095, 0.045), steel, 3.4 + side * 0.218, y, 0.103);
      });
    }
    for (var i = headStart; i < positions.length; i += 3) {
      positions[i] = 3.4 + (positions[i] - 3.4) * headScale;
      positions[i + 1] = headY(positions[i + 1]);
      positions[i + 2] *= headScale;
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    return geo;
  }

  /* Diffused LED array. The luminous centre and soft perimeter share the
     lens material so the batch's off clone extinguishes both together. */
  function lensMap() {
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    var ctx = canvas.getContext('2d');
    var glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    glow.addColorStop(0, '#f4f4f4');
    glow.addColorStop(0.49, '#cccccc');
    glow.addColorStop(0.62, '#c2c2c2');
    glow.addColorStop(0.71, '#aaaaaacc');
    glow.addColorStop(1, '#00000000');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#ffffff';
    for (var y = -7; y <= 7; y++) {
      for (var x = -7; x <= 7; x++) {
        var dx = x * 6.4 + (y % 2) * 3.2, dy = y * 5.6;
        if (dx * dx + dy * dy > 35 * 35) continue;
        ctx.beginPath();
        ctx.arc(64 + dx, 64 + dy, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    var map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }

  /* The lens, and the same square once more for its haze. The shader below
     spreads the second one out; a shot or a view ray still meets only the
     lens. */
  function lensGeometry() {
    var geo = new THREE.PlaneGeometry(0.59 * headScale, 0.59 * headScale);
    ['position', 'normal', 'uv'].forEach(function (name) {
      var from = geo.attributes[name], twice = Array.from(from.array);
      geo.setAttribute(name,
        new THREE.Float32BufferAttribute(twice.concat(twice), from.itemSize));
    });
    geo.setAttribute('haze', new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 1, 1, 1], 1));
    var index = Array.from(geo.index.array);
    geo.setIndex(index.concat(index.map(function (i) { return i + 4; })));
    return geo;
  }

  var HAZE = 0.95;              /* m, its radius close by */
  var dark = { value: 0 };      /* 0 by day to 1 at night, for every lens */
  function followDay() {
    var phase = RC.daycycle && RC.daycycle.phase;
    if (!phase) return;
    dark.value = (phase.from === 'night' ? 1 - phase.blend : 0) +
      (phase.to === 'night' ? phase.blend : 0);
  }

  /* A lit lens gets a pale centre and a haze in its own colour. Both go
     with the emissive light, so a dark lens has neither. The haze turns to
     the viewer, grows a little with the distance and fades out as the head
     turns away: nothing shows from behind it. */
  function shine(shader) {
    shader.uniforms.dark = dark;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' +
        'attribute float haze;\nvarying float vHaze;\nvarying float vFacing;\nvarying vec2 vDisc;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n' +
        'vHaze = haze; vFacing = 1.0; vDisc = uv * 2.0 - 1.0;\n' +
        'if (haze > 0.5) {\n' +
        '  mat4 place = modelViewMatrix;\n' +
        '  #ifdef USE_INSTANCING\n  place = place * instanceMatrix;\n  #endif\n' +
        '  vec3 middle = place[3].xyz;\n' +
        '  float away = length(middle);\n' +
        '  vec3 toEye = -middle / away;\n' +
        '  vFacing = smoothstep(0.12, 0.55, dot(normalize(place[2].xyz), toEye));\n' +
        '  middle += toEye * min(0.45, away * 0.3);\n' +
        '  mvPosition = vec4(middle + vec3(vDisc * ' + HAZE.toFixed(2) +
        ' * clamp(away / 30.0, 1.0, 3.5), 0.0), 1.0);\n' +
        '  gl_Position = projectionMatrix * mvPosition;\n' +
        '}');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' +
        'uniform float dark;\nvarying float vHaze;\nvarying float vFacing;\nvarying vec2 vDisc;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n' +
        'float level = max(emissive.r, max(emissive.g, emissive.b));\n' +
        'vec3 hue = emissive / max(level, 0.001);\n' +
        'level = min(level / 2.25, 1.0);\n' +
        'float rim = length(vDisc);\n' +
        'if (vHaze > 0.5) {\n' +
        '  float soft = pow(max(0.0, 1.0 - rim), 2.4) * vFacing * level * mix(0.55, 0.95, dark);\n' +
        '  #ifdef USE_FOG\n  soft *= 1.0 - fogFactor * 0.7;\n  #endif\n' +
        '  gl_FragColor = vec4(sqrt(hue) * soft, 0.0);\n' +
        '} else {\n' +
        '  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(sqrt(hue), vec3(1.0), 0.72),\n' +
        '    level * 0.9 * (1.0 - smoothstep(0.08, 0.5, rim)));\n' +
        '}');
  }

  /* three.js leaves the shader hooks out of a copied material. */
  function glowing(mat) {
    mat.onBeforeCompile = shine;
    mat.customProgramCacheKey = function () { return 'signal-lens'; };
    mat.onBeforeRender = followDay;
    mat.clone = function () {
      return glowing(new THREE.MeshStandardMaterial().copy(this));
    };
    return mat;
  }

  function trafficLight(face) {
    if (!body) {
      body = housing();
      lens = lensGeometry();
      glass = lensMap();
    }
    var g = new THREE.Group(), back = face === '-z';
    g.name = 'trafficLight';
    /* Bake the reflection and reverse winding here: instance transforms
       must have positive determinant, and the arm still reaches +X. */
    if (back && !reversed) {
      reversed = body.clone().scale(1, 1, -1);
      var indices = [];
      for (var i = 0; i < reversed.attributes.position.count; i += 3) {
        indices.push(i, i + 2, i + 1);
      }
      reversed.setIndex(indices);
    }
    var mast = new THREE.Mesh(back ? reversed : body, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.58, metalness: 0.24, side: THREE.DoubleSide
    }));
    mast.castShadow = mast.receiveShadow = true;
    g.add(mast);
    var lamps = g.userData.lamps = {};
    var tints = [0xff2516, 0xffb408, 0x10ff8c];
    ['red', 'yellow', 'green'].forEach(function (color, i) {
      var mat = glowing(new THREE.MeshStandardMaterial({
        color: new THREE.Color(tints[i]).multiplyScalar(0.035),
        map: glass, emissiveMap: glass, transparent: true, depthWrite: false,
        premultipliedAlpha: true,     /* the haze only adds light */
        emissive: new THREE.Color(tints[i]).multiplyScalar(2.25),
        emissiveIntensity: i === 0 ? 1 : 0, roughness: 0.36
      }));
      lamps[color] = mat;
      var light = new THREE.Mesh(lens, mat);
      light.name = 'signal-' + color;
      light.position.set(3.4, headY(4.66 + (1 - i) * 0.475), (back ? -0.17 : 0.17) * headScale);
      if (back) light.rotation.y = Math.PI;
      g.add(light);
    });
    g.userData.face = back ? '-z' : '+z';
    g.userData.size = { x: 4.088, z: 0.74944, height: 5.979 };
    return g;
  }

  RC.models.trafficlights = { trafficLight: trafficLight };
}());
