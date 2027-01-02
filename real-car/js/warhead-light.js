/* Real Car — the warhead's flash on the walls, cars and ground about it: one
 * warm pulse that fades into a weaker bounce.
 *
 * RC.warheadLight = { update(at, t), reset() }
 * at: where it went off; t: s since. It borrows a roof lamp's light
 * (emergency-lighting.js), so no shader is built for it; there is one to
 * borrow only where the light-spill setting is high. */
window.RC = window.RC || {};
RC.warheadLight = (function () {
  'use strict';

  var LASTS = 6;                 /* s */
  var UP = 60, REACH = 320;      /* m */
  var FLASH = 2.4, BOUNCE = 1.5; /* intensity at the start */
  var CALM = 0.4;                /* of it, for who asks for less motion */
  var lamp = null;

  function calm() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function reset() {
    if (!lamp) return;
    lamp.intensity = 0;
    RC.emergencyLighting.giveBack();
    lamp = null;
  }

  function update(at, t) {
    if (t >= LASTS) return reset();
    if (!lamp) lamp = RC.emergencyLighting && RC.emergencyLighting.borrow();
    if (!lamp) return;
    lamp.color.setHex(0xffb066);
    lamp.position.set(at.x, at.y + UP, at.z);
    lamp.target.position.set(at.x, at.y, at.z);
    lamp.angle = 1.5;
    lamp.penumbra = 0.3;
    lamp.decay = 1;
    lamp.distance = REACH;
    /* only ever falls: nothing flickers */
    lamp.intensity = (FLASH * Math.exp(-t / 0.45) + BOUNCE * Math.exp(-t / 2.2)) *
      (1 - t / LASTS) * (calm() ? CALM : 1);
  }

  return { update: update, reset: reset };
})();
