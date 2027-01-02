/* Real Car — lightening in three stages: trim delete, light panels and
 * glazing, then a competition shell. Each stage is one part in the
 * lightening slot, so fitting a later stage takes the earlier one off and
 * the saving is what that stage totals against the stock shell. Everything
 * the workshop, the road and the comparison need is registered here; the
 * visible body work lives in js/models/lightweight-body.js.
 *
 * The savings are game estimates for a mid-size shell: the bolt-on trim
 * comes out first, then light alloy panels with their liners off (the
 * glazing saving rides in the kilograms: the pane is part of the body
 * skin's shader, so no glass mesh changes), then the seam-welded,
 * stripped competition shell, mostly ahead of the axles, which is what
 * quickens turn-in. Seats, lights, cabin, damage and repairs stay usable
 * at every stage, and refitting stock is free through the workshop's own
 * remove path. */
(function () {
  'use strict';

  /* kg saved against the stock shell and where it came off, 0 over the
   * rear axle and 1 over the front one */
  var STAGES = {
    'lightening-trim': { level: 1, kg: 45, front: 0.55 },
    'lightening-panels': { level: 2, kg: 140, front: 0.70 },
    'lightening-shell': { level: 3, kg: 300, front: 0.72 }
  };

  function stageOf(parts) {
    var id = parts && parts.lightening;
    return STAGES[id] ? { id: id, stage: STAGES[id] } : null;
  }

  /* one box of the picture on a buying card: the flank loses its rubbing
   * strip, then gains bonnet louvers, then brace lines in the glasshouse */
  function render(level, id, gear, c) {
    var out = c.glow(32, 30, 24) + c.shadow(32, 22);
    out += c.box(10, 42, 40, 6, 5, c.M.iron, c.M.steel, c.M.plastic);
    out += c.box(6, 46, 34, 5, 4, c.M.iron, c.M.steel, c.M.plastic);
    if (!level) out += c.box(24, 20, 44, 2, 2, c.M.iron, c.M.steel, c.M.plastic);
    if (level >= 2) {
      [30, 36, 42].forEach(function (x) {
        out += c.box(x, 44, 3, 8, 1, c.M.iron, c.M.steel, c.M.plastic);
      });
    }
    if (level >= 3) out += c.bolts(31, 20, 5, 4);
    return out;
  }

  /* an emergency stop from 100 km/h through the same tyre solver driving
   * uses, with the weight and balance js/car.js hands it */
  function stopMetres(f) {
    if (!RC.tyreForces || !f || !f.mass) return null;
    try {
      var wheelbase = 2.7, tyres = RC.tyreForces.create();
      var input = { massKg: f.mass, frontShare: f.mass ? f.frontKg / f.mass : 0.6,
        wheelbaseM: wheelbase, mu: f.grip || 0.9, brakeScale: f.brake || 1,
        yawInertia: f.mass * wheelbase * wheelbase * 0.23 };
      var speed = 100 / 3.6, metres = 0;
      while (speed > 0.1 && metres < 500) {
        speed = tyres.step(1 / 60, Object.assign({ speed: speed, brake: 1 }, input)).speed;
        metres += speed / 60;
      }
      return metres;
    } catch (e) {
      return null;
    }
  }

  /* the stage's fittings on the car in the workshop visit; the body work
   * itself is js/models/lightweight-body.js, applied to the visit's mesh.
   * The session state carries the candidate parts, so the preview shows
   * what a choice would do before it is bought. The third argument is the
   * visit itself (js/models/workshop-running-gear.js rebuild): what the
   * stage hides goes on its own restore list, so leaving or changing the
   * slot puts the stock trim back. */
  function hardware(settings, build, visit) {
    var g = build.group('workshop-lightening');
    var st = RC.workshop && typeof RC.workshop.state === 'function' ? RC.workshop.state() : null;
    /* the parts the visit shows: the proposal, or what is fitted */
    var proposed = st && st.proposed, fitted = st && st.fitted || {};
    var parts = proposed && Object.keys(proposed).length ? proposed : fitted;
    var found = stageOf(parts);
    if (visit && visit.mesh && RC.models && RC.models.lightweightBody) {
      if (found) {
        var rec = RC.models.lightweightBody.fit(visit.mesh, found.stage.level, g);
        if (rec && visit.hidden) rec.hidden.forEach(function (o) {
          if (visit.hidden.indexOf(o) < 0) visit.hidden.push(o);
        });
      } else {
        RC.models.lightweightBody.dispose(visit.mesh);
      }
    }
    return g;
  }

  RC.tuningParts.register({
    category: { id: 'lightening', name: 'Lightening', system: 'Chassis' },
    parts: [
      { id: 'lightening-trim', level: 1, name: 'Trim delete', price: 350 },
      { id: 'lightening-panels', level: 2, name: 'Light panels and glazing', price: 1800,
        needs: { lightening: 1 } },
      { id: 'lightening-shell', level: 3, name: 'Competition shell', price: 4500,
        needs: { lightening: 2 } }
    ],
    mass: function (parts, settings) {
      var found = stageOf(parts);
      return found ? { kg: -found.stage.kg, front: found.stage.front } : null;
    },
    /* rows of the comparison, from two results of RC.tuningMenu.figures */
    rows: function (a, b, row) {
      var stopA = stopMetres(a), stopB = stopMetres(b);
      var out = [
        row('Weight', 'kg', a.mass, b.mass, -1),
        row('On front axle', 'kg', a.frontKg, b.frontKg, 0),
        row('On rear axle', 'kg', a.rearKg, b.rearKg, 0),
        row('0–100 km/h', 's', a.sprint, b.sprint, -1, 1)
      ];
      if (stopA != null && stopB != null) {
        out.push(row('Stop from 100', 'm', stopA, stopB, -1, 1));
      }
      return out;
    },
    art: {
      part: '<path d="M6 32h36M10 32v-7h28v7M14 25v-6h20v6M24 5v9M20 10l4 4 4-4" ' +
        'fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>',
      render: render
    },
    /* the whole flank, seen from the side through the bodywork */
    focus: { box: [-1.0, 1.0, -2.2, 2.2, 0, 1.5], az: 70, el: 20, fov: 45 },
    cutaway: 'body',
    hardware: hardware
  });
})();
