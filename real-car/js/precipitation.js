/* Real Car — precipitation: rain and snow falling round the eye, splashes
 * where the rain lands, and what is under cover.
 *
 * RC.precipitation = { update(dt, playing), sheltered(x, y, z), falling(),
 *   amounts(weatherState, seconds), pools() }
 *
 * Cover is found by looking straight down: every so often the scene round the
 * eye is drawn once from above into a small height map. A drop below the top
 * of whatever stands under it is not drawn, and a splash lies on that top, so
 * any roof, canopy, tree or tunnel keeps the rain off without being listed.
 * sheltered() reads the same map: true under cover, false in the open, null
 * where the map does not reach. The player's car is left out of the map and
 * cut out as a box instead, so that it stays right while it moves, and from
 * inside looking out.
 *
 * Both pools are made once; the weather only says how much of them is drawn.
 * Classic script, self-registers on window.RC. Needs THREE. */
window.RC = window.RC || {};
RC.precipitation = (function () {
  'use strict';

  var MAP = 48, PIXELS = 192;          /* m across the height map */
  var BOX = 30, TALL = 20;             /* the drops' box round the eye */
  var DROPS = 7000, FLAKES = 2500, SPLASHES = 2400;
  var FALL = 10, SNOW_FALL = 1.3;      /* m/s */
  var LOW = -32, SPAN = 160;           /* heights the map can hold */
  var CAR = { x: 1.0, z: 2.35, top: 1.5 };

  var scene, target, above, depth, heights, rain, snow, splash, shared, made = false;
  var mapAt = null, mapAge = 0, clock = 0;
  var now = { rain: 0, snow: 0, storm: 0 };

  function clamp(v) { return Math.max(0, Math.min(1, v)); }

  /* the vehicle he has taken and is driving, if it is not his own car */
  function taken() {
    var ps = RC.player && RC.player.state, car = ps && ps.mode === 'driving' && ps.car;
    return car && car.kind !== 'own' && car.mesh || null;
  }

  /* half width, half length and height of what keeps the rain off him */
  function hull() {
    var mesh = taken(), size = mesh && mesh.userData.size;
    return size ? { x: size.x / 2 + 0.05, z: size.z / 2 + 0.1, top: size.height + 0.05 } : CAR;
  }

  /* how much of it is rain, snow and thunderstorm; a shower comes and goes */
  function amounts(w, t) {
    function share(kind) {
      if (!w.blend) return w.to === kind ? 1 : 0;
      return (w.from === kind ? 1 - w.blend : 0) + (w.to === kind ? w.blend : 0);
    }
    var shower = 0.65 + 0.35 * Math.sin(t / 13) * Math.sin(t / 31 + 1);
    var storm = share('storm');
    return {
      rain: clamp(w.intensity * (share('rain') * shower + storm * (0.4 + 0.6 * shower))),
      snow: clamp(w.intensity * share('snow')),
      storm: clamp(storm)
    };
  }

  var COVER = [
    'uniform sampler2D heights; uniform vec2 mapAt; uniform vec4 car; uniform float carY; uniform vec3 hull;',
    'float topAt(vec2 p) {',
    '  vec2 uv = vec2((p.x - mapAt.x) / ' + MAP + '.0 + 0.5, 0.5 - (p.y - mapAt.y) / ' + MAP + '.0);',
    '  vec4 c = texture2D(heights, uv);',
    '  return (c.r * 65280.0 + c.g * 255.0) / 65535.0 * ' + SPAN + '.0 + (' + LOW + '.0);',
    '}',
    'bool inCar(vec3 p) {',
    '  vec2 d = p.xz - car.xy;',
    '  return abs(d.x * car.z - d.y * car.w) < hull.x &&',
    '    abs(d.x * car.w + d.y * car.z) < hull.y &&',
    '    p.y > carY - 0.5 && p.y < carY + hull.z;',
    '}'
  ].join('\n');

  /* a drop's place: carried by the wind, and wrapped round the eye */
  var PLACE = [
    'uniform vec3 drift; uniform vec3 eye;',
    'vec3 place(vec3 seed) {',
    '  vec3 size = vec3(' + BOX + '.0, ' + TALL + '.0, ' + BOX + '.0);',
    '  vec3 corner = eye - vec3(size.x * 0.5, 8.0, size.z * 0.5);',
    '  return mod(seed * size + drift - corner, size) + corner;',
    '}'
  ].join('\n');

  function material(vertex, fragment, extra) {
    var uniforms = Object.assign({ color: { value: new THREE.Color() } }, shared, extra);
    return new THREE.ShaderMaterial({
      uniforms: uniforms, transparent: true, depthWrite: false,
      vertexShader: COVER + '\n' + vertex,
      fragmentShader: 'uniform vec3 color;\nvarying float shown;\n' + fragment
    });
  }

  /* count things of so many vertices each; `end` tells the vertices apart */
  function pool(count, each) {
    var seeds = new Float32Array(count * each * 3), ends = new Float32Array(count * each);
    for (var i = 0; i < count; i++) {
      var s = [Math.random(), Math.random(), Math.random()];
      for (var e = 0; e < each; e++) {
        seeds.set(s, (i * each + e) * 3);
        ends[i * each + e] = e;
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
    g.setAttribute('end', new THREE.BufferAttribute(ends, 1));
    g.setDrawRange(0, 0);
    return g;
  }

  function build() {
    target = new THREE.WebGLRenderTarget(PIXELS, PIXELS,
      { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    heights = new Uint8Array(PIXELS * PIXELS * 4);
    above = new THREE.OrthographicCamera(-MAP / 2, MAP / 2, MAP / 2, -MAP / 2, 0, 200);
    above.up.set(0, 0, -1);
    depth = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexShader: [
        'varying float h;',
        'void main() {',
        '  vec4 p = vec4(position, 1.0);',
        '  #ifdef USE_INSTANCING',
        '  p = instanceMatrix * p;',
        '  #endif',
        '  vec4 w = modelMatrix * p;',
        '  h = w.y;',
        '  gl_Position = projectionMatrix * viewMatrix * w;',
        '}'].join('\n'),
      fragmentShader: [
        'varying float h;',
        'void main() {',
        '  float n = floor(clamp((h - (' + LOW + '.0)) / ' + SPAN + '.0, 0.0, 1.0) * 65535.0);',
        '  float hi = floor(n / 256.0);',
        '  gl_FragColor = vec4(hi / 255.0, (n - hi * 256.0) / 255.0, 0.0, 1.0);',
        '}'].join('\n')
    });
    shared = {
      heights: { value: target.texture }, mapAt: { value: new THREE.Vector2() },
      car: { value: new THREE.Vector4(1e6, 1e6, 1, 0) }, carY: { value: 0 },
      hull: { value: new THREE.Vector3(CAR.x, CAR.z, CAR.top) },
      eye: { value: new THREE.Vector3() }
    };

    rain = new THREE.LineSegments(pool(DROPS, 2), material([
      PLACE,
      'uniform vec3 streak;',
      'attribute float end;',
      'varying float shown;',
      'void main() {',
      '  vec3 p = place(position);',
      '  shown = (p.y < topAt(p.xz) || inCar(p)) ? 0.0 : 0.25 + 0.75 * end;',
      '  gl_Position = projectionMatrix * viewMatrix * vec4(p - streak * end, 1.0);',
      '}'].join('\n'),
    'void main() { if (shown <= 0.0) discard; gl_FragColor = vec4(color, 0.7 * shown); }',
    { drift: { value: new THREE.Vector3() }, streak: { value: new THREE.Vector3() } }));

    snow = new THREE.Points(pool(FLAKES, 1), material([
      PLACE,
      'uniform float time; uniform float scale;',
      'varying float shown;',
      'void main() {',
      '  vec3 p = place(position);',
      '  p.x += sin(time * 1.7 + position.z * 40.0) * 0.25;',
      '  p.z += cos(time * 1.3 + position.x * 40.0) * 0.25;',
      '  shown = (p.y < topAt(p.xz) || inCar(p)) ? 0.0 : 1.0;',
      '  vec4 v = viewMatrix * vec4(p, 1.0);',
      '  gl_PointSize = clamp(0.05 * scale / -v.z, 1.0, 8.0);',
      '  gl_Position = projectionMatrix * v;',
      '}'].join('\n'),
    'void main() { if (shown <= 0.0 || length(gl_PointCoord - 0.5) > 0.5) discard;\n' +
    '  gl_FragColor = vec4(color, 0.9); }',
    { drift: { value: new THREE.Vector3() }, time: { value: 0 }, scale: { value: 500 } }));

    splash = new THREE.Points(pool(SPLASHES, 1), material([
      'uniform float time; uniform float scale; uniform vec3 eye;',
      'varying float shown; varying float age;',
      'float hash(float n) { return fract(sin(n) * 43758.5453); }',
      'void main() {',
      '  float turn = time / 0.35 + position.y;',
      '  age = fract(turn);',
      '  float n = floor(turn);',
      '  vec2 spot = vec2(hash(position.x * 91.0 + n * 7.13), hash(position.z * 57.0 + n * 3.71));',
      /* more of them close by, where they can be seen */
      '  vec2 from = spot * 2.0 - 1.0;',
      '  vec2 at = eye.xz + from * abs(from) * 15.0;',
      '  vec3 p = vec3(at.x, topAt(at) + 0.04, at.y);',
      '  shown = (inCar(p - vec3(0.0, 0.1, 0.0)) || p.y > eye.y + 6.0) ? 0.0 : 1.0;',
      '  vec4 v = viewMatrix * vec4(p, 1.0);',
      '  gl_PointSize = clamp(0.28 * scale / -v.z, 2.0, 48.0);',
      '  gl_Position = projectionMatrix * v;',
      '}'].join('\n'),
    'varying float age;\n' +
    'void main() {\n' +
    '  vec2 d = (gl_PointCoord - vec2(0.5, 0.6)) * vec2(1.0, 2.4);\n' +
    '  float ring = 1.0 - smoothstep(0.05, 0.14, abs(length(d) - age * 0.45));\n' +
    /* the drop thrown up from the middle */
    '  vec2 up = gl_PointCoord - vec2(0.5, 0.6 - 0.35 * sin(age * 3.14));\n' +
    '  float a = max(ring, 1.0 - smoothstep(0.04, 0.1, length(up))) * (1.0 - age) * shown;\n' +
    '  if (a < 0.03) discard;\n' +
    '  gl_FragColor = vec4(color, a); }',
    { time: { value: 0 }, scale: { value: 500 } }));

    [rain, snow, splash].forEach(function (o) {
      o.frustumCulled = false;
      o.visible = false;
      o.renderOrder = 5;
      o.name = 'precipitation';
      scene.add(o);
    });
    made = true;
  }

  /* what would pass for a roof from above but keeps no rain off */
  function passes(o) {
    if (o.isSprite || o.isPoints || o.isLine || o.isSkinnedMesh) return true;
    if (o.name === 'sky' || o.name === 'player-car') return true;
    var m = o.material;
    return !!m && !Array.isArray(m) && m.transparent && m.depthWrite === false;
  }

  function look(eye) {
    var renderer = RC.core.renderer, cell = MAP / PIXELS;
    var x = Math.round(eye.x / cell) * cell, z = Math.round(eye.z / cell) * cell;
    var hidden = [], ridden = taken();
    (function hide(o) {
      if (!o.visible) return;
      if (o === ridden || passes(o)) { o.visible = false; hidden.push(o); return; }
      for (var i = 0; i < o.children.length; i++) hide(o.children[i]);
    })(scene);
    above.position.set(x, eye.y + 45, z);
    above.lookAt(x, eye.y, z);
    var was = {
      target: renderer.getRenderTarget(), color: renderer.getClearColor(new THREE.Color()),
      alpha: renderer.getClearAlpha(), background: scene.background,
      override: scene.overrideMaterial, shadows: renderer.shadowMap.autoUpdate,
      owed: renderer.shadowMap.needsUpdate
    };
    scene.background = null;
    scene.overrideMaterial = depth;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = false;
    renderer.setClearColor(0x000000, 1);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, above);
    renderer.readRenderTargetPixels(target, 0, 0, PIXELS, PIXELS, heights);
    renderer.setRenderTarget(was.target);
    renderer.setClearColor(was.color, was.alpha);
    scene.background = was.background;
    scene.overrideMaterial = was.override;
    renderer.shadowMap.autoUpdate = was.shadows;
    renderer.shadowMap.needsUpdate = was.owed;
    hidden.forEach(function (o) { o.visible = true; });
    mapAt = { x: x, z: z, y: eye.y };
    shared.mapAt.value.set(x, z);
    mapAge = 0;
  }

  /* the top of what stands at (x, z), from the last look */
  function topAt(x, z) {
    if (!mapAt) return null;
    var u = (x - mapAt.x) / MAP + 0.5, v = 0.5 - (z - mapAt.z) / MAP;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return null;
    var i = (Math.floor(v * PIXELS) * PIXELS + Math.floor(u * PIXELS)) * 4;
    return (heights[i] * 256 + heights[i + 1]) / 65535 * SPAN + LOW;
  }

  function sheltered(x, y, z) {
    var car = RC.car && RC.car.state;
    if (car && car.pos) {
      var dx = x - car.pos.x, dz = z - car.pos.z, h = car.heading || 0, box = hull();
      if (Math.abs(dx * Math.cos(h) - dz * Math.sin(h)) < box.x &&
          Math.abs(dx * Math.sin(h) + dz * Math.cos(h)) < box.z &&
          y > car.pos.y - 0.5 && y < car.pos.y + box.top) return true;
    }
    var top = topAt(x, z);
    return top === null ? null : top > y + 0.25;
  }

  function wrap(v, size) { return ((v % size) + size) % size; }

  function blow(points, dt, x, y, z) {
    var d = points.material.uniforms.drift.value;
    d.set(wrap(d.x + x * dt, BOX), wrap(d.y + y * dt, TALL), wrap(d.z + z * dt, BOX));
  }

  function update(dt, playing) {
    var weather = RC.weather, camera = RC.camera && RC.camera.camera;
    if (!weather || !RC.core || !RC.core.scene || !camera) return;
    var t = weather.time(), w = weather.state;
    now = amounts(w, t);
    if (RC.stormEffects) RC.stormEffects.update(dt, playing, now);
    if (!playing) return;               /* a pause holds the drops where they are */
    var wet = now.rain > 0.005, white = now.snow > 0.005;
    /* the map is also kept while snow lies, for js/snow-cover.js */
    if (!wet && !white) {
      if (made) rain.visible = snow.visible = splash.visible = false;
      if (!(w.snow > 0.01)) {
        mapAt = null;
        return;
      }
    }
    if (!made) { scene = RC.core.scene; build(); }
    clock += dt;
    mapAge += dt;
    var eye = camera.position;
    if (!mapAt || mapAge > 0.7 || Math.abs(eye.x - mapAt.x) > 4 ||
        Math.abs(eye.z - mapAt.z) > 4 || Math.abs(eye.y - mapAt.y) > 6) look(eye);
    if (!wet && !white) return;
    shared.eye.value.copy(eye);
    var car = RC.car && RC.car.state;
    if (car && car.pos) {
      shared.car.value.set(car.pos.x, car.pos.z, Math.cos(car.heading || 0), Math.sin(car.heading || 0));
      shared.carY.value = car.pos.y;
      var box = hull();
      shared.hull.value.set(box.x, box.z, box.top);
    }
    var count = RC.effectsQuality ? RC.effectsQuality.count : function (n) { return n; };
    var gust = 1 + now.storm * 0.7 * Math.sin(t * 0.9) * Math.sin(t * 0.37 + 2);
    var wx = w.wind.x * gust, wz = w.wind.z * gust;
    /* rain and snow take the light of the sky behind them */
    var sky = scene.fog ? scene.fog.color : null;
    var light = sky ? sky.r * 0.3 + sky.g * 0.55 + sky.b * 0.15 : 0.6;
    var scale = RC.core.renderer.domElement.height * 0.5 * camera.projectionMatrix.elements[5];

    rain.visible = splash.visible = wet;
    rain.geometry.setDrawRange(0, count(Math.round(DROPS * now.rain)) * 2);
    splash.geometry.setDrawRange(0, count(Math.round(SPLASHES * now.rain)));
    blow(rain, dt, wx, -FALL, wz);
    rain.material.uniforms.streak.value.set(wx, -FALL, wz).multiplyScalar(0.06);
    rain.material.uniforms.color.value.setRGB(0.72, 0.77, 0.85).multiplyScalar(0.4 + 0.8 * light);
    splash.material.uniforms.color.value.copy(rain.material.uniforms.color.value).multiplyScalar(1.2);
    splash.material.uniforms.time.value = clock;
    splash.material.uniforms.scale.value = scale;

    snow.visible = white;
    snow.geometry.setDrawRange(0, count(Math.round(FLAKES * now.snow)));
    blow(snow, dt, wx * 0.6, -SNOW_FALL, wz * 0.6);
    snow.material.uniforms.color.value.setScalar(0.45 + 0.55 * light);
    snow.material.uniforms.time.value = clock;
    snow.material.uniforms.scale.value = scale;
  }

  return {
    update: update,
    sheltered: sheltered,
    /* the height map for a shader, while there is one */
    cover: function () { return mapAt ? shared : null; },
    amounts: amounts,
    falling: function () { return now; },
    /* for probes: what is being drawn */
    pools: function () {
      return made ? {
        rain: rain.visible ? rain.geometry.drawRange.count / 2 : 0,
        snow: snow.visible ? snow.geometry.drawRange.count : 0,
        splashes: splash.visible ? splash.geometry.drawRange.count : 0
      } : { rain: 0, snow: 0, splashes: 0 };
    }
  };
})();
