/* Real Car — getting in or out seen through the driver's own eyes: the view
 * goes where the head of the figure goes (js/vehicle-entry.js moves it),
 * looks the way the body faces, at the handle while the hand is on it, and
 * never rolls. His own head is not drawn meanwhile.
 *
 * RC.entryCamera = { place(camera, figure, rig, handle, reach), release(rig) }
 * handle  the door handle (world) or null
 * reach   0..1, how far the eyes are on it */
window.RC = window.RC || {};
RC.entryCamera = (function () {
  'use strict';
  var V = THREE.Vector3;

  var EYE = new V(0, 1.6, -0.12);   /* m, on the figure standing upright */
  var DOWN = 0.25;                  /* rad below the level he looks */
  var seats = new WeakMap();        /* rig -> the eye in its spine's frame */

  function eye(figure, rig) {
    var local = seats.get(rig);
    if (!local) {
      var bent = rig.spine.quaternion.clone();
      rig.spine.quaternion.identity();
      figure.updateMatrixWorld(true);
      local = rig.spine.worldToLocal(figure.localToWorld(EYE.clone()));
      seats.set(rig, local);
      rig.spine.quaternion.copy(bent);
    }
    figure.updateMatrixWorld(true);
    return rig.spine.localToWorld(local.clone());
  }

  function place(camera, figure, rig, handle, reach) {
    var at = eye(figure, rig);
    var ahead = new V(0, 0, -1).applyQuaternion(figure.quaternion).setY(0).normalize();
    ahead.multiplyScalar(Math.cos(DOWN)).y = -Math.sin(DOWN);
    var look = at.clone().add(ahead);
    if (handle && reach) look.lerp(handle.clone().sub(at).normalize().add(at), reach);
    camera.position.copy(at);
    camera.up.set(0, 1, 0);
    camera.lookAt(look);
    if (RC.lanPassengerCamera) RC.lanPassengerCamera.head(rig, true);
  }

  function release(rig) {
    if (rig && RC.lanPassengerCamera) RC.lanPassengerCamera.head(rig, false);
  }

  return { place: place, release: release };
})();
