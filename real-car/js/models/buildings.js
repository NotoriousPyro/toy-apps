/* Real Car — js/models/buildings.js: the building meshes.
 * Classic script; defines window.RC.models.buildings. Needs
 * js/vendor/three.min.js (window.THREE); works standalone — no other RC
 * file is needed to build the meshes.
 *
 * Conventions: units are meters,
 * +Y up, north = -Z. Every factory returns a NEW object whose origin
 * is at the ground center of the footprint. userData.size = {x, z, height}
 * in meters (footprint along X/Z, wall height along Y), userData.doorSide
 * the side the entrance faces. Orientation rule: each
 * POI building authors its entrance/canopy facing
 * its road at rotation.y = 0, so the
 * world places POI buildings at the map coordinates with no rotation;
 * generic house(variant) keeps the +Z default and the world rotates it
 * via userData.doorSide; vehicles face -Z. Overhangs beyond userData.size
 * are listed in userData.overhang / userData.canopy / userData.strip.
 * MATERIALS ARE CREATED PER CALL — no module-level material caches, so a
 * per-instance tint or dispose must never leak into
 * other instances; geometries may be shared but are per call here too).
 * THREE is only touched inside function bodies, never at top level, so
 * script order never matters. All textures are canvas-generated in this
 * file — no external images (file:// rule). Factories also work with
 * global.THREE set and no document (textures fall back to plain colors).
 *
 * Distance LOD (the same 60/150 m bands
 * as nature, backdrop and world): every factory returns a THREE.LOD with three levels
 * — full detail under 60 m, mid 60-150 m, far beyond 150 m, measured
 * from the placed origin (the same reference nature uses) — which the
 * renderer switches automatically by camera distance, so world and
 * intro placement (position/rotation/userData on the returned object)
 * works exactly as with a plain group. userData is copied from the full
 * level onto the LOD. What each band changes:
 *   full (<60 m):  today's geometry and materials; the wall box face
 *                  groups are merged per material in every band (same
 *                  triangles, same materials, same pixels — fewer draw
 *                  calls only), and each house level's static part meshes
 *                  are merged per material the same way.
 *   mid (60-150 m): the hospital helipad disc is dropped (it faces up from
 *                  the 24.5 m roof and no ground or intro camera ever sees
 *                  it). Everything else is identical, Standard materials.
 *   far (>150 m):  mid's merging plus the cheaper Lambert material for
 *                  every surface (same colors and canvas maps; simplified
 *                  materials faraway), the hospital
 *                  helipad disc (up-facing, never seen from the ground),
 *                  and the hangar's painted strip dashes and threshold
 *                  stripes (grazing-angle ground paint, sub-pixel height
 *                  at 150 m). Everything else stays: doors, window
 *                  panes, chimneys, canopies, columns, signs, door ribs
 *                  and the windsock all measured as VISIBLE pops when
 *                  dropped at the 150 m switch (fixed-camera
 *                  auto-vs-forced readPixels diffs at 1280x720: dropped
 *                  door/panes reached max 149-204 of 255 over hundreds
 *                  of pixels; a dropped chimney changes the roofline,
 *                  which must not happen). Silhouettes (walls,
 *                  roofs, canopies, signs, corner trims, chimneys) stay
 *                  identical in every band.
 * Doors sit on the ground line in every band: the
 * doorstep is a low threshold plate in front of the door slab, not a
 * deep plinth — the old 1 m deep step hid the door's bottom 0.2 m and
 * read as a floating door.
 * Measured (frozen-loop fixed-camera forced-level readPixels diffs at
 * 1280x720 with the game fog/fov, synchronous grabs so nothing moves
 * between them; renderer.info state probes at 390x844): the 60 m switch
 * is pixel-identical (0 differing pixels on house and hospital — the
 * merged groups render the same triangles with the same materials and
 * the helipad is never visible from the ground). The 150 m switch is
 * the Lambert material step inside distance fog: max 14-21 of 255 on
 * house, shop, clinic, blueHouse, station and hospital facades, and
 * max 53 on the hangar's dropped strip paint (faint grazing-angle
 * lines; everything else there stays under 21). Dropping doors, window
 * panes or chimneys instead measured max 149-204 over hundreds of
 * pixels — visible — so they stay in every band. Performance, dense
 * city center at 390x844 (renderer.info render.calls, buildings only):
 * 62 -> 47 calls at C33 north, 76 -> 58 at C33 south, 129 -> 98 at
 * C43 north, 21 -> 15 at C23 north (24-29% fewer, LOD active versus
 * every building forced to full detail); total scene calls 397 -> 382
 * at C33 north. The frame counter reads 59-60 fps both ways on the
 * real-GPU machine — vsync-capped, so the cap, not the LOD, sets the
 * frame rate there; at street level frustum culling already hides most
 * buildings, and the remaining scene cost belongs to world.js (draw distance,
 * occlusion culling). Re-measured with the day cycle
 * active: clear day is the worst case (max 19 on the hospital);
 * evening measures max 12 and night 0 (dimmer sun, denser fog).
 *
 *   hospital()      60 x 50, walls 24 — city hospital, light walls with
 *                   window bands, red roof "H" on a dark helipad circle.
 *                   ER canopy, EMERGENCY sign, doors and driveway apron
 *                   on the +Z face = the Main St side (doorSide '+z'). Canopy overhang in
 *                   userData.canopy.
 *   shop()          12 x 10, walls 5 — corner shop, warm walls, flat roof
 *                   with parapet; shopfront (display window, door,
 *                   striped awning, CORNER SHOP sign face) on -X = the
 *                   2nd Ave side where the Q1 marker sits (doorSide '-x'), plus a second SHOP sign on
 *                   +Z for the South St frontage. Awning overhang in
 *                   userData.overhang.
 *   blueHouse()     14 x 12, walls 6 + gable roof — clearly BLUE walls,
 *                   white corner trim and window frames, front gable,
 *                   door, windows and porch step on -Z = the North St
 *                   side (doorSide '-z'), chimney
 *                   at the back. Porch overhang in userData.overhang.
 *   station()       28 x 22, walls 9 — cream station with roof parapet
 *                   and center block; raised platform deck + canopy on
 *                   +X (faces 1st Ave) with STATION sign and clock above
 *                   it; door on +X under the canopy, opening onto the
 *                   platform deck (doorSide
 *                   '+x'). Canopy in userData.canopy.
 *   airportHangar() 25 x 18, walls 7 — grey hangar with a curved
 *                   half-cylinder roof and a big ribbed door on +Z = the
 *                   apron/runway side (the
 *                   runway is south of the hangar; doorSide '+z'), plus a
 *                   small strip marker in front on +Z (asphalt strip,
 *                   dashed centerline, threshold stripes, windsock);
 *                   strip geometry in userData.strip, outside the
 *                   hangar footprint.
 *   clinic()        18 x 14, walls 7 — white clinic, red cross sign,
 *                   door with small canopy and step on +X = the x=100
 *                   road side (doorSide '+x').
 *                   Canopy overhang in userData.overhang.
 *   house(variant, heightM?) 10-14 x 8-12, walls 5-7 (or the given
 *                   heightM) + pitched roof. The variant (default 0)
 *                   picks wall color, roof color, size, ridge direction
 *                   and chimney. Window grids on all four walls, with the
 *                   door and step on +Z (default; the world rotates the
 *                   house via userData.doorSide).
 *   home(kind, paint?) a family home with porch, eaves and dormers; kind is
 *                   'cottage', 'bungalow', 'farmhouse' or 'ranch', paint 0
 *                   or 1. Its furnished inside is interiors.js.
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};
  var models = RC.models = RC.models || {};

  /* Distance LOD bands, pinned across the LOD tasks : full detail under 60 m, mid 60-150 m,
   * far beyond 150 m, measured from the placed origin. */
  var LOD_MID = 60;
  var LOD_FAR = 150;

  /* Band of the level currently being built. buildingLOD sets it around
   * each level build so the material helpers below pick the right
   * material class without threading a parameter through every call;
   * building is synchronous, so the variable never leaks across calls. */
  var buildingBand = 'full';

  /* Every factory returns a THREE.LOD: three levels at the pinned
   * distances, switched automatically by the renderer from the camera
   * distance to the placed origin. userData is copied from the full
   * level, so placement code sees the same metadata as before. */
  /* one level's geometry, in the materials of that distance */
  function atBand(band, build) {
    buildingBand = band;
    var g = build(band);
    neutralUndersides(g);
    buildingBand = 'full';
    return g;
  }

  function buildingLOD(name, buildLevel) {
    var lod = new THREE.LOD();
    lod.name = name;
    var full = null;
    var bands = [['full', 0], ['mid', LOD_MID], ['far', LOD_FAR]];
    /* where nothing is ever drawn (lan-host/dedicated) nothing is far off */
    (RC.headless ? bands.slice(0, 1) : bands).forEach(function (level) {
      var g = atBand(level[0], buildLevel);
      if (level[0] === 'full') full = g;
      lod.addLevel(g, level[1]);
    });
    for (var key in full.userData) {
      lod.userData[key] = full.userData[key];
    }
    return lod;
  }

  /* ---- shared helpers; THREE is only touched inside these bodies ---- */

  /* Materials are created PER CALL — no module-level
   * material caches, so a per-instance tint or dispose must never leak
   * into other instances. The far band takes the cheaper Lambert
   * material, same color. */
  /* Night wall tint: one shared uniform patched into every building
   * material's fragment shader, so walls follow the day cycle's night
   * weight without per-material bookkeeping. Materials stay per-call —
   * the tint is global environment state like the sun and hemisphere
   * light, not a per-instance color, and daycycle.js drives setNight
   * with the continuous night weight. At weight 0 the multiply is
   * exactly 1.0, so daylight pixels are unchanged; emissive (the lit
   * windows) is added after diffuse and is not touched. The insert
   * sits after <color_fragment>, which follows <map_fragment>, so the
   * tint covers the facade texture and merged vertex colors alike. */
  var NIGHT_WALL = 0.55;
  var nightUniform = { value: 0 };
  /* Dry walls and roofs are never one flat tone: a faint mottle and grain,
     fixed in the town so nothing repeats, and a little less light where a
     wall meets the ground. Only for matte parts (roughness from 0.7), and
     the grain fades out before it could sparkle. Its average is 1, so
     colours hold from one distance band to the next. */
  var SURFACE_NOISE = [
    'varying vec3 vSurf;',
    'float surfHash(vec3 p) {',
    '  p = fract(p * 0.3183099 + 0.1); p *= 17.0;',
    '  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));',
    '}',
    'float surfNoise(vec3 p) {',
    '  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(mix(surfHash(i), surfHash(i + vec3(1,0,0)), f.x),',
    '    mix(surfHash(i + vec3(0,1,0)), surfHash(i + vec3(1,1,0)), f.x), f.y),',
    '    mix(mix(surfHash(i + vec3(0,0,1)), surfHash(i + vec3(1,0,1)), f.x),',
    '    mix(surfHash(i + vec3(0,1,1)), surfHash(i + vec3(1,1,1)), f.x), f.y), f.z) - 0.5;',
    '}', ''].join('\n');
  function surfaceShader(shader) {
    /* not on weak hardware, nor on the cheap far material */
    if (RC.core && RC.core.weak ||
        shader.fragmentShader.indexOf('#include <lights_physical_fragment>') < 0) return;
    shader.vertexShader = 'varying vec3 vSurf;\n' + shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\n\tvSurf = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = SURFACE_NOISE + shader.fragmentShader.replace(
      '#include <lights_physical_fragment>', [
        'if (roughnessFactor > 0.7) {',
        '  float near = 1.0 - smoothstep(0.02, 0.07, length(fwidth(vSurf)));',
        '  diffuseColor.rgb *= 1.0 + 0.13 * surfNoise(vSurf * 1.3) +',
        '    0.2 * near * surfNoise(vSurf * 22.0);',
        '  diffuseColor.rgb *= 0.86 + 0.14 * smoothstep(0.0, 0.9, vSurf.y);',
        '}',
        '#include <lights_physical_fragment>'].join('\n'));
  }

  function tintWalls(shader, scale) {
    surfaceShader(shader);
    shader.uniforms.nightMix = nightUniform;
    shader.fragmentShader = 'uniform float nightMix;\n' +
      shader.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\n\tdiffuseColor.rgb *= mix(1.0, ' +
        scale.toFixed(2) + ', nightMix);');
  }
  function nightShader(shader) {
    tintWalls(shader, NIGHT_WALL);
  }

  /* The pale clinic and terminal need a deeper night tint to match the
     houses. Use a distinct compile hook so Three caches the two shaders
     separately, including for the clinic's far Lambert materials. */
  /* a window lit after dark: its emissive comes up with the night */
  function litShader(shader) {
    nightShader(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= nightMix;');
  }
  function paleWallShader(shader) {
    tintWalls(shader, 0.29);
  }

  function tintPaleBuilding(group) {
    group.traverse(function (o) {
      if (!o.isMesh) return;
      var materials = Array.isArray(o.material) ? o.material : [o.material];
      materials.forEach(function (m) { m.onBeforeCompile = paleWallShader; });
    });
    return group;
  }

  function setNight(k) {
    if (k === nightUniform.value) return;
    nightUniform.value = k;
  }

  function mat(css, roughness) {
    var m;
    if (buildingBand === 'far') {
      m = new THREE.MeshLambertMaterial({ color: css });
    } else {
      m = new THREE.MeshStandardMaterial({
        color: css,
        roughness: roughness === undefined ? 0.82 : roughness,
        metalness: 0.02
      });
    }
    m.onBeforeCompile = nightShader;
    return m;
  }

  /* without shine or reflections, for large surfaces seen from close by */
  function matte(css) {
    var m = new THREE.MeshLambertMaterial({ color: css });
    m.onBeforeCompile = nightShader;
    return m;
  }

  function prep(m) {
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  /* Box whose BOTTOM sits at yBase. */
  function box(w, h, d, material, x, yBase, z) {
    var m = prep(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material));
    m.position.set(x || 0, (yBase || 0) + h / 2, z || 0);
    return m;
  }

  function cyl(r, h, material, x, yBase, z, seg) {
    var m = prep(new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg || 10), material));
    m.position.set(x || 0, (yBase || 0) + h / 2, z || 0);
    return m;
  }

  /* Flat plane facing +Y (ground decals: aprons, runway strips). */
  function groundPlane(w, d, material, x, y, z) {
    var m = prep(new THREE.Mesh(new THREE.PlaneGeometry(w, d), material));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x || 0, y === undefined ? 0.02 : y, z || 0);
    return m;
  }

  /* Vertical plane; faces +Z unless the caller rotates the mesh. */
  function facePlane(w, h, material, x, y, z) {
    var m = prep(new THREE.Mesh(new THREE.PlaneGeometry(w, h), material));
    m.position.set(x || 0, y || 0, z || 0);
    return m;
  }

  function makeCanvas(w, h, draw) {
    if (typeof document === 'undefined') return null;
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    return c;
  }

  /* Pictures that come out the same are painted once and sent to the
     graphics card once: a town full of houses repeats them. A clone keeps
     the shared picture and may tile it its own way. */
  var painted = new Map();
  function shared(key, make) {
    var t = painted.get(key);
    if (t === undefined) painted.set(key, t = make());
    return t && t.clone();
  }

  function texFrom(canvas) {
    var t = new THREE.CanvasTexture(canvas);
    if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  /* Wall material with a tiling window grid. One texture cell is one
   * window bay of ~bay meters; the repeat count follows the face size.
   * Falls back to a plain wall color when there is no document. The far
   * band keeps the same map on the cheaper Lambert material. */
  function facadeMat(faceW, faceH, wallCss, opts) {
    opts = opts || {};
    var bay = opts.bay || 3.5;
    var glass = opts.glassCss || '#3a4a5a';
    var frame = opts.frameCss || 'rgba(255,255,255,0.5)';
    /* 2x2 window cells per texture so panes vary slightly instead of
       repeating identically; each cell still covers one bay. Every pane
       carries a sky band across its top and a wider bright frame, so
       windows still read as glass when the texture minifies at distance
       instead of collapsing into one dark grid tone. */
    var t = shared('facade ' + JSON.stringify([wallCss, glass, frame, opts.finish, opts.trim]), function () {
    var cv = makeCanvas(128, 128, function (g, w, h) {
      var cell = 64;
      for (var cy = 0; cy < 2; cy++) {
        for (var cx = 0; cx < 2; cx++) {
          var ox = cx * cell, oy = cy * cell;
          var shade = ((cx + cy * 2) % 3) * 0.03;
          g.fillStyle = wallCss;
          g.fillRect(ox, oy, cell, cell);
          g.fillStyle = 'rgba(0,0,0,' + (0.08 + shade).toFixed(2) + ')';
          g.fillRect(ox, oy + cell - 4, cell, 4);
          if (opts.finish) {
            /* Fine mortar joints or the shadows of overlapping boards. */
            var brick = opts.finish === 'brick';
            if (brick || opts.finish === 'lap') {
              g.fillStyle = brick ? 'rgba(255,235,203,0.38)' : 'rgba(0,0,0,0.23)';
              for (var y = 0; y < 64; y += brick ? 2 : 4) {
                g.fillRect(ox, oy + y, 64, brick ? 0.6 : 0.75);
                if (brick) {
                  for (var x = y % 4 ? 4 : 0; x < 64; x += 8) g.fillRect(ox + x, oy + y, 0.7, 2);
                }
              }
            }
            g.fillStyle = 'rgba(0,0,0,0.16)';
            g.fillRect(ox + 11, oy + 9, 44, 48);
          }
          g.fillStyle = frame;
          g.fillRect(ox + 11, oy + 7, 42, 46);
          g.fillStyle = glass;
          g.fillRect(ox + 16, oy + 12, 32, 36);
          g.fillStyle = 'rgba(255,255,255,0.16)';
          g.fillRect(ox + 16, oy + 12, 32, 18);
          g.fillStyle = 'rgba(255,255,255,0.30)';
          g.fillRect(ox + 16, oy + 12, 32, 6);
          if (opts.finish) {
            var sky = g.createLinearGradient(0, oy + 12, 0, oy + 48);
            sky.addColorStop(0, '#889eaa');
            sky.addColorStop(0.52, '#455967');
            sky.addColorStop(1, '#26343b');
            g.fillStyle = sky;
            g.fillRect(ox + 16, oy + 12, 32, 36);
            if ((cx + cy) % 2) {
              g.fillStyle = 'rgba(228,221,200,0.36)';
              for (var slat = 0; slat < 6; slat++) g.fillRect(ox + 16, oy + 12 + 1.6 * slat, 32, 1);
            }
            g.fillStyle = 'rgba(0,0,0,0.28)';
            g.fillRect(ox + 16, oy + 12, 32, 3);
            g.fillRect(ox + 16, oy + 15, 2, 33);
            g.fillStyle = frame;
            if (opts.trim === 'sill' || opts.trim === 'sash') {
              g.fillRect(ox + 24, oy + 12, 1.5, 36);
              g.fillRect(ox + 38, oy + 12, 1.5, 36);
            }
            if (opts.trim !== 'sash') g.fillRect(ox + 16, oy + 23, 32, 1.5);
          }
          if (opts.trim) {
            /* Keep the pane footprint aligned with the night lights. */
            g.fillStyle = frame;
            if (opts.trim === 'casement') g.fillRect(ox + 30.75, oy + 12, 2.5, 36);
            if (opts.trim === 'sash') g.fillRect(ox + 16, oy + 28, 32, 2);
            if (opts.trim === 'shutters') {
              g.fillStyle = '#315050';
              g.fillRect(ox + 3, oy + 8, 7, 44);
              g.fillRect(ox + 54, oy + 8, 7, 44);
            }
            g.fillRect(ox + 8, oy + 48, 48, 2);
            g.fillStyle = 'rgba(0,0,0,0.24)';
            g.fillRect(ox + 8, oy + 50, 48, 2);
          }
          if (shade > 0) {
            g.fillStyle = 'rgba(255,255,255,' + (shade * 1.5).toFixed(2) + ')';
            g.fillRect(ox + 16, oy + 12, 32, 36);
          }
        }
      }
    });
    return cv && texFrom(cv);
    });
    if (!t) return mat(wallCss, 0.8);
    t.needsUpdate = true;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    /* half a pattern is one whole window, so the count per wall stays */
    t.repeat.set(Math.max(1, Math.round(faceW / bay)) / 2, Math.max(1, Math.round(faceH / bay)) / 2);
    if (buildingBand === 'far') {
      var mf = new THREE.MeshLambertMaterial({ map: t });
      mf.onBeforeCompile = nightShader;
      return mf;
    }
    var ms = new THREE.MeshStandardMaterial({ map: t, roughness: 0.86, metalness: 0.02 });
    ms.onBeforeCompile = nightShader;
    return ms;
  }

  /* A BoxGeometry draws one call per face group (6). Runs of adjacent
   * faces that share one material object are merged into a single group
   * in every band: same triangles, same materials, same pixels (a convex
   * box only depth-tests against itself), fewer draw calls.
   * materialIndex points at the run's first face, whose array
   * entry is the shared material. */
  function mergeBoxGroups(geo, materials) {
    geo.clearGroups();
    var start = 0;
    for (var face = 1; face <= 6; face += 1) {
      if (face === 6 || materials[face] !== materials[start]) {
        geo.addGroup(start * 6, (face - start) * 6, start);
        start = face;
      }
    }
  }

  /* Merge geometries into one, each transformed by its matrix (positions
   * and normals; uvs when every geometry has them). An item may carry a
   * color, baked into a vertex-color attribute so differently colored
   * parts can share one draw. Returns null when a geometry has no
   * position attribute. */
  function mergeGeometries(items) {
    var positions = [], normals = [], uvs = [], colors = [], roughness = [], indices = [];
    var vTotal = 0;
    var vec = new THREE.Vector3();
    var hasColor = false;
    for (var t = 0; t < items.length; t++) {
      if (items[t].color) hasColor = true;
    }
    for (var t = 0; t < items.length; t++) {
      var geo = items[t].geo, matrix = items[t].matrix;
      var col = items[t].color;
      var pos = geo.attributes.position;
      if (!pos) return null;
      var nor = geo.attributes.normal, uv = geo.attributes.uv;
      var nm = new THREE.Matrix3().getNormalMatrix(matrix);
      for (var i = 0; i < pos.count; i++) {
        vec.fromBufferAttribute(pos, i).applyMatrix4(matrix);
        positions.push(vec.x, vec.y, vec.z);
        if (nor) {
          vec.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
          normals.push(vec.x, vec.y, vec.z);
        }
        if (uv) uvs.push(uv.getX(i), uv.getY(i));
        if (items[t].roughness !== undefined) roughness.push(items[t].roughness);
        if (hasColor) {
          colors.push(col ? col.r : 1, col ? col.g : 1, col ? col.b : 1);
        }
      }
      var idx = geo.index;
      var count = idx ? idx.count : pos.count;
      for (var k = 0; k < count; k++) {
        indices.push((idx ? idx.getX(k) : k) + vTotal);
      }
      vTotal += pos.count;
    }
    if (!positions.length) return null;
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    if (normals.length === positions.length) {
      out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    }
    if (uvs.length === positions.length / 3 * 2) {
      out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    }
    if (hasColor && colors.length === positions.length) {
      out.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    }
    if (roughness.length) {
      out.setAttribute('partRoughness', new THREE.Float32BufferAttribute(roughness, 1));
    }
    out.setIndex(indices);
    return out;
  }

  /* Each triangle belongs to one part. Carry its original roughness
   * alongside vertex color so the roof, door, frames and plain walls
   * share one Standard draw without changing their highlights. */
  function houseGloss(shader) {
    shader.vertexShader = 'attribute float partRoughness; varying float vPartRoughness;\n' +
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n vPartRoughness = partRoughness;');
    shader.fragmentShader = 'varying float vPartRoughness;\n' +
      shader.fragmentShader.replace('#include <roughnessmap_fragment>',
        'float roughnessFactor = vPartRoughness;');
  }

  /* Plain parts share a material per type, metalness and side, as do
   * tinted parts of one picture (onOnePicture). Other textured and the
   * transparent parts retain their material settings.
   * look names everything that shapes the parts: buildings of one look
   * draw the same merged geometry, each with materials of its own.
   * Whoever cuts or bends such a building works on a copy. */
  var looks = new Map();
  function mergeStaticParts(g, look) {
    g.updateMatrixWorld(true);
    var inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
    var groups = {};
    g.traverse(function (o) {
      if (!o.isMesh || Array.isArray(o.material)) return;
      var m = o.material;
      var rough = m.roughness === undefined ? '-' : m.roughness;
      var metal = m.metalness === undefined ? '-' : m.metalness;
      var key, vc = false;
      if (m.transparent || m.map && !m.userData.tinted) {
        key = m.type + '|' + (m.color ? m.color.getHexString() : '-') + '|' + rough + '|' +
          metal + '|' + (m.map ? m.map.uuid : 'nomap') + '|' +
          (m.transparent ? 'T' + m.opacity : 'O') + '|' + m.side;
      } else {
        vc = true;
        key = 'vc|' + m.type + '|' + metal + '|' + m.side + '|' + (m.map ? m.map.uuid : 'nomap');
      }
      if (!groups[key]) groups[key] = { mat: m, meshes: [], vc: vc };
      groups[key].meshes.push(o);
    });
    Object.keys(groups).forEach(function (key, n) {
      var grp = groups[key];
      if (grp.meshes.length < 2) return;
      var of = look && look + '|' + buildingBand + '|' + n;
      var geo = of && looks.get(of);
      var items = !geo && grp.meshes.map(function (o) {
        var item = {
          geo: o.geometry,
          matrix: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)
        };
        if (grp.vc) {
          item.color = o.material.color;
          item.roughness = o.material.roughness;
        }
        return item;
      });
      if (!geo) geo = mergeGeometries(items);
      if (!geo) return;
      if (of) looks.set(of, geo);
      var mat = grp.mat;
      if (grp.vc) {
        if (buildingBand === 'far') {
          mat = new THREE.MeshLambertMaterial({
            vertexColors: true,
            map: grp.mat.map,
            side: grp.mat.side
          });
          mat.onBeforeCompile = nightShader;
        } else {
          mat = new THREE.MeshStandardMaterial({
            vertexColors: true,
            map: grp.mat.map,
            metalness: grp.mat.metalness === undefined ? 0.02 : grp.mat.metalness,
            side: grp.mat.side
          });
          mat.onBeforeCompile = function (shader) {
            houseGloss(shader);
            nightShader(shader);
          };
        }
      }
      g.add(prep(new THREE.Mesh(geo, mat)));
      grp.meshes.forEach(function (o) {
        if (o.parent) o.parent.remove(o);
        if (o.geometry && o.geometry.dispose) o.geometry.dispose();
      });
    });
  }

  /* Building box: the four walls get the window facade, top and bottom
   * stay plain (the roof covers the top). Material order is
   * +x, -x, +y, -y, +z, -z; the x faces are d wide, the z faces w wide.
   * opts.plainFaces lists faces ('+x','-x','+z','-z') that carry explicit
   * door/window features: those stay plain wall so the tiling facade
   * windows do not double up behind the featured panes. */
  function buildingBox(w, h, d, wallCss, opts) {
    opts = opts || {};
    var plainFaces = opts.plainFaces || {};
    var sideX = facadeMat(d, h, wallCss, opts);
    var sideZ = facadeMat(w, h, wallCss, opts);
    var plain = mat(wallCss, 0.8);
    var materials = [
      plainFaces['+x'] ? plain : sideX,
      plainFaces['-x'] ? plain : sideX,
      plain,
      plain,
      plainFaces['+z'] ? plain : sideZ,
      plainFaces['-z'] ? plain : sideZ
    ];
    var geo = new THREE.BoxGeometry(w, h, d);
    mergeBoxGroups(geo, materials);
    var m = prep(new THREE.Mesh(geo, materials));
    m.position.y = h / 2;
    return m;
  }

  /* Sign board material: canvas text on a colored board. The far band
   * keeps the same map on the cheaper Lambert material. */
  function signMat(text, bgCss, fgCss) {
    var cv = makeCanvas(256, 64, function (g, w, h) {
      g.fillStyle = bgCss;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = fgCss;
      g.lineWidth = 4;
      g.strokeRect(2, 2, w - 4, h - 4);
      g.fillStyle = fgCss;
      g.font = 'bold ' + Math.floor(h * 0.52) + 'px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, w / 2, h / 2 + h * 0.04);
    });
    if (!cv) return mat(bgCss, 0.6);
    if (buildingBand === 'far') {
      return new THREE.MeshLambertMaterial({ map: texFrom(cv) });
    }
    return new THREE.MeshStandardMaterial({ map: texFrom(cv), roughness: 0.6, metalness: 0.02 });
  }

  /* Gable roof: triangular prism with a slight overhang. Ridge runs
   * along Z, or along X when alongX is set. Caller sets position.y. */
  function gableRoof(w, d, rise, material, alongX) {
    var span = alongX ? d : w;
    var len = alongX ? w : d;
    var shape = new THREE.Shape();
    shape.moveTo(-span / 2 - 0.3, 0);
    shape.lineTo(span / 2 + 0.3, 0);
    shape.lineTo(0, rise);
    shape.lineTo(-span / 2 - 0.3, 0);
    var geo = new THREE.ExtrudeGeometry(shape, { depth: len + 0.6, bevelEnabled: false });
    geo.translate(0, 0, -(len + 0.6) / 2);
    var m = prep(new THREE.Mesh(geo, material));
    if (alongX) m.rotation.y = Math.PI / 2;
    return m;
  }

  /* Door slab on a face. side is '+z', '-z', '+x' or '-x'; faceW/faceD
   * are the building footprint, off shifts the door along the face. */
  function door(w, h, css, side, faceW, faceD, off) {
    var t = 0.12;
    off = off || 0;
    if (side === '+z' || side === '-z') {
      return box(w, h, t, mat(css, 0.5), off, 0, (side === '+z' ? 1 : -1) * (faceD / 2 + t / 2));
    }
    return box(t, h, w, mat(css, 0.5), (side === '+x' ? 1 : -1) * (faceW / 2 + t / 2), 0, off);
  }

  /* Framed window on a face: light frame slab with a dark pane in front. */
  function windowPane(w, h, side, faceW, faceD, off, yBase, frameCss) {
    var g = new THREE.Group();
    var t1 = 0.08;
    var t2 = 0.14;
    function slab(ww, hh, tt, css, out) {
      if (side === '+z' || side === '-z') {
        return box(ww, hh, tt, mat(css, 0.4), off || 0, yBase, (side === '+z' ? 1 : -1) * (faceD / 2 + out));
      }
      return box(tt, hh, ww, mat(css, 0.4), (side === '+x' ? 1 : -1) * (faceW / 2 + out), yBase, off || 0);
    }
    g.add(slab(w + 0.24, h + 0.24, t1, frameCss || '#f0ece0', t1 / 2));
    g.add(slab(w, h, t2, '#3a4a5a', t1 + t2 / 2 - 0.02));
    return g;
  }

  /* ---- the factories ---- */

  function hospital() {
    return buildingLOD('hospital', hospitalLevel);
  }

  /* Lamps that follow the night weight of the walls: dark by day, and no
   * light source in the scene, so they cost no more than any material. */
  function lampShader(shader) {
    nightShader(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= nightMix;');
  }

  function lampMat(material, css, intensity, map) {
    material.emissive.set(css);
    material.emissiveIntensity = intensity;
    if (map) material.emissiveMap = map;
    material.onBeforeCompile = lampShader;
    return material;
  }

  function glowShader(shader) {
    shader.uniforms.nightMix = nightUniform;
    shader.fragmentShader = 'uniform float nightMix;\n' +
      shader.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\n\tdiffuseColor.a *= nightMix;');
  }

  /* The light under the emergency canopy: lamp panels in its ceiling, what
   * they throw on ceiling, wall and driveway, and the lit glass doors. */
  function canopyLight(g, faceZ, depth, ceiling) {
    [-8, 0, 8].forEach(function (x) {
      var panel = box(3.2, 0.08, 1.2, mat('#e6e9e8', 0.5),
        x, ceiling - 0.08, faceZ + depth / 2);
      panel.material.emissive.set('#fff3de');
      panel.material.emissiveIntensity = 1.2;
      panel.castShadow = false;
      g.add(panel);
    });
    var fall = makeCanvas(128, 128, function (c, w, h) {
      var grad = c.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
      for (var i = 0; i <= 8; i++) {
        var far = i / 8;
        grad.addColorStop(far, 'rgba(255, 232, 190, ' +
          (0.5 * Math.pow(1 - far * far, 1.5)).toFixed(3) + ')');
      }
      c.fillStyle = grad;
      c.fillRect(0, 0, w, h);
    });
    if (!fall) return;
    var glow = new THREE.MeshBasicMaterial({
      map: texFrom(fall), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
    });
    glow.onBeforeCompile = glowShader;
    var ground = groundPlane(34, 26, glow, 0, 0.06, faceZ + depth / 2);
    var roof = facePlane(26, depth, glow, 0, ceiling - 0.02, faceZ + depth / 2);
    roof.rotation.x = Math.PI / 2;
    /* brightest under the ceiling, so the wall takes the lower half */
    var wall = facePlane(30, ceiling, glow, 0, ceiling / 2, faceZ + 0.05);
    wall.userData.lightOverlay = true;
    var uv = wall.geometry.attributes.uv;
    for (var i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 0.5);
    [ground, roof, wall].forEach(function (m) {
      m.castShadow = m.receiveShadow = false;
      g.add(m);
    });
  }

  /* Keep the opening on the original wall line. Only the ground storey
     on +Z recedes, so the upper windows keep their scale and spacing. */
  function emergencyEntrance(g, shell, width, face, depth) {
    var pos = shell.geometry.attributes.position, uv = shell.geometry.attributes.uv;
    for (var i = 0; i < pos.count; i++) {
      if (shell.geometry.attributes.normal.getZ(i) > 0 && uv.getY(i) === 0) {
        pos.setY(i, 4 - shell.position.y);
        uv.setY(i, 4 / (2 * shell.position.y));
      }
    }
    var outside = new THREE.Group(), lobby = new THREE.Group();
    var pale = mat('#dfded7'), stone = mat('#8a9395'), dark = mat('#273842');
    var red = mat('#a9202b'), steel = mat('#afbabb', 0.4), blue = mat('#246278');
    var wood = mat('#b98153'), white = mat('#f3f3e9');
    function part(w, h, d, material, x, y, z) {
      outside.add(box(w, h, d, material, x, y, face + z));
    }
    function inside(w, h, d, material, x, y, z) {
      lobby.add(box(w, h, d, material, x, y, face + z));
    }
    /* The waiting area and registration counter sit behind sliding panes.
       Keep the centre aisle and the entire forecourt free for the cot. */
    /* the back wall, open in the middle to the stairs */
    [-1, 1].forEach(function (s) { inside(7.6, 4, 0.2, pale, s * 5.2, 0, -5.8); });
    inside(2.8, 1.1, 0.2, pale, 0, 2.9, -5.8);
    inside(18, 0.08, 5.85, stone, 0, -0.07, -2.9);
    for (var tile = -8; tile <= 8; tile++) {
      inside(0.012, 0.003, 5.6, pale, tile, 0.01, -2.85);
    }
    for (var row = 1; row <= 5; row++) {
      inside(17.6, 0.003, 0.012, pale, 0, 0.01, -row);
    }
    var fluorescent = new THREE.MeshBasicMaterial({ color: 0xfffef5 });
    [-6, -3, 0, 3, 6].forEach(function (x) {
      g.add(box(1.5, 0.04, 0.55, fluorescent, x, 3.85, face - 3));
    });
    inside(17.6, 0.1, 5.7, white, 0, 3.9, -2.91);
    inside(5.5, 3, 0.12, blue, -5.9, 0, -5.63);
    inside(4.4, 1.04, 0.85, wood, -6.15, 0, -3.45);
    inside(4.6, 0.09, 1, white, -6.15, 1.04, -3.45);
    inside(4.4, 0.13, 0.04, dark, -6.15, 0, -3.012);
    [-7.35, -5.15].forEach(function (x) {
      inside(0.08, 0.34, 0.09, dark, x, 1.1, -3.58);
      inside(0.57, 0.34, 0.06, dark, x, 1.26, -3.55);
      inside(0.54, 0.30, 0.01, blue, x, 1.28, -3.585);
      inside(0.46, 0.025, 0.17, dark, x, 1.13, -3.77);
      inside(0.54, 0.1, 0.49, blue, x, 0.48, -4.43);
      inside(0.54, 0.52, 0.09, blue, x, 0.5, -4.65);
      inside(0.18, 0.48, 0.18, dark, x, 0, -4.43);
      inside(0.49, 0.06, 0.45, dark, x, 0, -4.43);
    });
    for (var j = 0; j < 5; j++) {
      var seat = 3.9 + j * 0.87;
      inside(0.74, 0.11, 0.59, blue, seat, 0.44, -3.2);
      inside(0.74, 0.58, 0.10, blue, seat, 0.52, -3.48);
      inside(0.32, 0.44, 0.48, dark, seat, 0, -3.2);
    }
    inside(3, 0.14, 0.24, dark, 0, 2.86, -5.8);
    [-1, 1].forEach(function (s) {
      var leaf = new THREE.Group();
      leaf.add(box(1.36, 2.84, 0.08, stone, 0, 0, 0));
      leaf.add(box(0.35, 0.69, 0.11, dark, -s * 0.3, 1.34, 0));
      leaf.position.set(s * 0.69, 0, face - 5.65);
      leaf.userData.stairDoor = s;
      leaf.children.forEach(function (part) { part.userData.slidingPane = true; });
      g.add(leaf);
      inside(0.2, 4, 5.7, pale, s * 8.9, 0, -2.95);
      var wing = width / 2 - 8.8;
      part(wing, 4, 0.25, pale, s * (8.8 + wing / 2), 0, -0.125);
      part(wing + 0.08, 0.48, 0.2, stone, s * (8.84 + wing / 2), 0, -0.02);
      part(0.16, 0.48, 6, stone, s * width / 2, 0, -3);
      part(0.38, 4, 0.44, pale, s * 8.85, 0, -0.1);
      for (var bay = 0; bay < 5; bay++) {
        var x = s * (11 + bay * 4);
        part(2.9, 2.3, 0.12, dark, x, 0.88, 0.01);
        part(2.65, 2.06, 0.08, mat('#456377'), x, 1, 0.05);
        part(0.065, 2.1, 0.08, steel, x, 1, 0.09);
        part(2.98, 0.12, 0.28, stone, x, 0.81, 0.06);
      }
      /* Deep returns at the two sides of the entrance. */
      part(0.58, 4.04, 1.4, pale, 3.62 * s, 0, -0.58);
      part(0.62, 0.62, 1.45, stone, 3.62 * s, 0, -0.58);
      part(4.96, 0.7, 0.5, stone, 6.36 * s, 0, -0.20);
      part(4.96, 0.85, 0.5, dark, 6.36 * s, 3.15, -0.2);
      for (var n = 0; n <= 3; n++) part(0.1, 2.45, 0.28, dark, (3.94 + n * 1.60) * s, 0.7, -0.14);
      part(4.96, 0.08, 0.24, dark, 6.36 * s, 2.54, -0.14);
    });
    part(6.72, 1.02, 1.42, dark, 0, 3, -0.57);
    part(26, 1.5, 0.14, dark, 0, 4, 0.075);
    for (var mullion = -6; mullion <= 6; mullion++) {
      part(0.06, 1.45, 0.12, stone, 2 * mullion, 4.05, 0.16);
    }
    part(26, 0.12, 0.5, steel, 0, 3.95, 0.03);
    part(6.7, 0.16, 0.25, steel, 0, 2.84, -1.05);
    part(0.41, 0.09, 0.14, dark, 0, 2.88, -0.89);
    part(6.7, 0.09, 0.21, dark, 0, 2.36, -1.04);
    var glass = mat('#78b7ca', 0.2);
    glass.transparent = true;
    glass.side = THREE.DoubleSide;
    glass.forceSinglePass = true;
    glass.opacity = 0.22;
    glass.depthWrite = false;
    var panes = new THREE.Group();
    [-1, 1].forEach(function (s) {
      function panel(frame, glazing, centre, w, z) {
        [-1, 1].forEach(function (edge) {
          frame.add(box(0.07, 2.85, 0.1, dark, centre + edge * (w / 2 - 0.035), 0, z));
        });
        frame.add(box(w, 0.2, 0.1, steel, centre, 0, z));
        frame.add(box(w, 0.11, 0.1, red, centre, 1.13, z));
        frame.add(box(w, 0.035, 0.1, white, centre, 1.28, z));
        glazing.add(facePlane(w, 2.85, glass, centre, 1.425, z));
      }
      panel(outside, panes, s * 2.425, 1.85, face - 1.17);
      var leaf = new THREE.Group();
      panel(leaf, leaf, s * 0.75, 1.5, face - 1.02);
      mergeStaticParts(leaf);
      leaf.userData.slide = s * 1.58;
      leaf.children.forEach(function (mesh) { mesh.userData.slidingPane = true; });
      g.add(leaf);
      panes.add(facePlane(4.96, 2.45, glass, s * 6.36, 1.925, face - 0.18));
    });
    mergeStaticParts(panes);
    panes.children[0].castShadow = false;
    g.add(panes);

    /* The canopy stands apart from the wall, in pieces that break one by
       one (models/canopy-parts.js): each half of the roof, each column,
       the sign, and the lamps that hang from the middle. */
    var canopy = {};
    function piece(name) {
      if (!canopy[name]) {
        canopy[name] = new THREE.Group();
        canopy[name].userData.canopyPart = name;
      }
      return canopy[name];
    }
    function on(name, w, h, d, material, x, y, z) {
      piece(name).add(box(w, h, d, material, x, y, face + z));
    }
    [-1, 1].forEach(function (s) {
      var half = s < 0 ? 'roofL' : 'roofR';
      on(half, 13, 0.5, depth, stone, s * 6.5, 5.5, depth / 2);
      on(half, 13.05, 1.28, 0.26, red, s * 6.525, 5.47, depth - 0.12);
      on(half, 13.07, 0.09, 0.32, steel, s * 6.535, 6.75, depth - 0.12);
      on(half, 0.17, 1.28, depth, red, s * 12.96, 5.47, depth / 2);
      [1, depth - 1].forEach(function (z, k) {
        var column = piece('column' + ((s < 0 ? 0 : 2) + k));
        column.add(cyl(0.35, 5.5, pale, s * 11, 0, face + z, 12));
        column.add(cyl(0.36, 0.8, dark, s * 11, 0, face + z, 12));
        column.add(cyl(0.36, 0.18, red, s * 11, 1.06, face + z, 12));
      });
    });
    /* Painted lane edges leave a clear crossing to the sliding doors. */
    [-1, 1].forEach(function (s) {
      part(8.5, 0.005, 0.12, white, 8.5 * s, 0.05, 2.35);
      part(0.12, 0.005, 4.6, white, 9.7 * s, 0.05, 4.65);
    });
    for (var stripe = 0; stripe < 9; stripe++) {
      part(4.4, 0.005, 0.34, white, 0, 0.05, 0.45 + stripe * 0.78);
    }
    mergeStaticParts(outside);
    neutralUndersides(outside);
    mergeStaticParts(lobby);
    /* A constant diffuse contribution from the lobby's fluorescent lights. */
    lobby.children[0].material.onBeforeCompile = function (shader) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <output_fragment>',
        'outgoingLight += diffuseColor.rgb * vec3(0.55, 0.52, 0.45);\n#include <output_fragment>');
    };
    g.add(outside, lobby);
    var sign = signMat('EMERGENCY', '#b21727', '#ffffff');
    if (sign.map) lampMat(sign, '#ffffff', 0.95, sign.map);
    var reception = signMat('RECEPTION', '#155468', '#ffffff');
    if (reception.map) lampMat(reception, '#ffffff', 0.85, reception.map);
    piece('sign').add(facePlane(8.1, 1.24, sign, 0, 6.11, face + depth + 0.03));
    g.add(facePlane(5.6, 0.83, sign, 0, 3.51, face + 0.16));
    g.add(facePlane(3.6, 0.63, reception, -6.36, 3.55, face + 0.07));
    g.add(facePlane(3.6, 0.63, reception, -5.9, 2.4, face - 5.55));
    g.add(facePlane(2.8, 0.52, signMat('TREATMENT', '#155468', '#ffffff'), 0, 3.3, face - 5.68));
    canopyLight(piece('lamps'), face, depth, 5.5);
    Object.keys(canopy).forEach(function (name) {
      var group = canopy[name];
      if (name !== 'lamps' && name !== 'sign') {
        mergeStaticParts(group);
        neutralUndersides(group);
      }
      group.traverse(function (o) { o.userData.canopy = true; });
      g.add(group);
    });
  }

  function hospitalLevel(band) {
    var g = new THREE.Group();
    g.name = 'hospital';
    var W = 60, D = 50, H = 24;
    var shell = buildingBox(W, H, D, '#e8e4da', { bay: 4 });
    g.add(shell);
    /* the plinth, a band round the walls: inside there are floors */
    var plinth = mat('#ada99f', 0.85);
    g.add(box(W + 0.16, 0.48, 0.16, plinth, 0, 0, -D / 2));
    [-1, 1].forEach(function (s) { g.add(box(0.16, 0.48, D - 5.92, plinth, s * W / 2, 0, -3)); });
    g.add(box(W + 0.6, 0.5, D + 0.6, mat('#b8b4a8', 0.8), 0, H, 0));
    /* red roof H on a dark helipad circle — full band only: the disc
     * faces up from the 24.5 m roof and no ground or intro camera (all
     * below roof height) ever sees it, so dropping it past 60 m cannot
     * pop. */
    if (band === 'full') {
      var hCv = makeCanvas(256, 256, function (c, w, h) {
        c.fillStyle = '#3a3a3a';
        c.beginPath();
        c.arc(w / 2, h / 2, w * 0.48, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#d94f3d';
        c.fillRect(w * 0.28, h * 0.18, w * 0.14, h * 0.64);
        c.fillRect(w * 0.58, h * 0.18, w * 0.14, h * 0.64);
        c.fillRect(w * 0.28, h * 0.43, w * 0.44, h * 0.14);
      });
      if (hCv) {
        var hm = new THREE.MeshStandardMaterial({
          map: texFrom(hCv), roughness: 0.7, metalness: 0.02, transparent: true
        });
        var hp = facePlane(18, 18, hm, 0, H + 0.56, 0);
        hp.rotation.x = -Math.PI / 2;
        g.add(hp);
      }
    }
    /* ER canopy, sign, doors and driveway apron on the +Z face (Main St side) */
    var cd = 9;
    emergencyEntrance(g, shell, W, D / 2, cd);
    /* The shared driveway decal runs all the way to the building at
       3 cm. Pave over it up to the sidewalk, below the light spill. */
    var paving = mat('#62646a', 0.95);
    if (RC.textures && RC.textures.asphalt && typeof document !== 'undefined') {
      paving.map = RC.textures.asphalt();
      if (paving.map) {
        paving.map.repeat.set(3.25, 2.75);
        paving.color.set('#d0d1d2');
      }
    }
    g.add(groundPlane(26, 22, paving, 0, 0.045, D / 2 + 11));
    g.userData.size = { x: W, z: D, height: H };
    g.userData.doorSide = '+z';
    g.userData.canopy = { side: '+z', depth: cd };
    /* At bumper height the jambs are 6.62 m apart. The front of the
       sliding frame is 97 cm behind the wall, the plinth 8 cm proud. */
    g.userData.recess = { halfWidth: 3.31, depth: 0.97, plinth: 0.08 };
    return g;
  }

  function shop() {
    return buildingLOD('shop', shopLevel);
  }

  function shopLevel(band) {
    var g = new THREE.Group();
    g.name = 'shop';
    /* Authored with the entrance on +z; placements.js turns the building
       (-pi/2) so the door still faces 2nd Ave and the world footprint and
       every sign stay exactly where they were. W x D here is 10 x 12. */
    var W = 10, D = 12, H = 5, T = 0.3, GROUND = 3.7, FLOOR = 0.08;
    var css = '#d9b48a', plain = mat(css, 0.8);
    var glass = new THREE.MeshStandardMaterial({ color: '#7fa0b4', roughness: 0.08,
      metalness: 0.4, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide,
      forceSinglePass: true });
    /* ground floor: hollow walls with a real door and shopfront window */
    /* Side and back walls face out only: the room brings its own, and an inner
       side here would still stand across a hole rammed through the wall. */
    [[D, -Math.PI / 2, -W / 2, 0], [D, Math.PI / 2, W / 2, 0], [W, Math.PI, 0, -D / 2]].forEach(function (w) {
      var skin = facePlane(w[0], GROUND, plain, w[2], GROUND / 2, w[3]);
      skin.rotation.y = w[1];
      g.add(skin);
    });
    /* front (+z): stall riser under the window, wall between window and
       door, wall right of the door, lintel over the door */
    g.add(box(5.0, 1.0, T, plain, -2.2, 0, D / 2 - T / 2));
    g.add(box(5.0, GROUND - 3.2, T, plain, -2.2, 3.2, D / 2 - T / 2));
    g.add(box(2.02, GROUND, T, plain, 1.31, 0, D / 2 - T / 2));
    g.add(box(1.72, GROUND, T, plain, 4.14, 0, D / 2 - T / 2));
    g.add(box(0.96, GROUND - 2.16, T, plain, 2.8, 2.16, D / 2 - T / 2));
    /* the shopfront window: glass both ways near the outer face; the pale
       frame, stall riser and glazing bars are commercial-detail's */
    g.add(box(5.0, 2.2, 0.03, glass, -2.2, 1.0, D / 2 - 0.02));
    /* floor and ceiling of the room */
    g.add(box(W - 2 * T, FLOOR, D - 2 * T, mat('#e8e4da', 0.8), 0, 0, 0));
    g.add(box(W - 2 * T, 0.08, D - 2 * T, mat('#e8e4da', 0.8), 0, GROUND - 0.08, 0));
    /* upper band and roof, as before */
    g.add(box(W, H - GROUND, D, plain, 0, GROUND, 0));
    g.add(box(W + 0.4, 0.6, D + 0.4, mat('#b89a72', 0.8), 0, H, 0));
    /* the awning over the shopfront */
    var aw = box(7.5, 0.12, 2, mat('#c94f4f', 0.6), -1.6, 3.1, D / 2 + 0.9);
    aw.rotation.x = 0.3;
    g.add(aw);
    var s1 = facePlane(9, 1.6, signMat('CORNER SHOP', '#2f5d3a', '#f5f0e0'), 0, 4.1, D / 2 + 0.07);
    g.add(s1);
    /* second sign on the South St frontage (local +x) */
    var s2 = facePlane(6, 1.4, signMat('SHOP', '#2f5d3a', '#f5f0e0'), W / 2 + 0.07, 3.6, 0);
    s2.rotation.y = Math.PI / 2;
    g.add(s2);
    /* the way in: a hinged leaf in the front wall, and the room behind it */
    var plan = { commercial: true, floorY: FLOOR, front: { x: 2.8, z: D / 2 }, stairs: null, doors: [],
      windows: [[-2.2, D / 2, 5.0, 2.2, 1.0]],
      outline: [[-W / 2, D / 2], [W / 2, D / 2], [W / 2, -D / 2], [-W / 2, -D / 2]] };
    var kit = RC.models.buildings && RC.models.buildings.kit;
    if (kit) {
      var hinge = kit.door(plan, { trim: '#f0ece0', door: '#4a3a2a', plain: true }, null, band,
        function (w, h, d, material, x, y, z) { g.add(kit.box(w, h, d, material, x, y, z)); });
      g.add(hinge);
    }
    g.userData.size = { x: W, z: D, height: H };
    g.userData.doorSide = '+z';
    g.userData.overhang = { awning: 1.9 };
    g.userData.construction = { walls: 'masonry', windows: 'shopfront', doors: 'timber' };
    g.userData.premises = {
      trade: 'CORNER SHOP',
      plan: plan,
      jambs: [
        { x0: -W / 2, x1: -W / 2 + T, z0: -D / 2, z1: D / 2 },
        { x0: W / 2 - T, x1: W / 2, z0: -D / 2, z1: D / 2 },
        { x0: -W / 2 + T, x1: W / 2 - T, z0: -D / 2, z1: -D / 2 + T },
        { x0: -W / 2 + T, x1: 0.3, z0: D / 2 - T, z1: D / 2 },
        { x0: 0.3, x1: 2.32, z0: D / 2 - T, z1: D / 2 },
        { x0: 3.28, x1: W / 2, z0: D / 2 - T, z1: D / 2 }
      ],
      room: { x0: -W / 2 + T, x1: W / 2 - T, z0: -D / 2 + T, z1: D / 2 - T,
        height: GROUND - 0.08 - FLOOR, corner: 0 }
    };
    return g;
  }

  /* a walk-in house: models/blue-house-interior.js */
  function blueHouse() {
    return RC.models.blueHouse();
  }

  function station() {
    return buildingLOD('station', stationLevel);
  }

  function stationLevel(band) {
    var g = new THREE.Group();
    g.name = 'station';
    var W = 28, D = 22, H = 9;
    g.add(buildingBox(W, H, D, '#d8c8a8', { bay: 3.5 }));
    g.add(box(W + 0.6, 0.5, D + 0.6, mat('#8a7a5a', 0.8), 0, H, 0));
    g.add(box(10, 2.5, 8, mat('#d8c8a8', 0.8), 0, H + 0.5, 0));
    g.add(box(10.2, 0.4, 8.2, mat('#8a7a5a', 0.8), 0, H + 3, 0));
    /* platform deck + canopy on +X (faces the road) */
    var cw = 5;
    g.add(box(cw, 0.3, D - 4, mat('#c8c4b8', 0.8), W / 2 + cw / 2, 0, 0));
    var sm = facePlane(8, 1.4, signMat('STATION', '#2f3a5a', '#f5f0e0'), W / 2 + 0.07, 5.7, 0);
    sm.rotation.y = Math.PI / 2;
    g.add(sm);
    /* clock above the canopy */
    var cCv = makeCanvas(128, 128, function (c, w, h) {
      c.fillStyle = '#f5f0e0';
      c.beginPath();
      c.arc(w / 2, h / 2, w * 0.46, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#2a2a2a';
      c.lineWidth = 6;
      c.stroke();
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(w / 2, h / 2);
      c.lineTo(w / 2, h * 0.22);
      c.stroke();
      c.beginPath();
      c.moveTo(w / 2, h / 2);
      c.lineTo(w * 0.72, h * 0.6);
      c.stroke();
    });
    if (cCv) {
      var cm;
      if (buildingBand === 'far') {
        cm = new THREE.MeshLambertMaterial({ map: texFrom(cCv), transparent: true });
      } else {
        cm = new THREE.MeshStandardMaterial({
          map: texFrom(cCv), roughness: 0.6, metalness: 0.02, transparent: true
        });
      }
      var cp = facePlane(2.2, 2.2, cm, W / 2 + 0.07, 7.7, 0);
      cp.rotation.y = Math.PI / 2;
      g.add(cp);
    }
    /* door on +X under the canopy, opening onto the platform deck */
    g.add(door(2.2, 3, '#4a3a2a', '+x', W, D, 0));
    g.userData.size = { x: W, z: D, height: H };
    g.userData.doorSide = '+x';
    g.userData.canopy = { side: '+x', width: cw };
    /* Plain parts (roof boxes, deck, door) merge into one vertex-colored
       draw with each part's roughness baked in, the same pattern as the
       houses; the facade box (array material), sign and clock keep their
       own materials. */
    mergeStaticParts(g);
    /* The canopy stands apart from the wall, in pieces that break one by
       one (models/canopy-parts.js): each span of the roof and each column.
       Built apart from g and added after its merge, so the pieces stay
       separate draws that the damage can take out one by one. */
    var canopy = {};
    function piece(name) {
      if (!canopy[name]) {
        canopy[name] = new THREE.Group();
        canopy[name].userData.canopyPart = name;
      }
      return canopy[name];
    }
    var half = (D - 4) / 2;
    [-1, 1].forEach(function (s) {
      piece(s < 0 ? 'roof0' : 'roof1')
        .add(box(cw, 0.4, half, mat('#7a6a4a', 0.7), W / 2 + cw / 2, 4.5, s * half / 2));
    });
    [-1, 0, 1].forEach(function (i) {
      piece('column' + (i + 1))
        .add(cyl(0.35, 4.2, mat('#5a4a3a', 0.6), W / 2 + cw - 0.5, 0.3, i * (D / 2 - 3), 8));
    });
    Object.keys(canopy).forEach(function (name) {
      var group = canopy[name];
      mergeStaticParts(group);
      group.traverse(function (o) { o.userData.canopy = true; });
      g.add(group);
    });
    return g;
  }

  function airportHangar() {
    return buildingLOD('airportHangar', airportHangarLevel);
  }

  function airportHangarLevel(band) {
    var g = new THREE.Group();
    g.name = 'airportHangar';
    var W = 25, D = 18, H = 7;
    g.add(buildingBox(W, H, D, '#b8bcc0', { bay: 4, glassCss: '#4a5a6a' }));
    /* curved roof: half cylinder, axis along Z, top half only */
    var R = W / 2 + 0.4;
    var roofGeo = new THREE.CylinderGeometry(R, R, D + 0.8, 20, 1, true, Math.PI / 2, Math.PI);
    var roof = prep(new THREE.Mesh(roofGeo, mat('#8a9098', 0.6)));
    roof.rotation.x = Math.PI / 2;
    roof.position.y = H;
    g.add(roof);
    /* half-disc caps at both ends of the barrel */
    var capMat = new THREE.MeshStandardMaterial({
      color: '#8a9098', roughness: 0.6, metalness: 0.02, side: THREE.DoubleSide
    });
    if (buildingBand === 'far') {
      capMat = new THREE.MeshLambertMaterial({ color: '#8a9098', side: THREE.DoubleSide });
    }
    [-1, 1].forEach(function (s) {
      var cap = prep(new THREE.Mesh(new THREE.CircleGeometry(R, 20, 0, Math.PI), capMat));
      cap.position.set(0, H, s * (D + 0.8) / 2);
      if (s < 0) cap.rotation.y = Math.PI;
      g.add(cap);
    });
    /* big ribbed door on +Z; the ribs stay in every band (dropping them
     * measured as a visible pop at 150 m) */
    g.add(box(16, 5.5, 0.2, mat('#5a6068', 0.5), 0, 0, D / 2 + 0.1));
    for (var i = -3; i <= 3; i++) {
      g.add(box(0.25, 5.5, 0.1, mat('#3a4048', 0.5), i * 2.2, 0, D / 2 + 0.22));
    }
    g.add(facePlane(8, 1.4, signMat('HANGAR', '#2f3a5a', '#f5f0e0'), 0, 6.2, D / 2 + 0.07));
    /* small strip marker in front on +Z (outside the footprint), close
     * enough to read as the runway at the hangar opening; only the
     * painted dashes and threshold stripes are dropped in the far band
     * (grazing-angle ground paint, sub-pixel height at 150 m) — the
     * windsock and pole stay (dropping them measured as a visible pop) */
    var sz = D / 2 + 6.5;
    g.add(groundPlane(44, 9, mat('#3a3a3e', 0.95), 0, 0.02, sz));
    if (band !== 'far') {
      for (var k = -4; k <= 4; k++) {
        g.add(groundPlane(2.2, 0.35, mat('#f0f0e8', 0.6), k * 4.6, 0.03, sz));
      }
      [-1, 1].forEach(function (s) {
        for (var j = -2; j <= 2; j++) {
          g.add(groundPlane(1.2, 0.5, mat('#f0f0e8', 0.6), s * 20, 0.03, sz + j * 1.4));
        }
      });
    }
    g.add(cyl(0.08, 4, mat('#888888', 0.5), -20, 0, sz - 6, 6));
    var sock = prep(new THREE.Mesh(
      new THREE.ConeGeometry(0.5, 1.6, 8, 1, true), mat('#e08a2e', 0.6)
    ));
    sock.rotation.z = -Math.PI / 2;
    sock.position.set(-19.2, 3.8, sz - 6);
    g.add(sock);
    g.userData.size = { x: W, z: D, height: H };
    g.userData.doorSide = '+z';
    g.userData.strip = { x: 44, z: 9, offsetZ: sz };
    return g;
  }

  function clinic() {
    return tintPaleBuilding(buildingLOD('clinic', clinicLevel));
  }

  function clinicLevel(band) {
    var g = new THREE.Group();
    g.name = 'clinic';
    var W = 18, D = 14, H = 7;
    g.add(buildingBox(W, H, D, '#f0eee6', { bay: 3.2 }));
    g.add(box(W + 0.4, 0.5, D + 0.4, mat('#c8c4b8', 0.8), 0, H, 0));
    /* red cross sign on +X (the x=100 road side) above the door */
    var xCv = makeCanvas(128, 128, function (c, w, h) {
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#d93a3a';
      c.fillRect(w * 0.40, h * 0.15, w * 0.20, h * 0.70);
      c.fillRect(w * 0.15, h * 0.40, w * 0.70, h * 0.20);
    });
    if (xCv) {
      var xm;
      if (buildingBand === 'far') {
        xm = new THREE.MeshLambertMaterial({ map: texFrom(xCv) });
      } else {
        xm = new THREE.MeshStandardMaterial({ map: texFrom(xCv), roughness: 0.6, metalness: 0.02 });
      }
      var cross = facePlane(3.4, 3.4, xm, W / 2 + 0.07, 5.2, 0);
      cross.rotation.y = Math.PI / 2;
      g.add(cross);
    }
    g.add(door(2.4, 2.8, '#4a6a8a', '+x', W, D, 0));
    g.add(box(2.2, 0.3, 5, mat('#d8d4c8', 0.7), W / 2 + 1.1, 3.4, 0));
    [[W / 2 + 2, -2], [W / 2 + 2, 2]].forEach(function (p) {
      g.add(cyl(0.12, 3.4, mat('#9a968c', 0.6), p[0], 0, p[1], 6));
    });
    /* threshold plate in front of the door slab (which ends at
       W/2+0.12): low and shallow so the door reads on the ground line */
    g.add(box(0.5, 0.06, 3, mat('#b8b4a8', 0.8), W / 2 + 0.37, 0, 0));
    g.userData.size = { x: W, z: D, height: H };
    g.userData.doorSide = '+x';
    g.userData.overhang = { doorCanopy: 2.2 };
    return g;
  }

  function hashVariant(v) {
    var s = String(v === undefined ? 0 : v);
    var hsh = 0;
    for (var i = 0; i < s.length; i++) {
      hsh = (hsh * 31 + s.charCodeAt(i)) >>> 0;
    }
    return hsh;
  }

  /* look: { x, z, style } for a house with a size and colours of its own, and
     optionally its shutters' colour, the { half, peak } of its street gable
     and exterior(level, house), which adds its own chimney (and its own
     entry, where style says 'own') */
  function house(variant, heightM, look, bay) {
    var lod = buildingLOD('house', function (band) {
      return houseLevel(variant, heightM, band, look, bay);
    });
    /* the house's own, not its levels': a porch is broken as one */
    lod.userData.porch = lod.levels[0].object.userData.porch;
    lod.levels.forEach(function (level) { delete level.object.userData.porch; });
    /* the furnished ground floor, for homes.js: needs models/interiors.js */
    var size = lod.userData.size;
    if (RC.models.interiors) {
      var number = typeof variant === 'number' ? variant >>> 0 : hashVariant(variant);
      var plan = RC.models.interiors.streetPlan(number, size.x, size.z, size.height);
      lod.userData.plan = plan;
      lod.userData.floorY = plan.floorY;
      lod.userData.frontDoor = doorControl(lod, plan);
      lod.userData.jambs = lod.levels[0].object.userData.jambs;
      lod.userData.door = lod.levels[0].object.getObjectByName('front-door');
    }
    glaze(lod);
    return lod;
  }

  /* Each bay still occupies one 64-pixel cell. Car
     impact rays locate a pane from these coordinates. The outer ring is
     wall, the next two form a projecting casing and a deep reveal. The pane
     is a hole here: the glass in it is g.userData.glass (see glaze). */
  /* bay: the side of the door whose ground-floor window is a bay, or 0 */
  function addHouseWalls(g, w, h, d, wall, base, style, bay) {
    var facade = facadeMat(3, h, wall, style);
    var floors = Math.max(1, Math.round(h / 3)), storey = (h - base) / floors;
    var points = [], uv = [], faces = [], glass = g.userData.glass = { at: [], uv: [] },
      trim = mat(style.frameCss, 0.74), shutter = mat(style.shutter || style.door, 0.7);
    /* the openings drawn on each floor, as a plan lists windows: its walls
       are built of members round them (residential-parts.js) */
    var levels = g.userData.windowLevels = [];
    for (var l = 0; l < floors; l++) levels.push([]);
    function face(nx, nz, width, depth) {
      function bayWindow(col, row, x, bay, projects) {
        var bottom = base + row * storey;
        function ring(left, low, high, offset) {
          var first = points.length / 3;
          function corner(u, v) {
            var along = x + u * bay / 64;
            points.push(nx * (depth / 2 + offset) + nz * along,
              bottom + v * storey / 64, nz * (depth / 2 + offset) - nx * along);
            uv.push(col + u / 64, (row + v / 64) / floors);
          }
          corner(left, low); corner(64 - left, low);
          corner(64 - left, high); corner(left, high);
          if (left) {
            for (var k = 0; k < 4; k++) {
              var a = first + k, b = first + (k + 1) % 4;
              faces.push(a - 4, b - 4, b, a - 4, b, a);
            }
          }
          return first;
        }
        /* an upper row laps a few mm over the one below: their windows are
           spaced differently, and edges that only touch let the dark through */
        ring(0, row ? -0.1 : 0, 64, 0);
        ring(12, 12, 56, 0);
        ring(13, 13, 55, 0.055);
        ring(15, 15, 53, 0.055);
        var centre = x + bay / 2;
        levels[row].push([nx * depth / 2 + nz * centre, nz * depth / 2 - nx * centre,
          bay / 2, storey * 36 / 64, storey * 16 / 64]);
        if (projects) {                  /* a bay is built round the opening */
          bayOn(g, { x: x + bay / 2, z: depth / 2, nx: 0, nz: 1 }, bay / 2,
            bottom + storey * 16 / 64, bottom + storey * 52 / 64,
            mat(wall, 0.8), trim, mat(style.roof, 0.82));
          return;
        }
        var pane = ring(16, 16, 52, -0.095);
        [0, 1, 2, 0, 2, 3].forEach(function (k) {
          glass.at.push(points[(pane + k) * 3], points[(pane + k) * 3 + 1], points[(pane + k) * 3 + 2]);
          glass.uv.push(uv[(pane + k) * 2], uv[(pane + k) * 2 + 1] * floors);
        });
        /* glazing bars, in the frame's own paint */
        (GLAZING_BARS[style.trim] || []).forEach(function (r) {
          var first = points.length / 3;
          [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].forEach(function (c, k) {
            var along = x + c[0] * bay / 64;
            points.push(nx * (depth / 2 - 0.082) + nz * along,
              bottom + c[1] * storey / 64, nz * (depth / 2 - 0.082) - nx * along);
            uv.push(col + (k % 3 ? 14 : 13) / 64, (row + (k > 1 ? 32 : 28) / 64) / floors);
          });
          faces.push(first, first + 1, first + 2, first, first + 2, first + 3);
        });
        var mid = x + bay / 2;
        var sill = box(bay * 0.68, 0.085, 0.26, trim, nx * (depth / 2 + 0.042) + nz * mid,
          bottom + storey * 0.235 - 0.085, nz * (depth / 2 + 0.042) - nx * mid);
        sill.rotation.y = Math.atan2(nx, nz);
        g.add(sill);
        var turn = Math.atan2(nx, nz);
        function beside(u, v, wide, tall, out, material) {
          var along = x + u * bay / 64;
          var piece = box(wide, tall, 0.07, material, nx * (depth / 2 + out) + nz * along,
            bottom + v * storey / 64, nz * (depth / 2 + out) - nx * along);
          piece.rotation.y = turn;
          g.add(piece);
        }
        if (style.trim === 'shutters') {
          [8.5, 55.5].forEach(function (u) {
            beside(u, 13, bay * 0.095, storey * 0.66, 0.045, shutter);
            for (var v = 17; v < 52; v += 6) beside(u, v, bay * 0.07, storey * 0.025, 0.085, shutter);
          });
        } else if (style.trim === 'sill') {
          beside(32, 56, bay * 0.7, storey * 0.09, 0.075, trim);
          beside(32, 61.6, bay * 0.1, storey * 0.045, 0.085, trim);
        } else if (style.trim === 'sash') {
          beside(32, 56.5, bay * 0.66, storey * 0.045, 0.08, trim);
          beside(32, 59.3, bay * 0.74, storey * 0.035, 0.11, trim);
        }
      }
      for (var j = 0; j < floors; j++) {
        /* Reserve a full doorway between the two banks of windows. */
        var gap = nz === 1 && !j ? 1.68 : 0;
        var spacing = style.trim === 'sash' ? 3.8 : style.trim === 'shutters' ? 3.4 : 3;
        var bays = gap ? (width === 10 ? 2 : 4) : Math.round(width / spacing);
        var wide = (width - gap) / bays;
        /* the window next to the door, on that side */
        var next = gap && bay ? bays / 2 - (bay < 0 ? 1 : 0) : -1;
        for (var i = 0; i < bays; i++) {
          bayWindow(i, j, i * wide - width / 2 + (i < bays / 2 ? 0 : gap), wide, i === next);
        }
      }
    }
    face(0, 1, w, d); face(0, -1, w, d);
    face(1, 0, d, w); face(-1, 0, d, w);
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(faces);
    geo.computeVertexNormals();
    g.add(prep(new THREE.Mesh(geo, facade)));
  }

  /* A bay window round a front opening (neighbourhood-houses.js), glazed
     with the house's other panes. */
  function bayOn(g, at, w, y0, y1, wall, trim, roof) {
    RC.models.neighbourhoodHouses.bay(g, { x: at.x, z: at.z, w: w, y0: y0, y1: y1,
      wall: wall, trim: trim, roof: roof,
      pane: function (wide, tall, face, y) { pane(g.userData.glass, wide, tall, face, y, 0); } });
  }

  /* Bars across the panes, in 64ths of a window bay: x0, y0, x1, y1. */
  var GLAZING_BARS = {
    casement: [[30.75, 16, 33.25, 52], [16, 39.5, 48, 41]],
    sash: [[16, 34, 48, 36], [24, 16, 25.5, 52], [38, 16, 39.5, 52]],
    sill: [[24, 16, 25.5, 52], [38, 16, 39.5, 52], [16, 39.5, 48, 41]],
    shutters: [[16, 39.5, 48, 41], [31.2, 16, 32.8, 52]]
  };

  /* ---- glazing: every window is seen through, from any distance ----
   * One mesh of glass a house, the same in its levels. The rooms behind
   * it (distant-rooms.js) stay whatever the level; lod.userData.rooms(ground,
   * upper) shows or hides them, for where the furnished ones are drawn. */
  var clearGlass = null;

  /* The picture repeats every 2 x 2 cells of 64 pixels, as the facades do;
     a pane lies at u .25-.75, v .25-.81 of its cell. */
  function glassSheen() {
    if (clearGlass) return clearGlass;
    var cv = makeCanvas(128, 128, function (g) {
      /* a room is darker than the sunlit wall round its window */
      g.fillStyle = 'rgba(44,62,74,0.36)';
      g.fillRect(0, 0, 128, 128);
      for (var i = 0; i < 4; i++) {
        var x = i % 2 * 64, y = (i >> 1) * 64;
        var sky = g.createLinearGradient(0, y + 12, 0, y + 32);
        sky.addColorStop(0, 'rgba(222,238,250,0.34)');
        sky.addColorStop(1, 'rgba(222,238,250,0)');
        g.fillStyle = sky;
        g.fillRect(x, y + 12, 64, 20);
        g.fillStyle = 'rgba(255,255,255,0.16)';
        g.beginPath();
        g.moveTo(x + 33.3, y + 12); g.lineTo(x + 40.3, y + 12);
        g.lineTo(x + 25.6, y + 48); g.lineTo(x + 18.6, y + 48);
        g.fill();
      }
    });
    /* a pane is one flat sheet: drawing its back and its front one after the
       other would cost twice, and each would pass for the front */
    clearGlass = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false,
      roughness: 0.06, metalness: 0.25, side: THREE.DoubleSide, forceSinglePass: true });
    /* from inside, hardly anything of it shows */
    clearGlass.onBeforeCompile = function (shader) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
        '#include <map_fragment>\nif (!gl_FrontFacing) diffuseColor.a *= 0.3;');
    };
    if (!cv) { clearGlass.opacity = 0.14; clearGlass.color.set('#9fc3cc'); return clearGlass; }
    var t = texFrom(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(0.5, 0.5);
    clearGlass.map = t;
    return clearGlass;
  }

  function glaze(lod) {
    var panes = lod.userData.glass, geo = homeGeometry(panes.at, panes.uv);
    delete lod.userData.glass;
    lod.levels.forEach(function (level, band) {
      delete level.object.userData.glass;
      if (band > 1) return;      /* too far to see a shine */
      var glass = prep(new THREE.Mesh(geo, glassSheen()));
      glass.name = 'window-glass';
      glass.receiveShadow = false;
      glass.castShadow = !band;
      level.object.add(glass);
    });
    if (!RC.models.distantRooms || !lod.userData.plan) return;
    var kind = lod.userData.plan.kind || lod.userData.kind, lofts = lod.userData.lofts;
    delete lod.userData.lofts;
    /* in the game they wait until he comes near */
    if (RC.buildingStream) return RC.buildingStream.add(lod, kind, lod.userData.plan, lofts, geo);
    var rooms = RC.models.distantRooms.create(kind, lod.userData.plan, lofts);
    lod.add(rooms);
    lod.userData.rooms = rooms.userData.show;
  }

  /* Keep the existing junction colours. Neighbouring lots elsewhere use
     their placement numbers directly, since most are single digits, so the
     houses beside and across from each other differ in outline and entrance.
     Columns are wall, roof, trim, door, cladding, glazing, roof form, pitch,
     what stands on the roof and how the entrance is sheltered. */
  var houseStyles = [
    ['#c8bca1', '#4b5054', '#f5ebd3', '#36524d', 'lap', 'sash', 'hip', 0.43, 'dormers', 'portico'],
    ['#995747', '#453e3b', '#e7d9bd', '#263948', 'lap', 'casement', 'front', 0.57, '', 'deep'],
    ['#85999b', '#3f454b', '#f2efe1', '#8d4130', 'lap', 'shutters', 'side', 0.53, 'gable', 'veranda'],
    ['#e0ceac', '#854a37', '#685045', '#643326', 'stucco', 'sill', 'gambrel', 0.62, '', 'canopy'],
    ['#a1a895', '#554841', '#ebe6d6', '#3a4441', 'lap', 'casement', 'hip', 0.55, 'gable', 'veranda'],
    ['#d9cbb6', '#6e4035', '#614d41', '#4a6965', 'stucco', 'sash', 'parapet', 0, '', 'portico'],
    ['#884a37', '#4a4b4e', '#eee2cd', '#233d46', 'brick', 'sill', 'front', 0.69, '', 'canopy'],
    ['#a2aeb8', '#424550', '#efe6d3', '#633b30', 'lap', 'shutters', 'side', 0.67, 'dormers', 'canopy'],
    ['#98a99e', '#49494a', '#faf1dc', '#435649', 'lap', 'casement', 'mansard', 0, 'dormers', 'deep'],
    ['#d7b584', '#794536', '#593f33', '#70412b', 'stucco', 'sill', 'hip', 0.61, '', 'veranda'],
    ['#ae6550', '#454652', '#f5dfbb', '#333c47', 'lap', 'sash', 'side', 0.46, 'dormers', 'deep'],
    ['#e5d6b6', '#88513d', '#fff5da', '#315050', 'stucco', 'shutters', 'gambrel', 0.58, '', 'portico']
  ];

  /* Pull in the ridge ends to make hips. The fascia closes the overhang
     on all four sides, including the underside seen from the doorstep.
     Every form sits on the same rectangle of walls. */
  function houseRoof(g, w, d, h, style, variant) {
    var form = style.form, hip = form === 'hip', flatTop = form === 'parapet', mansard = form === 'mansard';
    var across = hip ? w >= d : form === 'side' || form === 'gambrel';
    var length = (across ? w : d) / 2, span = (across ? d : w) / 2;
    var l = length + 0.35, e = span + 0.4;
    var rise = flatTop ? 0.7 : mansard ? 1.7 : e * style.pitch;
    var ridge = hip ? Math.max(0.35, l - e) : l;
    var roof = mat(style.roof, 0.88), edge = mat(style.frameCss, 0.76), wall = mat(style.wall, 0.85);
    var front = d / 2, inset = 0.9;
    function point(x, y, z) {
      return across ? new THREE.Vector3(x, h + y, z) : new THREE.Vector3(z, h + y, -x);
    }
    function at(x, y, z) { return new THREE.Vector3(x, h + y, z); }
    function panel(corners, material) {
      g.add(prep(new THREE.Mesh(flat(corners, 1), material)));
    }
    g.add(box(2 * (across ? l : e), 0.16, 2 * (across ? e : l), edge, 0, h - 0.16, 0));
    /* half the outline across the ridge: [out from the middle, up] */
    var profile = form === 'gambrel' ? [[e, 0], [e * 0.66, rise * 0.68], [0, rise]] : [[e, 0], [0, rise]];
    if (flatTop) {
      g.add(box(w, 0.08, d, roof, 0, h, 0));
      [-1, 1].forEach(function (s) {
        g.add(box(w + 0.16, rise, 0.24, wall, 0, h, s * (d / 2 - 0.04)));
        g.add(box(w + 0.4, 0.14, 0.42, edge, 0, h + rise, s * (d / 2 - 0.02)));
        g.add(box(0.24, rise, d, wall, s * (w / 2 - 0.04), h, 0));
        g.add(box(0.42, 0.14, d + 0.4, edge, s * (w / 2 - 0.02), h + rise, 0));
        g.add(box(w + 0.3, 0.12, 0.32, edge, 0, h - 0.3, s * (d / 2 + 0.02)));
        /* brackets under the cornice */
        for (var x = -w / 2 + 0.35; x <= w / 2; x += (w - 0.7) / 6) {
          g.add(box(0.14, 0.34, 0.3, edge, x, h - 0.5, s * (d / 2 + 0.08)));
        }
      });
    } else if (mansard) {
      var bx = w / 2 + 0.35, bz = d / 2 + 0.4, tx = bx - inset, tz = bz - inset;
      var low = [at(-bx, 0, bz), at(bx, 0, bz), at(bx, 0, -bz), at(-bx, 0, -bz)];
      var high = [at(-tx, rise, tz), at(tx, rise, tz), at(tx, rise, -tz), at(-tx, rise, -tz)];
      for (var k = 0; k < 4; k++) panel([low[k], low[(k + 1) % 4], high[(k + 1) % 4], high[k]], roof);
      g.add(box(2 * tx + 0.2, 0.14, 2 * tz + 0.2, edge, 0, h + rise - 0.05, 0));
      g.add(box(2 * tx - 0.6, 0.18, 2 * tz - 0.6, roof, 0, h + rise + 0.09, 0));
    } else {
      [-1, 1].forEach(function (s) {
        if (hip) {
          var a = point(-l * s, 0, e * s), b = point(l * s, 0, e * s);
          var c = point(ridge * s, rise, 0), f = point(-ridge * s, rise, 0);
          panel([a, b, c, f], roof);
          panel([b, point(l * s, 0, -e * s), c], roof);
          return;
        }
        for (var i = 0; i + 1 < profile.length; i++) {
          var o0 = profile[i][0], y0 = profile[i][1], o1 = profile[i + 1][0], y1 = profile[i + 1][1];
          panel([point(-l * s, y0, o0 * s), point(l * s, y0, o0 * s),
            point(l * s, y1, o1 * s), point(-l * s, y1, o1 * s)], roof);
        }
        var u = length * s;
        var end = [point(u, 0, span), point(u, 0, -span)];
        for (var j = 1; j + 1 < profile.length; j++) end.push(point(u, profile[j][1], -profile[j][0]));
        end.push(point(u, rise, 0));
        for (var n = profile.length - 2; n > 0; n--) end.push(point(u, profile[n][1], profile[n][0]));
        if (s < 0) end.reverse();
        panel(end, wall);
        panel(end.slice().reverse(), wall);
        /* the joints of its boards or bricks, and a belt along its foot */
        var joint = mat('#' + new THREE.Color(style.wall).multiplyScalar(0.72).getHexString(), 0.9);
        var step = style.finish === 'brick' ? 0.2 : 0.3;
        for (var y = step; y < rise - 0.25 && style.finish !== 'stucco'; y += step) {
          var reach = 2 * Math.min(span, Math.max(0, heightAt(0) === 0 ? 0 : reaches(y)));
          var line = point(u + s * 0.012, y, 0);
          if (reach > 0.3) g.add(box(across ? 0.02 : reach, 0.022, across ? reach : 0.02, joint, line.x, line.y, line.z));
        }
        var belt = point(u + s * 0.06, -0.06, 0);
        g.add(box(across ? 0.14 : 2 * span + 0.2, 0.16, across ? 2 * span + 0.2 : 0.14, edge, belt.x, belt.y, belt.z));
        [-1, 1].forEach(function (side) {
          for (var i = 0; i + 1 < profile.length; i++) {
            var p = point(l * s, profile[i][1], side * profile[i][0]);
            var q = point(l * s, profile[i + 1][1], side * profile[i + 1][0]);
            /* Close the underside between the rake and the gable wall. */
            var soffit = [p, q, point(u, profile[i + 1][1], side * profile[i + 1][0]),
              point(u, profile[i][1], side * profile[i][0])];
            if (side === s) soffit.reverse();
            panel(soffit, edge);
            var rake = box(0.12, 0.16, p.distanceTo(q), edge);
            rake.position.lerpVectors(p, q, 0.5);
            rake.position.y -= 0.06;
            rake.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), q.clone().sub(p).normalize());
            g.add(rake);
            var course = box(0.3, 0.09, p.distanceTo(q) + 0.06, roof);
            course.position.lerpVectors(p, q, 0.5);
            course.position.y += 0.02;
            course.quaternion.copy(rake.quaternion);
            g.add(course);
          }
        });
        var vent = point(u + s * 0.04, rise * 0.39, 0);
        var grille = box(across ? 0.1 : 0.74, 0.54, across ? 0.74 : 0.1, edge, vent.x, vent.y, vent.z);
        g.add(grille);
        for (var m = 0; m < 4; m++) {
          var slat = point(u + s * 0.095, rise * 0.39 + 0.08 + m * 0.105, 0);
          g.add(box(across ? 0.035 : 0.56, 0.065, across ? 0.56 : 0.035, roof, slat.x, slat.y, slat.z));
        }
      });
      g.add(box(across ? 2 * ridge : 0.2, 0.10, across ? 0.2 : 2 * ridge, roof, 0, h + rise - 0.07, 0));
    }

    /* how high the roof is over a place on its front half */
    function heightAt(z) {
      if (mansard) return rise * Math.min(1, Math.max(0, d / 2 + 0.4 - z) / inset);
      if (hip && !across) return rise * Math.min(1, Math.max(0, l - z) / (l - ridge));
      for (var i = 0; i + 1 < profile.length; i++) {
        var a = profile[i], b = profile[i + 1];
        if (z >= b[0]) return a[1] + (b[1] - a[1]) * Math.max(0, a[0] - z) / (a[0] - b[0]);
      }
      return rise;
    }
    /* where, going back, the roof has reached that height */
    function reaches(y) {
      var z = front + 0.4;
      while (z > 0 && heightAt(z) < y) z -= 0.1;
      return z;
    }
    function gableOver(x, half, base, peak, from, to) {
      var f0 = at(x - half, base, from), f1 = at(x + half, base, from), top = at(x, peak, from);
      var b0 = at(x - half, base, to), b1 = at(x + half, base, to), back = at(x, peak, to);
      panel([f0, top, back, b0], roof);
      panel([b1, back, top, f1], roof);
      [[f0, top], [top, f1]].forEach(function (pair) {
        var rake = box(0.1, 0.12, pair[0].distanceTo(pair[1]), edge);
        rake.position.lerpVectors(pair[0], pair[1], 0.5);
        rake.position.y -= 0.05;
        rake.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), pair[1].clone().sub(pair[0]).normalize());
        g.add(rake);
      });
    }
    if (style.crown === 'gable') {
      /* a second gable facing the street, over the middle of the front */
      var wide = style.gable || { half: 1.9, peak: Math.min(1.7, rise * 0.85) };
      var half = wide.half, peak = wide.peak, face = front + 0.03;
      panel([at(-half + 0.25, 0, face), at(half - 0.25, 0, face), at(0, peak - 0.18, face)], wall);
      gableOver(0, half, 0, peak, front + 0.42, reaches(peak) - 0.2);
      g.add(box(0.6, 0.45, 0.08, edge, 0, h + peak * 0.22, face + 0.02));
      for (var v = 0; v < 3; v++) g.add(box(0.46, 0.06, 0.04, roof, 0, h + peak * 0.22 + 0.08 + v * 0.12, face + 0.07));
    } else if (style.crown === 'dormers') {
      /* attic windows: real glass with the dark of the roof space behind */
      [-1, 1].forEach(function (s) {
        var x = s * w * 0.23, z = mansard ? front + 0.22 : front - (hip && !across ? 1.3 : 0.75);
        var y = h + (mansard ? 0.22 : heightAt(z) - 0.02), back = mansard ? front - inset : reaches(y - h + 1.05) - 0.2;
        var deep = z - back, mid = z - deep / 2;
        [-1, 1].forEach(function (side) {
          g.add(box(0.22, 1.0, 0.1, edge, x + side * 0.51, y, z - 0.05));
          g.add(box(0.1, 1.0, deep, wall, x + side * 0.57, y, mid));
        });
        g.add(box(0.8, 0.18, 0.14, edge, x, y, z - 0.05));
        g.add(box(0.8, 0.16, 0.1, edge, x, y + 0.84, z - 0.05));
        g.add(box(0.8, 0.66, 0.04, mat('#15171a', 1), x, y + 0.18, z - 0.3));
        g.add(box(0.035, 0.66, 0.035, edge, x, y + 0.18, z - 0.08));
        pane(g.userData.glass, 0.8, 0.66, { x: x, z: z, nx: 0, nz: 1 }, y + 0.18, 0.05);
        panel([at(x - 0.62, y - h + 1.0, z - 0.02), at(x + 0.62, y - h + 1.0, z - 0.02), at(x, y - h + 1.45, z - 0.02)], wall);
        gableOver(x, 0.78, y - h + 0.98, y - h + 1.55, z + 0.16, back);
      });
    }
    if (variant % 4 !== 1 && !style.ownChimney) {
      var top = h + rise * 0.72 + 0.98;
      var cx = (variant % 2 ? -1 : 1) * w * (style.crown === 'dormers' ? 0.38 : 0.22), cz = -d * 0.19;
      g.add(box(0.79, top - h, 0.62, mat('#885343', 0.88), cx, h, cz));
      g.add(box(0.94, 0.13, 0.76, mat('#69635f', 0.8), cx, top, cz));
      g.add(box(0.5, 0.18, 0.36, roof, cx, top + 0.13, cz));
    }
  }

  /* What shelters the front door. Nothing stands further out than the step,
     and what reaches the ground hugs the wall. */
  function houseEntry(g, w, front, style, base, floorH, fan) {
    var trim = mat(style.frameCss, 0.72), roof = mat(style.roof, 0.82), wall = mat(style.wall, 0.8);
    var CLEAR = 0.1;                   /* m, past the shutters */
    var head = base + HOME_DOOR.h + 0.15, clear = (fan ? 2.52 + fan + 0.1 : head + 0.05);
    /* what stands on the ground either side of the door is solid */
    function jambs(near, far, out) {
      g.userData.jambs = [
        { x0: -far, x1: -near, z0: front, z1: front + out },
        { x0: near, x1: far, z0: front, z1: front + out }];
    }
    /* What can be broken of it, as models/structural-parts.js takes it: a
       support for each side of the door, and what they hold up. span and
       deep are a support's reach across and out from the wall; one that is
       hung on the wall has no foot on the ground. canopy: [x0, x1, y0, y1,
       z0, z1] of what comes down, onto its front edge. Nothing of the wall or
       of the shutters on it goes with that or with a support on the ground:
       both stand CLEAR of the wall, the canopy under a ledger that stays. */
    function ledger(wide, high, material, y) {
      g.add(box(wide, high, CLEAR - 0.01, material, 0, y, front + (CLEAR - 0.01) / 2));
    }
    function porch(supports, span, deep, y0, y1, made, canopy) {
      var tip = 0.3, out = canopy[5] - front;
      canopy = canopy.slice(0, 4).concat(front + CLEAR - 0.005, canopy[5]);
      g.userData.porch = {
        posts: supports.map(function (x) {
          return { x: x, z: front + deep / 2, r: Math.max(span, deep) / 2, w: span, y0: y0, y1: y1,
            brick: made === 'masonry', hung: y0 > 0,
            box: [x - span / 2, x + span / 2, y0 - 0.02, y1 + 0.02,
              y0 > 0 ? front - 0.01 : front + CLEAR - 0.005, front + deep] };
        }),
        roof: canopy, hinge: front, tip: tip,
        sink: canopy[2] - out * Math.sin(tip) - 0.02
      };
    }
    function brace(x, y, long) {
      var b = box(0.085, 0.09, long, trim, x, y, front + long * 0.5);
      b.rotation.x = -0.68;
      g.add(b);
    }
    if (style.entry === 'veranda') {
      /* a porch roof with its own gutter board, on deep brackets */
      var y = Math.max(clear, base + floorH - 0.12), wide = 3.9;
      var slope = box(wide, 0.16, 1.36, roof, 0, y + 0.1, front + 0.8);
      slope.rotation.x = 0.24;
      g.add(slope);
      g.add(box(wide, 0.22, 0.1, trim, 0, y - 0.16, front + 1.35));
      ledger(wide, 0.16, trim, y + 0.2);
      g.add(box(wide - 0.1, 0.05, 1.2, trim, 0, y - 0.05, front + 0.72));
      [-1, 1].forEach(function (s) {
        g.add(box(0.1, 0.22, 1.24, trim, s * (wide / 2 - 0.05), y - 0.16, front + 0.73));
        [0.98, wide / 2 - 0.1].forEach(function (x) {
          brace(s * x, y - 0.42, 1.05);
          g.add(box(0.11, 0.8, 0.09, trim, s * x, y - 0.86, front + 0.045));
        });
      });
      porch([-(wide / 2 - 0.1), -0.98, 0.98, wide / 2 - 0.1], 0.17, 1.06, y - 0.87, y - 0.01, 'timber',
        [-wide / 2 - 0.05, wide / 2 + 0.05, y - 0.17, y + 0.45, front, front + 1.55]);
    } else if (style.entry === 'portico') {
      [-1, 1].forEach(function (s) {
        g.add(box(0.26, clear, 0.22, trim, s * 0.98, 0, front + CLEAR + 0.11));
        g.add(box(0.36, 0.22, 0.3, trim, s * 0.98, 0, front + CLEAR + 0.15));
      });
      g.add(box(2.5, 0.26, 0.66, trim, 0, clear, front + CLEAR + 0.33));
      ledger(2.5, 0.26, trim, clear);
      var pediment = gableRoof(2.6, 0.22, 0.55, roof, false);
      pediment.position.set(0, clear + 0.26, front + CLEAR + 0.41);
      g.add(pediment);
      jambs(0.8, 1.16, 0.4);
      porch([-0.98, 0.98], 0.38, 0.41, 0, clear, 'timber',
        [-1.75, 1.75, clear - 0.04, clear + 1, front, front + 1.1]);
      g.add(prep(new THREE.Mesh(flat([new THREE.Vector3(-1.15, clear + 0.26, front + 0.93),
        new THREE.Vector3(1.15, clear + 0.26, front + 0.93),
        new THREE.Vector3(0, clear + 0.75, front + 0.93)], 1), trim)));
    } else if (style.entry === 'deep') {
      /* cheeks and a slab: the door stands back in their shadow */
      [-1, 1].forEach(function (s) {
        g.add(box(0.3, clear, 0.62, wall, s * 1.02, 0, front + CLEAR + 0.31));
        g.add(box(0.36, 0.14, 0.7, trim, s * 1.02, 0, front + CLEAR + 0.35));
        g.add(box(0.06, clear, 0.66, trim, s * 0.86, 0, front + CLEAR + 0.33));
      });
      g.add(box(2.5, 0.34, 0.8, wall, 0, clear, front + CLEAR + 0.4));
      ledger(2.5, 0.34, wall, clear);
      g.add(box(2.66, 0.1, 0.9, trim, 0, clear + 0.34, front + CLEAR + 0.45));
      jambs(0.83, 1.2, 0.8);
      porch([-1.02, 1.02], 0.4, 0.81, 0, clear, 'masonry',
        [-1.4, 1.4, clear - 0.01, clear + 0.46, front, front + 1.02]);
    } else if (style.entry !== 'own') {
      var lift = (fan ? fan + 0.16 : 0) + 0.18;
      var hood = box(1.7, 0.12, 0.74, roof, 0, 2.31 + lift, front + CLEAR + 0.37);
      hood.rotation.x = 0.14;
      g.add(hood);
      ledger(1.7, 0.12, roof, 2.31 + lift);
      [-1, 1].forEach(function (s) { brace(s * 0.61, 2.03 + lift, 0.69); });
      porch([-0.61, 0.61], 0.17, 0.8, 1.79 + lift, 2.34 + lift, 'timber',
        [-0.87, 0.87, 2.24 + lift, 2.5 + lift, front, front + 0.86]);
    }
  }

  function houseLevel(variant, heightM, band, look, bay) {
    var hsh = hashVariant(variant);
    var W = look ? look.x : 10 + (hsh % 3) * 2;
    var D = look ? look.z : 8 + ((hsh >> 3) % 3) * 2;
    /* Optional explicit wall height (placement data uses it for the
       start-area override, low houses 6-10 m); default keeps the
       deterministic 5-7 m range. */
    var H = heightM || 5 + ((hsh >> 6) % 3);
    var number = typeof variant === 'number' ? variant >>> 0 : hsh;
    var colors = look ? look.style : houseStyles[number % houseStyles.length];
    var style = { wall: colors[0], roof: colors[1], frameCss: colors[2], door: colors[3],
      finish: colors[4], trim: colors[5], form: colors[6], pitch: colors[7], crown: colors[8],
      entry: colors[9], bay: 3, shutter: look && look.shutter, gable: look && look.gable,
      ownChimney: !!(look && look.exterior) };
    var g = new THREE.Group();
    g.name = 'house';
    var base = 0.28, trim = mat(style.frameCss, 0.72);
    /* a hair under the floor of the rooms, which lies at base */
    g.add(box(W + 0.1, base - 0.006, D + 0.1, mat('#a9a49a', 0.85), 0, 0, 0));
    /* a veranda's brackets come down where a bay's roof would be */
    addHouseWalls(g, W, H, D, style.wall, base, style, style.entry === 'veranda' ? 0 : bay);
    houseRoof(g, W, D, H, style, number);
    var front = D / 2, floorH = (H - base) / Math.max(1, Math.round(H / 3));
    /* the wall round the doorway */
    var head = base + HOME_DOOR.h, side = 0.84 - HOME_DOOR.w / 2;
    /* the light over the door: a slot of the plan (interiors.js) */
    var fan = floorH > 2.6 ? Math.min(0.34, floorH - 2.5) : 0;
    g.add(box(HOME_DOOR.w, (fan ? 2.52 : base + floorH) - head, 0.08, mat(style.wall, 0.8), 0, head, front - 0.04));
    if (fan) g.add(box(HOME_DOOR.w, base + floorH - 2.52 - fan, 0.08, mat(style.wall, 0.8), 0, 2.52 + fan, front - 0.04));
    g.add(box(1.79, 0.105, 0.16, trim, 0, base + floorH - 0.10, front + 0.05));
    var leaf = mat(style.door, 0.55);
    [-1, 1].forEach(function (s) {
      g.add(box(side, floorH, 0.08, mat(style.wall, 0.8), s * (0.84 - side / 2), base, front - 0.04));
      g.add(box(0.115, head, 0.24, trim, s * 0.61, 0, front + 0.1));
      g.add(box(0.08, floorH, 0.085, trim, s * 0.817, base, front + 0.02));
      if (style.finish === 'lap') {
        [-1, 1].forEach(function (z) {
          g.add(box(0.17, H - base - 0.16, 0.17, trim, s * (W / 2 - 0.05), base, z * (front - 0.05)));
        });
      }
    });
    g.add(box(1.48, 0.15, 0.26, trim, 0, head, front + 0.1));
    if (fan) {
      g.userData.windowLevels[0].push([0, front, HOME_DOOR.w, fan, 2.52 - base]);
      pane(g.userData.glass, HOME_DOOR.w, fan, { x: 0, z: front, nx: 0, nz: 1 }, 2.52, 0.05);
      g.add(box(1.28, 0.07, 0.14, trim, 0, 2.52 + fan, front + 0.07));
      [-1, 1].forEach(function (s) {
        g.add(box(0.05, fan, 0.05, trim, s * 0.2, 2.52, front - 0.02));
        g.add(box(0.08, fan, 0.12, trim, s * 0.515, 2.52, front + 0.05));
      });
    }
    houseEntry(g, W, front, style, base, floorH, fan);
    if (look && look.exterior) {
      look.exterior(g, { front: front, height: H, near: band === 'full', box: box, mat: mat, flat: flat, prep: prep });
    }
    /* threshold plate in front of the door slab (which ends at
       D/2+0.12): low and shallow so the door reads on the ground
       line — the old 1 m deep step hid the door's bottom 0.2 m and
       read as a floating door */
    g.add(box(1.86, 0.075, 0.72, mat('#b8b4a8', 0.8), 0, 0, front + 0.48));
    g.add(box(1.5, 0.15, 0.42, mat('#b8b4a8', 0.8), 0, 0, front + 0.24));
    g.add(box(0.9, 0.012, 0.36, mat('#685544', 0.9), 0, 0.15, front + 0.24));
    var plan = { floorY: base, front: { x: 0, z: front } };
    var hinge = frontDoor(plan, { trim: style.frameCss, door: style.door, plain: true }, trim, band,
      function (w, h, d, material, x, y, z) { g.add(box(w, h, d, material, x, y, z)); });
    g.userData.size = { x: W, z: D, height: H };
    g.userData.doorSide = '+z';
    g.userData.wallFinish = style.finish;
    g.userData.wallColour = style.wall;
    g.userData.trimColour = style.frameCss;
    g.userData.roofColour = style.roof;
    g.userData.variant = variant;
    if (RC.models.residentialDetail) {
      RC.models.residentialDetail.drains(g, [[-W / 2 + 0.22, -D / 2], [W / 2 - 0.22, -D / 2]], H - 0.15, band);
    }
    mergeStaticParts(g, 'house|' + variant + '|' + H + (look ? '|' + JSON.stringify(look) : ''));
    neutralUndersides(g);
    g.add(hinge);          /* last: the leaf swings, so it is not merged in */
    return g;
  }

  /* ---- family homes: porches, dormers, real eaves; one floor plan each ----
   *
   * home(kind, paint?): kind is a key of homePlans, paint picks one of the
   * colour schemes of that kind. The front door faces +Z.
   *
   * The plan is shared with RC.models.interiors.home(kind), which has the
   * same origin: put both at the same place and doors and windows line up.
   * The outer walls and panes face outward only, so from inside they are
   * not drawn and the street shows through the windows.
   *   outline   corners of the outer walls, front left first, going right
   *   rooms     [name, x0, z0, x1, z1] on the wall centre lines
   *   windows   [x, z, width, height, sill above the floor], on a wall
   *   bays      indices of the windows with room for a bay, left to right
   *   front     the front door: x, z
   *   doors     [x, z, width], openings inside; wider than 1.1 has no leaf
   * userData.frontDoor moves the front door and tells where it is (see
   * doorControl); userData.door is its hinge in the closest view,
   * userData.floorY the floor height, userData.plan the plan. */
  var HOME_FLOOR = 0.16;
  var HOME_WALL = 2.9;       /* floor to eaves */
  var HOME_DOOR = { w: 0.96, h: 2.08 };
  var DOOR_LEAF = 0.922;
  var HOMES = {
    cottage: {
      outline: [[-4.7, 4], [4.7, 4], [4.7, -4], [-4.7, -4]],
      rooms: [['living', -4.6, -0.4, 1.2, 3.9], ['kitchen', -4.6, -3.9, 1.2, -0.4],
        ['bedroom', 1.2, -0.9, 4.6, 3.9], ['bath', 1.2, -3.9, 4.6, -0.9]],
      front: { x: 0.2, z: 4 },
      windows: [[-2.5, 4, 1.7, 1.35, 0.8], [2.9, 4, 1.4, 1.35, 0.8], [-4.7, 2.5, 1.3, 1.35, 0.8],
        [-4.7, -2.2, 1.1, 1.1, 1.1], [-1.3, -4, 1.4, 1.0, 1.15], [4.7, 1.9, 1.3, 1.35, 0.8],
        [4.7, -2.5, 0.7, 0.8, 1.4]],
      doors: [[-2.4, -0.4, 1.7], [1.2, 0.5, 0.86], [2.2, -0.9, 0.8]],
      bays: [0, 1],
      paints: [{ wall: '#e9e1cd', trim: '#fbfaf5', roof: '#6d4a40', door: '#8c2f2b', shutter: '#3f5a52' },
        { wall: '#b9cbd3', trim: '#fbfaf5', roof: '#4b4f57', door: '#d8a13c', shutter: '#2f4358' }]
    },
    bungalow: {
      outline: [[-5.5, 4.5], [5.5, 4.5], [5.5, -4.5], [-5.5, -4.5]],
      rooms: [['living', -5.4, -0.6, 0.4, 4.4], ['kitchen', -5.4, -4.4, 0.4, -0.6],
        ['hall', 0.4, -4.4, 1.8, 1.0], ['bedroom', 0.4, 1.0, 5.4, 4.4],
        ['bath', 1.8, -1.4, 5.4, 1.0], ['study', 1.8, -4.4, 5.4, -1.4]],
      front: { x: -0.7, z: 4.5 },
      windows: [[-3.3, 4.5, 2.0, 1.4, 0.75], [2.9, 4.5, 1.8, 1.4, 0.75], [-5.5, 2.0, 1.5, 1.35, 0.8],
        [-5.5, -2.6, 1.2, 1.1, 1.1], [-2.6, -4.5, 1.5, 1.0, 1.15], [5.5, 2.7, 1.2, 1.35, 0.8],
        [5.5, -0.2, 0.7, 0.8, 1.4], [3.6, -4.5, 1.5, 1.35, 0.8], [1.1, -4.5, 0.7, 1.35, 0.8]],
      doors: [[-3.0, -0.6, 1.9], [0.4, 0.2, 1.0], [1.1, 1.0, 0.86], [1.8, -0.4, 0.8], [1.8, -2.4, 0.86]],
      paints: [{ wall: '#7f8a6b', trim: '#efe6d0', roof: '#4d443c', door: '#7a4a26', shutter: '#5a3a26' },
        { wall: '#a9805c', trim: '#f2ead8', roof: '#3f4a46', door: '#2f4f4a', shutter: '#4a3325' }]
    },
    farmhouse: {
      outline: [[-6.1, 4.7], [-1.1, 4.7], [-1.1, 2.1], [6.1, 2.1], [6.1, -4.1], [-6.1, -4.1]],
      rooms: [['living', -6, -0.4, -1.2, 4.6], ['kitchen', -6, -4, -1.2, -0.4],
        ['dining', -1.2, -4, 2.2, 2], ['bedroom', 2.2, -1.4, 6, 2], ['bath', 2.2, -4, 6, -1.4]],
      front: { x: 0.4, z: 2.1 },
      windows: [[-3.6, 4.7, 2.2, 1.45, 0.7], [-6.1, 2.2, 1.5, 1.4, 0.75], [-6.1, -2.2, 1.1, 1.1, 1.1],
        [-3.6, -4.1, 1.5, 1.0, 1.15], [0.5, -4.1, 1.7, 1.4, 0.75], [4.1, 2.1, 1.7, 1.4, 0.75],
        [6.1, 0.3, 1.3, 1.4, 0.75], [6.1, -2.8, 0.7, 0.8, 1.4]],
      doors: [[-1.2, 0.8, 1.6], [-1.2, -2.3, 1.6], [2.2, 0.9, 0.86], [2.2, -2.0, 0.8]],
      bays: [0],
      paints: [{ wall: '#f2f1ec', trim: '#ffffff', roof: '#33373d', door: '#2f2a28', shutter: '#2f3338', batten: true },
        { wall: '#9c3f34', trim: '#f6f2e8', roof: '#4a4744', door: '#f0ead8', shutter: '#f6f2e8', batten: true }]
    },
    ranch: {
      outline: [[-7.3, 3.9], [7.3, 3.9], [7.3, -3.9], [-7.3, -3.9]],
      rooms: [['living', -1.6, -0.8, 3.8, 3.8], ['kitchen', -1.6, -3.8, 3.8, -0.8],
        ['hall', -2.9, -3.8, -1.6, 3.8], ['bedroom', -7.2, 0.7, -2.9, 3.8],
        ['bath', -7.2, -1.3, -2.9, 0.7], ['study', -7.2, -3.8, -2.9, -1.3]],
      front: { x: -0.7, z: 3.9 },
      windows: [[1.7, 3.9, 2.3, 1.5, 0.65], [-5.0, 3.9, 1.8, 1.35, 0.8], [-2.25, 3.9, 0.5, 1.35, 0.8],
        [-7.3, 2.3, 1.3, 1.35, 0.8], [-7.3, -0.3, 0.7, 0.8, 1.4], [-5.0, -3.9, 1.6, 1.35, 0.8],
        [0.9, -3.9, 1.6, 1.0, 1.15], [-2.25, -3.9, 0.5, 1.35, 0.8]],
      doors: [[1.4, -0.8, 1.9], [-1.6, 1.4, 1.0], [-2.9, 1.7, 0.86], [-2.9, -0.3, 0.8], [-2.9, -2.5, 0.86]],
      garage: 5.55,
      bays: [1],           /* the others have a porch in the way */
      paints: [{ wall: '#ffffff', brick: '#a5604a', trim: '#f4efe2', roof: '#5b5a58', door: '#345a78', shutter: '#e8e2d2' },
        { wall: '#ffffff', brick: '#c9b08e', trim: '#fdfbf4', roof: '#6a4436', door: '#7c2f2b', shutter: '#5a4334' }]
    }
  };

  Object.keys(HOMES).forEach(function (k) { HOMES[k].floorY = HOME_FLOOR; });

  /* Tiling maps, painted once per house and shared by its levels. They are
     pale, so the material colour gives the paint. One tile is one metre
     (roof: two). */
  function homeMaps(plan, paint) {
    var seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    function grain(g, w, h, n, a) {
      for (var i = 0; i < n; i++) {
        g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,' + a + ')' : 'rgba(255,255,255,' + a + ')';
        g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 5, 1);
      }
    }
    function tex(size, draw) {
      var cv = makeCanvas(size, size, draw);
      if (!cv) return null;
      var t = texFrom(cv);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      return t;
    }
    var maps = {};
    maps.siding = tex(256, function (g, w, h) {
      g.fillStyle = '#f3f3f3';
      g.fillRect(0, 0, w, h);
      var i, s;
      if (paint.batten) {
        for (i = 0; i < 3; i++) {       /* boards with a batten on each joint */
          s = (i + 0.5) * w / 3;
          g.fillStyle = 'rgba(0,0,0,0.30)'; g.fillRect(s + 8, 0, 5, h);
          g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(s - 11, 0, 3, h);
          g.fillStyle = '#ffffff'; g.fillRect(s - 8, 0, 16, h);
        }
      } else {
        for (i = 0; i < 7; i++) {       /* lapped boards, shaded under each lip */
          var y = i * h / 7, b = h / 7;
          var gr = g.createLinearGradient(0, y, 0, y + b);
          gr.addColorStop(0, '#9d9d9d'); gr.addColorStop(0.13, '#dedede');
          gr.addColorStop(0.3, '#f1f1f1'); gr.addColorStop(1, '#fbfbfb');
          g.fillStyle = gr; g.fillRect(0, y, w, b);
          g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(rnd() * w, y, 1, b);
        }
      }
      grain(g, w, h, 900, 0.03);
    });
    maps.brick = tex(256, function (g, w, h) {
      g.fillStyle = '#cfc8bd';
      g.fillRect(0, 0, w, h);
      for (var r = 0; r < 12; r++) {
        for (var c = -1; c < 4; c++) {
          var l = 200 + Math.floor(rnd() * 55);
          g.fillStyle = 'rgb(' + l + ',' + (l - 8) + ',' + (l - 12) + ')';
          g.fillRect(c * 64 + (r % 2) * 32 + 2, r * h / 12 + 2, 60, h / 12 - 3);
        }
      }
      grain(g, w, h, 2500, 0.06);
    });
    maps.roof = tex(256, function (g, w, h) {
      g.fillStyle = '#8a8a8a';
      g.fillRect(0, 0, w, h);
      for (var r = 0; r < 10; r++) {
        for (var c = -1; c < 9; c++) {
          var l = 185 + Math.floor(rnd() * 70), y = r * h / 10;
          g.fillStyle = 'rgb(' + l + ',' + l + ',' + l + ')';
          g.fillRect(c * 32 + (r % 2) * 16 + 1, y, 30, h / 10);
          g.fillStyle = 'rgba(0,0,0,0.38)'; g.fillRect(c * 32 + (r % 2) * 16, y + h / 10 - 3, 32, 3);
        }
      }
      grain(g, w, h, 5000, 0.07);
    });
    return maps;
  }

  /* One pane, w by h with its lower edge at y, deep behind the wall face. */
  function pane(glass, w, h, at, y, deep) {
    [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]].forEach(function (c) {
      var u = (c[0] - 0.5) * w;
      glass.at.push(at.x - at.nx * deep + at.nz * u, y + c[1] * h, at.z - at.nz * deep - at.nx * u);
      glass.uv.push(0.25 + 0.5 * c[0], 0.25 + 0.5625 * c[1]);
    });
  }

  function homeGeometry(points, uvs) {
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    return geo;
  }

  /* Flat polygon a, b, c(, d), counter-clockwise from its front. The map
     runs along a-b and up from it, in metres divided by tile. */
  function flat(corners, tile) {
    var a = corners[0], u = corners[1].clone().sub(a).normalize();
    var n = u.clone().cross(corners[2].clone().sub(a)).normalize();
    var v = n.clone().cross(u);
    var pos = [], uv = [];
    for (var i = 1; i + 1 < corners.length; i++) {
      [a, corners[i], corners[i + 1]].forEach(function (p) {
        var r = p.clone().sub(a);
        pos.push(p.x, p.y, p.z);
        uv.push(r.dot(u) / tile, r.dot(v) / tile);
      });
    }
    return homeGeometry(pos, uv);
  }

  /* The scene lights undersides with a strong grass green. White eaves
     would shine like green paint, so their colour takes the green out: as
     much as that slope gets from the ground light, or steep ones turn lilac. */
  function undersideTint(ny) {
    var down = Math.max(0, -ny), w = 0.5 - 0.5 * down;     /* share of sky */
    var red = 0.069 + 0.554 * w, green = 0.202 + 0.574 * w, blue = 0.042 + 0.958 * w;
    var less = down < 0.01 ? 1 : Math.max(0.42, Math.min(1, 0.575 * (red + blue) / green));
    return [1 + 0.1 * down, less, 1 + 0.15 * down];
  }

  function neutralUndersides(root) {
    var done = [];
    root.traverse(function (o) {
      if (!o.isMesh || !o.geometry.attributes.normal || Array.isArray(o.material)) return;
      if (o.userData.undersideTint) return;
      /* the geometry says so itself: buildings of one look share it */
      if (done.indexOf(o.geometry) < 0 && !o.geometry.userData.undersideTint) {
        o.geometry.userData.undersideTint = true;
        done.push(o.geometry);
        var n = o.geometry.attributes.normal, c = new Float32Array(n.count * 3), old = o.geometry.attributes.color;
        for (var i = 0; i < n.count; i++) {
          var tint = undersideTint(n.getY(i));
          c[i * 3] = (old ? old.getX(i) : 1) * tint[0];
          c[i * 3 + 1] = (old ? old.getY(i) : 1) * tint[1];
          c[i * 3 + 2] = (old ? old.getZ(i) : 1) * tint[2];
        }
        o.geometry.setAttribute('color', new THREE.BufferAttribute(c, 3));
      }
      o.userData.undersideTint = true;
      o.material.vertexColors = true;
    });
  }

  /* For a piece cut from such a mesh that no longer faces down once it has
     fallen: the colours as painted, or it lies there pink. */
  function paintedColours(geo) {
    var n = geo.attributes.normal, c = geo.attributes.color;
    if (!n || !c) return;
    for (var i = 0; i < n.count; i++) {
      var tint = undersideTint(n.getY(i));
      c.setXYZ(i, c.getX(i) / tint[0], c.getY(i) / tint[1], c.getZ(i) / tint[2]);
    }
  }

  /* Paint that has stood out in the weather: brush grain, rain runs and
     the grime that splashes up from the doorstep. */
  function weathered(css, rough) {
    var m = mat(css, rough);
    var picture = shared('weathered', function () {
    var cv = makeCanvas(WHITE.w, WHITE.h, function (g, w, h) {
      var seed = 11;
      function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
      g.fillStyle = '#f4f4f4';
      g.fillRect(0, 0, w, h);
      for (var i = 0; i < 700; i++) {
        g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.35)';
        g.fillRect(rnd() * w, rnd() * h, 1, 4 + rnd() * 22);
      }
      var low = g.createLinearGradient(0, h * 0.7, 0, h);
      low.addColorStop(0, 'rgba(90,72,50,0)');
      low.addColorStop(1, 'rgba(90,72,50,0.45)');
      g.fillStyle = low;
      g.fillRect(0, h * 0.7, w, h * 0.3);
      for (i = 0; i < 90; i++) {                 /* scuffs and flaked paint */
        g.fillStyle = 'rgba(70,55,40,' + (0.15 + rnd() * 0.3) + ')';
        g.fillRect(rnd() * w, h - rnd() * rnd() * h * 0.45, 1 + rnd() * 2.5, 1 + rnd() * 1.5);
      }
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, WHITE.px, WHITE.px);
    });
    return cv && texFrom(cv);
    });
    if (picture) { picture.needsUpdate = true; m.map = picture; }
    return m;
  }

  /* a corner of the weathered paint picture left pure white */
  var WHITE = { px: 8, w: 128, h: 256 };

  /* Lets the parts of one group share a draw with its painted ones: the
     bare ones take the same picture at its white corner, which leaves their
     colour as it was, and every part's colour goes into the vertices. */
  function onOnePicture(group, picture) {
    var u = WHITE.px / 2 / WHITE.w, v = 1 - WHITE.px / 2 / WHITE.h;
    group.children.forEach(function (o) {
      if (!o.material.map) {
        var uv = o.geometry.attributes.uv;
        for (var i = 0; i < uv.count; i++) uv.setXY(i, u, v);
      }
      o.material = o.material.clone();       /* brass is on the jamb too */
      o.material.map = picture;              /* one texture, not a twin each */
      o.material.userData.tinted = true;
    });
  }

  /* The front door in its doorway: jamb, stop, sill, hinges and strike plate
     stay with the house; the leaf, its handles and latch hang on the hinge
     that is returned. It opens inward, by a positive rotation.y. */
  function frontDoor(plan, paint, trimMat, band, put) {
    var fx = plan.front.x, fz = plan.front.z, F = plan.floorY;
    var W = HOME_DOOR.w, H = HOME_DOOR.h, dw = DOOR_LEAF, dh = H - 0.045;
    var brass = mat('#c9a960', 0.3), steel = mat('#8d8a82', 0.35);
    var coat = paint.plain ? mat : weathered;
    var jamb = coat(paint.trim, 0.55);
    var near = band !== 'far';
    [-1, 1].forEach(function (s) {
      put(0.03, H, 0.15, jamb, fx + s * (W / 2), F, fz - 0.075);
      if (near) put(0.012, H - 0.03, 0.02, jamb, fx + s * (W / 2 - 0.02), F, fz - 0.045);
    });
    put(W, 0.03, 0.15, jamb, fx, F + H - 0.028, fz - 0.075);
    if (near) put(W - 0.04, 0.012, 0.02, jamb, fx, F + H - 0.038, fz - 0.045);
    put(W + 0.02, 0.026, 0.22, mat('#6e6255', 0.6), fx, F - 0.01, fz - 0.06);
    if (near) {
      put(W - 0.06, 0.005, 0.05, steel, fx, F + 0.016, fz - 0.04);
      put(0.006, 0.11, 0.028, brass, fx + W / 2 - 0.017, F + 0.95, fz - 0.082);
      [0.22, 1.0, 1.78].forEach(function (y) {
        put(0.008, 0.11, 0.03, steel, fx - W / 2 + 0.017, F + y, fz - 0.092);
        put(0.016, 0.11, 0.016, steel, fx - W / 2 + 0.018, F + y, fz - 0.108);
      });
    }

    var hinge = new THREE.Group();
    hinge.name = 'front-door';
    hinge.position.set(fx - dw / 2, F, fz - 0.08);
    var leaf = coat(paint.door, 0.45), sunk = coat(paint.door, 0.6);
    if (paint.plain) sunk = sunk.clone();      /* mat() hands out shared ones */
    sunk.color.multiplyScalar(0.72);
    function part(w, h, d, material, x, y, z) { hinge.add(box(w, h, d, material, x, y, z)); }
    part(dw, dh, 0.045, leaf, dw / 2, 0.02, 0);
    [1, -1].forEach(function (s) {
      [[0.27, 0.2, 0.62], [0.65, 0.2, 0.62], [0.27, 0.95, 0.5], [0.65, 0.95, 0.5]].forEach(function (r) {
        part(0.28, r[2], 0.012, sunk, r[0], r[1], s * 0.024);
      });
      part(0.68, 0.3, 0.012, mat('#5c7284', 0.15), dw / 2, 1.62, s * 0.024);
      part(0.045, 0.17, 0.008, brass, dw - 0.07, 0.93, s * 0.028);      /* backplate */
      part(0.02, 0.02, 0.04, brass, dw - 0.07, 1.01, s * 0.045);        /* spindle */
      part(0.12, 0.022, 0.018, brass, dw - 0.115, 1.009, s * 0.068);    /* lever */
      part(0.04, 0.04, 0.012, brass, dw - 0.07, 1.17, s * 0.03);        /* deadbolt */
    });
    part(0.004, 0.16, 0.026, steel, dw, 0.93, 0);
    part(0.012, 0.022, 0.014, brass, dw + 0.004, 1.0, 0);               /* latch bolt */
    if (near) part(dw - 0.08, 0.2, 0.004, steel, dw / 2, 0.035, 0.0245); /* kick plate */
    if (leaf.map) onOnePicture(hinge, leaf.map);
    mergeStaticParts(hinge, 'door|' + [fx, fz, F, paint.trim, paint.door, !!paint.plain].join('|'));
    shades(hinge, false);
    return hinge;
  }

  /* A shut leaf stands back in its doorway and its shadow shows nowhere: it
     is left out of the shadow map, which draws each thing once more. */
  function shades(hinge, open) {
    hinge.traverse(function (o) { if (o.isMesh) o.castShadow = open; });
  }

  /* What homes.js needs of the door, in the house's own coordinates.
     angle: radians, 0 shut, up to maxAngle open. All levels of detail
     swing together. opening: the clear way through, between the jambs.
     bounds(): the footprint of the leaf as it stands, like a collider. */
  function doorControl(lod, plan) {
    var hinges = [];
    lod.traverse(function (o) { if (o.name === 'front-door') hinges.push(o); });
    var door = {
      maxAngle: 1.65,
      opening: { x: plan.front.x, z: plan.front.z, width: HOME_DOOR.w - 0.03, height: HOME_DOOR.h - 0.028,
        floorY: plan.floorY, depth: 0.15 },
      get angle() { return hinges[0].rotation.y; },
      set angle(a) {
        a = Math.max(0, Math.min(door.maxAngle, a));
        hinges.forEach(function (h) { h.rotation.y = a; h.updateMatrixWorld(true); shades(h, a > 0); });
      },
      bounds: function () {
        var h = hinges[0], c = Math.cos(h.rotation.y), s = Math.sin(h.rotation.y);
        var xs = [], zs = [];
        [0, DOOR_LEAF].forEach(function (x) {
          [-0.0225, 0.0225].forEach(function (z) {
            xs.push(h.position.x + x * c + z * s);
            zs.push(h.position.z - x * s + z * c);
          });
        });
        return { x0: Math.min.apply(null, xs), x1: Math.max.apply(null, xs),
          z0: Math.min.apply(null, zs), z1: Math.max.apply(null, zs), top: plan.floorY + HOME_DOOR.h };
      }
    };
    return door;
  }

  /* bay: the side of the door a bay window is wanted on, -1 or 1, or 0 */
  function home(kind, paintIndex, bay) {
    var plan = HOMES[kind] || HOMES.cottage;
    var paint = plan.paints[(paintIndex || 0) % plan.paints.length];
    /* one set for all the houses of this kind and paint */
    var maps = paint.maps || (paint.maps = homeMaps(plan, paint));
    var lod = buildingLOD('home', function (band) {
      return homeLevel(HOMES[kind] ? kind : 'cottage', plan, paint, maps, band, bay);
    });
    neutralUndersides(lod);
    lod.userData.frontDoor = doorControl(lod, plan);
    glaze(lod);
    return lod;
  }

  function homeLevel(kind, plan, paint, maps, band, bay) {
    var g = new THREE.Group();
    g.name = 'home-' + kind;
    var F = HOME_FLOOR, top = F + HOME_WALL;
    var near = band !== 'far';
    function V(x, y, z) { return new THREE.Vector3(x, y, z); }
    function mapped(map, css, rough) {
      var m = mat(css, rough);
      m.map = map;
      return m;
    }
    var brickWall = !!paint.brick;
    var wallMat = mapped(brickWall ? maps.brick : maps.siding, brickWall ? paint.brick : paint.wall, 0.82);
    var brickMat = mapped(maps.brick, paint.brick || '#9a5a46', 0.88);
    var roofMat = mapped(maps.roof, paint.roof, 0.9);
    var glass = g.userData.glass = { at: [], uv: [] };
    var lofts = g.userData.lofts = [];      /* small rooms behind panes the plan does not have */
    var trimMat = mat(paint.trim, 0.5);
    var stone = mat('#a7a297', 0.9);
    var deck = mat('#8d7f6d', 0.75);

    function add(geo, material) {
      var m = prep(new THREE.Mesh(geo, material));
      g.add(m);
      return m;
    }
    function put(w, h, d, material, x, y, z) {
      var b = box(w, h, d, material, x, y, z);
      g.add(b);
      return b;
    }

    /* ---- one wall, with holes; its fittings stand in the wall's frame ---- */
    function wall(p, q, holes, y0, y1, material) {
      var L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      var dx = (q[0] - p[0]) / L, dz = (q[1] - p[1]) / L;
      var us = [0, L], ys = [y0, y1];
      holes.forEach(function (h) { us.push(h.u0, h.u1); ys.push(h.y0, h.y1); });
      function up(a, b) { return a - b; }
      us.sort(up); ys.sort(up);
      var pos = [], uv = [];
      for (var i = 1; i < us.length; i++) {
        for (var j = 1; j < ys.length; j++) {
          var a = us[i - 1], b = us[i], c = ys[j - 1], d = ys[j];
          if (b - a < 1e-4 || d - c < 1e-4) continue;
          var open = holes.some(function (h) {
            return a + b > 2 * h.u0 && a + b < 2 * h.u1 && c + d > 2 * h.y0 && c + d < 2 * h.y1;
          });
          if (open) continue;
          [[a, c], [b, c], [b, d], [a, c], [b, d], [a, d]].forEach(function (k) {
            pos.push(p[0] + dx * k[0], k[1], p[1] + dz * k[0]);
            uv.push(k[0], k[1]);
          });
        }
      }
      add(homeGeometry(pos, uv), material || wallMat);
    }
    /* part on a wall: u, y from its centre, out from the wall face */
    function fitting(at, w, h, d, material, u, y, out) {
      var m = prep(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material));
      m.rotation.y = Math.atan2(at.nx, at.nz);
      m.position.set(at.x + at.nz * u + at.nx * out, y, at.z - at.nx * u + at.nz * out);
      g.add(m);
      return m;
    }
    function windowOn(at, w, h, y, style) {
      var mid = y + h / 2;
      pane(glass, w, h, at, y, 0.05);
      var t = 0.11;
      fitting(at, t, h + t, 0.13, trimMat, -w / 2 - t / 2, mid, 0.005);
      fitting(at, t, h + t, 0.13, trimMat, w / 2 + t / 2, mid, 0.005);
      fitting(at, w + 2 * t + 0.08, 0.15, 0.16, trimMat, 0, y + h + 0.075, 0.02);
      fitting(at, w + 2 * t + 0.1, 0.07, 0.24, trimMat, 0, y - 0.035, 0.05);
      if (!near) return;
      var bars = w > 1.9 ? 3 : w > 0.95 ? 2 : 1;
      for (var i = 1; i < bars; i++) fitting(at, 0.05, h, 0.05, trimMat, -w / 2 + w * i / bars, mid, -0.03);
      fitting(at, w, 0.055, 0.055, trimMat, 0, y + h * 0.52, -0.03);
      if (style === 'plain') return;
      if (paint.shutter && w < 1.9 && w > 0.95) {
        var sh = mat(paint.shutter, 0.6), sw = Math.min(0.46, w * 0.32);
        [-1, 1].forEach(function (s) {
          var u = s * (w / 2 + t + sw / 2 + 0.03);
          fitting(at, sw, h + 0.1, 0.045, sh, u, mid, 0.025);
          /* raised rails make two sunk panels */
          [-0.5, 0, 0.5].forEach(function (k) {
            fitting(at, sw, 0.08, 0.03, sh, u, mid + k * (h + 0.02), 0.055);
          });
          [-1, 1].forEach(function (k) {
            fitting(at, 0.06, h + 0.1, 0.03, sh, u + k * (sw / 2 - 0.03), mid, 0.055);
          });
        });
      }
      if (style === 'flowers') {
        fitting(at, w + 0.1, 0.2, 0.22, mat('#6b4a33', 0.8), 0, y - 0.2, 0.15);
        for (var f = 0; f < Math.round(w * 7); f++) {
          var bloom = add(new THREE.IcosahedronGeometry(0.06 + (f % 3) * 0.015, 0),
            mat(['#4f7a3a', '#d2453f', '#5b8a43', '#f0d9e0', '#e58a3a'][f % 5], 0.9));
          var u = -w / 2 + (f + 0.5) / Math.round(w * 7) * w;
          bloom.position.set(at.x + at.nz * u + at.nx * (0.13 + (f % 2) * 0.05),
            y - 0.06 + (f % 3) * 0.03, at.z - at.nx * u + at.nz * (0.13 + (f % 2) * 0.05));
        }
      }
    }

    /* ---- roofs: tiles on top, boards underneath and along the edges ---- */
    function slab(corners) {            /* corners seen from above, a-b along the eaves */
      var n = corners[1].clone().sub(corners[0]).cross(corners[2].clone().sub(corners[0])).normalize();
      var low = corners.map(function (p) { return p.clone().addScaledVector(n, -0.13); });
      add(flat(corners, 2), roofMat);
      add(flat(low.slice().reverse(), 1), trimMat);
      for (var i = 0; i < corners.length; i++) {
        var j = (i + 1) % corners.length;
        add(flat([low[i], low[j], corners[j], corners[i]], 1), trimMat);
      }
    }
    /* ridge along local X, or along Z when alongZ */
    function gable(cx, cz, len, span, y, rise, alongZ, over, ends, hole) {
      function P(u, h, v) { return alongZ ? V(cx + v, y + h, cz - u) : V(cx + u, y + h, cz + v); }
      var half = span / 2, slope = rise / half, o = over === undefined ? 0.45 : over;
      var e = half + o, l = len / 2 + Math.min(o, 0.35), lift = 0.14;
      slab([P(-l, lift - o * slope, e), P(l, lift - o * slope, e), P(l, rise + lift, 0), P(-l, rise + lift, 0)]);
      slab([P(l, lift - o * slope, -e), P(-l, lift - o * slope, -e), P(-l, rise + lift, 0), P(l, rise + lift, 0)]);
      var cap = put(alongZ ? 0.2 : 2 * l, 0.07, alongZ ? 2 * l : 0.2, mat(paint.roof, 0.9), cx, y + rise + lift - 0.03, cz);
      cap.castShadow = false;
      (ends || [1, -1]).forEach(function (s) {
        var x = s * len / 2;
        if (!hole) return add(flat([P(x, 0, s * half), P(x, 0, -s * half), P(x, rise, 0)], 1), wallMat);
        /* round a window in its middle, hole: [half its width, low, high] */
        var w = hole[0], side = rise * (1 - w / half), pos = [], uv = [];
        [[[-half, 0], [-w, 0], [-w, side]], [[w, 0], [half, 0], [w, side]],
          [[-w, 0], [w, 0], [w, hole[1]], [-w, hole[1]]],
          [[-w, hole[2]], [w, hole[2]], [w, side], [0, rise], [-w, side]]].forEach(function (c) {
          for (var i = 1; i + 1 < c.length; i++) {
            [c[0], c[i], c[i + 1]].forEach(function (k) {
              var p = P(x, k[1], -s * k[0]);
              pos.push(p.x, p.y, p.z);
              uv.push(k[0] + half, k[1]);
            });
          }
        });
        add(homeGeometry(pos, uv), wallMat);
      });
    }
    function hip(w, d, y, rise, o) {
      var W = w / 2 + o, D = d / 2 + o, r = w / 2 - d / 2;
      var A = V(-W, y, D), B = V(W, y, D), C = V(W, y, -D), E = V(-W, y, -D);
      var L = V(-r, y + rise, 0), R = V(r, y + rise, 0);
      slab([A, B, R, L]); slab([B, C, R]); slab([C, E, L, R]); slab([E, A, L]);
      put(2 * W - 0.1, 0.04, 2 * D - 0.1, trimMat, 0, y - 0.16, 0);
      put(2 * r, 0.08, 0.22, mat(paint.roof, 0.9), 0, y + rise - 0.03, 0);
    }
    var chimneys = [];         /* [x, z, w, d], for building-damage.js */
    function chimney(x, z, y1, w, d, yb) {
      yb = yb || 0;
      chimneys.push([x, z, w, d]);
      add(flatBox(w, y1 - yb, d, x, yb, z), brickMat);
      put(w + 0.14, 0.14, d + 0.14, stone, x, y1, z);
      if (near) {
        [-1, 1].forEach(function (s) {
          g.add(cyl(0.11, 0.32, mat('#a65f43', 0.85), x + (w > d ? s * w / 4 : 0), y1 + 0.14, z + (w > d ? 0 : s * d / 4), 10));
        });
      }
    }
    /* box with its map in metres */
    function flatBox(w, h, d, x, y, z) {
      var geo = new THREE.BoxGeometry(w, h, d), uv = geo.attributes.uv;
      for (var i = 0; i < 24; i++) {
        uv.setXY(i, uv.getX(i) * (i < 8 ? d : w), uv.getY(i) * (i > 7 && i < 16 ? d : h));
      }
      geo.translate(x, y + h / 2, z);
      return geo;
    }
    function post(x, z, y0, y1, w) {
      put(w, y1 - y0, w, trimMat, x, y0, z);
      put(w + 0.09, 0.12, w + 0.09, trimMat, x, y0, z);
      put(w + 0.09, 0.1, w + 0.09, trimMat, x, y1 - 0.1, z);
    }
    function railing(x0, z0, x1, z1) {
      var L = Math.hypot(x1 - x0, z1 - z0), alongZ = Math.abs(z1 - z0) > Math.abs(x1 - x0);
      [0.12, 0.86].forEach(function (y) {
        put(alongZ ? 0.06 : L, 0.07, alongZ ? L : 0.06, trimMat, (x0 + x1) / 2, F + y, (z0 + z1) / 2);
      });
      if (!near) return;
      var n = Math.floor(L / 0.15);
      for (var i = 1; i < n; i++) {
        put(0.035, 0.7, 0.035, trimMat, x0 + (x1 - x0) * i / n, F + 0.17, z0 + (z1 - z0) * i / n);
      }
    }
    /* lean-to roof over a porch, sloping down to +Z */
    function lean(x0, x1, zWall, zEdge, yWall, yEdge) {
      slab([V(x0, yEdge, zEdge), V(x1, yEdge, zEdge), V(x1, yWall, zWall), V(x0, yWall, zWall)]);
    }
    function steps(x, z, w) {
      put(w, F * 0.5, 0.34, stone, x, 0, z + 0.17);
      if (near) put(0.86, 0.02, 0.5, mat('#5a4636', 1), plan.front.x, F, plan.front.z + 0.36);
    }

    /* ---- walls ---- */
    var fitted = bay && plan.bays ? plan.bays[bay < 0 ? 0 : plan.bays.length - 1] : -1;
    var n = plan.outline.length;
    for (var i = 0; i < n; i++) {
      var p = plan.outline[i], q = plan.outline[(i + 1) % n];
      var L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      var dir = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
      var holes = [];
      var along = function (x, z) {
        var u = (x - p[0]) * dir[0] + (z - p[1]) * dir[1];
        var off = Math.abs((x - p[0]) * dir[1] - (z - p[1]) * dir[0]);
        return off < 0.02 && u > 0 && u < L ? u : null;
      };
      var at = function (x, z) { return { x: x, z: z, nx: -dir[1], nz: dir[0] }; };
      plan.windows.forEach(function (w, k) {
        var u = along(w[0], w[1]);
        if (u === null) return;
        holes.push({ u0: u - w[2] / 2, u1: u + w[2] / 2, y0: F + w[4], y1: F + w[4] + w[3] });
        if (k === fitted) {
          bayOn(g, at(w[0], w[1]), w[2], F + w[4], F + w[4] + w[3], wallMat, trimMat, roofMat);
          return;
        }
        windowOn(at(w[0], w[1]), w[2], w[3], F + w[4],
          kind === 'cottage' && w[1] === plan.front.z ? 'flowers' : '');
      });
      var du = along(plan.front.x, plan.front.z);
      if (du !== null) {
        holes.push({ u0: du - HOME_DOOR.w / 2, u1: du + HOME_DOOR.w / 2, y0: F, y1: F + HOME_DOOR.h });
        var f = at(plan.front.x, plan.front.z), c = HOME_DOOR;
        [-1, 1].forEach(function (s) {
          fitting(f, 0.13, c.h + 0.06, 0.24, trimMat, s * (c.w / 2 + 0.065), F + c.h / 2, -0.03);
        });
        fitting(f, c.w + 0.4, 0.17, 0.28, trimMat, 0, F + c.h + 0.085, -0.01);
        if (near) {                      /* wall lamp and house number */
          fitting(f, 0.1, 0.2, 0.1, mat('#2c2c2e', 0.5), c.w / 2 + 0.36, F + 1.85, 0.07);
          fitting(f, 0.07, 0.12, 0.07, mat('#fff0c8', 0.3), c.w / 2 + 0.36, F + 1.83, 0.1);
          fitting(f, 0.24, 0.13, 0.02, mat('#2c2c2e', 0.5), c.w / 2 + 0.36, F + 1.5, 0.012);
        }
      }
      var garage = near && plan.garage ? along(plan.garage, plan.front.z) : null;
      if (garage !== null) holes.push({ u0: garage - 1.3, u1: garage + 1.3, y0: 1.77, y1: 2.13 });
      wall(p, q, holes, 0, top);
      /* stone foot and corner boards */
      var mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
      fitting(at(mx, mz), L + 0.08, F - 0.01, 0.08, stone, 0, F / 2, 0.0);
      if (!brickWall) put(0.2, top, 0.2, trimMat, p[0] - 0.06 * Math.sign(p[0]), 0, p[1] - 0.06 * Math.sign(p[1]));
      if (near && !brickWall) fitting(at(mx, mz), L, 0.16, 0.05, trimMat, 0, top - 0.1, 0.02);
    }

    /* ---- what makes each kind itself ---- */
    var size = { x: 0, z: 0, height: top };
    var fx = plan.front.x, fz = plan.front.z;
    if (kind === 'cottage') {
      gable(0, 0, 9.4, 8, top, 3.7, false, 0.5);
      chimney(-5.05, 0.75, top + 4.2, 0.7, 1.1);
      [-2.5, 2.9].forEach(function (x) {   /* dormers */
        var z = 2.75, w = 1.7, y = top + 0.95;
        wall([x - w / 2, z], [x + w / 2, z], [{ u0: w / 2 - 0.425, u1: w / 2 + 0.425, y0: y + 0.2, y1: y + 1.15 }], y - 0.1, y + 1.35);
        [-1, 1].forEach(function (s) {
          wall(s < 0 ? [x - w / 2, z - 2.6] : [x + w / 2, z], s < 0 ? [x - w / 2, z] : [x + w / 2, z - 2.6], [], y - 0.6, y + 1.35);
        });
        gable(x, z - 1.3, 2.6, w, y + 1.35, 0.85, true, 0.2, [-1]);
        windowOn({ x: x, z: z, nx: 0, nz: 1 }, 0.85, 0.95, y + 0.2, 'plain');
        lofts.push({ x: x, z: z, w: 1.5, h: 1.3, d: 1.7, y: y, win: [0.85, 0.95, 0.2] });
      });
      /* gabled porch */
      put(2.9, F, 1.7, deck, fx, 0, fz + 0.85);
      steps(fx, fz + 1.7, 1.7);
      post(fx - 1.2, fz + 1.45, F, F + 2.6, 0.17);
      post(fx + 1.2, fz + 1.45, F, F + 2.6, 0.17);
      put(2.7, 0.2, 0.2, trimMat, fx, F + 2.6, fz + 1.45);
      [-1, 1].forEach(function (s) { put(0.17, 0.2, 1.5, trimMat, fx + s * 1.2, F + 2.6, fz + 0.75); });
      gable(fx, fz + 0.45, 2.3, 2.7, F + 2.82, 1.15, true, 0.25, [-1]);
      railing(fx - 1.2, fz + 0.1, fx - 1.2, fz + 1.4);
      railing(fx + 1.2, fz + 0.1, fx + 1.2, fz + 1.4);
      size.x = 9.4; size.z = 8;
    } else if (kind === 'bungalow') {
      gable(0, 0.9, 10.8, 11, top, 2.45, true, 0.75, null, [0.85, 0.6, 1.35]);
      chimney(5.85, 1.0, top + 1.9, 0.75, 1.3);
      put(11, F, 2.0, deck, 0, 0, fz + 1.0);
      steps(fx, fz + 2.0, 2.0);
      /* tapered posts on brick piers carry the wide gable */
      [-5.1, -2.1, 2.1, 5.1].forEach(function (x) {
        add(flatBox(0.62, 1.05, 0.62, x, 0, fz + 1.65), brickMat);
        put(0.74, 0.09, 0.74, stone, x, 1.05, fz + 1.65);
        var t = add(new THREE.CylinderGeometry(0.2, 0.33, top - 1.14 - 0.24, 4, 1).rotateY(Math.PI / 4), trimMat);
        t.position.set(x, 1.14 + (top - 1.38) / 2, fz + 1.65);
      });
      put(11, 0.26, 0.3, trimMat, 0, top - 0.26, fz + 1.65);
      [[-4.7, -2.5], [2.5, 4.7]].forEach(function (r) { railing(r[0], fz + 1.65, r[1], fz + 1.65); });
      add(flat([V(-5.5, top, fz), V(-5.5, top, fz + 1.8), V(5.5, top, fz + 1.8), V(5.5, top, fz)].reverse(), 1), trimMat);
      windowOn({ x: 0, z: 0.9 + 5.4, nx: 0, nz: 1 }, 1.7, 0.75, top + 0.6, 'plain');
      lofts.push({ x: 0, z: 6.3, w: 2.6, h: 1.65, d: 3, y: top + 0.1, win: [1.7, 0.75, 0.5] });
      if (near) {                          /* knee braces under the eaves */
        [-4.4, -2.2, 2.2, 4.4].forEach(function (x) {
          /* on the gable wall (z 6.3): a cleat, a lookout touching the roof
             boards above, and a straight strut let into both */
          var under = top + 2.45 * (1 - Math.abs(x) / 5.5), wood = mat(paint.shutter, 0.7);
          put(0.12, 0.62, 0.08, wood, x, under - 0.62, 6.34);
          put(0.12, 0.12, 0.34, wood, x, under - 0.095, 6.47);
          var dz = 0.2, dy = 0.45;
          var strut = put(0.09, 0.09, Math.hypot(dz, dy), wood, x, under - 0.3 - 0.045, 6.36 + dz / 2);
          strut.rotation.x = -Math.atan2(dy, dz);
        });
      }
      size.x = 11; size.z = 9;
    } else if (kind === 'farmhouse') {
      /* narrow eaves: they cross above the ceilings where the roofs meet */
      gable(0, -1, 12.2, 6.2, top, 2.9, false, 0.3);
      gable(-3.6, 1.55, 6.3, 5, top, 2.9, true, 0.2, [-1], [0.45, 0.55, 1.6]);
      windowOn({ x: -3.6, z: 4.7, nx: 0, nz: 1 }, 0.9, 1.05, top + 0.55, 'plain');
      lofts.push({ x: -3.6, z: 4.7, w: 1.6, h: 1.8, d: 2.6, y: top + 0.1, win: [0.9, 1.05, 0.45] });
      chimney(6.45, -1.2, top + 3.6, 0.7, 1.1);
      var px0 = -1.1, px1 = 6.1, pz = 4.1;
      put(px1 - px0, F, pz - 2.1, deck, (px0 + px1) / 2, 0, (pz + 2.1) / 2);
      steps(fx, pz, 1.7);
      lean(px0 + 0.02, px1 + 0.3, 2.12, pz + 0.3, top + 0.12, F + 2.42);
      put(px1 - px0 - 0.1, 0.2, 0.16, trimMat, (px0 + px1) / 2, F + 2.2, pz - 0.15);
      [px0 + 0.15, 1.5, 3.7, px1 - 0.15].forEach(function (x) { post(x, pz - 0.15, F, F + 2.24, 0.16); });
      railing(1.6, pz - 0.15, 3.6, pz - 0.15);
      railing(3.8, pz - 0.15, px1 - 0.2, pz - 0.15);
      railing(px1 - 0.15, 2.2, px1 - 0.15, pz - 0.25);
      size.x = 12.2; size.z = 8.8;
    } else {
      hip(14.6, 7.8, top + 0.02, 2.2, 0.65);
      chimney(1.2, -1.4, top + 2.6, 1.1, 0.7, top);
      put(4.2, F, 1.4, stone, 0.2, 0, fz + 0.7);
      steps(fx, fz + 1.4, 1.7);
      post(fx - 1.05, fz + 0.5, F, top - 0.12, 0.15);
      post(fx + 1.05, fz + 0.5, F, top - 0.12, 0.15);
      /* sectional garage door with a row of panes */
      var gx = plan.garage, gd = { x: gx, z: fz, nx: 0, nz: 1 };
      if (near) {          /* round the panes, in a wall that is open there */
        fitting(gd, 2.95, 1.78, 0.08, trimMat, 0, 0.89, 0.02);
        fitting(gd, 2.95, 0.24, 0.08, trimMat, 0, 2.24, 0.02);
        [-1.02 - 0.3675, -0.68, 0, 0.68, 1.02 + 0.3675].forEach(function (u, i) {
          fitting(gd, i % 4 ? 0.16 : 0.215, 0.34, 0.08, trimMat, u, 1.95, 0.02);
        });
        lofts.push({ x: gx, z: fz, w: 3.1, h: 2.5, d: 5, y: 0.03, garage: true, win: [2.6, 0.34, 1.75] });
      } else fitting(gd, 2.95, 2.36, 0.08, trimMat, 0, 1.18, 0.02);
      for (var r = 0; r < 4; r++) {
        for (var k = 0; k < 4; k++) {
          var gu = -1.02 + k * 0.68, gy = 0.3 + r * 0.55;
          if (r === 3 && near) {
            pane(glass, 0.52, 0.34, { x: gx + gu, z: fz, nx: 0, nz: 1 }, gy - 0.17, 0);
          }
          if (r < 3 || !near) fitting(gd, 0.58, 0.42, 0.03, mat('#e3ddcf', 0.5), gu, gy, 0.075);
        }
      }
      put(3.3, 0.03, 3.4, mat('#a39f96', 0.95), gx, 0, fz + 1.7);
      size.x = 14.6; size.z = 7.8;
    }

    if (near) {                            /* low shrubs along the front wall */
      plan.windows.forEach(function (w, k) {
        if (w[1] !== plan.outline[0][1] || kind === 'bungalow') return;
        for (var b = 0; b < 4; b++) {
          var shrub = add(new THREE.IcosahedronGeometry(0.3 + ((b * 7 + k) % 3) * 0.05, 1),
            mat(['#4c6b36', '#587a3e', '#446232'][(b + k) % 3], 1));
          shrub.scale.y = 0.85;
          shrub.position.set(w[0] - 0.9 + b * 0.6, 0.22, w[1] + 0.5 + (b % 2) * 0.12);
        }
      });
    }

    var hinge = frontDoor(plan, paint, trimMat, band, put);
    if (band === 'full') g.userData.door = hinge;

    if (RC.models.residentialDetail) {
      /* the back wall is the outline's last side */
      var rear = Math.min.apply(null, plan.outline.map(function (p) { return p[1]; }));
      var ends = plan.outline.filter(function (p) { return p[1] === rear; }).map(function (p) { return p[0]; });
      RC.models.residentialDetail.drains(g, [[Math.min.apply(null, ends) + 0.24, rear],
        [Math.max.apply(null, ends) - 0.24, rear]], top, band);
    }

    mergeStaticParts(g, 'home|' + kind + '|' + plan.paints.indexOf(paint));
    g.add(hinge);
    g.userData.size = size;
    g.userData.doorSide = '+z';
    g.userData.kind = kind;
    g.userData.plan = plan;
    g.userData.floorY = HOME_FLOOR;
    g.userData.wallHeight = HOME_WALL;
    g.userData.wallFinish = brickWall ? 'brick' : paint.batten ? 'batten' : 'lap';
    g.userData.wallColour = paint.brick || paint.wall;
    g.userData.construction = { walls: brickWall ? 'masonry' : 'timber' };
    g.userData.trimColour = paint.trim;
    g.userData.roofColour = paint.roof;
    g.userData.chimneys = chimneys;
    g.userData.doorSize = HOME_DOOR;
    return g;
  }

  models.buildings = {
    hospital: hospital,
    shop: shop,
    blueHouse: blueHouse,
    station: station,
    airportHangar: airportHangar,
    clinic: clinic,
    house: house,
    home: home,
    paintedColours: paintedColours,
    undersideTint: undersideTint,
    homePlans: HOMES,
    tintPaleBuilding: tintPaleBuilding,
    /* for models/residential-detail.js */
    kit: { mat: mat, matte: matte, box: box, prep: prep, makeCanvas: makeCanvas, texFrom: texFrom,
      merge: mergeStaticParts, glaze: glaze,
      plane: facePlane, door: frontDoor, doorControl: doorControl, canvas: makeCanvas, texture: texFrom, lod: buildingLOD, atBand: atBand, undersides: neutralUndersides, lit: litShader },
    setNight: setNight
  };
})();
