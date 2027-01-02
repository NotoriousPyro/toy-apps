/* Real Car — js/building-access.js: the one way in for a landmark. A building
 * module says how a building of its kind is entered; whoever sets one down,
 * placements or a building that stands by itself, registers it here. It then
 * has the door, walking, stairs and rooms of any home or shop in town.
 *
 * RC.buildingAccess = { provide(model, access), register(model, shell, access) }
 *
 * access    { home: plan } somebody's home, plan.kind one of models/interiors.js
 *           { premises }   a business, as js/shop-access.js takes it
 *           or a function of the shell that returns one of the two
 * register  takes what was provided for the model, or an access of this one
 *           building. The shell must be set down and turned, its door in the
 *           wall that faces its own +z. Returns false when it stays shut. */
window.RC = window.RC || {};
RC.buildingAccess = (function () {
  'use strict';

  var provided = {};

  function provide(model, access) { provided[model] = access; }

  function register(model, shell, access) {
    access = access || provided[model];
    if (typeof access === 'function') access = access(shell);
    if (!access || !RC.homes) return false;
    /* from where it stands: the same after a reload and on every LAN machine */
    var id = model + ' ' + shell.position.x + ',' + shell.position.z;
    if (access.premises) return RC.shopAccess.register(id, shell, access.premises);
    var plan = access.home, data = shell.userData;
    data.plan = plan;
    data.floorY = plan.floorY;
    if (!data.frontDoor) data.frontDoor = RC.models.buildings.kit.doorControl(shell, plan);
    if (!data.door) data.door = shell.getObjectByName('front-door');
    RC.homes.add(id, plan.kind, shell);
    return true;
  }

  return { provide: provide, register: register };
})();
