/* Real Car — js/world/road-runoff.js: rainwater finding its way to the drains.
 *
 * RC.roadRunoff = { init(), update(dt), active(), clear() }
 *
 * When the weather turns wet, shallow water gathers along the gutters and
 * runs downhill along the kerb into the drain grates that
 * js/models/street-ironwork.js registered. It pools in the low spots the
 * road profile marks, ripples there, and disappears down the inlet slots.
 *
 * The flow follows the fall direction each inlet recorded from the road
 * profile's sampled grade, so water runs the way the road actually slopes —
 * including the crests, dips and town slopes of js/world/road-profile.js.
 *
 * init()        read the registered inlets and build the pool meshes
 * update(dt)    advance the flow and ripples; called every frame by the shell
 * active()      true while any water is on the road
 * clear()       remove all water (round reset)
 *
 * Detail scales to budget: strips are built near the camera, pools are drawn
 * only near it, the stream count is capped, and nothing is drawn when the
 * road is dry or covered by snow. Wetness says how much water there is;
 * intensity says how fast it moves, wind strengthens ripples, and snow
 * covers the water.
 *
 * Classic script, self-registers on window.RC. Needs THREE and
 * RC.roadProfile inside function bodies.
 */
window.RC = window.RC || {};
RC.roadRunoff = (function () {
  'use strict';

  var MAX_STREAMS = 40;        /* flow strips alive at once */
  var REACH = 80;              /* m from the camera: beyond this, no strips */
  var FLOW_SPEED = 1.5;        /* m/s base speed of the water along the gutter */
  var POOL_R = 1.2;            /* m radius of a pool at a low inlet */

  var streams = [];            /* { mesh, inlet, t, life, speed } */
  var pools = [];              /* { mesh, inlet, phase } */
  var group = null;
  var material = null;
  var poolMaterial = null;
  var ready = false;
  var clock = 0;

  function ensureGroup() {
    if (group) return;
    group = new THREE.Group();
    group.name = 'road-runoff';
    var scene = RC.core && RC.core.scene;
    if (scene) scene.add(group);
  }

  function ensureMaterials() {
    if (material) return;
    material = new THREE.MeshBasicMaterial({
      color: 0xe0f4ff, transparent: true, opacity: 0.9, vertexColors: true,
      depthWrite: false, side: THREE.DoubleSide, toneMapped: false
    });
    poolMaterial = new THREE.MeshBasicMaterial({
      color: 0x9fc4d8, transparent: true, opacity: 0.42,
      depthWrite: false, side: THREE.DoubleSide
    });
  }

  /* Build a thin ribbon that follows the gutter from `from` along `dir`
     for `len` metres, sampling the road surface at each step. */
  function buildStrip(from, dir, len, width) {
    var P = RC.roadProfile;
    if (!P || !P.ready) return null;
    var steps = Math.max(2, Math.ceil(len / 2));
    var verts = [], idx = [], colors = [];
    var px = -dir.z, pz = dir.x;           /* perpendicular, along the kerb */
    for (var i = 0; i <= steps; i++) {
      var d = len * i / steps;
      var cx = from.x + dir.x * d, cz = from.z + dir.z * d;
      var y = P.heightAt(cx, cz) + 0.012;  /* just above the asphalt */
      var w = width * (1 - 0.3 * i / steps); /* narrows as it runs */
      verts.push(cx + px * w, y, cz + pz * w);
      verts.push(cx - px * w, y, cz - pz * w);
      colors.push(1, 1, 1, 1, 1, 1);
      if (i < steps) {
        var b = i * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(idx);
    geo.userData = geo.userData || {};
    geo.userData.flow = { length: len, steps: steps };
    return geo;
  }

  /* A flat disc for a pool at a low spot. Keep the centre in the mesh
     position so scaling ripples around the inlet. */
  function buildPool(at, radius) {
    var P = RC.roadProfile;
    var y = P && P.ready ? P.heightAt(at.x, at.z) + 0.010 : 0.01;
    var geo = new THREE.CircleGeometry(radius, 12);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, y, 0);
    return geo;
  }

  function init() {
    if (ready) return;
    var iron = RC.models && RC.models.streetIronwork;
    if (!iron || !iron.inlets || !iron.inlets.length) return;
    var P = RC.roadProfile;
    if (!P || !P.ready) return;
    ensureGroup();
    ensureMaterials();

    /* Build every low inlet; update() draws only those near the camera. */
    iron.inlets.forEach(function (inlet) {
      if (!inlet.low) return;
      var geo = buildPool(inlet, POOL_R);
      var mesh = new THREE.Mesh(geo, poolMaterial);
      mesh.position.set(inlet.x, 0, inlet.z);
      mesh.renderOrder = 2;
      group.add(mesh);
      pools.push({ mesh: mesh, inlet: inlet, phase: Math.random() * 6.28 });
    });

    ready = true;
  }

  /* Spawn a flow strip at an inlet that has a fall direction, running
     from uphill down into the grate. */
  function spawnStream(inlet, camera) {
    if (streams.length >= MAX_STREAMS) return;
    if (!inlet.fall) return;
    var dx = camera ? inlet.x - camera.x : 0;
    var dz = camera ? inlet.z - camera.z : 0;
    if (camera && dx * dx + dz * dz > REACH * REACH) return;

    /* the stream runs from uphill of the inlet down into it */
    var len = 6 + Math.random() * 8;
    var from = {
      x: inlet.x - inlet.fall.x * len,
      z: inlet.z - inlet.fall.z * len
    };
    var geo = buildStrip(from, inlet.fall, len, 0.08 + Math.random() * 0.06);
    if (!geo) return;
    var mesh = new THREE.Mesh(geo, material.clone());
    mesh.renderOrder = 2;
    group.add(mesh);
    var intensity = RC.weather && RC.weather.state ? RC.weather.state.intensity : 0;
    var speed = FLOW_SPEED * (0.5 + intensity);
    streams.push({
      mesh: mesh,
      inlet: inlet,
      t: 0,
      life: len / speed + 0.8,
      speed: speed
    });
  }

  /* A bright band travels along the static gutter ribbon. Vertex colours
     keep the motion independent for each stream without more draw calls. */
  function flowColors(st, intensity) {
    var geo = st.mesh.geometry, flow = geo.userData && geo.userData.flow;
    var attr = geo.attributes && geo.attributes.color;
    if (!flow || !attr) return;
    var center = st.t * st.speed, array = attr.array;
    for (var i = 0; i <= flow.steps; i++) {
      var d = flow.length * i / flow.steps;
      var band = Math.max(0, 1 - Math.abs(d - center) / 2.5);
      var light = (0.2 + 0.8 * band) * (0.65 + 0.35 * intensity);
      var at = i * 6;
      array[at] = array[at + 1] = array[at + 2] = light;
      array[at + 3] = array[at + 4] = array[at + 5] = light;
    }
    attr.needsUpdate = true;
  }

  function update(dt) {
    var weather = RC.weather && RC.weather.state;
    if (!weather) return;
    var snow = Math.max(0, Math.min(1, weather.snow || 0));
    var wet = (weather.wetness || 0) * (1 - snow);
    var intensity = weather.intensity || 0;
    var wind = weather.wind || { x: 0, z: 0 };
    var windSpeed = Math.hypot(wind.x, wind.z);

    /* dry or snow-covered road: fade everything out and stop spawning */
    if (wet < 0.05 && !streams.length && !pools.length) return;

    if (!ready) init();
    if (!ready || !group) return;
    ensureGroup();
    if (!group.parent && RC.core && RC.core.scene) RC.core.scene.add(group);

    clock += dt;
    var camera = RC.camera && RC.camera.camera ? RC.camera.camera.position : null;

    /* Share the spawn budget only between nearby inlets that can flow. */
    if (wet > 0.1 && camera) {
      var iron = RC.models && RC.models.streetIronwork;
      if (iron && iron.inlets) {
        var eligible = 0, i, inlet, dx, dz;
        for (i = 0; i < iron.inlets.length; i++) {
          inlet = iron.inlets[i];
          if (!inlet.fall) continue;
          dx = inlet.x - camera.x; dz = inlet.z - camera.z;
          if (dx * dx + dz * dz <= REACH * REACH) eligible++;
        }
        var chance = wet * (0.3 + intensity) * dt * 2;
        for (i = 0; eligible && i < iron.inlets.length; i++) {
          inlet = iron.inlets[i];
          if (!inlet.fall) continue;
          dx = inlet.x - camera.x; dz = inlet.z - camera.z;
          if (dx * dx + dz * dz > REACH * REACH) continue;
          if (Math.random() < chance / eligible) spawnStream(inlet, camera);
        }
      }
    }

    /* advance the flow band and fade each stream on its own material */
    for (var s = streams.length - 1; s >= 0; s--) {
      var st = streams[s];
      st.t += dt;
      var k = st.t / st.life;
      if (k >= 1 || wet < 0.03) {
        group.remove(st.mesh);
        st.mesh.geometry.dispose();
        st.mesh.material.dispose();
        streams.splice(s, 1);
        continue;
      }
      /* fade in quickly, out slowly; brighter when raining hard */
      var fade = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
      st.mesh.material.opacity = (0.45 + wet * 0.45) * fade * (0.5 + intensity * 0.5);
      flowColors(st, intensity);
    }

    /* Ripple only nearby pools. Wind quickens and strengthens the rings. */
    for (var p = 0; p < pools.length; p++) {
      var pool = pools[p], near = true;
      if (camera) {
        var px = pool.inlet.x - camera.x, pz = pool.inlet.z - camera.z;
        near = px * px + pz * pz <= REACH * REACH;
      }
      pool.mesh.visible = wet > 0.05 && near;
      if (!pool.mesh.visible) continue;
      var amplitude = 0.08 + Math.min(0.06, windSpeed * 0.005);
      var ripple = 1 + amplitude * Math.sin(clock * (2.5 + Math.min(2, windSpeed * 0.1)) + pool.phase);
      pool.mesh.scale.set(ripple, 1, ripple);
      pool.mesh.material.opacity = 0.42 * Math.min(1, wet * 1.5);
    }

    /* the shared template supplies the current wetness to new streams */
    if (material) material.opacity = 0.45 + wet * 0.45;
  }

  function active() {
    return streams.length > 0 || pools.some(function (pool) { return pool.mesh.visible; });
  }

  function clear() {
    streams.forEach(function (st) {
      if (group) group.remove(st.mesh);
      st.mesh.geometry.dispose();
      st.mesh.material.dispose();
    });
    streams = [];
    pools.forEach(function (p) {
      if (group) group.remove(p.mesh);
      p.mesh.geometry.dispose();
    });
    pools = [];
    clock = 0;
    ready = false;
  }

  return { init: init, update: update, active: active, clear: clear };
})();
