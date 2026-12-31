/* Real Car — js/models/street.js: street furniture and mission markers.
 * Classic script; defines window.RC.models.street. Needs
 * js/vendor/three.min.js (window.THREE); works standalone — no other RC
 * file is needed to build the meshes.
 *
 * Conventions (projects/real-car/plan.md addendum 2): units are meters,
 * +Y up, north = -Z. Every factory returns a NEW THREE.Group (or Mesh for
 * single-plane road paint) whose origin is at the ground center.
 * userData.size = {x, z, height} in meters (extents along X, Z and Y;
 * road paint is flat, so height is 0; its 0.03 m surface offset is
 * placement above the road, not a Y extent). userData.doorSide is N/A:
 * these street props have no entrance or canopy.
 * Models face -Z at rotation.y = 0 unless noted; the world rotates them
 * to match the road. THREE is only touched inside function bodies, never
 * at top level, so script order never matters. Materials are created per
 * call — no module-level material caches, so a per-instance tint or
 * dispose never leaks into other instances. All textures are
 * canvas-generated in this file — no external images (file:// rule).
 * Factories also work with global.THREE set and no document (textures
 * fall back to plain colors).
 *
 *   trafficLight()   pole at the origin, arm along +X, signal head at the
 *                   arm end with three lamps stacked red/yellow/green on
 *                   its -Z face (the face looking at oncoming traffic at
 *                   rotation.y = 0). The static parts (pole, arm, base,
 *                   head housing, cap, visor hoods) are merged into ONE
 *                   mesh whose per-vertex color, roughness and metalness
 *                   carry each part's own values; only the three lamps
 *                   stay separate meshes. userData.lamps = {red, yellow, green}
 *                   holds the three emissive lamp MATERIALS; the world
 *                   switches them per approach, e.g.
 *                     lamps.red.emissiveIntensity = on ? 1 : 0.05
 *                   Default state: red on, yellow/green dim.
 *   streetlight()    9 m pole at the origin, arm along +X, lamp head with
 *                   an emissive warm-white lamp material in
 *                   userData.lamps = {lamp}. The head glows at night and
 *                   stays a dim lens (0.05) in bright day: each lamp
 *                   polls the night trigger per rendered frame (its
 *                   onBeforeRender), consuming RC.daycycle.isNight()
 *                   when that module is present and otherwise falling
 *                   back to the dusk preset in RC.data.atmosphere.dusk
 *                   as the on-trigger (lamps light once the live sun
 *                   drops to the dusk intensity). At night the head also
 *                   casts a visible warm pool on the road beneath it
 *                   (mesh named 'lampPool': additive radial-gradient
 *                   ground disc, 12 m across the road and 18 m along it,
 *                   centered a little roadward of the head so the pool
 *                   reads on the road) — same trigger, same per-frame
 *                   poll, opacity 0 in bright day. userData.size covers
 *                   the pole, arm and head; the pool is a light effect
 *                   on the ground, not part of the physical size.
 *                   Placement — every 60 m along the arterials, alternating
 *                   sides, and behind both highway guardrails — is the world's;
 *                   the pole, arm and head style here is the maker's
 *                   choice.
 *   guardrail(length) W-beam guardrail segment running along X, centered
 *                   on the origin, rail face toward +Z (rotate so the
 *                   face looks at the road). length in meters, default 8;
 *                   posts every 2 m. userData.size.x = length.
 *   gantry(signs)    highway overhead sign gantry spanning X (posts at
 *                   x = +-10, truss beam at y ~6, two green sign boards
 *                   hanging at x = -+4.5, faces toward -Z). signs is
 *                   undefined (blank bordered boards), a string (both
 *                   boards show it) or [left, right]. Board meshes are
 *                   named 'signL'/'signR' and listed in userData.signs so
 *                   the world can re-texture them.
 *   roadPaint(type, length) flat road-marking piece authored 0.03 above
 *                   the group origin (place the group on the road
 *                   surface). Types:
 *                     'dash'         white lane dash, 3 x 0.15 (Mesh)
 *                     'solid'        white edge line, length x 0.15,
 *                                    length default 4 (Mesh)
 *                     'doubleYellow' two yellow lines, length x 0.44
 *                                    overall, length default 4 (Group)
 *                     'crosswalk'    zebra bars 12 x 3 overall, bars long
 *                                    along Z (Group; rotate for avenues)
 *                     'stopline'     white stop bar 6 x 0.4 (Mesh)
 *                   Unknown types fall back to 'dash'.
 *   markerRing()     mission target ring: emissive gold ground ring
 *                   (meshes named 'ring') plus a translucent vertical
 *                   light beam ('beam') so it reads from the chase
 *                   camera. Unlit-bright materials, visible day or night.
 *   markerArrow()    mission target arrow: emissive gold downward arrow
 *                   (cone + shaft, mesh group named 'arrow') hovering at
 *                   y ~5.3 above the origin; the world bobs it if it
 *                   wants. Clearly visible from the chase camera.
 *   signPost(text)   sidewalk sign post: 2.6 m post at the origin with a
 *                   0.9 x 0.6 m board mounted on its -Z side, readable
 *                   face toward -Z (mesh named 'signFace', canvas text
 *                   like the gantry boards; text optional, blank
 *                   bordered board when omitted), post behind the
 *                   board. userData.size = {x: 0.9, z: 0.19,
 *                   height: 2.6}, userData.face = '-z'.
 *   hydrant()        fire hydrant, 0.75 m: foot, body, collar, dome and
 *                   two side nozzles along X, muted red with dark
 *                   fittings. userData.size = {x: 0.46, z: 0.32,
 *                   height: 0.75}.
 *   litterBin()      cylindrical street litter bin, 0.97 m: base ring,
 *                   body, rim and lid, dark green. userData.size =
 *                   {x: 0.58, z: 0.58, height: 0.97}.
 *   bollard()        short steel bollard, 0.94 m: post, reflective band
 *                   near the top, domed cap. userData.size = {x: 0.19,
 *                   z: 0.19, height: 0.94}.
 *                   All four are low-segment-count props with
 *                   per-instance materials, origin at the ground center,
 *                   facing -Z at rotation.y = 0 (turn them to face the
 *                   road). Place them on the sidewalk top (y = 0.15).
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};
  var models = RC.models = RC.models || {};

  /* ---- shared helpers; THREE is only touched inside these bodies ---- */

  /* Materials are created PER CALL — no module-level material caches, so
   * a per-instance tint or dispose never leaks into other instances. */
  function mat(css, roughness, metalness) {
    return new THREE.MeshStandardMaterial({
      color: css,
      roughness: roughness === undefined ? 0.55 : roughness,
      metalness: metalness === undefined ? 0.02 : metalness
    });
  }

  /* Self-lit material for lamps and markers: dark base color, strong
   * emissive so it reads as glowing day or night. */
  function glowMat(emissiveCss, intensity) {
    return new THREE.MeshStandardMaterial({
      color: '#1a1a1a',
      emissive: emissiveCss,
      emissiveIntensity: intensity === undefined ? 1 : intensity,
      roughness: 0.4,
      metalness: 0
    });
  }

  function prep(m) {
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  /* Merge transformed geometries into ONE BufferGeometry. items is
     [{ geo, matrix }]: each geo is placed by its matrix (translation and
     rotation baked in) and the inputs are disposed. The vendored three
     r152 ships no BufferGeometryUtils, so the merge is manual: same
     vertices, same positions, one draw call instead of one per part.
     All inputs need position/normal/uv attributes (the primitives here
     have them). An item may carry `color` (CSS string or THREE.Color),
     `roughness` and `metalness`: when any item has them, per-vertex
     attributes are written (the buildings.js pattern) so parts with
     different colors or gloss can share one material and one draw —
     the gloss rides in `partRoughness`/`partMetalness`, read by the
     material's onBeforeCompile patch (see lightGloss). */
  function mergeGeos(items) {
    var vTotal = 0, iTotal = 0, hasColor = false, hasRough = false, hasMetal = false;
    for (var a = 0; a < items.length; a++) {
      var g = items[a].geo;
      vTotal += g.attributes.position.count;
      iTotal += g.index ? g.index.count : g.attributes.position.count;
      if (items[a].color) hasColor = true;
      if (items[a].roughness !== undefined) hasRough = true;
      if (items[a].metalness !== undefined) hasMetal = true;
    }
    var positions = new Float32Array(vTotal * 3);
    var normals = new Float32Array(vTotal * 3);
    var uvs = new Float32Array(vTotal * 2);
    var colors = hasColor ? new Float32Array(vTotal * 3) : null;
    var roughs = hasRough ? new Float32Array(vTotal) : null;
    var metals = hasMetal ? new Float32Array(vTotal) : null;
    var indices = new (vTotal > 65535 ? Uint32Array : Uint16Array)(iTotal);
    var v = new THREE.Vector3();
    var nm = new THREE.Matrix3();
    var vOff = 0, iOff = 0;
    for (var m = 0; m < items.length; m++) {
      var geo = items[m].geo, mat4 = items[m].matrix;
      var col = items[m].color;
      if (typeof col === 'string') col = new THREE.Color(col);
      var pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
      var index = geo.index;
      var vCount = pos.count;
      var iCount = index ? index.count : vCount;
      nm.getNormalMatrix(mat4);
      for (var i = 0; i < vCount; i++) {
        var o3 = (vOff + i) * 3, o2 = (vOff + i) * 2, o1 = vOff + i;
        v.fromBufferAttribute(pos, i).applyMatrix4(mat4);
        positions[o3] = v.x; positions[o3 + 1] = v.y; positions[o3 + 2] = v.z;
        v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        normals[o3] = v.x; normals[o3 + 1] = v.y; normals[o3 + 2] = v.z;
        uvs[o2] = uv.getX(i); uvs[o2 + 1] = uv.getY(i);
        if (colors) {
          colors[o3] = col ? col.r : 1;
          colors[o3 + 1] = col ? col.g : 1;
          colors[o3 + 2] = col ? col.b : 1;
        }
        if (roughs) roughs[o1] = items[m].roughness === undefined ? 1 : items[m].roughness;
        if (metals) metals[o1] = items[m].metalness === undefined ? 0 : items[m].metalness;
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
    if (colors) out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (roughs) out.setAttribute('partRoughness', new THREE.BufferAttribute(roughs, 1));
    if (metals) out.setAttribute('partMetalness', new THREE.BufferAttribute(metals, 1));
    out.setIndex(new THREE.BufferAttribute(indices, 1));
    return out;
  }

  /* Shader patch for merged geometries whose parts keep their own
     gloss: the per-vertex partRoughness/partMetalness attributes (written
     by mergeGeos) replace the material-wide roughness/metalness, so
     parts with different gloss share one Standard draw without changing
     their highlights (the buildings.js houseGloss pattern, extended to
     metalness). Attach as material.onBeforeCompile. */
  function lightGloss(shader) {
    shader.vertexShader = 'attribute float partRoughness;\nattribute float partMetalness;\n' +
      'varying float vPartRoughness;\nvarying float vPartMetalness;\n' +
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n vPartRoughness = partRoughness;\n vPartMetalness = partMetalness;');
    shader.fragmentShader = 'varying float vPartRoughness;\nvarying float vPartMetalness;\n' +
      shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vPartRoughness;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vPartMetalness;');
  }

  /* Merge transformed copies of ONE box into a single BufferGeometry;
     each matrix places one copy. */
  function mergeBoxes(w, h, d, matrices) {
    var geo = new THREE.BoxGeometry(w, h, d);
    var items = [];
    for (var i = 0; i < matrices.length; i++) items.push({ geo: geo, matrix: matrices[i] });
    return mergeGeos(items);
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

  /* Flat plane facing +Y (ground decals: road paint, marker ring). */
  function groundPlane(w, d, material, x, y, z) {
    var m = prep(new THREE.Mesh(new THREE.PlaneGeometry(w, d), material));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x || 0, y === undefined ? 0.03 : y, z || 0);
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

  function texFrom(canvas) {
    var t = new THREE.CanvasTexture(canvas);
    if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  /* Sign face material: green highway board, white border, optional text. */
  function signFaceMat(text) {
    var cv = makeCanvas(512, 160, function (g, w, h) {
      g.fillStyle = '#1f6b3a';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#f0f0e8';
      g.lineWidth = 6;
      g.strokeRect(5, 5, w - 10, h - 10);
      if (text) {
        g.fillStyle = '#f0f0e8';
        g.font = 'bold 54px sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(text, w / 2, h / 2 + 4, w - 40);
      }
    });
    if (!cv) return mat('#1f6b3a', 0.6);
    var film = texFrom(cv);
    return new THREE.MeshStandardMaterial({
      map: film, roughness: 0.6, metalness: 0.02,
      emissiveMap: film, emissive: 0xfff2d0, emissiveIntensity: 0
    });
  }

  var beams = null;      /* the driven car's lamps (js/car.js) */
  var REFLECTED = 0.8;   /* the most a board gives back, 1 = as bright as its paint */

  /* The film of a highway board throws the driver's own headlights back to
   * him. The low beam is cut off below the board, but a real one leaks
   * enough light upwards for that. Called before each draw of the face:
   * nothing comes back when the lamps are off, when the board is not ahead
   * of them, or when it is seen from far beside the car. */
  function reflectHeadlights(renderer, scene, camera) {
    var glow = 0;
    if (!beams || beams.parent !== scene) {
      beams = scene.children.find(function (o) { return o.name === 'player-car-lights'; });
    }
    var rig = beams;
    var lit = rig && rig.children.some(function (o) {
      return o.isLight ? o.visible && o.intensity > 0
        : !!o.userData.headlightPool && o.visible;
    });
    if (lit) {
      var smooth = THREE.MathUtils.smoothstep;
      var board = new THREE.Vector3().setFromMatrixPosition(this.matrixWorld);
      var lamps = new THREE.Vector3().setFromMatrixPosition(rig.matrixWorld);
      var eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
      var ahead = rig.worldToLocal(board.clone());
      var normal = new THREE.Vector3(0, 0, 1).transformDirection(this.matrixWorld);
      var toLamps = lamps.sub(board), far = toLamps.length();
      if (ahead.z < 0 && normal.dot(toLamps) > 0) {
        var side = Math.atan2(Math.abs(ahead.x), -ahead.z);
        var up = Math.atan2(ahead.y, -ahead.z);
        glow = REFLECTED * (1 - smooth(far, 70, 190)) *
          (1 - smooth(side, 0.3, 0.6)) * (1 - 0.8 * smooth(up, 0.12, 0.45)) *
          (1 - smooth(toLamps.angleTo(eye.sub(board)), 0.15, 0.4));
      }
    }
    this.material.emissiveIntensity = glow;
  }

  /* Street-sign board face: white board, dark border, optional text.
   * Canvas-generated like signFaceMat; falls back to plain white when
   * no document is available. */
  function postSignMat(text) {
    var cv = makeCanvas(256, 160, function (g, w, h) {
      g.fillStyle = '#f0f0e8';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#2e3238';
      g.lineWidth = 8;
      g.strokeRect(6, 6, w - 12, h - 12);
      if (text) {
        g.fillStyle = '#2e3238';
        g.font = 'bold 44px sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(text, w / 2, h / 2 + 4, w - 32);
      }
    });
    if (!cv) return mat('#f0f0e8', 0.6);
    return new THREE.MeshStandardMaterial({ map: texFrom(cv), roughness: 0.6, metalness: 0.02 });
  }

  /* Paint material: matte, polygon-offset so it never z-fights the road. */
  function paintMat(css) {
    var m = new THREE.MeshStandardMaterial({
      color: css, roughness: 0.9, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
    return m;
  }

  /* Warm light-pool material for the streetlamp heads: additive ground
   * disc with a radial canvas gradient (bright core, fading to nothing at
   * the rim), polygon-offset like the road paint so it never z-fights.
   * Plain warm disc when no document is available. Opacity starts at 0
   * (bright day); the lamp polls the night trigger per rendered frame
   * and raises it at night. */
  function poolMat() {
    var cv = makeCanvas(128, 128, function (g, w, h) {
      var grad = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
      /* the falloff of a lamp 9 m up, brought to nothing at the rim */
      for (var i = 0; i <= 16; i++) {
        var far = i / 16;
        var lit = Math.pow(1 + 2 * far * far, -1.5) * (1 - far * far);
        grad.addColorStop(far, 'rgba(255, 224, 165, ' + (0.7 * lit).toFixed(3) + ')');
      }
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
    });
    return new THREE.MeshBasicMaterial({
      color: cv ? '#ffffff' : '#ffe9b0',
      map: cv ? texFrom(cv) : null,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
    });
  }

  /* A pole far away is thinner than a pixel and drops out of the picture,
   * while its bright head stays. Its sides move out with the distance, so
   * it is never thinner than about one. */
  function keepVisible(shader) {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n' +
      '#ifdef USE_INSTANCING\n' +
      '  float poleFar = -(modelViewMatrix * instanceMatrix * vec4(transformed, 1.0)).z;\n' +
      '  transformed += objectNormal * max(0.0, poleFar * 0.0011 - 0.12);\n' +
      '#endif\n');
  }

  /* ---- the factories ---- */

  function trafficLight() {
    if (RC.models.trafficlights) return RC.models.trafficlights.trafficLight('-z');
    var g = new THREE.Group();
    g.name = 'trafficLight';
    var headX = 3.4;
    function T(x, y, z) { return new THREE.Matrix4().makeTranslation(x, y, z); }
    /* All static parts share ONE mesh and ONE material: pole, arm, base
       and the head housing with its cap and three visor hoods are merged
       into a single geometry whose per-vertex color, roughness and
       metalness carry each part's own values (the buildings.js pattern,
       gloss extended per vertex via lightGloss), so every part keeps its
       exact old look. Same parts at the same positions — only draw calls
       change. The three lamps stay separate meshes: the world switches
       their materials via userData.lamps. */
    var statics = [
      { geo: new THREE.CylinderGeometry(0.16, 0.16, 5.8, 10), matrix: T(0, 2.9, 0),
        color: '#5a5f66', roughness: 0.5, metalness: 0.4 },
      { geo: new THREE.BoxGeometry(3.6, 0.16, 0.16), matrix: T(1.8, 5.72, 0),
        color: '#5a5f66', roughness: 0.5, metalness: 0.4 },
      { geo: new THREE.CylinderGeometry(0.245, 0.35, 0.55, 10), matrix: T(0, 0.275, 0),
        color: '#4a4f56', roughness: 0.6, metalness: 0.3 },
      { geo: new THREE.BoxGeometry(0.9, 2.4, 0.5), matrix: T(headX, 4.6, 0),
        color: '#2e3238', roughness: 0.6, metalness: 0.3 },
      { geo: new THREE.BoxGeometry(1.0, 0.12, 0.6), matrix: T(headX, 5.86, 0),
        color: '#2e3238', roughness: 0.6, metalness: 0.3 }
    ];
    var rows = [['red', 5.35], ['yellow', 4.6], ['green', 3.85]];
    rows.forEach(function (row) {
      /* visor hood above each lamp, tilted like the original mesh */
      var hood = new THREE.Matrix4().makeRotationX(-0.35);
      hood.setPosition(headX, row[1] + 0.34, -0.42);
      statics.push({ geo: new THREE.BoxGeometry(0.66, 0.08, 0.3), matrix: hood,
        color: '#2e3238', roughness: 0.6, metalness: 0.3 });
    });
    var staticMat = new THREE.MeshStandardMaterial({ vertexColors: true });
    staticMat.onBeforeCompile = lightGloss;
    g.add(prep(new THREE.Mesh(mergeGeos(statics), staticMat)));
    /* three lamps on the -Z face, red on top; each its own material so
     * the world can switch them via userData.lamps */
    var lamps = {
      red: glowMat('#ff2a1a', 1),
      yellow: glowMat('#ffc21a', 0.05),
      green: glowMat('#2aff5a', 0.05)
    };
    rows.forEach(function (row) {
      var lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.1, 16), lamps[row[0]]);
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(headX, row[1], -0.3);
      g.add(lamp);
    });
    g.userData.lamps = lamps;
    g.userData.size = { x: 4.1, z: 0.7, height: 5.9 };
    g.userData.face = '-z';
    return g;
  }

  /* Night trigger for the street lamp heads. RC.daycycle.isNight()
   * wins when the day-cycle module is present; until then the dusk
   * preset in RC.data.atmosphere.dusk is the on-trigger — the lamps
   * light once the live sun has dropped to the dusk preset's
   * intensity (the merged daylight sun sits well above it, so the
   * lamps stay off in bright day). No stand-in cycle module is
   * created here. */
  function lampsNight() {
    if (RC.daycycle && typeof RC.daycycle.isNight === 'function') {
      return !!RC.daycycle.isNight();
    }
    var atmo = RC.data && RC.data.atmosphere;
    var dusk = atmo && atmo.dusk;
    var sun = RC.core && RC.core.sun;
    if (!dusk || !dusk.sun || !sun) return false;
    var duskIntensity = dusk.sun.intensity === undefined ? 0.85 : dusk.sun.intensity;
    return sun.intensity <= duskIntensity;
  }

  function streetlight() {
    var g = new THREE.Group();
    g.name = 'streetlight';
    /* Base, pole, arm and housing share one draw. Keep the lens and
       ground pool independent so their night callbacks still run. */
    function T(x, y) { return new THREE.Matrix4().makeTranslation(x, y, 0); }
    var statics = [
      { geo: new THREE.CylinderGeometry(0.25, 0.25, 0.3, 10), matrix: T(0, 0.15),
        color: '#4a4f56', roughness: 0.6, metalness: 0.3 },
      { geo: new THREE.CylinderGeometry(0.12, 0.12, 9, 10), matrix: T(0, 4.8),
        color: '#5a5f66', roughness: 0.5, metalness: 0.4 },
      { geo: new THREE.BoxGeometry(2.2, 0.12, 0.12), matrix: T(1.1, 8.96),
        color: '#5a5f66', roughness: 0.5, metalness: 0.4 },
      { geo: new THREE.BoxGeometry(0.7, 0.22, 0.4), matrix: T(2.1, 8.81),
        color: '#3a3f46', roughness: 0.5, metalness: 0.4 }
    ];
    var staticMat = new THREE.MeshStandardMaterial({ vertexColors: true });
    staticMat.onBeforeCompile = function (shader) {
      lightGloss(shader);
      keepVisible(shader);
    };
    staticMat.customProgramCacheKey = function () { return 'streetlight-pole'; };
    /* part names let world.js lift the pieces into its instanced batch */
    var staticMesh = prep(new THREE.Mesh(mergeGeos(statics), staticMat));
    staticMesh.name = 'streetlight-static';
    g.add(staticMesh);
    var lampMat = glowMat('#ffe9b0', 1);
    var lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.08, 12), lampMat);
    lamp.name = 'streetlight-lamp';
    lamp.position.set(2.1, 8.66, 0);
    /* Day: dim lens (0.05, the traffic-light off convention). Night:
     * full glow. The trigger is polled per rendered frame on this
     * mesh, so a cycle switching mid-drive relights the lamps with no
     * change outside this file. */
    lampMat.emissiveIntensity = lampsNight() ? 1 : 0.05;
    lamp.onBeforeRender = function () {
      lampMat.emissiveIntensity = lampsNight() ? 1 : 0.05;
    };
    g.add(lamp);
    /* Warm pool of light on the road under the head: additive ground
     * disc, 26 m across the road and 44 m along it, centered a little
     * roadward of the head (local x 4) so the visible pool reads on the
     * road — the head itself hangs at the road edge, and a disc centered
     * exactly under it would half-hide behind the curb. A real light per
     * lamp is too costly, so the pool is this cheap mesh; what matters
     * is what is seen. Same night trigger as the lens, polled per
     * rendered frame — opacity 0 (invisible) in bright day. Built
     * without prep() so it casts and receives no shadows, and kept
     * visible so the poll keeps firing; only the opacity switches.
     * y 0.17 clears the sidewalk top (0.15), so the light runs over the
     * curb instead of ending at it. */
    var poolMaterial = poolMat();
    var pool = new THREE.Mesh(new THREE.PlaneGeometry(26, 44), poolMaterial);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(4, 0.17, 0);
    pool.name = 'lampPool';
    poolMaterial.opacity = lampsNight() ? 0.55 : 0;
    pool.onBeforeRender = function () {
      poolMaterial.opacity = lampsNight() ? 0.55 : 0;
    };
    g.add(pool);
    g.userData.lamps = { lamp: lampMat };
    g.userData.size = { x: 2.6, z: 0.5, height: 9.2 };
    return g;
  }

  function guardrail(length) {
    var L = length === undefined ? 8 : length;
    var g = new THREE.Group();
    g.name = 'guardrail';
    var steel = mat('#b8bcc0', 0.35, 0.7);
    var post = mat('#8a8f96', 0.5, 0.5);
    var n = Math.max(2, Math.round(L / 2) + 1);
    /* Posts as ONE merged geometry: they were n separate meshes and are
       the largest draw-call block in the scene (review M-3906, ~1,000
       posts). Same boxes at the same positions — only draw calls change. */
    var postMatrices = [];
    for (var i = 0; i < n; i++) {
      var x = -L / 2 + (L * i) / (n - 1);
      postMatrices.push(new THREE.Matrix4().makeTranslation(x, 0.75 / 2, 0));
    }
    g.add(prep(new THREE.Mesh(mergeBoxes(0.12, 0.75, 0.14, postMatrices), post)));
    /* W-beam: two horizontal rails on the +Z face of the posts; the two
       equal rails merge into one geometry as well */
    g.add(prep(new THREE.Mesh(mergeBoxes(L, 0.15, 0.05, [
      new THREE.Matrix4().makeTranslation(0, 0.62 + 0.15 / 2, 0.1),
      new THREE.Matrix4().makeTranslation(0, 0.4 + 0.15 / 2, 0.1)
    ]), steel)));
    g.add(box(L, 0.06, 0.09, steel, 0, 0.53, 0.08));
    g.userData.size = { x: L, z: 0.25, height: 0.85 };
    g.userData.face = '+z';
    return g;
  }

  function gantry(signs) {
    var g = new THREE.Group();
    g.name = 'gantry';
    var steel = mat('#9aa0a8', 0.45, 0.6);
    /* posts at x = +-10, truss beam across the top */
    [-10, 10].forEach(function (x) {
      g.add(box(0.35, 6.5, 0.35, steel, x, 0, 0));
      g.add(box(0.7, 0.3, 0.7, mat('#7a8088', 0.6, 0.4), x, 0, 0));
    });
    g.add(box(20.7, 0.3, 0.3, steel, 0, 6.2, 0));
    g.add(box(20.7, 0.3, 0.3, steel, 0, 5.2, 0));
    for (var i = 0; i < 8; i++) {
      var d = box(2.9, 0.12, 0.12, steel, -8.75 + i * 2.5, 5.35, 0);
      d.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.42;
      g.add(d);
    }
    /* two green sign boards hanging under the truss, faces toward -Z */
    var texts = signs === undefined ? [null, null]
      : (typeof signs === 'string' ? [signs, signs] : [signs[0], signs[1]]);
    var signMeshes = [];
    [['signL', -4.5, texts[0]], ['signR', 4.5, texts[1]]].forEach(function (row) {
      var bx = row[1];
      g.add(box(8, 3, 0.12, mat('#1f6b3a', 0.6), bx, 3.3, 0));
      [-3, 3].forEach(function (hx) {
        g.add(box(0.1, 0.5, 0.1, steel, bx + hx, 6.3, 0));
      });
      var face = facePlane(7.7, 2.7, signFaceMat(row[2]), bx, 4.8, -0.15);
      face.rotation.y = Math.PI;
      face.name = row[0];
      face.onBeforeRender = reflectHeadlights;
      g.add(face);
      signMeshes.push(face);
    });
    g.userData.signs = signMeshes;
    g.userData.size = { x: 20.7, z: 0.7, height: 6.5 };
    g.userData.face = '-z';
    return g;
  }

  function roadPaint(type, length) {
    var t = type || 'dash';
    var white = paintMat('#f0f0e8');
    var yellow = paintMat('#e8c21a');
    if (t === 'solid') {
      var L = length === undefined ? 4 : length;
      var m = groundPlane(L, 0.15, white, 0, 0.03, 0);
      m.name = 'roadPaint';
      m.userData.size = { x: L, z: 0.15, height: 0 };
      return m;
    }
    if (t === 'doubleYellow') {
      var L2 = length === undefined ? 4 : length;
      var g2 = new THREE.Group();
      g2.name = 'roadPaint';
      g2.add(groundPlane(L2, 0.12, yellow, 0, 0.03, -0.16));
      g2.add(groundPlane(L2, 0.12, yellow, 0, 0.03, 0.16));
      g2.userData.size = { x: L2, z: 0.44, height: 0 };
      return g2;
    }
    if (t === 'crosswalk') {
      var g3 = new THREE.Group();
      g3.name = 'roadPaint';
      for (var i = 0; i < 9; i++) {
        g3.add(groundPlane(0.6, 3, white, -4.8 + i * 1.2, 0.03, 0));
      }
      g3.userData.size = { x: 12, z: 3, height: 0 };
      return g3;
    }
    if (t === 'stopline') {
      var m4 = groundPlane(6, 0.4, white, 0, 0.03, 0);
      m4.name = 'roadPaint';
      m4.userData.size = { x: 6, z: 0.4, height: 0 };
      return m4;
    }
    /* 'dash' and unknown types */
    var m5 = groundPlane(3, 0.15, white, 0, 0.03, 0);
    m5.name = 'roadPaint';
    m5.userData.size = { x: 3, z: 0.15, height: 0 };
    return m5;
  }

  function markerRing() {
    var g = new THREE.Group();
    g.name = 'markerRing';
    var gold = '#ffc722';
    var ring = new THREE.Mesh(
      new THREE.RingGeometry(2.2, 3.2, 40),
      new THREE.MeshBasicMaterial({ color: gold, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    ring.name = 'ring';
    g.add(ring);
    var inner = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.3, 32),
      new THREE.MeshBasicMaterial({ color: gold, side: THREE.DoubleSide, transparent: true, opacity: 0.55 })
    );
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = 0.06;
    g.add(inner);
    var beam = new THREE.Mesh(
      new THREE.CylinderGeometry(2.7, 2.7, 14, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: gold, transparent: true, opacity: 0.14,
        side: THREE.DoubleSide, depthWrite: false
      })
    );
    beam.position.y = 7;
    beam.name = 'beam';
    g.add(beam);
    g.userData.size = { x: 6.4, z: 6.4, height: 14 };
    return g;
  }

  function markerArrow() {
    var g = new THREE.Group();
    g.name = 'markerArrow';
    var gold = '#ffc722';
    var arrow = new THREE.Group();
    arrow.name = 'arrow';
    var headMat = glowMat(gold, 1);
    var cone = new THREE.Mesh(new THREE.ConeGeometry(1.35, 2.6, 4), headMat);
    cone.rotation.x = Math.PI;
    cone.rotation.y = Math.PI / 4;
    cone.position.y = 5.3;
    arrow.add(cone);
    var shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 2.6, 10), headMat);
    shaft.position.y = 7.9;
    arrow.add(shaft);
    var cap = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), headMat);
    cap.position.y = 9.2;
    arrow.add(cap);
    g.add(arrow);
    g.userData.size = { x: 2.7, z: 2.7, height: 9.5 };
    g.userData.hoverY = 5.3;
    return g;
  }

  /* ---- sidewalk props (placements: RC.data.streetFurniture) ---- */

  function signPost(text) {
    var g = new THREE.Group();
    g.name = 'signPost';
    var steel = mat('#5a5f66', 0.5, 0.4);
    g.add(cyl(0.06, 2.6, steel, 0, 0, 0, 8));
    /* board mounted on the -Z side of the post so the face is fully
     * visible from the facing direction, post behind it */
    g.add(box(0.9, 0.6, 0.06, mat('#f0f0e8', 0.6), 0, 1.9, -0.09));
    var face = facePlane(0.84, 0.54, postSignMat(text), 0, 2.2, -0.125);
    face.rotation.y = Math.PI; /* readable from -Z, the road side */
    face.name = 'signFace';
    g.add(face);
    g.userData.size = { x: 0.9, z: 0.19, height: 2.6 };
    g.userData.face = '-z';
    return g;
  }

  function hydrant() {
    var g = new THREE.Group();
    g.name = 'hydrant';
    var red = mat('#8c3a3a', 0.6, 0.2);
    var dark = mat('#5a2a2a', 0.6, 0.2);
    g.add(cyl(0.16, 0.12, dark, 0, 0, 0, 8));
    g.add(cyl(0.13, 0.42, red, 0, 0.12, 0, 8));
    g.add(cyl(0.15, 0.08, dark, 0, 0.54, 0, 8));
    var dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), red);
    dome.position.y = 0.62;
    g.add(prep(dome));
    [-1, 1].forEach(function (s) {
      var nozzle = cyl(0.05, 0.14, dark, s * 0.16, 0.34, 0, 6);
      nozzle.rotation.z = Math.PI / 2;
      g.add(nozzle);
    });
    g.userData.size = { x: 0.46, z: 0.32, height: 0.75 };
    return g;
  }

  function litterBin() {
    var g = new THREE.Group();
    g.name = 'litterBin';
    var body = mat('#3f4a3f', 0.7, 0.1);
    var rim = mat('#2e3630', 0.6, 0.2);
    g.add(cyl(0.27, 0.05, rim, 0, 0, 0, 10));
    g.add(cyl(0.26, 0.8, body, 0, 0.05, 0, 10));
    g.add(cyl(0.29, 0.08, rim, 0, 0.85, 0, 10));
    g.add(cyl(0.24, 0.04, rim, 0, 0.93, 0, 10));
    g.userData.size = { x: 0.58, z: 0.58, height: 0.97 };
    return g;
  }

  function bollard() {
    var g = new THREE.Group();
    g.name = 'bollard';
    var steel = mat('#4a4f56', 0.5, 0.4);
    g.add(cyl(0.09, 0.85, steel, 0, 0, 0, 8));
    g.add(cyl(0.095, 0.08, mat('#d8d4c8', 0.4, 0.1), 0, 0.62, 0, 8));
    var cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), steel);
    cap.position.y = 0.85;
    g.add(prep(cap));
    g.userData.size = { x: 0.19, z: 0.19, height: 0.94 };
    return g;
  }

  models.street = {
    trafficLight: trafficLight,
    streetlight: streetlight,
    guardrail: guardrail,
    gantry: gantry,
    roadPaint: roadPaint,
    markerRing: markerRing,
    markerArrow: markerArrow,
    signPost: signPost,
    hydrant: hydrant,
    litterBin: litterBin,
    bollard: bollard
  };
})();
