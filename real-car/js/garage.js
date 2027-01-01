/* Real Car — garage: repairs, upgrades and custom license plate text.
 *
 * RC.garage adds one service point just south of town (east of the road from
 * Central Ave, z=-22), next to the dealership lot at z=-66: the workshop of
 * js/models/town-garage.js with its yard, placed through
 * RC.data.placements. The player stops inside the POI radius or in the
 * open bay (below 5 km/h, the quest-marker stop speed) and presses
 * the interact key (RC.data.inputMap.keys.interact) to open the panel, on
 * foot or driving; a persistent hint line names the key, and the HUD's one
 * phone action button shows here too (labeled Garage), driving the same
 * key - the shared hint() pattern the dealership introduced.
 * Service is refused while the police want him (RC.police.state.wanted
 * above 0), the same rule the corner-shop restock uses.
 *
 * Damage: no damage system exists elsewhere, so this module keeps one,
 * per car (an unhurt stolen car must not show his own
 * car's damage). His own car keeps the persisted garage.damage; any
 * other driven car gets a session-only entry keyed by its mesh. Crashes
 * feed it through a crash event watched in update(dt): a slowdown above
 * 30 m/s^2 that is neither a teleport (respawn) nor braking starts an
 * event, and the damage comes from the total speed lost during the
 * event, not from per-frame deceleration - so the same crash costs the
 * same at 60 fps and at 20 fps. Scratch decals appear
 * on the driven car from 10 points, hood smoke from 40 while driving;
 * a repair clears both, so the fix is visible at any damage level.
 *
 * Upgrades are parts of one car (js/tuning-parts.js); the two upgrade
 * buttons fit its kits. The driven car's parts mutate RC.data.tuning.car
 * in place (the reference car.js reads every frame) from a base copy
 * captured at init; RC.car.maxSpeed is kept in sync.
 *
 * The plate is redrawn with this module's own canvas code (same look as
 * the sedan factory's plate) and swapped onto the plate meshes of the
 * car he is driving, found via userData.licensePlate - only his own
 * car gets the custom text; stolen cars keep their factory plates.
 *
 * Typing: the game listens
 * for keys on window (core.js, player.js, app.js - all bubble phase),
 * so the panel stops only keydowns whose target is the plate field;
 * every keystroke stays in the field, space included (core.js never
 * preventDefaults it), and W/F/Esc do not drive, exit or pause while
 * typing. Keys aimed at the panel's buttons bubble on to the game,
 * and each button blurs after its click, so driving, exiting and
 * pausing work again right after a purchase and Space cannot re-click
 * a focused button. Enter in the field applies the plate, Escape
 * closes the panel. keyup still bubbles so a key held from before
 * focus still releases, and focusing the plate field clears held keys
 * once.
 *
 * Persistence: one line in js/save.js defaults (garage: null) lets
 * RC.save.load() carry the state through; this module writes
 * data.garage and calls RC.save.save(). Only his own car's damage
 * persists; other cars reset with the round like the parked cars do.
 *
 * Join requirement: app.js calls RC.garage.update(dt) once per frame in
 * the play state (one guarded line after RC.police.update(dt)). Without
 * that line the module stays inert. Files touched: index.html (script
 * tag), js/app.js (the one line), js/data/pois.js and placements.js
 * (the garage rows), js/save.js (the defaults line).
 */
