/* Real Car — js/models/motor-trade-rooms.js: the showroom and the garage as
 * places to walk into (js/shop-access.js). Their shells already draw the
 * rooms, so this says only where the doors are and what stands in the way.
 * Classic script, after building-access.js. */
(function () {
  'use strict';

  function solid(x0, x1, z0, z1, top) {
    return { x0: x0, x1: x1, z0: z0, z1: z1, top: top || 3 };
  }

  /* bare: nothing is painted or lit over the shell; its own things block */
  /* openings: [[x0, y0, z0, x1, y1, z1]], where one sees out of a front that
     has no window in the plan */
  function premises(trade, floorY, w, front, back, doorX, doorZ, solids, openings) {
    return {
      trade: trade, bare: true, solids: solids, jambs: [],
      plan: { commercial: true, floorY: floorY, front: { x: doorX, z: doorZ }, stairs: null,
        height: 4.65, doors: [], windows: [], openings: openings, outline: [[-w, front], [w, front], [w, back], [-w, back]] },
      room: { x0: -w + 0.25, x1: w - 0.25, z0: back + 0.25, z1: front - 0.15, height: 4.65, corner: 0 }
    };
  }

  function showroom() {
    var list = [
      solid(-15, -14.72, -6, 6), solid(14.72, 15, -6, 6), solid(-15, 15, -6, -5.55),
      /* the glass front either side of the door */
      solid(-15, -0.48, 5.85, 6), solid(0.48, 15, 5.85, 6),
      solid(-2.3, 2.3, -3.35, -2.05, 1.35)                     /* reception */
    ];
    /* the two cars stand at an angle: a row of squares along each */
    [-1, 1].forEach(function (s) {
      var yaw = Math.PI - s * 0.92;
      [-1.5, -0.5, 0.5, 1.5].forEach(function (k) {
        var x = 7.6 * s + Math.sin(yaw) * k, z = 2.35 + Math.cos(yaw) * k;
        list.push(solid(x - 0.8, x + 0.8, z - 0.8, z + 0.8, 1.5));
      });
    });
    return premises('FAIRVIEW MOTORS', 0.16, 14.97, 6, -6, 0, 6, list, [
      [-14.97, 0, 5.8, 14.97, 4.75, 6.1],                      /* the glass front */
      [-14.97, 0, -2, -14.75, 4.75, 6], [14.75, 0, -2, 14.97, 4.75, 6]   /* and round its corners */
    ]);
  }

  function garage(shell) {
    var list = [
      solid(-10, -9.75, -5, 5), solid(9.75, 10, -5, 5), solid(-10, 10, -5, -4.75),
      solid(-10, -5.5, -5, -1.5),                              /* behind the office */
      solid(-5.6, -5.5, -5, 5),                                /* office and workshop */
      /* the front: window, door posts and the piers between the bays */
      solid(-10, -6.84, 4.75, 5), solid(-5.92, -5, 4.75, 5), solid(-0.8, 0, 4.75, 5),
      solid(4.2, 5, 4.75, 5), solid(9.2, 10, 4.75, 5),
      solid(-9.47, -6.7, 0.32, 1.08, 1.1),                     /* counter */
      solid(-9.75, -9.05, 1.9, 3.2, 1)                         /* chairs */
    ];
    /* what stops a car in the workshop and the yard stops him too */
    shell.getObjectByName('garage-walls').children.slice(7).forEach(function (o) {
      var at = o.position, size = o.userData.size;
      list.push(solid(at.x - size.x / 2, at.x + size.x / 2, at.z - size.z / 2, at.z + size.z / 2, 2));
    });
    /* the office window and the bays; the windows of the other walls are painted */
    return premises('TOWN GARAGE', 0.03, 10, 4.96, -5, -6.38, 4.96, list, [[-10, 0, 4.7, 10, 3.8, 5.1]]);
  }

  RC.buildingAccess.provide('townDealer.showroom', function () { return { premises: showroom() }; });
  RC.buildingAccess.provide('buildings.townGarage', function (shell) { return { premises: garage(shell) }; });
})();
