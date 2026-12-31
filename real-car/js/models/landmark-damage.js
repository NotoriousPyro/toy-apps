/* Real Car — js/models/landmark-damage.js: how the hospital and the airport
 * take a blow. They are too big, or too round, to come down like a house,
 * and a house's furnished rooms do not belong in them: they keep standing.
 *
 * RC.models.landmarkDamage.holds(name)    'facade': glass breaks and the
 *     wall sheds where struck; 'glass': only glass breaks; null otherwise
 * RC.models.landmarkDamage.windows(name)  glazing modelled as its own parts,
 *     in the building's frame (painted windows are read off the walls) */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.landmarkDamage = (function () {
  'use strict';

  var HOLDS = { hospital: 'facade', airportHangar: 'facade', 'airport-terminal': 'facade',
    'control-tower': 'glass' };

  function pane(x, y, z, nx, nz, w, h) {
    return { x: x, y: y, z: z, nx: nx, nz: nz, w: w, h: h, clear: false };
  }

  function windows(name) {
    var list = [], i;
    if (name === 'hospital') {
      /* the ground floor either side of the emergency entrance */
      [-1, 1].forEach(function (s) {
        for (var bay = 0; bay < 5; bay++) list.push(pane(s * (11 + bay * 4), 2.03, 25.09, 0, 1, 2.65, 2.06));
        for (var n = 0; n < 3; n++) list.push(pane(s * (4.74 + n * 1.6), 1.85, 24.9, 0, 1, 1.5, 2.2));
      });
    } else if (name === 'airport-terminal') {
      [-5, 5].forEach(function (z) { list.push(pane(-10.21, 2, z, -1, 0, 2.4, 1.6)); });
    } else if (name === 'control-tower') {
      for (i = 0; i < 8; i++) {
        var a = (i + 0.5) / 8 * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
        list.push(pane(x * 3.1, 10.25, z * 3.1, x, z, 2.3, 1.9));
      }
    }
    return list;
  }

  return { holds: function (name) { return HOLDS[name] || null; }, windows: windows };
})();
