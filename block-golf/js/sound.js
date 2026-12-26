/* Block Golf — sound: synthesized effects, no asset files.
 * Classic script; defines window.BG.sound. WebAudio only; the context is
 * created lazily on the first sound (browsers require a user gesture) and
 * resumed if suspended. Every effect is built from oscillators and noise
 * buffers through a master gain.
 *
 *   BG.sound.hit(power)      — ball struck; pitch and loudness follow power 0..1
 *   BG.sound.bounce(strength) — soft bounce off a wall or block, 0..1
 *   BG.sound.wall()          — low thud against a wall
 *   BG.sound.water()         — splash
 *   BG.sound.hole()          — ball drops into the cup + ding
 *   BG.sound.party()         — small arpeggio when the ball is holed
 *   BG.sound.click()         — UI click
 *   BG.sound.setMuted(b)     — mute/unmute; persists in localStorage
 *   BG.sound.muted           — read-only boolean (getter)
 *
 * Mute persists under the localStorage key 'block-golf-muted'. When muted
 * every effect is a no-op. If WebAudio is unavailable all effects no-op
 * silently instead of throwing.
 */
(function () {
  'use strict';

  window.BG = window.BG || {};

  var KEY = 'block-golf-muted';
  var ctx = null;
  var master = null;
  var failed = false;
  var mutedFlag = false;

  try {
    mutedFlag = localStorage.getItem(KEY) === '1';
  } catch (e) {}

  function ensureCtx() {
    if (ctx || failed) return ctx;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { failed = true; return null; }
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = mutedFlag ? 0 : 1;
      master.connect(ctx.destination);
      if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
    } catch (e) {
      failed = true;
      ctx = null;
    }
    return ctx;
  }

  function now() {
    return ctx.currentTime;
  }

  /* One oscillator note with a pitch glide and an exponential decay. */
  function tone(opts) {
    var t0 = now() + (opts.delay || 0);
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(opts.freq, t0);
    if (opts.freqEnd) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), t0 + opts.dur);
    }
    var peak = Math.max(0.0001, opts.gain);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + opts.dur + 0.02);
  }

  /* Filtered white-noise burst (splashes, thuds). */
  function noise(opts) {
    var t0 = now() + (opts.delay || 0);
    var dur = opts.dur;
    var buf = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * dur)), ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(opts.freq || 1000, t0);
    if (opts.freqEnd) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.freqEnd), t0 + dur);
    }
    var g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0001, opts.gain), t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  function ready() {
    if (mutedFlag) return false;
    return !!ensureCtx();
  }

  var sound = {
    hit: function (power) {
      if (!ready()) return;
      var p = Math.max(0, Math.min(1, power || 0));
      tone({ freq: 170 + p * 330, freqEnd: 90 + p * 120, dur: 0.09, gain: 0.25 + p * 0.45, type: 'sine' });
      noise({ dur: 0.05, gain: 0.08 + p * 0.12, freq: 2500, freqEnd: 800 });
    },

    bounce: function (strength) {
      if (!ready()) return;
      var s = Math.max(0, Math.min(1, strength || 0));
      tone({ freq: 240 + s * 260, freqEnd: 180 + s * 140, dur: 0.07, gain: 0.08 + s * 0.25, type: 'triangle' });
    },

    wall: function () {
      if (!ready()) return;
      tone({ freq: 95, freqEnd: 55, dur: 0.14, gain: 0.4, type: 'sine' });
      noise({ dur: 0.09, gain: 0.18, freq: 500, freqEnd: 150 });
    },

    water: function () {
      if (!ready()) return;
      noise({ dur: 0.35, gain: 0.35, freq: 1400, freqEnd: 260 });
      tone({ freq: 320, freqEnd: 110, dur: 0.25, gain: 0.12, type: 'sine', delay: 0.02 });
    },

    hole: function () {
      if (!ready()) return;
      tone({ freq: 520, freqEnd: 140, dur: 0.22, gain: 0.3, type: 'sine' });
      tone({ freq: 880, dur: 0.5, gain: 0.22, type: 'sine', delay: 0.18 });
      tone({ freq: 1320, dur: 0.4, gain: 0.1, type: 'sine', delay: 0.18 });
    },

    party: function () {
      if (!ready()) return;
      var notes = [523, 659, 784, 1047];
      for (var i = 0; i < notes.length; i++) {
        tone({ freq: notes[i], dur: 0.16, gain: 0.18, type: 'triangle', delay: i * 0.09 });
      }
      tone({ freq: 1568, dur: 0.3, gain: 0.12, type: 'triangle', delay: 0.38 });
    },

    click: function () {
      if (!ready()) return;
      tone({ freq: 660, freqEnd: 520, dur: 0.04, gain: 0.12, type: 'square' });
    },

    setMuted: function (b) {
      mutedFlag = !!b;
      try {
        localStorage.setItem(KEY, mutedFlag ? '1' : '0');
      } catch (e) {}
      if (master) master.gain.value = mutedFlag ? 0 : 1;
    },

    /* structural hook for tests: the live context, or null */
    context: function () { return ctx; }
  };

  Object.defineProperty(sound, 'muted', {
    get: function () { return mutedFlag; }
  });

  BG.sound = sound;
})();
