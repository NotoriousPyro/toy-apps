/* Real Car — the town's first drawing, a few things at a time.
 *
 * The first drawing of a thing sends its shapes and pictures to the graphics
 * card and sets its shader to work: for the whole town in one frame that is
 * seconds, in which the menu answers nothing. While the menu's photo covers
 * the canvas, each call draws the next few things alone, and more of them at
 * a time for as long as a call stays short.
 *
 * RC.firstDraw.create() -> step(renderer, scene, sun, cam), true once all
 * that the scene showed, and what joined it meanwhile, has been drawn;
 * step.drawn() and step.left() count. Things shown later are drawn by later
 * calls; none is drawn twice.
 *
 * RC.firstDraw.standIns(samples, lamps) -> the same kind of step for stand-ins
 * that are not in the scene, drawn once as lit by each number of emergency
 * lamps (lamps: js/emergency-lighting.js), a few a call. */
window.RC = window.RC || {};
RC.firstDraw = (function () {
  'use strict';

  var LAYER = 5, SHORT_MS = 20, LOOKS = 2;
  /* two slow calls that differ by less than this share took the same time */
  var SAME = 0.25;
  /* the most in one render: of the town, whose shaders are built by then; of
     the stand-ins, which may each still have one to build */
  var MOST_TOWN = 256, MOST_STAND_INS = 32;

  /* A geometry is sent whole however little of it is drawn, so one triangle
     of each does: no time goes on the millions of corners nobody sees.
     Returns what puts the whole ones back. */
  function oneTriangle(part) {
    var ranges = new Map();
    part.forEach(function (o) {
      var g = o.geometry;
      if (!g || ranges.has(g)) return;
      ranges.set(g, { start: g.drawRange.start, count: g.drawRange.count });
      g.setDrawRange(0, 3);
    });
    return function () {
      ranges.forEach(function (was, g) { g.setDrawRange(was.start, was.count); });
    };
  }

  /* Draws these alone, lit by what has the layer; how long it took. */
  function alone(renderer, scene, sun, cam, part) {
    var culled = part.map(function (o) {
      var was = o.frustumCulled;
      o.frustumCulled = false;
      o.layers.enable(LAYER);
      return was;
    });
    var whole = oneTriangle(part);
    var mask = cam.layers.mask, began = performance.now();
    cam.layers.set(LAYER);
    sun.shadow.needsUpdate = true;
    /* nobody sees it: one pixel, so that no time goes on filling the picture */
    renderer.setScissor(0, 0, 1, 1);
    renderer.setScissorTest(true);
    renderer.render(scene, cam);
    renderer.setScissorTest(false);
    cam.layers.mask = mask;
    whole();
    part.forEach(function (o, i) {
      o.frustumCulled = culled[i];
      o.layers.disable(LAYER);
    });
    return performance.now() - began;
  }

  /* how many to draw next: more for as long as a call stays short. A slow
     machine spends longer than that just going through a large scene: there a
     call is short while it costs little more than the cheapest one has. Such a
     cost can rise later on. A slow call that took as long as the last slow
     one, which drew another number, is not slow for what it draws. */
  function pace(most) {
    var least = Infinity, slow = Infinity, size = 1;
    return function (took) {
      if (took === undefined) return size;
      least = Math.min(least, took);
      var long = took >= Math.max(SHORT_MS, least * 1.5);
      var theirs = long && !(Math.abs(took - slow) < slow * SAME);
      if (long) slow = took;
      size = theirs ? Math.max(1, size >> 1) : Math.min(most, size * 2);
      return size;
    };
  }

  function create() {
    var waiting = [], drawn = new WeakSet(), batch = pace(MOST_TOWN), count = 0, looks = 0;

    function step(renderer, scene, sun, cam) {
      if (!waiting.length) {
        /* a town that keeps changing must not keep the caller here for ever */
        if (looks === LOOKS) { looks = 0; return true; }
        looks++;
        scene.traverseVisible(function (o) {
          if (o.isLight) o.layers.enable(LAYER);
          else if (o.material && !drawn.has(o)) waiting.push(o);
        });
        if (!waiting.length) { looks = 0; return true; }
      }
      var part = waiting.splice(0, batch());
      count += part.length;
      part.forEach(function (o) { drawn.add(o); });
      batch(alone(renderer, scene, sun, cam, part));
      return false;
    }
    step.drawn = function () { return count; };
    step.left = function () { return waiting.length; };
    return step;
  }

  function standIns(samples, lamps) {
    var lit = 0, at = 0, batch = pace(MOST_STAND_INS);

    function step(renderer, scene, sun, cam) {
      if (step.drawn() === step.total()) return true;
      if (!lit && !at) {
        scene.traverse(function (o) { if (o.isLight) o.layers.enable(LAYER); });
      }
      var part = samples.slice(at, at + batch());
      lamps.withCount(lit, function () {
        part.forEach(function (o) { scene.add(o); });
        batch(alone(renderer, scene, sun, cam, part));
        part.forEach(function (o) { scene.remove(o); });
      });
      /* the map now holds the stand-ins alone */
      sun.shadow.needsUpdate = true;
      at += part.length;
      if (at === samples.length) { lit++; at = 0; batch = pace(MOST_STAND_INS); }
      return step.drawn() === step.total();
    }
    step.drawn = function () { return lit * samples.length + at; };
    step.total = function () { return samples.length * (lamps.count + 1); };
    return step;
  }

  return { create: create, standIns: standIns };
})();
