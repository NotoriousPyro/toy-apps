/* Real Car — the town's first drawing, a few things at a time.
 *
 * The first drawing of a thing sends its shapes and pictures to the graphics
 * card and sets its shader to work: for the whole town in one frame that is
 * seconds, in which the menu answers nothing. While the menu's photo covers
 * the canvas, each call draws the next few things alone, and more of them at
 * a time for as long as a call stays short.
 *
 * RC.firstDraw.create() -> step(renderer, scene, sun, cam), true once all
 * that the scene shows has been drawn; step.drawn() and step.left() count. Things shown later are drawn by later
 * calls; none is drawn twice. */
window.RC = window.RC || {};
RC.firstDraw = (function () {
  'use strict';

  var LAYER = 5, SHORT_MS = 20, MOST = 32;

  function create() {
    var waiting = [], drawn = new WeakSet(), size = 1, count = 0;

    function step(renderer, scene, sun, cam) {
      if (!waiting.length) {
        scene.traverseVisible(function (o) {
          if (o.isLight) o.layers.enable(LAYER);
          else if (o.material && !drawn.has(o)) waiting.push(o);
        });
        if (!waiting.length) return true;
      }
      var part = waiting.splice(0, size);
      count += part.length;
      var culled = part.map(function (o) {
        var was = o.frustumCulled;
        drawn.add(o);
        o.frustumCulled = false;
        o.layers.enable(LAYER);
        return was;
      });
      var mask = cam.layers.mask, began = performance.now();
      cam.layers.set(LAYER);
      sun.shadow.needsUpdate = true;
      renderer.render(scene, cam);
      cam.layers.mask = mask;
      part.forEach(function (o, i) {
        o.frustumCulled = culled[i];
        o.layers.disable(LAYER);
      });
      size = performance.now() - began < SHORT_MS ? Math.min(MOST, size * 2) : Math.max(1, size >> 1);
      return false;
    }
    step.drawn = function () { return count; };
    step.left = function () { return waiting.length; };
    return step;
  }

  return { create: create };
})();
