/* Real Car — js/models/vergeGrass.js: rough grass for the edge of country
 * roads: short tufts, taller tufts with straw in them, and seed heads.
 *
 *   var spots = RC.models.vergeGrass.along(ax, az, bx, bz, width);
 *       spreads clumps along the line from a to b, up to width / 2 to each
 *       side of it (default 1.6 m wide). Uneven: thick and high in places,
 *       thin in others. The same line always gives the same grass. Join
 *       the lists of all roads and leave out what stands on a driveway.
 *       A spot is { x, z, y (default 0), turn, scale, kind, tone }.
 *   var grass = RC.models.vergeGrass.batch(spots);
 *   parent.add(grass.group);    the parent stands at the world's origin
 *   grass.update(camera);       every frame; only works when he has moved
 *
 * Meters, +Y up. A clump is about 0.9 m across and 0.1 to 1 m high.
 * One batch for the whole map: at most six draw calls. Only clumps near
 * the camera are drawn, and they grow in from the ground at the far end.
 * Bullets and lines of sight pass through. No shadow is cast.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

/* The floor of the driver's view lies lower than the grass stands, so no
   tuft grows within the outline of the car he looks out of. One outline for
   the lawn (world/grass.js) and the verges: cabin is x, z and the turn's
   cosine and sine, half its half width and length, negative for none. */
RC.models.grassCabin = (function () {
  'use strict';
  var uniforms = null;

  function make() {
    return uniforms || (uniforms = {
      cabin: { value: new THREE.Vector4(0, 0, 1, 0) },
      cabinHalf: { value: new THREE.Vector2(-10, -10) }
    });
  }

  function update() {
    var u = make(), ps = RC.player && RC.player.state;
    var inside = ps && ps.mode !== 'foot' && RC.camera.getMode() === 'cockpit';
    if (!inside) { u.cabinHalf.value.set(-10, -10); return; }
    var car = RC.car.state, size = (RC.car.mesh.userData.size) || { x: 1.9, z: 4.6 };
    u.cabin.value.set(car.pos.x, car.pos.z, Math.cos(car.heading), Math.sin(car.heading));
    u.cabinHalf.value.set(size.x / 2, size.z / 2);
  }

  /* for onBeforeCompile of an instanced grass; reach: how far a tuft spreads */
  function cut(shader, reach) {
    Object.assign(shader.uniforms, make());
    shader.vertexShader = 'uniform vec4 cabin; uniform vec2 cabinHalf;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', [
        '#include <begin_vertex>',
        'vec2 fromCar = instanceMatrix[3].xz - cabin.xy;',
        'vec2 inCar = vec2(fromCar.x * cabin.z - fromCar.y * cabin.w, fromCar.x * cabin.w + fromCar.y * cabin.z);',
        'if (all(lessThan(abs(inCar), cabinHalf + ' + reach.toFixed(2) + '))) transformed *= 0.0;'
      ].join('\n'));
  }

  return { update: update, cut: cut, uniforms: make };
})();

