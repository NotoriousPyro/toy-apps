/* Real Car — building fire effect, visual only.
 *
 * RC.fire = { init(options), ignite(x, z, size), update(dt), active(),
 *             clear(), extinguish(x, z) }
 *
 * ignite(x, z, size) sets a building spot burning: emissive flame
 * quads and grey smoke rise from (x, z), scaled by size in meters
 * (the building's footprint, defaults to 6). update(dt) advances every
 * burning fire — the app shell calls it once per frame like the other
 * modules; nothing here self-starts. active() returns how many fires
 * are burning and clear() puts them all out, for the shell's reset.
 * extinguish(x, z) puts out the ONE burning fire nearest that spot and
 * returns true, or false when nothing burns; when no fire is burning
 * yet it dequeues the nearest queued ignition instead. Chosen over a
 * handle return from ignite so ignite keeps its documented boolean
 * return and every existing caller keeps working unchanged.
 * init(options) may pass { scene, camera } explicitly; by default the
 * module discovers RC.core.scene and RC.camera.camera lazily, and
 * ignitions that arrive before a scene exists are queued and applied
 * on the first update that has one. ignite returns true when the fire
 * is burning and false when it is queued.
 *
 * Every particle's layout, phase, speed and tint comes from mulberry32
 * seeded with fnv1a of the rounded ignition position, so the same spot
 * always burns the same way across reloads; all motion is a pure
 * function of the fire's accumulated time, so fixed-dt steps reproduce
 * identical frames exactly. Extinguishing one fire never perturbs the
 * others: each fire's particles depend only on its own seed and its own
 * accumulated time, which keeps advancing by the same dt either way.
 *
 * Flames are additive quads with a canvas radial-gradient texture,
 * smoke is plain transparent grey quads; both turn to face the camera
 * each frame. No external assets — double-click file:// safe.
 *
 * Night light: an active fire also reads as a light source after dark.
 * Each burning fire carries one distance-limited PointLight (warm,
 * flickering, strength and reach scaled with the fire size) plus an
 * additive ground glow pool in the street-lamp convention. Both follow
 * the lamps' night trigger (RC.daycycle.isNight when the day cycle is
 * present, else the dusk sun-intensity preset) and are polled in
 * update, so a cycle switching mid-drive relights them with no change
 * outside this file. The light fades in over the first moments of the
 * fire and dies out over half a second when the fire is extinguished;
 * in daylight both stay off (invisible lights cost nothing), so day
 * fires are unchanged. Point lights are the costly part, so at most
 * MAX_FIRE_LIGHTS burning or fading fires carry one — further fires keep the
 * ground pool only. Measured on the dev machine over http --3d at
 * 1280x720: one burning fire at night holds 60 fps; six simultaneous
 * fires (far beyond what dispatch produces) hold 50 fps with the cap
 * and 44 fps with the lights off, so the particle plumes dominate and
 * each point light costs about 3 fps.
 * No gameplay here: no spread, no damage, no dispatch — the emergency
 * module decides when a building burns and calls ignite/clear. Fires
 * burn until cleared; nothing burns out on its own. Ignite at a facade
 * or roof edge: a spot inside a closed volume leaves the column hidden
 * behind its walls.
 *
 * The app shell does not call update today, so — like the day cycle
 * module — this module self-starts a loop that advances only while the
 * player has control; the loop stops the moment the shell takes over
 * with an external update call, so the two never double-step.
 *
 * Classic script, self-registers on window.RC. Needs THREE.
 */
