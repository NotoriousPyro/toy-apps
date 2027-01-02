/* Real Car — js/world/residential-infill.js: the southern half of the
 * Mill Lane suburb, filled in with terraces and small houses along new
 * lanes. Every building joins RC.data.placements, so the world gives it
 * rooms, stairs, theft, damage and repair like any other house.
 *
 * RC.residentialInfill = { lanes: [lane], homes: [placement] }
 * Loads after outer-suburb.js, before the world is built. Extends
 * RC.outerSuburb.lanes so models/outer-suburb.js paves the new roads. */
window.RC = window.RC || {};
RC.residentialInfill = (function () {
  'use strict';

  var homes = [];
  var UP = 0, DOWN = Math.PI, EAST = Math.PI / 2;

  /* new lanes. The old houses' back yards reach z = 208 (the flats' 226), so
     the new streets lie beyond them, and the way down runs between the last
     yard and the flats' one. */
  var lanes = [
    { x0: 51.5, x1: 57.5, z0: 173.5, z1: 226.5 }, /* the way down from Mill Lane */
    { x0: -38, x1: 97, z0: 226.5, z1: 233.5 },    /* first new street */
    { x0: 20, x1: 26, z0: 233.5, z1: 260 },       /* on to the second */
    { x0: -38, x1: 97, z0: 260, z1: 267 }         /* second new street */
  ];

  function add(x, z, r, variant, height) {
    /* part of the estate: worn, and with its path to the new lane rather
       than to a road out of the back */
    homes.push({ model: 'buildings.house', variant: variant, height: height,
      x: x, z: z, rotationY: r, worn: 0 });
  }

  function build() {
    var list = RC.data && RC.data.placements;
    if (!list || !RC.outerSuburb) return;

    /* extend the suburb's lanes so the new streets are paved */
    lanes.forEach(function (l) { RC.outerSuburb.lanes.push(l); });

    /* a row on each side of each street, facing it. Behind the old houses
       the first one leaves room for the flats and their yard. */
    var all = [-35, -22, -9, 4, 32, 45, 58, 71, 84];
    [[219, UP, [-35, -22, -9, 4, 32, 45, 89]], [241, DOWN, all],
      [252.5, UP, all], [274.5, DOWN, all]].forEach(function (row, n) {
      row[2].forEach(function (x, i) { add(x, row[0], row[1], (i + n) % 2 ? 9 : 0, 6); });
    });

    /* flats along the x = 100 road, north of the old ones */
    [134, 150].forEach(function (z, i) {
      add(77, z, EAST, i % 2 ? 9 : 0, 9);
    });

    homes.forEach(function (p) {
      list.push(p);
      RC.outerSuburb.homes.push(p);
    });
  }

  build();
  return { lanes: lanes, homes: homes };
})();
