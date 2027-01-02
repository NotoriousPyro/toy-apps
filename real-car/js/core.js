/* Real Car — core: renderer, scene, sun + shadows + fog, loop, input, resize. */
window.RC = window.RC || {};
RC.core = (function () {
  'use strict';

  var renderer = null;
  var scene = null;
  var sun = null;
  var resizeHandlers = [];
  var updateFn = null;
  var last = 0;

  var input = {
    keys: {},
    touch: { left: false, right: false, gas: false, brake: false, stick: null },
    state: function () {
      var k = input.keys;
      var t = input.touch;
      /* Bindings come from the input map (js/data/inputMap.js) so one
         remap reaches every consumer; the literal codes are the
         fallback while the data file is not loaded. */
      var im = (RC.data && RC.data.inputMap && RC.data.inputMap.keys) || {};
      function down(list, a, b) {
        if (!list) return !!(k[a] || k[b]);
        for (var i = 0; i < list.length; i++) if (k[list[i]]) return true;
        return false;
      }
      var steer = 0;
      if (down(im.steerLeft, 'ArrowLeft', 'KeyA')) steer -= 1;
      if (down(im.steerRight, 'ArrowRight', 'KeyD')) steer += 1;
      if (t.left) steer -= 1;
      if (t.right) steer += 1;
      if (steer < -1) steer = -1;
      if (steer > 1) steer = 1;
      var throttle = (down(im.accelerate, 'ArrowUp', 'KeyW') || t.gas) ? 1 : 0;
      var brake = (down(im.brake, 'ArrowDown', 'KeyS') || t.brake) ? 1 : 0;
      return { steer: steer, throttle: throttle, brake: brake };
    }
  };

  function qualityOverride() {
    return /[?&#]quality=(low|high)\b/.exec((window.location.search || '') +
      (window.location.hash || ''));
  }

  function gpuName() {
    try {
      var canvas = document.createElement('canvas');
      var gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (!gl) return '';
      var ext = gl.getExtension('WEBGL_debug_renderer_info');
      var name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) :
        gl.getParameter(gl.RENDERER));
      var lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      return name;
    } catch (e) {
      return '';
    }
  }

  function softwareRenderer(name) {
    return /software|llvmpipe|swiftshader|basic render/i.test(name);
  }

  // Hardware only seeds Auto and selects immutable renderer/batching paths.
  // Frame timings determine the detail used after play begins.
  function pixelRatio() {
    return Math.min(window.devicePixelRatio || 1, 2) * RC.graphicsQuality.effective.scale;
  }

  /* What gives a thing that throws a shadow a shader of its own. */
  function shadowKind(o) {
    var g = o.geometry.attributes, shape = [o.isInstancedMesh, !!o.instanceColor,
      o.isSkinnedMesh, !!o.geometry.morphAttributes.position, !!g.uv, !!g.uv2,
      !!g.tangent, !!(g.color && g.color.itemSize === 4)];
    return [].concat(o.material).map(function (m) {
      return shape.concat(m.side, m.shadowSide, m.vertexColors, !!m.map, !!m.alphaMap,
        m.alphaTest > 0, !!m.displacementMap, m.clipShadows).join();
    }).join(';');
  }

  /* One stand-in for each kind in the scene, however far away it is. */
  function shadowSamples(scene) {
    var seen = {}, samples = [];
    scene.traverse(function (o) {
      if (!o.isMesh || !o.castShadow) return;
      var kind = shadowKind(o);
      if (seen[kind]) return;
      seen[kind] = true;
      var one = o.isInstancedMesh ? new THREE.InstancedMesh(o.geometry, o.material, 1) :
        o.isSkinnedMesh ? new THREE.SkinnedMesh(o.geometry, o.material) :
        new THREE.Mesh(o.geometry, o.material);
      if (o.instanceColor) one.setColorAt(0, new THREE.Color());
      if (o.isSkinnedMesh) one.bind(o.skeleton, o.bindMatrix);
      one.customDepthMaterial = o.customDepthMaterial;
      one.castShadow = true;
      one.frustumCulled = false;
      samples.push(one);
    });
    return samples;
  }

  /* The shadow shaders of the whole town, built while the game loads: the
     first sight of a new kind of thing held a frame up. None with shadows off. */
  var shadowsWarmed = false;
  function warmShadows(cam) {
    if (shadowsWarmed || RC.graphicsQuality.effective.shadows === 'off') return;
    shadowsWarmed = true;
    var group = new THREE.Group();
    shadowSamples(api.scene).forEach(function (one) { group.add(one); });
    /* the stand-ins and the lamps alone, not the town four times over */
    var hidden = api.scene.children.filter(function (child) {
      var lit = false;
      child.traverse(function (o) { lit = lit || !!o.isLight; });
      return child.visible && !lit;
    });
    hidden.forEach(function (child) { child.visible = false; });
    api.scene.add(group);
    function draw() {
      api.sun.shadow.needsUpdate = true;
      api.renderer.render(api.scene, cam);
    }
    draw();
    RC.emergencyLighting.eachCount(draw);   /* a siren's lamps change them */
    api.scene.remove(group);
    hidden.forEach(function (child) { child.visible = true; });
    api.sun.shadow.needsUpdate = true;
  }

  function applyQuality(detail) {
    var ratio = pixelRatio();
    if (ratio !== renderer.getPixelRatio()) renderer.setPixelRatio(ratio);
    var enabled = detail.shadows !== 'off';
    // Changing the number of shadow lights recompiles every lit material.
    // Once a map exists, skip its pass and project outside the map so the
    // previous frame cannot leave stale shadows behind the moving camera.
    // Manual Off can happen after the same programs have warmed. Keep
    // those programs too, with no shadow pass and no stale map samples.
    var parked = !enabled && !!sun.shadow.map;
    sun.castShadow = renderer.shadowMap.enabled = enabled || parked;
    renderer.shadowMap.autoUpdate = !parked;
    sun.shadow.autoUpdate = detail.shadows === 'high';
    sun.shadow.needsUpdate = enabled;
    if (parked) sun.shadow.matrix.set(0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, 0, 0, 0, 0, 1);
    api.quality = (RC.graphicsQuality.preset ? RC.graphicsQuality.preset + ' (URL override)' : detail.mode) +
      ', scale ' + detail.scale + ', shadows ' + detail.shadows;
  }

  function noGraphics(container) {
    function add(parent, tag, text, style) {
      var e = document.createElement(tag);
      if (text) e.textContent = text;
      e.style.cssText = style || '';
      parent.appendChild(e);
      return e;
    }
    var page = add(container, 'div', '', 'position:fixed;inset:0;z-index:1000;overflow:auto;' +
      'display:flex;padding:20px;box-sizing:border-box;background:#17202a;color:#f2f2f2;' +
      'font:16px/1.5 system-ui,sans-serif;user-select:text');
    page.id = 'no-graphics';
    var box = add(page, 'div', '', 'max-width:32em;margin:auto');
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-labelledby', 'no-graphics-title');
    box.setAttribute('aria-describedby', 'no-graphics-help');
    add(box, 'h1', 'Real Car could not start 3D graphics', 'font-size:24px;margin:0 0 12px')
      .id = 'no-graphics-title';
    var help = add(box, 'div');
    help.id = 'no-graphics-help';
    add(help, 'p', 'The game draws with WebGL, and this browser would not start it. Things to try:');
    var list = add(help, 'ul', '', 'padding-left:1.2em');
    ['Close other tabs and apps that use graphics, then try again.',
      'Turn on graphics (hardware) acceleration in the browser settings and restart the browser.',
      'Update the browser, or open the game in another browser or on another device.'
    ].forEach(function (text) { add(list, 'li', text); });
    var retry = add(box, 'button', 'Try again', 'margin-top:20px;font:inherit;font-weight:600;min-height:44px;' +
      'padding:8px 24px;border:0;border-radius:8px;background:#ffd23f;color:#17202a;cursor:pointer');
    retry.type = 'button';
    retry.addEventListener('click', function () { window.location.reload(); });
    retry.focus();
  }

  var weak = false;
  /* False when the browser gives no 3D: the message is up, start nothing. */
  function init(container) {
    var q = qualityOverride();
    var name = q ? null : gpuName();
    weak = q ? q[1] === 'low' : softwareRenderer(name) || /intel.*(?:uhd|hd graphics)/i.test(name);
    var desktop = /geforce|radeon.*rx|quadro|rtx/i.test(name);
    RC.graphicsQuality.init(weak ? 4 : desktop ? 0 : 2, q && q[1]);
    try {
      renderer = new THREE.WebGLRenderer({ antialias: !weak });
    } catch (e) {
      console.warn('No 3D graphics: ' + e.message);
      noGraphics(container);
      return false;
    }
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (THREE.SRGBColorSpace && 'outputColorSpace' in renderer) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if ('outputEncoding' in renderer) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.72;  /* noon, data/atmosphere.js */
    container.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9ec4e4);
    scene.fog = new THREE.Fog(0x9ec4e4, 1e7, 2e7);   /* none until the weather brings it */

    sun = new THREE.DirectionalLight(0xfff1de, 3.0);
    sun.position.set(70, 110, 45);
    sun.shadow.mapSize.set(4096, 4096); /* 0.063 m/texel over +/-130 m: fine enough that normalBias 0.10 (data/atmosphere.js) clears glass acne without detaching trunk shadows */
    sun.shadow.camera.left = -130;
    sun.shadow.camera.right = 130;
    sun.shadow.camera.top = 130;
    sun.shadow.camera.bottom = -130;
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 320;
    sun.shadow.bias = -0.0004;
    scene.add(sun);
    scene.add(sun.target);

    var hemi = new THREE.HemisphereLight(0xbfd4ee, 0x5c5e48, 0.65);
    scene.add(hemi);

    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', function () { RC.graphicsQuality.sample(0, false); });
    window.addEventListener('keydown', function (e) {
      input.keys[e.code] = true;
      if (e.code.indexOf('Arrow') === 0 || e.code === 'Space') e.preventDefault();
    });
    window.addEventListener('keyup', function (e) {
      input.keys[e.code] = false;
    });
    renderer.domElement.addEventListener('contextmenu', function (e) {
      e.preventDefault();
    });

    api.renderer = renderer;
    api.weak = weak;
    RC.graphicsQuality.onChange(applyQuality);
    api.scene = scene;
    api.sun = sun;
  }

  function onResize() {
    if (!renderer) return;
    // Timing windows at different viewport sizes are not comparable.
    RC.graphicsQuality.sample(0, false);
    var ratio = pixelRatio();
    if (ratio !== renderer.getPixelRatio()) renderer.setPixelRatio(ratio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    for (var i = 0; i < resizeHandlers.length; i++) resizeHandlers[i]();
  }

  function addResizeHandler(fn) {
    resizeHandlers.push(fn);
  }

  function start(fn) {
    updateFn = fn;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  /* Three.js drops a shader when the last material using it is disposed, and
     the next one like it builds it again, a tenth of a second or more in the
     middle of a drive. Hold on to each one: there are only so many kinds. */
  function keepShaders(programs) {
    for (var i = 0; programs && i < programs.length; i++) {
      if (programs[i].kept) continue;
      programs[i].kept = true;
      programs[i].usedTimes++;
    }
  }

  var shadowFrame = 0;
  function frame(now) {
    /* re-register first: one exception in update must not stop the whole loop */
    requestAnimationFrame(frame);
    var dt = (now - last) / 1000;
    last = now;
    if (dt > 0.05) dt = 0.05;
    if (dt < 0) dt = 0;
    var draw = updateFn ? updateFn(dt) : true;
    RC.graphicsQuality.sample(now, draw !== false && !document.hidden &&
      RC.app && RC.app.getState() === 'play');
    if (draw !== false && renderer && scene && RC.camera && RC.camera.camera) {
      if (RC.graphicsQuality.effective.shadows === 'low' && ++shadowFrame % 3 === 0) sun.shadow.needsUpdate = true;
      renderer.render(scene, RC.camera.camera);
    }
    if (renderer) keepShaders(renderer.info.programs);
  }

  var api = {
    init: init,
    warmShadows: warmShadows,
    keepShaders: keepShaders,
    shadowSamples: shadowSamples,
    softwareRenderer: softwareRenderer,
    start: start,
    onResize: addResizeHandler,
    input: input,
    renderer: null,
    scene: null,
    sun: null
  };
  return api;
})();
