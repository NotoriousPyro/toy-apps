/* Real Car — ambience, extending RC.synth from js/sounds/synth.js.
 *
 * Classic script. Registration runs now and again at DOMContentLoaded so
 * either file order preserves birds/bounce/pops. No AudioContext,
 * node, buffer, or other WebAudio object is created at top level.
 *
 * Every function uses the master returned by RC.synth.outputNode(). Before
 * attach() or the first unlock gesture that node is absent: calls return a
 * no-op handle and stay silent. attach(offlineCtx) also works for rendering.
 * Each call returns { stop(), duration }; stop() fades its gains and stops
 * its sources, and finished nodes disconnect themselves. Create fresh calls
 * after attaching a new context. One seeded two-second noise buffer is
 * reused per context. No samples, URLs, fetches, or external audio.
 *
 * birds(seed?) — three sparse phrases of two triangle chirps. Frequencies
 * stay within 2200–3200 Hz with pitch bends, durations are 0.08–0.16 s,
 * peaks are 0.012–0.020, and attacks are 0.005 s. Phrase gaps are 2–5 s;
 * the optional seed changes the deterministic timing and pitches.
 *
 * bounce(energy?) — a soft sine thump sweeping 180 -> 90 Hz over 0.12 s
 * through a 900 Hz low-pass, plus a 0.025 s low-passed noise tap at 1600 Hz.
 * Attacks are 0.005 s and releases end at 0.0001. The thump/tap peaks are
 * 0.025/0.010, scaled together by energy (default 1, clamped 0..1), so
 * repeated calls can supply decreasing energy without changing the recipe.
 *
 * pops(distance?, seed?) — 3–5 off-screen, muffled noise pops with irregular
 * 0.18–0.40 s gaps. Each lasts 0.08–0.14 s, with a 500–1200 Hz band-pass,
 * a strong low-pass, a 0.005 s attack, and a release to 0.0001. A quiet
 * 60 Hz rumble through a 180 Hz low-pass sits underneath. There are no
 * sharp metallic partials or realistic gunshot character.
 *
 * Distance defaults to 60 m and is clamped to 0..150 m. Gain uses the same
 * attenuation as the sirens: clamp(1 - (d - 5) / 145, 0, 1)^2, full at 5 m
 * and silent at 150 m. The pop low-pass moves from 1800 Hz nearby to
 * 1200 Hz far away, preserving the intro's already-muted band while making
 * distance darker as well as quieter. Peak pop gain is about 0.025 times
 * attenuation; rumble gain is 0.004 times attenuation. Seeded stereo pan
 * stays within +/-0.8. The optional seed changes spacing, filters and pan.
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var cachedNoiseContext = null;
  var cachedNoise = null;

  function clamp(value, lo, hi) {
    return Math.min(hi, Math.max(lo, value));
  }

  function randomSource(seed) {
    var state = seed >>> 0;
    return function () {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function output() {
    var synth = root.RC && root.RC.synth;
    if (!synth || typeof synth.outputNode !== 'function') return null;
    var master = synth.outputNode();
    if (!master || !master.context) return null;
    return { ctx: master.context, master: master };
  }

  function silent() {
    return { duration: 0, stop: function () {} };
  }

  function noise(ctx) {
    if (cachedNoiseContext === ctx && cachedNoise) return cachedNoise;
    var random = randomSource(4121);
    var length = Math.floor(ctx.sampleRate * 2);
    var buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < length; i++) data[i] = random() * 2 - 1;
    cachedNoiseContext = ctx;
    cachedNoise = buffer;
    return buffer;
  }

  function envelope(param, start, peak, attack, end) {
    param.setValueAtTime(0.0001, start);
    param.exponentialRampToValueAtTime(Math.max(0.0001, peak), start + attack);
    param.exponentialRampToValueAtTime(0.0001, end);
  }

  function makeVoice(ctx) {
    var nodes = [];
    var sources = [];
    var gains = [];
    var remaining = 0;
    var stopped = false;
    var disconnected = false;

    function disconnect() {
      if (disconnected) return;
      disconnected = true;
      nodes.forEach(function (node) {
        try { node.disconnect(); } catch (error) {}
      });
    }

    function track(node) {
      nodes.push(node);
      return node;
    }

    function gain(node) {
      node.gain.value = 0.0001;
      track(node);
      gains.push(node);
      return node;
    }

    function start(source, when, offset, duration) {
      track(source);
      sources.push(source);
      remaining++;
      source.onended = function () {
        remaining--;
        if (remaining === 0) disconnect();
      };
      if (offset === undefined) source.start(when);
      else source.start(when, offset, duration);
      return source;
    }

    function stopSource(source, when) {
      try { source.stop(when); } catch (error) {}
    }

    return {
      track: track,
      gain: gain,
      start: start,
      stopSource: stopSource,
      duration: 0,
      stop: function () {
        if (stopped) return;
        stopped = true;
        var now = ctx.currentTime;
        gains.forEach(function (node) {
          var current = node.gain.value;
          if (node.gain.cancelAndHoldAtTime) {
            node.gain.cancelAndHoldAtTime(now);
          } else {
            node.gain.cancelScheduledValues(now);
            node.gain.setValueAtTime(current, now);
          }
          node.gain.setTargetAtTime(0.0001, now, 0.02);
        });
        sources.forEach(function (source) { stopSource(source, now + 0.06); });
      }
    };
  }

  function birds(seed) {
    var out = output();
    if (!out) return silent();
    var ctx = out.ctx;
    var voice = makeVoice(ctx);
    var random = randomSource(seed === undefined ? 1106 : seed);
    var time = ctx.currentTime + 0.03;
    var end = time;

    for (var phrase = 0; phrase < 3; phrase++) {
      if (phrase > 0) time += 2 + random() * 3;
      for (var chirp = 0; chirp < 2; chirp++) {
        if (chirp > 0) time += 0.16 + random() * 0.12;
        var duration = 0.08 + random() * 0.08;
        var from = 2200 + random() * 1000;
        var bend = clamp(from + (random() - 0.35) * 700, 2200, 3200);
        var peak = 0.012 + random() * 0.008;
        var osc = voice.track(ctx.createOscillator());
        var gain = voice.gain(ctx.createGain());
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(from, time);
        osc.frequency.exponentialRampToValueAtTime(bend, time + duration * 0.55);
        osc.frequency.exponentialRampToValueAtTime(Math.max(2200, from * 0.94), time + duration);
        envelope(gain.gain, time, peak, 0.005, time + duration);
        osc.connect(gain);
        gain.connect(out.master);
        voice.start(osc, time);
        voice.stopSource(osc, time + duration + 0.02);
        end = Math.max(end, time + duration + 0.02);
        time += duration;
      }
    }
    voice.duration = end - ctx.currentTime;
    return voice;
  }

  function bounce(energy) {
    var out = output();
    if (!out) return silent();
    var level = energy === undefined ? 1 : Number(energy);
    if (!isFinite(level)) level = 1;
    level = clamp(level, 0, 1);
    var ctx = out.ctx;
    var voice = makeVoice(ctx);
    voice.duration = 0.17;
    if (level <= 0) return voice;
    var time = ctx.currentTime + 0.005;

    var osc = voice.track(ctx.createOscillator());
    var low = voice.track(ctx.createBiquadFilter());
    var gain = voice.gain(ctx.createGain());
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180, time);
    osc.frequency.exponentialRampToValueAtTime(90, time + 0.12);
    low.type = 'lowpass';
    low.frequency.value = 900;
    low.Q.value = 0.5;
    envelope(gain.gain, time, 0.025 * level, 0.005, time + 0.16);
    osc.connect(low);
    low.connect(gain);
    gain.connect(out.master);
    voice.start(osc, time);
    voice.stopSource(osc, time + 0.17);

    var tap = voice.track(ctx.createBufferSource());
    var tapLow = voice.track(ctx.createBiquadFilter());
    var tapGain = voice.gain(ctx.createGain());
    tap.buffer = noise(ctx);
    tapLow.type = 'lowpass';
    tapLow.frequency.value = 1600;
    envelope(tapGain.gain, time, 0.010 * level, 0.005, time + 0.025);
    tap.connect(tapLow);
    tapLow.connect(tapGain);
    tapGain.connect(out.master);
    voice.start(tap, time, 0, 0.025);
    voice.stopSource(tap, time + 0.03);
    return voice;
  }

  function pops(distance, seed) {
    var out = output();
    if (!out) return silent();
    var meters = distance === undefined ? 60 : Number(distance);
    if (!isFinite(meters)) meters = 60;
    meters = clamp(meters, 0, 150);
    var ctx = out.ctx;
    var voice = makeVoice(ctx);
    var random = randomSource(seed === undefined ? 2202 : seed);
    var fraction = clamp((meters - 5) / 145, 0, 1);
    var attenuation = Math.pow(1 - fraction, 2);
    var cutoff = 1800 - 600 * fraction;
    var destination = out.master;

    if (ctx.createStereoPanner) {
      var panner = voice.track(ctx.createStereoPanner());
      panner.pan.value = (random() * 2 - 1) * 0.8;
      panner.connect(out.master);
      destination = panner;
    }

    var start = ctx.currentTime + 0.03;
    var time = start;
    var end = start;
    var count = 3 + Math.floor(random() * 3);
    for (var i = 0; i < count; i++) {
      if (i > 0) time += 0.18 + random() * 0.22;
      var duration = 0.08 + random() * 0.06;
      var source = voice.track(ctx.createBufferSource());
      var band = voice.track(ctx.createBiquadFilter());
      var low = voice.track(ctx.createBiquadFilter());
      var gain = voice.gain(ctx.createGain());
      source.buffer = noise(ctx);
      band.type = 'bandpass';
      band.frequency.value = 500 + random() * 700;
      band.Q.value = 0.7;
      low.type = 'lowpass';
      low.frequency.value = cutoff;
      low.Q.value = 0.5;
      envelope(gain.gain, time,
        0.025 * attenuation * (0.85 + random() * 0.30), 0.005, time + duration);
      source.connect(band);
      band.connect(low);
      low.connect(gain);
      gain.connect(destination);
      voice.start(source, time, random() * 1.5, duration);
      voice.stopSource(source, time + duration + 0.02);
      end = Math.max(end, time + duration + 0.02);
      time += duration;
    }

    var rumble = voice.track(ctx.createOscillator());
    var rumbleLow = voice.track(ctx.createBiquadFilter());
    var rumbleGain = voice.gain(ctx.createGain());
    rumble.type = 'sine';
    rumble.frequency.value = 60;
    rumbleLow.type = 'lowpass';
    rumbleLow.frequency.value = 180;
    envelope(rumbleGain.gain, start, 0.004 * attenuation, 0.02, end + 0.12);
    rumble.connect(rumbleLow);
    rumbleLow.connect(rumbleGain);
    rumbleGain.connect(destination);
    voice.start(rumble, start);
    voice.stopSource(rumble, end + 0.14);
    voice.duration = end + 0.14 - ctx.currentTime;
    return voice;
  }

  function register() {
    var RC = root.RC = root.RC || {};
    var synth = RC.synth = RC.synth || {};
    synth.birds = birds;
    synth.bounce = bounce;
    synth.pops = pops;
  }

  register();
  if (typeof document !== 'undefined' && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', register);
  }
}());
