/* Real Car — js/drive-by.js: shooting from the wheel. Holding the right
 * button brings the view to the driver's window with a pistol or compact
 * SMG in the left hand; the left button then fires through js/weapons.js
 * while the keys go on driving. Q changes between the two he owns.
 *
 * On a phone one compact button does the same in the on-foot Aim slot,
 * which is free in a car: hold it to lean out (the right mouse button's
 * hold), tap it to switch gun (the weapon button's tap), and drag the
 * road view with another finger to lay the aim. The Fire button already
 * shoots through here while the aim is up, so steering and shooting stay
 * on separate fingers.
 *
 * The aim is a direction in the world, so it stays put as the car turns.
 * The shoulder view is laid over whatever js/camera.js draws and taken off
 * again before it next works, so letting go eases back to that view. The
 * driver's window rolls down with the aim (js/models/vehicle-glass.js) and
 * shuts as it ends.
 *
 * RC.driveBy = {
 *   active                 the button is held and he may shoot
 *   blend                  0 the usual view .. 1 at the window
 *   weapon()               'pistol', 'smg' or null
 *   kick()                 a round was fired: the barrel jumps
 *   recoil                 rad it is still up, for whoever poses the gun
 *   aim()                  unit vector, or null when not aiming
 *   hand()                 where the gun hand goes (world), or null; kept
 *                          while the view eases back, so the arm retracts
 *   pose()                 { blend, turn, recoil } for the seated pose, or
 *                          null when the view is fully back
 *   gun()                  the gun in that hand, or null
 *   model(id), lay(gun, at, dir, up), rise(up, id), settle(up, dt)
 *                          the gun and its jump, for a friend's (lan/drive-by.js)
 *   muzzle(v)              the barrel's mouth (world), or null
 *   shot()                 { weapon, from, window, aim, obstructed, car } or null;
 *                          obstructed: their own car is in the way
 * } */
