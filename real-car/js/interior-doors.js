/* Real Car — the doors inside a house: open and close them from either side.
 *
 * RC.interiorDoors = {
 *   action(home, pos)  null, or { text, hint, run } for the door in reach
 *   update(home)       every frame; home is the house he is in, or null
 *   reset()            every door open again, without a sound
 * }
 *
 * The leaves are those of models/interiors.js (userData.doors), in the plan
 * of their house: rotation 0 hangs open, door.closed is shut. A leaf never
 * pushes into him: it swings back to where it came from. */
window.RC = window.RC || {};
RC.interiorDoors = (function () {
  'use strict';

  var REACH = 1;         /* m from the handle or the doorway */
  var CLEAR = 0.24;      /* m between him and a moving leaf */
  var SWING = 0.7;       /* s from open to shut */
  var PIECES = 6;        /* of the leaf, for walking into */

  var fitted = [];       /* every leaf met so far */
  var last = 0;

  function dirAt(it, angle) {
    var a = angle - it.door.closed, c = Math.cos(a), s = Math.sin(a);
    return { x: it.shut.x * c + it.shut.z * s, z: -it.shut.x * s + it.shut.z * c };
  }

  /* m from a point in the plan to the leaf hanging at an angle */
  function gap(it, angle, x, z) {
    var d = dirAt(it, angle);
    var t = Math.max(0, Math.min(it.door.width, (x - it.x) * d.x + (z - it.z) * d.z));
    return Math.hypot(x - it.x - d.x * t, z - it.z - d.z * t);
  }

  /* the leaf as a row of small boxes, so a half open one is no wide block */
  function solid(it) {
    var d = dirAt(it, it.door.object.rotation.y), n = it.door.width / PIECES;
    it.pieces.forEach(function (b, i) {
      var ax = it.x + d.x * n * i, bx = ax + d.x * n, az = it.z + d.z * n * i, bz = az + d.z * n;
      b.x0 = Math.min(ax, bx) - 0.025; b.x1 = Math.max(ax, bx) + 0.025;
      b.z0 = Math.min(az, bz) - 0.025; b.z1 = Math.max(az, bz) + 0.025;
    });
  }

  /* how a leaf lies in its plan: its hinge and which way it is shut */
  function lie(door) {
    var x = door.object.position.x, z = door.object.position.z;
    var sx = (door.shut.x0 + door.shut.x1) / 2 - x, sz = (door.shut.z0 + door.shut.z1) / 2 - z;
    var len = Math.hypot(sx, sz);
    return { door: door, x: x, z: z, shut: { x: sx / len, z: sz / len } };
  }

  /* the leaf shut and open, each [hinge x, z, end x, z] */
  function segments(door) {
    var it = lie(door);
    return [door.closed, 0].map(function (angle) {
      var d = dirAt(it, angle);
      return [it.x, it.z, it.x + d.x * door.width, it.z + d.z * door.width];
    });
  }

  function fit(home, door, floor) {
    if (door.fitted) return door.fitted;
    var colliders = (floor || RC.homes.data(home)).colliders, o = door.object;
    var it = lie(door);
    it.home = home;
    it.swing = null;
    it.pieces = [];
    colliders.splice(colliders.indexOf(door.collider), 1);
    for (var i = 0; i < PIECES; i++) it.pieces.push({ top: door.shut.top });
    Array.prototype.push.apply(colliders, it.pieces);

    var yaw = Math.atan2(-it.shut.z, it.shut.x);
    var latch = it.latch = RC.models.interiorLatch.create(
      { width: door.width, hand: door.closed < 0 ? 'right' : 'left' });
    var leaf = new THREE.Group();
    leaf.rotation.y = yaw - door.closed;
    leaf.add(latch.leaf);
    o.add(leaf);
    latch.frame.position.copy(o.position);
    latch.frame.rotation.y = yaw;
    o.parent.add(latch.frame);
    solid(it);
    fitted.push(it);
    door.fitted = it;
    return it;
  }

  function isShut(it) { return it.door.object.rotation.y === it.door.closed; }

  function press(it) {
    var from = it.door.object.rotation.y, to;
    if (it.swing) to = it.swing.to === 0 ? it.door.closed : 0;   /* the other way */
    else to = Math.abs(from) < Math.abs(it.door.closed) / 2 ? it.door.closed : 0;
    var wait = isShut(it);
    if (wait) it.latch.use();
    it.swing = { from: from, to: to, t: 0, wait: wait, back: false };
  }

  function action(home, pos) {
    if (!home || !home.inside || !RC.models.interiorLatch) return null;
    var at = home.shell.worldToLocal(new THREE.Vector3(pos.x, 0, pos.z));
    var best = null, near = REACH;
    RC.homes.data(home).doors.forEach(function (door) {
      var it = fit(home, door), angle = door.object.rotation.y;
      var d = dirAt(it, angle), w = door.width - 0.1;
      var far = Math.min(Math.hypot(at.x - it.x - d.x * w, at.z - it.z - d.z * w),
        gap(it, door.closed, at.x, at.z));
      if (far < near) { near = far; best = it; }
    });
    if (!best) return null;
    var shutting = best.swing ? best.swing.to === best.door.closed :
      Math.abs(best.door.object.rotation.y - best.door.closed) < Math.abs(best.door.closed) / 2;
    var text = (best.swing ? !shutting : shutting) ? 'Open' : 'Close';
    return {
      text: text,
      hint: 'Press F to ' + text.toLowerCase() + ' the door',
      run: function () { press(best); }
    };
  }

  function move(it, dt) {
    var s = it.swing, o = it.door.object, prev = o.rotation.y;
    if (!s) return;
    if (s.wait) {
      if (!it.latch.ready) return;
      s.wait = false;
    }
    var span = Math.abs(s.to - s.from), time = SWING * span / Math.abs(it.door.closed) || 0.01;
    var t = Math.min(1, s.t + dt / time);
    var next = t === 1 ? s.to : s.from + (s.to - s.from) * t * t * (3 - 2 * t);
    var ps = RC.player && RC.player.state;
    if (ps && ps.mode === 'foot') {
      var at = it.home.shell.worldToLocal(new THREE.Vector3(ps.pos.x, 0, ps.pos.z));
      var near = gap(it, next, at.x, at.z);
      if (near < CLEAR && near < gap(it, prev, at.x, at.z) - 1e-4) {
        it.latch.update(0, 0.2);             /* lets the lever go */
        if (!s.back && RC.hud) RC.hud.flash('Step back from the door');
        /* back where it came from; in the way of that too, it stays */
        it.swing = s.back ? null : { from: prev, to: s.from, t: 0, wait: false, back: true };
        return;
      }
    }
    s.t = t;
    o.rotation.y = next;
    if (RC.lanMotion) RC.lanMotion.door(it.home, it.door, next / it.door.closed);
    solid(it);
    if (RC.interiorDoorSound) RC.interiorDoorSound.update(it.door, prev);
    if (t === 1) it.swing = null;
  }

  function update(home) {
    var now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!home || !home.inside || !RC.models.interiorLatch) return;
    if (RC.app && RC.app.getState() !== 'play') return;
    RC.homes.data(home).doors.forEach(function (door) {
      var it = fit(home, door);
      move(it, dt);
      it.latch.update(dt, door.object.rotation.y - door.closed);
    });
  }

  function reset() {
    fitted.forEach(function (it) {
      it.swing = null;
      it.door.object.rotation.y = 0;
      it.latch.update(0, 0.2);
      it.latch.update(1, it.door.closed);
      solid(it);
    });
  }

  function setRemote(home, floor, door, fraction) {
    var it = fit(home, door, floor);
    it.swing = null;
    door.object.rotation.y = fraction * door.closed;
    solid(it);
  }

  return { segments: segments, setRemote: setRemote, action: action, update: update, reset: reset };
})();
