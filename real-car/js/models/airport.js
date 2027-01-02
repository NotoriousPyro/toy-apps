/* Real Car — js/models/airport.js: the airport models.
 * Classic script; defines window.RC.models.airport = {terminal,
 * controlTower, propPlane}. Needs js/vendor/three.min.js (window.THREE);
 * works standalone — no other RC file is needed to build the meshes.
 *
 * Conventions: units are
 * meters, +Y up, north = -Z. Every factory returns a NEW THREE.Group
 * whose origin is at the ground center of the footprint.
 * userData.size = {x, z, height} in meters — keys exactly x, z, height,
 * numeric, no Vector3, no separate height field. Buildings keep the
 * map-nominal footprint and height; parts that exceed them (roof slabs,
 * parapets, the tower cab, canopies) are documented in userData.overhang
 * / userData.canopy. The prop plane, which the map does not dimension,
 * records its measured bounds.
 * userData.doorSide is the local side the entrance faces; the world
 * places POI buildings at rotation.y = 0 and never rotates them, so
 * each entrance is authored facing its road.
 * Materials are created PER CALL — no module-level material caches, so
 * a per-instance tint or dispose never leaks into other instances.
 * THREE is only touched inside function bodies, never at top level, so
 * script order never matters. All textures are canvas-generated in this
 * file — no external images (file:// rule). Factories also work with
 * global.THREE set and no document (textures fall back to plain colors).
 *
 *   terminal()      20 x 15, walls 6 — the Station Fare destination
 *                   building (placed at (30,400)). Walls with real
 *                   window openings on the civic-detail bay-5 grid
 *                   (transparent panes, no painted backing), flat roof
 *                   slab with parapet, entrance door and two framed
 *                   windows as real openings on -X = the west side,
 *                   facing the N15-N24 access road and the N24
 *                   turnaround (doorSide '-x'), a canopied walkway and
 *                   a TERMINAL sign. The fitted hall
 *                   (js/models/terminal-fittings.js: desks, seating,
 *                   signage) hangs inside with its bounds and clear
 *                   routes in userData.fittings. Canopy in
 *                   userData.canopy, roof overhang in
 *                   userData.overhang. size stays the map-nominal
 *                   {x: 20, z: 15, height: 6}; the roof slab + parapet
 *                   rise 0.8 m above the nominal walls, documented as
 *                   userData.overhang.y = 0.8 (nominal size +
 *                   documented overhang pattern).
 *   controlTower()  shaft r=3, total height 12 (placed at
 *                   (48,418)) — tapered-looking shaft, glazed
 *                   observation cab with mullions, roof disc, antenna
 *                   with a red beacon. Entrance door on -X (toward the
 *                   terminal and apron; honest derivation — the docs do
 *                   not pin the tower door side; doorSide '-x'). The
 *                   furnished cabin (js/models/tower-cabin.js: console,
 *                   instruments, chair facing the runway) sits inside
 *                   the cab with its bounds and the clear shaft
 *                   opening in userData.cabin. size stays the
 *                   map-nominal {x: 6, z: 6, height: 12}; the cab
 *                   floor ring and cab (r=3.2) and roof disc (r=3.5)
 *                   exceed the nominal shaft, documented as
 *                   userData.overhang = {cab: 0.2, roof: 0.5}.
 *   propPlane()     one small parked prop plane (parked at
 *                   (-70,480) on the runway strip, which runs along X).
 *                   High-wing single-prop layout, tricycle gear, cabin
 *                   glass, tail fin, livery stripe, pilot door on -X
 *                   (doorSide '-x'). Faces -Z at rotation.y = 0 like
 *                   every vehicle — the world rotates it to park along
 *                   the runway. The propeller group is exposed as
 *                   userData.prop so the world can spin it.
 *                   userData.size is measured from the built bounds,
 *                   rounded to 1 mm.
 *
 * Shadow flags: thin cap slabs in zero-separation contact with the
 * surface below (roof slab, parapet, canopy slab, cab rings, roof
 * disc) do NOT cast shadows — with the pinned shadow settings their
 * shadow maps acne the faces they touch. Walls, shaft, posts and gear
 * keep casting, so the models still cast proper ground shadows.
 * Glass neither casts nor receives shadows.
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};
  var models = RC.models = RC.models || {};

  /* ---- shared helpers; THREE is only touched inside these bodies ---- */

  /* Materials are created PER CALL — no module-level material caches. */
  function mat(css, roughness, metalness) {
    return new THREE.MeshStandardMaterial({
      color: css,
      roughness: roughness === undefined ? 0.55 : roughness,
      metalness: metalness === undefined ? 0.02 : metalness
    });
  }

  function prep(m) {
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  /* Thin cap slab in zero-separation contact with the surface below:
   * does not cast (its shadow map would acne the face it touches
   * under the pinned shadow settings). */
  function cap(m) {
    m.castShadow = false;
    return m;
  }

  /* Box whose BOTTOM sits at yBase. */
  function box(w, h, d, material, x, yBase, z) {
    var m = prep(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material));
    m.position.set(x || 0, (yBase || 0) + h / 2, z || 0);
    return m;
  }

  /* Cylinder whose BOTTOM sits at yBase. */
  function cyl(r, h, material, x, yBase, z, seg) {
    var m = prep(new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg || 10), material));
    m.position.set(x || 0, (yBase || 0) + h / 2, z || 0);
    return m;
  }

  /* Wheel lying on the ground: axle along X, hub at height r. */
  function wheel(r, w, material, x, z) {
    var m = prep(new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 12), material));
    m.rotation.z = Math.PI / 2;
    m.position.set(x || 0, r, z || 0);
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

  /* Sign board material: canvas text on a colored board. */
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
    return new THREE.MeshStandardMaterial({ map: texFrom(cv), roughness: 0.6, metalness: 0.02 });
  }

  /* Door slab on a face. side is '+z', '-z', '+x' or '-x'; faceW/faceD
   * are the footprint, off shifts the door along the face. */
  function door(w, h, css, side, faceW, faceD, off) {
    var t = 0.12;
    off = off || 0;
    if (side === '+z' || side === '-z') {
      return box(w, h, t, mat(css, 0.5), off, 0, (side === '+z' ? 1 : -1) * (faceD / 2 + t / 2));
    }
    return box(t, h, w, mat(css, 0.5), (side === '+x' ? 1 : -1) * (faceW / 2 + t / 2), 0, off);
  }

  /* Axis-aligned boxes merged into one mesh — one draw call for a whole
   * wall of segments; normals from three's own box geometry. */
  function mergeBoxes(list, material) {
    var pos = [], nor = [];
    list.forEach(function (b) {
      var geo = new THREE.BoxGeometry(b.w, b.h, b.d).toNonIndexed();
      geo.translate(b.x, b.y, b.z);
      pos.push.apply(pos, geo.attributes.position.array);
      nor.push.apply(nor, geo.attributes.normal.array);
      geo.dispose();
    });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    var m = new THREE.Mesh(geo, material);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  /* The west windows' transparent panes, standing in their openings on
   * the same plane the civic-detail panes use on the other faces (5 cm
   * proud of the outer wall). Named 'window-glass' and carrying UVs:
   * building-damage.js reads these as breakable panes by itself.
   * Glass neither casts nor receives shadows. */
  function westPanes(W) {
    var pos = [], nor = [], uv = [];
    [-5, 5].forEach(function (z) {
      /* normal -X: right = +Z, up = +Y, so cross(right, up) = -X */
      var x = -W / 2 - 0.05, hw = 1.2, hh = 0.8, cy = 2.0;
      [[cy - hh, z - hw, 0, 0], [cy - hh, z + hw, 1, 0], [cy + hh, z + hw, 1, 1],
       [cy - hh, z - hw, 0, 0], [cy + hh, z + hw, 1, 1], [cy + hh, z - hw, 0, 1]]
        .forEach(function (p) {
          pos.push(x, p[0], p[1]);
          nor.push(-1, 0, 0);
          uv.push(p[2], p[3]);
        });
    });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    var m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      color: '#a8c4d8', roughness: 0.08, metalness: 0.35,
      transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide,
      forceSinglePass: true
    }));
    m.name = 'window-glass';
    m.castShadow = false;
    m.receiveShadow = false;
    return m;
  }

  /* cancels the green of the grass on edges seen from below */
  function neutralUndersides(root) {
    if (models.buildings && models.buildings.kit) models.buildings.kit.undersides(root);
  }

  /* Center the built bounds on X/Z, put their bottom at Y=0, and set
   * userData.size from the measured extents (honest full size,
   * rounded to 1 mm so the metadata carries no float noise). */
  function finish(g, name) {
    g.name = name;
    g.updateMatrixWorld(true);
    var bounds = new THREE.Box3().setFromObject(g);
    var center = bounds.getCenter(new THREE.Vector3());
    var groundY = bounds.min.y;
    g.children.forEach(function (child) {
      child.position.x -= center.x;
      child.position.y -= groundY;
      child.position.z -= center.z;
    });
    g.updateMatrixWorld(true);
    bounds.setFromObject(g);
    var s = bounds.getSize(new THREE.Vector3());
    var mm = function (v) { return Math.round(v * 1000) / 1000; };
    g.userData.size = { x: mm(s.x), z: mm(s.z), height: mm(s.y) };
    return g;
  }

  /* ---- the factories ---- */

  function terminal() {
    var g = new THREE.Group();
    var W = 20, D = 15, H = 6, T = 0.3;  /* 20x15, height 6, walls 0.3 */
    /* Walls with real openings instead of the painted facade and its
       opaque backing. The ribbon windows sit on the civic-detail bay-5
       grid, whose window units ring these holes from outside: panes
       2.5 x 3.375, centres y 3.1875, on the north, east and south
       faces. The west face keeps the door and the two framed windows
       as real openings with transparent panes, so the fitted hall
       shows through the windows from the pavement. */
    var wall = [], frame = [];
    function seg(list, w, h, d, x, yBase, z) {
      list.push({ w: w, h: h, d: d, x: x, y: yBase + h / 2, z: z });
    }
    /* north and south faces: ribbon openings at x -7.5, -2.5, 2.5, 7.5 */
    [-1, 1].forEach(function (s) {
      var z = s * (D / 2 - T / 2);
      if (s < 0) seg(wall, W, 1.5, T, 0, 0, z);       /* sill band */
      else {
        /* the gate to the apron, in the pier at x -5 */
        seg(wall, 3.9, 1.5, T, -8.05, 0, z);
        seg(wall, 13.9, 1.5, T, 3.05, 0, z);
      }
      seg(wall, W, H - 4.875, T, 0, 4.875, z);        /* head band */
      [[-10, -8.75], [-6.25, -3.75], [-1.25, 1.25], [3.75, 6.25], [8.75, 10]]
        .forEach(function (p) {
          if (s > 0 && p[0] === -6.25) seg(wall, 2.5, 2.275, T, -5, 2.6, z);
          else seg(wall, p[1] - p[0], 3.375, T, (p[0] + p[1]) / 2, 1.5, z);
        });
    });
    /* east face: ribbon openings at z -5, 0, 5 */
    (function () {
      var x = W / 2 - T / 2;
      seg(wall, T, 1.5, D, x, 0, 0);
      seg(wall, T, H - 4.875, D, x, 4.875, 0);
      [[-7.5, -6.25], [-3.75, -1.25], [1.25, 3.75], [6.25, 7.5]]
        .forEach(function (p) {
          seg(wall, T, 3.375, p[1] - p[0], x, 1.5, (p[0] + p[1]) / 2);
        });
    })();
    /* west face: the door (z +/-1.2, up to 2.8) and the two windows
       (z +/-5, 2.4 wide, y 1.2..2.8) as real openings, framed */
    (function () {
      var x = -W / 2 + T / 2;
      [[-7.5, -6.2], [-3.8, -1.2], [1.2, 3.8], [6.2, 7.5]].forEach(function (p) {
        seg(wall, T, H, p[1] - p[0], x, 0, (p[0] + p[1]) / 2);
      });
      [-5, 5].forEach(function (z) {
        seg(wall, T, 1.2, 2.4, x, 0, z);                 /* under the window */
        seg(wall, T, H - 2.8, 2.4, x, 2.8, z);           /* over the window */
        seg(frame, T + 0.04, 1.6, 0.12, x, 1.2, z - 1.26);
        seg(frame, T + 0.04, 1.6, 0.12, x, 1.2, z + 1.26);
        seg(frame, T + 0.04, 0.12, 2.64, x, 2.8, z);
        seg(frame, T + 0.04, 0.1, 2.64, x, 1.1, z);
      });
      seg(wall, T, H - 2.8, 2.4, x, 2.8, 0);             /* over the door */
      seg(frame, T + 0.04, 2.8, 0.12, x, 0, -1.26);
      seg(frame, T + 0.04, 2.8, 0.12, x, 0, 1.26);
      seg(frame, T + 0.04, 0.12, 2.64, x, 2.8, 0);
    })();
    g.add(mergeBoxes(wall, mat('#d9d5c8', 0.8)));
    g.add(mergeBoxes(frame, mat('#f0ece0', 0.5)));
    g.add(westPanes(W));
    /* flat roof slab with a small overhang, plus a parapet ring. The
       slab CASTS (unlike the thin caps): with real window openings the
       sun would otherwise pour through them and flood the hall floor —
       a roof shadows its interior. The parapet ring stays a cap. */
    g.add(box(W + 0.6, 0.3, D + 0.6, mat('#9a968c', 0.8), 0, H, 0));
    g.add(cap(box(W + 0.6, 0.5, 0.25, mat('#8a867c', 0.8), 0, H + 0.3, D / 2 + 0.175)));
    g.add(cap(box(W + 0.6, 0.5, 0.25, mat('#8a867c', 0.8), 0, H + 0.3, -D / 2 - 0.175)));
    g.add(cap(box(0.25, 0.5, D + 0.6, mat('#8a867c', 0.8), W / 2 + 0.175, H + 0.3, 0)));
    g.add(cap(box(0.25, 0.5, D + 0.6, mat('#8a867c', 0.8), -W / 2 - 0.175, H + 0.3, 0)));
    /* entrance on -X = the west side, facing the N15-N24 access road
       and the N24 turnaround: the door slab stands in its opening (the
       door itself is js/models/airport-rooms.js's) */
    /* canopied walkway over the entrance, projecting 2.2 m west */
    var cd = 2.2;
    g.add(cap(box(cd, 0.18, 5, mat('#b8b4a8', 0.7), -W / 2 - cd / 2, 3.4, 0)));
    g.add(cyl(0.09, 3.4, mat('#9a968c', 0.6), -W / 2 - cd + 0.15, 0, -2, 6));
    g.add(cyl(0.09, 3.4, mat('#9a968c', 0.6), -W / 2 - cd + 0.15, 0, 2, 6));
    /* Keep the lettering legible under the normal night lighting. */
    if (models.buildings && models.buildings.tintPaleBuilding) {
      models.buildings.tintPaleBuilding(g);
    }
    /* TERMINAL sign above the door, facing -X (the road side) */
    var sign = facePlane(6, 1.2, signMat('TERMINAL', '#1f3a5f', '#ffffff'), -W / 2 - 0.07, 4.7, 0);
    sign.rotation.y = -Math.PI / 2;
    g.add(sign);
    g.name = 'airport-terminal';
    g.userData.size = { x: W, z: D, height: H };
    g.userData.doorSide = '-x';
    g.userData.canopy = { side: '-x', depth: cd };
    /* nominal size + documented overhang: the roof slab (0.3) and
       parapet (0.5) rise 0.8 m above the nominal 6 m walls */
    g.userData.overhang = { roof: 0.3, y: 0.8 };
    neutralUndersides(g);
    /* the fitted hall (js/models/terminal-fittings.js): check-in desks,
       seating, departure signage, and the furniture bounds and clear
       routes the access work walks against. Installed after the
       undersides pass: the grass-bounce tint is for outdoor edges, not
       for furniture inside a hall. */
    if (models.terminalFittings) {
      var fit = models.terminalFittings.build({ w: W, d: D, h: H });
      if (fit) {
        g.add(fit.group);
        g.userData.fittings = { colliders: fit.colliders, route: fit.route,
          gate: fit.gate, door: fit.door };
      }
    }
    return g;
  }

  /* Night trigger for the tower cab glow, same idiom as street.js
     lampsNight: the day-cycle module wins when present, otherwise the
     dusk preset sun intensity is the on-trigger. */
  function towerNight() {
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

  function controlTower() {
    var g = new THREE.Group();
    var glass = new THREE.MeshStandardMaterial({
      color: '#5a7a9a', roughness: 0.1, metalness: 0.5,
      /* clear enough to see the furnished cabin inside (tower-cabin.js) */
      transparent: true, opacity: 0.42,
      emissive: '#ffcf9a', emissiveIntensity: 0
    });
    /* shaft, r=3, hollow, open at the door on -x */
    var gap = Math.asin(0.5 / 3), skin = mat('#d9d5c8', 0.8);
    [[0, 2.3, -Math.PI / 2 + gap, Math.PI * 2 - gap * 2], [2.3, 9, 0, Math.PI * 2]].forEach(function (part) {
      var tube = prep(new THREE.Mesh(new THREE.CylinderGeometry(3, 3, part[1] - part[0], 40, 1, true,
        part[2], part[3]), skin));
      tube.position.y = (part[0] + part[1]) / 2;
      g.add(tube);
    });
    /* cab floor ring, open over the top of the stairs */
    var ring = new THREE.Shape().absarc(0, 0, 3.2, 0, Math.PI * 2);
    ring.holes.push(new THREE.Path().moveTo(-1.1, 0.95).lineTo(-1.1, 1.9).lineTo(1.1, 1.9).lineTo(1.1, 0.95));
    var floorRing = prep(new THREE.Mesh(new THREE.ExtrudeGeometry(ring, { depth: 0.25, bevelEnabled: false,
      curveSegments: 24 }), mat('#8a867c', 0.7)));
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = 9;
    g.add(floorRing);
    var cab = prep(new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 2, 20), glass));
    cab.position.y = 10.25;                                       /* glazed cab 9.25..11.25 */
    cab.castShadow = false;                                       /* glass: no cast, no receive */
    cab.receiveShadow = false;
    g.add(cab);
    for (var i = 0; i < 8; i++) {                                 /* cab mullions */
      var a = (i / 8) * Math.PI * 2;
      g.add(box(0.08, 2, 0.08, mat('#5a5f66', 0.5), Math.cos(a) * 3.2, 9.25, Math.sin(a) * 3.2));
    }
    g.add(cap(cyl(3.5, 0.3, mat('#8a867c', 0.7), 0, 11.25, 0, 20))); /* roof disc */
    g.add(cyl(0.06, 1.75, mat('#5a5f66', 0.5), 0, 11.55, 0, 6));  /* antenna mast */
    /* Roof beacon: 52 cm across, on a mast 1.75 m above the roof, so
       the roof edge does not hide it from somebody on the road nearby.
       No fog on it: a lamp shines through the haze that swallows the
       tower at night. */
    var beaconMat = new THREE.MeshStandardMaterial({
      color: '#d94f3d', emissive: '#ff2a1a', emissiveIntensity: 0.25, roughness: 0.4,
      fog: false
    });
    var beacon = prep(new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), beaconMat));
    beacon.position.set(0, 13.4, 0);
    g.add(beacon);
    /* Night-driven emissive, both emissive-only (no new scene light -
       a light-count change forces shader recompiles): the beacon burns
       bright red after dark and the cab glows faintly warm, while
       bright day keeps today's look (beacon a dim red lens, cab dark
       glass). Same per-frame poll the streetlight lenses use. */
    function nightGlow() {
      var on = towerNight();
      beaconMat.emissiveIntensity = on ? 1.5 : 0.25;
      /* a faint warm glow only: the cabin inside must still read */
      glass.emissiveIntensity = on ? 0.22 : 0;
    }
    nightGlow();
    beacon.onBeforeRender = nightGlow;
    cab.onBeforeRender = nightGlow;
    /* the entrance is on -X (toward the terminal/apron):
       js/models/airport-rooms.js hangs the door */
    /* Pale shaft reads dark at night like the terminal and the houses:
       the same buildings.js hook the terminal uses. The beacon
       keeps its emissive red either way (the tint multiplies diffuse
       only), so it still marks the tower after dark. */
    if (models.buildings && models.buildings.tintPaleBuilding) {
      models.buildings.tintPaleBuilding(g);
    }
    g.userData.doorSide = '-x';
    neutralUndersides(g);
    var done = finish(g, 'control-tower');
    /* nominal size + documented overhang, the same pattern as the
       terminal and buildings.js: the map pins the shaft r=3 (a 6 m
       footprint) and height 12; the cab floor ring and cab reach
       r=3.2 and the roof disc r=3.5, documented here, not in size */
    done.userData.size = { x: 6, z: 6, height: 12 };
    done.userData.overhang = { cab: 0.2, roof: 0.5, y: 1.66 };   /* y: mast and beacon */
    /* the furnished cabin (js/models/tower-cabin.js): console,
       instruments and chair inside the glazed cab, facing the runway;
       the middle disc stays clear for the floor opening up the shaft
       (the access work cuts it). Installed after finish(), so the
       bounds are in the frame the world sees. */
    if (models.towerCabin) {
      var cabin = models.towerCabin.build({ r: 3.2, floorY: 9.25 });
      if (cabin) {
        done.add(cabin.group);
        done.userData.cabin = { colliders: cabin.colliders,
          shaftOpening: cabin.shaftOpening, floorY: 9.25, radius: 3.2 };
      }
    }
    return done;
  }

  function propPlane() {
    var g = new THREE.Group();
    var bodyMat = mat('#f0ece0', 0.45, 0.15);
    var wingMat = mat('#e8e4da', 0.5, 0.1);
    var darkMat = mat('#2a2d33', 0.6, 0.2);
    var glassMat = new THREE.MeshStandardMaterial({
      color: '#3a4a5a', roughness: 0.15, metalness: 0.5
    });
    var tireMat = mat('#151515', 0.9);
    var stripeMat = mat('#2f5d8a', 0.5, 0.1);
    /* fuselage, nose at -Z (the model faces -Z like every vehicle) */
    g.add(box(1.1, 1.05, 6.2, bodyMat, 0, 0.5, 0.3));
    g.add(box(1.02, 0.85, 0.9, mat('#c8c4b8', 0.5, 0.2), 0, 0.55, -3.15));
    g.add(box(1.12, 0.12, 6.0, stripeMat, 0, 0.95, 0.3));           /* livery stripe */
    /* cabin glass and side windows */
    g.add(box(1.0, 0.5, 1.7, glassMat, 0, 1.55, -0.5));
    g.add(box(0.04, 0.4, 1.2, glassMat, 0.52, 1.6, -0.4));
    g.add(box(0.04, 0.4, 1.2, glassMat, -0.52, 1.6, -0.4));
    /* high wing on top of the cabin, with struts */
    g.add(box(10.4, 0.12, 1.5, wingMat, 0, 2.05, -0.4));
    g.add(box(0.05, 1.55, 0.05, darkMat, 0.52, 0.5, -0.4));
    g.add(box(0.05, 1.55, 0.05, darkMat, -0.52, 0.5, -0.4));
    /* tail fin and horizontal stabilizer */
    g.add(box(0.08, 1.15, 0.9, bodyMat, 0, 1.55, 3.05));
    g.add(box(3.0, 0.08, 0.65, wingMat, 0, 1.6, 3.15));
    /* propeller group at the nose, exposed as userData.prop */
    var prop = new THREE.Group();
    prop.name = 'prop';
    var hub = prep(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.3, 8), darkMat));
    hub.rotation.x = Math.PI / 2;
    prop.add(hub);
    prop.add(box(0.08, 1.7, 0.05, darkMat, 0, -0.85, 0));
    prop.position.set(0, 1.0, -3.65);
    g.add(prop);
    /* tricycle gear */
    g.add(wheel(0.2, 0.1, tireMat, 0, -2.5));
    g.add(wheel(0.24, 0.12, tireMat, 0.62, 0.9));
    g.add(wheel(0.24, 0.12, tireMat, -0.62, 0.9));
    g.add(box(0.06, 0.5, 0.06, darkMat, 0, 0.4, -2.5));
    g.add(box(0.06, 0.55, 0.06, darkMat, 0.62, 0.45, 0.9));
    g.add(box(0.06, 0.55, 0.06, darkMat, -0.62, 0.45, 0.9));
    /* pilot door panel on -X (the left side when facing -Z) */
    g.add(box(0.03, 0.75, 0.85, mat('#c8c4b8', 0.5), -0.565, 0.65, -0.35));
    g.userData.doorSide = '-x';
    g.userData.prop = prop;
    return finish(g, 'prop-plane');
  }

  models.airport = {
    terminal: terminal,
    controlTower: controlTower,
    propPlane: propPlane
  };
})();
