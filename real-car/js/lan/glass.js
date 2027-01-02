/* Real Car — the windows of a car somebody of a LAN game sits in let him be
 * seen. Since vehicle-glass.js turned every car body's glass see-through at
 * material build time — parked, traffic, player and LAN cars alike — there
 * is no occupied-only swap left to do here. The module stays loaded so the
 * script tag and the lan/world.js call site keep working; update() is a
 * no-op. A car whose skin is replaced meanwhile (burnt charred clones) gets
 * its glass from the new material's own builder, not from this module.
 *
 * RC.lanGlass = { update(cars) }   kept for the call sites; does nothing */
window.RC = window.RC || {};
RC.lanGlass = (function () {
  'use strict';

  function update() { /* glass is always on now: vehicle-glass.js */ }

  return { update: update };
})();