RC.models.vergeGrass = (function () {
  'use strict';
  var KINDS = 3;            /* 0 short, 1 tall tuft, 2 seed heads */
  var NEAR = 24;            /* m: every blade up to here, then fewer, wider ones */
  var REACH = 80;           /* m: the last clumps, */
  var REACH_WEAK = 50;      /*    and without a graphics card */
  var GROW = 18;            /* m over which they grow to full height */
  var STEP = 1;             /* m the camera moves between two updates */
  var ROOM = 800;           /* clumps drawn at once, of each kind and detail */

  function hash01(a, b) {
    var h = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    return h - Math.floor(h);
  }

  function randomSource(seed) {
    var n = 0;
    return function () { n += 1; return hash01(seed + n * 0.731, n * 1.37 + seed); };
  }

  /* One clump. Blades are bent triangles whose normals point mostly up,
     so they take the light of the lawn; both sides are in the index. */
  function clump(kind, far) {
    var random = randomSource(kind * 31 + 5);
    var pos = [], nor = [], col = [], index = [];
    var root = new THREE.Color(0x24381f), green = new THREE.Color(0x637c41);
    var straw = new THREE.Color(0xa39766), seed = new THREE.Color(0x8a7750);
    var mix = new THREE.Color();

    function vertex(x, y, z, nx, nz, color) {
      var l = Math.sqrt(nx * nx + nz * nz + 1);
      pos.push(x, y, z);
      nor.push(nx / l, 1 / l, nz / l);
      col.push(color.r, color.g, color.b);
      return pos.length / 3 - 1;
    }
    function both(a, b, c) { index.push(a, b, c, a, c, b); }

    function blade(x, z, height, lean, angle, width, dry, head) {
      var dx = Math.cos(angle), dz = Math.sin(angle);
      var face = random() * Math.PI, wx = Math.cos(face) * width / 2, wz = Math.sin(face) * width / 2;
      var tip = mix.copy(green).lerp(straw, dry).clone();
      var middle = root.clone().lerp(tip, 0.6);
      var nx = dx * 0.35, nz = dz * 0.35;
      var mx = x + dx * lean * 0.3, mz = z + dz * lean * 0.3, my = height * 0.58;
      var a = vertex(x - wx, 0, z - wz, nx, nz, root), b = vertex(x + wx, 0, z + wz, nx, nz, root);
      var c = vertex(mx - wx * 0.8, my, mz - wz * 0.8, nx, nz, middle);
      var d = vertex(mx + wx * 0.8, my, mz + wz * 0.8, nx, nz, middle);
      var ex = x + dx * lean, ez = z + dz * lean;
      both(a, b, d);
      both(a, d, c);
      both(c, d, vertex(ex, height, ez, nx, nz, tip));
      if (!head) return;
      /* the ear: a slim diamond seen from two sides, along the stalk */
      var low = vertex(ex - dx * lean * 0.14, height * 0.91, ez - dz * lean * 0.14, nx, nz, middle);
      var top = vertex(ex + dx * lean * 0.12, height * 1.06, ez + dz * lean * 0.12, nx, nz, straw);
      [0, Math.PI / 2].forEach(function (turn) {
        var hx = Math.cos(face + turn) * head, hz = Math.sin(face + turn) * head;
        var p = vertex(ex - hx, height * 0.96, ez - hz, nx, nz, seed);
        var q = vertex(ex + hx, height * 0.96, ez + hz, nx, nz, seed);
        both(low, q, top);
        both(low, top, p);
      });
    }

    /* tufts, not a lawn: blades fan out from a few roots */
    var tufts = [7, 5, 5][kind], blades = far ? 4 : [9, 11, 9][kind];
    var high = [0.2, 0.36, 0.3][kind], wide = far ? 0.045 : 0.017;
    for (var t = 0; t < tufts; t++) {
      var angle = random() * Math.PI * 2, out = Math.sqrt(random()) * 0.4;
      var tx = Math.cos(angle) * out, tz = Math.sin(angle) * out, size = 0.65 + random() * 0.6;
      for (var i = 0; i < blades; i++) {
        var way = random() * Math.PI * 2, spread = random() * 0.06;
        var height = high * size * (0.55 + random() * 0.6);
        blade(tx + Math.cos(way) * spread, tz + Math.sin(way) * spread, height,
          height * (0.2 + random() * 0.65), way, wide * (0.8 + random() * 0.5),
          random() < [0.12, 0.35, 0.25][kind] ? 0.5 + random() * 0.5 : random() * 0.25, 0);
      }
    }
    var stalks = kind === 2 ? (far ? 5 : 10) : 0;
    for (var s = 0; s < stalks; s++) {
      var at = random() * Math.PI * 2, r = Math.sqrt(random()) * 0.36, tall = 0.5 + random() * 0.3;
      blade(Math.cos(at) * r, Math.sin(at) * r, tall, tall * (0.08 + random() * 0.25),
        random() * Math.PI * 2, far ? 0.026 : 0.012, 0.7, far ? 0.021 : 0.011);
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(index);
    return geo;
  }

  function along(ax, az, bx, bz, width) {
    var length = Math.hypot(bx - ax, bz - az), spots = [];
    if (!(length > 0)) return spots;
    var ux = (bx - ax) / length, uz = (bz - az) / length;
    var half = (width === undefined ? 1.6 : width) / 2;
    var random = randomSource(hash01(ax + bx * 0.37, az + bz * 0.61) * 500);
    var wave = random() * 100;
    for (var d = random() * 0.5; d < length; d += 0.2 + random() * 0.24) {
      /* slow waves along the road: rich stretches and poor ones */
      var rich = 0.5 + 0.3 * Math.sin(d * 0.31 + wave) + 0.2 * Math.sin(d * 0.83 + wave * 1.7);
      if (random() > 0.6 + rich * 0.6) continue;
      var side = (random() + random() - 1) * half, pick = random();
      spots.push({
        x: ax + ux * d - uz * side, z: az + uz * d + ux * side, y: 0,
        turn: random() * Math.PI * 2, scale: 0.5 + rich * 0.45 + random() * 0.45,
        kind: pick < 0.6 - rich * 0.3 ? 0 : pick < 0.68 ? 1 : 2, tone: random()
      });
    }
    return spots;
  }

  function batch(spots) {
    var group = new THREE.Group();
    group.name = 'verge-grass';
    var material = new THREE.MeshLambertMaterial({ vertexColors: true });
    material.onBeforeCompile = function (shader) { RC.models.grassCabin.cut(shader, 0.55); };
    var total = [0, 0, 0];
    spots.forEach(function (s) { total[s.kind] += 1; });
    var meshes = [];
    for (var i = 0; i < KINDS * 2; i++) {
      var kind = i % KINDS;
      var mesh = new THREE.InstancedMesh(clump(kind, i >= KINDS), material,
        Math.max(1, Math.min(ROOM, total[kind])));
      mesh.name = 'verge-grass-' + kind + (i < KINDS ? '' : '-far');
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, new THREE.Color(1, 1, 1));   /* makes the attribute */
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;                     /* stands around the camera */
      mesh.raycast = function () {};
      mesh.count = 0;
      mesh.visible = false;
      meshes.push(mesh);
      group.add(mesh);
    }
    var renderer = RC.core && RC.core.renderer;
    var weak = renderer && renderer.shadowMap && !renderer.shadowMap.enabled;
    var reach = weak ? REACH_WEAK : REACH;
    var lastX = Infinity, lastZ = Infinity;
    var matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    var at = new THREE.Vector3(), size = new THREE.Vector3(), color = new THREE.Color();

    function update(camera) {
      var cx = camera.position.x, cz = camera.position.z;
      if (Math.abs(cx - lastX) < STEP && Math.abs(cz - lastZ) < STEP) return;
      lastX = cx;
      lastZ = cz;
      meshes.forEach(function (m) { m.count = 0; });
      for (var n = 0; n < spots.length; n++) {
        var s = spots[n], dx = s.x - cx, dz = s.z - cz, d2 = dx * dx + dz * dz;
        if (d2 > reach * reach) continue;
        var d = Math.sqrt(d2), mesh = meshes[s.kind + (d < NEAR ? 0 : KINDS)];
        if (mesh.count >= mesh.instanceMatrix.count) continue;
        var grown = s.scale * Math.min(1, (reach - d) / GROW);
        size.set(s.scale, grown, s.scale);
        matrix.compose(at.set(s.x, s.y || 0, s.z), turn.setFromAxisAngle(up, s.turn), size);
        mesh.setMatrixAt(mesh.count, matrix);
        /* some clumps lush, some dry */
        if (s.tone > 0.78) color.setRGB(1.5, 1.08, 0.8);
        else color.setRGB(0.7 + s.tone * 0.5, 0.8 + s.tone * 0.3, 0.8);
        mesh.setColorAt(mesh.count, color);
        mesh.count += 1;
      }
      meshes.forEach(function (m) {
        m.visible = m.count > 0;
        m.instanceMatrix.updateRange.count = m.count * 16;
        m.instanceColor.updateRange.count = m.count * 3;
        m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true;
      });
    }
    return { group: group, update: update };
  }

  return { along: along, batch: batch };
})();
