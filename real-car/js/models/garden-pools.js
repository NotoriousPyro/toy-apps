/* Backyard swimming pools on some of the larger plots of world/city-lots.js.
 *
 * RC.gardenPools = {
 *   build(parcels, keep)  picks the plots, sets their lot.pool, returns the
 *                         THREE.LODs; keep: spots { x0, x1, z0, z1 } in the
 *                         world that stay clear
 *   sites                 [{ x, z, turn, a, b, n, rect, colour }]
 *   floorAt(x, z)         depth of the basin or its steps there, else null
 *   hold(from, pos)       a walker in deep water leaves only by the steps or
 *                         the ladder; changes pos
 *   cut(shader)           opens the lawn over every basin (world.js)
 * }
 * A pool's own frame has u along the plot's x and v towards its house: the
 * steps are at -u, the ladder at +u. Its outline is |u/a|^n + |v/b|^n = 1.
 * To a car it is a solid block as high as the coping.
 */
window.RC = window.RC || {};
RC.gardenPools = (function () {
  'use strict';

  var HALF_U = 4.2, HALF_V = 2.7;   /* the paved area */
  var IN = 0.8;                     /* clear of the boundaries */
  var COPING = 0.3;
  var DEPTH = 1.35, WATER = -0.12;
  var TREAD = 0.4, RISE = 0.34, STEPS = 3;
  var FOOT = 0.4;                   /* m, how close to a wall he stands */
  var SHAPES = [{ a: 2.6, b: 1.5, n: 12 }, { a: 2.6, b: 1.55, n: 4 }, { a: 2.75, b: 1.6, n: 2.2 }];
  var TOWELS = [0xc0392b, 0x1f6fb2, 0xe0a100, 0x2e8b57];
  var sites = [];
  var materials = null;

  function local(s, x, z) {
    var dx = x - s.x, dz = z - s.z, c = Math.cos(s.turn), n = Math.sin(s.turn);
    return { u: dx * c - dz * n, v: dx * n + dz * c };
  }

  function inside(s, at) {
    return Math.pow(Math.abs(at.u / s.a), s.n) + Math.pow(Math.abs(at.v / s.b), s.n) < 1;
  }

  function siteAt(x, z) {
    for (var i = 0; i < sites.length; i++) {
      var s = sites[i];
      if (Math.abs(x - s.x) > 3 || Math.abs(z - s.z) > 3) continue;
      if (inside(s, local(s, x, z))) return s;
    }
    return null;
  }

  function depth(s, u) {
    var step = Math.floor((u + s.a) / TREAD);
    return step < STEPS ? -RISE * (Math.max(0, step) + 1) : -DEPTH;
  }

  function floorAt(x, z) {
    var s = siteAt(x, z);
    return s ? depth(s, local(s, x, z).u) : null;
  }

  function hold(from, pos) {
    var s = siteAt(from.x, from.z);
    if (!s) return;
    var was = local(s, from.x, from.z);
    if (depth(s, was.u) > -RISE - 0.01) return;               /* the top step */
    var to = local(s, pos.x, pos.z);
    if (to.u > s.a - 0.8 && Math.abs(to.v) < 0.5) return;     /* the ladder */
    /* A foot reaches ahead of him: any nearer the wall it would find the
       deck, and he would be drawn standing on the rim. */
    var end = to.u < 0 ? s.a + FOOT : s.a - FOOT;             /* the steps' end is open */
    var k = Math.pow(Math.abs(to.u / end), s.n) + Math.pow(Math.abs(to.v / (s.b - FOOT)), s.n);
    if (k <= 1) return;
    var f = Math.pow(k, -1 / s.n), u = to.u * f, v = to.v * f;
    var c = Math.cos(s.turn), n = Math.sin(s.turn);
    pos.x = s.x + u * c + v * n;
    pos.z = s.z - u * n + v * c;
  }

  /* ---- where ---- */

  function overlaps(a, b) { return a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0; }

  function choose(parcels, keep) {
    sites = [];
    var large = 0;
    parcels.forEach(function (lot) {
      var yard = lot.yard;
      if (lot.district !== 'outer' || !lot.pool || !yard || yard.x1 - yard.x0 < 19) return;
      var u = yard.x0 + IN + HALF_U, v = yard.z0 + IN + HALF_V;
      var a = lot.toWorld(u - HALF_U, v - HALF_V), b = lot.toWorld(u + HALF_U, v + HALF_V);
      var rect = { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x),
        z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) };
      if ((keep || []).some(function (k) { return overlaps(rect, k); })) return;
      /* most large gardens stay dry too */
      if (large++ % 3) return;
      var at = lot.toWorld(u, v), shape = SHAPES[sites.length % SHAPES.length];
      lot.pool = { x0: u - HALF_U, x1: u + HALF_U, z0: v - HALF_V, z1: v + HALF_V };
      sites.push({ x: at.x, z: at.z, turn: lot.rotationY, a: shape.a, b: shape.b, n: shape.n,
        rect: rect, colour: TOWELS[sites.length % TOWELS.length] });
    });
  }

  /* ---- the lawn over them ---- */

  function cut(shader) {
    if (!sites.length) return;
    shader.uniforms.poolAt = { value: sites.map(function (s) {
      return new THREE.Vector4(s.x, s.z, s.a, s.b);
    }) };
    shader.uniforms.poolTurn = { value: sites.map(function (s) {
      return new THREE.Vector3(Math.cos(s.turn), Math.sin(s.turn), s.n);
    }) };
    shader.vertexShader = 'varying vec2 poolXZ;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\npoolXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = [
      'varying vec2 poolXZ;',
      'uniform vec4 poolAt[' + sites.length + '];',
      'uniform vec3 poolTurn[' + sites.length + '];',
      ''].join('\n') + shader.fragmentShader.replace('void main() {', [
        'void main() {',
        'for (int i = 0; i < ' + sites.length + '; i++) {',
        '  vec2 d = poolXZ - poolAt[i].xy;',
        '  if (abs(d.x) > 3.0 || abs(d.y) > 3.0) continue;',
        '  vec3 t = poolTurn[i];',
        '  vec2 q = abs(vec2(d.x * t.x - d.y * t.y, d.x * t.y + d.y * t.x)) / poolAt[i].zw;',
        '  if (pow(q.x + 1e-5, t.z) + pow(q.y + 1e-5, t.z) < 1.0) discard;',
        '}'].join('\n'));
  }

  /* ---- shapes ---- */

  function outline(s, out) {
    var points = [];
    for (var i = 0; i < 48; i++) {
      var t = i / 48 * Math.PI * 2, c = Math.cos(t), n = Math.sin(t);
      points.push(new THREE.Vector2((s.a + out) * Math.sign(c) * Math.pow(Math.abs(c), 2 / s.n),
        (s.b + out) * Math.sign(n) * Math.pow(Math.abs(n), 2 / s.n)));
    }
    return points;
  }

  /* a flat piece in the pool's frame, with a hole */
  function flat(points, hole, y) {
    function turned(list) {
      return list.map(function (p) { return new THREE.Vector2(p.x, -p.y); });
    }
    var shape = new THREE.Shape(turned(points));
    if (hole) shape.holes.push(new THREE.Path(turned(hole)));
    var g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    g.translate(0, y, 0);
    return g;
  }

  /* the sides under an outline, tiled by the metre and darker further down */
  function wall(points, top, bottom, outward) {
    var pos = [], uv = [], colour = [], along = 0;
    function put(p, y, u) {
      pos.push(p.x, y, p.y);
      uv.push(u, y);
      var light = 1 + Math.min(0, y) * 0.3;
      colour.push(light, light, light);
    }
    for (var i = 0; i < points.length; i++) {
      var p = points[i], q = points[(i + 1) % points.length];
      var next = along + p.distanceTo(q);
      var quad = [[p, top, along], [q, bottom, next], [q, top, next],
        [p, top, along], [p, bottom, along], [q, bottom, next]];
      if (outward) quad.reverse();
      quad.forEach(function (c) { put(c[0], c[1], c[2]); });
      along = next;
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    g.computeVertexNormals();
    return g;
  }

  /* one mesh of each material */
  function Parts() { this.by = {}; }
  Parts.prototype.add = function (name, geometry, x, y, z, rx, rz) {
    var g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (rx) g.rotateX(rx);
    if (rz) g.rotateZ(rz);
    g.translate(x || 0, y || 0, z || 0);
    (this.by[name] = this.by[name] || []).push(g);
  };
  Parts.prototype.box = function (name, w, h, d, x, y, z, rx, rz) {
    this.add(name, new THREE.BoxGeometry(w, h, d), x, y, z, rx, rz);
  };
  Parts.prototype.group = function () {
    var group = new THREE.Group(), by = this.by;
    Object.keys(by).forEach(function (name) {
      var g = new THREE.BufferGeometry();
      ['position', 'normal', 'uv', 'color'].forEach(function (key) {
        var size = key === 'uv' ? 2 : 3, values = [];
        by[name].forEach(function (part) {
          var from = part.attributes[key], count = part.attributes.position.count;
          for (var i = 0; i < count * size; i++) values.push(from ? from.array[i] : 1);
        });
        g.setAttribute(key, new THREE.Float32BufferAttribute(values, size));
      });
      var mesh = new THREE.Mesh(g, materials[name]);
      mesh.name = 'pool-' + name;
      mesh.receiveShadow = true;
      mesh.castShadow = name !== 'water' && name !== 'tile' && name !== 'deck';
      group.add(mesh);
    });
    return group;
  };

  function tiles(ground, grout, cells, metres) {
    if (typeof document === 'undefined') return null;
    var map = document.createElement('canvas');
    map.width = map.height = 128;
    var c = map.getContext('2d'), size = 128 / cells;
    c.fillStyle = grout;
    c.fillRect(0, 0, 128, 128);
    for (var i = 0; i < cells; i++) {
      for (var j = 0; j < cells; j++) {
        c.fillStyle = ground[(i * 7 + j * 3) % ground.length];
        c.fillRect(i * size + 1, j * size + 1, size - 2, size - 2);
      }
    }
    var texture = new THREE.CanvasTexture(map);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(1 / metres, 1 / metres);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  }

  /* clear from above, a mirror of the sky at a low angle, always moving */
  function water() {
    var material = new THREE.MeshStandardMaterial({ color: 0x0a86b8, roughness: 0.12,
      transparent: true, opacity: 0.58, depthWrite: false });
    var clock = { value: 0 };
    material.userData.clock = clock;
    material.onBeforeCompile = function (shader) {
      shader.uniforms.clock = clock;
      shader.vertexShader = 'varying vec3 waterAt;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nwaterAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = 'uniform float clock; varying vec3 waterAt;\n' +
        shader.fragmentShader.replace('#include <output_fragment>', [
          '#include <output_fragment>',
          'vec2 p = waterAt.xz;',
          'vec2 slope = 0.05 * vec2(',
          '  sin(p.x * 5.1 + p.y * 2.3 + clock * 1.7) + sin(p.x * 2.2 - p.y * 7.3 - clock * 2.3),',
          '  sin(p.y * 4.7 - p.x * 1.9 + clock * 1.4) + sin(p.y * 2.9 + p.x * 6.1 + clock * 2.1));',
          'vec3 up = normalize(vec3(slope.x, 1.0, slope.y));',
          'vec3 eye = normalize(cameraPosition - waterAt);',
          'float mirror = pow(1.0 - max(dot(up, eye), 0.0), 3.0);',
          'float glint = smoothstep(0.07, 0.17, slope.x + slope.y);',
          'float light = clamp(dot(gl_FragColor.rgb, vec3(0.6)), 0.1, 1.0);',
          'gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.72, 0.84, 0.96) * light, mirror);',
          'gl_FragColor.rgb += glint * 0.16 * light;',
          'gl_FragColor.a = mix(gl_FragColor.a, 0.92, mirror);'
        ].join('\n'));
    };
    return material;
  }

  function makeMaterials() {
    function plain(colour, roughness, metalness) {
      return new THREE.MeshStandardMaterial({ color: colour, roughness: roughness,
        metalness: metalness || 0 });
    }
    var tile = plain(0xffffff, 0.3);
    tile.map = tiles(['#8fd0e4', '#a4dbea', '#7cc4dd'], '#e4f2f4', 8, 1);
    tile.vertexColors = true;
    var deck = plain(0xffffff, 0.9);
    deck.map = tiles(['#c9bba3', '#bfb097', '#d0c3ac'], '#93877a', 4, 2);
    materials = { tile: tile, deck: deck, coping: plain(0xe8e2d4, 0.55), water: water(),
      lane: plain(0x1d5f86, 0.4), chrome: plain(0xdfe5e8, 0.2, 0.9), wood: plain(0x8a5a33, 0.7),
      cushion: plain(0xf0ede4, 0.95), far: plain(0x3d9fc0, 0.25) };
    TOWELS.forEach(function (colour, i) { materials['towel' + i] = plain(colour, 0.95); });
  }

  function lounger(parts, x, z, towel) {
    parts.box('wood', 0.72, 0.08, 1.35, x, 0.32, z + 0.25);
    [[-0.3, -0.35], [0.3, -0.35], [-0.3, 0.8], [0.3, 0.8]].forEach(function (l) {
      parts.box('wood', 0.07, 0.3, 0.07, x + l[0], 0.15, z + l[1]);
    });
    parts.box('cushion', 0.64, 0.08, 1.3, x, 0.4, z + 0.25);
    parts.box('cushion', 0.64, 0.08, 0.68, x, 0.6, z - 0.66, 0.65);
    if (towel) parts.box(towel, 0.66, 0.02, 0.7, x, 0.45, z + 0.4);
  }

  function near(s, index) {
    var parts = new Parts(), edge = outline(s, 0), towel = 'towel' + TOWELS.indexOf(s.colour);
    /* UVs of a flat piece are metres already, as the maps want them */
    parts.add('tile', wall(edge, 0.04, -DEPTH, false));
    parts.add('tile', flat(outline(s, 0.02), null, -DEPTH));
    for (var i = 0; i < STEPS; i++) {
      /* each tread as wide as the basin there, a little into its walls */
      var u = -s.a + TREAD * (i + 0.5), top = -RISE * (i + 1);
      var wide = s.b * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u / s.a), s.n)), 1 / s.n) * 2;
      parts.box('tile', TREAD, DEPTH + top, wide, u, (top - DEPTH) / 2, 0);
      parts.box('coping', 0.06, 0.012, wide, u + TREAD / 2 - 0.03, top + 0.006, 0);
    }
    parts.box('lane', s.a, 0.006, 0.18, 0.5, -DEPTH + 0.004, 0);
    parts.add('coping', flat(outline(s, COPING), edge, 0.065));
    parts.add('coping', wall(outline(s, COPING), 0.065, 0, true));
    parts.add('deck', flat([new THREE.Vector2(-HALF_U, -HALF_V), new THREE.Vector2(HALF_U, -HALF_V),
      new THREE.Vector2(HALF_U, HALF_V), new THREE.Vector2(-HALF_U, HALF_V)],
    outline(s, COPING - 0.02), 0.022));
    parts.add('water', flat(edge, null, WATER));
    /* ladder */
    [-0.25, 0.25].forEach(function (v) {
      var rail = new THREE.TorusGeometry(0.2, 0.025, 6, 12, Math.PI);
      parts.add('chrome', rail, s.a, 0.6, v);
      parts.add('chrome', new THREE.CylinderGeometry(0.025, 0.025, 1.5, 6), s.a - 0.2, -0.15, v);
      parts.add('chrome', new THREE.CylinderGeometry(0.025, 0.025, 0.56, 6), s.a + 0.2, 0.32, v);
    });
    [-0.35, -0.65, -0.95].forEach(function (y) {
      parts.box('chrome', 0.12, 0.03, 0.5, s.a - 0.2, y, 0);
    });
    /* seating at the ends, clear of the walk round the water */
    var end = HALF_U - 0.55;
    lounger(parts, end, 0.35, index % 2 ? towel : null);
    if (index % 3) {
      lounger(parts, -end, 0.35, index % 2 ? null : towel);
      parts.add('wood', new THREE.CylinderGeometry(0.25, 0.25, 0.04, 12), -end, 0.45, -1.4);
      parts.add('chrome', new THREE.CylinderGeometry(0.03, 0.03, 0.45, 6), -end, 0.22, -1.4);
    } else {
      parts.add('wood', new THREE.CylinderGeometry(0.5, 0.5, 0.05, 16), -end, 0.72, -0.3);
      parts.add('chrome', new THREE.CylinderGeometry(0.035, 0.035, 0.72, 8), -end, 0.36, -0.3);
      [-1.2, 0.6].forEach(function (z, k) {
        parts.box(towel, 0.45, 0.06, 0.45, -end, 0.46, z);
        parts.box(towel, 0.45, 0.45, 0.06, -end, 0.72, z + (k ? 0.22 : -0.22));
        [[-0.19, -0.19], [0.19, -0.19], [-0.19, 0.19], [0.19, 0.19]].forEach(function (l) {
          parts.box('chrome', 0.035, 0.44, 0.035, -end + l[0], 0.22, z + l[1]);
        });
      });
    }
    var px = index % 2 ? end : -end, pz = -HALF_V + 0.5;
    parts.add('chrome', new THREE.CylinderGeometry(0.03, 0.03, 2.2, 8), px, 1.1, pz);
    parts.add(towel, new THREE.ConeGeometry(0.95, 0.4, 10, 1, true), px, 2.2, pz);
    parts.add('cushion', new THREE.ConeGeometry(0.93, 0.38, 10, 1, true).rotateX(Math.PI), px, 2.19, pz,
      Math.PI);
    return parts.group();
  }

  /* from far off: the water, its rim and the paving */
  function far(s) {
    var parts = new Parts(), edge = outline(s, 0);
    parts.add('far', flat(edge, null, 0.01));
    parts.add('coping', flat(outline(s, COPING), edge, 0.06));
    parts.add('deck', flat([new THREE.Vector2(-HALF_U, -HALF_V), new THREE.Vector2(HALF_U, -HALF_V),
      new THREE.Vector2(HALF_U, HALF_V), new THREE.Vector2(-HALF_U, HALF_V)],
    outline(s, COPING - 0.02), 0.022));
    return parts.group();
  }

  function build(parcels, keep) {
    choose(parcels, keep);
    if (!sites.length) return [];
    if (!materials) makeMaterials();
    return sites.map(function (s, i) {
      var pool = new THREE.LOD();
      pool.name = 'garden-pool';
      pool.position.set(s.x, 0, s.z);
      pool.rotation.y = s.turn;
      var close = near(s, i);
      pool.addLevel(close, 0);
      pool.addLevel(far(s), 70);
      close.children.forEach(function (mesh) {
        if (mesh.name !== 'pool-water') return;
        mesh.onBeforeRender = function () {
          materials.water.userData.clock.value = (Date.now() % 1000000) / 1000;
        };
      });
      pool.userData.solids = [{ x: 0, z: 0, hx: s.a + COPING, hz: s.b + COPING, swim: true }];
      return pool;
    });
  }

  return {
    build: build, floorAt: floorAt, hold: hold, cut: cut,
    get sites() { return sites; }
  };
})();
