/* Real Car — js/models/warhead-collapse.js: a building the warhead leaves no
 * support starts down at once. The cut pieces of its real fall can take a
 * slow machine many seconds to make, so until they are up the standing shell
 * itself sinks, on the game's clock. Only what is drawn moves; the walls
 * stay where building-damage.js has them.
 *
 * RC.models.warheadCollapse = {
 *   sink(f, dt)   another dt seconds down
 *   stand(f)      back to its true shape, to be worked on
 *   end(f)        stand, and forget it; true if that is too late for a fall
 *   lay(g, x, z, floor)  a cut piece that comes too late to fall, flat on
 *                 the heap at x, z
 * } */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.warheadCollapse = (function () {
  'use strict';

  var FALL = 4;          /* s from standing to heaped */
  /* s: pieces ready sooner still fall, from the top, as the shell only
     buckles so far; later ones would stand the heap up again */
  var LATE = 3;
  var LOW = 0.3;         /* the share of its height a heaped shell keeps */

  function shape(body, y) {
    body.scale.y = y;
    body.updateMatrix();
    body.updateMatrixWorld(true);
  }

  /* no window stays a whole sheet in a wall that is on its way down */
  function hideGlass(body) {
    var hidden = [];
    body.traverse(function (o) {
      if (o.name !== 'window-glass' || !o.visible) return;
      o.visible = false;
      hidden.push(o);
    });
    return hidden;
  }

  function sink(f, dt) {
    var s = f.sinking || (f.sinking = { t: 0, y: f.body.scale.y });
    s.t = Math.min(FALL, s.t + dt);
    if (!s.panes) s.panes = hideGlass(f.body);
    var k = s.t / FALL;
    shape(f.body, s.y * (1 - (1 - LOW) * k * k));     /* as things fall */
  }

  function stand(f) {
    if (f.sinking) shape(f.body, f.sinking.y);
  }

  function end(f) {
    var late = !!f.sinking && f.sinking.t > LATE;
    stand(f);
    if (f.sinking) f.sinking.panes.forEach(function (o) { o.visible = true; });
    f.sinking = null;
    return late;
  }

  /* its thinnest side turned to the sky, as a wall or a slab comes to lie */
  function lay(g, x, z, floor) {
    var box = new THREE.Box3(), part = new THREE.Box3();
    g.children.forEach(function (m) {
      m.geometry.computeBoundingBox();
      box.union(part.copy(m.geometry.boundingBox).applyMatrix4(m.matrix));
    });
    var size = box.getSize(new THREE.Vector3()), middle = box.getCenter(new THREE.Vector3());
    var thin = size.x <= size.y && size.x <= size.z ? 'x' : size.y <= size.z ? 'y' : 'z';
    var face = new THREE.Vector3();
    face[thin] = 1;
    face.applyQuaternion(g.quaternion);
    if (face.y < 0) face.negate();
    g.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(face, new THREE.Vector3(0, 1, 0)));
    middle.applyQuaternion(g.quaternion);
    g.position.set(x - middle.x, floor + size[thin] / 2 - middle.y, z - middle.z);
    g.updateMatrixWorld(true);
  }

  return { sink: sink, stand: stand, end: end, lay: lay };
})();
