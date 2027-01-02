/* Real Car — tyres and suspension: what the fitted compound and kit, and
 * the kit's settings (js/tuning-parts.js), do to one car on the road.
 *
 * RC.tuningChassis.of(parts, settings) takes a slot map and a settings
 * map (either may be left out), for the driving code and for previews:
 *   grip, grass   tyre friction on the road and on grass (1 = stock)
 *   stiffness     how soon the tyres build cornering force
 *   wet, snow     the tyres' share of the road's grip in weather
 *   turnIn        yaw inertia: under 1 turns in quicker
 *   front, rear   ride height, metres from stock
 *   spring, damping, roll   body springs, their damping, roll angle
 * forCar(carId) is the same for a car as it is fitted; null is stock.
 * No DOM, no THREE. */
window.RC = window.RC || {};
RC.tuningChassis = (function () {
  'use strict';

  /* A softer road tyre holds grass better than a race compound. */
  var TYRES = {
    'tyres-road': { grip: 1.05, grass: 1.04, stiffness: 1.08, wet: 1.08, snow: 1.15 },
    'tyres-sports': { grip: 1.12, grass: 0.95, stiffness: 1.22, wet: 0.98, snow: 0.85 },
    /* nearly no tread: fast when dry, and only then */
    'tyres-race': { grip: 1.22, grass: 0.78, stiffness: 1.45, wet: 0.75, snow: 0.6 }
  };
  /* Where each kit starts; the settings are on top of it. */
  var KITS = {
    'suspension-sports': { height: -0.03, spring: 1.2, damping: 1.2, antiRoll: 1.3 },
    'suspension-race': { height: -0.05, spring: 1.45, damping: 1.4, antiRoll: 1.6 }
  };
  var CG_HEIGHT = 0.55;

  function of(parts, settings) {
    var tyre = TYRES[parts && parts.tyres] || { grip: 1, grass: 1, stiffness: 1, wet: 1, snow: 1 };
    var kit = KITS[parts && parts.suspension];
    var set = kit && settings || {};
    function share(key) { return kit ? kit[key] * (set[key] || 1) : 1; }
    function height(key) {
      return kit ? Math.max(-0.08, Math.min(0.03, kit.height + (set[key] || 0))) : 0;
    }
    var front = height('frontHeight'), rear = height('rearHeight');
    var spring = share('spring'), bars = share('antiRoll');
    return {
      /* bars hold the tyres flat; stiff springs skip over rough ground */
      grip: tyre.grip * (1 + 0.04 * (bars - 1)),
      grass: tyre.grass * (1 - 0.15 * Math.max(0, spring - 1)),
      stiffness: tyre.stiffness,
      /* how much of their grip they keep on water and on snow */
      wet: tyre.wet,
      snow: tyre.snow,
      /* a nose lower than the tail turns in quicker */
      turnIn: (1 + 1.5 * (front - rear)) / (1 + 0.15 * (bars - 1) + 0.1 * (spring - 1)),
      front: front,
      rear: rear,
      spring: spring,
      damping: share('damping'),
      roll: (1 + (front + rear) / 2 / CG_HEIGHT) / (0.4 * spring + 0.6 * bars)
    };
  }

  function forCar(carId) {
    if (!carId || !RC.tuningParts) return of();
    var settings = {};
    RC.tuningParts.settings(carId).forEach(function (s) { settings[s.key] = s.value; });
    return of(RC.tuningParts.fitted(carId), settings);
  }

  return { of: of, forCar: forCar };
})();
