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
 *                 (a part family's flex() scales the roll, js/parts/)
 *   fade          how well the fitted pads and kits resist brake fade
 *                 on repeated stops (1 = stock, higher resists more)
 *   setup         for the tyre solver: front anti-roll bar's share of both
 *                 (0.5 even), camber and toe-in of [front, rear] axle in
 *                 degrees, and the body's roll
 *   biasShift     front brake bias move from the car's own stock share,
 *                 unlocked by the race kit (0 = stock)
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
    'tyres-race': { grip: 1.22, grass: 0.86, stiffness: 1.45, wet: 0.75, snow: 0.6 }
  };
  /* Where each kit starts; the settings are on top of it. */
  var KITS = {
    'suspension-sports': { height: -0.03, spring: 1.2, damping: 1.2, antiRoll: 1.3 },
    'suspension-race': { height: -0.05, spring: 1.45, damping: 1.4, antiRoll: 1.6 }
  };
  var CG_HEIGHT = 0.55;

  /* How well pads and kits shed brake heat on repeated stops: the loss a
     hot brake loses (js/tyre-forces.js) divides by this. Stock is 1. */
  var FADE = { 'pads-sports': 1.6, 'pads-race': 2.4, 'brakes-sports': 1.5, 'brakes-race': 2.2 };
  /* the bias setting reads as the sedan's 0.8 stock share; the move it
     makes is what every car applies around its own stock bias */
  var BIAS_STOCK = 0.8;

  function of(parts, settings) {
    var tyre = TYRES[parts && parts.tyres] || { grip: 1, grass: 1, stiffness: 1, wet: 1, snow: 1 };
    var kit = KITS[parts && parts.suspension];
    var set = kit && settings || {};
    function share(key) { return kit ? kit[key] * (set[key] || 1) : 1; }
    function height(key) {
      return kit ? Math.max(-0.08, Math.min(0.03, kit.height + (set[key] || 0))) : 0;
    }
    var front = height('frontHeight'), rear = height('rearHeight');
    var spring = share('spring');
    /* a kit brings both bars, and each is set from there */
    function bar(key) { return kit ? kit.antiRoll * (set[key] || 1) : 1; }
    var barFront = bar('antiRollFront'), barRear = bar('antiRollRear');
    var bars = (barFront + barRear) / 2;
    var roll = (1 + (front + rear) / 2 / CG_HEIGHT) / (0.4 * spring + 0.6 * bars);
    var aligned = parts && parts.alignment ? settings || {} : {};
    function angles(a, b) { return [aligned[a] || 0, aligned[b] || 0]; }
    var fade = (FADE[parts && parts.pads] || 1) * (FADE[parts && parts.brakes] || 1);
    /* a braced shell rolls less: part families say their share of stock
     * body roll (js/parts/cage.js); 1 is stock */
    var flex = 1;
    if (RC.tuningParts && RC.tuningParts.families) {
      RC.tuningParts.families().forEach(function (f) {
        if (f.flex) flex *= f.flex(parts || {}, settings || {});
      });
    }
    roll *= flex;
    /* the balance moves only once the race kit is on and only as far as
       the setting was actually dialled */
    var biasShift = parts && parts.brakes === 'brakes-race' &&
      typeof (settings || {}).brakeBias === 'number' ? settings.brakeBias - BIAS_STOCK : 0;
    return {
      /* bars hold the tyres flat; stiff springs skip over rough ground */
      grip: tyre.grip * (1 + 0.04 * (bars - 1)),
      grass: tyre.grass * (1 - 0.1 * Math.max(0, spring - 1)),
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
      roll: roll,
      setup: { barShare: barFront / (barFront + barRear), roll: roll,
        camber: angles('camberFront', 'camberRear'), toe: angles('toeFront', 'toeRear') },
      fade: fade,
      biasShift: biasShift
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
