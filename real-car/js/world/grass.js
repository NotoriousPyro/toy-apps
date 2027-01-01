/* Real Car — js/world/grass.js: blades on the lawns close to the view.
 * The lawn itself is the flat ground plane (world.js). Tufts stand on it in a
 * disc a little ahead of the camera and sink to nothing towards its rim, so
 * none appears or vanishes in sight. Nothing grows where any other surface
 * lies on the ground: roads, sidewalks, paths, drives, floors. Along such an
 * edge they are thicker and taller, so the lawn ends unevenly. */
window.RC = window.RC || {};
RC.worldParts = RC.worldParts || {};
RC.worldParts.grass = function (W) {
  'use strict';

  var CHUNK = 4, CELL = 2;      /* m: tufts are made, paving looked up, by these */
  var SPACING = 0.42;           /* m between tufts on open lawn */

  var mesh = null, paved = null, chunks = {}, shown = '';
  var uniforms = null, radius = 18, ahead = 8;

  function hash(x, z) {
    var n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
    return n - Math.floor(n);
  }

  /* Every triangle lying on or just over the ground, by the cells it may
     reach. Read once, from what stands in the scene when first needed. */
  function survey(scene) {
    paved = new Map();
    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    scene.updateMatrixWorld(true);
    (function walk(o) {
      if (o.name === 'ground' || o.name === 'sky' || o.isInstancedMesh || o.isSkinnedMesh ||
          o.userData.wheels !== undefined) return;
      if (o.isLOD) { if (o.levels.length) walk(o.levels[0].object); return; }
      if (o.isMesh && o.geometry.attributes.position) {
        var p = o.geometry.attributes.position, index = o.geometry.index;
        var count = index ? index.count : p.count;
        for (var i = 0; i + 2 < count; i += 3) {
          a.fromBufferAttribute(p, index ? index.getX(i) : i).applyMatrix4(o.matrixWorld);
          b.fromBufferAttribute(p, index ? index.getX(i + 1) : i + 1).applyMatrix4(o.matrixWorld);
          c.fromBufferAttribute(p, index ? index.getX(i + 2) : i + 2).applyMatrix4(o.matrixWorld);
          add(a, b, c);
        }
      }
      for (var k = 0; k < o.children.length; k++) walk(o.children[k]);
    })(scene);
    /* a house need not have a floor down at the ground */
    ((RC.homes && RC.homes.list) || []).forEach(function (home) { footprint(home.shell); });
    W.root.children.forEach(function (o) {
      var size = o.userData.size;
      if (size && size.height > 3 && Math.min(size.x, size.z) > 5 && !/tree/.test(o.name)) footprint(o);
    });
  }

  function footprint(o) {
    var size = o.userData.size;
    if (!size) return;
    var c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (s) {
      return o.localToWorld(new THREE.Vector3(s[0] * size.x / 2, 0, s[1] * size.z / 2)).setY(0);
    });
    add(c[0], c[1], c[2]);
    add(c[0], c[2], c[3]);
  }

  function add(a, b, c) {
    if (Math.min(a.y, b.y, c.y) > 0.4 || Math.max(a.y, b.y, c.y) < -0.1) return;
    if (Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)) < 0.002) return;
    var x0 = Math.floor(Math.min(a.x, b.x, c.x) / CELL), x1 = Math.floor(Math.max(a.x, b.x, c.x) / CELL);
    var z0 = Math.floor(Math.min(a.z, b.z, c.z) / CELL), z1 = Math.floor(Math.max(a.z, b.z, c.z) / CELL);
    if ((x1 - x0) * (z1 - z0) > 40000) return;
    var tri = [a.x, a.z, b.x, b.z, c.x, c.z];
    for (var x = x0; x <= x1; x++) {
      for (var z = z0; z <= z1; z++) {
        var key = x * 4096 + z, list = paved.get(key);
        if (list) list.push(tri); else paved.set(key, [tri]);
      }
    }
  }

  function covered(x, z) {
    var list = paved.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL));
    if (!list) return false;
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      var d1 = (x - t[2]) * (t[1] - t[3]) - (t[0] - t[2]) * (z - t[3]);
      var d2 = (x - t[4]) * (t[3] - t[5]) - (t[2] - t[4]) * (z - t[5]);
      var d3 = (x - t[0]) * (t[5] - t[1]) - (t[4] - t[0]) * (z - t[1]);
      if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) return true;
    }
    return false;
  }

  function near(x, z, r) {
    return covered(x + r, z) || covered(x - r, z) || covered(x, z + r) || covered(x, z - r);
  }

  /* [x, z, height, girth, turn] of the tufts in one square of lawn */
  function chunk(cx, cz) {
    var key = cx + ',' + cz, out = chunks[key];
    if (out) return out;
    out = chunks[key] = [];
    var n = Math.round(CHUNK / SPACING), step = CHUNK / n;
    function tuft(x, z, edge) {
      if (covered(x, z) || near(x, z, 0.03)) return;
      var r = hash(x + 3.1, z - 7.7);
      out.push([x, z, edge ? 0.8 + r * r * 1.6 : 0.55 + r * 0.7,
        0.8 + hash(z, x) * 0.5, hash(x - 1.3, z + 2.9) * 6.283]);
    }
    for (var i = 0; i < n; i++) {
      for (var j = 0; j < n; j++) {
        var x = cx * CHUNK + (i + hash(cx * n + i, cz * n + j)) * step;
        var z = cz * CHUNK + (j + hash(cz * n + j, cx * n + i + 0.5)) * step;
        var edge = near(x, z, 0.55);
        tuft(x, z, edge);
        if (!edge) continue;
        tuft(x + step * 0.5, z + (hash(x, z) - 0.5) * step, true);
        tuft(x + (hash(z, x + 1) - 0.5) * step, z + step * 0.5, true);
        /* and here and there a clump right against the edge */
        for (var e = 0; e < 4; e++) {
          var ex = x + (e === 0 ? 0.3 : e === 1 ? -0.3 : 0), ez = z + (e === 2 ? 0.3 : e === 3 ? -0.3 : 0);
          if (near(ex, ez, 0.2) && hash(ex, ez + 5) < 0.55) tuft(ex, ez, true);
        }
      }
    }
    return out;
  }

  /* One tuft: thin bent blades around the middle. Both windings, and every
     normal straight up, so a blade is lit like the lawn from either side. */
  function tuftGeometry(blades) {
    var position = [], normal = [], tip = [], index = [];
    for (var i = 0; i < blades; i++) {
      var turn = i * 2.39996, out = 0.02 + 0.1 * hash(i, 5);
      var x = Math.cos(turn) * out, z = Math.sin(turn) * out;
      var sx = -Math.sin(turn) * 0.015, sz = Math.cos(turn) * 0.015;
      var high = 0.1 + 0.08 * hash(i, 9), lean = 0.03 + 0.07 * hash(i, 13);
      var lx = Math.cos(turn) * lean, lz = Math.sin(turn) * lean;
      var base = position.length / 3;
      position.push(x - sx, 0, z - sz, x + sx, 0, z + sz,
        x + lx * 0.35 + sx * 0.7, high * 0.65, z + lz * 0.35 + sz * 0.7,
        x + lx * 0.35 - sx * 0.7, high * 0.65, z + lz * 0.35 - sz * 0.7,
        x + lx, high, z + lz);
      tip.push(0, 0, 0.65, 0.65, 1);
      for (var v = 0; v < 5; v++) normal.push(0, 1, 0);
      [0, 1, 2, 0, 2, 3, 3, 2, 4].forEach(function (k, n, all) {
        index.push(base + k);
        if (n % 3 === 2) index.push(base + k, base + all[n - 1], base + all[n - 2]);
      });
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geo.setAttribute('tip', new THREE.Float32BufferAttribute(tip, 1));
    geo.setIndex(index);
    return geo;
  }

  function material() {
    var mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    mat.onBeforeCompile = function (shader) {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = 'attribute float tip; uniform vec3 disc;\n' +
        'varying float bladeTip; varying vec2 bladeAt;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', [
          '#include <begin_vertex>',
          'vec2 root = instanceMatrix[3].xz;',
          'transformed *= 1.0 - smoothstep(disc.z * 0.65, disc.z, distance(root, disc.xy));',
          'bladeTip = tip;',
          'bladeAt = (instanceMatrix * vec4(position, 1.0)).xz;'
        ].join('\n'));
      RC.models.grassCabin.cut(shader, 0.15);
      /* the colour of the lawn under it, as world.js tints it */
      shader.fragmentShader = 'uniform sampler2D tile; uniform sampler2D lawn;\n' +
        'varying float bladeTip; varying vec2 bladeAt;\n' +
        shader.fragmentShader.replace('#include <map_fragment>', [
          'vec3 turf = texture2D(lawn, vec2(bladeAt.x, -bladeAt.y) / 1280.0 + 0.5).rgb;',
          'float dry = smoothstep(0.26, 0.75, turf.g);',
          'float wear = turf.r * (0.28 + 0.55 * dry);',
          'vec3 tint = mix(vec3(0.52,0.48,0.52), vec3(1.32,0.72,0.48), dry);',
          'diffuseColor.rgb = texture2D(tile, vec2(bladeAt.x, -bladeAt.y) * 0.125 + 0.5).rgb;',
          'diffuseColor.rgb *= mix(tint, vec3(1.85,0.43,0.59), wear) * (1.0 - 0.52 * turf.b);',
          'diffuseColor.rgb *= mix(0.55, 1.7, bladeTip);'
        ].join('\n'));
    };
    return mat;
  }

  /* One tuft that is never drawn: the menu builds its shader from it, so
     that the first lawn on the road does not stop to do that. */
  function sample() {
    var one = new THREE.InstancedMesh(tuftGeometry(1), material(), 1);
    one.receiveShadow = true;
    return one;
  }

  function build(scene) {
    var weak = !!(RC.core && RC.core.weak);
    if (weak) { radius = 10; ahead = 5; }
    survey(scene);
    var tile = RC.textures.grass();
    uniforms = {
      tile: { value: tile },
      lawn: { value: W.lawnSurvey() },
      disc: { value: new THREE.Vector3(0, 0, radius) }
    };
    var mat = material();
    var room = Math.ceil(Math.PI * Math.pow(radius + CHUNK, 2) / (SPACING * SPACING) * 1.3);
    mesh = new THREE.InstancedMesh(tuftGeometry(weak ? 4 : 7), mat, room);
    mesh.name = 'lawn-blades';
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    W.root.add(mesh);
  }

  var look = null;

  /* once per rendered frame, with the camera about to draw */
  function update(scene, camera) {
    /* before any way out: the verges stand without the lawn blades too */
    RC.models.grassCabin.update();
    var state = RC.app && RC.app.getState && RC.app.getState();
    var on = !RC.sceneryQuality.off && (state === 'play' || state === 'passed') && camera.position.y < 12;
    if (mesh) mesh.visible = on;
    if (!on || !RC.textures || !RC.textures.grass) return;
    if (!mesh) build(scene);
    look = look || new THREE.Vector3();
    camera.getWorldDirection(look);
    var flat = Math.hypot(look.x, look.z) || 1;
    var x = camera.position.x + look.x / flat * ahead;
    var z = camera.position.z + look.z / flat * ahead;
    uniforms.disc.value.set(x, z, radius);
    var cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), here = cx + ',' + cz;
    if (here === shown) return;
    shown = here;
    var reach = Math.ceil(radius / CHUNK), count = 0, m = mesh.instanceMatrix.array;
    for (var i = -reach; i <= reach; i++) {
      for (var j = -reach; j <= reach; j++) {
        /* a chunk that can touch the disc before the next refill */
        if (Math.hypot(i, j) * CHUNK > radius + CHUNK * 1.5) continue;
        var list = chunk(cx + i, cz + j);
        for (var k = 0; k < list.length && count < mesh.instanceMatrix.count; k++) {
          var t = list[k], o = count++ * 16;
          var co = Math.cos(t[4]) * t[3], si = Math.sin(t[4]) * t[3];
          m[o] = co; m[o + 1] = 0; m[o + 2] = -si; m[o + 3] = 0;
          m[o + 4] = 0; m[o + 5] = t[2]; m[o + 6] = 0; m[o + 7] = 0;
          m[o + 8] = si; m[o + 9] = 0; m[o + 10] = co; m[o + 11] = 0;
          m[o + 12] = t[0]; m[o + 13] = 0; m[o + 14] = t[1]; m[o + 15] = 1;
        }
      }
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
  }

  return { update: update, sample: sample };
};
