/* Real Car — js/drive-by.js: shooting from the wheel. Holding the right
 * button brings the view to the driver's window with a pistol or compact
 * SMG in the left hand; the left button then fires through js/weapons.js
 * while the keys go on driving. Q changes between the two he owns.
 *
 * The aim is a direction in the world, so it stays put as the car turns.
 * The shoulder view is laid over whatever js/camera.js draws and taken off
 * again before it next works, so letting go eases back to that view.
 *
 * RC.driveBy = {
 *   active                 the button is held and he may shoot
 *   blend                  0 the usual view .. 1 at the window
 *   weapon()               'pistol', 'smg' or null
 *   aim()                  unit vector, or null when not aiming
 *   hand()                 where the gun hand goes (world), or null
 *   gun()                  the gun in that hand, or null
 *   muzzle(v)              the barrel's mouth (world), or null
 *   shot()                 { weapon, from, window, aim, car } or null
 * } */
window.RC = window.RC || {};
RC.driveBy = (function () {
  'use strict';

  var TURN = 0.0026, TILT = 0.0024, LOW = -0.6, HIGH = 0.5;
  var EASE = 0.2;                  /* s to the window and back */

  var held = false, active = false, blend = 0, yaw = 0, pitch = 0;
  var chosen = 'pistol', guns = {}, gun = null, reticle = null;
  var base = null, laid = false;   /* the camera as camera.js left it */
  var spot = null, window_ = null;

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

  function direction() {
    var c = Math.cos(pitch);
    return new THREE.Vector3(-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c);
  }

  function prop(id) {
    if (guns[id]) return guns[id];
    var g;
    if (id === 'smg') {
      g = RC.models.extraWeapons.make('smg');
      var flash = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xffc878, transparent: true,
        depthWrite: false, blending: THREE.AdditiveBlending }));
      flash.scale.setScalar(0.1);
      flash.visible = false;
      g.userData.muzzle.add(flash);
      g.userData.flash = flash;
      g.userData.grip = g.userData.grips.right;
    } else {
      g = RC.models.pistol(null, true, true);
      g.userData.grip = new THREE.Vector3(0, -0.06, 0.01);
    }
    g.traverse(function (o) { o.userData.weaponEffect = true; });
    g.userData.ownPlayer = true;
    RC.core.scene.add(g);
    return (guns[id] = g);
  }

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

  /* after camera.js has placed its view: the gun, then the view laid over it */
  function update(dt, camera) {
    var allowed = may();
    if (!allowed) held = false;      /* a new press is needed after a menu */
    var on = held && allowed, mesh = allowed ? carMesh() : null;
    var body = mesh && (on || blend > 0) && RC.player.body;
    var points = body && RC.models.driveByArm.points(mesh, body.rig);
    if (on && !points) on = false;
    if (on && !active) {
      var d = camera.getWorldDirection(new THREE.Vector3());
      yaw = Math.atan2(-d.x, -d.z);
      pitch = Math.max(LOW, Math.min(HIGH, Math.asin(d.y) + 0.12));
    }
    active = on;
    blend = Math.max(0, Math.min(1, blend + (on ? dt : -dt) / EASE));
    cross(active);
    if (gun) gun.visible = false;
    gun = spot = window_ = null;
    if (!points) blend = 0;
    if (!blend) return;

    var dir = direction();
    var flat = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    var side = new THREE.Vector3(-flat.z, 0, flat.x);         /* right of the aim */
    window_ = points.window;
    if (active) {
      spot = window_.clone().addScaledVector(dir, 0.26);
      spot.y += 0.02;
      gun = prop(weapon());
      gun.visible = true;
      gun.quaternion.setFromRotationMatrix(new THREE.Matrix4()
        .lookAt(spot, spot.clone().add(dir), new THREE.Vector3(0, 1, 0)));
      gun.position.copy(spot).sub(gun.userData.grip.clone().applyQuaternion(gun.quaternion));
      gun.updateMatrixWorld(true);
    }
    /* across the car, to his right, the view has to clear the roof */
    var h = RC.car.state.heading;
    var across = Math.max(0, dir.x * Math.cos(h) - dir.z * Math.sin(h));
    var eye = window_.clone().addScaledVector(dir, -0.75).addScaledVector(side, 0.24);
    eye.y += 0.3 + 0.7 * across;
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
    cross(false);
    if (gun) gun.visible = false;
  }

  if (typeof window !== 'undefined' && window.addEventListener) {
    ['pointerdown', 'pointermove', 'pointerup'].forEach(function (type) {
      window.addEventListener(type, function (e) {
        if (e.pointerType !== 'mouse') return;
        if (e.button === 2) {
          held = !!(e.buttons & 2) && may() && e.target === RC.core.renderer.domElement;
        } else if (!(e.buttons & 2)) held = false;
        if (type !== 'pointermove' || !active) return;
        yaw -= (e.movementX || 0) * TURN;
        pitch = Math.max(LOW, Math.min(HIGH, pitch - (e.movementY || 0) * TILT));
      }, true);
    });
    window.addEventListener('pointercancel', clear, true);
    window.addEventListener('blur', clear);
    window.addEventListener('keydown', function (e) {
      if (e.code !== 'KeyQ' || e.repeat || e.ctrlKey || e.altKey || e.metaKey ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(e.target && e.target.tagName) || !may()) return;
      var list = usable();
      chosen = list[(list.indexOf(weapon()) + 1) % list.length];
      if (RC.hud) RC.hud.flash(chosen === 'smg' ? 'SMG' : 'Pistol');
    });
  }

  var api = {
    get active() { return active; },
    get blend() { return blend; },
    weapon: weapon,
    aim: function () { return active ? direction() : null; },
    hand: function () { return active && spot ? spot : null; },
    gun: function () { return active ? gun : null; },
    muzzle: function (v) {
      return active && gun ? gun.userData.muzzle.getWorldPosition(v || new THREE.Vector3()) : null;
    },
    shot: function () {
      if (!active || !gun) return null;
      return { weapon: weapon(), from: api.muzzle(), window: window_.clone(), aim: direction(),
        car: RC.player.state.car.kind === 'own' ? RC.car.mesh : RC.player.state.car.mesh };
    }
  };
  if (RC.camera && RC.camera.update) wrap();
  return api;
})();
