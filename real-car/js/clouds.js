/* Real Car — clouds, drawn inside the sky dome's own shader: no extra mesh,
 * draw call or render pass, only two texture reads per sky pixel.
 *
 * RC.clouds = {
 *   attach(material)   puts the clouds on a MeshBasicMaterial of a sky dome;
 *                      call it before the first render, more often is harmless
 *   set(look, sun, seconds)   the look of this moment: look { light, shade,
 *                      amount } as in RC.data.atmosphere.sky.clouds, sun
 *                      { azimuthDeg }, and the clock the clouds drift by
 * }
 *
 * The clouds lie on a flat layer seen from below, so they shrink and crowd
 * together towards the horizon and fade out just above it: horizon and fog
 * share a colour that has to stay clean. Load before daycycle.js. */
window.RC = window.RC || {};
RC.clouds = (function () {
  'use strict';

  var SIZE = 512;          /* px of the tiling cloud map */
  var uniforms = null;

  /* Repeatable random numbers: the same sky after every reload. */
  function randoms(n, seed) {
    var out = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      out[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    return out;
  }

  /* Adds one octave of round billows: brightest at scattered points,
     dark between them. Wraps at the edges. */
  function billows(map, cells, weight, seed) {
    var px = randoms(cells * cells, seed), py = randoms(cells * cells, seed + 77);
    for (var y = 0; y < SIZE; y++) {
      var v = y / SIZE * cells, cy = Math.floor(v);
      for (var x = 0; x < SIZE; x++) {
        var u = x / SIZE * cells, cx = Math.floor(u), best = 9;
        for (var j = -1; j <= 1; j++) {
          for (var i = -1; i <= 1; i++) {
            var c = (cy + j + cells) % cells * cells + (cx + i + cells) % cells;
            var dx = cx + i + px[c] - u, dy = cy + j + py[c] - v;
            var d = dx * dx + dy * dy;
            if (d < best) best = d;
          }
        }
        map[y * SIZE + x] += weight * (1 - Math.min(1, Math.sqrt(best)));
      }
    }
  }

  /* Adds one octave of smooth noise: where clouds gather and where not. */
  function smooth(map, cells, weight, seed) {
    var r = randoms(cells * cells, seed);
    for (var y = 0; y < SIZE; y++) {
      var v = y / SIZE * cells, y0 = Math.floor(v), b = v - y0, y1 = (y0 + 1) % cells;
      b = b * b * (3 - 2 * b);
      for (var x = 0; x < SIZE; x++) {
        var u = x / SIZE * cells, x0 = Math.floor(u), a = u - x0, x1 = (x0 + 1) % cells;
        a = a * a * (3 - 2 * a);
        var top = r[y0 * cells + x0] * (1 - a) + r[y0 * cells + x1] * a;
        var low = r[y1 * cells + x0] * (1 - a) + r[y1 * cells + x1] * a;
        map[y * SIZE + x] += weight * (top * (1 - b) + low * b);
      }
    }
  }

  function cloudMap() {
    var map = new Float32Array(SIZE * SIZE), i;
    smooth(map, 3, 0.3, 11);
    smooth(map, 7, 0.3, 23);
    smooth(map, 13, 0.14, 37);
    billows(map, 14, 0.2, 31);
    billows(map, 31, 0.12, 47);
    billows(map, 67, 0.06, 59);
    smooth(map, 128, 0.04, 71);
    var lo = 9, hi = -9;
    for (i = 0; i < map.length; i++) { lo = Math.min(lo, map[i]); hi = Math.max(hi, map[i]); }
    var data = new Uint8Array(SIZE * SIZE * 4);
    for (i = 0; i < map.length; i++) {
      data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 255 * (map[i] - lo) / (hi - lo);
      data[i * 4 + 3] = 255;
    }
    var tex = new THREE.DataTexture(data, SIZE, SIZE);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  }

  var HEAD = [
    'uniform sampler2D cloudMap;',
    'uniform vec3 cloudLight;',
    'uniform vec3 cloudShade;',
    'uniform float cloudAmount;',
    'uniform vec2 cloudSun;',
    'uniform vec2 cloudDrift;',
    'varying vec3 vCloudDir;',
    ''
  ].join('\n');

  var BODY = [
    '#include <map_fragment>',
    'vec3 cloudDir = normalize(vCloudDir);',
    'if (cloudAmount > 0.0 && cloudDir.y > 0.02) {',
    '  vec2 cloudAt = cloudDir.xz / (cloudDir.y + 0.2) * 0.28 + cloudDrift;',
    '  float body = texture2D(cloudMap, cloudAt).r;',
    '  float toSun = texture2D(cloudMap, cloudAt + cloudSun * 0.01).r;',
    '  float cover = smoothstep(0.53, 0.66, body);',
    '  float lit = clamp(0.78 + (body - toSun) * 3.5 - (body - 0.58) * 2.2, 0.0, 1.0);',
    /* the side of the sky where the sun stands is the brighter one */
    '  lit *= 0.8 + 0.2 * dot(normalize(cloudDir.xz + 0.0001), cloudSun);',
    '  cover *= cloudAmount * smoothstep(0.02, 0.13, cloudDir.y);',
    '  diffuseColor.rgb = mix(diffuseColor.rgb, mix(cloudShade, cloudLight, lit), cover);',
    '}'
  ].join('\n');

  function attach(material) {
    if (material.userData.clouds) return;
    material.userData.clouds = true;
    if (!uniforms) {
      uniforms = {
        cloudMap: { value: cloudMap() },
        cloudLight: { value: new THREE.Color() },
        cloudShade: { value: new THREE.Color() },
        cloudAmount: { value: 0 },
        cloudSun: { value: new THREE.Vector2() },
        cloudDrift: { value: new THREE.Vector2() }
      };
    }
    material.onBeforeCompile = function (shader) {
      for (var name in uniforms) shader.uniforms[name] = uniforms[name];
      /* the dome stands around the camera, so its own coordinates are the
         directions; a basic material gets no cameraPosition */
      shader.vertexShader = 'varying vec3 vCloudDir;\n' + shader.vertexShader.replace(
        '#include <project_vertex>', '#include <project_vertex>\n' +
        'vCloudDir = transformed;');
      shader.fragmentShader = HEAD + shader.fragmentShader.replace('#include <map_fragment>', BODY);
    };
    material.customProgramCacheKey = function () { return 'sky-clouds'; };
    material.needsUpdate = true;
  }

  function set(look, sun, seconds) {
    if (!uniforms) return;
    uniforms.cloudLight.value.setStyle(look.light);
    uniforms.cloudShade.value.setStyle(look.shade);
    uniforms.cloudAmount.value = look.amount;
    var az = sun.azimuthDeg * Math.PI / 180;
    uniforms.cloudSun.value.set(Math.sin(az), -Math.cos(az));
    uniforms.cloudDrift.value.set(seconds * 0.0006 % 1, seconds * 0.00025 % 1);
  }

  return { attach: attach, set: set };
})();
