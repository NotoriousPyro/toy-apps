/* Real Car — car fire, explosion and burnt-out effects, visual only.
 *
 * RC.carFirefx = { init(options), ignite(target, options?),
 *                  explode(at), burnt(target, { plain }), remove(handle),
 *                  update(dt), active(), clear() }
 *
 * Self-contained asset module in the blood-splat.js pattern: ignite,
 * explode and burnt each return a handle whose group the CALLER adds
 * to the scene root; this module never adds anything to the scene
 * graph itself and never self-starts a loop. The wiring calls
 * update(dt) once per frame and clear() on a round reset. Add the
 * group to the scene root, not to the car mesh — update positions it
 * in world space every frame.
 *
 * ignite(target, options?) sets a car burning. The handle's spread (0..1,
 * options.spread) grows the flames: 0 is thick smoke alone. options.thin
 * is the pale smoke of a damaged car that is not yet on fire. target is the car's
 * Object3D or a plain { x, y, z } pose; update re-reads a moving
 * target's world position every frame, so a burning car can still
 * drive. options may pass { size } in meters (default 2, clamped to the
 * building-fire minimums). Flames are billboard quads with a canvas
 * radial-gradient texture. A low additive core lights the base of
 * the fire. Taller flames use normal blending to retain their colour
 * in daylight. Smoke is dark billboard quads — the building-fire look of
 * models/fire.js scaled to a car. A burning car carries the night
 * glow as an additive ground pool in the street-lamp convention,
 * following the lamps' night trigger. No PointLight is added:
 * introducing one mid-game recompiles every material's shader and
 * freezes the frame, so the pool carries the light.
 * Billboards turn to face RC.camera.camera when it is present.
 *
 * explode(at) returns a one-shot burst handle: a flash quad, an
 * expanding fireball core, ballistic ember quads, rising dark smoke
 * and a ground glow flash, about 2.8 s, then it disposes itself
 * inside update. at is a world pose or an Object3D (its current
 * world position is used once); the burst sits just above the road
 * and its parts are scaled up so the fireball swallows the car,
 * while the ground pool keeps its own size. The burst is neutral:
 * explode() never puts out a fire or chars a car — the caller owns
 * that handover and calls burnt() itself, right after explode() so
 * the char lands under the flash. No scene light is added for the
 * burst, so the renderer's light count never changes mid-explosion;
 * the ground pool fakes the flash. At most four bursts live at once,
 * the oldest removed first.
 *
 * remove(handle) puts out one fire or takes back one burnt state
 * early; clear() takes everything, as on a round reset.
 *
 * burnt(target) returns the burnt-out handle: it replaces the
 * target's own materials with one near-black char material per mesh
 * (originals kept, so shared car paints are never touched and
 * clear() restores everything; ground shadow blobs are left alone)
 * and adds a thin smouldering smoke wisp with ember flicker that
 * follows the target like the fire does. A plain pose target gets
 * the smoulder only. Calling burnt() again on the same target
 * returns the existing handle.
 *
 * Motion is a pure function of each handle's accumulated time; a
 * mulberry32 seed from fnv1a of the rounded start position plus a
 * serial makes fixed-dt sequences repeatable. Effect meshes never
 * block weapon rays (userData.weaponEffect, empty raycast). The unit
 * quad geometry and the canvas textures are shared for the module's
 * lifetime; each handle disposes only its own materials. No external
 * assets — double-click file:// safe.
 *
 * Classic script, self-registers on window.RC. Needs THREE. THREE and
 * DOM objects are created only inside functions.
 */
