/* Real Car — js/corner-view.js: a second view of the town, such as a mirror.
 *
 * It is drawn into a corner of the canvas and copied from there, just before
 * the frame itself is drawn over it. A render target would need a second
 * build of every shader in view.
 *
 * RC.cornerView.draw(renderer, scene, cam, width, height, copy): width and
 * height in pixels; copy(renderer) takes the picture from the canvas's lower
 * left corner. The shadow map and the scene's matrices are used as they are. */
window.RC = window.RC || {};
RC.cornerView = (function () {
  'use strict';

  function draw(renderer, scene, cam, width, height, copy) {
    var px = renderer.getPixelRatio(), shadows = renderer.shadowMap;
    var view = renderer.getViewport(new THREE.Vector4());
    var cut = renderer.getScissor(new THREE.Vector4()), cutOn = renderer.getScissorTest();
    var auto = shadows.autoUpdate, due = shadows.needsUpdate;
    var matrices = scene.matrixWorldAutoUpdate;
    shadows.autoUpdate = shadows.needsUpdate = false;
    scene.matrixWorldAutoUpdate = false;
    renderer.setViewport(0, 0, width / px, height / px);
    renderer.setScissor(0, 0, width / px, height / px);
    renderer.setScissorTest(true);
    renderer.render(scene, cam);
    copy(renderer);
    renderer.setScissorTest(cutOn);
    renderer.setScissor(cut);
    renderer.setViewport(view);
    scene.matrixWorldAutoUpdate = matrices;
    shadows.autoUpdate = auto;
    shadows.needsUpdate = due;
  }

  return { draw: draw };
})();
