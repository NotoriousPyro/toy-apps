/* Real Car — js/models/decals.js: flat ground decals (driveways, crop
 * fields, runway, parking lots, park paths) and flat road paint
 * markings (crosswalks, lane arrows).
 * Classic script; defines window.RC.models.decals. Needs
 * js/vendor/three.min.js (window.THREE); surfaces use RC.textures
 * (js/textures.js) when it is loaded — touched only inside function
 * bodies, so script order never matters.
 *
 * Conventions (projects/real-car/plan.md addenda 2/3/5): units are
 * meters, +Y up, north = -Z, east = +X. Every factory returns a NEW
 * THREE.Group whose origin is at the ground center of the decal.
 * userData.size = {x, z, height} EXACTLY (no Vector3, no separate
 * userData.height): x = extent along X, z = extent along Z, height =
 * the Y extent (0: these decals are flat planes). The planes are
 * authored at y = 0.03 inside the group — placement above the ground,
 * not a Y extent, the same convention as street.roadPaint.
 * userData.doorSide is N/A: these are flat, symmetric ground decals
 * with no entrance (header note per addendum 5).
 * Materials are created PER CALL — no module-level material or texture
 * caches — so a per-instance tint, repeat change or dispose never
 * leaks into other instances. Each call takes a fresh texture from
 * RC.textures (which itself caches nothing); when RC.textures or a
 * document is unavailable (vm tests, script order), the surface falls
 * back to a plain color material of the same tone.
 * Markings (runway centerline dashes, threshold stripes) are flat
 * white planes 0.005 above the decal plane with a polygon-offset paint
 * material, the same convention as street.roadPaint, so they never
 * z-fight the surface below.
 *
 *   driveway(length)   dirt strip from the nearest road to a barn
 *                      (map sec.8 farm table) or to the clinic /
 *                      hospital (sec.7/8). Width 6 m along X (the map
 *                      pins no width), length along Z, default 20.
 *                      Rotate the group (rotation.y = +-PI/2) for
 *                      driveways that run along X. Dirt tiles every
 *                      4 m. userData.size = {x: 6, z: length, height: 0}.
 *   cropField(w, d)    crop field over a sec.8 field rect: w along X,
 *                      d along Z. RC.textures.field row stripes run
 *                      along Z, spaced ~3 m along X at the default
 *                      repeat (one 24 m tile = 8 rows); rotate the
 *                      group to align rows with the field's long axis.
 *                      userData.size = {x: w, z: d, height: 0}.
 *   runwayStrip()      airport runway per map sec.8: 240 m along X by
 *                      24 m along Z, centered on the origin (the world
 *                      places it at (0, 480)). Dark asphalt, dashed
 *                      white centerline along X (30 m dash / 20 m gap,
 *                      0.9 m wide, meshes named 'centerlineDash'),
 *                      threshold stripes at both ends (6 bars 30 m
 *                      long along X by 1.8 m wide, 1.8 m gaps, centered
 *                      across the width, starting 6 m from each end;
 *                      meshes named 'thresholdW' / 'thresholdE').
 *                      userData.size = {x: 240, z: 24, height: 0}.
 *   parkingLot(w, d)   asphalt lot, w along X, d along Z (clinic small
 *                      lot and the airport turnaround at N24, map
 *                      sec.8). The map pins no bay markings; they are
 *                      left to the world integration.
 *                      userData.size = {x: w, z: d, height: 0}.
 *   parkPath(length, curbRamps)
 *                      park block path segment (map sec.7 "grass,
 *                      trees, paths"): 3 m wide along X (matching the
 *                      sidewalk width), length along Z, default 20,
 *                      paved with the sidewalk texture tiling every
 *                      3 m. Compose the park's paths from segments and
 *                      rotate as needed. With curbRamps true, each end
 *                      has a solid 1 m ramp from DECAL_Y to the 0.15 m
 *                      sidewalk top, recorded in userData.curbRamps.
 *                      The ramp meshes carry userData.kind 'sidewalk'
 *                      so the car height query (car.js groundHeight)
 *                      rides their slope instead of clipping through.
 *                      userData.size = {x: 3, z: length, height: 0}
 *                      describes the flat path, not the optional ramps.
 *   crosswalk(span, seed)  zebra crossing paint across a road: white bars
 *                      spanning X, band 3 m deep along Z, bars long
 *                      along Z (parallel to traffic at rotY 0), 0.6 m
 *                      wide with 0.6 m gaps, as many as fit the span
 *                      (default 12 = a street). One merged paint mesh
 *                      at y = 0.03 with the polygon-offset paint
 *                      material (the street.roadPaint convention), so
 *                      it clears the road surface (y 0.02) and the
 *                      intersection patches (top 0.025) and never
 *                      z-fights. No surface texture: it is paint, same
 *                      as roadPaint. seed (optional) shifts the wear
 *                      pattern so instances do not wear identically.
 *                      userData.size = {x: painted span, z: 3, height: 0}.
 *   laneArrow(dir, seed)  lane arrow paint before a junction, tip toward
 *                      -Z at rotY 0 (the travel direction, same
 *                      convention as the vehicles): 0.35 m shaft plus
 *                      triangular head, one merged paint mesh at
 *                      y = 0.03, same paint material as crosswalk.
 *                      dir: 'straight' (default; unknown values fall
 *                      back to it), 'left' (head toward -X) or 'right'
 *                      (head toward +X) — left/right build a bent shaft
 *                      whose head points along the turn, not a straight
 *                      arrow rotated sideways. seed (optional)
 *                      shifts the wear pattern.
 *                      userData.size = {x: 1.1, z: 3.1, height: 0}
 *                      straight, {x: 2.1, z: 2.4} for left/right.
 *   manhole()          manhole cover: one flat iron disc with a
 *                      lighter rim ring, a single vertex-colored mesh
 *                      at y = 0.03 with the road-paint polygon offset
 *                      (factor -4, matching the world's merged
 *                      markings) so it layers with paint without
 *                      z-fighting. userData.size = {x: 0.8, z: 0.8,
 *                      height: 0}. Placement is the world integration's
 *                      job (lane centers along city streets, clear of
 *                      junctions and paint).
 *   wearAt(x, z)       deterministic paint-wear brightness multiplier
 *                      (~0.2..1 linear, patchy cell noise plus grain) used for
 *                      the vertex colors of worn markings; exported so
 *                      the world's merged lane markings wear the same
 *                      way. Same input, same output on every load.
 *   intersectionMarkings()  deterministic placement list for the two
 *                      paint decals above, derived read-only from
 *                      RC.data.graph. Returns [{ make, args, x, z,
 *                      rotY }] — args carries the factory arguments
 *                      plus a wear seed (crosswalk: [span, seed],
 *                      laneArrow: [dir, seed]); place each with
 *                      RC.models.decals[make].apply(null, args), then
 *                      position.set(x, 0, z) and rotation.y = rotY.
 *                      Empty array when the graph is not loaded.
 *                      Markings are worn: paintMesh gives every vertex
 *                      a wearAt brightness, so the paint reads patchy
 *                      and faded instead of pristine white.
 *
 * Placement rule for intersectionMarkings() (exact, re-derivable;
 * same derivation style as the parkedCars data file):
 * - Nodes of RC.data.graph.nodes in sorted id order; keep class
 *   'city' nodes with 3 or more incident edges (real intersections).
 * - Per kept node, walk its incident edges in RC.data.graph.edges
 *   order; skip one-way edges that START at the node (no approaching
 *   traffic). u = unit vector from the node toward the edge's other
 *   endpoint; w = edge class width (street 12, arterial 16, country 8,
 *   highway 17, ramp 6 — the roads.js WIDTHS table).
 * - rng = mulberry32(nodeSeed(id)) with nodeSeed(id) = 7300 +
 *   (h >>> 0) % 997, where h = 0 and per character
 *   h = (h * 31 + charCode) | 0.
 * - Per approach draw r1, r2, r3, r4 in order (always all four, so the
 *   sequence stays stable when a fit guard skips a marking). r4 seeds
 *   the wear pattern: seed = 1 + floor(r4 * 997), passed as the last
 *   factory arg. Distances are measured from the node along u. The
 *   junction box is the patch square of the WIDEST incident road
 *   (roads.js patchSide; half-side hs = widest / 2), not the approach
 *   width — an approach narrower than the crossing road would
 *   otherwise put paint inside the box (map sec.4: no markings inside
 *   the box). boundary = hs / max(|u.x|, |u.z|) is the box edge along
 *   u (hs on the axis-aligned city grid). world.js also draws the map
 *   sec.6 stop line (0.4 m deep, same paint height) on every city
 *   approach with incoming traffic: at hs + 2 when the approach has
 *   no crosswalk, or behind the crosswalk (outer edge + GAP + 0.2
 *   center) when it has one — the real order box, zebra, stop line —
 *   so paint keeps clear of the stop line wherever it sits.
 *   GAP = 0.3 m separates paint from paint; a marking that would
 *   reach the far node's patch edge (len - farBoundary - GAP) is
 *   skipped.
 * - Paint goes on the city classes only (street, arterial):
 *   country/highway/ramp approaches have no sidewalks or marked lanes
 *   to cross, and a zebra there overhangs the narrow surface into
 *   the grass.
 * - r1 < 0.75: crosswalk(w, seed), 3 m band, inner edge at
 *   max(boundary, hs + 2.2) + GAP, centered at node + u * (inner + 1.5),
 *   rotY = atan2(u.x, u.z) (band across the road, clear of box and
 *   stop line).
 * - r2 < 0.5: laneArrow(dir, seed) centered at node + u * d + (u.z, -u.x) *
 *   lat — the right side of the approaching traffic (travel is -u;
 *   (u.z, -u.x) is its right-hand normal) — rotY = atan2(u.x, u.z)
 *   (tip toward the node). dir is chosen from the maneuvers that
 *   actually leave the node: every other incident edge (a one-way edge
 *   that ENDS at the node cannot be turned onto) classifies as
 *   'straight' (within ~60 degrees of travel -u), 'left'/'right'
 *   (perpendicular, by the right-hand normal (-u.z, u.x)) or a U-turn
 *   (ignored); r3 prefers straight / left / right (< 0.6 / < 0.85 /
 *   else) and falls back to any available maneuver, so an arrow never
 *   points where no road goes — no maneuver leaves the node, no arrow.
 *   d = max(w / 2 + 8, inner + 1.55, crosswalk
 *   outer edge + GAP + 0.4 + GAP + 1.55 when a crosswalk was placed
 *   on this approach): the w / 2 + 8 rule, pushed out past the stop
 *   line (which world.js draws behind the crosswalk) and past this
 *   approach's crosswalk (arrow half-length 1.55 along u).
 *   lat = 1.75 (lane 1 center, map sec.1) except right-turn arrows on
 *   arterial/highway, which take the curb-lane center 5.25 (map sec.1
 *   lane centers (2k-1)*1.75; sec.4 edge lines at +/-7).
 * - mulberry32 (the exact PRNG, standard public-domain algorithm):
 *     function mulberry32(a) {
 *       return function () {
 *         a |= 0; a = (a + 0x6D2B79F5) | 0;
 *         var t = Math.imul(a ^ (a >>> 15), 1 | a);
 *         t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
 *         return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
 *       };
 *     }
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.decals = (function () {
  'use strict';

  var DECAL_Y = 0.03;    // decal plane height above the group origin
  var MARK_Y = 0.035;    // markings float 5 mm above the decal plane
  var DRIVEWAY_W = 6;    // driveway width (map pins no width)
  var PATH_W = 3;        // park path width (matches the sidewalk width)
  var RUNWAY_L = 240;    // runway length along X (map sec.8)
  var RUNWAY_W = 24;     // runway width along Z (map sec.8)

  /* Flat plane facing +Y at height y (default DECAL_Y). */
  function groundPlane(w, d, material, x, y, z) {
    var m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x || 0, y === undefined ? DECAL_Y : y, z || 0);
    m.receiveShadow = true;
    return m;
  }

  /* Surface material for one decal instance: a fresh RC.textures
     texture (tiled repeatX x repeatY) when available, else a plain
     color of the same tone. Created per call — never cached. */
  function surfaceMaterial(textureName, fallbackCss, repeatX, repeatY) {
    var tex = null;
    try {
      if (typeof document !== 'undefined' && RC.textures &&
          typeof RC.textures[textureName] === 'function') {
        tex = RC.textures[textureName]();
      }
    } catch (e) {
      tex = null;
    }
    var params = { roughness: 0.95, metalness: 0 };
    if (tex) {
      tex.repeat.set(repeatX, repeatY);
      tex.needsUpdate = true;
      params.map = tex;
    } else {
      params.color = fallbackCss;
    }
    return new THREE.MeshStandardMaterial(params);
  }

  /* Marking paint: matte white, polygon-offset so it never z-fights
     the decal plane below (same convention as street.roadPaint).
     worn=true adds vertex colors (per-vertex wear brightness from
     wearAt) so the paint reads patchy and faded instead of pristine. */
  function paintMat(css, worn) {
    return new THREE.MeshStandardMaterial({
      color: css, roughness: 0.9, metalness: 0,
      vertexColors: !!worn,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
  }

  /* Deterministic wear for road paint: patchy cell noise (~1.6 m
     cells, bilinear) plus fine grain, returning a brightness
     multiplier in ~0.2..1 (linear light — 0.5 still reads as light
     grey, so worn spots go down to ~0.2 to actually show).
     Same input, same output on every load. */
  function wearHash(ix, iz) {
    var h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function wearAt(x, z) {
    var cx = Math.floor(x / 1.6), cz = Math.floor(z / 1.6);
    var fx = x / 1.6 - cx, fz = z / 1.6 - cz;
    var a = wearHash(cx, cz), b = wearHash(cx + 1, cz);
    var c = wearHash(cx, cz + 1), d = wearHash(cx + 1, cz + 1);
    var v = (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
    var grain = wearHash(Math.floor(x * 7), Math.floor(z * 7));
    return 0.2 + 0.6 * v + 0.2 * grain;
  }

  function finish(group, name, x, z) {
    group.name = name;
    group.userData.size = { x: x, z: z, height: 0 };
    return group;
  }

  /* Dirt strip from the nearest road to a barn / the clinic / the
     hospital. Length along Z, width DRIVEWAY_W along X; rotate the
     group for driveways that run along X. */
  function driveway(length) {
    var L = length === undefined ? 20 : length;
    var g = new THREE.Group();
    var mat = surfaceMaterial('dirt', '#6b5a3e', DRIVEWAY_W / 4, L / 4);
    g.add(groundPlane(DRIVEWAY_W, L, mat, 0, DECAL_Y, 0));
    return finish(g, 'driveway', DRIVEWAY_W, L);
  }

  /* Crop field over a field rect: w along X, d along Z. The field
     texture's rows run along Z, ~3 m apart along X at this repeat. */
  function cropField(w, d) {
    var W = w === undefined ? 40 : w;
    var D = d === undefined ? 40 : d;
    var g = new THREE.Group();
    var mat = surfaceMaterial('field', '#7f6a3e', W / 24, D / 24);
    g.add(groundPlane(W, D, mat, 0, DECAL_Y, 0));
    return finish(g, 'cropField', W, D);
  }

  /* Airport runway: 240 x 24 m centered on the origin, dark asphalt,
     dashed white centerline along X, threshold stripes at both ends. */
  function runwayStrip() {
    var g = new THREE.Group();
    var mat = surfaceMaterial('asphalt', '#4a4e50', RUNWAY_L / 8, RUNWAY_W / 8);
    g.add(groundPlane(RUNWAY_L, RUNWAY_W, mat, 0, DECAL_Y, 0));
    var white = paintMat('#f0f0e8');
    /* dashed centerline along the long axis: 30 m dash / 20 m gap */
    for (var x = -100; x <= 100; x += 50) {
      var dash = groundPlane(30, 0.9, white, x, MARK_Y, 0);
      dash.name = 'centerlineDash';
      g.add(dash);
    }
    /* threshold stripes at both ends: 6 bars 30 x 1.8 m, 1.8 m gaps,
       centered across the width, starting 6 m from each end */
    [-1, 1].forEach(function (end) {
      for (var i = 0; i < 6; i++) {
        var bar = groundPlane(30, 1.8, white, end * (RUNWAY_L / 2 - 21), MARK_Y, -9 + i * 3.6);
        bar.name = end < 0 ? 'thresholdW' : 'thresholdE';
        g.add(bar);
      }
    });
    return finish(g, 'runwayStrip', RUNWAY_L, RUNWAY_W);
  }

  /* Asphalt parking lot / turnaround: w along X, d along Z. The map
     pins no bay markings. */
  function parkingLot(w, d) {
    var W = w === undefined ? 20 : w;
    var D = d === undefined ? 20 : d;
    var g = new THREE.Group();
    var mat = surfaceMaterial('asphalt', '#4a4e50', W / 8, D / 8);
    g.add(groundPlane(W, D, mat, 0, DECAL_Y, 0));
    return finish(g, 'parkingLot', W, D);
  }

  /* Park path segment: 3 m wide along X, length along Z, paved with
     the sidewalk texture tiling every 3 m. When curbRamps is true,
     each end gets a solid 1 m ramp from the flush path to the 0.15 m
     sidewalk top; the base size stays that of the flat path. */
  function parkPath(length, curbRamps) {
    var L = length === undefined ? 20 : length;
    var ramps = curbRamps && L > 4;
    var g = new THREE.Group();
    var mat = surfaceMaterial('sidewalk', '#99998f', PATH_W / 3, L / 3);
    g.add(groundPlane(PATH_W, L, mat, 0, DECAL_Y, 0));
    if (ramps) {
      var z0 = L / 2 - 2, z1 = L / 2 - 1;
      var shape = new THREE.Shape();
      shape.moveTo(z0, 0);
      shape.lineTo(z1, 0);
      shape.lineTo(z1, 0.15);
      shape.lineTo(z0, DECAL_Y);
      shape.closePath();
      var geo = new THREE.ExtrudeGeometry(shape, {
        depth: PATH_W, bevelEnabled: false, curveSegments: 1
      });
      geo.rotateY(-Math.PI / 2);
      geo.translate(PATH_W / 2, 0, 0);
      var rampMat = surfaceMaterial('sidewalk', '#99998f', PATH_W / 3, 1 / 3);
      [0, Math.PI].forEach(function (turn) {
        var ramp = new THREE.Mesh(geo, rampMat);
        ramp.name = 'parkPathCurbRamp';
        ramp.rotation.y = turn;
        ramp.receiveShadow = true;
        /* Tag like the kerb strips so car.js groundHeight raycasts
           against the ramp and the car rides its slope instead of
           clipping through it. */
        ramp.userData.kind = 'sidewalk';
        ramp.userData.subkind = 'curbRamp';
        g.add(ramp);
      });
    }
    var out = finish(g, 'parkPath', PATH_W, L);
    if (ramps) out.userData.curbRamps = { height: 0.15, length: 1 };
    return out;
  }

  /* ---- road paint markings (crosswalks, lane arrows) ---- */

  var PAINT_CSS = '#f0f0e8'; /* road paint white, the roadPaint tone */

  /* Push a rectangle x0..x1 by z0..z1 as two triangles into tris
     (flat [x,z, x,z, x,z] triples), wound so the face normal is +Y. */
  function quadTris(tris, x0, z0, x1, z1) {
    tris.push(x0, z0, x0, z1, x1, z1);
    tris.push(x0, z0, x1, z1, x1, z0);
  }

  /* Same rectangle split along its longer axis into ~0.5 m pieces:
     paintMesh colours each vertex from wearAt, so a long stroke cut
     into pieces shows patchy wear within it instead of one smooth
     corner-to-corner gradient. */
  function quadTrisWorn(tris, x0, z0, x1, z1) {
    var dx = x1 - x0, dz = z1 - z0;
    if (Math.abs(dx) >= Math.abs(dz)) {
      var n = Math.max(1, Math.round(Math.abs(dx) / 0.5));
      for (var i = 0; i < n; i++) {
        var xa = x0 + dx * (i / n), xb = x0 + dx * ((i + 1) / n);
        quadTris(tris, Math.min(xa, xb), z0, Math.max(xa, xb), z1);
      }
    } else {
      var m = Math.max(1, Math.round(Math.abs(dz) / 0.5));
      for (var j = 0; j < m; j++) {
        var za = z0 + dz * (j / m), zb = z0 + dz * ((j + 1) / m);
        quadTris(tris, x0, Math.min(za, zb), x1, Math.max(za, zb));
      }
    }
  }

  /* One flat paint mesh from top-down triangles: vertices at y = 0 in
     the group, mesh raised to DECAL_Y, polygon-offset paint material.
     One mesh per marking keeps the draw cost at one call each.
     seed decorrelates the wear pattern between instances (the world
     passes a per-marking seed from the placement list). */
  function paintMesh(tris, name, seed) {
    var pos = new Float32Array(tris.length * 3);
    var nrm = new Float32Array(tris.length * 3);
    var col = new Float32Array(tris.length * 3);
    var so = (seed || 0) * 13.7, to = (seed || 0) * 7.3;
    for (var i = 0, j = 0; i < tris.length; i += 2, j += 3) {
      pos[j] = tris[i];
      pos[j + 2] = tris[i + 1];
      nrm[j + 1] = 1;
      var w = wearAt(tris[i] + so, tris[i + 1] + to);
      col[j] = w; col[j + 1] = w; col[j + 2] = w;
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    var m = new THREE.Mesh(geo, paintMat(PAINT_CSS, true));
    m.position.y = DECAL_Y;
    m.name = name;
    m.receiveShadow = true;
    return m;
  }

  /* Zebra crossing paint across a road: bars spanning X, band 3 m
     deep along Z, bars long along Z (parallel to traffic at rotY 0).
     seed (optional) decorrelates the wear pattern between instances. */
  function crosswalk(spanWidth, seed) {
    var S = spanWidth === undefined ? 12 : spanWidth;
    var n = Math.max(2, Math.floor(S / 1.2));
    var tris = [];
    for (var i = 0; i < n; i++) {
      var c = (i - (n - 1) / 2) * 1.2;
      quadTrisWorn(tris, c - 0.3, -1.5, c + 0.3, 1.5);
    }
    var g = new THREE.Group();
    g.add(paintMesh(tris, 'crosswalk', seed));
    return finish(g, 'crosswalk', (n - 1) * 1.2 + 0.6, 3);
  }

  /* Lane arrow paint before a junction: tip toward -Z at rotY 0
     (straight). Left/right build a bent shaft whose head points along
     the turn (-X for left, +X for right) — a real turn arrow, not a
     straight one laid sideways. seed (optional) decorrelates the wear
     pattern. */
  function laneArrow(dir, seed) {
    var d = dir || 'straight';
    var tris = [];
    if (d === 'left' || d === 'right') {
      /* L-bend built for the left turn: shaft along travel, bend
         across to -X, head pointing -X. The right turn mirrors x and
         swaps each triangle's 2nd/3rd points to keep the +Y winding. */
      quadTrisWorn(tris, -0.175, -0.1, 0.175, 1.55);        /* shaft along travel */
      quadTrisWorn(tris, -1.3, -0.45, 0.175, -0.1);          /* bend across */
      tris.push(-1.3, -0.8, -1.85, -0.275, -1.3, 0.25);  /* head toward -X */
      if (d === 'right') {
        for (var i = 0; i < tris.length; i += 6) {
          var x1 = -tris[i], z1 = tris[i + 1];
          var x2 = -tris[i + 2], z2 = tris[i + 3];
          var x3 = -tris[i + 4], z3 = tris[i + 5];
          tris[i] = x1; tris[i + 1] = z1;
          tris[i + 2] = x3; tris[i + 3] = z3;
          tris[i + 4] = x2; tris[i + 5] = z2;
        }
      }
    } else {
      quadTrisWorn(tris, -0.175, -0.45, 0.175, 1.55);        /* shaft */
      tris.push(-0.55, -0.45, 0.55, -0.45, 0, -1.55);    /* head */
    }
    var g = new THREE.Group();
    g.add(paintMesh(tris, 'laneArrow', seed));
    var turned = d === 'left' || d === 'right';
    return finish(g, 'laneArrow', turned ? 2.1 : 1.1, turned ? 2.4 : 3.1);
  }

  /* Manhole cover: one flat iron disc with a lighter rim ring, built
     as a single vertex-colored mesh (center fan plus rim strip) at
     DECAL_Y with the road-paint polygon offset, so it layers with the
     paint without z-fighting. userData.size = {x: 0.8, z: 0.8,
     height: 0}. */
  function manhole() {
    var R1 = 0.30, R2 = 0.40;
    var pos = [], col = [], nrm = [];
    /* Iron tones in LINEAR space — vertex colors are not sRGB-decoded,
       so these read as ~0.16 / 0.21 / 0.29 sRGB: dark cast iron with a
       slightly lighter rim, both darker than the asphalt around them
       (the old 0.16..0.38 values were picked as display tones and
       rendered pale next to the road). */
    var cDark = [0.02, 0.02, 0.022], cMid = [0.035, 0.035, 0.038], cRim = [0.07, 0.07, 0.075];
    function vert(x, z, c) {
      pos.push(x, 0, z); nrm.push(0, 1, 0); col.push(c[0], c[1], c[2]);
    }
    /* center disc + concentric rings + rim, built as non-overlapping
       annuli (same winding throughout) so the cover reads as patterned
       cast iron, not a flat dark blob — no coplanar overlays */
    var SEG2 = 16;
    var RINGS = [[0.07, 0.14, cMid], [0.14, 0.21, cDark],
                 [0.21, R1, cMid], [R1, R2, cRim]];
    for (var i = 0; i < SEG2; i++) {
      var a0 = (i / SEG2) * Math.PI * 2, a1 = ((i + 1) / SEG2) * Math.PI * 2;
      vert(0, 0, cDark);
      vert(Math.cos(a1) * 0.07, Math.sin(a1) * 0.07, cDark);
      vert(Math.cos(a0) * 0.07, Math.sin(a0) * 0.07, cDark);
    }
    for (var g2 = 0; g2 < RINGS.length; g2++) {
      var rIn = RINGS[g2][0], rOut = RINGS[g2][1], cc = RINGS[g2][2];
      for (var k = 0; k < SEG2; k++) {
        var b0 = (k / SEG2) * Math.PI * 2, b1 = ((k + 1) / SEG2) * Math.PI * 2;
        var i0x = Math.cos(b0) * rIn, i0z = Math.sin(b0) * rIn;
        var i1x = Math.cos(b1) * rIn, i1z = Math.sin(b1) * rIn;
        var o0x = Math.cos(b0) * rOut, o0z = Math.sin(b0) * rOut;
        var o1x = Math.cos(b1) * rOut, o1z = Math.sin(b1) * rOut;
        vert(i0x, i0z, cc); vert(i1x, i1z, cc); vert(o1x, o1z, cc);
        vert(i0x, i0z, cc); vert(o1x, o1z, cc); vert(o0x, o0z, cc);
      }
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    var mat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.7, metalness: 0.1,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
    });
    var m = new THREE.Mesh(geo, mat);
    m.position.y = DECAL_Y;
    m.name = 'manhole';
    m.receiveShadow = true;
    var g = new THREE.Group();
    g.add(m);
    return finish(g, 'manhole', R2 * 2, R2 * 2);
  }

  /* ---- deterministic placement from the road graph ---- */

  var CLASS_W = { street: 12, arterial: 16, country: 8, highway: 17, ramp: 6 };
  /* Curb-lane center for right-turn arrows on the multi-lane classes
     (map sec.1: lane centers (2k-1)*1.75; sec.4: arterial and highway
     edge lines at +/-7, so lane 2 spans 3.5..7 and centers at 5.25). */
  var OUTER_LANE = { arterial: 5.25, highway: 5.25 };
  var GAP = 0.3;   /* paint-to-paint clearance along an approach, m */

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function nodeSeed(id) {
    var h = 0;
    for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
    return 7300 + (h >>> 0) % 997;
  }

  /* Placement list for the paint decals, derived read-only from
     RC.data.graph by the exact rule in the header. */
  function intersectionMarkings() {
    var out = [];
    var graph = RC.data && RC.data.graph;
    if (!graph || !graph.nodes || !graph.edges) return out;
    /* Widest incident road width per node (mirrors roads.js nodeWidth:
       the junction patch is a square of that side centered on the
       node, so its half-side is widest / 2). */
    var widest = {};
    for (var e0 = 0; e0 < graph.edges.length; e0++) {
      var ed = graph.edges[e0];
      var w0 = CLASS_W[ed.class] || 12;
      widest[ed.a] = Math.max(widest[ed.a] || 0, w0);
      widest[ed.b] = Math.max(widest[ed.b] || 0, w0);
    }
    var ids = Object.keys(graph.nodes).sort();
    for (var k = 0; k < ids.length; k++) {
      var id = ids[k];
      var n = graph.nodes[id];
      if (!n || n.class !== 'city') continue;
      var inc = [];
      for (var e = 0; e < graph.edges.length; e++) {
        if (graph.edges[e].a === id || graph.edges[e].b === id) inc.push(graph.edges[e]);
      }
      if (inc.length < 3) continue;
      var hs = (widest[id] || 12) / 2;   /* patch half-side here */
      var rng = mulberry32(nodeSeed(id));
      for (var i = 0; i < inc.length; i++) {
        var edge = inc[i];
        if (edge.oneWay === 1 && edge.a === id) continue;
        var otherId = edge.a === id ? edge.b : edge.a;
        var other = graph.nodes[otherId];
        if (!other) continue;
        var dx = other.x - n.x, dz = other.z - n.z;
        var len = Math.sqrt(dx * dx + dz * dz) || 1;
        var ux = dx / len, uz = dz / len;
        var w = CLASS_W[edge.class] || 12;
        /* Paint belongs on the city classes: country, highway and ramp
           approaches have no sidewalks or marked lanes to cross, and a
           zebra there overhangs the narrow surface into the grass. */
        var city = edge.class === 'street' || edge.class === 'arterial';
        var r1 = rng(), r2 = rng(), r3 = rng(), r4 = rng();
        /* r4 seeds the wear pattern of whatever this approach places
           (drawn unconditionally, like r1-r3, so the sequence stays
           stable when a fit guard skips a marking) */
        var seed = 1 + Math.floor(r4 * 997);
        var rotY = Math.atan2(ux, uz);
        /* Box edge along u (hs on the axis-aligned city grid) and the
           far node's box edge; paint stays between them. The inner
           limit also clears the sec.6 stop line at hs + 2 (0.4 deep). */
        var axis = Math.max(Math.abs(ux), Math.abs(uz)) || 1;
        var boundary = hs / axis;
        var farBoundary = ((widest[otherId] || 12) / 2) / axis;
        var innerLimit = Math.max(boundary, hs + 2.2) + GAP;
        var fitLimit = len - farBoundary - GAP;
        var crossOuter = 0, crossPlaced = false;
        if (city && r1 < 0.75) {
          var crossCenter = innerLimit + 1.5;   /* 3 m band */
          crossOuter = crossCenter + 1.5;
          if (crossOuter <= fitLimit) {
            crossPlaced = true;
            out.push({ make: 'crosswalk', args: [w, seed],
              x: n.x + ux * crossCenter, z: n.z + uz * crossCenter, rotY: rotY });
          }
        }
        if (city && r2 < 0.5) {
          /* The arrow may only indicate a maneuver that actually
             leaves this node: classify every other incident edge (a
             one-way edge that ENDS at the node cannot be turned onto)
             by the turn angle from the travel direction -u. */
          var tx = -ux, tz = -uz;               /* travel, toward the node */
          var can = { straight: false, left: false, right: false };
          for (var m2 = 0; m2 < inc.length; m2++) {
            var e2 = inc[m2];
            if (e2 === edge) continue;
            if (e2.oneWay === 1 && e2.b === id) continue;
            var o2 = graph.nodes[e2.a === id ? e2.b : e2.a];
            if (!o2) continue;
            var d2x = o2.x - n.x, d2z = o2.z - n.z;
            var l2 = Math.sqrt(d2x * d2x + d2z * d2z) || 1;
            d2x /= l2; d2z /= l2;
            var cos = tx * d2x + tz * d2z;
            if (cos > 0.5) can.straight = true;
            else if (cos > -0.5) {
              /* right of travel is (-tz, tx), the world.js convention */
              if (d2x * -tz + d2z * tx > 0) can.right = true;
              else can.left = true;
            }
            /* cos <= -0.5 is a U-turn — no arrow indicates that */
          }
          /* r3 prefers straight / left / right and falls back to any
             maneuver that exists, so the arrow never points where no
             road goes; no maneuver leaves the node — no arrow. */
          var dir = null;
          if (r3 < 0.6) dir = can.straight ? 'straight' : can.left ? 'left' : can.right ? 'right' : null;
          else if (r3 < 0.85) dir = can.left ? 'left' : can.right ? 'right' : can.straight ? 'straight' : null;
          else dir = can.right ? 'right' : can.left ? 'left' : can.straight ? 'straight' : null;
          if (dir) {
            /* w/2 + 8, pushed out past the stop line and past this
               approach's crosswalk (arrow half-length 1.55 along u).
               When a crosswalk was placed, world.js draws the stop line
               behind it (0.4 m deep, GAP clear on both sides), so the
               arrow clears that too. */
            var arrowDist = Math.max(w / 2 + 8, innerLimit + 1.55);
            if (crossPlaced) {
              arrowDist = Math.max(arrowDist, crossOuter + GAP + 0.4 + GAP + 1.55);
            }
            if (arrowDist + 1.55 <= fitLimit) {
              /* Right-turn arrows take the curb lane on multi-lane
                 classes; everything else stays in lane 1. */
              var lateral = (dir === 'right' && OUTER_LANE[edge.class]) || 1.75;
              out.push({ make: 'laneArrow', args: [dir, seed],
                x: n.x + ux * arrowDist + uz * lateral,
                z: n.z + uz * arrowDist - ux * lateral, rotY: rotY });
            }
          }
        }
      }
    }
    return out;
  }

  /* Surface maps, unlike the road groups above. Use a transparent material
     on the struck panel. Keep the bright lip below the shaded fold. */
  function damageTexture(seed, wall) {
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    var ctx = canvas.getContext('2d');
    var state = seed | 0;
    function rand() {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    }
    function line(x, y, x2, y2, width, color) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x2, y2);
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    }
    ctx.translate(128, 128);
    ctx.rotate((rand() - 0.5) * 0.42);
    ctx.lineCap = 'round';
    ctx.save();
    ctx.scale(1, wall ? 0.84 : 0.65);
    var shade = ctx.createRadialGradient(0, 0, 5, 0, 0, 114);
    shade.addColorStop(0, '#161518df');
    shade.addColorStop(0.58, wall ? '#29252a32' : '#29252a65');
    shade.addColorStop(1, '#25202400');
    ctx.fillStyle = shade;
    ctx.fillRect(-115, -115, 230, 230);
    ctx.restore();

    if (wall) {
      /* Branches start on the main fissure, beneath the chipped plaster. */
      function crack(x, y, angle, steps) {
        for (var j = steps; j > 0; j--) {
          var a = angle + rand() * 1.45 - 0.725;
          var dx = Math.cos(a) * 10, dy = Math.sin(a) * 10;
          line(x, y + 1, x + dx, y + dy + 1, 1, '#fff3cf88');
          line(x, y, x + dx, y + dy, j * 0.33, '#241c18dc');
          x += dx;
          y += dy;
          if (j === 6) crack(x, y, angle + 0.85, 4);
        }
      }
      for (var i = 0; i < 9; i++) crack(0, 0, (i + rand()) * 0.698, 9 + Math.floor(rand() * 4));
    }

    /* Irregular perimeter, shaded individually along each torn edge. */
    var rim = [];
    for (var n = 0; n < 36; n++) {
      var angle = n * Math.PI / 18;
      var radius = wall ? 30 + rand() * 33 : 71 + 10 * Math.sin(angle * 3) + rand() * 16;
      rim.push([Math.cos(angle) * radius, Math.sin(angle) * radius * 0.62]);
    }
    for (var k = 0; k < rim.length; k++) {
      var p = rim[k], q = rim[(k + 1) % rim.length];
      ctx.beginPath();
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(q[0], q[1]);
      ctx.lineTo(9, -4);
      ctx.closePath();
      ctx.fillStyle = wall ? '#665649bc' : p[1] < 0 ? '#080a1250' : '#deeaff25';
      ctx.fill();
      line(p[0], p[1], q[0], q[1], 0.4 + rand() * 1.7,
        p[1] > 0 ? '#fff6dc80' : '#14121790');
    }
    for (var s = 0; s < (wall ? 430 : 43); s++) {
      var x = (rand() - rand()) * 95, y = (rand() - rand()) * 52;
      var length = wall ? rand() * 3 : (115 - Math.abs(x)) * rand();
      var rise = length * (rand() - 0.5) * 0.24;
      var w = 0.45 + rand() * rand() * 3;
      ctx.globalAlpha = 0.32 + rand() * 0.68;
      line(x - length, y, x + length * 0.2, y + rise, w, '#151619a8');
      line(x - length, y + w, x, y + rise + w, w * 0.65, wall ? '#efd4ac99' : '#ecf5ffbc');
    }
    var map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }

  return {
    dentTexture: function (seed) { return damageTexture(seed, false); },
    impactTexture: function (seed) { return damageTexture(seed, true); },
    driveway: driveway,
    cropField: cropField,
    runwayStrip: runwayStrip,
    parkingLot: parkingLot,
    parkPath: parkPath,
    crosswalk: crosswalk,
    laneArrow: laneArrow,
    manhole: manhole,
    wearAt: wearAt,
    intersectionMarkings: intersectionMarkings
  };
})();
