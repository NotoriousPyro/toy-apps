/* Real Car — js/models/landmark-damage.js: the glass of the big landmarks —
 * the hospital, the airport terminal and the control tower — modelled as its
 * own parts, in each building's frame (painted windows are read off the
 * walls). The canopies of the civic buildings are js/models/canopy-parts.js's,
 * driven by the frame js/models/civic-structure.js registers.
 *
 * RC.models.landmarkDamage.windows(name)  the panes of a building, by name */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.landmarkDamage = (function () {
  'use strict';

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
      /* the west windows, on the shell's front (airport-rooms.js) */
      [-5, 5].forEach(function (x) { list.push(pane(x, 2, 10.21, 0, 1, 2.4, 1.6)); });
    } else if (name === 'control-tower') {
      for (i = 0; i < 8; i++) {
        var a = (i + 0.5) / 8 * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
        list.push(pane(x * 3.1, 10.25, z * 3.1, x, z, 2.3, 1.9));
      }
    }
    return list;
  }

  return { windows: windows };
})();
