/* Real Car — js/models/residential-stairs.js: the flights of a house as parts
 * that can come down. Each hangs on the side wall it runs against and needs the
 * floor it starts from and the floor it arrives at.
 *
 * RC.models.residentialStairs.register(plan) -> [flight]
 *   plan  { outline, floor, stairs: as models/house-stairs.js lays them out }
 *   flight { id, level: it climbs from, wall, y: its head, box: [x0, x1, z0,
 *         z1], ends: [[level, z]] on the floors, parts: its steps, gone }
 * .fallen(flights, sections, bears) -> the flights and sections that have
 *   nothing left under them, marked gone. bears(wall, z0, z1, y) says what a
 *   wall still carries (models/residential-spans.js). */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.residentialStairs = (function () {
  'use strict';

  var TREAD = 0.06;                 /* m thick */
  var BESIDE = 0.3;                 /* m past the end of a flight, on its floor */

  function register(plan) {
    var X = plan.outline[1][0], stairs = plan.stairs;
    return stairs.flights.map(function (f, k) {
      var rise = (f.to - f.from) / f.steps, run = (f.zBottom - f.zTop) / f.steps, parts = [];
      for (var i = 0; i < f.steps; i++) {
        var top = plan.floor + f.from + (i + 1) * rise, z = f.zBottom - i * run;
        parts.push({ id: 'flight' + k + '/step' + i, kind: 'tread', box: [f.x0, f.x1, top - TREAD, top, z - run, z] });
      }
      return { id: 'flight' + k, level: k, wall: stairs.side * X, y: plan.floor + f.to,
        box: [f.x0, f.x1, f.zTop, f.zBottom], ends: [[k, f.zBottom + BESIDE], [k + 1, f.zTop - BESIDE]],
        parts: parts, gone: false };
    });
  }

  function fallen(flights, sections, bears) {
    var lost = sections.filter(function (s) { return !s.gone && !bears(s.wall, s.box[2], s.box[3], s.y); });
    lost.forEach(function (s) { s.gone = true; });
    flights.forEach(function (f) {
      if (f.gone) return;
      var x = (f.box[0] + f.box[1]) / 2;
      var stranded = f.ends.some(function (end) {
        return end[0] && sections.some(function (s) {
          return s.gone && s.level === end[0] && x >= s.box[0] && x <= s.box[1] && end[1] >= s.box[2] && end[1] <= s.box[3];
        });
      });
      if (!stranded && bears(f.wall, f.box[2], f.box[3], f.y)) return;
      f.gone = true;
      lost.push(f);
    });
    return lost;
  }

  return { register: register, fallen: fallen };
})();
