/* Real Car — js/sounds/exhaust-pop.js: the sound of one ignition pulse at a
 * tailpipe, shaped here as pure numbers so it can be tested without audio.
 * js/models/exhaust-flames.js calls RC.audio.exhaustPop(mesh, intensity, rpm)
 * at each pulse onset (js/audio.js), which asks this module for the voices.
 *
 * RC.exhaustPop = { shape(intensity, rpm, heard, vary) -> [voice, ...] }
 *   intensity  0..1, the pulse's strength (null counts as 0.8, the flame
 *              module's own default for a remote pop)
 *   rpm        the engine's revs, when known (local pulses); undefined on a
 *              LAN, where the note falls back to a fixed default
 *   heard      { distance (m), cabin (0..1, the listener inside a car),
 *              bore (m, the mean outlet radius), pipes (count) } — all
 *              optional; distance attenuates, cabin muffles, a wider bore
 *              lowers the resonance
 *   vary       0.9..1.1, per-pulse timbre and strength variation
 *   returns    voice specs for the synth's one-shot voices: { kind: 'noise'
 *              or 'osc', dur, peak, attack?, release?, filter?, and for 'osc'
 *              type, freq, freqEnd? }. Empty when the pulse is too weak or
 *              too far away to hear.
 *
 * One pop is three layers: a brief broadband pressure crack at the mouth, a
 * weighty low-mid resonance of the pipe (its pitch follows the revs, so a
 * remote pop without revs keeps a fixed note), and a short tail as the
 * pressure front decays down the pipe. A stronger pulse is brighter and
 * louder; a smaller follow-up crackle is softer and duller; inside the cabin
 * the top and some of the level come off. The low-mid body keeps the pop
 * distinct from the turbo's air rush (js/tuning-audio.js). The peaks are
 * high on purpose: js/audio.js plays a pop through the synth's punch bus,
 * whose soft limit keeps it from clipping. Pure functions: no WebAudio is touched here.
 */
window.RC = window.RC || {};
RC.exhaustPop = (function () {
  'use strict';

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  var STOCK_BORE = 0.058;      /* m, the outlet radius exhaust-tips.js marks */
  var NEAR = 3, FAR = 40;      /* m: full level within NEAR, silent at FAR */
  var DEFAULT_HZ = 105;        /* the body note when no revs are known */

  function shape(intensity, rpm, heard, vary) {
    heard = heard || {};
    var power = clamp(intensity == null ? 0.8 : Number(intensity) || 0, 0, 1);
    if (power <= 0.02) return [];
    var d = Math.max(0, Number(heard.distance) || 0);
    var att = Math.pow(clamp(1 - (d - NEAR) / (FAR - NEAR), 0, 1), 2);
    if (att <= 0) return [];
    var cabin = clamp(Number(heard.cabin) || 0, 0, 1);
    var v = Number(vary) > 0 ? Number(vary) : 1;
    var bore = Number(heard.bore) > 0 ? Number(heard.bore) : STOCK_BORE;
    /* the body note: the revs when they are known, a fixed note otherwise;
       a wider pipe sounds lower */
    var known = typeof rpm === 'number' && rpm > 0;
    var f0 = clamp((known ? clamp(rpm / 30, 55, 170) : DEFAULT_HZ) *
      (STOCK_BORE / bore) * v, 40, 200);
    /* the cabin takes the top off and some of the level; a small pulse is
       duller than a strong one, so follow-up crackles stay back */
    var bright = (1 - 0.75 * cabin) * (0.55 + 0.45 * power);
    var soft = (1 - 0.3 * cabin) * (1 + (v - 1) * 0.5);
    var level = att * soft;
    return [
      /* the crack: a hard, brief edge of broadband pressure at the mouth */
      { kind: 'noise', dur: 0.025 + 0.02 * power, peak: (0.5 + 0.8 * power) * level,
        release: 0.015,
        filter: { type: 'bandpass', freq: (1100 + 2200 * power) * bright * v, q: 0.6 } },
      /* the thump: the low resonance of the pipe, falling fast */
      { kind: 'osc', type: 'triangle', freq: f0, freqEnd: f0 * 0.4,
        dur: 0.09 + 0.06 * power, peak: (0.35 + 0.55 * power) * level, release: 0.06 },
      /* the tail: the pressure front decaying down the pipe */
      { kind: 'noise', dur: 0.14 + 0.10 * power, peak: (0.12 + 0.2 * power) * level,
        release: 0.10,
        filter: { type: 'lowpass', freq: (500 + 700 * power) * bright, freqEnd: 160, q: 0.7 } }
    ];
  }

  return { shape: shape };
})();
