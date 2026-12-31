/* Real Car procedural canvas textures.
 *
 * Axes/length: N/A — these are 2D canvases, not models, so world axes,
 * ground-center origins, facing and model length do not apply. Canvas x/y
 * pixels run right/down; UV u/v run right/up with the default flipY.
 * userData.size = {x, z, height} is N/A because there is no geometry.
 * userData.doorSide and userData.overhang are also N/A (model-only fields).
 *
 * Ownership: every generator call creates a new canvas and CanvasTexture;
 * there are no module-level texture or material caches. This file creates no
 * materials; consumers create them per instance. The caller owns and disposes
 * each returned texture and its materials. Clone paint() for each atlas crop
 * before changing offset/repeat; clones share the image but have independent
 * transforms. THREE is touched only inside functions.
 *
 * paint() is a 256x256 atlas, not one marking to repeat as a whole texture.
 * Its userData.regions pixel crops and normalized UV bounds are:
 *   solid:     {x:0,   y:0, width:64, height:256}; u 0..0.25,    v 0..1
 *   dashed:    {x:64,  y:0, width:96, height:256}; u 0.25..0.625, v 0..1
 *   crosswalk: {x:160, y:0, width:96, height:256}; u 0.625..1,   v 0..1
 * Whole-texture 2x2/4x4 repeats show all three regions together. To map one
 * region once over a mesh, clone the texture and use its region r:
 *   crop.offset.set(r.x / 256, 1 - (r.y + r.height) / 256);
 *   crop.repeat.set(r.width / 256, r.height / 256);
 * Do not multiply those repeats for tiling: that samples neighboring regions.
 * For repeated markings, crop into a separate canvas/texture first or scale
 * the geometry UVs within the region before applying the desired tiling.
 */
