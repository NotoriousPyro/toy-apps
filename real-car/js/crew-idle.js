/* One conversation per gathering. Pass already placed {root, rig, gait}
 * members to make(). While holstered call update(seconds) instead of gait.
 * Call stop() before reacting to danger or changing the group. */
window.RC = window.RC || {};
RC.crewIdle = (function () {
  'use strict';

  function ease(t) {
    t = Math.max(0, Math.min(1, t));
    return t * t * (3 - 2 * t);
  }

  function make(members) {
    var people = members.map(function (m) {
      var bones = [m.rig.spine, m.rig.armL, m.rig.elbowL];
      return {
        root: m.root, rig: m.rig, gait: m.gait || RC.gait.make(m.rig, m.root),
        bones: bones, base: bones.map(function () { return new THREE.Quaternion(); }),
        home: m.root.position.clone(), beat: Math.random() * 6, step: null
      };
    });
    var speaker = 0, listener = 0, time = 0, span = 0, clock = 0;
    var posing = false, turn = 0, glance = 0;

    function restore() {
      if (!posing) return;
      people.forEach(function (p) {
        p.bones.forEach(function (b, i) { b.quaternion.copy(p.base[i]); });
      });
      posing = false;
    }

    function room(p, end) {
      var player = RC.player && RC.player.state;
      if (player && player.mode === 'foot' && player.pos.distanceTo(end) < 0.85) return false;
      if (people.some(function (q) { return q !== p && q.root.position.distanceTo(end) < 1.1; })) return false;
      if (RC.pedestrians.near(end.x, end.z, 0.8).length) return false;
      return RC.crewCover.reachable(p.root.position, end);
    }

    function exchange() {
      speaker = listener;
      listener = (speaker + 1 + Math.floor(Math.random() * (people.length - 1))) % people.length;
      span = 2.4 + Math.random() * 2.3;
      time = 0;
      glance = Math.random() < 0.5 ? -0.23 : 0.23;
      turn++;
      /* One person moves at a time. Keep each short step near the
         original circle, even after many exchanges. */
      var p = people[listener], at = p.root.position;
      if (turn % 2) {
        var end = p.home.clone(), yaw = p.root.rotation.y;
        if (at.distanceTo(end) < 0.15) {
          var side = Math.random() < 0.5 ? -0.32 : 0.32;
          end.x += Math.cos(yaw) * side + Math.sin(yaw) * 0.13;
          end.z -= Math.sin(yaw) * side - Math.cos(yaw) * 0.13;
        }
        if (room(p, end)) p.step = { start: at.clone(), end: end };
      }
    }

    function update(dt) {
      if (people.length < 2 || dt <= 0) return;
      restore();
      /* A group can regroup somewhere else after an interruption. */
      if (!span) people.forEach(function (p) { p.home.copy(p.root.position); });
      clock += dt;
      time += dt;
      if (time >= span) exchange();
      var t = time / span;
      var emphasis = ease(t / 0.22) * ease((0.86 - t) / 0.3);
      people.forEach(function (p, i) {
        var at = p.root.position, rig = p.rig, speaking = i === speaker;
        if (p.step && time > 0.45) {
          var progress = (time - 0.45) / 0.75;
          if (room(p, p.step.end)) at.lerpVectors(p.step.start, p.step.end, ease(progress));
          else p.step = null;
          if (progress >= 1) p.step = null;
        }

        var other = people[speaking ? listener : speaker].root.position;
        var yaw = p.root.rotation.y, want = Math.atan2(at.x - other.x, at.z - other.z);
        var delta = Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw));
        var limit = dt * (speaking ? 1.75 : 1.3);
        yaw += Math.max(-limit, Math.min(limit, delta * (1 - Math.exp(-3 * dt))));
        p.root.rotation.y = yaw;
        p.gait.step(dt, at.x, at.y, at.z, yaw);
        p.bones.forEach(function (b, j) { p.base[j].copy(b.quaternion); });

        /* The heads share the spine bone. Let the shoulders lead a glance,
           then settle over the planted foot. Keep the gun hand at rest. */
        var sway = Math.sin(clock * 1.45 + p.beat);
        rig.spine.rotation.z += 0.052 * sway;
        rig.spine.rotation.y += Math.max(-0.28, Math.min(0.28, delta)) * emphasis;
        if (i === listener) {
          rig.spine.rotation.y += glance * ease(t / 0.14) * ease((0.4 - t) / 0.2);
        }
        if (speaking) {
          var beat = emphasis * (0.78 + 0.22 * Math.sin(4 * Math.PI * t));
          rig.armL.rotation.x += 0.36 * beat;
          rig.armL.rotation.z -= (turn % 3 ? 0.22 : 0.42) * beat;
          rig.elbowL.rotation.x += (turn % 3 ? 1.15 : 0.73) * beat;
          rig.spine.rotation.x -= 0.065 * emphasis;
        } else if (i === listener) {
          rig.spine.rotation.x -= 0.085 * ease((t - 0.45) / 0.1) * ease((0.74 - t) / 0.15);
        }
      });
      posing = true;
    }

    function stop() {
      restore();
      people.forEach(function (p) { p.step = null; });
      span = 0;
    }
    return { update: update, stop: stop };
  }

  return { make: make };
})();
