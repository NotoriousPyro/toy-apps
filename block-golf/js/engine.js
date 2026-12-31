/* Block Golf — engine: renderer, scene, angled follow camera, loop, picking.
 * Classic script; defines window.BG.engine. Needs js/vendor/three.min.js
 * loaded first (window.THREE). Units: 1 block = 1 unit, ground top at y=0.
 *
 *   BG.engine.init(container) -> {renderer, scene, camera}
 *     WebGL renderer sized to the container, pixel ratio capped at 2,
 *     no shadow maps (a blob shadow is used instead). Bright sky
 *     background, hemisphere + directional light. The camera sits at a
 *     fixed ~55-degree angle above the ground on the +z side and looks
 *     at the follow target.
 *   BG.engine.follow(targetPos, power?) — targetPos {x, y?, z}; the camera
 *     eases toward it every rendered frame (first call snaps). Optional
 *     power 0..1 eases the camera slightly further out for big shots.
 *     Optional opts {snap:true} jumps there immediately.
 *   BG.engine.frame(a, b, opts?) — aim-state framing: looks at the midpoint
 *     of points a (ball) and b (cup) and fits the distance so both — and
 *     the cup's flag — stay on screen with margin, the cup clear of the
 *     top HUD bar. On narrow portrait screens the camera sits behind the
 *     ball along the ball->cup axis; on landscape it keeps the fixed +z
 *     side. opts {snap:true, power:0..1} as above.
 *   BG.engine.render() — eases the camera, updates blob shadows, draws.
 *   BG.engine.startLoop(updateFn) / stopLoop() — updateFn(dtSeconds) is
 *     called each frame before render().
 *   BG.engine.onResize(cb) — cb({width, height}) on every container or
 *     window resize (also fires once right after init).
 *   BG.engine.raycastGround(clientX, clientY) -> {x, z} | null — where the
 *     screen point hits the ground plane y=0 (builder placement, aiming).
 *   BG.engine.blobShadow(mesh) -> shadowMesh — a soft round shadow that
 *     follows the mesh on the ground; remove it with
 *     BG.engine.removeBlobShadow(shadowMesh).
 */
