/* Real Car — garage: repairs, upgrades and custom license plate text.
 *
 * RC.garage adds one service point just south of town (east of the road from
 * Central Ave, z=-22), next to the dealership lot at z=-66: the workshop of
 * js/models/town-garage.js with its yard, placed through
 * RC.data.placements. Driving a car fully into the marked open bay
 * stops it and opens the panel by itself (driveIn below); there is no key
 * or button for it. On foot, as a passenger, next to or behind the
 * building, or with just the bumper over the threshold, nothing opens, and
 * the bay re-arms only after he leaves. Esc or the panel's Close shuts it,
 * and he drives out freely.
 * Service is refused while the police want him (RC.police.state.wanted
 * above 0), the same rule the corner-shop restock uses. Only a respray
 * (js/garage-paint.js) is done for a wanted man, with his car in the bay.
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
  var SYSTEMS = ['Engine', 'Turbo', 'Chassis', 'Transmission'];
  var DECEL_CRASH = 30;      /* m/s^2 above which a slowdown is a crash */
  var DAMAGE_PER_MS = 2;     /* damage points per m/s of speed lost */
  var DAMAGE_MAX_HIT = 35;   /* cap per single crash event */
  var CRASH_WINDOW = 0.3;    /* s a crash event stays open after the last hard frame */
  var SMOKE_AT = 70;         /* hood smoke from this damage up (not from little damage) */
  var DECAL_STEPS = [10, 30, 50, 70, 90];
  var REPAIR_PER_POINT = 2;
  var REPAIR_MIN = 10;
  /* The marked open bay, relative to poi.building. models/town-garage.js
     builds its front on +z, the open bay at local x -5..-0.8 and the door
     at local z +4.75; js/data/placements.js turns the building -90 degrees,
     so the door faces west (the road) at x -4.75, the back wall stands at
     x +4.75, and the bay's width runs along z around z -2.9. */
  var BAY_RECT = { x0: -4.75, x1: 4.75, z0: -5, z1: -0.8 };
  /* its opening in the front wall and a little of the pier on either side,
     along the model's own x */
  var BAY_FRONT = { x0: -5.1, x1: -0.7 };
  var BAY_CLEAR = 2.5;       /* m outside the rect: out there the bay re-arms */
  var BAY_KMH = 30;          /* faster than this he is not parking */
  var BAY_BRAKE = 12;        /* m/s^2, gentle enough not to count as a crash */
  var BAY_ALIGN = Math.cos(Math.PI / 6);   /* within 30 degrees of its axis */
  var CAR_SIZE = { x: 1.8, z: 4.5 };       /* fallback footprint, m */
  var DRIVE_KEYS = ['accelerate', 'brake', 'steerLeft', 'steerRight', 'handbrake'];
  var PLATE_MAX = 8;
  var PLATE_DEFAULT = 'RC 01';

  var inited = false;
  var data = null;           /* RC.save.load() result */
  var g = null;              /* data.garage: { damage, engine, handling, plate } - damage is HIS OWN car's */
  var base = null;           /* tuning copy captured before any upgrade */
  var KEEP = ['Tab', 'Enter', 'NumpadEnter', 'Space'];
  var undo = null, drawnExtra = '', extraNames = '';
  var poi = null;
  var panel = null;
  var el = {};
  var toastTimer = null;
  var open = false;
  var bayArmed = false;      /* re-arms only out in the clear, after leaving */
  var bayStopping = false;   /* braking to rest in the bay */
  var bayHeld = false;       /* it opened by itself: the car waits until closed */
  var bayMesh = null;        /* the car the stop belongs to */
  var muted = {};            /* key codes held since then: dead until pressed anew */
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
    if (!d || RC.cheats && RC.cheats.protectsVehicle(d.own ? RC.car.mesh : d.mesh)) return;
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
    /* shut first, or closing later would put the damaged bonnet back */
    if (RC.workshopHood) RC.workshopHood.close();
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
    if (typeof s.paint === 'number') g.paint = s.paint;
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

  function cleanPlate(text) {
    var t = String(text || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '');
    return t.replace(/\s+/g, ' ').trim().slice(0, PLATE_MAX);
  }

  function sanitizePlate(text) {
    return cleanPlate(text) || PLATE_DEFAULT;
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

  /* ---- panel UI (class overlay so clicks count as UI) ---- */

  /* the workshop's own drawings, when the art module is loaded */
  function art(name, cls) {
    var span = document.createElement('span');
    span.className = cls || 'ws-ico';
    if (RC.workshopArt) span.innerHTML = RC.workshopArt.icon(name);
    return span;
  }

  /* the text of a button that carries an icon: never wipe the drawing */
  function setLabel(button, text) {
    var span = button.querySelector ? button.querySelector('.ws-btn-label, .ws-cat-label') : null;
    if (span) span.textContent = text;
    else button.textContent = text;
  }

  function makeButton(id, label, secondary, iconName) {
    var b = document.createElement('button');
    b.id = id;
    b.type = 'button';
    b.className = secondary ? 'ws-btn' : 'ws-btn ws-go';
    if (iconName) b.appendChild(art(iconName));
    var text = document.createElement('span');
    text.className = 'ws-btn-label';
    text.textContent = label;
    b.appendChild(text);
    return b;
  }

  function box(parent, id, className) {
    var d = document.createElement('div');
    if (id) d.id = id;
    if (className) d.className = className;
    parent.appendChild(d);
    return d;
  }

  function railButton(id, label, run, iconName) {
    var b = document.createElement('button');
    b.id = id;
    b.type = 'button';
    b.className = 'ws-cat';
    b.appendChild(art(iconName || 'gear'));
    var text = document.createElement('span');
    text.className = 'ws-cat-label';
    text.textContent = label;
    b.appendChild(text);
    b.addEventListener('click', run);
    el.rail.appendChild(b);
    return b;
  }

  /* one view for the whole visit: categories on the left, choices along the
     bottom, the comparison on the right, the car in the open middle */
  function buildPanel() {
    panel = document.createElement('div');
    panel.id = 'garage-panel';
    panel.className = 'overlay';
    panel.style.display = 'none';

    /* Enter in the plate field applies the plate, Escape closes the view;
       what is typed stays in the field. Arrow keys walk the category rail. */
    panel.addEventListener('keydown', function (e) {
      if (e.target === el.plateInput) {
        e.stopPropagation();
        if (e.code === 'Enter' || e.code === 'NumpadEnter') doPlate();
        else if (e.code === 'Escape') closePanel();
        return;
      }
      var from = e.target && e.target.closest ? e.target.closest('.ws-cat') : null;
      if (!from || !/^(ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Home|End)$/.test(e.code)) return;
      var cats = Array.prototype.slice.call(el.rail.querySelectorAll('.ws-cat')).filter(function (b) {
        return b.style.display !== 'none';
      });
      var at = cats.indexOf(from);
      if (at < 0 || !cats.length) return;
      e.preventDefault();
      e.stopPropagation();
      var step = e.code === 'ArrowUp' || e.code === 'ArrowLeft' ? -1 : 1;
      var next = e.code === 'Home' ? 0 : e.code === 'End' ? cats.length - 1 :
        (at + step + cats.length) % cats.length;
      if (cats[next] && cats[next].focus) cats[next].focus();
    });
    panel.addEventListener('click', function (e) {
      var t = e.target;
      /* a button reached with Tab keeps the focus for the next Tab */
      if (t && t.closest) t = t.closest('button');
      if (t && t.tagName === 'BUTTON' && t.blur && e.detail) t.blur();
    });

    var head = box(panel, 'workshop-head');
    var brand = box(head, 'workshop-brand', 'ws-brand');
    var mark = box(brand, null, 'ws-emblem');
    if (RC.workshopArt) mark.innerHTML = RC.workshopArt.emblem();
    var titleBox = box(brand, null, 'ws-titlebox');
    var title = box(titleBox, null, 'ws-title');
    title.textContent = 'Garage';
    el.title = title;
    el.model = box(titleBox, 'workshop-model', 'ws-model');
    var status = box(head, null, 'ws-status');
    el.rail = box(panel, 'workshop-rail');
    var tray = box(panel, 'workshop-tray');
    var pane = box(panel, 'workshop-pane');

    el.condition = box(status, 'garage-condition');
    el.wallet = box(status, 'garage-wallet');
    el.wallet.appendChild(art('wallet'));
    el.walletText = document.createElement('span');
    el.walletText.className = 'ws-btn-label';
    el.wallet.appendChild(el.walletText);
    el.compare = makeButton('workshop-compare', 'Compare', true, 'compare');
    el.compare.addEventListener('click', function () { panel.classList.toggle('ws-drawer'); });
    head.appendChild(el.compare);
    el.close = makeButton('garage-close', 'Close', true, 'close');
    el.close.addEventListener('click', closePanel);
    head.appendChild(el.close);

    railButton('workshop-service', 'Repair & plate', function () { show('service'); }, 'wrench');
    el.respray = railButton('garage-respray', 'Paint', openPaint, 'spray');
    el.systems = SYSTEMS.map(function (name) {
      return railButton('tuning-tab-' + name.toLowerCase(), name, function () { show(name); }, name.toLowerCase());
    });
    el.extra = box(el.rail, null, 'ws-extra');

    el.note = box(tray, 'workshop-note', 'ws-caption');
    el.services = box(tray, null, 'ws-services');

    el.repair = makeButton('garage-repair', 'Repair', false, 'wrench');
    el.repair.addEventListener('click', doRepair);
    el.services.appendChild(el.repair);

    el.engine = makeButton('garage-engine', 'Engine', true, 'engine');
    el.engine.addEventListener('click', function () { doUpgrade('engine'); });
    el.services.appendChild(el.engine);

    el.handling = makeButton('garage-handling', 'Handling', true, 'chassis');
    el.handling.addEventListener('click', function () { doUpgrade('handling'); });
    el.services.appendChild(el.handling);

    var plateRow = document.createElement('div');
    plateRow.className = 'ws-plate';
    plateRow.appendChild(art('plate'));
    el.plateInput = document.createElement('input');
    el.plateInput.id = 'garage-plate-input';
    el.plateInput.maxLength = PLATE_MAX;
    /* a key held from before focus would otherwise keep driving */
    el.plateInput.addEventListener('focus', function () {
      if (RC.core && RC.core.input && RC.core.input.keys) RC.core.input.keys = {};
    });
    plateRow.appendChild(el.plateInput);
    el.plateApply = makeButton('garage-plate-apply', 'Set plate', true);
    el.plateApply.addEventListener('click', doPlate);
    plateRow.appendChild(el.plateApply);
    el.services.appendChild(plateRow);

    el.actions = box(tray, null, 'ws-actions');
    el.list = box(tray, 'tuning-list');
    el.setup = box(tray, 'workshop-setup');
    el.graphs = box(pane, 'workshop-graphs');
    if (RC.workshopGraphs) RC.workshopGraphs.mount(el.graphs);
    el.live = box(pane, 'tuning-live');
    el.detail = box(pane, 'tuning-detail');
    el.extraPane = box(pane, 'workshop-compare-pane');

    if (RC.garagePaint) {
      RC.garagePaint.build(tray, el.actions,
        { makeButton: makeButton, label: setLabel, toast: toast, done: refreshPanel });
    }

    /* the illustrated service, plate and paint views (js/workshop-service.js) */
    if (RC.workshopService) {
      el.serviceCard = RC.workshopService.build({ pane: pane, plateInput: el.plateInput,
        cleanPlate: cleanPlate, wearSteps: DECAL_STEPS.length });
    }

    document.body.appendChild(panel);

    /* the toast lives outside the panel so refusals show while it is
       closed (e.g. a respray refused with the police on his tail) */
    el.toast = document.createElement('div');
    el.toast.id = 'garage-toast';
    el.toast.style.opacity = '0';
    document.body.appendChild(el.toast);
  }

  function refreshPanel() {
    if (!panel) return;
    var dmg = carDamage();
    var condition = 100 - Math.round(dmg);
    el.condition.textContent = 'Condition: ' + condition + '%';
    var cost = Math.max(REPAIR_MIN, Math.round(dmg * REPAIR_PER_POINT));
    if (dmg <= 0) {
      setLabel(el.repair, 'No damage to repair');
      el.repair.classList.add('ws-dim');
    } else {
      setLabel(el.repair, 'Repair — $' + cost);
      el.repair.classList.remove('ws-dim');
    }
    var id = RC.tuningParts.current(), car = ownCar(id);
    modelStrip(car);
    kitButton(el.engine, id, 'engine', 'Engine');
    kitButton(el.handling, id, 'handling', 'Handling');
    if (el.walletText) el.walletText.textContent = '$' + RC.save.wallet().toLocaleString('en-US');
    else el.wallet.textContent = 'Wallet: $' + RC.save.wallet();
    refreshRespray();
    if (RC.workshopService) {
      RC.workshopService.refresh({
        damage: dmg, condition: condition, cost: cost, repairable: dmg > 0,
        marks: decalCount()
      });
    }
    refreshView(id);
  }

  /* the model strip under the title: the car's thumbnail, its name and
     the gearbox it drives through */
  function modelStrip(car) {
    if (!el.model) return;
    el.model.textContent = '';
    var thumb = document.createElement('span');
    thumb.className = 'ws-thumb';
    if (RC.workshopArt) thumb.innerHTML = RC.workshopArt.carSide();
    el.model.appendChild(thumb);
    var name = document.createElement('span');
    name.className = 'ws-modelname';
    name.textContent = car ? car.name : 'No car of his here';
    el.model.appendChild(name);
    var d = drivenCar(), mesh = d ? d.mesh : null, gearbox = null;
    var fitted = car && RC.tuningParts ? RC.tuningParts.fitted(car.id).transmission : null;
    try {
      gearbox = RC.transmission && RC.transmission.of(car && car.id === 'own' ? null : mesh, fitted);
    } catch (e) { gearbox = null; }
    if (gearbox && gearbox.ratios && gearbox.ratios.length) {
      var tag = document.createElement('span');
      tag.className = 'ws-tag';
      tag.appendChild(art('transmission'));
      var text = document.createElement('span');
      text.textContent = gearbox.cvt ? 'CVT' : gearbox.ratios.length + '-speed';
      tag.appendChild(text);
      el.model.appendChild(tag);
    }
  }

  function ownCar(id) {
    return RC.tuningParts.cars().filter(function (c) { return c.id === id; })[0] || null;
  }

  function tuned(system) { return SYSTEMS.indexOf(system) >= 0; }

  function dropPreview() {
    if (undo) undo();
    undo = null;
  }

  /* a category of the left rail */
  function show(system) {
    if (system !== 'service' && wantedStars() > 0) return;
    if (tuned(system) && (!RC.tuningParts.current() || !base || !RC.tuningMenu)) {
      toast('Only your own cars can be tuned');
      return;
    }
    if (RC.garagePaint) RC.garagePaint.cancel();
    if (RC.tuningMenu) RC.tuningMenu.close();
    dropPreview();
    drawnExtra = '';
    el.setup.textContent = '';
    el.extraPane.textContent = '';
    el.list.scrollLeft = 0;
    panel.classList.remove('ws-drawer');
    RC.workshop.set({ system: system, slot: null, candidate: null, fitted: {}, proposed: {},
      settings: {} });
    if (tuned(system)) {
      var id = RC.tuningParts.current();
      RC.tuningMenu.open({
        system: system,
        car: function () {
          var car = ownCar(id), d = drivenCar();
          return { id: id, name: car.name, model: car.model,
            mesh: d && RC.tuningParts.current() === id ? d.mesh : null };
        },
        base: base,
        list: el.list, actions: el.actions, detail: el.detail, live: el.live,
        onChange: function () { applyUpgrades(); },
        condition: function () { return 100 - Math.round(carDamage()); },
        wear: function () {
          var d = drivenCar(), wheels = RC.models.wheelDamage;
          return d && wheels && wheels.effects(d.mesh) || null;
        }
      });
    }
    refreshPanel();
  }

  /* what the chosen category shows, and who is on the rail */
  function refreshView(id) {
    var session = RC.workshop, system = session.state().system;
    var wanted = wantedStars() > 0, painting = !!(RC.garagePaint && RC.garagePaint.trying());
    /* a tuning tab stands open only while there is a car of his to tune */
    if (system === 'paint' && !painting || wanted && system !== 'paint' && system !== 'service' ||
        tuned(system) && !!id !== RC.tuningMenu.isOpen) {
      show('service');
      return;
    }
    var d = drivenCar(), car = ownCar(id), mesh = d ? d.mesh : null;
    session.set({ car: car && { id: id, name: car.name, model: car.model, mesh: mesh }, mesh: mesh });
    var categories = session.categories();
    var names = categories.map(function (c) { return c.id; }).join();
    if (names !== extraNames) {
      extraNames = names;
      el.extra.textContent = '';
      categories.forEach(function (c) {
        var b = document.createElement('button');
        b.id = 'workshop-category-' + c.id;
        b.type = 'button';
        b.className = 'ws-cat';
        if (c.icon) b.innerHTML = c.icon;
        else b.appendChild(art(c.id));
        var label = document.createElement('span');
        label.className = 'ws-cat-label';
        label.textContent = c.name;
        b.appendChild(label);
        b.addEventListener('click', function () { show(c.id); });
        el.extra.appendChild(b);
      });
    }
    var extra = session.category(system);
    el.services.style.display = system === 'service' && !wanted ? '' : 'none';
    if (el.serviceCard) {
      el.serviceCard.style.display = system === 'service' && !wanted ? '' : 'none';
    }
    el.note.textContent = wanted && !painting ?
      'The police are looking for you: only a respray here.' : '';
    el.list.style.display = tuned(system) ? '' : 'none';
    el.actions.style.display = tuned(system) ? '' : 'none';
    el.graphs.style.display = el.detail.style.display = tuned(system) ? '' : 'none';
    el.live.style.display = tuned(system) ? '' : 'none';
    el.setup.style.display = el.extraPane.style.display = extra ? '' : 'none';
    var compare = tuned(system) || !!(extra && extra.pane) || (system === 'service' && !wanted);
    el.compare.style.display = compare ? '' : 'none';
    panel.classList.toggle('ws-compare', compare);
    el.extra.style.display = wanted ? 'none' : '';
    el.systems.forEach(function (b) {
      b.style.display = wanted ? 'none' : '';
      b.classList.toggle('ws-dim', !id);
    });
    el.rail.children[0].classList.toggle('ws-on', system === 'service');
    el.respray.classList.toggle('ws-on', system === 'paint');
    el.systems.forEach(function (b, i) {
      b.classList.toggle('ws-on', system === SYSTEMS[i]);
    });
    categories.forEach(function (c) {
      var b = document.getElementById('workshop-category-' + c.id);
      if (b) b.classList.toggle('ws-on', system === c.id);
    });
    if (tuned(system)) RC.tuningMenu.refresh();
    if (extra) {
      var state = session.state();
      var now = JSON.stringify([extra.id, session.version(), state.slot, state.candidate]);
      if (now !== drawnExtra) {
        drawnExtra = now;
        dropPreview();
        el.setup.textContent = '';
        el.extraPane.textContent = '';
        if (extra.setup) extra.setup(el.setup, state);
        if (extra.pane) extra.pane(el.extraPane, state);
        if (extra.preview) undo = extra.preview(state) || null;
      }
    }
  }

  /* the front of the car, from wherever the chosen category looks */
  function frame() {
    if (!RC.workshopCamera) return;
    var state = RC.workshop.state(), d = drivenCar(), extra = RC.workshop.category(state.system);
    RC.workshopCamera.update(d && d.mesh, poi.building,
      extra && extra.camera ? extra.camera(state) : engineView(state), state);
  }

  function underBonnet(state) { return state.system === 'Engine' || state.system === 'Turbo'; }

  /* the running gear and the transmission the chosen work shows on the
     car (js/models/workshop-running-gear.js, workshop-drivetrain.js);
     every frame, open or not, so leaving takes them off again */
  function gear(dt) {
    var models = RC.models;
    if (!models || !RC.workshop) return;
    var d = drivenCar(), state = RC.workshop.state();
    if (models.workshopRunningGear) {
      models.workshopRunningGear.update(dt, d && d.mesh, state);
    }
    if (models.workshopDrivetrain) {
      models.workshopDrivetrain.update(dt, d && d.mesh, state);
    }
  }

  /* the bonnet up over the engine, or on its way down */
  function bonnet(dt) {
    if (!RC.workshopHood) return;
    var state = RC.workshop.state(), d = drivenCar(), on = underBonnet(state);
    var fitted = state.proposed || {};
    RC.workshopHood.update(dt, d && d.mesh, on && !!RC.tuningParts.current(), fitted, state.slot);
  }

  /* at the selected part; with none, from over the nose down into the bay */
  function engineView(state) {
    var hood = RC.workshopHood, d = drivenCar();
    /* the exhaust is an engine part, but its tip is round the back */
    if (!hood || !d || !underBonnet(state) || state.slot === 'exhaust') return null;
    var part = hood.selection(state.slot);
    if (part) return part;
    var at = hood.anchor('engine');
    if (!at) return null;
    return { forward: 2.7, side: 0.85, up: 2.15, atWorld: at };
  }

  /* The car he is at the wheel of, own or not; a tank is no customer. */
  function atWheel() {
    var ps = RC.player && RC.player.state;
    var car = ps && ps.mode === 'driving' && ps.car;
    return car && car.mesh && car.kind !== 'tank' ? car.mesh : null;
  }

  /* the workshop as it stands in the town, once it is built */
  var shell = null;

  /* false once the bay's piers or the roof over it are down:
     struck by a car (building-parts.js) or blown down (building-damage.js) */
  function bayStands() {
    shell = shell || RC.core && RC.core.scene && RC.core.scene.getObjectByName('town-garage');
    if (!shell) return true;
    var damage = RC.buildingDamage;
    if (damage && damage.fallenAt(shell, poi.building.x, poi.building.z + (BAY_RECT.z0 + BAY_RECT.z1) / 2)) return false;
    var parts = RC.buildingParts, body = parts && parts.register(shell);
    if (!body) return true;
    /* the front of the building is its +z side, and the bay opens in it */
    var front = body.faces.filter(function (f) { return f.alongX && f.out > 0; })[0];
    var held = parts.supported(shell);
    return held.has('floor1') && front.parts.every(function (p) {
      return p.u1 < BAY_FRONT.x0 || p.u0 > BAY_FRONT.x1 || held.has(p.id);
    });
  }

  /* asked every frame of a drive, so the cheap test of where he is goes first */
  function bayFit() {
    return inMarks() && bayStands();
  }

  /* That car, all of it inside the marked bay and pointing along it
     (either way, so reversing in counts). openPanel
     guards on this with the rest check; the respray rules read inBay
     while the panel is open. */
  function inMarks() {
    var mesh = atWheel(), st = RC.car && RC.car.state;
    if (!mesh || !st || !st.pos) return false;
    if (RC.flight && RC.flight.active && RC.flight.active()) return false;
    var h = st.heading || 0, fx = -Math.sin(h), fz = -Math.cos(h);
    if (Math.abs(fx) < BAY_ALIGN) return false;         /* along the bay, not across */
    var size = mesh.userData && mesh.userData.size || CAR_SIZE;
    var hl = (size.z || CAR_SIZE.z) / 2, hw = (size.x || CAR_SIZE.x) / 2;
    var rx = -fz, rz = fx;                               /* the car's side */
    for (var a = -1; a <= 1; a += 2) {
      for (var b = -1; b <= 1; b += 2) {
        var px = st.pos.x + fx * hl * a + rx * hw * b - poi.building.x;
        var pz = st.pos.z + fz * hl * a + rz * hw * b - poi.building.z;
        if (px < BAY_RECT.x0 || px > BAY_RECT.x1 || pz < BAY_RECT.z0 || pz > BAY_RECT.z1) {
          return false;
        }
      }
    }
    return true;
  }

  /* ...and at rest, which is when the workshop opens */
  function inBay() {
    var st = RC.car && RC.car.state;
    return bayFit() && !!st && Math.abs(st.speed || 0) < 0.05;
  }

  function wantedStars() {
    return RC.police && RC.police.state ? RC.police.state.wanted : 0;
  }

  function openPaint() {
    var d = drivenCar();
    if (!inBay()) toast('Drive into the bay to respray');
    else if (!d || !RC.garagePaint || !RC.garagePaint.paintable(d.mesh)) toast('This one cannot be resprayed');
    else {
      show('service');
      RC.workshop.set({ system: 'paint' });
      RC.garagePaint.open(d.mesh);
      refreshPanel();
    }
  }

  /* a colour on trial is taken back if the car leaves the bay */
  function refreshRespray() {
    var paint = RC.garagePaint, d = drivenCar();
    if (!paint) return;
    var there = inBay();
    if (paint.trying() && (!there || !d || paint.trying() !== d.mesh)) paint.cancel();
    el.condition.hidden = wantedStars() > 0;
    var can = there && d && paint.paintable(d.mesh);
    setLabel(el.respray, !there ? 'Paint: drive into the bay' :
      can ? 'Paint - $' + paint.PRICE : 'Paint: not this vehicle');
    el.respray.classList.toggle('ws-dim', !can);
    if (paint.trying()) paint.refresh();
  }

  function kitButton(button, id, kind, name) {
    var k = id ? RC.tuningParts.kit(id, kind) : null;
    var done = !k || !k.parts.length;
    setLabel(button, !k ? name + ': not your car'
      : done ? name + ': tier ' + k.tier + ' (max)'
      : name + ' tier ' + (k.tier + 1) + (k.cost ? ' — $' + k.cost : ' — refit'));
    button.classList.toggle('ws-dim', done);
  }

  function openPanel() {
    if (!inBay()) return false;   /* only the drive-in opens it: fully in, at rest */
    open = true;
    bayArmed = false;
    letGo();
    holdStill();
    if (RC.camera && RC.camera.releaseMouse) RC.camera.releaseMouse();
    RC.workshop.set({ open: true });
    if (panel) {
      panel.style.display = 'block';
      document.body.classList.add('workshop-open');
      if (el.plateInput) el.plateInput.value = sanitizePlate(g.plate);
      show('service');
    }
    return true;
  }

  function closePanel() {
    if (bayHeld) letGo();
    bayHeld = false;
    open = false;
    if (RC.garagePaint) RC.garagePaint.cancel();
    dropPreview();
    if (RC.workshopHood) RC.workshopHood.close();
    if (panel) {
      panel.style.display = 'none';
      document.body.classList.remove('workshop-open');
    }
    if (RC.tuningMenu) RC.tuningMenu.close();
    if (RC.workshopCamera) RC.workshopCamera.release();
    if (RC.workshopLighting) RC.workshopLighting.close();
    RC.workshop.reset();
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

  /* ---- driving into the bay ---- */

  function driveCodes() {
    var map = RC.data.inputMap.keys, codes = [];
    DRIVE_KEYS.forEach(function (name) { codes = codes.concat(map[name] || []); });
    return codes;
  }

  /* whatever is held down now must be let go before it drives again */
  /* whatever is held down now must be let go before it drives again */
  function letGo() {
    driveCodes().forEach(function (code) { muted[code] = true; });
    if (RC.hud && RC.hud.clearInput) RC.hud.clearInput();
  }

  /* a cancelled stop gives the muted keys back: they were physically held
     when letGo took them, and a key let go since is off the muted list */
  function releaseControls() {
    var input = RC.core && RC.core.input;
    driveCodes().forEach(function (code) {
      if (!muted[code]) return;
      delete muted[code];
      if (input && input.keys) input.keys[code] = true;
    });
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
    var driving = !!ps && ps.mode === 'driving';
    var mesh = atWheel();
    var dx = st.pos.x - poi.building.x, dz = st.pos.z - poi.building.z;
    var inside = dx > BAY_RECT.x0 && dx < BAY_RECT.x1 && dz > BAY_RECT.z0 && dz < BAY_RECT.z1;
    /* pushed out of the bay, the driver changed or the bay came down:
       cancel the stop and give the controls back */
    if (bayStopping && (!inside || mesh !== bayMesh || !bayStands())) {
      bayStopping = false;
      bayMesh = null;
      releaseControls();
    }
    if (!driving) bayHeld = false;       /* he got out: he may walk */
    if (bayArmed && !open && !bayStopping && bayFit() &&
        Math.abs(st.speed) * 3.6 <= BAY_KMH) {
      bayStopping = true;
      bayMesh = mesh;
      letGo();
    }
    if (bayStopping || bayHeld) {
      holdStill();
      var slower = Math.max(0, Math.abs(st.speed) - BAY_BRAKE * dt);
      st.speed = st.speed < 0 ? -slower : slower;
    }
    if (bayStopping && st.speed === 0) {
      bayStopping = false;
      if (openPanel()) {
        bayHeld = true;
        bayMesh = null;
      } else {
        releaseControls();
      }
    }
    /* re-arm only out in the clear, after leaving; all the way in without
       the workshop opening (too fast, bay down) or inside on foot (mounting
       a parked car) the visit is spent */
    if (dx < BAY_RECT.x0 - BAY_CLEAR || dx > BAY_RECT.x1 + BAY_CLEAR ||
        dz < BAY_RECT.z0 - BAY_CLEAR || dz > BAY_RECT.z1 + BAY_CLEAR) {
      bayArmed = true;
    } else if (inside && !open && (!mesh || inMarks())) {
      bayArmed = false;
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
    /* ahead of core.js: the auto-repeat of a key still held from before
       the workshop must not drive */
    window.addEventListener('keydown', function (e) {
      /* it may have opened by itself: Esc shuts it */
      if (open && !e.repeat && e.target !== el.plateInput &&
          e.code === 'Escape' && (!RC.app || RC.app.getState() === 'play')) {
        closePanel();
        e.preventDefault();
        e.stopImmediatePropagation();
      } else if (open && e.target !== el.plateInput &&
          (!RC.app || RC.app.getState() === 'play')) {
        /* browsing: Tab, Enter and Space work the buttons, nothing plays */
        /* the browser's own keys (reload, zoom) stay the browser's */
        var browsers = e.ctrlKey || e.metaKey || e.altKey || /^F\d/.test(e.code);
        if (KEEP.indexOf(e.code) < 0 && !browsers) e.preventDefault();
        e.stopImmediatePropagation();
      } else if (!e.repeat) delete muted[e.code];
      else if (muted[e.code]) e.stopImmediatePropagation();
    }, true);
    /* a key let go is no longer held, so a cancelled stop need not give
       it back */
    window.addEventListener('keyup', function (e) { delete muted[e.code]; });
    RC.workshop.owner(closePanel);
    inited = true;
  }

  function update(dt) {
    if (!inited) init();
    if (!inited) return;
    var st = RC.car && RC.car.state;
    if (!st || !st.pos) return;
    applyUpgrades();
    if (RC.garagePaint) RC.garagePaint.keepOwn(RC.car.mesh);
    trackDamage(dt, st);
    driveIn(dt, st);
    watchCar();
    updateDecals();
    updateSmoke(dt, st);
    if (open && !bayStands()) {
      closePanel();
      toast('The workshop bay has collapsed');
    }
    if (open) {
      if (!RC.player || !RC.player.state || RC.player.state.mode === 'driving') holdStill();
      if (RC.workshopLighting) RC.workshopLighting.update(drivenCar());
      refreshPanel();
      bonnet(dt);
      frame();
    }
    /* after frame(): the cutaway goes by where the camera now is */
    gear(dt);
  }

  return {
    update: update,
    addDamage: addDamage,
    resetDamage: resetDamage,
    state: function () { return g; },
    damage: carDamage,
    say: toast       /* a line at the foot of its panel */
  };
})();
