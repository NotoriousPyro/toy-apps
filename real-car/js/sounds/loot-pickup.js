/* Pickup one-shots. The shared synth voices handle envelopes, the noise
   buffer and disconnection. Duration includes the source stop tail. */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;

  function lootPickup(kind) {
    var synth = root.RC.synth;
    var master = synth.outputNode && synth.outputNode();
    var voices = [];
    var handle = {
      duration: 0,
      stop: function () {
        voices.forEach(function (voice) { voice.stop(); });
      }
    };
    if (!master) return handle;
    var now = master.context.currentTime;

    function play(source, delay, opts) {
      opts.when = now + delay;
      opts.dest = master;
      voices.push(source(opts));
      handle.duration = Math.max(handle.duration, delay + opts.dur + 0.02);
    }

    switch (kind) {
      case 'jewellery':
      case 'necklace':
      case 'wristwatch':
        /* Two small metal contacts with inharmonic ringing overtones. */
        play(synth.oscVoice, 0, { freq: 1850, peak: 0.035, dur: 0.17, release: 0.16 });
        play(synth.oscVoice, 0, { freq: 4360, peak: 0.013, dur: 0.075, release: 0.07 });
        play(synth.oscVoice, 0.038, { freq: 2590, peak: 0.021, dur: 0.16, release: 0.15 });
        break;
      case 'cash':
        /* Paper sliding over paper, then a brief flick of the edges. */
        play(synth.noiseVoice, 0, { peak: 0.10, dur: 0.125, attack: 0.03, release: 0.085,
          filter: { type: 'bandpass', freq: 1200, freqEnd: 3900, q: 0.85 } });
        play(synth.noiseVoice, 0.082, { peak: 0.085, dur: 0.11, rate: 1.27, attack: 0.014, release: 0.085,
          filter: { type: 'bandpass', freq: 4700, freqEnd: 1650, q: 1.2 } });
        break;
      case 'electronics':
      case 'tv':
      case 'laptop':
        play(synth.oscVoice, 0, { freq: 740, freqEnd: 1090, peak: 0.045, dur: 0.115,
          attack: 0.009, release: 0.08 });
        break;
    }
    return handle;
  }

  function register() {
    var RC = root.RC = root.RC || {};
    var synth = RC.synth = RC.synth || {};
    synth.lootPickup = lootPickup;
  }

  register();
  if (typeof document !== 'undefined' && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', register);
  }
}());
