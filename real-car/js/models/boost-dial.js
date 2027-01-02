/* Real Car — js/models/boost-dial.js: the extra gauge of a fitted turbo, in a
 * pod of its own beside the instrument hood.
 *
 * RC.models.boostDial = {
 *   MAX                  bar at the end of the scale
 *   create(dial, shell)  dial: a cockpit.js gauge; shell: the pod's material
 *                        -> group with userData.show(bar), which hides it
 *                        all for a car with no turbo (bar not a number)
 * } */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.boostDial = (function () {
  'use strict';

  var MAX = 1.5;           /* the biggest turbo reads 1.3 */

  function create(dial, shell) {
    var radius = dial.userData.radius, depth = radius * 1.2;
    var pod = new THREE.Group();
    pod.name = 'cockpit-boost';
    /* the cup behind the face, narrowing away from the driver */
    var cup = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.12, radius * 0.8, depth, 28), shell);
    cup.name = 'boost-cup';
    cup.rotation.x = Math.PI / 2;
    cup.position.z = -depth / 2 - 0.001;
    /* and its short foot on the dash */
    var foot = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.3, radius * 0.45, radius, 12), shell);
    foot.name = 'boost-foot';
    foot.position.set(0, -radius * 1.2, -depth / 2);
    pod.add(cup, foot, dial);
    pod.visible = false;
    pod.userData.show = function (bar) {
      pod.visible = typeof bar === 'number';
      if (pod.visible) dial.userData.needle.rotation.z = 2.3 - Math.min(1, Math.max(0, bar / MAX)) * 4.6;
    };
    return pod;
  }

  return { MAX: MAX, create: create };
})();
