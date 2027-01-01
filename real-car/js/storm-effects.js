/* Real Car — thunderstorms: lightning far off, thunder after it, and the
 * sound of the rain.
 *
 * RC.stormEffects = { update(dt, playing, falling), strikeAt(slot),
 *   thunderDelay(metres), gloom(), glow() }
 *
 * Strikes follow the shared weather clock, so everybody in a LAN game sees
 * the same ones. Each stands somewhere in the distance and lights its own
 * part of the sky; the screen is never flashed. With the device set to reduce
 * motion a strike fades once instead of flickering and lights nothing else.
 * daycycle.js takes gloom() for the darker cloud and glow() for the light a
 * strike throws. Sound goes through RC.synth, so Mute applies.
 * Classic script, self-registers on window.RC. */
window.RC = window.RC || {};
RC.stormEffects = (function () {
  'use strict';

  var SLOT = 11;              /* s; at most one strike in each */
  var SOUND = 343;            /* m/s */
  var DRAWN = 320;            /* m, the farthest a bolt is drawn */
  var gloom = 0, glow = 0, last = null, waiting = [];
  var bolt = null, boltAge = 9, strength = 0;
  var hiss = null, noiseData = null;

  function hash(n, k) {
    var x = Math.imul(n * 7 + k + 1013, 2654435761);
    x = Math.imul(x ^ (x >>> 15), 2246822519);
    return ((x ^ (x >>> 13)) >>> 0) / 4294967296;
  }

  function thunderDelay(metres) { return metres / SOUND; }

  /* the strike of one slot of the clock, or null */
  function strikeAt(n) {
    var time = (n + 0.1 + 0.8 * hash(n, 1)) * SLOT;
    var a = RC.precipitation.amounts(RC.weather.stateAt(time), time);
    if (hash(n, 2) > a.storm * 0.8) return null;
    return {
      time: time,
      bearing: hash(n, 3) * Math.PI * 2,
      distance: 250 + 2250 * hash(n, 4) * hash(n, 4),
      seed: Math.floor(hash(n, 5) * 1e6)
    };
  }

  function reduced() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /* a jagged stroke from the cloud to the ground, with one branch */
  function draw(strike) {
    var scene = RC.core.scene, camera = RC.camera.camera;
    if (!bolt) {
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(20 * 6 * 3), 3));
      bolt = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xe8ecff, fog: false,
        transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      bolt.frustumCulled = false;
      bolt.visible = false;
      bolt.name = 'lightning';
      scene.add(bolt);
    }
    var far = Math.min(DRAWN, strike.distance);
    var dx = Math.sin(strike.bearing), dz = Math.cos(strike.bearing);
    var x = camera.position.x + dx * far, z = camera.position.z + dz * far;
    var at = bolt.geometry.attributes.position, v = 0;
    var width = far * 0.0028;
    function piece(a, b, w) {
      var ax = dz * w, az = -dx * w;
      [[a, -1], [a, 1], [b, 1], [a, -1], [b, 1], [b, -1]].forEach(function (c) {
        at.setXYZ(v++, c[0][0] + ax * c[1], c[0][1], c[0][2] + az * c[1]);
      });
    }
    function step(p, i, k, drop) {
      var side = (hash(strike.seed + i, k) - 0.5) * far * 0.07;
      return [p[0] + dz * side, p[1] - drop, p[2] - dx * side];
    }
    var top = far * 0.55, p = [x, top, z], branch = null;
    for (var i = 0; i < 14; i++) {
      var q = step(p, i, 6, top / 14);
      piece(p, q, width * (1 - i / 28));
      if (i === 5) branch = q;
      p = q;
    }
    for (var j = 0; j < 6; j++) {
      var r = step(branch, j, 7, top / 22);
      r[0] += dz * far * 0.018;
      r[2] -= dx * far * 0.018;
      piece(branch, r, width * 0.35);
      branch = r;
    }
    at.needsUpdate = true;
    boltAge = 0;
    strength = Math.max(0.25, 1 - strike.distance / 2600);
  }

  /* two short strokes and an afterglow */
  function flicker(age) {
    if (reduced()) return age < 0.6 ? 0.6 * Math.sin(Math.PI * age / 0.6) : 0;
    if (age < 0.08) return 1;
    if (age < 0.16) return 0.2;
    return age < 0.5 ? 0.85 * (1 - (age - 0.16) / 0.34) : 0;
  }

  function audio() {
    var synth = RC.synth, master = synth && synth.outputNode && synth.outputNode();
    return master && master.context ? { ac: master.context, master: master } : null;
  }

  function noise(ac) {
    if (!noiseData || noiseData.sampleRate !== ac.sampleRate) {
      noiseData = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
      var d = noiseData.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    var source = ac.createBufferSource();
    source.buffer = noiseData;
    source.loop = true;
    return source;
  }

  /* a crack when it is close, then a long roll */
  function thunder(distance, indoors) {
    var out = audio();
    if (!out) return;
    var ac = out.ac, t = ac.currentTime, near = Math.max(0, 1 - distance / 2600);
    function burst(type, from, to, peak, rise, length) {
      var source = noise(ac), filter = ac.createBiquadFilter(), gain = ac.createGain();
      filter.type = type;
      filter.frequency.setValueAtTime(from, t);
      filter.frequency.exponentialRampToValueAtTime(to, t + length);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(peak, t + rise);
      gain.gain.setValueAtTime(peak, t + rise);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
      source.connect(filter); filter.connect(gain); gain.connect(out.master);
      source.start(t, Math.random() * 2);
      source.stop(t + length + 0.1);
    }
    var muffle = indoors ? 0.5 : 1;
    burst('lowpass', (120 + 500 * near) * muffle, 60, 0.25 + 0.6 * near, 0.1 + 0.5 * (1 - near), 4.5);
    if (near > 0.6) burst('highpass', 900 * muffle, 300, 0.25 * near * muffle, 0.01, 0.7);
  }

  /* the hiss of the rain: duller and quieter under a roof */
  function patter(rain, indoors) {
    var out = audio();
    if (!out) return;
    var level = rain * (indoors ? 0.035 : 0.075);
    if (!hiss) {
      if (!level) return;
      var source = noise(out.ac), filter = out.ac.createBiquadFilter(), gain = out.ac.createGain();
      filter.type = 'lowpass';
      gain.gain.value = 0;
      source.connect(filter); filter.connect(gain); gain.connect(out.master);
      source.start();
      hiss = { filter: filter, gain: gain };
    }
    hiss.gain.gain.setTargetAtTime(level, out.ac.currentTime, 0.25);
    hiss.filter.frequency.setTargetAtTime(indoors ? 700 : 3800, out.ac.currentTime, 0.2);
  }

  function update(dt, playing, falling) {
    gloom = falling.storm * (0.7 + 0.3 * RC.weather.state.intensity);
    if (!playing) {
      patter(0, false);
      return;
    }
    var camera = RC.camera.camera, eye = camera.position;
    var indoors = !!RC.precipitation.sheltered(eye.x, eye.y, eye.z);
    patter(falling.rain, indoors);

    var t = RC.weather.time();
    /* the clock was set, or this is the first look at it: nothing is owed */
    if (last === null || t < last || t - last > 2) { last = t; waiting = []; }
    var slot = Math.floor(t / SLOT);
    var s = falling.storm > 0 ? strikeAt(slot) : null;
    if (s && s.time > last && s.time <= t) {
      draw(s);
      waiting.push({ at: s.time + thunderDelay(s.distance), distance: s.distance });
    }
    last = t;
    waiting = waiting.filter(function (w) {
      if (w.at > t) return true;
      thunder(w.distance, indoors);
      return false;
    });

    boltAge += dt;
    var lit = flicker(boltAge) * strength;
    glow = reduced() ? 0 : lit * 0.9;
    if (bolt) {
      bolt.visible = lit > 0.01;
      bolt.material.opacity = Math.min(1, lit * 1.4);
    }
  }

  return {
    update: update,
    strikeAt: strikeAt,
    thunderDelay: thunderDelay,
    gloom: function () { return gloom; },
    glow: function () { return glow; }
  };
})();
