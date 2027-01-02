/* Real Car — a friend at their wheel leaning out to shoot, as the others see
 * them. The driver's machine says where the arm is and where the gun points,
 * both as the car stands, so that they move with it; this one poses the
 * friend in its own copy of that car, rolls its window down and shows the
 * gun. What the arm has to keep clear of was judged by the driver's machine
 * (js/drive-by.js). The kick and the flash come from the shot itself
 * (arms.js).
 *
 * RC.lanDriveBy = { init(), update(dt),
 *                   seat(a, seat, mesh, steer, dt)  pose the driver a (false
 *                       for a car with no seat for them), each frame
 *                   shot(a, seat, gun, from)  a round left their car: true, and
 *                       the muzzle in `from`, if they are seen to aim it
 *                   leave(a)  they are out of the seat, or gone } */
window.RC = window.RC || {};
RC.lanDriveBy = (function () {
  'use strict';

  var GUNS = ['pistol', 'smg'];
  var EVERY = 0.1, AGAIN = 1;       /* s between words: on a change, and anyway */
  var STALE = 2500;                 /* ms without a word: the arm comes in */
  var FLASH = 60;                   /* ms a round's flame is seen */
  var RAISE = 5, FOLLOW = 15;       /* s^-1: blend, and catching up with a word */

  var words = {}, clock = 0, saidAt = -1e9, said = '';

  function mrad(v) { return Math.round(v * 1000); }

  /* [gun or -1, aim off the nose mrad, pitch mrad, blend %, hand in the car
     cm x, y, z], or nothing when they sit as usual */
  function mine() {
    var drive = RC.driveBy, ps = RC.player.state;
    var pose = drive && ps.mode === 'driving' && ps.car && drive.pose();
    var hand = pose && drive.hand();
    if (!hand) return [];
    var mesh = ps.car.mesh || RC.car.mesh;
    mesh.updateWorldMatrix(true, false);
    var at = mesh.worldToLocal(hand.clone()), aim = drive.aim();
    return [aim ? GUNS.indexOf(drive.weapon()) : -1, mrad(pose.turn),
      aim ? mrad(Math.asin(aim.y)) : 0, Math.round(pose.blend * 100),
      Math.round(at.x * 100), Math.round(at.y * 100), Math.round(at.z * 100)];
  }

  function update(dt) {
    clock += dt;
    if (!RC.lan.id) return;
    var d = mine(), text = d.join();
    if (clock - saidAt < EVERY || text === said && (clock - saidAt < AGAIN || !d.length)) return;
    said = text;
    saidAt = clock;
    RC.lan.send('lean', d);
  }

  function valid(d) {
    if (!Array.isArray(d) || d.length && d.length !== 7 || !d.every(Number.isInteger)) return null;
    return !d.length || d[0] >= -1 && d[0] < GUNS.length && Math.abs(d[1]) <= 3142 &&
      Math.abs(d[2]) <= 1600 && d[3] >= 0 && d[3] <= 100 &&
      d.slice(4).every(function (v) { return Math.abs(v) <= 600; }) ? d : null;
  }

  /* what is drawn of one friend: eased towards the latest word */
  function drawn(a) {
    return a.lean || (a.lean = { blend: 0, turn: 0, pitch: 0, recoil: 0, hand: new THREE.Vector3(),
      guns: {}, gun: null, car: null, rolled: 0, flashed: -1e9 });
  }

  function towards(from, to, k) {
    return from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k;
  }

  function follow(f, word, dt) {
    var d = word && performance.now() - word.at < STALE && word.d;
    if (d && d.length) {
      var k = f.blend ? Math.min(1, dt * FOLLOW) : 1;
      f.turn = towards(f.turn, d[1] / 1000, k);
      f.pitch += (d[2] / 1000 - f.pitch) * k;
      f.hand.lerp(new THREE.Vector3(d[4], d[5], d[6]).multiplyScalar(0.01), k);
      f.id = d[0] < 0 ? null : GUNS[d[0]];
    } else f.id = null;
    var want = d && d.length ? d[3] / 100 : 0;
    f.blend += Math.max(-RAISE * dt, Math.min(RAISE * dt, want - f.blend));
    f.recoil = RC.driveBy.settle(f.recoil, dt);
  }

  function roll(f, mesh) {
    var glass = RC.models.vehicleGlass;
    if (f.car === mesh && f.rolled === f.blend) return;
    if (f.car && f.car !== mesh) glass.roll(f.car, -1, 0);
    glass.roll(mesh, -1, f.blend);
    f.car = f.blend ? mesh : null;
    f.rolled = f.blend;
  }

  function held(f, mesh, hand) {
    if (f.gun) f.gun.visible = false;
    f.gun = null;
    if (!f.id || !hand) return;
    var gun = f.gun = f.guns[f.id] || (f.guns[f.id] = RC.driveBy.model(f.id));
    if (!gun.parent) RC.core.scene.add(gun);
    gun.visible = true;
    gun.userData.flash.visible = performance.now() - f.flashed < FLASH;
    var yaw = mesh.rotation.y + f.turn, c = Math.cos(f.pitch);
    RC.driveBy.lay(gun, hand, new THREE.Vector3(-Math.sin(yaw) * c, Math.sin(f.pitch), -Math.cos(yaw) * c), f.recoil);
  }

  function pose(a, f, mesh, steer) {
    mesh.updateWorldMatrix(true, false);
    var hand = f.blend ? mesh.localToWorld(f.hand.clone()) : null;
    var seated = RC.models.driveByArm.seat(a.root, a.rig, mesh, steer, hand,
      hand && { blend: f.blend, turn: f.turn, recoil: f.recoil });
    held(f, mesh, seated ? hand : null);
    return seated;
  }

  function seat(a, id, mesh, steer, dt) {
    var f = drawn(a);
    follow(f, words[id], dt);
    f.steer = steer;
    f.seated = mesh;
    roll(f, mesh);
    return pose(a, f, mesh, steer);
  }

  function shot(a, id, gun, from) {
    var f = a && a.lean;
    if (!f || !f.seated || !f.gun || f.id !== gun) return false;
    f.recoil = RC.driveBy.rise(f.recoil, gun);
    f.flashed = performance.now();
    pose(a, f, f.seated, f.steer);
    f.gun.userData.muzzle.getWorldPosition(from);
    return true;
  }

  function leave(a) {
    var f = a.lean;
    if (!f) return;
    if (f.car) RC.models.vehicleGlass.roll(f.car, -1, 0);
    Object.keys(f.guns).forEach(function (id) { RC.core.scene.remove(f.guns[id]); });
    a.lean = null;
  }

  function init() {
    RC.lan.define('lean', { relay: true, valid: valid });
    RC.lan.on('lean', function (d, from) { words[from] = { d: d, at: performance.now() }; });
    RC.lan.on('leave', function (id) { delete words[id]; });
    RC.lan.on('end', function () { words = {}; said = ''; saidAt = -1e9; });
  }

  return { init: init, update: update, seat: seat, shot: shot, leave: leave };
})();
