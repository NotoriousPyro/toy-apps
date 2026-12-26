/* Block Golf — course loading.
 *
 * Classic script, window.BG namespace, no modules, no build step.
 * Load order: before js/holes.js; BG.holes is read at call time, not load
 * time, so the order is safe.
 *
 * BG.course turns a holeDef (BG.holes[i], or a builder-made def via
 * BG.course.custom) into a holeRuntime the game, physics and powerups parts
 * consume: {def, group, colliders, zones, tee, hole, par, name,
 * powerupSpots, update(t, dt), dispose()}.
 *
 * update(t, dt) drives every collider that carries its own update(t) (movers,
 * windmill blades — they move mesh and collider together per the blocks.js
 * header) and then the holeDef's own update(t, dt) if it has one, so a hole
 * never animates the same collider twice.
 */
window.BG = window.BG || {};
(function () {
  'use strict';

  function buildRuntime(def, scene) {
    if (!def || typeof def.build !== 'function') {
      throw new Error('BG.course: a holeDef needs a build(BG) function');
    }
    var built = def.build(window.BG) || {};
    var runtime = {
      def: def,
      group: built.group || null,
      colliders: built.colliders || [],
      zones: built.zones || [],
      tee: built.tee || { x: 0, z: 0 },
      hole: built.hole || { x: 0, z: 0, radius: 0.6 },
      par: typeof def.par === 'number' ? def.par : 3,
      name: def.name || 'Hole',
      powerupSpots: built.powerupSpots || [],
      update: function (t, dt) {
        var i, c;
        for (i = 0; i < runtime.colliders.length; i++) {
          c = runtime.colliders[i];
          if (c && typeof c.update === 'function') c.update(t);
        }
        if (typeof built.update === 'function') built.update(t, dt);
      },
      dispose: function () {
        var g = runtime.group;
        if (g) {
          if (g.parent && typeof g.parent.remove === 'function') g.parent.remove(g);
          else if (scene && typeof scene.remove === 'function') scene.remove(g);
          if (typeof g.traverse === 'function') {
            g.traverse(function (o) {
              if (o.geometry && typeof o.geometry.dispose === 'function') o.geometry.dispose();
              if (o.material) {
                (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
                  if (m && typeof m.dispose === 'function') m.dispose();
                });
              }
            });
          }
        }
        runtime.colliders = [];
        runtime.zones = [];
        runtime.group = null;
      }
    };
    if (scene && typeof scene.add === 'function' && runtime.group) scene.add(runtime.group);
    return runtime;
  }

  BG.course = {
    // Number of shipped holes.
    count: function () {
      return (BG.holes || []).length;
    },
    // Load shipped hole by index (0 .. count()-1) into a scene.
    load: function (index, scene) {
      var def = (BG.holes || [])[index];
      if (!def) throw new Error('BG.course.load: no hole at index ' + index);
      return buildRuntime(def, scene);
    },
    // Load a builder-made holeDef (same shape as the shipped ones).
    custom: function (holeDef, scene) {
      return buildRuntime(holeDef, scene);
    }
  };
})();
