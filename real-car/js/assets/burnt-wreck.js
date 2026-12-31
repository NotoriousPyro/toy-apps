/* Shared char overlay for painted panels. Transparent gaps expose the
 * underlying paint. The noise wraps so adjoining tiles meet seamlessly. */
window.RC = window.RC || {};
RC.burntWreck = (function () {
  'use strict';
  var map = null;
  var size = 256;

  function smooth(t) {
    t = Math.max(0, Math.min(1, t));
    return t * t * (3 - 2 * t);
  }

  function texture() {
    if (map) return map;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    var ctx = canvas.getContext('2d');
    var image = ctx.createImageData(size, size);
    var pixels = image.data;
    var heat = new Float32Array(size * size);
    var seed = 907;

    function noise() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296 - 0.5;
    }

    /* Broad burns first, then progressively smaller flakes of paint. */
    for (var cells = 4, weight = 1; cells <= size; cells *= 2, weight *= 0.64) {
      var grid = new Float32Array(cells * cells);
      for (var i = 0; i < grid.length; i++) grid[i] = noise();
      for (var y = 0; y < size; y++) {
        var v = y * cells / size;
        var top = Math.floor(v) * cells;
        var bottom = (top + cells) % grid.length;
        var fy = smooth(v % 1);
        for (var x = 0; x < size; x++) {
          var u = x * cells / size;
          var left = Math.floor(u);
          var right = (left + 1) % cells;
          var fx = smooth(u % 1);
          var a = grid[top + left] * (1 - fx) + grid[top + right] * fx;
          var b = grid[bottom + left] * (1 - fx) + grid[bottom + right] * fx;
          heat[y * size + x] += weight * (a * (1 - fy) + b * fy);
        }
      }
    }

    for (var j = 0; j < heat.length; j++) {
      var h = heat[j];
      var ash = smooth(1 - Math.abs(h + 0.15) * 6);
      var shade = 32 - 19 * smooth(h + 0.1) + 15 * noise() + ash * (42 + 36 * noise());
      pixels[4 * j] = shade + 8 * ash;
      pixels[4 * j + 1] = shade;
      pixels[4 * j + 2] = shade - 3 - 7 * ash;
      pixels[4 * j + 3] = 255 * smooth((h + 0.42) / 0.36);
    }
    ctx.putImageData(image, 0, 0);
    map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    return map;
  }

  return { texture: texture };
})();
