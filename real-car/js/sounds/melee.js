/* Real Car — fist fight sounds, extending RC.synth from js/sounds/synth.js.
 *
 * RC.synth.melee(event, opts?)
 *   event   'swing'  a punch or kick starts: cloth and air. A miss is this
 *                    and nothing more.
 *           'hit'    it lands on a body: a slap on a punch, a deep heavy
 *                    thud on a kick.
 *           'block'  it lands on a raised guard: a short hard knock of
 *                    forearm, no thud of the body.
 *   opts    kick      true for a kick (heavier and lower)
 *           distance  metres from the listener (2): full to 3, gone at 40
 *           relX      metres right of the listener (0): left or right ear
 *           by        who struck (any value): 'hit' and 'block' of one blow
 *                     sound once, whichever is called first
 *   -> { stop(), duration }
 *
 * Call 'swing' when the attack begins and 'hit' or 'block' at the moment of
 * contact. It plays through the synth's master, so mute covers it; before
 * the first unlock gesture it is silent. Classic script, either file order. */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var AGAIN = 0.15;              /* s: one attacker lands nothing faster */
  var landed = typeof Map === 'function' ? new Map() : null;
  var count = 0;

  function silent() { return { duration: 0, stop: function () {} }; }

  function melee(event, opts) {
    opts = opts || {};
    var synth = root.RC && root.RC.synth;
    var master = synth && synth.outputNode && synth.outputNode();
    var distance = opts.distance === undefined ? 2 : opts.distance;
    if (!master || distance >= 40) return silent();
    var ctx = master.context, now = ctx.currentTime;
    if (event !== 'swing' && landed) {
      var who = opts.by === undefined ? 'someone' : opts.by;
      var last = landed.get(who);
      if (last && last.ctx === ctx && now - last.at < AGAIN) return silent();
      landed.set(who, { ctx: ctx, at: now });
    }

    var bus = ctx.createGain(), tail = bus;
    var near = Math.min(1, (40 - distance) / 37);
    bus.gain.value = 2 * near * near;
    if (ctx.createStereoPanner) {
      var pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-1, Math.min(1, (opts.relX || 0) / 8)) * 0.8;
      bus.connect(pan);
      tail = pan;
    }
    tail.connect(master);

    var vary = [1, 0.93, 1.07, 0.97, 1.04][count++ % 5];
    var voices = [], duration = 0, t0 = now + 0.005;
    function add(make, at, o) {
      o.when = t0 + at;
      o.dest = bus;
      o.release = o.dur - (o.attack || 0.005);
      o.freq = o.freq && o.freq * vary;
      o.freqEnd = o.freqEnd && o.freqEnd * vary;
      voices.push(make(o));
      duration = Math.max(duration, at + o.dur + 0.02);
    }
    function noise(at, dur, peak, attack, type, freq, freqEnd, q) {
      add(synth.noiseVoice, at, { dur: dur, peak: peak, attack: attack,
        filter: { type: type, freq: freq * vary, freqEnd: freqEnd * vary, q: q } });
    }
    function tone(wave, from, to, at, dur, peak) {
      add(synth.oscVoice, at, { type: wave, freq: from, freqEnd: to, dur: dur, peak: peak });
    }

    if (event === 'swing') {
      /* air past a sleeve: swells and dies, a leg slower and lower */
      if (opts.kick) noise(0, 0.26, 0.11, 0.13, 'bandpass', 280, 900, 1.6);
      else noise(0, 0.16, 0.09, 0.08, 'bandpass', 700, 2100, 1.8);
    } else if (event === 'block') {
      noise(0, 0.035, 0.2, 0.002, 'bandpass', 2300, 1500, 2.5);
      tone('triangle', opts.kick ? 330 : 520, opts.kick ? 180 : 320, 0, 0.07, opts.kick ? 0.14 : 0.09);
      if (opts.kick) noise(0.01, 0.1, 0.16, 0.003, 'lowpass', 700, 250, 0.8);
    } else if (event === 'hit') {
      if (opts.kick) {
        tone('sine', 110, 42, 0, 0.24, 0.28);
        noise(0, 0.16, 0.32, 0.003, 'lowpass', 500, 140, 0.9);
        noise(0.015, 0.07, 0.08, 0.003, 'bandpass', 900, 500, 1);
      } else {
        noise(0, 0.05, 0.22, 0.002, 'bandpass', 1400, 700, 0.9);   /* slap */
        tone('sine', 180, 80, 0, 0.11, 0.13);
        noise(0, 0.09, 0.14, 0.003, 'lowpass', 800, 250, 0.8);
      }
    }
    if (root.setTimeout && ctx.startRendering === undefined) {
      root.setTimeout(function () { tail.disconnect(); }, duration * 1000 + 200);
    }
    return {
      duration: duration,
      stop: function () {
        voices.forEach(function (voice) { voice.stop(0.03); });
        voices = [];
      }
    };
  }

  function register() {
    var RC = root.RC = root.RC || {};
    var synth = RC.synth = RC.synth || {};
    synth.melee = melee;
  }

  register();
  if (typeof document !== 'undefined' && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', register);
  }
}());