(function () {
  'use strict';

  window.RC = window.RC || {};
  window.RC.textures = window.RC.textures || {};

  function makeCanvas(size) {
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    return canvas;
  }

  function randomSource(seed) {
    var state = seed >>> 0;
    return function () {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function hash(x, y, seed) {
    var value = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
    value = Math.imul(value ^ (value >>> 13), 1274126177);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
  }

  function wrap(value, period) {
    return ((value % period) + period) % period;
  }

  function smooth(value) {
    return value * value * (3 - 2 * value);
  }

  /* Periodic value noise: the lattice wraps at the canvas edges. */
  function noise(x, y, period, seed) {
    var x0 = Math.floor(x);
    var y0 = Math.floor(y);
    var tx = smooth(x - x0);
    var ty = smooth(y - y0);
    var xa = wrap(x0, period);
    var xb = wrap(x0 + 1, period);
    var ya = wrap(y0, period);
    var yb = wrap(y0 + 1, period);
    var a = hash(xa, ya, seed);
    var b = hash(xb, ya, seed);
    var c = hash(xa, yb, seed);
    var d = hash(xb, yb, seed);
    var top = a + (b - a) * tx;
    var bottom = c + (d - c) * tx;
    return top + (bottom - top) * ty;
  }

  function fbm(x, y, size, seed) {
    var u = x / size * 8;
    var v = y / size * 8;
    return noise(u, v, 8, seed) * 0.55 +
      noise(u * 2, v * 2, 16, seed + 17) * 0.30 +
      noise(u * 4, v * 4, 32, seed + 37) * 0.15;
  }

  function clampColor(value) {
    return Math.max(0, Math.min(255, Math.round(value)));
  }

  function noiseImage(context, size, base, amount, seed, channels) {
    var image = context.createImageData(size, size);
    var data = image.data;
    var factors = channels || [1, 1, 1];
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var broad = (fbm(x, y, size, seed) - 0.5) * amount;
        var fine = (noise(x / size * 128, y / size * 128, 128, seed + 101) - 0.5) * amount * 0.22;
        var grain = (noise(x, y, size, seed + 201) - 0.5) * amount * 0.50;
        var delta = broad + fine + grain;
        var index = (y * size + x) * 4;
        data[index] = clampColor(base[0] + delta * factors[0]);
        data[index + 1] = clampColor(base[1] + delta * factors[1]);
        data[index + 2] = clampColor(base[2] + delta * factors[2]);
        data[index + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
  }

  function wrappedEllipse(context, size, x, y, rx, ry, color, rotation) {
    context.fillStyle = color;
    for (var ox = -1; ox <= 1; ox++) {
      for (var oy = -1; oy <= 1; oy++) {
        context.beginPath();
        context.ellipse(x + ox * size, y + oy * size, rx, ry, rotation || 0, 0, Math.PI * 2);
        context.fill();
      }
    }
  }

  function wrappedCircle(context, size, x, y, radius, color) {
    wrappedEllipse(context, size, x, y, radius, radius, color, 0);
  }

  function wrappedLine(context, size, x1, y1, x2, y2, color, width) {
    context.strokeStyle = color;
    context.lineWidth = width;
    context.lineCap = 'round';
    for (var ox = -1; ox <= 1; ox++) {
      for (var oy = -1; oy <= 1; oy++) {
        context.beginPath();
        context.moveTo(x1 + ox * size, y1 + oy * size);
        context.lineTo(x2 + ox * size, y2 + oy * size);
        context.stroke();
      }
    }
  }

  function wrappedRect(context, size, x, y, width, height, color) {
    context.fillStyle = color;
    for (var ox = -1; ox <= 1; ox++) {
      for (var oy = -1; oy <= 1; oy++) {
        context.fillRect(x + ox * size, y + oy * size, width, height);
      }
    }
  }

  function finish(canvas, name) {
    var texture = new THREE.CanvasTexture(canvas);
    texture.name = name;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(1, 1);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    texture.userData = texture.userData || {};
    return texture;
  }

  /* Drawn for 8 m tiles: 1.6 cm a pixel, so a stone is one or two pixels.
     Whatever is larger shows as a pattern that repeats down the road, so
     the broad tone stays faint. Each call lays its stones differently. */
  var asphaltSeed = 100;

  function asphalt() {
    var size = 512;
    var canvas = makeCanvas(size);
    var context = canvas.getContext('2d');
    var random = randomSource(asphaltSeed);
    var image = context.createImageData(size, size);
    var data = image.data;
    for (var i = 0; i < data.length; i += 4) {
      var x = i / 4 % size;
      var y = Math.floor(i / 4 / size);
      var tone = (noise(x / 64, y / 64, 8, asphaltSeed) - 0.5) * 5 +
        (noise(x / 2, y / 2, 256, asphaltSeed + 17) - 0.5) * 20 + (random() - 0.5) * 26;
      data[i] = 79 + tone;
      data[i + 1] = 83 + tone;
      data[i + 2] = 85 + tone;
      data[i + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    asphaltSeed++;
    return finish(canvas, 'asphalt');
  }

  function sidewalk() {
    var size = 256;
    var canvas = makeCanvas(size);
    var context = canvas.getContext('2d');
    var random = randomSource(200);
    noiseImage(context, size, [153, 153, 145], 20, 21);
    for (var row = 0; row < 4; row++) {
      for (var col = 0; col < 4; col++) {
        var tone = hash(col, row, 201);
        context.fillStyle = 'rgba(255,255,240,' + (0.025 + tone * 0.055) + ')';
        context.fillRect(col * 64 + 2, row * 64 + 2, 60, 60);
        context.fillStyle = 'rgba(65,69,65,0.10)';
        context.fillRect(col * 64 + 2, row * 64 + 60, 60, 2);
        context.fillRect(col * 64 + 60, row * 64 + 2, 2, 60);
      }
    }
    for (var i = 0; i < 170; i++) {
      wrappedCircle(context, size, random() * size, random() * size, 0.4 + random() * 1.1,
        random() > 0.5 ? 'rgba(70,72,65,0.13)' : 'rgba(235,235,215,0.16)');
    }
    context.fillStyle = 'rgba(65,69,67,0.58)';
    for (var edge = 0; edge <= 4; edge++) {
      var point = edge * 64;
      context.fillRect(point - 1, 0, 2, size);
      context.fillRect(0, point - 1, size, 2);
    }
    return finish(canvas, 'sidewalk');
  }

  function grass() {
    var size = 256;
    var canvas = makeCanvas(size);
    var context = canvas.getContext('2d');
    var random = randomSource(300);
    noiseImage(context, size, [65, 110, 55], 42, 31, [0.75, 1.15, 0.65]);
    for (var i = 0; i < 1000; i++) {
      var x = random() * size;
      var y = random() * size;
      var length = 3 + random() * 5;
      var color = random() > 0.48 ? 'rgba(32,78,35,0.56)' : 'rgba(145,174,82,0.50)';
      wrappedLine(context, size, x, y, x + (random() - 0.5) * 3, y - length, color, 0.70 + random() * 0.60);
    }
    for (var j = 0; j < 34; j++) {
      wrappedCircle(context, size, random() * size, random() * size, 0.65 + random() * 0.75,
        'rgba(224,215,137,0.38)');
    }
    var texture = finish(canvas, 'grass');
    /* Grass blades must stay fine at grazing (driving) angles: without
       anisotropy the mip chain smears them into streaks across the lawn.
       Clamp to what the renderer supports. */
    var maxAniso = 1;
    if (RC.core && RC.core.renderer && RC.core.renderer.capabilities &&
        typeof RC.core.renderer.capabilities.getMaxAnisotropy === 'function') {
      maxAniso = RC.core.renderer.capabilities.getMaxAnisotropy();
    }
    if (maxAniso > 1) texture.anisotropy = maxAniso;
    return texture;
  }

  function field() {
    var size = 256;
    var canvas = makeCanvas(size);
    var context = canvas.getContext('2d');
    var random = randomSource(400);
    noiseImage(context, size, [127, 104, 62], 32, 41, [1.10, 1.0, 0.70]);
    for (var x = -32; x < size + 32; x += 32) {
      context.fillStyle = 'rgba(66,50,29,0.48)';
      context.fillRect(x + 3, 0, 7, size);
      context.fillStyle = 'rgba(79,112,45,0.72)';
      context.fillRect(x + 14, 0, 5, size);
      context.fillStyle = 'rgba(177,155,75,0.48)';
      context.fillRect(x + 20, 0, 2, size);
    }
    for (var i = 0; i < 600; i++) {
      var row = Math.floor(random() * 8) * 32 + 16;
      var px = row + (random() - 0.5) * 10;
      var py = random() * size;
      var color = random() > 0.35 ? 'rgba(108,143,57,0.68)' : 'rgba(203,180,93,0.62)';
      wrappedLine(context, size, px, py, px + (random() - 0.5) * 4, py - 4 - random() * 5, color, 1.0);
    }
    return finish(canvas, 'field');
  }

  function wood() {
    var size = 256;
    var canvas = makeCanvas(size);
    var context = canvas.getContext('2d');
    var random = randomSource(500);
    noiseImage(context, size, [143, 98, 55], 26, 51, [1.10, 0.85, 0.60]);
    for (var row = 0; row < 4; row++) {
      var y = row * 64;
      context.save();
      context.beginPath();
      context.rect(0, y, size, 64);
      context.clip();
      context.fillStyle = row % 2 ? 'rgba(255,210,150,0.055)' : 'rgba(50,25,12,0.065)';
      context.fillRect(0, y, size, 64);
      for (var line = 0; line < 10; line++) {
        var baseY = y + 5 + line * 6 + random() * 2;
        var phase = random() * Math.PI * 2;
        var frequency = 2 + line % 3;
        context.strokeStyle = line % 2 ? 'rgba(65,35,18,0.28)' : 'rgba(235,180,110,0.20)';
        context.lineWidth = 0.7 + random() * 0.7;
        for (var ox = -1; ox <= 1; ox++) {
          context.beginPath();
          for (var x = 0; x <= size; x += 8) {
            var gy = baseY + Math.sin(x / size * Math.PI * 2 * frequency + phase) * 1.5 +
              Math.sin(x / size * Math.PI * 2 * 8 + phase) * 0.5;
            if (x === 0) context.moveTo(x + ox * size, gy);
            else context.lineTo(x + ox * size, gy);
          }
          context.stroke();
        }
      }
      context.restore();
    }
    context.fillStyle = 'rgba(54,31,17,0.65)';
    for (var edge = 0; edge <= 4; edge++) {
      context.fillRect(0, edge * 64 - 1, size, 2);
    }
    for (var i = 0; i < 14; i++) {
      var x = random() * size;
      var y = random() * size;
      wrappedEllipse(context, size, x, y, 4 + random() * 6, 2 + random() * 3,
        'rgba(65,35,18,0.38)', 0);
      wrappedEllipse(context, size, x, y, 2 + random() * 3, 1 + random() * 1.5,
        'rgba(225,165,95,0.25)', 0);
    }
    return finish(canvas, 'wood');
  }

  function facade(lit) {
    var size = 256;
    var canvas = makeCanvas(size);
    var context = canvas.getContext('2d');
    var random = randomSource(600);
    var lightsOn = lit === undefined ? true : !!lit;
    var litColors = [
      ['#ffe7a0', '#c58a3c'],
      ['#fff0b8', '#d99a45'],
      ['#f5cf78', '#a96c32']
    ];
    noiseImage(context, size, [176, 169, 151], 20, 61, [1.0, 1.0, 0.95]);
    for (var i = 0; i < 18; i++) {
      wrappedEllipse(context, size, random() * size, random() * size,
        5 + random() * 18, 2 + random() * 7, 'rgba(85,80,68,0.045)', random() * Math.PI);
    }
    for (var row = 0; row < 4; row++) {
      for (var col = 0; col < 4; col++) {
        var x = col * 64;
        var y = row * 64;
        var isLit = lightsOn && hash(col, row, 601) > 0.60;
        var tone = Math.floor(hash(col, row, 602) * litColors.length);
        context.fillStyle = 'rgba(255,250,230,0.035)';
        context.fillRect(x + 1, y + 1, 62, 62);
        context.fillStyle = 'rgba(40,45,44,0.78)';
        context.fillRect(x + 13, y + 10, 38, 44);
        var glass = context.createLinearGradient(x + 16, y + 13, x + 48, y + 49);
        glass.addColorStop(0, isLit ? litColors[tone][0] : '#8ba8b0');
        glass.addColorStop(1, isLit ? litColors[tone][1] : '#354f5d');
        context.fillStyle = glass;
        context.fillRect(x + 16, y + 13, 32, 36);
        context.fillStyle = 'rgba(35,45,48,0.82)';
        context.fillRect(x + 31, y + 13, 2, 36);
        context.fillRect(x + 16, y + 29, 32, 2);
        context.fillStyle = 'rgba(230,224,205,0.70)';
        context.fillRect(x + 11, y + 54, 42, 3);
      }
    }
    context.fillStyle = 'rgba(95,90,80,0.16)';
    for (var edge = 0; edge <= 4; edge++) {
      var point = edge * 64;
      context.fillRect(point - 1, 0, 2, size);
      context.fillRect(0, point - 1, size, 2);
    }
    var texture = finish(canvas, 'facade');
    texture.userData.lit = lightsOn;
    return texture;
  }

  function paint() {
    var size = 256;
    var canvas = makeCanvas(size);
    var context = canvas.getContext('2d');
    var random = randomSource(700);
    noiseImage(context, size, [80, 84, 84], 32, 71);
    for (var i = 0; i < 240; i++) {
      wrappedCircle(context, size, random() * size, random() * size, 0.4 + random() * 1.1,
        random() > 0.5 ? 'rgba(205,210,200,0.14)' : 'rgba(20,25,25,0.18)');
    }

    /* A repeatable marking strip with three crop regions for road meshes. */
    wrappedRect(context, size, 22, 0, 20, size, 'rgba(35,40,40,0.32)');
    wrappedRect(context, size, 26, 0, 12, size, 'rgba(238,232,205,0.88)');
    for (var dash = 0; dash <= size; dash += 64) {
      wrappedRect(context, size, 106, dash - 16, 20, 32, 'rgba(35,40,40,0.30)');
      wrappedRect(context, size, 110, dash - 16, 12, 32, 'rgba(238,232,205,0.88)');
    }
    for (var bar = 0; bar <= size; bar += 32) {
      wrappedRect(context, size, 168, bar - 7, 72, 14, 'rgba(35,40,40,0.28)');
      wrappedRect(context, size, 170, bar - 5, 68, 10, 'rgba(238,232,205,0.88)');
    }
    var texture = finish(canvas, 'paint');
    texture.userData.regions = {
      solid: { x: 0, y: 0, width: 64, height: size },
      dashed: { x: 64, y: 0, width: 96, height: size },
      crosswalk: { x: 160, y: 0, width: 96, height: size }
    };
    return texture;
  }

  function dirt() {
    var size = 256;
    var canvas = makeCanvas(size);
    var context = canvas.getContext('2d');
    var random = randomSource(800);
    noiseImage(context, size, [115, 84, 55], 42, 81, [1.10, 0.90, 0.70]);
    for (var i = 0; i < 22; i++) {
      wrappedEllipse(context, size, random() * size, random() * size,
        6 + random() * 18, 3 + random() * 8, 'rgba(55,38,25,0.10)', random() * Math.PI);
    }
    for (var j = 0; j < 450; j++) {
      wrappedCircle(context, size, random() * size, random() * size, 0.60 + random() * 2.2,
        random() > 0.45 ? 'rgba(55,40,28,0.44)' : 'rgba(190,160,120,0.36)');
    }
    for (var k = 0; k < 30; k++) {
      var x = random() * size;
      var y = random() * size;
      wrappedLine(context, size, x, y, x + (random() - 0.5) * 15, y + random() * 10,
        'rgba(55,36,24,0.28)', 0.7 + random() * 0.6);
      wrappedLine(context, size, x + (random() - 0.5) * 15, y + random() * 10,
        x + (random() - 0.5) * 22, y + 8 + random() * 12, 'rgba(55,36,24,0.22)', 0.6);
    }
    return finish(canvas, 'dirt');
  }

  window.RC.textures = {
    asphalt: asphalt,
    sidewalk: sidewalk,
    grass: grass,
    field: field,
    wood: wood,
    facade: facade,
    paint: paint,
    dirt: dirt
  };
}());
