/* Real Car — layered low hill backdrop.
 *
 * RC.models.backdrop = { hillRidge(length, height), range() }
 *
 * One long low rolling ridge segment: a low green front crest, a middle one
 * and a taller, paler back one, joined into one hillside, so the horizon
 * reads as layered hills instead of one flat fill. Simple low-poly, for the
 * ring of backdrop the world places beyond +/-550 (the station west-edge
 * exception is the world's placement job, not the model's).
 *
 * Axes: meters, +Y up, north = -Z. The ridge RUNS ALONG X at rotation.y = 0
 * (note: nature fence/treeline run along Z — rotate this group to aim it).
 * Origin at ground center: the footprint is centered on X/Z and the base
 * sits at y = 0.
 *
 * length is the extent along X; height is the highest crest (the back
 * layer reaches it exactly), and userData.size.height equals it exactly.
 * The footprint envelope runs from the front foot at +depth/2 to the back
 * foot at -depth/2, which world placement clearances rely on. The foot lines meander in Z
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
 * from the meadow green RIDGE_COLOR toward HAZE_COLOR — the atmosphere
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
 * Distance LOD: hillRidge() returns a THREE.LOD of one mesh each, full
 * material under 150 m and Lambert beyond (a uniform brightness step of max
 * ~8 of 255 inside distance fog, outline unchanged), so world placement
 * (position/rotation on the returned object) works as with a plain group.
 * The crest is not sampled more coarsely far away: that re-shades the flat
 * facets and shows as a pop.
 *
 * The outer country: country() is one coarse mesh beyond the range's last
 * row, low rolling ground under a painted field pattern — meandering field
 * cells with hedgerows on their borders and wooded groups — that dissolves
 * into the horizon colour far out. Its first row is the range's last row
 * vertex for vertex, so the join is seamless. countryHeight(x, z) gives
 * the same rows and roll to the shared ground query, and is 0 inside the
 * boundary and beyond the last row.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.backdrop = (function () {
  'use strict';

  var DEFAULT_LENGTH = 120;
  var DEFAULT_HEIGHT = 10;
  /* Beyond this the cheaper material takes over. */
  var LOD_FAR = 150;
  var DEPTH_PER_HEIGHT = 2.5;
  var MIN_DEPTH = 8;
  var END_TAPER = 0.12;
  var RIDGE_COLOR = 0x637a3e; /* meadow green, nearest layer */
  var HAZE_COLOR = 0x9ec4e4;  /* the atmosphere data's fog colour */
  /* Layers front to back. zc/hd are fractions of the depth (zc = layer
     center, hd = layer half-depth); together they span exactly
     +/- depth/2, the same footprint envelope as the old single ridge.
     h is the crest height fraction (the back layer reaches `height`
     exactly), haze lerps the base colour toward HAZE_COLOR, seg scales
     the segment count (distant layers need fewer), phase offsets the
     deterministic crest profile and shading so layers do not align. */
  var LAYERS = [
    { zc: 0.30, hd: 0.20, h: 0.55, haze: 0.03, seg: 1.00, phase: 0.0 },
    { zc: 0.00, hd: 0.25, h: 0.78, haze: 0.10, seg: 0.80, phase: 1.7 },
    { zc: -0.30, hd: 0.20, h: 1.00, haze: 0.18, seg: 0.60, phase: 3.1 }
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

  /* One layer of the hillside: where its crest line runs and how it is
     coloured. The crest is straight between its samples. */
  function crestLine(length, height, depth, count, layer) {
    var cnt = Math.max(6, Math.round(count * layer.seg));
    var prof = profile(cnt, layer.phase);
    prof[cnt] = prof[0];
    var zc = layer.zc * depth, h = height * layer.h;
    function at(t) {                       /* t: 0..1 along the ridge */
      var i = Math.min(cnt - 1, Math.floor(t * cnt));
      var y = h * THREE.MathUtils.lerp(prof[i], prof[i + 1], t * cnt - i);
      return [length * (t - 0.5), y, zc];
    }
    /* The foot line in Z on one side of the crest (+1 front, -1 back). It
       meanders (fixed phases, front and back differ) so the hills roll down
       into the field instead of ending on a straight line. */
    function foot(t, side) {
      var m = 0.6 + 0.4 * Math.sin((t % 1) * 5.1 + (side > 0 ? 0.8 : 2.1) + layer.phase);
      return [length * (t - 0.5), 0, zc + side * layer.hd * depth * m];
    }
    var steps = [];
    for (var i = 0; i <= cnt; i++) steps.push(i / cnt);
    return {
      at: at, foot: foot, steps: steps, zc: zc, phase: layer.phase,
      color: new THREE.Color(RIDGE_COLOR).lerp(new THREE.Color(HAZE_COLOR), layer.haze)
    };
  }

  /* One hillside: up from the field to the front crest, on from crest to
     crest, and down behind the last one. Nothing dips between the crests,
     so what is walked on is what is seen. Each stretch takes the colour of
     the layer it climbs to, which keeps the layered look. */
  function buildHillside(length, height, depth, count) {
    var lines = LAYERS.map(function (layer) {
      return crestLine(length, height, depth, count, layer);
    });
    var positions = [], colors = [];
    function tri(a, b, c, line) {
      [a, b, c].forEach(function (p) {
        positions.push(p[0], p[1], p[2]);
        /* deterministic shading: two fixed-phase sines of x plus a slight
           crest lightening; channels clamped to 1 */
        var s = 0.90 + 0.07 * Math.sin(p[0] * 0.11 + line.phase) +
                0.05 * Math.sin(p[0] * 0.037 + 2.0 + line.phase * 0.7) +
                0.06 * (p[1] / height);
        colors.push(Math.min(1, line.color.r * s), Math.min(1, line.color.g * s),
          Math.min(1, line.color.b * s));
      });
    }
    /* a strip between two lines, cut wherever either of them bends */
    function strip(steps, near, far, line) {
      for (var i = 1; i < steps.length; i++) {
        var t0 = steps[i - 1], t1 = steps[i];
        var a = near(t0), b = near(t1), c = far(t1), d = far(t0);
        /* fold along the higher diagonal: the lower one would dent it */
        if (a[1] + c[1] >= b[1] + d[1]) { tri(a, b, c, line); tri(a, c, d, line); }
        else { tri(a, b, d, line); tri(b, c, d, line); }
      }
    }
    var first = lines[0], last = lines[lines.length - 1];
    strip(first.steps, function (t) { return first.foot(t, 1); }, first.at, first);
    for (var i = 1; i < lines.length; i++) {
      var steps = lines[i - 1].steps.concat(lines[i].steps)
        .sort(function (a, b) { return a - b; })
        .filter(function (t, k, all) { return k === 0 || t - all[k - 1] > 1e-6; });
      strip(steps, lines[i - 1].at, lines[i].at, lines[i]);
    }
    strip(last.steps, last.at, function (t) { return last.foot(t, -1); }, last);
    [0, 1].forEach(function (t) {          /* the two end faces */
      function base(line) { return [length * (t - 0.5), 0, line.zc]; }
      tri(first.foot(t, 1), first.at(t), base(first), first);
      for (var i = 1; i < lines.length; i++) {
        var a = lines[i - 1], b = lines[i];
        tri(base(a), a.at(t), b.at(t), b);
        tri(base(a), b.at(t), base(b), b);
      }
      tri(base(last), last.at(t), last.foot(t, -1), last);
    });

    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    return geometry;
  }

  /* The ridge as a THREE.LOD: the same hillside at every distance, so the
     silhouette never moves, in a cheaper material when far. Each level owns
     its geometry, because hill-corners bends them in place. */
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
    /* far band material: Lambert keeps vertex colours and flat shading, drops the
       PBR specular term. Measured step vs Standard: max ~8 of 255
       (mean ~2.3) at 150 m inside ~18% fog — see the file header. */
    var materialFar = new THREE.MeshLambertMaterial({
      vertexColors: true,
      flatShading: true,
      side: THREE.DoubleSide
    });
    var lod = new THREE.LOD();
    lod.name = 'hill-ridge';
    var near = buildHillside(length, height, depth, count);
    lod.addLevel(new THREE.Mesh(near, material), 0);
    lod.addLevel(new THREE.Mesh(near.clone(), materialFar), LOD_FAR);
    /* re-center the combined footprint on Z in every band */
    lod.updateMatrixWorld(true);
    var bounds = new THREE.Box3().setFromObject(lod);
    var centerZ = (bounds.min.z + bounds.max.z) / 2;
    lod.traverse(function (o) {
      if (o.isMesh) o.geometry.translate(0, 0, -centerZ);
    });
    return finish(lod, 'hill-ridge');
  }

  /* The high country round the whole map, beyond the ridges: one smooth
     mesh that stands above a low flyer's eye, so that the horizon is hills
     and not the far end of the flat ground. Each row here is a line round
     the map: how far out (m), how high, and how much that height rolls. */
  var RANGE_ROWS = [
    [800, 0, 0], [835, 11, 6], [870, 23, 11], [900, 13, 8], [935, 31, 15],
    [975, 57, 24], [1000, 70, 30], [1035, 48, 20], [1090, 0, 0]
  ];
  var RANGE_STEPS = 512;        /* points round the map, about 14 m apart */
  var RANGE_BETWEEN = 4;        /* mesh rows from one line to the next */
  /* 2 would be a circle; 4 follows the square map out into its corners */
  var SQUARENESS = 4;
  var MEADOW = 0x6f8440, WOOD = 0x2c4124, ROCK = 0x7d7a6c;

  /* smooth deterministic noise in about -1..1, `size` m across */
  function roll(x, z, size, phase) {
    var k = 2 * Math.PI / size;
    return (Math.sin(x * k + phase) * Math.cos(z * k * 1.31 + phase * 2.1) +
      Math.sin((x * 0.62 + z * 0.79) * k * 1.87 + phase * 3.7)) / 2;
  }

  /* line `at` of RANGE_ROWS, whole or between two of them */
  function rangeLine(at) {
    var i = Math.min(Math.floor(at), RANGE_ROWS.length - 2), t = at - i;
    return RANGE_ROWS[i].map(function (v, k) {
      return THREE.MathUtils.lerp(v, RANGE_ROWS[i + 1][k], t);
    });
  }

  /* how many times farther than its line's distance a point lies at angle a:
     the line is a superellipse, out into the corners */
  function stretch(a) {
    return 1 / Math.pow(Math.pow(Math.abs(Math.cos(a)), SQUARENESS) +
      Math.pow(Math.abs(Math.sin(a)), SQUARENESS), 1 / SQUARENESS);
  }

  /* the mesh's point at angle a on a line: summits that differ, and spurs
     and gullies down their slopes */
  function rangePoint(line, a) {
    var out = line[0] * stretch(a), x = Math.cos(a) * out, z = Math.sin(a) * out;
    var y = line[1] + line[2] * (0.7 * roll(x, z, 420, 1.3) +
      0.45 * roll(x, z, 170, 4.2) + 0.25 * roll(x, z, 80, 2.6) +
      0.12 * roll(x, z, 45, 0.9));
    return { x: x, y: Math.max(0, y), z: z, out: out };
  }

  function range() {
    var positions = [], colors = [], index = [];
    var meadow = new THREE.Color(MEADOW), wood = new THREE.Color(WOOD);
    var rock = new THREE.Color(ROCK), haze = new THREE.Color(HAZE_COLOR);
    var colour = new THREE.Color();
    var rows = (RANGE_ROWS.length - 1) * RANGE_BETWEEN + 1;
    for (var r = 0; r < rows; r++) {
      var line = rangeLine(r / RANGE_BETWEEN);
      for (var i = 0; i < RANGE_STEPS; i++) {
        var p = rangePoint(line, 2 * Math.PI * i / RANGE_STEPS);
        var x = p.x, y = p.y, z = p.z, out = p.out;
        positions.push(x, y, z);
        var wooded = THREE.MathUtils.smoothstep(roll(x, z, 230, 5.1) +
          0.7 * roll(x, z, 85, 0.4) + 0.5 * roll(x, z, 40, 3.3), -0.15, 0.2);
        colour.copy(meadow).lerp(wood, wooded)
          .lerp(rock, THREE.MathUtils.smoothstep(y, 65, 100))
          .lerp(haze, 0.14 * THREE.MathUtils.smoothstep(out, 820, 1150));
        colors.push(colour.r, colour.g, colour.b);
        if (r === 0) continue;
        var here = r * RANGE_STEPS + i, next = r * RANGE_STEPS + (i + 1) % RANGE_STEPS;
        var inner = here - RANGE_STEPS, innerNext = next - RANGE_STEPS;
        index.push(inner, next, here, inner, innerNext, next);
      }
    }
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    var mesh = new THREE.Mesh(geometry,
      new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.name = 'hill-range';
    return mesh;
  }

  /* Height of the high-country mesh at (x, z): the same lines, angles and
     roll the mesh is built from, so the shared ground query can stand a
     foot, a wheel or a low flight on the slope that is drawn instead of
     letting it pass through. Cheap: two row evaluations and one lerp, no
     raycast and no allocation. Inside the first row and beyond the last
     the mesh lies on the flat ground, so the height is 0 there. */
  function rangeHeight(x, z) {
    var ax = Math.abs(x), az = Math.abs(z);
    var r = Math.pow(ax * ax * ax * ax + az * az * az * az, 1 / SQUARENESS);
    var last = RANGE_ROWS.length - 1;
    if (!(r > RANGE_ROWS[0][0]) || r >= RANGE_ROWS[last][0]) return 0;
    /* the pair of lines whose distances bracket this radius */
    var i = 0;
    while (i < last - 1 && RANGE_ROWS[i + 1][0] <= r) i++;
    var at = i + (r - RANGE_ROWS[i][0]) / (RANGE_ROWS[i + 1][0] - RANGE_ROWS[i][0]);
    /* the two mesh rows around it (RANGE_BETWEEN rows per line pair) */
    var r0 = Math.floor(at * RANGE_BETWEEN) / RANGE_BETWEEN;
    var r1 = Math.min(last, r0 + 1 / RANGE_BETWEEN);
    /* both rows at this angle */
    var a = Math.atan2(z, x), near = rangeLine(r0), far = rangeLine(r1);
    var A = rangePoint(near, a), B = rangePoint(far, a);
    var f = THREE.MathUtils.clamp((r - near[0]) / (far[0] - near[0]), 0, 1);
    return THREE.MathUtils.lerp(A.y, B.y, f);
  }

  /* The outer country beyond the range: one coarse mesh from the range's
     last row out past the ground plane's far corner. Each row is
     [distance, lift, roll]: the height is lift + roll * (0.5 + 0.5 * noise),
     so the first row lies exactly on the range's last row and every later
     row stays clear above the flat ground plane beneath it. */
  var COUNTRY_ROWS = [
    [1090, 0, 0], [1115, 2.2, 1.2], [1160, 3.0, 2.0], [1240, 3.4, 3.0],
    [1330, 3.5, 4.0], [1430, 3.5, 4.6], [1540, 3.5, 5.0], [1660, 3.5, 5.0],
    [1790, 3.5, 4.6], [1930, 3.5, 4.2], [2080, 3.5, 3.6], [2240, 3.5, 3.0],
    [2420, 3.5, 2.4], [2620, 3.5, 1.8], [2900, 3.5, 1.4]
  ];

  /* the mesh's point at angle a on a country row: the same superellipse
     stretch and angle steps as the range, and a low roll off the row's
     lift, so the first row is the range's last row vertex for vertex */
  function countryPoint(row, a) {
    var out = row[0] * stretch(a), x = Math.cos(a) * out, z = Math.sin(a) * out;
    var noise = 0.62 * roll(x, z, 360, 2.2) + 0.38 * roll(x, z, 160, 5.7);
    return { x: x, y: row[1] + row[2] * (0.5 + 0.5 * noise), z: z, out: out };
  }

  /* The field pattern for the outer country, painted once on a canvas:
     meandering field cells with hedgerows on their borders, wooded
     groups, and the far distance dissolved into the horizon colour.
     World x,z map linearly onto the canvas, so the mesh's UVs are
     (x + COUNTRY_HALF) / (2 * COUNTRY_HALF). Deterministic: fixed-phase
     noise and integer hashes, no Math.random. */
  var COUNTRY_HALF = 2900;       /* m, half the painted square */
  var COUNTRY_TEX = 2048;        /* px, about 2.8 m per texel */
  var FIELD_RGB = [
    [111, 132, 64], [124, 148, 72], [143, 163, 80], [159, 174, 98],
    [176, 168, 106], [138, 122, 82], [95, 122, 56]
  ];
  var FIELD_CELL = 150;          /* m, a field's side before the warp */
  var FIELD_WARP = 24;           /* m, how far the cell grid meanders */
  var FIELD_SKEW = 100;          /* m, the most a field corner strays */

  /* a field corner, shared by the four fields that meet there */
  function fieldCorner(i, j) {
    var h = (Math.imul(i, 668265263) ^ Math.imul(j, 374761393)) >>> 0;
    var x = i * FIELD_CELL, z = j * FIELD_CELL;
    return [x + FIELD_WARP * roll(x, z, 520, 1.1) + FIELD_SKEW * ((h % 101) / 100 - 0.5),
      z + FIELD_WARP * roll(x, z, 520, 4.3) + FIELD_SKEW * (((h >>> 9) % 101) / 100 - 0.5)];
  }

  /* grain in the ground close by, which the painted square is too coarse
     to hold; it fades out where it would only shimmer */
  function grain(shader) {
    shader.vertexShader = 'varying vec2 vCountry;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nvCountry = position.xz;');
    shader.fragmentShader = [
      'varying vec2 vCountry;',
      'float countryDot(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
      'float countryNoise(vec2 p) {',
      '  vec2 i = floor(p), f = fract(p);',
      '  f = f * f * (3.0 - 2.0 * f);',
      '  float near = 1.0 - smoothstep(0.3, 1.0, length(fwidth(p)));',
      '  return near * (mix(mix(countryDot(i), countryDot(i + vec2(1.0, 0.0)), f.x),',
      '    mix(countryDot(i + vec2(0.0, 1.0)), countryDot(i + vec2(1.0, 1.0)), f.x), f.y) - 0.5);',
      '}', ''
    ].join('\n') + shader.fragmentShader.replace('#include <map_fragment>',
      '#include <map_fragment>\ndiffuseColor.rgb *= 1.0 + 0.45 * countryNoise(vCountry / 1.4)' +
      ' + 0.3 * countryNoise(vCountry / 11.0);');
  }

  function countryTexture() {
    var S = COUNTRY_TEX, HALF = COUNTRY_HALF;
    var canvas = document.createElement('canvas');
    canvas.width = S; canvas.height = S;
    var ctx = canvas.getContext('2d');
    function px(x) { return (x + HALF) / (2 * HALF) * S; }
    function py(z) { return (z + HALF) / (2 * HALF) * S; }
    function pr(r) { return r / (2 * HALF) * S; }
    function rgb(c, f) {
      return 'rgb(' + Math.min(255, Math.round(c[0] * f)) + ',' +
        Math.min(255, Math.round(c[1] * f)) + ',' +
        Math.min(255, Math.round(c[2] * f)) + ')';
    }
    ctx.fillStyle = rgb(FIELD_RGB[0], 1);
    ctx.fillRect(0, 0, S, S);
    /* fields: a meandering grid of cells, each its own crop, hedgerows
       stroked along the cell borders (the middle of the map is never
       sampled by the mesh, so it is left unpainted) */
    var n = Math.ceil(2 * HALF / FIELD_CELL);
    for (var i = -n; i <= n; i++) {
      for (var j = -n; j <= n; j++) {
        var mx = (i + 0.5) * FIELD_CELL, mz = (j + 0.5) * FIELD_CELL;
        if (Math.sqrt(mx * mx + mz * mz) < 1050) continue;
        var h = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0;
        ctx.fillStyle = rgb(FIELD_RGB[h % FIELD_RGB.length], 0.92 + 0.16 * ((h >>> 8) % 100) / 100);
        ctx.beginPath();
        [fieldCorner(i, j), fieldCorner(i + 1, j), fieldCorner(i + 1, j + 1), fieldCorner(i, j + 1)]
          .forEach(function (at, c) {
            if (c === 0) ctx.moveTo(px(at[0]), py(at[1])); else ctx.lineTo(px(at[0]), py(at[1]));
          });
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgb(58,77,38)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    }
    /* wooded groups, placed by the same noise that woods the range */
    var WCELL = 260, wn = Math.ceil(2 * HALF / WCELL);
    for (var wi = -wn; wi <= wn; wi++) {
      for (var wj = -wn; wj <= wn; wj++) {
        var gx = wi * WCELL + WCELL / 2, gz = wj * WCELL + WCELL / 2;
        if (Math.sqrt(gx * gx + gz * gz) < 1050) continue;
        var w = THREE.MathUtils.smoothstep(
          roll(gx, gz, 230, 5.1) + 0.7 * roll(gx, gz, 85, 0.4) + 0.5 * roll(gx, gz, 40, 3.3), -0.15, 0.2);
        if (w < 0.35) continue;
        var wh = (Math.imul(wi, 2654435761) ^ Math.imul(wj, 40503)) >>> 0;
        /* a mass of overlapping crowns, not one disc: a couple of broad
           blobs for the body, then many small ones for a ragged edge */
        var blobs = [[0, 0, 45 + wh % 20], [((wh >>> 5) % 60) - 30, ((wh >>> 11) % 60) - 30, 35 + (wh >>> 17) % 25]];
        var count = 6 + wh % 7;
        for (var k = 0; k < count + blobs.length; k++) {
          var ch = (wh + Math.imul(k + 1, 2246822519)) >>> 0;
          var ox, oz, rad;
          if (k < blobs.length) {
            ox = blobs[k][0]; oz = blobs[k][1]; rad = blobs[k][2];
          } else {
            ox = (ch % 260) - 130;
            oz = ((ch >>> 8) % 260) - 130;
            rad = 12 + (ch >>> 16) % 30;
          }
          ctx.fillStyle = ch % 3 === 0 ? 'rgb(58,82,44)' : (ch % 3 === 1 ? 'rgb(44,65,36)' : 'rgb(38,56,32)');
          ctx.beginPath();
          ctx.arc(px(gx + ox), py(gz + oz), pr(rad), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    /* aerial perspective: the far distance dissolves into the horizon
       colour, so the mesh's outer edge joins the sky dome cleanly */
    var grad = ctx.createRadialGradient(S / 2, S / 2, pr(1500), S / 2, S / 2, pr(COUNTRY_HALF));
    grad.addColorStop(0, 'rgba(158,196,228,0)');
    grad.addColorStop(1, 'rgba(158,196,228,0.8)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);
    var texture = new THREE.CanvasTexture(canvas);
    texture.name = 'outer-country';
    texture.flipY = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    var maxAniso = 1;
    if (RC.core && RC.core.renderer && RC.core.renderer.capabilities &&
        typeof RC.core.renderer.capabilities.getMaxAnisotropy === 'function') {
      maxAniso = RC.core.renderer.capabilities.getMaxAnisotropy();
    }
    if (maxAniso > 1) texture.anisotropy = maxAniso;
    return texture;
  }

  /* One coarse mesh for the land beyond the range: low rolling ground
     with fields, hedgerows and woods as far as the view reaches, under
     one painted texture. The first row is the range's last row vertex
     for vertex (same stretch, same angle steps), so the two meshes join
     without a seam. */
  function country() {
    var steps = RANGE_STEPS, rows = COUNTRY_ROWS.length;
    var positions = [], uvs = [], index = [];
    for (var r = 0; r < rows; r++) {
      for (var i = 0; i < steps; i++) {
        var p = countryPoint(COUNTRY_ROWS[r], 2 * Math.PI * i / steps);
        positions.push(p.x, p.y, p.z);
        uvs.push((p.x + COUNTRY_HALF) / (2 * COUNTRY_HALF), (p.z + COUNTRY_HALF) / (2 * COUNTRY_HALF));
      }
    }
    for (var r2 = 1; r2 < rows; r2++) {
      for (var i2 = 0; i2 < steps; i2++) {
        var here = r2 * steps + i2, next = r2 * steps + (i2 + 1) % steps;
        var inner = here - steps, innerNext = next - steps;
        index.push(inner, next, here, inner, innerNext, next);
      }
    }
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    var material = new THREE.MeshLambertMaterial({
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4
    });
    /* the pattern is presentation: headless builds have no canvas */
    if (typeof document !== 'undefined' && document.createElement) {
      material.map = countryTexture();
      material.onBeforeCompile = grain;
    }
    var mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'outer-country';
    return mesh;
  }

  /* Height of the outer country mesh at (x, z): the same rows, stretch
     and roll the mesh is built from, so the shared ground query stands a
     foot on the ground that is drawn. Inside the shared boundary and
     beyond the last row it is the flat ground, so the height is 0. */
  function countryHeight(x, z) {
    var ax = Math.abs(x), az = Math.abs(z);
    var r = Math.pow(ax * ax * ax * ax + az * az * az * az, 1 / SQUARENESS);
    var last = COUNTRY_ROWS.length - 1;
    if (!(r > COUNTRY_ROWS[0][0]) || r >= COUNTRY_ROWS[last][0]) return 0;
    var i = 0;
    while (i < last - 1 && COUNTRY_ROWS[i + 1][0] <= r) i++;
    var a = Math.atan2(z, x);
    var A = countryPoint(COUNTRY_ROWS[i], a), B = countryPoint(COUNTRY_ROWS[i + 1], a);
    var f = THREE.MathUtils.clamp(
      (r - COUNTRY_ROWS[i][0]) / (COUNTRY_ROWS[i + 1][0] - COUNTRY_ROWS[i][0]), 0, 1);
    return THREE.MathUtils.lerp(A.y, B.y, f);
  }

  return { hillRidge: hillRidge, range: range, rangeHeight: rangeHeight,
    country: country, countryHeight: countryHeight };
})();
