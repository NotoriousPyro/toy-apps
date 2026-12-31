/* Real Car — bullet-impact spark, visual only.
 *
 * RC.impactSpark = { init(options), spawn(point, normal?), update(dt),
 *                    active(), clear() }
 *
 * spawn(point, normal) places a brief burst at a world-space hit point.
 * The optional normal directs the particles away from the surface and
 * defaults to up. It returns true when a burst starts and false when no
 * scene or valid point is available. init({ scene }) overrides scene
 * discovery through RC.core.scene and clears older bursts.
 *
 * Each burst has larger orange ballistic points and a surface-aligned
 * radial flash quad that grows to 0.60 m and fades in 0.10 s. Particles
 * live at most 0.42 s. No scene light is added, so the renderer's light
 * count never changes. The shell calls update(dt) once per frame;
 * nothing self-starts. active() returns the live burst count and clear()
 * removes every burst.
 *
 * Motion is a pure function of burst time. A seed made from the rounded
 * impact position and burst serial makes a fixed-dt sequence repeatable.
 * At most six bursts live at once; the oldest is removed first. Every
 * burst disposes its own geometry. Two materials and one radial canvas
 * texture are shared for the module's lifetime, so repeated shots do not
 * rebuild shader programs. No external assets.
 *
 * Effect meshes never block weapon rays. Classic script, self-registers
 * on window.RC. THREE and DOM objects are created only inside functions.
 */
