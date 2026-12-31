/* Real Car — js/flame-texture.js: the shapes of flame and smoke, painted
 * once from noise, so that no two edges of a blast are the same soft circle.
 *
 * RC.flameTexture.flame(i)  torn tongues of fire, white with its own alpha;
 *                           red says how hot a spot is
 * RC.flameTexture.smoke(i)  a billow of rolls and hollows; red is its shade
 * RC.flameTexture.pixels(kind, i) -> the RGBA bytes, SIZE square */
window.RC = window.RC || {};
RC.flameTexture = (function () {
  'use strict';

  var SIZE = 128, made = {};

  function hash(x, y, s) {
    var n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  function noise(x, y, s) {
    var ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    var u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    var a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  /* 0..1, four sizes of swirl */
  function fbm(x, y, s) {
    return (noise(x, y, s) * 8 + noise(x * 2, y * 2, s + 1) * 4 +
      noise(x * 4, y * 4, s + 2) * 2 + noise(x * 8, y * 8, s + 3)) / 15;
  }

  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  function pixels(kind, i) {
    var data = new Uint8Array(SIZE * SIZE * 4), s = i * 17 + (kind === 'flame' ? 3 : 101);
    var flame = kind === 'flame';
    for (var y = 0; y < SIZE; y++) {
      for (var x = 0; x < SIZE; x++) {
        var u = x / (SIZE - 1) * 2 - 1, v = y / (SIZE - 1) * 2 - 1, r = Math.hypot(u, v);
        /* the noise drags the outline about, which curls it */
        var wu = u + (fbm(u * 2 + 5, v * 2, s + 9) - 0.5) * 0.7;
        var wv = v + (fbm(u * 2, v * 2 + 5, s + 13) - 0.5) * 0.7;
        var n = fbm(wu * 3 + 9, wv * 3 + 9, s), alpha, shade;
        if (flame) {
          var a = Math.atan2(wv, wu);
          /* long tongues and deep bites round the rim */
          var reach = 0.35 + 0.75 * noise(Math.cos(a) * 3 + 7, Math.sin(a) * 3 + 7, s + 21);
          alpha = clamp((reach - Math.hypot(wu, wv) + (n - 0.5) * 1.3) * 5);
          shade = clamp((1 - r * 1.2) * 0.7 + (n - 0.42) * 2.4);
        } else {
          alpha = clamp((0.85 - Math.hypot(wu, wv) + (n - 0.5) * 0.9) * 2.6);
          shade = clamp(0.55 + (n - 0.5) * 2.2 - v * 0.22);
        }
        alpha *= clamp((1 - r) * 6);            /* nothing reaches the quad's edge */
        var p = (y * SIZE + x) * 4;
        data[p] = data[p + 1] = data[p + 2] = Math.round(70 + 185 * shade);
        data[p + 3] = Math.round(255 * alpha);
      }
    }
    return data;
  }

  function texture(kind, i) {
    var key = kind + i;
    if (!made[key]) {
      made[key] = new THREE.DataTexture(pixels(kind, i), SIZE, SIZE, THREE.RGBAFormat);
      made[key].magFilter = made[key].minFilter = THREE.LinearFilter;
      made[key].needsUpdate = true;
    }
    return made[key];
  }

  return { pixels: pixels, size: SIZE,
    flame: function (i) { return texture('flame', i % 3); },
    smoke: function (i) { return texture('smoke', i % 2); } };
})();
