/* Real Car — js/models/interiors.js: the furnished insides of the family
 * homes. Classic script; defines window.RC.models.interiors. Needs three.js
 * and js/models/buildings.js (the floor plans), nothing else.
 *
 * RC.models.interiors.streetPlan(variant, w, d, height) gives the floor plan
 * of a street house; home(plan.kind) furnishes it.
 *
 * RC.models.interiors.home(kind) returns a new group with the same origin
 * and orientation as RC.models.buildings.home(kind): metres, +Y up, front
 * door on +Z, floor at userData.floorY. Set both to the same place and the
 * doors and windows line up. Walls and ceilings face the rooms only.
 *
 * userData for whoever lets a player walk in:
 *   floorY     height of the floor
 *   rooms      [{ name, x0, z0, x1, z1, lamps }], clear of the walls
 *   lamps      [{ p: [x, y, z], power }] in house coordinates above floorY
 *   entry      { x, z, heading } just inside the front door, looking in
 *   colliders  [{ x0, z0, x1, z1, top }] walls and furniture from above, in
 *              the group's own frame; top is the height of the obstacle
 *   valuables  [{ kind, name, object }] things worth taking; hide object
 *   doors      [{ room, object, width, closed, collider, shut }] the inside
 *              doors, standing open. object has its origin on the hinge:
 *              rotation.y 0 is open, closed is shut. collider is the open
 *              leaf's entry in colliders, shut the box it fills when shut
 *   supports   [{ x0, z0, x1, z1, top }] tops of the beds, to step onto
 *
 * Light: a room is lit by its own windows and lamps, worked out once when
 * the house is built and stored per vertex, for day and for night. So it
 * needs no lights in the scene, no shadow map and no new shaders per lamp,
 * and costs the same on a weak computer. setNight(0..1) blends the two; when
 * the day cycle is loaded it is followed by itself.
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};
  var models = RC.models = RC.models || {};

  var CEIL = 2.6;             /* room height */
  var INSET = 0.1;            /* wall centre line to wall face */
  var PI = Math.PI;
  var night = { value: 0 };

  /* ---- maps, painted once and shared by every house ---- */

  var seed = 1;
  function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
  function pick(list) { return list[Math.floor(rnd() * list.length)]; }

  var maps = {}, mapSteps, uploaded = {};
  /* metres that one tile covers */
  var TILE = { plain: 1, plaster: 2, planks: 2, grain: 1, tiles: 1.2, fabric: 0.4, stone: 1, art: 1 };

  function canvas(w, h, draw) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  }
  function grey(l, a) { l = Math.round(l); return 'rgba(' + l + ',' + l + ',' + l + ',' + (a === undefined ? 1 : a) + ')'; }

  /* long wavy lines along x, as in sawn wood */
  function woodLines(g, x, y, w, h, n) {
    g.save();
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    for (var i = 0; i < n; i++) {
      var yy = y + rnd() * h, amp = rnd() * 3, ph = rnd() * 6;
      g.strokeStyle = grey(rnd() < 0.75 ? 60 : 255, 0.05 + rnd() * 0.12);
      g.lineWidth = 0.5 + rnd() * 1.6;
      g.beginPath();
      for (var k = 0; k <= 10; k++) g.lineTo(x + w * k / 10, yy + Math.sin(ph + k * 0.7) * amp);
      g.stroke();
    }
    g.restore();
  }

  /* places in the picture sheet, in 1/8ths: x, y, w, h */
  var ART = {
    landscape: [0, 0, 2, 1.5], abstract: [2, 0, 1.5, 2], photo: [3.5, 0, 1, 1.25], clock: [4.5, 0, 1, 1],
    screen: [5.5, 0, 2.5, 1.5], rugA: [0, 2, 3, 2], rugB: [3, 2, 3, 2], rugC: [0, 4, 3, 2], laptop: [6, 2, 1.5, 1],
    oven: [6, 3, 1, 1], botanic: [7, 3, 1, 1.5], books: [3, 4, 4, 1], burners: [3, 5, 1, 1], cash: [4, 5, 1, 0.5],
    cover: [5, 5, 1, 1], view: [0, 6, 4, 2], radio: [6, 5, 1, 0.5],
    mirror: [7, 4.5, 1, 1.25]
  };

  function* paintArt(g, W) {
    var u = W / 8;
    function at(name, draw) {
      var r = ART[name];
      g.save();
      g.translate(r[0] * u, r[1] * u);
      g.beginPath(); g.rect(0, 0, r[2] * u, r[3] * u); g.clip();
      draw(r[2] * u, r[3] * u);
      g.restore();
    }
    function fill(c, x, y, w, h) { g.fillStyle = c; g.fillRect(x, y, w, h); }
    function hills(w, h, sky, tones) {
      var gr = g.createLinearGradient(0, 0, 0, h);
      sky.forEach(function (c, i) { gr.addColorStop(i / (sky.length - 1), c); });
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      tones.forEach(function (c, i) {
        var y = h * (0.45 + i * 0.14), ph = rnd() * 6;
        g.fillStyle = c;
        g.beginPath(); g.moveTo(0, h);
        for (var x = 0; x <= 24; x++) g.lineTo(w * x / 24, y + Math.sin(ph + x * 0.45) * h * 0.05 + Math.sin(ph * 2 + x) * h * 0.02);
        g.lineTo(w, h); g.fill();
      });
    }
    fill('#ffffff', 0, 0, W, W);
    at('landscape', function (w, h) {
      hills(w, h, ['#6f9cc0', '#f0cfa6'], ['#8ba3ae', '#66836f', '#46643f', '#c9a14d']);
      fill('rgba(255,244,214,0.9)', w * 0.68, h * 0.24, 22, 22);
    });
    at('view', function (w, h) { hills(w, h, ['#2f5f97', '#e6b487'], ['#6d6f92', '#4f5a7a', '#2f4258', '#1f2f3c']); });
    at('screen', function (w, h) { fill('#0b0d10', 0, 0, w, h); var gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, 'rgba(120,140,165,0.42)'); gr.addColorStop(0.45, 'rgba(60,70,85,0.12)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    at('laptop', function (w, h) {
      hills(w, h, ['#203a63', '#7f9fc7'], ['#36598a', '#27456f']);
      fill('rgba(20,24,32,0.85)', 0, h * 0.92, w, h * 0.08);
      fill('#f2f4f7', w * 0.2, h * 0.16, w * 0.5, h * 0.6);
      for (var i = 0; i < 8; i++) fill('#8b94a3', w * 0.24, h * (0.24 + i * 0.06), w * (0.2 + rnd() * 0.22), 3);
    });
    at('abstract', function (w, h) {
      fill('#ece4d6', 0, 0, w, h);
      [['#c8643c', 0.36, 0.34, 0.24], ['#2f4a52', 0.62, 0.6, 0.28], ['#d9a441', 0.3, 0.74, 0.14]].forEach(function (c) {
        g.fillStyle = c[0]; g.beginPath(); g.arc(w * c[1], h * c[2], w * c[3], 0, 7); g.fill();
      });
      g.strokeStyle = '#26282b'; g.lineWidth = 4; g.beginPath(); g.moveTo(w * 0.1, h * 0.55); g.bezierCurveTo(w * 0.4, h * 0.3, w * 0.6, h * 0.9, w * 0.92, h * 0.4); g.stroke();
    });
    at('photo', function (w, h) {
      fill('#f6f4ef', 0, 0, w, h);
      g.save(); g.translate(w * 0.14, h * 0.14); g.beginPath(); g.rect(0, 0, w * 0.72, h * 0.72); g.clip();
      hills(w * 0.72, h * 0.72, ['#a9c3d6', '#e9e2cf'], ['#7f9a78', '#5b7c50']);
      [[0.28, '#8c3b36'], [0.46, '#38506b'], [0.62, '#c49a4a']].forEach(function (p, i) {
        g.fillStyle = p[1]; g.fillRect(w * p[0] - 7, h * (0.4 + (i === 2 ? 0.09 : 0)), 15, h);
        g.fillStyle = '#d9a988'; g.beginPath(); g.arc(w * p[0], h * (0.36 + (i === 2 ? 0.09 : 0)), 7, 0, 7); g.fill();
      });
      g.restore();
    });
    at('clock', function (w) {
      fill('#fbfaf6', 0, 0, w, w);
      g.translate(w / 2, w / 2); g.strokeStyle = '#222'; g.lineCap = 'round';
      for (var i = 0; i < 12; i++) { g.lineWidth = i % 3 ? 2 : 5; g.beginPath(); g.moveTo(0, -w * 0.42); g.lineTo(0, -w * 0.36); g.stroke(); g.rotate(PI / 6); }
      g.lineWidth = 6; g.beginPath(); g.moveTo(0, 0); g.lineTo(w * 0.17, -w * 0.13); g.stroke();
      g.lineWidth = 4; g.beginPath(); g.moveTo(0, 0); g.lineTo(-w * 0.1, -w * 0.31); g.stroke();
    });
    for (var r of [['rugA', '#7c2f2b', '#e3cfa6', '#27384a'], ['rugB', '#d9d2c3', '#56616a', '#a98a62'], ['rugC', '#39535a', '#e6d9bf', '#b9623c']]) {
      yield;
      at(r[0], function (w, h) {
        fill(r[2], 0, 0, w, h); fill(r[1], 7, 0, w - 14, h);
        fill(r[2], 20, 14, w - 40, h - 28); fill(r[3], 25, 19, w - 50, h - 38); fill(r[1], 44, 38, w - 88, h - 76);
        for (var y = 0; y < 5; y++) for (var x = 0; x < 9; x++) {
          var cx = 62 + x * (w - 124) / 8, cy = 56 + y * (h - 112) / 4, s = (x + y) % 2 ? 9 : 15;
          g.fillStyle = (x + y) % 2 ? r[2] : r[3];
          g.beginPath(); g.moveTo(cx, cy - s); g.lineTo(cx + s, cy); g.lineTo(cx, cy + s); g.lineTo(cx - s, cy); g.fill();
        }
        for (var i = 0; i < 9000; i++) fill(rnd() < 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.09)', rnd() * w, rnd() * h, 2, 1);
      });
    }
    yield;
    at('oven', function (w, h) { fill('#15171a', 0, 0, w, h); fill('#2b2623', w * 0.1, h * 0.12, w * 0.8, h * 0.72); g.strokeStyle = '#6a6156'; g.lineWidth = 2; for (var i = 0; i < 4; i++) { g.beginPath(); g.moveTo(w * 0.12, h * (0.3 + i * 0.13)); g.lineTo(w * 0.88, h * (0.3 + i * 0.13)); g.stroke(); } });
    at('burners', function (w) { fill('#121316', 0, 0, w, w); [[0.28, 0.28, 0.16], [0.72, 0.28, 0.2], [0.28, 0.72, 0.2], [0.72, 0.72, 0.16]].forEach(function (b) { [1, 0.7, 0.4].forEach(function (k) { g.strokeStyle = '#6d6f74'; g.lineWidth = 2; g.beginPath(); g.arc(w * b[0], w * b[1], w * b[2] * k, 0, 7); g.stroke(); }); }); });
    at('botanic', function (w, h) {
      fill('#f3efe4', 0, 0, w, h); g.strokeStyle = '#4a6b45'; g.fillStyle = '#5c7f55'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(w / 2, h * 0.9); g.lineTo(w / 2, h * 0.15); g.stroke();
      for (var i = 0; i < 7; i++) [-1, 1].forEach(function (s) { g.beginPath(); g.ellipse(w / 2 + s * w * 0.17, h * (0.22 + i * 0.095), w * 0.17, h * 0.032, -s * 0.6, 0, 7); g.fill(); });
    });
    at('books', function (w, h) {
      fill('#1c1714', 0, 0, w, h);
      for (var x = 2; x < w - 8;) {
        var bw = 9 + rnd() * 15, bh = h * (0.66 + rnd() * 0.3);
        if (rnd() < 0.06) { x += 16; continue; }
        fill(pick(['#7d2f2b', '#2d4a63', '#3f5a40', '#c7a457', '#e6ddc9', '#4a3a55', '#25282c', '#a8583a', '#8fa3a6', '#d8d0c2']), x, h - bh, bw - 1.5, bh);
        fill('rgba(255,255,255,0.14)', x, h - bh, 2, bh); fill('rgba(0,0,0,0.25)', x + bw - 4, h - bh, 2.5, bh);
        fill(rnd() < 0.5 ? 'rgba(240,215,150,0.8)' : 'rgba(30,30,30,0.55)', x + 3, h - bh * (0.75 + rnd() * 0.1), bw - 7.5, 9 + rnd() * 16);
        x += bw;
      }
    });
    at('cash', function (w, h) { fill('#8fae86', 0, 0, w, h); g.strokeStyle = '#47684a'; g.lineWidth = 4; g.strokeRect(6, 6, w - 12, h - 12); g.beginPath(); g.ellipse(w / 2, h / 2, w * 0.12, h * 0.34, 0, 0, 7); g.stroke(); fill('#e8e0c8', w * 0.42, 0, w * 0.16, h); });
    at('cover', function (w, h) { fill('#e9e4da', 0, 0, w, h); hills(w, h * 0.7, ['#d98d5f', '#f1d7a8'], ['#7d5a4d', '#4d3f45']); fill('#2a2a2a', w * 0.1, h * 0.76, w * 0.6, 9); fill('#888', w * 0.1, h * 0.85, w * 0.4, 5); });
    /* a soft room: ceiling, wall with a bright window, floor */
    yield;
    at('mirror', function (w, h) {
      var gr = g.createLinearGradient(0, 0, 0, h);
      [[0, '#e9e8e3'], [0.16, '#dcdad3'], [0.19, '#c3c2ba'], [0.72, '#aaa79c'], [0.76, '#7d6a55'], [1, '#6d5a45']].forEach(function (c) { gr.addColorStop(c[0], c[1]); });
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      if ('filter' in g) g.filter = 'blur(3px)';
      fill('#f4f8fb', w * 0.56, h * 0.28, w * 0.26, h * 0.3); fill('#c5cbca', w * 0.68, h * 0.28, w * 0.02, h * 0.3);
      fill('#8a7f70', w * 0.1, h * 0.25, w * 0.22, h * 0.5);
      if ('filter' in g) g.filter = 'none';
      g.fillStyle = 'rgba(255,255,255,0.16)'; g.beginPath(); g.moveTo(w * 0.1, 0); g.lineTo(w * 0.35, 0); g.lineTo(0, h * 0.6); g.lineTo(0, h * 0.2); g.fill();
    });
    at('radio', function (w, h) { fill('#2a2c2f', 0, 0, w, h); for (var y = 8; y < h - 6; y += 6) for (var x = 8; x < w * 0.6; x += 6) fill('#0f1012', x, y, 3, 3); fill('#7fd0c0', w * 0.68, h * 0.25, w * 0.24, h * 0.22); });
  }

  function* paintMaps() {
    seed = 4711;
    maps.plain = canvas(4, 4, function (g) { g.fillStyle = '#fff'; g.fillRect(0, 0, 4, 4); });
    yield;
    maps.plaster = canvas(256, 256, function (g, w, h) {
      g.fillStyle = grey(248); g.fillRect(0, 0, w, h);
      for (var i = 0; i < 9000; i++) { g.fillStyle = grey(rnd() < 0.5 ? 215 : 255, 0.10); g.fillRect(rnd() * w, rnd() * h, 2, 2); }
    });
    yield;
    maps.planks = canvas(1024, 1024, function (g, w, h) {
      var rows = 14, b = h / rows;
      for (var r = 0; r < rows; r++) {
        for (var x = -rnd() * 400; x < w;) {
          var l = 380 + rnd() * 330, t = 196 + rnd() * 52;
          [0, -w, w].forEach(function (wrap) {
            g.fillStyle = 'rgb(' + Math.round(t) + ',' + Math.round(t * 0.975) + ',' + Math.round(t * 0.94) + ')';
            if (wrap === 0 || x + wrap + l > 0) g.fillRect(x + wrap, r * b, l, b);
          });
          woodLines(g, x, r * b, l, b, 16);
          g.fillStyle = 'rgba(20,10,5,0.55)'; g.fillRect(x, r * b, 2, b);
          x += l;
        }
        g.fillStyle = 'rgba(20,10,5,0.5)'; g.fillRect(0, r * b, w, 2);
        g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(0, r * b + 2, w, 1);
      }
    });
    yield;
    maps.grain = canvas(512, 512, function (g, w, h) { g.fillStyle = grey(232); g.fillRect(0, 0, w, h); woodLines(g, 0, 0, w, h, 190); });
    yield;
    maps.tiles = canvas(512, 512, function (g, w, h) {
      g.fillStyle = grey(168); g.fillRect(0, 0, w, h);
      for (var y = 0; y < 4; y++) for (var x = 0; x < 4; x++) {
        var s = w / 4, gr = g.createLinearGradient(x * s, y * s, x * s + s, y * s + s), l = 234 + rnd() * 18;
        gr.addColorStop(0, grey(l + 4)); gr.addColorStop(1, grey(l - 9));
        g.fillStyle = gr; g.fillRect(x * s + 2, y * s + 2, s - 4, s - 4);
      }
    });
    yield;
    maps.fabric = canvas(128, 128, function (g, w, h) {
      g.fillStyle = grey(225); g.fillRect(0, 0, w, h);
      for (var y = 0; y < 64; y++) for (var x = 0; x < 64; x++) { g.fillStyle = grey((x + y) % 2 ? 190 + rnd() * 30 : 232 + rnd() * 23); g.fillRect(x * 2, y * 2, 2, 2); }
    });
    yield;
    maps.stone = canvas(512, 512, function (g, w, h) {
      g.fillStyle = grey(236); g.fillRect(0, 0, w, h);
      for (var i = 0; i < 9000; i++) { g.fillStyle = grey(pick([120, 180, 255, 90]), 0.22); g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 2); }
    });
    yield;
    maps.art = canvas(1024, 1024, function () {});
    yield* paintArt(maps.art.image.getContext('2d'), 1024);
    maps.art.wrapS = maps.art.wrapT = THREE.ClampToEdgeWrapping;
    /* A room can ask for a material before its map exists - distant rooms
       are sketched before the first approach paints these - and a canvas
       uploads whenever it is first drawn, halfway through its painting.
       Now that every map is complete, hand the real textures to the
       materials already cached and re-upload what was drawn on late, so
       the finished art reaches every user of the shared texture. */
    for (var name in materials) {
      if (maps[name] && materials[name].map !== maps[name]) {
        materials[name].map = maps[name];
        materials[name].needsUpdate = true;
      }
    }
    for (var key in maps) {
      if (maps[key] && maps[key].isTexture) maps[key].needsUpdate = true;
    }
  }

  /* One material per map. Vertex colour is paint times daylight, lampTint
     the same under the lamps. Polished things mirror the bright room a
     little, most at a flat angle. */
  var materials = {};        /* shared by every home: one shader, built once */
  function material(name) {
    if (materials[name]) return materials[name];
    var m = new THREE.MeshBasicMaterial({ map: maps[name], vertexColors: true });
    m.onBeforeCompile = function (shader) {
      shader.uniforms.nightMix = night;
      shader.vertexShader = 'attribute vec3 lampTint; attribute float polish; uniform float nightMix;\n' +
        'varying float vPolish; varying vec3 vN; varying vec3 vP; varying vec3 vUp;\n' +
        shader.vertexShader.replace('#include <color_vertex>',
          'vColor = mix(color, lampTint, nightMix); vPolish = polish;\n' +
          'vN = normalMatrix * normal; vUp = normalMatrix * vec3(0.0, 1.0, 0.0);\n' +
          'vP = (modelViewMatrix * vec4(position, 1.0)).xyz;');
      shader.fragmentShader = 'varying float vPolish; varying vec3 vN; varying vec3 vP; varying vec3 vUp; uniform float nightMix;\n' +
        shader.fragmentShader.replace('#include <color_fragment>',
          '#include <color_fragment>\n' +
          'vec3 eye = normalize(vP); vec3 nn = normalize(vN);\n' +
          'float facing = clamp(-dot(eye, nn), 0.0, 1.0); vec3 rr = reflect(eye, nn);\n' +
          'float shine = vPolish * (0.04 + 0.7 * pow(1.0 - facing, 5.0));\n' +
          'float room = 0.35 + 0.5 * smoothstep(-0.2, 0.7, dot(rr, normalize(vUp)));\n' +
          'float lum = clamp(dot(vColor, vec3(0.5)) + 0.25, 0.0, 1.0);\n' +
          'diffuseColor.rgb += shine * room * lum * mix(vec3(0.95, 1.0, 1.05), vec3(0.8, 0.6, 0.4), nightMix);');
    };
    m.name = 'home-' + name;
    return (materials[name] = m);
  }

  function linear(css) { var c = new THREE.Color(css); return [c.r, c.g, c.b]; }

  /* ---- shapes ---- */

  /* Box with rounded edges: r the radius, puff how far big faces swell. */
  function roundBox(w, h, d, r, puff, seg) {
    r = Math.min(r, w / 2.02, h / 2.02, d / 2.02);
    var arc = r > 0.03 ? 3 : r ? 1 : 0;       /* small plain parts get sharp edges */
    function stops(size) {
      var a = [], i, inner = size - 2 * r, n = Math.max(puff ? 5 : 1, Math.ceil(inner / (seg || 0.45)));
      for (i = 0; i < arc; i++) a.push(-size / 2 + r * (1 - Math.cos(i / arc * PI / 2)) * (arc > 1 ? 1 : 0));
      for (i = 0; i <= n; i++) a.push(-inner / 2 + inner * i / n);
      for (i = arc - 1; i >= 0; i--) a.push(size / 2 - r * (1 - Math.cos(i / arc * PI / 2)) * (arc > 1 ? 1 : 0));
      return a;
    }
    var S = [stops(w), stops(h), stops(d)], half = [w / 2, h / 2, d / 2];
    var pos = [], nor = [], uv = [], idx = [];
    for (var axis = 0; axis < 3; axis++) {
      for (var s = -1; s <= 1; s += 2) {
        var u = (axis + 1) % 3, v = (axis + 2) % 3, base = pos.length / 3;
        for (var j = 0; j < S[v].length; j++) {
          for (var i = 0; i < S[u].length; i++) {
            var p = [0, 0, 0], q = [0, 0, 0], n = [0, 0, 0];
            p[axis] = s * half[axis]; p[u] = S[u][i]; p[v] = S[v][j];
            for (var k = 0; k < 3; k++) {
              q[k] = Math.max(-half[k] + r, Math.min(half[k] - r, p[k]));
              n[k] = p[k] - q[k];
            }
            if (!r) n[axis] = s;
            var l = Math.hypot(n[0], n[1], n[2]) || 1;
            var fu = 1 - Math.pow(Math.abs(p[u]) / half[u], 2.5), fv = 1 - Math.pow(Math.abs(p[v]) / half[v], 2.5);
            var swell = puff ? puff * Math.max(0, fu) * Math.max(0, fv) : 0;
            for (k = 0; k < 3; k++) { n[k] /= l; p[k] = q[k] + n[k] * r; }
            p[axis] += s * swell;
            if (swell) { n[u] += 1.6 * puff * p[u] / (half[u] * half[u]); n[v] += 1.6 * puff * p[v] / (half[v] * half[v]); }
            pos.push(p[0], p[1], p[2]); nor.push(n[0], n[1], n[2]);
            /* the map runs along the longer side of the face */
            if (half[u] >= half[v]) uv.push(p[u], p[v]); else uv.push(p[v], p[u]);
          }
        }
        var nu = S[u].length;
        for (j = 0; j + 1 < S[v].length; j++) {
          for (i = 0; i + 1 < nu; i++) {
            var a = base + j * nu + i, b = a + 1, c = a + nu, e = c + 1;
            if (s > 0) idx.push(a, b, e, a, e, c); else idx.push(a, e, b, a, c, e);
          }
        }
      }
    }
    return { pos: pos, nor: nor, uv: uv, idx: idx };
  }

  function fromThree(geo) {
    if (!geo.index) {
      var n = geo.attributes.position.count, id = [];
      for (var i = 0; i < n; i++) id.push(i);
      geo.setIndex(id);
    }
    return { pos: Array.from(geo.attributes.position.array), nor: Array.from(geo.attributes.normal.array),
      uv: Array.from(geo.attributes.uv.array), idx: Array.from(geo.index.array) };
  }

  /* ---- the workshop: collects parts, then lights and merges them ---- */

  function Shop() {
    this.parts = [];
    this.blockers = [];         /* boxes that throw shadows */
    this.colliders = [];
    this.valuables = [];
    this.doors = [];
    this.supports = [];
    this.stack = [new THREE.Matrix4()];
    this.owner = null;
  }
  var P = Shop.prototype;
  P.at = function (x, y, z, turn, body) {
    var m = new THREE.Matrix4().makeRotationY(turn || 0).setPosition(x, y, z);
    this.stack.push(this.stack[this.stack.length - 1].clone().multiply(m));
    body.call(this);
    this.stack.pop();
  };
  /* o: { map, css, gloss, glow, rx, ry, rz, art, noShadow } */
  P.add = function (geo, x, y, z, o) {
    var m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(o.rx || 0, o.ry || 0, o.rz || 0)).setPosition(x, y, z);
    m.premultiply(this.stack[this.stack.length - 1]);
    var nm = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3();
    var pos = new Float32Array(geo.pos.length), nor = new Float32Array(geo.pos.length), uv = new Float32Array(geo.uv.length);
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], i, k;
    for (i = 0; i < geo.pos.length; i += 3) {
      v.set(geo.pos[i], geo.pos[i + 1], geo.pos[i + 2]).applyMatrix4(m);
      pos[i] = v.x; pos[i + 1] = v.y; pos[i + 2] = v.z;
      for (k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[i + k]); hi[k] = Math.max(hi[k], pos[i + k]); }
      v.set(geo.nor[i], geo.nor[i + 1], geo.nor[i + 2]).applyMatrix3(nm).normalize();
      nor[i] = v.x; nor[i + 1] = v.y; nor[i + 2] = v.z;
    }
    var map = o.map || 'plain', tile = TILE[map], r = o.art && ART[o.art];
    for (i = 0; i < uv.length; i += 2) {
      if (r) {
        uv[i] = (r[0] + 0.02 + geo.uv[i] * (r[2] - 0.04)) / 8;
        uv[i + 1] = 1 - (r[1] + 0.02 + (1 - geo.uv[i + 1]) * (r[3] - 0.04)) / 8;
      } else {
        uv[i] = geo.uv[i] * (o.fine || 1) / tile + (o.shift || 0); uv[i + 1] = geo.uv[i + 1] * (o.fine || 1) / tile + (o.shift || 0) * 0.7;
      }
    }
    this.parts.push({ pos: pos, nor: nor, uv: uv, idx: geo.idx, map: map, css: linear(o.css || '#ffffff'),
      gloss: o.gloss || 0, glow: o.glow || 0, owner: this.owner, back: !!o.back });
    /* what can be taken leaves no shadow behind on the wall */
    if (!o.noShadow && !o.glow && (!this.owner || this.owner.parts) && Math.max(hi[0] - lo[0], hi[2] - lo[2], hi[1] - lo[1]) > 0.12) {
      this.blockers.push([lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]]);
    }
  };
  /* box standing on y; r rounds its edges */
  P.box = function (w, h, d, x, y, z, o) {
    this.add(roundBox(w, h, d, o.r === undefined ? (w * h * d < 0.0012 ? 0 : Math.min(0.006, w / 4, h / 4, d / 4)) : o.r, o.puff, o.seg), x, y + h / 2, z, o);
  };
  P.cyl = function (r0, r1, h, x, y, z, o) {
    this.add(fromThree(new THREE.CylinderGeometry(r1, r0, h, o.sides || 16, 1, !!o.open)), x, y + h / 2, z, o);
  };
  P.ball = function (r, x, y, z, o) {
    var g = new THREE.SphereGeometry(r, 14, 10);
    g.scale(o.sx || 1, o.sy || 1, o.sz || 1);
    this.add(fromThree(g), x, y, z, o);
  };
  P.lathe = function (points, x, y, z, o) {
    var g = new THREE.LatheGeometry(points.map(function (p) { return new THREE.Vector2(p[0], p[1]); }), o.sides || 20);
    this.add(fromThree(g), x, y, z, o);
  };
  P.pic = function (w, h, x, y, z, art, o) {
    o = o || {};
    o.map = 'art'; o.art = art; o.noShadow = true;
    this.add(fromThree(new THREE.PlaneGeometry(w, h)), x, y, z, o);
  };
  P.solid = function (w, d, top, x, z) {
    var m = this.stack[this.stack.length - 1], lo = [1e9, 1e9], hi = [-1e9, -1e9], y = 0;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c) {
      var v = new THREE.Vector3((x || 0) + c[0] * w / 2, 0, (z || 0) + c[1] * d / 2).applyMatrix4(m);
      lo[0] = Math.min(lo[0], v.x); lo[1] = Math.min(lo[1], v.z); hi[0] = Math.max(hi[0], v.x); hi[1] = Math.max(hi[1], v.z);
      y = v.y;
    });
    this.colliders.push({ x0: lo[0], z0: lo[1], x1: hi[0], z1: hi[1], top: y + top });
  };
  /* as solid(), for the top of something one can stand on */
  P.support = function (w, d, top, x, z) {
    this.solid(w, d, top, x, z);
    this.supports.push(this.colliders.pop());
  };
  /* parts made in body become an object of their own */
  P.valuable = function (kind, name, body) {
    var v = { kind: kind, name: name };
    this.valuables.push(v);
    var held = this.owner;
    this.owner = v;
    body.call(this);
    this.owner = held;
  };

  /* ---- light ---- */

  function hitsBox(b, ox, oy, oz, dx, dy, dz, far) {
    var t0 = 0.0, t1 = far, a, c, i;
    var o = [ox, oy, oz], d = [dx, dy, dz];
    for (i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-6) {
        if (o[i] < b[i] || o[i] > b[i + 3]) return false;
        continue;
      }
      a = (b[i] - o[i]) / d[i]; c = (b[i + 3] - o[i]) / d[i];
      if (a > c) { var s = a; a = c; c = s; }
      if (a > t0) t0 = a;
      if (c < t1) t1 = c;
      if (t0 > t1) return false;
    }
    return t0 > 0.001;          /* starting inside its own box does not count */
  }

  var AO_DIRS = [];
  for (var ai = 0; ai < 10; ai++) {
    var az = ai * 2.399963, ay = 0.15 + 0.8 * (ai + 0.5) / 10, ar = Math.sqrt(1 - ay * ay);
    AO_DIRS.push([Math.cos(az) * ar, ay, Math.sin(az) * ar]);
  }

  /* rooms: [{x0..z1, windows: [{p:[..], n:[..], area}], lamps: [{p, power}], blockers }] */
  function roomAt(rooms, x, z) {
    var best = rooms[0], bd = 1e9;
    for (var i = 0; i < rooms.length; i++) {
      var r = rooms[i];
      var d = Math.max(r.x0 - x, x - r.x1, 0) + Math.max(r.z0 - z, z - r.z1, 0);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }

  function lightPart(part, rooms, floor, start, end) {
    var n = part.pos.length / 3;
    var day = part.day || new Float32Array(n * 3), lamp = part.lamp || new Float32Array(n * 3);
    for (var i = start; i < end; i++) {
      var k = i * 3;
      var nx = part.nor[k], ny = part.nor[k + 1], nz = part.nor[k + 2];
      var x = part.pos[k] + nx * 0.015, y = part.pos[k + 1] + ny * 0.015, z = part.pos[k + 2] + nz * 0.015;
      var c = part.css;
      if (part.glow) {
        for (var g = 0; g < 3; g++) { day[k + g] = c[g] * part.glow * 0.62; lamp[k + g] = c[g] * part.glow; }
        continue;
      }
      var room = roomAt(rooms, x + nx * 0.05, z + nz * 0.05), bl = room.blockers;
      function dark(dx, dy, dz, far) {
        for (var b = 0; b < bl.length; b++) if (hitsBox(bl[b], x, y, z, dx, dy, dz, far)) return true;
        return false;
      }
      /* how open the place is: corners and gaps go dark */
      var open = 0, sum = 0;
      var tx = Math.abs(ny) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      var bx = ny * tx[2] - nz * tx[1], by = nz * tx[0] - nx * tx[2], bz = nx * tx[1] - ny * tx[0];
      var bn = Math.hypot(bx, by, bz) || 1; bx /= bn; by /= bn; bz /= bn;
      var cx = by * nz - bz * ny, cy = bz * nx - bx * nz, cz = bx * ny - by * nx;
      for (var a = 0; a < AO_DIRS.length; a++) {
        var q = AO_DIRS[a], w = q[1];
        var dx = bx * q[0] + nx * q[1] + cx * q[2], dy = by * q[0] + ny * q[1] + cy * q[2], dz = bz * q[0] + nz * q[1] + cz * q[2];
        sum += w;
        var reach = 0.75;
        /* walls, floor and ceiling close by */
        var ex = Math.max(room.x0 - (x + dx * reach), x + dx * reach - room.x1, room.z0 - (z + dz * reach),
          z + dz * reach - room.z1, floor - (y + dy * reach), y + dy * reach - floor - CEIL);
        if (ex > 0.02) { open += w * 0.55; continue; }
        if (!dark(dx, dy, dz, reach)) open += w;
      }
      open /= sum;
      var sky = 0, l, s, t;
      for (l = 0; l < room.windows.length; l++) {
        var win = room.windows[l];
        for (s = 0; s < win.p.length; s++) {
          var px = win.p[s][0] - x, py = win.p[s][1] - y, pz = win.p[s][2] - z, dist = Math.hypot(px, py, pz);
          px /= dist; py /= dist; pz /= dist;
          var face = px * nx + py * ny + pz * nz, out = -(px * win.n[0] + pz * win.n[1]);
          if (face <= 0 || out <= 0) continue;
          if (dark(px, py, pz, dist)) continue;
          sky += face * out * win.area / win.p.length / (dist * dist + 0.35);
        }
      }
      var warm = 0;
      for (l = 0; l < room.lamps.length; l++) {
        var la = room.lamps[l];
        var lx = la.p[0] - x, ly = la.p[1] - y, lz = la.p[2] - z, ld = Math.hypot(lx, ly, lz);
        lx /= ld; ly /= ld; lz /= ld;
        var lf = lx * nx + ly * ny + lz * nz;
        t = 0.10 * la.power / (ld * ld + 0.6);
        if (lf > 0 && !dark(lx, ly, lz, ld - 0.22)) t += la.power * lf / (ld * ld + 0.6);
        warm += t;
      }
      var soft = open * open * (0.86 + 0.14 * ny);
      var dl = 0.42 * soft * room.bright + 1.2 * sky + 0.10 * warm;
      var nl = 0.20 * soft * room.lit + 0.62 * warm;
      day[k] = c[0] * dl * 1.0; day[k + 1] = c[1] * dl * 0.99; day[k + 2] = c[2] * dl * 0.96;
      lamp[k] = c[0] * nl * 1.12; lamp[k + 1] = c[1] * nl * 0.86; lamp[k + 2] = c[2] * nl * 0.58;
    }
    part.day = day;
    part.lamp = lamp;
  }

  /* Only the lighting maths runs off-thread. Keep the originals here so
     a browser that disallows blob workers can resume in small slices. */
  function bake(event) {
    var data = event.data, buffers = [];
    var result = data.parts.map(function (part) {
      lightPart(part, part.room == null ? data.rooms : [data.rooms[part.room]], 0, 0, part.pos.length / 3);
      buffers.push(part.day.buffer, part.lamp.buffer);
      return [part.day, part.lamp];
    });
    self.postMessage(result, buffers);
    self.close();
  }

  function* lightRooms(parts, rooms, background) {
    var worker, url, result, failed = false;
    if (background && typeof Worker !== 'undefined') {
      try {
        var source = ['var CEIL = ' + CEIL + ', AO_DIRS = ' + JSON.stringify(AO_DIRS) + ';',
          hitsBox, roomAt, lightPart, 'self.onmessage = ' + bake].join('\n');
        url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
        worker = new Worker(url);
        URL.revokeObjectURL(url);
        url = null;
        worker.onmessage = function (e) { result = e.data; };
        worker.onerror = function () { failed = true; };
        worker.postMessage({ rooms: rooms, parts: parts.map(function (p) {
          return { pos: p.pos, nor: p.nor, css: p.css, glow: p.glow, room: p.room };
        }) });
        while (!result && !failed) yield true;
      } catch (e) {
        /* Fall through to the same calculation on the main thread. */
      } finally {
        if (worker) worker.terminate();
        if (url) URL.revokeObjectURL(url);
      }
    }
    for (var i = 0; i < parts.length; i++) {
      if (result) {
        parts[i].day = result[i][0];
        parts[i].lamp = result[i][1];
      } else {
        var count = parts[i].pos.length / 3;
        for (var j = 0; j < count; j += 128) {
          lightPart(parts[i], parts[i].room == null ? rooms : [rooms[parts[i].room]], 0, j, Math.min(count, j + 128));
          yield;
        }
      }
    }
  }

  /* one mesh per map and side */
  function* merge(parts, group) {
    var sets = {};
    parts.forEach(function (p) { (sets[p.map] = sets[p.map] || []).push(p); });
    for (var name of Object.keys(sets)) {
      var n = 0, m = 0;
      sets[name].forEach(function (p) { n += p.pos.length / 3; m += p.idx.length; });
      var pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
      var day = new Float32Array(n * 3), lamp = new Float32Array(n * 3), pol = new Float32Array(n);
      var idx = new Uint32Array(m), v = 0, e = 0;
      sets[name].forEach(function (p) {
        if (p.bedding) {
          var bed = p.bedding;
          if (bed.first === undefined) { bed.first = v; bed.start = e; }
          bed.count = v + p.pos.length / 3 - bed.first;
          bed.end = e + p.idx.length;
        }
        if (p.owner && p.owner.parts) p.owner.parts.push({ first: v, count: p.pos.length / 3, map: name });
        pos.set(p.pos, v * 3); nor.set(p.nor, v * 3); uv.set(p.uv, v * 2);
        /* Make the room usable before the light bake finishes. These
           views let us fill in the final colours without rebuilding it. */
        p.sun = day.subarray(v * 3, v * 3 + p.pos.length);
        p.warm = lamp.subarray(v * 3, v * 3 + p.pos.length);
        for (var k = 0; k < p.pos.length; k += 3) {
          /* until then each face is shaded by the way it looks, so that
             treads, walls and furniture stand apart from the first sight */
          var up = p.nor[k + 1], shade = up > 0.5 ? 1.4 : up < -0.5 ? 0.85 :
            (0.85 + 0.25 * p.nor[k] + 0.12 * p.nor[k + 2]) *
            (0.72 + 0.28 * Math.min(1, Math.max(0, p.pos[k + 1]) / 1.4));
          for (var c = 0; c < 3; c++) {
            p.sun[k + c] = p.css[c] * (p.glow || 0.42 * shade);
            p.warm[k + c] = p.css[c] * (p.glow || 0.22 * shade);
          }
        }
        for (var i = 0; i < p.pos.length / 3; i++) pol[v + i] = p.gloss;
        for (i = 0; i < p.idx.length; i++) idx[e++] = p.idx[i] + v;
        v += p.pos.length / 3;
      });
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setAttribute('color', new THREE.BufferAttribute(day, 3));
      geo.setAttribute('lampTint', new THREE.BufferAttribute(lamp, 3));
      geo.setAttribute('polish', new THREE.BufferAttribute(pol, 1));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      sets[name].forEach(function (p) {
        if (p.owner && p.owner.parts) p.owner.parts.forEach(function (r) { if (r.map === name && !r.geo) r.geo = geo; });
      });
      var mesh = new THREE.Mesh(geo, material(name));
      mesh.name = 'home-' + name;
      mesh.onBeforeRender = followDay;
      group.add(mesh);
      yield;
    }
  }

  function followDay() {
    var phase = RC.daycycle && RC.daycycle.phase;
    if (!phase) return;
    night.value = (phase.from === 'night' ? 1 - phase.blend : 0) + (phase.to === 'night' ? phase.blend : 0);
  }

  /* ---- furniture. Each piece stands with its back at z = 0, facing +Z ---- */

  var OAK = '#b98a57', WALNUT = '#7d4c2b', WHITE = '#f0ede6', STEEL = '#b4b8bb', BLACK = '#1d1e20', BRASS = '#b8944e';
  function wood(css, gloss) { return { map: 'grain', css: css, gloss: gloss === undefined ? 0.35 : gloss, shift: rnd() }; }
  function paint(css, gloss) { return { css: css, gloss: gloss === undefined ? 0.25 : gloss }; }
  function cloth(css, r, puff) { return { map: 'fabric', css: css, r: r || 0.03, puff: puff || 0, shift: rnd() }; }
  function metal(css) { return { css: css || STEEL, gloss: 0.8 }; }
  function mix(o, more) { var c = {}, k; for (k in o) c[k] = o[k]; for (k in more) c[k] = more[k]; return c; }

  function lampAt(s, y, power) {
    var v = new THREE.Vector3(0, y, 0).applyMatrix4(s.stack[s.stack.length - 1]);
    s.lamps.push({ p: [v.x, v.y, v.z], power: power });
  }

  var F = {
    sofa: function (s, o) {
      var w = o.w || 2.15, css = o.css || '#5f7280', n = w > 1.7 ? 3 : w > 1.3 ? 2 : 1, i;
      var arm = 0.2, inner = w - 2 * arm, c = inner / n;
      s.box(w - 0.04, 0.2, 0.84, 0, 0.13, 0.46, cloth(css, 0.03));
      s.box(w, 0.62, 0.22, 0, 0.16, 0.12, cloth(css, 0.07));
      [-1, 1].forEach(function (k) {
        s.box(arm, 0.46, 0.9, k * (w - arm) / 2, 0.14, 0.47, cloth(css, 0.075));
        [0.08, 0.84].forEach(function (z) { s.cyl(0.018, 0.028, 0.14, k * (w / 2 - 0.12), 0, z, wood(WALNUT)); });
      });
      for (i = 0; i < n; i++) {
        var x = -inner / 2 + c * (i + 0.5);
        s.box(c - 0.012, 0.17, 0.66, x, 0.32, 0.57, cloth(css, 0.05, 0.025));
        s.add(roundBox(c - 0.02, 0.42, 0.17, 0.065, 0.045), x, 0.68, 0.29, mix(cloth(css), { rx: -0.2 }));
      }
      (o.pillows || ['#c98f3c', '#e8dfcf']).forEach(function (p, j) {
        var side = j % 2 ? 1 : -1;
        if (n === 1 && j) return;
        s.add(roundBox(0.42, 0.42, 0.1, 0.045, 0.055), n === 1 ? 0 : side * (inner / 2 - 0.2), 0.68, 0.46,
          mix(cloth(p), { rx: -0.32, rz: side * 0.13, ry: -side * 0.25 }));
      });
      if (o.throw) {                      /* a blanket over one arm */
        s.box(0.24, 0.015, 0.62, (w - arm) / 2, 0.603, 0.5, cloth(o.throw, 0.006));
        s.box(0.015, 0.36, 0.62, w / 2 + 0.006, 0.25, 0.5, cloth(o.throw, 0.006));
        s.box(0.015, 0.2, 0.62, w / 2 - arm - 0.012, 0.42, 0.5, cloth(o.throw, 0.006));
      }
      s.solid(w, 0.92, 0.8, 0, 0.47);
    },
    coffeeTable: function (s, o) {
      var w = o.w || 1.15, d = 0.6, css = o.css || OAK;
      s.box(w, 0.04, d, 0, 0.38, d / 2, mix(wood(css, 0.6), { r: 0.012 }));
      s.box(w - 0.16, 0.025, d - 0.12, 0, 0.13, d / 2, wood(css));
      [-1, 1].forEach(function (a) { [0.06, d - 0.06].forEach(function (z) { s.box(0.05, 0.38, 0.05, a * (w / 2 - 0.06), 0, z, wood(css)); }); });
      s.box(0.27, 0.03, 0.2, -0.3, 0.42, 0.3, mix(paint('#3b5566'), { ry: 0.2 }));
      s.box(0.24, 0.025, 0.18, -0.29, 0.45, 0.3, mix(paint('#e3dccd'), { ry: -0.1 }));
      s.pic(0.24, 0.18, -0.29, 0.4765, 0.3, 'cover', { rx: -PI / 2 });
      F.mug(s, 0.05, 0.42, 0.42, '#d8d3c8');
      s.lathe([[0, 0.01], [0.07, 0.01], [0.15, 0.07], [0.14, 0.07], [0.065, 0.022], [0, 0.022]], 0.33, 0.42, 0.28, paint('#486a68', 0.7));
      s.box(0.045, 0.02, 0.17, 0.08, 0.42, 0.17, mix(paint(BLACK), { ry: 0.5 }));
      s.solid(w, d, 0.42, 0, d / 2);
    },
    mug: function (s, x, y, z, css) {
      s.lathe([[0, 0.005], [0.036, 0], [0.041, 0.09], [0.036, 0.09], [0.033, 0.02], [0, 0.015]], x, y, z, mix(paint(css, 0.7), { sides: 14 }));
      s.add(fromThree(new THREE.TorusGeometry(0.024, 0.006, 6, 12)), x + 0.05, y + 0.047, z, paint(css, 0.7));
    },
    tv: function (s, o) {
      var w = o.w || 1.7, css = o.css || WALNUT;
      s.box(w, 0.38, 0.4, 0, 0.12, 0.21, mix(wood(css, 0.45), { r: 0.01 }));
      [-1, 0, 1].forEach(function (k) {
        s.box(w / 3 - 0.02, 0.33, 0.018, k * w / 3, 0.145, 0.418, wood(css, 0.45));
        s.box(0.12, 0.014, 0.018, k * w / 3, 0.42, 0.436, metal(BRASS));
      });
      [-1, 1].forEach(function (k) { s.box(0.05, 0.12, 0.3, k * (w / 2 - 0.12), 0, 0.2, paint(BLACK)); });
      s.valuable('tv', 'Television', function () {
        s.box(1.34, 0.77, 0.035, 0, 0.57, 0.16, mix(paint(BLACK, 0.5), { r: 0.008 }));
        s.pic(1.31, 0.735, 0, 0.957, 0.1795, 'screen', { gloss: 1.0 });
        s.box(0.6, 0.12, 0.05, 0, 0.6, 0.13, paint(BLACK));
        [-1, 1].forEach(function (k) { s.box(0.03, 0.075, 0.22, k * 0.42, 0.5, 0.19, paint(BLACK)); });
      });
      s.valuable('electronics', 'Game console', function () {
        s.box(0.27, 0.055, 0.2, -w / 2 + 0.2, 0.5, 0.24, paint('#26282c', 0.5));
        s.box(0.27, 0.004, 0.2, -w / 2 + 0.2, 0.555, 0.24, paint('#3c6ea8', 0.5));
      });
      s.box(0.09, 0.2, 0.1, w / 2 - 0.1, 0.5, 0.2, paint(BLACK));
      s.solid(w, 0.44, 0.5, 0, 0.22);
    },
    shelf: function (s, o) {
      var w = o.w || 0.95, h = o.h || 2.0, d = 0.3, css = o.css || WALNUT, n = Math.round((h - 0.1) / 0.36), i;
      [-1, 1].forEach(function (k) { s.box(0.028, h, d, k * (w / 2 - 0.014), 0, d / 2 + 0.01, wood(css)); });
      s.box(w - 0.05, h - 0.02, 0.012, 0, 0.01, 0.012, wood(css));
      var gap = (h - 0.1) / n;
      for (i = 0; i <= n; i++) s.box(w - 0.05, 0.026, d - 0.02, 0, 0.07 + i * gap - (i === n ? 0.02 : 0), d / 2 + 0.01, wood(css));
      s.box(w - 0.05, 0.07, 0.02, 0, 0, d - 0.02, wood(css));
      for (i = 0; i < n; i++) {
        var y = 0.096 + i * gap, bw = w * (i % 3 === 1 ? 0.52 : 0.86), bx = i % 3 === 1 ? -w * 0.18 : 0, bh = gap * 0.76;
        /* a row of books: painted spines on a block, with paper on top */
        s.box(bw, bh * 0.8, 0.17, bx, y, 0.12, mix(paint('#d9cfb8', 0), { r: 0.002 }));
        var strip = 0.25 * bw / 0.86, r = i % 4 * 0.25;
        var geo = fromThree(new THREE.PlaneGeometry(bw, bh));
        for (var k = 0; k < geo.uv.length; k += 2) geo.uv[k] = r + geo.uv[k] * Math.min(strip, 0.24);
        s.add(geo, bx, y + bh / 2, 0.215, { map: 'art', art: 'books', noShadow: true, gloss: 0.15 });
        if (i % 3 === 1) {
          if (i % 2) F.vase(s, w * 0.29, y, 0.17, '#b9643f', 0.8);
          else s.ball(0.07, w * 0.28, y + 0.07, 0.17, paint('#3e5c5f', 0.6));
        }
      }
      s.solid(w, d, h, 0, d / 2);
    },
    vase: function (s, x, y, z, css, k) {
      k = k || 1;
      s.lathe([[0, 0], [0.045, 0], [0.075, 0.08], [0.06, 0.15], [0.028, 0.2], [0.036, 0.23], [0.028, 0.23], [0.02, 0.2], [0, 0.19]].map(function (p) {
        return [p[0] * k, p[1] * k];
      }), x, y, z, paint(css, 0.7));
    },
    flowers: function (s, x, y, z, css) {
      F.vase(s, x, y, z, '#e9ece9', 1);
      for (var i = 0; i < 9; i++) {
        var a = i * 2.4, r = 0.03 + (i % 3) * 0.035, h = 0.32 + (i % 4) * 0.035;
        s.cyl(0.003, 0.003, h - 0.18, x + Math.cos(a) * r * 0.6, y + 0.18, z + Math.sin(a) * r * 0.6, mix(paint('#4f7340', 0), { sides: 5, noShadow: true }));
        s.ball(0.032, x + Math.cos(a) * r, y + h, z + Math.sin(a) * r, mix(paint(i % 3 ? css : '#f4efe2', 0), { sy: 0.7 }));
      }
    },
    plant: function (s, o) {
      var h = o.h || 1.2;
      s.lathe([[0, 0], [0.13, 0], [0.18, 0.3], [0.16, 0.3], [0.15, 0.26], [0, 0.26]], 0, 0, 0.2, paint(o.css || '#d8d2c6', 0.3));
      s.cyl(0.015, 0.012, h * 0.5, 0, 0.25, 0.2, paint('#5b4630', 0));
      for (var i = 0; i < 26; i++) {
        /* leaves bow outwards from the stem */
        var a = i * 2.39996, up = 0.25 + 0.75 * i / 26, L = (0.42 - 0.2 * i / 26) * (h > 1 ? 1 : 0.7), g = { pos: [], nor: [], uv: [], idx: [] };
        for (var k = 0; k <= 5; k++) {
          var t = k / 5, wd = 0.075 * Math.sin(PI * Math.min(1, 0.12 + t * 0.88)), yy = 0.24 * t - 0.42 * t * t;
          [-1, 0, 1].forEach(function (q) {
            g.pos.push(q * wd, yy * L * 1.6 + (q ? 0.018 : 0), t * L); g.nor.push(q * 0.35, 0.9, 0.35 * t); g.uv.push(q, t);
          });
          if (k < 5) for (var q = 0; q < 2; q++) { var b = k * 3 + q; g.idx.push(b, b + 3, b + 4, b, b + 4, b + 1, b, b + 4, b + 3, b, b + 1, b + 4); }
        }
        s.add(g, Math.cos(a) * 0.02, 0.28 + up * h * 0.6, 0.2 + Math.sin(a) * 0.02, { css: pick(['#3f6b35', '#4d7b3d', '#5c8746', '#35602f']), gloss: 0.25, ry: a, noShadow: true });
      }
      s.solid(0.36, 0.36, 0.5, 0, 0.2);
    },
    rug: function (s, o) {
      s.box(o.w, 0.012, o.d, 0, 0, 0, mix(cloth(o.edge || '#cbbfa6', 0.004), { noShadow: true, seg: 0.25 }));
      var g = roundBox(o.w - 0.02, 0.004, o.d - 0.02, 0.001, 0, 0.2), i;
      for (i = 0; i < g.uv.length / 2; i++) { g.uv[i * 2] = g.pos[i * 3] / o.w + 0.5; g.uv[i * 2 + 1] = 0.5 - g.pos[i * 3 + 2] / o.d; }
      s.add(g, 0, 0.0145, 0, { map: 'art', art: o.art || 'rugA', noShadow: true });
    },
    floorLamp: function (s, o) {
      s.cyl(0.14, 0.14, 0.02, 0, 0, 0.18, metal(o.css || BRASS));
      s.cyl(0.011, 0.011, 1.42, 0, 0.02, 0.18, metal(o.css || BRASS));
      s.cyl(0.2, 0.15, 0.26, 0, 1.38, 0.18, { css: '#f6dfb4', glow: 1.0, open: true, sides: 24 });
      s.cyl(0.19, 0.145, 0.002, 0, 1.5, 0.18, { css: '#fff0cf', glow: 1.1, sides: 24 });
      s.at(0, 0, 0.18, 0, function () { lampAt(s, 1.5, 0.75); });
      s.solid(0.28, 0.28, 1.6, 0, 0.18);
    },
    tableLamp: function (s, x, y, z, css) {
      s.lathe([[0, 0], [0.055, 0], [0.06, 0.02], [0.03, 0.06], [0.055, 0.13], [0.04, 0.2], [0.01, 0.23], [0.008, 0.27], [0, 0.27]], x, y, z, paint(css || '#7e9a96', 0.7));
      s.cyl(0.13, 0.09, 0.18, x, y + 0.24, z, { css: '#f6dfb4', glow: 1.0, open: true, sides: 20 });
      s.cyl(0.12, 0.09, 0.002, x, y + 0.33, z, { css: '#fff0cf', glow: 1.1, sides: 20 });
      s.at(x, 0, z, 0, function () { lampAt(s, y + 0.34, 0.42); });
    },
    pendant: function (s, o) {
      var y = o.y || 1.62;
      s.cyl(0.05, 0.05, 0.025, 0, CEIL - 0.025, 0, metal(BLACK));
      s.cyl(0.004, 0.004, CEIL - y - 0.2, 0, y + 0.2, 0, mix(paint(BLACK), { sides: 6 }));
      s.lathe([[0.02, 0.22], [0.05, 0.2], [0.17, 0.02], [0.18, 0], [0.165, 0.01], [0.045, 0.185], [0.02, 0.2]].reverse(), 0, y, 0, paint(o.css || '#2d3b3a', 0.5));
      s.ball(0.045, 0, y + 0.05, 0, { css: '#ffe9bd', glow: 1.4 });
      lampAt(s, y - 0.02, 0.85);
    },
    ceilingLamp: function (s) {
      s.cyl(0.19, 0.19, 0.02, 0, CEIL - 0.02, 0, metal('#cfcac0'));
      s.lathe([[0, 0], [0.08, 0.008], [0.14, 0.035], [0.175, 0.08]], 0, CEIL - 0.1, 0, { css: '#fff0d2', glow: 1.05, sides: 24 });
      lampAt(s, CEIL - 0.32, 1.0);
    },
    dining: function (s, o) {
      var w = o.w || 1.6, d = 0.88, css = o.css || OAK;
      s.box(w, 0.04, d, 0, 0.71, 0, mix(wood(css, 0.6), { r: 0.012, seg: 0.2 }));
      s.box(w - 0.2, 0.08, d - 0.2, 0, 0.63, 0, wood(css));
      [-1, 1].forEach(function (a) { [-1, 1].forEach(function (b) { s.box(0.07, 0.71, 0.07, a * (w / 2 - 0.09), 0, b * (d / 2 - 0.09), wood(css)); }); });
      F.flowers(s, 0, 0.75, 0, o.flower || '#d8674f');
      var spots = w > 1.3 ? [-w / 4, w / 4] : [0];
      spots.forEach(function (x) {
        [-1, 1].forEach(function (b) {
          s.box(0.4, 0.004, 0.28, x, 0.75, b * 0.27, cloth(o.mat || '#c9bda3', 0.001));
          s.lathe([[0, 0], [0.08, 0], [0.13, 0.016], [0.128, 0.019], [0.08, 0.006], [0, 0.006]], x, 0.755, b * 0.27, paint('#f4f1ea', 0.8));
          s.at(x + (b > 0 ? 0.03 : -0.02), 0, b * (d / 2 + 0.28), b > 0 ? PI : 0, function () { F.chair(s, { css: o.chair || css, seat: o.seat }); });
        });
      });
      s.solid(w, d, 0.75, 0, 0);
    },
    /* back at -z; stands centred on its seat */
    chair: function (s, o) {
      var css = o.css || OAK, w = 0.44;
      s.box(w, 0.035, 0.42, 0, 0.43, 0.02, mix(wood(css), { r: 0.012 }));
      if (o.seat) s.box(w - 0.03, 0.045, 0.39, 0, 0.462, 0.02, cloth(o.seat, 0.02, 0.012));
      [-1, 1].forEach(function (a) {
        s.box(0.036, 0.43, 0.036, a * (w / 2 - 0.03), 0, 0.2, wood(css));
        s.add(roundBox(0.036, 0.94, 0.036, 0.008), a * (w / 2 - 0.03), 0.47, -0.19, mix(wood(css), { rx: -0.06 }));
        s.box(0.02, 0.03, 0.36, a * (w / 2 - 0.03), 0.2, 0.01, wood(css));
      });
      [0.62, 0.75, 0.88].forEach(function (y) { s.box(w - 0.06, 0.065, 0.02, 0, y - 0.03, -0.19 - (y - 0.47) * 0.06, mix(wood(css), { r: 0.008 })); });
      s.solid(0.44, 0.44, 0.92, 0, 0);
    },
    /* o.run: modules from left to right, each 0.6 wide unless named otherwise */
    kitchen: function (s, o) {
      var run = o.run, css = o.css || WHITE, top = o.top || '#8d8a85', H = 0.86, D = 0.6, x = 0, total = 0, pull = metal(o.pull || STEEL);
      function width(m) { return m === 'fridge' ? 0.74 : m === 'half' ? 0.3 : 0.6; }
      run.forEach(function (m) { total += width(m); });
      x = -total / 2;
      function front(cx, y, w, h, z, handle) {   /* framed door */
        s.box(w - 0.008, h - 0.008, 0.02, cx, y + 0.004, z, paint(css, 0.3));
        [-1, 1].forEach(function (k) { s.box(0.055, h - 0.01, 0.01, cx + k * (w / 2 - 0.033), y + 0.005, z + 0.014, paint(css, 0.3)); });
        [y + 0.005, y + h - 0.06].forEach(function (yy) { if (h > 0.2) s.box(w - 0.12, 0.055, 0.01, cx, yy, z + 0.014, paint(css, 0.3)); });
        if (handle === 'v') s.box(0.012, 0.15, 0.024, cx + w / 2 - 0.035, y + (z < 0.45 ? 0.05 : h - 0.2), z + 0.03, pull);
        else s.box(0.15, 0.012, 0.024, cx, y + h - 0.075 * Math.min(1, h * 2), z + 0.03, pull);
      }
      function slab(a, b) {
        if (b - a < 0.02) return;
        s.box(b - a, 0.035, D + 0.04, (a + b) / 2, H, D / 2 + 0.02, { map: 'stone', css: top, gloss: 0.7, r: 0.008, seg: 0.2 });
      }
      var from = x;
      run.forEach(function (m, i) {
        var w = width(m), c = x + w / 2;
        if (m === 'fridge') {
          slab(from, x); from = x + w;
          s.box(w - 0.03, 1.8, 0.62, c, 0.03, 0.32, mix(metal('#c2c6c8'), { r: 0.015 }));
          s.box(w - 0.04, 1.12, 0.05, c, 0.69, 0.655, mix(metal('#cdd1d3'), { r: 0.015 }));
          s.box(w - 0.04, 0.62, 0.05, c, 0.06, 0.655, mix(metal('#cdd1d3'), { r: 0.015 }));
          s.box(0.022, 0.6, 0.03, c - w / 2 + 0.08, 0.8, 0.705, metal('#8b8f92'));
          s.box(0.022, 0.3, 0.03, c - w / 2 + 0.08, 0.33, 0.705, metal('#8b8f92'));
          s.pic(0.12, 0.15, c + 0.12, 1.5, 0.6815, 'photo', { rz: 0.06 });
          s.pic(0.13, 0.13, c - 0.05, 1.34, 0.6815, 'cover', { rz: -0.08 });
          s.box(w, 0.36, 0.55, c, 1.9, 0.29, paint(css, 0.3));
          front(c, 1.9, w, 0.36, 0.575, 'h');
        } else if (m === 'stove') {
          slab(from, x); from = x + w;
          s.box(w - 0.01, H, D - 0.02, c, 0.02, D / 2, metal('#a9adb0'));
          s.box(w - 0.02, 0.02, D + 0.02, c, H + 0.018, D / 2 + 0.01, paint(BLACK, 0.8));
          s.pic(w - 0.05, D - 0.06, c, H + 0.0395, D / 2 + 0.01, 'burners', { rx: -PI / 2, gloss: 0.7 });
          s.box(w - 0.03, 0.5, 0.03, c, 0.2, D + 0.005, metal('#9fa3a6'));
          s.pic(w - 0.14, 0.32, c, 0.44, D + 0.0215, 'oven', { gloss: 0.8 });
          s.box(w - 0.12, 0.018, 0.03, c, 0.65, D + 0.045, metal());
          for (var k = 0; k < 5; k++) s.add(fromThree(new THREE.CylinderGeometry(0.018, 0.02, 0.03, 12)), c - 0.2 + k * 0.1, 0.79, D + 0.012, mix(paint(BLACK, 0.5), { rx: PI / 2 }));
          s.lathe([[0, 0], [0.095, 0], [0.1, 0.1], [0.094, 0.1], [0.09, 0.01], [0, 0.01]], c - 0.13, H + 0.04, 0.2, metal('#8f3b32'));
          s.box(0.02, 0.012, 0.17, c - 0.13, H + 0.11, 0.38, paint(BLACK));
          /* hood */
          if (o.hood !== false) {
            s.box(w, 0.07, 0.46, c, 1.55, 0.24, metal());
            s.box(0.26, 0.92, 0.26, c, 1.62, 0.15, metal());
          }
        } else {
          s.box(w, H - 0.1, D - 0.03, c, 0.1, (D - 0.03) / 2, paint(css, 0.2));
          s.box(w, 0.1, D - 0.1, c, 0, (D - 0.1) / 2, paint('#3a3835', 0));
          if (m === 'drawers') [0.1, 0.42, 0.66].forEach(function (y, j) { front(c, y, w, [0.32, 0.24, 0.2][j], D - 0.02, 'h'); });
          else if (m === 'washer') {
            s.box(w - 0.01, H - 0.11, 0.025, c, 0.105, D - 0.015, metal('#c2c6c8'));
            s.box(w - 0.12, 0.018, 0.03, c, 0.72, D + 0.02, metal());
          } else if (m === 'half') front(c, 0.1, w, H - 0.1, D - 0.02, 'v');
          else { front(c, 0.66, w, 0.2, D - 0.02, 'h'); front(c - w / 4, 0.1, w / 2, 0.56, D - 0.02, 'v'); front(c + w / 4, 0.1, w / 2, 0.56, D - 0.02, 'v'); }
          if (m === 'sink') {
            slab(from, x + 0.06); slab(x + w - 0.06, x + w); from = x + w;
            s.box(w - 0.12, 0.035, 0.1, c, H, 0.05, { map: 'stone', css: top, gloss: 0.7 });
            s.box(w - 0.12, 0.035, 0.12, c, H, D - 0.02, { map: 'stone', css: top, gloss: 0.7 });
            s.box(w - 0.12, 0.012, 0.44, c, H - 0.15, 0.32, metal());
            [-1, 1].forEach(function (k) { s.box(0.012, 0.17, 0.44, c + k * (w / 2 - 0.066), H - 0.15, 0.32, metal()); });
            [0.1, 0.54].forEach(function (z) { s.box(w - 0.12, 0.17, 0.012, c, H - 0.15, z, metal()); });
            s.cyl(0.02, 0.016, 0.26, c, H + 0.03, 0.06, metal());
            s.add(fromThree(new THREE.TorusGeometry(0.075, 0.012, 8, 14, PI)), c, H + 0.29, 0.135, mix(metal(), { ry: PI / 2 }));
            s.cyl(0.012, 0.012, 0.05, c, H + 0.245, 0.21, metal());
            s.cyl(0.026, 0.022, 0.15, c + 0.2, H + 0.035, 0.07, paint('#7fa58c', 0.7));
          }
          /* wall cupboards, where no window is in the way */
          if (o.upper !== false && !(o.gap || []).some(function (g) { return c > g[0] - w / 2 && c < g[1] + w / 2; })) {
            s.box(w, 0.68, 0.32, c, 1.48, 0.165, paint(css, 0.2));
            if (w < 0.4) front(c, 1.48, w, 0.68, 0.33, 'v');
            else { front(c - w / 4, 1.48, w / 2, 0.68, 0.33, 'v'); front(c + w / 4, 1.48, w / 2, 0.68, 0.33, 'v'); }
          }
        }
        x += w;
      });
      slab(from, x);
      /* small tiles behind the worktop, lower under the window */
      var tx = -total / 2;
      run.forEach(function (m) {
        var w = width(m), c = tx + w / 2;
        tx += w;
        if (m === 'fridge') return;
        var under = (o.gap || []).some(function (g) { return c > g[0] - w / 2 && c < g[1] + w / 2; });
        s.box(w, under ? 0.2 : 0.59, 0.012, c, H + 0.035, 0.006, { map: 'tiles', css: o.tile || '#e8e6df', gloss: 0.7, seg: 0.15, noShadow: true, r: 0.001, fine: 2.5 });
      });
      var t = H + 0.035;
      (o.things || []).forEach(function (a) { F[a[0]](s, a[1], t, a[2] || 0.22, a[3]); });
      s.solid(total, D + 0.06, 0.9, 0, D / 2);
    },
    island: function (s, o) {
      var w = o.w || 1.4, css = o.css || '#41565c';
      s.box(w, 0.86, 0.6, 0, 0, 0, mix(paint(css, 0.2), { seg: 0.25 }));
      s.box(w + 0.1, 0.035, 0.86, 0, 0.86, 0.1, { map: 'stone', css: o.top || '#d9d5cc', gloss: 0.7, r: 0.01, seg: 0.2 });
      [-1, 0, 1].forEach(function (k) { s.box(w / 3 - 0.05, 0.62, 0.012, k * w / 3, 0.14, -0.304, paint(css, 0.35)); s.box(w / 3 - 0.05, 0.62, 0.012, k * w / 3, 0.14, 0.304, paint(css, 0.35)); });
      F.fruit(s, 0.3, 0.895, 0.05);
      F.board(s, -0.3, 0.895, 0);
      [-0.38, 0.38].forEach(function (x) {
        s.at(x, 0, 0.62, PI, function () {
          s.cyl(0.17, 0.17, 0.045, 0, 0.62, 0, mix(wood(OAK), { sides: 20 }));
          for (var i = 0; i < 4; i++) { var a = PI / 4 + i * PI / 2; s.add(roundBox(0.03, 0.63, 0.03, 0.006), Math.cos(a) * 0.14, 0.31, Math.sin(a) * 0.14, mix(wood(OAK), { rx: Math.sin(a) * -0.09, rz: Math.cos(a) * 0.09 })); }
          s.add(fromThree(new THREE.TorusGeometry(0.15, 0.009, 6, 20)), 0, 0.24, 0, mix(metal(), { rx: PI / 2 }));
        });
      });
      s.solid(w + 0.1, 0.9, 0.9, 0, 0.1);
    },
    kettle: function (s, x, y, z) {
      s.lathe([[0, 0], [0.08, 0], [0.085, 0.03], [0.062, 0.17], [0.03, 0.195], [0.012, 0.215], [0, 0.215]], x, y, z, metal('#c9ccce'));
      s.add(fromThree(new THREE.TorusGeometry(0.06, 0.01, 6, 12, PI)), x + 0.075, y + 0.1, z, mix(paint(BLACK), { rz: -PI / 2 }));
      s.add(roundBox(0.07, 0.025, 0.03, 0.006), x - 0.085, y + 0.14, z, mix(metal('#c9ccce'), { rz: -0.6 }));
    },
    toaster: function (s, x, y, z, css) {
      s.box(0.28, 0.18, 0.17, x, y + 0.01, z, mix(paint(css || '#a83f36', 0.7), { r: 0.035 }));
      [-0.03, 0.03].forEach(function (k) { s.box(0.2, 0.004, 0.025, x, y + 0.188, z + k, paint(BLACK)); });
    },
    knives: function (s, x, y, z) {
      s.add(roundBox(0.1, 0.2, 0.13, 0.008), x, y + 0.11, z, mix(wood(WALNUT), { rx: -0.25 }));
      for (var i = 0; i < 5; i++) s.add(roundBox(0.013, 0.09, 0.02, 0.004), x - 0.035 + (i % 3) * 0.035, y + 0.24, z - 0.06 + (i > 2 ? 0.05 : 0), mix(paint(BLACK), { rx: -0.25 }));
    },
    board: function (s, x, y, z) {
      s.box(0.36, 0.02, 0.24, x, y, z, mix(wood(OAK), { r: 0.008 }));
      s.add(roundBox(0.24, 0.09, 0.1, 0.04), x - 0.03, y + 0.065, z, { map: 'plaster', css: '#b9793c' });
      [0, 1].forEach(function (i) { s.add(roundBox(0.012, 0.085, 0.095, 0.004), x + 0.11 + i * 0.025, y + 0.055 - i * 0.02, z, { map: 'plaster', css: '#e4c592', rz: 0.4 + i * 0.6 }); });
    },
    fruit: function (s, x, y, z) {
      s.lathe([[0, 0], [0.06, 0], [0.15, 0.075], [0.142, 0.075], [0.055, 0.014], [0, 0.014]], x, y, z, wood(WALNUT));
      ['#b93a2e', '#d9932f', '#7f9f3c', '#c8452f', '#dba53a', '#8aa843', '#c43b30'].forEach(function (c, i) {
        s.ball(0.038, x + (i < 6 ? Math.cos(i * 1.05) * 0.065 : 0), y + (i < 6 ? 0.075 : 0.12), z + (i < 6 ? Math.sin(i * 1.05) * 0.065 : 0), paint(c, 0.5));
      });
    },
    jars: function (s, x, y, z) {
      ['#cda36a', '#7a5236', '#e5dcc8'].forEach(function (c, i) {
        s.cyl(0.048, 0.048, 0.13 + i * 0.03, x + i * 0.12, y, z - 0.05, paint(c, 0.6));
        s.cyl(0.05, 0.05, 0.02, x + i * 0.12, y + 0.13 + i * 0.03, z - 0.05, wood(OAK));
      });
    },
    microwave: function (s, x, y, z) {
      s.valuable('electronics', 'Microwave', function () {
        s.box(0.48, 0.28, 0.34, x, y + 0.01, z, metal('#c2c6c8'));
        s.box(0.32, 0.21, 0.01, x - 0.06, y + 0.045, z + 0.172, paint('#111317', 0.9));
        s.box(0.09, 0.21, 0.01, x + 0.17, y + 0.045, z + 0.172, paint('#2a2c30', 0.6));
      });
    },
    bed: function (s, o) {
      var w = o.w || 1.6, L = 2.05, css = o.css || WALNUT, q = o.quilt || '#7d93a3';
      s.box(w + 0.1, 1.02, 0.06, 0, 0, 0.04, mix(wood(css), { r: 0.015, seg: 0.25 }));
      if (o.soft) s.box(w + 0.02, 0.5, 0.08, 0, 0.5, 0.09, cloth(o.soft, 0.035, 0.012));
      s.box(w + 0.06, 0.16, L, 0, 0.14, 0.06 + L / 2, wood(css));
      [-1, 1].forEach(function (a) { [0.15, L - 0.05].forEach(function (z) { s.box(0.07, 0.14, 0.07, a * (w / 2 - 0.06), 0, z, wood(css)); }); });
      /* A footprint needs several vertices across it. Keep the bedding
         together in the fabric batch, separate from the headboard. */
      var first = s.parts.length;
      function bedding(css, r, puff) { return mix(cloth(css, r, puff), { seg: 0.09 }); }
      s.box(w, 0.24, L - 0.04, 0, 0.3, 0.08 + L / 2, bedding('#f1eee7', 0.06));
      /* the quilt hangs over the sides and foot */
      s.box(w + 0.09, 0.2, L * 0.66, 0, 0.375, 0.13 + L * 0.665, bedding(q, 0.07, 0.03));
      s.box(w + 0.1, 0.035, 0.26, 0, 0.555, 0.13 + L * 0.36, bedding('#f4f1ea', 0.015, 0.012));
      s.box(w + 0.11, 0.03, 0.5, 0, 0.575, L * 0.83, bedding(o.throw || '#c9a26a', 0.012, 0.012));
      [-1, 1].forEach(function (a) {
        if (w < 1.2 && a > 0) return;
        var x = w < 1.2 ? 0 : a * w / 4;
        s.add(roundBox(w < 1.2 ? w * 0.75 : w / 2 - 0.08, 0.15, 0.44, 0.06, 0.05), x, 0.62, 0.34, mix(cloth('#f6f4ee'), { rx: 0.3 }));
        s.add(roundBox(w < 1.2 ? w * 0.6 : w / 2 - 0.2, 0.11, 0.34, 0.05, 0.05), x, 0.76, 0.365, mix(cloth(o.pillow || q), { rx: 0.35 }));
      });
      s.solid(w + 0.1, L + 0.1, 0.6, 0, L / 2 + 0.05);
      s.support(w, L - 0.04, 0.575, 0, 0.08 + L / 2);     /* the quilt */
      var bed = s.supports[s.supports.length - 1];
      bed.collider = s.colliders[s.colliders.length - 1];
      for (var i = first; i < s.parts.length; i++) s.parts[i].bedding = bed;
    },
    nightstand: function (s, o) {
      var css = o.css || WALNUT;
      s.box(0.46, 0.42, 0.38, 0, 0.12, 0.2, mix(wood(css), { r: 0.01 }));
      [0.14, 0.34].forEach(function (y) { s.box(0.42, 0.185, 0.014, 0, y, 0.394, wood(css)); s.ball(0.012, 0, y + 0.09, 0.41, metal(BRASS)); });
      [-1, 1].forEach(function (a) { [0.05, 0.35].forEach(function (z) { s.box(0.035, 0.12, 0.035, a * 0.19, 0, z, wood(css)); }); });
      F.tableLamp(s, -0.08, 0.54, 0.17, o.lamp);
      if (o.item === 'phone') s.valuable('electronics', 'Phone', function () { s.box(0.075, 0.009, 0.15, 0.13, 0.54, 0.24, mix(paint('#17181b', 0.9), { r: 0.004 })); });
      else { s.box(0.14, 0.03, 0.2, 0.12, 0.54, 0.23, paint('#8c3b36')); s.box(0.135, 0.002, 0.195, 0.12, 0.57, 0.23, paint('#a3483f', 0.4)); }
      s.solid(0.46, 0.4, 0.55, 0, 0.2);
    },
    wardrobe: function (s, o) {
      var w = o.w || 1.3, h = 2.08, css = o.css || WALNUT, n = Math.round(w / 0.48);
      s.box(w, h, 0.56, 0, 0, 0.3, mix(wood(css), { seg: 0.3 }));
      s.box(w + 0.05, 0.05, 0.62, 0, h, 0.31, mix(wood(css), { r: 0.012 }));
      for (var i = 0; i < n; i++) {
        var dw = w / n, x = -w / 2 + dw * (i + 0.5);
        s.box(dw - 0.012, h - 0.14, 0.02, x, 0.1, 0.59, wood(css));
        [[0.18, 0.72], [0.98, 0.98]].forEach(function (r) { s.box(dw - 0.15, r[1], 0.012, x, r[0], 0.604, mix(wood(css), { r: 0.006 })); });
        s.box(0.014, 0.16, 0.026, x + (i % 2 ? -1 : 1) * (dw / 2 - 0.04), 0.98, 0.62, metal(BRASS));
      }
      s.box(0.46, 0.22, 0.34, -w / 4, h + 0.05, 0.3, mix(cloth('#a78c66', 0.02), {}));
      s.solid(w, 0.62, h, 0, 0.31);
    },
    dresser: function (s, o) {
      var w = o.w || 1.2, css = o.css || WALNUT;
      s.box(w, 0.68, 0.44, 0, 0.1, 0.23, mix(wood(css), { r: 0.01 }));
      s.box(w + 0.04, 0.03, 0.48, 0, 0.78, 0.24, mix(wood(css, 0.5), { r: 0.01 }));
      [-1, 1].forEach(function (a) {
        [0.12, 0.34, 0.56].forEach(function (y) {
          s.box(w / 2 - 0.03, 0.205, 0.016, a * w / 4, y, 0.458, mix(wood(css), { r: 0.006 }));
          [-0.12, 0.12].forEach(function (k) { s.ball(0.013, a * w / 4 + k, y + 0.105, 0.476, metal(BRASS)); });
        });
        [0.05, 0.4].forEach(function (z) { s.box(0.05, 0.1, 0.05, a * (w / 2 - 0.05), 0, z, wood(css)); });
      });
      F.mirror(s, 0, 1.42, 0.02, 0.78, 0.96, css);
      /* boxRight puts the box at the other end */
      var side = o.boxRight ? -1 : 1, boxX = -side * w / 4;
      s.valuable('jewellery', 'Jewellery box', function () {
        s.box(0.24, 0.08, 0.16, boxX, 0.81, 0.24, mix(wood('#7a2f2c', 0.8), { r: 0.008 }));
        s.box(0.22, 0.012, 0.14, boxX, 0.878, 0.24, cloth('#5a1f33', 0.003));
        s.add(roundBox(0.24, 0.03, 0.16, 0.008), boxX, 0.955, 0.155, mix(wood('#7a2f2c', 0.8), { rx: 1.25 }));
        [0, 1, 2, 3].forEach(function (i) { s.add(fromThree(new THREE.TorusGeometry(0.011 + i * 0.002, 0.0025, 6, 14)), boxX - 0.07 + i * 0.047, 0.897, 0.23 + (i % 2) * 0.03, mix(metal(i % 2 ? '#e0e4ea' : '#e2b23f'), { rx: PI / 2 - 0.3 })); });
        for (i = 0; i < 13; i++) s.ball(0.0075, boxX - 0.09 + i * 0.015, 0.893, 0.285 + Math.sin(i * 0.52) * 0.012, paint('#f5efe4', 0.9));
        var i;
      });
      F.photo(s, -boxX, 0.81, 0.2, 0.2);
      F.vase(s, -boxX + side * 0.2, 0.81, 0.24, '#c9d3cf', 0.7);
      [0, 1].forEach(function (i) { s.cyl(0.022, 0.018, 0.08 + i * 0.03, side * (0.02 + i * 0.07), 0.81, 0.3, paint(i ? '#c58f7d' : '#8fb0b8', 0.9)); });
      s.solid(w, 0.48, 0.82, 0, 0.24);
    },
    mirror: function (s, x, y, z, w, h, css) {
      s.box(w + 0.08, h + 0.08, 0.025, x, y - h / 2 - 0.04, z, mix(css === 'steel' ? metal() : wood(css), { r: 0.01 }));
      s.pic(w, h, x, y, z + 0.0145, 'mirror', { gloss: 1 });
    },
    photo: function (s, x, y, z, size) {
      s.add(roundBox(size * 0.8, size, 0.014, 0.004), x, y + size / 2, z, mix(wood(BLACK), { rx: -0.2 }));
      s.pic(size * 0.7, size * 0.9, x, y + size / 2 + 0.002, z + 0.0085, 'photo', { rx: -0.2 });
    },
    desk: function (s, o) {
      var w = o.w || 1.4, css = o.css || OAK;
      s.box(w, 0.035, 0.68, 0, 0.71, 0.36, mix(wood(css, 0.5), { r: 0.01, seg: 0.2 }));
      s.box(0.4, 0.6, 0.6, w / 2 - 0.22, 0.1, 0.35, paint(o.body || WHITE));
      [0.12, 0.32, 0.52].forEach(function (y) { s.box(0.38, 0.185, 0.014, w / 2 - 0.22, y, 0.655, paint(o.body || WHITE)); s.box(0.12, 0.012, 0.02, w / 2 - 0.22, y + 0.13, 0.67, metal()); });
      [0.06, 0.64].forEach(function (z) { s.box(0.045, 0.71, 0.045, -w / 2 + 0.05, 0, z, wood(css)); });
      s.box(w - 0.5, 0.25, 0.015, -0.2, 0.44, 0.04, wood(css));
      s.valuable('laptop', 'Laptop', function () {
        s.box(0.34, 0.014, 0.235, -0.12, 0.747, 0.42, mix(metal('#a7abaf'), { r: 0.005 }));
        s.box(0.29, 0.002, 0.1, -0.12, 0.7612, 0.385, paint('#25272a', 0.2));
        s.add(roundBox(0.34, 0.225, 0.009, 0.004), -0.12, 0.863, 0.265, mix(metal('#a7abaf'), { rx: -0.32 }));
        s.pic(0.325, 0.205, -0.12, 0.8645, 0.2705, 'laptop', { rx: -0.32, glow: 0.9 });
      });
      F.tableLamp(s, -w / 2 + 0.2, 0.745, 0.2, '#4c5a56');
      s.box(0.21, 0.012, 0.29, 0.22, 0.745, 0.4, mix(paint('#f3f1ea', 0), { ry: 0.15 }));
      F.mug(s, 0.42, 0.745, 0.25, '#3e5c74');
      F.mug(s, 0.55, 0.745, 0.14, '#c4b48f');
      for (var i = 0; i < 4; i++) s.add(roundBox(0.007, 0.16, 0.007, 0.002), 0.54 + i * 0.012, 0.84, 0.14, mix(paint(pick(['#d9a13c', '#2f5b88', '#a33d33', '#2c2c2c'])), { rz: -0.2 + i * 0.13, noShadow: true }));
      s.at(-0.12, 0, 0.98, PI, function () { F.officeChair(s, o); });
      s.solid(w, 0.7, 0.75, 0, 0.35);
    },
    officeChair: function (s, o) {
      var css = o.seat || '#33383d', i;
      for (i = 0; i < 5; i++) { var a = i * PI * 0.4; s.add(roundBox(0.29, 0.03, 0.04, 0.01), Math.cos(a) * 0.14, 0.085, Math.sin(a) * 0.14, mix(paint(BLACK), { ry: -a })); s.ball(0.03, Math.cos(a) * 0.27, 0.03, Math.sin(a) * 0.27, paint(BLACK)); }
      s.cyl(0.025, 0.025, 0.33, 0, 0.1, 0, metal());
      s.box(0.5, 0.09, 0.48, 0, 0.43, 0.02, cloth(css, 0.04, 0.015));
      s.add(roundBox(0.46, 0.56, 0.08, 0.035, 0.015), 0, 0.84, -0.22, mix(cloth(css), { rx: -0.13 }));
      s.box(0.06, 0.3, 0.03, 0, 0.46, -0.25, paint(BLACK));
      [-1, 1].forEach(function (k) { s.box(0.05, 0.03, 0.28, k * 0.27, 0.66, 0, mix(paint(BLACK), { r: 0.012 })); s.box(0.03, 0.2, 0.05, k * 0.27, 0.47, -0.02, paint(BLACK)); });
      s.solid(0.5, 0.5, 0.95, 0, 0);
    },
    toilet: function (s) {
      var W = paint('#f7f7f4', 0.8);
      s.box(0.4, 0.36, 0.18, 0, 0.4, 0.1, mix(W, { r: 0.03 }));
      s.box(0.42, 0.035, 0.2, 0, 0.76, 0.1, mix(W, { r: 0.014 }));
      s.cyl(0.02, 0.02, 0.01, 0, 0.795, 0.1, metal());
      var bowl = new THREE.CylinderGeometry(0.2, 0.12, 0.38, 24); bowl.scale(0.92, 1, 1.25);
      s.add(fromThree(bowl), 0, 0.19, 0.4, W);
      var seat = new THREE.CylinderGeometry(0.205, 0.2, 0.035, 24); seat.scale(0.95, 1, 1.25);
      s.add(fromThree(seat), 0, 0.4, 0.4, W);
      s.solid(0.42, 0.68, 0.8, 0, 0.34);
    },
    vanity: function (s, o) {
      var w = o.w || 0.9;
      s.box(w, 0.62, 0.46, 0, 0.18, 0.24, paint(o.css || '#4d6470', 0.3));
      [-1, 1].forEach(function (k) { s.box(w / 2 - 0.02, 0.56, 0.018, k * w / 4, 0.21, 0.476, mix(paint(o.css || '#4d6470', 0.3), { r: 0.006 })); s.box(0.012, 0.13, 0.022, k * 0.05, 0.56, 0.495, metal()); s.box(0.05, 0.18, 0.05, k * (w / 2 - 0.05), 0, 0.42, paint(o.css || '#4d6470')); });
      s.box(w + 0.03, 0.03, 0.5, 0, 0.8, 0.255, { map: 'stone', css: '#e6e3dc', gloss: 0.8, r: 0.008 });
      s.lathe([[0, 0.02], [0.1, 0.025], [0.17, 0.11], [0.19, 0.12], [0.2, 0.11], [0.12, 0], [0, 0]], 0, 0.834, 0.27, paint('#fbfbf8', 0.9));
      s.cyl(0.018, 0.014, 0.2, 0, 0.83, 0.05, metal());
      s.box(0.022, 0.018, 0.14, 0, 1.02, 0.11, metal());
      s.cyl(0.03, 0.026, 0.12, w / 2 - 0.1, 0.83, 0.2, paint('#d5a18c', 0.7));
      s.cyl(0.035, 0.035, 0.09, -w / 2 + 0.1, 0.83, 0.2, paint('#e9f0ee', 0.8));
      [0, 1].forEach(function (i) { s.add(roundBox(0.009, 0.17, 0.009, 0.003), -w / 2 + 0.09 + i * 0.02, 0.95, 0.2, mix(paint(i ? '#3f86b8' : '#d15a4c'), { rz: i ? -0.2 : 0.2, noShadow: true })); });
      F.mirror(s, 0, 1.6, 0.02, w * 0.85, 0.8, 'steel');
      s.box(0.5, 0.05, 0.07, 0, 2.08, 0.05, { css: '#fff3dc', glow: 1.15, r: 0.02 });
      s.at(0, 0, 0.3, 0, function () { lampAt(s, 2.05, 0.5); });
      s.solid(w, 0.5, 0.85, 0, 0.25);
    },
    tub: function (s, o) {
      var L = o.w || 1.65, W = paint('#fafaf7', 0.9);
      s.box(L, 0.54, 0.07, 0, 0, 0.7, mix(W, { r: 0.03, seg: 0.25 })); s.box(L, 0.54, 0.05, 0, 0, 0.03, mix(W, { r: 0.02 }));
      [-1, 1].forEach(function (k) { s.box(0.08, 0.54, 0.7, k * (L / 2 - 0.04), 0, 0.37, mix(W, { r: 0.03 })); });
      s.box(L - 0.1, 0.05, 0.64, 0, 0.12, 0.37, mix(W, { seg: 0.2 }));
      /* taps and shower on the wall at one end, the curtain drawn to the other */
      var e = o.flip ? 1 : -1, W0 = e * (L / 2 - 0.02);
      s.box(0.022, 1.2, 0.022, W0, 0.95, 0.37, metal());
      s.box(0.2, 0.02, 0.02, W0 - e * 0.1, 2.14, 0.37, metal());
      s.add(fromThree(new THREE.CylinderGeometry(0.035, 0.11, 0.05, 22)), W0 - e * 0.22, 2.1, 0.37, mix(metal(), { rz: -e * 0.25 }));
      s.box(0.05, 0.05, 0.26, W0, 0.93, 0.37, metal());
      [-1, 1].forEach(function (k) { s.ball(0.035, W0, 0.955, 0.37 + k * 0.15, metal()); });
      s.box(0.15, 0.03, 0.045, W0 - e * 0.08, 0.76, 0.37, metal());
      s.box(L, 0.022, 0.022, 0, 2.02, 0.79, metal());
      F.drape(s, -e * (L / 2 - 0.27), 0.25, 0.79, 0.5, 1.76, o.curtain || '#e9efee', 0);
      s.solid(L, 0.76, 0.55, 0, 0.38);
    },
    towels: function (s, o) {
      s.box(0.6, 0.018, 0.018, 0, 1.3, 0.08, metal());
      [-1, 1].forEach(function (k) { s.box(0.018, 0.018, 0.08, k * 0.29, 1.3, 0.04, metal()); });
      s.box(0.42, 0.58, 0.022, 0.02, 0.74, 0.096, cloth(o.css || '#b7685a', 0.01, 0.006)); s.box(0.42, 0.4, 0.018, 0.02, 0.92, 0.055, cloth(o.css || '#b7685a', 0.008));
    },
    /* hanging cloth with folds, w wide and h high from y up */
    curtain: function (s, o) {
      F.drape(s, 0, 0, 0, 0.34, 1, o.css, 0);
    },
    drape: function (s, x, y, z, w, h, css, shiftZ) {
      var g = { pos: [], nor: [], uv: [], idx: [] }, n = Math.max(12, Math.round(w * 46)), rows = 6, i, j;
      for (j = 0; j <= rows; j++) for (i = 0; i <= n; i++) {
        var u = i / n, a = u * w * 46, depth = 0.022 + 0.01 * (1 - j / rows);
        g.pos.push((u - 0.5) * w, j / rows * h, Math.sin(a) * depth + Math.sin(a * 0.43 + 1) * 0.008);
        var nx = -Math.cos(a) * 0.85; g.nor.push(nx, 0, Math.sqrt(1 - nx * nx)); g.uv.push(u * w * 1.4, j / rows * h);
      }
      for (j = 0; j < rows; j++) for (i = 0; i < n; i++) { var b = j * (n + 1) + i; g.idx.push(b, b + 1, b + n + 2, b, b + n + 2, b + n + 1, b, b + n + 2, b + 1, b, b + n + 1, b + n + 2); }
      s.add(g, x, y, z + (shiftZ || 0), { map: 'fabric', css: css, noShadow: true });
    },
    picture: function (s, o) {
      var w = o.w || 0.9, h = o.h || 0.66, y = o.y || 1.55;
      s.box(w + 0.07, h + 0.07, 0.028, 0, y - h / 2 - 0.035, 0.016, mix(wood(o.css || BLACK), { r: 0.006, noShadow: true }));
      s.box(w, h, 0.004, 0, y - h / 2, 0.031, paint('#f6f3ea', 0));
      s.pic(w - (o.art === 'photo' ? 0 : 0.1), h - (o.art === 'photo' ? 0 : 0.1), 0, y, 0.0345, o.art || 'landscape', { gloss: 0.4 });
    },
    clock: function (s, o) {
      s.add(fromThree(new THREE.CylinderGeometry(0.17, 0.17, 0.03, 32)), 0, o.y || 1.95, 0.02, mix(paint(BLACK, 0.5), { rx: PI / 2 }));
      var g = fromThree(new THREE.CircleGeometry(0.152, 32));
      s.add(g, 0, o.y || 1.95, 0.0365, { map: 'art', art: 'clock', noShadow: true, gloss: 0.4 });
    },
    fireplace: function (s, o) {
      var B = { map: 'tiles', css: '#8f5b48', gloss: 0.05, seg: 0.2 };
      [-1, 1].forEach(function (k) { s.box(0.3, 0.82, 0.3, k * 0.5, 0, 0.15, B); });
      s.box(1.3, 0.3, 0.3, 0, 0.8, 0.15, B);
      /* sooty firebox with a grate, and the chimney breast above */
      s.box(0.7, 0.8, 0.02, 0, 0, 0.0, { map: 'tiles', css: '#4a3c35', fine: 2.5 });
      [-1, 1].forEach(function (k) { s.box(0.012, 0.8, 0.28, k * 0.345, 0, 0.14, { map: 'tiles', css: '#574439', fine: 2.5 }); });
      s.box(1.1, CEIL - 1.17, 0.12, 0, 1.17, 0.06, { map: 'plaster', css: o.wall || '#e4dcc8', r: 0.004 });
      for (var b = 0; b < 7; b++) s.box(0.014, 0.014, 0.24, -0.24 + b * 0.08, 0.13, 0.17, metal('#3a3a3c'));
      [-1, 1].forEach(function (k) { s.box(0.02, 0.24, 0.02, k * 0.26, 0.05, 0.29, metal('#3a3a3c')); });
      s.box(0.54, 0.014, 0.014, 0, 0.2, 0.29, metal('#3a3a3c'));
      s.box(1.5, 0.05, 0.55, 0, 0, 0.3, { map: 'stone', css: '#6d6a66', r: 0.01, seg: 0.2 });
      s.box(1.55, 0.07, 0.38, 0, 1.1, 0.19, mix(wood(o.css || WALNUT, 0.5), { r: 0.012 }));
      [-0.12, 0, 0.12].forEach(function (x, i) { s.add(fromThree(new THREE.CylinderGeometry(0.05, 0.05, 0.42, 10)), 0, 0.2 + (i === 1 ? 0.08 : 0), 0.17 + x * 0.6, mix(wood('#6a4a35', 0), { rz: PI / 2, ry: x })); });
      F.photo(s, -0.45, 1.17, 0.17, 0.22);
      F.vase(s, 0.5, 1.17, 0.18, '#44605c', 1.1);
      s.cyl(0.03, 0.028, 0.16, 0.28, 1.17, 0.2, paint('#f0e6cf', 0.1));
      s.solid(1.5, 0.56, 1.1, 0, 0.28);
    },
    entry: function (s, o) {                 /* narrow table with keys and post */
      var css = o.css || OAK;
      s.box(0.9, 0.035, 0.3, 0, 0.78, 0.16, mix(wood(css, 0.5), { r: 0.01 }));
      s.box(0.84, 0.11, 0.25, 0, 0.67, 0.16, wood(css));
      [-1, 1].forEach(function (a) { [0.05, 0.27].forEach(function (z) { s.box(0.035, 0.78, 0.035, a * 0.41, 0, z, wood(css)); }); });
      s.lathe([[0, 0], [0.04, 0], [0.09, 0.045], [0.084, 0.045], [0.035, 0.008], [0, 0.008]], 0.28, 0.815, 0.17, paint('#3e6a70', 0.7));
      s.valuable('cash', 'Cash', function () {
        [0, 1, 2].forEach(function (i) { s.box(0.16, 0.012, 0.075, -0.04 + i * 0.012, 0.815 + i * 0.012, 0.2, mix(paint('#8fae86', 0), { ry: 0.2 - i * 0.12, r: 0.001 })); });
        s.pic(0.158, 0.073, -0.016, 0.8515, 0.2, 'cash', { rx: -PI / 2, rz: 0 });
      });
      F.tableLamp(s, -0.3, 0.815, 0.15, '#b9643f');
      s.solid(0.9, 0.32, 0.8, 0, 0.16);
    },
    coats: function (s) {
      s.box(0.8, 0.1, 0.02, 0, 1.62, 0.012, wood(OAK));
      ['#38465a', '#9c7a4c', '#6c2f33'].forEach(function (c, i) {
        var x = -0.26 + i * 0.26;
        s.box(0.015, 0.02, 0.07, x, 1.65, 0.05, metal(BLACK));
        if (i === 2) { s.box(0.24, 0.03, 0.03, x, 1.6, 0.08, cloth(c, 0.012)); F.drape(s, x, 0.98, 0.07, 0.17, 0.62, c, 0); return; }
        s.add(roundBox(0.38, 0.86, 0.13, 0.055, 0.02), x, 1.2, 0.1, cloth(c));
        [-1, 1].forEach(function (k) { s.add(roundBox(0.1, 0.62, 0.1, 0.045), x + k * 0.19, 1.24, 0.12, mix(cloth(c), { rz: k * 0.09 })); });
      });
    },
    shoes: function (s) {
      [['#e9e6df', 0], ['#5b3c28', 0.27], ['#2b2d31', 0.52]].forEach(function (p) {
        [0, 0.11].forEach(function (dx) {
          s.add(roundBox(0.085, 0.05, 0.26, 0.022), p[1] - 0.3 + dx, 0.03, 0.17, paint(p[0], 0.2));
          s.add(roundBox(0.08, 0.07, 0.13, 0.03), p[1] - 0.3 + dx, 0.075, 0.11, paint(p[0], 0.2));
        });
      });
    },
    umbrellas: function (s) {
      s.cyl(0.085, 0.11, 0.48, 0, 0, 0.13, mix(metal('#3b3f45'), { open: true }));
      [['#2e4a66', -0.035, 0.1], ['#8d3f33', 0.035, -0.12]].forEach(function (u) {
        s.add(roundBox(0.055, 0.62, 0.055, 0.025), u[1], 0.42, 0.13, mix(cloth(u[0]), { rz: u[2] }));
        s.cyl(0.011, 0.011, 0.2, u[1] - u[2] * 0.36, 0.7, 0.13, mix(wood(WALNUT), { rz: u[2] }));
        s.ball(0.022, u[1] - u[2] * 0.47, 0.9, 0.13, wood(WALNUT));
      });
      s.solid(0.22, 0.22, 0.5, 0, 0.13);
    },
    radio: function (s, x, y, z) {
      s.valuable('electronics', 'Radio', function () {
        s.box(0.3, 0.16, 0.12, x, y, z, mix(wood(WALNUT, 0.6), { r: 0.02 }));
        s.pic(0.26, 0.12, x, y + 0.08, z + 0.0615, 'radio');
      });
    },
    basket: function (s, o) {
      s.cyl(0.17, 0.21, 0.36, 0, 0, 0.22, { map: 'fabric', css: o.css || '#b99a6b', sides: 22 });
      s.ball(0.19, 0, 0.36, 0.22, mix(cloth(o.cloth || '#dcd6ca'), { sy: 0.45 }));
      s.solid(0.4, 0.4, 0.4, 0, 0.22);
    }
  };

  /* ---- the four houses: colours, and what stands where ----
   * [piece, x, z, quarter turns, options]; 0 faces +Z (the street),
   * 1 faces +X, 2 the back, 3 -X. x and z are where its back touches. */
  var WOODFLOOR = { map: 'planks', gloss: 0.3 }, TILEFLOOR = { map: 'tiles', gloss: 0.4 };
  function floor(base, css) { return mix(base, { css: css }); }
  var HOMES = {
    cottage: {
      living: { wall: '#e4dcc8', floor: floor(WOODFLOOR, '#b27f4e'), drape: '#8f5a4a' },
      kitchen: { wall: '#dfe3d6', floor: floor(TILEFLOOR, '#c9b79c') },
      bedroom: { hingeRight: true, wall: '#cdd6da', floor: floor(WOODFLOOR, '#b27f4e'), drape: '#e9e2d3' },
      bath: { wall: '#e7ece9', floor: floor(TILEFLOOR, '#7f9298'), tiled: '#eef2f0' },
      items: [
        ['rug', -2.55, 1.7, 0, { w: 2.7, d: 1.9, art: 'rugA' }],
        ['sofa', -2.5, 3.72, 2, { css: '#6d7f72', pillows: ['#c06a45', '#ecdfc4'], throw: '#d9c49a' }],
        ['coffeeTable', -2.5, 1.35, 0, { css: WALNUT }],
        ['fireplace', -4.5, 0.75, 1, {}], ['picture', -4.38, 0.75, 1, { y: 1.75, w: 0.95, h: 0.7, art: 'landscape', css: BRASS }],
        ['sofa', -4.35, 3.05, 1, { w: 0.98, css: '#a5764c', pillows: ['#e6dcc6'] }],
        ['tv', 1.08, 1.95, 3, { w: 1.45, css: WALNUT }],
        ['shelf', -0.75, -0.28, 0, { w: 1.0, h: 1.95 }],
        ['floorLamp', -0.95, 3.5, 2, {}], ['plant', -4.2, -0.05, 0, { h: 1.1 }],
        ['coats', 0.85, 3.78, 2, {}], ['shoes', 0.85, 3.78, 2, {}], ['umbrellas', -0.52, 3.9, 2, {}],
        ['ceilingLamp', -1.7, 1.75, 0, {}],
        ['kitchen', -2.2, -3.78, 0, { run: ['fridge', 'drawers', 'stove', 'sink', 'door', 'washer', 'door'], css: '#dfe2d6', top: '#6f665c', gap: [[-0.05, 1.8]], things: [['toaster', -1.05, 0.2], ['kettle', 0.75, 0.2], ['jars', 1.35, 0.2], ['knives', 1.9, 0.18]], pull: BRASS }],
        ['picture', -4.5, -1.1, 1, { w: 0.42, h: 0.6, art: 'botanic', css: OAK }],
        ['dining', -2.9, -1.55, 0, { w: 1.5, seat: '#8ea08a', css: OAK, flower: '#e2b04a' }], ['pendant', -2.9, -1.55, 0, { y: 1.5, css: '#8c3a2f' }],
        ['clock', 1.08, -2.2, 3, {}], ['entry', 1.08, -1.2, 3, {}], ['ceilingLamp', -0.4, -2.2, 0, {}],
        ['bed', 4.48, 1.9, 3, { w: 1.5, quilt: '#8aa0ad', soft: '#d6cdbb', throw: '#c9854e' }],
        ['nightstand', 4.48, 0.72, 3, { item: 'phone' }], ['nightstand', 4.48, 3.12, 3, {}],
        ['dresser', 1.32, 2.0, 1, { w: 1.2 }], ['wardrobe', 3.6, -0.78, 0, { w: 1.0 }],
        ['rug', 2.75, 1.9, 1, { w: 2.0, d: 1.3, art: 'rugB' }], ['basket', 1.35, 3.35, 1, {}],
        ['ceilingLamp', 2.7, 1.5, 0, {}],
        ['tub', 2.16, -3.78, 0, { w: 1.7 }], ['toilet', 4.48, -1.45, 3, {}], ['vanity', 1.32, -2.35, 1, { w: 0.85, css: '#4d6470' }],
        ['towels', 3.4, -1.02, 2, {}], ['rug', 2.7, -2.4, 0, { w: 0.9, d: 0.6, art: 'rugB' }], ['ceilingLamp', 3.0, -2.2, 0, {}]
      ]
    },
    bungalow: {
      living: { wall: '#d9cbae', floor: floor(WOODFLOOR, '#8d5c38'), drape: '#5f6d4f' },
      kitchen: { wall: '#e6dcc4', floor: floor(WOODFLOOR, '#8d5c38') },
      hall: { wall: '#e2d8c2', floor: floor(WOODFLOOR, '#8d5c38') },
      bedroom: { wall: '#b9c2ab', floor: floor(WOODFLOOR, '#8d5c38'), drape: '#e8dfc9' },
      bath: { wall: '#e9e4d6', floor: floor(TILEFLOOR, '#a59a86'), tiled: '#dfe5da' },
      study: { wall: '#a9b7bb', floor: floor(WOODFLOOR, '#8d5c38'), drape: '#c9a269' },
      items: [
        ['rug', -3.0, 1.9, 0, { w: 3.0, d: 2.1, art: 'rugC' }],
        ['tv', -5.28, 0.55, 1, { w: 1.6, css: '#5a3c28' }],
        ['sofa', -1.2, 1.6, 3, { css: '#7a4a35', pillows: ['#d9a441', '#41585c'], throw: '#e7dcc2' }],
        ['sofa', -3.3, 4.2, 2, { w: 1.65, css: '#7a4a35', pillows: ['#41585c', '#e2d3b0'] }],
        ['coffeeTable', -2.75, 1.9, 1, { css: '#5a3c28' }],
        ['shelf', -1.35, -0.48, 0, { w: 1.1, h: 2.05, css: '#5a3c28' }],
        ['floorLamp', -5.1, 3.95, 1, { css: BLACK }], ['plant', -5.1, 2.95, 1, { h: 1.3, css: '#a85f3f' }],
        ['picture', -0.35, -0.48, 0, { w: 0.44, h: 0.62, art: 'botanic', css: '#5a3c28' }],
        ['entry', 0.28, 1.6, 3, { css: '#5a3c28' }], ['picture', 0.28, 1.6, 3, { w: 0.7, h: 0.9, art: 'abstract' }],
        ['coats', 0.28, 3.4, 3, {}], ['shoes', 0.28, 3.4, 3, {}], ['umbrellas', -1.5, 4.4, 2, {}],
        ['ceilingLamp', -2.8, 1.9, 0, {}],
        ['kitchen', -2.45, -4.28, 0, { run: ['fridge', 'drawers', 'stove', 'door', 'sink', 'washer', 'door', 'door'], css: '#8b9a7c', top: '#cfc6b3', gap: [[-1.0, 1.0]], tile: '#e9dfc8', things: [['kettle', -0.55, 0.2], ['toaster', 1.65, 0.2, '#e3d9c0'], ['jars', 1.05, 0.2], ['knives', -1.75, 0.16]], pull: BRASS }],
        ['island', -2.0, -2.35, 0, { w: 1.5, css: '#5a3c28', top: '#cfc6b3' }], ['pendant', -2.4, -2.3, 0, {}], ['pendant', -1.6, -2.3, 0, {}],
        ['dining', -4.45, -1.35, 0, { w: 1.1, css: '#6b4629', seat: '#b98a4f' }], ['pendant', -4.45, -1.35, 0, { y: 1.5, css: '#8a5a2e' }],
        ['clock', -5.28, -1.4, 1, {}], ['microwave', -0.3, -4.0, 0, { y: 0.895 }],
        ['picture', 1.68, -3.5, 3, { w: 0.5, h: 0.62, art: 'photo' }], ['picture', 0.52, -1.5, 1, { w: 0.8, h: 0.6, art: 'landscape', css: OAK }],
        ['rug', 1.1, -1.9, 1, { w: 2.6, d: 0.7, art: 'rugA' }], ['ceilingLamp', 1.1, -1.7, 0, {}],
        ['bed', 5.28, 2.77, 3, { w: 1.65, css: '#6b4629', quilt: '#d9d3c1', throw: '#8b4f3a', pillow: '#8b4f3a' }],
        ['nightstand', 5.28, 1.49, 3, { css: '#6b4629', item: 'phone' }], ['nightstand', 5.28, 3.98, 3, { css: '#6b4629' }],
        ['dresser', 0.52, 2.95, 1, { w: 1.25, css: '#6b4629' }], ['wardrobe', 1.95, 1.12, 0, { w: 0.9, css: '#6b4629' }],
        ['rug', 3.0, 2.7, 1, { w: 2.3, d: 1.5, art: 'rugB' }], ['ceilingLamp', 2.5, 2.7, 0, {}],
        ['tub', 5.28, -0.34, 3, { w: 1.9 }], ['toilet', 3.8, 0.88, 2, {}], ['vanity', 3.0, -1.28, 0, { w: 1.0, css: '#6b4629' }],
        ['towels', 2.55, 0.88, 2, { css: '#7d8c68' }], ['rug', 3.2, -0.2, 0, { w: 0.9, d: 0.6, art: 'rugB' }], ['ceilingLamp', 3.4, -0.2, 0, {}],
        ['desk', 5.28, -2.9, 3, { css: '#8a5f3a', seat: '#5b3a2a' }], ['shelf', 2.75, -1.52, 2, { w: 1.1, css: '#5a3c28' }], ['shelf', 3.9, -1.52, 2, { w: 1.1, css: '#5a3c28' }],
        ['sofa', 2.35, -4.0, 0, { w: 0.95, css: '#4c5d4c', pillows: ['#d8c390'] }], ['rug', 3.5, -2.9, 0, { w: 1.7, d: 1.6, art: 'rugA' }],
        ['picture', 5.28, -2.9, 3, { w: 1.0, h: 0.66, art: 'view', y: 1.75 }], ['ceilingLamp', 3.4, -2.9, 0, {}]
      ]
    },
    farmhouse: {
      living: { wall: '#ece8de', floor: floor(WOODFLOOR, '#c79a68'), drape: '#ded6c5' },
      kitchen: { wall: '#e9e8e2', floor: floor(WOODFLOOR, '#c79a68') },
      dining: { wall: '#d5d9d2', floor: floor(WOODFLOOR, '#c79a68'), drape: '#ded6c5' },
      bedroom: { wall: '#d9cfc6', floor: floor(WOODFLOOR, '#c79a68'), drape: '#f0ebe0' },
      bath: { wall: '#e4e8e6', floor: floor(TILEFLOOR, '#4b5257'), tiled: '#f4f5f3' },
      items: [
        ['rug', -3.6, 2.1, 0, { w: 3.0, d: 2.1, art: 'rugB' }],
        ['sofa', -3.6, 4.4, 2, { css: '#d5cdbd', pillows: ['#4b5c66', '#a9886a'], throw: '#5b6a72' }],
        ['sofa', -5.7, 0.55, 1, { w: 1.0, css: '#4b5c66', pillows: ['#e8dfcd'] }],
        ['coffeeTable', -3.6, 1.95, 0, { css: '#a97c4e', w: 1.25 }],
        ['tv', -3.4, -0.28, 0, { w: 1.8, css: '#a97c4e' }],
        ['shelf', -5.35, -0.28, 0, { w: 0.9, css: '#a97c4e' }], ['plant', -1.65, 4.0, 2, { h: 1.35, css: '#e9e5db' }],
        ['floorLamp', -5.7, 3.95, 1, { css: BLACK }], ['picture', -1.32, 3.0, 3, { w: 1.1, h: 0.75, art: 'landscape', css: OAK }],
        ['ceilingLamp', -3.6, 1.8, 0, {}],
        ['kitchen', -3.6, -3.88, 0, { run: ['fridge', 'drawers', 'door', 'sink', 'door', 'stove', 'drawers', 'half'], css: '#f1efe9', top: '#3f4143', gap: [[-1.05, 0.95]], things: [['kettle', -0.75, 0.2], ['jars', -1.7, 0.2], ['toaster', 1.85, 0.2, '#5b6a72'], ['knives', 0.65, 0.16]], pull: BLACK }],
        ['island', -3.6, -1.85, 0, { w: 1.6, css: '#51646c', top: '#e4e0d7' }], ['pendant', -4.05, -1.8, 0, { css: BLACK }], ['pendant', -3.15, -1.8, 0, { css: BLACK }],
        ['clock', -5.88, -1.05, 1, {}],
        ['dining', 0.5, -2.15, 1, { w: 1.7, css: '#a97c4e', chair: '#e9e5db', flower: '#c98aa0' }], ['pendant', 0.5, -2.15, 0, { y: 1.5, css: BLACK }],
        ['entry', 2.08, -0.35, 3, { css: '#a97c4e' }], ['mirrorWall', 2.08, -0.35, 3, { css: OAK }], ['coats', 1.5, 1.88, 2, {}], ['shoes', 1.5, 1.88, 2, {}], ['umbrellas', -0.42, 2.0, 2, {}],
        ['rug', 0.4, 0.75, 1, { w: 1.7, d: 1.1, art: 'rugC' }], ['ceilingLamp', 0.5, 0.6, 0, {}],
        ['bed', 5.88, 0.38, 3, { w: 1.65, css: '#a97c4e', soft: '#cfc6b6', quilt: '#f0ece3', throw: '#5b6a72', pillow: '#5b6a72' }],
        ['nightstand', 5.88, -0.87, 3, { css: '#a97c4e', item: 'phone' }], ['nightstand', 5.88, 1.56, 3, { css: '#a97c4e' }],
        ['dresser', 2.32, -0.8, 1, { w: 1.0, css: '#a97c4e' }], ['wardrobe', 2.32, 0.08, 1, { w: 0.75, css: '#e6e1d5' }],
        ['rug', 3.95, 0.45, 1, { w: 1.6, d: 1.3, art: 'rugB' }], ['ceilingLamp', 3.8, 0.4, 0, {}],
        ['tub', 5.04, -3.88, 0, { w: 1.7, flip: true }], ['vanity', 3.2, -3.88, 0, { w: 1.1, css: '#51646c' }], ['toilet', 5.88, -1.95, 3, {}],
        ['towels', 4.2, -1.52, 2, { css: '#51646c' }], ['rug', 4.0, -2.5, 0, { w: 1.0, d: 0.65, art: 'rugB' }], ['ceilingLamp', 4.1, -2.6, 0, {}]
      ]
    },
    ranch: {
      living: { wall: '#ddd6c6', floor: floor(WOODFLOOR, '#a97346'), drape: '#c7893f' },
      kitchen: { wall: '#e8e2d0', floor: floor(TILEFLOOR, '#b98f6b') },
      hall: { wall: '#e4ddcd', floor: floor(WOODFLOOR, '#a97346') },
      bedroom: { wall: '#c4cdd6', floor: floor(WOODFLOOR, '#a97346'), drape: '#39536b' },
      bath: { wall: '#ece6da', floor: floor(TILEFLOOR, '#c8b9a2'), tiled: '#bcd3cf' },
      study: { wall: '#c9b79b', floor: floor(WOODFLOOR, '#a97346'), drape: '#6a4a35' },
      items: [
        ['rug', 1.6, 1.45, 0, { w: 2.9, d: 2.0, art: 'rugA' }],
        ['tv', 3.68, 1.45, 3, { w: 1.9, css: '#8b5a34' }],
        ['sofa', -0.35, 1.05, 1, { w: 1.9, css: '#c08a3e', pillows: ['#3f5964', '#efe4cb'] }],
        ['sofa', 1.9, 3.55, 2, { w: 1.6, css: '#c08a3e', pillows: ['#8d3f33', '#3f5964'] }],
        ['coffeeTable', 1.35, 1.45, 1, { css: '#8b5a34' }],
        ['floorLamp', 3.45, 3.45, 2, {}], ['plant', 3.4, -0.45, 0, { h: 1.25, css: '#3f5964' }],
        ['picture', -0.35, -0.68, 0, { w: 0.7, h: 0.92, art: 'abstract', css: OAK }], ['shelf', 2.85, -0.68, 0, { w: 0.62, h: 1.6, css: '#8b5a34' }],
        ['coats', -1.48, 2.75, 1, {}], ['shoes', -1.48, 2.75, 1, {}], ['umbrellas', 0.18, 3.8, 2, {}], ['ceilingLamp', 1.2, 1.4, 0, {}],
        ['kitchen', 1.3, -3.68, 0, { run: ['fridge', 'door', 'sink', 'drawers', 'stove', 'door', 'door', 'half'], css: '#b9803f', top: '#e8e2d2', gap: [[-1.3, 0.5]], tile: '#9dbab4', things: [['kettle', -0.05, 0.2], ['jars', 1.35, 0.2], ['toaster', -1.3, 0.2, '#6d9a92'], ['knives', 2.05, 0.16]] }],
        ['dining', 2.75, -1.75, 0, { w: 1.3, css: '#8b5a34', seat: '#6d9a92', flower: '#e6e0ea' }], ['pendant', 2.75, -1.75, 0, { y: 1.5, css: '#c7893f' }],
        ['entry', -1.48, -1.6, 1, { css: '#8b5a34' }], ['clock', 3.68, -1.7, 3, {}], ['ceilingLamp', 0.5, -2.2, 0, {}],
        ['rug', -2.25, -0.2, 1, { w: 3.6, d: 0.7, art: 'rugC' }], ['picture', -2.78, 0.75, 1, { w: 0.42, h: 0.52, art: 'photo' }], ['ceilingLamp', -2.25, 0, 0, {}],
        ['bed', -7.08, 2.85, 1, { w: 1.6, css: '#8b5a34', soft: '#39536b', quilt: '#9fb3c2', throw: '#c7893f' }],
        ['nightstand', -7.08, 1.75, 1, { css: '#8b5a34', item: 'phone' }],
        ['dresser', -4.5, 0.82, 0, { boxRight: true, w: 1.1, css: '#8b5a34' }], ['wardrobe', -3.02, 3.0, 3, { w: 1.25, css: '#8b5a34' }],
        ['rug', -4.9, 2.4, 1, { w: 2.0, d: 1.4, art: 'rugB' }], ['ceilingLamp', -4.9, 2.2, 0, {}],
        ['tub', -7.08, -0.3, 1, { w: 1.75, curtain: '#e8d9b8' }], ['toilet', -5.6, -1.18, 0, {}], ['vanity', -4.4, -1.18, 0, { w: 1.0, css: '#b9803f' }],
        ['towels', -4.6, 0.58, 2, { css: '#6d9a92' }], ['rug', -4.5, -0.2, 0, { w: 0.95, d: 0.6, art: 'rugB' }], ['ceilingLamp', -4.7, -0.3, 0, {}],
        ['desk', -5.0, -3.65, 0, { w: 1.5, css: '#8b5a34' }], ['shelf', -7.08, -2.0, 1, { w: 1.0, css: '#8b5a34' }], ['shelf', -7.08, -3.1, 1, { w: 1.0, css: '#8b5a34' }],
        ['sofa', -5.2, -1.45, 2, { w: 1.5, css: '#5d6e5a', pillows: ['#d8b26a', '#ece2cd'] }], ['rug', -4.8, -2.5, 0, { w: 1.9, d: 1.2, art: 'rugA' }],
        ['picture', -5.2, -1.42, 2, { w: 1.1, h: 0.6, art: 'view', y: 1.7 }], ['ceilingLamp', -4.9, -2.5, 0, {}]
      ]
    }
  };
  F.mirrorWall = function (s, o) { F.mirror(s, 0, 1.6, 0.02, 0.6, 0.8, o.css); };

  /* All homes share one reflection buffer. Keep the painted glass behind
     it for views through a doorway and for cameras outside the bedroom. */
  var reflection, lastGlass, reflectedAt, glassMaterial;
  var reflectionQuality = 'off';

  function setReflectionQuality(level) {
    if (level === reflectionQuality) return;
    reflectionQuality = level;
    lastGlass = null;
    if (glassMaterial) {
      glassMaterial.visible = level !== 'off';
      if (glassMaterial.visible) prepareReflection();
      else if (reflection) {
        reflection.target.dispose();
        reflection = null;
        glassMaterial.map = null;
      }
    }
  }
  /* Every light that shines in the street view, and its fog: with fewer, a
     view needs shader programs of its own. */
  function borrowRoom(view, scene, home, alone) {
    view.background = scene.background;
    view.fog = scene.fog;
    view.children.push(home);
    scene.traverseVisible(function (o) {
      if (o.isLight) view.children.push(o);
    });
    if (!alone) scene.children.forEach(function (o) {
      if (o.userData.ownPlayer) view.children.push(o);
    });
  }

  /* Build the shader programs of a furnished home before it is first seen,
     one material a step: in one go they held a frame for a fifth of a
     second. Both for the screen and for the dresser's mirror. */
  var warmed = new Set(), warmScene, warmCamera;
  function* warmShaders(renderer, home) {
    if (!renderer || !renderer.compile || !RC.core.scene) return;
    var meshes = [];
    function take(o) { if (o.isMesh && !warmed.has(o.material)) meshes.push(o); }
    home.traverse(take);
    /* he shows in the mirror too */
    if (reflection) RC.core.scene.children.forEach(function (o) {
      if (o.userData.ownPlayer) o.traverse(take);
    });
    if (!warmScene) {
      warmScene = new THREE.Scene();
      warmScene.matrixWorldAutoUpdate = false;
      warmCamera = new THREE.PerspectiveCamera();
    }
    for (var mesh of meshes) {
      if (warmed.has(mesh.material)) continue;
      for (var target of reflection ? [null, reflection.target] : [null]) {
        /* A quality change may have retired this target during yield. */
        if (target && (!reflection || reflection.target !== target)) continue;
        var was = renderer.getRenderTarget();
        borrowRoom(warmScene, RC.core.scene, mesh, true);
        try {
          renderer.setRenderTarget(target);
          renderer.compile(warmScene, warmCamera);
        } finally {
          renderer.setRenderTarget(was);
          warmScene.children.length = 0;
        }
        yield;
      }
      warmed.add(mesh.material);
    }
  }

  function prepareReflection() {
    var scale = reflectionQuality === 'low' ? 1 : 2;
    if (reflection) {
      reflection.target.setSize(156 * scale, 192 * scale);
    } else {
      reflection = {
        target: new THREE.WebGLRenderTarget(156 * scale, 192 * scale),
        camera: new THREE.PerspectiveCamera(),
        scene: new THREE.Scene()
      };
      reflection.scene.matrixWorldAutoUpdate = false;
      reflection.target.texture.repeat.x = -1;
      reflection.target.texture.offset.x = 1;
      glassMaterial.map = reflection.target.texture;
      glassMaterial.needsUpdate = true;
    }
  }

  function mirrorGlass() {
    if (glassMaterial) return;
    glassMaterial = new THREE.MeshBasicMaterial({ color: 0xe5edef,
      transparent: true, depthWrite: false, visible: reflectionQuality !== 'off' });
    if (glassMaterial.visible) prepareReflection();
  }

  /* His own shaders in the mirror, built while the game loads: built with
     the first house that has one, each held a frame for a tenth of a second. */
  function warmPlayer(renderer) {
    mirrorGlass();
    if (!reflection) return;
    var job = warmShaders(renderer, new THREE.Group());
    while (!job.next().done);
  }

  function dresserGlass(home, item) {
    mirrorGlass();
    var w = 0.78, h = 0.96, mat = glassMaterial;
    var glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    glass.name = 'dresser-glass';
    glass.rotation.y = item[3] * PI / 2;
    glass.position.set(item[1], home.userData.floorY + 1.42, item[2]);
    glass.translateZ(0.036);
    home.add(glass);
    var eye = new THREE.Vector3(), rooms = home.userData.rooms;
    var room = roomAt(rooms, item[1], item[2]);

    glass.onBeforeRender = function (renderer, scene, camera) {
      mat.opacity = 0;
      var active = RC.homes && RC.homes.active;
      if (!active || active.inside !== home || camera !== RC.camera.camera) return;
      home.worldToLocal(eye.copy(RC.player.state.pos));
      if (roomAt(rooms, eye.x, eye.z) !== room) return;
      glass.worldToLocal(camera.getWorldPosition(eye));
      if (eye.z < 0.02) return;
      mat.opacity = 1;
      var now = performance.now(), low = reflectionQuality === 'low';
      if (glass === lastGlass && now - reflectedAt < 1000 / (low ? 10 : 30)) return;
      /* The four edges of the glass define an off-centre near plane.
         Looking back into the room reverses the camera's horizontal axis. */
      var cam = reflection.camera, view = reflection.scene;
      cam.position.copy(eye);
      cam.position.z *= -1;
      glass.localToWorld(cam.position);
      glass.getWorldQuaternion(cam.quaternion);
      cam.rotateY(PI);
      cam.near = eye.z;
      cam.far = eye.z + 18;
      cam.projectionMatrix.makePerspective(eye.x - w / 2, eye.x + w / 2,
        h / 2 - eye.y, -h / 2 - eye.y, cam.near, cam.far);
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();

      /* Borrow the already positioned objects without reparenting them.
         No street, traffic, shadow pass or recursive mirror. */
      borrowRoom(view, scene, home);
      var target = renderer.getRenderTarget(), shadows = renderer.shadowMap;
      var auto = shadows.autoUpdate, due = shadows.needsUpdate;
      glass.visible = false;
      shadows.autoUpdate = shadows.needsUpdate = false;
      try {
        renderer.setRenderTarget(reflection.target);
        /* glass writes no depth: without this the old depth is not cleared */
        renderer.state.buffers.depth.setMask(true);
        renderer.clear();
        renderer.render(view, cam);
        lastGlass = glass;
        reflectedAt = now;
      } finally {
        renderer.setRenderTarget(target);
        shadows.autoUpdate = auto;
        shadows.needsUpdate = due;
        glass.visible = true;
        view.children.length = 0;
      }
    };
  }

  /* ---- the street houses (buildings.house), furnished to their size ----
   *
   * streetPlan(variant, w, d, height) returns a floor plan in the shape of
   * buildings.homePlans for the ground floor of the street house of that
   * variant and size: w and d the outer walls, height to the eaves. Front
   * door on +Z in the middle. plan.kind goes to home() or prepare(), and
   * plan.route lists, for each room, the points to walk through from just
   * inside the front door. The windows are those of the facade. */
  var STREET_FLOOR = 0.28;
  /* glazing of the twelve house styles, as buildings.js has them */
  var SPACING = [3.8, 3, 3.4, 3, 3, 3.8, 3, 3.4, 3, 3, 3.8, 3.4];
  var BODY = 0.24, GRID = 0.1;

  /* the window bays of one wall, along it: left to right seen from outside */
  function bays(variant, width, front) {
    var spacing = SPACING[variant % 12], gap = front ? 1.68 : 0;
    var n = gap ? (width === 10 ? 2 : 4) : Math.round(width / spacing);
    var bay = (width - gap) / n, out = [];
    for (var i = 0; i < n; i++) out.push({ at: i * bay - width / 2 + (i < n / 2 ? 0 : gap) + bay / 2, w: bay / 2 });
    return out;
  }

  /* where a partition between lo and hi stays furthest from any window */
  function clearest(lo, hi, want, windows) {
    var best = want, score = -1e9;
    for (var v = lo; v <= hi + 1e-6; v += 0.1) {
      var near = 1;
      windows.forEach(function (w) { near = Math.min(near, Math.abs(v - w.at) - w.w / 2 - 0.12); });
      var k = near - Math.abs(v - want) * 0.08;
      if (k > score) { score = k; best = v; }
    }
    return Math.round(best * 100) / 100;
  }

  var THEMES = [
    { wall: ['#e4dcc8', '#dfe3d6', '#cdd6da', '#e7ece9', '#d9d2c0'], wood: '#b27f4e', tile: '#c9b79c', drape: '#8f5a4a', sofa: '#6d7f72', quilt: '#8aa0ad', joinery: WALNUT, unit: '#dfe2d6', art: ['landscape', 'botanic'], rug: 'rugA' },
    { wall: ['#d9cbae', '#e6dcc4', '#b9c2ab', '#e9e4d6', '#c9d0c2'], wood: '#8d5c38', tile: '#a59a86', drape: '#5f6d4f', sofa: '#7a4a35', quilt: '#d9d3c1', joinery: '#5a3c28', unit: '#8b9a7c', art: ['abstract', 'view'], rug: 'rugC' },
    { wall: ['#ece8de', '#e9e8e2', '#d9cfc6', '#e4e8e6', '#d5d9d2'], wood: '#c79a68', tile: '#4b5257', drape: '#ded6c5', sofa: '#4b5c66', quilt: '#f0ece3', joinery: '#a97c4e', unit: '#f1efe9', art: ['photo', 'landscape'], rug: 'rugB' },
    { wall: ['#d6dde2', '#e8e1d2', '#e3cfc4', '#e6ecee', '#d2cbd8'], wood: '#9d6b45', tile: '#8b9096', drape: '#4d6470', sofa: '#8a5560', quilt: '#7d8c68', joinery: OAK, unit: '#51646c', art: ['botanic', 'abstract'], rug: 'rugA' }
  ];

  var streetPlans = {};

  /* How a street house is laid out, always the same for the same house:
     0 the front door opens into the lounge, 1 into a hall with the lounge
     off it, 2 into the kitchen, with a dining room behind and the lounge
     beside it */
  function layoutOf(variant) { return variant % 3; }

  function streetPlan(variant, w, d, height) {
    variant = Math.abs(variant | 0);
    var kind = ['street', variant, w, d, height].join(':');
    if (streetPlans[kind]) return streetPlans[kind].plan;
    var hw = w / 2 - INSET, hd = d / 2 - INSET;
    /* every wall's windows as points of the plan */
    var faces = [
      bays(variant, w, true).map(function (b) { return { x: b.at, z: d / 2, w: b.w, at: b.at, face: 0 }; }),
      bays(variant, w).map(function (b) { return { x: -b.at, z: -d / 2, w: b.w, at: -b.at, face: 1 }; }),
      bays(variant, d).map(function (b) { return { x: w / 2, z: -b.at, w: b.w, at: -b.at, face: 2 }; }),
      bays(variant, d).map(function (b) { return { x: -w / 2, z: b.at, w: b.w, at: b.at, face: 3 }; })
    ];
    /* every other house is the mirror image: the bedroom on the left */
    var m = variant % 2 ? -1 : 1;
    function turned(list) { return list.map(function (f) { return { at: f.at * m, w: f.w }; }); }
    var layout = layoutOf(variant), HALL = 1.0;
    /* a hall keeps the middle of the house narrow */
    var xs = clearest(1.3, layout === 1 ? 1.7 : hw - 3.1, layout === 1 ? 1.4 : hw - 3.7, turned(faces[0].concat(faces[1])));
    var inner = faces[m > 0 ? 3 : 2], outer = faces[m > 0 ? 2 : 3];
    var zk = clearest(-hd + 3.0, hd - 3.9, -hd * 0.1, inner);
    var study = d >= 12;
    var zb = study ? clearest(-hd + 2.3, -hd + 3.0, -hd + 2.6, outer) :
      clearest(-hd + 2.3, hd - 3.6, -hd + 3.0, outer);
    var zs = study ? clearest(zb + 2.7, hd - 3.6, hd - 4.2, outer) : zb;
    function room(name, x0, z0, x1, z1) {
      return [name, Math.min(x0 * m, x1 * m), z0, Math.max(x0 * m, x1 * m), z1];
    }
    var names = [['living', 'kitchen', 'bedroom'], ['living', 'kitchen', 'bedroom'], ['kitchen', 'dining', 'living']][layout];
    var rooms = [room(names[0], -hw, zk, layout === 1 ? -HALL : xs, hd), room(names[1], -hw, -hd, xs, zk),
      room(names[2], xs, zs, hw, hd), room('bath', xs, -hd, hw, zb)];
    if (study) rooms.push(room('study', xs, zb, hw, zs));
    /* a door in the wall x = xs, midway along what two rooms share */
    function beside(lo, hi, width) {
      var at = Math.min(Math.max((lo + hi) / 2, lo + width / 2 + 0.2), hi - width / 2 - 0.2);
      return [xs * m, Math.round(at * 100) / 100, width];
    }
    var doors = [[Math.round((-hw + xs) / 2 * m * 100) / 100, zk, 1.8],
      beside(Math.max(zk, zs), hd, 0.86),
      beside(-hd, Math.min(zk, zb), 0.8)];
    if (study) {
      var up = Math.min(zs, hd) - Math.max(zb, zk), down = Math.min(zs, zk) - Math.max(zb, -hd);
      doors.push(up > down ? beside(Math.max(zb, zk), zs, 0.86) : beside(zb, Math.min(zs, zk), 0.86));
    }
    if (layout === 1) {
      /* last in the list is first here: no leaf swings into the hall */
      rooms.unshift(room('hall', -HALL, zk, xs, hd));
      doors[0] = [Math.round((xs - HALL) / 2 * m * 100) / 100, zk, 0.9];
      doors.push([-HALL * m, Math.round((zk + (hd - zk) * 0.4) * 100) / 100, 0.9]);
    }
    /* A window that a partition or the stairs run across, and the light over
       the front door, are openings without a frame inside. They are listed
       apart from the windows, as [x, z, width, height, sill above the floor]. */
    var stairs = RC.models.houseStairs.layout({ floorY: STREET_FLOOR,
      outline: [[-w / 2, d / 2], [w / 2, d / 2]] }, m, zk, height);
    var flight = stairs.flights[0];
    var storey = (height - STREET_FLOOR) / Math.max(1, Math.round(height / 3));
    var windows = [], slots = [], posts = [];
    faces.forEach(function (list) {
      list.forEach(function (f) {
        var alongX = f.face < 2;
        var within = rooms.some(function (r) {
          var a = alongX ? r[1] : r[2], b = alongX ? r[3] : r[4];
          var line = alongX ? (f.z > 0 ? r[4] : r[2]) : (f.x > 0 ? r[3] : r[1]);
          return Math.abs(line - (alongX ? f.z : f.x) * 1) < INSET + 0.02 && f.at - f.w / 2 > a + INSET && f.at + f.w / 2 < b - INSET;
        });
        /* and so does one the stairs run across */
        var high = Math.round(storey * 0.5625 * 100) / 100, sill = Math.round(storey * 0.25 * 100) / 100;
        var climbs = f.face === (m > 0 ? 3 : 2) && f.z + f.w / 2 > flight.zTop - 0.1 && f.z - f.w / 2 < flight.zBottom + 0.1;
        if (within && !climbs) windows.push([f.x, f.z, Math.round(f.w * 100) / 100, high, sill]);
        else crossed(f, alongX, high, sill);
      });
    });
    function crossed(f, alongX, high, sill) {
      var from = f.at - f.w / 2, to = f.at + f.w / 2, parts = [];
      rooms.forEach(function (r) {
        var line = alongX ? (f.z > 0 ? r[4] : r[2]) : (f.x > 0 ? r[3] : r[1]);
        if (Math.abs(line - (alongX ? f.z : f.x)) >= INSET + 0.02) return;
        var a = Math.max(from, (alongX ? r[1] : r[2]) + INSET), b = Math.min(to, (alongX ? r[3] : r[4]) - INSET);
        if (b - a > 0.12) parts.push([a, b]);
      });
      parts.sort(function (p, q) { return p[0] - q[0]; });
      function strip(list, a, b) {
        if (b - a > 0.005) list.push(alongX ? [(a + b) / 2, f.z, b - a, high, sill] : [f.x, (a + b) / 2, b - a, high, sill]);
      }
      parts.forEach(function (p) {
        strip(slots, p[0], p[1]);
        strip(posts, from, p[0]);
        from = p[1];
      });
      strip(posts, from, to);
    }
    if (storey > 2.6) slots.push([0, d / 2, 0.94, Math.round(Math.min(0.34, storey - 2.5) * 100) / 100, 2.24]);
    var plan = {
      kind: kind, floorY: STREET_FLOOR, outline: [[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]],
      rooms: rooms, front: { x: 0, z: d / 2 }, windows: windows, doors: doors, stairs: stairs,
      slots: slots, posts: posts       /* posts: the end of a partition behind the glass */
    };
    streetPlans[kind] = { plan: plan, look: furnish(plan, variant, m) };
    return plan;
  }

  /* Puts each piece against a free stretch of wall, or out in the room,
     only where every doorway can still be walked to from the front door. */
  function furnish(plan, variant, m) {
    var theme = THEMES[(variant >> 1) % 4], items = [], taken = [], route = {};
    var W = plan.outline[1][0] * 2, D = plan.outline[0][1] * 2;
    var cols = Math.ceil(W / GRID), rows = Math.ceil(D / GRID);
    var look = { items: items, wood: theme.wood };
    var walls = [], clear = [];
    var tint = { living: 0, kitchen: 1, bedroom: 2, bath: 3, study: 4, dining: 2, hall: 3 };
    plan.rooms.forEach(function (r) {
      var n = tint[r[0]], bath = r[0] === 'bath';
      look[r[0]] = { wall: theme.wall[n], floor: floor(bath || r[0] === 'kitchen' ? TILEFLOOR : WOODFLOOR, bath || r[0] === 'kitchen' ? theme.tile : theme.wood) };
      if (bath) look[r[0]].tiled = '#eef2f0'; else if (r[0] !== 'kitchen') look[r[0]].drape = theme.drape;
      [[r[1], r[2], r[3], r[2]], [r[1], r[4], r[3], r[4]], [r[1], r[2], r[1], r[4]], [r[3], r[2], r[3], r[4]]].forEach(function (l) {
        var alongX = l[1] === l[3], line = alongX ? l[1] : l[0], a = alongX ? l[0] : l[1], b = alongX ? l[2] : l[3];
        var holes = plan.doors.filter(function (o) { return Math.abs((alongX ? o[1] : o[0]) - line) < 0.02; })
          .map(function (o) { return [(alongX ? o[0] : o[1]) - o[2] / 2, (alongX ? o[0] : o[1]) + o[2] / 2]; });
        if (alongX && Math.abs(line - (D / 2 - INSET)) < 0.02) holes.push([-0.48, 0.48]);
        holes.sort(function (p, q) { return p[0] - q[0]; });
        var from = a - INSET;
        holes.filter(function (h) { return h[0] > a && h[1] < b; }).concat([[b + INSET, b + INSET]]).forEach(function (h) {
          if (h[0] - from > 0.02) walls.push(alongX ? [from, line - INSET, h[0], line + INSET] : [line - INSET, from, line + INSET, h[0]]);
          from = h[1];
        });
      });
    });
    /* the ground before and behind each door, left free */
    plan.doors.forEach(function (o) {
      var alongX = plan.rooms.some(function (r) { return Math.abs(r[2] - o[1]) < 0.02 && o[0] > r[1] && o[0] < r[3]; });
      var half = o[2] / 2 + 0.08, deep = o[2] > 1.1 ? 0.55 : 0.95;
      clear.push(alongX ? [o[0] - half, o[1] - deep, o[0] + half, o[1] + deep] : [o[0] - deep, o[1] - half, o[0] + deep, o[1] + half]);
    });
    clear.push([-0.65, D / 2 - 1.55, 0.65, D / 2]);
    /* the front door stands open into the hall (homes.js hangs it on the left) */
    var leaf = [-0.58, D / 2 - 1.0, -0.45, D / 2 - 0.08];
    /* the stairs and the floor at their foot */
    var flight = plan.stairs.flights[0], under = [flight.x0, flight.zTop, flight.x1, flight.zBottom];
    walls.push(under);
    clear.push(under, [flight.x0, flight.zBottom, flight.x1, flight.zBottom + 0.9]);

    /* the way from the front door over the floor left, as a tree */
    function walk() {
      var solid = new Uint8Array(cols * rows), from = new Int32Array(cols * rows).fill(-1);
      walls.concat([leaf], taken).forEach(function (b) {
        var i0 = Math.max(0, Math.floor((b[0] - BODY + W / 2) / GRID)), i1 = Math.min(cols - 1, Math.floor((b[2] + BODY + W / 2) / GRID));
        var j0 = Math.max(0, Math.floor((b[1] - BODY + D / 2) / GRID)), j1 = Math.min(rows - 1, Math.floor((b[3] + BODY + D / 2) / GRID));
        for (var i = i0; i <= i1; i++) for (var j = j0; j <= j1; j++) solid[j * cols + i] = 1;
      });
      var start = cell(0, D / 2 - 0.75), queue = [start];
      from[start] = start;
      for (var h = 0; h < queue.length; h++) {
        var c = queue[h];
        [c % cols ? c - 1 : -1, c % cols < cols - 1 ? c + 1 : -1, c - cols, c + cols].forEach(function (n) {
          if (n >= 0 && n < cols * rows && from[n] < 0 && !solid[n]) { from[n] = c; queue.push(n); }
        });
      }
      return from;
    }
    function cell(x, z) { return Math.floor((z + D / 2) / GRID) * cols + Math.floor((x + W / 2) / GRID); }
    /* a little way into the rooms on both sides of every door */
    function goals() {
      var foot = plan.stairs.flights[0], list = [['stairs', (foot.x0 + foot.x1) / 2, foot.zBottom + 0.45]];
      plan.doors.forEach(function (o) {
        plan.rooms.forEach(function (r) {
          if (o[0] < r[1] - 0.02 || o[0] > r[3] + 0.02 || o[1] < r[2] - 0.02 || o[1] > r[4] + 0.02) return;
          var alongX = Math.abs(o[1] - r[2]) < 0.02 || Math.abs(o[1] - r[4]) < 0.02;
          var cx = (r[1] + r[3]) / 2, cz = (r[2] + r[4]) / 2;
          list.push(alongX ? [r[0], o[0], o[1] + (cz > o[1] ? 0.6 : -0.6)] : [r[0], o[0] + (cx > o[0] ? 0.6 : -0.6), o[1]]);
        });
      });
      return list;
    }
    function open() {
      var from = walk();
      return goals().every(function (g) { return from[cell(g[1], g[2])] >= 0; });
    }
    function overlaps(a, b) { return a[0] < b[2] - 0.01 && a[2] > b[0] + 0.01 && a[1] < b[3] - 0.01 && a[3] > b[1] + 0.01; }
    function keep(box) {
      if (clear.concat(taken).some(function (b) { return overlaps(box, b); })) return false;
      taken.push(box);
      if (open()) return true;
      taken.pop();
      return false;
    }

    function roomOf(name) { return plan.rooms.filter(function (r) { return r[0] === name; })[0]; }
    /* the wall of a room by the way a piece on it faces: 0 the back wall
       (-z), 1 the left, 2 the front, 3 the right */
    function side(r, turn) {
      var x0 = r[1] + INSET, z0 = r[2] + INSET, x1 = r[3] - INSET, z1 = r[4] - INSET;
      return turn === 0 ? { a: x0, b: x1, at: function (u, out) { return [u, z0 + out]; }, line: z0, alongX: true } :
        turn === 2 ? { a: x0, b: x1, at: function (u, out) { return [u, z1 - out]; }, line: z1, alongX: true } :
        turn === 1 ? { a: z0, b: z1, at: function (u, out) { return [x0 + out, u]; }, line: x0, alongX: false } :
        { a: z0, b: z1, at: function (u, out) { return [x1 - out, u]; }, line: x1, alongX: false };
    }
    function panes(s) {
      return plan.windows.concat(plan.slots).filter(function (w) {
        return w[4] < 2 && Math.abs((s.alongX ? w[1] : w[0]) - s.line) < 2 * INSET + 0.05 && (s.alongX ? w[0] : w[1]) > s.a && (s.alongX ? w[0] : w[1]) < s.b;
      }).map(function (w) { return [(s.alongX ? w[0] : w[1]), w[2]]; });
    }
    /* o: wide, deep, tall (not before a window), want (0..1 along the wall) */
    function wall(name, piece, turns, wide, deep, opts, o) {
      var r = roomOf(name);
      for (var t = 0; t < turns.length; t++) {
        var s = side(r, turns[t]), lo = s.a + wide / 2 + 0.03, hi = s.b - wide / 2 - 0.03;
        if (hi < lo) continue;
        var want = lo + (hi - lo) * (o && o.want !== undefined ? o.want : 0.5);
        var tries = [];
        for (var u = lo; u <= hi + 1e-6; u += 0.15) tries.push(u);
        tries.push(hi);
        tries.sort(function (p, q) { return Math.abs(p - want) - Math.abs(q - want); });
        for (var i = 0; i < tries.length; i++) {
          var at = tries[i];
          if (o && o.tall && panes(s).some(function (p) { return Math.abs(p[0] - at) < (p[1] + wide) / 2 + 0.04; })) continue;
          var a = s.at(at - wide / 2, 0.01), b = s.at(at + wide / 2, deep);
          var box = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
          if (!keep(box)) continue;
          var p = s.at(at, 0.02);
          items.push([piece, p[0], p[1], turns[t], opts || {}]);
          return { x: p[0], z: p[1], turn: turns[t], u: at, side: s };
        }
      }
      return null;
    }
    /* a thing flat on the wall, or lying on the floor: no obstacle */
    function hang(name, piece, turns, wide, opts) {
      var r = roomOf(name);
      for (var t = 0; t < turns.length; t++) {
        var s = side(r, turns[t]);
        for (var k = 0; k < 7; k++) {
          var u = s.a + (s.b - s.a) * [0.5, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88][k], p = s.at(u, 0.01);
          if (u - wide / 2 < s.a || u + wide / 2 > s.b) continue;
          var box = s.alongX ? [u - wide / 2, p[1] - 0.45, u + wide / 2, p[1] + 0.45] : [p[0] - 0.45, u - wide / 2, p[0] + 0.45, u + wide / 2];
          if (panes(s).some(function (q) { return Math.abs(q[0] - u) < (q[1] + wide) / 2 + 0.05; })) continue;
          if (clear.concat(taken).some(function (b) { return overlaps(box, b); })) continue;
          items.push([piece, p[0], p[1], turns[t], opts || {}]);
          return;
        }
      }
    }
    function loose(name, piece, x, z, turn, opts) { items.push([piece, x, z, turn, opts || {}]); }
    function middle(name) { var r = roomOf(name); return [(r[1] + r[3]) / 2, (r[2] + r[4]) / 2]; }
    /* a piece standing free in a room, at the first place it fits */
    function stand(name, piece, wide, deep, turn, opts, spots) {
      var r = roomOf(name);
      for (var i = 0; i < spots.length; i++) {
        var x = r[1] + (r[3] - r[1]) * spots[i][0], z = r[2] + (r[4] - r[2]) * spots[i][1];
        var box = [x - wide / 2, z - deep / 2, x + wide / 2, z + deep / 2];
        if (box[0] < r[1] + INSET || box[2] > r[3] - INSET || box[1] < r[2] + INSET || box[3] > r[4] - INSET) continue;
        if (!keep(box)) continue;
        items.push([piece, x, z, turn, opts || {}]);
        return [x, z];
      }
      return null;
    }
    var SPOTS = [[0.5, 0.5], [0.4, 0.5], [0.6, 0.5], [0.5, 0.4], [0.5, 0.6], [0.35, 0.35], [0.65, 0.65], [0.3, 0.6], [0.7, 0.4], [0.3, 0.3], [0.7, 0.7]];
    /* the outer side of the living room, and the side of the other column */
    var out = m > 0 ? 1 : 3, mid = m > 0 ? 3 : 1;
    var alt = (variant >> 3) % 2;

    /* living room: seats round a table, the television across from them */
    var tv = wall('living', 'tv', [out, 0, mid], 1.5, 0.48, { w: 1.45, css: theme.joinery }, { tall: true });
    var sofaSide = tv ? [(tv.turn + 2) % 4, 2, 0, out, mid] : [2, out, 0];
    /* in a deep room the sofa stands out from the wall, near the set */
    var sofa = null, lr = roomOf('living');
    if (tv) {
      var fv = [[0, 1], [1, 0], [0, -1], [-1, 0]][tv.turn];
      var deep = fv[0] ? lr[3] - lr[1] : lr[4] - lr[2];
      if (deep > 4.2) {
        var sx = tv.x + fv[0] * 3.3, sz = tv.z + fv[1] * 3.3, hx = fv[0] ? 0.48 : 1.1, hz = fv[0] ? 1.1 : 0.48;
        var cx = sx - fv[0] * 0.47, cz = sz - fv[1] * 0.47, sb = [cx - hx, cz - hz, cx + hx, cz + hz];
        if (sb[0] > lr[1] + INSET && sb[2] < lr[3] - INSET && sb[1] > lr[2] + INSET && sb[3] < lr[4] - INSET && keep(sb)) {
          sofa = { x: sx, z: sz, turn: (tv.turn + 2) % 4 };
          loose('living', 'sofa', sx, sz, sofa.turn, { css: theme.sofa, pillows: ['#c98f3c', '#e8dfcf'] });
        }
      }
    }
    sofa = sofa || wall('living', 'sofa', sofaSide, 2.15, 0.95, { css: theme.sofa, pillows: ['#c98f3c', '#e8dfcf'] }) ||
      wall('living', 'sofa', sofaSide, 1.65, 0.95, { w: 1.65, css: theme.sofa });
    if (sofa) {
      var f = [[0, 1], [1, 0], [0, -1], [-1, 0]][sofa.turn];
      var tx = sofa.x + f[0] * 1.65, tz = sofa.z + f[1] * 1.65;
      var table = [tx - 0.45, tz - 0.45, tx + 0.45, tz + 0.45];
      if (keep(table)) loose('living', 'coffeeTable', tx, tz, sofa.turn % 2, { css: theme.joinery });
      loose('living', 'rug', tx, tz, sofa.turn % 2, { w: 2.4, d: 1.7, art: theme.rug });
    }
    var large = (lr[3] - lr[1]) * (lr[4] - lr[2]) > 22;
    if (large && sofa) {
      /* an armchair at each end of the table, facing across it */
      var fw = [[0, 1], [1, 0], [0, -1], [-1, 0]][sofa.turn];
      [1, -1].forEach(function (a) {
        var ax = sofa.x + fw[0] * 1.65 - fw[1] * a * 1.55, az = sofa.z + fw[1] * 1.65 + fw[0] * a * 1.55;
        var face = fw[0] ? (a * fw[0] > 0 ? 2 : 0) : (a * fw[1] > 0 ? 1 : 3);
        var n = [[0, 1], [1, 0], [0, -1], [-1, 0]][face];
        var box = [ax - 0.5, az - 0.5, ax + 0.5, az + 0.5];
        if (box[0] < lr[1] + INSET || box[2] > lr[3] - INSET || box[1] < lr[2] + INSET || box[3] > lr[4] - INSET || !keep(box)) return;
        loose('living', 'sofa', ax - n[0] * 0.47, az - n[1] * 0.47, face, { w: 0.98, css: theme.sofa });
      });
      wall('living', 'dresser', [mid, 0, out], 1.25, 0.52, { w: 1.2, css: theme.joinery }, { tall: true, want: 0.3 });
      wall('living', 'shelf', [0, out, mid], 1.1, 0.36, { w: 1.1, h: 1.6, css: theme.joinery }, { tall: true, want: 0.9 });
      wall('living', 'plant', [mid, 0, 2], 0.45, 0.45, { h: 1.3 }, { want: 0 });
    }
    if ((lr[3] - lr[1]) * (lr[4] - lr[2]) > 42) {
      /* room enough for a dining end beside the seats */
      var end = stand('living', 'dining', 2.0, 2.1, 1, { w: 1.6, css: theme.joinery, seat: theme.sofa },
        m > 0 ? [[0.75, 0.45], [0.75, 0.3], [0.25, 0.45], [0.25, 0.3]] : [[0.25, 0.45], [0.25, 0.3], [0.75, 0.45], [0.75, 0.3]]);
      if (end) {
        loose('living', 'pendant', end[0], end[1], 0, { y: 1.5 });
        loose('living', 'rug', end[0], end[1], 1, { w: 2.5, d: 1.9, art: theme.rug === 'rugA' ? 'rugB' : 'rugA' });
      }
    }
    if (alt) wall('living', 'fireplace', [0, out], 1.5, 0.5, {}, { tall: true });
    else wall('living', 'sofa', [0, out, 2], 0.98, 0.95, { w: 0.98, css: theme.sofa });
    wall('living', 'shelf', [0, out, mid, 2], 1.0, 0.36, { w: 1.0, h: 1.95, css: theme.joinery }, { tall: true, want: 0.1 });
    wall('living', alt ? 'plant' : 'floorLamp', [2, out], 0.45, 0.45, alt ? { h: 1.2 } : {}, { want: 0 });
    wall('living', alt ? 'floorLamp' : 'plant', [out, 2], 0.45, 0.45, alt ? {} : { h: 1.1 }, { want: 1 });
    if (!roomOf('hall')) wall('living', 'entry', [mid], 0.9, 0.34, { css: theme.joinery }, { want: 0.8 });
    else {
      wall('hall', 'entry', [mid, 0], 0.9, 0.34, { css: theme.joinery }, { want: 0.6 });
      wall('hall', 'plant', [mid, 0, 2], 0.45, 0.45, { h: 1.2 }, { want: 0 });
      hang('hall', 'picture', [mid, 0, out], 0.6, { w: 0.55, h: 0.7, art: theme.art[1], css: OAK });
    }
    hang('living', 'picture', [out, 0, mid], 1.0, { w: 0.95, h: 0.7, art: theme.art[0], css: OAK });
    [[-0.95, 'coats'], [-0.95, 'shoes'], [0.95, 'umbrellas']].forEach(function (c) {
      loose('living', c[1], c[0] * m, D / 2 - INSET - 0.02, 2, {});
    });

    /* kitchen: the run of units, then a table to eat at */
    var long = ['fridge', 'drawers', 'stove', 'door', 'sink', 'washer', 'door'];
    var runs = [long, ['fridge', 'door', 'sink', 'drawers', 'stove', 'door'], ['fridge', 'stove', 'sink', 'drawers'], ['fridge', 'sink', 'stove']];
    for (var i = 0; i < runs.length; i++) {
      var run = runs[i], total = run.reduce(function (t, p) { return t + (p === 'fridge' ? 0.74 : 0.6); }, 0);
      var units = wall('kitchen', 'kitchen', [0, out, mid, 2], total, 0.68, { run: run, css: theme.unit, pull: BRASS }, { want: 0.2 });
      if (!units) continue;
      /* the fridge stands clear of the glass, or the run does without */
      var glass = panes(units.side), sign = units.turn === 0 || units.turn === 3 ? 1 : -1;
      var fridge = units.u - sign * (total / 2 - 0.37);
      var blocked = glass.some(function (p) { return Math.abs(p[0] - fridge) < (p[1] + 0.74) / 2; });
      var opts = items[items.length - 1][4];
      if (blocked) opts.run = run = ['drawers'].concat(run.slice(1));
      opts.gap = glass.map(function (p) { var c = (p[0] - units.u) * sign; return [c - p[1] / 2, c + p[1] / 2]; });
      /* no extractor across a window: the stove changes places with a
         cupboard that stands before solid wall, or goes without one */
      var across = function (k) {
        var x = -total / 2;
        for (var j = 0; j < k; j++) x += run[j] === 'fridge' ? 0.74 : 0.6;
        return opts.gap.some(function (g) { return x + 0.6 > g[0] - 0.02 && x < g[1] + 0.02; });
      };
      total = run.reduce(function (t, p) { return t + (p === 'fridge' ? 0.74 : 0.6); }, 0);
      var stove = run.indexOf('stove');
      if (across(stove)) {
        var free = run.findIndex(function (p, j) { return (p === 'door' || p === 'drawers') && !across(j); });
        if (free >= 0) {
          run = opts.run = run.slice();
          run[stove] = run[free];
          run[free] = 'stove';
        } else opts.hood = false;
      }
      opts.things = [['microwave', total / 2 - 0.3, 0.2], ['kettle', -total / 2 + 1.05, 0.2]];
      break;
    }
    var kr = roomOf('kitchen');
    if (kr[3] - kr[1] > 5.5 && kr[4] - kr[2] > 3.4) {
      var isle = stand('kitchen', 'island', 1.7, 1.6, 0, { w: 1.6, css: theme.unit }, [[0.3, 0.55], [0.7, 0.55], [0.25, 0.6], [0.75, 0.6]]);
      if (isle) loose('kitchen', 'pendant', isle[0], isle[1], 0, {});
      wall('kitchen', 'shelf', [mid, out, 2], 1.1, 0.36, { w: 1.1, h: 1.95, css: theme.joinery }, { tall: true });
      wall('kitchen', 'plant', [out, mid, 2], 0.45, 0.45, { h: 1.0 }, { want: 1 });
    }
    var eats = roomOf('dining') ? 'dining' : 'kitchen';
    var table2 = stand(eats, 'dining', 1.6, 1.7, 0, { w: 1.1, css: theme.joinery, seat: theme.sofa }, SPOTS);
    if (table2) loose(eats, 'pendant', table2[0], table2[1], 0, { y: 1.5 });
    if (eats === 'dining') {
      if (table2) loose('dining', 'rug', table2[0], table2[1], 1, { w: 2.2, d: 1.8, art: theme.rug });
      wall('dining', 'dresser', [out, 0, mid, 2], 1.25, 0.52, { w: 1.2, css: theme.joinery }, { tall: true });
      wall('dining', 'shelf', [0, out, mid], 1.0, 0.36, { w: 1.0, h: 1.95, css: theme.joinery }, { tall: true, want: 0.9 });
      wall('dining', 'plant', [out, 0, 2], 0.45, 0.45, { h: 1.1 }, { want: 0 });
      hang('dining', 'picture', [out, 0, mid], 1.0, { w: 0.95, h: 0.7, art: theme.art[1], css: OAK });
      /* a big kitchen is for living in: a table for breakfast, a dresser */
      var snack = stand('kitchen', 'dining', 1.6, 1.7, 1, { w: 1.1, css: theme.joinery, seat: theme.sofa }, SPOTS);
      if (snack) loose('kitchen', 'pendant', snack[0], snack[1], 0, { y: 1.5 });
      wall('kitchen', 'dresser', [out, 0, mid, 2], 1.25, 0.52, { w: 1.2, css: theme.joinery }, { tall: true, want: 0.2 });
      wall('kitchen', 'plant', [out, 2, mid], 0.45, 0.45, { h: 1.1 }, { want: 1 });
      hang('kitchen', 'picture', [mid, out, 0], 1.0, { w: 0.95, h: 0.7, art: theme.art[0], css: OAK });
    }
    hang('kitchen', 'clock', [mid, out, 0], 0.5);

    /* bedroom, where it is not upstairs only */
    var bed = null, widths = [1.55, 1.4, 0.95];
    for (var k = 0; !bed && roomOf('bedroom') && k < widths.length; k++) {
      bed = wall('bedroom', 'bed', [mid, 2, out, 0], widths[k] + 0.12, 2.16, { w: widths[k], css: theme.joinery, quilt: theme.quilt });
    }
    if (bed) {
      var phone = false;
      [-1, 1].forEach(function (a) {
        var u = bed.u + a * (widths[k - 1] / 2 + 0.33), p = bed.side.at(u, 0.02), q = bed.side.at(u + 0.24, 0.42), q0 = bed.side.at(u - 0.24, 0.01);
        var box = [Math.min(q[0], q0[0]), Math.min(q[1], q0[1]), Math.max(q[0], q0[0]), Math.max(q[1], q0[1])];
        if (u - 0.24 < bed.side.a || u + 0.24 > bed.side.b || !keep(box)) return;
        loose('bedroom', 'nightstand', p[0], p[1], bed.turn, { css: theme.joinery, item: phone ? '' : 'phone' });
        phone = true;
      });
    }
    if (roomOf('bedroom')) {
      wall('bedroom', 'dresser', [out, 0, 2, mid], 1.15, 0.52, { w: 1.1, css: theme.joinery }, { tall: true });
      wall('bedroom', 'wardrobe', [0, 2, out, mid], 0.95, 0.64, { w: 0.9, css: theme.joinery }, { tall: true, want: 0.9 });
      hang('bedroom', 'picture', [0, out, 2], 0.6, { w: 0.55, h: 0.7, art: theme.art[1], css: OAK });
      wall('bedroom', 'basket', [2, out, 0], 0.45, 0.45, {}, { want: 1 });
    }

    /* bath */
    var tubbed = wall('bath', 'tub', [0, mid, 2], 1.75, 0.8, { w: 1.7 }) || wall('bath', 'tub', [0, mid, 2], 1.45, 0.8, { w: 1.4 });
    wall('bath', 'vanity', [mid, 2, 0, out], 0.9, 0.52, { w: 0.85, css: theme.unit }, { tall: true });
    wall('bath', 'toilet', [mid, 2, 0, out], 0.55, 0.76, {}, { want: tubbed ? 0.9 : 0.5 });
    hang('bath', 'towels', [2, mid, out, 0], 0.65);

    if (roomOf('study')) {
      wall('study', 'desk', [mid, 0, 2], 1.4, 1.15, { css: theme.joinery }) ||
        wall('study', 'desk', [mid, 0, 2, out], 1.15, 1.15, { w: 1.1, css: theme.joinery });
      wall('study', 'shelf', [0, 2, mid], 1.0, 0.36, { w: 1.0, css: theme.joinery }, { tall: true, want: 0.8 });
      wall('study', 'sofa', [2, 0, mid], 0.98, 0.95, { w: 0.95, css: theme.sofa });
      hang('study', 'picture', [mid, 2, 0], 1.0, { w: 0.95, h: 0.65, art: 'view', y: 1.75 });
    } else {
      /* no study: the desk goes where there is room */
      roomOf('bedroom') && wall('bedroom', 'desk', [out, 2, 0], 1.15, 1.1, { w: 1.1, css: theme.joinery }) ||
        wall('living', 'desk', [0, mid, out], 1.15, 1.1, { w: 1.1, css: theme.joinery });
    }
    plan.rooms.forEach(function (r) { loose(r[0], 'ceilingLamp', (r[1] + r[3]) / 2, (r[2] + r[4]) / 2, 0, {}); });

    look.behind = taken;
    var from = walk();
    goals().forEach(function (g) {
      if (route[g[0]]) return;
      var path = [], c = cell(g[1], g[2]);
      while (from[c] >= 0 && from[c] !== c) { path.push(c); c = from[c]; }
      path.push(c);
      path.reverse();
      route[g[0]] = path.filter(function (p, i) { return !i || i === path.length - 1 || p - path[i - 1] !== path[i + 1] - p; })
        .map(function (p) { return [Math.round(((p % cols + 0.5) * GRID - W / 2) * 100) / 100, Math.round(((Math.floor(p / cols) + 0.5) * GRID - D / 2) * 100) / 100]; });
    });
    plan.route = route;
    return look;
  }

  /* pieces that lie on a worktop are called with a height, not options */
  function place(s, item) {
    var name = item[0], o = item[4] || {}, first = name === 'fireplace' && s.colliders.length;
    s.at(item[1], 0, item[2], (item[3] || 0) * PI / 2, function () {
      if (name === 'microwave') F.microwave(s, 0, o.y, 0); else F[name](s, o);
    });
    /* brick: a car does not push through it */
    if (name === 'fireplace') s.colliders.slice(first).forEach(function (c) { c.solid = true; });
  }

  /* ---- rooms ---- */

  /* a flat field from p along u and v (unit vectors), with holes, cut fine
     enough to carry soft shadows */
  function field(s, p, u, v, lu, lv, holes, o, step) {
    step = s.coarse || step;
    function cuts(L, a, b) {
      var list = [], n = Math.ceil(L / step), i;
      for (i = 0; i <= n; i++) list.push(i === n ? L : L * i / n);   /* exactly L, or the last strip is lost */
      holes.forEach(function (h) { list.push(h[a], h[b]); });
      list = list.filter(function (x) { return x >= 0 && x <= L; }).sort(function (x, y) { return x - y; });
      return list.filter(function (x, k) { return !k || x - list[k - 1] > 1e-5; });
    }
    var us = cuts(lu, 0, 1), vs = cuts(lv, 2, 3), g = { pos: [], nor: [], uv: [], idx: [] };
    var n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    vs.forEach(function (b) {
      us.forEach(function (a) {
        for (var k = 0; k < 3; k++) { g.pos.push(p[k] + u[k] * a + v[k] * b); g.nor.push(n[k]); }
        g.uv.push(a, b);
      });
    });
    for (var j = 1; j < vs.length; j++) for (var i = 1; i < us.length; i++) {
      var mu = (us[i] + us[i - 1]) / 2, mv = (vs[j] + vs[j - 1]) / 2;
      if (holes.some(function (h) { return mu > h[0] && mu < h[1] && mv > h[2] && mv < h[3]; })) continue;
      var a = (j - 1) * us.length + i - 1, c = a + us.length;
      g.idx.push(a, a + 1, c + 1, a, c + 1, c);
    }
    s.add(g, 0, 0, 0, mix(o, { noShadow: true }));
  }

  function* buildRooms(s, plan, look, door) {
    var rooms = [], TRIM = paint('#f3f0e8', 0.3);
    var openings = [];                    /* x, z, width, from, to, type */
    plan.windows.forEach(function (w) { openings.push({ x: w[0], z: w[1], w: w[2], y0: w[4], y1: Math.min(w[4] + w[3], CEIL - 0.03), top: w[4] + w[3], type: 'window' }); });
    (plan.slots || []).forEach(function (w) { openings.push({ x: w[0], z: w[1], w: w[2], y0: w[4], y1: Math.min(w[4] + w[3], CEIL - 0.03), top: w[4] + w[3], type: 'slot' }); });
    plan.doors.forEach(function (d) { openings.push({ x: d[0], z: d[1], w: d[2], y0: 0, y1: d[2] > 1.1 ? 2.25 : 2.05, type: d[2] >= 1 ? 'arch' : 'door' }); });
    /* a leaf swings into the room that comes last in the plan: never into a hall */
    openings.forEach(function (o) {
      plan.rooms.forEach(function (r) {
        if (o.x > r[1] - 0.01 && o.x < r[3] + 0.01 && o.z > r[2] - 0.01 && o.z < r[4] + 0.01) o.into = r[0];
      });
    });
    openings.push({ x: plan.front.x, z: plan.front.z, w: door.w, y0: 0, y1: door.h, type: 'front' });

    for (var r of plan.rooms) {
      var st = look[r[0]], x0 = r[1] + INSET, z0 = r[2] + INSET, x1 = r[3] - INSET, z1 = r[4] - INSET, w = x1 - x0, d = z1 - z0;
      var room = { name: r[0], x0: x0, z0: z0, x1: x1, z1: z1, windows: [], lamps: [], blockers: [], bright: 1, lit: 1 };
      rooms.push(room);
      field(s, [x0, 0, z1], [1, 0, 0], [0, 0, -1], w, d, [], st.floor, 0.17);
      /* the ceiling is open over the stairs */
      var well = plan.stairs ? plan.stairs.openings.slice(0, 1).filter(function (h) {
        var x = (h.x0 + h.x1) / 2, z = (h.z0 + h.z1) / 2;
        return x > r[1] && x < r[3] && z > r[2] && z < r[4];
      }).map(function (h) {
        return [h.x0 - x0, h.x1 - x0, h.z0 - z0, h.z1 - z0];
      }) : [];
      field(s, [x0, CEIL, z0], [1, 0, 0], [0, 0, 1], w, d, well, { map: 'plaster', css: '#f5f3ee' }, 0.35);
      var glass = 0;
      /* start corner, direction along the wall, the way it faces */
      [[x0, z0, 1, 0, 0, 1, w], [x1, z0, 0, 1, -1, 0, d], [x1, z1, -1, 0, 0, -1, w], [x0, z1, 0, -1, 1, 0, d]].forEach(function (q) {
        var holes = [], turn = Math.atan2(q[4], q[5]);
        openings.forEach(function (o) {
          var u = (o.x - q[0]) * q[2] + (o.z - q[1]) * q[3], off = (o.x - q[0]) * q[4] + (o.z - q[1]) * q[5];
          if (off > 0.01 || off < -0.22 || u < 0.05 || u > q[6] - 0.05) return;
          holes.push([u - o.w / 2, u + o.w / 2, o.y0, o.y1]);
          var ax = q[0] + q[2] * u, az = q[1] + q[3] * u, deep = -off;
          /* no radiator where a piece stands against the wall under it */
          var behind = (look.behind || []).some(function (b) {
            return [-0.4, 0, 0.4].some(function (k) {
              var x = ax + q[2] * k * o.w + q[4] * 0.1, z = az + q[3] * k * o.w + q[5] * 0.1;
              return x > b[0] && x < b[2] && z > b[1] && z < b[3];
            });
          });
          s.at(ax, 0, az, turn, function () { frame(s, o, deep, st, room, TRIM, q, behind); });
          var weight = o.type === 'window' || o.type === 'slot' ? 1 : o.type === 'arch' && o.w > 1.1 ? 0.3 : 0;
          if (!weight) return;
          var area = o.w * (o.y1 - o.y0) * weight, pts = [];
          glass += area;
          [[-0.25, 0.3], [0.25, 0.3], [-0.25, 0.75], [0.25, 0.75]].forEach(function (k) {
            pts.push([ax + q[2] * k[0] * o.w - q[4] * 0.02, o.y0 + (o.y1 - o.y0) * k[1], az + q[3] * k[0] * o.w - q[5] * 0.02]);
          });
          room.windows.push({ p: pts, n: [q[4], q[5]], area: area });
        });
        var P3 = [q[0], 0, q[1]], U = [q[2], 0, q[3]], V = [0, 1, 0];
        if (st.tiled) {
          var low = holes.map(function (h) { return h.slice(); });
          field(s, P3, U, V, q[6], 1.35, low, { map: 'tiles', css: st.tiled, gloss: 0.6 }, 0.22);
          field(s, [q[0], 1.35, q[1]], U, V, q[6], CEIL - 1.35, holes.map(function (h) { return [h[0], h[1], h[2] - 1.35, h[3] - 1.35]; }), { map: 'plaster', css: st.wall }, 0.24);
        } else {
          field(s, P3, U, V, q[6], CEIL, holes, { map: 'plaster', css: st.wall }, 0.24);
        }
        /* skirting between the doors, moulding under the ceiling */
        s.at(q[0], 0, q[1], turn, function () {
          var gaps = holes.filter(function (h) { return h[2] === 0; }).sort(function (a, b) { return a[0] - b[0]; }), from = 0;
          gaps.concat([[q[6], q[6]]]).forEach(function (h, i) {
            var to = h[0] - (i < gaps.length ? 0.07 : 0), L = to - from;
            if (L > 0.03) {
              s.box(L, 0.11, 0.016, from + L / 2, 0, 0.008, mix(TRIM, { seg: 0.3, noShadow: true }));
            }
            from = h[1] + 0.07;
          });
          /* none across the top of the stairs */
          var runs = [[0, q[6]]];
          if (r[0] === 'living' && plan.stairs && !q[2]) {
            var f = plan.stairs.flights[0];
            if (Math.abs(q[0] - f.x0) < 0.01 || Math.abs(q[0] - f.x1) < 0.01) {
              var ends = [(f.zTop - q[1]) / q[3], (f.zBottom - q[1]) / q[3]].sort(function (a, b) { return a - b; });
              runs = [[0, ends[0]], [ends[1], q[6]]];
            }
          }
          runs.forEach(function (u) {
            if (u[1] - u[0] > 0.02) s.box(u[1] - u[0], 0.05, 0.04, (u[0] + u[1]) / 2, CEIL - 0.05, 0.02, mix(TRIM, { seg: 0.35, noShadow: true }));
          });
          if (!st.tiled) return;
          /* the edge of the tiles stops at every opening it would cross */
          var at = 0;
          holes.filter(function (h) { return h[2] < 1.34 && h[3] > 1.34; }).sort(function (a, b) { return a[0] - b[0]; })
            .concat([[q[6] + 0.07, q[6]]]).forEach(function (h) {
              var L = h[0] - 0.07 - at;
              if (L > 0.03) s.box(L, 0.02, 0.014, at + L / 2, 1.34, 0.006, mix(TRIM, { noShadow: true }));
              at = h[1] + 0.07;
            });
        });
      });
      /* small windows leave a room dim, large ones fill it */
      room.bright = Math.max(0.55, Math.min(1.25, 0.5 + 5 * glass / (w * d)));
      yield;
    }
    (plan.posts || []).forEach(function (p) {
      var side = Math.abs(p[1]) < plan.front.z - 0.01, k = side ? Math.sign(p[0]) : Math.sign(p[1]);
      s.box(side ? 0.02 : p[2] + 0.02, p[3] + 0.04, side ? p[2] + 0.02 : 0.02, side ? p[0] - k * 0.11 : p[0], p[4] - 0.02,
        side ? p[1] : p[1] - k * 0.11, mix(TRIM, { noShadow: true }));
    });
    return rooms;
  }

  /* what goes round an opening, seen from one room. x along the wall, +z
     into the room; the wall is deep thick behind z = 0 */
  function frame(s, o, deep, st, room, TRIM, q, behind) {
    var w = o.w, h = o.y1 - o.y0, t = 0.07, T = mix(TRIM, { noShadow: true });
    var slot = o.type === 'slot';
    /* a facade window can reach above the ceiling: the lintel behind it */
    if (o.top > o.y1 + 0.001) s.box(w + 0.02, o.top - o.y1 + 0.02, 0.012, 0, o.y1, 0.006, T);
    [-1, 1].forEach(function (k) {
      if (!slot) s.box(t, h + (o.y0 ? t : 0) + t, 0.02, k * (w / 2 + t / 2), o.y0 - (o.y0 ? t : 0), 0.01, T);
      s.box(0.012, h, deep + 0.021, k * (w / 2 - 0.002), o.y0, 0.0105 - deep / 2, T);
    });
    if (!slot) s.box(w + 2 * t + 0.02, t, 0.024, 0, o.y1, 0.012, T);
    s.box(w, 0.012, deep + 0.025, 0, o.y1 - 0.01, 0.0125 - deep / 2, T);
    if (slot) {
      s.box(w, 0.012, deep + 0.025, 0, o.y0 - 0.002, 0.0125 - deep / 2, T);
      return;
    }
    if (o.type === 'window') {
      s.box(w + 0.2, 0.03, deep + 0.09, 0, o.y0 - 0.03, 0.045 - deep / 2, mix(T, { r: 0.008 }));
      if (o.w > 0.95 && o.y0 < 0.95 && !st.tiled && !behind) {      /* radiator */
        s.box(w * 0.85, 0.46, 0.06, 0, 0.14, 0.07, paint('#efece4', 0.4));
        for (var i = 0, n = Math.floor(w * 0.85 / 0.055); i < n; i++) s.box(0.034, 0.44, 0.02, -w * 0.425 + (i + 0.5) * w * 0.85 / n, 0.15, 0.108, mix(paint('#f3f0e8', 0.4), { noShadow: true }));
      }
      if (st.drape && w > 0.95) {
        var cw = Math.min(0.42, w * 0.27), rail = Math.min(o.y1 + 0.17, CEIL - 0.08);
        s.box(w + 0.7, 0.024, 0.024, 0, rail, 0.11, mix(metal('#54483c'), { noShadow: true }));
        [-1, 1].forEach(function (k) {
          s.ball(0.026, k * (w / 2 + 0.36), rail + 0.012, 0.11, metal('#54483c'));
          F.drape(s, k * (w / 2 + 0.3 - cw / 2), 0.06, 0.11, cw, rail - 0.05, st.drape);
        });
      } else if (w > 0.6 && !st.tiled) {                 /* roller blind */
        s.box(w - 0.03, 0.05, 0.05, 0, o.y1 - 0.06, -0.06, mix(cloth('#e6dfce', 0.02), { noShadow: true }));
        s.box(w - 0.05, 0.2, 0.006, 0, o.y1 - 0.24, -0.06, mix(cloth('#e6dfce', 0.002), { noShadow: true }));
      } else if (o.y1 < 2.25) F.plantPot(s, 0, o.y0, 0.0);
    } else if (o.type === 'door' && o.into === room.name) {   /* the leaf stands open */
      /* In the cottage the other jamb keeps the foot of the bed clear.
         The leaf and its walking collider share this hinge transform. */
      var hx = st.hingeRight ? w / 2 : -w / 2, open = st.hingeRight ? 1.5 - PI : -1.5;
      var leaf = { room: room.name, width: w, closed: st.hingeRight ? -1.5 : 1.5 };
      s.doors.push(leaf);
      leaf.into = new THREE.Vector3(0, 0, 1).transformDirection(s.stack[s.stack.length - 1]);
      s.at(hx, 0, 0.02, open + leaf.closed, function () {
        s.solid(w, 0.05, 2.0, w / 2, 0);
        leaf.shut = s.colliders.pop();
      });
      s.at(hx, 0, 0.02, open, function () {
        leaf.hinge = new THREE.Vector3().setFromMatrixPosition(s.stack[s.stack.length - 1]);
        s.owner = leaf;
        s.box(w - 0.01, 2.03, 0.04, w / 2, 0.01, 0, paint('#efebe1', 0.35));
        [-1, 1].forEach(function (k) {
          [[0.14, 0.74], [1.02, 0.84]].forEach(function (r) { s.box(w - 0.26, r[1], 0.01, w / 2, r[0], k * 0.021, mix(paint('#e7e2d6', 0.3), { r: 0.004 })); });
        });
        s.owner = null;
        s.solid(w, 0.05, 2.0, w / 2, 0);
        leaf.collider = s.colliders[s.colliders.length - 1];
      });
    }
    if (o.type !== 'window') s.box(w, 0.012, deep + 0.01, 0, -0.005, -deep / 2, mix(wood('#8a6440', 0.3), { noShadow: true, seg: 0.15 }));
    if (o.type === 'front') s.box(0.72, 0.012, 0.46, 0, 0, 0.36, mix(cloth('#6d5a45', 0.004), { noShadow: true }));
    if (o.type !== 'window' && w < 1.1) {               /* light switch */
      s.box(0.08, 0.12, 0.01, w / 2 + 0.2, 1.05, 0.006, mix(paint('#fbfaf6', 0.5), { noShadow: true }));
      s.box(0.035, 0.06, 0.008, w / 2 + 0.2, 1.08, 0.013, mix(paint('#fbfaf6', 0.5), { noShadow: true }));
    }
  }
  F.plantPot = function (s, x, y, z) {
    s.cyl(0.035, 0.048, 0.08, x, y, z, paint('#b9643f', 0.2));
    for (var i = 0; i < 7; i++) s.ball(0.035, x + Math.cos(i * 2.4) * 0.03, y + 0.1 + (i % 3) * 0.022, z + Math.sin(i * 2.4) * 0.025, mix(paint(i % 2 ? '#547f45' : '#3f6b35', 0.1), { sy: 0.7 }));
  };

  /* Store the geometry once, in the piece's own frame. The house keeps
     its own transforms and walking boxes. Warm one piece per entry slice
     after the front door is usable, then bake its self-shadow in the worker. */
  var furniture = new Map();
  function furnishing(item) {
    var key = JSON.stringify(item);
    if (!furniture.has(key)) {
      var shop = new Shop(), group = new THREE.Group(), saved = seed;
      shop.lamps = [];
      seed = 99;
      try { place(shop, [item[0], 0, 0, 0, item[1]]); }
      finally { seed = saved; }
      var job = merge(shop.parts, group);
      while (!job.next().done) {}
      furniture.set(key, { group: group, shop: shop });
    }
    return furniture.get(key);
  }

  function furnitureCopy(item) {
    var group = furnishing(item).group.clone();
    group.children.forEach(function (mesh) { mesh.onBeforeRender = followDay; });
    return group;
  }

  function* shadeFurniture() {
    var parts = [], rooms = [], pending = [];
    for (var entry of furniture.values()) {
      var s = entry.shop;
      if (!s) continue;
      pending.push(entry);
      s.parts.forEach(function (p) { p.room = rooms.length; parts.push(p); });
      rooms.push({ x0: -2, x1: 2, z0: 0, z1: 4, bright: 1.15, lit: 1,
        blockers: s.blockers, lamps: s.lamps.concat([{ p: [0, 2.36, 1.6], power: 1.5 }]),
        windows: [{ p: [[0, 1.5, 4]], n: [0, 0, -1], area: 2.5 }] });
    }
    if (!pending.length) return;
    yield* lightRooms(parts, rooms, true);
    parts.forEach(function (p) { p.sun.set(p.day); p.warm.set(p.lamp); });
    for (var entry of pending) {
      entry.group.children.forEach(function (mesh) {
        mesh.geometry.attributes.color.needsUpdate = true;
        mesh.geometry.attributes.lampTint.needsUpdate = true;
      });
      entry.shop = null;
    }
  }

  function planned(kind) {
    var plans = models.buildings.homePlans;
    if (String(kind).indexOf('street:') === 0) {
      var p = kind.split(':').map(Number), plan = streetPlan(p[1], p[2], p[3], p[4]);
      return { kind: kind, plan: plan, look: streetPlans[kind].look };
    }
    if (!plans[kind]) kind = 'cottage';
    return { kind: kind, plan: plans[kind], look: HOMES[kind] };
  }

  /* Has a workshop make all of a home's parts; gives the rooms they light. */
  function* assemble(s, plan, look) {
    s.lamps = [];
    var rooms = yield* buildRooms(s, plan, look, { w: 0.96, h: 2.08 });
    if (plan.stairs) RC.models.houseStairs.build(s, plan.stairs, look, plan.slots);
    for (var item of look.items) {
      if (s.pieces && RC.furnitureImpact && RC.furnitureImpact.movable(item[0])) loosePiece(s, item);
      else place(s, item);
      yield;
    }
    s.blockers.forEach(function (b) { roomAt(rooms, (b[0] + b[3]) / 2, (b[2] + b[5]) / 2).blockers.push(b); });
    s.lamps.forEach(function (l) { roomAt(rooms, l.p[0], l.p[2]).lamps.push(l); });
    return rooms;
  }

  /* A piece that can be knocked about keeps track of what is its own. */
  function loosePiece(s, item) {
    var p = { name: item[0], parts: [] }, c = s.colliders.length, v = s.valuables.length;
    s.owner = p;
    place(s, item);
    s.owner = null;
    p.colliders = s.colliders.slice(c);
    p.valuables = s.valuables.slice(v);
    if (p.colliders.length) s.pieces.push(p);
    else s.parts.forEach(function (part) { if (part.owner === p) part.owner = null; });
  }

  /* One piece of furniture made by a workshop, where m puts it. */
  function piece(item, s, m) {
    var was = seed;
    seed = 99;
    s.stack.push(m);
    place(s, [item[0], 0, 0, 0, item[1]]);
    s.stack.pop();
    seed = was;
  }

  /* The same home made at once by another workshop (distant-rooms.js). A
     home being furnished meanwhile keeps its row of random numbers. */
  function sketch(kind, s) {
    var home = planned(kind), was = seed, job, step;
    seed = 99;
    job = assemble(s, home.plan, home.look);
    do { step = job.next(); } while (!step.done);
    seed = was;
    return step.value;
  }

  function* prepare(kind, background) {
    var home = planned(kind), plan = home.plan, look = home.look;
    kind = home.kind;
    if (!mapSteps) mapSteps = paintMaps();
    while (!mapSteps.next().done) yield;
    /* Spread first-use canvas uploads over the approach too. */
    var renderer = RC.core && RC.core.renderer;
    if (background && renderer && renderer.initTexture) {
      for (var name in maps) {
        if (uploaded[name]) continue;
        renderer.initTexture(maps[name]);
        uploaded[name] = true;
        yield;
      }
    }
    seed = 99;
    var s = new Shop();
    s.pieces = [];
    var rooms = yield* assemble(s, plan, look);

    var g = new THREE.Group(), inner = new THREE.Group();
    g.name = 'home-inside-' + kind;
    inner.position.y = plan.floorY;
    g.add(inner);
    yield* merge(s.parts.filter(function (p) { return !p.owner || p.owner.parts; }), inner);
    for (var v of s.valuables) {
      v.object = new THREE.Group();
      v.object.name = 'valuable-' + v.kind;
      yield* merge(s.parts.filter(function (p) { return p.owner === v; }), v.object);
      /* its own place as the origin, so it can be picked up */
      var c = new THREE.Box3().setFromObject(v.object).getCenter(new THREE.Vector3());
      v.object.children.forEach(function (m) { m.geometry.translate(-c.x, -c.y, -c.z); });
      v.object.position.copy(c);
      inner.add(v.object);
    }
    for (var d of s.doors) {
      d.object = new THREE.Group();
      d.object.name = 'door-' + d.room;
      yield* merge(s.parts.filter(function (p) { return p.owner === d; }), d.object);
      var h = d.hinge;
      /* Light the leaf as it hangs shut, both faces as the one towards the
         room: open it lies in the wall's shade, and it swings both faces
         into view. */
      var turn = new THREE.Matrix4().makeRotationY(d.closed), at = new THREE.Vector3();
      var front = function (v) {
        var k = v.dot(d.into);
        return k < 0 ? v.addScaledVector(d.into, -2 * k) : v;
      };
      s.parts.forEach(function (p) {
        if (p.owner !== d) return;
        for (var i = 0; i < p.pos.length; i += 3) {
          front(at.fromArray(p.pos, i).sub(h).applyMatrix4(turn)).add(h).toArray(p.pos, i);
          front(at.fromArray(p.nor, i).applyMatrix4(turn)).toArray(p.nor, i);
        }
      });
      d.object.children.forEach(function (m) { m.geometry.translate(-h.x, -h.y, -h.z); });
      d.object.position.copy(h);
      delete d.hinge;
      delete d.into;
      inner.add(d.object);
    }
    if (plan.stairs && plan.stairs.flights.length) inner.add(RC.models.houseStairs.band(plan.stairs, CEIL, plan.slots));
    /* walls as obstacles: every wall line, less its doorways */
    plan.rooms.forEach(function (r) {
      [[r[1], r[2], r[3], r[2]], [r[1], r[4], r[3], r[4]], [r[1], r[2], r[1], r[4]], [r[3], r[2], r[3], r[4]]].forEach(function (l) {
        var alongX = l[1] === l[3], a = alongX ? l[0] : l[1], b = alongX ? l[2] : l[3], line = alongX ? l[1] : l[0];
        var cuts = plan.doors.map(function (d) { return { at: alongX ? d[0] : d[1], line: alongX ? d[1] : d[0], w: d[2] }; });
        cuts.push({ at: alongX ? plan.front.x : 1e9, line: plan.front.z - 0.1, w: 0.96 });
        cuts = cuts.filter(function (c) { return Math.abs(c.line - line) < 0.02 && c.at > a && c.at < b; }).sort(function (x, y) { return x.at - y.at; });
        var from = a - INSET;
        cuts.concat([{ at: b + INSET, w: 0 }]).forEach(function (c) {
          var to = c.at - c.w / 2;
          if (to - from > 0.02) {
            s.colliders.push(alongX ? { x0: from, x1: to, z0: line - INSET, z1: line + INSET, top: CEIL, wall: true } :
              { x0: line - INSET, x1: line + INSET, z0: from, z1: to, top: CEIL, wall: true });
          }
          from = c.at + c.w / 2;
        });
      });
    });
    g.userData = {
      kind: kind, floorY: plan.floorY, height: CEIL,
      rooms: rooms.map(function (r) { return { name: r.name, x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1, lamps: r.lamps }; }),
      entry: { x: plan.front.x, z: plan.front.z - 0.75, heading: 0 },
      colliders: s.colliders,
      valuables: s.valuables,
      doors: s.doors,
      supports: s.supports,
      pieces: s.pieces
    };
    look.items.forEach(function (item) {
      if (item[0] === 'dresser') dresserGlass(g, item);
    });
    if (background) {
      yield* warmShaders(renderer, g);
      yield g;
    }
    if (background && plan.stairs && models.upperRooms) {
      for (var piece of models.upperRooms.items) {
        if (models.upperFurnishings) models.upperFurnishings.warm(piece);
        else furnishing(piece);
        yield;
      }
    }
    yield* lightRooms(s.parts, rooms, background);
    s.parts.forEach(function (p) {
      p.sun.set(p.day);
      p.warm.set(p.lamp);
    });
    inner.traverse(function (mesh) {
      /* the door handles are not baked */
      if (!mesh.isMesh || !mesh.geometry.attributes.lampTint) return;
      mesh.geometry.attributes.color.needsUpdate = true;
      mesh.geometry.attributes.lampTint.needsUpdate = true;
    });
    if (background && plan.stairs) yield* shadeFurniture();
    return g;
  }

  /* Static previews still use the synchronous factory. Gameplay advances
     the same builder a step at a time, preserving the furniture seed. */
  function home(kind) {
    var job = prepare(kind, false), step;
    do { step = job.next(); } while (!step.done);
    return step.value;
  }

  models.interiors = {
    setReflectionQuality: setReflectionQuality,
    warmPlayer: warmPlayer,
    furniture: furnitureCopy,
    finishRoom: function (geo, map) {
      var mesh = new THREE.Mesh(geo, material(map));
      mesh.onBeforeRender = followDay;
      return mesh;
    },
    home: home,
    prepare: function (kind) { return prepare(kind, true); },
    kinds: Object.keys(HOMES),
    themes: THEMES,
    TILE: TILE,
    streetPlan: streetPlan,
    Shop: Shop,
    sketch: sketch,
    piece: piece,
    roomAt: roomAt,
    light: function (part, rooms) { lightPart(part, rooms, 0, 0, part.pos.length / 3); },
    night: night,
    followDay: followDay,
    setNight: function (k) { night.value = k; }
  };
})();
