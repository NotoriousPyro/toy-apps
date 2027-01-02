/* Real Car — tuning audio: what fitted parts do to the sound of the car.
 * A freer exhaust opens the engine note and burbles under it, most on the
 * overrun; a freer intake adds the roar of the air drawn in under load; a
 * turbo whistles as high as its rotor turns, rushes with the air it moves
 * and lets its pressure go in one breath when the throttle shuts on it. A
 * stock car sounds as before. The sounds are js/sounds/induction.js's.
 *
 * RC.tuningAudio = { drive(voice, now), info() }
 * drive   js/audio.js, each frame, after it has set its own engine voice.
 *         now = { ac, rpm, f0, load, fade, gain, cutoff, driving, engine };
 *         engine stands in for RC.tuningEngine.state.
 *         The layers hang on that voice, so they fade, pause, mute and
 *         stop with it.
 * info    { exhaust, intake, whistle: Hz, boost: gain, rush: gain,
 *         releases } or null
 * The parts and the live boost are RC.tuningEngine.state. */
window.RC = window.RC || {};
RC.tuningAudio = (function () {
  'use strict';

  var seen = null;        /* { shifts, releases, boost } of the last frame */
  var last = null;
  var releases = 0;
  var letGo = -1;         /* when the last breath began */

  function level(id) { return !id ? 0 : /-race$/.test(id) ? 2 : 1; }

  function build(v, now, sounds) {
    var ac = now.ac;
    function layer(name, type, freq, q) {
      var l = RC.induction.loop(ac, sounds[name], v.out, type, freq, q);
      l.hz = sounds[name].hz;
      v.sources.push(l.source);
      v.nodes.push(l.source, l.filter, l.gain);
      return l;
    }
    return {
      sounds: sounds,
      exhaust: layer('exhaust', 'lowpass', 900, 0.7),
      intake: layer('intake', 'lowpass', 1800, 0.7),
      spool: layer('spool', 'highpass', 500, 0.7),
      rush: layer('rush', 'bandpass', 2000, 0.8)
    };
  }

  /* the charge let go: more of it flutters back through the compressor,
     less of it is one soft breath; the more there was, the lower its tail */
  function release(v, now, pressure) {
    releases++;
    if (pressure * now.fade <= 0 || !v.tuned) return;
    var sounds = v.tuned.sounds;
    RC.induction.shot(now.ac, pressure > 0.75 ? sounds.flutter : sounds.breath, v.out,
      1.15 - 0.25 * pressure, 0.13 * pressure * now.fade);
  }

  function set(node, value, t, tau) {
    node.setTargetAtTime(Math.max(value, 0.0001), t, tau);
  }

  function drive(v, now) {
    var engine = now.engine || RC.tuningEngine && RC.tuningEngine.state;
    var parts = engine && engine.parts || {};
    var exhaust = level(parts.exhaust), intake = Math.max(level(parts.intake), level(parts.filter));
    var turbo = !!parts.turbo;
    var tuned = exhaust || intake || turbo;
    var t = now.ac.currentTime;
    if (!tuned && !v.tuned) { seen = last = null; return; }

    /* on top of the stock note, which audio.js has just set */
    if (exhaust) {
      v.lp.frequency.setTargetAtTime(Math.min(6000, now.cutoff * (1 + 0.22 * exhaust)), t, 0.06);
      v.eg.gain.setTargetAtTime(Math.max(now.gain * (1 + 0.15 * exhaust), 0.0001), t, 0.05);
    }

    if (!v.tuned) {
      var sounds = RC.induction && RC.induction.buffers(now.ac);
      if (!sounds) return;
      v.tuned = build(v, now, sounds);
    }
    var l = v.tuned;
    var r = Math.max(0, Math.min(1, (now.rpm - 800) / 5200));
    function play(layer, hz) {
      layer.source.playbackRate.setTargetAtTime(Math.max(0.3, Math.min(3, hz / layer.hz)), t, 0.06);
    }

    play(l.exhaust, now.f0 / 2);
    set(l.exhaust.filter.frequency, 500 + 450 * exhaust, t, 0.06);
    /* shut, it pops and burbles; pulling, it drones under the engine */
    set(l.exhaust.gain.gain, exhaust * (0.04 * now.load + (0.02 + 0.06 * r) * (1 - now.load)) * now.fade, t, 0.06);
    play(l.intake, now.f0);
    set(l.intake.filter.frequency, 1100 + 2600 * r, t, 0.06);
    set(l.intake.gain.gain, intake * now.load * (0.018 + 0.03 * r) * now.fade, t, 0.07);

    /* Nobody at the wheel, nothing spools. The pitch is the rotor's own,
       whatever the crank does; a bigger turbo sings lower and louder. */
    var stage = turbo ? +(/\d$/.exec(parts.stage || '') || [0])[0] : 0;
    var boost = turbo && now.driving ? engine.boost || 0 : 0;
    var rotor = turbo && now.driving ? engine.rotor || 0 : 0;
    var flow = engine && engine.flow !== undefined ? engine.flow :
      RC.tuningEngine.airflow(now.rpm, now.load, boost);
    play(l.spool, l.spool.hz * (0.5 + 1.2 * rotor) * (1 - 0.07 * stage));
    var loud = rotor * rotor * (0.18 + 0.82 * boost) * (0.05 + 0.012 * stage) * now.fade;
    var rush = boost * flow * (0.09 + 0.018 * stage) * now.fade;
    set(l.spool.gain.gain, loud, t, 0.07);
    play(l.rush, l.rush.hz * (0.7 + 0.7 * flow));
    set(l.rush.filter.frequency, 1100 + 2800 * flow, t, 0.08);
    set(l.rush.gain.gain, rush, t, 0.05);

    if (turbo && now.driving && seen) {
      /* one breath however it unloads: a lift, or the shut of a gear change */
      var shifted = engine.shifts !== seen.shifts && engine.shift === 'up';
      var held = engine.valve !== undefined ? engine.valve : seen.boost;
      if ((shifted || engine.releases !== seen.releases) && held > 0.3 && t - letGo >= 0.3) {
        letGo = t;
        release(v, now, held);
      }
    }
    seen = engine ? { shifts: engine.shifts, releases: engine.releases, boost: boost } : null;
    last = { exhaust: exhaust, intake: intake, whistle: l.spool.hz * (0.5 + 1.2 * rotor) * (1 - 0.07 * stage),
      boost: loud, rush: rush, releases: releases };
  }

  return { drive: drive, info: function () { return last; } };
})();
