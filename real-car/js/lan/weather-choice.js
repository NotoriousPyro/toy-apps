/* Real Car — js/lan/weather-choice.js: the weather picked in Settings, Cheats.
 * On a LAN only the host, or a city's owner, picks; the others get the same
 * choice with its time on the shared clock, a late joiner too, and leaving
 * puts the natural weather back. Load after js/weather.js.
 *
 * RC.weatherChoice = { set(mode), mode() } */
window.RC = window.RC || {};
RC.weatherChoice = (function () {
  'use strict';

  var lan = RC.lan;
  var NUMBERS = ['near', 'haze', 'sun', 'overcast', 'x', 'z', 'intensity', 'wet', 'snow'];

  function mode() {
    var choice = RC.weather.choice();
    return choice ? choice.mode : 'auto';
  }

  function publish(peer) {
    var c = RC.weather.choice();
    if (!c || !lan || !(lan.role === 'host' || lan.owner)) return;
    lan.send('weather', [c.mode, c.at, c.from.kind].concat(NUMBERS.map(function (k) { return c.from[k]; })), peer);
  }

  function set(value) {
    if (!RC.cheats.editable()) return;
    RC.weather.choose(value);
    publish();
  }

  function valid(d) {
    var modes = RC.weather.modes;
    return Array.isArray(d) && d.length === 3 + NUMBERS.length && modes.indexOf(d[0]) >= 0 &&
      d[2] !== 'auto' && modes.indexOf(d[2]) >= 0 &&
      [d[1]].concat(d.slice(3)).every(function (v) { return typeof v === 'number' && Math.abs(v) <= 1e8; }) ? d : null;
  }

  function clear() { RC.weather.adopt(null); }

  if (lan) {
    lan.define('weather', { valid: valid });
    lan.on('weather', function (d, from) {
      if (lan.role !== 'guest' || from !== 1) return;
      var base = { kind: d[2] };
      NUMBERS.forEach(function (k, i) { base[k] = d[3 + i]; });
      RC.weather.adopt({ mode: d[0], at: d[1], from: base });
    });
    lan.on('join', publish);
    lan.on('welcome', clear);     /* his own choice does not hold in another town */
    lan.on('end', clear);
  }

  return { set: set, mode: mode };
})();
