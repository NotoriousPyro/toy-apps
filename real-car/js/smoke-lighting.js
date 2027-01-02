/* Real Car — js/smoke-lighting.js: how a tall cloud is lit as one body, in
 * the pixels its puffs already cover, so that depth costs no extra layer.
 *
 * RC.smokeLighting = { depth(), VERTEX, FRAGMENT }
 * depth  0 plain puffs (Low, Laptop), 1 High: top lit, belly in shade, a warm
 *        heart that cools from orange to red. 2 Ultra: also shades itself
 *        from the sun, has smaller billows, lit edges and dark feet. Asked at
 *        every drawn frame, so a lower setting costs less from the next one.
 * FRAGMENT declares billow(), for a shader that has `grain`, `sun`, `time`,
 * `depth` and the varyings of VERTEX: body is the puff's middle from the
 * cloud's heart, in cloud radii, and girth the puff's radius in the same. */
window.RC = window.RC || {};
RC.smokeLighting = (function () {
  'use strict';

  function depth() {
    var q = RC.effectsQuality, g = RC.graphicsQuality;
    if (q && q.particles < 2) return 0;
    return g && g.settings && g.settings.mode === 'ultra' ? 2 : 1;
  }

  var VERTEX = 'uniform vec3 heart; uniform float span; varying vec3 body; varying float girth;\n';

  var FRAGMENT = 'uniform float depth; varying vec3 body; varying float girth;\n' +
    /* colour: the puff's own; face: its normal and up: the sun, both as seen;
       uv: -1..1 across it; seed: which puff; high: puff sizes over the street */
    'vec3 billow(vec3 colour, vec3 face, vec3 up, vec2 uv, float seed, float high) {\n' +
    '  if (depth < 0.5) return colour;\n' +
    /* the dust far out in the streets is no part of the cloud */
    '  float inside = smoothstep(2.4, 1.4, length(body));\n' +
    '  colour *= mix(1.0, mix(0.68, 1.16, smoothstep(-0.7, 0.8, body.y + face.y * girth)), inside);\n' +
    '  vec3 ember = mix(vec3(0.75, 0.16, 0.04), vec3(1.0, 0.55, 0.18), exp(-time / 14.0));\n' +
    '  float under = clamp(0.55 - 0.6 * face.y - body.y, 0.0, 1.0);\n' +
    '  colour += ember * under * exp(-2.2 * dot(body, body) - time / 26.0) * 0.75;\n' +
    '  if (depth < 1.5) return colour;\n' +
    /* how much of the cloud lies between this spot and the sun */
    '  vec3 spot = body + (vec4(face, 0.0) * viewMatrix).xyz * girth;\n' +
    '  float b = dot(spot, sun), c = dot(spot, spot) - 1.0;\n' +
    '  float through = max(0.0, sqrt(max(0.0, b * b - c)) - b);\n' +
    '  colour *= 1.0 - 0.62 * inside * clamp(through * 0.9, 0.0, 1.0);\n' +
    /* small billows: brighter where the lumps rise towards the sun */
    '  vec2 at = uv * 0.4 + vec2(seed * 0.173, -time * 0.03);\n' +
    '  float lump = texture2D(grain, at).r;\n' +
    '  float beyond = texture2D(grain, at + up.xy * 0.035).r;\n' +
    '  colour *= max(0.45, 1.0 + inside * ((lump - beyond) * 2.0 + (lump - 0.5) * 0.4));\n' +
    /* the sun behind it catches the edges */
    '  colour += vec3(1.0, 0.86, 0.66) * smoothstep(0.5, 0.95, length(uv)) * max(0.0, -up.z) * 0.4;\n' +
    '  return colour * mix(0.72, 1.0, smoothstep(0.2, 1.6, high));\n' +
    '}\n';

  return { depth: depth, VERTEX: VERTEX, FRAGMENT: FRAGMENT };
})();
