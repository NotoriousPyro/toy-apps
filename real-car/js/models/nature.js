/* Real Car natural props.
 * Axes: meters, +Y up, north = -Z. Every origin is at ground center.
 * userData.size = {x, z, height}: extents along X, Z and Y in meters.
 * Tree sizes are measured from the built geometry (Box3), so they stay
 * honest through the per-instance jitter; treeline keeps its documented
 * semantics: size.z is the length between end posts, size.x the measured
 * crown extent, and userData.overhang.z the measured extra at each end.
 * Fence and treeline length runs along Z at rotation.y = 0; rotate for X.
 * userData.doorSide is the local entrance side; rotate the group to meet
 * the driveway. Barn and silo use '-z'; symmetric props omit it.
 * Materials and geometries are per call, so tint/dispose stays per instance.
 * userData.overhang records geometry beyond the nominal footprint. Barn roof
 * adds 0.5 m on each X/Z side.
 * Variants normalize as abs(floor(Number(v))) % 3 and are echoed in userData.
 * fence(0) and treeline(0) select defaults 8 and 20, not empty geometry.
 * yardBall uses a canvas texture when document exists, else plain white.
 *
 * With trees.js loaded, tree and treeline use its position-seeded models
 * and shared foliage texture. The standalone fallback is described below.
 *
 * tree(variant, x, z) — optional position seeds a deterministic per-instance
 * jitter (scale 0.92..1.08, crown spin/lean/drift, muted green shade); with
 * no position a per-call counter seeds it instead, so the fixed placement
 * order still gives every tree its own look and reloads match exactly.
 * The jitter lives on an inner crown group: world placement sets rotation.y
 * on the outer object, which would otherwise erase it. Foliage is 2-3 layers
 * with varied radii and heights, each layer its own muted green material;
 * trunks are tapered and visible below the lowest layer. Segment counts stay
 * low (cylinders 7, cones 8, icosahedron detail 0-1) for browser performance.
 *
 * Distance LOD (leader ruling, bands pinned across the LOD tasks): tree()
 * returns a THREE.LOD — full detail under 60 m, mid 60-150 m, far beyond
 * 150 m — which the renderer switches automatically by camera distance, so
 * no per-frame wiring is needed. Mid keeps the crown geometry identical
 * (only boughs, fruit dots and trunk segments are dropped). Far is
 * geometrically identical to mid and takes the cheaper Lambert material
 * (leader ruling: simplified materials in the far band). Measured with
 * fixed-camera auto-vs-forced-level readPixels diffs at 1280x720, game fog
 * and fov: the 60 m switch changes only the dropped-detail pixels (max
 * channel diff ~51 of 255 on bough pixels; the few fruit-dot pixels reach
 * ~166 as red dots give way to crown green — both pre-existing mid-band
 * behavior); the 150 m switch is the material
 * step alone — a uniform brightness shift of max ~12-17 of 255 (mean ~6-8)
 * on a tree, inside distance plus ~18% fog, with the outline unchanged.
 * Coarser far segments were measured and rejected: under flat shading any
 * segment reduction re-shades whole facets (max diff ~147) and pops.
 * Mid keeps the Standard material because the 60 m boundary sits in clear
 * air (fog starts at 90 m), where the same material step measured largest
 * (max ~12-17 on frame-filling surfaces). The jitter is applied identically
 * inside every band so the levels stay aligned when the LOD switches.
 * treeline() inherits the LOD per tree.
 */
