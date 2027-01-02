/* Real Car — js/shop-access.js: premises he can walk into. A building module
 * says where the door, walls and room are; js/homes.js then gives it the
 * same door, walking, camera and rooms-when-near as a house.
 *
 * RC.shopAccess = { register(id, shell, premises) }
 *
 * id        from where the building stands, the same after a reload and on
 *           every LAN machine
 * shell     the building, set down and turned. Its levels of detail each hold
 *           the door leaf, a child named 'front-door' (kit.door makes one)
 * premises  in the shell's own coordinates:
 *   trade   what the sign says
 *   plan    { commercial: true, floorY, outline: four corners [x, z] from the
 *           front left round, front: { x, z } the doorway in the front wall,
 *           which faces +z, windows: [[x, z, width, height, bottom]],
 *           doors: [], stairs: null }
 *   jambs   [{ x0, z0, x1, z1 }] solid from both sides beside the doorway
 *   room    { x0, x1, z0, z1, height, corner } inside the walls
 * The room is furnished by models/shop-interiors.js. A landmark brings its own
 * instead: build(k) for floor k, and stand() for what the windows show. */
window.RC = window.RC || {};
RC.shopAccess = (function () {
  'use strict';

  function register(id, shell, premises) {
    if (!premises || !RC.homes) return false;
    var data = shell.userData;
    data.premises = premises;
    data.plan = premises.plan;
    data.floorY = premises.plan.floorY;
    data.jambs = premises.jambs;
    data.frontDoor = premises.control ? premises.control(shell) :
      RC.models.buildings.kit.doorControl(shell, premises.plan);
    /* what shows through the windows until he is near enough for the room */
    var stand = premises.stand ? premises.stand() : RC.shopInteriors.stand(premises);
    shell.levels[0].object.add(stand);   /* near only: far glass is dark */
    data.rooms = function (show, upperShow) {
      stand.visible = show;
      /* a landmark's stand-in has a floor of its own for each storey */
      if (premises.stand) {
        stand.visible = true;
        stand.children.forEach(function (floor, k) { floor.visible = k ? upperShow !== false : show; });
      }
      shell.levels.forEach(function (l) {
        /* every shop is asked every frame: look no deeper than where it hangs */
        l.object.children.forEach(function (o) {
          if (o.name === 'upper-blind') o.visible = upperShow !== false;
        });
      });
    };
    RC.homes.add(id, 'shop', shell);
    return true;
  }

  return { register: register };
})();
