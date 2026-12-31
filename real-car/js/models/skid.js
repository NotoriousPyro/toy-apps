/* Real Car — js/models/skid.js: tyre rubber marks and wheelspin smoke.
 * Classic script; defines window.RC.models.skid. Needs THREE and a
 * document for the procedural canvas textures; no external assets.
 *
 * Units are metres, +Y up, north = -Z. segment() runs from (ax, az) to
 * (bx, bz), with its origin at the ground midpoint and length along local
 * Z. strip() takes sampled [[x, z], ...] path points and returns one
 * continuous ribbon whose origin is the ground centre of its bounds.
 * Both lie 0.05 m above their group origin to clear road paint; this is
 * placement height, not a Y extent. Geometry and RGBA vertex colours taper
 * the ends and vary width and rubber density. userData.size = {x, z, height}
 * exactly; height is 0 for marks. doorSide is N/A: these symmetric effects
 * have no entrance.
 *
 * smokePuff() returns a Sprite whose origin is the centre of its base;
 * it extends upward by size. userData.size = {x: size, z: size,
 * height: size}. Materials are created PER CALL so consumers can fade,
 * tint, transform and dispose each effect's material independently. Four
 * rubber and four smoke canvas maps are painted lazily and shared; never
 * dispose a shared map with one effect. Smoke colour is chosen when the
 * puff is created: light grey by day, dark blue-grey at night.
 *
 *   segment(ax, az, bx, bz, width, opacity)  -> THREE.Group
 *   strip(points, width, opacity)            -> THREE.Group
 *   smokePuff(size, opacity, seed)           -> THREE.Sprite
 *
 * Defaults are width 0.24 m and opacity 0.72 for marks, and size 0.7 m,
 * opacity 0.42 and seed 0 for smoke. Invalid or degenerate marks return
 * an empty Group. Smoke seed changes the puff outline deterministically.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.skid = (function () {
  'use strict';

  var MARK_Y = 0.05;
  var DEFAULT_WIDTH = 0.24;
  var DEFAULT_MARK_OPACITY = 0.72;
  var DEFAULT_SMOKE_SIZE = 0.7;
  var DEFAULT_SMOKE_OPACITY = 0.42;

  function finite(value) {
    return typeof value === 'number' && isFinite(value);
  }

  function positive(value, fallback) {
    return finite(value) && value > 0 ? value : fallback;
  }

  function opacity(value, fallback) {
    return finite(value) ? Math.max(0, Math.min(1, value)) : fallback;
  }

  function endFade(distance, length) {
    var fade = Math.min(0.45, length * 0.25);
    var t = Math.max(0, Math.min(1, distance / fade));
    return t * t * (3 - 2 * t);
  }

  function rubberDensity(distance, phase) {
    return Math.max(0.58, Math.min(1,
      0.80 + 0.14 * Math.sin(distance * 5.3 + phase) +
      0.08 * Math.sin(distance * 13.1 + phase * 1.7)));
  }

  function rubberWidth(distance, endDistance, length, phase) {
    return (0.55 + 0.45 * endFade(endDistance, length)) *
      (1 + 0.10 * Math.sin(distance * 4.1 + phase) +
      0.05 * Math.sin(distance * 9.7 + phase * 1.3));
  }

  function randomFor(seed) {
    var a = seed | 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function coordinateSeed(ax, az, bx, bz) {
    return (Math.imul(Math.round(ax * 100) | 0, 374761393) +
      Math.imul(Math.round(az * 100) | 0, 668265263) +
      Math.imul(Math.round(bx * 100) | 0, 1442695041) +
      Math.imul(Math.round(bz * 100) | 0, 2246822519)) | 0;
  }

  function finishMark(group, name, x, z) {
    group.name = name;
    group.userData.size = { x: x, z: z, height: 0 };
    return group;
  }

  function emptyMark(name) {
    return finishMark(new THREE.Group(), name, 0, 0);
  }

  /* White rubber density with transparent edges, longitudinal ridges and
     small worn gaps. The material supplies the dark rubber colour. */
  /* A drift makes dozens of puffs and marks: a few pictures are painted
     once and shared. Do not dispose the map with a single effect. */
  var KINDS = 4;
  var rubberMaps = [], smokeMaps = [];
  function sharedMap(list, seed, paint) {
    var k = (seed >>> 0) % KINDS;
    if (!list[k]) list[k] = paint(k);
    return list[k];
  }

  function rubberTexture(seed) {
    var canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 256;
    var ctx = canvas.getContext('2d');
    var rnd = randomFor(seed);
    var band = ctx.createLinearGradient(0, 0, 64, 0);
    band.addColorStop(0, 'rgba(255,255,255,0)');
    band.addColorStop(0.12, 'rgba(255,255,255,0.28)');
    band.addColorStop(0.28, 'rgba(255,255,255,0.82)');
    band.addColorStop(0.5, 'rgba(255,255,255,0.96)');
    band.addColorStop(0.72, 'rgba(255,255,255,0.82)');
    band.addColorStop(0.88, 'rgba(255,255,255,0.28)');
    band.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = band;
    ctx.fillRect(0, 0, 64, 256);

    ctx.lineCap = 'round';
    for (var i = 0; i < 58; i++) {
      var x = 8 + rnd() * 48, y = rnd() * 256;
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.05 + rnd() * 0.18) + ')';
      ctx.lineWidth = 0.5 + rnd() * 2.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rnd() - 0.5) * 2, y + 20 + rnd() * 150);
      ctx.stroke();
    }

    ctx.globalCompositeOperation = 'destination-out';
    for (var j = 0; j < 38; j++) {
      ctx.fillStyle = 'rgba(0,0,0,' + (0.08 + rnd() * 0.28) + ')';
      ctx.fillRect(12 + rnd() * 40, rnd() * 256,
        0.5 + rnd() * 2, 2 + rnd() * 14);
    }
    ctx.globalCompositeOperation = 'source-over';

    var map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 4;
    return map;
  }

  function rubberMaterial(seed, alpha) {
    return new THREE.MeshBasicMaterial({
      color: 0x181818,
      map: sharedMap(rubberMaps, seed, rubberTexture),
      transparent: true,
      opacity: alpha,
      vertexColors: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
      side: THREE.DoubleSide
    });
  }

  function segment(ax, az, bx, bz, width, opacityValue) {
    if (!finite(ax) || !finite(az) || !finite(bx) || !finite(bz)) {
      return emptyMark('skidSegment');
    }
    var dx = bx - ax, dz = bz - az;
    var length = Math.sqrt(dx * dx + dz * dz);
    if (length < 0.0001) return emptyMark('skidSegment');

    var w = positive(width, DEFAULT_WIDTH);
    var seed = coordinateSeed(ax, az, bx, bz);
    var phase = (seed >>> 0) / 4294967296 * Math.PI * 2;
    var group = new THREE.Group();
    var geometry = new THREE.PlaneGeometry(w, length, 1,
      Math.max(2, Math.ceil(length / 0.25)));
    geometry.rotateX(-Math.PI / 2);
    var position = geometry.attributes.position, colors = [], maxWidth = 0;
    for (var i = 0; i < position.count; i++) {
      var along = position.getZ(i) + length / 2;
      var endDistance = Math.min(along, length - along);
      position.setX(i, position.getX(i) *
        rubberWidth(along, endDistance, length, phase));
      maxWidth = Math.max(maxWidth, Math.abs(position.getX(i)) * 2);
      colors.push(1, 1, 1, endFade(endDistance, length) *
        rubberDensity(along, phase));
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
    var mesh = new THREE.Mesh(geometry, rubberMaterial(seed,
      opacity(opacityValue, DEFAULT_MARK_OPACITY)));
    var uv = geometry.attributes.uv, repeatY = Math.max(1, length / 2);
    for (var u = 0; u < uv.count; u++) uv.setY(u, uv.getY(u) * repeatY);
    mesh.name = 'skidRubber';
    mesh.position.y = MARK_Y;
    mesh.receiveShadow = true;
    mesh.renderOrder = 2;
    group.add(mesh);
    group.position.set((ax + bx) / 2, 0, (az + bz) / 2);
    group.rotation.y = Math.atan2(dx, dz);
    return finishMark(group, 'skidSegment', maxWidth, length);
  }

  /* One shared vertex pair per path point makes a continuous ribbon with
     no gaps at curve joints. Central-difference normals smooth the bends. */
  function strip(points, width, opacityValue) {
    if (!Array.isArray(points) || points.length < 2) {
      return emptyMark('skidStrip');
    }
    var pts = [];
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      if (!p || !finite(p[0]) || !finite(p[1])) {
        return emptyMark('skidStrip');
      }
      if (pts.length) {
        var last = pts[pts.length - 1];
        if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 0.000001) {
          continue;
        }
      }
      pts.push([p[0], p[1]]);
    }
    if (pts.length < 2) return emptyMark('skidStrip');

    var w = positive(width, DEFAULT_WIDTH);
    var vertices = [], distances = [0];
    for (var step = 1; step < pts.length; step++) {
      var travelX = pts[step][0] - pts[step - 1][0];
      var travelZ = pts[step][1] - pts[step - 1][1];
      distances.push(distances[step - 1] + Math.sqrt(
        travelX * travelX + travelZ * travelZ));
    }
    var totalLength = distances[distances.length - 1];
    var first = pts[0], lastPoint = pts[pts.length - 1];
    var seed = coordinateSeed(first[0], first[1], lastPoint[0], lastPoint[1]) |
      Math.imul(pts.length, 2654435761);
    var phase = (seed >>> 0) / 4294967296 * Math.PI * 2;
    var minX = Infinity, maxX = -Infinity;
    var minZ = Infinity, maxZ = -Infinity;

    for (var j = 0; j < pts.length; j++) {
      var distance = distances[j];
      var end = Math.min(distance, totalLength - distance);
      var half = w / 2 * rubberWidth(distance, end, totalLength, phase);
      var before = pts[Math.max(0, j - 1)];
      var after = pts[Math.min(pts.length - 1, j + 1)];
      var dx = after[0] - before[0], dz = after[1] - before[1];
      var length = Math.sqrt(dx * dx + dz * dz);
      if (length < 0.000001 && j > 0) {
        dx = pts[j][0] - pts[j - 1][0];
        dz = pts[j][1] - pts[j - 1][1];
        length = Math.sqrt(dx * dx + dz * dz);
      }
      if (length < 0.000001) return emptyMark('skidStrip');
      var nx = dz / length * half, nz = -dx / length * half;
      var plusX = pts[j][0] + nx, plusZ = pts[j][1] + nz;
      var minusX = pts[j][0] - nx, minusZ = pts[j][1] - nz;
      vertices.push([plusX, plusZ], [minusX, minusZ]);
      minX = Math.min(minX, plusX, minusX);
      maxX = Math.max(maxX, plusX, minusX);
      minZ = Math.min(minZ, plusZ, minusZ);
      maxZ = Math.max(maxZ, plusZ, minusZ);
    }

    var centreX = (minX + maxX) / 2, centreZ = (minZ + maxZ) / 2;
    var positions = [], normals = [], uvs = [], colors = [], indices = [];
    for (var k = 0; k < vertices.length; k++) {
      var pointIndex = Math.floor(k / 2), along = distances[pointIndex];
      var endDistance = Math.min(along, totalLength - along);
      positions.push(vertices[k][0] - centreX, 0, vertices[k][1] - centreZ);
      normals.push(0, 1, 0);
      uvs.push(k % 2 === 0 ? 1 : 0, along / 2);
      colors.push(1, 1, 1, endFade(endDistance, totalLength) *
        rubberDensity(along, phase));
    }
    for (var s = 0; s < pts.length - 1; s++) {
      var a = s * 2, b = a + 1, c = a + 2, d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
    geometry.setIndex(indices);
    var mesh = new THREE.Mesh(geometry, rubberMaterial(seed,
      opacity(opacityValue, DEFAULT_MARK_OPACITY)));
    mesh.name = 'skidRibbon';
    mesh.position.y = MARK_Y;
    mesh.receiveShadow = true;
    mesh.renderOrder = 2;

    var group = new THREE.Group();
    group.add(mesh);
    group.position.set(centreX, 0, centreZ);
    return finishMark(group, 'skidStrip', maxX - minX, maxZ - minZ);
  }

  /* Light tyre smoke, unlike dark engine smoke: overlapping soft lobes
     make an irregular billow, with a slightly grey lower edge. */
  function smokeTexture(seed) {
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    var ctx = canvas.getContext('2d');
    var rnd = randomFor(seed);
    var lobes = [
      [60, 64, 40, 0.46],
      [36, 57, 31, 0.36],
      [88, 54, 33, 0.38],
      [50, 34, 28, 0.32],
      [82, 82, 31, 0.30],
      [32, 83, 25, 0.25],
      [61, 100, 28, 0.34]
    ];
    for (var i = 0; i < lobes.length; i++) {
      var lobe = lobes[i];
      var x = lobe[0] + (rnd() - 0.5) * 12;
      var y = lobe[1] + (rnd() - 0.5) * 10;
      var radius = lobe[2] * (0.88 + rnd() * 0.24);
      var alpha = lobe[3] * (0.88 + rnd() * 0.24);
      var gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
      gradient.addColorStop(0, 'rgba(255,255,255,' + alpha + ')');
      gradient.addColorStop(0.45, 'rgba(248,250,251,' + alpha * 0.72 + ')');
      gradient.addColorStop(0.78, 'rgba(230,236,239,' + alpha * 0.22 + ')');
      gradient.addColorStop(1, 'rgba(220,228,232,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 128, 128);
    }
    var base = ctx.createRadialGradient(64, 110, 0, 64, 110, 18);
    base.addColorStop(0, 'rgba(255,255,255,0.30)');
    base.addColorStop(0.55, 'rgba(240,244,246,0.20)');
    base.addColorStop(1, 'rgba(230,236,239,0)');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 128, 128);
    var shade = ctx.createLinearGradient(0, 24, 0, 112);
    shade.addColorStop(0, 'rgba(255,255,255,0)');
    shade.addColorStop(1, 'rgba(145,155,163,0.20)');
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 128, 128);
    ctx.globalCompositeOperation = 'source-over';

    var map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }

  /* Sprites take no light: at night the smoke is dark blue-grey. */
  function smokeColor() {
    var night = RC.daycycle && RC.daycycle.isNight && RC.daycycle.isNight();
    return night ? 0x4a5468 : 0xf0f2f3;
  }

  function smokePuff(size, opacityValue, seed) {
    var s = positive(size, DEFAULT_SMOKE_SIZE);
    var rnd = randomFor(finite(seed) ? seed | 0 : 0);
    var material = new THREE.SpriteMaterial({
      map: sharedMap(smokeMaps, finite(seed) ? seed | 0 : 0, smokeTexture),
      color: smokeColor(),
      transparent: true,
      opacity: opacity(opacityValue, DEFAULT_SMOKE_OPACITY),
      depthWrite: false,
      rotation: (rnd() - 0.5) * 0.35
    });
    var sprite = new THREE.Sprite(material);
    sprite.name = 'tyreSmokePuff';
    sprite.center.set(0.5, 0);
    sprite.scale.set(s, s, 1);
    sprite.renderOrder = 3;
    sprite.userData.size = { x: s, z: s, height: s };
    return sprite;
  }

  return {
    segment: segment,
    strip: strip,
    smokePuff: smokePuff
  };
})();