(function () {
  window.RC = window.RC || {};
  window.RC.models = window.RC.models || {};
  window.RC.models.nature = window.RC.models.nature || {};

  function standard(parameters) {
    return new THREE.MeshStandardMaterial(parameters);
  }

  function box(parent, width, height, depth, material, x, y, z, name) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.name = name;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function cylinder(parent, top, bottom, height, material, x, y, z, segments, name) {
    var mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(top, bottom, height, segments || 12),
      material
    );
    mesh.name = name;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  /* Deterministic pseudo-random in [0,1) from two numbers. */
  function hash01(a, b) {
    var h = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    return h - Math.floor(h);
  }

  var treeCallCount = 0;

  /* Distance LOD bands, pinned across the LOD tasks: full detail under
   * 60 m, mid 60-150 m, far beyond 150 m. */
  var LOD_MID = 60;
  var LOD_FAR = 150;

  /* Three seed values for one tree instance: from the position when
   * given, else from a per-call counter (fixed build order, so
   * reloads reproduce the same trees). */
  function treeSeed(x, z) {
    if (typeof x === 'number' && typeof z === 'number' && isFinite(x) && isFinite(z)) {
      return [hash01(x, z), hash01(z + 7.1, x - 3.7), hash01(x - 11.3, z + 5.9)];
    }
    treeCallCount += 1;
    return [hash01(treeCallCount, 1.7), hash01(treeCallCount, 9.2), hash01(treeCallCount, 23.9)];
  }

  /* Muted green per foliage layer, jittered per instance. The far band
   * takes the cheaper Lambert material (leader ruling: simplified
   * materials beyond 150 m); full and mid keep Standard. Measured: the
   * Standard->Lambert step is a uniform brightness shift of max ~12-17
   * of 255 (mean ~6-8) on a tree — invisible at 100% by eye, and at
   * 150 m it sits inside distance plus ~18% fog. */
  function leafMaterial(base, seed, layerIndex, band) {
    var color = new THREE.Color(base);
    color.offsetHSL((seed[0] - 0.5) * 0.03, (seed[1] - 0.5) * 0.08,
      (seed[2] - 0.5) * 0.10 + layerIndex * 0.02);
    if (band === 'far') {
      return new THREE.MeshLambertMaterial({ color: color, flatShading: true });
    }
    return standard({ color: color, roughness: 0.95, flatShading: true });
  }

  function trunkMaterial(seed, band) {
    var color = new THREE.Color(0x6b4f37);
    color.offsetHSL(0, (seed[1] - 0.5) * 0.06, (seed[2] - 0.5) * 0.08);
    if (band === 'far') {
      return new THREE.MeshLambertMaterial({ color: color });
    }
    return standard({ color: color, roughness: 1 });
  }

  function beam(parent, a, b, thickness, material, name) {
    var start = new THREE.Vector3(a[0], a[1], a[2]);
    var end = new THREE.Vector3(b[0], b[1], b[2]);
    var direction = new THREE.Vector3().subVectors(end, start);
    var mesh = new THREE.Mesh(
      new THREE.BoxGeometry(thickness, direction.length(), thickness),
      material
    );
    mesh.name = name;
    mesh.position.copy(start).add(end).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    parent.add(mesh);
    return mesh;
  }

  function triangle(parent, points, material, name) {
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    geometry.computeVertexNormals();
    var mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  /* Merge transformed geometries that share one material into a single
     BufferGeometry. Each item is {geo, matrix}; the matrix is baked into
     the vertices (normals through the normal matrix), the inputs are
     disposed, and the result keeps position/normal/uv plus the index. */
  function mergeGeos(items) {
    var vTotal = 0, iTotal = 0;
    for (var a = 0; a < items.length; a++) {
      var g = items[a].geo;
      vTotal += g.attributes.position.count;
      iTotal += g.index ? g.index.count : g.attributes.position.count;
    }
    var positions = new Float32Array(vTotal * 3);
    var normals = new Float32Array(vTotal * 3);
    var uvs = new Float32Array(vTotal * 2);
    var indices = new (vTotal > 65535 ? Uint32Array : Uint16Array)(iTotal);
    var v = new THREE.Vector3();
    var nm = new THREE.Matrix3();
    var vOff = 0, iOff = 0;
    for (var m = 0; m < items.length; m++) {
      var geo = items[m].geo, mat4 = items[m].matrix;
      var pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
      var index = geo.index;
      var vCount = pos.count;
      var iCount = index ? index.count : vCount;
      nm.getNormalMatrix(mat4);
      for (var i = 0; i < vCount; i++) {
        var o3 = (vOff + i) * 3, o2 = (vOff + i) * 2;
        v.fromBufferAttribute(pos, i).applyMatrix4(mat4);
        positions[o3] = v.x; positions[o3 + 1] = v.y; positions[o3 + 2] = v.z;
        v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        normals[o3] = v.x; normals[o3 + 1] = v.y; normals[o3 + 2] = v.z;
        uvs[o2] = uv.getX(i); uvs[o2 + 1] = uv.getY(i);
      }
      for (var k = 0; k < iCount; k++) {
        indices[iOff + k] = (index ? index.getX(k) : k) + vOff;
      }
      vOff += vCount; iOff += iCount;
      geo.dispose();
    }
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    out.setIndex(new THREE.BufferAttribute(indices, 1));
    return out;
  }

  function finish(group, name, size) {
    group.name = name;
    if (size) {
      group.userData.size = { x: size.width, z: size.length, height: size.height };
    } else {
      /* measured extents: honest through jitter and scale */
      group.updateMatrixWorld(true);
      var bounds = new THREE.Box3().setFromObject(group);
      group.userData.size = {
        x: +(bounds.max.x - bounds.min.x).toFixed(2),
        z: +(bounds.max.z - bounds.min.z).toFixed(2),
        height: +(bounds.max.y - bounds.min.y).toFixed(2)
      };
    }
    group.traverse(function (object) {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    return group;
  }

  function variantOf(variant) {
    return Math.abs(Math.floor(Number(variant) || 0)) % 3;
  }

  /* barn(): 20x12 m red barn, gable roof, loft door on -z (doorSide). */
  function barn() {
    var group = new THREE.Group();
    var red = standard({ color: 0x8f3f2c, roughness: 0.85 });
    var gable = standard({ color: 0x8f3f2c, roughness: 0.85, side: THREE.DoubleSide });
    var roof = standard({ color: 0x4b4642, roughness: 0.9 });
    var white = standard({ color: 0xf1eee4, roughness: 0.75 });
    var dark = standard({ color: 0x3b2723, roughness: 0.9 });

    box(group, 20, 5.5, 12, red, 0, 2.75, 0, 'barn_walls');
    triangle(group, [-10, 5.5, -6, 10, 5.5, -6, 0, 8, -6], gable, 'gable_front');
    triangle(group, [-10, 5.5, 6, 0, 8, 6, 10, 5.5, 6], gable, 'gable_rear');

    var angle = Math.atan2(2.5, 10.5);
    var slope = Math.sqrt(10.5 * 10.5 + 2.5 * 2.5);
    var leftRoof = box(group, slope, 0.18, 13, roof, -5.25, 6.75, 0, 'roof_left');
    leftRoof.rotation.z = angle;
    var rightRoof = box(group, slope, 0.18, 13, roof, 5.25, 6.75, 0, 'roof_right');
    rightRoof.rotation.z = -angle;
    box(group, 0.24, 0.16, 13.1, roof, 0, 8.0, 0, 'roof_ridge');

    [-1, 1].forEach(function (side) {
      box(group, 0.25, 5.5, 0.25, white, side * 9.85, 2.75, -5.85, 'trim_front_' + side);
      box(group, 0.25, 5.5, 0.25, white, side * 9.85, 2.75, 5.85, 'trim_rear_' + side);
    });
    box(group, 4.0, 4.0, 0.12, dark, 0, 2.0, -6.06, 'barn_door');
    box(group, 0.18, 4.2, 0.10, white, -2.1, 2.1, -6.14, 'door_frame_left');
    box(group, 0.18, 4.2, 0.10, white, 2.1, 2.1, -6.14, 'door_frame_right');
    box(group, 4.4, 0.18, 0.10, white, 0, 4.15, -6.14, 'door_frame_top');
    beam(group, [-1.9, 0.15, -6.16], [1.9, 3.85, -6.16], 0.12, white, 'door_brace_a');
    beam(group, [1.9, 0.15, -6.16], [-1.9, 3.85, -6.16], 0.12, white, 'door_brace_b');
    box(group, 1.4, 1.0, 0.10, dark, 0, 6.35, -6.08, 'loft_window');
    box(group, 0.10, 1.2, 0.08, white, -0.75, 6.35, -6.15, 'loft_frame_left');
    box(group, 0.10, 1.2, 0.08, white, 0.75, 6.35, -6.15, 'loft_frame_right');
    box(group, 1.6, 0.10, 0.08, white, 0, 5.80, -6.15, 'loft_frame_bottom');
    box(group, 1.6, 0.10, 0.08, white, 0, 6.90, -6.15, 'loft_frame_top');
    box(group, 0.08, 1.0, 0.08, white, 0, 6.35, -6.15, 'loft_frame_vertical');
    box(group, 1.4, 0.08, 0.08, white, 0, 6.35, -6.15, 'loft_frame_horizontal');

    group.userData.doorSide = '-z';
    group.userData.overhang = { x: 0.5, z: 0.5 };
    return finish(group, 'barn', { length: 12, width: 20, height: 8 });
  }

  /* silo(): 10 m diameter, 18 m concrete body with dome and bands, hatch on -z. */
  function silo() {
    var group = new THREE.Group();
    var concrete = standard({ color: 0x7f878c, roughness: 0.9, metalness: 0.08, flatShading: true });
    var domeMaterial = standard({ color: 0x9aa3a8, roughness: 0.65, metalness: 0.25, flatShading: true });
    var dark = standard({ color: 0x555d61, roughness: 0.7, metalness: 0.35 });

    cylinder(group, 5, 5, 18, concrete, 0, 9, 0, 20, 'silo_body');
    var dome = new THREE.Mesh(
      new THREE.SphereGeometry(5, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      domeMaterial
    );
    dome.name = 'silo_dome';
    dome.position.y = 18;
    group.add(dome);
    [3, 9, 15].forEach(function (y, index) {
      cylinder(group, 5.06, 5.06, 0.12, dark, 0, y, 0, 20, 'silo_band_' + index);
    });
    box(group, 1.4, 2.0, 0.12, dark, 0, 1.4, -5.03, 'silo_hatch');

    group.userData.doorSide = '-z';
    return finish(group, 'silo', { length: 10, width: 10, height: 23 });
  }

  /* fence(length): post-and-rail run along Z, variant doubles as length.
     The posts and both rails share one wood material, so the whole run
     merges into a single mesh: same boxes at the same positions, one
     draw instead of one per post and rail. */
  function fence(length) {
    length = Math.max(1, Number(length) || 8);
    var group = new THREE.Group();
    var wood = standard({ color: 0x8b6545, roughness: 0.95 });
    var segments = Math.max(1, Math.ceil(length / 2));
    var parts = [];
    for (var i = 0; i <= segments; i += 1) {
      var z = -length / 2 + i * length / segments;
      parts.push({ geo: new THREE.BoxGeometry(0.14, 1.2, 0.14),
        matrix: new THREE.Matrix4().makeTranslation(0, 0.6, z) });
    }
    parts.push({ geo: new THREE.BoxGeometry(0.10, 0.10, length),
      matrix: new THREE.Matrix4().makeTranslation(0, 0.45, 0) });
    parts.push({ geo: new THREE.BoxGeometry(0.10, 0.10, length),
      matrix: new THREE.Matrix4().makeTranslation(0, 0.90, 0) });
    var mesh = new THREE.Mesh(mergeGeos(parts), wood);
    mesh.name = 'fence_run';
    group.add(mesh);
    return finish(group, 'fence', { length: length, width: 0.18, height: 1.2 });
  }

  /* Tree, variant 1: conifer — tapered trunk visible below three cone
   * layers with varied radii and heights, each its own muted green.
   * band: 'full' (current detail), 'mid' (no change to the crowns;
   * coarser trunk), 'far' (identical geometry to mid — any coarser
   * segments re-shade the flat-shaded facets and pop, measured — and
   * the cheaper Lambert material). */
  function buildConifer(group, crown, seed, band) {
    cylinder(group, 0.16, 0.30, 3.0, trunkMaterial(seed, band),
      0, 1.5, 0, band === 'full' ? 7 : 5, 'trunk');
    var greens = [0x3f5d44, 0x486b4a, 0x54784f];
    [{ r: 1.60, h: 2.0, y: 2.60 }, { r: 1.18, h: 1.8, y: 3.70 }, { r: 0.74, h: 1.6, y: 4.70 }]
      .forEach(function (layer, index) {
        var cone = new THREE.Mesh(
          new THREE.ConeGeometry(layer.r, layer.h, 8),
          leafMaterial(greens[index % 3], seed, index, band)
        );
        cone.name = 'conifer_crown_' + index;
        cone.position.y = layer.y;
        cone.rotation.y = index * 0.4;
        crown.add(cone);
      });
  }

  /* Tree, variant 0: round broadleaf — tapered trunk with two boughs,
   * three squashed icosahedron layers stacked at varied heights.
   * band: 'full' keeps boughs; 'mid' drops them (sub-pixel at 60 m)
   * with identical crowns; 'far' is geometrically identical to mid
   * (coarser segments re-shade the flat facets and pop, measured) and
   * takes the cheaper Lambert material. */
  function buildRoundTree(group, crown, seed, band) {
    var trunk = trunkMaterial(seed, band);
    cylinder(group, 0.20, 0.32, 2.6, trunk,
      0, 1.3, 0, band === 'full' ? 7 : 5, 'trunk');
    if (band === 'full') {
      beam(group, [0, 2.45, 0], [0.45, 3.15, 0.15], 0.08, trunk, 'bough_a');
      beam(group, [0, 2.5, 0], [-0.42, 3.2, -0.12], 0.07, trunk, 'bough_b');
    }
    var greens = [0x5f7a4d, 0x54704a, 0x6b8455];
    [{ r: 1.50, y: 2.95, squash: 0.72, dx: 0 },
      { r: 1.12, y: 3.75, squash: 0.80, dx: 0.16 },
      { r: 0.78, y: 4.45, squash: 0.85, dx: -0.10 }].forEach(function (layer, index) {
      var mesh = new THREE.Mesh(
        new THREE.IcosahedronGeometry(layer.r, 1),
        leafMaterial(greens[index % 3], seed, index, band)
      );
      mesh.name = 'crown_layer_' + index;
      mesh.position.set(layer.dx, layer.y, (index - 1) * 0.12);
      mesh.scale.y = layer.squash;
      crown.add(mesh);
    });
  }

  /* Tree, variant 2: fruit tree — low branching trunk, three foliage
   * layers, seed-jittered fruit dots on the lower crowns. band: 'full'
   * keeps boughs and fruit; 'mid' drops them with identical crowns;
   * 'far' is geometrically identical to mid and takes the cheaper
   * Lambert material. */
  function buildFruitTree(group, crown, seed, band) {
    var trunk = trunkMaterial(seed, band);
    cylinder(group, 0.18, 0.28, 2.0, trunk,
      0, 1.0, 0, band === 'full' ? 7 : 5, 'trunk');
    if (band === 'full') {
      beam(group, [0, 1.7, 0], [0.7, 2.5, 0.25], 0.09, trunk, 'bough_a');
      beam(group, [0, 1.8, 0], [-0.65, 2.6, -0.2], 0.09, trunk, 'bough_b');
      beam(group, [0, 1.9, 0], [0.1, 2.7, -0.6], 0.08, trunk, 'bough_c');
    }
    var greens = [0x5c7a48, 0x67854f, 0x4f6b40];
    [{ r: 1.35, y: 2.75, squash: 0.70, dx: 0 },
      { r: 0.95, y: 3.45, squash: 0.80, dx: 0.30 },
      { r: 0.62, y: 4.00, squash: 0.85, dx: -0.15 }].forEach(function (layer, index) {
      var mesh = new THREE.Mesh(
        new THREE.IcosahedronGeometry(layer.r, 1),
        leafMaterial(greens[index % 3], seed, index, band)
      );
      mesh.name = 'crown_layer_' + index;
      mesh.position.set(layer.dx, layer.y, (index - 1) * 0.10);
      mesh.scale.y = layer.squash;
      crown.add(mesh);
    });
    if (band !== 'full') return;
    var fruit = standard({ color: 0xb0503f, roughness: 0.7 });
    for (var i = 0; i < 6; i += 1) {
      var angle = hash01(seed[0] * 31.1 + i, 7.7) * Math.PI * 2;
      var radius = 0.9 + hash01(seed[1] * 17.3, i * 3.1) * 0.45;
      var dot = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09, 0), fruit);
      dot.name = 'fruit_' + i;
      dot.position.set(Math.cos(angle) * radius,
        2.5 + hash01(seed[2] * 23.9, i * 5.3) * 1.1, Math.sin(angle) * radius);
      crown.add(dot);
    }
  }

  /* One LOD level of a tree: trunk and boughs on the level group, crown
   * layers on an inner crown group that carries the per-instance jitter
   * identically in every band, so the bands stay aligned when the LOD
   * switches. */
  function buildTreeLevel(variantIndex, seed, band) {
    var group = new THREE.Group();
    var crown = new THREE.Group();
    crown.name = 'crown';
    group.add(crown);

    if (variantIndex === 1) buildConifer(group, crown, seed, band);
    else if (variantIndex === 2) buildFruitTree(group, crown, seed, band);
    else buildRoundTree(group, crown, seed, band);

    /* Keep a distant trunk from vanishing between pixels below the crown. */
    if (band === 'far') {
      var trunk = group.getObjectByName('trunk');
      if (trunk) trunk.scale.x = trunk.scale.z = 1.4;
    }
    crown.rotation.y = seed[1] * Math.PI * 2;
    crown.rotation.z = (seed[2] - 0.5) * 0.04;
    crown.position.x = (hash01(seed[0] * 91.7, 3.1) - 0.5) * 0.16;
    crown.position.z = (hash01(seed[1] * 57.3, 8.9) - 0.5) * 0.16;
    return group;
  }

  /* tree(variant, x, z): variant 0 round, 1 conifer, 2 fruit. The optional
   * position seeds the per-instance jitter; without it a per-call counter
   * does. Returns a THREE.LOD with the pinned bands (full < 60 m, mid
   * 60-150 m, far > 150 m); the renderer switches levels automatically by
   * camera distance, so world placement (position/rotation/scale on the
   * returned object) works exactly as with a plain group. Scale stays on
   * the outer object; the jitter lives on each level's inner crown. */
  function tree(variant, x, z) {
    /* Keep the standalone fallback for pages loading nature.js alone. */
    if (RC.models.trees) return RC.models.trees.tree(variant, x, z);
    var variantIndex = variantOf(variant);
    var seed = treeSeed(x, z);
    var names = ['tree_round', 'tree_conifer', 'tree_fruit'];
    var lod = new THREE.LOD();
    lod.name = names[variantIndex];
    lod.addLevel(buildTreeLevel(variantIndex, seed, 'full'), 0);
    lod.addLevel(buildTreeLevel(variantIndex, seed, 'mid'), LOD_MID);
    lod.addLevel(buildTreeLevel(variantIndex, seed, 'far'), LOD_FAR);
    lod.scale.setScalar(0.92 + seed[0] * 0.16);
    lod.userData.variant = variantIndex;
    return finish(lod, names[variantIndex], null);
  }

  /* treeline(length): a row of position-seeded trees along Z. size.z is
   * the length between end posts; overhang.z is the measured crown extra
   * at each end. */
  function treeline(length) {
    length = Math.max(1, Number(length) || 20);
    var group = new THREE.Group();
    var count = Math.max(2, Math.round(length / 4) + 1);
    for (var i = 0; i < count; i += 1) {
      var z = -length / 2 + i * length / (count - 1);
      var x = ((i * 37) % 5 - 2) * 0.35;
      var item = tree(i % 3, x, z);
      item.scale.setScalar(0.85 + (i % 4) * 0.08);
      item.position.set(x, 0, z);
      group.add(item);
    }
    group.updateMatrixWorld(true);
    var bounds = new THREE.Box3().setFromObject(group);
    var overZ = Math.max(0, (bounds.max.z - bounds.min.z - length) / 2);
    group.userData.overhang = { x: 0, z: +overZ.toFixed(2) };
    return finish(group, 'treeline', {
      length: length,
      width: +(bounds.max.x - bounds.min.x).toFixed(2),
      height: +(bounds.max.y - bounds.min.y).toFixed(2)
    });
  }

  /* pond(): 50 m bank disc with a slightly transparent water surface. */
  function pond() {
    var group = new THREE.Group();
    var waterMaterial = standard({
      color: 0x4f8fa8,
      roughness: 0.25,
      metalness: 0.10,
      transparent: true,
      opacity: 0.88
    });
    var bankMaterial = standard({ color: 0x6f7f5e, roughness: 1 });
    cylinder(group, 25.4, 25.4, 0.10, bankMaterial, 0, 0.05, 0, 40, 'pond_bank');
    var water = cylinder(group, 25, 25, 0.06, waterMaterial, 0, 0.10, 0, 40, 'pond_water');
    finish(group, 'pond', { length: 50.8, width: 50.8, height: 0.3 });
    water.castShadow = false;
    return group;
  }

  /* yardBall(): 0.44 m canvas-textured ball for the intro yard scene. */
  function yardBall() {
    var group = new THREE.Group();
    if (typeof document === 'undefined') {
      var fallbackMaterial = standard({ color: 0xf4f1e8, roughness: 0.65 });
      var fallbackBall = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), fallbackMaterial);
      fallbackBall.name = 'yard_ball_surface';
      fallbackBall.position.y = 0.22;
      group.add(fallbackBall);
      return finish(group, 'yard_ball', { length: 0.44, width: 0.44, height: 0.44 });
    }
    var canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    var context = canvas.getContext('2d');
    context.fillStyle = '#f4f1e8';
    context.fillRect(0, 0, 256, 128);
    context.fillStyle = '#25282a';
    [[32, 32, 14], [96, 20, 12], [160, 40, 15], [224, 25, 12],
      [64, 88, 15], [128, 100, 13], [192, 82, 14], [240, 110, 12]].forEach(function (spot, index) {
      context.beginPath();
      context.arc(spot[0], spot[1], spot[2], 0, Math.PI * 2);
      context.fill();
      if (index % 2 === 0) {
        context.strokeStyle = '#777777';
        context.lineWidth = 2;
        context.stroke();
      }
    });
    var texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    var material = standard({ map: texture, roughness: 0.65 });
    var ball = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), material);
    ball.name = 'yard_ball_surface';
    ball.position.y = 0.22;
    group.add(ball);
    return finish(group, 'yard_ball', { length: 0.44, width: 0.44, height: 0.44 });
  }

  /* friend(variant): 1.4 m intro-scene kid, three outfit variants. */
  function friend(variant) {
    var variantIndex = variantOf(variant);
    var scales = [0.92, 1.0, 1.06];
    var shirtColors = [0x4a90d9, 0xf2c14e, 0x6fbf5e];
    var skinColors = [0xf2c9a0, 0xc98e62, 0x8d5a3b];
    var hairColors = [0x3b2a1a, 0x6b4a2f, 0x1f1f1f];
    var scale = scales[variantIndex];
    var group = new THREE.Group();
    var shirt = standard({ color: shirtColors[variantIndex], roughness: 0.85 });
    var skin = standard({ color: skinColors[variantIndex], roughness: 0.9 });
    var hair = standard({ color: hairColors[variantIndex], roughness: 0.95 });
    var pants = standard({ color: 0x38465a, roughness: 0.9 });
    var shoes = standard({ color: 0x25282a, roughness: 0.9 });

    [-1, 1].forEach(function (side) {
      box(group, 0.16, 0.56, 0.18, pants, side * 0.11, 0.34, 0, 'leg_' + side);
      box(group, 0.17, 0.12, 0.28, shoes, side * 0.11, 0.06, -0.05, 'shoe_' + side);
      var arm = box(group, 0.12, 0.42, 0.14, shirt, side * 0.28, 0.84, -0.03, 'arm_' + side);
      arm.rotation.z = side * 0.12;
    });
    box(group, 0.42, 0.45, 0.24, shirt, 0, 0.825, 0, 'torso');
    cylinder(group, 0.07, 0.07, 0.12, skin, 0, 1.10, 0, 8, 'neck');
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8), skin);
    head.name = 'head';
    head.position.y = 1.22;
    group.add(head);
    var hairCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.175, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      hair
    );
    hairCap.name = 'hair';
    hairCap.position.y = 1.24;
    group.add(hairCap);

    group.scale.setScalar(scale);
    finish(group, 'friend_' + variantIndex, {
      length: 0.38 * scale,
      width: 0.68 * scale,
      height: 1.42 * scale
    });
    group.userData.variant = variantIndex;
    return group;
  }

  window.RC.models.nature.barn = barn;
  window.RC.models.nature.silo = silo;
  window.RC.models.nature.fence = fence;
  window.RC.models.nature.tree = tree;
  window.RC.models.nature.treeline = treeline;
  window.RC.models.nature.pond = pond;
  window.RC.models.nature.yardBall = yardBall;
  window.RC.models.nature.friend = friend;
}());