window.RC = window.RC || {};
RC.driveBy = (function () {
  'use strict';

  var TURN = 0.0026, TILT = 0.0024, LOW = -0.6, HIGH = 0.5;
  var EASE = 0.2;                  /* s to the window and back */
  /* rad the barrel jumps per round; a burst climbs no further than MOST */
  var KICK = { pistol: 0.3, smg: 0.09 }, MOST = 0.4;
  var FLAME = { pistol: 0.34, smg: 0.28 };  /* m across */
  var SETTLE = 0.1;                /* s in which a third of it is left */
  var SHOVE = 0.2;                 /* m back along the barrel per rad */
  var REACH = 0.26;                /* m the hand is out past the window */
  var WALL_ROOM = 0.15;            /* of the way to the eye, kept off a wall */
  var OVER_ROOF = 0.8;             /* m above the window that clears the roof */
  var ABOVE_GROUND = 0.35;         /* m the eye keeps over a bank or a slope */
  var MOVE = 10;                   /* of the way to a clear arm position, a second */
  var DRAW_IN = 6;                 /* s^-1, the arm pulled in or put out again */
  var INSIDE = { out: -0.08, up: -0.12 }, DRAWN = 0.05;   /* m, the arm drawn in */

  var held = false, active = false, blend = 0, yaw = 0, pitch = 0;
  var chosen = 'pistol', guns = {}, gun = null, reticle = null;
  var base = null, laid = false;   /* the camera as camera.js left it */
  var spot = null, window_ = null;
  /* the arm beside the car's own frame: where it is moved to, how far it is
     drawn in, and whether any position lets the round out */
  var move = { out: 0, up: 0 }, drawn = 0, obstructed = false;
  /* touch: the compact aim button, its press, and the fingers laying the aim */
  var aimBtn = null, pressId = null, pressTimer = 0, committed = false, pressing = false;
  var touchAim = {}, wasMay = false, coarseMql = null;
  var recoil = 0, unseen = false;  /* a kick not drawn yet */
  var glassCar = null, rolled = 0;   /* the car whose window is rolled down, and to where */

  function usable() {
    var w = RC.weapons, list = [];
    if (!w || !w.state.equipped) return list;
    if (!w.state.dropped) list.push('pistol');
    if (w.carried('smg')) list.push('smg');
    return list;
  }

  function weapon() {
    var list = usable();
    return list.indexOf(chosen) >= 0 ? chosen : list[0] || null;
  }

  function carMesh() {
    var car = RC.player.state.car;
    if (!car || car.kind === 'motorbike') return null;
    return car.kind === 'own' ? RC.car.exposedCabin() : car.mesh;
  }

  function may() {
    var ps = RC.player && RC.player.state;
    return !!ps && ps.mode === 'driving' && RC.app.getState() === 'play' && !RC.player.down &&
      !(RC.flight && RC.flight.active()) && !(RC.arrest && RC.arrest.active) &&
      !!RC.weapons && RC.weapons.canAct() && !!weapon() && !!carMesh();
  }

  /* the same rule the other touch controls follow (player.js, input.js) */
  function isTouch() {
    if (typeof window === 'undefined') return false;
    if (window.innerWidth < 761) return true;
    if (typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) > 0) return true;
    if (window.matchMedia) {
      try {
        if (!coarseMql) coarseMql = window.matchMedia('(pointer: coarse)');
        return !!coarseMql.matches;
      } catch (e) {}
    }
    return false;
  }

  /* Q and a tap on the touch button both come round the guns he owns */
  function cycle() {
    var list = usable();
    if (list.length < 2) return;
    chosen = list[(list.indexOf(weapon()) + 1) % list.length];
    if (RC.hud && typeof RC.hud.flash === 'function') {
      RC.hud.flash(chosen === 'smg' ? 'SMG' : 'Pistol');
    }
  }

  /* One compact button in the on-foot Aim slot, free while driving: hold
     to lean out (the right mouse button's hold), tap to switch gun (the
     weapon button's tap). Each finger is tracked on its own, so steering
     and Fire presses never stick or steal this one. */
  function buildButton() {
    if (aimBtn || typeof document === 'undefined') return;
    aimBtn = document.createElement('button');
    aimBtn.id = 'btn-drive-aim';
    aimBtn.type = 'button';
    aimBtn.textContent = 'Aim';
    aimBtn.setAttribute('aria-label', 'Aim from the car. Hold to lean out, tap to switch gun');
    function release(e) {
      if (pressId === null || (e && e.pointerId !== pressId)) return;
      pressId = null;
      pressing = false;
      clearTimeout(pressTimer);
      var wasHeld = committed;
      committed = false;
      aimBtn.classList.remove('held');
      if (wasHeld) { held = false; return; }      /* the hold ends the aim */
      if (!e || e.type === 'pointerup') cycle();  /* a tap switches the gun */
    }
    aimBtn.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' || pressId !== null || !may()) return;
      e.preventDefault();
      pressId = e.pointerId;
      pressing = true;
      committed = false;
      if (aimBtn.setPointerCapture) {
        try { aimBtn.setPointerCapture(e.pointerId); } catch (err) {}
      }
      pressTimer = setTimeout(function () {
        if (pressId === null || !pressing) return;
        committed = true;
        held = true;
        aimBtn.classList.add('held');
      }, 250);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (type) {
      aimBtn.addEventListener(type, release);
    });
    /* capture can fail; the window still sees the finger lift */
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    aimBtn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    document.body.appendChild(aimBtn);
  }

  function syncButton() {
    if (!aimBtn) return;
    var show = may() && isTouch();
    var display = show ? 'block' : 'none';
    if (aimBtn.style.display !== display) aimBtn.style.display = display;
    var down = held && active;
    if (aimBtn.classList.contains('held') !== down) aimBtn.classList.toggle('held', down);
  }

  /* said once a session, the first time he sits in a car with a gun */
  function hint(allowed) {
    if (allowed && !wasMay && RC.hud && typeof RC.hud.flash === 'function') {
      RC.hud.flash(isTouch() ?
        'Hold Aim to lean out, Fire to shoot, tap Aim to switch gun' :
        'Hold right mouse to aim from the car, left click to fire');
    }
    wasMay = allowed;
  }

  function direction() {
    var c = Math.cos(pitch);
    return new THREE.Vector3(-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c);
  }

  function prop(id) {
    if (!guns[id]) {
      guns[id] = model(id);
      guns[id].userData.ownPlayer = true;
      RC.core.scene.add(guns[id]);
    }
    return guns[id];
  }

  /* one of the guns as it is held out of a window, with its flame */
  function model(id) {
    var g;
    if (id === 'smg') {
      g = RC.models.extraWeapons.make('smg');
      g.userData.grip = g.userData.grips.right;
    } else {
      g = RC.models.pistol(null, true, true);
      g.userData.grip = new THREE.Vector3(0, -0.06, 0.01);
    }
    /* a flame to be seen over his shoulder in daylight: a white core fading
       out, and not additive, which is lost against a bright sky */
    var flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: RC.weapons.flashTexture(),
      transparent: true, depthWrite: false, toneMapped: false, fog: false }));
    flash.scale.setScalar(FLAME[id]);
    flash.visible = false;
    g.updateMatrixWorld(true);
    g.userData.muzzle.getWorldPosition(flash.position);
    flash.position.z -= FLAME[id] / 5;
    g.add(flash);
    g.userData.flash = flash;
    g.traverse(function (o) { o.userData.weaponEffect = true; });
    return g;
  }

  /* its grip in the hand at `at`, pointing along dir, thrown up by recoil */
  function lay(g, at, dir, up) {
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4()
      .lookAt(at, at.clone().add(dir), new THREE.Vector3(0, 1, 0)));
    g.rotateX(up);
    g.position.copy(at).sub(g.userData.grip.clone().applyQuaternion(g.quaternion));
    g.updateMatrixWorld(true);
  }

  /* the barrel's jump: after one more round, and dt later */
  function rise(up, id) { return Math.min(MOST, up + KICK[id]); }
  function settle(up, dt) { return up * Math.exp(-dt / SETTLE); }

  function cross(on) {
    if (!reticle) {
      if (!on) return;
      reticle = document.createElement('div');
      reticle.id = 'drive-by-reticle';
      reticle.setAttribute('aria-hidden', 'true');
      reticle.style.cssText = 'position:fixed;left:50%;top:50%;width:18px;height:18px;margin:-11px;' +
        'border:2px solid rgba(255,255,255,.9);border-radius:50%;pointer-events:none;z-index:5;' +
        'box-shadow:0 0 3px #000,inset 0 0 3px #000';
      document.body.appendChild(reticle);
    }
    reticle.style.display = on ? 'block' : 'none';
  }

  /* the gun with its grip in the hand, thrown back and up by the kick */
  function place(dir) {
    var mesh = carMesh(), clear = RC.driveByClearance;
    spot = clear.grip(mesh, window_, dir, REACH - recoil * SHOVE, move)
      .lerp(clear.grip(mesh, window_, dir, DRAWN, INSIDE), drawn);
    spot.y += 0.02;
    lay(gun, spot, dir, recoil);
  }

  /* round the pillar or over the roof, else back inside */
  function keepClear(dt, mesh, dir) {
    var barrel = gun.userData.muzzle.position.distanceTo(gun.userData.grip);
    var found = RC.driveByClearance.find(mesh, window_, dir, REACH, barrel);
    if (found) {
      var k = Math.min(1, dt * MOVE);
      move.out += (found.out - move.out) * k;
      move.up += (found.up - move.up) * k;
    }
    drawn = Math.max(0, Math.min(1, drawn + (found ? -dt : dt) * DRAW_IN));
    obstructed = !found || drawn > 0;
  }

  /* a live round has left the gun (js/weapons.js); it shows at once */
  function kick() {
    if (!active || !gun) return;
    recoil = rise(recoil, weapon());
    unseen = true;
    place(direction());
  }

  /* after camera.js has placed its view: the gun, then the view laid over it */
  function update(dt, camera) {
    recoil = unseen ? recoil : settle(recoil, dt);
    unseen = false;
    var allowed = may();
    if (isTouch()) buildButton();
    hint(allowed);
    if (!allowed) held = false;      /* a new press is needed after a menu */
    var on = held && allowed, mesh = allowed ? carMesh() : null;
    var body = mesh && (on || blend > 0) && RC.player.body;
    var points = body && RC.models.driveByArm.points(mesh, body.rig);
    if (on && !points) on = false;
    if (on && !active) {
      var d = camera.getWorldDirection(new THREE.Vector3());
      yaw = Math.atan2(-d.x, -d.z);
      move.out = move.up = drawn = 0;
      pitch = Math.max(LOW, Math.min(HIGH, Math.asin(d.y) + 0.12));
    }
    active = on;
    syncButton();
    blend = Math.max(0, Math.min(1, blend + (on ? dt : -dt) / EASE));
    /* the driver's window rolls down with the aim and shuts with it; the
       car he left shuts at once, and a cracked pane stays put (the roll
       itself refuses those). Only while the window moves: once it is shut
       the car is left alone, instead of walked every frame. */
    var vg = RC.models.vehicleGlass;
    if (vg && vg.roll) {
      if (blend > 0 || rolled > 0) {
        if (mesh && mesh !== glassCar) {
          if (glassCar) vg.roll(glassCar, -1, 0);
          glassCar = mesh;
          rolled = -1;
        }
        if (glassCar && blend !== rolled) {
          vg.roll(glassCar, -1, blend);
          rolled = blend;
        }
        if (!blend) { glassCar = null; rolled = 0; }
      } else if (glassCar) {
        glassCar = null;
        rolled = 0;
      }
    }
    cross(active);
    if (gun) gun.visible = false;
    var kept = spot;                 /* where the gun hand was, for the retract */
    gun = spot = window_ = null;
    if (!points) blend = 0;
    if (!blend) return;

    var dir = direction();
    var flat = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    var side = new THREE.Vector3(-flat.z, 0, flat.x);         /* right of the aim */
    window_ = points.window;
    if (active) {
      gun = prop(weapon());
      gun.visible = true;
      keepClear(dt, mesh, dir);
      place(dir);
    } else {
      spot = kept;       /* the hand eases back from where the gun was */
    }
    /* across the car, to his right, the view has to clear the roof */
    var h = RC.car.state.heading;
    var across = Math.max(0, dir.x * Math.cos(h) - dir.z * Math.sin(h));
    /* out at his own window, as on the road before: the eye a hand's width
       behind the opening, so the gun hand out of it stays in view and the
       road ahead is clear, while his own head, leaned out below the eye,
       stays under the frame. The turned shoulder (js/models/drive-by-arm.js)
       brings the upper arm into the frame from below, joined to the torso. */
    var eye = window_.clone().addScaledVector(dir, -0.30).addScaledVector(side, 0.24);
    eye.y += 0.3 + 0.7 * across;
    /* a wall beside him: in towards the window, and up over the roof */
    var free = RC.camera.freeShare(window_, eye, mesh, dt);
    if (free < 1) {
      var share = Math.max(0, free - WALL_ROOM);
      eye.x = window_.x + (eye.x - window_.x) * share;
      eye.z = window_.z + (eye.z - window_.z) * share;
      eye.y += (1 - share) * Math.max(0, OVER_ROOF - (eye.y - window_.y));
    }
    eye.y = Math.max(eye.y, RC.car.groundHeight(eye.x, eye.z) + ABOVE_GROUND);
    var look = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4()
      .lookAt(eye, eye.clone().add(dir), new THREE.Vector3(0, 1, 0)));
    var k = blend * blend * (3 - 2 * blend);
    camera.position.lerp(eye, k);
    camera.quaternion.slerp(look, k);
    camera.updateMatrixWorld();
  }

  function wrap() {
    var orig = RC.camera.update;
    RC.camera.update = function (dt, state) {
      var camera = RC.camera.camera;
      if (laid) {
        camera.position.copy(base.position);
        camera.quaternion.copy(base.quaternion);
        laid = false;
      }
      orig.call(RC.camera, dt, state);
      if (!base) base = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
      base.position.copy(camera.position);
      base.quaternion.copy(camera.quaternion);
      update(dt, camera);
      laid = blend > 0;
    };
  }

  function clear() {
    held = active = false;
    pressId = null;
    pressing = false;
    committed = false;
    clearTimeout(pressTimer);
    touchAim = {};
    if (aimBtn) aimBtn.classList.remove('held');
    recoil = 0;
    cross(false);
    if (gun) gun.visible = false;
  }

  if (typeof window !== 'undefined' && window.addEventListener) {
    ['pointerdown', 'pointermove', 'pointerup'].forEach(function (type) {
      window.addEventListener(type, function (e) {
        if (e.pointerType === 'mouse') {
          if (e.button === 2) {
            held = !!(e.buttons & 2) && may() && e.target === RC.core.renderer.domElement;
          } else if (!(e.buttons & 2)) held = false;
          if (type !== 'pointermove' || !active) return;
          yaw -= (e.movementX || 0) * TURN;
          pitch = Math.max(LOW, Math.min(HIGH, pitch - (e.movementY || 0) * TILT));
          return;
        }
        /* a finger on the road view lays the aim while the window view is
           up; camera.js leaves its own drag alone then (js/camera.js) */
        var t = touchAim[e.pointerId];
        if (type === 'pointerdown') {
          if (active && e.target === RC.core.renderer.domElement) {
            touchAim[e.pointerId] = { x: e.clientX, y: e.clientY };
          }
          return;
        }
        if (!t) return;
        if (type !== 'pointermove' || !active) { delete touchAim[e.pointerId]; return; }
        yaw -= (e.clientX - t.x) * TURN;
        pitch = Math.max(LOW, Math.min(HIGH, pitch - (e.clientY - t.y) * TILT));
        t.x = e.clientX;
        t.y = e.clientY;
      }, true);
    });
    /* a finger the browser takes away ends its own drag only: the button's
       own hears of it in buildButton */
    window.addEventListener('pointercancel', function (e) {
      if (e.pointerType === 'mouse') clear();
      else delete touchAim[e.pointerId];
    }, true);
    window.addEventListener('blur', clear);
    window.addEventListener('keydown', function (e) {
      if (e.code !== 'KeyQ' || e.repeat || e.ctrlKey || e.altKey || e.metaKey ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(e.target && e.target.tagName) || !may()) return;
      cycle();
    });
  }

  /* the aim off the car's nose, wrapped to one turn: the shoulder follows */
  function offNose() {
    var h = RC.car && RC.car.state ? RC.car.state.heading || 0 : 0;
    var t = yaw - h;
    while (t > Math.PI) t -= 2 * Math.PI;
    while (t < -Math.PI) t += 2 * Math.PI;
    return t;
  }

  var api = {
    get active() { return active; },
    get blend() { return blend; },
    get recoil() { return recoil; },
    kick: kick,
    weapon: weapon,
    model: model, lay: lay, rise: rise, settle: settle,
    aim: function () { return active ? direction() : null; },
    hand: function () { return (active || blend > 0) && spot ? spot : null; },
    /* what the seated pose needs while the view is at the window or easing
       back from it: how far in, how far the aim is off the nose, the kick */
    pose: function () {
      return active || blend > 0 ?
        { blend: blend, turn: offNose(), recoil: recoil } : null;
    },
    gun: function () { return active ? gun : null; },
    muzzle: function (v) {
      return active && gun ? gun.userData.muzzle.getWorldPosition(v || new THREE.Vector3()) : null;
    },
    shot: function () {
      if (!active || !gun) return null;
      return { weapon: weapon(), from: api.muzzle(), window: window_.clone(), aim: direction(),
        obstructed: obstructed,
        car: RC.player.state.car.kind === 'own' ? RC.car.mesh : RC.player.state.car.mesh };
    }
  };
  if (RC.camera && RC.camera.update) wrap();
  return api;
})();
