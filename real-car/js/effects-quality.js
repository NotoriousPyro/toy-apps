/* Real Car — what the particle and light-spill settings cost.
 *
 * RC.effectsQuality = { particles, spill, count(n), smoke(share, camera), onChange(fn) }
 * particles and spill are 0 (off), 1 (low) or 2 (high), following
 * RC.graphicsQuality live. count(n) is how many of n particles to run.
 * smoke() is this frame's allowance of translucent puffs (smoke-budget.js).
 * Debris, flames, flashes and warning lamps are not particles: the
 * modules keep them visible with the setting off. */
window.RC = window.RC || {};
RC.effectsQuality = (function () {
  'use strict';
  var levels = { off: 0, low: 1, high: 2 }, listeners = [];
  var api = {
    particles: 2,
    spill: 2,
    count: function (n) {
      return api.particles === 2 ? n : api.particles ? Math.ceil(n * 0.4) : 0;
    },
    smoke: function (share, camera, level) {
      return RC.smokeBudget.allot(level === undefined ? api.particles : level, share, camera);
    },
    onChange: function (fn) {
      listeners.push(fn);
      fn(api);
    }
  };
  if (RC.graphicsQuality) {
    RC.graphicsQuality.onChange(function (detail) {
      var particles = levels[detail.particles], spill = levels[detail.spill];
      if (particles === api.particles && spill === api.spill) return;
      api.particles = particles;
      api.spill = spill;
      listeners.forEach(function (fn) { fn(api); });
    });
  }
  return api;
})();
