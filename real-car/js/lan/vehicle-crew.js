/* Real Car — js/lan/vehicle-crew.js: friends see the people of a town vehicle
 * as the host does. Each car of the town says who still sits in it and in
 * what clothes, for those who join or come near later, and the host tells
 * when a driver is pulled out, so that it happens before their eyes too.
 *
 * RC.lanVehicleCrew = {
 *   init()
 *   bits(mesh)            the host's car, as flags of its row (population.js)
 *   dress(vehicle, bits)  the same flags on a friend's copy of it
 *   pulled(vehicle, side) this player has hold of its driver
 * } */
window.RC = window.RC || {};
RC.lanVehicleCrew = (function () {
  'use strict';

  /* above the flags population.js gives a car row */
  var LOOK = 128, GONE = [256, 512];   /* the driver's clothes; seats left */

  function bits(mesh) {
    var crew = mesh.crew || [];
    return crew.reduce(function (sum, place, i) {
      return sum | (place.userData.gone ? GONE[i] : 0) | (!i && place.userData.variant ? LOOK : 0);
    }, 0);
  }

  function dress(vehicle, flags) {
    var crew = vehicle.mesh.crew;
    if (!crew) return;
    crew.forEach(function (place, i) {
      place.userData.variant = (flags & LOOK ? 1 : 0) ^ i;
      /* not while we watch them leave: the word of it may come first */
      if (flags & GONE[i] && !vehicle.pulled) RC.models.vehicleCrew.vacate(place);
    });
  }

  function pulled(vehicle, side) {
    if (!RC.lan) return;
    if (RC.lan.role === 'host') RC.lan.send('pull', [RC.lanPopulation.netId(vehicle), side]);
    else if (RC.lan.role === 'guest' && vehicle.net) RC.lanTrafficEntry.grabbed(vehicle, side);
  }

  function watch(d, from) {
    if (RC.lan.role !== 'guest' || from !== 1) return;
    var vehicle = RC.traffic.vehicles.find(function (v) { return v.net === d[0]; });
    if (!vehicle || vehicle.pulled) return;      /* not near, or seen already */
    vehicle.pulled = true;
    RC.vehicleCabins.board(vehicle.mesh);  /* they may not be drawn yet */
    RC.driverExtraction.watch(vehicle.mesh, d[1]);
  }

  function init() {
    RC.lan.define('pull', { valid: function (d) {
      return Array.isArray(d) && d.length === 2 && Number.isSafeInteger(d[0]) && d[0] > 0 &&
        (d[1] === 1 || d[1] === -1) ? d : null;
    } });
    RC.lan.on('pull', watch);
  }

  return { init: init, bits: bits, dress: dress, pulled: pulled };
})();
