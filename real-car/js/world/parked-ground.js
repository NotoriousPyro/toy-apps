/* Real Car — js/world/parked-ground.js: a vehicle nobody drives stands on
 * the road as it lies there, leaning with the hill, the camber and a kerb.
 *
 * RC.parkedGround = { pose(mesh, heightFn) }
 *
 * pose sets the mesh, at its own x, z and heading, on the plane through
 * the ground under its four wheels (RC.trafficGround.apply, so a damaged
 * wheel keeps its own rest). The height is absolute: posing twice changes
 * nothing. heightFn(x, z) names another ground than the walkers' one (a
 * friend's car on the move rides what its driver's wheels do). The contact shadow is left in the floor of the car, which lies
 * along the road. Not for a mesh that is being driven or thrown about.
 *
 * Classic script, self-registers on window.RC.
 */
window.RC = window.RC || {};
RC.parkedGround = (function () {
  'use strict';

  function ground(x, z) {
    var walk = RC.pedestrians;
    if (walk && walk.surfaceY) return walk.surfaceY(x, z);
    return RC.trafficGround.heightAt(x, z);
  }

  function pose(mesh, heightFn) {
    var at = heightFn || ground;
    if (!mesh || !RC.trafficGround) return;
    var wheels = mesh.userData && mesh.userData.wheels;
    if (wheels && wheels.length < 4) {
      /* a bike has no left and right wheel to lean by: it stays upright */
      mesh.position.y = at(mesh.position.x, mesh.position.z);
      mesh.rotation.set(0, mesh.rotation.y, 0);
      return;
    }
    /* the sample is kept for an unmoved car; the ground may have changed */
    RC.trafficGround.contacts(mesh)._pose = null;
    RC.trafficGround.apply({ mesh: mesh, x: mesh.position.x, z: mesh.position.z, shadow: null },
      at);
  }

  return { pose: pose };
})();
