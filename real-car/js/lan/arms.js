/* Real Car — the guns of the other players of a LAN game, as they are seen:
 * what a friend holds and where he points it, and for every shot the flash,
 * the kick, the streak of the bullet and what it struck. Only the picture:
 * what a shot harms is the host's to say (combat.js).
 *
 * RC.lanArms = { init(), update(dt), shot(gun, shots), show(a, seat, dt),
 *                thrown(kind, from, speed),
 *                restore(a), dispose(a) }   a: a friend's figure (world.js) */
window.RC = window.RC || {};
RC.lanArms = (function () {
  'use strict';

  var GUNS = ['pistol', 'shotgun', 'smg', 'rifle', 'launcher', 'grenade', 'tnt'];
  var BULLETS = 4;                    /* the first four fire them */
  var BONES = ['spine', 'armL', 'armR', 'elbowL', 'elbowR'];
  /* what a pellet struck */
  var SURFACE = 1, CAR = 2, PERSON = 3, PASSER = 4;
  var STREAK = 0.07, FLASH = 0.06, MISS = 60;

  var states = {}, figures = {}, streaks = [], next = 0, clock = 0, said = '', saidAt = -1e9;
  var streakShape = null, streakPaint = null;

  /* ---- what this player tells the others ---- */

  function mine() {
    var ps = RC.player.state, w = RC.weapons, c = RC.combatInput;
    var none = [-1, 0, 0, 0];
    if (ps.mode !== 'foot' || RC.player.down || !w.state.equipped || c.unarmed ||
        RC.arrest && RC.arrest.disarmed) return none;
    var id = c.heavy || 'pistol', gun = GUNS.indexOf(id);
    if (gun < 0) return none;
    var long = RC.extraWeapons.GUNS[id];
    var reload = long ? RC.extraWeapons.ammo(id).reloading : id === 'pistol' && w.ammoState().reloading;
    var raised = !reload && (w.state.aiming ||
      gun < BULLETS && w.shotAgeMs < (long ? 700 : 2750));
    var yaw = ps.heading, pitch = 0;
    if (w.state.aiming) {
      var d = new THREE.Vector3(0, 0, -1).applyQuaternion(RC.camera.aimRotation());
      yaw = Math.atan2(-d.x, -d.z);
      pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
    }
    return [gun, raised ? 1 : 0, Math.round(Math.atan2(Math.sin(yaw), Math.cos(yaw)) * 1000),
      Math.round(pitch * 1000)];
  }

  function struck(hit) {
    if (!hit) return 0;
    if (hit.tag.kind === 'person') return hit.tag.root.userData.lanSeat ? PERSON : PASSER;
    return hit.tag.kind === 'car' ? CAR : SURFACE;
  }

  function cm(d, p) { d.push(Math.round(p.x * 100), Math.round(p.y * 100), Math.round(p.z * 100)); }

  /* his own gun has just gone off */
  function shot(gun, shots) {
    if (!RC.lan.id || !shots.length) return;
    var held = RC.player.heldPistol, from = shots[0].origin, ps = RC.player.state;
    var out = RC.driveBy && RC.driveBy.muzzle(new THREE.Vector3());
    if (out) from = out;
    else if (held) from = held.userData.muzzle.getWorldPosition(new THREE.Vector3());
    else if (ps.mode === 'driving') {
      var car = RC.car.state.pos;
      from = { x: car.x, y: (car.y || 0) + 1.1, z: car.z };
    }
    var d = [GUNS.indexOf(gun)];
    cm(d, from);
    shots.forEach(function (s) {
      cm(d, s.impact ? s.impact.point : s.ray.at(MISS, new THREE.Vector3()));
      d.push(struck(s.hit));
    });
    RC.lan.send('shot', d);
  }

  var THROWN = ['launcher', 'grenade', 'tnt'];

  /* a rocket has left his launcher, or something his hand */
  function thrown(kind, from, speed) {
    var d = [THROWN.indexOf(kind)];
    cm(d, from);
    cm(d, speed);
    RC.lan.send('throw', d);
  }

  /* ---- what is seen of the others ---- */

  function flies(d, seat) {
    if (seat === RC.lan.id) return;
    var a = RC.lanWorld.avatar(seat);
    if (a) figure(a, seat).threwAt = clock;
    RC.weapons.ghostThrow(THROWN[d[0]], { x: d[1] / 100, y: d[2] / 100, z: d[3] / 100 },
      { x: d[4] / 100, y: d[5] / 100, z: d[6] / 100 }, seat);
  }

  function figure(a, seat) {
    var f = a.arms || (a.arms = { seat: seat, props: {}, gun: null, base: null, blend: 0,
      shotAt: -1e9, threwAt: -1e9 });
    figures[seat] = a;
    return f;
  }

  function prop(a, id) {
    var f = a.arms;
    if (f.props[id]) return f.props[id];
    var made;
    if (id === 'pistol') {
      made = RC.models.pistol(null, true, true);
      made.scale.setScalar(1 / a.root.scale.x);
      a.rig.elbowR.add(made);
    } else {
      made = RC.extraWeapons.GUNS[id] ? RC.extraWeapons.armed(RC.models.extraWeapons.make(id), id) :
        RC.models.heavyWeapons.make(id);
    }
    return (f.props[id] = made);
  }

  /* back to the walk, before it (or a fall) moves him again */
  function restore(a) {
    var f = a.arms;
    if (!f) return;
    if (f.gun) f.gun.visible = false;
    if (!f.base) return;
    BONES.forEach(function (name, i) { a.rig[name].quaternion.copy(f.base[i]); });
    if (a.rig.grip) a.rig.grip(0, 0);
    f.base = f.gun = null;
  }

  function pose(a, dt) {
    var f = a.arms, s = states[f.seat];
    if (!s || s[0] < 0) return;
    var id = GUNS[s[0]], age = clock - f.shotAt, raised = !!s[1] || age < 0.5 || clock - f.threwAt < 0.5;
    var gun = f.gun = prop(a, id);
    f.base = BONES.map(function (name) { return a.rig[name].quaternion.clone(); });
    f.blend = Math.max(0, Math.min(1, f.blend + (raised ? 5 : -4) * dt));
    /* what he has thrown has left the hand for a moment */
    gun.visible = !(s[0] > BULLETS && clock - f.threwAt < 0.5);
    var aim = new THREE.Quaternion().setFromEuler(new THREE.Euler(s[3] / 1000, s[2] / 1000, 0, 'YXZ'));
    var kick = Math.max(0, 1 - Math.abs(age - 0.05) / 0.12);
    if (id === 'pistol') {
      RC.player.holdPistol(a.rig, gun, a.root, f.blend, aim, kick, a.crouch.amount);
    } else {
      var body = { rig: a.rig, figure: a.root };
      if (RC.extraWeapons.GUNS[id]) {
        var local = null;
        if (raised) {
          aim.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0),
            kick * (id === 'smg' ? 0.025 : 0.09)));
          local = a.rig.spine.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(aim);
        }
        RC.models.extraWeapons.hold(body, gun, raised, 1, local);
      } else {
        RC.models.heavyWeapons.hold(body, gun, raised, 1);
      }
    }
    var flash = gun.userData.flash;
    if (flash) {
      flash.visible = age < FLASH;
      if (flash.material) flash.material.opacity = 1;
    }
  }

  /* after the walk: the gun in his hands */
  function show(a, seat, dt) {
    figure(a, seat);
    pose(a, dt);
  }

  function dispose(a) {
    RC.lanDriveBy.leave(a);
    var f = a.arms;
    if (!f) return;
    delete figures[f.seat];
    /* the long guns share their meshes; each pistol has its own */
    if (f.props.pistol) f.props.pistol.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
  }

  /* ---- a shot ---- */

  function streak(from, to) {
    if (!streakShape) {
      streakShape = new THREE.BoxGeometry(0.012, 0.012, 1);
      streakPaint = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true,
        opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false });
    }
    var s = streaks[next] || (streaks[next] = { mesh: new THREE.Mesh(streakShape, streakPaint) });
    next = (next + 1) % 16;
    s.mesh.userData.weaponEffect = true;  /* never blocks a shot */
    /* a short dash on its way, not a beam from end to end */
    var far = from.distanceTo(to), head = Math.min(far, 3 + 4 * Math.random()), tail = Math.max(0, head - 1.6);
    s.mesh.position.copy(from).lerp(to, far ? (head + tail) / 2 / far : 0);
    s.mesh.scale.z = head - tail;
    s.mesh.lookAt(to);
    s.mesh.visible = far > 1.5;
    s.until = clock + STREAK;
    RC.core.scene.add(s.mesh);
  }

  function seen(d, seat) {
    if (seat === RC.lan.id) return;
    var from = new THREE.Vector3(d[1], d[2], d[3]).multiplyScalar(0.01);
    var first = new THREE.Vector3(d[4], d[5], d[6]).multiplyScalar(0.01);
    var a = RC.lanWorld.avatar(seat), held = false;
    /* at their wheel: the gun out of the window kicks and flashes */
    if (RC.lanDriveBy.shot(a, seat, GUNS[d[0]], from)) held = true;
    else if (a && a.root.visible && !a.fall) {
      /* from his chest: a muzzle poked into a car is already past what it hits */
      var f = figure(a, seat), way = first.clone().sub(a.root.position);
      way.y -= 1.4;
      way.normalize();
      f.shotAt = clock;
      f.blend = 1;
      states[seat] = [d[0], 1, Math.round(Math.atan2(-way.x, -way.z) * 1000),
        Math.round(Math.asin(way.y) * 1000)];
      restore(a);
      pose(a, 0);
      if (f.gun && f.gun.userData.muzzle) {
        f.gun.userData.muzzle.getWorldPosition(from);
        held = true;
      }
    }
    var flashed = held;
    for (var i = 4; i < d.length; i += 4) {
      var to = new THREE.Vector3(d[i], d[i + 1], d[i + 2]).multiplyScalar(0.01);
      var back = from.clone().sub(to).normalize();
      /* at the wheel there is no gun to see: a glow where it went off */
      if (!flashed) RC.weapons.impact(from.clone(), back.clone().negate(), false);
      flashed = true;
      streak(from, to);
      var what = d[i + 3];
      /* the host's own town has bled the passer-by a guest's shot knocked down */
      if (what && !(what === PASSER && RC.lan.role === 'host')) {
        RC.weapons.impact(to, back, what >= PERSON, what === CAR);
      }
    }
  }

  function update(dt) {
    clock += dt;
    RC.lanDriveBy.update(dt);
    streaks.forEach(function (s) { if (s.mesh.visible && clock >= s.until) s.mesh.visible = false; });
    if (!RC.lan.id) return;
    var d = mine(), text = d.join();
    /* at once when it changes, now and then for one who has just joined */
    if (clock - saidAt < 1 && (text === said || clock - saidAt < 0.1)) return;
    said = text;
    saidAt = clock;
    RC.lan.send('arms', d);
  }

  function whole(a) {
    return Array.isArray(a) && a.every(function (v) { return Number.isInteger(v) && Math.abs(v) <= 1e6; });
  }

  function init() {
    var lan = RC.lan;
    RC.lanDriveBy.init();
    lan.define('arms', { relay: true, valid: function (d) {
      return whole(d) && d.length === 4 && d[0] >= -1 && d[0] < GUNS.length ? d : null;
    } });
    lan.define('shot', { relay: true, valid: function (d) {
      return whole(d) && d.length >= 8 && d.length <= 4 + 4 * 8 && d.length % 4 === 0 &&
        d[0] >= 0 && d[0] < BULLETS ? d : null;
    } });
    lan.on('arms', function (d, from) { states[from] = d; });
    lan.on('shot', seen);
    lan.define('throw', { relay: true, valid: function (d) {
      return whole(d) && d.length === 7 && d[0] >= 0 && d[0] < THROWN.length &&
        Math.hypot(d[4], d[5], d[6]) <= 6000 ? d : null;
    } });
    lan.on('throw', flies);
    lan.on('leave', function (seat) { delete states[seat]; });
    lan.on('end', function () { states = {}; said = ''; saidAt = -1e9; });
  }

  return { init: init, update: update, shot: shot, thrown: thrown, show: show, restore: restore,
    dispose: dispose };
})();
