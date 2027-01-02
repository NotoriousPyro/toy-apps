/* Real Car — js/sounds/engine-gears.js: the gearbox and final drive, sample
 * by sample. A pair of wheels sings as often as its teeth meet, so the note
 * follows the two shafts: the gear's pitch steps with each change, a
 * continuously variable box's belt glides, and the final drive hums with the
 * road speed alone. Loaded teeth are louder; standing still they are silent.
 * A race box has coarse straight-cut teeth: they sing well above the others,
 * with two overtones and a wobble once a turn of the shaft, and on the
 * overrun their other flanks give a softer note, led by the octave.
 *
 * It runs where engine-cycle.js runs, and allocates nothing while it does.
 *
 * RC.engineGears = { shafts(box, speed), mesh(c) -> { gear, final, shaft },
 *   create(rate) -> { tune(c), run() -> sample } }
 * box    { ratio (now), final, radius: m of the driven wheels, cvt, race }, or none
 * speed  m/s on the road
 * c      { shaft: output shaft rev/s, ratio, final, cvt, race, load: 0..1 }
 * mesh   the three frequencies, Hz */
(function (root) {
  'use strict';
  var RC = root.RC = root.RC || {};

  /* teeth of both wheels of a pair together: they share one centre distance,
     so a lower gear has fewer on its driving wheel */
  var GEAR_TEETH = 60, FINAL_TEETH = 50;
  var RACE_TEETH = 36;          /* straight-cut ones are coarser */
  /* levels in the block's ringing, well under the engine */
  var GEAR = 0.016, BELT = 0.009, FINAL = 0.008, SHAFT = 0.01;
  var ROLLING = 20;             /* output rev/s at which they are fully heard */
  var GLIDE = 0.04;             /* s */
  var SILENT = 1e-4;            /* a share too small to be worth working out */
  /* a race pair's note and its overtones, as shares of its level: pulling,
     and with the engine holding the car back */
  var DRIVE = { level: 0.07, tones: [1, 0.35, 0.15] };
  var COAST = { level: 0.03, tones: [0.45, 1, 0.1] };
  var WOBBLE = 0.2;             /* of its level, once a turn of the shaft */
  var SHRILL = 2200;            /* Hz: above it a tone fades, no whistle */

  function shafts(box, speed) {
    if (!box || !box.radius) return { shaft: 0, ratio: 0, final: 0, cvt: false, race: false };
    return { shaft: Math.abs(speed) / (2 * Math.PI * box.radius) * box.final,
      ratio: box.ratio, final: box.final, cvt: !!box.cvt, race: !!box.race };
  }

  function driving(all, ratio) { return all / (1 + ratio); }

  function mesh(c) {
    var teeth = c.ratio ? driving(c.race ? RACE_TEETH : GEAR_TEETH, c.ratio) : 0;
    /* a belt has no whole teeth to count: its pitch moves with its radius */
    if (!c.cvt) teeth = Math.round(teeth);
    return { gear: c.shaft * c.ratio * teeth,
      final: c.final ? c.shaft * Math.round(driving(FINAL_TEETH, c.final)) : 0,
      shaft: c.shaft };
  }

  function create(rate) {
    var follow = 1 - Math.exp(-1 / (GLIDE * rate));
    var hz = [0, 0, 0], to = [0, 0, 0], phase = [0, 0, 0], level = [0, 0, 0], toLevel = [0, 0, 0];
    var tone = [0, 0, 0], toTone = [0, 0, 0];     /* a race pair's note and overtones */
    var ratio = 0;

    function tune(c) {
      var now = mesh(c), rolling = Math.min(1, c.shaft / ROLLING);
      var pressed = 0.25 + 0.75 * c.load;
      to[0] = now.gear;
      to[1] = now.final;
      to[2] = now.shaft;
      toLevel[0] = rolling * pressed * (c.cvt ? BELT : GEAR);
      toLevel[1] = rolling * pressed * FINAL;
      toLevel[2] = rolling * SHAFT;
      if (c.race) toLevel[0] = rolling * (COAST.level + (DRIVE.level - COAST.level) * c.load);
      for (var i = 0; i < 3; i++) {
        var share = c.race ? COAST.tones[i] + (DRIVE.tones[i] - COAST.tones[i]) * c.load : i ? 0 : 1;
        toTone[i] = share * (c.race ? Math.min(1, SHRILL / ((i + 1) * now.gear || 1)) : 1);
      }
      /* another pair of wheels is at its own pitch at once, not swept there */
      if (!c.cvt && c.ratio !== ratio) hz[0] = now.gear;
      ratio = c.ratio;
    }

    function run() {
      var out = 0;
      for (var i = 0; i < 3; i++) {
        hz[i] += follow * (to[i] - hz[i]);
        level[i] += follow * (toLevel[i] - level[i]);
        phase[i] += hz[i] / rate;
        phase[i] -= phase[i] | 0;
        tone[i] += follow * (toTone[i] - tone[i]);
      }
      var teeth = 2 * Math.PI * phase[0], turn = Math.sin(2 * Math.PI * phase[2]);
      var pair = tone[0] * Math.sin(teeth);
      /* an ordinary box has the one tone: spare its overtones' sines */
      if (tone[1] > SILENT) pair += tone[1] * Math.sin(2 * teeth) + tone[2] * Math.sin(3 * teeth);
      out += level[0] * pair * (1 + (tone[1] > SILENT ? WOBBLE * turn : 0));
      out += level[1] * Math.sin(2 * Math.PI * phase[1]) + level[2] * turn;
      return out;
    }

    return { tune: tune, run: run };
  }

  RC.engineGears = { shafts: shafts, mesh: mesh, create: create };
})(typeof window !== 'undefined' ? window : globalThis);
