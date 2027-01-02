/* Real Car — app: the state machine (menu/intro/play/dead/busted/passed) and the
   glue between all parts. All of its DOM is created here, from JS.
   Menu camera: 45-degree lens on a 16 m orbit, aim raised so frame-edge
   verticals read upright (see the menu branch in update). */
window.RC = window.RC || {};
RC.app = (function () {
  'use strict';

  var state = 'menu';
  var save = null;
  var menuEl = null;
  var continueBtn = null;
  var passedEl = null;
  var passedTitleEl = null;
  var passedSubEl = null;
  var passedBtnEl = null;
  var passedGoesToMenu = true;   /* racing round screen; mission passes dismiss to free roam */
  var menuAngle = 0;
  var MENU_FOV = 45;       /* menu orbit lens; play keeps the camera's own fov */
  var menuFovSaved = 0;    /* play fov captured before the menu narrows it */
  var introActive = false;   /* intro.js is running; survives the pause detour */
  var playViewWarmed = false; /* one warm-up render done while the menu is up */
  var arrestWarmed = false;   /* and the arrest's, a frame later */
  var playViewWarmedIntro = false; /* and what the intro's frames draw */
  var holdScene = true;       /* nothing is drawn until the menu has built the shaders */
  var waiting = null;         /* what New game or Continue will do once they are built */
  var warmCam = null;
  var shaderQueue = null;    /* meshes whose shaders the menu still has to build */
  var beside = null;         /* the card's way of building them beside the page */
  var asked = 0, allBuilt = false;
  var shaderList = null, lampCount = 0, lampCounts = [];   /* once per number of emergency lamps */
  var LOOK_EVERY = 90;       /* frames between looks for newcomers */
  var START_HOLD = 10000;    /* ms of a new round that Auto does not judge */
  var PAINT_WAIT = 8000, paintAsked = 0;   /* ms for the car's paint to decode */
  var LOADING_MS = 30;       /* of each frame while the loading screen is up */
  var townDrawn = false;     /* for the first time; what joins later is drawn on later */
  var shaderSeen = {};       /* materials and ways of drawing them already queued */
  var lateQueue = [], lateWait = 0;   /* added to the town since */
  var chaseParts = null;     /* a police car and smoke, never drawn, see below */
  var chaseBuilt = false;

  function el(tag, className, text) {
    var e = document.createElement(tag);
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  }

  /* The intro hides the whole live world, so the road scene's shader
     programs and textures would otherwise compile and upload on the
     skip frame (~0.2-0.3 s once). Render one frame from the play view
     while the menu is up - the same camera calls startRound makes, so
     this is the view skip lands on - and restore the camera; the menu
     branch re-poses it every frame, so nothing on screen changes. Runs
     once, once the car's paint texture (the shared packed colormap)
     has decoded: before that its upload would not happen yet. */
  function carPaintDecoded() {
    if (!RC.car || !RC.car.mesh || !RC.car.mesh.traverse) return true;
    var found = false, ready = true;
    RC.car.mesh.traverse(function (o) {
      var map = o.isMesh && o.material && o.material.map;
      /* the first picture from a file, not one drawn here */
      if (found || !map || map.isDataTexture || map.isCanvasTexture) return;
      found = true;
      var img = map.image;
      ready = !!img && img.complete !== false;
    });
    /* primitive fallback car: no packed picture, nothing async to wait for */
    if (!found || ready) return true;
    /* a picture that never arrives must not hold the menu for ever */
    paintAsked = paintAsked || performance.now();
    return performance.now() - paintAsked > PAINT_WAIT;
  }

  /* One warm-up render from the play view; draw(cam) does the drawing. */
  function warmUpPlayView(draw) {
    var cam = RC.camera && RC.camera.camera;
    if (!cam || !RC.core.renderer || !RC.core.scene || !RC.car || !RC.car.state) return;
    var savedPos = cam.position.clone();
    var savedQuat = cam.quaternion.clone();
    var savedFov = cam.fov;
    RC.camera.snap(RC.car.state);
    /* Re-run the distance culling from this pose: props the menu camera
       culled but the play view sees would otherwise first render (and
       compile) on the skip frame. The next world tick re-culls from the
       live camera within 200 ms. */
    if (RC.world && typeof RC.world.cullDistantProps === 'function') {
      RC.world.cullDistantProps();
    }
    draw(cam);
    cam.position.copy(savedPos);
    cam.quaternion.copy(savedQuat);
    if (cam.fov !== savedFov) {
      cam.fov = savedFov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld(true);
  }

  /* The play view, then what only an arrest shows: one part a call, so the
     menu answers between them. True once all are done. */
  var playParts = null;
  function warmPlayViews() {
    if (!carPaintDecoded()) return false;
    if (!playParts) {
      var view = function (draw) { return function () { warmUpPlayView(draw); }; };
      /* for a warm-up that says whether more of it is left */
      var slices = function (warm) {
        return function () {
          var more = false;
          warmUpPlayView(function (cam) { more = warm(cam); });
          return more;
        };
      };
      playParts = [
        /* the forecourt joins the world here, behind the loading screen,
           not on the first play frame, where building it stopped the car;
           first, so the warm views below draw it and the lawn survey sees
           its paving */
        function () {
          if (RC.dealership && typeof RC.dealership.build === 'function') RC.dealership.build();
        },
        /* a few things a call until the view has been sent */
        function () {
          var sent = false;
          warmUpPlayView(function (cam) { sent = drawSlice(cam); });
          return !sent;
        },
        view(function (cam) { RC.core.renderer.render(RC.core.scene, cam); }),
        /* the map's first render compiles its shaders here too */
        function () {
          if (RC.minimap3d && RC.minimap3d.active()) RC.minimap3d.update(RC.car.state, true);
        },
        slices(RC.arrest.warmUp),
        view(function (cam) { RC.models.patientStretcher.warmUp(cam); }),
        view(function (cam) { RC.armyResponse.warmUp(cam); }),
        function () { RC.models.interiors.warmPlayer(RC.core.renderer); },
        slices(RC.core.warmShadows),
        RC.core.sharpen
      ];
    }
    if (playParts.length && !playParts[0]()) playParts.shift();
    /* all that startRound would warm again is done; while the car still
       stands at the start pose the round must not do it a second time */
    if (!playParts.length && !arrestWarmed && RC.car && RC.car.state && RC.car.state.pos &&
        RC.world && typeof RC.world.startPose === 'function') {
      var spot = RC.world.startPose().pos, at = RC.car.state.pos;
      if (Math.abs(at.x - spot.x) < 0.5 && Math.abs(at.z - spot.z) < 0.5) arrestWarmed = true;
    }
    return !playParts.length;
  }

  /* Prebuild police lights, smoke and car fire before the first chase.
     Keep these off-scene materials alive: three.js drops a shader
     together with the last material that uses it. */
  function makeChaseParts() {
    if (chaseParts) return;
    chaseParts = RC.models.vehicles.cruiser();
    if (RC.blast) RC.blast.prepare();
    if (RC.world.grassSample) chaseParts.add(RC.world.grassSample());
    var walker = RC.pedestrians && RC.pedestrians.sample && RC.pedestrians.sample();
    if (walker) chaseParts.add(walker);
    /* the first frame of a drive also brings cabin crew (drawn in batches),
       the mirror and the weapons' name tags */
    if (RC.models.vehicleCrew) chaseParts.add(RC.models.vehicleCrew.sample());
    chaseParts.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), RC.models.cockpit.mirrorMaterial(null)));
    RC.launcherGuide.tag(chaseParts);
    [RC.policeGlowRed, RC.policeGlowBlue].forEach(function (asset) {
      if (!asset) return;
      chaseParts.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
        map: asset.texture(), transparent: true, blending: THREE.AdditiveBlending,
        depthWrite: false, fog: false, toneMapped: false
      })));
    });
    /* Match car-firefx.js quadMat. Flames and explosion embers share
       this program, even after the burning car's materials are disposed. */
    chaseParts.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
      map: RC.policeGlowRed ? RC.policeGlowRed.texture() : new THREE.Texture(),
      transparent: true, depthWrite: false, side: THREE.DoubleSide
    })));
    chaseParts.add(new THREE.Sprite(new THREE.SpriteMaterial({
      map: RC.policeGlowRed ? RC.policeGlowRed.texture() : null,
      transparent: true, depthWrite: false
    })));
  }

  var firstDraw = null;
  function drawSlice(cam) {
    if (!firstDraw) firstDraw = RC.firstDraw.create();
    return firstDraw(RC.core.renderer, RC.core.scene, RC.core.sun, cam);
  }

  /* For a round started before the menu got to them. */
  function buildChaseShaders() {
    if (chaseBuilt) return;
    chaseBuilt = true;
    makeChaseParts();
    var part = Object.create(RC.core.scene);
    part.traverse = function (visit) { chaseParts.traverse(visit); };
    RC.core.renderer.compile(part, RC.camera.camera);
  }

  /* one mesh for each material and way of drawing it */
  function queueUnseen(root, queue) {
    root.traverse(function (o) {
      [].concat(o.material || []).forEach(function (m) {
        var key = [m.uuid, o.receiveShadow, !!o.isInstancedMesh, !!o.instanceColor,
          !!o.isSkinnedMesh].join();
        if (shaderSeen[key]) return;
        shaderSeen[key] = true;
        queue.push(o);
      });
    });
  }

  /* Grass, the near faces of houses and new people join the town after the
     menu. Drawn first, they get a shader for the lamps lit at that moment
     only, and when a lamp then goes out or comes on they are all built in
     one frame. So look for newcomers every second and a half, and build
     theirs for each number of lamps: what 3 ms allow each frame, and after
     one that needed a new shader no more until the next. */
  var late = null, lateCount = 0;   /* the newcomer being built, and for how many lamps */
  /* compile() would go through the whole town for the lights, for each one */
  var lateLights = [];
  function warmNewcomers() {
    var renderer = RC.core.renderer, scene = RC.core.scene, cam = RC.camera.camera;
    if (!late && !lateQueue.length) {
      if (++lateWait >= LOOK_EVERY) {
        lateWait = 0;
        queueUnseen(scene, lateQueue);
        lateLights = [];
        if (lateQueue.length) scene.traverse(function (o) { if (o.isLight) lateLights.push(o); });
      }
      return;
    }
    var built = renderer.info.programs.length;
    var until = performance.now() + 3;
    var part = Object.create(scene);
    part.traverse = function (visit) { visit(late); };
    part.traverseVisible = function (visit) {
      lateLights.forEach(function (lamp) {
        for (var o = lamp; o && o.visible; o = o.parent) if (o === scene) return visit(lamp);
      });
    };
    var compile = function () { renderer.compile(part, cam); };
    do {
      if (!late) { late = lateQueue.pop(); lateCount = 0; }
      RC.emergencyLighting.withCount(lateCount, compile);
      if (++lateCount > RC.emergencyLighting.count) late = null;
    } while ((late || lateQueue.length) && renderer.info.programs.length === built &&
             performance.now() < until);
  }

  /* Each shader program takes some ms to build, and a town has some
     hundred. Built by the first frame that draws them, the page would hang
     for seconds and ignore its buttons. So they are all built before the
     town is drawn, as many a frame as leave the loading screen alive: one a
     frame would take longer in waiting than in building. */
  function buildNextShader() {
    var renderer = RC.core.renderer, scene = RC.core.scene, cam = RC.camera.camera;
    if (shaderQueue && !shaderQueue.length && lampCounts.length) {
      /* all built for one number of emergency lamps: now for the next */
      lampCount = lampCounts.shift();
      shaderQueue = shaderList.slice();
    }
    if (!shaderQueue) {
      /* one mesh for each material and way of drawing it */
      shaderQueue = [];
      makeChaseParts();
      queueUnseen(scene, shaderQueue);
      queueUnseen(chaseParts, shaderQueue);
      shaderList = shaderQueue.slice();
      var gl = renderer.getContext && renderer.getContext();
      beside = gl && gl.getExtension('KHR_parallel_shader_compile');
      /* asking how a shader turned out waits until it is built */
      if (beside) renderer.debug.checkShaderErrors = false;
      for (var n = 0; n <= RC.emergencyLighting.count; n++) lampCounts.push(n);
      lampCount = lampCounts.shift();
    }
    if (!shaderQueue.length) return;
    /* compile() takes lights and fog from the scene it is given, but builds
       every mesh in it at once: hand it the scene with a shorter list. */
    var part = Object.create(scene);
    /* the time counts from the first mesh: what compile() does before it can
       take all of a slow machine's slice, and the queue would never move */
    part.traverse = function (visit) {
      var until = performance.now() + LOADING_MS;
      while (shaderQueue.length && performance.now() < until) visit(shaderQueue.pop());
    };
    RC.emergencyLighting.withCount(lampCount, function () { renderer.compile(part, cam); });
  }

  /* The first drawing, behind the loading screen. True once done. */
  function drawTown(cam) {
    var until = performance.now() + LOADING_MS, done;
    do done = drawSlice(cam);
    while (!done && performance.now() < until);
    return done;
  }

  /* During the intro: startRound has just respawned traffic and built the
     round's props, so draw what the skip frame will see that the menu could
     not, a few things each frame until all of it has been. The intro has
     hidden the world, so unhide it for the drawing (the vignette group stays
     hidden) and cull from this pose; the vignette render later in the same
     frame overwrites the buffer, so nothing shows. True once done. */
  function warmIntroSlice() {
    var renderer = RC.core && RC.core.renderer;
    var scene = RC.core && RC.core.scene;
    if (!renderer || !scene || !RC.car || !RC.car.state || !RC.car.state.pos) return true;
    if (!warmCam) warmCam = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
    var st = RC.car.state;
    var h = st.heading || 0;
    var bx = Math.sin(h), bz = Math.cos(h);   /* behind the car (cars face -Z) */
    var el = renderer.domElement;
    warmCam.aspect = (el.clientWidth || 1) / (el.clientHeight || 1);
    warmCam.position.set(st.pos.x + bx * 7, (st.pos.y || 0) + 2.6, st.pos.z + bz * 7);
    warmCam.lookAt(st.pos.x - bx * 3, (st.pos.y || 0) + 1.0, st.pos.z - bz * 3);
    warmCam.updateProjectionMatrix();
    warmCam.updateMatrixWorld(true);
    var vis = [];
    scene.children.forEach(function (c) {
      vis.push([c, c.visible]);
      c.visible = c.name !== 'intro-vignette';
    });
    var prevCam = RC.camera ? RC.camera.camera : null;
    if (RC.camera) RC.camera.camera = warmCam;   /* cullDistantProps reads this */
    if (RC.world && typeof RC.world.cullDistantProps === 'function') {
      RC.world.cullDistantProps();
    }
    var done = drawSlice(warmCam);
    if (RC.camera) RC.camera.camera = prevCam;
    vis.forEach(function (p) { p[0].visible = p[1]; });
    return done;
  }

  /* The start in parts, so the loading screen can say what it is doing. */
  var initSteps = [
    ['Starting the graphics', function () {
      save = RC.save.load();
      if (RC.core.init(document.body) === false) return false;
      RC.emergencyLighting.init(RC.core.scene);
      if (RC.dealership && typeof RC.dealership.init === 'function') RC.dealership.init();
    }],
    /* in pieces, most of the wait: a large part of this stage of the bar */
    ['Building the roads and town', function () {
      return RC.world.initWork(RC.core.scene);
    }, 12],
    ['Putting you on the road', function () {
      RC.car.init(RC.core.scene);
      if (RC.impactDebris) RC.impactDebris.init();
      var pose = RC.world.startPose();
      RC.car.reset(pose.pos, pose.heading);
      if (RC.player && typeof RC.player.init === 'function') RC.player.init();
      RC.camera.init();
    }],
    ['Adding traffic and police', function () {
      RC.traffic.init(RC.core.scene);
      RC.police.init(RC.core.scene);
      if (RC.emergency && typeof RC.emergency.init === 'function') RC.emergency.init();
      if (RC.fire && typeof RC.fire.init === 'function') RC.fire.init();
    }],
    ['Setting up missions and menus', function () {
      RC.missions.init(RC.core.scene);
      RC.armyBunker.init(RC.core.scene);
      RC.hud.init();

      RC.audio.setMuted(!!save.muted);
      RC.hud.setMuted(!!save.muted);
      RC.camera.setMode(save.cameraMode);

      buildMenu();
      buildPassed();
      bindKeys();
      RC.lanWorld.init();

      /* The muzzle flash lamp joins before the first rendered frame, so no
         runtime light-count change ever rebuilds shaders mid-session. */
      if (RC.weapons && typeof RC.weapons.preloadLamp === 'function') {
        RC.weapons.preloadLamp();
      }
      RC.core.start(update);
      setState('menu');
    }]
  ];

  function init() {
    for (var i = 0; i < initSteps.length; i++) {
      var made = initSteps[i][1]();
      if (made === false) return;
      if (made && made.next) RC.startupWork.run(made);
    }
  }

  function loaded(stage, done, total, note) {
    if (RC.loading) RC.loading.progress(stage, done, total, note);
  }

  /* what the loading screen says the work is for */
  var STREETS = 'Preparing the streets around you';

  function shaderProgress() {
    var all = shaderList.length * (RC.emergencyLighting.count + 1);
    if (shaderQueue.length || lampCounts.length) {
      loaded('shaders', lampCount * shaderList.length + shaderList.length - shaderQueue.length, all, STREETS);
    } else if (beside) {
      loaded('link', asked, RC.core.renderer.info.programs.length, STREETS);
    }
  }

  function shadersBuilt() {
    if (!shaderQueue || shaderQueue.length || lampCounts.length) return false;
    if (!beside || allBuilt) return true;
    /* each question goes to the card: none more once all are answered */
    var gl = RC.core.renderer.getContext(), programs = RC.core.renderer.info.programs;
    while (asked < programs.length &&
           gl.getProgramParameter(programs[asked].program, beside.COMPLETION_STATUS_KHR)) asked++;
    allBuilt = asked === programs.length;
    return allBuilt;
  }

  /* A round started now would build the shaders that are left in one go and
     hang the page, so the button says so and the menu goes on with them. */
  function whenBuilt(button, start) {
    if (shadersBuilt()) { start(); return; }
    if (waiting) return;
    var label = button.textContent;
    button.textContent = 'Loading\u2026';
    waiting = function () {
      button.textContent = label;
      /* a card he opened meanwhile would lie over the game */
      ['btn-controls-back', 'btn-credits-back'].forEach(function (id) {
        var back = document.getElementById(id);
        if (back && back.offsetParent) back.click();
      });
      start();
    };
  }

  function buildMenu() {
    menuEl = el('div', 'overlay menu preparing');
    menuEl.id = 'menu';
    var box = el('div', 'menu-box');
    box.appendChild(el('h1', 'title', 'Real Car'));

    var newBtn = el('button', 'big-btn', 'New game');
    newBtn.id = 'btn-new';
    newBtn.type = 'button';
    newBtn.addEventListener('click', function () {
      RC.audio.init();
      RC.audio.click();
      whenBuilt(newBtn, newGame);
    });
    function newGame() {
      if (!RC.save.load().introSeen && RC.intro && typeof RC.intro.start === 'function') {
        /* Defer past this click: intro.js binds its advance listener on
           window during start(), and this same click is still bubbling
           up, so it would advance past card 1 before the player sees
           it. audio.init() above still unlocks sound on this gesture. */
        setTimeout(function () {
          startRound();
          setState('intro');
          introActive = true;
          RC.intro.start();
        }, 0);
      } else {
        startRound();
      }
    }
    box.appendChild(newBtn);

    continueBtn = el('button', 'big-btn', 'Continue');
    continueBtn.id = 'btn-continue';
    continueBtn.type = 'button';
    continueBtn.addEventListener('click', function () {
      RC.audio.init();
      RC.audio.click();
      if (RC.intro) RC.intro.stop();     /* drops a first card made ready */
      whenBuilt(continueBtn, startRound);
    });
    box.appendChild(continueBtn);

    menuEl.appendChild(box);
    document.body.appendChild(menuEl);
  }

  function buildPassed() {
    passedEl = el('div', 'overlay passed');
    passedEl.id = 'passed';
    var box = el('div', 'menu-box');
    passedTitleEl = el('h1', 'title', 'Round complete');
    box.appendChild(passedTitleEl);
    passedSubEl = el('p', 'subtitle', '');
    box.appendChild(passedSubEl);
    var backBtn = el('button', 'big-btn', 'Back to menu');
    backBtn.id = 'btn-menu';
    backBtn.type = 'button';
    backBtn.addEventListener('click', function () {
      RC.audio.click();
      setState(passedGoesToMenu ? 'menu' : 'play');
    });
    passedBtnEl = backBtn;
    box.appendChild(backBtn);
    passedEl.appendChild(box);
    document.body.appendChild(passedEl);
  }

  function refreshContinue() {
    if (continueBtn) {
      continueBtn.style.display = RC.save.hasProgress() ? 'block' : 'none';
    }
  }

  /* Freeze the view at the point of death, even from a cockpit. */
  function die(position) {
    if (state !== 'play' && state !== 'busted') return false;
    if (RC.flight.active()) return RC.flight.destroy(RC.flight.craft);
    if (RC.cheats && RC.cheats.invincible) return false;
    var ps = RC.player.state, cam = RC.camera.camera;
    ps.pos.copy(position);
    ps.speed = 0;
    RC.player.hideBody(true);
    RC.audio.engine(0);
    setState('dead');
    RC.satnavHealth.empty();
    cam.up.set(0, 1, 0);
    var angle = ps.heading - 0.75;
    cam.position.set(position.x + 12 * Math.sin(angle), position.y + 10,
      position.z + 12 * Math.cos(angle));
    cam.lookAt(position.x, position.y + 0.6, position.z);
    return true;
  }

  function setState(s) {
    /* a round begins: what it brought is looked for at once, and Auto does
       not trade lamps or detail on the strength of the first frames */
    if (s === 'play' && (state === 'menu' || state === 'intro')) {
      lateWait = LOOK_EVERY;
      RC.graphicsQuality.hold(START_HOLD);
    }
    if (s !== 'play') RC.emergencyLighting.rest();
    if (s !== 'play' && RC.car.hideFireWarning) RC.car.hideFireWarning();
    if (introActive && s !== 'intro' && s !== 'pause' &&
        RC.intro && typeof RC.intro.stop === 'function') {
      introActive = false;
      RC.intro.stop();
    }
    var respawning = state === 'busted' || state === 'dead';
    if (respawning && s !== state && s !== 'dead') {
      RC.hud.hideBusted();
      if (state === 'dead') {
        RC.flight.recover();
        RC.player.hideBody(false);
      }
      /* police.respawn already moved the car to the nearby spawn. */
      RC.player.init();
      RC.satnavHealth.reset();
      RC.warheadImpact.respawned();
      if (s === 'play') RC.weapons.restock();
    }
    if (s === 'busted' || s === 'dead' || s === 'menu') RC.gangConflicts.reset();
    var charge = s === 'busted' && state !== 'busted' ? RC.weapons.payFine() : null;

    state = s;
    if (RC.arrest.active) {
      if (s === 'play' || s === 'pause') RC.arrest.setPaused(s === 'pause');
      else RC.arrest.clear();
    }
    /* the on-foot touch button follows the app state (it must not
       stick out behind the main menu) */
    if (RC.player && typeof RC.player.syncTouchButton === 'function') {
      RC.player.syncTouchButton();
    }
    if (RC.weapons && typeof RC.weapons.syncButton === 'function') {
      RC.weapons.syncButton();
    }
    /* closes the shop's panel for an arrest and behind the menus */
    if (RC.fenceShop && typeof RC.fenceShop.update === 'function') RC.fenceShop.update();
    if (RC.burglary) RC.burglary.update(0);
    if (RC.bankRobbery) RC.bankRobbery.update(0);
    var cam = RC.camera.camera;
    if (cam && s !== 'menu' && menuFovSaved && cam.fov !== menuFovSaved) {
      cam.fov = menuFovSaved;
      cam.updateProjectionMatrix();
    }
    if (s !== 'play' && RC.launcherGuide) RC.launcherGuide.hide();
    if (s !== 'play' && RC.warhead) RC.warhead.hide();
    if (menuEl) menuEl.style.display = s === 'menu' ? 'flex' : 'none';
    if (passedEl) passedEl.style.display = s === 'passed' ? 'flex' : 'none';
    RC.hud.show(s === 'play' || s === 'passed' || s === 'busted' || s === 'intro');
    if (s === 'busted' || s === 'dead') RC.hud.showBusted(s === 'dead');
    if (s === 'dead') RC.jobs.end('death');
    if (charge) {
      document.querySelector('#busted-screen .subtitle').textContent = 'Fine: $' + charge.fine +
        (charge.paid === charge.fine ? '' : charge.paid ? ', you had only $' + charge.paid :
          ', but you had no cash') +
        '. You respawn nearby.';
    }
    if (s === 'busted') RC.jobs.end('arrest');
    if (s === 'menu') {
      RC.jobs.end('reset');
      RC.missions.stopRound();
      RC.audio.engine(0);
      refreshContinue();
    }
  }

  function startRound() {
    if (RC.impactDebris) RC.impactDebris.clear();
    if (RC.woundPoses) RC.woundPoses.reset();
    if (RC.melee) RC.melee.reset();
    RC.satnavHealth.reset();
    if (RC.buildingDamage) RC.buildingDamage.clear();
    if (RC.gardenBoundaries) RC.gardenBoundaries.clear();
    if (RC.furnitureImpact) RC.furnitureImpact.clear();
    if (RC.blast) RC.blast.reset();
    RC.tankEntry.reset();
    RC.tankDrive.reset();
    RC.armyResponse.reset();
    RC.models.bank.reset();
    if (RC.bankRobbery) RC.bankRobbery.clear();
    RC.flight.reset();
    if (RC.roadRunoff) RC.roadRunoff.clear();
    if (RC.wetRoads) RC.wetRoads.clear();
    if (RC.snowTracks) RC.snowTracks.clear();
    if (RC.vehicleRespawn) RC.vehicleRespawn.reset();
    if (RC.npcWounds) RC.npcWounds.reset();
    if (RC.models.outerSuburb) RC.models.outerSuburb.reset();
    RC.satnavUI.close();
    holdScene = false;
    if (RC.loading) RC.loading.done();
    var pose = RC.world.startPose();
    RC.car.reset(pose.pos, pose.heading);
    if (RC.dealership && RC.dealership.clearStart) RC.dealership.clearStart();
    if (RC.player && typeof RC.player.init === 'function') RC.player.init();
    if (RC.lanWorld && RC.lanWorld.roundStarted) RC.lanWorld.roundStarted();
    /* arm the pistol each round (equip is idempotent; ammo
       persists across rounds per weapons.js) */
    if (RC.weapons && typeof RC.weapons.equip === 'function') RC.weapons.equip();
    RC.traffic.reset();
    RC.police.reset();
    if (RC.pedestrians && typeof RC.pedestrians.reset === 'function') RC.pedestrians.reset();
    RC.gangs.reset();
    RC.armyBunker.reset();
    RC.warhead.reset();
    RC.gangConflicts.reset();
    if (RC.emergency && typeof RC.emergency.reset === 'function') RC.emergency.reset();
    RC.missions.startRound();
    RC.satnav.stop();
    RC.missionGuide.reset();
    RC.jobs.end('reset');
    RC.camera.setMode(save.cameraMode);
    RC.camera.snap(RC.car.state);
    if (!arrestWarmed) {
      arrestWarmed = true;
      RC.arrest.warmUp(RC.camera.camera);
      RC.models.patientStretcher.warmUp(RC.camera.camera);
      RC.armyResponse.warmUp(RC.camera.camera);
      RC.models.interiors.warmPlayer(RC.core.renderer);
      while (RC.core.warmShadows(RC.camera.camera));
      RC.core.sharpen();
    }
    buildChaseShaders();
    RC.hud.update(RC.car.state);
    setState('play');
  }

  function onRoundComplete() {
    save.roundsCompleted += 1;
    RC.save.save();
    RC.audio.engine(0);
    RC.audio.click();
    passedTitleEl.textContent = 'Round complete';
    passedSubEl.textContent = 'Rounds completed: ' + save.roundsCompleted;
    passedGoesToMenu = true;
    passedBtnEl.textContent = 'Back to menu';
    setState('passed');
  }

  /* Mission pass overlay: renders the given mission text in place of the
     racing round language. The old racing caller above keeps working
     unchanged; missions switch to this when they pass a quest. The quest
     module saves its own completion, so nothing is saved here. The
     dismissal button reads 'Continue' and returns to free roam (play),
     not the menu. */
  function showPassed(text) {
    passedTitleEl.textContent = 'Mission passed';
    passedSubEl.textContent = text;
    passedGoesToMenu = false;
    passedBtnEl.textContent = 'Continue';
    RC.audio.engine(0);
    setState('passed');
  }

  function toggleCamera() {
    /* Walking keeps the chase view. A passenger and a tank's driver choose
       for themselves.
       Flight handles its own camera. */
    var ps = RC.player && RC.player.state;
    if (ps && ps.mode === 'passenger') {
      if (RC.lanVehicles) RC.lanVehicles.toggleView();
      return;
    }
    if (ps && ps.mode === 'tank') {
      RC.tankDrive.toggleView();
      return;
    }
    if (ps && ps.mode === 'foot') return;
    var next = RC.camera.getMode() === 'chase' ? 'cockpit' : 'chase';
    RC.camera.setMode(next);
    save.cameraMode = next;
    RC.save.save();
    if (state === 'play' || state === 'passed') RC.camera.snap(RC.car.state);
  }

  function toggleMute() {
    var m = !RC.audio.isMuted();
    RC.audio.setMuted(m);
    save.muted = m;
    RC.save.save();
    RC.hud.setMuted(m);
  }

  function bindKeys() {
    window.addEventListener('keydown', function (e) {
      if (e.repeat) return;
      if (RC.data.inputMap.keys.camera.indexOf(e.code) !== -1 && !RC.flight.active() &&
          (state === 'play' || state === 'passed')) {
        toggleCamera();
      }
      if (e.code === 'KeyM') toggleMute();
    });
  }

  function update(dt) {
    RC.lanWorld.update(dt);
    if (RC.precipitation) RC.precipitation.update(dt, state === 'play');
    if (RC.snowCover) RC.snowCover.update(dt);
    if (RC.snowTracks) RC.snowTracks.update(dt);
    if (RC.roadRunoff) RC.roadRunoff.update(dt);
    if (RC.wetRoads) RC.wetRoads.update(dt);
    if (RC.ultraReflections) RC.ultraReflections.update(dt);
    if (RC.models.exhaustVapour) RC.models.exhaustVapour.update(dt);
    if (state === 'play' && RC.models.outerSuburb) RC.models.outerSuburb.flatten(RC.car.state);
    /* in a LAN game the others play on past this one's menu, death or card */
    if (state !== 'play' && RC.lan && RC.lan.id) RC.warhead.tick(dt);
    if (state === 'play') {
      RC.flight.ambient(dt);
      if (RC.vehicleRespawn) RC.vehicleRespawn.update(dt);
      if (RC.hostSpawnVehicles) RC.hostSpawnVehicles.update(dt);
    } else {
      RC.flight.quiet();
      RC.airPursuit.quiet();
    }
    /* a jet wreck keeps settling through the death camera and after */
    if (state === 'play' || state === 'dead') {
      if (RC.jetWreck) RC.jetWreck.update(dt);
      if (RC.models && RC.models.jetWreck) RC.models.jetWreck.update(dt);
    }
    /* the weapons, which keep its line up to date, stand still then */
    if (state !== 'play' || RC.flight.active()) RC.launcherGuide.hide();
    if (state === 'play' && RC.flight.active()) {
      /* aloft: the town goes on below; walking, weapons and the police wait */
      RC.car.update(dt, { steer: 0, throttle: 0, brake: 0 });
      RC.flight.update(dt);
      if (state === 'dead') return;
      RC.warhead.update(dt);
      RC.airPursuit.update(dt);
      RC.traffic.update(dt);
      if (RC.aircraftContact) RC.aircraftContact.settle(dt);
      if (RC.vehicleCabins) RC.vehicleCabins.update();
      if (RC.impactDebris) RC.impactDebris.update(dt);
      if (RC.buildingDamage) RC.buildingDamage.update(dt);
      if (RC.furnitureImpact) RC.furnitureImpact.update(dt);
      if (RC.blast) RC.blast.update(dt);
      if (RC.vehicleRoll.update) RC.vehicleRoll.update(dt);
      if (RC.carLod && typeof RC.carLod.update === 'function') RC.carLod.update();
      if (RC.pedestrians && typeof RC.pedestrians.update === 'function') RC.pedestrians.update(dt);
      if (RC.emergency && typeof RC.emergency.update === 'function') RC.emergency.update(dt);
      if (RC.fire && typeof RC.fire.update === 'function') RC.fire.update(dt);
      RC.missionGuide.update();
      RC.satnav.update(dt);
      RC.satnavGuidance.update();
      RC.hud.update(RC.car.state);
      return;
    }
    if (state === 'play') {
      var input = RC.core.input.state();
      var pstate = RC.player && RC.player.state;
      /* On foot the module moves the character and chases the camera
         itself (player.js header); driving, the shell drives RC.car and
         the chase camera. The car still gets a zero-input update on
         foot so traffic collisions and the ground query keep resolving
         around the parked car — it just never takes the walk input. */
      /* a passenger drives nothing either, a car he is jumping from drives
         itself no more than a parked one, and a tank takes the pedals for itself */
      var onFoot = !!(pstate && pstate.mode !== 'driving');
      var poseFirst = !onFoot && !RC.vehicleEntry.active && !RC.arrest.active;
      /* dealership before the car: its display cars join the world group
         now, so car.js collects them as solid obstacles on this first
         update (the static list is built lazily, once) */
      if (RC.woundPoses) RC.woundPoses.restore();
      if (RC.dealership && typeof RC.dealership.update === 'function') RC.dealership.update(dt);
      /* The horn bypasses the neutral input above and polls raw keys.
         Release it on exit and discard presses while walking. */
      if (onFoot) {
        var bindings = RC.data.inputMap.keys;
        var horn = bindings.horn || [];
        for (var i = 0; i < horn.length; i++) RC.core.input.keys[horn[i]] = false;
      }
      RC.car.update(dt, onFoot || RC.vehicleEntry.active ? { steer: 0, throttle: 0, brake: 0 } :
        RC.player.pilot(input));
      if (state === 'dead') return;
      /* Ordinary driving poses a taken body before the camera reads it.
         Door and arrest scenes keep their own camera write last. */
      if (poseFirst && RC.player && typeof RC.player.update === 'function') RC.player.update(dt);
      if (!onFoot) RC.camera.update(dt, RC.car.state);
      RC.models.bank.update(dt);
      RC.tankDrive.update(dt);
      if (RC.melee) RC.melee.restore();
      if (RC.arrest.unpose) RC.arrest.unpose();
      if (!poseFirst && RC.player && typeof RC.player.update === 'function') RC.player.update(dt);
      RC.traffic.update(dt);
      if (RC.aircraftContact) RC.aircraftContact.settle(dt);
      if (RC.vehicleCabins) RC.vehicleCabins.update();
      if (RC.impactDebris) RC.impactDebris.update(dt);
      if (RC.buildingDamage) RC.buildingDamage.update(dt);
      if (RC.furnitureImpact) RC.furnitureImpact.update(dt);
      if (RC.blast) RC.blast.update(dt);
      RC.vehicleRoll.update(dt);
      if (RC.carLod && typeof RC.carLod.update === 'function') RC.carLod.update();
      if (RC.pedestrians && typeof RC.pedestrians.update === 'function') RC.pedestrians.update(dt);
      if (RC.emergency && typeof RC.emergency.update === 'function') RC.emergency.update(dt);
      if (RC.fire && typeof RC.fire.update === 'function') RC.fire.update(dt);
      RC.police.update(dt);
      RC.airPursuit.update(dt);
      RC.armyResponse.update(dt);
      RC.emergencyLighting.update();
      if (RC.garage && typeof RC.garage.update === 'function') RC.garage.update(dt);
      if (RC.fenceShop && typeof RC.fenceShop.update === 'function') RC.fenceShop.update();
      if (RC.burglary) RC.burglary.update(RC.arrest.active ? 0 : dt);
      if (RC.gardenBoundaries) RC.gardenBoundaries.update(dt);
      if (RC.bankRobbery) RC.bankRobbery.update(RC.arrest.active ? 0 : dt);
      /* Resolve the trigger before checking the last cuff frame. */
      RC.weapons.update(dt);
      if (RC.melee) RC.melee.update(dt);
      var walker = RC.player.state;
      RC.satnavHealth.update(dt, walker.mode === 'foot' && RC.hospital.inLobby(walker.pos));
      if (RC.player.bleed) RC.player.bleed(dt);
      RC.gangs.update(dt);
      RC.warhead.update(dt);
      RC.armyBunker.update(dt);
      if (state === 'busted') return;
      RC.arrest.update(dt);
      if (state === 'busted') return;
      RC.missions.update(dt, RC.car.state);
      RC.jobs.update(dt);
      RC.gangConflicts.update(dt);
      /* after everybody has taken their step: a lean, and the bleeding */
      RC.npcWounds.update(dt);
      RC.missionGuide.update();
      RC.satnav.update(dt);
      RC.satnavGuidance.update();
      RC.hud.update(RC.tankDrive.dials(RC.lanAircraft.dials(RC.lanVehicles.dials(RC.car.state))));
      RC.audio.engine(RC.car.state.rpm);
      if (RC.woundPoses) RC.woundPoses.apply(dt, walker.mode === 'foot' ? walker.pos : RC.car.state.pos);
      warmNewcomers();
    } else if (state === 'intro') {
      if (!playViewWarmedIntro) playViewWarmedIntro = warmIntroSlice();
      warmNewcomers();
      if (RC.intro && typeof RC.intro.update === 'function') RC.intro.update(dt);
    } else if (state === 'menu') {
      menuAngle += dt * 0.06;
      if (!shadersBuilt()) {
        buildNextShader();
        shaderProgress();
      } else if (waiting && !holdScene) {
        var start = waiting;
        waiting = null;
        start();
        return true;
      } else if (!holdScene) {
        /* the art that had to load last, then what New game shows first */
        if (warmPlayViews() && !RC.save.load().introSeen && RC.intro) RC.intro.prepare();
      }
      var cam = RC.camera.camera;
      if (cam) {
        /* Orbit the C22 junction with equal x/z radii, height 20 and
           lookY 3. The road stays central and the raised view leaves
           room for sky above the roofs. Lens stays 45 for upright
           frame-edge verticals. */
        var mid = RC.data.graph.nodes.C22;
        var cx = mid.x;
        var cz = mid.z;
        if (cam.fov !== MENU_FOV) {
          if (!menuFovSaved) menuFovSaved = cam.fov;
          cam.fov = MENU_FOV;
          cam.updateProjectionMatrix();
        }
        var lookY = 3;
        cam.position.set(
          cx + Math.cos(menuAngle + Math.PI) * 65,
          20,
          cz + Math.sin(menuAngle + Math.PI) * 65
        );
        /* Keep verticals parallel at the edges of the orbit. Shift the
           lens down to frame the same junction as the old downward tilt.
           The play FOV restore rebuilds the projection on menu exit. */
        cam.lookAt(cx, cam.position.y, cz);
        var projection = cam.projectionMatrix;
        projection.elements[9] = (lookY - cam.position.y) / 65 * projection.elements[5];
        cam.projectionMatrixInverse.copy(projection).invert();
      }
      RC.traffic.update(dt);
      if (RC.pedestrians && typeof RC.pedestrians.update === 'function') RC.pedestrians.update(dt);
      /* The first drawings of the town and of the play view send all their
         shapes and pictures to the graphics card, about a second each.
         Do them before the town shows, not while it is already turning. */
      if (holdScene && shadersBuilt()) {
        if (!carPaintDecoded()) {
          loaded('textures', 0, 1, 'Painting your car');
        } else if (!townDrawn && !(townDrawn = drawTown(cam))) {
          loaded('draw', firstDraw.drawn(), firstDraw.drawn() + firstDraw.left(), STREETS);
        } else if (!waiting && (drawSlice(cam), !warmPlayViews())) {   /* and what joins meanwhile */
          loaded('views', playParts ? 7 - playParts.length + RC.core.shadowsDone() % 1 : 0, 7, 'Preparing your view from the road');
        } else {
          if (!waiting) RC.core.renderer.render(RC.core.scene, cam);
          menuEl.classList.remove('preparing');
          holdScene = false;
          if (RC.loading) RC.loading.done();
        }
      }
      return !holdScene;       /* false: the loop draws nothing this frame */
    } else if (state === 'dead') {
      /* the town goes on without him */
      RC.traffic.update(dt);
      RC.vehicleRoll.update(dt);
      if (RC.pedestrians && typeof RC.pedestrians.update === 'function') RC.pedestrians.update(dt);
      RC.carFirefx.update(dt);
      if (RC.blast) RC.blast.update(dt);
      if (RC.impactDebris) RC.impactDebris.update(dt);
      if (RC.buildingDamage) RC.buildingDamage.update(dt);
      /* the floors a plane has just broken into */
      if (RC.hospitalFloors) RC.hospitalFloors.update(RC.core.scene, RC.player.state, dt);
      if (RC.furnitureImpact) RC.furnitureImpact.update(dt);
    } else if (state === 'passed' || state === 'busted') {
      RC.car.update(dt, { steer: 0, throttle: 0, brake: 0 });
      if (state === 'dead') return;
      RC.camera.update(dt, RC.car.state);
      RC.traffic.update(dt);
      if (RC.impactDebris) RC.impactDebris.update(dt);
      if (RC.buildingDamage) RC.buildingDamage.update(dt);
      if (RC.furnitureImpact) RC.furnitureImpact.update(dt);
      if (RC.blast) RC.blast.update(dt);
      RC.vehicleRoll.update(dt);
      if (RC.pedestrians && typeof RC.pedestrians.update === 'function') RC.pedestrians.update(dt);
      RC.hud.update(RC.car.state);
    }
  }

  var api = {
    init: init,
    die: die,
    setState: setState,
    startRound: startRound,
    whenBuilt: whenBuilt,
    onRoundComplete: onRoundComplete,
    showPassed: showPassed,
    toggleCamera: toggleCamera,
    toggleMute: toggleMute,
    warmNewcomers: warmNewcomers,
    /* what is not yet seen gets its shaders from the same frames' spare time */
    warm: function (root) { queueUnseen(root, lateQueue); },
    getState: function () {
      return state;
    }
  };

  if (RC.loading) {
    RC.loading.game(initSteps);
  } else if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return api;
})();
