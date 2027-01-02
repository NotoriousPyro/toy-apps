/* Real Car — the chassis work a friend can see on a car on a LAN: the cage,
 * the lightening stage and the camber of each axle, in one number that
 * js/lan/tuning.js sends with the car. The weight they add or save travels
 * there too. Only looks travel: what is owned stays in its owner's save.
 *
 * RC.lanChassis = {
 *   code(carId)        the number for a car of his; 0 is stock
 *   dress(mesh, code)  put a friend's copy into that state
 * }
 */
window.RC = window.RC || {};
RC.lanChassis = (function () {
  'use strict';

  /* places in the number: cage level 0..4, lightening stage 0..3, then the
     camber front and rear, 0..8 half degrees leaning in */
  var CAGES = 5, STAGES = 4, CAMBERS = 9;

  function level(parts, slot) {
    var part = parts[slot] && RC.tuningParts.part(parts[slot]);
    return part ? part.level : 0;
  }

  function code(carId) {
    if (!carId || !RC.tuningParts || !RC.tuningChassis) return 0;
    var parts = RC.tuningParts.fitted(carId);
    var camber = RC.tuningChassis.forCar(carId).setup.camber.map(function (d) {
      return Math.round(-2 * d);
    });
    return level(parts, 'cage') + CAGES * (level(parts, 'lightening') +
      STAGES * (camber[0] + CAMBERS * camber[1]));
  }

  function dress(mesh, n) {
    n = n || 0;
    if ((mesh.userData.chassisCode || 0) === n) return;
    mesh.userData.chassisCode = n;
    var rest = Math.floor(n / CAGES), camber = Math.floor(rest / STAGES);
    /* the cage first: it fits the cabin whose linings lightening strips */
    RC.models.chassisBracing.apply(mesh, n % CAGES);
    /* in the group that sits at the car's ride height, once there is one */
    var body = mesh.children.find(function (c) { return c.name === 'stance'; });
    RC.models.lightweightBody.fit(mesh, rest % STAGES, body);
    RC.alignment.lean(mesh, [camber % CAMBERS / -2, Math.floor(camber / CAMBERS) / -2]);
  }

  return { code: code, dress: dress };
})();
