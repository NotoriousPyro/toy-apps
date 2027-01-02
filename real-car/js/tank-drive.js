/* Real Car — driving a captured army tank.
 *
 * RC.tankDrive = { take(tank), leave(), reach(pos), update(dt), dials(own),
 *                  reset(), active(), fire(), muzzle(), toggleView(), tank }
 *
 * tank is the army's model (models/army-tank.js), already standing in the
 * scene as a solid. Whoever takes it over must first stop its crew driving
 * it. While aboard the player's mode is 'tank'. The pedals and arrows drive,
 * the gun follows the view, a click, Space or the Fire button shoots, and a
 * held right button brings a closer, steadier sight. The camera key changes
 * between the view behind the tank and the one from the commander's hatch. The two sights — the
 * centre crosshair and the ring where the gun points — are drawn by
 * js/tank-sights.js, fed here every frame. */
window.RC = window.RC || {};
RC.tankDrive = (function () {
  'use strict';

  var RELOAD = 3, LOOK = 0.12, FAR = 80, STEP = 2.5, REACH = 3.4;
  var HEAD_OUT = 0.5;    /* m the commander's eyes are above his hatch */
  var SLEW = 2.5;        /* rad/s the player's turret slews: a half turn in ~1.3 s */
  var tank = null, aboard = false, wait = 0, shell = null, button = null, looked = 0, falls = null;
  var headOut = false;       /* the view from the hatch, not from behind */
  var captureSeen = false;   /* the press that asked for the mouse has been seen */

  /* anything solid or any vehicle at p, other than the tank itself */
  function occupied(p, margin, driving) {
    var own = tank.group.position;
    return RC.car.solidsNear(p.x, p.z, 7).some(function (o) {
      /* it drives over porches and through what stands in a breached home */
      if (driving && (o.porch || o.inner)) return false;
      if (Math.hypot(o.x - own.x, o.z - own.z) < 1.5) return false;
      var dx = p.x - o.x, dz = p.z - o.z;
      return Math.abs(dx * o.cos - dz * o.sin) < o.hx + margin &&
        Math.abs(dx * o.sin + dz * o.cos) < o.hz + margin;
    });
  }

  function vehicleAt(p) {
    return [RC.traffic.vehicles, RC.traffic.wrecks, RC.police.roadblocks].some(function (list) {
      return (list || []).some(function (v) {
        return v.mesh && Math.hypot(v.mesh.position.x - p.x, v.mesh.position.z - p.z) < 2.2;
      });
    });
  }

  /* Vehicles give way to its weight: shoved off its path and broken as it
     goes. True when one of them cannot be moved. */
  function crush(dt) {
    var s = tank.state, fx = -Math.sin(s.heading), fz = -Math.cos(s.heading), stuck = false;
    [RC.traffic.vehicles, RC.traffic.wrecks, RC.police.roadblocks].forEach(function (list) {
      (list || []).forEach(function (v) {
        if (!v.mesh || !v.mesh.parent) return;
        var dx = v.mesh.position.x - s.pos.x, dz = v.mesh.position.z - s.pos.z;
        var along = dx * fx + dz * fz, across = dz * fx - dx * fz;
        if (Math.abs(along) > tank.bounds.halfLength + 1.6 ||
            Math.abs(across) > tank.bounds.halfWidth + 0.9) return;
        var out = (across < 0 ? -1 : 1) * (Math.abs(s.speed) + 2) * dt;
        var on = s.speed * dt;
        RC.car.health.damage(v.mesh, Math.abs(s.speed) * dt * 12);
        if (!RC.car.shoveVehicle(v, fx * on - fz * out, fz * on + fx * out, 0) &&
            along * s.speed > 0) stuck = true;
      });
    });
    return stuck;
  }

  function hull() {
    var s = tank.state;
    return { x: s.pos.x, z: s.pos.z, heading: s.heading,
      hx: tank.bounds.halfWidth, hz: tank.bounds.halfLength };
  }

  /* Cars left standing are pushed aside like those in traffic. */
  function crushParked(dt) {
    var s = tank.state, fx = -Math.sin(s.heading), fz = -Math.cos(s.heading), mine = hull();
    return RC.car.shoveStanding(function (x, z, mesh) {
      var size = mesh.userData.size || { x: 1.9, z: 4.4 }, h = mesh.rotation.y;
      if (mesh === tank.group || !RC.knockdown.inHull(mine,
          { x: x, z: z, cos: Math.cos(h), sin: Math.sin(h), hx: size.x / 2, hz: size.z / 2 })) return null;
      var across = (z - s.pos.z) * fx - (x - s.pos.x) * fz;
      var out = (across < 0 ? -1 : 1) * (Math.abs(s.speed) + 2) * dt, on = s.speed * dt;
      RC.car.health.damage(mesh, Math.abs(s.speed) * dt * 12);
      return { x: fx * on - fz * out, z: fz * on + fx * out };
    });
  }

  function drive(dt, input) {
    var s = tank.state, x = s.pos.x, z = s.pos.z, heading = s.heading;
    tank.drive(dt, {
      throttle: input.throttle ? 1 : input.brake ? -1 : 0,
      /* the game's input is +1 = right (js/core.js), the model's tracks
         take +1 = left — hand it over the other way round, so A turns
         left and D turns right, pivoting, moving, reversing and on touch */
      steer: -(input.steer || 0)
    });
    RC.knockdown.hit(hull(), s.speed);
    var stuck = crush(dt);
    stuck = crushParked(dt) || stuck;
    if (RC.vehicleBreach) {
      /* the furniture of a home it has broken into */
      RC.vehicleBreach.drive(Object.assign(hull(), { vx: -Math.sin(s.heading) * s.speed,
        vz: -Math.cos(s.heading) * s.speed }), 60000);
    }
    if (stuck || [s.pos].concat(tank.corners()).some(function (p) { return occupied(p, 0, true); })) {
      s.pos.x = x;
      s.pos.z = z;
      s.heading = heading;
      s.speed = 0;
    }
    tank.update(dt);
  }

  /* the muzzle's world transform as it lies now: where a shell leaves and
     which way the bore points. Read fresh at call time, so the shell owner
     fires along the barrel even mid-turn, not along a cached pose. */
  function muzzle() {
    if (!tank) return null;
    var pos = tank.muzzle.getWorldPosition(new THREE.Vector3());
    var dir = new THREE.Vector3(0, 0, -1)
      .applyQuaternion(tank.muzzle.getWorldQuaternion(new THREE.Quaternion()));
    return { pos: pos, dir: dir };
  }

  /* where a shell from the gun as it lies now would stop. While the gun is
   still swinging the prediction is refreshed often, so that the ring never
   shows a shot the barrel has already left behind. */
  function fall(dt, err) {
    var m = muzzle();
    looked -= dt;
    if (looked <= 0) {
      looked = err > 0.05 ? 0.04 : LOOK;
      falls = RC.tankShells.path(m.pos, m.dir, tank.group);
    }
    return { from: m.pos, to: falls };
  }

  /* where the camera's centre ray meets the world: the ground, a vehicle
     or a wall, marched like a shell's path. What stands between the eye and
     the turret pivot — a car right behind the hull, the ground under the
     camera — is not a target: honouring it would drag the gun back towards
     the camera. A ground hit under the hull itself is passed over too — the
     ray only grazes the tank there. Intentional rear aim still works: swing
     the view round and the ray reaches what lies beyond the pivot. */
  function seen() {
    var cam = RC.camera.camera;
    var from = cam.getWorldPosition(new THREE.Vector3());
    var dir = cam.getWorldDirection(new THREE.Vector3());
    var p = from.clone(), s = tank.state;
    var pivot = tank.turret.getWorldPosition(new THREE.Vector3());
    var near = from.distanceTo(pivot) - 1.2;
    for (var d = STEP; d <= FAR; d += STEP) {
      p.copy(from).addScaledVector(dir, d);
      if (d < near) continue;
      var ground = RC.car.groundHeight(p.x, p.z);
      if (p.y <= ground + 0.2) {
        if (Math.hypot(p.x - s.pos.x, p.z - s.pos.z) < tank.bounds.halfLength + 1) continue;
        p.y = ground + 0.2;
        break;
      }
      if (vehicleAt(p) || !RC.blast.clear(from, p)) break;
    }
    return p;
  }

  /* the turret and the gun slew to where the camera looks, at their own
     bounded rates and the short way round; the hull never moves. Returns
     how far off they still point, rad. */
  function aim(dt) {
    return tank.aim(seen(), dt, SLEW);
  }

  function fire() {
    if (!aboard || wait > 0 || shell || RC.app.getState() !== 'play') return false;
    var gun = muzzle();
    shell = RC.tankShells.fire(gun.pos, gun.dir, tank.group, true);
    if (RC.lanTanks) RC.lanTanks.fired(gun.pos, gun.dir);
    wait = RELOAD;
    RC.audio.explosion(2, 0.5);
    if (RC.police.report) RC.police.report('gunfire', { x: gun.pos.x, z: gun.pos.z });
    return true;
  }

  function drop() {
    if (!shell) return;
    shell.remove();
    shell = null;
  }

  function fly(dt) {
    if (shell && shell.fly(dt)) shell = null;
  }

  function controls(on) {
    if (!button) {
      button = document.createElement('button');
      button.id = 'tank-fire';
      button.type = 'button';
      button.textContent = 'Fire';
      button.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        e.stopPropagation();
        fire();
      });
      document.body.appendChild(button);
    }
    /* a keyboard has Space */
    button.style.display = on && RC.player.touch() ? '' : 'none';
    document.body.classList.toggle('in-tank', on);
    if (RC.tankSights) RC.tankSights.show(on);
  }

  function seated(on) {
    aboard = on;
    falls = null;
    captureSeen = false;
    if (headOut) toggleView();
    if (!on && RC.camera && RC.camera.steady) RC.camera.steady(false);
    tank.group.userData.ownPlayer = on;   /* the camera looks past it */
    controls(on);
  }

  function take(taken) {
    if (aboard || !taken) return false;
    if (tank && tank !== taken) discard();
    tank = taken;
    wait = 1;
    RC.player.board(tank.group);
    seated(true);
    RC.camera.setMode('chase');
    RC.camera.snap(view());
    RC.hud.flash(RC.player.touch() ? 'Tank: drag to aim, Fire to shoot' :
      'Tank: mouse to aim, click or Space to shoot, hold right for a closer sight');
    return true;
  }

  /* Out beside the hull, on whichever side is free. */
  function leave() {
    if (!aboard) return false;
    var s = tank.state;
    if (Math.abs(s.speed) > 1) return false;
    var side = tank.bounds.halfWidth + 0.8, spot = null;
    [1, -1].forEach(function (k) {
      var p = { x: s.pos.x - Math.cos(s.heading) * side * k, z: s.pos.z + Math.sin(s.heading) * side * k };
      if (!spot && !occupied(p, 0.35)) spot = p;
    });
    if (!spot) { RC.hud.flash('No room to climb out'); return false; }
    s.speed = 0;
    seated(false);
    RC.player.alight(spot, s.heading);
    return true;
  }

  /* back aboard the one he left standing */
  function reach(pos) {
    if (!tank || aboard || RC.car.health.state(tank.group) === 'burnt') return null;
    var dx = pos.x - tank.state.pos.x, dz = pos.z - tank.state.pos.z, h = tank.state.heading;
    var across = Math.abs(dx * Math.cos(h) - dz * Math.sin(h)) - tank.bounds.halfWidth;
    var along = Math.abs(dx * Math.sin(h) + dz * Math.cos(h)) - tank.bounds.halfLength;
    if (Math.max(across, along) > REACH - 1.6) return null;
    return { text: 'Enter', run: function () { take(tank); } };
  }

  function view() {
    return { pos: tank.state.pos, heading: tank.state.heading, speed: tank.state.speed };
  }

  /* what the camera follows: from the hatch also the commander's eyes, in
     metres from the middle of the hull, which turns under him */
  function watched() {
    if (!headOut) return view();
    var s = tank.state, h = tank.hatch;
    var eye = tank.turret.localToWorld(new THREE.Vector3(h.x, h.y + HEAD_OUT, h.z));
    eye.sub(s.pos).applyAxisAngle(new THREE.Vector3(0, 1, 0), -s.heading);
    return Object.assign(view(), { eye: eye });
  }

  function toggleView() {
    headOut = !headOut;
    /* borrowed: his own car, left somewhere, keeps the view it had. No snap:
       that would look ahead again and swing the gun round */
    RC.camera.setMode(headOut ? 'cockpit' : 'chase', true);
  }

  function update(dt) {
    dt = Math.min(dt, 0.05);
    RC.knockdown.update(dt);
    if (RC.tankDamage) RC.tankDamage.update(dt);
    if (!tank) return;
    wait = Math.max(0, wait - dt);
    fly(dt);
    if (!aboard) return;
    drive(dt, RC.core.input.state());
    var ps = RC.player.state;
    ps.pos.copy(tank.state.pos);
    ps.heading = tank.state.heading;
    ps.speed = tank.state.speed;
    RC.camera.update(dt, watched());
    var err = aim(dt);
    var path = fall(dt, err);
    button.disabled = wait > 0;
    if (RC.tankSights) RC.tankSights.update(dt, { aboard: true,
      camera: RC.camera.camera, from: path.from, to: path.to });
  }

  /* what the dials and the map show while aboard */
  function dials(own) {
    return aboard ? Object.assign({}, own, view()) : own;
  }

  function discard() {
    if (aboard) seated(false);
    RC.car.health.reset(tank.group);
    RC.car.removeDynamicStatic(tank.group);
    tank.dispose();
    tank = null;
  }

  /* the one he left standing, cleared away */
  function retire() {
    if (tank && !aboard) discard();
  }

  function reset() {
    drop();
    RC.knockdown.reset();
    if (tank) discard();
  }

  window.addEventListener('keydown', function (e) {
    if (!aboard || e.repeat || RC.data.inputMap.keys.fire.indexOf(e.code) === -1) return;
    e.preventDefault();
    fire();
  });
  /* the mouse: a left click on the view shoots, a held right button is the
     closer, steadier sight. The press that asks for the pointer lock is not
     a shot (js/camera.js says so through takingPress) — only that first
     press, though: a browser that refuses the lock without a word must not
     mute the gun for ever. A click on a button or panel is not one either. */
  function mouseButton(e) {
    if (!aboard || e.pointerType !== 'mouse') return;
    if (e.button === 2) {
      /* let go while the left is still down, it is a move, not a pointerup */
      if (RC.camera && RC.camera.steady) RC.camera.steady(e.type !== 'pointermove' || !!(e.buttons & 2));
      return;
    }
    if (e.button !== 0 || (e.type === 'pointermove' && !(e.buttons & 1))) return;
    var canvas = RC.core.renderer && RC.core.renderer.domElement;
    if (e.target !== canvas) return;
    var taking = RC.camera && RC.camera.takingPress && RC.camera.takingPress();
    if (taking && !captureSeen) { captureSeen = true; return; }
    if (!taking) captureSeen = false;
    fire();
  }
  window.addEventListener('pointerdown', mouseButton);
  /* a second button pressed while one is held arrives as a move */
  window.addEventListener('pointermove', mouseButton);
  /* a lock that is granted shows the refusal guard is not needed: after
     Escape the press that takes the mouse back is not a shot either */
  if (window.document && document.addEventListener) document.addEventListener('pointerlockchange', function () {
    if (document.pointerLockElement) captureSeen = false;
  });
  window.addEventListener('pointerup', function (e) {
    if (e.button === 2 && RC.camera && RC.camera.steady) RC.camera.steady(false);
  });
  window.addEventListener('pointercancel', function () {
    if (RC.camera && RC.camera.steady) RC.camera.steady(false);
  });
  window.addEventListener('rc:vehicle-destroyed', function (e) {
    if (!aboard || e.detail.mesh !== tank.group) return;
    if (RC.cheats && RC.cheats.protectsVehicle(tank.group) && RC.car.health.state(tank.group) !== 'burnt') return;
    var s = tank.state;
    seated(false);
    RC.player.alight({ x: s.pos.x - Math.cos(s.heading) * 3, z: s.pos.z + Math.sin(s.heading) * 3 }, s.heading);
  });

  return { take: take, leave: leave, reach: reach, update: update, dials: dials, reset: reset, retire: retire,
    fire: fire, muzzle: muzzle, toggleView: toggleView, active: function () { return aboard; },
    get tank() { return tank; } };
})();
