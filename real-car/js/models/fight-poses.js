/* Real Car — fighting moves for any skinned person: the player and the people
 * in the street (original work, built in code).
 *
 *   var f = RC.fightPoses.make(rig, root)   one per rig, null without a rig
 *
 * Each frame, in this order, as with activeBalance:
 *   f.restore()       takes the last frame's move off the bones
 *   (the caller walks or stands the figure)
 *   f.update(dt, aim) lays the move over it; aim (optional, world point) is
 *                     what a fist or boot goes for
 *
 *   f.punch()         jab and cross by turns; false while a blow is going on
 *   f.kick()          the right leg, from a planted left one; false likewise
 *   f.guard(on)       both arms up; he can walk like that
 *   f.hit(push, k)    something lands: push (world direction) is where it
 *                     sends him, k 0..1 how hard. A raised guard takes most
 *   f.stop()          all of it off at once
 *
 *   f.busy            a blow or a recoil is going on
 *   f.contact         null, or for the one frame in which a blow is fully out:
 *                     { kind: 'punch'|'kick', limb: 'handL'|'handR'|'footR',
 *                       point }  point: where the fist or boot is, world
 *   f.limb(name, out) that point at any time ('handL', 'handR', 'footL',
 *                     'footR')
 *   f.reach           { punch, kick }, m from the middle of him to the point
 *                     of a full blow, for his size
 *
 * RC.fightPoses.MOVES gives the seconds of windup, strike and recovery. */
