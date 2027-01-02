/* Real Car — js/intro.js: the intro sequence player (cards 1-4).
 *
 * RC.intro.prepare() readies card 1 before it is asked for, a step a call
 * while the menu is up, and says true when nothing is left.
 *
 * RC.intro = { prepare(), start(), stop(), update(dt) } — exact signature the app
 * state machine hooks (app.js New-game -> start() when the
 * intro has not been seen; app update loop -> update(dt) while in the
 * intro state; stop() if the intro is aborted).
 *
 * Card flow (data in
 * RC.data.introScenes + RC.data.missions.intro.cards):
 *   card 1  yard vignette, birds + ball bounces, advance on input
 *   card 2  same yard, distant off-screen pops only, advance on input
 *   card 3  cockpit interior vignette with dadSeated in the passenger
 *           seat, advance on input
 *   card 4  handoff: HUD objective "Drive Dad to the hospital" from
 *           RC.data.missions and control passes to the player via
 *           RC.app.setState('play'); the hospital arrival trigger and
 *           card 5 belong to the missions module, not this file.
 * Cards 1-3 advance on input only (click, tap, Space, Enter);
 * durationMs is 0 on every card, so no card ever auto-advances on a
 * timer. A skip control jumps straight to the card-4 handoff.
 *
 * Rendering: cards 1-3 are ISOLATED vignettes. start() hides every
 * non-light child of the core scene (the live world, car, traffic,
 * markers) and swaps RC.camera.camera for a vignette camera built from
 * the card's data camera, so the existing core render loop draws the
 * vignette; the vignette group and its own ground plane are added to
 * the same scene, so nothing is ever coplanar with the live world.
 * stop() and the card-4 handoff restore every hidden child and the
 * original camera. The vignette camera aspect follows window resizes
 * through RC.core.onResize. On screens wider than tall the yard cards
 * (1-2) dolly the camera along the view ray toward the target so the
 * figures read larger (showCard); portrait keeps the data camera, which
 * is where the NDC framing pin is measured.
 *
 * Sky and ground: each vignette gets a gradient sky dome (canvas
 * gradient from RC.data.atmosphere sky topColor to horizonColor on the
 * inside of a large sphere, same approach as world.js buildSky) and a
 * textured ground plane large enough that the scene fog hides its edge —
 * grass for the yard cards and the cockpit card (which lays the street
 * itself on top from its road data, see buildRoad), asphalt for the
 * hospital driveway card. Props get soft blob contact shadows (dark discs
 * at ground level) since the sun shadow map does not reach the isolated
 * vignette; props too big for a disc (house, fence run) skip it.
 *
 * Characters: the yard friends (cards 1-2) and the card-3 dad are the
 * character models named in RC.data.introScenes (js/models/characters.js)
 * — the packed figures once js/assets/models.js is loaded, the primitive
 * and kid-figure fallbacks until the index.html wiring tags that script
 * (buildProp resolves the yard fallback, see packedAssetsAvailable). The
 * yard friends use characters.kid variants 0, 1, 2 as source models;
 * buildProp asks for 1.68/1.74/1.80 m in both asset wirings so they read
 * as the teen driver's peers. The rear friend and yard ball move closer
 * to keep all three at a readable size and the ball on open grass.
 *
 * Sounds (js/sounds/ambience.js, registered on RC.synth): card 1 plays
 * RC.synth.birds() plus RC.synth.bounce() on entry and a softening
 * bounce every ~2.2 s while the card shows; card 2 plays
 * RC.synth.pops() (distant, off-screen). All sound calls are guarded
 * and stay silent until the audio context is unlocked by a gesture.
 * Content rules: the crossfire stays off-screen and implied (pops +
 * text only); no shooter, weapon, wound or gore geometry is built or
 * referenced.
 *
 * Save timing: this file never calls RC.save.markIntroSeen — that
 * fires with the mission-passed save at hospital arrival (missions
 * module wiring). Skip and handoff only switch state.
 *
 * Conventions: classic script, self-registers on window.RC, THREE and
 * DOM touched only inside function bodies, file:// safe, no external
 * assets. index.html loads it and app.js drives it.
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};

  var active = false;
  var cardIndex = 0;          /* 0..2 = vignette cards 1..3 */
  var scene = null;
  var vigGroup = null;
  var vigCamera = null;
  var ready = null;           /* card 1, built ahead; { group, meshes } */
  var savedCamera = null;
  var hidden = [];            /* [{ obj, visible }] restored on cleanup */
  var cardEl = null;
  var skipEl = null;
  var birds = null;
  var bounceTimer = 0;
  var bounceEnergy = 1;
  var resizeHooked = false;
  var listeners = [];
  var clickWhilePaused = false; /* capture-phase record: click began while paused */
  var YARD_HEIGHTS = [1.68, 1.74, 1.80]; /* m, the teen driver's peers */

  function listen(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    listeners.push([target, type, fn, opts]);
  }

  function unlistenAll() {
    for (var i = 0; i < listeners.length; i++) {
      var l = listeners[i];
      l[0].removeEventListener(l[1], l[2], l[3]);
    }
    listeners = [];
  }

  /* Resolve a data textRef like 'RC.data.missions.intro.cards[0]'. */
  function resolveRef(path) {
    if (typeof path !== 'string') return null;
    var parts = path.split('.');
    var obj = root;
    for (var i = 0; i < parts.length; i++) {
      var m = parts[i].match(/^([^\[\]]+)(?:\[(\d+)\])?$/);
      if (!m) return null;
      obj = obj[m[1]];
      if (obj === undefined || obj === null) return null;
      if (m[2] !== undefined) {
        obj = obj[Number(m[2])];
        if (obj === undefined || obj === null) return null;
      }
    }
    return obj;
  }

  function cardData(i) {
    var scenes = RC.data && RC.data.introScenes;
    return scenes && scenes[i] ? scenes[i] : null;
  }

  function cardText(i) {
    var d = cardData(i);
    var ref = d && resolveRef(d.textRef);
    if (ref && typeof ref.text === 'string') return { title: ref.title || '', text: ref.text };
    var cards = RC.data && RC.data.missions && RC.data.missions.intro &&
      RC.data.missions.intro.cards;
    var c = cards && cards[i];
    return c ? { title: c.title || '', text: c.text || '' } : { title: '', text: '' };
  }

  function synthCall(name, args) {
    var s = RC.synth;
    if (s && typeof s[name] === 'function') {
      try { return s[name].apply(null, args || []); } catch (e) { return null; }
    }
    return null;
  }

  function unlockAudio() {
    if (RC.audio && typeof RC.audio.init === 'function') {
      try { RC.audio.init(); } catch (e) {}
    }
  }

  function makeEl(tag, id, css, text) {
    var e = document.createElement(tag);
    if (id) e.id = id;
    if (css) e.style.cssText = css;
    if (text) e.textContent = text;
    return e;
  }

  function disposeGroup(g) {
    if (!g) return;
    g.traverse(function (o) {
      if (o.geometry && o.geometry.dispose) o.geometry.dispose();
      if (o.material) {
        var mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(function (m) { if (m && m.dispose) m.dispose(); });
      }
    });
    if (g.parent) g.parent.remove(g);
  }

  function canvasTexture(w, h, draw) {
    if (typeof document === 'undefined') return null;
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c);
    if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  /* Gradient sky dome, same approach as world.js buildSky: a canvas
   * gradient from the atmosphere top color down to the horizon color,
   * mapped onto the inside of a large sphere. fog:false so the dome
   * keeps its gradient; the scene fog blends the ground edge into the
   * horizon band instead of a hard line. sky ({ topColor, horizonColor })
   * is optional: the daylight sky without it. */
  function buildSkyDome(cx, cy, cz, sky) {
    var atmo = RC.data && RC.data.atmosphere;
    sky = sky || (atmo && atmo.sky) || {};
    var top = sky.topColor || '#72a7d8';
    var horizon = sky.horizonColor || '#9ec4e4';
    var tex = canvasTexture(4, 256, function (g, w, h) {
      var grad = g.createLinearGradient(0, 0, 0, h);
      /* CanvasTexture flipY=true maps canvas top to sphere top pole.
       * The world.js stops (0, 0.45, 1) put the horizon color above the
       * equator, so a slightly-downward camera only ever sees flat
       * horizon color. Extend the top color past the equator (stop at
       * 0.72) so the gradient reads from the vignette camera angle
       * while keeping the same atmosphere palette. */
      grad.addColorStop(0, top);
      grad.addColorStop(0.72, horizon);
      grad.addColorStop(1, horizon);
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
    });
    var mat = new THREE.MeshBasicMaterial({
      side: THREE.BackSide, fog: false, depthWrite: false
    });
    if (tex) mat.map = tex; else mat.color = new THREE.Color(horizon);
    var dome = new THREE.Mesh(new THREE.SphereGeometry(600, 24, 16), mat);
    dome.name = 'intro-sky';
    dome.renderOrder = -1000;
    dome.frustumCulled = false;
    dome.position.set(cx, cy, cz);
    return dome;
  }

  /* Ground plane per scene. Cards 1-2 are the yard (grass); card 3 is
   * the car on 1st Ave — a grass base with the street itself laid on top
   * from the card's road data (buildRoad); card 5 the hospital driveway
   * (asphalt). The plane is large enough that the scene fog
   * (far 420) fully hides its edge, so no hard horizon line shows
   * against the sky dome. */
  function buildGround(tx, tz, cardIndex) {
    var mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    var paved = cardIndex === 4;
    var texFn = paved
      ? (RC.textures && RC.textures.asphalt)
      : (RC.textures && RC.textures.grass);
    if (typeof texFn === 'function') {
      var tex = texFn();
      tex.repeat.set(150, 150);
      mat.map = tex;
    } else {
      mat.color = new THREE.Color(paved ? 0x3a3a3e : 0x4a7c3a);
    }
    var ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), mat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(tx, 0, tz);
    ground.receiveShadow = true;
    ground.name = 'intro-ground';
    return ground;
  }

  /* The street itself, from the card's `road` data (cockpit card): the
   * car is parked on 1st Ave (centerline x = -500, class
   * "street" — 12 m wide, solid white edge lines at +/-6, dashed
   * centerline, 3 m sidewalks raised 0.15). Asphalt with the markings
   * baked into one canvas texture on one plane, plus the two sidewalk
   * strips, laid over the grass base — a bare paved
   * plane reads as an endless grey plain. polygonOffset keeps the strip
   * from z-fighting the ground at distance; the far end stays inside
   * the scene fog. */
  function buildRoad(r) {
    var group = new THREE.Group();
    group.name = 'intro-road';
    var width = r.width || 12, length = r.length || 800;
    var tex = canvasTexture(256, 64, function (g, w, h) {
      g.fillStyle = '#3a3a3e';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#d8d8d2';
      g.fillRect(1, 0, 3, h);           /* edge line, just inside -6 m */
      g.fillRect(w - 4, 0, 3, h);       /* edge line, just inside +6 m */
      g.fillRect(w / 2 - 1.5, 0, 3, h / 2); /* dashed centerline: 3 m on, 3 m off */
    });
    var mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    if (tex) {
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1, length / 6);
      mat.map = tex;
    } else {
      mat.color = new THREE.Color(0x3a3a3e);
    }
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -2;
    mat.polygonOffsetUnits = -2;
    var road = new THREE.Mesh(new THREE.PlaneGeometry(width, length), mat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(r.x, 0.012, r.z);
    road.receiveShadow = true;
    road.name = 'intro-road-surface';
    group.add(road);
    var walkMat = new THREE.MeshStandardMaterial({ color: 0x8f8f88, roughness: 1 });
    [-1, 1].forEach(function (side) {
      var walk = new THREE.Mesh(new THREE.BoxGeometry(3, 0.15, length), walkMat);
      walk.position.set(r.x + side * (width / 2 + 1.5), 0.065, r.z);
      walk.name = 'intro-sidewalk';
      group.add(walk);
    });
    return group;
  }

  /* Soft blob contact shadow under a prop. The scene sun shadow map does
   * not reach the isolated vignette (the live world is hidden), so each
   * prop gets a small dark disc at ground level to anchor it visually —
   * same trick the packed car model uses for its shadow. */
  function buildBlobShadow(x, z, radius) {
    var mat = new THREE.MeshBasicMaterial({
      color: 0x000000, transparent: true, opacity: 0.28,
      depthWrite: false, fog: true
    });
    var mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 20), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.02, z);
    mesh.renderOrder = 1;
    mesh.name = 'intro-blob-shadow';
    return mesh;
  }

  /* Whether the packed asset script (js/assets/models.js) is loaded.
   * Until the index.html wiring tags it, the character factories fall
   * back to primitive box figures; the yard cards keep their distinct
   * friend figures (nature.friend, same variant slots) rather than showing
   * three identical adult box figures. */
  function packedAssetsAvailable() {
    return !!(RC.assets && typeof RC.assets.buildModel === 'function');
  }

  function buildProp(p) {
    var name = String(p.model);
    var redirected = false;
    if (name === 'characters.pedestrian' && !packedAssetsAvailable() &&
        RC.models && RC.models.nature &&
        typeof RC.models.nature.friend === 'function') {
      name = 'nature.friend';
      redirected = true;
    }
    var parts = name.split('.');
    var coll = RC.models && RC.models[parts[0]];
    var fn = coll && coll[parts[1]];
    if (typeof fn !== 'function') return null;
    var yardVariant = name === 'characters.kid' ?
      Math.abs(Math.floor(p.variant || 0)) % YARD_HEIGHTS.length : -1;
    var obj = yardVariant >= 0 ? fn(p.variant, YARD_HEIGHTS[yardVariant]) :
      (p.variant !== undefined ? fn(p.variant) : fn());
    if (!obj) return null;
    /* p.scale sizes the prop — no intro prop carries one today. Yard
       friends instead pass an optional height to characters.kid; the
       seated dad's fit lives inside the model. multiplyScalar keeps a
       model's own scale (the LOD trees carry one). */
    if (p.scale && !redirected) obj.scale.multiplyScalar(p.scale);
    var x = p.x, z = p.z;
    /* Bring the rear friend and the ball closer so all three peers read
       at a similar size, with the ball on open grass between them. */
    if (yardVariant === 2) z = -149;
    if (name === 'nature.yardBall') { x = -471; z = -149; }
    obj.position.set(x, 0, z);
    obj.rotation.y = p.rotationY || 0;
    return obj;
  }

  /* Card 2: the friends duck, and shots light up far off behind the
     yard. Who shoots is never seen. */
  var flashes = [], flashTime = 0;
  var SHOTS = [0.1, 0.34, 0.5, 1.3, 1.52, 2.6, 2.78, 2.95];

  function takeCover(group) {
    group.children.forEach(function (o) {
      if (o.position.y !== 0 || Math.abs(o.position.x + 470) > 2.5 ||
          o.position.z < -154 || new THREE.Box3().setFromObject(o).max.y < 0.8) return;
      o.rotation.order = 'YXZ';
      o.rotation.x = -0.2;
      o.scale.y *= 0.82;
    });
    var map = canvasTexture(64, 64, function (g) {
      var glow = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      glow.addColorStop(0, 'rgba(255,255,240,1)');
      glow.addColorStop(0.25, 'rgba(255,190,70,0.95)');
      glow.addColorStop(1, 'rgba(255,110,0,0)');
      g.fillStyle = glow;
      g.fillRect(0, 0, 64, 64);
      /* the spikes of a muzzle flash, seen across a field */
      g.strokeStyle = 'rgba(255,225,140,0.95)';
      g.lineWidth = 2.5;
      for (var n = 0; n < 7; n++) {
        var a = n * 0.9 + 0.3, r = n % 2 ? 30 : 19;
        g.beginPath();
        g.moveTo(32, 32);
        g.lineTo(32 + r * Math.cos(a), 32 + r * Math.sin(a));
        g.stroke();
      }
    });
    /* an upright screen shows less to the sides: there, over the roof */
    (vigCamera.aspect < 1 ? [[-473.5, 8], [-466.8, 7]] : [[-482.5, 2.6], [-457, 2]]).forEach(function (at) {
      var flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: map, depthWrite: false }));
      flash.position.set(at[0], at[1], -167);
      flash.scale.set(3.4, 3.4, 1);
      flash.visible = false;
      group.add(flash);
      flashes.push(flash);
    });
    flashTime = 0;
  }

  /* what card i shows, not yet in any scene */
  function buildCard(i) {
    var d = cardData(i);
    var group = new THREE.Group();
    group.name = 'intro-vignette';

    /* sky dome + textured ground under the vignette (the live world is
       hidden, so these are never coplanar with it); the dome follows the
       camera so the gradient always surrounds the view */
    var t = d.camera.target;
    var cp = d.camera.pos;
    group.add(buildSkyDome(cp.x, cp.y, cp.z));
    group.add(buildGround(t.x, t.z, i));
    if (d.road) group.add(buildRoad(d.road));

    var props = (d.props || []).slice();
    /* card 3: dadSeated in the passenger seat at the cockpit origin
       (cockpit shared-origin convention); added here because the data
       file may not list him yet — skipped when already listed */
    if (i === 2 && RC.models && RC.models.characters &&
        typeof RC.models.characters.dadSeated === 'function') {
      var hasDad = props.some(function (p) {
        return String(p.model).indexOf('characters.dadSeated') === 0;
      });
      if (!hasDad) {
        props.push({ model: 'characters.dadSeated', x: -497, z: -150, rotationY: 0 });
      }
    }
    var shadows = [];
    for (var k = 0; k < props.length; k++) {
      var obj = buildProp(props[k]);
      if (!obj) continue;
      group.add(obj);
      /* blob contact shadow sized from the prop's footprint; big props
         (house, fence run) sit on the ground itself — a disc under them
         would read as a dark stain, so they skip it */
      var bb = new THREE.Box3().setFromObject(obj);
      var fsize = bb.getSize(new THREE.Vector3());
      var radius = Math.max(fsize.x, fsize.z) * 0.75;
      if (radius > 0.1 && radius < 6) {
        shadows.push({ x: obj.position.x, z: obj.position.z, r: radius });
      }
    }
    /* Props that stand inside a bigger prop's shadow (the cockpit parts
       share one origin) keep that one shadow instead of stacking discs
       into a dark stain; biggest first so the largest footprint wins. */
    shadows.sort(function (a, b) { return b.r - a.r; });
    var placed = [];
    for (var s = 0; s < shadows.length; s++) {
      var sh = shadows[s];
      var covered = placed.some(function (b) {
        var dx = sh.x - b.x, dz = sh.z - b.z;
        return dx * dx + dz * dz < b.r * b.r;
      });
      if (covered) continue;
      var blob = buildBlobShadow(sh.x, sh.z, sh.r);
      if (blob) {
        group.add(blob);
        placed.push(sh);
      }
    }
    return group;
  }

  /* The first drawing of a card builds its shaders and sends its pictures
     to the graphics card: done here one mesh a call, it costs nothing when
     New game is pressed. */
  function prepare() {
    var renderer = RC.core && RC.core.renderer, camera = RC.camera && RC.camera.camera;
    if (active || !cardData(0) || !renderer || !camera) return true;
    if (!ready) {
      ready = { group: buildCard(0), meshes: [] };
      ready.group.traverse(function (o) { if (o.material) ready.meshes.push(o); });
      return false;
    }
    var mesh = ready.meshes.pop();
    if (!mesh) return true;
    [].concat(mesh.material).forEach(function (m) { if (m.map) renderer.initTexture(m.map); });
    /* in the town's scene, for the same lights and fog, without being in it */
    var part = Object.create(RC.core.scene);
    part.traverse = function (visit) { visit(mesh); };
    renderer.compile(part, camera);
    return !ready.meshes.length;
  }

  function showCard(i) {
    var d = cardData(i);
    if (!d || !scene) return;
    disposeGroup(vigGroup);
    vigGroup = i === 0 && ready ? ready.group : buildCard(i);
    ready = null;
    flashes = [];
    if (i === 1) takeCover(vigGroup);
    scene.add(vigGroup);


    /* vignette camera from the data; the wideCamera takes over above
       aspect 1.1 — from there its inside view frames the pinned content
       (measured: dad inside at 1024x800 and 1280x720), while the data
       camera serves true portrait, where the inside view crops dad */
    var view = d.wideCamera && vigCamera.aspect > 1.1 ? d.wideCamera : d.camera;
    vigCamera.position.set(view.pos.x, view.pos.y, view.pos.z);
    vigCamera.lookAt(view.target.x, view.target.y, view.target.z);
    /* Landscape dolly, yard cards only: portrait keeps the data camera
       (the NDC pin is measured there); wider screens slide along the view
       ray toward the target so the figures read larger — they would
       otherwise be ~95 of 720 px on a computer. Moving exactly along
       the ray keeps the aim, so no second lookAt is needed. */
    if ((i === 0 || i === 1) && vigCamera.aspect > 1) {
      var f = Math.max(0.5, Math.min(1, 0.9 / vigCamera.aspect));
      vigCamera.position.set(
        d.camera.target.x + (d.camera.pos.x - d.camera.target.x) * f,
        d.camera.target.y + (d.camera.pos.y - d.camera.target.y) * f,
        d.camera.target.z + (d.camera.pos.z - d.camera.target.z) * f
      );
    }

    /* text overlay */
    var txt = cardText(i);
    cardEl.setAttribute('data-card', String(i + 1));
    cardEl.innerHTML = '';
    var title = makeEl('div', null,
      'font:bold 20px sans-serif;margin-bottom:6px', txt.title);
    var body = makeEl('div', null, 'font:15px sans-serif;line-height:1.45', txt.text);
    var hint = makeEl('div', null,
      'font:italic 12px sans-serif;opacity:0.75;margin-top:10px',
      'Click, tap, Space or Enter to continue');
    cardEl.appendChild(title);
    cardEl.appendChild(body);
    cardEl.appendChild(hint);
    cardEl.style.display = 'block';

    /* sounds */
    bounceTimer = 0;
    bounceEnergy = 1;
    if (i === 0) {
      birds = synthCall('birds');
      synthCall('bounce', [1]);
      bounceTimer = 2.2;
    } else if (i === 1) {
      synthCall('pops');
    }
  }

  /* While the pause menu is open no card input counts. The pause key
     sets the paused state before its keydown reaches these window
     handlers, so paused() blocks keys pressed behind the menu. A click
     is different: the Resume click restores the state before it
     bubbles up here, so paused() alone would let it turn a card.
     start() therefore records on every click, in the capture phase
     before any button handler runs, whether the menu was open when
     the click began (clickWhilePaused), and this handler ignores
     those clicks - Resume turns no card. */
  function paused() {
    if (!RC.app || typeof RC.app.getState !== 'function') return false;
    try { return RC.app.getState() === 'pause'; } catch (e) { return false; }
  }

  function onAdvanceInput(e) {
    if (!active) return;
    if (paused()) return;
    if (e && e.type === 'click' && clickWhilePaused) return;
    if (e && e.type === 'keydown') {
      if (e.code !== 'Space' && e.code !== 'Enter' && e.key !== ' ' && e.key !== 'Enter') return;
      if (e.preventDefault) e.preventDefault();
    }
    unlockAudio();
    advance();
  }

  function stopBirds() {
    if (birds) birds.stop();
    birds = null;
  }

  function advance() {
    if (!active) return;
    stopBirds();
    cardIndex++;
    if (cardIndex <= 2) {
      showCard(cardIndex);
    } else {
      handoff();
    }
  }

  /* Card 4: HUD objective from the mission data, control to the player. */
  function handoff() {
    var txt = cardText(3);
    cleanup();
    if (RC.hud) {
      if (typeof RC.hud.show === 'function') RC.hud.show(true);
      if (typeof RC.hud.setObjective === 'function') RC.hud.setObjective(txt.text);
    }
    if (RC.app && typeof RC.app.setState === 'function') {
      try { RC.app.setState('play'); } catch (e) {}
    }
  }

  function onSkipClick(e) {
    if (e && e.stopPropagation) e.stopPropagation();
    if (!active) return;
    if (paused()) return;
    unlockAudio();
    handoff();
  }

  function cleanup() {
    stopBirds();
    active = false;
    unlistenAll();
    if (cardEl && cardEl.parentNode) cardEl.parentNode.removeChild(cardEl);
    if (skipEl && skipEl.parentNode) skipEl.parentNode.removeChild(skipEl);
    cardEl = null;
    skipEl = null;
    disposeGroup(vigGroup);
    vigGroup = null;
    for (var i = 0; i < hidden.length; i++) {
      hidden[i].obj.visible = hidden[i].visible;
    }
    hidden = [];
    if (RC.camera && savedCamera) RC.camera.camera = savedCamera;
    savedCamera = null;
    vigCamera = null;
    scene = null;
  }

  /* Everything but the lights: shaders are built for a number of lights, so
     one hidden with the group it sits in, such as a headlight, makes the
     first frame of the drive build shadow shaders it will never use. */
  function hide(o) {
    if (o.isLight) return;
    if (o.children.some(holdsLight)) {
      o.children.forEach(hide);
      return;
    }
    hidden.push({ obj: o, visible: o.visible });
    o.visible = false;
  }

  function holdsLight(o) { return o.isLight || o.children.some(holdsLight); }

  function start() {
    if (active) return;
    if (!RC.core || !RC.core.scene || typeof THREE === 'undefined') return;
    if (typeof document === 'undefined') return;
    active = true;
    cardIndex = 0;
    clickWhilePaused = false;
    scene = RC.core.scene;

    /* app state: leave the menu so its orbit camera stops moving */
    if (RC.app && typeof RC.app.getState === 'function' &&
        typeof RC.app.setState === 'function' && RC.app.getState() === 'menu') {
      try { RC.app.setState('intro'); } catch (e) {}
    }

    /* hide the live world, car, traffic... */
    hidden = [];
    scene.children.slice().forEach(hide);

    /* vignette camera swapped into the core render loop */
    var renderer = RC.core.renderer;
    var w = renderer && renderer.domElement ? renderer.domElement.clientWidth : root.innerWidth;
    var h = renderer && renderer.domElement ? renderer.domElement.clientHeight : root.innerHeight;
    vigCamera = new THREE.PerspectiveCamera(62, (w || 1) / (h || 1), 0.1, 700);
    savedCamera = RC.camera ? RC.camera.camera : null;
    if (RC.camera) RC.camera.camera = vigCamera;
    if (!resizeHooked && RC.core && typeof RC.core.onResize === 'function') {
      resizeHooked = true;
      RC.core.onResize(function () {
        if (!vigCamera) return;
        var r = RC.core.renderer;
        var cw = r && r.domElement ? r.domElement.clientWidth : root.innerWidth;
        var ch = r && r.domElement ? r.domElement.clientHeight : root.innerHeight;
        vigCamera.aspect = (cw || 1) / (ch || 1);
        vigCamera.updateProjectionMatrix();
      });
    }

    /* DOM: card overlay + skip control */
    cardEl = makeEl('div', 'intro-card',
      'position:fixed;left:0;right:0;bottom:2%;margin:0 auto;width:fit-content;' +
      'box-sizing:border-box;max-width:calc(100% - 16px);background:rgba(10,12,16,0.72);color:#f2f2ee;' +
      'padding:14px 20px;border-radius:10px;text-align:center;z-index:40;' +
      'display:none;pointer-events:none');
    skipEl = makeEl('button', 'intro-skip',
      'position:fixed;top:14px;right:14px;z-index:60;padding:8px 14px;' +
      'font:14px sans-serif;background:rgba(10,12,16,0.72);color:#f2f2ee;' +
      'border:1px solid rgba(242,242,238,0.4);border-radius:8px;cursor:pointer',
      'Skip intro');
    skipEl.type = 'button';
    document.body.appendChild(cardEl);
    document.body.appendChild(skipEl);

    /* capture phase, before any button handler runs: record whether
       the pause menu was open when this click began - the Resume
       click restores the state before it bubbles up to onAdvanceInput */
    listen(root, 'click', function () { clickWhilePaused = paused(); }, true);
    listen(root, 'click', onAdvanceInput);
    listen(root, 'keydown', onAdvanceInput);
    listen(skipEl, 'click', onSkipClick);

    if (RC.hud && typeof RC.hud.show === 'function') RC.hud.show(false);

    showCard(0);
  }

  function stop() {
    if (ready) disposeGroup(ready.group);
    ready = null;
    if (!active && !vigGroup && !cardEl) return;
    cleanup();
  }

  function update(dt) {
    if (!active) return;
    if (flashes.length) {
      /* over again every few seconds while the card stays up */
      flashTime = (flashTime + dt) % 4;
      flashes.forEach(function (flash, side) {
        flash.visible = SHOTS.some(function (at, n) {
          return n % 2 === side && flashTime >= at && flashTime < at + 0.15;
        });
      });
    }
    /* card 1: softening ball bounces while the yard card shows */
    if (cardIndex === 0) {
      bounceTimer -= dt;
      if (bounceTimer <= 0) {
        bounceEnergy = Math.max(0.35, bounceEnergy - 0.15);
        synthCall('bounce', [bounceEnergy]);
        bounceTimer = 2.2;
      }
    }
  }

  RC.intro = {
    prepare: prepare,
    start: start,
    stop: stop,
    update: update,
    /* Exported for missions.js showCard5: the same sky dome
       and ground builders the vignettes use, so card 5 matches
       cards 1-4 instead of keeping its own flat-color copies.
       buildGround's cardIndex selects the surface: 4 = asphalt
       (hospital driveway), anything else = grass. */
    buildSkyDome: buildSkyDome,
    buildGround: buildGround
  };
})();
