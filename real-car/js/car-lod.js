/* Real Car — js/car-lod.js: cheaper drawing of packed cars: a far LOD in
 * weak mode, shared draws of what a street of cars repeats on every machine.
 *
 * RC.carLod = { attach(group, twinFactory), update() }. The vehicles.js
 * builders register every packed car together with a lazy factory for
 * its primitive twin. On software renderers (weak mode, RC.core.weak) a
 * car beyond FAR metres from the rendering camera shows the twin — one
 * merged vertex-colored mesh, a fraction of the packed triangles and a
 * single draw call — and shows the packed model again inside NEAR
 * metres. Near cars stay pixel-identical. On hardware GPUs only a parked
 * car swaps, from PARKED_FAR metres and never on Ultra, as does the player's
 * own car left standing (attachOwn). The car the player currently drives is
 * never swapped.
 *
 * The distance check runs inside a wrapper around renderer.render, so
 * the swap always follows the camera that actually draws the frame —
 * every camera mode and every game state, including paused stills.
 * Twins are built lazily, a few per frame, so world.js has already
 * merged the parked cars by the time a twin is built. Each twin wears
 * the packed body's own sampled color, so the swap does not recolor
 * the car. Siren lamps stay separate meshes on the twin's roof and wear
 * the packed lamps' own materials, so they flash with them.
 *
 * Near cars inside NEAR metres draw their packed models, but the
 * packed parts are identical across the fleet, so they batch across
 * roots, on every renderer, with the same render-proxy pattern as the far
 * twins: instances
 * are written at render time inside the wrapper and each part hides
 * only inside the draw — between frames every car keeps its own
 * meshes, so shots and scene walks are unchanged. Only moving traffic
 * sedans and vans enrol (traffic-list membership plus the packed part
 * layout), and their crew as they take their seats. Body-paint and
 * taillight batches are keyed by paint and current lamp intensity
 * because those are written per car. Off software renderers, see-through
 * parts that write depth (the glazed body) stay per car, sorted by the
 * renderer as before. Batches warm up with a zero-size instance on their first
 * render, so the instanced shader programs compile behind the menu,
 * not on the first near car in view.
 */
