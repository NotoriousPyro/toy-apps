/* Concrete front walk, from a front door to the pavement.
 *
 *   RC.models.gardenPath(length, { rise, seed })  ->  THREE.Mesh
 *
 * 1.3 m wide along X, length along Z, base centre at the origin on lawn
 * height (y = 0). The house end is -Z, the street end +Z. The slabs are cast
 * to fit the length: there is always a whole number of them, 1.1 to 1.5 m
 * long, with a tooled seam between two.
 *   rise   height of the street end (0.15 meets the pavement top); the last
 *          1.5 m climb to it. Default 0: flat all the way.
 *   seed   whole number, picks other chips, stains and slab tones.
 * userData.size is { x, z, height }.
 *
 * The top lies 3 cm above the lawn like the other ground decals, so it does
 * not flicker. All walks share one material, and equal calls one geometry.
 * To bake many into one mesh, pass gardenPath.materialParams() to the merge:
 * UVs and vertex colours need no change. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.gardenPath = (function () {
  'use strict';

  var WIDTH = 1.3, SLAB = 1.3, TOP = 0.03, RAMP = 1.5;
  var CASTS = 4;             /* different slabs in the texture, along V */
  var LAWN = 8;              /* metres per lawn tile, as on the ground */
  var texture, material, cache = {};

  function randomSource(seed) {
    var s = (Math.abs(Math.floor(seed)) * 7919 + 1013) % 2147483646 + 1;
    for (var i = 0; i < 3; i++) s = (s * 16807) % 2147483647;
    return function () {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
  }

  function paint() {
    var N = 256, H = N * CASTS, rnd = randomSource(5);
    var canvas = document.createElement('canvas');
    canvas.width = N * 2;           /* concrete left, lawn right */
    canvas.height = H;
    var c = canvas.getContext('2d');
    var i, k, x, y;

    function blot(x, y, r, rgb, a) {
      /* drawn twice more, so the first slab follows the last without a step */
      [-H, 0, H].forEach(function (o) {
        if (y + o + r < 0 || y + o - r > H) return;
        var g = c.createRadialGradient(x, y + o, 0, x, y + o, r);
        g.addColorStop(0, 'rgba(' + rgb + ',' + a + ')');
        g.addColorStop(1, 'rgba(' + rgb + ',0)');
        c.fillStyle = g;
        c.fillRect(x - r, y + o - r, r * 2, r * 2);
      });
    }

    c.fillStyle = '#a09d92';
    c.fillRect(0, 0, N, H);
    /* weathering: large, soft stains */
    for (i = 0; i < 70; i++) {
      blot(rnd() * N, rnd() * H, 25 + rnd() * 70, rnd() < 0.55 ? '92,90,80' : '214,211,198',
        0.07 + rnd() * 0.13);
    }
    /* broom finish across the walk */
    for (y = 0; y < H; y++) {
      c.fillStyle = rnd() < 0.5 ? 'rgba(70,70,64,' + rnd() * 0.12 + ')'
        : 'rgba(235,232,220,' + rnd() * 0.12 + ')';
      c.fillRect(0, y, N, 1);
    }
    /* sand and small stones */
    for (i = 0; i < 9000; i++) {
      c.fillStyle = rnd() < 0.55 ? 'rgba(70,68,62,' + (0.08 + rnd() * 0.22) + ')'
        : 'rgba(240,236,222,' + (0.08 + rnd() * 0.2) + ')';
      k = rnd() < 0.06 ? 2 : 1;
      c.fillRect(rnd() * N, rnd() * H, k, k);
    }
    /* soil and moss along both edges */
    for (i = 0; i < 520; i++) {
      x = Math.pow(rnd(), 2) * 22;
      blot(rnd() < 0.5 ? x : N - x, rnd() * H, 4 + rnd() * 11,
        rnd() < 0.5 ? '78,82,48' : '84,74,56', 0.16 + rnd() * 0.28);
    }
    /* one slab has a hairline crack */
    c.strokeStyle = 'rgba(52,50,45,0.6)';
    c.lineWidth = 1.3;
    c.beginPath();
    x = 0;
    y = N * 1.35;
    c.moveTo(x, y);
    while (x < N) {
      x += 6 + rnd() * 14;
      y += (rnd() - 0.38) * 16;
      c.lineTo(x, y);
    }
    c.stroke();
    /* seams: a groove between two bands smoothed by the edging tool */
    for (i = 0; i <= CASTS; i++) {
      y = i * N;
      c.fillStyle = 'rgba(205,202,190,0.32)';
      c.fillRect(0, y - 10, N, 20);
      c.fillStyle = 'rgba(50,48,42,0.35)';
      c.fillRect(0, y - 3, N, 6);
      c.fillStyle = 'rgba(38,37,32,0.85)';
      c.fillRect(0, y - 1.5, N, 3);
    }
    for (i = 0; i < 46; i++) {
      blot(rnd() * N, Math.floor(rnd() * CASTS) * N, 2 + rnd() * 6, '74,84,44', 0.5);
    }

    var lawn = RC.textures && RC.textures.grass ? RC.textures.grass().image : null;
    c.fillStyle = '#5d8a45';
    c.fillRect(N, 0, N, H);
    for (i = 0; lawn && i < CASTS; i++) c.drawImage(lawn, N, i * N, N, N);

    var t = new THREE.CanvasTexture(canvas);
    t.name = 'garden-path';
    t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }

  function materialParams() {
    texture = texture || paint();
    return { map: texture, vertexColors: true, roughness: 0.95, metalness: 0 };
  }

  function build(length, rise, seed) {
    var rnd = randomSource(seed + 1);
    var count = Math.max(1, Math.round(length / SLAB));
    var slab = length / count, half = WIDTH / 2;
    var ramp = rise ? Math.min(RAMP, length) : 0;
    var bend = length - ramp;
    var pos = [], uvs = [], cols = [];

    function height(s) {
      return ramp && s > bend ? TOP + (rise - TOP) * (s - bend) / ramp : TOP;
    }
    /* a, b, c, d counter-clockwise from outside; each [x, y, s, tone] */
    function quad(a, b, c, d, cast, flip, start) {
      [a, b, c, a, c, d].forEach(function (p) {
        var u = p[0] / WIDTH + 0.5;
        pos.push(p[0], p[1], p[2] - length / 2);
        uvs.push((flip ? 1 - u : u) / 2, (cast + (p[2] - start) / slab) / CASTS);
        cols.push(p[3], p[3], p[3] * 0.985);
      });
    }
    /* turf grown up to the edge, so the slabs lie in the lawn */
    function bank(a, b, c, d) {
      [a, b, c, a, c, d].forEach(function (p) {
        pos.push(p[0], p[1], p[2] - length / 2);
        uvs.push(0.75 + p[0] / LAWN / 2, p[2] / LAWN / CASTS);
        cols.push(1, 1, 1);
      });
    }

    /* cuts left and right at every seam: both slabs share them */
    var chips = [];
    for (var j = 0; j <= count; j++) {
      chips.push([0, 1].map(function () {
        return rnd() < 0.4 ? 0.02 + rnd() * 0.03 : 0.006;
      }));
    }

    for (var i = 0; i < count; i++) {
      var start = i * slab;
      var cast = Math.floor(rnd() * CASTS), flip = rnd() < 0.5;
      var tone = 0.8 + rnd() * 0.2;
      /* chipped corners at the seams, a slightly uneven edge between */
      var marks = [0, 0.05, 0.16, 0.38, 0.62, 0.84, 0.95, 1].map(function (f) { return start + f * slab; });
      if (ramp && bend > start + 0.01 && bend < start + slab - 0.01) {
        marks.push(bend);
        marks.sort(function (a, b) { return a - b; });
      }
      var rows = marks.map(function (s, n) {
        return [-1, 1].map(function (side, k) {
          var cut = rnd() * 0.024;
          if (n === 0) cut = chips[i][k];
          else if (n === marks.length - 1) cut = chips[i + 1][k];
          return [side * (half - cut), height(s), s, tone];
        });
      });
      for (var r = 1; r < rows.length; r++) {
        var p = rows[r - 1], q = rows[r];
        quad(p[0], q[0], q[1], p[1], cast, flip, start);
        var low = [p[0], q[0], p[1], q[1]].map(function (v) {
          return [v[0] + (v[0] < 0 ? -1 : 1) * (0.03 + v[1] * 0.8), -0.02, v[2]];
        });
        bank(low[0], low[1], q[0], p[0]);
        bank(low[3], low[2], p[1], q[1]);
        if (i === 0 && r === 1) bank(low[2], low[0], p[0], p[1]);
        if (i === count - 1 && r === rows.length - 1) bank(low[1], low[3], q[1], q[0]);
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.computeVertexNormals();
    return g;
  }

  function gardenPath(length, options) {
    var o = options || {};
    var L = Math.max(0.6, length === undefined ? 6 : length);
    var rise = o.rise || 0, seed = o.seed || 0;
    var key = [L.toFixed(2), rise, seed].join('|');
    var geometry = cache[key] || (cache[key] = build(L, rise, seed));
    material = material || new THREE.MeshStandardMaterial(materialParams());
    var mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'garden-path';
    mesh.receiveShadow = true;
    mesh.userData.size = { x: WIDTH, z: L, height: Math.max(TOP, rise) };
    return mesh;
  }

  gardenPath.materialParams = materialParams;
  return gardenPath;
})();
