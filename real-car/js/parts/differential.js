/* Real Car — limited-slip differentials: a street unit and a competition
 * plate unit set up in the workshop. A locking unit is described by what the
 * tyre solver needs (js/tyre-forces.js, input.diff):
 *
 * RC.differential.of(parts, settings) -> null for the open one, else
 *   preload   Nm it holds with no torque through it
 *   power     share of the drive torque it can move across, 0..1
 *   coast     the same of the torque when lifting off */
window.RC = window.RC || {};
RC.differential = (function () {
  'use strict';

  var STREET = 'differential-street', RACE = 'differential-race';
  /* the street unit is sealed; the plate unit starts from these */
  var FIXED = { preload: 25, power: 0.35, coast: 0.2 };
  var STOCK = { preload: 50, power: 0.5, coast: 0.3 };

  function of(parts, settings) {
    if (parts.differential === STREET) return FIXED;
    if (parts.differential !== RACE) return null;
    function chosen(key, stock) { return typeof settings[key] === 'number' ? settings[key] : stock; }
    return {
      preload: chosen('diffPreload', STOCK.preload),
      power: chosen('diffPower', STOCK.power),
      coast: chosen('diffCoast', STOCK.coast)
    };
  }

  function forCar(carId) {
    if (!carId) return null;
    var settings = {};
    RC.tuningParts.settings(carId).forEach(function (s) { settings[s.key] = s.value; });
    return of(RC.tuningParts.fitted(carId), settings);
  }

  function percent(v) { return Math.round(v * 100) + ' %'; }

  function setting(key, name, max, step, stock, format) {
    /* needs: the slot, and level 2 keeps the sealed unit out */
    return { key: key, name: name, needs: 'differential', level: 2,
      min: 0, max: max, step: step, stock: stock, format: format };
  }

  /* a ring gear and carrier; the fitted unit shows its clutch plates */
  function render(level, id, gear, c) {
    var out = c.glow(32, 30, 24) + c.shadow(32, 22);
    out += c.box(14, 24, 30, 24, 6, c.M.iron, c.M.steel, c.M.plastic);
    for (var i = 0; i < (level === 2 ? 5 : level ? 3 : 0); i++) {
      out += c.box(18 + i * 5, 28, 2, 16, 3, c.M.iron, c.M.steel, c.M.plastic);
    }
    return out + c.bolts(29, 20, 5, 4);
  }

  RC.tuningParts.register({
    category: { id: 'differential', name: 'Differential', system: 'Transmission' },
    parts: [
      { id: STREET, level: 1, name: 'Street limited-slip', price: 900 },
      { id: RACE, level: 2, name: 'Competition plate differential', price: 2400 }
    ],
    settings: [
      setting('diffPreload', 'Differential preload', 200, 25, STOCK.preload,
        function (v) { return v + ' Nm'; }),
      setting('diffPower', 'Lock under power', 1, 0.1, STOCK.power, percent),
      setting('diffCoast', 'Lock lifting off', 1, 0.1, STOCK.coast, percent)
    ],
    rows: function (a, b, row) {
      function of(f, key) { return f.diff ? f.diff[key] : 0; }
      return [
        row('Preload', 'Nm', of(a, 'preload'), of(b, 'preload'), 0),
        row('Lock under power', '%', of(a, 'power') * 100, of(b, 'power') * 100, 0),
        row('Lock lifting off', '%', of(a, 'coast') * 100, of(b, 'coast') * 100, 0)
      ];
    },
    art: {
      part: '<path d="M4 24h10M34 24h10M14 12h20v24H14zM20 16v16M24 16v16M28 16v16" fill="none" ' +
        'stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>',
      render: render
    }
  });

  return { of: of, forCar: forCar };
})();