window.RC = window.RC || {};
RC.carFirefx = (function () {
  'use strict';

  var TAU = Math.PI * 2;
  var FLAME_TINTS = [0xffc04a, 0xff8a1e, 0xff5a10, 0xe03c08];
  var SMOKE_TINTS = [0x1c1a19, 0x2a2726, 0x141212];
  var MAX_LIGHTS = 0;        /* no point lights: adding one mid-game recompiles every material's shader and freezes the frame; the ground pool carries the night glow */
  var LIGHT_FADE_IN = 1.5;   /* seconds for the light to reach full strength after ignition */
  var MAX_BURSTS = 4;
  var BURST_TIME = 2.8;
  var BURST_SCALE = 2.4;     /* burst parts grow by this; the ground pool keeps its own size */
  var BURST_LIFT = 0.25;     /* burst origin just above the road, so the fireball swallows the car */
  var FLASH_TIME = 0.3;
  var POOL_TIME = 0.5;
  var GRAVITY_HALF = 2.6;

  var camera = null;
  var cameraOverride = null;
  var handles = [];
  var serial = 0;
  var quadGeo = null;
  var flameTex = null;
  var smokeTex = null;
  var poolTex = null;
  var tmpVec = null;

  /* ---------- small helpers ---------- */

  function fnv1a(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function vector(p, fallback) {
    if (!p) return fallback;
    if (typeof p.x === 'number' && typeof p.y === 'number' &&
        typeof p.z === 'number') {
      return new THREE.Vector3(p.x, p.y, p.z);
    }
    return fallback;
  }

  function posKey(p) {
    return (Math.round(p.x * 100) / 100) + ',' +
      (Math.round(p.y * 100) / 100) + ',' + (Math.round(p.z * 100) / 100);
  }

  function discover() {
    camera = cameraOverride || (RC.camera && RC.camera.camera) || camera;
    if (!tmpVec) tmpVec = new THREE.Vector3();
  }

  /* The lamps' night trigger, same convention as the street lights. */
  function nightFactor() {
    if (RC.daycycle && typeof RC.daycycle.isNight === 'function') {
      try { return !!RC.daycycle.isNight(); } catch (e) { /* fall through */ }
    }
    var atmo = RC.data && RC.data.atmosphere;
    var dusk = atmo && atmo.dusk && atmo.dusk.sun;
    var sun = RC.core && RC.core.sun;
    if (dusk && typeof dusk.intensity === 'number' && sun &&
        typeof sun.intensity === 'number') {
      return sun.intensity <= dusk.intensity;
    }
    return false;  /* no sun information: assume bright day, light off */
  }

  /* ---------- shared geometry and textures ---------- */

  function radialTex(stops) {
    var c = document.createElement('canvas');
    c.width = c.height = 128;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    for (var i = 0; i < stops.length; i++) {
      grad.addColorStop(stops[i][0], stops[i][1]);
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  function ensureShared() {
    if (quadGeo) return;
    quadGeo = new THREE.PlaneGeometry(1, 1);
    flameTex = radialTex([
      [0, 'rgba(255,255,255,1)'],
      [0.25, 'rgba(255,255,255,0.85)'],
      [0.6, 'rgba(255,255,255,0.35)'],
      [1, 'rgba(255,255,255,0)']
    ]);
    smokeTex = radialTex([
      [0, 'rgba(255,255,255,0.9)'],
      [0.5, 'rgba(255,255,255,0.5)'],
      [1, 'rgba(255,255,255,0)']
    ]);
    poolTex = radialTex([
      [0, 'rgba(255,236,190,0.95)'],
      [0.5, 'rgba(255,190,120,0.55)'],
      [1, 'rgba(255,160,80,0)']
    ]);
  }

  /* A blast's own parts take torn and billowing shapes where those are
     loaded; a steady fire keeps its soft ones. */
  function burstMap(kind, i) {
    var shapes = RC.flameTexture;
    if (!shapes) return kind === 'smoke' ? smokeTex : flameTex;
    return kind === 'smoke' ? shapes.smoke(i) : shapes.flame(i);
  }

  function quadMat(color, map, additive) {
    return new THREE.MeshBasicMaterial({
      map: map,
      color: color,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
    });
  }

  /* Additive ground disc in the street-lamp convention: radial canvas
     gradient, polygon-offset like the road paint so it never z-fights. */
  function poolMat() {
    return new THREE.MeshBasicMaterial({
      map: poolTex,
      color: 0xff903b,
      toneMapped: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4
    });
  }

  /* Flames and blasts start above the car's base. Keep their light on
     the road, just above the painted lines, even as the bonnet pitches. */
  function groundPool(pool, origin, fallbackY) {
    var y = RC.car && RC.car.groundHeight ?
      RC.car.groundHeight(origin.x, origin.z) : fallbackY;
    pool.position.y = y + 0.04 - origin.y;
  }

  function effectMesh(name, mat) {
    var mesh = new THREE.Mesh(quadGeo, mat);
    mesh.name = name;
    mesh.userData.weaponEffect = true;
    mesh.raycast = function () {};
    return mesh;
  }

  function addPart(h, kind, i, p) {
    p.kind = kind;
    p.i = i;
    p.mesh = null;
    h.parts.push(p);
  }

  /* The mesh of a part the settings ask for, made on first use; null, and
     hidden, for one they leave out. */
  function shown(h, p, n) {
    if (p.i >= n) {
      if (p.mesh) p.mesh.visible = false;
      return null;
    }
    if (!p.mesh) {
      var mat = quadMat(p.color, h.kind === 'burst' && p.kind !== 'ember' ? burstMap(p.kind, p.i) :
        p.kind === 'smoke' ? smokeTex : flameTex, !!p.additive);
      if (p.bright) mat.toneMapped = false;
      h.mats.push(mat);
      p.mesh = effectMesh(p.name, mat);
      h.group.add(p.mesh);
    }
    p.mesh.visible = true;
    return p.mesh;
  }

  function few(n) {
    return RC.effectsQuality ? RC.effectsQuality.count(n) : n;
  }

  /* its part of the detail all fires and wrecks share (smoke-budget.js) */
  function detail(h) {
    if (!h.column) return { flame: 1, smoke: 1 };
    h.column.x = h.group.position.x;
    h.column.z = h.group.position.z;
    return RC.smokeBudget.detail(h.column, camera);
  }

  function part(n, share, least) {
    return RC.smokeBudget ? RC.smokeBudget.part(n, share, least) : n;
  }

  /* fewer puffs, each a little wider, so the column has no gaps */
  function wider(n, of) { return n ? Math.min(1.5, Math.sqrt(of / n)) : 1; }

  function tint(list, rnd) {
    return list[Math.floor(rnd() * list.length)];
  }

  /* ---------- fire ---------- */

  function makeFire(target, pose, size, seed, spread, thin) {
    ensureShared();
    var rnd = mulberry32(seed);
    /* Same recipe as the building fires in models/fire.js, at car size. */
    var s = Math.max(2, size || 2);
    var R = Math.max(0.9, s * 0.14);
    var H = Math.max(2.5, s * 0.7);
    var h = {
      kind: 'fire', group: new THREE.Group(), target: target, pose: pose,
      time: 0, size: s, height: H, parts: [], mats: [], saved: [],
      light: null, pool: null, x: pose.x, z: pose.z,
      spread: spread === undefined ? 1 : spread, thin: !!thin
    };
    h.group.name = 'car-fire';
    h.group.userData.weaponEffect = true;

    var flameCount = 44 + Math.min(16, Math.round(s * 2));
    var i, a, rad;
    h.flames = flameCount;
    for (i = 0; i < flameCount; i++) {
      a = rnd() * TAU;
      rad = R * Math.sqrt(rnd());
      var color = tint(FLAME_TINTS, rnd);
      /* Keep a bright, low core at the bonnet as the taller wisps rise.
         Reuse a third of the existing quads rather than adding lights. */
      var core = i % 3 === 0;
      addPart(h, 'flame', i, {
        name: 'car-fire-flame',
        color: core ? 0xff821a : color,
        additive: core,
        bright: core,
        core: core,
        ox: Math.cos(a) * rad,
        oz: Math.sin(a) * rad,
        phase: Math.pow(rnd(), 1.4),
        speed: 0.7 + rnd() * 0.5,
        s0: Math.max(0.9, s * 0.18) * (0.75 + rnd() * 0.5),
        freq: 9 + rnd() * 6
      });
    }
    for (i = 0; i < 12; i++) {
      a = rnd() * TAU;
      rad = R * 0.6 * Math.sqrt(rnd());
      addPart(h, 'smoke', i, {
        name: 'car-fire-smoke',
        color: tint(SMOKE_TINTS, rnd),
        ox: Math.cos(a) * rad,
        oz: Math.sin(a) * rad,
        phase: rnd(),
        speed: 0.08 + rnd() * 0.06,
        s0: Math.max(1.6, s * 0.45) * (0.8 + rnd() * 0.5),
        driftA: rnd() * TAU
      });
    }

    /* Night glow, scaled with the fire: an additive ground pool in
       the street-lamp convention (MAX_LIGHTS is 0, so no point light
       is ever added - adding one mid-game freezes the frame). Starts
       off and invisible; update switches it with the night trigger. */
    var lit = 0;
    for (var q = 0; q < handles.length; q++) if (handles[q].light) lit++;
    if (lit < MAX_LIGHTS) {
      var light = new THREE.PointLight(0xffa54a, 0, Math.max(8, s * 2.2));
      light.position.set(0, h.height * 0.45, 0);
      light.visible = false;
      h.group.add(light);
      h.light = light;
    }
    var pool = effectMesh('car-fire-pool', poolMat());
    pool.rotation.x = -Math.PI / 2;
    pool.scale.set(s * 3.5, s * 3.5, 1);
    pool.visible = false;
    h.mats.push(pool.material);
    h.group.add(pool);
    h.pool = pool;

    if (RC.smokeBudget) h.column = RC.smokeBudget.column(true);
    stepFire(h);
    return h;
  }

  function stepPart(h, p) {
    var t = h.time;
    var mesh = p.mesh;
    var u = (t * p.speed + p.phase) % 1;
    if (p.kind === 'flame') {
      var k = 1 - 0.45 * u;
      mesh.position.set(p.ox * k, 0.35 + u * h.height * (p.core ? 0.36 : 1), p.oz * k);
      var sc = p.s0 * (0.25 + 0.95 * Math.sin(Math.PI * u));
      mesh.scale.set(sc * 0.72, sc * 1.45, 1);
      var flick = 0.7 + 0.3 * Math.sin(t * p.freq + p.phase * TAU);
      mesh.material.opacity = (p.core ? 0.95 : 0.55) * Math.min(1, u * 10) * (1 - 0.55 * u) * flick;
    } else {
      var drift = u * h.height * 0.35;
      mesh.position.set(
        p.ox + Math.cos(p.driftA) * drift,
        h.height * 0.6 + u * h.height * 1.8,
        p.oz + Math.sin(p.driftA) * drift
      );
      var ss = p.s0 * (0.5 + 1.6 * u);
      mesh.scale.set(ss, ss, 1);
      /* before the flames the smoke is all there is to see: thicker */
      var thick = h.thin ? 0.3 : 0.4 + 0.35 * (1 - h.spread);
      if (h.thin) mesh.scale.set(ss * 0.45, ss * 0.45, 1);
      mesh.material.opacity = thick * Math.sin(Math.PI * u) *
        (0.85 + 0.15 * Math.sin(t * 1.7 + p.phase * TAU));
    }
    if (camera) mesh.quaternion.copy(camera.quaternion);
  }

  function stepLight(h) {
    var night = nightFactor();
    var fade = Math.min(1, h.time / LIGHT_FADE_IN);
    var flick = 0.82 + 0.18 * Math.sin(h.time * 11.3 + h.x) *
      Math.sin(h.time * 7.1 + h.z);
    if (h.light) {
      h.light.visible = night;
      h.light.intensity = night ? (1.4 + h.size * 0.28) * fade * flick : 0;
    }
    night = night && h.spread > 0;
    if (h.pool) {
      h.pool.visible = night;
      if (night) groundPool(h.pool, h.group.position, h.pose.y);
      h.pool.material.opacity = night ?
        Math.min(0.9, 0.65 + h.size * 0.05) * fade * flick : 0;
    }
  }

  function stepFire(h) {
    if (h.target) {
      h.target.getWorldPosition(tmpVec);
      h.group.position.copy(tmpVec);
      /* from the bonnet (cars face -Z), not from under the roof */
      if (h.target.isObject3D) {
        h.group.position.add(tmpVec.set(0, 0.45, -1.5).applyQuaternion(h.target.quaternion));
      }
    } else if (h.pose) {
      h.group.position.copy(h.pose);
    }
    /* With particles off a burning car still shows three still puffs of
       smoke, and three still flames once it is alight. */
    var off = RC.effectsQuality && !RC.effectsQuality.particles;
    var share = detail(h), puffs = part(few(12), share.smoke, 3), wide = wider(puffs, few(12));
    for (var i = 0; i < h.parts.length; i++) {
      var p = h.parts[i];
      var flame = p.kind === 'flame';
      var n = off ? 3 : flame ? part(few(h.flames), share.flame, 8) : puffs;
      if (flame) n = h.spread > 0 ? Math.max(3, Math.ceil(n * h.spread)) : 0;
      var mesh = shown(h, p, n);
      if (!mesh) continue;
      if (h.thin && !flame) mesh.material.color.setHex(0x9a9a9a);
      if (!off) {
        stepPart(h, p);
        mesh.scale.multiplyScalar(flame ? 0.5 + 0.5 * h.spread : wide);
        continue;
      }
      if (!flame) {
        mesh.position.set((p.i - 1) * 0.3, 0.9 + p.i * 0.7, 0);
        var puff = (h.thin ? 0.5 : 1) * (0.9 + p.i * 0.35);
        mesh.scale.set(puff, puff, 1);
        mesh.material.opacity = h.thin ? 0.45 : 0.7;
        if (camera) mesh.quaternion.copy(camera.quaternion);
        continue;
      }
      mesh.position.set((p.i - 1) * p.s0 * 0.4, p.s0 * 0.5, 0);
      mesh.scale.set(p.s0 * 0.72, p.s0 * 1.45, 1);
      mesh.material.opacity = p.core ? 0.95 : 0.7;
      if (camera) mesh.quaternion.copy(camera.quaternion);
    }
    stepLight(h);
  }

  /* ---------- explosion burst ---------- */

  function makeBurst(pos, seed) {
    ensureShared();
    var rnd = mulberry32(seed);
    var h = {
      kind: 'burst', group: new THREE.Group(), time: 0, dur: BURST_TIME,
      parts: [], mats: [], saved: [], flash: null, pool: null
    };
    h.group.name = 'car-explosion';
    h.group.userData.weaponEffect = true;
    h.group.position.copy(pos);

    var fmat = quadMat(0xffe2a0, burstMap('flame', 0), true);
    var flash = effectMesh('car-explosion-flash', fmat);
    h.mats.push(fmat);
    h.group.add(flash);
    h.flash = flash;

    var i, a, up, rad, speed;
    for (i = 0; i < 18; i++) {
      a = rnd() * TAU;
      up = 0.25 + rnd() * 0.75;
      rad = Math.sqrt(Math.max(0, 1 - up * up));
      speed = 2 + rnd() * 3;
      addPart(h, 'ember', i, {
        name: 'car-explosion-ember', color: tint(FLAME_TINTS, rnd),
        ox: (rnd() - 0.5) * 0.3, oy: 0.4 + rnd() * 0.5, oz: (rnd() - 0.5) * 0.3,
        vx: Math.cos(a) * rad * speed, vy: up * speed, vz: Math.sin(a) * rad * speed,
        s0: 0.3 + rnd() * 0.4, life: 0.4 + rnd() * 0.5, spin: rnd() * TAU
      });
    }
    /* tongues of flame torn outward, each its own way; the first few burn
       white for an instant */
    var CORE_TINTS = [0xff9a2a, 0xff6a12, 0xe0480a];
    for (i = 0; i < 12; i++) {
      a = i / 12 * TAU + rnd() * 0.6;
      rad = 0.5 * Math.sqrt(rnd());
      var bright = i < 4;
      speed = bright ? 0.3 + rnd() * 0.5 : 0.8 + rnd() * 1.8;
      addPart(h, 'core', i, {
        name: 'car-explosion-core', color: bright ? 0xffc860 : CORE_TINTS[i % CORE_TINTS.length],
        additive: bright,
        ox: Math.cos(a) * rad, oy: 0.3 + rnd() * 0.5, oz: Math.sin(a) * rad,
        vx: Math.cos(a) * speed, vy: 0.3 + rnd() * 1.6, vz: Math.sin(a) * speed,
        s0: bright ? 0.7 + rnd() * 0.3 : 0.5 + rnd() * 0.7, spin: rnd() * TAU,
        life: bright ? 0.18 + rnd() * 0.12 : 0.55 + rnd() * 0.65
      });
    }
    for (i = 0; i < 16; i++) {
      a = rnd() * TAU;
      rad = 0.55 * Math.sqrt(rnd());
      addPart(h, 'smoke', i, {
        name: 'car-explosion-smoke', color: tint(SMOKE_TINTS, rnd),
        ox: Math.cos(a) * rad, oy: 0.5 + rnd() * 0.4, oz: Math.sin(a) * rad,
        vx: Math.cos(a) * (0.3 + rnd() * 0.8), vy: 0.5 + rnd() * 0.6,
        vz: Math.sin(a) * (0.3 + rnd() * 0.8),
        s0: 0.7 + rnd() * 0.5, delay: 0.3 + rnd() * 0.3
      });
    }

    /* Scale the parts, not the group: the ground pool keeps its own
       size, so its glow cannot lift through the car body. Vertical
       offsets stay at car scale so the fireball sits on the car. */
    for (i = 0; i < h.parts.length; i++) {
      var p = h.parts[i];
      p.ox *= BURST_SCALE; p.oz *= BURST_SCALE;
      p.s0 *= BURST_SCALE;
      /* only the sparks fly further; fireball and smoke keep car-scale
         velocities so the blast stays one explosion at the wreck */
      if (p.kind === 'ember') {
        p.vx *= BURST_SCALE; p.vy *= BURST_SCALE; p.vz *= BURST_SCALE;
      }
    }

    var pool = effectMesh('car-explosion-pool', poolMat());
    pool.rotation.x = -Math.PI / 2;
    groundPool(pool, pos, pos.y - BURST_LIFT);
    h.mats.push(pool.material);
    h.group.add(pool);
    h.pool = pool;

    stepBurst(h);
    return h;
  }

  function stepBurst(h) {
    var t = h.time;
    var fl = Math.max(0, 1 - t / FLASH_TIME);
    h.flash.visible = fl > 0;
    var fs = (1.0 + (1 - fl) * 3.5) * BURST_SCALE;
    h.flash.scale.set(fs, fs, 1);
    h.flash.material.opacity = 0.55 * fl;
    if (camera) h.flash.quaternion.copy(camera.quaternion);

    for (var i = 0; i < h.parts.length; i++) {
      var p = h.parts[i];
      /* flame is not a particle: a blast keeps some with those off */
      var mesh = shown(h, p, p.kind === 'core' ? Math.max(5, few(12)) : few(p.kind === 'ember' ? 18 : 16));
      if (!mesh) continue;
      if (p.kind === 'ember') {
        var u = Math.min(1, t / p.life);
        mesh.visible = t < p.life;
        mesh.position.set(
          p.ox + p.vx * t,
          p.oy + p.vy * t - GRAVITY_HALF * BURST_SCALE * t * t,
          p.oz + p.vz * t
        );
        var sc = p.s0 * (1 + 1.6 * u);
        mesh.scale.set(sc, sc, 1);
        mesh.material.opacity = 0.9 * (1 - u) *
          (0.75 + 0.25 * Math.sin(t * 20 + p.spin));
        if (camera) mesh.quaternion.copy(camera.quaternion);
      } else if (p.kind === 'core') {
        var uc = Math.min(1, t / p.life);
        mesh.visible = t < p.life;
        /* fast out of the blast, then the air stops it */
        var go = (1 - Math.exp(-3 * t)) / 1.5;
        mesh.position.set(p.ox + p.vx * go, p.oy + p.vy * go, p.oz + p.vz * go);
        var cs = p.s0 * (1 + 1.6 * Math.sqrt(uc));
        mesh.scale.set(cs, cs, 1);
        mesh.material.opacity = (p.additive ? 0.5 : 0.95) * (1 - uc * uc);
        /* orange flame darkens to soot as it burns out */
        if (!p.additive) mesh.material.color.setHex(p.color).multiplyScalar(1 - 0.8 * uc * uc);
        if (camera) {
          mesh.quaternion.copy(camera.quaternion);
          mesh.rotateZ(p.spin + t * (p.spin - Math.PI) * 0.7);
        }
      } else {
        var t2 = t - p.delay;
        mesh.visible = t2 > 0;
        if (t2 <= 0) continue;
        var u2 = Math.min(1, t2 / (h.dur - p.delay));
        mesh.position.set(p.ox + p.vx * t2, p.oy + p.vy * t2, p.oz + p.vz * t2);
        var ss = p.s0 * (0.6 + 2.2 * u2);
        mesh.scale.set(ss, ss, 1);
        mesh.material.opacity = 0.95 * Math.min(1, u2 * 6) * (1 - u2);
        if (camera) {
          mesh.quaternion.copy(camera.quaternion);
          mesh.rotateZ(p.i * 2.4 + t2 * (p.i % 2 ? 0.5 : -0.5));       /* it rolls */
        }
      }
    }

    /* Draw the blast in front of the wreck: move flash, fireball and smoke
       towards the viewer, or the near half of the car cuts through them. */
    if (camera) {
      tmpVec.copy(camera.position).sub(h.group.position);
      var pull = Math.min(3, tmpVec.length() * 0.4);
      tmpVec.setLength(pull);
      h.flash.position.set(tmpVec.x, 0.8 + tmpVec.y, tmpVec.z);
      for (var j = 0; j < h.parts.length; j++) {
        var q = h.parts[j];
        if (q.kind !== 'ember' && q.mesh) q.mesh.position.add(tmpVec);
      }
    }

    var pl = Math.max(0, 1 - t / POOL_TIME);
    h.pool.visible = pl > 0;
    var ps = 1 + (1 - pl) * 4;
    h.pool.scale.set(ps, ps, 1);
    h.pool.material.opacity = 0.5 * pl;
  }

  /* ---------- burnt-out state ---------- */

  /* plain: the charred paint alone, with no smoke or embers */
  function makeBurnt(target, pose, seed, plain) {
    ensureShared();
    var rnd = mulberry32(seed);
    var h = {
      kind: 'burnt', group: new THREE.Group(), target: target, pose: pose,
      time: 0, parts: [], mats: [], saved: [], x: pose.x, z: pose.z
    };
    h.group.name = 'car-burnt';
    h.group.userData.weaponEffect = true;

    /* Char the target's own materials: one near-black material per
       mesh, originals kept, so shared car paints are never touched
       and clear() restores everything. Ground shadow blobs are left
       alone - a charred shadow square on the road reads as a bug. */
    if (target && typeof target.traverse === 'function') {
      target.traverse(function (o) {
        if (!o.isMesh || !o.material) return;
        if (o.name.indexOf('contact-shadow') >= 0) return;
        var mats = Array.isArray(o.material) ? o.material : [o.material];
        var clones = [];
        var touched = false;
        for (var i = 0; i < mats.length; i++) {
          var m = mats[i];
          if (!m || !m.color) { clones.push(m); continue; }
          var c = new THREE.MeshStandardMaterial({ color: 0x15120f, roughness: 1, side: m.side });
          clones.push(c);
          h.mats.push(c);
          touched = true;
        }
        if (touched) {
          h.saved.push({ mesh: o, original: o.material });
          o.material = Array.isArray(o.material) ? clones : clones[0];
        }
      });
    }

    if (plain) return h;

    var i, a, rad;
    for (i = 0; i < 4; i++) {
      a = rnd() * TAU;
      rad = 0.5 * Math.sqrt(rnd());
      addPart(h, 'smoke', i, {
        name: 'car-burnt-smoke', color: tint(SMOKE_TINTS, rnd),
        ox: Math.cos(a) * rad,
        oz: Math.sin(a) * rad,
        phase: rnd(),
        speed: 0.10 + rnd() * 0.05,
        s0: 0.5 + rnd() * 0.3,
        driftA: rnd() * TAU
      });
    }
    for (i = 0; i < 2; i++) {
      a = rnd() * TAU;
      rad = 0.3 * Math.sqrt(rnd());
      addPart(h, 'ember', i, {
        name: 'car-burnt-ember', color: 0xff7a2a, additive: true,
        ox: Math.cos(a) * rad,
        oz: Math.sin(a) * rad,
        phase: rnd(),
        freq: 5 + rnd() * 4,
        s0: 0.15 + rnd() * 0.1
      });
    }

    if (RC.smokeBudget) h.column = RC.smokeBudget.column(false);
    stepBurnt(h);
    return h;
  }

  function stepBurnt(h) {
    var t = h.time;
    if (h.target) {
      h.target.getWorldPosition(tmpVec);
      h.group.position.copy(tmpVec);
    } else if (h.pose) {
      h.group.position.copy(h.pose);
    }
    var share = detail(h);
    for (var i = 0; i < h.parts.length; i++) {
      var p = h.parts[i];
      var mesh = shown(h, p, p.kind === 'smoke' ? part(few(4), share.smoke, 1) : part(few(2), share.flame, 1));
      if (!mesh) continue;
      var u = (t * p.speed + p.phase) % 1;
      if (p.kind === 'smoke') {
        var drift = u * 1.4;
        mesh.position.set(
          p.ox + Math.cos(p.driftA) * drift,
          0.25 + u * 1.1,
          p.oz + Math.sin(p.driftA) * drift
        );
        var ss = p.s0 * (0.5 + 1.4 * u);
        mesh.scale.set(ss, ss, 1);
        mesh.material.opacity = 0.28 * Math.sin(Math.PI * u);
      } else {
        var flick = 0.55 + 0.45 * Math.sin(t * p.freq + p.phase * TAU);
        mesh.position.set(p.ox, 0.12 + 0.05 * Math.sin(t * 3 + p.phase * TAU), p.oz);
        var es = p.s0 * (0.7 + 0.5 * flick);
        mesh.scale.set(es, es, 1);
        mesh.material.opacity = 0.7 * flick;
      }
      if (camera) mesh.quaternion.copy(camera.quaternion);
    }
  }

  /* ---------- handle lifecycle ---------- */

  function disposeHandle(h) {
    if (h.column) RC.smokeBudget.drop(h.column);
    if (h.group.parent) h.group.parent.remove(h.group);
    if (h.light && typeof h.light.dispose === 'function') h.light.dispose();
    for (var i = 0; i < h.saved.length; i++) {
      h.saved[i].mesh.material = h.saved[i].original;
    }
    h.saved.length = 0;
    for (i = 0; i < h.mats.length; i++) h.mats[i].dispose();
    h.mats.length = 0;
    h.parts.length = 0;
  }

  function targetInfo(target) {
    if (!target) return null;
    if (typeof target.getWorldPosition === 'function') {
      var p = target.getWorldPosition(new THREE.Vector3());
      return { object: target, pose: p, key: posKey(p) };
    }
    var v = vector(target, null);
    if (!v) return null;
    return { object: null, pose: v, key: posKey(v) };
  }

  function nextSeed(key) {
    serial += 1;
    return (fnv1a(key) + Math.imul(serial, 0x9e3779b1)) >>> 0;
  }

  /* ---------- public API ---------- */

  function init(options) {
    options = options || {};
    cameraOverride = options.camera || null;
    camera = cameraOverride;
    clear();
  }

  function ignite(target, options) {
    options = options || {};
    discover();
    var t = targetInfo(target);
    if (!t) return null;
    var h = makeFire(t.object, t.pose, options.size, nextSeed(t.key), options.spread, options.thin);
    handles.push(h);
    return h;
  }

  function explode(at) {
    discover();
    var p = null;
    if (at && typeof at.getWorldPosition === 'function') {
      p = at.getWorldPosition(new THREE.Vector3());
    } else {
      p = vector(at, null);
    }
    if (!p) return null;
    p.y += BURST_LIFT;
    var h = makeBurst(p, nextSeed(posKey(p)));
    handles.push(h);
    var live = [];
    for (var i = 0; i < handles.length; i++) {
      if (handles[i].kind === 'burst') live.push(handles[i]);
    }
    while (live.length > MAX_BURSTS) {
      var old = live.shift();
      disposeHandle(old);
      handles.splice(handles.indexOf(old), 1);
    }
    return h;
  }

  function burnt(target, options) {
    for (var b = 0; b < handles.length; b++) {
      if (handles[b].kind === 'burnt' && handles[b].target && handles[b].target === target) return handles[b];
    }
    discover();
    var t = targetInfo(target);
    if (!t) return null;
    var h = makeBurnt(t.object, t.pose, nextSeed(t.key), options && options.plain);
    handles.push(h);
    return h;
  }

  function remove(handle) {
    var i = handles.indexOf(handle);
    if (i < 0) return false;
    disposeHandle(handle);
    handles.splice(i, 1);
    return true;
  }

  /* Screen-edge harm flash for a player caught in a blast: the damage
     vignette red edge as a DOM overlay (the arrest module's technique),
     fading inside update. Visual only, like every effect here. */
  var blastEdge = null, blastEdgeT = 0, blastEdgePeak = 0;
  var BLAST_EDGE_DUR = 2.2;   /* s the red edge fades over */
  function playerBlastFlash(intensity) {
    if (!(intensity > 0) || typeof document === 'undefined') return;
    if (!RC.damageVignette || typeof RC.damageVignette.texture !== 'function') return;
    if (!blastEdge) {
      blastEdge = RC.damageVignette.texture().image;
      blastEdge.id = 'blast-vignette';
      blastEdge.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;' +
        'opacity:0;pointer-events:none;z-index:30';
      document.body.appendChild(blastEdge);
    }
    blastEdgePeak = Math.max(blastEdgePeak, Math.min(1, intensity));
    blastEdgeT = BLAST_EDGE_DUR;
  }

  function update(dt) {
    discover();
    if (!(dt > 0)) return;
    if (blastEdgeT > 0) {
      blastEdgeT = Math.max(0, blastEdgeT - dt);
      if (blastEdge) {
        blastEdge.style.opacity = String(blastEdgePeak *
          Math.min(1, blastEdgeT / (BLAST_EDGE_DUR * 0.75)));
      }
      if (blastEdgeT === 0) blastEdgePeak = 0;
    }
    for (var i = handles.length - 1; i >= 0; i--) {
      var h = handles[i];
      h.time += dt;
      if (h.kind === 'fire') {
        stepFire(h);
      } else if (h.kind === 'burnt') {
        stepBurnt(h);
      } else {
        stepBurst(h);
        if (h.time >= h.dur) {
          disposeHandle(h);
          handles.splice(i, 1);
        }
      }
    }
  }

  function active() {
    return handles.length;
  }

  function clear() {
    for (var i = 0; i < handles.length; i++) disposeHandle(handles[i]);
    handles.length = 0;
    blastEdgeT = 0;
    blastEdgePeak = 0;
    if (blastEdge) blastEdge.style.opacity = '0';
  }

  return {
    init: init,
    ignite: ignite,
    explode: explode,
    burnt: burnt,
    remove: remove,
    update: update,
    active: active,
    clear: clear,
    playerBlastFlash: playerBlastFlash
  };
})();
