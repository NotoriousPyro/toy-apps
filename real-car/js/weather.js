/* Real Car — weather: fog and light follow the weather state.
 *
 * RC.weather = { init(), stateAt(seconds), time(), state: { name, blend } }
 *
 * Two states from RC.data.atmosphere.weather (js/data/atmosphere.js):
 * clear, which repeats the merged daylight base look, and foggy, dense haze
 * under a dimmer sun. A fixed timed cycle runs on a clock that starts with
 * the first applied frame: clear, transition, foggy, transition, repeat —
 * the same timeline on every reload. stateAt(seconds) is the pure timeline
 * function; the module's own tick applies it to the exported scene interfaces
 * (RC.core.scene fog, RC.core.sun), blending fog color, near/far and sun
 * intensity/color so transitions never pop. When the day cycle module is
 * present it composes the weather into its own application, so this module
 * then only keeps its state live (RC.weather.state) and leaves the scene
 * to it.
 *
 * The module self-starts its tick on load because the app shell does not
 * call it yet; init() is exported and idempotent so the shell can call it
 * later, and the shell also owns the index.html script tag. world.js applies the base atmosphere
 * once at init and never per frame, so nothing here fights it.
 *
 * Classic script, self-registers on window.RC. No THREE; reads the app
 * state (and the controls overlay element) for its clock gate, like the
 * day cycle does.
 */
window.RC = window.RC || {};
RC.weather = (function () {
  'use strict';

  var clock = 0;
  var last = 0;
  var started = false;
  var state = { name: 'clear', from: 'clear', to: 'clear', blend: 0 };

  function data() {
    return (RC.data && RC.data.atmosphere && RC.data.atmosphere.weather) || null;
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
    return rgbToHex([
      lerp(ca[0], cb[0], t),
      lerp(ca[1], cb[1], t),
      lerp(ca[2], cb[2], t)
    ]);
  }

  /* Pure timeline: where the cycle is at t seconds. */
  function stateAt(t) {
    var w = data();
    if (!w || !w.cycle || !w.states) {
      return { name: 'clear', from: 'clear', to: 'clear', blend: 0 };
    }
    var c = w.cycle;
    var clear = c.clear || 45;
    var trans = c.transition || 10;
    var foggy = c.foggy || 45;
    var period = clear + trans + foggy + trans;
    var phase = ((t % period) + period) % period;
    if (phase < clear) {
      return { name: 'clear', from: 'clear', to: 'clear', blend: 0 };
    }
    if (phase < clear + trans) {
      return { name: 'transition', from: 'clear', to: 'foggy', blend: (phase - clear) / trans };
    }
    if (phase < clear + trans + foggy) {
      return { name: 'foggy', from: 'foggy', to: 'foggy', blend: 0 };
    }
    return {
      name: 'transition',
      from: 'foggy',
      to: 'clear',
      blend: (phase - clear - trans - foggy) / trans
    };
  }

  function apply(s) {
    var w = data();
    var scene = RC.core && RC.core.scene;
    var sun = RC.core && RC.core.sun;
    if (!w || !w.states || !scene || !scene.fog || !sun) return false;
    var A = w.states[s.from], B = w.states[s.to];
    if (!A || !B || !A.fog || !B.fog || !A.sun || !B.sun) return false;
    var t = s.blend;
    state.name = s.name;
    state.from = s.from;
    state.to = s.to;
    state.blend = s.blend;
    /* The day cycle module composes the weather into its own application
       every frame, so while it is present this module only keeps its
       state live and leaves fog and sun to it - writing them here too
       would fight it, whichever of the two runs last in the frame. */
    if (RC.daycycle) return true;
    scene.fog.near = lerp(A.fog.near, B.fog.near, t);
    scene.fog.far = lerp(A.fog.far, B.fog.far, t);
    scene.fog.color.setStyle(lerpColor(A.fog.color, B.fog.color, t));
    sun.intensity = lerp(A.sun.intensity, B.sun.intensity, t);
    sun.color.setStyle(lerpColor(A.sun.color, B.sun.color, t));
    return true;
  }

  function tick(now) {
    if (!started) return;
    if (!last) last = now;
    var dt = (now - last) / 1000;
    last = now;
    if (dt > 0.05) dt = 0.05;
    if (dt < 0) dt = 0;
    var scene = RC.core && RC.core.scene;
    if (scene && scene.fog) {
      /* Only advance while the player has control, mirroring the day
         cycle's driving() gate, so both clocks start together at round
         start and pause together; the state still applies every frame
         so a paused frame keeps its composition. */
      if (driving()) clock += dt;
      apply(stateAt(clock));
    }
    requestAnimationFrame(tick);
  }

  /* Same gate as the day cycle: play state, and not the first-play
     controls screen (which shows over play). */
  function driving() {
    if (!RC.app || typeof RC.app.getState !== 'function') return true;
    if (RC.app.getState() !== 'play') return false;
    var c = typeof document !== 'undefined' && document.getElementById('controls-overlay');
    return !(c && c.style.display === 'flex');
  }

  function init() {
    if (started) return;
    started = true;
    last = 0;
    requestAnimationFrame(tick);
  }

  init();

  return {
    init: init,
    stateAt: stateAt,
    time: function () { return clock; },
    state: state
  };
})();