window.RC = window.RC || {};
RC.fightPoses = (function () {
  'use strict';

  var MOVES = {
    punch: { windup: 0.12, strike: 0.09, recover: 0.24 },
    kick: { windup: 0.22, strike: 0.11, recover: 0.34 }
  };
  var RECOIL = 0.42;          /* s */
  var BLOCKED = 0.35;         /* how much of a blow a raised guard lets through */

  /* arm: swing forward, inward; turn brings the forearm in front; elbow bend */
  var GUARD = { arm: 0.75, inward: 0.04, turn: 0.62, elbow: 2.1 };
  var COCKED = { arm: 0.25, inward: 0.03, turn: 0.45, elbow: 2.25 };
  var OUT = { arm: 1.55, inward: 0.2, turn: 0, elbow: 0.04 };

  var BONES = ['spine', 'legL', 'legR', 'armL', 'armR', 'kneeL', 'kneeR', 'elbowL', 'elbowR', 'footL', 'footR'];

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function mix(a, b, k) { return a + (b - a) * k; }
  function ease(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }

  function make(rig, root) {
    if (!rig || !rig.elbowL || !rig.footL) return null;
    if (rig.fight) return rig.fight;

    var held = BONES.map(function (n) { return { b: rig[n], p: new THREE.Vector3(), q: new THREE.Quaternion() }; });
    var holding = false;
    var move = null, t = 0, side = 1, next = 1;
    var up = false, raise = 0;
    var recoil = 1, back = 0, over = 0, force = 0;
    var cut = 0;                   /* 1..0 while a hit takes him out of his own blow */
    var joltBack = 0, joltOver = 0;
    var v = new THREE.Vector3();

    /* the middle of the palm from the elbow, the left one mirrored */
    var palm = {
      handR: rig.palmR.clone().sub(rig.elbowR.position),
      handL: new THREE.Vector3(-rig.palmR.x, rig.palmR.y, rig.palmR.z).sub(rig.elbowL.position)
    };
    root.updateMatrixWorld(true);
    var size = rig.spine.parent.getWorldScale(new THREE.Vector3()).y;
    var legLength = -(rig.kneeL.position.y + rig.footL.position.y) + 0.07;
    var f = { busy: false, contact: null };
    f.reach = {
      punch: (rig.elbowR.position.length() + palm.handR.length()) * size + 0.18,
      kick: legLength * size * 0.95
    };

    f.limb = function (name, out) {
      out = out || new THREE.Vector3();
      if (palm[name]) {
        var elbow = name === 'handR' ? rig.elbowR : rig.elbowL;
        elbow.updateWorldMatrix(true, false);
        return out.copy(palm[name]).applyMatrix4(elbow.matrixWorld);
      }
      var foot = name === 'footR' ? rig.footR : rig.footL;
      foot.updateWorldMatrix(true, false);
      return out.set(0, 0, -0.08).applyMatrix4(foot.matrixWorld);
    };

    function start(name) {
      if (move || recoil < 0.6) return false;
      move = name;
      cut = 0;
      t = 0;
      return true;
    }
    f.punch = function () {
      if (!start('punch')) return false;
      next = -next;
      side = next;                 /* left first, the lead hand */
      return true;
    };
    f.kick = function () {
      if (!start('kick')) return false;
      side = 1;
      return true;
    };
    f.guard = function (on) { up = !!on; };
    f.hit = function (push, k) {
      k = clamp(k === undefined ? 0.6 : k, 0, 1);
      var yaw = root.rotation.y, s = Math.sin(yaw), c = Math.cos(yaw);
      var x = push.x * c - push.z * s, z = push.x * s + push.z * c, d = Math.hypot(x, z) || 1;
      /* a guard only covers the front */
      if (raise > 0.6 && z / d > 0.4) k *= BLOCKED;
      over = x / d;
      back = z / d;
      force = k;
      recoil = 0;
      if (k > 0.3 && move && !cut) cut = 1;    /* knocked out of his own blow */
    };
    f.restore = function () {
      if (!holding) return;
      held.forEach(function (h) { h.b.position.copy(h.p); h.b.quaternion.copy(h.q); });
      holding = false;
    };
    f.stop = function () {
      f.restore();
      if (rig.fists) rig.fists(0, 0);
      move = null; cut = 0; up = false; raise = 0; recoil = 1; joltBack = joltOver = 0;
      f.busy = false; f.contact = null;
    };

    /* one arm towards a pose, by the part w from what the walk made of it */
    function arm(which, pose, w, lift) {
      var a = which < 0 ? rig.armL : rig.armR, e = which < 0 ? rig.elbowL : rig.elbowR;
      a.rotation.x = mix(a.rotation.x, pose.arm + (lift || 0), w);
      a.rotation.y = mix(a.rotation.y, which * pose.turn, w);
      a.rotation.z = mix(a.rotation.z, -which * pose.inward, w);
      e.rotation.x = mix(e.rotation.x, pose.elbow, w);
    }
    function between(a, b, k) {
      return { arm: mix(a.arm, b.arm, k), inward: mix(a.inward, b.inward, k), turn: mix(a.turn, b.turn, k),
        elbow: mix(a.elbow, b.elbow, k) };
    }
    /* the hips go dx, dz over the feet; the legs lean so the soles stay */
    function shift(dx, dz) {
      [rig.spine, rig.legL, rig.legR].forEach(function (b) { b.position.x += dx; b.position.z += dz; });
      [rig.legL, rig.legR].forEach(function (leg, i) {
        leg.rotation.x += dz / legLength;
        leg.rotation.z -= dx / legLength;
        var foot = i ? rig.footR : rig.footL;
        foot.rotation.x -= dz / legLength;
        foot.rotation.z += dx / legLength;
      });
    }

    f.update = function (dt, aim) {
      f.restore();
      f.contact = null;
      raise += clamp((up ? 1 : 0) - raise, -dt / 0.22, dt / 0.14);
      if (recoil < 1) recoil = Math.min(1, recoil + dt / RECOIL);
      var name = move, m = move && MOVES[move], out = 0, wind = 0, weight = 0, landed = false;
      if (m) {
        var was = t, full = m.windup + m.strike;
        if (!cut) t += dt;
        if (t < m.windup) wind = ease(t / m.windup);
        else if (t < full) { out = (t - m.windup) / m.strike; out *= out; wind = 1; }
        else { out = 1 - ease((t - full) / m.recover); wind = out; }
        weight = t < full ? ease(t / m.windup) : 1 - ease((t - full - m.recover * 0.4) / (m.recover * 0.6));
        if (was < full && t >= full) { out = wind = weight = 1; landed = true; }
        if (cut) {                 /* the limb drops from where it was */
          cut = Math.max(0, cut - dt / 0.14);
          var left = ease(cut);
          out *= left; wind *= left; weight *= left;
          if (!cut) t = full + m.recover;
        }
      }
      f.busy = !!move || recoil < 1;
      var jolt = recoil < 1 ? Math.sin(Math.PI * Math.pow(recoil, 0.5)) * force : 0;
      /* a second hit starts from where the first one has him */
      var follow = 1 - Math.exp(-35 * dt);
      joltBack += (back * jolt - joltBack) * follow;
      joltOver += (over * jolt - joltOver) * follow;
      jolt = Math.hypot(joltBack, joltOver);
      if (jolt < 0.002) jolt = 0;
      if (!m && raise <= 0 && !jolt) {
        if (rig.fists) rig.fists(0, 0);
        return;
      }

      held.forEach(function (h) { h.p.copy(h.b.position); h.q.copy(h.b.quaternion); });
      holding = true;
      var lift = 0;
      if (aim) {
        rig.armR.updateWorldMatrix(true, false);
        v.setFromMatrixPosition(rig.armR.matrixWorld);
        lift = clamp(Math.atan2(aim.y - v.y, Math.max(0.2, Math.hypot(aim.x - v.x, aim.z - v.z))), -0.6, 0.5);
      }

      var ready = Math.max(raise, m ? weight : 0);
      if (rig.fists) rig.fists(ready, ready);   /* only a change moves the skin */
      if (ready > 0) {
        [-1, 1].forEach(function (s) { arm(s, GUARD, ready); });
        rig.spine.rotation.x -= 0.1 * ready;          /* chin down behind the hands */
      }
      if (move === 'punch') {
        var pose = between(COCKED, OUT, out);
        arm(side, between(GUARD, pose, wind), weight, lift * out);
        /* the shoulder behind the fist, the weight onto the front foot */
        rig.spine.rotation.y += side * (-0.22 * wind + 0.62 * out);
        rig.spine.rotation.x -= 0.14 * out;
        shift(0, -(side > 0 ? 0.11 : 0.07) * out * size);
      } else if (move === 'kick') {
        /* knee up, the shin snaps out, weight over the left foot */
        var high = 1.45;
        if (aim) {
          rig.legR.updateWorldMatrix(true, false);
          v.setFromMatrixPosition(rig.legR.matrixWorld);
          high = clamp(1.57 + Math.atan2(aim.y - v.y, Math.max(0.2, Math.hypot(aim.x - v.x, aim.z - v.z))), 1.0, 1.85);
        }
        rig.legR.rotation.x = mix(rig.legR.rotation.x, mix(1.15, high, out), wind);
        rig.kneeR.rotation.x = mix(rig.kneeR.rotation.x, mix(-1.9, -0.08, out), wind);
        rig.footR.rotation.x = mix(rig.footR.rotation.x, mix(0.1, -0.35, out), wind);
        rig.spine.rotation.x += 0.12 * wind + 0.22 * out;
        rig.spine.rotation.y += 0.25 * out;
        rig.spine.rotation.z += 0.08 * wind;
        var d = -0.1 * wind;
        rig.spine.position.x += d;
        rig.legR.position.x += d;
        rig.legL.position.x += d;
        rig.legL.rotation.z -= d / legLength;
        rig.footL.rotation.z += d / legLength;
        /* the arms go the other way to balance */
        rig.armR.rotation.x -= 0.75 * out;
        rig.elbowR.rotation.x -= 0.9 * out;
      }
      if (jolt) {
        rig.spine.rotation.x += 0.45 * joltBack;
        rig.spine.rotation.z -= 0.4 * joltOver;
        rig.spine.rotation.y += 0.25 * joltOver;
        shift(0.08 * joltOver * size, 0.09 * joltBack * size);
        [-1, 1].forEach(function (s) {
          var a = s < 0 ? rig.armL : rig.armR;
          a.rotation.z += s * 0.35 * jolt * (1 - raise);
          a.rotation.x -= 0.2 * joltBack;
        });
      }

      if (move && t >= m.windup + m.strike + m.recover) move = null;
      if (landed) {
        var limb = name === 'kick' ? 'footR' : side > 0 ? 'handR' : 'handL';
        f.contact = { kind: name, limb: limb, point: f.limb(limb) };
      }
    };

    rig.fight = f;
    return f;
  }

  return { make: make, MOVES: MOVES };
})();
