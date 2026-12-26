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

  var container = null;
  var renderer = null;
  var scene = null;
  var camera = null;
  var raycaster = null;
  var groundPlane = null;

  var camTarget = { x: 0, z: 0 };       /* where the camera looks */
  var camDesired = { x: 0, z: 0 };       /* follow() writes here */
  var camPower = 0;
  var camSnapped = false;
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
    if (!camSnapped) {
      camTarget.x = camDesired.x;
      camTarget.z = camDesired.z;
      camSnapped = true;
    } else {
      var k = 1 - Math.exp(-FOLLOW_EASE * dt);
      camTarget.x += (camDesired.x - camTarget.x) * k;
      camTarget.z += (camDesired.z - camTarget.z) * k;
    }
    var dist = CAMERA_DIST + camPower * 6;
    if (camera.aspect < 1) dist *= 1.15; /* a little further back on portrait */
    if (dist < MIN_DIST) dist = MIN_DIST;
    camera.position.set(
      camTarget.x,
      Math.sin(CAMERA_ANGLE) * dist,
      camTarget.z + Math.cos(CAMERA_ANGLE) * dist
    );
    camera.lookAt(camTarget.x, 0, camTarget.z);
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

    follow: function (targetPos, power) {
      if (!targetPos) return;
      camDesired.x = targetPos.x || 0;
      camDesired.z = targetPos.z || 0;
      camPower = Math.max(0, Math.min(1, power || 0));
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
