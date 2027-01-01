/* Real Car — js/world/outer-suburb.js: Mill Lane, the run-down estate on the
 * ground city-lots.js keeps south-east of town. Terraces and small houses on
 * the country road at z = 100 and on a lane of its own, older flats facing
 * the road at x = 100. Every building joins RC.data.placements, so the world
 * gives it rooms, stairs, theft, damage and repair like any other house;
 * `worn` asks models/outer-suburb.js to age it.
 *
 * RC.outerSuburb = { name, centre, lanes, homes: [placement] }
 * Loads after city-lots.js, before the world is built. */
window.RC = window.RC || {};
RC.outerSuburb = (function () {
  'use strict';

  var homes = [];
  /* the lane in from the x = 100 road, and the cut through to z = 100 */
  var lanes = [{ x0: -38, x1: 97, z0: 166.5, z1: 173.5 }, { x0: 20, x1: 26, z0: 104, z1: 166.5 }];
  var UP = 0, DOWN = Math.PI, EAST = Math.PI / 2;

  /* house variants by the footprint buildings.house() gives them: 10 x 8 */
  function add(x, z, r, variant, height, worn) {
    homes.push({ model: 'buildings.house', variant: variant, height: height,
      x: x, z: z, rotationY: r, worn: worn });
  }

  function build() {
    var lots = RC.cityLots, list = RC.data && RC.data.placements;
    if (!lots || !lots.suburb || !list) return;
    /* a terrace of three on each side of the cut, facing the country road */
    [-23, -12.8, -2.6].forEach(function (x, i) { add(x, 123, DOWN, 0, 6, [0.9, 0.5, 0.1][i]); });
    [39, 49.2, 59.4].forEach(function (x, i) { add(x, 123, DOWN, 9, 6, [0.7, 0.15, 0.8][i]); });
    /* small detached houses along the far side of the lane, and two near */
    [-28, -10, 8, 26, 44].forEach(function (x, i) {
      add(x, 185, DOWN, i % 2 ? 9 : 0, 6, [0.6, 1, 0.1, 0.8, 0.5][i]);
    });
    add(-25, 154, UP, 9, 6, 0.75);
    add(-6, 154, UP, 0, 6, 0.2);
    /* the flats */
    add(77, 198, EAST, 0, 9, 0.85);
    add(77, 218, EAST, 9, 9, 0.45);
    homes.forEach(function (p) { list.push(p); });
  }

  build();
  return { name: 'Mill Lane', centre: { x: 23, z: 170 }, lanes: lanes, homes: homes };
})();