(function () {
  'use strict';

  window.BG = window.BG || {};

  var CAMERA_ANGLE = 55 * Math.PI / 180; /* above the ground plane */
  var CAMERA_DIST = 16;
  var MIN_DIST = 10;
  var FOLLOW_EASE = 6; /* per second */

  /* aim-state framing (frame()): the distance is fitted so the ball, the
   * cup and the cup's flag all project inside these NDC margins. The top
   * margin keeps the cup clear of the HUD bar along the top of the screen. */
  var FRAME_MIN_DIST = 6;
  var FRAME_MAX_DIST = 44;
  var FRAME_MARGIN_X = 0.85;
  var FRAME_MARGIN_TOP = 0.72;
  var FRAME_MARGIN_BOTTOM = -0.88;
  var FLAG_TOP_Y = 2.25;   /* cup flag pole top (blocks.holeCup: 2.2 tall) */
  var BALL_Y = 0.35;       /* ball centre height when the caller passes no y */
  var LANDSCAPE_ASPECT = 1.2; /* same threshold as the fov policy in applySize */

  var container = null;
  var renderer = null;
  var scene = null;
  var camera = null;
  var raycaster = null;
  var groundPlane = null;

  var camTarget = { x: 0, z: 0 };       /* where the camera looks */
  var camDesired = { x: 0, z: 0 };       /* follow()/frame() write here */
  var camPower = 0;
  var camSnapped = false;
  var camSnap = false;                   /* request an immediate jump */
  var camAz = 0;                         /* current azimuth, 0 = +z side */
  var camAzDesired = 0;
  var camDistDesired = 0;                /* >0: framing mode (frame()) */
  var camDist = 0;                       /* eased framing distance */
  var lastFrame = 0;

  var resizeCbs = [];
  var blobShadows = [];                  /* [{target, shadow}] */
  var shadowTexture = null;

  var running = false;
  var rafId = 0;
  var updateFn = null;

  function sizeOf() {
    var w = container.clientWidth || window.innerWidth;
    var h = container.clientHeight || window.innerHeight;
    return { width: Math.max(1, w), height: Math.max(1, h) };
  }

  function applySize() {
    var s = sizeOf();
    renderer.setSize(s.width, s.height, false);
    camera.aspect = s.width / s.height;
    /* narrow portrait screens would otherwise see a tiny slice of the
     * course: widen the vertical fov so the horizontal view stays usable */
    var aspect = camera.aspect;
    camera.fov = aspect >= 1.2 ? 50 : Math.min(85, 50 + (1.2 - aspect) * 35);
    camera.updateProjectionMatrix();
    resizeCbs.forEach(function (cb) { cb(s); });
  }

  function makeShadowTexture() {
    var c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0,0,0,0.45)');
    grad.addColorStop(0.6, 'rgba(0,0,0,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    var tex = new THREE.CanvasTexture(c);
    return tex;
  }

  function easeCamera(dt) {
    var k = 1 - Math.exp(-FOLLOW_EASE * dt);
    if (!camSnapped || camSnap) {
      camTarget.x = camDesired.x;
      camTarget.z = camDesired.z;
      camAz = camAzDesired;
      if (camDistDesired > 0) camDist = camDistDesired;
      camSnapped = true;
      camSnap = false;
    } else {
      camTarget.x += (camDesired.x - camTarget.x) * k;
      camTarget.z += (camDesired.z - camTarget.z) * k;
      /* azimuth eases along the shortest path */
      var daz = camAzDesired - camAz;
      while (daz > Math.PI) daz -= 2 * Math.PI;
      while (daz < -Math.PI) daz += 2 * Math.PI;
      camAz += daz * k;
      if (camDistDesired > 0) camDist += (camDistDesired - camDist) * k;
    }
    var dist;
    if (camDistDesired > 0) {
      dist = camDist; /* framing mode: the fitted distance (see frame()) */
    } else {
      dist = CAMERA_DIST + camPower * 6;
      if (camera.aspect < 1) dist *= 1.15; /* a little further back on portrait */
      if (dist < MIN_DIST) dist = MIN_DIST;
    }
    var horizontal = Math.cos(CAMERA_ANGLE) * dist;
    camera.position.set(
      camTarget.x + Math.sin(camAz) * horizontal,
      Math.sin(CAMERA_ANGLE) * dist,
      camTarget.z + Math.cos(camAz) * horizontal
    );
    camera.lookAt(camTarget.x, 0, camTarget.z);
  }

  /* Smallest camera distance in [FRAME_MIN_DIST, FRAME_MAX_DIST] at which
   * every point projects inside the framing margins, for a camera at the
   * fixed pitch looking at (tx, 0, tz) from azimuth az. A point may carry
   * a sphere radius r: then its whole silhouette (sampled on the tangent
   * circle) must stay inside the margins, not just its centre — a ball
   * near the bottom edge bulges below its centre on screen. Coarse scan
   * plus a fine refine: the fit is not strictly monotonic (a point can
   * start behind the camera). */
  var fitCam = null;
  var fitVec = null;
  var fitView = null;

  function projectPoint(px, py, pz) {
    fitView.set(px, py, pz).applyMatrix4(fitCam.matrixWorldInverse);
    if (fitView.z > -0.1) return null; /* behind the camera */
    fitVec.set(px, py, pz).project(fitCam);
    return fitVec;
  }

  /* NDC extremes of a sphere's silhouette: 12 samples on the tangent
   * circle (the outline of the sphere as seen from the camera). */
  function silhouetteExtents(cx, cy, cz, r, ext) {
    var ex = fitCam.position.x - cx, ey = fitCam.position.y - cy, ez = fitCam.position.z - cz;
    var d = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (d <= r * 1.001) return false; /* camera inside the ball */
    var ax = ex / d, ay = ey / d, az = ez / d;
    var t = (r * r) / d;               /* tangent-circle centre offset */
    var rho = r * Math.sqrt(Math.max(0, 1 - (r * r) / (d * d)));
    /* basis perpendicular to the camera axis */
    var ux = -az, uy = 0, uz = ax;     /* cross(axis, worldUp) */
    var ul = Math.sqrt(ux * ux + uz * uz);
    if (ul < 0.0001) { ux = 1; uy = 0; uz = 0; ul = 1; }
    ux /= ul; uz /= ul;
    var wx = ay * uz - az * uy, wy = az * ux - ax * uz, wz = ax * uy - ay * ux;
    var tx = cx + ax * t, ty = cy + ay * t, tz = cz + az * t;
    for (var k = 0; k < 12; k++) {
      var a = (k / 12) * 2 * Math.PI;
      var ca = Math.cos(a) * rho, sa = Math.sin(a) * rho;
      var v = projectPoint(tx + ux * ca + wx * sa, ty + uy * ca + wy * sa, tz + uz * ca + wz * sa);
      if (!v) return false;
      if (v.y < ext.minY) ext.minY = v.y;
      if (v.y > ext.maxY) ext.maxY = v.y;
      if (v.x < ext.minX) ext.minX = v.x;
      if (v.x > ext.maxX) ext.maxX = v.x;
    }
    return true;
  }

  function fitsAt(d, tx, tz, sinA, cosA, cosP, sinP, pts, topMargin) {
    fitCam.position.set(tx + sinA * cosP * d, sinP * d, tz + cosA * cosP * d);
    fitCam.lookAt(tx, 0, tz);
    fitCam.updateMatrixWorld(true);
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      if (p.r > 0) {
        var ext = { minY: 9, maxY: -9, minX: 9, maxX: -9 };
        if (!silhouetteExtents(p.x, p.y, p.z, p.r, ext)) return false;
        if (ext.minY < FRAME_MARGIN_BOTTOM || ext.maxY > topMargin ||
            ext.minX < -FRAME_MARGIN_X || ext.maxX > FRAME_MARGIN_X) return false;
      } else {
        var v = projectPoint(p.x, p.y, p.z);
        if (!v) return false;
        if (Math.abs(v.x) > FRAME_MARGIN_X ||
            v.y > topMargin || v.y < FRAME_MARGIN_BOTTOM) return false;
      }
    }
    return true;
  }

  function fitDistance(tx, tz, az, pts, topMargin) {
    if (!fitCam) {
      fitCam = new THREE.PerspectiveCamera();
      fitVec = new THREE.Vector3();
      fitView = new THREE.Vector3();
    }
    fitCam.fov = camera.fov;
    fitCam.aspect = camera.aspect;
    fitCam.near = camera.near;
    fitCam.far = camera.far;
    fitCam.updateProjectionMatrix();
    var sinA = Math.sin(az), cosA = Math.cos(az);
    var cosP = Math.cos(CAMERA_ANGLE), sinP = Math.sin(CAMERA_ANGLE);
    for (var d = FRAME_MIN_DIST; d <= FRAME_MAX_DIST; d += 1) {
      if (!fitsAt(d, tx, tz, sinA, cosA, cosP, sinP, pts, topMargin)) continue;
      /* refine downward to the smallest fitting distance */
      var best = d;
      for (var dd = d - 0.1; dd >= FRAME_MIN_DIST; dd -= 0.1) {
        if (fitsAt(dd, tx, tz, sinA, cosA, cosP, sinP, pts, topMargin)) best = dd;
        else break;
      }
      return Math.round(best * 10) / 10;
    }
    return FRAME_MAX_DIST;
  }

  function updateBlobShadows() {
    blobShadows.forEach(function (entry) {
      var p = entry.target.position;
      entry.shadow.position.set(p.x, 0.03, p.z);
      /* higher above the ground: bigger and fainter */
      var lift = Math.max(0, p.y);
      var s = 1 + lift * 0.25;
      entry.shadow.scale.set(s, s, s);
      entry.shadow.material.opacity = Math.max(0.15, 1 - lift * 0.3);
    });
  }

  var engine = {
    init: function (el) {
      container = el;
      var s = sizeOf();

      renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(s.width, s.height, false);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      container.appendChild(renderer.domElement);

      scene = new THREE.Scene();
      scene.background = new THREE.Color(0x8fd3ff);

      camera = new THREE.PerspectiveCamera(50, s.width / s.height, 0.1, 200);

      var hemi = new THREE.HemisphereLight(0xffffff, 0x88aa66, 0.95);
      scene.add(hemi);
      var sun = new THREE.DirectionalLight(0xffffff, 0.85);
      sun.position.set(6, 12, 4);
      scene.add(sun);

      raycaster = new THREE.Raycaster();
      groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      shadowTexture = makeShadowTexture();

      easeCamera(0);
      window.addEventListener('resize', applySize);
      if (typeof ResizeObserver !== 'undefined') {
        new ResizeObserver(applySize).observe(container);
      }
      applySize();

      return { renderer: renderer, scene: scene, camera: camera };
    },

    follow: function (targetPos, power, opts) {
      if (!targetPos) return;
      camDesired.x = targetPos.x || 0;
      camDesired.z = targetPos.z || 0;
      camPower = Math.max(0, Math.min(1, power || 0));
      camAzDesired = 0;   /* back to the fixed +z side */
      camDistDesired = 0; /* leave framing mode */
      if (opts && opts.snap) camSnap = true;
    },

    /* Aim-state framing: put BOTH points on screen. The camera looks at
     * the midpoint of a (the ball) and b (the cup); the distance is
     * fitted so both — and the cup's flag — project inside the margins,
     * the top margin keeping the cup clear of the HUD bar. On narrow
     * portrait screens the camera sits behind the ball along the
     * ball->cup axis, so the narrow horizontal view only has to cover
     * the two points themselves; on landscape it keeps the fixed +z
     * side, where the wide view fits the span and the field's near edge
     * stays parallel to the bottom of the frame (less empty background
     * below the field). opts.snap jumps there immediately (new hole);
     * opts.power 0..1 eases the camera slightly further out for big
     * drags; opts.topMargin overrides the NDC y cap (the app passes the
     * measured HUD bottom so the cup stays clear of the bar even when
     * the bar grows taller on narrow screens); opts.ballRadius lets the
     * fit constrain the ball's ground contact, not only its centre. */
    frame: function (a, b, opts) {
      if (!a || !b || !camera) return;
      opts = opts || {};
      var ax = a.x || 0, aZ = a.z || 0;
      var bx = b.x || 0, bZ = b.z || 0;
      var dx = ax - bx, dz = aZ - bZ;
      var len = Math.sqrt(dx * dx + dz * dz);
      var azimuth = len > 0.001 ? Math.atan2(dx, dz) : 0;
      if (camera.aspect >= LANDSCAPE_ASPECT) azimuth = 0;
      var mx = (ax + bx) / 2, mz = (aZ + bZ) / 2;
      /* the ball is fitted as a sphere: its whole silhouette must stay
       * inside the margins, not just its centre (near the bottom edge the
       * silhouette bulges well below the centre on screen) */
      var ballR = Math.max(0, opts.ballRadius || 0);
      var pts = [
        { x: ax, y: a.y || BALL_Y, z: aZ, r: ballR },
        { x: bx, y: 0, z: bZ },
        { x: bx, y: FLAG_TOP_Y, z: bZ }
      ];
      camDesired.x = mx;
      camDesired.z = mz;
      camAzDesired = azimuth;
      var topMargin = (typeof opts.topMargin === 'number') ? opts.topMargin : FRAME_MARGIN_TOP;
      camDistDesired = fitDistance(mx, mz, azimuth, pts, topMargin) +
        Math.max(0, Math.min(1, opts.power || 0)) * 6;
      camPower = 0;
      if (opts.snap) camSnap = true;
    },

    render: function () {
      var now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      var dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0.016;
      lastFrame = now;
      easeCamera(dt);
      updateBlobShadows();
      renderer.render(scene, camera);
    },

    startLoop: function (fn) {
      updateFn = fn;
      if (running) return;
      running = true;
      lastFrame = 0;
      var tick = function (now) {
        if (!running) return;
        rafId = requestAnimationFrame(tick);
        var dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0.016;
        lastFrame = now;
        if (updateFn) updateFn(dt);
        easeCamera(dt);
        updateBlobShadows();
        renderer.render(scene, camera);
      };
      rafId = requestAnimationFrame(tick);
    },

    stopLoop: function () {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
    },

    onResize: function (cb) {
      resizeCbs.push(cb);
      if (renderer) cb(sizeOf()); /* late registrants get the current size */
    },

    raycastGround: function (clientX, clientY) {
      if (!renderer || !camera) return null;
      var rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      camera.updateMatrixWorld(); /* works even before the first render */
      var ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      var hit = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(groundPlane, hit)) return null;
      return { x: hit.x, z: hit.z };
    },

    blobShadow: function (mesh) {
      var geo = new THREE.PlaneGeometry(1.1, 1.1);
      var mat = new THREE.MeshBasicMaterial({
        map: shadowTexture,
        transparent: true,
        depthWrite: false,
        opacity: 1
      });
      var shadow = new THREE.Mesh(geo, mat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(mesh.position.x, 0.03, mesh.position.z);
      shadow.renderOrder = 1;
      scene.add(shadow);
      blobShadows.push({ target: mesh, shadow: shadow });
      return shadow;
    },

    removeBlobShadow: function (shadow) {
      for (var i = 0; i < blobShadows.length; i++) {
        if (blobShadows[i].shadow === shadow) {
          scene.remove(shadow);
          blobShadows.splice(i, 1);
          return;
        }
      }
    }
  };

  BG.engine = engine;
})();
