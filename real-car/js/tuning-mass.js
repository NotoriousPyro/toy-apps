/* Real Car — the weight fitted parts add to a car, and where along it they
 * carry it. Driving, collisions and the workshop's figures all ask here.
 * A part family with weight registers mass(parts, settings) ->
 * { kg, front } or null (js/tuning-parts.js, register); front is where it
 * sits, 0 over the rear axle, 1 over the front one.
 *
 * RC.tuningMass.of(parts, settings, car)   car: { kg } as it is sold ->
 *   kg        all of it
 *   added     of which the parts
 *   front     the share on the front axle
 *   frontKg, rearKg
 *   swing     kg, what the added weight's distance from the middle of the
 *             weight adds to turning it, times the wheelbase squared
 *   turnIn    resistance to turning in, of the stock car's 1: a nose made
 *             heavier answers the wheel later, a tail made heavier sooner
 * RC.tuningMass.forCar(carId, car) is the same for a car as it is fitted.
 * No DOM, no THREE. */
window.RC = window.RC || {};
RC.tuningMass = (function () {
  'use strict';

  /* change of turn-in for each whole share moved onto the front axle. The
     tyre solver grips in step with load, which alone hides the balance */
  var BALANCE = 4;

  function stockFront() {
    var loads = RC.data.physicsTuning.weightTransfer;
    return loads.staticFrontLoadN / (loads.staticFrontLoadN + loads.staticRearLoadN);
  }

  function of(parts, settings, car) {
    var stock = stockFront();
    var loads = RC.tuningParts.families().map(function (f) {
      return f.mass && f.mass(parts || {}, settings || {});
    }).filter(Boolean);
    var added = 0, moment = 0;
    loads.forEach(function (l) { added += l.kg; moment += l.kg * l.front; });
    var kg = car.kg + added, front = (car.kg * stock + moment) / kg;
    var swing = loads.reduce(function (sum, l) { return sum + l.kg * Math.pow(l.front - front, 2); }, 0);
    return { kg: kg, added: added, front: front, frontKg: kg * front, rearKg: kg * (1 - front),
      swing: swing, turnIn: 1 + BALANCE * (front - stock) };
  }

  function forCar(carId, car) {
    if (!carId) return of({}, {}, car);
    var settings = {};
    RC.tuningParts.settings(carId).forEach(function (s) { settings[s.key] = s.value; });
    return of(RC.tuningParts.fitted(carId), settings, car);
  }

  return { of: of, forCar: forCar };
})();
