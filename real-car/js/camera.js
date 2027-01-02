/* Real Car — camera: smooth chase camera with drag look-around that
 * recenters, and a cockpit view inside the car interior. Numbers from
 * RC.data.tuning.camera (js/data/tuning.js); defaults below mirror it.
 *
 * Interface: RC.camera = { init(), update(dt, carState),
 * snap(carState), setMode(mode), getMode(), camera } plus look() for
 * diagnostics, and toggleDistance(), zoom(by), distance() for the chosen
 * chase distance. mode is 'chase' or 'cockpit'; app.js switches with the
 * camera key and the HUD camera button and calls snap() after switching.
 * core.js renders the scene through RC.camera.camera.
 *
 * Chase distance: V picks the near or the far end (js/car-orbit.js ends,
 * scaled to the car's size), the mouse wheel and a touch pinch move
 * anywhere between, and the choice is kept in the save (cameraDistance)
 * across trips and reloads. The distance glides to a new value instead of
 * cutting. A wall or a tunnel still pulls the camera in and lets it back
 * out, without ever overwriting the chosen distance. Wheel and pinch are
 * ignored over the UI, in the cockpit, on foot, in flight, while aiming
 * and while the weapon wheel (Q) is open. Z still switches cockpit and
 * chase.
 *
 * Chase: the camera sits chaseDistance behind and chaseHeight above the
 * car (car-local +Z is behind, the models face -Z). That distance is the
 * tuning default until he chooses one with V, the wheel or a pinch (see
 * above); it is never eased by turning, so it cannot pump, and only a
 * real obstacle or his own input moves it. A ray from the car toward the
 * camera pulls the distance in only when a real obstacle blocks the view,
 * and eases back out when the way is clear.
 * The camera looks at the car with a small forward lead. The lead follows
 * the orbit angle (not the car heading), so dragging orbits the view
 * around the vehicle's middle and the car stays centred. The look point
 * is eased as an offset from the car rather than in world space, so the
 * aim cannot trail behind at speed — the pitch holds at any speed.
 * On foot the orbit is free: dragging turns it all the way round, it stays
 * where it is left, and it only trails a little when he walks to a side.
 *
 * Look-around: dragging on the canvas (mouse or touch), or the captured
 * mouse alone, orbits the camera around the car — right looks right —
 * +/-0.55 rad pitch. Behind a driven or ridden car it goes all the way
 * round, stays while he looks and eases back after a pause
 * (js/car-orbit.js). In the cockpit, tank and aircraft it reaches
 * lookAroundLimit radians per side and returns at recenterSpeed rad/s.
 * In a tank the view goes all the way round like the car orbit and stays
 * where it is left (no idle return), keeping its world direction while the
 * hull pivots under it, so the mouse alone lays the gun. A held right
 * button brings a closer sight that turns finer and keeps the direction.
 * Cockpit: the eye sits at tuning camera.cockpitEye in car-local space
 * (currently (-0.28, 1.2, 0): the driver sits left of the interior
 * origin, which is the floor pan at y = 0), rigid to the car; dragging
 * turns the head (yaw + pitch) with the same recenter.
 * setMode also swaps the car's exterior/interior visibility via
 * RC.car.setCockpitView when present.
 * Aim (on foot with the pistol aimed — weapons.js state.aiming reaches
 * update as carState.aim): a view from behind the rear sight
 * looking along the slide, so the screen center (the
 * reticle) is exactly the line fire() shoots down. Dragging turns the
 * aim itself and it holds (no recenter while aiming); the pose glides
 * in and out against the chase pose (aimBlend). The driving modes and
 * the camera switch are untouched.
 *
 * Heading convention matches RC.car: forward = (-sin h, -cos h).
 *
 * Classic script, self-registers on window.RC, touches THREE only
 * inside function bodies.
 */
