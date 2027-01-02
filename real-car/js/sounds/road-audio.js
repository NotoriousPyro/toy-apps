/* Real Car — js/sounds/road-audio.js: the recorded tyre, wind, rain and
 * gear-shift layer under the engine (assets/audio/road, CC0 — see its
 * README.md), and the rustle of grass, made here.
 * loops.js is fetched once
 * by script-tag injection and decoded one entry at a time, so startup stays
 * responsive and a double-clicked index.html still works.
 *
 * RC.roadAudio = { load(ac), buffers(ac), grass(state), map(state),
 *   create(ac, loops, dest) }
 *
 * load     asks for assets/audio/road/loops.js and decodes it; nothing waits.
 * buffers  { name: AudioBuffer } once every entry is decoded for this
 *          context, else null (and load() is asked again).
 * grass    0..1, how much of the car is on turf: state.grassFraction, or
 *          all or none by state.surface.
 * map      pure mapping from the car state to layer gains and playback
 *          rates: { kmh, surface, grassFraction, wetness, rain, slip } ->
 *          { tarmac, tarmacFast, gravel, grass, wind, rain, rateTarmac,
 *            rateFast, rateGravel, rateGrass, rateWind }. Levels match the synthesized
 *          noise layers they replace, so the engine and sirens keep their
 *          place in the mix. No skid layer: the synth skid stays the only
 *          squeal, slip only raises the tyre noise, and on
 *          grass is heard as rustling even before the car gets going.
 * create   starts the loops silent on dest through one bus and one
 *          insulating low-pass (cockpit view hears them muffled).
 *          { update(map, t, cockpit), shift(name, t), sources, nodes }.
 * Classic script, self-registers on window.RC; WebAudio only inside calls. */
