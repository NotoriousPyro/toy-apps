/* Real Car — day cycle: day, warm evening, night, and back.
 *
 * RC.daycycle = { init(), update(dt), stateAt(seconds), time(),
 *   phase: { name, from, to, blend }, isNight() }
 *
 * The cycle runs day -> evening -> night -> day on a fixed timeline from
 * RC.data.atmosphere.daycycle.cycle (hold seconds per state plus one
 * transition length; every neighbor pair blends over the transition so
 * nothing pops). The day state is the flat keys of RC.data.atmosphere,
 * evening is its .dusk preset, night is its .night preset. The clock
 * starts at round start: it advances only while the app state is 'play'
 * (the player has control), from t=0 — the start of the day hold — so
 * menu, intro, pause, overlay and first-play controls-screen dwell never
 * advance it and every round begins in the same documented phase;
 * reloads stay deterministic.
 * stateAt(seconds) is the pure timeline function. With no app module
 * present to read the state from, every frame advances as before.
 *
 * Each frame the module applies the blended state to the exported scene
 * interfaces: sun color and intensity (and position, best effort — see
 * below), fog color/near/far, the scene background, the hemisphere
 * light, and the sky dome gradient (found by name 'sky', its canvas
 * gradient regenerated when the blended colors change). Transitions
 * lerp every channel, so evening warms and darkens smoothly into night.
 *
 * Weather: RC.weather.update(clock) gives the spell at this moment, and it
 * is laid over the light of the hour: less sun, a greyer sky, and fog only as
 * the weather has it. Load this script after the weather script.
 *
 * Sun height: the world module repositions the sun from its own fixed
 * direction every frame, so this module writes the blended position too
 * and whichever writer runs later in the frame wins. A shared direction
 * input in the world module would make the low evening sun
 * authoritative; until then the color, intensity, sky, fog and ambient
 * carry the time of day and the angle stays at the daylight elevation
 * whenever the world module writes last.
 *
 * isNight() is true when the night state carries at least half the
 * blend — the seam street lamps and headlights consume, with the dusk
 * preset as their fallback until this module is present.
 *
 * update(dt) is exported for the shell; the self-started loop stops
 * advancing the clock once update is called externally, so the two
 * never double-step. init() is idempotent.
 *
 * Classic script, self-registers on window.RC. Needs THREE.
 */
