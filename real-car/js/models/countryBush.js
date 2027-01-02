/* Real Car — js/models/countryBush.js: wild bushes for the edge of country
 * roads. Each is a loose cluster of shrubs of different height, uneven
 * all round and with young shoots sticking out: nobody ever clipped them.
 * Load it after three.js and js/models/trees.js: it borrows their leaves.
 *
 *   var bushes = RC.models.countryBush.batch(spots);
 *       a spot is { x, z, y (default 0), turn, scale (0.7 to 1.3 looks
 *       right), variant, tone (0 to 1: fresh to dry green) }; everything
 *       but x and z may be left out and is then chosen from the place.
 *   parent.add(bushes.group);    the parent stands at the world's origin
 *   bushes.update(camera);       every frame; only works when he has moved
 *
 *   RC.models.countryBush.cluster(variant)
 *       one cluster as a THREE.LOD named 'country-bush', with
 *       userData.size = {x, z, height}.
 *
 * variant: 0 low bramble, 1 tall thorn with small ones at its foot,
 * 2 row of three, 3 single young shrub. Meters, +Y up, origin on the ground
 * in the middle. At scale 1 nothing reaches further than REACH from it.
 * One batch for the whole map: at most twelve draw calls. All clusters
 * share geometry and materials: do not dispose or tint a single one. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.countryBush = (function () {
  'use strict';

  var REACH = 2.7;              /* m */
  var FAR = [0, 35, 90];        /* m at which each level of detail starts */
  var WEAK_FAR = 140;       /* m: no bushes further off without a graphics card */
  var STEP = 2;                 /* m the camera moves between two updates */
  /* The shrubs of a cluster: x, z, radius, height, amount of shoots. */
  var SHRUBS = [
    [[-0.8, 0.1, 0.85, 0.95, 5], [0.45, -0.2, 1.0, 1.25, 6], [1.45, 0.25, 0.6, 0.65, 3]],
    [[0.15, -0.1, 1.05, 2.35, 7], [-1.15, 0.3, 0.7, 1.05, 4], [1.2, 0.4, 0.55, 0.7, 3]],
    [[-1.35, 0.1, 0.75, 1.55, 5], [0.05, -0.15, 0.7, 1.0, 4], [1.25, 0.15, 0.85, 1.85, 5]],
    [[0, 0, 0.65, 1.25, 5], [0.6, 0.35, 0.4, 0.5, 2]]
  ];
  var DARK = [0x354c2b, 0x2d452f, 0x3a4e2f, 0x364d2f];
  var LIGHT = [0x687d47, 0x5e754a, 0x767f4e, 0x657d4a];
  var levels = [], materials = null;

  function hash01(a, b) {
    var h = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    return h - Math.floor(h);
  }

  function variantOf(value) {
    return Math.abs(Math.floor(Number(value) || 0)) % SHRUBS.length;
  }

  /* The leaves of the trees; without a graphics card plain green shapes. */
  function skins() {
    if (materials) return materials;
    if (RC.core && RC.core.weak) {
      var plain = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
      return (materials = [plain, plain, plain]);
    }
    var tree = RC.models.trees.tree(0, 1, 1), map = tree.levels[0].object.material.map;
    tree.levels.forEach(function (l) {
      l.object.geometry.dispose();
      l.object.material.dispose();
    });
    var near = new THREE.MeshStandardMaterial({
      vertexColors: true, map: map, alphaTest: 0.4, roughness: 0.94 });
    var far = new THREE.MeshLambertMaterial({ vertexColors: true, map: map, alphaTest: 0.4 });
    return (materials = [near, near, far]);
  }

  function build(variant, band) {
    var plain = !!(RC.core && RC.core.weak), count = 0;
    var pos = [], nor = [], col = [], uvs = [], index = [];
    var out = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
    var at = new THREE.Vector3(), tint = new THREE.Color();
    function random() { count += 1; return hash01(variant * 17.3 + count * 0.731, count * 1.37); }

    function vertex(p, n, color, u, v) {
      pos.push(p.x, p.y, p.z);
      nor.push(n.x, n.y, n.z);
      col.push(color.r, color.g, color.b);
      uvs.push(u, v);
      return pos.length / 3 - 1;
    }

    /* A spray of leaves seen from both sides, lit as part of the bush. */
    function card(wide, long, normal, color) {
      var first = pos.length / 3, p = new THREE.Vector3();
      for (var j = 0; j < 4; j++) {
        var sx = j === 1 || j === 2 ? 1 : -1, sy = j > 1 ? 1 : -1;
        p.copy(at).addScaledVector(right, sx * wide).addScaledVector(up, sy * long);
        vertex(p, normal, color, sx > 0 ? 0.5 : 0.01, sy > 0 ? 0.99 : 0.01);
      }
      index.push(first, first + 1, first + 2, first, first + 2, first + 3,
        first + 2, first + 1, first, first + 3, first + 2, first);
    }

    SHRUBS[variant].forEach(function (s, number) {
      var x = s[0], z = s[1], radius = s[2], height = s[3], i;
      var a = random() * 6, b = random() * 6, c = random() * 6;
      var dark = new THREE.Color(DARK[(variant + number) % 4]);
      var light = new THREE.Color(LIGHT[(variant + number * 3) % 4]);

      /* The uneven outline: a point on it, for a way round and a height
         from 0 to 1. Bulges and hollows, no two sides the same. */
      function outline(way, high, share, target) {
        var fade = 1 - Math.pow(high, 5);     /* all sides meet at the tip */
        var worn = share * (0.92 + fade * (0.13 * Math.sin(way * 2 + a + high * 2) +
          0.1 * Math.sin(way * 3 + b - high * 4) + 0.08 * Math.sin(way * 5 + c + high * 7)));
        var ring = Math.sqrt(1 - Math.pow(high, 2.4)) * (0.8 + 0.2 * Math.min(1, high * 4));
        return target.set(x + Math.cos(way) * ring * radius * worn + (a - 3) * 0.06 * height * high,
          height * high * (0.35 * share + 0.65 * worn),
          z + Math.sin(way) * ring * radius * worn + (b - 3) * 0.06 * height * high);
      }
      function facing(way, high) {
        var ring = Math.sqrt(1 - high * high);
        return out.set(Math.cos(way) * ring, high * 0.9 + 0.1, Math.sin(way) * ring).normalize();
      }

      /* The dark inside; on weak machines the whole bush. */
      var geo = new THREE.SphereGeometry(1, plain ? 11 : 7, plain ? 6 : 3, 0, Math.PI * 2, 0, Math.PI / 2);
      var first = pos.length / 3, dome = geo.attributes.position;
      for (i = 0; i < dome.count; i++) {
        var round = Math.atan2(dome.getZ(i), dome.getX(i)), up01 = Math.max(0, Math.min(1, dome.getY(i)));
        /* the first and last corner of a ring are the same place */
        var rough = plain ? hash01(i % 12 % 11 + number * 3.1, Math.floor(i / 12) + variant * 5.7) : 0;
        if (up01 > 0.99) rough = 0.5;
        outline(round, up01, plain ? 0.86 + rough * 0.4 : 0.6, at);
        tint.copy(dark);
        /* the foot stands in the bush's own shade */
        if (plain) tint.lerp(light, up01 * 0.55 + rough * 0.2).multiplyScalar(0.72 + 0.28 * Math.min(1, up01 * 2.2));
        else tint.multiplyScalar(0.38);
        vertex(at, facing(round, up01), tint, 0.01, 0.98);
      }
      for (i = 0; i < geo.index.count; i++) index.push(first + geo.index.getX(i));
      geo.dispose();
      if (plain) return;

      /* Sprays all over it, growing up and out. */
      var cards = Math.round([135, 58, 26][band] * (0.35 + radius * height * 0.55));
      var half = [0.2, 0.3, 0.44][band] * (0.75 + radius * 0.25);
      for (i = 0; i < cards; i++) {
        var r1 = hash01(i * 1.9 + number, variant + 2.3), r2 = hash01(i * 3.7, number * 7.1 + variant);
        var r3 = hash01(i * 0.7 + 5, number + variant * 2.9);
        var way = i * 2.39996 + r1 * 0.6, high = 0.04 + 0.95 * (i + 0.5) / cards;
        /* every third spray grows further in and closes the gaps */
        var inner = i % 3 === 0;
        outline(way, high, inner ? 0.68 : 0.8 + r2 * 0.24, at);
        facing(way, high);
        right.set(-Math.sin(way), (r1 - 0.5) * 0.9, Math.cos(way)).addScaledVector(out, (r3 - 0.5) * 1.1).normalize();
        up.crossVectors(right, out).normalize();
        if (up.y < 0) up.negate();
        up.addScaledVector(out, 0.2 + r2 * 0.5).normalize();
        /* darker low down and in the hollows, where little light comes */
        tint.copy(dark).lerp(light, 0.12 + high * 0.38 + r2 * 0.22 + (r3 - 0.5) * 0.35)
          .multiplyScalar((inner ? 0.6 : 1) * (0.62 + 0.38 * Math.min(1, high * 1.8)));
        out.y += 0.35;
        out.normalize();
        card(half * (0.65 + r3 * 0.35), half * (0.85 + r1 * 0.4), out, tint);
      }

      /* Young shoots break the outline; few are long. */
      var shoots = Math.round(s[4] * [3, 3, 2][band]);
      for (i = 0; i < shoots; i++) {
        var q1 = hash01(i * 2.7, number + variant * 3.3), q2 = hash01(number * 4.1 + i, variant + 0.7);
        var turn = i * 2.39996 + q1, lift = 0.28 + 0.52 * hash01(i, number * 1.7 + variant);
        var long = (0.12 + q2 * q2 * 0.3) * (0.6 + height * 0.35);
        var root = outline(turn, lift, 0.92, new THREE.Vector3());
        facing(turn, lift);
        var grow = new THREE.Vector3(out.x * 0.75 + (q1 - 0.5) * 0.5, 0.75, out.z * 0.75 + (q2 - 0.5) * 0.5).normalize();
        tint.copy(dark).lerp(light, 0.5 + q1 * 0.4);
        /* two crossed sprays, so it is never seen as a flat slab */
        for (var k = 0; k < (band === 2 ? 1 : 2); k++) {
          right.set(-Math.sin(turn + k * 1.57), 0, Math.cos(turn + k * 1.57)).cross(grow).normalize();
          up.copy(grow);
          at.copy(root).addScaledVector(grow, long * 0.4);
          card(0.055 + long * 0.22, long * 0.7, out, tint);
        }
      }

      /* Low sprays lie on the grass around the foot, some further out. */
      var low = Math.round(radius * [22, 11, 6][band]);
      for (i = 0; i < low; i++) {
        var f1 = hash01(i * 1.3 + number * 2.2, variant + 4.4), f2 = hash01(variant * 2.6 + i, number + 8.1);
        var round2 = (i + f1 * 0.9) / low * Math.PI * 2, size = [0.13, 0.19, 0.26][band] * (0.6 + f2 * 0.8);
        outline(round2, 0.03, 0.92 + f1 * 0.2, at);
        at.y = size * 0.45;
        facing(round2, 0.35);
        right.set(-Math.sin(round2 + f2 - 0.5), 0, Math.cos(round2 + f2 - 0.5));
        up.set(out.x * 0.8, 0.75, out.z * 0.8).normalize();
        tint.copy(dark).lerp(light, f2 * 0.45).multiplyScalar(0.8);
        out.y += 0.5;
        out.normalize();
        card(size, size, out, tint);
      }
    });

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(index);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }

  function geometries(variant) {
    if (!levels[variant]) {
      var first = build(variant, 0), plain = RC.core && RC.core.weak;
      levels[variant] = [first, plain ? first : build(variant, 1), plain ? first : build(variant, 2)];
    }
    return levels[variant];
  }

  function cluster(value) {
    var geos = geometries(variantOf(value)), skin = skins(), lod = new THREE.LOD();
    lod.name = 'country-bush';
    geos.forEach(function (geo, band) {
      var mesh = new THREE.Mesh(geo, skin[band]);
      mesh.castShadow = band < 2;
      mesh.receiveShadow = true;
      lod.addLevel(mesh, FAR[band]);
    });
    var size = geos[0].boundingBox.getSize(new THREE.Vector3());
    lod.userData.size = { x: size.x, z: size.z, height: geos[0].boundingBox.max.y };
    return lod;
  }

  function batch(spots) {
    var group = new THREE.Group(), skin = skins(), meshes = [], bushes = [], total = [];
    group.name = 'country-bushes';
    spots.forEach(function (s) {
      function pick(value, n) { return value === undefined ? hash01(s.x + n * 3.7, s.z - n) : value; }
      var variant = s.variant === undefined ? Math.floor(pick(undefined, 1) * SHRUBS.length) : variantOf(s.variant);
      var scale = s.scale === undefined ? 0.75 + pick(undefined, 2) * 0.5 : s.scale;
      var turn = s.turn === undefined ? pick(undefined, 3) * Math.PI * 2 : s.turn, tone = pick(s.tone, 4);
      total[variant] = (total[variant] || 0) + 1;
      bushes.push({ x: s.x, z: s.z, variant: variant,
        color: new THREE.Color(0.82 + tone * 0.38, 0.92 + tone * 0.12, 0.95 - tone * 0.2),
        matrix: new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y || 0, s.z),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn),
          new THREE.Vector3(scale, scale, scale)) });
    });
    for (var v = 0; v < SHRUBS.length; v++) {
      for (var band = 0; band < 3 && total[v]; band++) {
        var mesh = new THREE.InstancedMesh(geometries(v)[band], skin[band], total[v]);
        mesh.name = 'country-bush-' + v + '-' + band;
        mesh.setColorAt(0, bushes[0].color);          /* makes the attribute */
        mesh.castShadow = band < 2;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;                   /* stands all over the map */
        mesh.count = 0;
        mesh.visible = false;
        meshes[v * 3 + band] = mesh;
        group.add(mesh);
      }
    }
    var lastX = Infinity, lastZ = Infinity;
    var weak = !!(RC.core && RC.core.weak);
    function update(camera) {
      var cx = camera.position.x, cz = camera.position.z;
      if (Math.abs(cx - lastX) < STEP && Math.abs(cz - lastZ) < STEP) return;
      lastX = cx;
      lastZ = cz;
      meshes.forEach(function (m) { m.count = 0; });
      bushes.forEach(function (b) {
        var d = Math.hypot(b.x - cx, b.z - cz);
        if (weak && d > WEAK_FAR) return;
        var m = meshes[b.variant * 3 + (d < FAR[1] ? 0 : d < FAR[2] ? 1 : 2)];
        m.setMatrixAt(m.count, b.matrix);
        m.setColorAt(m.count, b.color);
        m.count += 1;
      });
      meshes.forEach(function (m) {
        m.visible = m.count > 0;
        m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true;
      });
    }
    return { group: group, update: update };
  }

  return { REACH: REACH, cluster: cluster, batch: batch };
})();
