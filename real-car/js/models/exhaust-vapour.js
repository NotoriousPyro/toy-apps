/* Real Car — js/models/exhaust-vapour.js: the faint vapour a running engine
 * pushes out of its tailpipes, drifting away behind the car. It hangs on the
 * real outlet markers js/models/exhaust-tips.js sets ('exhaust-outlet' nodes,
 * one per pipe, twins included), cached per car so no frame walks the scene;
 * a car without markers gives no vapour, there is no centre fallback. Idle
 * gives a faint pulse per pipe, a start or a throttle blip a short stronger
 * plume, and both thin out as the engine warms and the road speed rises.
 * Once out, a wisp stays in world space, slows, rises and disperses.
 *
 * RC.models.exhaustVapour = { update(dt), clear(), reset(), wisps(),
 *   outlets(), warmth(), sample() }
 * js/app.js calls update once per tick. The wisps are one batched draw of
 * camera-facing quads (js/flame-texture.js smoke shapes), pooled and capped
 * by RC.effectsQuality live — high layers two evolving turbulent wisps per
 * pulse with day/night shading, low runs a few plain soft billboards, off
 * shows none — and every frame asks RC.effectsQuality.smoke for its share of
 * the translucent budget. It stops on shutdown or destruction, clears on a
 * car swap, and stays clear of the damage smoke, the tyre spray and the
 * tuned flames of js/models/exhaust-flames.js. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.exhaustVapour = (function () {
  'use strict';

  var CAP = 48;             /* wisps the pool holds at high detail */
  var SHARE = 0.08;         /* this effect's part of the smoke budget */
  var WARM_TAU = 75;        /* s a cold engine takes to warm through */
  var COOL_TAU = 240;       /* s it takes to cool back down */
  var IDLE_EVERY = 0.5;     /* s between two idle pulses at rest */
  var PLUME_EVERY = 0.09;  /* s between puffs of a start or blip plume */
  var PLUME_T = 0.36;       /* s a plume keeps coming */
  var BLIP_LOAD = 0.55, BLIP_FROM = 0.25, BLIP_REST = 0.9;
  var DRAG = 1.6, RISE = 0.5;    /* a wisp's slow-down and buoyancy */

  var car = null, marks = [], live = [], pool = [];
  var warmth = 0, time = 0, load = 0, wasRunning = false, prevLoad = 0, rest = 0;
  var plume = 0, plumePower = 0, plumeAcc = 0;
  var batch = null, v1 = null, v2 = null, seed = 1;

  function rand() {
    seed = seed * 16807 % 2147483647;
    return (seed - 1) / 2147483646;
  }

  /* 0..1 how much night carries right now, from the day cycle's own blend */
  function darkness() {
    var p = RC.daycycle && RC.daycycle.phase;
    if (!p) return 0;
    var n = 0;
    if (p.from === 'night') n += 1 - (p.blend || 0);
    if (p.to === 'night') n += p.blend || 0;
    if (p.from === p.to) n = p.name === 'night' ? 1 : 0;
    return Math.max(0, Math.min(1, n));
  }

  /* the car he drives with its engine running and its body sound, or null */
  function running() {
    var app = RC.app;
    if (app && typeof app.getState === 'function' && app.getState() !== 'play') return null;
    var ps = RC.player && RC.player.state;
    if (!ps || ps.mode !== 'driving') return null;
    var mesh = ps.car && ps.car.mesh || (RC.car && RC.car.mesh);
    if (!mesh) return null;
    var h = RC.car && RC.car.health;
    if (h && typeof h.state === 'function' && h.state(mesh) !== 'ok') return null;
    return mesh;
  }

  /* the outlet markers this car carries, read once per car, never per frame */
  function cache(mesh) {
    var list = [];
    mesh.traverse(function (o) {
      if (o.name !== 'exhaust-outlet') return;
      list.push({ node: o, radius: o.userData.radius || 0.058,
        phase: list.length * 2.1 + 0.7, every: list.length * 0.17 });
    });
    return list;
  }

  function clear() {
    while (live.length) pool.push(live.pop());
    if (batch) { batch.geo.instanceCount = 0; batch.mesh.visible = false; }
  }

  function reset() {
    clear();
    car = null; marks = [];
    warmth = 0; time = 0; load = 0; wasRunning = false; prevLoad = 0; rest = 0;
    plume = 0; plumePower = 0; plumeAcc = 0;
  }

  function capAt(level, q) {
    if (!level) return 0;
    return q && q.count ? q.count(CAP) : CAP;
  }

  /* one pulse at one pipe: high layers a dense core and a softer wider
     wisp behind it, low sends a single plain billboard */
  function emit(m, strength, push, level, q) {
    var cap = capAt(level, q);
    if (!strength || live.length >= cap) return;
    if (!v1) { v1 = new THREE.Vector3(); v2 = new THREE.Vector3(); }
    var pos = m.node.getWorldPosition(v1), dir = m.node.getWorldDirection(v2);
    var px = -dir.z, pz = dir.x;                     /* across the pipe */
    var dark = darkness();
    var high = level >= 2, n = high ? 2 : 1;
    for (var i = 0; i < n; i++) {
      if (live.length >= cap) return;
      var big = high && i === 1, side = (rand() - 0.5) * 0.24;
      var w = pool.pop() || {};
      w.x = pos.x + dir.x * 0.06 + px * side * 0.05;
      w.y = pos.y + 0.06;
      w.z = pos.z + dir.z * 0.06 + pz * side * 0.05;
      var v = (big ? 0.25 + 0.6 * load : 0.45 + 1.1 * load) * push;
      w.vx = dir.x * v + px * side * 0.2;
      w.vy = big ? 0.30 : 0.22;
      w.vz = dir.z * v + pz * side * 0.2;
      w.age = 0;
      w.life = big ? 2.1 + rand() * 0.8 : high ? 1.5 + rand() * 0.7 : 1.0 + rand() * 0.5;
      w.s0 = m.radius * (big ? 4.0 : high ? 2.6 : 3.0) * (0.85 + rand() * 0.3);
      w.a0 = strength * (big ? 0.18 : 0.34);
      w.r = 0.66 + (0.26 - 0.66) * dark + (rand() - 0.5) * 0.05;
      w.g = 0.68 + (0.28 - 0.68) * dark + (rand() - 0.5) * 0.05;
      w.b = 0.71 + (0.33 - 0.71) * dark + (rand() - 0.5) * 0.05;
      w.seed = rand();
      w.turb = high ? 1 : 0;
      live.push(w);
    }
  }

  /* what is out there lives its own life in world space */
  function step(dt) {
    for (var i = live.length - 1; i >= 0; i--) {
      var w = live[i];
      w.age += dt;
      if (w.age >= w.life) { live.splice(i, 1); pool.push(w); continue; }
      var k = Math.exp(-DRAG * dt);
      w.vx *= k; w.vz *= k;
      w.vy = w.vy * k + RISE * dt;
      if (w.turb) {
        w.vx += Math.sin(time * 2.7 + w.seed * 6.28 + w.age * 1.3) * 0.25 * dt;
        w.vz += Math.cos(time * 2.1 + w.seed * 4.7 + w.age * 1.7) * 0.25 * dt;
      }
      w.x += w.vx * dt; w.y += w.vy * dt; w.z += w.vz * dt;
    }
  }

  /* one batched draw of soft camera-facing quads, made on first use */
  function build() {
    if (!RC.core || !RC.core.scene || !RC.flameTexture) return null;
    var quad = new THREE.PlaneGeometry(1, 1), geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('uv', quad.attributes.uv);
    function per(name, size) {
      var a = new THREE.InstancedBufferAttribute(new Float32Array(CAP * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    }
    var at = per('at', 3), look = per('look', 4), shape = per('shape', 3), age = per('age', 1);
    var material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.NormalBlending,
      uniforms: { first: { value: RC.flameTexture.smoke(0) },
        second: { value: RC.flameTexture.smoke(1) } },
      vertexShader: 'attribute vec3 at; attribute vec4 look; attribute vec3 shape; attribute float age;\n' +
        'varying vec2 vUv; varying vec4 vLook; varying float vPick; varying float vAge;\n' +
        'void main() { vLook = look; vAge = age; vPick = fract(shape.y);\n' +
        /* each wisp turns its own way as it lives, which rolls the shape */
        'float turn = shape.y * 6.2831 + age * (fract(shape.y * 7.0) - 0.5) * 1.8;\n' +
        'vec2 c = uv - 0.5;\n' +
        'vUv = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * c + 0.5;\n' +
        'vec4 eye = viewMatrix * vec4(at, 1.0); eye.xy += position.xy * shape.x;\n' +
        'gl_Position = projectionMatrix * eye; }',
      fragmentShader: 'uniform sampler2D first; uniform sampler2D second;\n' +
        'varying vec2 vUv; varying vec4 vLook; varying float vPick; varying float vAge;\n' +
        'void main() { vec4 t = vPick < 0.5 ? texture2D(first, vUv) : texture2D(second, vUv);\n' +
        /* eaten from the thin places inward as it ages, and shaded by its own grain */
        'float a = smoothstep(vAge * 0.35, vAge * 0.35 + 0.3, t.a);\n' +
        'float light = 0.5 + 0.7 * t.r;\n' +
        'gl_FragColor = vec4(vLook.rgb * light, vLook.a * a); }'
    });
    var mesh = new THREE.Mesh(geo, material);
    mesh.name = 'exhaust-vapour';
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    mesh.raycast = function () {};
    mesh.visible = false;
    RC.core.scene.add(mesh);
    return { geo: geo, at: at, look: look, shape: shape, age: age, mesh: mesh };
  }

  function sizeOf(w) {
    return w.s0 * (1 + 2.6 * Math.sqrt(w.age / w.life));
  }

  /* draw what the budget allows, the newest wisps first */
  function draw(level, q) {
    if (!batch) batch = build();
    if (!batch) return;
    if (!level || !live.length) {
      batch.geo.instanceCount = 0;
      batch.mesh.visible = false;
      return;
    }
    var cam = RC.camera && RC.camera.camera;
    var view = q && q.smoke ? q.smoke(SHARE, cam) : null;
    var fits = view ? view.newest(live, function (w) {
      return [w.x, w.y, w.z, sizeOf(w) * 0.5];
    }) : null;
    var n = 0;
    for (var i = 0; i < live.length; i++) {
      var w = live[i], k = w.age / w.life;
      var fit = fits ? fits[i] : 1;
      if (!fit) continue;
      var a = w.a0 * Math.min(1, w.age / 0.07) * Math.pow(1 - k, 1.4) * fit;
      if (a <= 0.002) continue;
      batch.at.setXYZ(n, w.x, w.y, w.z);
      batch.look.setXYZW(n, w.r, w.g, w.b, a);
      batch.shape.setXYZ(n, sizeOf(w), w.seed, 0);
      batch.age.setX(n, k);
      n++;
    }
    batch.geo.instanceCount = n;
    batch.mesh.visible = n > 0;
    batch.at.needsUpdate = batch.look.needsUpdate = true;
    batch.shape.needsUpdate = batch.age.needsUpdate = true;
  }

  function update(dt) {
    /* paused, the wisps hang where they are and the engine has not stopped */
    if (!(dt > 0) || RC.app && RC.app.getState() === 'pause') return;
    if (dt > 0.05) dt = 0.05;
    time += dt;
    var q = RC.effectsQuality, level = q ? q.particles : 2;
    var mesh = level ? running() : null;
    if (mesh !== car) {
      /* a swap takes the old car's wisps with it; a stop lets them fade */
      if (mesh && car) { clear(); warmth = 0; }
      car = mesh;
      marks = mesh ? cache(mesh) : [];
      wasRunning = false; prevLoad = 0; rest = 0; plume = 0; plumeAcc = 0;
    }
    if (!mesh) {
      /* shutdown or destruction: nothing new, what is out there fades */
      warmth = Math.max(0, warmth - dt / COOL_TAU);
      wasRunning = false;
      step(dt);
      draw(level, q);
      return;
    }
    warmth = Math.min(1, warmth + dt / WARM_TAU);
    var s = RC.tuningEngine ? RC.tuningEngine.state : null;
    var cs = RC.car && RC.car.state;
    load = s ? s.load : (cs && cs.throttle) || 0;
    var speed = cs ? Math.abs(cs.speed || 0) : 0;
    /* cold and slow sees the most; warmth and speed thin it out */
    var dense = (1 - 0.7 * warmth) * Math.max(0.18, 1 / (1 + speed * 0.12));
    if (!wasRunning) { plume = PLUME_T; plumePower = 1; }   /* the start */
    wasRunning = true;
    if (load > BLIP_LOAD && prevLoad < BLIP_FROM && rest <= 0) {
      plume = PLUME_T;
      plumePower = 0.55 + 0.45 * load;
      rest = BLIP_REST;
    }
    prevLoad = load;
    rest -= dt;
    /* the idle pulse, quicker and a little stronger under load */
    for (var i = 0; i < marks.length; i++) {
      var m = marks[i];
      m.every -= dt;
      if (m.every <= 0) {
        m.every = IDLE_EVERY * (0.7 + 0.6 * (0.5 + 0.5 * Math.sin(time * 2.3 + m.phase))) / (1 + 1.2 * load);
        emit(m, dense * (0.8 + 0.4 * load), 1, level, q);
      }
    }
    /* a start or a blip: a short stronger plume */
    if (plume > 0) {
      plume -= dt;
      plumeAcc += dt;
      while (plumeAcc >= PLUME_EVERY) {
        plumeAcc -= PLUME_EVERY;
        for (var j = 0; j < marks.length; j++) {
          emit(marks[j], dense * plumePower * 1.4, 1.8, level, q);
        }
      }
      if (plume <= 0) plumeAcc = 0;
    }
    step(dt);
    draw(level, q);
  }

  return {
    update: update,
    clear: clear,
    reset: reset,
    wisps: function () { return live.length; },
    outlets: function () { return marks.length; },
    warmth: function () { return warmth; },
    /* plain copies of what is out there, for tests and diagnostics */
    sample: function () {
      return live.map(function (w) {
        return { x: w.x, y: w.y, z: w.z, vx: w.vx, vy: w.vy, vz: w.vz,
          age: w.age, life: w.life, s0: w.s0, a0: w.a0, turb: w.turb,
          r: w.r, g: w.g, b: w.b };
      });
    }
  };
})();