window.RC = window.RC || {};
RC.camera = (function () {
  'use strict';

  var DEFAULTS = {
    chaseDistance: 8,
    chaseHeight: 3.2,
    lookAroundLimit: 2.6,
    recenterSpeed: 4,
    cockpitEye: { x: 0, y: 1.2, z: 0 }
  };
  var PITCH_LIMIT = 0.55;
  var YAW_SENS = 0.006;     /* rad per pixel dragged */
  var PITCH_SENS = 0.004;
  var LOCK_JUMP = 500;      /* px in one event of a captured mouse: not a hand */
  var LEAD = 2.5;           /* m forward lead of the chase look target */
  var SIGHT_DROP = 0.14;    /* m down per m ahead: the sightline behind a car */
  var POS_EASE = 4.5;       /* chase orbit-angle easing rate (was position) */
  var TRAIL_WAIT = 600;     /* ms the view rests before it trails again */
  var FOOT_EASE = 14;       /* the same behind a walking player */
  var FOOT_MIN_DIST = 0.8;  /* m, how close a wall may push it to him */
  var LOOK_EASE = 6;        /* chase look-offset easing rate (car-relative) */
  var MIN_DIST = 2.6;       /* m, never pull the camera inside the car body */
  var CLOSE_DIST = 0.3;     /* m, backed against a wall: up over the car instead */
  var NEAR_END = 1.8;       /* m from the middle of the car to its end below the camera */
  var SIDE_ROOM = 0.35;     /* m kept free beside and above the camera at a house */
  var PULL_MARGIN = 0.35;   /* m kept in front of a hit obstacle */
  var PULL_IN_EASE = 14;    /* pull in quickly on a real obstacle hit */
  var PULL_IN_SPEED = 25;   /* m/s at most, so that it glides in and does not jump */
  var PULL_OUT_EASE = 2.5;  /* ease back out slowly when the way is clear */
  var FOOT_DIST = 2.6;      /* m behind a walking player: a person is smaller */
  var FOOT_HEIGHT = 2.15;   /* m, than a car; high enough to clear a car roof */
  var CANDIDATE_RADIUS = 20;   /* m, obstacle-ray pre-filter around the car */
  var CANDIDATE_INTERVAL = 0.5; /* s between candidate-list rebuilds */
  var AIM_BLEND_RATE = 3;     /* 1/s, glide between chase and aim pose */
  var ZOOM_EASE = 3;          /* 1/s, the chosen distance glides to a new value */
  var WHEEL_M = 0.01;         /* m per pixel of wheel delta (a notch ~ 1 m) */
  var PINCH_M = 0.02;         /* m per pixel the fingers' span changes */
  var PERSIST_MS = 250;       /* ms between writes of a wheeled-in distance */

  var COCKPIT_WIDTH = 0.8;    /* rad across at least, in the driver's view */
  var COCKPIT_RIGHT = 0.62;   /* rad right of centre the cluster reaches:
                                 the turbo pod's bezel, with a small margin */

  var VIEW_FOV = 62;          /* degrees up and down */
  var tuning = DEFAULTS;
  var camera = null;
  var mode = 'chase';
  var lookYaw = 0;
  var lookPitch = 0;
  var tankHeading = null;   /* the hull's last heading: the view stays world-fixed */
  var steady = false;       /* right button held in a tank: a closer, finer sight */
  var dragPointer = null;
  function cancelDrag(e) {
    if (dragPointer === null || e && e.pointerId !== dragPointer) return;
    dragPointer = null;
    lookedAt = performance.now();      /* the pause counts from letting go */
  }

  /* px between the two fingers on the canvas, 0 when there are not two */
  function spanOf() {
    var ids = Object.keys(touches);
    if (ids.length < 2) return 0;
    var a = touches[ids[0]], b = touches[ids[1]];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function endTouch(e) {
    if (!touches[e.pointerId]) return;
    delete touches[e.pointerId];
    /* one finger left: it does not start orbiting mid-gesture */
    if (Object.keys(touches).length < 2) pinchSpan = 0;
  }
  var lastX = 0;
  var lastY = 0;
  var look = null;
  var lookOff = null;       /* chase look point as an offset from the car:
                               easing the offset (not the world point) keeps
                               the aim from trailing behind at speed */
  var camAngle = null;      /* smoothed chase orbit angle, world radians */
  var footYaw = null;       /* on foot: the way the player left the view,
                               whichever way the figure faces */
  var curDist = 0;          /* smoothed horizontal chase distance (pull-in) */
  var raycaster = null;
  var rayCandidates = null;
  var houseCandidates = null; /* those of them that belong to a building */
  var houseMaterials = null;
  var nearVehicles = [];    /* cars around a walking player */
  var overCar = 0;          /* 0..1: how far the view is up over a car in the way */
  var houseBlocks = false;  /* a house, and nothing else, limits the last clearDistance */
  var candidateTimer = 0;
  var vehicleRay = null;
  var vehicleInverse = null;
  var vehicleBox = null;
  var vehicleHit = null;
  var aiming = false;       /* sight view requested */
  var aimSettings = null;
  var aimYaw = 0;           /* aim direction, heading convention */
  var aimPitch = 0;
  /* The chase distance he chose: userDist is the saved wish (null: the
     tuning default), zoomDist glides towards it. A wall pulls curDist in
     below both and never writes back to either. */
  var userDist = null;
  var zoomDist = 0;
  var zoomDirty = false, lastPersist = 0;
  var touches = {};         /* pointerId -> {x, y} of fingers on the canvas */
  var pinchSpan = 0;        /* px between two fingers, 0: not pinching */
  var cut = 0;              /* near plane that opens a wall behind him, or 0 */
  var nearPlane = 0.1;
  var aimBlend = 0;         /* 0 = chase pose .. 1 = aim pose */
  var aimP = null;          /* scratch aim pose for the blend */
  var aimL = null;

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function init() {
    look = new THREE.Vector3();
    lookOff = new THREE.Vector3();
    aimP = new THREE.Vector3();
    aimL = new THREE.Vector3();
    raycaster = new THREE.Raycaster();
    if (RC.data && RC.data.tuning && RC.data.tuning.camera) {
      tuning = RC.data.tuning.camera;
    }
    /* the distance he chose last time, if he has chosen one */
    var saved = RC.save && RC.save.load ? RC.save.load() : null;
    if (saved && typeof saved.cameraDistance === 'number' && isFinite(saved.cameraDistance)) {
      userDist = saved.cameraDistance;
    }
    zoomDist = userDist === null ? tuning.chaseDistance : userDist;
    camera = new THREE.PerspectiveCamera(
      VIEW_FOV,
      window.innerWidth / window.innerHeight,
      0.1,
      2200   /* clear air: the far hills show from corner to corner */
    );
    RC.core.onResize(function () {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
    });

    var canvas = RC.core.renderer ? RC.core.renderer.domElement : null;
    if (canvas) {
      canvas.style.touchAction = 'none';
      /* before anybody else hears of the press: the one that takes the
         mouse is not also a punch or a shot */
      window.addEventListener('pointerdown', function (e) {
        takingPress = false;
        if (e.target === canvas && e.pointerType === 'mouse' &&
            (e.button === 0 || e.button === 2)) takeMouse(canvas, e.button === 0);
      }, true);
      window.addEventListener('blur', releaseMouse);
      document.addEventListener('pointerlockchange', function () {
        if (document.pointerLockElement === canvas) {
          lockRefused = false;
          held = true;
          watchMouse(canvas);
          sayHowToFree();
        } else {
          /* not given back by us: that was Escape, or a lost window */
          if (held) escapedAt = performance.now();
          held = mouseKept = false;
        }
      });
      document.addEventListener('pointerlockerror', function () {
        /* straight after Escape the browser refuses for a moment only */
        if (performance.now() - escapedAt > 2000) lockRefused = true;
        mouseKept = false;
      });
      canvas.addEventListener('pointerdown', function (e) {
        if (e.pointerType !== 'mouse' && zoomAllowed()) {
          touches[e.pointerId] = { x: e.clientX, y: e.clientY };
          if (Object.keys(touches).length > 1) {
            /* two fingers: the span between them sets the distance,
               and neither of them orbits the view */
            dragPointer = null;
            pinchSpan = spanOf();
            if (e.preventDefault) e.preventDefault();
            return;
          }
        }
        if (dragPointer !== null) return;
        dragPointer = e.pointerId;
        lastX = e.clientX;
        lastY = e.clientY;
        if (e.preventDefault) e.preventDefault();
      });
    }
    /* the wheel and a pinch move the chase distance between its ends */
    window.addEventListener('wheel', function (e) {
      if (!canvas || e.target !== canvas || !zoomAllowed()) return;
      if (e.preventDefault) e.preventDefault();   /* no page scroll or zoom */
      var unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
      zoomBy(e.deltaY * unit * WHEEL_M);
    }, { passive: false });
    window.addEventListener('keydown', function (e) {
      if (e.repeat) return;
      var keys = RC.data && RC.data.inputMap && RC.data.inputMap.keys;
      if (!keys || !keys.cameraDistance || keys.cameraDistance.indexOf(e.code) === -1) return;
      if (zoomAllowed()) toggleEnds();
    });
    window.addEventListener('pointerup', endTouch, true);
    window.addEventListener('pointercancel', endTouch, true);
    window.addEventListener('pointermove', function (e) {
      if (pinchSpan && touches[e.pointerId]) {
        /* fingers apart bring the camera in, together they take it out */
        touches[e.pointerId].x = e.clientX;
        touches[e.pointerId].y = e.clientY;
        var span = spanOf();
        if (span > 0) zoomBy((pinchSpan - span) * PINCH_M);
        pinchSpan = span;
        return;
      }
      /* The aim captures the mouse (weapons.js): then only its movement
         counts, and no screen edge ends it. Some browsers now and then
         report one huge jump there; leave that out. */
      var locked = !!canvas && document.pointerLockElement === canvas;
      if (!locked && dragPointer !== e.pointerId) return;
      var dx = locked ? e.movementX : e.clientX - lastX;
      var dy = locked ? e.movementY : e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      if (locked && ((!aiming && !onFoot() && !inCar() && !inTank()) ||
          Math.abs(dx) > LOCK_JUMP || Math.abs(dy) > LOCK_JUMP)) return;
      if (dx || dy) lookedAt = performance.now();
      /* shooting from the wheel, the mouse lays the gun (js/drive-by.js) */
      if (RC.driveBy && RC.driveBy.active) return;
      if (aiming) {
        /* aiming: the drag turns the aim itself (look right = yaw
           decreases, the cockpit convention) and it holds there — no
           recenter while aiming */
        /* magnified, the same drag turns less */
        var fine = scope() ? scope() / VIEW_FOV : 1;
        aimYaw -= dx * YAW_SENS * fine;
        aimPitch = clamp(aimPitch - dy * PITCH_SENS * fine, -PITCH_LIMIT, PITCH_LIMIT);
        return;
      }
      /* a held right button in a tank: the same direction, turned finer */
      var slow = steady && inTank() ? 0.4 : 1;
      if (onFoot() && footYaw !== null) footYaw -= dx * YAW_SENS;   /* all the way round */
      else if (orbiting() || inTank()) lookYaw = RC.carOrbit.turn(lookYaw, dx * YAW_SENS * slow);
      else lookYaw = clamp(lookYaw + dx * YAW_SENS, -tuning.lookAroundLimit, tuning.lookAroundLimit);
      lookPitch = clamp(lookPitch - dy * PITCH_SENS * slow, -PITCH_LIMIT, PITCH_LIMIT);
      /* the centre sight leads a fine move (js/tank-sights.js) */
      if (inTank() && RC.tankSights && RC.tankSights.nudge) RC.tankSights.nudge(dx, dy);
    });
    window.addEventListener('pointerup', cancelDrag, true);
    window.addEventListener('pointercancel', cancelDrag, true);
    if (canvas) canvas.addEventListener('lostpointercapture', cancelDrag);

    api.camera = camera;
  }

  /* On foot, in a car or in a tank a click in the view takes the mouse: it
     then looks around without a button held. Escape, a menu or panel, an
     aircraft and a lost window give it back; where the browser refuses,
     dragging still looks. */
  var mouseKept = false, takingPress = false, lockRefused = false, watching = false;
  var held = false, escapedAt = -1e9, told = false;
  var ESCAPE_MS = 200;
  var lookedAt = 0;        /* when the mouse or a finger last turned the view */
  var PANELS = '.overlay, .dealership-choice, #garage-panel, dialog[open]';

  function mayHoldMouse() {
    if (!(onFoot() || inCar() || inTank()) || !RC.app || RC.app.getState() !== 'play') return false;
    /* the open map and the More menu are there to be clicked */
    if (document.body.matches('.map-open, .more-open')) return false;
    var panels = document.querySelectorAll(PANELS);
    for (var i = 0; i < panels.length; i++) {
      if (panels[i].getClientRects().length &&
          getComputedStyle(panels[i]).visibility !== 'hidden') return false;
    }
    return true;
  }

  function takeMouse(canvas, primary) {
    if (!canvas.requestPointerLock || document.pointerLockElement === canvas ||
        !mayHoldMouse()) return;
    mouseKept = true;
    takingPress = primary && !lockRefused;
    try {
      var asked = canvas.requestPointerLock();
      if (asked && asked.catch) asked.catch(function () {});
    } catch (e) { mouseKept = false; lockRefused = true; }
  }

  function releaseMouse() {
    mouseKept = held = false;
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /* True when this Escape press is the one that frees the mouse, so that
     it does not pause as well. Not every browser keeps it to itself. */
  function freesMouse() {
    if (document.pointerLockElement) { releaseMouse(); return true; }
    var just = performance.now() - escapedAt < ESCAPE_MS;
    escapedAt = -1e9;
    return just;
  }

  function sayHowToFree() {
    if (told) return;
    told = true;
    var line = document.createElement('div');
    line.className = 'shop-msg';
    line.setAttribute('role', 'status');
    line.textContent = 'Press Esc to free the mouse';
    document.body.appendChild(line);
    setTimeout(function () { line.remove(); }, 3000);
  }

  function watchMouse(canvas) {
    if (watching) return;
    watching = true;
    (function watch() {
      if (document.pointerLockElement !== canvas) { watching = false; return; }
      if (!mayHoldMouse()) releaseMouse();
      requestAnimationFrame(watch);
    })();
  }

  /* borrowed: a view from another's car, which has nothing to do with his own */
  function setMode(m, borrowed) {
    mode = m === 'cockpit' ? 'cockpit' : 'chase';
    if (!borrowed && !fittedMesh() && RC.car && RC.car.setCockpitView) RC.car.setCockpitView(mode === 'cockpit');
  }

  function getMode() { return mode; }

  function recenter(dt) {
    /* in a tank the view lays the gun, so it stays too */
    if (dragPointer !== null || onFoot() || inTank()) return;   /* on foot it stays where it was left */
    if (holding) return;
    var idle = performance.now() - lookedAt;
    if (orbiting()) {
      /* the map or the More menu is in use: not yet */
      if (typeof document !== 'undefined' && document.body.matches('.map-open, .more-open')) lookedAt = performance.now();
      else {
        lookYaw = RC.carOrbit.settle(lookYaw, idle, dt);
        lookPitch = RC.carOrbit.settle(lookPitch, idle, dt);
      }
      return;
    }
    /* a captured mouse has no release to wait for: give it the same pause */
    if (held && idle < RC.carOrbit.WAIT) return;
    var step = tuning.recenterSpeed * dt;
    if (Math.abs(lookYaw) <= step) lookYaw = 0;
    else lookYaw -= (lookYaw > 0 ? 1 : -1) * step;
    if (Math.abs(lookPitch) <= step) lookPitch = 0;
    else lookPitch -= (lookPitch > 0 ? 1 : -1) * step;
  }

  function angleDiff(a, b) {
    var d = a - b;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
  }

  /* a pilot's player state stays 'foot', but his view is not a walker's */
  function onFoot() {
    var ps = RC.player && RC.player.state;
    return !!ps && ps.mode === 'foot' && !(RC.flight && RC.flight.active && RC.flight.active());
  }

  /* The drag while flying (js/flight.js places that camera itself). */
  var lookedFromCar = false;
  function flightLook(dt) {
    /* the way he looked round a car is not the way he looks out of this */
    if (lookedFromCar) { lookYaw = lookPitch = 0; lookedFromCar = false; }
    recenter(dt);
    return { yaw: lookYaw, pitch: lookPitch };
  }

  /* Out of the aircraft, or it is destroyed: level again, looking ahead. */
  function leaveAircraft() {
    var ahead = camera.getWorldDirection(new THREE.Vector3()).add(camera.position);
    camera.up.set(0, 1, 0);
    camera.lookAt(ahead);
    lookYaw = lookPitch = 0;
    footYaw = null;
    camAngle = null;
  }

  /* at the wheel or in a passenger's seat of a car */
  function inCar() {
    var ps = RC.player && RC.player.state;
    if (!ps || RC.flight && RC.flight.active && RC.flight.active()) return false;
    return ps.mode === 'driving' || ps.mode === 'passenger' && !!RC.lanVehicles && RC.lanVehicles.riding !== null;
  }

  /* A fitted road car keeps its own body and anchored eye in both views. */
  function fittedCabinApi(mesh) {
    if (!mesh || !RC.models) return null;
    if (RC.models.firetruckCabin && RC.models.firetruckCabin.of(mesh)) return RC.models.firetruckCabin;
    if (RC.models.fleetCabins && RC.models.fleetCabins.of(mesh)) return RC.models.fleetCabins;
    return null;
  }

  function fittedMesh() {
    var ps = RC.player && RC.player.state, mesh = ps && ps.mode === 'driving' && ps.car && ps.car.mesh;
    return fittedCabinApi(mesh) ? mesh : null;
  }

  /* the view from outside such a car goes all the way round it */
  function orbiting() { return mode === 'chase' && !!RC.carOrbit && inCar(); }

  function inTank() {
    var ps = RC.player && RC.player.state;
    return !!ps && ps.mode === 'tank';
  }

  /* a phone held upright sees little to either side: stand further back */
  function narrow() { return 1 + 0.9 * Math.max(0, Math.min(0.6, 1 - camera.aspect)); }
  function roomDistance() { return ROOM_DIST * narrow(); }

  /* the car the view belongs to: his own, or the one a passenger rides */
  function carSize() {
    var ps = RC.player && RC.player.state, mesh = null;
    if (ps && ps.mode === 'passenger' && RC.lanVehicles && RC.lanVehicles.ridden) {
      var r = RC.lanVehicles.ridden();
      mesh = r && r.mesh;
    } else if (ps && ps.car && ps.car.mesh) mesh = ps.car.mesh;
    else if (RC.car && RC.car.mesh) mesh = RC.car.mesh;
    return mesh && mesh.userData && mesh.userData.size || null;
  }

  /* a car has its own framing (js/car-orbit.js); a tank and the rest keep
     the tuning values */
  function carEnds() { return RC.carOrbit && inCar() ? RC.carOrbit.ends(carSize()) : null; }
  function usualDist() {
    var e = carEnds();
    return e ? e.usual : tuning.chaseDistance;
  }
  /* the distance he has now, before walls and a narrow screen */
  function carDist() { return userDist !== null ? zoomDist : usualDist(); }

  /* what he chose, kept within the ends of the car he is in now */
  function chosenDist() {
    if (userDist === null || !RC.carOrbit) return usualDist();
    return RC.carOrbit.clamp(userDist, RC.carOrbit.ends(carSize()));
  }

  function chaseDistance() {
    if (onFoot()) return FOOT_DIST * narrow();
    /* his chosen distance, glided; a tank keeps its own higher view, or a
       closer one while the steady sight is held */
    if (carEnds()) return carDist() * narrow();
    return tuning.chaseDistance * (inTank() ? (steady ? 0.95 : 1.7) : 1);
  }

  /* May the wheel, a pinch or V move the distance right now? */
  function zoomAllowed() {
    if (mode !== 'chase' || !inCar() || aiming) return false;
    if (RC.weaponWheel && RC.weaponWheel.isOpen) return false;   /* Q held */
    if (RC.flight && RC.flight.active && RC.flight.active()) return false;
    if (!RC.app || !RC.app.getState) return false;
    var st = RC.app.getState();
    return st === 'play' || st === 'passed';
  }

  function persist(force) {
    if (!RC.save || !RC.save.load || !RC.save.save) return;
    var now = performance.now();
    if (!force && now - lastPersist < PERSIST_MS) { zoomDirty = true; return; }
    lastPersist = now;
    zoomDirty = false;
    var s = RC.save.load();
    s.cameraDistance = userDist;
    RC.save.save();
  }

  function setDistance(d, force) {
    if (!RC.carOrbit) return;
    var v = RC.carOrbit.clamp(d, RC.carOrbit.ends(carSize()));
    if (v === userDist) return;
    userDist = v;
    persist(force);
  }

  /* the wheel or a pinch: metres to add to the chosen distance */
  function zoomBy(by) {
    if (!by) return;
    setDistance((userDist === null ? usualDist() : userDist) + by, false);
  }

  /* V: the near or the far end, whichever he is not at */
  function toggleEnds() {
    if (!RC.carOrbit) return;
    var e = RC.carOrbit.ends(carSize());
    var at = userDist === null ? usualDist() : userDist;
    setDistance(at <= (e.near + e.far) / 2 ? e.far : e.near, true);
  }
  function indoors() { return !!(RC.homes && RC.homes.active); }
  /* the hospital lobby and the army bunker: a low ceiling, walls close by */
  function inReception() {
    var pos = onFoot() && RC.player.state.pos;
    return !!pos && ((RC.hospital && RC.hospital.inLobby(pos)) || RC.armyBunker.inside(pos) ||
      !!(RC.hospitalFloors && RC.hospitalFloors.active) ||
      !!(RC.farm && RC.farm.inside(pos)));
  }
  /* In a room: close behind him, and higher the closer a wall pushes the
     camera, so that it looks over his head instead of into it. */
  var ROOM_DIST = 1.5;
  /* 0 outdoors to 1 indoors, growing as he walks in from the threshold */
  function roomShare() {
    return indoors() ? RC.homes.depth(RC.player.state.pos) : 0;
  }
  function roomHeight() {
    return 2.35 - 0.4 * Math.min(1, Math.max(0, (curDist - 0.6) / 1.4));
  }
  /* Driving: the closer a wall pushes the camera over the car, the higher it
     goes, so that the car stays in view below it. */
  function driveHeight(d) {
    if (carEnds()) return RC.carOrbit.height(d / narrow(), carSize());
    return tuning.chaseHeight + Math.max(0, MIN_DIST - d) * 0.5;
  }
  /* A car is looked at over its roof, at one shallow angle at any distance. */
  function lookHeight() {
    if (!carEnds()) return 1.0;
    var d = carDist();
    return RC.carOrbit.height(d, carSize()) - (d + LEAD) * SIGHT_DROP;
  }
  function chaseHeight() {
    if (!onFoot()) {
      var at = RC.car && RC.car.state.pos, den = at && denRoom(at, 0);
      /* in a living room the eye stays under the ceiling */
      /* high enough to see over a tank's turret to its gun */
      return den ? den.ceiling - 0.25 - at.y : driveHeight(curDist) + (inTank() ? 2.2 : 0);
    }
    if (inReception()) return 2.05;
    var k = roomShare();
    var height = FOOT_HEIGHT + ((indoors() ? roomHeight() : FOOT_HEIGHT) - FOOT_HEIGHT) * k;
    /* in a doorway the camera stays under the lintel */
    return height - Math.max(0, height - DOOR_HEIGHT) * inDoorway();
  }

  /* The car has broken into a house (vehicle-breach.js), or null. */
  function denRoom(pos, angle) {
    return RC.vehicleBreach ? RC.vehicleBreach.room(pos, Math.sin(angle), Math.cos(angle), DEN_DIST) : null;
  }

  var DEN_DIST = 3.4, DEN_MIN = 1.2;
  var DOOR_HEIGHT = 1.9, DOOR_ROOM = 1.5, DOOR_DIST = 1.5;
  var doorSwing = 0;       /* rad the orbit stands aside from the door posts */
  function inDoorway() {
    return onFoot() && RC.homes ? RC.homes.threshold(RC.player.state.pos) : 0;
  }
  /* Out of doors with a house wall close behind him, the camera would be
     squeezed onto the ledge over the door: it stands aside to where there is
     room, the side it is on unless the other is much nearer. He walks on the
     way the view was left, and once clear of the wall it is behind him again. */
  var WALL_ROOM = 2.2;
  /* The ranch posts are only half a metre out from the wall. Keep
     the sightline on their street side, even at the foot of the door. */
  function atRanch(pos) {
    return RC.homes.list.some(function (h) {
      if (h.kind !== 'ranch') return false;
      var p = h.shell.worldToLocal(pos.clone());
      return Math.abs(p.x - h.front.x) < 1.2 && Math.abs(p.z - h.front.z) < 2;
    });
  }

  function besideWall(pos) {
    if (indoors() || !RC.homes) return 0;
    /* at a front door: the doorway is a gap in the walls, and the trim juts
       out, so it also has to stay well in front of the house */
    var front = RC.homes.action(pos) ? RC.homes.fromFront(pos.x, pos.z) : null;
    var ranch = front !== null && atRanch(pos);
    function room(off) {
      var x = Math.sin(camAngle + off), z = Math.cos(camAngle + off);
      if (front !== null) {
        var out = (RC.homes.fromFront(pos.x + x * 0.05, pos.z + z * 0.05) - front) / 0.05;
        if (ranch && front + out * 0.9 < 1) return 0;
        if (front + out * WALL_ROOM < 0.8) return 0;
      }
      return RC.homes.cameraRoom(pos, x, z, WALL_ROOM);
    }
    if (room(0) >= WALL_ROOM) return 0;
    function nearest(side) {
      for (var off = 0.1; off <= Math.PI; off += 0.1) {
        if (room(side * off) >= WALL_ROOM) return off;
      }
      return Infinity;
    }
    var side = doorSwing < 0 ? -1 : 1, here = nearest(side), there = nearest(-side);
    if (there < here - 0.5) { side = -side; here = there; }
    return here === Infinity ? 0 : side * here;
  }
  /* How far out the camera may stand in a room, on the bearing `angle`:
     short of the walls, and of tall furniture as seen from over him. */
  function roomClear(pos, angle, d) {
    var x = Math.sin(angle), z = Math.cos(angle);
    var clear = RC.homes.cameraRoom(pos, x, z, d + 0.2) - 0.2;
    if (!RC.interiorView || RC.homes.upstairs()) return clear;
    var head = new THREE.Vector3(pos.x, (RC.homes.floorAt(pos.x, pos.z) || 0) + HEAD, pos.z);
    var to = new THREE.Vector3(pos.x + x * d, pos.y + chaseHeight(), pos.z + z * d);
    return Math.min(clear, RC.interiorView.clear(head, to));
  }

  var HEAD = 1.5, VIEW_ROOM = 1.1;
  /* With a cupboard or a door close behind him the camera stands aside to
     the nearest bearing with room, staying on the side it is on unless the
     other is much nearer; with none, to the one with the most room. */
  function besideFurniture(pos) {
    var d = chaseDistance() + (roomDistance() - chaseDistance()) * roomShare();
    var most = roomClear(pos, camAngle, d), best = 0;
    if (most >= VIEW_ROOM) return 0;
    var side = doorSwing < 0 ? -1 : 1, here = Infinity, there = Infinity;
    for (var off = 0.15; off <= Math.PI && here === Infinity; off += 0.15) {
      [side, -side].forEach(function (s) {
        var room = roomClear(pos, camAngle + s * off, d);
        if (room >= VIEW_ROOM) {
          if (s === side) here = Math.min(here, off);
          else there = Math.min(there, off);
        } else if (room > most + 0.1) { most = room; best = s * off; }
      });
    }
    if (there < here - 0.5) return -side * there;
    return here === Infinity ? best : side * here;
  }

  /* An aircraft between him and the camera would press it down onto his
     head: the nearest way round from which it is clear, or 0. */
  var aircraftSpot = new THREE.Vector3(), aircraftFrom = new THREE.Vector3();
  function besideAircraft(pos) {
    if (!RC.aircraftHulls) return 0;
    aircraftFrom.set(pos.x, pos.y + 1.22, pos.z);
    function clear(a) {
      aircraftSpot.set(pos.x + Math.sin(a) * FOOT_DIST, pos.y + FOOT_HEIGHT, pos.z + Math.cos(a) * FOOT_DIST);
      return RC.aircraftHulls.cameraFraction(aircraftFrom, aircraftSpot) > 0.9;
    }
    if (clear(camAngle)) return 0;
    var side = doorSwing < 0 ? -1 : 1;
    for (var i = 1; i <= 24; i++) {
      var off = (i % 2 ? side : -side) * Math.ceil(i / 2) * 0.26;
      if (clear(camAngle + off)) return off;
    }
    return 0;
  }

  var doorBase = null;   /* camAngle a frame ago, while in a doorway */
  function besideDoor(pos, dt) {
    var want = 0;
    if (indoors() && inDoorway() === 0) want = aiming ? 0 : besideFurniture(pos);
    else if (inDoorway() === 0 || (inDoorway() < 1 && !indoors() && atRanch(pos))) want = besideWall(pos);
    else {
      var side = doorSwing < 0 ? -1 : 1, best = 0;
      for (var i = 0; i <= 28; i++) {     /* a little past a right angle, both ways */
        var off = (i % 2 ? side : -side) * Math.ceil(i / 2) * 0.13;
        var room = RC.homes.cameraRoom(pos, Math.sin(camAngle + off), Math.cos(camAngle + off), DOOR_ROOM + 0.4);
        var away = RC.homes.fromFront(pos.x + Math.sin(camAngle + off) * DOOR_ROOM,
          pos.z + Math.cos(camAngle + off) * DOOR_ROOM);
        var score = Math.min(room, DOOR_ROOM) + Math.min(away, 0.8);
        if (score > best) { best = score; want = off; }
        if (room >= DOOR_ROOM && away >= 0.8) { want = off; break; }
      }
    }
    if (!want && !indoors() && !aiming) want = besideAircraft(pos);
    /* Ease back to the chase view without whipping round when the
       last post clears. Inside the jambs there is no room to lag. */
    var jambs = inDoorway() > 0;
    /* between the jambs the view holds to the opening while he turns: kept
       as an offset it would lag behind and swing into the frame */
    if (jambs && want && doorBase !== null) doorSwing -= angleDiff(camAngle, doorBase);
    doorBase = jambs ? camAngle : null;
    var turn = angleDiff(want, doorSwing) * (1 - Math.exp(-dt * (jambs ? 14 : 7)));
    var most = jambs ? Infinity : 2.2 * dt;
    doorSwing += clamp(turn, -most, most);
  }

  /* Meshes near the car that the obstacle ray may hit, rebuilt now and
     then: the world has thousands of meshes, so the per-frame ray only
     tests this pre-filtered list. The player car and the player's own
     figure are excluded: the ray starts inside them. People walking by
     must not pull the camera in on a walking player either. */
  function refreshCandidates(carPos, dt) {
    candidateTimer -= dt;
    if (rayCandidates && candidateTimer > 0) return;
    candidateTimer = CANDIDATE_INTERVAL;
    rayCandidates = [];
    houseCandidates = [];
    houseMaterials = [];
    nearVehicles = [];
    var scene = RC.core && RC.core.scene;
    if (!scene) return;
    var carMesh = RC.car && RC.car.mesh;
    /* The driven vehicle can have its own mesh outside RC.car.mesh. */
    var ps = RC.player && RC.player.state;
    var ridden = ps && ps.mode === 'driving' && ps.car && ps.car.mesh;
    var foot = onFoot();
    /* his own car carries no measured size */
    if (foot && carMesh && carMesh.visible) nearVehicles.push(carMesh);
    /* Taken parked cars leave a hidden static copy at the curb. */
    scene.traverseVisible(function (o) {
      if (!o.isMesh) return;
      /* the sky dome surrounds every ray and never blocks the view */
      if (o.name === 'sky') return;
      var e = o.matrixWorld.elements;
      var dx = e[12] - carPos.x, dz = e[14] - carPos.z;
      var reach = CANDIDATE_RADIUS;
      /* A ridge segment is much longer than the filter radius. Its origin
         can be far away while its slope reaches the car, so measure these
         terrain meshes by their world bounding sphere instead. Other large
         meshes, such as the ground, keep the ordinary origin test. */
      if (o.geometry && o.name && o.name.indexOf('ridge-') === 0) {
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        var sphere = o.geometry.boundingSphere;
        var c = sphere.center;
        var cx = e[0] * c.x + e[4] * c.y + e[8] * c.z + e[12];
        var cz = e[2] * c.x + e[6] * c.y + e[10] * c.z + e[14];
        var sx = Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]);
        var sy = Math.sqrt(e[4] * e[4] + e[5] * e[5] + e[6] * e[6]);
        var sz = Math.sqrt(e[8] * e[8] + e[9] * e[9] + e[10] * e[10]);
        dx = cx - carPos.x;
        dz = cz - carPos.z;
        reach += sphere.radius * Math.max(sx, sy, sz);
      }
      /* a wall can be far from the middle of its building */
      var house = false;
      for (var b = o; b; b = b.parent) {
        var size = b.userData.size;
        if (size && size.height > 3 && Math.min(size.x, size.z) > 5) {
          house = true;
          reach += Math.hypot(size.x, size.z) / 2;
          break;
        }
      }
      if (dx * dx + dz * dz > reach * reach) return;
      if (foot) {
        for (var v = o; v && v !== carMesh; v = v.parent) {
          var s = v.userData.size;
          if (s && s.x > 1.4 && s.x < 3 && s.z >= 3 && s.height > 0.9 && s.height < 3.2) {
            if (nearVehicles.indexOf(v) < 0) nearVehicles.push(v);
            break;
          }
        }
      }
      for (var p = o; p; p = p.parent) {
        if (p === carMesh || p === ridden || p.userData.ownPlayer) return;
        if (foot && p.userData.weaponTarget === 'person') return;
      }
      rayCandidates.push(o);
      if (!house) return;
      houseCandidates.push(o);
      [].concat(o.material).forEach(function (m) {
        if (m.side !== THREE.DoubleSide && houseMaterials.indexOf(m) < 0) houseMaterials.push(m);
      });
    });
  }

  /* Nearest hit along the obstacle ray against a traffic vehicle's own
     oriented bounds. Packed body triangles can sit below their measured
     roof line, so a mesh-only ray can pass over a vehicle whose roof still
     fills the chase view. */
  function vehicleRayDistance(carPos, maxDistance) {
    if (!RC.traffic || !RC.traffic.vehicles) return Infinity;
    if (!vehicleRay) {
      vehicleRay = new THREE.Ray();
      vehicleInverse = new THREE.Matrix4();
      vehicleBox = new THREE.Box3();
      vehicleHit = new THREE.Vector3();
    }
    var nearest = Infinity;
    var vehicles = RC.traffic.vehicles;
    for (var i = 0; i < vehicles.length; i++) {
      var v = vehicles[i];
      if (v.dead || !v.mesh || !v.mesh.visible || !v.mesh.userData) continue;
      var size = v.mesh.userData.size;
      if (!size || !(size.x > 0) || !(size.z > 0) || !(size.height > 0)) continue;
      var e = v.mesh.matrixWorld.elements;
      var dx = e[12] - carPos.x, dz = e[14] - carPos.z;
      var reach = maxDistance + Math.max(size.x, size.z);
      if (dx * dx + dz * dz > reach * reach) continue;
      vehicleInverse.copy(v.mesh.matrixWorld).invert();
      vehicleRay.copy(raycaster.ray).applyMatrix4(vehicleInverse);
      vehicleBox.min.set(-size.x / 2, 0, -size.z / 2);
      /* The centre ray can clear a tall roof while the lower view is
         still blocked. Keep ordinary traffic at its measured height. */
      var roofMargin = size.height > 2 ? 0.4 : 0;
      vehicleBox.max.set(size.x / 2, size.height + roofMargin, size.z / 2);
      var hit = vehicleRay.intersectBox(vehicleBox, vehicleHit);
      if (!hit) continue;
      hit.applyMatrix4(v.mesh.matrixWorld);
      var distance = hit.distanceTo(raycaster.ray.origin);
      if (distance <= maxDistance && distance < nearest) nearest = distance;
    }
    return nearest;
  }

  /* Horizontal distance the camera may keep this frame: the full tuning
     distance, shortened only when the view ray from the car hits a real
     obstacle or a vehicle's bounds first. Returns the target distance
     (easing happens in the caller). */
  function obstacleLimitedDistance(carState, camAngleNow) {
    var d = inReception() ? roomDistance() : chaseDistance();
    if (RC.homes && onFoot()) {
      /* the walls of the homes are known as boxes: exact, and without a ray
         through all the furniture */
      if (indoors()) d += (roomDistance() - d) * roomShare();
      d -= Math.max(0, d - DOOR_DIST) * inDoorway();
      var clear = indoors() ? roomClear(carState.pos, camAngleNow, d) :
        RC.homes.cameraRoom(carState.pos, Math.sin(camAngleNow),
          Math.cos(camAngleNow), d + 0.2) - 0.2;
      if (indoors() || clear < d) return Math.max(indoors() ? 0.08 : 0.35, clear);
    }
    if (!raycaster || !rayCandidates || !rayCandidates.length) return d;
    /* Start at the visible body line: a lower ray can begin inside a ridge. */
    var eyeY = carState.pos.y + 1.2;
    var dy = chaseHeight() - 1.2;
    var fullLen = Math.sqrt(d * d + dy * dy);
    raycaster.set(
      new THREE.Vector3(carState.pos.x, eyeY, carState.pos.z),
      new THREE.Vector3(Math.sin(camAngleNow) * d, dy, Math.cos(camAngleNow) * d).normalize()
    );
    raycaster.near = 0;
    raycaster.far = fullLen + 0.3;
    var hits = meshHits(rayCandidates);
    var hitDistance = hits.length ? hits[0].distance : Infinity;
    var vehicleDistance = vehicleRayDistance(carState.pos, fullLen + 0.3);
    if (vehicleDistance < hitDistance) hitDistance = vehicleDistance;
    if (hitDistance >= fullLen) return d;
    /* hit at ray distance r sits at horizontal distance r * d / fullLen */
    var minimum = inReception() ? 0.08 : FOOT_MIN_DIST;
    return Math.max(onFoot() ? minimum : MIN_DIST, hitDistance * d / fullLen - PULL_MARGIN);
  }

  /* Driving: the largest distance at this orbit angle from which nothing
     stands between the camera and the car. The camera keeps its height when
     it comes closer, so each try looks along the line to the place where it
     would really be: under a low roof a shorter distance is a steeper line.
     Beside and above it a house must leave room for the picture's edge. */
  function clearDistance(carState, angle) {
    var d = chaseDistance();
    houseBlocks = false;
    if (!raycaster || !rayCandidates) return d;
    /* a roof or a wall also blocks the view from its inner side */
    var sides = houseMaterials.map(function (m) { return m.side; });
    houseMaterials.forEach(function (m) { m.side = THREE.DoubleSide; });
    var sin = Math.sin(angle), cos = Math.cos(angle), other = false;
    var eye = new THREE.Vector3(carState.pos.x, carState.pos.y + 1.2, carState.pos.z);
    var way = new THREE.Vector3();
    /* the part of the way to the camera that is free */
    function free(list, side, up) {
      way.set(sin * d + cos * side, driveHeight(d) - 1.2 + up, cos * d - sin * side);
      var len = way.length();
      raycaster.set(eye, way.divideScalar(len));
      raycaster.near = 0;
      raycaster.far = len + 0.3;
      var hits = meshHits(list);
      var hit = hits.length ? hits[0].distance : Infinity;
      if (list === rayCandidates) {
        var vehicle = vehicleRayDistance(carState.pos, len + 0.3);
        if (vehicle < hit) hit = vehicle;
        else if (hits.length && houseCandidates.indexOf(hits[0].object) >= 0) return hit / len;
        if (hit < Infinity) other = true;
      }
      return hit / len;
    }
    /* the same from the end of the car nearest the camera: seen from over a
       low roof, that roof hides it while the middle is still in view */
    function freeEnd() {
      if (d <= NEAR_END) return Infinity;
      way.set(sin * (d - NEAR_END), driveHeight(d) - 0.8, cos * (d - NEAR_END));
      var len = way.length();
      raycaster.set(new THREE.Vector3(eye.x + sin * NEAR_END, carState.pos.y + 0.8,
        eye.z + cos * NEAR_END), way.divideScalar(len));
      raycaster.near = 0;
      raycaster.far = len;
      var hits = meshHits(houseCandidates);
      return hits.length ? (NEAR_END + (d - NEAR_END) * hits[0].distance / len) / d : Infinity;
    }
    /* Under a porch roof it would have to go through that roof as the car
       moves: rather come closer, into the open, if that is possible. */
    var up = new THREE.Vector3(0, 1, 0), covered = 0;
    function underRoof() {
      if (!houseCandidates.length) return false;
      way.set(eye.x + sin * d, carState.pos.y + driveHeight(d), eye.z + cos * d);
      raycaster.set(way, up);
      raycaster.far = 2.5;
      return meshHits(houseCandidates).length > 0;
    }
    for (var i = 0; i < 16; i++) {
      var part = free(rayCandidates, 0, 0);
      if (houseCandidates.length) {
        part = Math.min(part, free(houseCandidates, -SIDE_ROOM, 0),
          free(houseCandidates, SIDE_ROOM, 0), free(houseCandidates, 0, SIDE_ROOM), freeEnd());
      }
      if (part === Infinity) {
        if (d > 4 || !underRoof()) break;   /* a high canopy leaves room */
        covered = covered || d;
        part = 1;
      }
      houseBlocks = true;
      d = Math.max(CLOSE_DIST, Math.min(d - 0.05, part * d - PULL_MARGIN));
      if (d === CLOSE_DIST) {
        d = covered || d;
        break;
      }
    }
    if (other) houseBlocks = false;
    houseMaterials.forEach(function (m, k) { m.side = sides[k]; });
    return d;
  }

  /* A car between a walking player and the camera would hide him up to the
     head: then the view goes up and closer, until it looks over the roof
     at his legs. */
  var OVER_RISE = 3.4, OVER_CLOSER = 0.55;

  /* The share of the way from `from` to `to` that no wall or thing closes,
     looking past the car `past`: 1 where all of it is free. */
  function freeShare(from, to, past, dt) {
    if (!raycaster) return 1;
    refreshCandidates(from, dt);
    var way = to.clone().sub(from), len = way.length();
    if (!len || !rayCandidates) return 1;
    var sides = houseMaterials.map(function (m) { return m.side; });
    houseMaterials.forEach(function (m) { m.side = THREE.DoubleSide; });
    raycaster.set(from, way.divideScalar(len));
    raycaster.near = 0;
    raycaster.far = len;
    var hit = meshHits(rayCandidates.concat(houseCandidates)).find(function (h) {
      for (var p = h.object; p; p = p.parent) {
        if (p === past || p.userData.ownPlayer || p.userData.weaponEffect) return false;
      }
      return true;
    });
    houseMaterials.forEach(function (m, i) { m.side = sides[i]; });
    return hit ? hit.distance / len : 1;
  }

  function carInSight(pos, t) {
    if (!vehicleRay) {
      vehicleRay = new THREE.Ray();
      vehicleInverse = new THREE.Matrix4();
      vehicleBox = new THREE.Box3();
      vehicleHit = new THREE.Vector3();
    }
    var a = camAngle + doorSwing, d = curDist * (1 - OVER_CLOSER * t);
    var from = new THREE.Vector3(pos.x, pos.y + 0.55, pos.z);
    var way = new THREE.Vector3(Math.sin(a) * d, chaseHeight() + OVER_RISE * t - 0.55, Math.cos(a) * d);
    var len = way.length();
    way.divideScalar(len);
    return nearVehicles.some(function (v) {
      var size = v.userData.size || { x: 1.8, z: 4.5, height: 1.45 };
      vehicleInverse.copy(v.matrixWorld).invert();
      vehicleRay.origin.copy(from);
      vehicleRay.direction.copy(way);
      vehicleRay.applyMatrix4(vehicleInverse);
      /* the body narrows towards the roof, and the ends are low */
      vehicleBox.min.set(-size.x * 0.45, 0, -size.z * 0.42);
      vehicleBox.max.set(size.x * 0.45, size.height, size.z * 0.42);
      var hit = vehicleRay.intersectBox(vehicleBox, vehicleHit);
      return !!hit && hit.applyMatrix4(v.matrixWorld).distanceTo(from) < len;
    });
  }

  function lookOverCars(pos, dt) {
    var want = 0;
    if (!onFoot() || indoors()) { overCar = 0; return; }
    while (want < 1 && carInSight(pos, want)) want += 0.125;
    overCar += (want - overCar) * (1 - Math.exp(-dt * (want > overCar ? 8 : 3)));
  }

  function chaseLookTarget(carState, outLook) {
    /* Lead along the ORBIT angle, not the car heading: the look point then
       stays on the camera-to-car ray, so dragging orbits the view around
       the vehicle's middle instead of swinging the car off centre. */
    var a = camAngle === null ? carState.heading : camAngle + doorSwing;
    var lead = LEAD * Math.max(0, Math.cos(lookYaw));
    /* Keep the route ahead visible even with a wall at his back. */
    var close = indoors() ? clamp((2.1 - curDist) / 1.5, 0, 1) : 0;
    lead *= 1 - 0.5 * close;
    lead *= (1 - overCar) * (1 - bayBlend);
    /* On phones frame the ambulance above the call prompt and pedals. */
    var drop = 4.8 * bayBlend * clamp((1 - camera.aspect) * 2, 0, 1);
    outLook.set(
      carState.pos.x - Math.sin(a) * lead,
      carState.pos.y + lookHeight() + (carState.lift || 0) + lookPitch * 6 - drop,
      carState.pos.z - Math.cos(a) * lead
    );
    /* a car lying over is beside where it stood: aim at the body */
    var tip = RC.vehicleRoll && RC.vehicleRoll.state, ps = RC.player && RC.player.state;
    if (tip && tip.angle && !(ps && ps.mode === 'foot')) {
      outLook.x += Math.cos(carState.heading) * tip.mid;
      outLook.z -= Math.sin(carState.heading) * tip.mid;
    }
  }

  var aircraftFocus = new THREE.Vector3(), aircraftEye = new THREE.Vector3();
  function clearAircraftView(carState, eye, target) {
    if (!onFoot() || indoors() || !RC.aircraftHulls) return false;
    aircraftFocus.copy(carState.pos);
    aircraftFocus.y += 1.22 + (carState.lift || 0);
    var fraction = RC.aircraftHulls.cameraFraction(aircraftFocus, eye);
    if (fraction === 1) return false;
    // Keep the full orbit bearing beneath a high wing if the wing is
    // the only obstruction. This leaves room in frame for the walker.
    aircraftEye.copy(eye);
    aircraftEye.y = aircraftFocus.y + 0.55;
    var low = RC.aircraftHulls.cameraFraction(aircraftFocus, aircraftEye);
    if (low > fraction) {
      eye.copy(aircraftEye);
      fraction = low;
    }
    if (fraction < 1) eye.lerpVectors(aircraftFocus, eye, Math.max(0.02, fraction - 0.02));
    target.copy(aircraftFocus);
    return true;
  }

  /* Chase position: exact tuning distance from the car (minus an
     obstacle pull-in), at the smoothed orbit angle. lookYaw > 0 (look
     right) swings the camera to the car's left-rear so the view
     direction turns right; only the angle is eased, never the distance,
     so turning cannot pump the camera forward and backward. */
  function chasePosition(carState, dt, outPos) {
    if (!onFoot()) footYaw = null;
    else if (footYaw === null) {
      /* just out of the car: the view stays as it was */
      footYaw = camAngle === null ? carState.heading : camAngle;
      lookYaw = lookPitch = 0;
    }
    var target = footYaw === null ? carState.heading - lookYaw : footYaw;
    if (camAngle === null) {
      camAngle = target;
      curDist = chaseDistance();
    }
    if (orbiting()) lookedFromCar = true;
    /* on foot it answers the hand at once; a car is followed softly */
    var looking = orbiting() && performance.now() - lookedAt < RC.carOrbit.WAIT;
    var follow = footYaw !== null || looking ? FOOT_EASE : POS_EASE;
    camAngle += angleDiff(target, camAngle) * (1 - Math.exp(-dt * follow));
    refreshCandidates(carState.pos, dt);
    var driving = !onFoot();
    var clear = driving ? clearDistance(carState, camAngle) : 0;
    var den = driving && denRoom(carState.pos, camAngle);
    /* indoors it rides over the car, inside the room's outer walls */
    if (den) clear = Math.max(DEN_MIN, den.clear);
    var inHouse = driving && houseBlocks && !den;
    if (driving) doorSwing = 0;
    else besideDoor(carState.pos, dt);
    var want = driving ? clear : obstacleLimitedDistance(carState, camAngle + doorSwing);
    if (driving && !den && houseCandidates.length) {
      /* start to come in before the camera is there: for a wall it swings
         towards, and for one the car backs up to */
      var ahead = angleDiff(target, camAngle);
      if (Math.abs(ahead) > 0.02) {
        want = Math.min(want, clearDistance(carState, camAngle + clamp(ahead, -0.5, 0.5)));
      }
      if (want < chaseDistance()) {
        want = Math.max(CLOSE_DIST, want - Math.max(0, -(carState.speed || 0)) / PULL_IN_EASE);
      }
    }
    var ease = want < curDist ? PULL_IN_EASE : PULL_OUT_EASE;
    var from = curDist;
    curDist += (want - curDist) * (1 - Math.exp(-dt * ease));
    /* out of a house without delay, but gliding, however fast the view turns */
    if (inHouse) curDist = Math.min(curDist, clear + PULL_MARGIN * 0.6);
    if (driving) curDist = Math.max(curDist, from - PULL_IN_SPEED * dt);
    if (den) curDist = Math.min(curDist, clear);
    else if (!indoors() && RC.homes && RC.homes.fromFront(carState.pos.x, carState.pos.z) < FOOT_DIST) {
      /* A post entering the view ray must not snap the camera forward. */
      curDist = Math.max(curDist, from - 6 * dt);
    }
    if (indoors() || inReception()) curDist = Math.min(curDist, want);   /* never behind a wall */
    if (den) overCar = 0;
    else lookOverCars(carState.pos, dt);
    placeChase(carState, outPos);
    /* Look past his shoulder when his head would hide the guard. */
    if (indoors() && curDist < 0.8) {
      var x = Math.cos(camAngle), z = -Math.sin(camAngle);
      var side = 0.65 * (0.8 - curDist);
      var room = RC.homes.cameraRoom(outPos, x, z, side + 0.2);
      var shift = Math.max(0, room - 0.2);
      outPos.x += x * shift;
      outPos.z += z * shift;
    }
  }

  /* On an upright phone the driver's view is so narrow that the traffic light
     across the junction is outside it: open it to COCKPIT_WIDTH there. */
  function fitView() {
    var fov = VIEW_FOV;
    /* Widen the frame when there is no room to step back from his shoulders. */
    if ((onFoot() && indoors()) || inReception()) {
      fov += (94 - VIEW_FOV) * clamp((1.1 - curDist) / 0.95, 0, 1) * (1 - aimBlend);
    } else if (!onFoot() && mode === 'chase' && RC.car && denRoom(RC.car.state.pos, 0)) {
      fov = Math.max(fov, 84);
    }
    if (bayBlend && mode === 'chase') {
      /* Fit the length of the ambulance across a portrait screen. */
      var wide = 2 * Math.atan(0.54 / camera.aspect) * 180 / Math.PI;
      fov += (Math.min(104, Math.max(fov, wide)) - fov) * bayBlend;
    }
    var shift = 0;                     /* horizontal lens shift, in tan space */
    if (mode === 'cockpit' && !aiming) {
      fov = Math.max(fov, 2 * Math.atan(Math.tan(COCKPIT_WIDTH / 2) / camera.aspect) * 180 / Math.PI);
      /* A phone held upright is narrow across. Holding the left edge, the
         frame widens to the right, far enough for the whole cluster — the
         turbo pod at its right end included — with a small margin. Screens
         wide enough see all of it already and keep their framing. */
      var half = Math.atan(Math.tan(fov * Math.PI / 360) * camera.aspect);
      if (half < COCKPIT_RIGHT) {
        var l = -Math.tan(half), r = Math.tan(COCKPIT_RIGHT);
        fov = 2 * Math.atan((r - l) / (2 * camera.aspect)) * 180 / Math.PI;
        shift = (r + l) / 2;
      }
    }
    if (aiming && scope()) fov += (scope() - fov) * clamp((aimBlend - 0.7) / 0.3, 0, 1);
    /* the shift rides the projection: elements[8] = elements[0] * shift */
    var m8 = shift / (Math.tan(fov * Math.PI / 360) * camera.aspect);
    if (Math.abs(camera.fov - fov) < 0.01 &&
        Math.abs(camera.projectionMatrix.elements[8] - m8) < 0.0001) return;
    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[8] = m8;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  function cockpitTarget(carState, outPos, outLook) {
    var mesh = fittedMesh(), api = mesh && fittedCabinApi(mesh);
    if (api && api.target(mesh, outPos, outLook, lookYaw, lookPitch, camera.up)) return;
    var eye = carState.eye || carState.seatEye || tuning.cockpitEye;   /* a passenger has his own */
    var cabin = new THREE.Euler(carState.bodyPitch || 0, carState.heading, carState.bodyRoll || 0, 'YXZ');
    outPos.set(eye.x, eye.y, eye.z).applyEuler(cabin).add(carState.pos);
    /* a vehicle that tips turns about its outer tyres, the cabin with it */
    var tip = !carState.eye && RC.vehicleRoll && RC.vehicleRoll.state;
    if (tip && tip.angle) {
      outPos.x += Math.cos(carState.heading) * tip.offX;
      outPos.y += tip.offY;
      outPos.z -= Math.sin(carState.heading) * tip.offX;
      /* lying on the road, the eye still stays clear of it */
      outPos.y = Math.max(outPos.y, RC.car.groundHeight(outPos.x, outPos.z) + 0.35);
    }
    camera.up.applyEuler(cabin);
    var yaw = lookYaw + (carState.eyeYaw || 0), cp = Math.cos(lookPitch);
    outLook.set(Math.sin(yaw) * cp, Math.sin(lookPitch), -Math.cos(yaw) * cp)
      .applyEuler(cabin).multiplyScalar(10).add(outPos);
  }

  /* At the emergency entrance the canopy leaves too little room to
     look over a tall ambulance. Slide along the facade instead. Keep
     the chosen side until clear, even while crossing the door centre. */
  var bayBlend = 0, baySide = 0;
  function parkingView(pos, outPos) {
    var ps = RC.player && RC.player.state;
    var mesh = ps && ps.mode === 'driving' && ps.car && ps.car.mesh;
    bayBlend = 0;
    if (mesh && mesh.name === 'ambulance' &&
        !(RC.ambulanceJobs && /^(unload|wheel)$/.test(RC.ambulanceJobs.state.phase))) {
      var hospital = RC.data.pois.hospital.building;
      var x = pos.x - hospital.x, gap = pos.z - (hospital.z + 25);
      if (gap > 0 && gap < 8.5 && Math.abs(x) < 30) {
        var t = clamp((8.5 - gap) / 5, 0, 1) * clamp((30 - Math.abs(x)) / 3, 0, 1) *
          clamp((-Math.cos(camAngle) - 0.35) / 0.5, 0, 1);
        bayBlend = t * t * (3 - 2 * t);
        if (bayBlend) {
          if (!baySide) baySide = x > 0 ? -1 : 1;
          var arc = bayBlend * Math.PI / 2;
          var reach = 7 + 1.5 * clamp((1 - camera.aspect) * 2, 0, 1);
          outPos.x = pos.x + (outPos.x - pos.x) * Math.cos(arc) + baySide * reach * Math.sin(arc);
          outPos.y += (pos.y + 4.8 - outPos.y) * bayBlend;
          outPos.z = pos.z - Math.min(gap - 0.5, (pos.z - outPos.z) * Math.cos(arc) + 0.8 * bayBlend);
          return;
        }
      }
    }
    baySide = 0;
  }

  function placeChase(carState, outPos) {
    var d = curDist * (1 - OVER_CLOSER * overCar);
    outPos.set(
      carState.pos.x + Math.sin(camAngle + doorSwing) * d,
      carState.pos.y + chaseHeight() + OVER_RISE * overCar,
      carState.pos.z + Math.cos(camAngle + doorSwing) * d
    );
    if (!(!onFoot() && denRoom(carState.pos, 0))) parkingView(carState.pos, outPos);
  }

  /* Pose the arms from input, independent of the previous camera blend. */
  function aimRotation() {
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(
      aiming ? aimPitch : lookPitch, aiming ? aimYaw : camAngle, 0, 'YXZ'));
  }

  /* the field of view of the scope in his hands, or 0 */
  function scope() {
    var gun = longGun();
    return gun && gun.scope || 0;
  }

  function longGun() {
    var guns = RC.extraWeapons, held = RC.combatInput && RC.combatInput.heavy;
    return guns && held && onFoot() && guns.GUNS[held] || null;
  }

  var sightOffset = new THREE.Vector3();
  function eye(carState) {
    var pose = onFoot() && RC.player.crouch();
    if (pose && pose.active) return pose.head(new THREE.Vector3());
    var point = carState.pos.clone();
    point.y += 1.6;
    return point;
  }

  function aimTarget(carState, outPos, outLook, closeView) {
    var gun = RC.player && RC.player.heldPistol;
    var sights = gun && gun.userData.sights;
    var rotation = aimRotation();
    var direction = new THREE.Vector3(0, 0, -1).applyQuaternion(rotation);
    /* Settings edits the same object while paused. Keep the reference
       until release so resuming a held aim uses the new view. */
    if (aiming && !aimSettings && RC.save) aimSettings = RC.save.load();
    if (!aiming) aimSettings = null;
    /* a scope is looked through, whatever view Settings asks for */
    if (aiming && scope()) {
      sightOffset.copy(eye(carState)).sub(carState.pos).addScaledVector(direction, 0.22);
    } else if (aiming && !closeView && onFoot() && aimSettings && aimSettings.aimView === 'shoulder') {
      var offset = eye(carState).sub(carState.pos);
      var left = offset.dot(new THREE.Vector3(1, 0, 0).applyQuaternion(rotation));
      var shoulder = 0.54 + clamp(left * 2.8, -1.08, 0);
      sightOffset.set(shoulder, 0.09, 1.42).applyQuaternion(rotation);
      sightOffset.add(offset);
      var top = RC.homes && RC.homes.ceiling();
      if (top != null) sightOffset.y = Math.min(sightOffset.y, top - carState.pos.y - 0.18);
    } else if (aiming && sights && gun.userData.sighted) {
      sights.rear.getWorldPosition(outPos);
      sights.front.getWorldPosition(direction).sub(outPos).normalize();
      /* Leave daylight between the front post and the centre pixel. */
      sightOffset.copy(outPos).sub(carState.pos).addScaledVector(direction, -0.27)
        .add(new THREE.Vector3(0, longGun() ? 0.045 : 0.018, 0).applyQuaternion(rotation));
    } else if (aiming) {
      sightOffset.copy(eye(carState)).sub(carState.pos).addScaledVector(direction, 0.22);
    }
    outPos.copy(carState.pos).add(sightOffset);
    outLook.copy(outPos).addScaledVector(direction, 10);
  }

  // Interiors batch a whole floor by material, and a broken house keeps
  // thousands of triangles in one mesh. Test sight rays against local bounds
  // for runs of nearby triangles in each. CHUNK indices (a multiple of 3:
  // whole triangles) per box: small enough that a short camera ray crosses
  // few boxes, large enough that the box tests stay cheap.
  var CHUNK = 96;
  var chunks = new WeakMap(), localRay = new THREE.Ray(), inverse = new THREE.Matrix4();
  function bounds(g) {
    var p = g.attributes.position, known = chunks.get(g);
    /* measured again once its corners have moved */
    var index = g.index, count = (index || p).count, edit = p.version + (index ? index.version : 0);
    if (known && known.p === p && known.index === index && known.edit === edit) return known.list;
    var v = new THREE.Vector3(), list = [];
    for (var start = 0; start < count; start += CHUNK) {
      var box = new THREE.Box3(), end = Math.min(count, start + CHUNK);
      for (var i = start; i < end; i++) {
        box.expandByPoint(v.fromBufferAttribute(p, index ? index.getX(i) : i));
      }
      list.push({ box: box, start: start, count: end - start });
    }
    chunks.set(g, { p: p, index: index, edit: edit, list: list });
    return list;
  }

  /* Ray.intersectsBox tests the infinite ray, but the camera rays are
     short segments: a chunk box far past raycaster.far would pay for
     triangles whose hits are discarded anyway. Test the box against
     the segment [near, far] instead (slab method with a window).
     Local distances scale by the mesh's world scale, so the window is
     widened by the extreme column lengths: conservative, never a
     missed hit. */
  function segmentHitsBox(ray, box, near, far) {
    var o = ray.origin, d = ray.direction, lo = box.min, hi = box.max;
    var tmin = near, tmax = far, t1, t2, swap;
    if (d.x !== 0) {
      t1 = (lo.x - o.x) / d.x; t2 = (hi.x - o.x) / d.x;
      if (t1 > t2) { swap = t1; t1 = t2; t2 = swap; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return false;
    } else if (o.x < lo.x || o.x > hi.x) return false;
    if (d.y !== 0) {
      t1 = (lo.y - o.y) / d.y; t2 = (hi.y - o.y) / d.y;
      if (t1 > t2) { swap = t1; t1 = t2; t2 = swap; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return false;
    } else if (o.y < lo.y || o.y > hi.y) return false;
    if (d.z !== 0) {
      t1 = (lo.z - o.z) / d.z; t2 = (hi.z - o.z) / d.z;
      if (t1 > t2) { swap = t1; t1 = t2; t2 = swap; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return false;
    } else if (o.z < lo.z || o.z > hi.z) return false;
    return true;
  }

  function castNear(o, hits, caster) {
    var by = caster || raycaster;
    if (!o.isMesh) return;
    var g = o.geometry, range = g.drawRange;
    if (g.attributes.position.count < 3000 || range.count !== Infinity ||
        o.isSkinnedMesh || o.isInstancedMesh) {
      by.intersectObject(o, false, hits);
      return;
    }
    var list = bounds(g);
    var e = o.matrixWorld.elements;
    var sx = Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]);
    var sy = Math.sqrt(e[4] * e[4] + e[5] * e[5] + e[6] * e[6]);
    var sz = Math.sqrt(e[8] * e[8] + e[9] * e[9] + e[10] * e[10]);
    var sMin = Math.min(sx, sy, sz), sMax = Math.max(sx, sy, sz);
    if (!(sMin > 0)) sMin = sMax > 0 ? sMax : 1;
    if (!(sMax > 0)) sMax = 1;
    inverse.copy(o.matrixWorld).invert();
    localRay.copy(by.ray).applyMatrix4(inverse);
    var near = by.near / sMax, far = by.far / sMin;
    // Limit the stock triangle test without changing the rendered mesh.
    try {
      for (var i = 0; i < list.length; i++) {
        if (!segmentHitsBox(localRay, list[i].box, near, far)) continue;
        g.drawRange = list[i];
        o.raycast(by, hits);
      }
    } finally { g.drawRange = range; }
  }

  /* as raycaster.intersectObjects(list, false), nearest first */
  function meshHits(list, caster) {
    var hits = [];
    for (var i = 0; i < list.length; i++) castNear(list[i], hits, caster);
    return hits.sort(function (a, b) { return a.distance - b.distance; });
  }

  function stairHits(home) {
    var hits = [];
    function cast(o) { castNear(o, hits); }
    home.shell.traverseVisible(cast);
    if (home.inside) home.inside.traverseVisible(cast);
    return hits;
  }

  /* Keep the eye on the player's side of nearby walls. */
  function aimCollide(carState, outPos, outLook, closeView) {
    var from = eye(carState);
    // The hunched head itself can overhang a thin wall.
    if (onFoot() && RC.player.crouch().active) {
      from.x = carState.pos.x;
      from.z = carState.pos.z;
    }
    var stair = indoors() && RC.homes.stairAt(carState.pos.x, carState.pos.z);
    // Retract along the sights when the eye crowds a pane. Pulling back
    // toward a fixed standing height leaves the raised hands above the eye.
    var gun = RC.player && RC.player.heldPistol;
    if (stair && aiming && gun && gun.userData.sighted && (closeView || aimSettings && aimSettings.aimView === 'first')) {
      var axis = outLook.clone().sub(outPos).normalize();
      var reach = outPos.clone().sub(from).dot(axis);
      if (reach > 0) from.copy(outPos).addScaledVector(axis, -reach);
    }
    var ray = outPos.clone().sub(from);
    var len = ray.length();
    if (!len || !raycaster) return;
    ray.normalize();
    var plane = Math.hypot(ray.x, ray.z);
    var best = RC.homes && plane ? RC.homes.cameraRoom(from, ray.x, ray.z,
      len * plane + 0.15) / plane : Infinity;
    raycaster.set(from, ray);
    raycaster.near = 0;
    raycaster.far = len + 0.15;
    var hits = stair ? stairHits(RC.homes.active) :
      meshHits(rayCandidates || []);
    var extra = [];
    if (RC.car && RC.car.mesh && RC.car.mesh.visible) extra.push(RC.car.mesh);
    var ps = RC.player && RC.player.state;
    if (ps && ps.car && ps.car.mesh && ps.car.mesh.visible) extra.push(ps.car.mesh);
    if (!stair && extra.length) hits = hits.concat(raycaster.intersectObjects(extra, true));
    for (var i = 0; i < hits.length; i++) {
      var own = false;
      for (var p = hits[i].object; p; p = p.parent) {
        if (p.userData && p.userData.ownPlayer) { own = true; break; }
      }
      if (!own) best = Math.min(best, hits[i].distance);
    }
    var shift = Math.max(0, best - 0.15) - len;
    if (shift < 0) {
      outPos.addScaledVector(ray, shift);
      outLook.addScaledVector(ray, shift);
    }
    /* true: nose to a wall, the eye has been pushed back into his head */
    return shift < 0 && (onFoot() && RC.player.crouch().active || len + shift < (len > 1 ? 0.48 : 0.12));
  }

  // When the wall leaves no space behind the player, line up with
  // the sights before hiding the body. A shoulder eye pushed straight
  // into the head can otherwise end up below the raised pistol.
  /* free metres from a point indoors, up to 2 */
  function freeFrom(from, dir, up, stair) {
    var at = from.clone().setY(from.y + up);
    var room = RC.homes.cameraRoom(at, dir.x, dir.z, 2);
    raycaster.set(at, dir);
    raycaster.near = 0;
    raycaster.far = 2;
    var hits = stair ? stairHits(RC.homes.active) : meshHits(rayCandidates || []);
    hits.forEach(function (hit) { room = Math.min(room, hit.distance); });
    return room;
  }

  /* On the stairs a wall or the rail is always close, too close to step
     back from. The view stays over his shoulder, narrower and higher,
     inside the well, and what stands behind him is left out of the
     picture. Sets cut; false where that would show the outdoors. */
  var stairPose = null;    /* the last one found: many sight lines to try */
  function stairShoulder(carState, outPos, outLook) {
    var direction = new THREE.Vector3(0, 0, -1).applyQuaternion(aimRotation());
    var from = eye(carState);
    var key = [from.x, from.y, from.z, direction.x, direction.y, direction.z, camera.aspect]
      .map(function (n) { return Math.round(n * 100); }).join();
    if (!stairPose || stairPose.key !== key) stairPose = findStairPose(from, direction, key);
    if (!stairPose.at) return false;
    outPos.copy(stairPose.at);
    outLook.copy(outPos).addScaledVector(direction, 10);
    cut = stairPose.near;
    return true;
  }

  /* further back first, then nearer the middle of the well, then over the
     other shoulder */
  function findStairPose(from, direction, key) {
    var ahead = direction.clone().setY(0).normalize();
    var back = ahead.clone().negate();
    var right = new THREE.Vector3(-ahead.z, 0, ahead.x);
    function free(dir, up) { return freeFrom(from, dir, up, true); }
    /* an upright phone shows little to the sides */
    var wide = 0.7 * 1.3 * Math.tan(VIEW_FOV * Math.PI / 360) * camera.aspect;
    var side = Math.min(0.42, wide, Math.max(0, free(right, 0) - 0.1));
    /* under the floor or flight overhead */
    var rise = clamp(free(new THREE.Vector3(0, 1, 0), 0) - 0.12, 0, 0.45);
    var room = Math.min(free(back, 0), free(back, 0.22));
    var other = Math.min(0.42, wide, Math.max(0, free(right.clone().negate(), 0) - 0.1));
    var tries = [[1.3, side], [1, side], [1.3, 0.4 * side], [1, 0.4 * side],
      [1.3, -other], [1, -other], [0.75, side], [0.75, 0.4 * side], [0.75, -other]];
    /* metres the sight line runs from a point before something stops it */
    function sight(point, skip) {
      raycaster.set(point.clone().addScaledVector(direction, skip), direction);
      raycaster.near = 0;
      raycaster.far = 8 - skip;
      var hits = stairHits(RC.homes.active);
      return hits.length ? hits[0].distance + skip : 8;
    }
    var seen = sight(from, 0), blind = null;
    /* lower down where, from higher up, the floor overhead would hang across
       the crosshair */
    var rises = [rise, rise / 2, 0];
    for (var r = 0; r < rises.length; r++) {
      for (var i = 0; i < tries.length; i++) {
        var at = from.clone().addScaledVector(right, tries[i][1])
          .addScaledVector(direction, -tries[i][0]);
        at.y += rises[r];
        var to = at.clone().addScaledVector(direction, 10);
        var near = nearCut(from.clone().sub(at).dot(direction), room);
        if (!enclosed(at, to, near, STAIR_ACROSS, STAIR_UP)) continue;
        if (sight(at, near) - tries[i][0] >= seen - 0.4) return { key: key, at: at, near: near };
        blind = blind || { key: key, at: at, near: near };
      }
    }
    return blind || { key: key, at: null };
  }

  /* Indoors with a wall close behind, the shoulder view keeps its place
     and sees through that wall: everything nearer than the space he
     stands in is left out of the picture, and he stays whole. */
  function cutaway(carState, outPos, outLook) {
    var forward = outLook.clone().sub(outPos).normalize();
    var from = eye(carState);
    var depth = from.clone().sub(outPos).dot(forward);
    var back = forward.clone().setY(0).normalize().negate();
    var right = new THREE.Vector3(back.z, 0, -back.x);
    var shoulder = outPos.clone().sub(from).dot(right);
    var stair = RC.homes.stairAt(carState.pos.x, carState.pos.z);
    function free(dir, up) { return freeFrom(from, dir, up, stair); }
    /* Seeing through the back wall also takes the near ends of the side
       walls out of the picture, and the outdoors would show there. */
    if (!wideEnough(shoulder, free(right, 0), free(right.clone().negate(), 0))) return 0;
    /* at the eye and over the head: a beam there would hide his face */
    var near = nearCut(depth, Math.min(free(back, 0), free(back, 0.22)));
    return enclosed(outPos, outLook, near) ? near : 0;
  }

  /* Looking out through the cut, every side of the picture must still end
     on the house: one sight line that leaves it would show the outdoors. */
  var probe = null;
  var ACROSS = [-0.95, -0.6, 0.6, 0.95], UP = [0, 0.4];
  /* from the stairs the gaps are narrow: out to the very edges, and down */
  var STAIR_ACROSS = [-0.99, -0.85, -0.6, 0.6, 0.85, 0.99], STAIR_UP = [-0.6, 0, 0.45, 0.9];
  function enclosed(pos, target, near, across, heights) {
    if (!probe) probe = camera.clone();
    if (probe.aspect !== camera.aspect || probe.fov !== camera.fov) {
      probe.aspect = camera.aspect;
      probe.fov = camera.fov;
      probe.updateProjectionMatrix();
    }
    probe.position.copy(pos);
    probe.lookAt(target);
    probe.updateMatrixWorld();
    var ahead = probe.getWorldDirection(new THREE.Vector3());
    return (across || ACROSS).every(function (x) {
      return (heights || UP).every(function (y) {
        raycaster.setFromCamera({ x: x, y: y }, probe);
        /* the cut is a flat plane: further along a slanting sight line */
        raycaster.near = near / raycaster.ray.direction.dot(ahead);
        raycaster.far = 30;
        return stairHits(RC.homes.active).length > 0;
      });
    });
  }

  /* shoulder: the camera's offset to his right; right, left: free beside him */
  function wideEnough(shoulder, right, left) {
    var toward = shoulder < 0 ? left : right, away = shoulder < 0 ? right : left;
    var off = Math.abs(shoulder);
    return toward - off >= 0.7 && away + off >= 1;
  }

  /* depth: eye ahead of the camera; room: free space behind the eye. His
     back is within 0.3 m of the eye and must stay in the picture. */
  function nearCut(depth, room) {
    return Math.max(0, depth - clamp(room - 0.04, 0.3, 0.6));
  }

  function placeAim(carState, outPos, outLook) {
    cut = 0;
    aimTarget(carState, outPos, outLook);
    if (aiming && onFoot() && indoors() && !RC.player.crouch().active &&
        aimSettings && aimSettings.aimView === 'shoulder') {
      if (RC.homes.stairAt(carState.pos.x, carState.pos.z)) {
        if (stairShoulder(carState, outPos, outLook)) return false;
        aimTarget(carState, outPos, outLook);
      }
      var far = outPos.clone(), farLook = outLook.clone();
      if (!aimCollide(carState, outPos, outLook)) return false;
      cut = cutaway(carState, far, farLook);
      if (cut) {
        outPos.copy(far);
        outLook.copy(farLook);
        return false;
      }
      aimTarget(carState, outPos, outLook);
    }
    var crowded = aimCollide(carState, outPos, outLook) && onFoot();
    if (crowded && aimSettings && aimSettings.aimView === 'shoulder') {
      aimTarget(carState, outPos, outLook, true);
      aimCollide(carState, outPos, outLook, true);
    }
    return crowded;
  }

  /* Walking to one side, the view comes round after him by this much,
     unless the player is turning it themselves. */
  function trail(angle) {
    if (dragPointer === null && footYaw !== null && performance.now() - lookedAt > TRAIL_WAIT) {
      footYaw += angle;
    }
  }

  /* a view that borrows the camera for a while, as over a shoulder, keeps
     the way round the car as it is until it lets go */
  var holding = false;
  function hold(on) {
    holding = !!on;
    if (!holding) lookedAt = performance.now();
  }

  function snap(carState) {
    if (!camera || !carState || !carState.pos) return;
    lookYaw = 0;
    lookPitch = 0;
    footYaw = null;
    camAngle = null;
    overCar = 0;
    stairGlide = 0;
    camera.up.set(0, 1, 0);
    var p = new THREE.Vector3();
    var l = new THREE.Vector3();
    if (carState.aim) {
      /* straight to the aim pose (probes, round starts) */
      aiming = true;
      aimYaw = carState.heading;
      aimPitch = 0;
      aimBlend = 1;
      placeAim(carState, p, l);
      camera.position.copy(p);
      look.copy(l);
      camera.lookAt(look);
      return;
    }
    aiming = false;
    aimBlend = 0;
    /* a snap takes the chosen distance at once, without a glide */
    if (userDist !== null && RC.carOrbit) zoomDist = chosenDist();
    if (mode === 'cockpit') {
      cockpitTarget(carState, p, l);
    } else {
      camAngle = carState.heading;
      refreshCandidates(carState.pos, CANDIDATE_INTERVAL);
      curDist = onFoot() ? obstacleLimitedDistance(carState, camAngle) : clearDistance(carState, camAngle);
      placeChase(carState, p);
      chaseLookTarget(carState, l);
      clearAircraftView(carState, p, l);
    }
    camera.position.copy(p);
    look.copy(l);
    lookOff.set(l.x - carState.pos.x, l.y - carState.pos.y, l.z - carState.pos.z);
    if (indoors() && !aiming && aimBlend === 0) upstairsView(carState);
    fitView();
    camera.lookAt(look);
  }

  function update(dt, carState) {
    if (!camera || !carState || !carState.pos) return;
    /* While the workshop camera holds the view it saves this camera's pose
       and puts it back on leaving (js/workshop-camera.js), so every pose
       computed here is discarded. Skip the work until the visit ends; the
       car waits in the bay, so the view resumes exactly as it was saved. */
    if (RC.workshopCamera && RC.workshopCamera.outside && RC.workshopCamera.outside()) return;
    if (zoomDirty) persist(false);   /* a wheeled-in distance, written at most often */
    var previousEye = camera.position.y, previousLook = look.y;
    var previousX = camera.position.x, previousZ = camera.position.z;
    if (carState.guarding) footYaw = carState.heading;
    var wasAiming = aiming;
    aiming = !!carState.aim;
    /* In a tank the view keeps its world direction while the hull pivots
       under it: the hull's turn is taken back out of the drag offset, so
       the mouse alone lays the gun. */
    if (inTank() && RC.carOrbit) {
      if (tankHeading !== null) lookYaw = RC.carOrbit.turn(lookYaw, carState.heading - tankHeading);
      tankHeading = carState.heading;
    } else {
      tankHeading = null;
    }
    if (aiming && !wasAiming) {
      /* entering aim: the aim starts along the current view direction */
      aimYaw = camAngle === null ? carState.heading : camAngle;
      /* also where the camera has stood aside from a cupboard */
      if (onFoot() && indoors()) {
        aimYaw += doorSwing;
        doorSwing = 0;
      }
      aimPitch = lookPitch;
    }
    /* no recenter while aiming: the drag turns the aim and it holds */
    if (!aiming) recenter(dt);
    else {
      /* the chase view waits behind the aim: letting go does not swing the
         view, and aiming again starts where he looks */
      camAngle = aimYaw;
      if (onFoot()) footYaw = aimYaw;
      lookYaw = 0;
      lookPitch = aimPitch;
    }
    camera.up.set(0, 1, 0);
    var p = new THREE.Vector3();
    var l = new THREE.Vector3();
    if (mode === 'cockpit' && !aiming) {
      cockpitTarget(carState, p, l);
      camera.position.copy(p);            /* rigid to the car */
      look.copy(l);
      aimBlend = 0;
    } else {
      /* the chosen distance glides to a new value, so that even the
         small steps of a trackpad arrive smoothly */
      if (inCar() && RC.carOrbit) {
        var zWant = chosenDist();
        if (userDist === null) zoomDist = zWant;
        zoomDist += (zWant - zoomDist) * (1 - Math.exp(-dt * ZOOM_EASE));
      }
      chasePosition(carState, dt, p);
      chaseLookTarget(carState, l);
      var aircraftBlocked = clearAircraftView(carState, p, l);
      /* Ease the look OFFSET from the car, not the world-space point: a
         world-space ease trails a moving target by speed/LOOK_EASE metres,
         which aimed the camera lower the faster you drove. The offset has
         no speed term, so the aim holds at any speed and still smooths
         turns. */
      var k2 = aircraftBlocked ? 1 : 1 - Math.exp(-dt * LOOK_EASE);
      lookOff.x += ((l.x - carState.pos.x) - lookOff.x) * k2;
      lookOff.y += ((l.y - carState.pos.y) - lookOff.y) * k2;
      lookOff.z += ((l.z - carState.pos.z) - lookOff.z) * k2;
      look.set(carState.pos.x + lookOff.x,
               carState.pos.y + lookOff.y,
               carState.pos.z + lookOff.z);
      if (!aiming && aimBlend === 0) {
        camera.position.copy(p);   /* absolute pose: fixed distance, smoothed angle */
      }
    }
    var crowded = false;
    if (aiming || aimBlend > 0) {
      /* glide between the chase pose and the sight view
         so entering and leaving aim never cuts */
      crowded = placeAim(carState, aimP, aimL);
      aimBlend = clamp(aimBlend + (aiming ? 1 : -1) * dt * AIM_BLEND_RATE, 0, 1);
      var blend = aimBlend * aimBlend * (3 - 2 * aimBlend);
      camera.position.lerpVectors(p, aimP, blend);
      look.lerp(aimL, blend);
      /* Pass above the head during the last metre of the glide. */
      var remaining = camera.position.distanceTo(aimP);
      var lift = clamp(remaining / 0.32, 0, 1) * clamp((1.3 - remaining) / 0.9, 0, 1);
      var rise = Math.max(0, carState.pos.y + 1.98 - camera.position.y) * lift * Math.min(1, blend * 3);
      camera.position.y += rise;
      look.y += rise;
    }
    /* rather no body in the picture than his own face from inside */
    var near = aimBlend > 0.5 && cut > nearPlane ? cut : nearPlane;
    /* a long gun's stock is at his cheek: cut away what is that close, without slicing the sleeve */
    if (aimBlend > 0.5 && longGun() && !scope() && aimSettings && aimSettings.aimView === 'first') {
      near = Math.max(near, 0.25);
    }
    if (camera.near !== near) {
      camera.near = near;
      camera.updateProjectionMatrix();
    }
    if (RC.player && RC.player.hideBody) RC.player.hideBody((crowded || aiming && scope()) && aimBlend > 0.5);
    var pistol = RC.player && RC.player.heldPistol;
    if (pistol && pistol.userData.showWrist) pistol.userData.showWrist(crowded && aimBlend > 0.5);
    if (indoors() && !aiming && aimBlend === 0) {
      upstairsView(carState);
      // The landing and the stairwell have different safe chase distances.
      // Ease their vertical framing without moving sideways through a wall.
      var onStair = RC.homes.stairAt(carState.pos.x, carState.pos.z);
      /* the view of a flight stands closer than the one on the floor:
         glide there and back, rather than cut */
      stairGlide = onStair ? 0.5 : Math.max(0, stairGlide - dt);
      if (stairGlide > 0) {
        var glide = 1 - Math.exp(-10 * dt);
        camera.position.x = previousX + (camera.position.x - previousX) * glide;
        camera.position.z = previousZ + (camera.position.z - previousZ) * glide;
      }
      if (onStair) {
        var follow = 1 - Math.exp(-14 * dt);
        camera.position.y = previousEye + (camera.position.y - previousEye) * follow;
        look.y = previousLook + (look.y - previousLook) * follow;
        var ceiling = RC.homes.ceiling();
        if (ceiling !== null) camera.position.y = Math.min(camera.position.y, ceiling - 0.15);
      }
    }
    if (mode !== 'cockpit' && !aiming && aimBlend === 0) underFloor(carState, dt);
    if (onFoot() && RC.hospitalFloors && RC.hospitalFloors.active) wardView(carState, dt);
    else wardBearing = null;
    fitView();
    camera.lookAt(look);
    if (jolt > 0.01) {
      jolt *= Math.exp(-3.2 * dt);
      var t = performance.now() / 1000;
      camera.rotateZ(0.03 * jolt * Math.sin(t * 37));
      camera.rotateX(0.022 * jolt * Math.sin(t * 53 + 1));
      camera.rotateY(0.018 * jolt * Math.sin(t * 29 + 2));
    }
  }

  var stairGlide = 0;        /* s left of the glide off a flight */

  /* 0..1: a blow to the view, as of an explosion; it dies away */
  var jolt = 0;
  function shake(k) { jolt = Math.min(1, Math.max(jolt, k || 0)); }

  /* Driven or walked into a broken house, the eye comes down under its
     upper floor, or it sees nothing but that floor. */
  var lowered = 0;           /* m taken off the eye's height */
  function underFloor(carState, dt) {
    var damage = RC.buildingDamage, pos = carState.pos, drop = 0;
    if (!indoors() && damage && damage.ceilingAt) {
      var ceiling = damage.ceilingAt(pos.x, pos.z);
      /* just past it, the camera behind him can still be inside */
      if (ceiling === null) ceiling = damage.ceilingAt(camera.position.x, camera.position.z);
      if (ceiling !== null && pos.y < ceiling) {
        drop = Math.max(0, camera.position.y - (ceiling - 0.35));
        /* and it stays on his side of the walls that stand */
        var eye = camera.position, dx = eye.x - pos.x, dz = eye.z - pos.z;
        var length = Math.hypot(dx, dz), t = damage.sightAt(pos.x, pos.z, eye.x, eye.z);
        if (t < 1 && length) {
          /* a hand short of the wall */
          var keep = Math.max(0.05, t - 0.25 / length);
          eye.x = pos.x + dx * keep;
          eye.z = pos.z + dz * keep;
        }
      }
    }
    /* down at once, so no frame shows the floor; back up gently */
    lowered = drop >= lowered ? drop : lowered + (drop - lowered) * (1 - Math.exp(-4 * dt));
    camera.position.y -= lowered;
  }

  /* Behind the hospital's reception the eye stays close, on his side of
     walls, treads and ceilings. */
  var WARD_ROOM = 1.3;     /* m clear behind him before the view stands aside */
  var WARD_HEAD = 0.95;    /* m it keeps from his head, going up if it must */
  var WARD_TURN = 8;       /* rad/s it moves from one side of a jamb to the other */
  var wardBearing = null;  /* of the view itself; he walks by camAngle */
  function wardView(carState, dt) {
    var head = carState.pos.clone();
    head.y += 1.55;
    if (!aiming && aimBlend === 0) {
      var back = camera.position.clone().sub(look).normalize();
      var up = new THREE.Vector3(0, 1, 0);
      var room = function (off) {
        var eye = back.clone().applyAxisAngle(up, off).multiplyScalar(3).add(head);
        RC.hospitalFloors.view(head, eye);
        return eye.distanceTo(head);
      };
      /* the nearest clear bearing, on the side it is on unless the other is
         much nearer; he walks on the way the view was left */
      var want = 0;
      if (room(0) < WARD_ROOM) {
        var side = wardBearing !== null && angleDiff(wardBearing, Math.atan2(back.x, back.z)) < 0 ? -1 : 1, here = Infinity, there = Infinity;
        for (var off = 0.1; off <= Math.PI && here === Infinity; off += 0.1) {
          if (room(side * off) >= WARD_ROOM) here = off;
          else if (there === Infinity && room(-side * off) >= WARD_ROOM) there = off;
        }
        if (there < here - 0.4) want = -side * there;
        else if (here < Infinity) want = side * here;
      }
      /* in world bearings, so that at the edge of a jamb it stays put while
         he goes on turning */
      var base = Math.atan2(back.x, back.z);
      if (wardBearing === null) wardBearing = base;
      wardBearing += clamp(angleDiff(base + want, wardBearing), -WARD_TURN * dt, WARD_TURN * dt);
      back.applyAxisAngle(up, angleDiff(wardBearing, base));
      camera.position.copy(head).addScaledVector(back, 3);
      look.copy(head).addScaledVector(back, -1.5);
    } else wardBearing = null;
    RC.hospitalFloors.view(head, camera.position);
    if (aiming || aimBlend > 0) return;
    /* crossing a jamb: over his head rather than into it */
    var flat = Math.hypot(camera.position.x - head.x, camera.position.z - head.z);
    if (flat < WARD_HEAD) {
      camera.position.y = Math.max(camera.position.y,
        head.y + Math.min(0.7, Math.sqrt(WARD_HEAD * WARD_HEAD - flat * flat)));
    }
  }

  /* never through a floor: in the stair well on a flight, and under the
     ceiling of an upper room */
  function upstairsView(carState) {
    var stair = RC.homes.stairView(carState.heading);
    if (stair) {
      camera.position.copy(stair.eye);
      look.copy(stair.look);
      return;
    }
    var top = RC.homes.ceiling();
    if (top !== null) camera.position.y = Math.min(camera.position.y, top - 0.15);
  }

  function look_() {
    var dragging = dragPointer !== null;
    return { yaw: lookYaw, pitch: lookPitch, dragging: dragging, mode: mode,
      manual: dragging || performance.now() - lookedAt < 80,
      aiming: aiming, worldYaw: aiming ? aimYaw : camAngle,
      moveYaw: footYaw === null ? camAngle : footYaw,
      dist: curDist, chosen: userDist,
      /* how far the view stands aside from that, clear of posts and cupboards */
      swing: onFoot() ? doorSwing : 0 };
  }

  var api = {
    meshHits: meshHits,
    init: init,
    freeShare: freeShare,
    update: update,
    shake: shake,
    snap: snap,
    trail: trail,
    nearCut: nearCut,
    wideEnough: wideEnough,
    cancelDrag: cancelDrag,
    hold: hold,
    releaseMouse: releaseMouse,
    freesMouse: freesMouse,
    keepsMouse: function () { return mouseKept; },
    takingPress: function () { return takingPress; },
    steady: function (on) { steady = !!on; },
    setMode: setMode,
    getMode: getMode,
    toggleDistance: toggleEnds,
    zoom: zoomBy,
    distance: function () { return userDist; },
    look: look_,
    flightLook: flightLook,
    leaveAircraft: leaveAircraft,
    aimRotation: aimRotation,
    camera: null
  };
  return api;
})();
