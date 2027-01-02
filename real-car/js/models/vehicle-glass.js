/* Real Car — js/models/vehicle-glass.js: see-through glass for every car
 * body, always on — parked, traffic, player and LAN cars alike. The glass
 * is part of the body's one skin, so the skin's material turns
 * transparent and its shader thins the pane areas, letting the cabin
 * fittings (sedan-parts.js) and any occupant show through. A light tint
 * and the sky reflection already in the body shaders give the glass its
 * look; this module only adds the see-through.
 *
 * RC.models.vehicleGlass = { apply(material, kind), SEEN }
 *
 * apply(material, kind) wraps the material's own onBeforeCompile (so the
 * paint, lamp and sky-reflection shaders keep working) and appends an
 * alpha reduction on the glass. kind selects how the pane is found:
 *   'atlas'    road cars: two corners of the body's texture atlas
 *   'position' the packed player sedan: the shader already carries a
 *              `glass` factor from sedan.js's playerGlass
 * The material's customProgramCacheKey gains a prefix so the modified
 * program is not shared with unmodified copies of the same material.
 *
 * Classic script, self-registers on window.RC. No THREE at load time.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.vehicleGlass = (function () {
  'use strict';

  /* How much of the pane is left over the cabin: 0.45 lets 55% of the
     light through, enough to read seats and occupants without the glass
     disappearing. */
  var SEEN = 0.45;

  /* Road cars keep their windows in two corners of the body atlas. */
  function atlasPane() {
    return '((vMapUv.x >= 0.328125 && vMapUv.x < 0.375 && vMapUv.y > 0.9375) || ' +
      '(vMapUv.x < 0.5 && vMapUv.y <= 0.46875 && vMapUv.y > 0.34375) ? 1.0 : 0.0)';
  }

  function apply(material, kind) {
    if (!material || material.userData.vehicleGlass) return material;
    material.transparent = true;
    material.userData.vehicleGlass = true;
    var prior = material.onBeforeCompile;
    var pane = kind === 'atlas' ? atlasPane() : 'glass';
    material.onBeforeCompile = function (shader, renderer) {
      if (prior) prior.call(material, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <output_fragment>',
        '#include <output_fragment>\n' +
        'gl_FragColor.a *= mix(1.0, ' + SEEN.toFixed(2) + ', ' + pane + ');');
    };
    var key = material.customProgramCacheKey ? material.customProgramCacheKey() : '';
    material.customProgramCacheKey = function () { return 'vehicle-glass|' + kind + '|' + key; };
    material.needsUpdate = true;
    return material;
  }

  return { apply: apply, SEEN: SEEN };
})();
