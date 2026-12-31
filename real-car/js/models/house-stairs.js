/* Real Car — the stairs of the street houses (models/interiors.js).
 *
 * layout(plan, m, kitchenWall, height) works out plan.stairs, in the plan's
 * metres; all heights are above plan.floorY:
 *   levels    the floor of every storey, [0, 2.86] or [0, 2.7, 5.4]
 *   flights   [{ x0, x1, zBottom, zTop, from, to, steps }] straight flights
 *             stacked one above the other against the living room's outer
 *             wall, climbing toward -z
 *   openings  [{ level, x0, z0, x1, z1 }] the holes in the upper floors
 *   landings  [{ level, x0, z0, x1, z1 }] floor to keep clear
 * walkY(flight, z) is the walking surface of a flight.
 * band(stairs, ceiling, slots) closes the well in between the two floors. */
(function () {
  'use strict';
  window.RC = window.RC || {};
  RC.models = RC.models || {};

  var INSET = 0.1;             /* wall centre to plaster, as in interiors.js */
  var WIDE = 0.95, LANDING = 0.9, LOWEST = 2.7, LONGEST = 3.6;

  function layout(plan, m, kitchenWall, height) {
    var W = plan.outline[1][0] * 2, D = plan.outline[0][1] * 2;
    var floors = Math.max(1, Math.round(height / 3));
    /* never lower than the ground floor ceiling, whatever the facade */
    var storey = Math.max(LOWEST, (height - plan.floorY) / floors);
    var side = -m, wall = side * (W / 2 - INSET), inner = wall - side * WIDE;
    var x0 = Math.min(wall, inner), x1 = Math.max(wall, inner);
    var zBottom = D / 2 - 0.1 - LANDING;
    var steps = Math.ceil(storey / 0.2);
    var run = steps * Math.min(0.25, Math.min(LONGEST, zBottom - kitchenWall - 0.1) / steps);
    var zTop = zBottom - run;
    var stairs = { side: side, levels: [0], flights: [], openings: [], landings: [] };
    function land(level, z0, z1) { stairs.landings.push({ level: level, x0: x0, z0: z0, x1: x1, z1: z1 }); }
    for (var k = 1; k < floors; k++) {
      stairs.levels.push(k * storey);
      stairs.flights.push({ x0: x0, x1: x1, zBottom: zBottom, zTop: zTop, from: (k - 1) * storey, to: k * storey, steps: steps });
      stairs.openings.push({ level: k, x0: x0, z0: zTop, x1: x1, z1: zBottom });
      land(k - 1, zBottom, zBottom + LANDING);
      land(k, zTop - LANDING, zTop);
    }
    return stairs;
  }

  function walkY(f, z) {
    return f.from + (f.to - f.from) * Math.max(0, Math.min(1, (f.zBottom - z) / (f.zBottom - f.zTop)));
  }

  /* whether the lowest flight runs across one of the plan's slots */
  function beside(stairs, slots) {
    var f = stairs.flights[0];
    return (slots || []).some(function (w) {
      return w[4] < 2 && w[1] + w[2] / 2 > f.zTop && w[1] - w[2] / 2 < f.zBottom &&
        Math.abs(w[0] - (stairs.side > 0 ? f.x1 : f.x0)) < 0.15;
    });
  }

  /* s is the workshop of interiors.js, whose parts are lit with the room */
  function build(s, stairs, look, slots) {
    /* the steps throw no shadow, or each would blotch the one beside it */
    var wood = { css: look.wood, r: 0.004, noShadow: true }, white = { css: '#f3f0e8', r: 0.004, noShadow: true };
    /* closed underneath on the ground, but not in front of a window */
    var windowed = beside(stairs, slots);
    stairs.flights.forEach(function (f, k) {
      var rise = (f.to - f.from) / f.steps, tread = (f.zBottom - f.zTop) / f.steps;
      var mid = (f.x0 + f.x1) / 2, edge = stairs.side > 0 ? f.x0 + 0.04 : f.x1 - 0.04;
      var slope = Math.atan2(rise, tread), length = Math.hypot(f.zBottom - f.zTop, f.to - f.from);
      for (var i = 0; i < f.steps; i++) {
        var z = f.zBottom - (i + 0.5) * tread, top = f.from + (i + 1) * rise;
        var foot = k || windowed ? Math.max(0, top - rise - 0.1) : 0;
        s.box(f.x1 - f.x0, top - foot - 0.04, tread, mid, foot, z, white);
        s.box(f.x1 - f.x0, 0.04, tread + 0.025, mid, top - 0.04, z + 0.012, wood);
        if (i % 2 === 0) s.box(0.035, 0.9, 0.035, edge, top, z, white);
      }
      var half = (f.from + f.to) / 2 + rise / 2;
      s.box(0.06, 0.06, length, edge, half + 0.9, (f.zBottom + f.zTop) / 2, { css: look.wood, rx: slope, r: 0.012 });
      s.box(0.09, 1.1, 0.09, edge, f.from, f.zBottom - 0.045, wood);
      s.box(0.09, 1.1, 0.09, edge, f.to, f.zTop + 0.045, wood);
      /* a guard along the well upstairs, and across its end at the top */
      var span = f.zBottom - f.zTop, last = k === stairs.flights.length - 1;
      s.box(0.06, 0.06, span, edge, f.to + 0.95, (f.zBottom + f.zTop) / 2, wood);
      for (var b = 0.3; b < span; b += 0.3) s.box(0.035, 0.95, 0.035, edge, f.to, f.zTop + b, white);
      if (last) {
        s.box(f.x1 - f.x0, 0.06, 0.06, mid, f.to + 0.95, f.zBottom, wood);
        for (var a = f.x0 + 0.15; a < f.x1; a += 0.2) s.box(0.035, 0.95, 0.035, a, f.to, f.zBottom, white);
      }
    });
    var first = stairs.flights[0];
    /* no walking through it; who makes him climb takes this away */
    s.colliders.push({ x0: first.x0, z0: first.zTop, x1: first.x1, z1: first.zBottom, top: 1.2, stairs: true });
  }

  /* The walls of the well between the ground floor ceiling and the floor
     above, which stay when the rooms up there are drawn. */
  function band(stairs, ceiling, slots) {
    var f = stairs.flights[0], h = stairs.levels[1] - ceiling;
    var z = (f.zBottom + f.zTop) / 2, d = f.zBottom - f.zTop;
    var group = new THREE.Group();
    /* The well ends on the wall centre line. The room below ends one
       inset earlier, at the plaster. Cap the full return above the wall
       without extending down across the windows beside the flight. */
    var left = stairs.side < 0, mid = (f.x0 + f.x1) / 2;
    [[f.x1 - f.x0, h - 0.04, 0.02, mid, ceiling, f.zTop - 0.01],
      [f.x1 - f.x0, h - 0.04, 0.02, mid, ceiling, f.zBottom + 0.01],
      [left ? INSET : 0.01, h, d, f.x0 + (left ? INSET / 2 : -0.005), ceiling, z],
      [left ? 0.01 : INSET, h, d, f.x1 + (left ? 0.005 : -INSET / 2), ceiling, z]].forEach(function (p) {
      var mesh = new THREE.Mesh(new THREE.BoxGeometry(p[0], p[1], p[2]),
        new THREE.MeshBasicMaterial({ color: '#cfccc4' }));
      mesh.position.set(p[3], p[4] + p[1] / 2, p[5]);
      group.add(mesh);
    });
    return group;
  }

  RC.models.houseStairs = { layout: layout, walkY: walkY, build: build, band: band };
})();
