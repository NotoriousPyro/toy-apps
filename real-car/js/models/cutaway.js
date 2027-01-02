/* Real Car — a temporary window in a car's skin, to see what is behind it.
 *
 * RC.models.cutaway.open(root, takes, planes, copies) -> restore()
 *   root     every mesh under it that takes(mesh) is cut
 *   planes   world planes round the window, their normals pointing out of it
 *   copies   the caller's array of material copies: kept between uses, so
 *            the cut shader programs stay alive
 * The renderer's localClippingEnabled must be on for the window to show. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.cutaway = (function () {
  'use strict';

  function open(root, takes, planes, copies) {
    var replaced = [];
    root.traverse(function (o) {
      if (!o.isMesh || Array.isArray(o.material) || !takes(o)) return;
      var original = o.material;
      /* refreshed from the current car every time */
      var index = replaced.length;
      replaced.push({ mesh: o, original: original });
      var copy = copies[index];
      if (!copy || copy.type !== original.type) {
        if (copy) copy.dispose();
        copy = copies[index] = original.clone();
      } else {
        copy.copy(original);
        copy.needsUpdate = true;
      }
      /* Keep the sedan's tail-lamp mask off the surrounding paint. */
      copy.onBeforeCompile = original.onBeforeCompile;
      copy.clippingPlanes = planes;
      copy.clipIntersection = true;
      o.material = copy;
    });
    return function () {
      replaced.forEach(function (item) { item.mesh.material = item.original; });
    };
  }

  return { open: open };
})();
