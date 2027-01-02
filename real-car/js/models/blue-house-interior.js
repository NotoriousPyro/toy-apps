/* Real Car — js/models/blue-house-interior.js: the Blue house, a landmark he
 * can walk into. It is one of the town's furnished two-storey houses, 14 x 12,
 * in its own blue with white trim.
 *
 * RC.models.blueHouse() -> the building, its door in the wall facing +z */
window.RC = window.RC || {};
RC.models = RC.models || {};
(function () {
  'use strict';

  /* a house of this number has shuttered windows and a dining room */
  var NUMBER = 2, HIGH = 6;
  /* a wide front gable and dark shutters; its porch hood and chimney are its
     own: models/blue-house-exterior.js */
  var LOOK = { x: 14, z: 12,
    style: ['#3f73c4', '#5c5f69', '#f0ede4', '#e8e4da', 'lap', 'shutters', 'side', 0.5, 'gable', 'own'],
    shutter: '#262a33', gable: { half: 2.7, peak: 2.3 },
    exterior: function (g, house) { RC.models.blueHouseExterior(g, house); } };

  RC.models.blueHouse = function () { return RC.models.buildings.house(NUMBER, HIGH, LOOK); };

  if (RC.buildingAccess) {
    RC.buildingAccess.provide('buildings.blueHouse', function (shell) {
      return shell.userData.plan ? { home: shell.userData.plan } : null;
    });
  }
})();
