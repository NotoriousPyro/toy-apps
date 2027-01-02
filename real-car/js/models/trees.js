/* tree(variant, x, z) in metres, with the base at the origin.
 * Variants match nature.tree: 0 broadleaf, 1 conifer, 2 orchard.
 * Pass world coordinates before placement to reproduce size, lean, branching
 * and colour on reload. The same structure drives all three LODs: full
 * detail below 60 m, simplified at 60 m, Lambert shading at 150 m. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.trees = (function () {
  'use strict';

  var names = ['tree_round', 'tree_conifer', 'tree_fruit'];
  var heights = [7.7, 9.7, 4.5];
  var widths = [3, 2.35, 2.05];
  var palettes = [[0x436337, 0x628047], [0x294e3e, 0x49694d], [0x496737, 0x79934e]];
  var treeCount = 0;

  function hash(x, z) {
    var n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
    return n - Math.floor(n);
  }

  /* One picture for every tree: broad leaves on the left half, needles on
   * the right, and an opaque white corner for the plain wood. */
  var foliage = null;
  function foliageTexture() {
    if (foliage) return foliage;
    var canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 256;
    var ctx = canvas.getContext('2d');
    function tone(v) { var g = Math.round(150 + v * 105); return 'rgb(' + g + ',' + g + ',' + g + ')'; }
    for (var i = 0; i < 150; i++) {
      var a = hash(i, 1) * Math.PI * 2, d = Math.sqrt(hash(i, 2)) * 104;
      ctx.save();
      ctx.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d);
      ctx.rotate(hash(i, 3) * Math.PI * 2);
      ctx.fillStyle = tone(hash(i, 4));
      ctx.beginPath();
      ctx.ellipse(0, 0, 15, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.lineCap = 'round';
    ctx.strokeStyle = tone(0);
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(384, 250); ctx.lineTo(384, 14); ctx.stroke();
    for (var n = 0; n < 84; n++) {
      var y = 246 - (n >> 1) * 5.4, side = n % 2 ? 1 : -1;
      var reach = (26 + 82 * (y / 256)) * (0.75 + hash(n, 5) * 0.25);
      ctx.strokeStyle = tone(hash(n, 6));
      ctx.lineWidth = 5.5;
      ctx.beginPath(); ctx.moveTo(384, y);
      ctx.lineTo(384 + side * reach, y - reach * 0.42); ctx.stroke();
    }
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 14, 14);
    foliage = new THREE.CanvasTexture(canvas);
    foliage.colorSpace = THREE.SRGBColorSpace;
    foliage.anisotropy = 4;
    return foliage;
  }

  /* Pushes each corner of a plain shape in or out, the same way for the
   * copies of a corner that neighbouring faces own, so it stays closed. */
  function ragged(geo, amount) {
    var p = geo.attributes.position;
    for (var i = 0; i < p.count; i++) {
      var px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
      var k = hash(Math.round(px * 50) + Math.round(py * 50) * 0.37,
        Math.round(pz * 50) - Math.round(py * 50) * 0.21) - 0.5;
      p.setXYZ(i, px * (1 + k * amount), py + k * amount * 0.6, pz * (1 + k * amount));
    }
    return geo;
  }

  /* sparse: fewer, larger leaf cards at the far level, for the tree line */
  function tree(variant, x, z, sparse) {
    variant = Math.abs(Math.floor(Number(variant) || 0)) % names.length;
    if (!Number.isFinite(x) || !Number.isFinite(z)) { x = ++treeCount; z = 23.9; }
    var size = 0.92 + hash(x, z) * 0.16;
    var angle = hash(z + 7.1, x - 3.7) * Math.PI * 2;
    var lean = (hash(x - 11.3, z + 5.9) - 0.5) * (variant === 1 ? 0.35 : 1.2);
    var h = heights[variant], w = widths[variant];
    var conifer = variant === 1;
    var branches = [], clusters = [];
    var wood = new THREE.Color(variant === 2 ? 0x685440 : 0x594b3b);
    var shade = new THREE.Color(palettes[variant][0]);
    var light = new THREE.Color(palettes[variant][1]);
    var treeTint = hash(x + 19, z - 4) * 0.24;
    var base = new THREE.Vector3();
    var fork = new THREE.Vector3(lean * 0.25, h * (variant === 2 ? 0.32 : 0.44), 0);
    var top = new THREE.Vector3(lean, h * (conifer ? 0.98 : 0.82), 0);
    var trunk = conifer ? 0.22 : variant === 2 ? 0.21 : 0.34;
    branches.push([base, fork, trunk, trunk * 0.67], [fork, top, trunk * 0.67, 0.025]);

    function cluster(cx, cy, cz, rx, ry, rz) {
      clusters.push({ x: cx, y: cy, z: cz, rx: rx, ry: ry, rz: rz });
    }

    var count = conifer ? 22 : 9;
    for (var i = 0; i < count; i++) {
      var phase = i * 2.39996 + (hash(x + i, z) - 0.5) * 0.5;
      var fraction = i / count;
      var startY = h * (conifer ? 0.21 + fraction * 0.68 : (variant === 2 ? 0.21 : 0.29) + fraction * 0.36);
      var spread = w * (conifer ? 0.86 * (1 - fraction) + 0.08 : 0.67 + hash(x, z + i) * 0.19);
      var cx = Math.cos(phase) * spread, cz = Math.sin(phase) * spread;
      var rise = h * (conifer ? 0.015 : 0.21);
      var start = new THREE.Vector3(lean * startY / h, startY, 0);
      var elbow = new THREE.Vector3(cx * 0.62, startY + rise * 0.37, cz * 0.62);
      var tip = new THREE.Vector3(cx, startY + rise, cz);
      var radius = trunk * (0.47 - fraction * 0.29);
      branches.push([start, elbow, radius, radius * 0.58], [elbow, tip, radius * 0.58, 0.013]);
      if (conifer) {
        cluster(cx * 0.77, startY + 0.14, cz * 0.77, spread * 0.53, 0.34, spread * 0.53);
        cluster(cx * 0.38, startY + 0.43, cz * 0.38, spread * 0.54, 0.46, spread * 0.54);
      } else {
        cluster(cx * 0.83, startY + rise + h * 0.035, cz * 0.83, w * 0.46, h * 0.15, w * 0.43);
      }
    }
    if (!conifer) cluster(lean * 0.65, h * 0.74, 0, w * 0.57, h * 0.18, w * 0.62);
    if (!conifer) cluster(lean, h * 0.89, 0, w * 0.52, h * 0.11, w * 0.53);

    /* Weak machines: one plain Lambert shape, same outline, at any distance. */
    var plain = !!(RC.core && RC.core.weak), plainMesh = null;

    function level(band) {
      if (plain) {
        band = 2;
        if (plainMesh) return plainMesh.clone();
      }
      var positions = [], normals = [], colors = [], indices = [], uvs = [];
      /* under: how much darker what faces down is, as inside a crown */
      function append(geo, tint, under) {
        var p = geo.attributes.position, n = geo.attributes.normal;
        var offset = positions.length / 3;
        for (var j = 0; j < p.count; j++) {
          positions.push(p.getX(j), p.getY(j), p.getZ(j));
          normals.push(n.getX(j), n.getY(j), n.getZ(j));
          var lit = 1 - (under || 0) * (0.5 - 0.5 * n.getY(j));
          colors.push(tint.r * lit, tint.g * lit, tint.b * lit);
          uvs.push(0.01, 0.98);
        }
        var count = geo.index ? geo.index.count : p.count;
        for (var k = 0; k < count; k++) indices.push(offset + (geo.index ? geo.index.getX(k) : k));
        geo.dispose();
      }
      branches.forEach(function (limb, index) {
        if (band === 2 && index > 1 && (!sparse || conifer)) return;
        if (band === 1 && index > 1 && conifer) return;
        var direction = limb[1].clone().sub(limb[0]);
        var thickness = band === 2 && !sparse ? 1.3 : 1;
        var geo = new THREE.CylinderGeometry(limb[3] * thickness, limb[2] * thickness,
          direction.length(), band === 0 ? 7 : 5);
        var q = new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 1, 0), direction.normalize());
        geo.applyQuaternion(q);
        var p = limb[0].clone().lerp(limb[1], 0.5);
        geo.translate(p.x, p.y, p.z);
        append(geo, wood);
      });
      /* A leaf card seen from both sides, lit as part of the round crown. */
      function card(center, right, up, out, tint, u) {
        var offset = positions.length / 3;
        for (var j = 0; j < 4; j++) {
          var sx = j === 1 || j === 2 ? 1 : -1, sy = j > 1 ? 1 : -1;
          positions.push(center.x + right.x * sx + up.x * sy,
            center.y + right.y * sx + up.y * sy, center.z + right.z * sx + up.z * sy);
          normals.push(out.x, out.y, out.z);
          colors.push(tint.r, tint.g, tint.b);
          uvs.push(u + (sx > 0 ? 0.49 : 0.01), sy > 0 ? 0.99 : 0.01);
        }
        indices.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3,
          offset + 2, offset + 1, offset, offset + 3, offset + 2, offset);
      }
      var out = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
      var center = new THREE.Vector3(), dark = shade.clone().multiplyScalar(0.55);
      if (plain && conifer) {
        for (var q = 0; q < 7; q++) {
          var up6 = q / 6, high = h * 0.2;
          var reach = w * (1.25 - up6 * 0.95) * (0.75 + hash(x + q * 1.7, z) * 0.5);
          var skirt = new THREE.ConeGeometry(reach, high, 10, 1, true);
          /* every other point of the rim is drawn in, so the tier is a
             ring of uneven boughs, some hanging lower than others */
          var rim = skirt.attributes.position;
          for (var v = 0; v < rim.count; v++) {
            if (rim.getY(v) > 0) continue;
            var n10 = Math.round((Math.atan2(rim.getX(v), rim.getZ(v)) / (Math.PI * 2) + 1) * 10) % 10;
            var r = hash(x + n10 * 3.3, z + q * 2.1);
            var out = n10 % 2 ? 0.38 + r * 0.25 : 0.8 + r * 0.55;
            rim.setXYZ(v, rim.getX(v) * out, rim.getY(v) + (r - 0.45) * high * 0.7, rim.getZ(v) * out);
          }
          skirt.rotateY(q * 1.3);
          skirt.translate(lean * (0.2 + up6 * 0.7) + (hash(x + q, z) - 0.5) * 0.45 * (1 - up6),
            h * (0.17 + up6 * 0.63) + high / 2 + (hash(z + q, x) - 0.5) * h * 0.05,
            (hash(z + q * 2.3, x) - 0.5) * 0.45 * (1 - up6));
          append(skirt, shade.clone().lerp(light, up6 * 0.35 + treeTint));
        }
      } else if (plain) {
        clusters.forEach(function (c, index) {
          var blob = new THREE.IcosahedronGeometry(1, 0);
          blob.rotateY(index * 2.1);
          ragged(blob, 0.6);
          var grow = 0.8 + hash(x + index * 2.9, z) * 0.45;
          blob.scale(c.rx * grow, c.ry * grow, c.rz * grow);
          blob.translate(c.x, c.y, c.z);
          append(blob, shade.clone().lerp(light, hash(index + x, z + 12) * 0.6 + treeTint), 0.45);
        });
      } else if (conifer) {
        /* Close by, more boughs, closer together towards the top, at uneven
           heights and rolled about their own axis: seen from the ground, flat
           ones show only their edge and leave the stem bare. */
        var thin = sparse && band === 2;
        var near = band === 0, tiers = near ? 28 : thin ? 14 : 17;
        for (var t = 0; t < tiers; t++) {
          var f = t / (tiers - 1);
          if (near) f = 1 - Math.pow(1 - f, 1.25);
          var boughs = Math.round((11 - f * (near ? 4 : 6)) * (thin ? 0.85 : 1));
          var length = w * (1.12 * (1 - f) + 0.16), level0 = h * (0.17 + f * 0.76);
          for (var b = 0; b < boughs; b++) {
            var r1 = hash(x + t * 3.1, z + b * 1.7), r2 = hash(z + b * 2.3, x + t);
            var turn = (b + r1 * 0.7) / boughs * Math.PI * 2 + t * 1.3;
            var half = length * (0.42 + r2 * 0.13) * (thin ? 1.2 : 1);
            var droop = 0.3 - f * 0.5 + (r1 - 0.5) * 0.2;
            var roll = 0.7 + f * 1.5, broad = 0.62 + f * (near ? 0.2 : 0.5), shift = 0;
            if (near) {
              half *= 0.82 + hash(x + b * 4.7, z + t * 2.9) * 0.36;
              shift = (hash(z + t * 1.3, x + b * 5.1) - 0.5) * 0.42 * (1 - f * 0.6);
              droop += (r2 - 0.5) * 0.35;
            }
            up.set(Math.cos(turn), -droop, Math.sin(turn)).normalize().multiplyScalar(half);
            right.set(-Math.sin(turn), (r2 - 0.5) * roll, Math.cos(turn))
              .normalize().multiplyScalar(half * broad);
            center.set(lean * level0 / h + up.x, level0 + shift + up.y, up.z);
            out.set(up.x, half * 0.9, up.z).normalize();
            card(center, right, up, out,
              shade.clone().lerp(light, r1 * 0.6 + treeTint), 0.5);
          }
        }
        for (var s = 0; s < 3; s++) {
          var side = s * Math.PI / 3;
          center.set(lean, h * 0.95, 0);
          up.set(0, h * 0.075, 0);
          right.set(Math.cos(side) * 0.3, 0, Math.sin(side) * 0.3);
          out.set(-Math.sin(side), 0.6, Math.cos(side)).normalize();
          card(center, right, up, out, shade.clone().lerp(light, 0.4 + treeTint), 0.5);
        }
      } else {
        clusters.forEach(function (c, index) {
          var core = new THREE.IcosahedronGeometry(1, 0);
          core.scale(c.rx * 0.6, c.ry * 0.6, c.rz * 0.6);
          core.translate(c.x, c.y, c.z);
          append(core, dark, 0.35);
          var leaves = sparse && band === 2 ? 11 : 30;
          for (var l = 0; l < leaves; l++) {
            var r1 = hash(x + index * 5.3, z + l * 1.9), r2 = hash(z + l * 3.7, x + index);
            var cy = 1 - 2 * (l + 0.5) / leaves, ring = Math.sqrt(1 - cy * cy);
            var turn = l * 2.39996 + r1;
            out.set(Math.cos(turn) * ring, cy, Math.sin(turn) * ring);
            var depth = 0.72 + r2 * 0.26;
            center.set(c.x + out.x * c.rx * depth, c.y + out.y * c.ry * depth,
              c.z + out.z * c.rz * depth);
            up.set(r1 - 0.5, r2 - 0.5, hash(l, index + x) - 0.5).normalize();
            right.crossVectors(up, out).normalize();
            up.crossVectors(out, right).addScaledVector(out, r1 - 0.5).normalize();
            var half = w * (0.17 + r2 * 0.06) * (leaves < 30 ? 1.55 : 1);
            right.multiplyScalar(half); up.multiplyScalar(half);
            var tone = 0.3 + cy * 0.3 + (r1 - 0.5) * 0.4 + treeTint;
            out.y += 0.35; out.normalize();
            card(center, right, up, out, shade.clone().lerp(light, tone), 0);
          }
        });
      }
      if (variant === 2 && band === 0) {
        var fruit = new THREE.Color(0xb65339);
        clusters.forEach(function (c) {
          var radius = Math.hypot(c.x, c.z);
          if (radius < 0.5) return;
          var apple = new THREE.IcosahedronGeometry(0.072, 1);
          apple.translate(c.x + c.x / radius * c.rx * 0.79,
            c.y - c.ry * 0.55, c.z + c.z / radius * c.rz * 0.79);
          append(apple, fruit);
        });
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      var skin = plain ? null : foliageTexture();
      var mat = plain ? new THREE.MeshLambertMaterial({ vertexColors: true }) : band === 2 ? new THREE.MeshLambertMaterial({ vertexColors: true, map: skin, alphaTest: 0.4 }) :
        new THREE.MeshStandardMaterial({ vertexColors: true, map: skin, alphaTest: 0.4, roughness: 0.94 });
      var mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.y = angle;
      mesh.castShadow = mesh.receiveShadow = true;
      if (plain) plainMesh = mesh;
      return mesh;
    }
    var lod = new THREE.LOD();
    lod.name = names[variant];
    lod.userData.variant = variant;
    lod.scale.setScalar(size);
    lod.addLevel(level(0), 0);
    lod.addLevel(level(1), 60);
    lod.addLevel(level(2), 150);
    var bounds = new THREE.Box3().setFromObject(lod);
    var extent = bounds.getSize(new THREE.Vector3());
    lod.userData.size = { x: extent.x, z: extent.z, height: extent.y };
    return lod;
  }

  /* ---- a tree whose detail comes and goes (js/world/streaming.js) ---- */

  var templates = [], shapes = [], skins = [], unseen = null;

  /* one sparse tree of each kind: what all the far ones are drawn with */
  function template(variant) {
    if (!templates[variant]) {
      var lod = tree(variant, 1, 1, true), far = lod.levels[2].object;
      far.castShadow = far.receiveShadow = false;
      templates[variant] = { geometry: far.geometry, material: far.material, turn: far.rotation.y,
        scale: lod.scale.x, size: lod.userData.size };
    }
    return templates[variant];
  }

  /* trunk and crown, roughly, in the template's own measure: what shots meet */
  function shape(variant) {
    if (shapes[variant]) return shapes[variant];
    var t = template(variant), h = t.size.height / t.scale, w = t.size.x / t.scale / 2;
    var d = t.size.z / t.scale / 2;
    var trunk = new THREE.CylinderGeometry(0.2, 0.3, h * 0.4, 6).translate(0, h * 0.2, 0);
    var crown = new THREE.IcosahedronGeometry(1, 1).scale(w, h * 0.34, d).translate(0, h * 0.66, 0);
    var position = [];
    [trunk, crown].forEach(function (part) {
      var flat = part.index ? part.toNonIndexed() : part;
      Array.prototype.push.apply(position, flat.attributes.position.array);
    });
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.computeVertexNormals();
    return (shapes[variant] = geometry);
  }

  /* The tree as it stays in the world: named and sized like any tree, solid
     to shots through a shape all its kind share, and with nothing drawn. */
  function node(variant, x, z) {
    variant = Math.abs(Math.floor(Number(variant) || 0)) % names.length;
    var t = template(variant), size = 0.92 + hash(x, z) * 0.16;
    var lod = new THREE.LOD();
    lod.name = names[variant];
    lod.userData.variant = variant;
    lod.userData.detail = { x: x, z: z, template: t };
    lod.scale.setScalar(size);
    var grow = size / t.scale;
    lod.userData.size = { x: t.size.x * grow, z: t.size.z * grow, height: t.size.height * grow };
    unseen = unseen || new THREE.MeshBasicMaterial({ visible: false });
    var solid = new THREE.Mesh(shape(variant), unseen);
    solid.name = 'tree-solid';
    lod.add(solid);
    return lod;
  }

  /* its three levels, to hang on the node; shots pass to the solid shape */
  function detail(node) {
    var at = node.userData.detail;
    var levels = tree(node.userData.variant, at.x, at.z).levels;
    levels.forEach(function (l, i) {
      l.object.raycast = function () {};
      /* their colours are in their shapes, so all trees share a material to a
         level: letting one go then never has the shader made again */
      skins[i] = skins[i] || l.object.material;
      l.object.material = skins[i];
    });
    return levels;
  }

  function colour(variant) {
    return new THREE.Color(palettes[variant][0]).lerp(new THREE.Color(palettes[variant][1]), 0.5);
  }

  return { tree: tree, node: node, detail: detail, template: template, colour: colour };
})();
