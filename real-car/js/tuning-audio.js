/* Real Car — tuning audio: what fitted parts do to the sound of the car.
 * A freer exhaust opens the engine note and adds a deep burble under it, a
 * freer intake adds a roar under load, and a turbo whistles as its boost
 * builds and lets it go with a hiss when the throttle is lifted or a gear
 * changed. A stock car sounds as before.
 *
 * RC.tuningAudio = { drive(voice, now), info() }
 * drive   js/audio.js, each frame, after it has set its own engine voice.
 *         now = { ac, noise, rpm, f0, load, fade, gain, cutoff, driving,
 *         engine }; engine stands in for RC.tuningEngine.state.
 *         The layers hang on that voice, so they fade, pause, mute and
 *         stop with it.
 * info    { exhaust, intake, whistle: Hz, boost: gain, releases } or null
 * The parts and the live boost are RC.tuningEngine.state. */
window.RC = window.RC || {};
RC.tuningAudio = (function () {
  'use strict';

  var seen = null;        /* { shifts, releases, boost } of the last frame */
  var last = null;
  var releases = 0;

  function level(id) { return !id ? 0 : /-race$/.test(id) ? 2 : 1; }

  function build(v, now) {
    var ac = now.ac, t = ac.currentTime;
    function layer(source, type, freq, q) {
      var filter = ac.createBiquadFilter(), gain = ac.createGain();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      gain.gain.value = 0.0001;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(v.out);
      source.start(t);
      v.sources.push(source);
      v.nodes.push(source, filter, gain);
      return { source: source, filter: filter, gain: gain };
    }
    function tone(type, freq) {
      var o = ac.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      return o;
    }
    function hiss() {
      var n = ac.createBufferSource();
      n.buffer = now.noise;
      n.loop = true;
      return n;
    }
    return {
      rumble: layer(tone('sawtooth', 25), 'lowpass', 300, 1),
      roar: layer(hiss(), 'bandpass', 600, 1),
      whistle: layer(tone('sine', 2000), 'lowpass', 9000, 0.5),
      rush: layer(hiss(), 'bandpass', 2000, 9)
    };
  }

  /* the charge let go: a short hiss falling in pitch */
  function release(v, now, boost) {
    releases++;
    var synth = RC.synth;
    if (!synth || !synth.noiseVoice || boost * now.fade <= 0) return;
    synth.noiseVoice({ dur: 0.34, attack: 0.008, release: 0.26, peak: 0.16 * boost * now.fade,
      filter: { type: 'bandpass', freq: 3200, freqEnd: 900, q: 1.4 }, dest: v.out });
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

    var l = v.tuned || (v.tuned = build(v, now));
    var r = Math.max(0, Math.min(1, (now.rpm - 800) / 5200));
    l.rumble.source.frequency.setTargetAtTime(now.f0 / 2, t, 0.06);
    set(l.rumble.filter.frequency, 220 + 160 * exhaust, t, 0.06);
    set(l.rumble.gain.gain, exhaust * (0.022 + 0.016 * now.load) * now.fade, t, 0.06);
    set(l.roar.filter.frequency, 450 + 1500 * r, t, 0.06);
    set(l.roar.gain.gain, intake * now.load * (0.012 + 0.022 * r) * now.fade, t, 0.07);

    /* Nobody at the wheel, nothing spools. A bigger turbo whistles
       lower and louder. */
    var boost = turbo && now.driving ? engine.boost : 0;
    var stage = turbo ? +(/\d$/.exec(parts.stage || '') || [0])[0] : 0;
    var pitch = 1700 - 150 * stage + (4600 - 500 * stage) * boost;
    set(l.whistle.source.frequency, pitch, t, 0.08);
    set(l.rush.filter.frequency, pitch * 0.62, t, 0.08);
    var loud = Math.pow(boost, 1.5) * (0.016 + 0.007 * stage) * now.fade;
    set(l.whistle.gain.gain, loud, t, 0.05);
    set(l.rush.gain.gain, loud * 2.5, t, 0.05);

    if (turbo && now.driving && seen) {
      var shifted = engine.shifts !== seen.shifts && engine.shift === 'up';
      if ((shifted || engine.releases !== seen.releases) && seen.boost > 0.3) release(v, now, seen.boost);
    }
    seen = engine ? { shifts: engine.shifts, releases: engine.releases, boost: boost } : null;
    last = { exhaust: exhaust, intake: intake, whistle: pitch, boost: loud, releases: releases };
  }

  return { drive: drive, info: function () { return last; } };
})();