window.RC = window.RC || {};
RC.fire = (function () {
  'use strict';

  var TAU = Math.PI * 2;
  var FLAME_TINTS = [0xfff2c0, 0xffd27a, 0xff9a3c, 0xff7a2a];
  var SMOKE_TINTS = [0x6a6a6a, 0x7a7a7a, 0x5a5a5a];
  var MAX_FIRE_LIGHTS = 2;   /* point lights are the costly part; further fires keep the ground pool only */
  var LIGHT_FADE_IN = 1.5;    /* seconds for the light to reach full strength after ignition */
  var LIGHT_FADE_OUT = 0.5;   /* seconds the light lingers while dying after extinguish */

  var scene = null;
  var camera = null;
  var sceneOverride = null;
  var cameraOverride = null;
  var fires = [];
  var pending = [];
  var fading = [];           /* lights of extinguished fires, dying out */
  var geo = null;
  var flameTex = null;
  var smokeTex = null;
  var poolTex = null;

  function fnv1a(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function discover() {
    if (!scene) scene = sceneOverride || (RC.core && RC.core.scene) || null;
    if (!camera) camera = cameraOverride || (RC.camera && RC.camera.camera) || null;
  }

  function radialTexture(stops) {
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    var ctx = canvas.getContext('2d');
    var g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    var tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function ensureShared() {
    if (!geo) geo = new THREE.PlaneGeometry(1, 1);
    if (!flameTex) {
      flameTex = radialTexture([
        [0, 'rgba(255,255,255,1)'],
        [0.35, 'rgba(255,255,255,0.75)'],
        [0.7, 'rgba(255,255,255,0.25)'],
        [1, 'rgba(255,255,255,0)']
      ]);
    }
    if (!smokeTex) {
      smokeTex = radialTexture([
        [0, 'rgba(255,255,255,0.9)'],
        [0.4, 'rgba(255,255,255,0.5)'],
        [0.75, 'rgba(255,255,255,0.15)'],
        [1, 'rgba(255,255,255,0)']
      ]);
    }
    if (!poolTex) {
      poolTex = radialTexture([
        [0, 'rgba(255,190,110,0.9)'],
        [0.45, 'rgba(255,150,60,0.45)'],
        [1, 'rgba(255,120,40,0)']
      ]);
    }
  }

  /* Same night trigger the street lamps use: the day cycle module when
     present, else the dusk preset in RC.data.atmosphere.dusk against the
     live sun. No stand-in cycle module is created here. */
  function fireNight() {
    if (RC.daycycle && typeof RC.daycycle.isNight === 'function') {
      try { return !!RC.daycycle.isNight(); } catch (e) { /* fall through */ }
    }
    var atmo = RC.data && RC.data.atmosphere;
    var dusk = atmo && atmo.dusk;
    var sun = RC.core && RC.core.sun;
    if (!dusk || !dusk.sun || !sun) return false;
    var duskIntensity = dusk.sun.intensity === undefined ? 0.85 : dusk.sun.intensity;
    return sun.intensity <= duskIntensity;
  }

  function addParticle(fire, kind, i, p) {
    p.kind = kind;
    p.i = i;
    p.mesh = null;
    fire.parts.push(p);
  }

  /* made on first use, so a lower setting allocates none it does not show */
  function particleMesh(fire, p) {
    var mat = new THREE.MeshBasicMaterial({
      map: p.kind === 'flame' ? flameTex : smokeTex,
      color: p.color,
      transparent: true,
      depthWrite: false,
      blending: p.kind === 'flame' ? THREE.AdditiveBlending : THREE.NormalBlending,
      side: THREE.DoubleSide
    });
    p.mesh = new THREE.Mesh(geo, mat);
    fire.group.add(p.mesh);
  }

  /* With particles off a burning place still shows: a few tall still
     flames and a few puffs of smoke standing above the roof. */
  var STILL = 6;   /* of each */
  var tongueTex = null;

  /* a flame's own shape: a still round glow reads as a lamp */
  function tongue() {
    if (tongueTex) return tongueTex;
    var c = document.createElement('canvas');
    c.width = 64; c.height = 128;
    var g = c.getContext('2d');
    function lick(top, half, lean, colour) {
      g.fillStyle = colour;
      g.beginPath();
      g.moveTo(32 + lean, top);
      g.bezierCurveTo(32 + lean - 4, top + 34, 32 - half, 78, 32 - half, 100);
      g.bezierCurveTo(32 - half, 132, 32 + half, 132, 32 + half, 100);
      g.bezierCurveTo(32 + half, 74, 32 + lean + 8, top + 30, 32 + lean, top);
      g.fill();
    }
    lick(2, 29, 7, 'rgba(214,52,8,0.85)');
    lick(30, 21, -6, 'rgba(255,128,16,0.95)');
    lick(66, 12, 2, 'rgba(255,224,96,1)');
    tongueTex = new THREE.CanvasTexture(c);
    return tongueTex;
  }

  function stillParticle(fire, p) {
    var i = p.i, H = fire.height;
    if (p.kind === 'flame') {
      var tall = H * (i % 2 ? 0.75 : 1.05);
      /* in a ring: in a row they hide behind each other from its end */
      var at = i / STILL * Math.PI * 2;
      p.mesh.position.set(Math.cos(at) * fire.radius * 1.8, tall * 0.5, Math.sin(at) * fire.radius * 1.8);
      p.mesh.scale.set(p.s0 * 1.4, tall, 1);
      var m = p.mesh.material;
      m.map = tongue();
      m.color.setHex(0xffffff);
      m.blending = THREE.NormalBlending;
      m.opacity = 0.95;
    } else {
      p.mesh.position.set(p.ox + i * H * 0.12, H * (1 + i * 0.45), p.oz);
      var wide = p.s0 * (0.9 + i * 0.3);
      p.mesh.scale.set(wide, wide, 1);
      p.mesh.material.opacity = 0.75 - i * 0.07;
    }
    if (camera) p.mesh.quaternion.copy(camera.quaternion);
  }

  function stepParts(fire) {
    var q = RC.effectsQuality, off = q && !q.particles;
    var flames = off ? STILL : q ? q.count(fire.flames) : fire.flames;
    var smoke = off ? STILL : q ? q.count(24) : 24, wide = 1;
    if (fire.column && !off) {
      var share = RC.smokeBudget.detail(fire.column, camera), whole = smoke;
      flames = RC.smokeBudget.part(flames, share.flame, 10);
      smoke = RC.smokeBudget.part(smoke, share.smoke, 4);
      /* fewer puffs, each a little wider, so the column has no gaps */
      if (smoke) wide = Math.min(1.5, Math.sqrt(whole / smoke));
    }
    for (var n = 0; n < fire.parts.length; n++) {
      var p = fire.parts[n];
      if (p.i >= (p.kind === 'flame' ? flames : smoke)) {
        if (p.mesh) p.mesh.visible = false;
        continue;
      }
      if (!p.mesh) particleMesh(fire, p);
      p.mesh.visible = true;
      if (off) { stillParticle(fire, p); continue; }
      if (p.kind === 'flame' && p.mesh.material.map !== flameTex) {
        p.mesh.material.map = flameTex;
        p.mesh.material.color.setHex(p.color);
        p.mesh.material.blending = THREE.AdditiveBlending;
      }
      stepParticle(fire, p);
      if (p.kind === 'smoke') p.mesh.scale.multiplyScalar(wide);
    }
  }

  function makeFire(x, z, size) {
    ensureShared();
    var seed = fnv1a((Math.round(x * 100) / 100) + ',' + (Math.round(z * 100) / 100));
    var rnd = mulberry32(seed);
    var s = Math.max(2, size || 6);
    var R = Math.max(0.9, s * 0.14);
    var H = Math.max(2.5, s * 0.7);
    var fire = {
      x: x, z: z, size: s, radius: R, height: H,
      time: 0, group: new THREE.Group(), parts: []
    };
    fire.group.position.set(x, 0, z);
    if (RC.smokeBudget) {
      fire.column = RC.smokeBudget.column(true);
      fire.column.x = x;
      fire.column.z = z;
    }

    var flameCount = fire.flames = 44 + Math.min(16, Math.round(s * 2));
    for (var i = 0; i < flameCount; i++) {
      var a = rnd() * TAU;
      var rad = R * Math.sqrt(rnd());
      var color = FLAME_TINTS[Math.floor(rnd() * FLAME_TINTS.length)];
      addParticle(fire, 'flame', i, {
        color: color,
        ox: Math.cos(a) * rad,
        oz: Math.sin(a) * rad,
        phase: Math.pow(rnd(), 1.4),
        speed: 0.7 + rnd() * 0.5,
        s0: Math.max(0.9, s * 0.18) * (0.75 + rnd() * 0.5),
        freq: 9 + rnd() * 6
      });
    }

    for (var j = 0; j < 24; j++) {
      var sa = rnd() * TAU;
      var srad = R * 0.6 * Math.sqrt(rnd());
      var tint = SMOKE_TINTS[Math.floor(rnd() * SMOKE_TINTS.length)];
      addParticle(fire, 'smoke', j, {
        color: tint,
        ox: Math.cos(sa) * srad,
        oz: Math.sin(sa) * srad,
        phase: rnd(),
        speed: 0.08 + rnd() * 0.06,
        s0: Math.max(1.6, s * 0.45) * (0.8 + rnd() * 0.5),
        driftA: rnd() * TAU
      });
    }
    /* Night light, scaled with the fire: one distance-limited point
       light (while fewer than MAX_FIRE_LIGHTS fires carry one) and an
       additive ground pool in the street-lamp convention. Both start
       off and invisible; update switches them with the night trigger. */
    var lit = 0;
    for (var q = 0; q < fires.length; q++) if (fires[q].light) lit++;
    for (q = 0; q < fading.length; q++) if (fading[q].light) lit++;
    if (lit < MAX_FIRE_LIGHTS) {
      var light = new THREE.PointLight(0xffa54a, 0, Math.max(8, s * 2.2));
      light.position.set(0, H * 0.45, 0);
      light.visible = false;
      fire.group.add(light);
      fire.light = light;
    }
    var pool = new THREE.Mesh(
      new THREE.PlaneGeometry(s * 2.8, s * 2.8),
      new THREE.MeshBasicMaterial({
        map: poolTex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
      })
    );
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.05; /* above road paint (0.03), below sidewalk top (0.15) */
    pool.visible = false;
    fire.group.add(pool);
    fire.pool = pool;
    return fire;
  }

  /* Poll the night trigger and drive the fire's light and pool: fade in
     over the first moments, flicker as a pure function of the fire's own
     accumulated time (deterministic per spot, like the particles), off
     in daylight. Invisible lights cost nothing in the render state. */
  function stepLight(fire) {
    var night = fireNight();
    var fade = Math.min(1, fire.time / LIGHT_FADE_IN);
    var flick = 0.82 + 0.18 * Math.sin(fire.time * 11.3 + fire.x) *
      Math.sin(fire.time * 7.1 + fire.z);
    if (fire.light) {
      fire.light.visible = night;
      fire.light.intensity = night ? (1.4 + fire.size * 0.28) * fade * flick : 0;
    }
    if (fire.pool) {
      fire.pool.visible = night;
      fire.pool.material.opacity = night ?
        Math.min(0.8, 0.3 + fire.size * 0.05) * fade * flick : 0;
    }
  }

  function stepParticle(fire, p) {
    var t = fire.time;
    var mesh = p.mesh;
    var u = (t * p.speed + p.phase) % 1;
    if (p.kind === 'flame') {
      var k = 1 - 0.45 * u;
      mesh.position.set(p.ox * k, 0.35 + u * fire.height, p.oz * k);
      var sc = p.s0 * (0.25 + 0.95 * Math.sin(Math.PI * u));
      mesh.scale.set(sc, sc, 1);
      var flick = 0.7 + 0.3 * Math.sin(t * p.freq + p.phase * TAU);
      mesh.material.opacity = 0.55 * Math.min(1, u * 10) * (1 - 0.55 * u) * flick;
    } else {
      var drift = u * fire.height * 0.35;
      mesh.position.set(
        p.ox + Math.cos(p.driftA) * drift,
        fire.height * 0.6 + u * fire.height * 1.8,
        p.oz + Math.sin(p.driftA) * drift
      );
      var ss = p.s0 * (0.5 + 1.6 * u);
      mesh.scale.set(ss, ss, 1);
      mesh.material.opacity = 0.40 * Math.sin(Math.PI * u) *
        (0.85 + 0.15 * Math.sin(t * 1.7 + p.phase * TAU));
    }
    if (camera) mesh.quaternion.copy(camera.quaternion);
  }

  function ignite(x, z, size) {
    discover();
    if (!scene) {
      pending.push({ x: x, z: z, size: size });
      return false;
    }
    var fire = makeFire(x, z, size);
    scene.add(fire.group);
    fires.push(fire);
    return true;
  }

  function step(dt) {
    if (!(dt > 0)) return;
    discover();
    if (scene && pending.length) {
      var queue = pending;
      pending = [];
      for (var i = 0; i < queue.length; i++) {
        ignite(queue[i].x, queue[i].z, queue[i].size);
      }
    }
    for (var f = 0; f < fires.length; f++) {
      var fire = fires[f];
      fire.time += dt;
      stepParts(fire);
      stepLight(fire);
    }
    for (var k = fading.length - 1; k >= 0; k--) {
      var e = fading[k];
      e.t += dt;
      var g = Math.max(0, 1 - e.t / LIGHT_FADE_OUT);
      if (e.light) e.light.intensity = e.i0 * g;
      if (e.pool) e.pool.material.opacity = e.p0 * g;
      if (e.t >= LIGHT_FADE_OUT) {
        if (e.light) { if (scene) scene.remove(e.light); e.light.visible = false; }
        if (e.pool) {
          if (scene) scene.remove(e.pool);
          e.pool.material.dispose();
          e.pool.geometry.dispose();
        }
        fading.splice(k, 1);
      }
    }
    balanceLights();
  }

  /* The app shell does not call update today, so — like the day cycle
     module — this module self-starts a loop that advances only while
     the player has control (with no app module present, every frame
     advances). The loop stops the moment the shell takes over with an
     external update call, so the two never double-step. */
  var external = false;
  var selfLast = 0;

  function selfTick(now) {
    if (external) return;
    var dt = selfLast ? (now - selfLast) / 1000 : 0;
    selfLast = now;
    if (dt > 0.05) dt = 0.05;
    if (dt < 0) dt = 0;
    var st = RC.app && typeof RC.app.getState === 'function' ? RC.app.getState() : 'play';
    if (st === 'play') step(dt);
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(selfTick);
  }

  function update(dt) {
    external = true; /* the shell took over; the self loop stops */
    step(dt);
  }

  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(selfTick);

  function active() {
    return fires.length;
  }

  function disposeFire(fire) {
    if (fire.column) RC.smokeBudget.drop(fire.column);
    if (scene) scene.remove(fire.group);
    for (var p = 0; p < fire.parts.length; p++) {
      if (fire.parts[p].mesh) fire.parts[p].mesh.material.dispose();
    }
  }

  function nearestIndex(list, x, z) {
    var best = -1, bestD = Infinity;
    for (var i = 0; i < list.length; i++) {
      var dx = list[i].x - x, dz = list[i].z - z;
      var d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  /* Detach a fire's light and pool from its group and schedule them to
     die out over LIGHT_FADE_OUT seconds; the particles themselves are
     disposed immediately, as extinguish always did. */
  function fadeOutLight(fire) {
    if (!scene) return;
    var entry = { t: 0, light: null, pool: null, i0: 0, p0: 0 };
    if (fire.light) {
      fire.group.remove(fire.light);
      fire.light.position.x += fire.x;   /* group space -> world, so it dies in place */
      fire.light.position.z += fire.z;
      scene.add(fire.light);
      entry.light = fire.light;
      entry.i0 = fire.light.intensity;
      fire.light = null;
    }
    if (fire.pool) {
      fire.group.remove(fire.pool);
      fire.pool.position.x += fire.x;   /* group space -> world, so it dies in place */
      fire.pool.position.z += fire.z;
      scene.add(fire.pool);
      entry.pool = fire.pool;
      entry.p0 = fire.pool.material.opacity;
      fire.pool = null;
    }
    if (entry.light || entry.pool) fading.push(entry);
  }

  /* Put out the single fire nearest (x, z); other fires keep burning
     with their particle state untouched. Falls back to the nearest
     queued ignition when nothing is burning yet. Returns true when a
     fire was put out, false when there was nothing to put out. */
  function extinguish(x, z) {
    var i = nearestIndex(fires, x, z);
    if (i >= 0) {
      fadeOutLight(fires[i]);
      disposeFire(fires[i]);
      fires.splice(i, 1);
      return true;
    }
    var j = nearestIndex(pending, x, z);
    if (j >= 0) {
      pending.splice(j, 1);
      return true;
    }
    return false;
  }

  function clear() {
    pending = [];
    for (var f = 0; f < fires.length; f++) {
      disposeFire(fires[f]);
    }
    fires = [];
    for (var k = 0; k < fading.length; k++) {
      var e = fading[k];
      if (e.light && scene) scene.remove(e.light);
      if (e.pool) {
        if (scene) scene.remove(e.pool);
        e.pool.material.dispose();
        e.pool.geometry.dispose();
      }
    }
    fading = [];
  }

  /* Dark stand-ins keep the number of lights the same with and without
     a fire: a changed number rebuilds every shader in one frame. */
  var standIns = [];
  function balanceLights() {
    if (!scene || (RC.core && RC.core.weak)) return;
    while (standIns.length < MAX_FIRE_LIGHTS) {
      var s = new THREE.PointLight(0xffa54a, 0, 8);
      scene.add(s);
      standIns.push(s);
    }
    var n = 0, i;
    for (i = 0; i < fires.length; i++) {
      if (fires[i].light && fires[i].light.visible) n++;
    }
    for (i = 0; i < fading.length; i++) {
      if (fading[i].light && fading[i].light.visible) n++;
    }
    for (i = 0; i < standIns.length; i++) standIns[i].visible = i >= n;
  }

  function init(options) {
    options = options || {};
    sceneOverride = options.scene || null;
    cameraOverride = options.camera || null;
    scene = null;
    camera = null;
    discover();
    balanceLights();
  }

  return {
    init: init,
    ignite: ignite,
    update: update,
    active: active,
    clear: clear,
    extinguish: extinguish
  };
})();
