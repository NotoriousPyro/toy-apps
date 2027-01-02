/* Real Car — js/physics-detail.js: how much work goes into small rubble,
 * chosen apart from the graphics.
 *
 * RC.physicsDetail = { mode, set(mode), reduced(), sample(dt) }
 * mode     'auto', 'reduced' or 'full', kept in the save
 * reduced  whether to save work now. Auto does on the Laptop graphics
 *          profile or a weak machine, and while frames come slowly; it goes
 *          back only after they have come quickly for a while.
 * sample   the length of each drawn frame, s */
window.RC = window.RC || {};
RC.physicsDetail = (function () {
  'use strict';

  var MODES = ['auto', 'reduced', 'full'];
  var SLOW = 1 / 40, QUICK = 1 / 50;   /* s a frame */
  var TO_REDUCED = 0.5, TO_FULL = 6;   /* s it has to last */
  var SMOOTH = 0.1;                    /* the part a new frame has in the mean */

  var frame = 1 / 60, lasted = 0, slow = false;

  function mode() {
    var save = RC.save && RC.save.load();
    return save && MODES.indexOf(save.physicsDetail) >= 0 ? save.physicsDetail : 'auto';
  }

  function set(value) {
    if (MODES.indexOf(value) < 0) return;
    RC.save.load().physicsDetail = value;
    RC.save.save();
  }

  function sample(dt) {
    frame += (dt - frame) * SMOOTH;
    var against = slow ? frame < QUICK : frame > SLOW;
    lasted = against ? lasted + dt : 0;
    if (lasted > (slow ? TO_FULL : TO_REDUCED)) {
      slow = !slow;
      lasted = 0;
    }
  }

  function reduced() {
    var chosen = mode();
    if (chosen !== 'auto') return chosen === 'reduced';
    var graphics = RC.graphicsQuality && RC.graphicsQuality.settings;
    return slow || !!(RC.core && RC.core.weak) || !!graphics && graphics.mode === 'laptop';
  }

  return { get mode() { return mode(); }, set: set, reduced: reduced, sample: sample };
})();
