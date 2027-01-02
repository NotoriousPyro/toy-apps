/* Real Car — js/road-grip.js: what rain and snow leave of the grip a dry
 * surface has, for the player's wheels and for the traffic.
 *
 * RC.roadGrip = { factor(surface, on, tyres), under(dt, x, y, z), road(), pace() }
 * factor  the share of dry grip, 1 in clear weather. surface is 'asphalt',
 *         'concrete', 'gravel' or 'grass'; on is { wet, snow } 0..1;
 *         tyres (optional) has wet and snow factors (js/tuning-chassis.js)
 * under   each frame: { wet, snow } where the player's car is, eased, so that
 *         a bridge or a roof takes the water away without a jolt
 * road    the share of dry grip of an open street: for the traffic
 * pace    the share of the usual speed a driver keeps to on it
 *
 * The weather is a function of the shared clock, so LAN machines agree. */
window.RC = window.RC || {};
RC.roadGrip = (function () {
  'use strict';

  /* wet asphalt 0.55 of dry 0.9; packed snow about 0.25 (data/physicsTuning) */
  var WET = { asphalt: 0.61, concrete: 0.65, gravel: 0.85, grass: 0.65 };
  var SNOW = { asphalt: 0.28, concrete: 0.3, gravel: 0.42, grass: 0.42 };
  var EASE = 2;           /* 1/s */
  var here = null;

  function open() {
    var w = RC.weather && RC.weather.state;
    var snow = w && w.snow || 0;
    return { wet: (w && w.wetness || 0) * (1 - snow), snow: snow };
  }

  function factor(surface, on, tyres) {
    var wet = Math.min(1, (WET[surface] || WET.asphalt) * (tyres && tyres.wet || 1));
    var snow = Math.min(1, (SNOW[surface] || SNOW.asphalt) * (tyres && tyres.snow || 1));
    return 1 - (1 - wet) * on.wet - (1 - snow) * on.snow;
  }

  function under(dt, x, y, z) {
    var to = open();
    if (RC.precipitation && RC.precipitation.sheltered && RC.precipitation.sheltered(x, y, z) === true) {
      to = { wet: 0, snow: 0 };
    }
    if (!here) here = to;
    var k = 1 - Math.exp(-EASE * dt);
    here = { wet: here.wet + (to.wet - here.wet) * k, snow: here.snow + (to.snow - here.snow) * k };
    return here;
  }

  function road() { return factor('asphalt', open()); }

  return { factor: factor, under: under, road: road,
    pace: function () { return Math.pow(road(), 0.4); } };
})();