window.RC = window.RC || {};
RC.roadAudio = (function () {
  'use strict';

  var LOOP_NAMES = ['tarmac', 'tarmacFast', 'gravel', 'grass', 'wind', 'rain'];
  var SHOT_NAMES = ['shiftUp', 'shiftDown'];
  var asked = false;
  var decoded = null;         /* { ac, buffers, left } */
  var turf = null;            /* { ac, buffer }: the rustle, made once */
  var RUSTLE_S = 7;           /* long enough that the ear finds no pattern */
  var SEAM_S = 0.25;          /* the end folds into the start over this */
  var LOOP_RMS = 0.12;        /* as loud as the recorded loops */

  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }

  function bytes(text) {
    var raw = atob(text), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out.buffer;
  }

  function decode(ac) {
    var packed = RC.roadLoops;
    if (!packed || decoded && decoded.ac === ac) return;
    var names = Object.keys(packed);
    var job = decoded = { ac: ac, buffers: {}, left: names.length };
    names.forEach(function (name) {
      /* one at a turn, so that no frame pays for all of them */
      setTimeout(function () {
        ac.decodeAudioData(bytes(packed[name].wav), function (buffer) {
          job.buffers[name] = buffer;
          job.left--;
        }, function () { job.left--; });
      }, 0);
    });
  }

  function load(ac) {
    if (!ac || !ac.decodeAudioData) return;
    if (RC.roadLoops) return decode(ac);
    if (asked || typeof document === 'undefined' || !document.createElement) return;
    asked = true;
    var script = document.createElement('script');
    script.src = 'assets/audio/road/loops.js';
    script.onload = function () { decode(ac); };
    script.onerror = function () { asked = false; script.remove(); };
    (document.head || document.body).appendChild(script);
  }

  function buffers(ac) {
    if (!decoded || decoded.ac !== ac) { load(ac); return null; }
    return decoded.left ? null : decoded.buffers;
  }

  /* equal-power shares of the two loops either side of kmh (the engine
     bank's weights, kept local so this module stands alone) */
  function shares(kmh, list) {
    var out = list.map(function () { return 0; });
    var i = 0;
    while (i < list.length - 1 && kmh >= list[i + 1]) i++;
    if (kmh <= list[0] || i === list.length - 1) { out[i] = 1; return out; }
    var k = Math.log(kmh / list[i]) / Math.log(list[i + 1] / list[i]);
    out[i] = Math.cos(k * Math.PI / 2);
    out[i + 1] = Math.sin(k * Math.PI / 2);
    return out;
  }

  function pole(hz, rate) { return 1 - Math.exp(-2 * Math.PI * hz / rate); }

  /* Blades brushing the tyre: even, fine noise between 600 and 4000 Hz over a
     soft thump of the ground, its level wandering gently. Nothing in it
     stands out, so going round cannot be heard. */
  function rustle(ac) {
    if (turf && turf.ac === ac) return turf.buffer;
    var rate = ac.sampleRate, n = Math.round(RUSTLE_S * rate), seam = Math.round(SEAM_S * rate);
    var raw = new Float32Array(n + seam), seed = 1234567;
    var top = pole(4000, rate), bottom = pole(600, rate), ground = pole(220, rate), drift = pole(9, rate);
    var a = 0, b = 0, g = 0, w = 0;
    for (var i = 0; i < raw.length; i++) {
      seed = (seed * 16807) % 2147483647;
      var x = seed / 1073741823.5 - 1;
      a += top * (x - a);
      b += bottom * (a - b);
      g += ground * (x - g);
      w += drift * (x - w);
      raw[i] = (a - b + 0.6 * g) * (1 + 4 * w);
    }
    var buffer = ac.createBuffer(1, n, rate), out = buffer.getChannelData(0), sum = 0;
    for (var j = 0; j < n; j++) {
      var k = j < seam ? j / seam * Math.PI / 2 : Math.PI / 2;
      out[j] = raw[j] * Math.sin(k) + (j < seam ? raw[n + j] * Math.cos(k) : 0);
      sum += out[j] * out[j];
    }
    var level = LOOP_RMS / Math.sqrt(sum / n);
    for (var m = 0; m < n; m++) out[m] *= level;
    turf = { ac: ac, buffer: buffer };
    return buffer;
  }

  function grass(st) {
    if (typeof st.grassFraction === 'number') return clamp(st.grassFraction, 0, 1);
    return st.surface === 'grass' ? 1 : 0;
  }

  function map(st) {
    st = st || {};
    var kmh = Math.max(0, st.kmh || 0);
    var v = clamp(kmh / 140, 0, 1);
    var moving = kmh > 1 ? 1 : 0;
    var surface = st.surface || 'asphalt';
    var wet = clamp(st.wetness || 0, 0, 1);
    var slip = clamp(st.slip || 0, 0, 1);
    var turfShare = grass(st);
    /* levels match the synthesized layers they replace: the old tyre noise
       was 0.018*v and wind 0.035*v*v on a white-noise buffer (rms ~0.58);
       these loops are rms 0.12 (rain 0.05) */
    var road = 0.087 * v * moving * (1 + 0.8 * slip) * (1 + 0.3 * wet);
    var w = shares(kmh, [50, 110]);
    var out = {
      tarmac: 0, tarmacFast: 0, gravel: 0, rain: 0,
      grass: turfShare * (0.8 * road + 0.025 * slip),
      wind: 0.168 * v * v * moving,
      rateTarmac: clamp(kmh / 50, 0.6, 1.6),
      rateFast: clamp(kmh / 110, 0.6, 1.6),
      rateGravel: clamp(kmh / 30, 0.6, 1.8),
      rateGrass: clamp(kmh / 50, 0.8, 1.3),
      rateWind: clamp(kmh / 100, 0.5, 1.5)
    };
    var hard = road * (1 - turfShare);
    if (surface === 'gravel') {
      out.gravel = hard * 1.25;
    } else {
      var base = surface === 'concrete' ? 0.8 : 1;
      out.tarmac = hard * base * w[0];
      out.tarmacFast = hard * base * w[1];
    }
    /* the drops are heard while they fall, standing or not, and no longer */
    out.rain = 0.16 * clamp(st.rain || 0, 0, 1);
    return out;
  }

  function create(ac, loops, dest) {
    var bus = ac.createGain();
    var insulate = ac.createBiquadFilter();
    insulate.type = 'lowpass';
    insulate.frequency.value = 16000;   /* chase: open; cockpit: muffled */
    insulate.Q.value = 0.4;
    bus.connect(insulate);
    insulate.connect(dest);
    var layers = {}, sources = [], nodes = [bus, insulate];
    loops = Object.assign({ grass: rustle(ac) }, loops);
    LOOP_NAMES.forEach(function (name) {
      if (!loops[name]) return;
      var src = ac.createBufferSource();
      src.buffer = loops[name];
      src.loop = true;
      var g = ac.createGain();
      g.gain.value = 0.0001;
      src.connect(g);
      g.connect(bus);
      src.start(ac.currentTime);
      layers[name] = { src: src, gain: g };
      sources.push(src);
      nodes.push(src, g);
    });
    var shotBus = ac.createGain();
    shotBus.gain.value = 0.35;          /* discreet under the engine */
    shotBus.connect(bus);
    nodes.push(shotBus);
    var shots = {};
    SHOT_NAMES.forEach(function (n) { if (loops[n]) shots[n] = loops[n]; });

    function update(m, t, cockpit) {
      insulate.frequency.setTargetAtTime(cockpit ? 900 : 16000, t, 0.08);
      LOOP_NAMES.forEach(function (name) {
        if (!layers[name]) return;
        var g = typeof m[name] === 'number' ? m[name] : 0;
        layers[name].gain.gain.setTargetAtTime(Math.max(g, 0.0001), t, 0.10);
      });
      if (layers.tarmac) layers.tarmac.src.playbackRate.setTargetAtTime(m.rateTarmac, t, 0.10);
      if (layers.tarmacFast) layers.tarmacFast.src.playbackRate.setTargetAtTime(m.rateFast, t, 0.10);
      if (layers.gravel) layers.gravel.src.playbackRate.setTargetAtTime(m.rateGravel, t, 0.10);
      if (layers.grass) layers.grass.src.playbackRate.setTargetAtTime(m.rateGrass, t, 0.10);
      if (layers.wind) layers.wind.src.playbackRate.setTargetAtTime(m.rateWind, t, 0.10);
    }

    function shift(name, t) {
      var buf = shots[name];
      if (!buf) return;
      var s = ac.createBufferSource();
      s.buffer = buf;
      s.connect(shotBus);
      s.start(t);
      s.onended = function () { try { s.disconnect(); } catch (e) {} };
    }

    return { update: update, shift: shift, sources: sources, nodes: nodes, layers: layers };
  }

  return { load: load, buffers: buffers, grass: grass, map: map, create: create };
})();
