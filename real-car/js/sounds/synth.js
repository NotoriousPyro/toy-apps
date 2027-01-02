/* Real Car — js/sounds/synth.js: all game audio, synthesized at runtime.
 * Classic script; defines window.RC.synth. No external audio files,
 * samples, fetches or URLs — oscillators, a generated noise buffer,
 * filters, gains and a stereo panner only, so a double-clicked
 * index.html works over file:// as well as HTTP.
 *
 * Interface (consumers call these):
 *   engine()            -> { start(), stop(), setRpm(r) } — one continuous
 *                         engine voice; pitch, loudness and filter cutoff
 *                         rise with r (0..1 maps to 800..6000 rpm):
 *                         f0 = 45 + 155*r Hz, gain = 0.035 + 0.085*r,
 *                         cutoff = 450 + 2400*r Hz (clamped 450..4200).
 *                         Optional extras for the world:
 *                         setThrottle(0..1), setSpeed(kmh) (tire/wind
 *                         layers), setBraking(bool) (load cues).
 *                         start() fades in over 0.25 s, stop() out over
 *                         0.20 s; oscillators are never recreated per frame.
 *   siren(type, id?)    -> handle { stop(), setPosition(d, relX, junction?) } for
 *                         'police' (four id-selected slow wails, 480-1240 Hz,
 *                         4.8-6.4 s cycles; staggered occasional horn one-shots),
 *                         'ambulance' (two-tone 950/650 Hz, 1.0 s cycle),
 *                         'fire' (mechanical wail 330-855 Hz, 7.1 s
 *                         cycle, paired air horns at junctions). Patterns are scheduled on
 *                         the absolute audio clock ~10 minutes ahead with
 *                         a fixed phase offset from id, so each voice starts
 *                         mid-cycle inside the pattern; fade-in 0.08 s to the
 *                         level for its distance, fade-out 0.25 s. Police horns
 *                         start 6-12 s after unlock and repeat every 20-26 s,
 *                         using the positional traffic-horn one-shot and its
 *                         shared cooldown. setPosition applies the doc's
 *                         distance attenuation (full at 5 m, silent at
 *                         150 m), distance low-pass 8000->1200 Hz and pan
 *                         clamp(relX/30,-1,1)*0.8. At most 4 sirens sound
 *                         at once; excess voices fade out. The handle is
 *                         returned immediately, even before the first
 *                         gesture; the graph is built on the first
 *                         setPosition() once a context exists, so a handle
 *                         created at load starts sounding after unlock.
 *   crash(intensity?)   — noise burst + low thump + metallic partials per
 *                         the doc; intensity 0..1 (default 0.5), 100 ms
 *                         retrigger cooldown, at most 3 voices, total
 *                         under 0.9 s. Light contacts stay restrained.
 *   skid()              -> handle { set(active, speedKmh, slip, surface),
 *                          stop() }; surface 0..1 is how much of it the
 *                          ground lets squeal (1 when left out) —
 *                         one continuous filtered-noise loop; gain follows
 *                         the doc's speed/slip formula (cap 0.11), attack
 *                         ~0.06 s, release ~0.18 s after the trigger has
 *                         been false for 0.15 s. The handle is returned
 *                         immediately; the loop is built on the first
 *                         set() once a context exists.
 *   horn(down?)         — two-tone 392+494 Hz through a 2200 Hz low-pass,
 *                         total pre-master gain 0.12, attack 0.010 s,
 *                         release 0.080 s. horn(true) or horn() starts
 *                         (a bare call is a 0.25 s blast), horn(false)
 *                         releases; minimum 0.12 s and maximum 1.5 s per
 *                         press, each press owning its own timers, so a
 *                         stuck input cannot drone and an earlier press
 *                         cannot cut a later one short.
 *   trafficHorn(d, relX?, dur?, level?) — other vehicles' horn : the same two-tone recipe as the player
 *                         horn (392+494 Hz triangles, 2200 Hz low-pass) at
 *                         HALF its gain (0.06 pre-master; optional level
 *                         overrides it), one single blast of dur seconds
 *                         (default 0.4, clamped 0.25..0.50),
 *                         attack 0.010 s / release 0.080 s, with the sirens'
 *                         distance attenuation (full at 5 m, silent at
 *                         150 m), distance low-pass 8000->1200 Hz and pan
 *                         clamp(relX/30,-1,1)*0.8. One call = one blast,
 *                         never scheduled in a loop; 0.2 s retrigger
 *                         cooldown. Silent no-op before the first gesture.
 *   click()             — quiet UI click: triangle 1400->900 Hz over
 *                         0.040 s, peak 0.035, plus a short high-passed
 *                         noise tick. One call = one click.
 *   oscVoice(opts)      — voice helper for other audio tasks: one
 *                         oscillator with gain/filter envelopes
 *                         (opts: type, freq, freqEnd?, dur, peak,
 *                         attack?/release? >= 0.005 s, when?, filter?
 *                         { type, freq, freqEnd?, q? }, dest?). Builds
 *                         osc -> (filter) -> gain -> master, stops and
 *                         disconnects every node when finished. Silent
 *                         no-op handle before a context exists.
 *                         Returns { stop(fadeSec?) }.
 *   noiseVoice(opts)    — the same helper from the shared 2 s noise
 *                         buffer (opts: dur, peak, attack?, release?,
 *                         when?, filter?, dest?, rate?).
 *   unlockOnGesture(cb?) — phone autoplay rule: creates the AudioContext
 *                         lazily on the first pointerdown/touchstart/
 *                         click/keydown, guarded so only one context is
 *                         ever created, calls resume() in the handler,
 *                         starts a one-sample silent probe, plays the UI
 *                         click once when that first gesture hit a
 *                         button, re-resumes on later gestures after a
 *                         tab switch (never clicks again, so auto-repeat
 *                         keys stay silent), and calls cb() once
 *                         unlocked. Before the first gesture every sound
 *                         function is a silent no-op — no throw, no
 *                         autoplay error.
 *   setMuted(bool)      — ramps the master gain to 0.0001 over 0.04 s /
 *                         back to 0.70 over 0.08 s, which silences loops
 *                         and one-shots alike. Persisting the mute flag
 *                         in the save is the caller's job; a context
 *                         created while muted starts at 0.0001.
 *   attach(ac)          — bind the synth to an externally created
 *                         (Offline)AudioContext and reset state. For a
 *                         live context handed over inside a user gesture
 *                         this also runs the lifecycle foundation:
 *                         resume() in the handler, the one-sample silent
 *                         probe, tab-switch re-resume listeners and the
 *                         pause watch. Offline test contexts are left
 *                         untouched. Handles built before attach() keep
 *                         their old graph — create fresh handles after
 *                         attaching.
 *   Pause watch         — while RC.app reports the 'pause' state the
 *                         continuous voices (engine, sirens, skid) fade
 *                         to 0.0001; one-shots such as button clicks
 *                         stay audible, and the game's per-frame update
 *                         calls restore the loop levels when play
 *                         resumes.
 *   punchNode()         — where a short bang goes: past the compressor,
 *                         under a soft limit of its own, muted with the rest
 *   outputNode()        — diagnostic: the master gain node (for tapping
 *                         an analyser in tests).
 *   contextState()      — diagnostic: 'none' | the AudioContext state.
 *
 * Mix: sources -> master gain 0.70 -> compressor
 * (threshold -18 dB, knee 12, ratio 4, attack 0.003 s, release 0.25 s)
 * -> destination. One 2 s white-noise buffer is generated at the context
 * sample rate and reused. Ramps are at least 0.005 s and never ramp
 * exponentially to exactly zero (0.0001 is used). Classic script;
 * self-registers window.RC; functions only — no WebAudio object is
 * touched at top level, so script order never matters.
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};

  var ctx = null;          /* created lazily on the first user gesture */
  var master = null;
  var punch = null;
  var PUNCH = 0.6;             /* of full scale, the most the bangs can reach */
  var noiseBuf = null;
  var muted = false;
  var gestureBound = false;
  var activeSirens = [];
  var lastCrash = -1;
  var crashVoices = 0;
  var hornState = null;
  var lastTrafficHorn = -1;
  var activated = null;     /* context the lifecycle foundation ran for */
  var resumeBound = null;   /* context with tab-switch re-resume listeners */
  var pauseTimer = null;
  var pausedNow = false;
  var engineVoices = [];    /* built engine node-sets (out gain tracked) */
  var skidVoices = [];      /* built skid node-sets (g gain tracked) */

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  /* Build the master chain and the shared noise buffer on a context. */
  function buildChain(ac) {
    var comp = ac.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
    master = ac.createGain();
    master.gain.value = muted ? 0.0001 : 0.70;
    master.connect(comp);
    comp.connect(ac.destination);
    /* short bangs go round the compressor, which would press them down into
       the engine; a soft limit of their own keeps a run of them under PUNCH */
    punch = ac.createGain();
    punch.gain.value = master.gain.value;
    var limit = ac.createWaveShaper(), curve = new Float32Array(1025);
    for (var k = 0; k < curve.length; k++) curve[k] = PUNCH * Math.tanh((k / 512 - 1) / PUNCH);
    limit.curve = curve;
    punch.connect(limit);
    limit.connect(ac.destination);
    var len = Math.floor(ac.sampleRate * 2);
    noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  function ensureCtx() {
    if (ctx) return ctx;
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    buildChain(ctx);
    activateLifecycle(ctx);
    return ctx;
  }

  /* ---- lifecycle foundation (unlock, lifecycle and output) ---- */

  function isLive(ac) {
    /* OfflineAudioContext (tests) has startRendering; leave it untouched. */
    return ac && typeof ac.startRendering !== 'function';
  }

  /* One-sample silent buffer started inside the unlock gesture: the
     classic mobile unlock probe. Silent by construction and
     disconnected when finished. */
  function startProbe(ac) {
    try {
      var b = ac.createBuffer(1, 1, ac.sampleRate);
      var s = ac.createBufferSource();
      s.buffer = b;
      s.connect(ac.destination);
      s.start(0);
      s.onended = function () { try { s.disconnect(); } catch (e) {} };
    } catch (e) {}
  }

  /* Tab-switch rule: the game is silent while it is out of sight, and
     sounds again on return. Where a browser refuses that without a touch
     (a phone after a call, say), the gesture listeners, bound for the life
     of the context, resume it on the next one. They never create a
     context. */
  function bindResume(ac) {
    if (resumeBound === ac || typeof ac.resume !== 'function' || !root.addEventListener) return;
    resumeBound = ac;
    function onGesture() {
      if (ctx !== ac || ac.state === 'running' || ac.state === 'closed') return;
      try { ac.resume(); } catch (e) {}
    }
    /* phones count the lift of a finger as the gesture, not the touch */
    ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click', 'keydown'].forEach(function (name) {
      root.addEventListener(name, onGesture, { passive: true });
    });
    var doc = root.document;
    if (!doc || !doc.addEventListener) return;
    doc.addEventListener('visibilitychange', function () {
      if (ctx !== ac || ac.state === 'closed') return;
      if (doc.hidden) { if (ac.suspend) ac.suspend(); } else onGesture();
    });
    root.addEventListener('pageshow', onGesture);
    root.addEventListener('focus', onGesture);
  }

  /* Lifecycle foundation for a live context, idempotent per context:
     resume inside the gesture that produced it (unconditionally the
     first time, so the call happens in the handler even when the
     context already starts running), the one-sample silent probe, the
     tab-switch re-resume listeners and the pause watch. Called from
     ensureCtx, attach and the unlock gesture handler. */
  function activateLifecycle(ac) {
    if (!isLive(ac)) return;
    if (activated !== ac) {
      activated = ac;
      if (typeof ac.resume === 'function') { try { ac.resume(); } catch (e) {} }
      startProbe(ac);
      bindResume(ac);
      watchPause(ac);
    } else if (ac.state !== 'running' && ac.state !== 'closed' &&
               typeof ac.resume === 'function') {
      try { ac.resume(); } catch (e) {}   /* tab switch: re-resume only */
    }
  }

  /* Continuous-voice output gains, for the pause fade. */
  function loopGains() {
    var list = [], i;
    for (i = 0; i < engineVoices.length; i++) list.push(engineVoices[i].out.gain);
    for (i = 0; i < activeSirens.length; i++) {
      var n = activeSirens[i].n;
      if (n) list.push(n.gain.gain);
    }
    for (i = 0; i < skidVoices.length; i++) list.push(skidVoices[i].g.gain);
    return list;
  }

  /* Pause rule: while the game is paused the continuous voices (engine,
     sirens, skid) fade to silence; one-shots such as button clicks stay
     audible. The game's per-frame update calls (setRpm, setPosition,
     skid set) restore the levels on the first frames after the pause
     ends, so only the fade-down happens here. The state is polled
     because this module must not depend on script load order. */
  function watchPause(ac) {
    if (pauseTimer || typeof ac.resume !== 'function' || !root.setInterval) return;
    pauseTimer = root.setInterval(function () {
      if (ctx !== ac || !RC.app || typeof RC.app.getState !== 'function') return;
      var st = null;
      try { st = RC.app.getState(); } catch (e) { return; }
      var want = st === 'pause';
      if (want === pausedNow) return;
      pausedNow = want;
      if (!want) return;
      var t = ac.currentTime;
      var list = loopGains();
      for (var i = 0; i < list.length; i++) {
        try {
          var g = list[i];
          g.cancelScheduledValues(t);
          g.setValueAtTime(Math.max(g.value, 0.0001), t);
          g.setTargetAtTime(0.0001, t, 0.02);
        } catch (e) {}
      }
    }, 200);
  }

  /* ---- engine ---- */

  function engine() {
    var e = { r: 0, throttle: null, speed: 0, braking: false, started: false, n: null };

    function build() {
      var out = ctx.createGain(); out.gain.value = 0.0001;
      var eg = ctx.createGain(); eg.gain.value = 0.0001;
      var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 450; lp.Q.value = 0.7;
      var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 30;
      var o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 45;
      var g1 = ctx.createGain(); g1.gain.value = 0.50;
      var o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 90;
      var g2 = ctx.createGain(); g2.gain.value = 0.30;
      var o3 = ctx.createOscillator(); o3.type = 'triangle'; o3.frequency.value = 135;
      var g3 = ctx.createGain(); g3.gain.value = 0.20;
      o1.connect(g1); o2.connect(g2); o3.connect(g3);
      g1.connect(lp); g2.connect(lp); g3.connect(lp);
      var noise = ctx.createBufferSource(); noise.buffer = noiseBuf; noise.loop = true;
      var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 180; bp.Q.value = 0.8;
      var ng = ctx.createGain(); ng.gain.value = 0.0001;
      noise.connect(bp); bp.connect(ng); ng.connect(lp);
      lp.connect(hp); hp.connect(eg); eg.connect(out); out.connect(master);
      var tire = ctx.createBufferSource(); tire.buffer = noiseBuf; tire.loop = true;
      var tlp = ctx.createBiquadFilter(); tlp.type = 'lowpass'; tlp.frequency.value = 250;
      var tg = ctx.createGain(); tg.gain.value = 0.0001;
      tire.connect(tlp); tlp.connect(tg); tg.connect(out);
      var wind = ctx.createBufferSource(); wind.buffer = noiseBuf; wind.loop = true;
      var whp = ctx.createBiquadFilter(); whp.type = 'highpass'; whp.frequency.value = 700;
      var wg = ctx.createGain(); wg.gain.value = 0.0001;
      wind.connect(whp); whp.connect(wg); wg.connect(out);
      var nodes = { out: out, eg: eg, lp: lp, o1: o1, o2: o2, o3: o3, bp: bp, ng: ng,
               noise: noise, tire: tire, tg: tg, wind: wind, wg: wg };
      engineVoices.push(nodes);
      return nodes;
    }

    function apply() {
      if (!ctx || !e.n) return;
      var n = e.n, t = ctx.currentTime, r = e.r;
      var f0 = 45 + 155 * r;
      var gain = 0.035 + 0.085 * r;
      var cutoff = 450 + 2400 * r;
      if (e.throttle !== null) {
        gain += 0.025 * e.throttle;
        cutoff += 900 * e.throttle;
        if (e.throttle < 0.05) {
          var rpm = 800 + 5200 * r;
          if (rpm > 2000) gain *= 0.80;      /* closed-throttle overrun */
          if (e.braking) gain *= 0.85;
        }
      }
      cutoff = clamp(cutoff, 450, 4200);
      n.o1.frequency.setTargetAtTime(f0, t, 0.06);
      n.o2.frequency.setTargetAtTime(2 * f0, t, 0.06);
      n.o3.frequency.setTargetAtTime(3 * f0, t, 0.06);
      n.bp.frequency.setTargetAtTime(4 * f0, t, 0.06);
      n.lp.frequency.setTargetAtTime(cutoff, t, 0.06);
      n.ng.gain.setTargetAtTime(Math.max(0.008 + 0.020 * r, 0.0001), t, 0.06);
      n.eg.gain.setTargetAtTime(Math.max(gain, 0.0001), t, 0.05);
      var v = clamp(e.speed / 140, 0, 1);
      n.tg.gain.setTargetAtTime(Math.max(0.018 * v, 0.0001), t, 0.033);
      n.wg.gain.setTargetAtTime(Math.max(0.035 * v * v, 0.0001), t, 0.05);
    }

    return {
      start: function () {
        if (!ctx || e.started) return;
        if (!e.n) e.n = build();
        var t = ctx.currentTime, n = e.n;
        n.o1.start(t); n.o2.start(t); n.o3.start(t);
        n.noise.start(t); n.tire.start(t); n.wind.start(t);
        n.out.gain.cancelScheduledValues(t);
        n.out.gain.setValueAtTime(0.0001, t);
        n.out.gain.exponentialRampToValueAtTime(1, t + 0.25);
        e.started = true;
        apply();
      },
      stop: function () {
        if (!ctx || !e.started || !e.n) return;
        var t = ctx.currentTime, n = e.n;
        n.out.gain.cancelScheduledValues(t);
        n.out.gain.setValueAtTime(Math.max(n.out.gain.value, 0.0001), t);
        n.out.gain.exponentialRampToValueAtTime(0.0001, t + 0.20);
        [n.o1, n.o2, n.o3, n.noise, n.tire, n.wind].forEach(function (s) {
          try { s.stop(t + 0.25); } catch (err) {}
        });
        e.started = false;
        var ix = engineVoices.indexOf(e.n);
        if (ix >= 0) engineVoices.splice(ix, 1);
        e.n = null;
      },
      setRpm: function (r) { e.r = clamp(r, 0, 1); apply(); },
      setThrottle: function (v) { e.throttle = clamp(v, 0, 1); apply(); },
      setSpeed: function (kmh) { e.speed = Math.max(0, kmh); apply(); },
      setBraking: function (b) { e.braking = !!b; apply(); }
    };
  }

  /* ---- sirens ---- */

  var SIREN_PATTERNS = {
    police: {
      wave: 'triangle', lp: 3200, near: 0.10, cycle: 4.8,
      schedule: function (freq, t0) {
        freq.setValueAtTime(700, t0);
        freq.linearRampToValueAtTime(1400, t0 + 2.4);
        freq.linearRampToValueAtTime(700, t0 + 4.8);
      }
    },
    ambulance: {
      wave: 'square', lp: 2400, near: 0.085, cycle: 1.0,
      schedule: function (freq, t0, gate) {
        /* A short dip at each change separates the two notes. */
        for (var i = 0; i < 2; i++) {
          var t = t0 + i * 0.5;
          freq.setValueAtTime(i ? 650 : 950, t);
          freq.setValueAtTime(i ? 650 : 950, t + 0.485);
          freq.linearRampToValueAtTime(i ? 950 : 650, t + 0.5);
          gate.setValueAtTime(0.65, t);
          gate.linearRampToValueAtTime(1, t + 0.03);
          gate.setValueAtTime(1, t + 0.47);
          gate.linearRampToValueAtTime(0.65, t + 0.5);
        }
      }
    },
    fire: {
      wave: 'sawtooth', lp: 2200, near: 0.105, cycle: 7.1,
      schedule: function (freq, t0, gate) {
        /* The rotor winds up under power, then coasts down more slowly. */
        freq.setValueAtTime(330, t0);
        freq.linearRampToValueAtTime(640, t0 + 0.85);
        freq.linearRampToValueAtTime(810, t0 + 1.8);
        freq.linearRampToValueAtTime(855, t0 + 2.5);
        freq.linearRampToValueAtTime(820, t0 + 3.2);
        freq.linearRampToValueAtTime(600, t0 + 4.8);
        freq.linearRampToValueAtTime(400, t0 + 6.4);
        freq.linearRampToValueAtTime(330, t0 + 7.1);
        gate.setValueAtTime(0.55, t0);
        gate.linearRampToValueAtTime(1, t0 + 1.8);
        gate.setValueAtTime(1, t0 + 3.2);
        gate.linearRampToValueAtTime(0.55, t0 + 7.1);
      }
    }
  };

  /* Police cruisers keep a slow wail but not one harsh shared pitch.
     Sine variants soften the top; triangle variants retain a little grit. */
  var POLICE_VARIANTS = [
    { wave: 'triangle', lp: 2500, near: 0.085, cycle: 5.6, lo: 620, hi: 1180 },
    { wave: 'sine',     lp: 2200, near: 0.095, cycle: 6.4, lo: 480, hi: 920 },
    { wave: 'triangle', lp: 2600, near: 0.075, cycle: 4.8, lo: 740, hi: 1240 },
    { wave: 'sine',     lp: 2100, near: 0.085, cycle: 5.9, lo: 540, hi: 1020 }
  ];

  function policePattern(id) {
    var v = POLICE_VARIANTS[Math.abs(id || 0) % POLICE_VARIANTS.length];
    return {
      wave: v.wave, lp: v.lp, near: v.near, cycle: v.cycle,
      schedule: function (freq, t0) {
        freq.setValueAtTime(v.lo, t0);
        freq.linearRampToValueAtTime(v.hi, t0 + v.cycle / 2);
        freq.linearRampToValueAtTime(v.lo, t0 + v.cycle);
      }
    };
  }

  var SIREN_HORIZON = 600;   /* seconds of pattern scheduled ahead */

  /* WebAudio rejects negative event times. Clamp only the event time, not
     the cycle origin, so the phase and every following cycle stay aligned. */
  function scheduleParam(param) {
    return {
      setValueAtTime: function (value, time) {
        param.setValueAtTime(value, Math.max(0, time));
      },
      linearRampToValueAtTime: function (value, time) {
        param.linearRampToValueAtTime(value, Math.max(0, time));
      }
    };
  }

  function siren(type, id) {
    var numericId = Math.abs(id || 0);
    var pat = type === 'police' ? policePattern(numericId) :
      (SIREN_PATTERNS[type] || SIREN_PATTERNS.police);
    var h = { n: null, phase: (numericId * 0.37) % 1, nextHorn: null };

    function build() {
      var osc = ctx.createOscillator();
      osc.type = pat.wave;
      var gate = ctx.createGain(); gate.gain.value = 1;
      var srcLp = ctx.createBiquadFilter(); srcLp.type = 'lowpass'; srcLp.frequency.value = pat.lp;
      var distLp = ctx.createBiquadFilter(); distLp.type = 'lowpass'; distLp.frequency.value = 8000;
      var gain = ctx.createGain(); gain.gain.value = 0.0001;
      var pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      osc.connect(gate); gate.connect(srcLp); srcLp.connect(distLp); distLp.connect(gain);
      if (pan) { gain.connect(pan); pan.connect(master); } else { gain.connect(master); }

      /* Start at once and begin the pattern mid-cycle: the phase offset
         shifts the schedule into the past instead of delaying the start,
         so a new siren sounds within the 0.08 s fade-in whatever its id
         (events scheduled in the past apply immediately, in order, and
         ramps spanning now interpolate through it). */
      var t0 = ctx.currentTime + 0.08;
      var cycles = Math.ceil(SIREN_HORIZON / pat.cycle) + 1;
      var frequency = scheduleParam(osc.frequency), gateGain = scheduleParam(gate.gain);
      for (var k = 0; k < cycles; k++) {
        pat.schedule(frequency, t0 + (k - h.phase) * pat.cycle, gateGain);
      }
      gain.gain.setValueAtTime(0.0001, t0);
      /* fade in to the level for the handle's current distance, not the
         full near gain - a far siren must not pop at full loudness */
      gain.gain.exponentialRampToValueAtTime(Math.max(handle.level, 0.0001), t0 + 0.08);
      osc.start(t0);
      return { osc: osc, gate: gate, srcLp: srcLp, distLp: distLp, gain: gain, pan: pan };
    }

    /* The graph is built on the first call once a context exists, so a
       handle created before the first user gesture starts sounding
       after the unlock instead of staying silent or throwing. */
    function ensure() {
      if (!ctx || handle.stopped) return null;
      if (!h.n) {
        h.n = build();
        handle.n = h.n;
        activeSirens.push(handle);
        /* at most four simultaneous sirens: fade the oldest non-police first */
        while (activeSirens.length > 4) {
          var victim = null;
          for (var j = 0; j < activeSirens.length; j++) {
            if (activeSirens[j].type !== 'police') { victim = activeSirens[j]; break; }
          }
          if (!victim) victim = activeSirens[0];
          victim.stop();
        }
      }
      return h.n;
    }

    function airHorn(n, t) {
      /* Share the siren's distance filter, pan and stand-down fade. */
      var env = ctx.createGain();
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(0.65, t + 0.025);
      env.gain.setValueAtTime(0.6, t + 0.4);
      env.gain.linearRampToValueAtTime(0, t + 0.48);
      env.connect(n.srcLp);
      [170, 226].forEach(function (hz) {
        var bell = ctx.createOscillator();
        bell.type = 'sawtooth';
        bell.frequency.value = hz;
        bell.detune.value = n.osc.detune.value;
        bell.connect(env);
        bell.start(t);
        bell.stop(t + 0.49);
      });
    }

    var handle = {
      type: type,
      id: id || 0,
      level: pat.near,
      stopped: false,
      setPosition: function (d, relX, junction) {
        /* level first: build() fades in to handle.level, so a handle built
           on this call starts at the level for its distance, not at full */
        var att = Math.pow(clamp(1 - (d - 5) / 145, 0, 1), 2);
        handle.level = pat.near * att;
        var n = ensure();
        if (!n) return;
        var t = ctx.currentTime;
        n.gain.gain.setTargetAtTime(Math.max(handle.level, 0.0001), t, 0.05);
        n.distLp.frequency.setTargetAtTime(8000 + (1200 - 8000) * clamp((d - 5) / 145, 0, 1), t, 0.05);
        if (n.pan) n.pan.pan.setTargetAtTime(clamp((relX || 0) / 30, -1, 1) * 0.8, t, 0.05);
        /* Sample range over several frames. Ignore jumps and stale samples. */
        var dt = t - h.sampleTime;
        if (h.sampleTime === undefined || dt >= 0.08) {
          var radial = dt <= 0.5 ? (d - h.distance) / dt : 0;
          if (Math.abs(radial) > 85) radial = 0;
          n.osc.detune.setTargetAtTime(-1200 * Math.log2(1 + radial / 343), t, 0.075);
          h.sampleTime = t;
          h.distance = d;
        }
        if (type === 'fire' && junction !== h.junction) {
          h.junction = junction;
          if (junction != null && t >= h.nextHorn) {
            airHorn(n, t);
            h.nextHorn = t + 9;
          }
        }
        if (type === 'police') {
          if (h.nextHorn === null) h.nextHorn = t + 6 + (numericId % 4) * 2;
          /* One blast per interval, never a catch-up burst after a stall. */
          if (t >= h.nextHorn) {
            trafficHorn(d, relX, 0.5, 0.32);
            h.nextHorn = t + 20 + (numericId % 4) * 2;
          }
        }
      },
      stop: function () {
        if (handle.stopped) return;
        handle.stopped = true;
        var i = activeSirens.indexOf(handle);
        if (i >= 0) activeSirens.splice(i, 1);
        var n = h.n;
        if (!ctx || !n) return;
        var t = ctx.currentTime;
        n.gain.gain.cancelScheduledValues(t);
        n.gain.gain.setTargetAtTime(0.0001, t, 0.07);       /* ~0.25 s fade-out */
        n.gate.gain.cancelScheduledValues(t);
        n.gate.gain.setTargetAtTime(1, t, 0.02);
        try { n.osc.stop(t + 0.35); } catch (e) {}
        n.osc.onended = function () {
          try { n.osc.disconnect(); n.gate.disconnect(); n.srcLp.disconnect();
                n.distLp.disconnect(); n.gain.disconnect(); if (n.pan) n.pan.disconnect(); } catch (e) {}
        };
      }
    };
    return handle;
  }

  /* ---- crash ---- */

  function crash(intensity) {
    if (!ctx) return;
    var i = intensity === undefined ? 0.5 : clamp(intensity, 0, 1);
    var t = ctx.currentTime;
    if (t - lastCrash < 0.1) return;        /* 100 ms retrigger cooldown */
    if (crashVoices >= 3) return;           /* at most three voices */
    lastCrash = t;
    crashVoices++;

    var dur = 0.18 + 0.35 * i;
    var src = ctx.createBufferSource(); src.buffer = noiseBuf;
    var bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.value = 500 + 1800 * i; bp.Q.value = 0.7;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.08 + 0.20 * i, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp); bp.connect(g); g.connect(master);
    src.start(t); src.stop(t + dur + 0.05);
    src.onended = function () {
      crashVoices = Math.max(0, crashVoices - 1);
      try { src.disconnect(); bp.disconnect(); g.disconnect(); } catch (e) {}
    };

    var o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.25);
    var og = ctx.createGain();
    var tdur = 0.30 + 0.20 * i;
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.06 + 0.14 * i, t + 0.005);
    og.gain.exponentialRampToValueAtTime(0.0001, t + tdur);
    o.connect(og); og.connect(master);
    o.start(t); o.stop(t + tdur + 0.05);
    o.onended = function () { try { o.disconnect(); og.disconnect(); } catch (e) {} };

    [[310, 0.12], [467, 0.18], [719, 0.25]].forEach(function (row) {
      var mo = ctx.createOscillator(); mo.type = 'triangle'; mo.frequency.value = row[0];
      var mg = ctx.createGain();
      mg.gain.setValueAtTime(0.0001, t);
      mg.gain.exponentialRampToValueAtTime(Math.max(0.025 * i, 0.0001), t + 0.015);
      mg.gain.exponentialRampToValueAtTime(0.0001, t + row[1]);
      mo.connect(mg); mg.connect(master);
      mo.start(t); mo.stop(t + row[1] + 0.05);
      mo.onended = function () { try { mo.disconnect(); mg.disconnect(); } catch (e) {} };
    });

    if (i > 0.55) {                          /* heavy impact: second burst */
      var t2 = t + 0.06;
      var src2 = ctx.createBufferSource(); src2.buffer = noiseBuf;
      var bp2 = ctx.createBiquadFilter(); bp2.type = 'bandpass';
      bp2.frequency.value = 500 + 1800 * i; bp2.Q.value = 0.7;
      var g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.0001, t2);
      g2.gain.exponentialRampToValueAtTime((0.08 + 0.20 * i) * 0.4, t2 + 0.005);
      g2.gain.exponentialRampToValueAtTime(0.0001, t2 + dur);
      src2.connect(bp2); bp2.connect(g2); g2.connect(master);
      src2.start(t2); src2.stop(t2 + dur + 0.05);
      src2.onended = function () { try { src2.disconnect(); bp2.disconnect(); g2.disconnect(); } catch (e) {} };
    }
  }

  /* ---- skid ---- */

  function skid() {
    var h = { n: null, lastActive: -1 };

    function build() {
      var src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.9;
      var g = ctx.createGain(); g.gain.value = 0.0001;
      var ground = ctx.createGain();      /* how much the surface lets it squeal */
      src.connect(bp); bp.connect(g); g.connect(ground); ground.connect(master);
      src.start();
      return { src: src, bp: bp, g: g, ground: ground };
    }

    return {
      set: function (active, speedKmh, slip, surface) {
        if (!ctx) return;
        if (!h.n) { h.n = build(); skidVoices.push(h.n); }   /* lazy: handle may predate the unlock */
        var n = h.n, t = ctx.currentTime;
        var sp = Math.max(0, speedKmh || 0), sl = Math.max(0, slip || 0);
        n.bp.frequency.setTargetAtTime(900 + 900 * clamp(sp / 120, 0, 1), t, 0.05);
        n.ground.gain.setTargetAtTime(surface === undefined ? 1 : surface, t, 0.12);
        var on = active && sp > 12 && sl > 0.25;
        if (on) {
          h.lastActive = t;
          var target = Math.min(0.11,
            0.11 * clamp((sp - 12) / 70, 0, 1) * clamp((sl - 0.20) / 0.80, 0, 1));
          n.g.gain.setTargetAtTime(Math.max(target, 0.0001), t, 0.02);
        } else if (t - h.lastActive > 0.15) {
          n.g.gain.setTargetAtTime(0.0001, t, 0.06);
        }
      },
      stop: function () {
        if (!ctx || !h.n) return;
        var n = h.n, t = ctx.currentTime;
        var ix = skidVoices.indexOf(n);
        if (ix >= 0) skidVoices.splice(ix, 1);
        n.g.gain.cancelScheduledValues(t);
        n.g.gain.setTargetAtTime(0.0001, t, 0.06);
        try { n.src.stop(t + 0.3); } catch (e) {}
        h.n = null;
      }
    };
  }

  /* ---- horn ---- */

  /* Release ONE press's voices. The state is passed in, never read from
     the shared hornState: a timer left over from an earlier press must
     never release a later one (measured: a previous press's 1.5 s max
     timer cut a later press at 1.15 s, under the 0.12 s minimum). */
  function releaseHorn(st) {
    if (!ctx || !st || st.released) return;
    st.released = true;
    var t = ctx.currentTime;
    st.g.gain.cancelScheduledValues(t);
    st.g.gain.setValueAtTime(Math.max(st.g.gain.value, 0.0001), t);
    st.g.gain.exponentialRampToValueAtTime(0.0001, t + 0.080);
    setTimeout(function () {
      try { st.o1.stop(); st.o2.stop(); } catch (e) {}
      try {
        st.o1.disconnect(); st.o2.disconnect(); st.m1.disconnect();
        st.m2.disconnect(); st.lp.disconnect(); st.g.disconnect();
      } catch (e) {}
      if (hornState === st) hornState = null;
    }, 120);
  }

  function horn(down) {
    if (!ctx) return;
    var t = ctx.currentTime;
    if (down === false) {
      var cur = hornState;
      if (!cur || cur.released || cur.releasePending) return;
      cur.releasePending = true;
      var wait = Math.max(0, 0.12 - (t - cur.start));   /* minimum 0.12 s, per press */
      setTimeout(function () { releaseHorn(cur); }, wait * 1000);
      return;
    }
    /* No retrigger while a press is held; once its release input has
       arrived (pending or done) a new press may start, so a fast double
       tap sounds both presses instead of losing the second. */
    if (hornState && !hornState.released && !hornState.releasePending) return;
    var o1 = ctx.createOscillator(); o1.type = 'triangle'; o1.frequency.value = 392;
    var o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 494;
    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    var g = ctx.createGain();
    var m1 = ctx.createGain(); m1.gain.value = 0.5;
    var m2 = ctx.createGain(); m2.gain.value = 0.5;
    o1.connect(m1); o2.connect(m2); m1.connect(lp); m2.connect(lp); lp.connect(g); g.connect(master);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.010);
    o1.start(t); o2.start(t);
    var st = { start: t, o1: o1, o2: o2, m1: m1, m2: m2, lp: lp, g: g,
               released: false, releasePending: false };
    hornState = st;
    setTimeout(function () { releaseHorn(st); }, 1500);   /* maximum 1.5 s, per press */
    if (down === undefined) setTimeout(function () { releaseHorn(st); }, 250); /* bare call = blast */
  }

  /* ---- traffic horn (other vehicles) ---- */

  function trafficHorn(d, relX, dur, level) {
    if (!ctx) return;
    var t = ctx.currentTime;
    /* 0.2 s retrigger cooldown on one clock; a fresh (offline) context
       whose clock restarted at or below the last blast still sounds. */
    if (t > lastTrafficHorn && t - lastTrafficHorn < 0.2) return;
    lastTrafficHorn = t;
    var dist = Math.max(0, d || 0);
    var att = Math.pow(clamp(1 - (dist - 5) / 145, 0, 1), 2);
    if (att <= 0) return;                       /* silent at 150 m and beyond */
    var len = clamp(dur === undefined ? 0.4 : dur, 0.25, 0.50);

    var o1 = ctx.createOscillator(); o1.type = 'triangle'; o1.frequency.value = 392;
    var o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 494;
    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    var distLp = ctx.createBiquadFilter(); distLp.type = 'lowpass';
    distLp.frequency.value = 8000 + (1200 - 8000) * clamp((dist - 5) / 145, 0, 1);
    var g = ctx.createGain();
    var pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    var m1 = ctx.createGain(); m1.gain.value = 0.5;
    var m2 = ctx.createGain(); m2.gain.value = 0.5;
    o1.connect(m1); o2.connect(m2); m1.connect(lp); m2.connect(lp);
    lp.connect(distLp); distLp.connect(g);
    if (pan) { g.connect(pan); pan.connect(master); } else { g.connect(master); }

    var hornLevel = level === undefined ? 0.06 : level;
    var peak = Math.max(hornLevel * att, 0.0001);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.010);
    g.gain.setValueAtTime(peak, t + len - 0.080);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    if (pan) pan.pan.setValueAtTime(clamp((relX || 0) / 30, -1, 1) * 0.8, t);
    o1.start(t); o2.start(t);
    o1.stop(t + len + 0.05); o2.stop(t + len + 0.05);
    o1.onended = function () {
      try {
        o1.disconnect(); o2.disconnect(); m1.disconnect(); m2.disconnect();
        lp.disconnect(); distLp.disconnect(); g.disconnect();
        if (pan) pan.disconnect();
      } catch (e) {}
    };
  }

  /* ---- UI click ---- */

  function click() {
    if (!ctx) return;
    var t = ctx.currentTime;
    var o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(1400, t);
    o.frequency.exponentialRampToValueAtTime(900, t + 0.040);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.035, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + 0.09);
    o.onended = function () { try { o.disconnect(); g.disconnect(); } catch (e) {} };
    var n = ctx.createBufferSource(); n.buffer = noiseBuf;
    var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3000;
    var ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.010, t + 0.002);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.010);
    n.connect(hp); hp.connect(ng); ng.connect(master);
    n.start(t); n.stop(t + 0.02);
    n.onended = function () { try { n.disconnect(); hp.disconnect(); ng.disconnect(); } catch (e) {} };
  }

  /* ---- voice helpers (consumed by other audio tasks) ---- */

  /* Shared envelope: attack of at least 0.005 s, exponential release to
     0.0001 (never exactly zero), total length dur seconds. */
  function voiceEnvelope(g, t, peak, attack, dur, release) {
    var a = Math.min(Math.max(attack, 0.005), dur * 0.5);
    var r = Math.min(Math.max(release, 0.005), dur - a);
    var p = Math.max(peak, 0.0001);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(p, t + a);
    g.gain.setValueAtTime(p, t + Math.max(dur - r, a));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  function voiceFilter(src, f, t, dur) {
    var bq = ctx.createBiquadFilter();
    bq.type = f.type || 'lowpass';
    bq.frequency.setValueAtTime(Math.max(f.freq || 1000, 20), t);
    if (f.freqEnd) {
      bq.frequency.exponentialRampToValueAtTime(Math.max(f.freqEnd, 20), t + dur);
    }
    if (f.q !== undefined) bq.Q.value = f.q;
    src.connect(bq);
    return bq;
  }

  /* oscVoice(opts) — one oscillator voice with gain/filter envelopes:
   *   opts.type ('sine' default), freq, freqEnd?, dur (0.2 s default),
   *   peak (0.05 default), attack?/release? (>= 0.005 s), when? (audio
   *   clock time, default now), filter? { type, freq, freqEnd?, q? },
   *   dest? (default the master gain).
   * Builds osc -> (filter) -> gain -> dest, schedules the envelope,
   * stops and disconnects every node when finished. Silent no-op handle
   * before a context exists. Returns { stop(fadeSec?) }.
   * noiseVoice(opts) — the same envelope from the shared 2 s noise
   * buffer: { dur, peak, attack?, release?, when?, filter?, dest?,
   * rate? (playbackRate) }. */
  function makeVoice(source, nodes, g, t, dur, opts) {
    var handle = { stopped: false };
    var peak = opts.peak === undefined ? 0.05 : opts.peak;
    var attack = opts.attack === undefined ? 0.005 : opts.attack;
    var release = opts.release === undefined ? Math.min(0.05, dur / 2) : opts.release;
    voiceEnvelope(g, t, peak, attack, dur, release);
    source.start(t);
    source.stop(t + dur + 0.02);
    source.onended = function () {
      handle.stopped = true;
      for (var i = 0; i < nodes.length; i++) {
        try { nodes[i].disconnect(); } catch (e) {}
      }
    };
    handle.stop = function (fadeSec) {
      if (handle.stopped || !ctx) return;
      handle.stopped = true;
      var t2 = ctx.currentTime;
      var f = Math.max(fadeSec === undefined ? 0.02 : fadeSec, 0.005);
      try {
        g.gain.cancelScheduledValues(t2);
        g.gain.setValueAtTime(Math.max(g.gain.value, 0.0001), t2);
        g.gain.exponentialRampToValueAtTime(0.0001, t2 + f);
        source.stop(t2 + f + 0.02);
      } catch (e) {}
    };
    return handle;
  }

  function oscVoice(opts) {
    opts = opts || {};
    if (!ctx) return { stopped: true, stop: function () {} };
    var t = opts.when === undefined ? ctx.currentTime : opts.when;
    var dur = Math.max(opts.dur === undefined ? 0.2 : opts.dur, 0.02);
    var o = ctx.createOscillator();
    o.type = opts.type || 'sine';
    o.frequency.setValueAtTime(Math.max(opts.freq || 440, 1), t);
    if (opts.freqEnd) {
      o.frequency.exponentialRampToValueAtTime(Math.max(opts.freqEnd, 1), t + dur);
    }
    var g = ctx.createGain();
    var nodes = [o, g];
    var tail = o;
    if (opts.filter) {
      var bq = voiceFilter(o, opts.filter, t, dur);
      nodes.push(bq);
      tail = bq;
    }
    tail.connect(g);
    g.connect(opts.dest || master);
    return makeVoice(o, nodes, g, t, dur, opts);
  }

  function noiseVoice(opts) {
    opts = opts || {};
    if (!ctx) return { stopped: true, stop: function () {} };
    var t = opts.when === undefined ? ctx.currentTime : opts.when;
    var dur = Math.max(opts.dur === undefined ? 0.2 : opts.dur, 0.02);
    var src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    if (opts.rate) src.playbackRate.value = opts.rate;
    var g = ctx.createGain();
    var nodes = [src, g];
    var tail = src;
    if (opts.filter) {
      var bq = voiceFilter(src, opts.filter, t, dur);
      nodes.push(bq);
      tail = bq;
    }
    tail.connect(g);
    g.connect(opts.dest || master);
    return makeVoice(src, nodes, g, t, dur, opts);
  }

  /* ---- unlock, mute, diagnostics ---- */

  function unlockOnGesture(onUnlock) {
    if (gestureBound) return;
    gestureBound = true;
    if (!root.addEventListener) return;
    function onGesture(ev) {
      /* Guarded lazy creation: the first direct gesture creates the one
         context (or reuses an attached one); later gestures only
         re-resume a suspended context after a tab switch and never
         click again, so auto-repeat keys cannot machine-gun clicks. */
      var first = !ctx || activated !== ctx;
      var ac = ctx || ensureCtx();
      if (!ac) return;
      activateLifecycle(ac);
      if (!first) return;
      var p = (ac.state === 'running' || typeof ac.resume !== 'function')
        ? Promise.resolve() : ac.resume();
      p.then(function () {
        var t = ev && ev.target;
        if (t && t.closest && t.closest('button, input, [role="button"]')) click();
        if (typeof onUnlock === 'function') onUnlock();
      });
    }
    /* phones count the lift of a finger as the gesture, not the touch */
    ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click', 'keydown'].forEach(function (name) {
      root.addEventListener(name, onGesture, { passive: true });
    });
    var doc = root.document;
    if (!doc || !doc.addEventListener) return;
    doc.addEventListener('visibilitychange', function () {
      if (ctx !== ac || ac.state === 'closed') return;
      if (doc.hidden) { if (ac.suspend) ac.suspend(); } else onGesture();
    });
    root.addEventListener('pageshow', onGesture);
    root.addEventListener('focus', onGesture);
  }

  function setMuted(m) {
    muted = !!m;
    if (!ctx || !master) return;
    var t = ctx.currentTime;
    [master, punch].forEach(function (bus) {
      bus.gain.cancelScheduledValues(t);
      bus.gain.setValueAtTime(Math.max(bus.gain.value, 0.0001), t);
      bus.gain.linearRampToValueAtTime(muted ? 0.0001 : 0.70, t + (muted ? 0.04 : 0.08));
    });
  }

  function attach(ac) {
    ctx = ac;
    activeSirens = [];
    lastCrash = -1;
    crashVoices = 0;
    hornState = null;
    pausedNow = false;
    if (pauseTimer) { try { root.clearInterval(pauseTimer); } catch (e) {} pauseTimer = null; }
    buildChain(ac);
    /* The context arrived inside a user gesture (audio.js hands it over
       there), so the lifecycle foundation runs now: resume in the
       handler, the one-sample silent probe, tab-switch re-resume
       listeners and the pause watch. Offline test contexts are left
       untouched by activateLifecycle. */
    activateLifecycle(ac);
    return api;
  }

  function outputNode() { return master; }
  function punchNode() { return punch; }
  function contextState() { return ctx ? ctx.state : 'none'; }

  var api = {
    engine: engine,
    siren: siren,
    crash: crash,
    skid: skid,
    horn: horn,
    trafficHorn: trafficHorn,
    click: click,
    oscVoice: oscVoice,
    noiseVoice: noiseVoice,
    unlockOnGesture: unlockOnGesture,
    setMuted: setMuted,
    attach: attach,
    outputNode: outputNode,
    punchNode: punchNode,
    contextState: contextState
  };
  RC.synth = api;
})();
