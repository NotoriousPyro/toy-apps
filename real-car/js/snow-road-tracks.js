/* Real Car — js/snow-road-tracks.js: snow on the roads, and the tracks of
 * what drives through it.
 *
 * RC.snowTracks = { update(dt), clear(), count() }
 *
 * Roads, pavements and road paint take the snow of js/snow-cover.js, thinner
 * where the wheels run in the lanes, and turn to brown slush when it stops
 * falling. Each car near the eye leaves two dark tracks under its rear
 * wheels. They stay where they were made until new snow fills them or the
 * snow melts. The water left behind runs to the drains (world/road-runoff.js).
 * One buffer of a fixed length holds all tracks: the oldest give way.
 * Classic script, self-registers on window.RC. Needs THREE. */
window.RC = window.RC || {};
RC.snowTracks = (function () {
  'use strict';

  var MOST = 3000;            /* stretches of one wheel */
  var STEP = 0.7, JUMP = 5;   /* m between marks; more is no driving */
  var HALF = 0.13;            /* m, half a tyre */
  var NEAR = 120;             /* m from the eye */
  var LEAST = 0.15;           /* snow that takes a print */
  var REFILL = 0.25;          /* of new snow to fill a track */
  var SIZE = 2048;            /* px of the map of where the wheels run */
  /* how much each kind of road is driven on */
  var BUSY = { highway: 1, ramp: 0.9, arterial: 0.9, street: 0.7, country: 0.5 };
  var WHEELS = [-2.55, -0.95, 0.95, 2.55];   /* m from the middle of the road */

  var mesh = null, alpha = null, at = null, born = new Float32Array(MOST);
  var next = 0, used = 0, fallen = 0, before = 0, wait = 0, done = false;
  var last = new WeakMap();
  var lanes = { snowLanes: { value: null }, laneFrom: { value: { x: 0, y: 0 } },
    laneSize: { value: 1 }, snowSlush: { value: 0 } };

  /* ---- the roads ---- */

  function laneMap() {
    var graph = RC.data.graph, nodes = graph.nodes, xs = [], zs = [];
    Object.keys(nodes).forEach(function (id) { xs.push(nodes[id].x); zs.push(nodes[id].z); });
    var x0 = Math.min.apply(null, xs) - 10, z0 = Math.min.apply(null, zs) - 10;
    var size = Math.max(Math.max.apply(null, xs) + 10 - x0, Math.max.apply(null, zs) + 10 - z0);
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = RC.core && RC.core.weak ? SIZE / 2 : SIZE;
    var g = canvas.getContext('2d'), k = canvas.width / size;
    g.fillStyle = '#000';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.globalCompositeOperation = 'lighten';
    g.lineWidth = 0.95 * k;
    graph.edges.forEach(function (e) {
      var a = nodes[e.a], b = nodes[e.b], busy = BUSY[e.class];
      if (!a || !b || !busy) return;
      var len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      var nx = -(b.z - a.z) / len, nz = (b.x - a.x) / len;
      var v = Math.round(255 * busy);
      g.strokeStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
      WHEELS.forEach(function (off) {
        g.beginPath();
        g.moveTo((a.x + nx * off - x0) * k, (a.z + nz * off - z0) * k);
        g.lineTo((b.x + nx * off - x0) * k, (b.z + nz * off - z0) * k);
        g.stroke();
      });
    });
    lanes.snowLanes.value = new THREE.CanvasTexture(canvas);
    lanes.laneFrom.value.x = x0;
    lanes.laneFrom.value.y = z0;
    lanes.laneSize.value = size;
  }

  var LAY = '    diffuseColor.rgb = mix(diffuseColor.rgb, white, lie);';
  var ROAD = [
    '    vec2 laneUv = (vSnowAt.xz - laneFrom) / laneSize;',
    '    float busy = texture2D(snowLanes, vec2(laneUv.x, 1.0 - laneUv.y)).r;',
    '    lie *= 0.92 - 0.72 * busy;',
    '    white = mix(white, vec3(0.17, 0.155, 0.14), max(snowSlush * (0.35 + 0.4 * drift), 0.35 * busy));'
  ].join('\n');

  function snowOn(m) {
    if (!m || m.userData.roadSnow === m.onBeforeCompile) return;
    RC.snowCover.patch(m);
    if (m.userData.snow !== m.onBeforeCompile) return;   /* takes none */
    var covered = m.onBeforeCompile, key = m.customProgramCacheKey;
    m.onBeforeCompile = function (shader, renderer) {
      covered.call(this, shader, renderer);
      Object.keys(lanes).forEach(function (k) { shader.uniforms[k] = lanes[k]; });
      shader.fragmentShader = 'uniform sampler2D snowLanes; uniform vec2 laneFrom; ' +
        'uniform float laneSize; uniform float snowSlush;\n' +
        shader.fragmentShader.replace(LAY, ROAD + '\n' + LAY);
    };
    m.customProgramCacheKey = function () { return key.call(this) + '|road'; };
    m.userData.snow = m.userData.roadSnow = m.onBeforeCompile;
    m.needsUpdate = true;
  }

  function roads() {
    var world = RC.core && RC.core.scene && RC.core.scene.getObjectByName('world');
    if (!world || !RC.snowCover || !RC.data || !RC.data.graph) return false;
    laneMap();
    world.children.forEach(function (o) {
      if (o.name !== 'roads' && !/^markings-/.test(o.name)) return;
      o.traverse(function (part) {
        if (part.isMesh) [].concat(part.material).forEach(snowOn);
      });
    });
    return true;
  }

  /* ---- the tracks ---- */

  function build() {
    var geo = new THREE.BufferGeometry(), index = [];
    at = new THREE.BufferAttribute(new Float32Array(MOST * 12), 3);
    alpha = new THREE.BufferAttribute(new Float32Array(MOST * 16), 4);
    var normals = new Float32Array(MOST * 12);
    for (var i = 0; i < MOST; i++) {
      for (var v = 0; v < 4; v++) normals[i * 12 + v * 3 + 1] = 1;
      var b = i * 4;
      index.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
    geo.setAttribute('position', at);
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('color', alpha);
    geo.setIndex(index);
    geo.setDrawRange(0, 0);
    mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({
      color: 0x4a4744, vertexColors: true, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
    }));
    mesh.name = 'tyre-tracks';
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    RC.core.scene.add(mesh);
  }

  function ground(x, z) {
    return RC.car && RC.car.groundHeight ? RC.car.groundHeight(x, z) : 0;
  }

  /* a stretch of one wheel's track, from p to q */
  function mark(p, q) {
    var len = Math.hypot(q.x - p.x, q.z - p.z);
    if (len < 0.05) return;
    var sx = -(q.z - p.z) / len * HALF, sz = (q.x - p.x) / len * HALF;
    var corners = [[p.x + sx, p.z + sz], [p.x - sx, p.z - sz], [q.x + sx, q.z + sz], [q.x - sx, q.z - sz]];
    for (var v = 0; v < 4; v++) {
      var x = corners[v][0], z = corners[v][1];
      at.setXYZ(next * 4 + v, x, ground(x, z) + 0.025, z);
      alpha.setXYZW(next * 4 + v, 1, 1, 1, 1);
    }
    born[next] = fallen;
    next = (next + 1) % MOST;
    used = Math.min(MOST, used + 1);
    mesh.geometry.setDrawRange(0, used * 6);
    at.needsUpdate = alpha.needsUpdate = true;
  }

  /* where the rear wheels of a car stand in the world */
  function rear(car) {
    var back = (car.userData.wheels || []).filter(function (w) { return w.position.z > 0; });
    var local = back.length ? back.map(function (w) { return w.position; }) :
      [{ x: -0.8, z: 1.3 }, { x: 0.8, z: 1.3 }];
    var c = Math.cos(car.rotation.y), s = Math.sin(car.rotation.y);
    return local.slice(0, 2).map(function (p) {
      return { x: car.position.x + p.x * c + p.z * s, z: car.position.z - p.x * s + p.z * c };
    });
  }

  function follow(car, eye) {
    var p = car.position, was = last.get(car);
    if (eye && Math.hypot(p.x - eye.x, p.z - eye.z) > NEAR) { last.delete(car); return; }
    var moved = was ? Math.hypot(p.x - was.x, p.z - was.z) : 0;
    if (was && moved < STEP) return;
    /* above his roof: a car counts as cover itself (precipitation.js) */
    var under = RC.precipitation && RC.precipitation.sheltered(p.x, p.y + 2.6, p.z);
    var now = { x: p.x, z: p.z, wheels: under ? null : rear(car) };
    if (was && moved < JUMP && was.wheels && now.wheels && was.wheels.length === now.wheels.length) {
      now.wheels.forEach(function (q, i) { mark(was.wheels[i], q); });
    }
    last.set(car, now);
  }

  function cars(fn) {
    var ps = RC.player && RC.player.state;
    var own = ps && ps.mode === 'driving' && (ps.car && ps.car.mesh || RC.car.mesh);
    if (own) fn(own);
    ((RC.traffic && RC.traffic.vehicles) || []).forEach(function (v) {
      if (!v.dead && v.mesh && v.mesh !== own && Math.abs(v.speed) > 0.5) fn(v.mesh);
    });
    if (RC.lanVehicles && RC.lan && RC.lan.role) RC.lanVehicles.meshes(fn);
  }

  /* what new snow has filled */
  function refill() {
    for (var i = 0; i < used; i++) {
      var left = Math.max(0, 1 - (fallen - born[i]) / REFILL);
      for (var v = 0; v < 4; v++) alpha.setW(i * 4 + v, left);
    }
    alpha.needsUpdate = true;
  }

  function update(dt) {
    var weather = RC.weather && RC.weather.state;
    if (!weather) return;
    var snow = weather.snow || 0;
    if (!done) done = roads();
    var thawing = snow > 0.01 && weather.to !== 'snow' ? 1 : 0;
    lanes.snowSlush.value += (thawing - lanes.snowSlush.value) * Math.min(1, dt * 0.2);
    if (snow > before) fallen += snow - before;
    before = snow;
    if (snow < 0.01) { if (used) clear(); return; }
    if (!mesh && (snow < LEAST || !RC.core || !RC.core.scene)) return;
    if (!mesh) build();
    mesh.material.opacity = 0.8 * Math.min(1, snow * 2.5);
    if (snow >= LEAST) {
      var eye = RC.camera && RC.camera.camera && RC.camera.camera.position;
      cars(function (car) { follow(car, eye); });
    }
    if ((wait -= dt) <= 0 && used) { wait = 1; refill(); }
  }

  function clear() {
    next = used = 0;
    last = new WeakMap();
    if (mesh) mesh.geometry.setDrawRange(0, 0);
  }

  return { update: update, clear: clear, count: function () { return used; } };
})();
