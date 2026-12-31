/* Real Car — js/models/railway.js: station rail track model.
 * Classic script; defines window.RC.models.railway = {railTrack}.
 * Needs js/vendor/three.min.js (window.THREE); works standalone — no
 * other RC file is needed to build the meshes.
 *
 * Conventions (projects/real-car/plan.md addenda 2-3, 5): units are
 * meters, +Y up, north = -Z. railTrack(length) returns ONE track: two
 * steel rails on wooden sleepers over a ballast bed, running along Z at
 * rotation.y = 0 (length axis Z, same convention as nature.js
 * fence/treeline). The origin is at the ground center BETWEEN the rails
 * (standard gauge 1.435 m, rails at x = +/-0.7175), z = 0 at the middle
 * of the length, y = 0 at the ground.
 * userData.size = {x, z, height} in meters — keys exactly x, z, height,
 * numeric, no Vector3, no separate height field. x = extent along X
 * (the ballast bed width), z = the track length, height = extent along
 * Y (ballast + sleeper + rail stack).
 * doorSide is omitted: a rail track has no entrance and is symmetric
 * about its length axis (same note as nature.js symmetric props).
 * Materials are created PER CALL — no module-level material caches, so
 * a per-instance tint or dispose never leaks into other instances.
 * THREE is only touched inside function bodies, never at top level, so
 * script order never matters. Textures are canvas-generated in this
 * file — no external images (file:// rule). Factories also work with
 * global.THREE set and no document (textures fall back to plain colors).
 *
 * Map placement (map-layout.md v2 sec.7, station): TWO tracks, visual
 * only, running north-south at x = -552 and x = -546 from z = -560 to
 * z = -340 (220 m each), west of 1st Ave, no level crossing. The world
 * places two instances of railTrack(220) at those x positions.
 * FADING IS THE WORLD'S JOB: the tracks fade into the tree line/fog at
 * both ends (map sec.7) — this model deliberately contains no fog,
 * fade or end treatment; the world fades the instance ends.
 *
 *   railTrack(length)  length in meters along Z, default 220 (the map
 *                      sec.7 track length; 0/undefined also selects the
 *                      default). Ballast bed 3.0 m wide, sleepers every
 *                      0.6 m (2.6 x 0.12 x 0.24 m), two steel rails
 *                      0.08 x 0.14 m at standard gauge. Total height
 *                      0.34 m (ballast 0.08 + sleeper 0.12 + rail 0.14).
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};
  var models = RC.models = RC.models || {};

  var DEFAULT_LENGTH = 220;      /* map sec.7 track length */
  var GAUGE = 1.435;             /* standard gauge, rail centers */
  var BALLAST_W = 3.0;
  var BALLAST_H = 0.08;
  var SLEEPER_W = 2.6;
  var SLEEPER_H = 0.12;
  var SLEEPER_D = 0.24;
  var SLEEPER_GAP = 0.6;
  var RAIL_W = 0.08;
  var RAIL_H = 0.14;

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

  /* Merge transformed copies of ONE existing geometry into a single
     BufferGeometry (positions, normals, uvs, index) — same vertices,
     one draw call instead of one per copy. The vendored three r152
     ships no BufferGeometryUtils, so the merge is manual. Each matrix
     places one copy. The source geometry is NOT disposed here; the
     caller owns it (mergeBoxes below disposes its temporary box). */
  function mergeCopies(geo, matrices) {
    var pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
    var index = geo.index;
    var vCount = pos.count;
    var iCount = index ? index.count : vCount;
    var n = matrices.length;
    var positions = new Float32Array(vCount * 3 * n);
    var normals = new Float32Array(vCount * 3 * n);
    var uvs = new Float32Array(vCount * 2 * n);
    var indices = new (vCount * n > 65535 ? Uint32Array : Uint16Array)(iCount * n);
    var v = new THREE.Vector3();
    var nm = new THREE.Matrix3();
    for (var m = 0; m < n; m++) {
      var mat4 = matrices[m];
      nm.getNormalMatrix(mat4);
      for (var i = 0; i < vCount; i++) {
        var o3 = (m * vCount + i) * 3, o2 = (m * vCount + i) * 2;
        v.fromBufferAttribute(pos, i).applyMatrix4(mat4);
        positions[o3] = v.x; positions[o3 + 1] = v.y; positions[o3 + 2] = v.z;
        v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        normals[o3] = v.x; normals[o3 + 1] = v.y; normals[o3 + 2] = v.z;
        uvs[o2] = uv.getX(i); uvs[o2 + 1] = uv.getY(i);
      }
      for (var k = 0; k < iCount; k++) {
        indices[m * iCount + k] = (index ? index.getX(k) : k) + m * vCount;
      }
    }
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    out.setIndex(new THREE.BufferAttribute(indices, 1));
    return out;
  }

  /* Merge transformed copies of ONE box into a single BufferGeometry.
     Each matrix places one copy (translations here). */
  function mergeBoxes(w, h, d, matrices) {
    var geo = new THREE.BoxGeometry(w, h, d);
    var out = mergeCopies(geo, matrices);
    geo.dispose();
    return out;
  }

  /* Box whose BOTTOM sits at yBase. */
  function box(w, h, d, material, x, yBase, z) {
    var m = prep(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material));
    m.position.set(x || 0, (yBase || 0) + h / 2, z || 0);
    return m;
  }

  /* Flat plane facing +Y (ground decals). */
  function groundPlane(w, d, material, x, y, z) {
    var m = prep(new THREE.Mesh(new THREE.PlaneGeometry(w, d), material));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x || 0, y === undefined ? 0.02 : y, z || 0);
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

  /* Gravel speckle for the ballast top. Falls back to plain color. */
  function gravelMat(length) {
    var cv = makeCanvas(64, 64, function (g, w, h) {
      g.fillStyle = '#7d7568';
      g.fillRect(0, 0, w, h);
      for (var i = 0; i < 220; i++) {
        var v = 90 + Math.floor(Math.random() * 70);
        g.fillStyle = 'rgb(' + v + ',' + (v - 6) + ',' + (v - 14) + ')';
        var r = 1 + Math.random() * 2.2;
        g.beginPath();
        g.arc(Math.random() * w, Math.random() * h, r, 0, Math.PI * 2);
        g.fill();
      }
    });
    if (!cv) return mat('#7d7568', 1);
    var t = texFrom(cv);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, Math.max(1, Math.round(length / 2)));
    return new THREE.MeshStandardMaterial({ map: t, roughness: 1, metalness: 0 });
  }

  /* Center the built bounds on X/Z, put their bottom at Y=0, and set
   * userData.size from the measured extents (honest full size). */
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
    g.userData.size = { x: s.x, z: s.z, height: s.y };
    return g;
  }

  /* ---- the factory ---- */

  function railTrack(length) {
    var L = (typeof length === 'number' && length > 0) ? length : DEFAULT_LENGTH;
    var g = new THREE.Group();

    var steel = mat('#8a8f96', 0.35, 0.75);
    var wood = mat('#6b5a45', 0.9);
    var ballastSide = mat('#6e675c', 1);

    /* ballast bed with a gravel-textured top; the part names let the
       pair builder below find the pieces */
    var ballast = box(BALLAST_W, BALLAST_H, L, ballastSide, 0, 0, 0);
    ballast.name = 'rail-ballast';
    g.add(ballast);
    var gravel = groundPlane(BALLAST_W, L, gravelMat(L), 0, BALLAST_H + 0.002, 0);
    gravel.name = 'rail-gravel';
    g.add(gravel);

    /* sleepers every 0.6 m, inset half a gap from the ends — merged into
       ONE geometry: they were n separate meshes and, with the guardrail
       posts, the largest draw-call block in the scene (review M-3906) */
    var n = Math.max(2, Math.floor((L - SLEEPER_GAP) / SLEEPER_GAP) + 1);
    var sleeperMatrices = [];
    for (var i = 0; i < n; i++) {
      var z = -L / 2 + SLEEPER_GAP / 2 + i * ((L - SLEEPER_GAP) / (n - 1));
      sleeperMatrices.push(new THREE.Matrix4().makeTranslation(0, BALLAST_H + SLEEPER_H / 2, z));
    }
    var sleepers = prep(new THREE.Mesh(mergeBoxes(SLEEPER_W, SLEEPER_H, SLEEPER_D, sleeperMatrices), wood));
    sleepers.name = 'rail-sleepers';
    g.add(sleepers);

    /* two steel rails at standard gauge, on top of the sleepers — the
       pair merges into one geometry as well */
    var railY = BALLAST_H + SLEEPER_H;
    var rails = prep(new THREE.Mesh(mergeBoxes(RAIL_W, RAIL_H, L, [
      new THREE.Matrix4().makeTranslation(GAUGE / 2, railY + RAIL_H / 2, 0),
      new THREE.Matrix4().makeTranslation(-GAUGE / 2, railY + RAIL_H / 2, 0)
    ]), steel));
    rails.name = 'rail-rails';
    g.add(rails);

    return finish(g, 'rail-track');
  }

  /* Two parallel tracks as ONE group, for the map sec.7 pair. The plain
     parts (ballast, sleepers, rails) merge across the pair into one mesh
     each — same materials and vertices, one draw per part instead of one
     per track. Each track keeps its own gravel top plane: gravelMat
     speckles randomly per call, so the two tops stay distinct exactly as
     two separate railTrack() calls produce them. The group is named
     'rail-track' and centered between the tracks (local x = +/-gap/2);
     userData.tracks lists both track centers in local space. */
  function railTrackPair(length, gapX) {
    var L = (typeof length === 'number' && length > 0) ? length : DEFAULT_LENGTH;
    var gap = (typeof gapX === 'number' && gapX > 0) ? gapX : 6;
    var half = gap / 2;
    var a = railTrack(L);
    var b = railTrack(L);
    a.position.x = -half;
    b.position.x = half;
    var pair = new THREE.Group();
    pair.name = 'rail-track';
    pair.add(a);
    pair.add(b);
    pair.updateMatrixWorld(true);
    ['rail-ballast', 'rail-sleepers', 'rail-rails'].forEach(function (name) {
      var ma = a.getObjectByName(name), mb = b.getObjectByName(name);
      var geo = mergeCopies(ma.geometry, [ma.matrixWorld, mb.matrixWorld]);
      var mesh = prep(new THREE.Mesh(geo, ma.material));
      mesh.name = name;
      pair.add(mesh);
      ma.parent.remove(ma);
      mb.parent.remove(mb);
      ma.geometry.dispose();
      mb.geometry.dispose();
    });
    /* the gravel tops move into the pair keeping their world placement */
    [a, b].forEach(function (g) {
      pair.attach(g.getObjectByName('rail-gravel'));
      pair.remove(g);
    });
    /* Buffer stops at all four track ends — real end-of-track furniture:
       red buffer heads butted to the rail ends at rail height, a red top
       beam on two dark posts, back struts and a ground tie, all connected
       and grounded. Axis-aligned boxes merged per material into one mesh
       each, so the four stops cost two draws. Built in pair space so they
       follow the pair placement. */
    var unitBox = new THREE.BoxGeometry(1, 1, 1);
    var stopRed = [], stopDark = [];
    function stopBox(list, x, y, z, sx, sy, sz) {
      list.push(new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z), new THREE.Quaternion(),
        new THREE.Vector3(sx, sy, sz)));
    }
    [-1, 1].forEach(function (side) {
      var cx = side * half;
      [-1, 1].forEach(function (end) {
        var ez = end * (L / 2), out = end;
        /* red: buffer heads butted to the rail ends, top beam */
        stopBox(stopRed, cx - GAUGE / 2, 0.4, ez + out * 0.17, 0.36, 0.4, 0.34);
        stopBox(stopRed, cx + GAUGE / 2, 0.4, ez + out * 0.17, 0.36, 0.4, 0.34);
        stopBox(stopRed, cx, 0.95, ez + out * 0.46, 2.7, 0.3, 0.24);
        /* dark: cross member, posts, back struts, ground tie */
        stopBox(stopDark, cx, 0.34, ez + out * 0.46, 2.7, 0.22, 0.24);
        stopBox(stopDark, cx - 1.15, 0.525, ez + out * 0.46, 0.24, 1.05, 0.24);
        stopBox(stopDark, cx + 1.15, 0.525, ez + out * 0.46, 0.24, 1.05, 0.24);
        stopBox(stopDark, cx - 1.15, 0.3, ez + out * 1.01, 0.2, 0.2, 1.0);
        stopBox(stopDark, cx + 1.15, 0.3, ez + out * 1.01, 0.2, 0.2, 1.0);
        stopBox(stopDark, cx, 0.14, ez + out * 1.46, 2.5, 0.28, 0.2);
        /* footprint for car.js: the stop is solid */
        var solid = new THREE.Object3D();
        solid.name = 'rail_stop';
        solid.position.set(cx, 0, ez + out * 0.78);
        solid.userData.size = { x: 2.7, z: 1.56, height: 1.1 };
        pair.add(solid);
      });
    });
    var stopRedMesh = prep(new THREE.Mesh(mergeCopies(unitBox, stopRed), mat('#a03028', 0.6, 0.3)));
    stopRedMesh.name = 'rail-stop-red';
    pair.add(stopRedMesh);
    var stopDarkMesh = prep(new THREE.Mesh(mergeCopies(unitBox, stopDark), mat('#3f3f42', 0.7, 0.4)));
    stopDarkMesh.name = 'rail-stop-dark';
    pair.add(stopDarkMesh);
    unitBox.dispose();
    pair.updateMatrixWorld(true);
    var s = new THREE.Box3().setFromObject(pair).getSize(new THREE.Vector3());
    pair.userData.size = { x: s.x, z: s.z, height: s.y };
    pair.userData.tracks = [{ x: -half, z: 0 }, { x: half, z: 0 }];
    return pair;
  }

  models.railway = { railTrack: railTrack, railTrackPair: railTrackPair };
})();
