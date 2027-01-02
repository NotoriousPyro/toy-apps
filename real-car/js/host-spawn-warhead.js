/* Real Car — js/host-spawn-warhead.js: the warhead case in the host's
 * Spawn menu (Settings → Cheats → Spawn → Warhead).
 *
 * The case itself is warhead.js's own, not a host-spawn thing: it lies
 * in that module's cases list, is taken with the same F prompt as the
 * bunker cradle's, arms on a second Fire press and goes off the same
 * way, and syncs to friends through the bunker's LAN channel. Each
 * press of the menu button puts down a fresh, separate, unarmed case —
 * no auto-equip, no countdown, no touch of the cradle's restock, and
 * earlier cases and planted bombs stay where they are.
 *
 * Registering here puts the button in the merged picker and lets
 * host-spawn.js choose a clear, separate place before forwarding it to
 * RC.warhead.spawn(). The case keeps warhead.js's own lifecycle and LAN
 * channel. Loads after warhead.js and host-spawn.js. */
window.RC = window.RC || {};
(function () {
  'use strict';
  if (!RC.hostSpawn || typeof RC.hostSpawn.register !== 'function') return;
  function cases() { return (RC.warhead && RC.warhead.cases) || []; }
  RC.hostSpawn.register('warhead', {
    name: 'Warhead',
    distances: [0.8, 1.7, 2.1, 2.7, 3.3, 4, 5, 6],
    count: function () { return cases().length; },
    occupied: function (x, z, reach) {
      return cases().some(function (c) {
        return Math.hypot(x - c.at[0], z - c.at[2]) < reach;
      });
    },
    spawn: function (at, heading) {
      return RC.warhead && typeof RC.warhead.spawn === 'function'
        ? RC.warhead.spawn(at, heading, true)
        : false;
    }
  });
})();
