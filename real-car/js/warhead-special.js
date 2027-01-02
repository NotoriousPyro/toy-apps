/* Real Car — whom of what flies the warhead's flash takes (warhead-impact.js),
 * each measured at the point of it nearest the burst.
 *
 * It loads before blast-effects.js: a pilot has to be out of his seat before
 * the flash takes the people, or his death would crash the craft with a burst
 * of its own. */
window.RC = window.RC || {};
(function () {
  'use strict';

  var MIDDLE = 1.5;            /* m up from a craft's origin */

  function reach(mesh, points, from) {
    mesh.updateMatrixWorld(true);
    return [new THREE.Vector3(0, MIDDLE, 0)].concat(points || [])
      .map(function (p) { return mesh.localToWorld(p.clone()); })
      .sort(function (a, b) { return a.distanceToSquared(from) - b.distanceToSquared(from); })[0];
  }

  function aircraft(event) {
    var from = new THREE.Vector3(event.at.x, event.at.y, event.at.z);
    var list = (RC.flight && RC.flight.flashable() || []).map(function (c) {
      return { at: reach(c.mesh, c.points, from), die: function () { RC.flight.flash(c); } };
    });
    var police = RC.airPursuit && RC.airPursuit.craft;
    if (police) {
      list.push({ at: reach(police, [], from), die: function () { RC.airPursuit.flash(); } });
    }
    return list;
  }

  RC.warheadImpact.add(aircraft);
})();
