/* Real Car — snow lying on roofs, gardens and lawns.
 *
 * RC.snowCover = { update(dt), amount(), at(x, y, z), patch(material) }
 *   amount()  how much snow lies in the open, 0..1
 *   at()      the same at one place: 0 under cover
 *   patch()   lets snow lie on what is drawn with this material
 *
 * No mesh is added: the materials of what stands outdoors are given a few
 * lines of shader that whiten what faces the sky. So the snow follows every
 * slope, is lit like the rest by day and night, and goes with a piece that
 * is broken off. Near the eye the height map of precipitation.js keeps it off
 * what has something over it. Roads and rooms are left out.
 * Classic script, self-registers on window.RC. */
window.RC = window.RC || {};
RC.snowCover = (function () {
  'use strict';

  /* the things in the world that snow lies on, by name */
  var OUTDOORS = new RegExp('^(ground|cropField|lawn-blades|house|home|shop|blueHouse|station|clinic|hospital|' +
    'town-garage|airportHangar|airport-terminal|control-tower|bank|cash-and-carry|barn|silo|fence|' +
    'outer-suburb|house-gardens|garden-boundaries|front-garden|front-paths|parkPath|driveway|' +
    'home-drives-.*|army-bunker|backdrop-tree|tree_.*|country-bushes|hill-ridge|hill-range|distant-scenery|outer-country)$');
  var AGAIN = 2;          /* s between looks for new materials */

  var uniforms = {
    snowLie: { value: 0 }, snowTops: { value: null }, snowMapAt: { value: { x: 0, y: 0 } },
    snowMapped: { value: 0 }
  };
  var wait = 0;

  var VERTEX = [
    '{ vec4 snowP = vec4(transformed, 1.0); vec3 snowN = objectNormal;',
    '#ifdef USE_INSTANCING',
    '  snowP = instanceMatrix * snowP; snowN = mat3(instanceMatrix) * snowN;',
    '#endif',
    '  vSnowAt = (modelMatrix * snowP).xyz;',
    '  vSnowUp = normalize(mat3(modelMatrix) * snowN).y; }'
  ].join('\n');

  var HEAD = [
    'uniform float snowLie; uniform float snowMapped; uniform sampler2D snowTops; uniform vec2 snowMapAt;',
    'varying vec3 vSnowAt; varying float vSnowUp;',
    'float snowHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
    'float snowNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(snowHash(i), snowHash(i + vec2(1.0, 0.0)), f.x),',
    '    mix(snowHash(i + vec2(0.0, 1.0)), snowHash(i + vec2(1.0, 1.0)), f.x), f.y); }'
  ].join('\n');

  /* patches that join as it falls and break up as it thaws; none on walls */
  var FRAGMENT = [
    'if (snowLie > 0.001) {',
    '  float up = vSnowUp;',
    '#ifdef DOUBLE_SIDED',
    '  if (!gl_FrontFacing) up = -up;',
    '#endif',
    '  float face = smoothstep(0.35, 0.75, up);',
    '  if (face > 0.0) {',
    '    float n = snowNoise(vSnowAt.xz * 0.6) * 0.65 + snowNoise(vSnowAt.xz * 2.7) * 0.35;',
    '    float lie = smoothstep(n - 0.12, n + 0.12, snowLie * 1.3 - 0.14) * face;',
    '    vec2 uv = vec2((vSnowAt.x - snowMapAt.x) / 48.0 + 0.5, 0.5 - (vSnowAt.z - snowMapAt.y) / 48.0);',
    '    if (snowMapped > 0.5 && uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {',
    '      vec4 c = texture2D(snowTops, uv);',
    '      float top = (c.r * 65280.0 + c.g * 255.0) / 65535.0 * 160.0 - 32.0;',
    '      lie *= 1.0 - smoothstep(0.4, 0.7, top - vSnowAt.y);',
    '    }',
    /* not paper white: drifts, and a trace of the tiles or turf underneath */
    '    float drift = snowNoise(vSnowAt.xz * 0.23) * 0.6 + snowNoise(vSnowAt.xz * 5.0) * 0.4;',
    '    vec3 white = vec3(0.48, 0.52, 0.6) * (0.86 + 0.26 * drift);',
    '    white *= 0.9 + 0.3 * min(1.0, dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15)) * 2.0);',
    '    diffuseColor.rgb = mix(diffuseColor.rgb, white, lie);',
    '  }',
    '}'
  ].join('\n');

  /* Whether a shader patch is on the material, also under one wrapped round it
     since (js/ultra-reflections.js): its key still carries the tag. */
  function carries(m, tag) { return m.customProgramCacheKey().indexOf(tag) >= 0; }

  function patch(m) {
    if (!m || !(m.isMeshStandardMaterial || m.isMeshLambertMaterial) || m.transparent ||
        carries(m, '|snow')) return;
    var before = m.onBeforeCompile, key = m.customProgramCacheKey;
    var plain = key === THREE.Material.prototype.customProgramCacheKey;
    var base = plain ? String(before) : null;
    m.onBeforeCompile = function (shader, renderer) {
      before.call(this, shader, renderer);
      Object.keys(uniforms).forEach(function (k) { shader.uniforms[k] = uniforms[k]; });
      shader.vertexShader = 'varying vec3 vSnowAt; varying float vSnowUp;\n' +
        shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n' + VERTEX);
      shader.fragmentShader = HEAD + '\n' +
        shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAGMENT);
    };
    m.customProgramCacheKey = function () { return (plain ? base : key.call(this)) + '|snow'; };
    m.needsUpdate = true;
  }

  function cover(o) {
    if (o.isMesh && o.name !== 'window-glass') [].concat(o.material).forEach(patch);
    /* only the levels of an LOD: what else hangs on it are the rooms inside */
    var kids = o.isLOD ? o.levels.map(function (l) { return l.object; }) : o.children;
    for (var i = 0; i < kids.length; i++) cover(kids[i]);
  }

  function find() {
    var world = RC.core && RC.core.scene && RC.core.scene.getObjectByName('world');
    if (!world) return false;
    world.children.forEach(function (o) { if (OUTDOORS.test(o.name)) cover(o); });
    return true;
  }

  function amount() {
    return RC.weather ? RC.weather.state.snow || 0 : 0;
  }

  function update(dt) {
    wait -= dt;
    if (wait <= 0 && find()) wait = AGAIN;
    uniforms.snowLie.value = amount();
    var map = RC.precipitation && RC.precipitation.cover();
    uniforms.snowMapped.value = map ? 1 : 0;
    if (map) {
      uniforms.snowTops.value = map.heights.value;
      uniforms.snowMapAt.value = map.mapAt.value;
    }
  }

  return {
    update: update,
    amount: amount,
    at: function (x, y, z) {
      return RC.precipitation && RC.precipitation.sheltered(x, y, z) ? 0 : amount();
    },
    patch: patch, carries: carries
  };
})();