window.RC = window.RC || {};
RC.impactSpark = (function () {
  'use strict';

  var TAU = Math.PI * 2;
  var PARTICLE_COUNT = 22;
  var BURST_TIME = 0.42;
  var FLASH_TIME = 0.10;
  var MAX_BURSTS = 6;
  var GRAVITY_HALF = 3.25;
  var TINTS = [
    [1.0, 0.72, 0.28],
    [1.0, 0.48, 0.12],
    [1.0, 0.60, 0.18]
  ];

  var scene = null;
  var sceneOverride = null;
  var bursts = [];
  var serial = 0;
  var sparkTexture = null;
  var pointsMaterial = null;
  var flashMaterial = null;

  function fnv1a(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function discover() {
    if (!scene) scene = sceneOverride || (RC.core && RC.core.scene) || null;
  }

  function vector(value, fallback) {
    if (value && typeof value.x === 'number' &&
        typeof value.y === 'number' && typeof value.z === 'number') {
      return new THREE.Vector3(value.x, value.y, value.z);
    }
    return fallback;
  }

  function ensureTexture() {
    if (sparkTexture) return;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    var ctx = canvas.getContext('2d');
    var gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.25, 'rgba(255,255,255,0.9)');
    gradient.addColorStop(0.60, 'rgba(255,255,255,0.28)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
    sparkTexture = new THREE.CanvasTexture(canvas);
    sparkTexture.colorSpace = THREE.SRGBColorSpace;
  }

  function ensureMaterials() {
    if (pointsMaterial && flashMaterial) return;
    pointsMaterial = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.11,
      map: sparkTexture,
      transparent: true,
      alphaTest: 0.01,
      depthWrite: false,
      blending: THREE.NormalBlending,
      vertexColors: true,
      sizeAttenuation: true,
      toneMapped: false
    });
    flashMaterial = new THREE.MeshBasicMaterial({
      color: 0xff7f24,
      map: sparkTexture,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
      toneMapped: false,
      vertexColors: true
    });
  }

  function flashGeometry() {
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([
      -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0
    ], 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([
      0, 0, 1, 0, 1, 1, 0, 1
    ], 2));
    var tint = new Float32Array(16);
    for (var i = 0; i < 4; i++) {
      tint[i * 4] = 1;
      tint[i * 4 + 1] = 1;
      tint[i * 4 + 2] = 1;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(tint, 4));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    return geometry;
  }

  function makeBurst(point, normal, seed) {
    ensureTexture();
    ensureMaterials();
    var rnd = mulberry32(seed);
    var group = new THREE.Group();
    group.name = 'impact-spark';
    group.position.copy(point).addScaledVector(normal, 0.05);
    group.userData.weaponEffect = true;

    /* the flash marks the hit; the flying sparks are the particles */
    var count = RC.effectsQuality ? RC.effectsQuality.count(PARTICLE_COUNT) : PARTICLE_COUNT;
    var points = null;
    if (count) {
      var positions = new Float32Array(count * 3);
      var colors = new Float32Array(count * 4);
      var geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
      points = new THREE.Points(geometry, pointsMaterial);
      points.name = 'impact-spark-particles';
      points.frustumCulled = false;
      points.userData.weaponEffect = true;
      points.raycast = function () {};
      group.add(points);
    }

    var flash = new THREE.Mesh(flashGeometry(), flashMaterial);
    flash.name = 'impact-spark-flash';
    flash.frustumCulled = false;
    flash.userData.weaponEffect = true;
    flash.raycast = function () {};
    flash.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    flash.position.copy(normal).multiplyScalar(0.01);
    group.add(flash);

    var tangent = Math.abs(normal.y) < 0.9 ?
      new THREE.Vector3(0, 1, 0).cross(normal) :
      new THREE.Vector3(1, 0, 0).cross(normal);
    tangent.normalize();
    var bitangent = normal.clone().cross(tangent).normalize();
    var parts = [];
    for (var i = 0; i < count; i++) {
      var angle = rnd() * TAU;
      var radial = rnd() * 0.85;
      var direction = normal.clone().multiplyScalar(0.55 + rnd() * 0.45)
        .addScaledVector(tangent, Math.cos(angle) * radial)
        .addScaledVector(bitangent, Math.sin(angle) * radial)
        .normalize();
      var speed = 1.2 + rnd() * 3.0;
      var tint = TINTS[Math.floor(rnd() * TINTS.length)];
      var brightness = 0.75 + rnd() * 0.5;
      parts.push({
        ox: (rnd() - 0.5) * 0.024,
        oy: (rnd() - 0.5) * 0.024,
        oz: (rnd() - 0.5) * 0.024,
        vx: direction.x * speed,
        vy: direction.y * speed,
        vz: direction.z * speed,
        life: 0.16 + rnd() * 0.26,
        r: tint[0] * brightness,
        g: tint[1] * brightness,
        b: tint[2] * brightness
      });
    }
    return { group: group, points: points, flash: flash,
      parts: parts, time: 0 };
  }

  function stepBurst(burst, t) {
    if (burst.points) stepPoints(burst, t);
    stepFlash(burst, t);
  }

  function stepPoints(burst, t) {
    var positions = burst.points.geometry.attributes.position;
    var colors = burst.points.geometry.attributes.color;
    for (var i = 0; i < burst.parts.length; i++) {
      var p = burst.parts[i];
      var j = i * 3;
      positions.array[j] = p.ox + p.vx * t;
      positions.array[j + 1] = p.oy + p.vy * t - GRAVITY_HALF * t * t;
      positions.array[j + 2] = p.oz + p.vz * t;
      var fade = Math.max(0, 1 - t / p.life);
      /* RGBA vertex colors keep the tint orange while alpha fades, so a
         daytime burst never fades through black. */
      var c = i * 4;
      colors.array[c] = p.r;
      colors.array[c + 1] = p.g;
      colors.array[c + 2] = p.b;
      colors.array[c + 3] = fade;
    }
    positions.needsUpdate = true;
    colors.needsUpdate = true;
  }

  function stepFlash(burst, t) {
    var flashLeft = Math.max(0, 1 - t / FLASH_TIME);
    burst.flash.visible = flashLeft > 0;
    var flashColors = burst.flash.geometry.attributes.color;
    for (var v = 0; v < 4; v++) flashColors.array[v * 4 + 3] = 0.95 * flashLeft;
    flashColors.needsUpdate = true;
    var size = 0.40 + (1 - flashLeft) * 0.20;
    burst.flash.scale.set(size, size, 1);
  }

  function disposeBurst(burst) {
    if (burst.group.parent) burst.group.parent.remove(burst.group);
    if (burst.points) burst.points.geometry.dispose();
    burst.flash.geometry.dispose();
  }

  function spawn(point, normal) {
    var p = vector(point, null);
    if (!p) return false;
    discover();
    if (!scene) return false;
    var n = vector(normal, new THREE.Vector3(0, 1, 0));
    if (n.lengthSq() < 1e-8) n.set(0, 1, 0);
    n.normalize();
    serial += 1;
    var key = (Math.round(p.x * 100) / 100) + ',' +
      (Math.round(p.y * 100) / 100) + ',' + (Math.round(p.z * 100) / 100);
    var seed = (fnv1a(key) + Math.imul(serial, 0x9e3779b1)) >>> 0;
    var burst = makeBurst(p, n, seed);
    scene.add(burst.group);
    bursts.push(burst);
    while (bursts.length > MAX_BURSTS) disposeBurst(bursts.shift());
    stepBurst(burst, 0);
    return true;
  }

  function update(dt) {
    if (!(dt > 0)) return;
    if (dt > 0.05) dt = 0.05;
    for (var i = bursts.length - 1; i >= 0; i--) {
      var burst = bursts[i];
      burst.time += dt;
      stepBurst(burst, burst.time);
      if (burst.time >= BURST_TIME) {
        disposeBurst(burst);
        bursts.splice(i, 1);
      }
    }
  }

  function active() {
    return bursts.length;
  }

  function clear() {
    for (var i = 0; i < bursts.length; i++) disposeBurst(bursts[i]);
    bursts = [];
    serial = 0;
  }

  function init(options) {
    options = options || {};
    clear();
    sceneOverride = options.scene || null;
    scene = null;
    discover();
  }

  return {
    init: init,
    spawn: spawn,
    update: update,
    active: active,
    clear: clear
  };
})();
