/* Real Car — js/models/residential-spans.js: the upper floors of a house as
 * the joisted strips they are laid in, and which of them still have a wall to
 * rest on. Each half of a floor bears on the side wall it reaches.
 *
 * RC.models.residentialSpans.register(plan) -> [section]
 *   plan  { outline: [[x, z]] (a rectangle about the origin), floor, levels:
 *         of every storey above floor, well: [x0, x1, z0, z1] of the stairs }
 *   section { id, level, wall: x of the wall it bears on, y: its walking
 *         surface, box: [x0, x1, z0, z1], parts: [{ id, kind, box }] of boards
 *         and joists, gone }
 * .bears(structure, wall, z0, z1, y)  whether the wall at x = wall, as
 *   models/residential-parts.js has it, still carries that stretch at height y
 * .at(sections, level, x, z) -> the section there, or null */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.residentialSpans = (function () {
  'use strict';

  var STRIP = 1.2;                  /* m of floor that gives way together */
  var BOARDS = 0.04;                /* m thick */
  var JOIST = 0.06, DEEP = 0.18;    /* m */
  var NEAR = 0.4;                   /* m, a wall's members stand this near its line */

  /* the strip less the stair well, as one or two rectangles */
  function beside(box, well) {
    if (!well || box[0] >= well[1] || box[1] <= well[0] || box[2] >= well[3] || box[3] <= well[2]) return [box];
    return [[box[0], Math.min(box[1], well[0]), box[2], box[3]], [Math.max(box[0], well[1]), box[1], box[2], box[3]],
      [Math.max(box[0], well[0]), Math.min(box[1], well[1]), box[2], well[2]],
      [Math.max(box[0], well[0]), Math.min(box[1], well[1]), well[3], box[3]]]
      .filter(function (b) { return b[1] - b[0] > 0.05 && b[3] - b[2] > 0.05; });
  }

  function register(plan) {
    var X = plan.outline[1][0], Z = plan.outline[0][1], sections = [];
    var strips = Math.round(2 * Z / STRIP), deep = 2 * Z / strips;
    for (var level = 1; level < plan.levels.length; level++) {
      var y = plan.floor + plan.levels[level];
      [-1, 1].forEach(function (side) {
        for (var n = 0; n < strips; n++) {
          var z0 = -Z + n * deep;
          beside([Math.min(0, side * X), Math.max(0, side * X), z0, z0 + deep], plan.well).forEach(function (box, i) {
            var id = 'l' + level + (side < 0 ? '/w' : '/e') + n + '.' + i;
            var mid = (box[2] + box[3]) / 2;
            sections.push({ id: id, level: level, wall: side * X, y: y, box: box, gone: false, parts: [
              { id: id + '/boards', kind: 'board', box: [box[0], box[1], y - BOARDS, y, box[2], box[3]] }
            ].concat([box[2] + JOIST, mid, box[3] - JOIST].map(function (z, j) {
              return { id: id + '/joist' + j, kind: 'joist',
                box: [box[0], box[1], y - BOARDS - DEEP, y - BOARDS, z - JOIST / 2, z + JOIST / 2] };
            })) });
          });
        }
      });
    }
    return sections;
  }

  /* A storey of wall holds while half its studs are whole from foot to head,
     or half of every course of its brickwork is still there. */
  function bears(structure, wall, z0, z1, y) {
    var groups = {};
    structure.members.forEach(function (m) {
      var b = m.box;
      if ((m.kind !== 'stud' && m.kind !== 'course') || Math.abs((b[0] + b[1]) / 2 - wall) > NEAR ||
          b[4] >= z1 || b[5] <= z0 || b[3] > y + 0.1) return;
      var storey = m.id.split('/')[1];
      var key = storey + (m.kind === 'stud' ? '' : '/' + b[2].toFixed(2));
      var group = groups[key] || (groups[key] = { columns: {} });
      var column = b[4].toFixed(2);
      group.columns[column] = group.columns[column] || m.gone;
    });
    return Object.keys(groups).every(function (key) {
      var lost = Object.values(groups[key].columns);
      return lost.filter(Boolean).length * 2 < lost.length;
    });
  }

  function at(sections, level, x, z) {
    return sections.find(function (s) {
      return s.level === level && x >= s.box[0] && x <= s.box[1] && z >= s.box[2] && z <= s.box[3];
    }) || null;
  }

  return { register: register, bears: bears, at: at };
})();
