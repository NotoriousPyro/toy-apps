/* Pose layer for the player rig. The caller restores it before the next
   locomotion pose, then updates it afterwards. The release result is a
   world transform; ownership, pickup and the drop are the caller's job. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.surrenderPose = (function () {
  'use strict';

  var releaseAt = 0.55, duration = 1.22;
  var names = ['armR', 'elbowR', 'armL', 'elbowL'];
  var lowered = [[0.12, 0, 0.2], [0.38, 0, 0.08], [0.12, 0, -0.18], [0.45, 0, -0.12]];
  var raised = [[0.54, 0, 0.65], [2.18, 0.1, 0.35], [0.62, 0, -0.64], [2.24, -0.1, -0.4]];

  function ease(t) {
    t = Math.max(0, Math.min(1, t));
    return t * t * (3 - 2 * t);
  }

  function targets(angles) {
    return angles.map(function (a) {
      return new THREE.Quaternion().setFromEuler(new THREE.Euler(a[0], a[1], a[2], 'XYZ'));
    });
  }

  function create(body, weapon) {
    var rig = body.rig;
    var support = weapon && weapon.userData.sighted ? 1 : 0;
    var bones = names.map(function (name) { return rig[name]; });
    var start = bones.map(function (bone) { return bone.quaternion.clone(); });
    var base = start.map(function (q) { return q.clone(); });
    var low = targets(lowered), high = targets(raised);
    var elapsed = 0, applied = false, released = false, weight = 1;

    function restore() {
      if (!applied) return;
      bones.forEach(function (bone, i) { bone.quaternion.copy(base[i]); });
      applied = false;
    }

    function pose(t) {
      var stage = t < releaseAt ? ease(t / releaseAt) : ease((t - releaseAt) / (duration - releaseAt));
      bones.forEach(function (bone, i) {
        bone.quaternion.copy(t < releaseAt ? start[i] : low[i])
          .slerp(t < releaseAt ? low[i] : high[i], stage);
        bone.quaternion.slerp(base[i], 1 - weight);
      });
      if (rig.grip) {
        var open = weapon ? ease((t - releaseAt + 0.14) / 0.14) : 1;
        rig.grip((1 - open) * weight, (1 - open) * weight * support * (1 - ease(t / 0.28)));
      }
    }

    function update(dt, active) {
      restore();
      if (!(dt > 0)) return null;
      if (!active && elapsed === 0) return null;
      bones.forEach(function (bone, i) { base[i].copy(bone.quaternion); });
      applied = true;
      var next = elapsed;
      if (active) {
        weight = Math.min(1, weight + dt * 5);
        next = Math.min(duration, elapsed + dt);
      } else if (!released) {
        next = Math.max(0, elapsed - dt * 2.4);
        weight = Math.max(0, weight - dt * 4.5);
      } else {
        weight = Math.max(0, weight - dt * 4.5);
      }
      var drop = null;
      if (active && !released && next >= releaseAt) {
        pose(releaseAt);
        released = true;
        if (weapon) {
          drop = {
            position: weapon.getWorldPosition(new THREE.Vector3()),
            quaternion: weapon.getWorldQuaternion(new THREE.Quaternion())
          };
        }
      }
      elapsed = next;
      if (!active && weight === 0) {
        restore();
        if (!released) {
          elapsed = 0;
          bones.forEach(function (bone, i) { start[i].copy(bone.quaternion); });
        }
      } else pose(elapsed);
      return drop;
    }

    return { restore: restore, update: update,
      /* 0 once a broken-off surrender has blended all the way back */
      get weight() { return elapsed ? weight : 0; },
      get released() { return released; },
      get handsUp() { return elapsed >= duration && weight === 1; } };
  }

  return { create: create, releaseAt: releaseAt, duration: duration };
})();
