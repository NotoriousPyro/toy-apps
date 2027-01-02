/* Real Car — js/sounds/induction.js: the sounds of a turbo, an open intake
 * and a free exhaust (assets/audio/induction, sources in its README).
 *
 * RC.induction = { buffers(ac), loop(ac, sound, dest, type, freq, q),
 *                  shot(ac, sound, dest, rate, peak) }
 *
 * buffers  { spool, rush, flutter, breath, intake, exhaust: { buffer, hz } }
 *          once decoded, else null; asking starts the load.
 * loop     a sound going round through a filter and a silent gain on dest:
 *          { source, filter, gain }
 * shot     plays a sound once and tidies it away.
 * Load after engine-bank.js, whose loader it shares. */
window.RC = window.RC || {};
RC.induction = (function () {
  'use strict';

  function buffers(ac) {
    return RC.engineBank ? RC.engineBank.buffers(ac, '../induction') : null;
  }

  function loop(ac, sound, dest, type, freq, q) {
    var source = ac.createBufferSource(), filter = ac.createBiquadFilter(), gain = ac.createGain();
    source.buffer = sound.buffer;
    source.loop = true;
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    gain.gain.value = 0.0001;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    source.start(ac.currentTime);
    return { source: source, filter: filter, gain: gain };
  }

  function shot(ac, sound, dest, rate, peak) {
    var source = ac.createBufferSource(), gain = ac.createGain();
    source.buffer = sound.buffer;
    source.playbackRate.value = rate;
    gain.gain.value = peak;
    source.connect(gain);
    gain.connect(dest);
    source.onended = function () { source.disconnect(); gain.disconnect(); };
    source.start(ac.currentTime);
  }

  return { buffers: buffers, loop: loop, shot: shot };
})();
