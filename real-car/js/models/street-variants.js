/* Real Car — three more street cars on road-cars.js's body builder: a hot
 * hatch, a muscle coupe and a long estate. Original shapes, no make.
 *
 * Each kind in roadCars.kit.KINDS also says, in STREET:
 *   handling  how it drives (js/vehicle-handling.js)
 *   grip      [height, z] of the driver's door handle (vehicle-access.js)
 *   panels    where its doors, bonnet and boot are cut (sedan-parts.js)
 *   roof      scale of the cabin fittings' height
   cabinZ    and of their length, so they stay inside a short tail */
(function () {
  'use strict';
  var kit = RC.models.roadCars.kit, saloon = kit.saloon, finishCar = kit.finishCar,
    BOTH = kit.BOTH, base = kit.SEDAN_SKIN,
    lampPatch = kit.lampPatch, grillePatch = kit.grillePatch;

  /* the sedan's skin, stretched or cut to another length and width */
  function skin(front, rear, axles, wide) {
    function along(table) {
      return table.map(function (p) {
        return [p[0] < 0 ? p[0] * front / base.front : p[0] * rear / base.rear, p[1]];
      });
    }
    return Object.assign({}, base, {
      front: front, rear: rear, axles: axles,
      width: along(base.width).map(function (p) { return [p[0], p[1] * wide]; }),
      shoulder: along(base.shoulder), sill: along(base.sill)
    });
  }

  /* lamps, grille, plate: the same pieces at this car's height */
  function face(car, tailFrom, tailLow, tailHigh, lamp, grille) {
    var s = car.skin, p = car.part, t = p.trim;
    lampPatch(s, t, t, s.nose(0.40), s.beside(s.spec.front + 0.34), function (u) { return 0.575 + 0.045 * u; },
      function (u) { return 0.665 + 0.045 * u; }, lamp, { cols: 12 });
    grillePatch(s, t, 0, s.nose(0.35), 0.565, 0.665, grille, { cols: 6 });
    grillePatch(s, t, 0, s.nose(0.52), 0.27, 0.38, 'trim', { cols: 6 });
    lampPatch(s, t, t, s.nose(0.57), s.nose(0.69), 0.285, 0.365, 'lampTruck',
      { cols: 3, lift: 0.008, bow: 0.005 });
    s.patch(t, 0, s.nose(0.16), 0.43, 0.53, 'plate', { cols: 2, sides: [1], lift: 0.012 });
    return function () {
      lampPatch(s, p.tail, t, s.tail(tailFrom), s.beside(s.spec.rear - 0.22), tailLow, tailHigh, 'tailSedan',
        { cols: 12, rows: 4 });
      s.patch(t, s.last, s.tail(0.27), 0.55, 0.68, 'trim', { cols: 4 });
      s.patch(t, s.last, s.tail(0.44), 0.28, 0.37, 'trim', { cols: 4 });
    };
  }

  function finish(car, tail, extra) {
    return finishCar(car, Object.assign({ radius: 0.325, tyre: 0.215, rim: 0.215, wheel: 'wheelSedan',
      gap: 'gapPaint', track: 0.785, doors: [-0.82, 0.24, 1.02], doorTop: 0.9, trimArt: 'paint',
      tail: tail, plate: [0.615, 0.012], mirror: 'paint' }, extra));
  }

  kit.KINDS.hatch = function () {
    var car = saloon({
      tinted: true, art: 'paint', gap: 'gapPaint',
      skin: skin(-1.92, 1.9, [-1.22, 1.2], 0.97),
      hood: [[-2.0, 0.70], [-1.7, 0.80], [-1.3, 0.90], [-0.7, 0.985]],
      deck: [[1.5, 1.03], [1.9, 1.02]],
      cabin: {
        beltWidth: [0.79, 0.77], roofWidth: [0.58, 0.60],
        beltZ: [-1.02, -0.80, 1.70, 1.84], roofZ: [-0.26, -0.16, 1.36, 1.62],
        roofLine: [[-0.3, 1.42], [0.1, 1.49], [0.9, 1.49], [1.65, 1.40]]
      },
      posts: [[0.945, 1], [1, 1.035], [1.45, 1.49, 'trim'], [1.86, 2], [2, 2.05]]
    });
    var tail = face(car, 0.50, 0.74, 1.0, 'lampVan', 'grilleVan'), t = car.part.trim;
    /* roof spoiler and a red flash across the grille */
    car.part.paint.box([1.02, 0.04, 0.22], [0, 1.415, 1.64], 'paint', 0.015);
    BOTH.forEach(function (side) {
      car.part.paint.box([0.05, 0.08, 0.14], [side * 0.46, 1.385, 1.59], 'paint', 0.01);
    });
    car.skin.patch(t, 0, car.skin.nose(0.36), 0.668, 0.684, 'tailSedan', { cols: 6, lift: 0.014 });
    return finish(car, tail, { doors: [-0.82, 0.24, 0.9] });
  };

  kit.KINDS.coupe = function () {
    var spec = skin(-2.38, 2.3, [-1.5, 1.36], 1.05);
    var car = saloon({
      tinted: true, art: 'paint', gap: 'gapPaint', skin: spec,
      hood: [[-2.45, 0.69], [-2.0, 0.80], [-1.3, 0.90], [-0.45, 0.975]],
      deck: [[1.2, 1.03], [1.8, 1.045], [2.2, 1.04], [2.45, 1.01]],
      cabin: {
        beltWidth: [0.82, 0.80], roofWidth: [0.56, 0.54],
        beltZ: [-0.72, -0.50, 1.30, 1.80], roofZ: [0.10, 0.22, 0.78, 0.98],
        roofLine: [[0, 1.30], [0.4, 1.34], [0.8, 1.32], [1.05, 1.27]]
      },
      posts: [[0.945, 1], [1, 1.035], [1.80, 2], [2, 2.05]]
    });
    var tail = face(car, 0.30, 0.74, 0.86, 'lampCruiser', 'trim'), s = car.skin, t = car.part.trim;
    /* bonnet scoop, two stripes down the bonnet, a lip on the boot */
    car.part.paint.box([0.42, 0.09, 0.66], [0, 0.965, -1.22], 'paint', 0.03);
    t.box([0.34, 0.045, 0.02], [0, 0.975, -1.555], 'trim', 0.006);
    /* from the nose to the windscreen, following the bonnet */
    var line = [[-2.30, 0.74], [-2.0, 0.80], [-1.3, 0.90], [-0.78, 0.95]];
    [-0.33, 0.33].forEach(function (x) {
      for (var i = 1; i < line.length; i++) {
        var a = line[i - 1], b = line[i], dz = b[0] - a[0], dy = b[1] - a[1];
        t.box([0.15, 0.012, Math.hypot(dz, dy) + 0.02], [x, (a[1] + b[1]) / 2 + 0.006, (a[0] + b[0]) / 2],
          'white', 0.004, [-Math.atan2(dy, dz), 0, 0]);
      }
    });
    car.part.paint.box([1.34, 0.05, 0.14], [0, 1.055, 2.14], 'paint', 0.014);
    s.patch(t, s.beside(-0.60), s.beside(1.0), 0.30, 0.36, 'trim', { cols: 8, rows: 1, lift: 0.009 });
    return finish(car, tail, { doors: [-0.70, 0.62, 0.62], coupe: true, track: 0.82, doorTop: 0.9,
      radius: 0.34, tyre: 0.25, rim: 0.22 });
  };

  kit.KINDS.estate = function () {
    var car = saloon({
      tinted: true, art: 'paint', gap: 'gapPaint', rail: 0.06,
      skin: skin(-2.22, 2.46, [-1.38, 1.46], 1),
      hood: [[-2.3, 0.70], [-1.9, 0.79], [-1.4, 0.90], [-0.7, 0.985]],
      deck: [[2.2, 1.03], [2.5, 1.02]],
      cabin: {
        beltWidth: [0.80, 0.80], roofWidth: [0.60, 0.62],
        beltZ: [-1.02, -0.80, 2.30, 2.40], roofZ: [-0.26, -0.16, 2.02, 2.20],
        roofLine: [[-0.3, 1.41], [0.2, 1.47], [1.4, 1.48], [2.25, 1.41]]
      },
      posts: [[0.945, 1], [1, 1.035], [1.30, 1.335, 'trim'], [1.63, 1.70], [1.93, 2], [2, 2.07]]
    });
    var tail = face(car, 0.56, 0.72, 0.99, 'lampSedan', 'grilleCruiser'), t = car.part.trim;
    BOTH.forEach(function (side) {
      t.rod([side * 0.54, 1.51, 0.0], [side * 0.56, 1.51, 1.95], 0.017, 'silver');
      [0.05, 1.0, 1.9].forEach(function (z) {
        t.box([0.03, 0.06, 0.07], [side * 0.55, 1.48, z], 'trim', 0.006);
      });
    });
    return finish(car, tail);
  };

  function panels(front, rear, back, header, rake, deck) {
    return { front: front, back: back, belt: 0.9, header: header, rake: rake, nose: front - 1.04,
      cowl: front - 0.22, rear: rear, deck: deck };
  }

  RC.models.streetVariants = {
    hatch: { handling: 'compact', grip: [0.78, 0.09], roof: 1, cabinZ: 0.91,
      panels: panels(-0.82, 1.62, 0.24, 1.38, 1.42, 0.55) },
    coupe: { handling: 'sports', grip: [0.78, 0.47], roof: 0.86,
      panels: Object.assign(panels(-0.70, 1.72, 0.62, 1.23, 1.55, 0.87), { nose: -2.02, cowl: -0.80 }) },
    estate: { handling: 'sedan', grip: [0.78, 0.09], roof: 1,
      panels: panels(-0.82, 2.22, 0.24, 1.38, 1.42, 0.55) }
  };
})();
