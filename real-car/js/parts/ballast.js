/* Real Car — movable ballast: lead plates on a rail along the floor, their
 * weight and place set in the workshop. Everything the workshop, the road
 * and the comparison need to know about it is registered here. */
(function () {
  'use strict';

  var KIT = 'ballast-kit';
  var STOCK_KG = 75, STOCK_PLACE = 0.5;
  var PLATE_KG = 25;
  /* the floor the rail can take, short of the rear seat pan and the firewall */
  var AFT = 0.1, FORE = 0.8;

  function chosen(settings) {
    return {
      kg: typeof settings.ballastKg === 'number' ? settings.ballastKg : STOCK_KG,
      front: typeof settings.ballastPlace === 'number' ? settings.ballastPlace : STOCK_PLACE
    };
  }

  /* one box of the picture on a buying card */
  function render(level, id, gear, c) {
    var out = c.glow(32, 30, 24) + c.shadow(32, 22);
    if (!level) return out + c.box(12, 40, 40, 5, 4, c.M.iron, c.M.steel, c.M.plastic);
    out += c.box(8, 44, 46, 5, 5, c.M.iron, c.M.steel, c.M.plastic);
    [37, 30, 23].forEach(function (y) {
      out += c.box(20, y, 22, 6, 5, c.M.iron, c.M.steel, c.M.plastic);
    });
    return out + c.bolts(31, 20, 5, 4);
  }

  /* the rail between the axles and the stack on it; car: { mesh, wheels } */
  function hardware(settings, build, car) {
    var load = chosen(settings);
    var zs = car.wheels.map(function (w) { return w.z; });
    var nose = Math.min.apply(null, zs), tail = Math.max.apply(null, zs);
    var z = tail + (nose - tail) * load.front;
    var floor = 0.48;
    [-0.2, 0.2].forEach(function (x) {
      build.box('steel', 0.04, 0.03, tail - nose, x, floor, (nose + tail) / 2);
    });
    for (var i = 0; i < load.kg / PLATE_KG; i++) {
      build.box('cast', 0.56, 0.045, 0.34, 0, floor + 0.04 + i * 0.055, z);
      build.box('heat', 0.57, 0.012, 0.08, 0, floor + 0.04 + i * 0.055, z);
    }
    return build.group('workshop-ballast');
  }

  function place(value) {
    return Math.round(value * 100) + ' % fwd';
  }

  RC.tuningParts.register({
    category: { id: 'ballast', name: 'Ballast', system: 'Chassis' },
    parts: [{ id: KIT, level: 1, name: 'Movable ballast', price: 450 }],
    settings: [
      { key: 'ballastKg', name: 'Ballast weight', needs: 'ballast',
        min: 25, max: 150, step: 25, stock: STOCK_KG,
        format: function (v) { return v + ' kg'; } },
      { key: 'ballastPlace', name: 'Ballast place', needs: 'ballast',
        min: AFT, max: FORE, step: 0.1, stock: STOCK_PLACE, format: place }
    ],
    mass: function (parts, settings) { return parts.ballast === KIT ? chosen(settings) : null; },
    /* rows of the comparison, from two results of RC.tuningMenu.figures */
    rows: function (a, b, row) {
      return [
        row('Weight', 'kg', a.mass, b.mass, -1),
        row('On front axle', 'kg', a.frontKg, b.frontKg, 0),
        row('On rear axle', 'kg', a.rearKg, b.rearKg, 0),
        row('Turn-in', '%', a.response * 100, b.response * 100, 1),
        row('0\u2013100 km/h', 's', a.sprint, b.sprint, -1, 1)
      ];
    },
    art: {
      part: '<path d="M8 38h32M14 38v-6h20v6M17 32v-6h14v6M20 26v-6h8v6" fill="none" ' +
        'stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>',
      render: render
    },
    /* seen from the side, through the bodywork, between the axles */
    focus: { box: [-0.34, 0.34, -0.5, 0.5, 0, 0.55], az: 78, el: 24, fov: 40 },
    cutaway: 'body',
    hardware: hardware
  });
})();
