/* Real Car — js/world/asphalt-wear.js: what years do to a road. Most of a
 * street is sound, fine-grained asphalt; the finish and age vary by road
 * section over tens of metres, without hard seams at nodes. Visible damage
 * is left to js/world/road-details.js, whose repairs sit at real covers and
 * drains; here only the faintest wear shows, on the oldest stretches, and
 * it fades with distance before it can shimmer.
 *
 * RC.asphaltWear.apply(material)  adds the wear to a road's standard material
 * RC.asphaltWear.texture()        the shared picture: b the height of the
 *                                 embedded stones (r and g unused)
 * Same seed, same picture. Loads before the world is built. */
window.RC = window.RC || {};
RC.asphaltWear = (function () {
  'use strict';

  var made = null;

  function source(seed) {
    var state = seed >>> 0;
    return function () {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function texture() {
    if (made) return made;
    var size = RC.core && RC.core.weak ? 512 : 1024, k = size / 1024;
    var random = source(1307);
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    var g = canvas.getContext('2d'), image = g.createImageData(size, size), data = image.data;
    for (var i = 0; i < data.length; i += 4) {
      data[i + 3] = 255;
    }
    g.putImageData(image, 0, 0);
    /* the stones in the surface, small domes of one or two centimetres */
    g.globalCompositeOperation = 'lighter';
    for (var n = 0; n < size * size / 55; n++) {
      g.fillStyle = 'rgb(0,0,' + Math.floor(60 + random() * 190) + ')';
      g.beginPath();
      g.arc(random() * size, random() * size, (1 + random() * 2) * k, 0, 6.283);
      g.fill();
    }
    made = new THREE.CanvasTexture(canvas);
    made.name = 'asphalt-wear';
    made.wrapS = made.wrapT = THREE.RepeatWrapping;
    var caps = RC.core && RC.core.renderer && RC.core.renderer.capabilities;
    if (caps && caps.getMaxAnisotropy) made.anisotropy = caps.getMaxAnisotropy();
    return made;
  }

  var VERTEX = 'varying vec2 vWearAt;\n';

  /* Metres on the ground throughout. The age of a stretch changes over some
     60 m, so neighbouring blocks differ without a seam at the node. */
  var HEAD = [
    'varying vec2 vWearAt;',
    'uniform sampler2D wearMap;',
    'float wearHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }',
    'float wearNoise(vec2 p) {',
    '  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(wearHash(i), wearHash(i + vec2(1.0, 0.0)), f.x),',
    '    mix(wearHash(i + vec2(0.0, 1.0)), wearHash(i + vec2(1.0, 1.0)), f.x), f.y);',
    '}',
    ''
  ].join('\n');

  var COLOUR = [
    '#include <map_fragment>',
    'vec2 wearP = vWearAt;',
    'float wearAge = smoothstep(0.34, 0.66, wearNoise(wearP / 57.0) * 0.75 + wearNoise(wearP / 19.0 + 7.0) * 0.25);',
    'float wearStone = texture2D(wearMap, wearP / 5.3).b;',
    /* lines thinner than a pixel go over to their average, not to a shimmer */
    'float wearFar = 1.0 - smoothstep(0.02, 0.12, length(fwidth(wearP)));',
    /* new surface is lighter and smooth; old is darker, its stones bare */
    'diffuseColor.rgb *= mix(1.08, 0.92, wearAge) * (1.0 + (wearStone - 0.22) * mix(0.14, 0.5, wearAge) * wearFar);',
    'diffuseColor.rgb *= 1.0 + (wearNoise(wearP / 2.7) - 0.5) * 0.12 * wearAge;',
    /* the faintest wear on the oldest stretches: a sparse, thin darkening
       at an 83 m scale, so no pattern repeats within sight; it fades out
       with distance before it can shimmer */
    'float wearOld = smoothstep(0.72, 0.95, wearAge);',
    'float wearZone = smoothstep(0.55, 0.8, wearNoise(wearP / 83.0 + 13.0));',
    'float wearFine = 1.0 - smoothstep(0.0, 0.025, abs(wearNoise(wearP / 2.3 + 7.0) - 0.5));',
    'float wearTrack = wearOld * wearZone * wearFine * wearFar;',
    'diffuseColor.rgb *= 1.0 - 0.22 * wearTrack;',
    /* the height of it all, in metres */
    'float wearHigh = wearStone * 0.004 * wearFar - wearTrack * 0.002;',
    ''
  ].join('\n');

  var ROUGH = '#include <roughnessmap_fragment>\nroughnessFactor += 0.08 * wearAge;';

  var NORMAL = [
    '#include <normal_fragment_maps>',
    '{',
    '  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);',
    '  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);',
    '  float det = dot(sx, r1);',
    '  vec3 slope = sign(det) * (dFdx(wearHigh) * r1 + dFdy(wearHigh) * r2);',
    '  normal = normalize(abs(det) * normal - slope * wearFar);',
    '}'
  ].join('\n');

  function apply(material) {
    var map = texture();
    material.onBeforeCompile = function (shader) {
      shader.uniforms.wearMap = { value: map };
      shader.vertexShader = VERTEX + shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\nvWearAt = (modelMatrix * vec4(transformed, 1.0)).xz;');
      shader.fragmentShader = HEAD + shader.fragmentShader
        .replace('#include <map_fragment>', COLOUR)
        .replace('#include <roughnessmap_fragment>', ROUGH)
        .replace('#include <normal_fragment_maps>', NORMAL);
    };
    material.customProgramCacheKey = function () { return 'asphalt-wear'; };
    return material;
  }

  return { apply: apply, texture: texture };
})();
