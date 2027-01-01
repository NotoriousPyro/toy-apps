/* Real Car — driving a captured army tank.
 *
 * RC.tankDrive = { take(tank), leave(), reach(pos), update(dt), dials(own),
 *                  reset(), active(), fire(), muzzle(), tank }
 *
 * tank is the army's model (models/army-tank.js), already standing in the
 * scene as a solid. Whoever takes it over must first stop its crew driving
 * it. While aboard the player's mode is 'tank'. The pedals and arrows drive,
 * the gun follows the view, Space or the Fire button shoots. The two sights
 * — the fixed centre crosshair and the ring where the gun points — are
 * drawn by js/tank-sights.js, fed here every frame. */
window.RC = window.RC || {};
RC.tankDrive = (function () {
  'use strict';

  var RELOAD = 3, LOOK = 0.12, FAR = 80, STEP = 2.5, REACH = 3.4;
  var tank = null, aboard = false, wait = 0, shell = null, button = null, looked = 0, falls = null;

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

  /* where a shell from the gun as it lies now would stop */
  function fall(dt) {
    var m = muzzle();
    /* a few times a second: it looks along the whole path */
    looked -= dt;
    if (looked <= 0 || !falls) {
      looked = LOOK;
      falls = RC.tankShells.path(m.pos, m.dir, tank.group);
    }
    return { from: m.pos, to: falls };
  }

  /* where the camera's centre ray meets the world: the ground, a vehicle
     or a wall, marched like a shell's path. A ground hit under the hull
     itself is passed over — the ray only grazes the tank there. */
  function seen() {
    var cam = RC.camera.camera;
    var from = cam.getWorldPosition(new THREE.Vector3());
    var dir = cam.getWorldDirection(new THREE.Vector3());
    var p = from.clone(), s = tank.state;
    for (var d = STEP; d <= FAR; d += STEP) {
      p.copy(from).addScaledVector(dir, d);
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
     bounded rates and the short way round; the hull never moves */
  function aim(dt) {
    tank.aim(seen(), dt);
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
    RC.hud.flash(RC.player.touch() ? 'Tank: drag to turn the gun, Fire to shoot' :
      'Tank: drag to turn the gun, Space to shoot');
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
    RC.camera.update(dt, view());
    aim(dt);
    var path = fall(dt);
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
  window.addEventListener('rc:vehicle-destroyed', function (e) {
    if (!aboard || e.detail.mesh !== tank.group) return;
    var s = tank.state;
    seated(false);
    RC.player.alight({ x: s.pos.x - Math.cos(s.heading) * 3, z: s.pos.z + Math.sin(s.heading) * 3 }, s.heading);
  });

  return { take: take, leave: leave, reach: reach, update: update, dials: dials, reset: reset, retire: retire,
    fire: fire, muzzle: muzzle, active: function () { return aboard; },
    get tank() { return tank; } };
})();