RC.carLod = (function () {
  'use strict';

  var FAR = 40, NEAR = 36;        /* metres from the camera; hysteresis */
  /* on a graphics card only a parked car swaps, once it is a few pixels tall */
  var PARKED_FAR = 120, PARKED_NEAR = 110;
  var BUILD_PER_FRAME = 2, MENU_BUILD_PER_FRAME = 16;
  var entries = [], pending = [];
  var byGroup = new WeakMap();    /* a car's group -> its entry */
  var wrapped = false;
  var tmp = new THREE.Vector3();
  var colorCache = {};             /* colormap uuid -> linear [r, g, b] */
  var batches = {};
  var batchFrustum = new THREE.Frustum();
  var batchProjection = new THREE.Matrix4();
  var batchSphere = new THREE.Sphere();
  /* Near-band batching state (see the block above build). */
  var nearBatches = {};
  var nearZero = new THREE.Matrix4().makeScale(0, 0, 0);
  var NEAR_PART_NAME = /^(body|body-paint|taillight|cabin-crew|contact-shadow|wheel-(front|back)-(left|right)|parked-static-\d)$/;
  var PARKED_PER_FRAME = 4;       /* parked cars looked at for shared parts */
  var PAINTS_PER_BODY = 7;        /* js/traffic.js: colour = body * 7 + paint */
  /* one car's alone are written by braking and the lamps */
  var LIT_PART_NAME = /^(body-paint|taillight)$/;

  var LAMP_HEIGHT = 1.8;          /* the flat lamps vanish far away; make them taller */

  /* The lamps vehicles.js puts on emergency vehicles, packed or primitive. */
  function isSirenLamp(o) {
    return /^lightbar-|^(red|amber)-beacon$/.test(o.name);
  }

  function active() {
    return !!(RC.core && RC.core.weak === true);
  }

  function s2l(c) {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  /* One UV triangle into a TS x TS mask (uv space, v straight down —
   * the packed colormaps are flipY = false). */
  function rasterTri(mask, TS, ax, ay, bx, by, cx, cy) {
    var minX = Math.max(0, Math.floor(Math.min(ax, bx, cx) * TS));
    var maxX = Math.min(TS - 1, Math.ceil(Math.max(ax, bx, cx) * TS));
    var minY = Math.max(0, Math.floor(Math.min(ay, by, cy) * TS));
    var maxY = Math.min(TS - 1, Math.ceil(Math.max(ay, by, cy) * TS));
    var d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (!d) return;
    for (var y = minY; y <= maxY; y++) {
      for (var x = minX; x <= maxX; x++) {
        var px = (x + 0.5) / TS, py = (y + 0.5) / TS;
        var w0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d;
        var w1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d;
        var w2 = 1 - w0 - w1;
        if (w0 >= 0 && w1 >= 0 && w2 >= 0) mask[y * TS + x] = 1;
      }
    }
  }

  /* Largest textured mesh of a car group (the body that carries the
   * livery); null when the group has no textured mesh. */
  function largestTextured(group) {
    var best = null, bestTris = 0;
    group.traverse(function (o) {
      if (!o.isMesh || !o.geometry || !o.material || !o.material.map) return;
      var g = o.geometry;
      if (!g.attributes.uv) return;
      var tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
      if (tris > bestTris) { bestTris = tris; best = o; }
    });
    return best;
  }

  /* True while the body colormap jpeg has not arrived yet — the color
   * sample would fall back to the primitive's default, so the build
   * waits (bounded by the caller's retry count). */
  function colormapPending(group) {
    var best = largestTextured(group);
    if (!best) return false;
    var img = best.material.map.image;
    return !img || !img.width || img.complete === false;
  }

  /* The texel color the packed body actually shows: the sunlit half of
 * the texels under its largest textured mesh's UV footprint (the mean
 * of the brighter half — the global mean drags in baked shadows that
 * no visible face samples). Cached per colormap; the fleet shares the
 * packed textures. Returns linear [r, g, b] or null. */
  function footAverage(mesh) {
    var tex = mesh.material.map, img = tex && tex.image;
    if (!img || !img.width) return null;
    if (colorCache[tex.uuid]) return colorCache[tex.uuid];
    var g = mesh.geometry, uv = g.attributes.uv, idx = g.index;
    if (!uv) return null;
    var TS = 64, mask = new Uint8Array(TS * TS);
    var n = idx ? idx.count / 3 : uv.count / 3;
    for (var t = 0; t < n; t++) {
      var ia = idx ? idx.getX(t * 3) : t * 3;
      var ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      var ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      rasterTri(mask, TS, uv.getX(ia), uv.getY(ia),
        uv.getX(ib), uv.getY(ib), uv.getX(ic), uv.getY(ic));
    }
    var cv = document.createElement('canvas');
    cv.width = img.width; cv.height = img.height;
    var ctx = cv.getContext('2d');
    ctx.drawImage(img, 0, 0);
    var data = ctx.getImageData(0, 0, img.width, img.height).data;
    var W = img.width, H = img.height, flip = !!tex.flipY;
    var lums = [], cols = [];
    for (var my = 0; my < TS; my++) {
      for (var mx = 0; mx < TS; mx++) {
        if (!mask[my * TS + mx]) continue;
        var fx = (mx + 0.5) / TS, fy = (my + 0.5) / TS;
        var tx = Math.min(W - 1, Math.floor(fx * W));
        var ty = Math.min(H - 1, Math.floor((flip ? 1 - fy : fy) * H));
        var i = (ty * W + tx) * 4;
        if (data[i + 3] < 128) continue;
        var r = s2l(data[i]), g = s2l(data[i + 1]), b = s2l(data[i + 2]);
        lums.push(0.299 * r + 0.587 * g + 0.114 * b);
        cols.push([r, g, b]);
      }
    }
    if (!cols.length) return null;
    var order = lums.map(function (l, i) { return i; })
      .sort(function (a, b) { return lums[a] - lums[b]; });
    var half = Math.floor(order.length / 2), r = 0, g = 0, b = 0;
    for (var k = half; k < order.length; k++) {
      r += cols[order[k]][0]; g += cols[order[k]][1]; b += cols[order[k]][2];
    }
    var cnt = order.length - half;
    var out = [r / cnt, g / cnt, b / cnt];
    colorCache[tex.uuid] = out;
    return out;
  }

  /* The color the packed body renders with: its footprint texel
   * average times the material color (the tint, for painted cars). */
  function bodyColor(group) {
    if (group.userData.paint) return group.userData.paint;   /* built in code */
    var best = largestTextured(group);
    if (!best) return null;
    var avg = footAverage(best);
    if (!avg) return null;
    var col = best.material.color || { r: 1, g: 1, b: 1 };
    return [col.r * avg[0], col.g * avg[1], col.b * avg[2]];
  }

  /* Merge a primitive twin into ONE mesh: every box and cylinder baked
   * into a single geometry with the material color (plus emissive) in
   * vertex colors — one draw call instead of the primitive's ~30. Siren
   * lamps are left out, since baked in they could not flash; userData.box
   * still counts them, for the size match. */
  function mergeTwin(root) {
    root.updateMatrixWorld(true);
    var positions = [], normals = [], colors = [], indices = [];
    var vOff = 0, v = new THREE.Vector3(), nm = new THREE.Matrix3();
    var box = new THREE.Box3().setFromObject(root);
    root.traverse(function (o) {
      if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
      if (isSirenLamp(o)) return;
      var geo = o.geometry, pos = geo.attributes.position;
      var nor = geo.attributes.normal, index = geo.index;
      var mat = o.material || {};
      var col = mat.color || { r: 0.5, g: 0.5, b: 0.5 };
      var k = mat.emissiveIntensity === undefined ? 1 : mat.emissiveIntensity;
      var er = mat.emissive ? mat.emissive.r * k : 0;
      var eg = mat.emissive ? mat.emissive.g * k : 0;
      var eb = mat.emissive ? mat.emissive.b * k : 0;
      var r = Math.min(1, col.r + er), g = Math.min(1, col.g + eg),
        b = Math.min(1, col.b + eb);
      nm.getNormalMatrix(o.matrixWorld);
      for (var i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        positions.push(v.x, v.y, v.z);
        v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        normals.push(v.x, v.y, v.z);
        colors.push(r, g, b);
      }
      var count = index ? index.count : pos.count;
      for (var j = 0; j < count; j++) {
        indices.push(vOff + (index ? index.getX(j) : j));
      }
      vOff += pos.count;
    });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    var mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.55, metalness: 0.1
    }));
    mesh.name = 'lod-twin';
    mesh.userData.box = box;
    return mesh;
  }

  /* Copies of the packed car's lamps, standing on the twin's roof. */
  function addSirenLamps(group, full, twin) {
    var lamps = [];
    full.traverse(function (o) {
      if (o.isMesh && /^lightbar-(red|blue)$|-beacon$/.test(o.name)) lamps.push(o);
    });
    if (!lamps.length) return;
    group.updateWorldMatrix(true, true);
    var toGroup = new THREE.Matrix4().copy(group.matrixWorld).invert();
    var down = new THREE.Vector3(0, -1, 0).transformDirection(group.matrixWorld);
    lamps.forEach(function (o) {
      var lamp = new THREE.Mesh(o.geometry, o.material);
      lamp.name = 'lod-' + o.name;
      lamp.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toGroup, o.matrixWorld));
      lamp.scale.y *= LAMP_HEIGHT;
      lamp.position.y = 0;
      group.add(lamp);
      lamp.updateMatrix();
      o.geometry.computeBoundingBox();
      var box = o.geometry.boundingBox.clone().applyMatrix4(lamp.matrix);
      var top = new THREE.Vector3((box.min.x + box.max.x) / 2, 20, (box.min.z + box.max.z) / 2);
      var hit = new THREE.Raycaster(group.localToWorld(top), down).intersectObject(twin, false)[0];
      if (hit) lamp.position.y = group.worldToLocal(hit.point).y - box.min.y;
      lamp.updateMatrixWorld(true);
      twin.attach(lamp);     /* shown and hidden with the twin */
    });
  }

  function hashAttribute(a) {
    var bytes = new Uint8Array(a.array.buffer, a.array.byteOffset, a.array.byteLength);
    var h = 2166136261;
    for (var i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  }

  /* Identical twin geometry and material can share one instanced draw.
   * The color attribute stays in the key, so different paint never merges. */
  function twinBatchKey(mesh) {
    if (mesh.userData.lodBatchKey) return mesh.userData.lodBatchKey;
    var g = mesh.geometry, parts = [g.type];
    Object.keys(g.attributes).sort().forEach(function (name) {
      var a = g.attributes[name];
      parts.push(name, a.itemSize, a.normalized ? 1 : 0,
        a.array.constructor.name, hashAttribute(a));
    });
    if (g.index) parts.push('index', g.index.array.constructor.name, hashAttribute(g.index));
    var m = mesh.material || {};
    parts.push(m.type, m.vertexColors ? 1 : 0, m.roughness, m.metalness,
      m.color ? m.color.getHexString() : '', m.emissive ? m.emissive.getHexString() : '',
      m.emissiveIntensity, m.transparent ? 1 : 0, m.opacity, m.side, m.blending,
      m.depthWrite ? 1 : 0, m.depthTest ? 1 : 0,
      m.map ? m.map.uuid : '', m.alphaMap ? m.alphaMap.uuid : '', m.alphaTest);
    mesh.userData.lodBatchKey = parts.join('|');
    return mesh.userData.lodBatchKey;
  }

  function restoreBatched() {
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i], twin = e.twin;
      if (!twin || !twin.userData.lodBatched) continue;
      twin.visible = e.far;
      twin.userData.lodBatched = false;
    }
  }

  function hierarchyVisible(o, scene) {
    for (var p = o; p; p = p.parent) {
      if (!p.visible) return false;
      if (p === scene) return true;
    }
    return false;
  }

  function makeBatch(key, twin, scene) {
    var capacity = Math.max(16, entries.length);
    var mesh = new THREE.InstancedMesh(
      twin.geometry.clone(), twin.material.clone(), capacity);
    mesh.name = (twin.userData.lodGroupName === 'van' ? 'traffic-van' : 'traffic-sedan') + '-lod-batch';
    /* Render-only proxy: scene rays must use the original car meshes. */
    mesh.raycast = function () {};
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    /* Each instance is frustum-tested below; a sphere for the whole batch
     * would either cull visible cars or draw the whole map. */
    mesh.frustumCulled = false;
    mesh.castShadow = twin.castShadow;
    mesh.receiveShadow = twin.receiveShadow;
    mesh.renderOrder = twin.renderOrder;
    mesh.count = 0;
    mesh.visible = false;
    scene.add(mesh);
    batches[key] = { mesh: mesh, geometry: mesh.geometry,
      material: mesh.material, capacity: capacity };
  }

  function syncBatches(scene, camera, driven) {
    var wanted = {};
    if (scene && camera) {
      camera.updateMatrixWorld();
      batchProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      batchFrustum.setFromProjectionMatrix(batchProjection);
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i], twin = e.twin;
        /* a burnt-out car has another material: it keeps its own draw.
           Sedans and vans share one twin shape across the fleet, so
           their far twins batch across roots; other types keep theirs. */
        if (!twin || twin.material !== twin.userData.lodMaterial ||
            (e.group.name !== 'traffic-sedan' && e.group.name !== 'van') || !e.far ||
            e.group === driven || !twin.visible ||
            !twin.layers.test(camera.layers) || !hierarchyVisible(twin, scene)) continue;
        twin.updateWorldMatrix(true, false);
        var geometry = twin.geometry;
        if (!geometry.boundingSphere) geometry.computeBoundingSphere();
        batchSphere.copy(geometry.boundingSphere).applyMatrix4(twin.matrixWorld);
        if (!batchFrustum.intersectsSphere(batchSphere)) continue;
        var key = twinBatchKey(twin);
        if (!wanted[key]) wanted[key] = [];
        wanted[key].push(twin);
      }
    }
    for (var key in wanted) {
      if (!batches[key]) makeBatch(key, wanted[key][0], scene);
    }
    for (key in batches) {
      var b = batches[key], list = wanted[key] || [];
      if (!scene || !camera || !list.length) {
        b.mesh.count = 0;
        b.mesh.visible = false;
        continue;
      }
      if (b.mesh.parent !== scene) scene.add(b.mesh);
      if (list.length > b.capacity) {
        var old = b.mesh;
        var grown = new THREE.InstancedMesh(b.geometry, b.material, list.length * 2);
        grown.name = old.name;
        grown.raycast = old.raycast;
        grown.castShadow = old.castShadow;
        grown.receiveShadow = old.receiveShadow;
        grown.renderOrder = old.renderOrder;
        grown.layers.mask = old.layers.mask;
        grown.frustumCulled = false;
        grown.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (old.parent) old.parent.remove(old);
        old.dispose();
        b.mesh = grown;
        b.capacity = list.length * 2;
        scene.add(grown);
      }
      /* The scene is at the identity transform, so world matrices are
       * already the instance matrices its direct children need. */
      for (var j = 0; j < list.length; j++) {
        b.mesh.setMatrixAt(j, list[j].matrixWorld);
        list[j].visible = false;
        list[j].userData.lodBatched = true;
      }
      b.mesh.count = list.length;
      b.mesh.instanceMatrix.needsUpdate = true;
      b.mesh.visible = true;
    }
  }

  /* ---- near-band batching (weak mode only) ---- */

  function nearHash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).slice(0, 6);
  }

  /* Batch key for one packed part: part name, material signature and a
   * geometry hash, so only truly identical parts ever share a draw. The
   * emissive intensity is deliberately absent — body-paint routes by its
   * current value separately (below). */
  /* `body` names the model of a parked car: its parts were merged where it
     stands and differ from their like only by rounding */
  function nearPartKey(o, body) {
    var m = o.material || {}, g = o.geometry;
    /* seats are filled from shared shapes: the very same ones */
    if (o.name === 'cabin-crew') return [o.name, g.uuid, m.uuid].join('|');
    var parts = [o.name || '', m.type,
      m.color ? m.color.getHexString() : '', m.emissive ? m.emissive.getHexString() : '',
      m.roughness, m.metalness, m.transparent ? 1 : 0, m.opacity, m.side,
      m.map ? m.map.uuid : '', m.alphaTest, m.vertexColors ? 1 : 0, o.castShadow ? 1 : 0,
      o.receiveShadow ? 1 : 0];
    if (body !== undefined && /^parked-static-/.test(o.name)) {
      parts.push(body, g.attributes.position.count, g.index ? g.index.count : 0);
    } else if (g) {
      parts.push(g.type);
      Object.keys(g.attributes).sort().forEach(function (name) {
        var a = g.attributes[name];
        parts.push(name, a.itemSize, hashAttribute(a));
      });
      if (g.index) parts.push('index', hashAttribute(g.index));
    }
    return parts.join('|');
  }

  /* Day lamps, night lamps and braking all write the shared paint
   * material's intensity per car, and each car captured its own base at
   * its first brake event, so two cars of one paint can sit at different
   * intensities at the same time. Cars only share a batch while their
   * current intensity agrees (two decimals — invisible), and the batch
   * mirrors the value every frame. */
  function intensityKey(mat) {
    var v = mat.emissiveIntensity;
    if (v === undefined) v = 1;
    return String(Math.round(v * 100) / 100);
  }

  function unbatchNearPart(p) {
    if (!p.batched) return;
    p.mesh.visible = p.visible;
    p.batched = false;
  }

  function unbatchNearEntry(e) {
    if (!e.nearParts) return;
    for (var j = 0; j < e.nearParts.length; j++) unbatchNearPart(e.nearParts[j]);
    e.nearParts = null;
  }

  /* Between frames every car shows its own meshes again. */
  function restoreNear() {
    var i, j, key;
    for (i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (!e.nearParts) continue;
      for (j = 0; j < e.nearParts.length; j++) {
        var p = e.nearParts[j];
        if (p.batched) p.mesh.visible = p.visible;
      }
    }
    for (key in nearBatches) nearBatches[key].mesh.visible = false;
  }

  function makeNearBatch(key, part, scene) {
    var src = part.mesh.material;
    var mat = src.clone();
    /* the lamp shader and its cache key must survive the clone */
    if (src.onBeforeCompile) mat.onBeforeCompile = src.onBeforeCompile;
    if (src.customProgramCacheKey) mat.customProgramCacheKey = src.customProgramCacheKey;
    if (!part.geo) part.geo = part.mesh.geometry.clone();
    var mesh = new THREE.InstancedMesh(part.geo, mat, 16);
    mesh.name = 'near-' + (part.mesh.name || 'part') + '-' + nearHash(key) + '-batch';
    /* Render-only proxy: scene rays find each car's own meshes. */
    mesh.raycast = function () {};
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = part.mesh.castShadow;
    mesh.receiveShadow = part.mesh.receiveShadow;
    mesh.renderOrder = part.mesh.renderOrder;
    mesh.count = 0;
    mesh.visible = false;
    scene.add(mesh);
    var b = { mesh: mesh, capacity: 16, warmed: false, shown: false };
    nearBatches[key] = b;
    return b;
  }

  function growNearBatch(b, scene) {
    var old = b.mesh;
    var grown = new THREE.InstancedMesh(old.geometry, old.material, b.capacity * 2);
    grown.name = old.name;
    grown.raycast = old.raycast;
    grown.castShadow = old.castShadow;
    grown.receiveShadow = old.receiveShadow;
    grown.renderOrder = old.renderOrder;
    grown.frustumCulled = false;
    grown.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    grown.count = old.count;
    grown.instanceMatrix.array.set(old.instanceMatrix.array.subarray(0, old.count * 16));
    if (old.parent) old.parent.remove(old);
    old.dispose();
    b.mesh = grown;
    b.capacity *= 2;
    scene.add(grown);
  }

  /* a part's batch of the moment */
  function batchKey(p) {
    return LIT_PART_NAME.test(p.mesh.name) ? p.key + '|' + intensityKey(p.mesh.material) : p.key;
  }

  function seatedCrew(group) {
    var n = 0;
    (group.crew || []).forEach(function (seat) { if (seat.children.length) n++; });
    return n;
  }

  /* A parked car still in its merged parts (world/placement.js); a knock
     takes that away. Its colour number says which model it is. */
  function parked(g) { return !!g.userData.unmerge && g.userData.colour !== undefined; }
  function parkedBody(g) { return parked(g) ? Math.floor(g.userData.colour / PAINTS_PER_BODY) : undefined; }

  /* Enrol the packed parts of a sedan or van, in the traffic (veh) or
   * parked (null): other props keep their own draws, as does a car without
   * the packed part names. */
  function classifyNear(entry, veh) {
    var g = entry.group;
    unbatchNearEntry(entry);
    entry.vehicle = veh;
    entry.seated = seatedCrew(g);
    if (g.name !== 'traffic-sedan' && g.name !== 'van') return;
    // A split skin and its moving doors cannot share the intact body batch.
    if (entry.full.getObjectByName('doorLeft')) return;
    var parts = [];
    entry.full.traverse(function (o) {
      if (!o.isMesh || o.damageBase || !NEAR_PART_NAME.test(o.name || '')) return;
      var m = o.material;
      if (!active() && m.transparent && m.depthWrite) return;
      parts.push({ mesh: o, key: nearPartKey(o, parkedBody(g)), mat: o.material,
        mapAtReg: o.material ? o.material.map : null, geo: o.geometry,
        visible: o.visible, batched: true });
    });
    if (parts.length) entry.nearParts = parts;
  }

  /* A car is built before it joins the traffic, and its crew take their
     seats later: look again when either has happened. */
  function enrolTraffic(vehs) {
    for (var i = 0; i < vehs.length; i++) {
      var veh = vehs[i], e = veh && veh.mesh && byGroup.get(veh.mesh);
      if (!e || (e.vehicle === veh && e.seated === seatedCrew(e.group))) continue;
      if (entries.indexOf(e) < 0) entries.push(e);
      classifyNear(e, veh);
    }
  }

  /* Batches are created eagerly so their shader programs can warm up
   * behind the menu, whether or not a near car is in view yet. */
  function ensureNearBatches(scene) {
    if (!scene) return;
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (!e.nearParts) continue;
      for (var j = 0; j < e.nearParts.length; j++) {
        var p = e.nearParts[j];
        /* a charred part leaves its batch below: no batch from its black
           material, or its shader compiles in the middle of the explosion */
        if (!p.batched || p.mesh.material !== p.mat) continue;
        /* one batch per paint at the intensity the car sits at now;
           braking and lamp phases route to their own batch on demand —
           the instanced program is compiled by the warm-up already,
           so no draw ever compiles in play */
        var key = batchKey(p);
        if (!nearBatches[key]) makeNearBatch(key, p, scene);
      }
    }
  }

  /* a few a frame: their geometry is read once to tell like parts */
  var parkedNext = 0;
  function enrolParked() {
    var budget = PARKED_PER_FRAME;
    for (var n = 0; n < entries.length && budget; n++) {
      var e = entries[parkedNext++ % entries.length];
      if (e.vehicle === undefined && parked(e.group)) { classifyNear(e, null); budget--; }
    }
  }

  function syncNearBatches(scene, camera, driven) {
    var key, b, i, j, e, p, mat, k;
    for (key in nearBatches) {
      nearBatches[key].mesh.count = 0;
      nearBatches[key].shown = false;
    }
    if (scene && camera) {
      var lists = RC.traffic || {}, vehs = lists.vehicles || [], wrecks = lists.wrecks || [];
      enrolTraffic(vehs);
      enrolTraffic(wrecks);
      enrolParked();
      ensureNearBatches(scene);
      camera.updateMatrixWorld();
      batchProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      batchFrustum.setFromProjectionMatrix(batchProjection);
      for (i = 0; i < entries.length; i++) {
        e = entries[i];
        if (!e.nearParts) continue;
        /* a car the player took (spliced out of the lists) or one that
           despawned draws its own meshes again from this frame on */
        if (e.vehicle ? vehs.indexOf(e.vehicle) < 0 && wrecks.indexOf(e.vehicle) < 0 :
            !parked(e.group)) {
          unbatchNearEntry(e);
          continue;
        }
        if (e.far || e.group === driven || !e.group.visible) continue;
        for (j = 0; j < e.nearParts.length; j++) {
          p = e.nearParts[j];
          if (!p.batched) continue;
          mat = p.mesh.material;
          if (p.mesh.geometry !== p.geo || p.mesh.damageBase || mat !== p.mat || e.group.userData.damaged) {
            unbatchNearPart(p);
            continue;
          }
          if (mat && mat.map !== p.mapAtReg) {
            /* the inpainted colormap arrived after enrolment: re-key */
            p.mapAtReg = mat.map;
            p.key = nearPartKey(p.mesh, parkedBody(e.group));
            ensureNearBatches(scene);
          }
          /* same tests the renderer applies per object; a part outside
             the frustum stays visible and the renderer culls it */
          if (!hierarchyVisible(p.mesh, scene) || !p.mesh.layers.test(camera.layers)) continue;
          p.mesh.updateWorldMatrix(true, false);
          if (!p.mesh.geometry.boundingSphere) p.mesh.geometry.computeBoundingSphere();
          batchSphere.copy(p.mesh.geometry.boundingSphere).applyMatrix4(p.mesh.matrixWorld);
          if (!batchFrustum.intersectsSphere(batchSphere)) continue;
          k = batchKey(p);
          b = nearBatches[k] || makeNearBatch(k, p, scene);
          if (b.mesh.count >= b.capacity) growNearBatch(b, scene);
          b.mesh.setMatrixAt(b.mesh.count++, p.mesh.matrixWorld);
          p.mesh.visible = false;
          b.shown = true;
          /* mirror the car's own lamps onto the shared batch */
          if (mat.emissive) b.mesh.material.emissiveIntensity = mat.emissiveIntensity;
        }
      }
    }
    for (key in nearBatches) {
      b = nearBatches[key];
      /* warm-up: build the instanced program with a zero-size instance
         on the first render that has a scene, not on the first near car
         in view — a first-draw shader compile would freeze that frame */
      if (!b.warmed && scene) {
        b.warmed = true;
        if (!b.mesh.count) {
          b.mesh.setMatrixAt(b.mesh.count++, nearZero);
          b.shown = true;
        }
      }
      b.mesh.instanceMatrix.needsUpdate = true;
      b.mesh.visible = !!(scene && b.shown && b.mesh.count > 0);
      if (scene && b.mesh.parent !== scene) scene.add(b.mesh);
    }
  }

  /* on a graphics card a car keeps its one model and only shares draws */
  function enrol(entry) {
    entry.full = entry.group;
    entry.far = false;
    keep(entry);
  }

  function keep(entry) {
    byGroup.set(entry.group, entry);
    entries.push(entry);
  }

  /* Without one every car gets its far copy as it is built; with one a
     parked car gets it when first seen from far off. */
  function build(entry) {
    if (!active()) return enrol(entry);
    if (makeTwin(entry) === 'defer') return 'defer';
    if (entry.twin) keep(entry);
  }

  /* whether this car stands to be shown by its copy at this distance */
  function standsFar(e, d2, camera) {
    var car = e.car || e.group, weak = active();
    /* the far twin is whole: a damaged car keeps its own model */
    if (car.userData.damaged) return false;
    /* his own may also be holed, smoking or burnt out */
    if (e.car && RC.car && RC.car.health.of(car) < RC.car.health.max) return false;
    var ultra = RC.graphicsQuality && RC.graphicsQuality.effective.longRange;
    if (!weak && (!(e.car || car.userData.unmerge) || ultra)) return false;
    var zoom = camera.zoom || 1;
    var limit = (e.far ? weak ? NEAR : PARKED_NEAR : weak ? FAR : PARKED_FAR) * zoom;
    return d2 > limit * limit;
  }

  function makeTwin(entry) {
    /* The colormap jpeg arrives async; building before it lands would
     * bake the primitive's fallback color instead of the real livery.
     * Defer (bounded) until it is ready. Returns 'defer' when waiting. */
    if (colormapPending(entry.group)) {
      entry.retries = (entry.retries || 0) + 1;
      if (entry.retries < 40) return 'defer';
    }
    var col = null;
    try { col = bodyColor(entry.group); } catch (e) { col = null; }
    var tint = col ? new THREE.Color(col[0], col[1], col[2]) : null;
    var twin = null;
    try { twin = entry.factory(tint); } catch (e) { twin = null; }
    if (!twin) return;
    var mesh = mergeTwin(twin);
    twin.traverse(function (o) {
      if (!o.isMesh) return;
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    mesh.visible = false;
    mesh.castShadow = !!entry.car;  /* his own stands where he looks for it */
    mesh.userData.lodMaterial = mesh.material;
    mesh.userData.lodGroupName = entry.group.name;
    /* All full-detail content moves under one sub-group at the group
     * origin, so a single visibility flag swaps the whole car. Effects
     * marked lodPersistent stay outside so they show in both versions;
     * local transforms are preserved exactly. */
    var full = new THREE.Group();
    full.name = 'lod-full';
    for (var i = entry.group.children.length - 1; i >= 0; i--) {
      var child = entry.group.children[i];
      if (child.userData.lodPersistent) continue;
      full.add(child);
    }
    entry.group.add(full);
    entry.group.add(mesh);
    /* Match the packed car's size exactly: the primitive shapes differ
     * (a van twin stands taller, trucks run longer), which reads as the
     * car changing size at the swap. Scale the twin per axis to the
     * full-detail bounds and align centers (x/z) and bottom (y). */
    entry.group.updateWorldMatrix(true, false);
    full.updateMatrixWorld(true);
    var inv = new THREE.Matrix4().copy(entry.group.matrixWorld).invert();
    var m4 = new THREE.Matrix4();
    var fullBox = new THREE.Box3();
    full.traverse(function (o) {
      if (!o.isMesh || !o.geometry || o.name === 'contact-shadow') return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      m4.multiplyMatrices(inv, o.matrixWorld);
      fullBox.union(o.geometry.boundingBox.clone().applyMatrix4(m4));
    });
    var twinBox = mesh.userData.box;
    if (!fullBox.isEmpty() && twinBox) {
      var fs = fullBox.getSize(new THREE.Vector3());
      var ts = twinBox.getSize(new THREE.Vector3());
      if (ts.x > 0 && ts.y > 0 && ts.z > 0 && fs.x > 0 && fs.y > 0 && fs.z > 0) {
        mesh.scale.set(fs.x / ts.x, fs.y / ts.y, fs.z / ts.z);
        var fc = fullBox.getCenter(new THREE.Vector3());
        var tc = twinBox.getCenter(new THREE.Vector3());
        mesh.position.set(
          fc.x - tc.x * mesh.scale.x,
          fullBox.min.y - twinBox.min.y * mesh.scale.y,
          fc.z - tc.z * mesh.scale.z
        );
      }
    }
    addSirenLamps(entry.group, full, mesh);
    if (RC.emergency && RC.emergency.addTwinLights) RC.emergency.addTwinLights(entry.group, mesh);
    /* three.js meets hidden meshes too: a copy that is not on show must not
       stop a shot in front of the car's own panels and tyres */
    mesh.raycast = function (ray, hits) {
      if (this.visible) THREE.Mesh.prototype.raycast.call(this, ray, hits);
    };
    entry.full = full;
    entry.twin = mesh;
    entry.far = false;
  }

  function evaluate(camera, scene) {
    restoreBatched();
    restoreNear();
    /* Outside play (menu, intro cards) frames are not interaction-
     * critical, so twins build fast there and round start stays clean;
     * during play only a couple per frame, for late traffic spawns. */
    var st = RC.app && typeof RC.app.getState === 'function' ? RC.app.getState() : 'play';
    var budget = st === 'play' ? BUILD_PER_FRAME : MENU_BUILD_PER_FRAME;
    while (pending.length && budget-- > 0) {
      var next = pending.shift();
      if (build(next) === 'defer') { pending.push(next); break; }
    }
    if (!camera) { syncBatches(scene, null, null); syncNearBatches(scene, null, null); return; }
    var ps = RC.player && RC.player.state;
    var driven = ps && ps.mode === 'driving' && ps.car ? ps.car.mesh : null;
    budget = BUILD_PER_FRAME;
    var cx = camera.position.x, cz = camera.position.z;
    for (var i = entries.length - 1; i >= 0; i--) {
      var e = entries[i];
      if (!e.group.parent) { entries.splice(i, 1); continue; }
      var inUse = (e.car || e.group) === driven;
      /* his own car is whole again the moment he is back in it */
      if (!e.group.visible || inUse && !(e.car && e.far)) continue;
      /* where its parent was a frame ago is near enough, and costs nothing */
      tmp.copy(e.group.position).applyMatrix4(e.group.parent.matrixWorld);
      var dx = tmp.x - cx, dz = tmp.z - cz;
      var d2 = dx * dx + dz * dz;
      var far = !inUse && standsFar(e, d2, camera);
      if (far && !e.twin && (budget > 0 || e.car)) {   /* his at once */
        budget--;
        makeTwin(e);
      }
      if (!e.twin || far === e.far) continue;
      e.far = far;
      e.full.visible = !far;
      e.twin.visible = far;
    }
    syncBatches(scene, camera, driven);
    syncNearBatches(scene, camera, driven);
  }

  function installWrap() {
    if (wrapped || !RC.core || !RC.core.renderer) return;
    var r = RC.core.renderer;
    var orig = r.render.bind(r);
    r.render = function (scene, camera) {
      evaluate(camera, scene);
      orig(scene, camera);
      /* the shared draw is for the picture only: shots and everything
       * else that looks at the scene find each car's own meshes */
      restoreBatched();
      restoreNear();
      for (var key in batches) batches[key].mesh.visible = false;
    };
    wrapped = true;
  }

  /* a resprayed car: its copy is made again in the new colour */
  function repaint(group) {
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if ((e.car || e.group) !== group || !e.twin) continue;
      group = e.group;
      group.remove(e.twin);
      e.twin.geometry.dispose();
      e.twin.material.dispose();
      e.full.visible = true;
      while (e.full.children.length) group.add(e.full.children[0]);
      group.remove(e.full);
      entries.splice(i, 1);
      if (e.car) attachOwn(group, e.car);
      else pending.push({ group: group, factory: e.factory });
      return;
    }
  }

  function attach(group, factory) {
    if (!group || typeof factory !== 'function') return;
    pending.push({ group: group, factory: factory });
    installWrap();
  }
  /* The player's own sedan, as `model` inside `car`: its copy is made when
     first left far enough behind, a plain saloon in its paint. */
  function attachOwn(model, car) {
    keep({ group: model, car: car, factory: function () {
      return RC.models.vehicles.standIn(RC.garagePaint.colourOf(model));
    } });
    installWrap();
  }

  function update() {
    installWrap();
    evaluate(RC.camera && RC.camera.camera, null);
  }

  return { attach: attach, attachOwn: attachOwn, update: update, repaint: repaint };
})()