window.RC = window.RC || {};
RC.garage = (function () {
  'use strict';

  var POI_ID = 'garage';
  var STOP_KMH = 5;          /* same stop speed as the quest markers */
  var DECEL_CRASH = 30;      /* m/s^2 above which a slowdown is a crash */
  var DAMAGE_PER_MS = 2;     /* damage points per m/s of speed lost */
  var DAMAGE_MAX_HIT = 35;   /* cap per single crash event */
  var CRASH_WINDOW = 0.3;    /* s a crash event stays open after the last hard frame */
  var SMOKE_AT = 70;         /* hood smoke from this damage up (not from little damage) */
  var DECAL_STEPS = [10, 30, 50, 70, 90];
  var REPAIR_PER_POINT = 2;
  var REPAIR_MIN = 10;
  /* The open bay of models/town-garage.js, which faces west: where the
     middle of a car is once all of it is inside, from poi.building */
  var BAY = { z: -2.9, half: 1.3, front: -2.5, back: 4 };
  var BAY_CLEAR = -7.3;      /* the middle this far out: its tail has left */
  var BAY_KMH = 30;          /* faster than this he is not parking */
  var BAY_BRAKE = 12;        /* m/s^2, gentle enough not to count as a crash */
  var DRIVE_KEYS = ['accelerate', 'brake', 'steerLeft', 'steerRight', 'handbrake'];
  var PLATE_MAX = 8;
  var PLATE_DEFAULT = 'RC 01';

  var inited = false;
  var data = null;           /* RC.save.load() result */
  var g = null;              /* data.garage: { damage, engine, handling, plate } - damage is HIS OWN car's */
  var base = null;           /* tuning copy captured before any upgrade */
  var poi = null;
  var panel = null;
  var el = {};
  var toastTimer = null;
  var open = false;
  var bayArmed = true;       /* the bay opens the workshop on the next drive in */
  var bayStopping = false;   /* braking to rest in the bay */
  var bayHeld = false;       /* it opened by itself: the car waits until closed */
  var muted = {};            /* key codes held since then: dead until pressed anew */
  var prevInteract = false;
  var interactPressed = false;   /* keydown edge, so a fast press is never missed */
  var prevSpeed = 0;
  var prevPos = null;
  var crash = { active: false, dv: 0, timer: 0 };
  var sessionCars = [];      /* { mesh, damage } for non-own driven cars */
  var smokeTex = null;
  var smoke = [];
  var smokeTimer = 0;
  var smokeThin = false;
  var decals = [];
  var decalParent = null;
  var plateRoots = [];
  var plateMats = [];
  var hintEl = null;         /* the persistent hint line, .shop-msg style */

  /* Local spots on the car body (front is -z), ordered so the first
   * scratches sit where the chase camera sees them: trunk, then the
   * rear quarters, then hood and front fender. */
  var DECAL_SPOTS = [
    { p: [0.0, 0.85, 2.26], r: [0, 0, 0] },
    { p: [-0.84, 0.55, 1.5], r: [0, -Math.PI / 2, 0] },
    { p: [0.84, 0.52, 1.4], r: [0, Math.PI / 2, 0] },
    { p: [0.35, 0.93, -1.6], r: [-Math.PI / 2, 0, 0] },
    { p: [-0.84, 0.52, -0.9], r: [0, -Math.PI / 2, 0] }
  ];

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function persist() {
    if (data) RC.save.save();
  }

  function toast(msg) {
    if (!el.toast) return;
    el.toast.textContent = msg;
    el.toast.style.opacity = '1';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      if (el.toast) el.toast.style.opacity = '0';
    }, 1800);
  }

  /* ---- which car is being driven, and its damage ---- */

  /* RC.player.state.car describes the driven car ({ kind, mesh }); his
     own car always stands as RC.car.mesh. On foot there is no driven
     car - the own-car fallback keeps the panel honest when he walks up
     to a parked car inside the radius. */
  function drivenCar() {
    var ps = RC.player && RC.player.state;
    if (ps && ps.mode === 'driving' && ps.car && ps.car.mesh) {
      return { own: ps.car.kind === 'own', mesh: ps.car.mesh };
    }
    if (RC.car && RC.car.mesh) return { own: true, mesh: RC.car.mesh };
    return null;
  }

  function isDriving() {
    var ps = RC.player && RC.player.state;
    return !ps || ps.mode !== 'foot';
  }

  /* Where the player actually is: the kid on foot, the driven car
     otherwise - the same read the dealership's hint and buy use, so
     the garage answers E and the HUD button in both modes. */
  function playerPos() {
    var p = RC.player && RC.player.state;
    if (p && p.mode === 'foot' && p.pos) return { pos: p.pos, onFoot: true };
    var c = RC.car && RC.car.state;
    if (c && c.pos) {
      return { pos: c.pos, onFoot: false, speed: Math.abs(c.speed || 0) };
    }
    return null;
  }

  function isPhoneLike() {
    if (typeof window === 'undefined') return false;
    if (window.innerWidth < 761) return true;
    return (navigator.maxTouchPoints || 0) > 0;
  }

  function carDamage() {
    var d = drivenCar();
    if (!d) return 0;
    if (d.own) return g.damage;
    for (var i = 0; i < sessionCars.length; i++) {
      if (sessionCars[i].mesh === d.mesh) return sessionCars[i].damage;
    }
    return 0;
  }

  function addDamage(n) {
    if (!(n > 0)) return;
    var d = drivenCar();
    if (!d) return;
    if (d.own) {
      g.damage = clamp(g.damage + n, 0, 100);
      persist();
      return;
    }
    var e = null;
    for (var i = 0; i < sessionCars.length; i++) {
      if (sessionCars[i].mesh === d.mesh) { e = sessionCars[i]; break; }
    }
    if (!e) {
      e = { mesh: d.mesh, damage: 0 };
      sessionCars.push(e);
    }
    e.damage = clamp(e.damage + n, 0, 100);
  }

  function repairCurrentCar() {
    var d = drivenCar();
    if (!d || !g) return;
    if (RC.car && RC.car.health && typeof RC.car.health.reset === 'function') {
      RC.car.health.reset(d.mesh);
    }
    if (d.own) {
      g.damage = 0;
      persist();
      return;
    }
    for (var i = 0; i < sessionCars.length; i++) {
      if (sessionCars[i].mesh === d.mesh) { sessionCars[i].damage = 0; return; }
    }
  }

  /* Respawn reset: the car respawns clean — damage zeroed and
   * the smoke and scratch visuals cleared at once, not when they would
   * naturally fade. Called from car.js reset on a busted respawn. */
  function resetDamage() {
    repairCurrentCar();
    clearSmoke();
    clearDecals();
  }

  /* ---- persistence ---- */

  function loadState() {
    data = RC.save.load();
    var s = data.garage;
    if (!s || typeof s !== 'object') {
      s = data.garage = { damage: 0, engine: 0, handling: 0, plate: '' };
    }
    g = {
      damage: clamp(Number(s.damage) || 0, 0, 100),
      /* tiers of an older save, until js/tuning-parts.js takes them over */
      engine: Number(s.engine) || 0,
      handling: Number(s.handling) || 0,
      plate: typeof s.plate === 'string' ? s.plate : ''
    };
    data.garage = g;
  }

  /* ---- upgrades ---- */

  function captureBase() {
    var t = RC.data && RC.data.tuning && RC.data.tuning.car;
    if (!t) return null;
    var knots = [];
    for (var i = 0; i < t.accelCurve.length; i++) {
      knots.push([t.accelCurve[i][0], t.accelCurve[i][1]]);
    }
    return {
      maxSpeed: t.maxSpeed,
      knots: knots,
      steerLow: t.steerLowSpeed,
      steerHigh: t.steerHighSpeed,
      brake: t.brakeDecel
    };
  }

  /* Mutates the shared tuning object in place: car.js reads
   * tuning.* every frame, so the driven car's parts drive immediately.
   * Written only when what they do changes. */
  var applied = '';
  function applyUpgrades() {
    var t = RC.data && RC.data.tuning && RC.data.tuning.car;
    if (!t || !base) return;
    var p = RC.tuningParts.performance(RC.tuningParts.current());
    /* the engine parts pull by the revs; the flat share is the fallback */
    var accel = p.accel;
    if (RC.tuningEngine) {
      RC.tuningEngine.use(p.parts);
      accel = 1;
    }
    var key = [p.speed, accel, p.steer, p.brake].join();
    if (key === applied) return;
    applied = key;
    t.maxSpeed = base.maxSpeed * p.speed;
    for (var i = 0; i < base.knots.length && i < t.accelCurve.length; i++) {
      t.accelCurve[i][1] = base.knots[i][1] * accel;
    }
    t.steerLowSpeed = base.steerLow * p.steer;
    t.steerHighSpeed = base.steerHigh * p.steer;
    t.brakeDecel = base.brake * p.brake;
    if (RC.car) RC.car.maxSpeed = t.maxSpeed;
  }

  /* ---- damage: one crash event, damage from total speed lost ---- */

  /* The impact response stops the car within one physics frame at any
     frame rate, so the speed lost in the event is frame-rate
     independent; per-frame deceleration is not (it scales with 1/dt).
     Braking never opens an event: its deceleration stays near 10 m/s^2,
     far under DECEL_CRASH, at every frame rate. */
  function trackDamage(dt, st) {
    if (!prevPos) {
      prevPos = st.pos.clone();
      prevSpeed = st.speed;
      return;
    }
    var dx = st.pos.x - prevPos.x;
    var dz = st.pos.z - prevPos.z;
    var moved = Math.sqrt(dx * dx + dz * dz);
    /* a respawn teleports the car; that is not a crash */
    var jump = moved > Math.abs(prevSpeed) * dt * 2 + 2;
    if (!jump && dt > 0) {
      var a0 = Math.abs(prevSpeed);
      var a1 = Math.abs(st.speed);
      var lost = a0 - a1;
      if (prevSpeed * st.speed < 0) lost = a0 + a1;   /* bounced back */
      var decel = lost / dt;
      if (decel > DECEL_CRASH && a0 > 2) {
        if (!crash.active) {
          crash.active = true;
          crash.dv = 0;
        }
        crash.dv += Math.max(0, lost);
        crash.timer = CRASH_WINDOW;
      } else if (crash.active) {
        crash.timer -= dt;
        if (crash.timer <= 0) applyCrash();
      }
    }
    prevSpeed = st.speed;
    prevPos.copy(st.pos);
  }

  function applyCrash() {
    crash.active = false;
    if (crash.dv > 0) {
      addDamage(Math.min(DAMAGE_MAX_HIT, crash.dv * DAMAGE_PER_MS));
    }
    crash.dv = 0;
  }

  /* ---- visible damage: scratch decals ---- */

  function decalCount() {
    var dmg = carDamage();
    var n = 0;
    for (var i = 0; i < DECAL_STEPS.length; i++) {
      if (dmg >= DECAL_STEPS[i]) n++;
    }
    return n;
  }

  function clearDecals() {
    for (var i = 0; i < decals.length; i++) {
      if (decals[i].parent) decals[i].parent.remove(decals[i]);
      decals[i].geometry.dispose();
      decals[i].material.dispose();
    }
    decals = [];
  }

  function updateDecals() {
    var want = decalCount();
    if (want === decals.length) return;
    if (want < decals.length) {
      clearDecals();
    }
    if (!decalParent) return;
    for (var i = decals.length; i < want && i < DECAL_SPOTS.length; i++) {
      var spot = DECAL_SPOTS[i];
      var m = new THREE.Mesh(
        new THREE.PlaneGeometry(0.30, 0.10),
        new THREE.MeshStandardMaterial({
          color: 0x1c1c1c, roughness: 0.9, metalness: 0.0,
          transparent: true, opacity: 0.85,
          polygonOffset: true, polygonOffsetFactor: -2
        })
      );
      m.position.set(spot.p[0], spot.p[1], spot.p[2]);
      m.rotation.set(spot.r[0], spot.r[1], spot.r[2]);
      decalParent.add(m);
      decals.push(m);
    }
  }

  /* ---- visible damage: hood smoke (only while driving) ---- */

  function initSmoke() {
    var canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    var ctx = canvas.getContext('2d');
    var grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(70,70,70,0.8)');
    grad.addColorStop(1, 'rgba(70,70,70,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    smokeTex = new THREE.CanvasTexture(canvas);
    var scene = RC.core && RC.core.scene;
    if (!scene) return;
    for (var i = 0; i < 8; i++) {
      var sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: smokeTex, transparent: true, opacity: 0,
        depthWrite: false, color: 0x3a3a3a
      }));
      sp.visible = false;
      scene.add(sp);
      smoke.push({ sprite: sp, life: 0 });
    }
    if (RC.effectsQuality) RC.effectsQuality.onChange(function (q) {
      if (q.particles) return;
      smoke.forEach(function (s) { s.sprite.visible = false; s.life = 0; });
    });
  }

  function spawnSmoke(st) {
    var fx = RC.effectsQuality;
    if (fx && (!fx.particles || fx.particles < 2 && (smokeThin = !smokeThin))) return;
    for (var i = 0; i < smoke.length; i++) {
      if (smoke[i].life > 0) continue;
      var h = st.heading || 0;
      var fx = -Math.sin(h);
      var fz = -Math.cos(h);
      var sp = smoke[i].sprite;
      sp.position.set(
        st.pos.x + fx * 1.7 + (Math.random() - 0.5) * 0.3,
        1.0,
        st.pos.z + fz * 1.7 + (Math.random() - 0.5) * 0.3
      );
      sp.scale.set(0.7, 0.7, 0.7);
      sp.material.opacity = 0.75;
      sp.visible = true;
      smoke[i].life = 1.4;
      return;
    }
  }

  function updateSmoke(dt, st) {
    if (!smoke.length) return;
    var d = drivenCar();
    var lowHealth = d && RC.car && RC.car.health &&
      typeof RC.car.health.of === 'function' && RC.car.health.of(d.mesh) < 30;
    if (isDriving() && (carDamage() >= SMOKE_AT || lowHealth)) {
      smokeTimer -= dt;
      if (smokeTimer <= 0) {
        spawnSmoke(st);
        smokeTimer = 0.10 + Math.random() * 0.08;
      }
    }
    for (var i = 0; i < smoke.length; i++) {
      var s = smoke[i];
      if (s.life <= 0) continue;
      s.life -= dt;
      var sp = s.sprite;
      if (s.life <= 0) {
        sp.visible = false;
        sp.material.opacity = 0;
        continue;
      }
      sp.position.y += dt * 1.3;
      var k = 1 - s.life / 1.4;
      var sc = 0.7 + k * 1.3;
      sp.scale.set(sc, sc, sc);
      sp.material.opacity = 0.75 * (s.life / 1.4);
    }
  }

  function clearSmoke() {
    for (var i = 0; i < smoke.length; i++) {
      smoke[i].life = 0;
      smoke[i].sprite.visible = false;
      smoke[i].sprite.material.opacity = 0;
    }
  }

  /* ---- license plate ---- */

  function sanitizePlate(text) {
    var t = String(text || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '');
    t = t.replace(/\s+/g, ' ').trim().slice(0, PLATE_MAX);
    return t || PLATE_DEFAULT;
  }

  /* Same look as the sedan factory's plate: cream fill, dark border,
   * bold centered text on a canvas texture. */
  function drawPlate(text, aspect) {
    var canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = Math.round(512 / (aspect || 4));
    var ctx = canvas.getContext('2d');
    var cw = canvas.width;
    var ch = canvas.height;
    ctx.fillStyle = '#f4f1e8';
    ctx.fillRect(0, 0, cw, ch);
    ctx.strokeStyle = '#222222';
    ctx.lineWidth = 12;
    ctx.strokeRect(6, 6, cw - 12, ch - 12);
    ctx.fillStyle = '#111111';
    /* As tall as the plate allows. A long text gets narrower letters
       first, then smaller ones. */
    var size = Math.min(ch * 0.95, cw * 0.3), room = cw - 52;
    ctx.font = 'bold ' + size + 'px sans-serif';
    size *= Math.min(1, room / ctx.measureText(text).width / 0.7);
    ctx.font = 'bold ' + size + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, cw / 2, ch / 2 + size * 0.36, room);
    var texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({
      map: texture, roughness: 0.55, metalness: 0.05
    });
  }

  function applyPlate() {
    var text = sanitizePlate(g.plate);
    for (var i = 0; i < plateMats.length; i++) {
      if (plateMats[i].map) plateMats[i].map.dispose();
      plateMats[i].dispose();
    }
    plateMats = [];
    for (var r = 0; r < plateRoots.length; r++) {
      var meshes = plateRoots[r].children;
      for (var m = 0; m < meshes.length; m++) {
        var mesh = meshes[m];
        if (!mesh.geometry || !mesh.geometry.parameters) continue;
        var p = mesh.geometry.parameters;
        var aspect = (p.width && p.height) ? p.width / p.height : 4;
        var mat = drawPlate(text, aspect);
        mesh.material = mat;
        plateMats.push(mat);
      }
    }
  }

  /* Finds the plate groups under the DRIVEN car (RC.player.state.car.mesh
     - RC.car.mesh is always his own car, so reading it would swap plates
     and decals onto the wrong car while he drives a stolen one). Only
     his own car gets the custom plate text; other cars keep their
     factory plates. Decals ride on whichever body is driven. */
  function watchCar() {
    var d = drivenCar();
    var mesh = d ? d.mesh : null;
    if (d && d.own && mesh && mesh.traverse) {
      var roots = [];
      mesh.traverse(function (o) {
        if (o.userData && o.userData.licensePlate) roots.push(o.userData.licensePlate);
      });
      var changed = roots.length !== plateRoots.length;
      if (!changed) {
        for (var i = 0; i < roots.length; i++) {
          if (roots[i] !== plateRoots[i]) { changed = true; break; }
        }
      }
      if (changed) {
        plateRoots = roots;
        applyPlate();
      }
    }
    /* decals ride on the driven car's body, whatever it is; a car
       without a plate group (vans) gets no decal anchor, as before */
    var parent = null;
    if (mesh && mesh.traverse) {
      mesh.traverse(function (o) {
        if (!parent && o.userData && o.userData.licensePlate) {
          parent = o.userData.licensePlate.parent;
        }
      });
    }
    if (parent !== decalParent) {
      clearDecals();
      decalParent = parent;
      updateDecals();
    }
  }

  /* ---- panel UI (inline styles, class overlay so clicks count as UI) ---- */

  function makeButton(id, label, secondary) {
    var b = document.createElement('button');
    b.id = id;
    b.textContent = label;
    b.style.display = 'block';
    b.style.width = '100%';
    b.style.margin = '6px 0';
    b.style.padding = '10px 8px';
    b.style.minHeight = '44px';
    b.style.fontSize = '15px';
    b.style.color = '#ffffff';
    b.style.background = secondary ? '#444a52' : '#2f6fed';
    b.style.border = 'none';
    b.style.borderRadius = '8px';
    b.style.cursor = 'pointer';
    return b;
  }

  function buildPanel() {
    panel = document.createElement('div');
    panel.id = 'garage-panel';
    panel.className = 'overlay';
    var phone = window.innerWidth < 600;
    panel.style.position = 'fixed';
    panel.style.top = phone ? '96px' : '112px';
    panel.style.bottom = 'auto';   /* the .overlay class sets inset: 0 */
    panel.style.right = phone ? 'auto' : '14px';
    panel.style.left = phone ? '50%' : 'auto';
    panel.style.transform = phone ? 'translateX(-50%)' : 'none';
    panel.style.width = phone ? 'min(92vw, 340px)' : '264px';
    panel.style.maxHeight = '76vh';
    panel.style.overflowY = 'auto';
    panel.style.background = 'rgba(20,22,26,0.94)';
    panel.style.color = '#eeeeee';
    panel.style.borderRadius = '10px';
    panel.style.padding = '14px';
    panel.style.font = '14px sans-serif';
    panel.style.zIndex = '30';
    panel.style.display = 'none';
    panel.style.boxSizing = 'border-box';

    /* Typing must not play the game, but the panel
       must not swallow the game either : core.js, player.js
       and app.js all listen for keys on window in the bubble phase, so
       only keydowns whose target is the plate field are stopped here -
       every keystroke stays in the field, space included, while keys
       aimed at the panel's buttons bubble on to the game. Each button
       blurs itself after its click (listener below), so Up/F/Esc work
       again right after a purchase and Space reaches the game instead
       of re-clicking the focused button. Enter in the field applies
       the plate, Escape closes the panel. keyup is left to bubble so
       a key held from before the panel opened still releases. */
    panel.addEventListener('keydown', function (e) {
      if (e.target !== el.plateInput) return;
      e.stopPropagation();
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        doPlate();
      } else if (e.code === 'Escape') {
        closePanel();
      }
    });
    panel.addEventListener('click', function (e) {
      var t = e.target;
      if (t && t.tagName === 'BUTTON' && t.blur) t.blur();
    });

    var title = document.createElement('div');
    title.textContent = 'Garage';
    title.style.fontSize = '18px';
    title.style.fontWeight = 'bold';
    title.style.marginBottom = '8px';
    panel.appendChild(title);
    el.title = title;

    el.condition = document.createElement('div');
    el.condition.id = 'garage-condition';
    el.condition.style.margin = '4px 0 8px';
    panel.appendChild(el.condition);

    el.services = document.createElement('div');
    panel.appendChild(el.services);

    el.repair = makeButton('garage-repair', 'Repair');
    el.repair.addEventListener('click', doRepair);
    el.services.appendChild(el.repair);

    el.engine = makeButton('garage-engine', 'Engine');
    el.engine.addEventListener('click', function () { doUpgrade('engine'); });
    el.services.appendChild(el.engine);

    el.handling = makeButton('garage-handling', 'Handling');
    el.handling.addEventListener('click', function () { doUpgrade('handling'); });
    el.services.appendChild(el.handling);

    el.parts = makeButton('garage-parts', 'Parts workshop');
    el.parts.addEventListener('click', openParts);
    el.services.appendChild(el.parts);

    var plateRow = document.createElement('div');
    plateRow.style.margin = '10px 0 4px';
    el.plateInput = document.createElement('input');
    el.plateInput.id = 'garage-plate-input';
    el.plateInput.maxLength = PLATE_MAX;
    el.plateInput.style.width = '55%';
    el.plateInput.style.padding = '8px';
    el.plateInput.style.fontSize = '16px';
    el.plateInput.style.textTransform = 'uppercase';
    el.plateInput.style.background = '#f4f1e8';
    el.plateInput.style.color = '#111111';
    el.plateInput.style.border = 'none';
    el.plateInput.style.borderRadius = '6px';
    el.plateInput.style.boxSizing = 'border-box';
    /* a key held from before focus would otherwise keep driving */
    el.plateInput.addEventListener('focus', function () {
      if (RC.core && RC.core.input && RC.core.input.keys) RC.core.input.keys = {};
    });
    plateRow.appendChild(el.plateInput);
    el.plateApply = makeButton('garage-plate-apply', 'Set plate', true);
    el.plateApply.style.display = 'inline-block';
    el.plateApply.style.width = '40%';
    el.plateApply.style.margin = '0 0 0 4%';
    el.plateApply.style.minHeight = '38px';
    el.plateApply.style.padding = '6px';
    el.plateApply.addEventListener('click', doPlate);
    plateRow.appendChild(el.plateApply);
    el.services.appendChild(plateRow);
    el.plateRow = plateRow;

    el.wallet = document.createElement('div');
    el.wallet.id = 'garage-wallet';
    el.wallet.style.margin = '8px 0';
    panel.appendChild(el.wallet);

    el.close = makeButton('garage-close', 'Close', true);
    el.close.addEventListener('click', closePanel);
    panel.appendChild(el.close);

    document.body.appendChild(panel);

    /* the toast lives outside the panel so refusals show while it is
       closed (e.g. pressing E with the police on his tail) */
    el.toast = document.createElement('div');
    el.toast.id = 'garage-toast';
    el.toast.style.position = 'fixed';
    el.toast.style.left = '50%';
    el.toast.style.bottom = '88px';
    el.toast.style.transform = 'translateX(-50%)';
    el.toast.style.background = 'rgba(20,22,26,0.94)';
    el.toast.style.color = '#ffd479';
    el.toast.style.padding = '8px 14px';
    el.toast.style.borderRadius = '8px';
    el.toast.style.font = '14px sans-serif';
    el.toast.style.zIndex = '31';
    el.toast.style.opacity = '0';
    el.toast.style.transition = 'opacity 0.4s';
    el.toast.style.pointerEvents = 'none';
    document.body.appendChild(el.toast);
  }

  function refreshPanel() {
    if (!panel) return;
    var dmg = carDamage();
    var condition = 100 - Math.round(dmg);
    el.condition.textContent = 'Condition: ' + condition + '%';
    var cost = Math.max(REPAIR_MIN, Math.round(dmg * REPAIR_PER_POINT));
    if (dmg <= 0) {
      el.repair.textContent = 'No damage to repair';
      el.repair.style.opacity = '0.55';
    } else {
      el.repair.textContent = 'Repair — $' + cost;
      el.repair.style.opacity = '1';
    }
    var id = RC.tuningParts.current();
    var car = RC.tuningParts.cars().filter(function (c) { return c.id === id; })[0];
    el.title.textContent = 'Garage' + (car ? ' - ' + car.name : '');
    kitButton(el.engine, id, 'engine', 'Engine');
    kitButton(el.handling, id, 'handling', 'Handling');
    el.parts.textContent = id ? 'Parts workshop' : 'Parts: not your car';
    el.parts.style.opacity = id ? '1' : '0.55';
    el.wallet.textContent = 'Wallet: $' + RC.save.wallet();
    if (RC.tuningMenu) RC.tuningMenu.refresh();
  }

  /* the full catalogue (js/tuning-menu.js) stands in for the short panel */
  function openParts() {
    var id = RC.tuningParts.current();
    if (!id || !base || !RC.tuningMenu) {
      toast('Only your own cars can be tuned');
      return;
    }
    panel.style.display = 'none';
    RC.tuningMenu.open({
      car: function () {
        var car = RC.tuningParts.cars().filter(function (c) { return c.id === id; })[0];
        var d = drivenCar();
        return { id: id, name: car.name, model: car.model,
          mesh: d && RC.tuningParts.current() === id ? d.mesh : null };
      },
      base: base,
      repair: function () {
        var dmg = carDamage();
        return { idle: dmg <= 0,
          text: 'Repair — $' + Math.max(REPAIR_MIN, Math.round(dmg * REPAIR_PER_POINT)) };
      },
      onRepair: doRepair,
      onChange: function () { applyUpgrades(); },
      onBack: function () {
        panel.style.display = 'block';
        layoutPanel();
        refreshPanel();
      },
      onClose: closePanel
    });
  }

  function kitButton(button, id, kind, name) {
    var k = id ? RC.tuningParts.kit(id, kind) : null;
    var done = !k || !k.parts.length;
    button.textContent = !k ? name + ': not your car'
      : done ? name + ': tier ' + k.tier + ' (max)'
      : name + ' tier ' + (k.tier + 1) + (k.cost ? ' — $' + k.cost : ' — refit');
    button.style.opacity = done ? '0.55' : '1';
  }

  /* A short touch screen (a phone held sideways): the panel stands left of
     the right-hand buttons, ends above the brake, shows the services in two
     columns and the wallet first. Elsewhere it keeps the tall column. */
  function layoutPanel() {
    var phone = isPhoneLike();
    var compact = phone && window.innerHeight < 560;
    var column = document.getElementById('btn-pause');
    var right = column && column.getClientRects().length ?
      column.getBoundingClientRect().left - 8 : window.innerWidth - 8;
    var brake = document.getElementById('btn-brake');
    var floor = brake && brake.getClientRects().length ?
      brake.getBoundingClientRect().top - 8 : window.innerHeight - 8;
    var width = Math.min(380, right - 8);
    var narrow = window.innerWidth < 600;
    panel.style.top = compact ? '8px' : narrow ? '96px' : '112px';
    panel.style.left = compact ? (right - width) + 'px' : narrow ? '50%' : 'auto';
    panel.style.right = compact || narrow ? 'auto' : '14px';
    panel.style.transform = narrow && !compact ? 'translateX(-50%)' : 'none';
    panel.style.width = compact ? width + 'px' : narrow ? 'min(92vw, 340px)' : '264px';
    panel.style.maxHeight = compact ? (floor - 8) + 'px' : '76vh';
    panel.style.padding = compact ? '8px 10px' : '14px';
    el.services.style.display = compact ? 'grid' : 'block';
    el.services.style.gridTemplateColumns = '1fr 1fr';
    el.services.style.columnGap = '8px';
    el.services.style.alignItems = 'center';
    el.plateRow.style.margin = compact ? '6px 0' : '10px 0 4px';
    el.title.style.marginBottom = compact ? '0' : '8px';
    el.condition.style.margin = compact ? '0' : '4px 0 8px';
    el.wallet.style.margin = compact ? '2px 0' : '8px 0';
    el.wallet.style.fontWeight = compact ? 'bold' : 'normal';
    el.plateApply.style.whiteSpace = 'nowrap';
    el.plateApply.style.padding = compact ? '6px 0' : '6px';
    panel.insertBefore(el.wallet, compact ? el.condition : el.close);
  }

  function openPanel() {
    open = true;
    bayArmed = false;
    if (panel) {
      panel.style.display = 'block';
      layoutPanel();
      panel.scrollTop = 0;
    }
    if (el.plateInput) el.plateInput.value = sanitizePlate(g.plate);
    refreshPanel();
  }

  function closePanel() {
    if (bayHeld) letGo();
    bayHeld = false;
    open = false;
    if (panel) panel.style.display = 'none';
    if (RC.tuningMenu) RC.tuningMenu.close();
  }

  /* ---- actions ---- */

  function doRepair() {
    var dmg = carDamage();
    if (dmg <= 0) {
      toast('No damage to repair');
      return;
    }
    var cost = Math.max(REPAIR_MIN, Math.round(dmg * REPAIR_PER_POINT));
    if (!RC.save.spendWallet(cost)) {
      toast('Need $' + cost);
      return;
    }
    repairCurrentCar();
    clearDecals();
    clearSmoke();
    toast('Repaired');
    refreshPanel();
  }

  function doUpgrade(kind) {
    var id = RC.tuningParts.current();
    var r = id ? RC.tuningParts.fitKit(id, kind) : null;
    if (!r || !r.ok) {
      toast(r ? r.reason : 'Only your own cars can be tuned');
      return;
    }
    applyUpgrades();
    toast((kind === 'engine' ? 'Engine tier ' : 'Handling tier ') + r.tier);
    refreshPanel();
  }

  function doPlate() {
    g.plate = sanitizePlate(el.plateInput.value);
    persist();
    applyPlate();
    el.plateInput.value = g.plate;
    toast('Plate updated');
    refreshPanel();
  }

  /* ---- POI trigger ---- */

  function interactCode() {
    var keys = RC.data && RC.data.inputMap && RC.data.inputMap.keys;
    return (keys && keys.interact && keys.interact[0]) || 'KeyE';
  }

  /* The service point, or anywhere in the workshop behind it. */
  function atGarage(pos) {
    var dx = poi.x - pos.x, dz = poi.z - pos.z, r = poi.radius || 10;
    if (dx * dx + dz * dz <= r * r) return true;
    var b = poi.building;
    return Math.abs(pos.x - b.x) <= 5 && Math.abs(pos.z - b.z) <= 10;
  }

  /* Public hint for the HUD's phone button and the hint line, the same
     shape the dealership exposes: null when the garage is not in reach
     or the panel is already open, else the name and why opening would
     fail right now (reason null = can open). The HUD reads this to
     show, label and dim its one action button; the button drives the
     same interact key this trigger reads. */
  function hint() {
    if (!inited || !poi || open) return null;
    var pp = playerPos();
    if (!pp) return null;
    if (!atGarage(pp.pos)) return null;
    var reason = null;
    var wanted = RC.police && RC.police.state ? RC.police.state.wanted : 0;
    if (wanted > 0) reason = 'lose the police first';
    else if (!pp.onFoot && pp.speed * 3.6 >= STOP_KMH) reason = 'stop the car to open';
    return { name: 'Garage', price: 0, reason: reason, phone: isPhoneLike() };
  }

  function hintText(h) {
    if (h.reason) return h.name + ' - ' + h.reason;
    return h.name + ' - ' + (h.phone ? 'tap Garage' : 'press E to open');
  }

  function ensureHintEl() {
    if (typeof document === 'undefined' || !document.body) return;
    if (hintEl && hintEl.parentNode) return;
    hintEl = document.createElement('div');
    hintEl.className = 'shop-msg';   /* existing HUD style, no css edit */
    document.body.appendChild(hintEl);
  }

  /* the hint line, re-rendered every frame like the dealership's */
  function renderHint() {
    var h = hint();
    var show = h ? hintText(h) : null;
    if (show === null) {
      if (hintEl) hintEl.style.display = 'none';
    } else {
      ensureHintEl();
      if (hintEl) {
        if (hintEl.textContent !== show) hintEl.textContent = show;
        hintEl.style.display = '';
      }
    }
  }

  function trigger() {
    if (!poi) return;
    var pp = playerPos();
    if (!pp) return;
    var inside = atGarage(pp.pos);
    var kmh = pp.onFoot ? 0 : pp.speed * 3.6;
    var input = RC.core && RC.core.input;
    var down = !!(input && input.keys && input.keys[interactCode()]);
    var edge = interactPressed || (down && !prevInteract);
    interactPressed = false;
    prevInteract = down;
    if (edge && inside && kmh < STOP_KMH && !open) {
      var wanted = RC.police && RC.police.state ? RC.police.state.wanted : 0;
      if (wanted > 0) {
        toast('Lose the police first');
      } else {
        openPanel();
      }
    }
    if (open && (!inside || kmh > 15)) closePanel();
  }

  /* ---- driving into the bay ---- */

  function driveCodes() {
    var map = RC.data.inputMap.keys, codes = [];
    DRIVE_KEYS.forEach(function (name) { codes = codes.concat(map[name] || []); });
    return codes;
  }

  /* whatever is held down now must be let go before it drives again */
  function letGo() {
    driveCodes().forEach(function (code) { muted[code] = true; });
    if (RC.hud && RC.hud.clearInput) RC.hud.clearInput();
  }

  function holdStill() {
    var input = RC.core && RC.core.input;
    if (!input) return;
    driveCodes().forEach(function (code) { if (input.keys) input.keys[code] = false; });
    var touch = input.touch;
    if (touch) touch.left = touch.right = touch.gas = touch.brake = false;
  }

  function driveIn(dt, st) {
    var ps = RC.player && RC.player.state;
    var dx = st.pos.x - poi.building.x, dz = st.pos.z - poi.building.z - BAY.z;
    if (dx < BAY_CLEAR || dx > BAY.back + 3 || Math.abs(dz) > BAY.half + 1.2) bayArmed = true;
    var driving = !ps || ps.mode === 'driving';
    var wanted = RC.police && RC.police.state ? RC.police.state.wanted : 0;
    var inside = dx >= BAY.front && dx <= BAY.back && Math.abs(dz) <= BAY.half;
    if (!driving) bayHeld = false;       /* he got out: he may walk */
    if (!driving || wanted > 0) bayStopping = false;
    else if (bayArmed && !open && inside && Math.abs(st.speed) * 3.6 <= BAY_KMH && !bayStopping) {
      bayStopping = true;
      letGo();
    }
    if (bayStopping || bayHeld) {
      holdStill();
      var slower = Math.max(0, Math.abs(st.speed) - BAY_BRAKE * dt);
      st.speed = st.speed < 0 ? -slower : slower;
    }
    if (bayStopping && st.speed === 0) {
      bayStopping = false;
      openPanel();
      bayHeld = true;
    }
  }

  /* ---- init and per-frame update ---- */

  function init() {
    if (!RC.save || typeof RC.save.load !== 'function') return;
    if (!RC.data || !RC.data.pois || !RC.data.pois[POI_ID]) return;
    poi = RC.data.pois[POI_ID];
    loadState();
    base = captureBase();
    applyUpgrades();
    buildPanel();
    initSmoke();
    /* event-based edge on top of the per-frame key map: a quick tap
       between two frames (low fps) still opens the panel */
    window.addEventListener('resize', function () {
      if (panel && panel.style.display !== 'none') layoutPanel();
    });
    window.addEventListener('keydown', function (e) {
      if (e.repeat) return;
      if (e.code === interactCode()) interactPressed = true;
    });
    /* ahead of core.js: the auto-repeat of a key still held from before
       the workshop must not drive */
    window.addEventListener('keydown', function (e) {
      /* it may have opened by itself: Esc and the garage key shut it */
      if (open && !e.repeat && e.target !== el.plateInput &&
          (e.code === 'Escape' || e.code === interactCode()) &&
          (!RC.app || RC.app.getState() === 'play')) {
        closePanel();
        e.preventDefault();
        e.stopImmediatePropagation();
      } else if (!e.repeat) delete muted[e.code];
      else if (muted[e.code]) e.stopImmediatePropagation();
    }, true);
    inited = true;
  }

  function update(dt) {
    if (!inited) init();
    if (!inited) return;
    var st = RC.car && RC.car.state;
    if (!st || !st.pos) return;
    applyUpgrades();
    trackDamage(dt, st);
    driveIn(dt, st);
    watchCar();
    updateDecals();
    updateSmoke(dt, st);
    trigger();
    renderHint();
    if (open) refreshPanel();
  }

  return {
    update: update,
    addDamage: addDamage,
    resetDamage: resetDamage,
    state: function () { return g; },
    damage: carDamage,
    hint: hint
  };
})();
