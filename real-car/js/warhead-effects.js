/* Real Car — what the warhead is seen and heard to do, across the city: one
 * flash, a fireball that climbs into a mushroom cloud, a front of dust
 * running out, the roar when the sound gets there, a glow and haze that fade.
 *
 * RC.warheadEffects = { start(at, stages), update(dt), reset(),
 *                       frontAt(t), arrival(metres), rise(t), state }
 * rise: metres the middle of the cap stands up, slower by far than the wave.
 * frontAt and arrival are the one timing of the wave, for whatever harms by
 * it: stages are blast-effects.js's [wait s, radius m] rings, and beyond the
 * last one the front runs on, slowing. */
window.RC = window.RC || {};
RC.warheadEffects = (function () {
  'use strict';

  var STAGES = [[0, 22], [0.7, 44], [1.6, 70]];
  var BEYOND = 500, SLOWING = 9;     /* m past the last ring, s */
  var LASTS = 130, FADE = 100;       /* s */
  var CLIMB = 23, SPREAD = 14;       /* s: how slowly the cap goes up, and out */
  var REACHED = 520;                 /* m: warhead-wave.js bursts windows this far */
  var FAR = 480;                     /* m: further off it is drawn nearer, as large */
  var BANG = 340;                    /* m/s */

  var stages = STAGES, live = null, built = null;

  function frontAt(t) {
    var last = stages[stages.length - 1];
    if (t >= last[0]) return last[1] + BEYOND * (1 - Math.exp(-(t - last[0]) / SLOWING));
    for (var i = stages.length - 2; i >= 0; i--) {
      var a = stages[i], b = stages[i + 1];
      if (t >= a[0]) return a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]);
    }
    return 0;
  }

  /* when the front gets so far, or null if it never does */
  function arrival(metres) {
    if (metres <= stages[0][1]) return stages[0][0];
    for (var i = 1; i < stages.length; i++) {
      var a = stages[i - 1], b = stages[i];
      if (metres <= b[1]) return a[0] + (b[0] - a[0]) * (metres - a[1]) / (b[1] - a[1]);
    }
    var last = stages[stages.length - 1], share = (metres - last[1]) / BEYOND;
    return share < 1 ? last[0] - SLOWING * Math.log(1 - share) : null;
  }

  function rise(t) { return 16 + 175 * (1 - Math.exp(-t / CLIMB)); }

  /* lumpy noise, made once: looked up, it costs a fraction of working it out
     in every pixel of a few hundred puffs */
  var noisy = null;
  function grain() {
    if (noisy) return noisy;
    var N = 128, data = new Uint8Array(N * N * 4), seed = 3;
    var lattice = [8, 16, 32].map(function (cells) {
      var values = [];
      for (var i = 0; i < cells * cells; i++) values.push((seed = seed * 16807 % 2147483647) / 2147483647);
      return { cells: cells, at: function (x, y) { return values[(y % cells) * cells + x % cells]; } };
    });
    for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) {
      var sum = 0;
      lattice.forEach(function (l, octave) {
        var u = x * l.cells / N, v = y * l.cells / N, i = Math.floor(u), j = Math.floor(v);
        var fu = (u - i) * (u - i) * (3 - 2 * (u - i)), fv = (v - j) * (v - j) * (3 - 2 * (v - j));
        var low = l.at(i, j) + (l.at(i + 1, j) - l.at(i, j)) * fu;
        var high = l.at(i, j + 1) + (l.at(i + 1, j + 1) - l.at(i, j + 1)) * fu;
        sum += (low + (high - low) * fv) * [0.55, 0.3, 0.15][octave];
      });
      var shade = Math.max(0, Math.min(255, Math.round(((sum - 0.5) * 1.5 + 0.5) * 255)));
      data.set([shade, shade, shade, 255], (y * N + x) * 4);
    }
    noisy = new THREE.DataTexture(data, N, N);
    noisy.wrapS = noisy.wrapT = THREE.RepeatWrapping;
    noisy.magFilter = THREE.LinearFilter;
    noisy.minFilter = THREE.LinearMipmapLinearFilter;
    noisy.generateMipmaps = true;
    noisy.needsUpdate = true;
    return noisy;
  }

  /* one draw call of soft balls, lit by the sun, ragged with noise */
  function cloud(most, additive) {
    var quad = new THREE.PlaneGeometry(2, 2), geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    function per(name, size) {
      var a = new THREE.InstancedBufferAttribute(new Float32Array(most * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    }
    var at = per('at', 3), tint = per('tint', 4), shape = per('shape', 3);
    var material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { grain: { value: grain() }, floor: { value: 0 }, eye: { value: new THREE.Vector3() }, near: { value: 1 },
        sun: { value: new THREE.Vector3(0.4, 0.8, 0.3) }, day: { value: 1 }, time: { value: 0 },
        depth: { value: 0 }, heart: { value: new THREE.Vector3() }, span: { value: 1 } },
      vertexShader: RC.smokeLighting.VERTEX + 'uniform vec3 eye; uniform float near, floor; varying float vHigh;\n' +
        'attribute vec3 at; attribute vec4 tint; attribute vec3 shape;\n' +
        'varying vec2 vUv; varying vec4 vTint; varying vec2 vShape;\n' +
        'void main() { vUv = position.xy; vTint = tint; vShape = shape.yz;\n' +
        'vec4 p = viewMatrix * vec4(eye + (at - eye) * near, 1.0);\n' +
        'float r = shape.x * near;\n' +
        'vTint.a *= clamp(-p.z / (r + 0.01), 0.0, 1.0);\n' +
        'p.xy += position.xy * r; gl_Position = projectionMatrix * p;\n' +
        /* how far over the street this corner is, in puff sizes */
        'float camUp = viewMatrix[1][1];\n' +
        'body = (at - heart) / span; girth = shape.x / span;\n' +
        'vHigh = (at.y + position.y * shape.x * camUp - floor) / shape.x; }',
      fragmentShader: 'uniform vec3 sun; uniform float day, time; uniform sampler2D grain;\n' +
        'varying vec2 vUv; varying vec4 vTint; varying vec2 vShape; varying float vHigh;\n' +
        RC.smokeLighting.FRAGMENT +
        /* two sizes of lumps, the small ones boiling up through the large */
        'void main() { float n = mix(texture2D(grain, vUv * 0.3 + vShape.x * 0.137).r,\n' +
        '  texture2D(grain, vUv * 0.75 + vec2(vShape.x * 0.31, -time * 0.018)).r, 0.4);\n' +
        'float r = length(vUv) + (n - 0.5) * 0.7;\n' +
        /* nothing reaches the corners of its square, or ends in a line on the ground */
        'float a = vTint.a * smoothstep(1.0, 0.45, r) * smoothstep(1.0, 0.7, length(vUv))\n' +
        '  * smoothstep(0.0, 0.45, vHigh);\n' +
        'if (a < 0.004) discard;\n' +
        'vec3 up = normalize((viewMatrix * vec4(sun, 0.0)).xyz);\n' +
        'vec3 face = normalize(vec3(vUv + (n - 0.5) * 0.7, sqrt(max(0.0, 1.0 - dot(vUv, vUv)))));\n' +
        'vec3 colour = vTint.rgb * (0.54 + 0.72 * max(dot(face, up), 0.0) + 0.45 * (n - 0.5)) * day;\n' +
        'colour = billow(colour, face, up, vUv, vShape.x, vHigh);\n' +
        'float heat = vShape.y * smoothstep(0.25, 0.75, n + vShape.y * 0.35);\n' +
        'colour = mix(colour, mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.9, 0.55), heat * n), heat);\n' +
        'gl_FragColor = vec4(colour, a); }'
    });
    var mesh = new THREE.Mesh(geo, material);
    mesh.name = 'warhead-cloud';
    mesh.frustumCulled = false;
    mesh.renderOrder = additive ? 6 : 5;
    mesh.raycast = function () {};
    mesh.userData.weaponEffect = true;
    mesh.onBeforeRender = function (renderer, scene, camera) {
      var u = material.uniforms;
      camera.getWorldPosition(u.eye.value);
      var far = live ? Math.hypot(u.eye.value.x - live.at.x, u.eye.value.z - live.at.z) : 0;
      u.near.value = Math.min(1, FAR / (far || 1));
      if (!additive) u.depth.value = RC.smokeLighting.depth();
    };
    var list = [], spare = [], allowed = null, bigger = 1, eye = material.uniforms.eye.value;
    return {
      mesh: mesh, material: material,
      /* view: this frame's allowance (js/smoke-budget.js), for the smoke */
      begin: function (view, swell) {
        list.length = 0;
        allowed = view || null;
        bigger = swell || 1;
      },
      add: function (x, y, z, size, r, g, b, alpha, heat, seed) {
        if (alpha <= 0.004 || list.length >= most) return;
        size *= bigger;
        if (allowed) {
          alpha *= allowed.take(x, y, z, size);
          if (alpha <= 0.004) return;
        }
        var p = spare[list.length] || (spare[list.length] = []);
        p[0] = x; p[1] = y; p[2] = z; p[3] = size; p[4] = r; p[5] = g; p[6] = b; p[7] = alpha; p[8] = heat; p[9] = seed;
        list.push(p);
      },
      /* far ones first, so the near ones lie over them */
      end: function () {
        function away(p) { return (p[0] - eye.x) * (p[0] - eye.x) + (p[1] - eye.y) * (p[1] - eye.y) + (p[2] - eye.z) * (p[2] - eye.z); }
        if (!additive) list.sort(function (a, b) { return away(b) - away(a); });
        list.forEach(function (p, i) {
          at.setXYZ(i, p[0], p[1], p[2]);
          tint.setXYZW(i, p[4], p[5], p[6], p[7]);
          shape.setXYZ(i, p[3], p[9], p[8]);
        });
        geo.instanceCount = list.length;
        at.needsUpdate = tint.needsUpdate = shape.needsUpdate = true;
      }
    };
  }

  /* flecks of the town: bits of brick, masonry, timber and roof slate */
  var FLECKS = [0x8c4a36, 0x9a958c, 0x7a5a38, 0x474a52];

  function debris(most) {
    var mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.28, 0.55),
      new THREE.MeshLambertMaterial(), most);
    var colour = new THREE.Color();
    for (var i = 0; i < most; i++) mesh.setColorAt(i, colour.setHex(FLECKS[i % FLECKS.length]));
    mesh.name = 'warhead-debris';
    mesh.frustumCulled = false;
    mesh.raycast = function () {};
    mesh.userData.weaponEffect = true;
    return mesh;
  }

  function build() {
    if (built) return built;
    built = { smoke: cloud(640, false), glow: cloud(2, true), debris: debris(120), flash: null };
    RC.core.scene.add(built.smoke.mesh, built.glow.mesh, built.debris);
    built.flash = document.createElement('div');
    built.flash.id = 'warhead-flash';
    built.flash.style.cssText = 'position:fixed;inset:0;pointer-events:none;background:#fff4dc;opacity:0;z-index:1';
    document.body.appendChild(built.flash);
    return built;
  }

  /* flying lumps are not smoke: never so few that the burst is lost */
  function some(n) {
    var q = RC.effectsQuality;
    return Math.max(Math.ceil(n * 0.45), q ? q.count(n) : n);
  }

  /* Off is the player's Off: where Auto alone has switched particles off, the
     mushroom still stands, drawn the Low way */
  function level() {
    var q = RC.effectsQuality, g = RC.graphicsQuality, s = g && g.settings;
    if (!q) return 2;
    return q.particles || (s && s.mode === 'auto' && s.particles !== 'off' ? 1 : 0);
  }

  /* share of the puffs, evenly from all round */
  function each(list, share, fn) {
    for (var i = 0; i < list.length; i++) {
      if (Math.floor((i + 1) * share) > Math.floor(i * share)) fn(list[i]);
    }
  }

  function start(at, rings) {
    reset();
    if (rings) stages = rings;
    build();
    var seed = 7;
    function random() { seed = seed * 16807 % 2147483647; return seed / 2147483647; }
    function bits(n) {
      var list = [];
      for (var i = 0; i < n; i++) list.push([(i + random() * 0.8) / n, random(), random(), random()]);
      return list;
    }
    live = { at: { x: at.x, y: RC.car.groundHeight(at.x, at.z), z: at.z }, t: 0, heard: false,
      exposure: RC.core.renderer.toneMappingExposure,
      ring: bits(130), core: bits(45), stem: bits(80), skirt: bits(34),
      front: bits(180), haze: bits(80), lumps: bits(some(120)),
      billows: bits(36), ash: bits(90) };
    /* High and Ultra: the dust minds the buildings */
    live.routed = level() === 2 && !!RC.warheadDust;
    if (live.routed) RC.warheadDust.start(live.at);
    draw(0);
  }

  function ease(a, b, t) {
    var k = Math.max(0, Math.min(1, (t - a) / (b - a)));
    return k * k * (3 - 2 * k);
  }

  function draw() {
    var t = live.t, o = live.at, b = built, fade = 1 - ease(FADE, LASTS, t);
    var top = rise(t);                                     /* the cap's middle */
    var wide = 20 + 74 * (1 - Math.exp(-t / SPREAD));
    var hot = Math.exp(-t / 8), pale = ease(8, 48, t), inner = Math.exp(-t / 24);
    var r = 0.34 + 0.38 * pale, g = 0.27 + 0.41 * pale, bl = 0.23 + 0.43 * pale;
    var s = b.smoke, turn = t * 0.04;
    /* Low: the same shape out of fewer, larger puffs, and no fine detail */
    var q = level(), low = q === 1, share = !q ? 0 : low ? 0.4 : 1, fine = low ? 0 : share;
    var camera = RC.camera && RC.camera.camera;
    s.begin(q && RC.effectsQuality ? RC.effectsQuality.smoke(0.85, camera, q) : null, low ? 1.4 : 1);
    /* the cap: a ring that rolls, up through the middle and out over the top */
    each(live.ring, share, function (p) {
      var a = p[0] * 6.283 * 7 + turn, roll = p[1] * 6.283 - t * (0.16 + 0.34 * Math.exp(-t / 26));
      var tube = wide * (0.3 + 0.14 * p[2]), out = wide * 0.86 + Math.cos(roll) * tube;
      /* dark underneath and inside, where the fire still shows through */
      var lit = 0.78 + 0.3 * Math.sin(roll);
      var under = Math.max(0, -Math.sin(roll) - 0.3) * (0.7 + 0.3 * Math.sin(t * 2.3 + p[3] * 40));
      s.add(o.x + Math.cos(a) * out, o.y + top + Math.sin(roll) * tube * 0.7, o.z + Math.sin(a) * out,
        wide * (0.2 + 0.13 * p[3]), r * lit, g * lit, bl * lit, 0.9 * fade,
        hot * (0.5 + 0.8 * p[2]) + inner * under, p[3] * 40);
    });
    /* billows swelling out of the top of the cap, each its own round head */
    each(live.billows, share, function (p) {
      var a = p[0] * 6.283 * 5 + turn * 0.6, over = 0.25 + 1.2 * p[1];
      var swell = 1 + 0.16 * Math.sin(t * (0.25 + 0.3 * p[3]) + p[2] * 6.283);
      var out = wide * (0.3 + 0.95 * Math.cos(over)) * swell;
      s.add(o.x + Math.cos(a) * out, o.y + top + wide * 0.42 * Math.sin(over) * swell, o.z + Math.sin(a) * out,
        wide * (0.17 + 0.09 * p[2]) * swell, r * 1.22, g * 1.2, bl * 1.18, 0.95 * fade * ease(0.4, 2, t),
        hot * p[3] * 0.7, p[2] * 40);
    });
    /* the stem, drawn up into it, spreading at the foot and under the cap */
    var thick = 8 + 9 * (1 - Math.exp(-t / 8));
    each(live.stem, share, function (p) {
      /* High curls the column as it goes up */
      var u = (p[0] + t * 0.045) % 1, a = p[1] * 6.283 - turn * 2 + (low ? 0 : u * 4.5);
      var bulge = 1 + 1.7 * Math.pow(1 - u, 4) + Math.pow(u, 6);
      var out = thick * bulge * 0.7 * Math.sqrt(p[2]);
      s.add(o.x + Math.cos(a) * out, o.y + u * top * 0.95, o.z + Math.sin(a) * out,
        thick * (0.6 + 0.35 * p[3]) * (0.8 + 0.3 * bulge), r * 0.82, g * 0.8, bl * 0.78,
        0.82 * fade * ease(0, 0.06, u) * ease(0.2, 1.5, t),
        Math.exp(-t / 6) * p[3] * (0.3 + u), p[3] * 40);
    });
    each(live.core, share, function (p) {
      var a = p[1] * 6.283 + turn, out = wide * 0.9 * Math.sqrt(p[2]);
      s.add(o.x + Math.cos(a) * out, o.y + top + wide * (0.5 - 0.45 * p[2]) * (0.4 + p[0]),
        o.z + Math.sin(a) * out, wide * (0.3 + 0.12 * p[3]), r * 1.08, g * 1.08, bl * 1.08,
        0.9 * fade, hot * p[3], p[3] * 40);
    });
    /* a collar of white cloud the rising air leaves round the stem */
    var collar = 0.4 * ease(7, 16, t) * (1 - ease(44, 72, t));
    each(live.skirt, fine, function (p) {
      var a = p[0] * 6.283 + turn, out = wide * (0.72 + 0.25 * p[1]);
      s.add(o.x + Math.cos(a) * out, o.y + top * 0.6 + (p[2] - 0.5) * 6 - out * 0.08,
        o.z + Math.sin(a) * out, wide * 0.19, 0.82, 0.83, 0.86, collar * fade, 0, p[3] * 40);
    });
    var reach = frontAt(t), dust = (1 - ease(9, 22, t)) * ease(0, 0.15, t);
    var routed = live.routed && q === 2;
    var ultra = routed && !!(RC.graphicsQuality && RC.graphicsQuality.effective.longRange);
    each(live.front, dust > 0 ? share : 0, function (p) {
      var a = p[0] * 6.283, out = reach * (1 - 0.1 * p[1]), size = 7 + reach * 0.055 + 4 * p[2];
      var w = routed ? RC.warheadDust.bend(a, out, t, p[3]) :
        { x: o.x + Math.cos(a) * out, z: o.z + Math.sin(a) * out, lift: 0, share: 1 };
      /* behind a wall the dust is out of the fireball's light */
      var lit = ultra ? 0.72 + 0.28 * w.share : 1;
      s.add(w.x, RC.car.groundHeight(w.x, w.z) + w.lift + size * (0.3 + 0.4 * p[1]), w.z, size,
        0.66 * lit, 0.57 * lit, 0.45 * lit, 0.66 * dust * w.share, 0, p[3] * 40);
    });
    if (routed) {
      RC.warheadDust.plumes(t, ultra, function (x, up, z, size, alpha, seed) {
        s.add(x, RC.car.groundHeight(x, z) + up, z, size, 0.68, 0.6, 0.5, alpha * fade, 0, seed);
      });
    }
    /* and then is drawn back along the street and up the foot of the stem */
    var drawn = 0.5 * ease(9, 20, t) * fade;
    each(live.front, drawn > 0 ? fine * 0.25 : 0, function (p) {
      var in_ = (p[1] + t * (0.05 + 0.03 * p[2])) % 1, a = p[0] * 6.283 + in_ * 1.6;
      var out = thick * 1.4 + 55 * (1 - in_) * (1 - in_), size = 5 + 5 * p[3] + 4 * (1 - in_);
      var x = o.x + Math.cos(a) * out, z = o.z + Math.sin(a) * out;
      s.add(x, RC.car.groundHeight(x, z) + size * 0.35 + 22 * in_ * in_ * in_, z, size,
        0.6, 0.51, 0.4, drawn * ease(0, 0.15, in_) * (1 - ease(0.8, 1, in_)), 0, p[3] * 40);
    });
    /* the dust it raised hangs over all the streets it reached */
    var haze = 0.2 * ease(3, 14, t) * fade, covered = Math.min(reach, REACHED);
    each(live.haze, haze > 0 ? share : 0, function (p) {
      var a = p[0] * 6.283 + t * 0.004 * (p[3] - 0.5), out = 15 + (covered - 15) * Math.sqrt(p[1]);
      var x = o.x + Math.cos(a) * out, z = o.z + Math.sin(a) * out, size = 24 + 20 * p[3];
      s.add(x, RC.car.groundHeight(x, z) + size * (0.04 + 0.08 * p[2]), z, size, 0.74, 0.64, 0.5, haze, 0, p[3] * 40);
    });
    /* ash coming down out of the cap, drifting off on the wind */
    var ash = ease(10, 22, t) * fade;
    each(live.ash, fine, function (p) {
      var a = p[0] * 6.283, out = 110 * Math.sqrt(p[1]);
      var high = 45 - (p[2] * 45 + t * (0.9 + p[3])) % 45;
      var x = o.x + Math.cos(a) * out + t * 0.35 + Math.sin(t * 0.7 + p[3] * 30) * 1.5;
      var z = o.z + Math.sin(a) * out + Math.cos(t * 0.5 + p[2] * 30) * 1.5;
      s.add(x, o.y + high, z, 0.22 + 0.25 * p[3], 0.2, 0.18, 0.17, 0.85 * ash, 0, p[3] * 40);
    });
    s.end();
    s.material.uniforms.heart.value.set(o.x, o.y + top, o.z);
    s.material.uniforms.span.value = wide * 1.15;
    b.glow.begin();
    b.glow.add(o.x, o.y + top * 0.75, o.z, wide * 3, 1, 0.55, 0.2, 0.55 * inner * fade, 0, 3);
    b.glow.add(o.x, o.y + top, o.z, wide * 1.3, 1, 0.8, 0.45, 0.8 * Math.exp(-t / 2.5), 0, 11);
    b.glow.end();
  }

  function fly() {
    var t = live.t, o = live.at, m = new THREE.Matrix4(), q = new THREE.Quaternion();
    var e = new THREE.Euler(), v = new THREE.Vector3(), size = new THREE.Vector3(), n = 0;
    live.lumps.forEach(function (p) {
      var a = p[0] * 6.283, out = 8 + 26 * p[1], up = 18 + 34 * p[2];
      var lands = up / 4.9, at = Math.min(t, lands);
      var x = o.x + Math.cos(a) * out * at, z = o.z + Math.sin(a) * out * at;
      var long = 0.14 + 0.36 * p[3] * p[3], flying = t < lands;
      var y = flying ? o.y + 1 + up * at - 4.9 * at * at : RC.car.groundHeight(x, z) + long * 0.14;
      if (t > 14) return;
      /* tumbling in the air, lying flat where it came down */
      q.setFromEuler(e.set(flying ? at * (3 + 5 * p[3]) : 0, lands * 4 * p[1] + p[0] * 40, 0));
      size.setScalar(long * Math.min(1, (14 - t) / 2));
      built.debris.setMatrixAt(n++, m.compose(v.set(x, y, z), q, size));
    });
    built.debris.count = n;
    built.debris.visible = n > 0;
    built.debris.instanceMatrix.needsUpdate = true;
  }

  /* the hour may change while the cloud lasts; never restore its old exposure */
  function baseExposure() {
    var current = RC.daycycle && typeof RC.daycycle.exposure === 'function' ?
      RC.daycycle.exposure() : null;
    return typeof current === 'number' ? current : live.exposure;
  }

  /* one exposure: up at once, down once */
  function expose(t) {
    var light = Math.exp(-t / 0.55);
    RC.core.renderer.toneMappingExposure = baseExposure() * (1 + 2.2 * light);
    built.flash.style.opacity = t < 2.5 ? (0.85 * light).toFixed(3) : '0';
  }

  function listener() {
    var ps = RC.player && RC.player.state;
    return ps && ps.mode === 'foot' && ps.pos ? ps.pos : RC.car.state.pos;
  }

  function update(dt) {
    if (!live) return;
    live.t += dt;
    if (live.t >= LASTS) return reset();
    var p = listener(), d = Math.hypot(p.x - live.at.x, p.z - live.at.z);
    var struck = arrival(d);
    if (struck !== null && !live.shaken && live.t >= struck && RC.camera && RC.camera.shake) {
      live.shaken = true;
      RC.camera.shake(Math.max(0.15, 1 - d / 500));
    }
    if (!live.heard && live.t >= d / BANG) {
      live.heard = true;
      if (RC.audio && RC.audio.roar) RC.audio.roar(d);
    }
    var night = RC.daycycle && RC.daycycle.isNight && RC.daycycle.isNight();
    built.smoke.material.uniforms.day.value = night ? 0.4 : 1;
    built.smoke.material.uniforms.time.value = live.t;
    built.smoke.material.uniforms.floor.value = built.glow.material.uniforms.floor.value = live.at.y;
    if (RC.core.sun) {
      built.smoke.material.uniforms.sun.value.copy(RC.core.sun.position).sub(RC.core.sun.target.position).normalize();
    }
    expose(live.t);
    if (RC.warheadLight) RC.warheadLight.update(live.at, live.t);
    draw();
    fly();
  }

  function reset() {
    if (!live) return;
    RC.core.renderer.toneMappingExposure = baseExposure();
    live = null;
    if (RC.warheadLight) RC.warheadLight.reset();
    if (RC.warheadDust) RC.warheadDust.stop();
    stages = STAGES;
    built.flash.style.opacity = '0';
    built.smoke.begin(); built.smoke.end();
    built.glow.begin(); built.glow.end();
    built.debris.count = 0;
    built.debris.visible = false;
  }

  /* a lower setting thins a cloud that is already there, paused or not */
  if (RC.effectsQuality) RC.effectsQuality.onChange(function () { if (live) draw(); });

  return { start: start, update: update, reset: reset, frontAt: frontAt, arrival: arrival, rise: rise,
    get state() { return live && { t: live.t, at: live.at }; } };
})();
