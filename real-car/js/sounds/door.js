/* Real Car — house door sounds, extending RC.synth from js/sounds/synth.js.
 *
 * Classic script. Registration runs now and again at DOMContentLoaded so
 * either file order works. Everything is built from the RC.synth voice
 * helpers and plays through its master, so mute and pause cover it. No
 * samples, URLs or fetches. Before the first unlock gesture a call is
 * silent and returns a no-op handle.
 *
 * RC.synth.doorOpen()  — 1.2 s: the handle and the latch of a wooden door
 *                        click, then the hinge creaks low as it swings.
 * RC.synth.doorClose() — 0.5 s: a breath of air, a soft wooden thud and the
 *                        latch falling in.
 * Both are about as loud as the idling engine and return
 * { stop(), duration }; stop() fades out what still sounds. Every call is
 * pitched a little differently.
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var count = 0;

  function play(duration, recipe) {
    var synth = root.RC && root.RC.synth;
    var master = synth && synth.outputNode && synth.outputNode();
    if (!master) return { duration: 0, stop: function () {} };
    var t0 = master.context.currentTime + 0.01;
    var vary = [1, 0.95, 1.04, 0.98, 1.07][count++ % 5];
    var voices = [];

    function options(at, dur, peak, attack, type, freq, freqEnd, q) {
      return { when: t0 + at, dur: dur, peak: peak, attack: attack,
        release: (dur - attack) * 0.85,
        filter: { type: type, freq: freq * vary, freqEnd: freqEnd * vary, q: q } };
    }
    recipe(function noise(at, dur, peak, attack, type, freq, freqEnd, q) {
      voices.push(synth.noiseVoice(options(at, dur, peak, attack, type, freq, freqEnd, q)));
    }, function tone(wave, from, to, at, dur, peak, attack, type, freq, freqEnd, q) {
      var o = options(at, dur, peak, attack, type, freq, freqEnd, q);
      o.type = wave;
      o.freq = from * vary;
      o.freqEnd = to * vary;
      voices.push(synth.oscVoice(o));
    });
    return {
      duration: duration,
      stop: function () {
        voices.forEach(function (voice) { voice.stop(0.03); });
        voices = [];
      }
    };
  }

  function doorOpen() {
    return play(1.2, function (noise, tone) {
      noise(0, 0.035, 0.28, 0.002, 'bandpass', 1900, 1300, 1.5);      /* handle */
      noise(0.10, 0.045, 0.24, 0.002, 'bandpass', 1250, 800, 1.5);   /* latch */
      tone('triangle', 240, 150, 0.10, 0.07, 0.05, 0.002, 'lowpass', 900, 600, 0.7);
      /* The hinge sticks and slips: slow pulses that ring in the wood, in
         pieces that run into each other. Peak and pulse rate of each. */
      [[0.06, 58], [0.10, 66], [0.12, 74], [0.08, 70], [0.05, 82], [0.09, 92],
        [0.10, 80], [0.06, 62], [0.03, 50]].forEach(function (c, i) {
        var at = 0.24 + i * 0.085;
        tone('sawtooth', c[1], c[1] * 1.08, at, 0.22, c[0], 0.05, 'bandpass', 520, 600, 5);
        tone('sawtooth', c[1], c[1] * 1.08, at, 0.22, c[0] * 0.5, 0.05, 'bandpass', 1150, 1300, 7);
      });
    });
  }

  function doorClose() {
    return play(0.5, function (noise, tone) {
      noise(0, 0.17, 0.02, 0.13, 'bandpass', 350, 600, 0.8);         /* air */
      tone('sine', 125, 68, 0.16, 0.22, 0.06, 0.004, 'lowpass', 500, 300, 0.7);
      noise(0.16, 0.12, 0.11, 0.003, 'lowpass', 650, 260, 0.9);      /* thud */
      noise(0.21, 0.035, 0.06, 0.002, 'bandpass', 1100, 800, 1.5);   /* latch */
    });
  }

  function register() {
    var RC = root.RC = root.RC || {};
    var synth = RC.synth = RC.synth || {};
    synth.doorOpen = doorOpen;
    synth.doorClose = doorClose;
  }

  register();
  if (typeof document !== 'undefined' && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', register);
  }
}());
