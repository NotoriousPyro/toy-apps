/* Country shoulder finish. Apply to the existing road boxes after planar
   road texturing and before batching. All strips share one material. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.vergeSurface = (function () {
  'use strict';

  var material;
  var tileMetres = 16;

  function gravel() {
    var width = 128, height = width * tileMetres;
    var pixels = new Uint8ClampedArray(width * height * 4);
    var seed = 3761;
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }

    /* Wrap the last sample back to the first so the eroded edge joins
       across repeats. Combine metre-scale scallops with small washouts. */
    function profile(count) {
      var samples = [];
      for (var i = 0; i < count; i++) samples.push(random() - 0.5);
      return function (row) {
        var t = row * count / height, a = Math.floor(t);
        var f = t - a;
        return samples[a] + (samples[(a + 1) % count] - samples[a]) * f * f * (3 - 2 * f);
      };
    }
    var bank = profile(12), wash = profile(49), grit = profile(291);
    for (var y = 0; y < height; y++) {
      var edge = 0.64 + 0.72 * bank(y) + 0.25 * wash(y) + 0.12 * grit(y);
      /* Compacted fines darken the broken margin beside the asphalt. */
      var margin = 0.12 + wash(y) * 0.19 + grit(y) * 0.11;
      for (var x = 0; x < width; x++) {
        var u = x / width;
        var dust = random() - 0.5;
        var fade = (edge - u + dust * 0.18) / 0.27 + 0.5;
        var shade = 119 + 37 * dust + 18 * bank(y) - 16 * u;
        shade -= 39 * (1 - THREE.MathUtils.smoothstep(u + dust * 0.06, margin - 0.06, margin));
        var p = (y * width + x) * 4;
        pixels[p] = shade + 12;
        pixels[p + 1] = shade;
        pixels[p + 2] = shade - 18;
        pixels[p + 3] = 255 * Math.min(fade, (1 - u) * 9);
      }
    }
    /* Small angular chips with one lighter face, baked into the diffuse
       map so mip filtering averages the stones at shallow driving angles. */
    for (var i = 0; i < 11000; i++) {
      var start = 4 * Math.floor(random() * width * height);
      var tone = 55 + random() * 107;
      var size = 1 + Math.floor(random() * 4);
      var breadth = 1 + Math.floor(random() * size);
      for (var j = 0; j < size; j++) {
        for (var k = 0; k < breadth; k++) {
          if (breadth > 2 && (j === 0 || j === size - 1) &&
              (k === 0 || k === breadth - 1) && random() < 0.8) continue;
          var chip = (start + 4 * (j * width + k)) % pixels.length;
          pixels[chip] = tone + 5;
          pixels[chip + 1] = tone;
          pixels[chip + 2] = tone - 9;
        }
        tone -= 14;
      }
    }
    var map = new THREE.DataTexture(new Uint8Array(pixels.buffer), width, height);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapT = THREE.RepeatWrapping;
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.anisotropy = RC.core && RC.core.weak ? 1 : 4;
    map.needsUpdate = true;
    return new THREE.MeshStandardMaterial({
      map: map, roughness: 1, transparent: true, depthWrite: false
    });
  }

  return function vergeSurface(mesh) {
    if (!material) material = gravel();
    var geometry = mesh.geometry, pos = geometry.attributes.position;
    var uv = geometry.attributes.uv, side = mesh.userData.side;
    /* Road offsets point along local -X. Start at the asphalt on either
       side and stagger opposite banks without stretching the stones. */
    var phase = mesh.position.x + mesh.position.z + side * 3;
    for (var i = 0; i < pos.count; i++) {
      uv.setXY(i, 0.5 - side * pos.getX(i) / geometry.parameters.width,
        (phase + pos.getZ(i)) / tileMetres);
    }
    uv.needsUpdate = true;
    mesh.material = material;
    return mesh;
  };
}());
