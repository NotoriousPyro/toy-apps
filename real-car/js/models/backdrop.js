/* Real Car — layered low hill backdrop.
 *
 * RC.models.backdrop = { hillRidge(length, height) }
 *
 * One long low rolling ridge segment built as 2-3 nested layers: a low
 * green front ridge, a mid ridge and a taller blue-grey back ridge, so the
 * horizon reads as layered hills with atmospheric perspective instead of
 * one flat fill (leader playtest: "hills are plain shapes in flat
 * colours"). Simple low-poly, for the ring of backdrop the world places
 * beyond +/-550 (map-layout.md sec.1; the station west-edge exception is
 * the world's placement job, not the model's).
 *
 * Axes: meters, +Y up, north = -Z. The ridge RUNS ALONG X at rotation.y = 0
 * (note: nature fence/treeline run along Z — rotate this group to aim it).
 * Origin at ground center: the footprint is centered on X/Z and the base
 * sits at y = 0.
 *
 * length is the extent along X; height is the highest crest (the back
 * layer reaches it exactly), and userData.size.height equals it exactly.
 * The layers are nested inside the same footprint envelope as the old
 * single ridge (front feet at +depth/2, back feet at -depth/2), so world
 * placement clearances are unchanged. The foot lines meander in Z
 * (deterministic, per layer) so the hills roll down into the field instead
 * of ending on a straight line; userData.size.z is the measured depth
 * across all layers. userData.size = {x, z, height} is measured from the
 * built geometry with Box3, so size.x equals length and size.height equals
 * height. There is no entrance, so userData.doorSide is not applicable.
 *
 * The crest profile is deterministic (fixed-phase sines plus an end taper,
 * no Math.random); each layer uses its own fixed phase so the crest lines
 * do not align, and both ends taper to ~12% so ring segments meet in
 * shallow valleys. hillRidge() with missing or 0 arguments selects the
 * defaults length 120, height 10 — never empty geometry (same rule as
 * nature.fence).
 *
 * Colour: per-vertex colors, deterministic (fixed-phase sines of x plus a
 * slight crest lightening, no Math.random). Each layer's base colour lerps
 * from the muted green-grey RIDGE_COLOR toward HAZE_COLOR — the atmosphere
 * data's fog colour (#9ec4e4) — by its distance layer, giving atmospheric
 * perspective. Segment counts stay low and shrink for the distant layers.
 * Materials and geometries are created per call (no module-level caches);
 * no textures, no external files. FOG IS NOT PART OF THIS MODEL: fog
 * blending is the world's job (atmosphere data) — HAZE_COLOR is only a
 * constant tint toward that fog colour, no THREE.Fog is created here.
 *
 * Classic script, self-registers on window.RC, touches THREE only inside
 * function bodies (script order never matters).
 *
 * Distance LOD (leader ruling, bands pinned across the LOD tasks):
 * hillRidge() returns a THREE.LOD — full detail under 60 m, mid 60-150 m,
 * far beyond 150 m — which the renderer switches automatically by camera
 * distance, so world placement (position/rotation on the returned object)
 * works exactly as with a plain group. Every band keeps the same layers,
 * colours, crest profile, segment counts and footprint envelope; the bands
 * differ only in batching and, in the far band, material. Full keeps the
 * three layer meshes; mid batches them into one mesh (same shared material
 * and vertex colours, so the batch is pixel-identical); far batches and
 * takes the cheaper Lambert material (leader ruling: simplified materials
 * in the far band). Measured with fixed-camera auto-vs-forced-level
 * readPixels diffs at 1280x720, game fog/fov/tonemapping: the batching
 * switch is 0 changed pixels; the far material switch is a uniform
 * brightness step of max ~8 of 255 (mean ~2.3) on the ridge, inside
 * distance plus ~18% fog, outline unchanged. Crest coarsening was measured
 * and rejected (leader ruling on the hill-outline choice): any coarser
 * sampling
 * re-shades the flat-shaded, position-coloured facets — max channel diff
 * ~118 of 255 at 60 m in clear air and ~106 at 150 m — so no band coarsens
 * the crest. Mid keeps the Standard material because the 60 m boundary sits
 * in clear air (fog starts at 90 m), where the material step measured
 * largest (max ~12 of 255 on a frame-filling ridge). The measured
 * userData.size spans all bands, so it stays honest.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.backdrop = (function () {
  'use strict';

  var DEFAULT_LENGTH = 120;
  var DEFAULT_HEIGHT = 10;
  /* Distance LOD bands, pinned across the LOD tasks: full detail under
     60 m, mid 60-150 m, far beyond 150 m. */
  var LOD_MID = 60;
  var LOD_FAR = 150;
  var DEPTH_PER_HEIGHT = 2.5;
  var MIN_DEPTH = 8;
  var END_TAPER = 0.12;
  var RIDGE_COLOR = 0x6b7d66; /* muted green-grey, nearest layer */
  var HAZE_COLOR = 0x9ec4e4;  /* the atmosphere data's fog colour */
  /* Layers front to back. zc/hd are fractions of the depth (zc = layer
     center, hd = layer half-depth); together they span exactly
     +/- depth/2, the same footprint envelope as the old single ridge.
     h is the crest height fraction (the back layer reaches `height`
     exactly), haze lerps the base colour toward HAZE_COLOR, seg scales
     the segment count (distant layers need fewer), phase offsets the
     deterministic crest profile and shading so layers do not align. */
  var LAYERS = [
    { zc: 0.30, hd: 0.20, h: 0.55, haze: 0.15, seg: 1.00, phase: 0.0 },
    { zc: 0.00, hd: 0.25, h: 0.78, haze: 0.45, seg: 0.80, phase: 1.7 },
    { zc: -0.30, hd: 0.20, h: 1.00, haze: 0.80, seg: 0.60, phase: 3.1 }
  ];

  /* Rolling crest profile in 0..1: two fixed-phase sines, tapered at both
     ends, normalized so the highest crest is exactly 1. phase shifts the
     sines so each layer's crest line differs; phase 0 is the original
     single-ridge profile. Every LOD band samples this at the same count
     (see hillRidge), so every band shares one absolute crest scale. */
  function profile(count, phase) {
    phase = phase || 0;
    var values = [];
    var i, t, edge, raw, max = 0;
    for (i = 0; i <= count; i++) {
      t = i / count;
      edge = Math.min(t, 1 - t) / 0.15;
      if (edge > 1) edge = 1;
      raw = (0.55 + 0.30 * Math.sin(t * 7.3 + 1.2 + phase) +
             0.15 * Math.sin(t * 17.1 + 0.4 + phase * 1.3));
      values.push(raw * (END_TAPER + (1 - END_TAPER) * edge));
      if (values[i] > max) max = values[i];
    }
    for (i = 0; i <= count; i++) values[i] /= max;
    return values;
  }

  function finish(group, name) {
    group.name = name;
    group.updateMatrixWorld(true);
    var bounds = new THREE.Box3().setFromObject(group);
    group.userData.size = {
      x: bounds.max.x - bounds.min.x,
      z: bounds.max.z - bounds.min.z,
      height: bounds.max.y - bounds.min.y
    };
    group.traverse(function (object) {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    return group;
  }

  /* One tent-prism layer: front and back slopes from the ground rows up
     to an undulating crest line, with end caps. Low-poly, flat shaded,
     per-vertex colours from deterministic shading sines. */
  function buildLayer(length, height, depth, count, layer, material) {
    var cnt = Math.max(6, Math.round(count * layer.seg));
    var prof = profile(cnt, layer.phase);
    prof[cnt] = prof[0];
    var halfL = length / 2;
    var zc = layer.zc * depth;
    var hd = layer.hd * depth;
    var h = height * layer.h;
    var base = new THREE.Color(RIDGE_COLOR).lerp(new THREE.Color(HAZE_COLOR), layer.haze);
    var positions = [];
    var colors = [];

    function x(i) { return -halfL + (length * i) / cnt; }
    function crest(i) { return [x(i), h * prof[i], zc]; }
    /* Foot lines meander in Z (fixed phases, front and back differ) so the
       hills roll down into the field instead of ending on a straight line. */
    function footZ(i, side) {
      var t = i === cnt ? 0 : i / cnt;
      var m = 0.6 + 0.4 * Math.sin(t * 5.1 + (side > 0 ? 0.8 : 2.1) + layer.phase);
      return zc + side * hd * m;
    }
    function front(i) { return [x(i), 0, footZ(i, 1)]; }
    function back(i) { return [x(i), 0, footZ(i, -1)]; }
    function push(p) {
      positions.push(p[0], p[1], p[2]);
      /* deterministic shading: two fixed-phase sines of x plus a slight
         crest lightening; channels clamped to 1 */
      var s = 0.90 + 0.07 * Math.sin(p[0] * 0.11 + layer.phase) +
              0.05 * Math.sin(p[0] * 0.037 + 2.0 + layer.phase * 0.7) +
              0.06 * (p[1] / height);
      colors.push(Math.min(1, base.r * s), Math.min(1, base.g * s), Math.min(1, base.b * s));
    }
    function tri(a, b, c) { push(a); push(b); push(c); }

    for (var i = 0; i < cnt; i++) {
      var c0 = crest(i), c1 = crest(i + 1);
      var f0 = front(i), f1 = front(i + 1);
      var b0 = back(i), b1 = back(i + 1);
      tri(f0, f1, c1); tri(f0, c1, c0); /* front slope, faces +Z */
      tri(b0, c0, c1); tri(b0, c1, b1); /* back slope, faces -Z */
    }
    tri(front(0), crest(0), back(0)); /* end caps */
    tri(front(cnt), back(cnt), crest(cnt));

    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    var mesh = new THREE.Mesh(geometry, material);
    return mesh;
  }

  /* One LOD band of the ridge: the same layers, colours, footprint and
     crest sampling at every band (see hillRidge); merge concatenates the
     layer geometries into one mesh (same shared material and vertex
     colours, so the merge is visually identical). */
  function buildRidgeLevel(length, height, depth, count, material, merge) {
    var group = new THREE.Group();
    var meshes = [];
    for (var i = 0; i < LAYERS.length; i++) {
      var mesh = buildLayer(length, height, depth, count, LAYERS[i], material);
      mesh.name = 'ridge-layer-' + i;
      meshes.push(mesh);
    }
    if (!merge) {
      meshes.forEach(function (m) { group.add(m); });
      return group;
    }
    var positions = [], colors = [];
    meshes.forEach(function (m) {
      var pos = m.geometry.getAttribute('position');
      var col = m.geometry.getAttribute('color');
      for (var k = 0; k < pos.count * 3; k++) {
        positions.push(pos.array[k]);
        colors.push(col.array[k]);
      }
    });
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    var merged = new THREE.Mesh(geometry, material);
    merged.name = 'ridge-merged';
    group.add(merged);
    return group;
  }

  /* Layered ridge: 2-3 nested tent-prism layers inside the same footprint
     envelope as the old single ridge, returned as a THREE.LOD with the
     pinned bands (full < 60 m, mid 60-150 m, far > 150 m). Every band
     keeps the full crest sampling: the crest carries position-based
     vertex colours under flat shading, so any coarser sampling re-shades
     whole facets and moves the silhouette — measured as a visible pop at
     60 m in clear air and at 150 m in light fog (see the file header).
     The bands therefore differ only in batching and far material: full
     keeps the three layer meshes, mid batches them into one mesh (flat
     shading with shared vertex colours makes the batch pixel-identical),
     far batches and takes the cheaper Lambert material. Draw calls drop
     to a third from 60 m out with no geometry switch at either band.
     The combined footprint is re-centered on Z in every band (geometry,
     not the object position, which the world overwrites when placing the
     segment). */
  function hillRidge(length, height) {
    length = Math.max(20, Number(length) || DEFAULT_LENGTH);
    height = Math.max(2, Number(height) || DEFAULT_HEIGHT);
    var depth = Math.max(MIN_DEPTH, height * DEPTH_PER_HEIGHT);
    var count = Math.max(6, Math.min(48, Math.round(length / 10)));
    var material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1,
      metalness: 0,
      flatShading: true,
      side: THREE.DoubleSide
    });
    /* far band material (leader ruling: simplified materials beyond
       150 m): Lambert keeps vertex colours and flat shading, drops the
       PBR specular term. Measured step vs Standard: max ~8 of 255
       (mean ~2.3) at 150 m inside ~18% fog — see the file header. */
    var materialFar = new THREE.MeshLambertMaterial({
      vertexColors: true,
      flatShading: true,
      side: THREE.DoubleSide
    });
    var lod = new THREE.LOD();
    lod.name = 'hill-ridge';
    lod.addLevel(buildRidgeLevel(length, height, depth, count, material, false), 0);
    lod.addLevel(buildRidgeLevel(length, height, depth, count, material, true), LOD_MID);
    lod.addLevel(buildRidgeLevel(length, height, depth, count, materialFar, true), LOD_FAR);
    /* re-center the combined footprint on Z in every band */
    lod.updateMatrixWorld(true);
    var bounds = new THREE.Box3().setFromObject(lod);
    var centerZ = (bounds.min.z + bounds.max.z) / 2;
    lod.traverse(function (o) {
      if (o.isMesh) o.geometry.translate(0, 0, -centerZ);
    });
    return finish(lod, 'hill-ridge');
  }

  return { hillRidge: hillRidge };
})();
