/* Real Car — js/models/wound-poses.js: how a shot person looks, from the
 * shared wound state (js/wounds.js).
 *
 *   on their feet  leans off the hurt side and holds the wound; a hurt leg
 *                  steps short and stiff, a hurt arm hangs or is drawn in
 *   down, alive    a hand to the wound, breathing and stirring where they lie, weaker as they bleed
 *   dead           sinks back to how the fall left them: no new fall, no snap
 *
 * It lays small turns over whatever already posed the bones (gait, ragdoll)
 * and takes them off again before the next frame.
 *
 * RC.woundPoses = {
 *   watch(root, state)  somebody who was hit; state defaults to
 *                       root.userData.wounds (a LAN owner passes its own)
 *   restore()           before anything poses this frame
 *   apply(dt, eye)      after everything has; eye: skip those far from it
 *   reset()
 * } */
window.RC = window.RC || {};
RC.woundPoses = (function () {
  'use strict';

  var FAR = 90, SETTLE = 1.6;
  var NAMES = ['spine', 'leg-l', 'leg-r', 'knee-l', 'knee-r', 'arm-l', 'arm-r', 'elbow-l', 'elbow-r'];
  var watched = [], touched = [];
  var turn = null, axis = null, spot = null;

  function bonesOf(root) {
    var bones = {};
    root.traverse(function (o) { if (o.isBone) bones[o.name] = o; });
    return NAMES.every(function (n) { return bones[n]; }) ? bones : null;
  }

  function watch(root, state) {
    if (!root || watched.some(function (w) { return w.root === root; })) {
      if (state) watched.forEach(function (w) { if (w.root === root) w.state = state; });
      return;
    }
    var bones = bonesOf(root);
    if (bones) watched.push({ root: root, bones: bones, state: state || null, t: 0, lying: 0, signs: null });
  }

  function restore() {
    for (var i = touched.length - 1; i >= 0; i--) touched[i][0].quaternion.copy(touched[i][1]);
    touched.length = 0;
  }

  function twist(bone, x, y, z) {
    if (!x && !y && !z) return;
    touched.push([bone, bone.quaternion.clone()]);
    turn = turn || new THREE.Quaternion();
    axis = axis || new THREE.Euler();
    bone.quaternion.multiply(turn.setFromEuler(axis.set(x, y, z)));
  }

  /* That share of the way from what it does now to a set turn of the joint. */
  function toward(bone, share, x, y, z) {
    touched.push([bone, bone.quaternion.clone()]);
    turn = turn || new THREE.Quaternion();
    axis = axis || new THREE.Euler();
    bone.quaternion.slerp(turn.setFromEuler(axis.set(x || 0, y || 0, z || 0)), share);
  }

  /* Upper arm and elbow that put a hand there, found on the people's own
     skeleton; [left, right]. */
  var BELLY = [[0.4, -0.8, 0.4, 0.8], [0.2, 1.2, 0, 1]];
  var CRADLE = [[0.4, -1, 0.2, 1], [0, 1, 0.2, 1.2]];
  var SUPPORT = [[0.6, -1.2, 0.4, 1.2], [0.8, 1.2, -0.6, 1]];
  var HEAD = [[1.2, -0.8, -0.2, 2.2], [1.2, 1, 0.4, 2.2]];

  function hand(b, side, place, share) {
    var p = place[side === 'l' ? 0 : 1];
    toward(b['arm-' + side], share, p[0], p[1], p[2]);
    toward(b['elbow-' + side], share, p[3]);
  }

  /* the worst wound of each kind, armour not counted */
  function hurts(state) {
    var out = { leg: null, arm: null, body: null, head: false };
    state.wounds.forEach(function (w) {
      if (w.armoured) return;
      if (w.part === 'leg' || w.part === 'arm') out[w.part] = w.side || 'R';
      else if (w.part === 'head') out.head = true;
      else out.body = w.side || 'C';
    });
    return out;
  }

  /* On their feet. */
  function guard(w, state) {
    var b = w.bones, h = hurts(state);
    if (h.leg) {
      var s = h.leg.toLowerCase(), off = h.leg === 'L' ? -1 : 1;
      toward(b['leg-' + s], 0.4);          /* a short, stiff step */
      toward(b['knee-' + s], 0.55);
      twist(b.spine, -0.08, 0, 0.13 * off);
    }
    if (h.arm) {
      /* drawn in across the belly, the other hand under it */
      var a = h.arm.toLowerCase(), side = h.arm === 'L' ? -1 : 1;
      hand(b, a, CRADLE, 0.9);
      hand(b, a === 'l' ? 'r' : 'l', SUPPORT, 0.85);
      twist(b.spine, -0.1, 0, 0.07 * side);
    } else if (h.body) {
      /* bent over a hand held to it */
      hand(b, h.body === 'L' ? 'r' : 'l', BELLY, 0.92);
      twist(b.spine, -0.22, 0, 0);
    } else if (h.head) {
      hand(b, 'l', HEAD, 0.9);
      twist(b.spine, -0.16, 0, 0);
    }
  }

  /* Which way of turning this hinge lifts its far end off the ground. */
  function lifts(root, bone, reach) {
    function height(angle) {
      var was = bone.quaternion.clone();
      bone.rotateX(angle);
      bone.updateWorldMatrix(true, false);
      var y = bone.localToWorld(spot.set(0, -reach, 0)).y;
      bone.quaternion.copy(was);
      bone.updateWorldMatrix(false, false);
      return y;
    }
    spot = spot || new THREE.Vector3();
    return height(0.3) > height(-0.3) ? 1 : -1;
  }

  /* Down and alive. strength 1 just fallen, small near the end. */
  function stir(w, state, strength, ease) {
    var b = w.bones, t = w.t, h = hurts(state);
    var grow = Math.min(1, Math.max(0, (w.lying - SETTLE) / 1.2));
    if (!grow) return;
    if (!w.signs) {
      var knee = h.leg ? h.leg.toLowerCase() : 'r', elbow = h.arm === 'L' ? 'r' : 'l';
      w.signs = { knee: knee, elbow: elbow,
        up: lifts(w.root, b['knee-' + knee], 0.42), raise: lifts(w.root, b['elbow-' + elbow], 0.26) };
    }
    var k = grow * ease * (0.3 + 0.7 * strength);
    /* the other hand goes to the wound and stays there */
    var held = 0.9 * grow * ease;
    if (h.arm) hand(b, h.arm === 'L' ? 'r' : 'l', SUPPORT, held);
    else if (h.body) hand(b, h.body === 'L' ? 'r' : 'l', BELLY, held);
    else if (h.head) hand(b, 'l', HEAD, held);
    /* quick, shallow breaths */
    var breath = Math.sin(t * 3.4);
    twist(b.spine, 0.06 * breath * k, 0, 0);
    /* a knee drawn up and let down again */
    var draw = Math.pow(Math.max(0, Math.sin(t * 1.3)), 2);
    twist(b['knee-' + w.signs.knee], w.signs.up * 1.1 * draw * k, 0, 0);
    /* a hand moving at the wound */
    var reach = 0.5 + 0.5 * Math.sin(t * 1.5 + 2);
    var holding = (h.arm || h.body) && w.signs.elbow === (h.arm === 'L' || h.body === 'L' ? 'r' : 'l') ||
      h.head && w.signs.elbow === 'l';
    twist(b['elbow-' + w.signs.elbow], holding ? 0.25 * reach * k
      : w.signs.raise * (0.2 + 0.9 * reach) * k, 0, 0);
  }

  function apply(dt, eye) {
    restore();
    for (var i = watched.length - 1; i >= 0; i--) {
      var w = watched[i], data = w.root.userData, state = w.state || data.wounds;
      /* gone, or walking again as somebody new */
      if (!w.root.parent || !state || data.woundsFell && !data.shotDown) {
        watched.splice(i, 1);
        continue;
      }
      if (state.outcome === 'unhurt' || !w.root.visible) continue;
      if (eye && Math.hypot(w.root.position.x - eye.x, w.root.position.z - eye.z) > FAR) continue;
      var lying = !!data.shotDown;
      if (!lying) {
        w.lying = 0;
        w.signs = null;
        if (state.outcome !== 'dead') guard(w, state);
        continue;
      }
      w.lying += dt;
      var left = Math.max(0, Math.min(1, (1 - state.bleed) / 0.45));
      if (state.outcome === 'dead') {
        /* what was still held sinks to how the fall left them */
        if (!w.ease) continue;                       /* killed outright */
        w.ease = Math.max(0, w.ease - dt / 1.5);
      } else {
        w.ease = 1;
        w.t += dt * (0.5 + 0.5 * left);
        w.strength = left;
      }
      if (w.ease) stir(w, state, w.strength, w.ease);
    }
  }

  function reset() {
    restore();
    watched.length = 0;
  }

  return { watch: watch, restore: restore, apply: apply, reset: reset };
})();
