/* Real Car — sale at the corrupt shop, extending RC.synth from
 * js/sounds/synth.js: the key of an old cash register, its ratchet, a
 * cracked bell, a squeaking drawer that slams open, and loose coins.
 *
 * RC.synth.fenceSale(seed?) -> { stop(), duration }. About 1.2 s. The seed
 * shifts pitch and coins a little; leave it out and every sale differs.
 *
 * Classic script, either file order, like js/sounds/ambience.js. Nothing is
 * created before the call. It plays through RC.synth.outputNode(), so mute
 * and volume apply; before the first unlock gesture it is silent and
 * returns a handle that does nothing. stop() fades out within 0.1 s.
 * Finished nodes disconnect themselves. No samples and no URLs. */
(function () {
  'use strict';

  var noiseBuffer = null;

  function noise(ctx) {
    if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    var data = noiseBuffer.getChannelData(0);
    for (var i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return noiseBuffer;
  }

  function fenceSale(seed) {
    var synth = window.RC && window.RC.synth;
    var master = synth && synth.outputNode && synth.outputNode();
    if (!master) return { stop: function () {}, duration: 0 };

    var ctx = master.context, start = ctx.currentTime + 0.01;
    var state = seed === undefined ? Math.random() * 4294967296 >>> 0 : seed >>> 0;
    function random() {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    }
    random();
    var out = ctx.createGain(), sources = [], playing = 0, end = 0, stopped = false;
    out.connect(master);

    /* source -> (filter) -> its envelope -> out */
    function play(source, filter, at, length, peak, attack) {
      var gain = ctx.createGain(), t = start + at;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(peak, t + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
      if (filter) source.connect(filter).connect(gain);
      else source.connect(gain);
      gain.connect(out);
      source.onended = function () {
        source.disconnect();
        if (filter) filter.disconnect();
        gain.disconnect();
        if (--playing === 0) out.disconnect();
      };
      playing++;
      sources.push(source);
      source.start(t, source.buffer ? random() * 0.5 : 0);
      source.stop(t + length + 0.01);
      end = Math.max(end, at + length + 0.02);
    }
    function tone(at, length, peak, type, from, to, attack) {
      var osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(from, start + at);
      if (to) osc.frequency.exponentialRampToValueAtTime(to, start + at + length);
      play(osc, null, at, length, peak, attack || 0.005);
    }
    function hiss(at, length, peak, type, from, to, q, attack) {
      var source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
      source.buffer = noise(ctx);
      filter.type = type;
      filter.Q.value = q;
      filter.frequency.setValueAtTime(from, start + at);
      filter.frequency.exponentialRampToValueAtTime(to, start + at + length);
      play(source, filter, at, length, peak, attack || 0.005);
    }

    var pitch = 0.97 + random() * 0.06;
    /* key pressed down hard */
    hiss(0, 0.05, 0.09, 'bandpass', 1900, 1200, 1.2);
    tone(0, 0.08, 0.04, 'triangle', 260, 130);
    /* worn ratchet, uneven */
    for (var i = 0; i < 5; i++) {
      hiss(0.08 + i * 0.032 + random() * 0.008, 0.022, 0.045 + i * 0.006,
        'bandpass', 2700 + i * 120, 2500, 3);
    }
    /* The bell: struck, and once more by the bouncing clapper. The second
       partial sits beside the first, which makes the crack in it warble. */
    [[0.27, 1], [0.355, 0.45]].forEach(function (strike) {
      [[2090, 0.034, 0.85], [2118, 0.022, 0.7], [4310, 0.016, 0.42],
        [5870, 0.012, 0.24], [8150, 0.007, 0.1]].forEach(function (partial) {
        tone(strike[0], partial[2], partial[1] * strike[1], 'sine', partial[0] * pitch, 0, 0.002);
      });
      hiss(strike[0], 0.02, 0.05 * strike[1], 'bandpass', 5200, 4200, 1);
    });
    /* drawer rolls out on a dry runner and hits its stop */
    hiss(0.36, 0.2, 0.035, 'bandpass', 480, 950, 0.9, 0.12);
    tone(0.42, 0.13, 0.007, 'triangle', 1180 * pitch, 1430 * pitch, 0.05);
    tone(0.56, 0.24, 0.065, 'sine', 125, 52);
    hiss(0.56, 0.14, 0.06, 'lowpass', 1000, 320, 1.1);
    hiss(0.575, 0.05, 0.03, 'bandpass', 1700, 1100, 1.5);
    /* coins settle in the tray */
    for (var c = 0, at = 0.6; c < 7; c++) {
      var ring = 5200 + random() * 2600;
      tone(at, 0.07 + random() * 0.05, 0.013 * (1 - c * 0.1), 'sine', ring, 0, 0.002);
      hiss(at, 0.02, 0.018 * (1 - c * 0.1), 'bandpass', ring, ring * 0.9, 4);
      at += 0.03 + random() * 0.05 + c * 0.006;
    }

    return {
      duration: end,
      stop: function () {
        if (stopped) return;
        stopped = true;
        var now = ctx.currentTime;
        out.gain.setTargetAtTime(0.0001, now, 0.015);
        sources.forEach(function (source) {
          try { source.stop(now + 0.08); } catch (error) {}
        });
      }
    };
  }

  function register() {
    window.RC = window.RC || {};
    window.RC.synth = window.RC.synth || {};
    window.RC.synth.fenceSale = fenceSale;
  }
  register();
  /* synth.js replaces RC.synth when it loads later */
  document.addEventListener('DOMContentLoaded', register);
})();
