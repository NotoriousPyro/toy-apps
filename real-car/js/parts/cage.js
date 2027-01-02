/* Real Car — chassis bracing and the roll cage: four fittings in one
 * slot, from a strut brace to a competition cage, each priced as the
 * fitted job. Everything the workshop, the road and the comparison need
 * to know about them is registered here. The geometry a fitting puts on
 * the car is js/models/chassis-bracing.js — the bracing measured off the
 * car's own shell, the hoop and the cage from js/models/roll-cage.js, so
 * no bar passes through a seat or a head. Vans and ambulances take none
 * of them (js/tuning-parts.js, NOT_ON): their cabs have no cage made. */
(function () {
  'use strict';

  /* id, level, name, price fitted, kg added, where that weight sits
   * (0 over the rear axle, 1 over the front), and the share of stock
   * body roll the stiffer shell leaves */
  var FITTINGS = [
    { id: 'brace-strut', level: 1, name: 'Strut brace', price: 340,
      kg: 4, front: 0.95, roll: 0.95 },
    { id: 'brace-body', level: 2, name: 'Body reinforcement', price: 780,
      kg: 16, front: 0.5, roll: 0.9 },
    { id: 'cage-hoop', level: 3, name: 'Rear hoop', price: 1450,
      kg: 24, front: 0.35, roll: 0.82 },
    { id: 'cage-competition', level: 4, name: 'Competition cage', price: 2900,
      kg: 42, front: 0.45, roll: 0.7 }
  ];

  function of(parts) {
    var id = parts && parts.cage;
    for (var i = 0; i < FITTINGS.length; i++) {
      if (FITTINGS[i].id === id) return FITTINGS[i];
    }
    return null;
  }

  /* one box of the picture on a buying card */
  function render(level, id, gear, c) {
    var M = c.M, out = c.glow(32, 30, 24) + c.shadow(32, 20);
    if (!level) {
      /* stock: the bare cabin, nothing welded in it */
      return out + c.pipe('M14 46 L14 30 Q14 20 26 20 L38 20 Q50 20 50 30 L50 46', 3, M.iron);
    }
    if (level === 1) {
      /* a brace across the bay, standing on its two feet */
      return out + c.pipe('M12 38 L52 38', 4, M.steel) +
        c.pipe('M17 38 L17 47 M47 38 L47 47', 3, M.steel) +
        c.bolts(17, 47, 3, 4) + c.bolts(47, 47, 3, 4);
    }
    if (level === 2) {
      /* two rails under the floor and the cross brace between them */
      return out + c.pipe('M19 16 L19 48 M45 16 L45 48', 3.5, M.steel) +
        c.pipe('M19 32 L45 32', 3.5, M.steel) + c.bolts(32, 32, 5, 4);
    }
    /* the hoop behind the front seats; the competition cage adds the
     * front bars down the posts and the roof rails */
    out += c.pipe('M20 47 L20 27 Q20 15 32 15 Q44 15 44 27 L44 47', 4, M.steel);
    if (level >= 4) {
      out += c.pipe('M20 27 L11 41 M44 27 L53 41', 3, M.steel) +
        c.pipe('M20 15 L44 15', 3, M.steel);
    }
    return out + c.bolts(20, 47, 3, 4) + c.bolts(44, 47, 3, 4);
  }

  /* what shows on the car in the workshop: the candidate's own fitting,
   * put on through js/models/chassis-bracing.js so the road and the
   * preview never double it. The group handed back is empty on purpose:
   * the fitting belongs to the car, and the visit clearing its hardware
   * must not tear it off — js/car.js puts the fitted level back. */
  function hardware(settings, build, car, parts) {
    var f = of(parts);
    if (RC.models && RC.models.chassisBracing && car && car.mesh) {
      RC.models.chassisBracing.apply(car.mesh, f ? f.level : 0);
    }
    return build.group('workshop-cage');
  }

  RC.tuningParts.register({
    category: { id: 'cage', name: 'Roll cage', system: 'Chassis' },
    parts: FITTINGS.map(function (f) {
      return { id: f.id, level: f.level, name: f.name, price: f.price };
    }),
    /* one weighing for the whole fitting, wherever its bars sit */
    mass: function (parts) {
      var f = of(parts);
      return f ? { kg: f.kg, front: f.front } : null;
    },
    /* a braced shell rolls less in a corner (js/tuning-chassis.js) */
    flex: function (parts) {
      var f = of(parts);
      return f ? f.roll : 1;
    },
    rows: function (a, b, row) {
      return [
        row('Weight', 'kg', a.mass, b.mass, -1),
        row('On front axle', 'kg', a.frontKg, b.frontKg, 0),
        row('Body roll', '%', a.roll * 100, b.roll * 100, -1),
        row('Turn-in', '%', a.response * 100, b.response * 100, 1),
        row('0\u2013100 km/h', 's', a.sprint, b.sprint, -1, 1)
      ];
    },
    art: {
      part: '<path d="M12 40V24q0-8 8-8h16q8 0 8 8v16M12 30h24M20 40V24M36 40V24" ' +
        'fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>',
      render: render
    },
    /* each fitting where it sits: the brace across the engine bay from
     * above, the rails along the sills, the hoop and cage round the seats.
     * Boxes are fractions of the car's length, width and height */
    focus: function (parts) {
      var level = (of(parts) || {}).level;
      if (level === 1) return { box: [0.18, 0.5, -0.5, 0.5, 0.4, 0.72], az: 28, el: 40, fov: 40 };
      if (level === 2) return { box: [-0.3, 0.3, -0.5, 0.5, 0, 0.35], az: 75, el: 10, fov: 42 };
      return { box: [-0.3, 0.15, -0.5, 0.5, 0.25, 1.0], az: 70, el: 12, fov: 42 };
    },
    cutaway: 'body',
    hardware: hardware
  });
})();
