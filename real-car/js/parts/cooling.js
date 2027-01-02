/* Real Car — cooling for hard driving: a high capacity radiator and a
 * thermostatic oil cooler, each on its own, apart from the charge cooler.
 * What they do to the heat that builds under boost is in
 * js/tuning-engine.js; where an oil cooler stands on each car is found by
 * js/models/workshop-oil-cooler.js. */
(function () {
  'use strict';

  /* the comparison's hard run: s flat out, at a road speed in m/s */
  var RUN_S = 60, RUN_MS = 30;

  function rows(a, b, row) {
    var x = RC.tuningEngine.hardRun(a.parts, RUN_S, RUN_MS);
    var y = RC.tuningEngine.hardRun(b.parts, RUN_S, RUN_MS);
    /* without boost nothing soaks: the share the parts leave still differs */
    if (!x.heat && !y.heat) {
      return [row('Heat kept under heavy boost', '%', RC.tuningEngine.cooling(a.parts) * 100,
        RC.tuningEngine.cooling(b.parts) * 100, -1)];
    }
    return [
      row('Engine heat, 1 min flat out', '%', x.heat * 100, y.heat * 100, -1),
      row('Boost lost to heat', '%', x.lost * 100, y.lost * 100, -1),
      row('Time to recover', 's', x.recovery, y.recovery, -1)
    ];
  }

  /* one box of the picture on a buying card: a finned core and its tanks */
  function render(wide, high) {
    return function (level, id, gear, c) {
      var out = c.glow(32, 30, 24) + c.shadow(32, 22);
      var left = 32 - wide / 2, top = 40 - high;
      out += c.box(left, top, wide, high, 5, c.M.iron, c.M.steel, c.M.plastic);
      for (var x = left + 4; x < left + wide - 2; x += 5) {
        out += c.box(x, top + 3, 1.5, high - 6, 2, c.M.steel, c.M.iron, c.M.plastic);
      }
      return out + c.bolts(left + wide - 4, top - 2, 2, 2);
    };
  }

  function picture(path) {
    return '<path d="' + path + '" fill="none" stroke="currentColor" stroke-width="3" ' +
      'stroke-linejoin="round"/>';
  }

  RC.tuningParts.register({
    category: { id: 'radiator', name: 'Radiator', system: 'Engine' },
    parts: [{ id: 'radiator-sports', level: 1, name: 'High capacity radiator', price: 850 }],
    rows: rows,
    art: { part: picture('M6 10h36v28H6zM14 10v28M24 10v28M34 10v28'), render: render(40, 28) }
  });

  RC.tuningParts.register({
    category: { id: 'oilcooler', name: 'Oil cooler', system: 'Engine' },
    parts: [
      { id: 'oilcooler-sports', level: 1, name: 'Sports oil cooler', price: 1100 },
      { id: 'oilcooler-race', level: 2, name: 'Race oil cooler', price: 1600 }
    ],
    rows: rows,
    art: { part: picture('M8 16h32v16H8zM8 20H3v18M40 20h5v18M16 16v16M24 16v16M32 16v16'),
      render: render(36, 18) }
  });
})();
