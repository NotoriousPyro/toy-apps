/* Real Car — js/models/blue-house-exterior.js: what the Blue house is known
 * by from North Street, on top of the walk-in house it is built from: a tall
 * brick chimney and a little gabled hood over the front door.
 *
 * RC.models.blueHouseExterior(level, house) adds them to one level of detail
 * while models/buildings.js builds it. house: { front, height, near, box, mat,
 * flat, prep }, +z the front of the house. */
window.RC = window.RC || {};
RC.models = RC.models || {};
(function () {
  'use strict';

  var HOOD = 2.98, RISE = 0.62, HALF = 1.25, OUT = 0.95;

  RC.models.blueHouseExterior = function (g, house) {
    var box = house.box, front = house.front, h = house.height;
    var white = house.mat('#f0ede4', 0.72), slate = house.mat('#4c505a', 0.88);
    function add(w, tall, d, material, x, y, z) {
      var m = box(w, tall, d, material, x, y, z);
      g.add(m);
      return m;
    }

    /* the hood: two slopes to a ridge, the white triangle under them, and a
       bracket each side. It stands above the light over the door */
    var slope = Math.atan2(RISE, HALF), length = Math.hypot(RISE, HALF);
    [-1, 1].forEach(function (s) {
      add(length + 0.08, 0.09, OUT, slate, s * HALF / 2, HOOD + RISE / 2, front + OUT / 2).rotation.z = -s * slope;
      add(length, 0.1, 0.07, white, s * HALF / 2, HOOD + RISE / 2 - 0.1, front + OUT - 0.04).rotation.z = -s * slope;
      add(0.09, 0.09, 0.9, white, s * (HALF - 0.14), HOOD - 0.07, front + 0.45);
      add(0.085, 0.085, 0.95, white, s * (HALF - 0.14), HOOD - 0.42, front + 0.34).rotation.x = -0.7;
      add(0.1, 0.68, 0.08, white, s * (HALF - 0.14), HOOD - 0.7, front + 0.04);
    });
    add(2 * HALF, 0.1, 0.07, white, 0, HOOD - 0.05, front + OUT - 0.04);
    g.add(house.prep(new THREE.Mesh(house.flat([new THREE.Vector3(-HALF + 0.08, HOOD + 0.04, front + 0.06),
      new THREE.Vector3(HALF - 0.08, HOOD + 0.04, front + 0.06),
      new THREE.Vector3(0, HOOD + RISE - 0.04, front + 0.06)], 1), white)));

    /* the chimney: behind the ridge and well above it, so that the street
       sees it over the roof */
    var brick = house.mat('#9c4f3c', 0.92), stone = house.mat('#b3ac9d', 0.9);
    var x = -3.6, z = -1.7, top = h + 5;
    add(1.1, top - h, 0.85, brick, x, h, z);
    add(1.3, 0.16, 1.05, stone, x, top, z);
    [-0.25, 0.25].forEach(function (s) { add(0.28, 0.34, 0.28, house.mat('#b26a45', 0.8), x + s, top + 0.16, z); });
    if (!house.near) return;
    for (var y = h + 2.2; y < top - 0.1; y += 0.24) add(1.115, 0.025, 0.865, stone, x, y, z);
  };
})();