window.RC = window.RC || {};
RC.daycycle = (function () {
  'use strict';

  var clock = 0;
  var started = false;
  var external = false;
  var last = 0;
  var scene = null;
  var sun = null;
  var hemi = null;
  var skyDome = null;
  var skyTop = null;
  var skyHorizon = null;
  var phase = { name: 'day', from: 'day', to: 'day', blend: 0 };
  var SUN_DIST = 140; /* mirrors the world module's sun distance */

  function data() {
    return (RC.data && RC.data.atmosphere) || null;
  }

  function cycle() {
    var atmo = data();
    var c = atmo && atmo.daycycle && atmo.daycycle.cycle;
    return c || { day: 90, evening: 45, night: 60, transition: 15 };
  }

  function hexToRgb(hex) {
    var n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgbToHex(c) {
    var h = '#';
    for (var i = 0; i < 3; i++) {
      var v = Math.max(0, Math.min(255, Math.round(c[i]))).toString(16);
      h += v.length < 2 ? '0' + v : v;
    }
    return h;
  }

  function lerp(a, b, t) { return a + (b - a) * t; }

  function lerpColor(a, b, t) {
    var ca = hexToRgb(a), cb = hexToRgb(b);
    return rgbToHex([lerp(ca[0], cb[0], t), lerp(ca[1], cb[1], t), lerp(ca[2], cb[2], t)]);
  }

  /* The three time-of-day states, in cycle order. */
  function states() {
    var atmo = data() || {};
    return [
      { name: 'day', exposure: atmo.exposure, sun: atmo.sun, fog: atmo.fog,
        ambient: atmo.ambient, sky: atmo.sky },
      { name: 'evening', exposure: atmo.dusk && atmo.dusk.exposure, sun: atmo.dusk && atmo.dusk.sun, fog: atmo.dusk && atmo.dusk.fog,
        ambient: atmo.dusk && atmo.dusk.ambient, sky: atmo.dusk && atmo.dusk.sky },
      { name: 'night', exposure: atmo.night && atmo.night.exposure, sun: atmo.night && atmo.night.sun, fog: atmo.night && atmo.night.fog,
        ambient: atmo.night && atmo.night.ambient, sky: atmo.night && atmo.night.sky }
    ];
  }

  /* Pure timeline: hold each state, blend over each transition, wrap. */
  function stateAt(t) {
    var c = cycle();
    var tr = c.transition;
    var legs = [
      { name: 'day', hold: c.day },
      { name: 'evening', hold: c.evening },
      { name: 'night', hold: c.night }
    ];
    var total = 0;
    for (var i = 0; i < legs.length; i++) total += legs[i].hold + tr;
    var x = ((t % total) + total) % total;
    for (var j = 0; j < legs.length; j++) {
      var next = legs[(j + 1) % legs.length];
      if (x < legs[j].hold) {
        return { name: legs[j].name, from: legs[j].name, to: legs[j].name, blend: 0 };
      }
      x -= legs[j].hold;
      if (x < tr) {
        return { name: next.name, from: legs[j].name, to: next.name, blend: x / tr };
      }
      x -= tr;
    }
    return { name: 'day', from: 'day', to: 'day', blend: 0 };
  }

  function stateByName(name) {
    var list = states();
    for (var i = 0; i < list.length; i++) {
      if (list[i].name === name) return list[i];
    }
    return list[0];
  }

  function blendClouds(a, b, k) {
    if (!a || !b) return null;
    return {
      light: lerpColor(a.light, b.light, k),
      shade: lerpColor(a.shade, b.shade, k),
      amount: lerp(a.amount, b.amount, k)
    };
  }

  function blendState(a, b, k) {
    return {
      exposure: lerp(a.exposure || 1, b.exposure || 1, k),
      sun: {
        azimuthDeg: lerp(a.sun.azimuthDeg, b.sun.azimuthDeg, k),
        elevationDeg: lerp(a.sun.elevationDeg, b.sun.elevationDeg, k),
        intensity: lerp(a.sun.intensity, b.sun.intensity, k),
        color: lerpColor(a.sun.color, b.sun.color, k)
      },
      fog: {
        color: lerpColor(a.fog.color, b.fog.color, k),
        near: lerp(a.fog.near, b.fog.near, k),
        far: lerp(a.fog.far, b.fog.far, k)
      },
      ambient: {
        color: lerpColor(a.ambient.color, b.ambient.color, k),
        /* presets without a groundColor fall back to their sky color */
        groundColor: lerpColor(a.ambient.groundColor || a.ambient.color,
          b.ambient.groundColor || b.ambient.color, k),
        intensity: lerp(a.ambient.intensity, b.ambient.intensity, k)
      },
      sky: {
        topColor: lerpColor(a.sky.topColor, b.sky.topColor, k),
        horizonColor: lerpColor(a.sky.horizonColor, b.sky.horizonColor, k),
        clouds: blendClouds(a.sky.clouds, b.sky.clouds, k)
      }
    };
  }

  /* the colour an overcast sky takes from the one that is there */
  function grey(hex, k) {
    var c = hexToRgb(hex);
    var l = (c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15) * 0.9;
    return rgbToHex([lerp(c[0], l, k), lerp(c[1], l, k), lerp(c[2], l, k)]);
  }

  function discover() {
    if (!scene && RC.core && RC.core.scene) scene = RC.core.scene;
    if (!sun && RC.core && RC.core.sun) sun = RC.core.sun;
    if (scene && !hemi) {
      scene.traverse(function (o) {
        if (o.isHemisphereLight && !hemi) hemi = o;
      });
    }
    if (scene && !skyDome && typeof scene.getObjectByName === 'function') {
      skyDome = scene.getObjectByName('sky') || null;
    }
    return scene && sun;
  }

  function applySky(top, horizon) {
    if (!skyDome || !skyDome.material) return;
    /* r152 applies fog AFTER tone mapping, in output color space, so a
       fogged surface renders its fog color raw while this sky dome was
       tone-mapped - same hex, different pixel, and a hard horizon edge
       in full fog. Rendering the dome un-tone-mapped makes the sky show
       its palette colors raw too, so sky horizon and fog color (which
       share a hex in every atmosphere preset) render identically and
       distant geometry dissolves into the sky with no seam. */
    skyDome.material.toneMapped = false;
    if (skyTop === top && skyHorizon === horizon) return;
    skyTop = top;
    skyHorizon = horizon;
    var canvas = document.createElement('canvas');
    canvas.width = 4;
    canvas.height = 256;
    var g = canvas.getContext('2d');
    var grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, top);
    grad.addColorStop(0.45, horizon);
    grad.addColorStop(1, horizon);
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 256);
    var tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    var old = skyDome.material.map;
    skyDome.material.map = tex;
    skyDome.material.needsUpdate = true;
    if (old && old.dispose) old.dispose();
  }

  /* written only when the hour changes it, so that a flash which raises it
     for a moment (warhead-effects.js) is not undone under its hand */
  var exposure = null;
  function applyExposure(value) {
    var renderer = RC.core && RC.core.renderer;
    if (!renderer || value === exposure) return;
    exposure = value;
    renderer.toneMappingExposure = value;
  }

  function apply(s) {
    if (!discover()) return false;
    applyExposure(s.exposure);
    var weather = RC.weather && RC.weather.update(clock);
    var overcast = weather ? Math.round(weather.overcast * 32) / 32 : 0;
    var gloom = RC.stormEffects ? RC.stormEffects.gloom() : 0;
    var flash = RC.stormEffects ? RC.stormEffects.glow() : 0;
    var sunIntensity = s.sun.intensity * (weather ? weather.sun : 1);
    var sunColor = grey(s.sun.color, overcast);
    /* thunder cloud is darker than rain cloud */
    var dark = Math.round(gloom * 32) / 32;
    var top = lerpColor(grey(s.sky.topColor, overcast), '#000000', 0.4 * dark);
    var horizon = lerpColor(grey(s.sky.horizonColor, overcast), '#000000', 0.3 * dark);
    if (sun) {
      sun.color.setStyle(sunColor);
      sun.intensity = sunIntensity;
      /* best-effort height: the world module may rewrite the position
         from its own fixed direction later in the frame */
      var az = s.sun.azimuthDeg * Math.PI / 180;
      var el = s.sun.elevationDeg * Math.PI / 180;
      var dx = Math.sin(az) * Math.cos(el);
      var dy = Math.sin(el);
      var dz = -Math.cos(az) * Math.cos(el);
      var p = (RC.car && RC.car.state && RC.car.state.pos) || { x: 0, y: 0, z: 0 };
      sun.position.set(p.x + dx * SUN_DIST, p.y + dy * SUN_DIST, p.z + dz * SUN_DIST);
      if (sun.target) {
        sun.target.position.set(p.x, 0, p.z);
        sun.target.updateMatrixWorld();
      }
    }
    if (scene) {
      if (scene.fog) {
        /* the fog takes the horizon's colour, so that the two join */
        scene.fog.color.setStyle(horizon);
        scene.fog.near = weather ? weather.fog.near : s.fog.near;
        scene.fog.far = weather ? weather.fog.far : s.fog.far;
      }
      if (scene.background && scene.background.setStyle) {
        scene.background.setStyle(horizon);
      }
      applySky(top, horizon);
      if (RC.clouds && s.sky.clouds && skyDome && skyDome.material) {
        RC.clouds.attach(skyDome.material);
        var clouds = s.sky.clouds;
        RC.clouds.set({ light: lerpColor(grey(clouds.light, overcast), '#000000', 0.45 * dark),
          shade: lerpColor(grey(clouds.shade, overcast), '#000000', 0.45 * dark),
          amount: lerp(clouds.amount, 1, overcast) }, s.sun, clock);
      }
    }
    if (hemi) {
      hemi.color.setStyle(s.ambient.color);
      if (s.ambient.groundColor && hemi.groundColor) {
        hemi.groundColor.setStyle(s.ambient.groundColor);
      }
      hemi.intensity = s.ambient.intensity + flash;
    }
    /* Building walls take the same night weight through a shared shader
       uniform (models/buildings.js setNight). Vertical walls receive
       half sky and half ground light, so the groundColor above alone
       leaves them brighter than the ground they stand on; up-facing
       grass and road keep the sky light and are not tinted. */
    if (RC.models && RC.models.buildings &&
        typeof RC.models.buildings.setNight === 'function') {
      var nw = 0;
      if (phase.from === 'night') nw += 1 - phase.blend;
      if (phase.to === 'night') nw += phase.blend;
      if (phase.from === phase.to) nw = phase.name === 'night' ? 1 : 0;
      RC.models.buildings.setNight(nw);
    }
    return true;
  }

  /* The clock advances only while the player has control; menu, intro,
     pause and overlay dwell leave it where it is. The first-play
     controls screen shows over the play state, so it is excluded by
     name — it is intro dwell, not control. */
  function driving() {
    /* in a shared game the sky goes on for everybody, whoever sits in a menu */
    if (RC.lan && RC.lan.id && (RC.lan.peers.length || RC.lan.dedicated)) return true;
    if (!RC.app || typeof RC.app.getState !== 'function') return true;
    if (RC.app.getState() !== 'play') return false;
    var c = typeof document !== 'undefined' && document.getElementById('controls-overlay');
    return !(c && c.style.display === 'flex');
  }

  function step(dt) {
    var atmo = data();
    if (!atmo || !atmo.sun || !atmo.fog || !atmo.sky || !atmo.ambient) return;
    if (driving()) clock += dt;
    var st = stateAt(clock);
    phase.name = st.name;
    phase.from = st.from;
    phase.to = st.to;
    phase.blend = st.blend;
    var a = stateByName(st.from);
    var b = stateByName(st.to);
    var s = st.from === st.to ? blendState(a, a, 0) : blendState(a, b, st.blend);
    if (apply(s)) started = true;
  }

  function tick(now) {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(tick);
    /* Once the shell owns the clock (update called externally) this loop
       never advances it, but keeps applying the frozen state every frame
       so the scene stays composed, weather mix included, instead of
       falling back to whatever other module writes last. */
    if (external) { step(0); return; }
    if (!last) last = now;
    var dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (dt > 0) step(dt);
  }

  function update(dt) {
    if (!(dt > 0)) return;
    external = true; /* the shell took over; the self loop stops */ 
    step(dt);
  }

  function isNight() {
    var st = stateAt(clock);
    var night = 0;
    if (st.from === 'night') night += 1 - st.blend;
    if (st.to === 'night') night += st.blend;
    if (st.from === st.to) night = st.name === 'night' ? 1 : 0;
    return night >= 0.5;
  }

  function init() {
    discover();
    if (!started && typeof requestAnimationFrame === 'function' && !external) {
      started = true;
      requestAnimationFrame(tick);
    }
  }

  init();

  return {
    init: init,
    update: update,
    stateAt: stateAt,
    time: function () { return clock; },
    setTime: function (t) { clock = t; },
    exposure: function () { return exposure; },
    phase: phase,
    isNight: isNight
  };
})();
