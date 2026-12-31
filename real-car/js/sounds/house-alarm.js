/* Real Car — burglar alarm of a house, extending RC.synth from
 * js/sounds/synth.js: a shrill electronic box that jumps between two high
 * tones, breaks off for a moment and starts again, with a faint echo from
 * the street. Far higher and choppier than the vehicle sirens.
 *
 * RC.synth.houseAlarm(distance?, seconds?)
 *   -> { stop(), setDistance(metres), duration }
 *
 * It rings until stop(), or for the given seconds; duration is Infinity or
 * those seconds. Distance (default 5 m) fades it like the sirens: full up
 * to 5 m, silent from 150 m, and duller on the way. Call setDistance() as
 * the player moves. stop() is silent within 0.1 s and may be repeated.
 * It goes quiet by itself while the game is paused.
 *
 * Classic script, either file order, like js/sounds/ambience.js. Nothing is
 * created before the call. It plays through RC.synth.outputNode(), so mute
 * and volume apply; before the first unlock gesture it is silent and
 * returns a handle that does nothing. No samples and no URLs. */
(function () {
  'use strict';

  var LEVEL = 0.075;                  /* near peak; a siren has 0.10 */
  var HIGH = 2850, LOW = 2280;        /* Hz */
  var STEP = 0.14, STEPS = 6;         /* one burst: six tones in turn */
  var CYCLE = 1.25;                   /* s, burst and break */
  var ECHO_AT = 0.11, ECHO = 0.16;
  var cycle = null;

  /* One cycle, looped by the audio thread, so the rhythm needs no timer. */
  function cycleBuffer(ctx) {
    if (cycle && cycle.sampleRate === ctx.sampleRate) return cycle;
    var rate = ctx.sampleRate, length = Math.round(CYCLE * rate);
    var dry = new Float32Array(length), phase = 0;
    for (var i = 0; i < Math.round(STEP * STEPS * rate); i++) {
      var step = Math.floor(i / rate / STEP);
      var into = i / rate - step * STEP;
      phase += 2 * Math.PI * (step % 2 ? LOW : HIGH) / rate;
      /* the short dip at each change keeps it from clicking */
      var edge = Math.min(1, into / 0.004, (STEP - into) / 0.006);
      dry[i] = edge * (0.72 * Math.sin(phase) + 0.12 * Math.sin(2 * phase) +
        0.16 * Math.sin(3 * phase));
    }
    cycle = ctx.createBuffer(1, length, rate);
    var data = cycle.getChannelData(0), late = Math.round(ECHO_AT * rate);
    for (i = 0; i < length; i++) {
      data[i] = dry[i] + ECHO * dry[(i - late + length) % length] +
        ECHO * 0.5 * dry[(i - 2 * late + length) % length];
    }
    return cycle;
  }

  function houseAlarm(distance, seconds) {
    var synth = window.RC && window.RC.synth;
    var master = synth && synth.outputNode && synth.outputNode();
    if (!master) return { stop: function () {}, setDistance: function () {}, duration: 0 };

    var ctx = master.context, stopped = false, paused = false, at = 5;
    var source = ctx.createBufferSource();
    var far = ctx.createBiquadFilter(), gain = ctx.createGain(), fade = ctx.createGain();
    source.buffer = cycleBuffer(ctx);
    source.loop = true;
    far.type = 'lowpass';
    far.Q.value = 0.5;
    source.connect(far).connect(gain).connect(fade).connect(master);
    source.onended = function () {
      stopped = true;
      clearInterval(watch);
      [source, far, gain, fade].forEach(function (node) { node.disconnect(); });
    };

    function setDistance(metres, now) {
      if (stopped || !isFinite(metres)) return;
      at = metres;
      var away = Math.min(1, Math.max(0, (metres - 5) / 145));
      var level = paused ? 0 : LEVEL * (1 - away) * (1 - away), cutoff = 9000 - 6500 * away;
      if (now) {
        gain.gain.value = level;
        far.frequency.value = cutoff;
      } else {
        gain.gain.setTargetAtTime(level, ctx.currentTime, 0.08);
        far.frequency.setTargetAtTime(cutoff, ctx.currentTime, 0.08);
      }
    }
    setDistance(isFinite(distance) ? distance : 5, true);
    source.start();
    /* the pause of synth.js only knows its own loops */
    var watch = setInterval(function () {
      var app = window.RC.app;
      var pause = !!app && !!app.getState && app.getState() === 'pause';
      if (pause === paused) return;
      paused = pause;
      setDistance(at);
    }, 200);
    var limited = seconds > 0 && isFinite(seconds);
    if (limited) {
      fade.gain.setTargetAtTime(0, ctx.currentTime + seconds - 0.08, 0.015);
      source.stop(ctx.currentTime + seconds);
    }

    return {
      duration: limited ? seconds : Infinity,
      setDistance: function (metres) { setDistance(metres); },
      stop: function () {
        if (stopped) return;
        stopped = true;
        fade.gain.cancelScheduledValues(ctx.currentTime);
        fade.gain.setTargetAtTime(0, ctx.currentTime, 0.015);
        source.stop(ctx.currentTime + 0.08);
      }
    };
  }

  function register() {
    window.RC = window.RC || {};
    window.RC.synth = window.RC.synth || {};
    window.RC.synth.houseAlarm = houseAlarm;
  }
  register();
  /* synth.js replaces RC.synth when it loads later */
  document.addEventListener('DOMContentLoaded', register);
})();
