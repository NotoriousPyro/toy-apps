/* Real Car — js/models/active-balance.js: how a person answers contact.
 * Gentle contact bends and sways him while he goes on as before; in a narrow
 * place he turns side on and puts a hand out; a harder push hands the whole
 * figure to RC.officerRagdoll, which steps, stumbles or falls and gets up,
 * and the figure eases back afterwards.
 *
 * RC.activeBalance.create(figure, options) -> body, or null without a
 * skinned figure. figure is any person of RC.models.characters.skin() (the
 * walk rig), standing with its origin on the ground. options.ground(x, z)
 * gives the height under him where it is not the road's.
 *
 * Each frame, in this order:
 *   body.restore()      takes last frame's sway off the bones, so that the
 *                       walk or aim pose starts from what it left
 *   (the caller poses and moves the figure, unless body.owns)
 *   body.update(dt, obstacles) -> body.state
 *
 * body.contact(direction, speed, height)
 *        something runs into him: direction is where it pushes him (world),
 *        speed in m/s how fast it closes on him, height in m above his feet
 * body.squeeze(angle)  turn the shoulders side on by angle (rad, plus to his
 *                      left); call it every frame while the gap lasts
 * body.brace(point)    put the nearer hand on a place (world); every frame
 * body.stop()          everything back to rest, at once
 *
 * body.owns            true while the figure's position, heading and bones
 *                      are the body's: do not move or pose it then
 * body.state = { phase, sway }
 *   phase: 'steady', 'swaying', 'stumbling', 'falling', 'down', 'rising',
 *   'recovering'
 * obstacles are objects the falling body cannot pass: cars, or anything with
 * userData.size = { x, z, height }, centred on its position. */
window.RC = window.RC || {};
RC.activeBalance = (function () {
  'use strict';

  var SHOVE = 0.9;          /* m/s: from here the feet have to answer */
  var FLOORS = 2.6;         /* m/s: and from here they cannot */
  var LEG_TURN = 14;        /* rad/s */
  var RECOVER = 0.35;       /* s back from the body's pose to the walk */
  var SETTLED = 0.4;        /* s of standing still before that */
  var STIFF = 70, DAMP = 11;
  var MOST_LEAN = 0.3, MOST_TWIST = 1.35;
  var BONES = ['spine', 'leg-l', 'leg-r', 'knee-l', 'knee-r', 'arm-l', 'arm-r', 'elbow-l', 'elbow-r'];

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  function create(figure, options) {
    var bone = {};
    figure.traverse(function (o) { if (o.isBone) bone[o.name] = o; });
    if (!BONES.every(function (n) { return bone[n]; })) return null;
    var ragdoll = RC.officerRagdoll && RC.officerRagdoll.create(figure, options);
    if (!ragdoll) return null;

    var pivot = bone.spine.parent;
    var up = new THREE.Vector3(0, 1, 0);
    var lean = new THREE.Vector3(), rate = new THREE.Vector3();  /* rad, over the ground */
    var twist = 0, twistRate = 0, twistTo = 0;
    var reach = 0, place = new THREE.Vector3(), asked = false, side = 'r';
    var saved = [], posed = false;
    var still = 0, back = 0, from = null;
    var state = { phase: 'steady', sway: 0 };
    var body = { state: state, owns: false };

    function keep() {
      return BONES.map(function (n) { return { p: bone[n].position.clone(), q: bone[n].quaternion.clone() }; });
    }

    body.restore = function () {
      if (!posed) return;
      BONES.forEach(function (n, i) {
        bone[n].position.copy(saved[i].p);
        bone[n].quaternion.copy(saved[i].q);
      });
      posed = false;
    };

    body.contact = function (direction, speed, height) {
      var push = new THREE.Vector3(direction.x, 0, direction.z);
      if (!(speed > 0) || !push.lengthSq()) return;
      push.normalize();
      var high = clamp((height === undefined ? 1.1 : height) / 1.1, 0.3, 1.4);
      if (!body.owns && speed < SHOVE) {
        rate.addScaledVector(push, speed * 2.6 * high);
        return;
      }
      if (!body.owns) {
        body.restore();
        ragdoll.start();
        body.owns = true;
        from = null;
        lean.set(0, 0, 0);
        rate.set(0, 0, 0);
        twist = twistRate = reach = 0;
      }
      still = 0;
      ragdoll.shove(push.multiplyScalar(speed), high, speed >= FLOORS);
    };

    body.squeeze = function (angle) { twistTo = clamp(angle, -MOST_TWIST, MOST_TWIST); };

    body.brace = function (point) {
      if (!asked && reach < 0.05) {
        side = figure.worldToLocal(point.clone()).x < 0 ? 'l' : 'r';
      }
      place.copy(point);
      asked = true;
    };

    /* a turn about a level or upright axis of the world, on a bone */
    var q = new THREE.Quaternion(), parent = new THREE.Quaternion(), axis = new THREE.Vector3();
    function turn(b, worldAxis, angle) {
      b.parent.getWorldQuaternion(parent).invert();
      axis.copy(worldAxis).applyQuaternion(parent).normalize();
      b.quaternion.premultiply(q.setFromAxisAngle(axis, angle));
    }

    /* two bones to a place: the elbow out, down and back */
    function armTo(weight) {
      var arm = bone['arm-' + side], fore = bone['elbow-' + side], out = side === 'l' ? -1 : 1;
      figure.updateMatrixWorld(true);
      var to = arm.parent.worldToLocal(place.clone()).sub(arm.position);
      var upper = fore.position.clone(), lower = new THREE.Vector3(out * 0.015, -0.25, -0.05);
      var a = upper.length(), b = lower.length();
      var far = clamp(to.length(), Math.abs(a - b) + 0.02, a + b - 0.01);
      to.normalize();
      var bend = new THREE.Vector3(out * 0.6, -1, 0.4);
      bend.addScaledVector(to, -bend.dot(to)).normalize();
      var cos = clamp((a * a + far * far - b * b) / (2 * a * far), -1, 1);
      var elbow = to.clone().multiplyScalar(a * cos).addScaledVector(bend, a * Math.sqrt(1 - cos * cos));
      var hand = to.clone().multiplyScalar(far);
      var qa = new THREE.Quaternion().setFromUnitVectors(upper.clone().normalize(), elbow.clone().normalize());
      var qb = new THREE.Quaternion().setFromUnitVectors(lower.clone().normalize(),
        hand.sub(elbow).normalize().applyQuaternion(qa.clone().invert()));
      arm.quaternion.slerp(qa, weight);
      fore.quaternion.slerp(qb, weight);
    }

    function sway(dt) {
      /* in small steps: a stiff spring over a long frame flies apart */
      for (var left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 120) {
        var h = Math.min(left, 1 / 120);
        rate.addScaledVector(lean, -STIFF * h).multiplyScalar(Math.exp(-DAMP * h));
        lean.addScaledVector(rate, h);
        twistRate += (twistTo - twist) * STIFF * h;
        twistRate *= Math.exp(-2 * Math.sqrt(STIFF) * h);
        twist += twistRate * h;
      }
      if (lean.length() > MOST_LEAN) lean.setLength(MOST_LEAN);
      reach = clamp(reach + (asked ? dt : -dt) * 4, 0, 1);
      var amount = lean.length();
      state.sway = amount;
      state.phase = amount > 0.02 || Math.abs(twist) > 0.05 || reach > 0 ? 'swaying' : 'steady';
      if (state.phase === 'steady') return;

      saved = keep();
      posed = true;
      figure.updateMatrixWorld(true);
      if (Math.abs(twist) > 0.001) {
        /* shoulders all the way, the hips and feet less */
        turn(bone.spine, up, twist);
        turn(bone['leg-l'], up, twist * 0.6);
        turn(bone['leg-r'], up, twist * 0.6);
        ['leg-l', 'leg-r'].forEach(function (n) {
          bone[n].position.sub(bone.spine.position).applyAxisAngle(up, twist * 0.6).add(bone.spine.position);
        });
      }
      if (amount > 0.001) {
        var about = new THREE.Vector3().crossVectors(up, lean).normalize();
        /* the hips give way over planted feet, the trunk bends further,
           the arms swing out against it */
        var hips = lean.clone().multiplyScalar(0.18);
        var at = pivot.getWorldPosition(new THREE.Vector3());
        var shift = pivot.worldToLocal(at.clone().add(hips)).sub(pivot.worldToLocal(at));
        ['spine', 'leg-l', 'leg-r'].forEach(function (n) { bone[n].position.add(shift); });
        var legs = hips.length() / Math.max(0.4, bone.spine.position.distanceTo(pivot.worldToLocal(figure.getWorldPosition(new THREE.Vector3()))));
        turn(bone['leg-l'], about, -legs);
        turn(bone['leg-r'], about, -legs);
        turn(bone.spine, about, amount);
        figure.updateMatrixWorld(true);
        turn(bone['arm-l'], about, -amount * 1.6);
        turn(bone['arm-r'], about, -amount * 1.6);
      }
      if (reach > 0) armTo(reach);
      figure.updateMatrixWorld(true);
    }

    body.update = function (dt, obstacles) {
      if (!(dt > 0)) return state;
      if (body.owns) {
        var was = keep();
        var now = ragdoll.update(dt, obstacles);
        /* on his feet a leg swings quickly, but not between one frame and
           the next */
        BONES.forEach(function (n, i) {
          if (!/^(leg|knee)/.test(n) || !(now.phase === 'standing' || now.phase === 'stumbling')) return;
          bone[n].quaternion.copy(was[i].q.rotateTowards(bone[n].quaternion, LEG_TURN * dt));
        });
        state.sway = 0;
        state.phase = now.phase;
        still = now.phase === 'standing' && now.speed < 0.15 ? still + dt : 0;
        if (now.phase === 'standing') state.phase = 'stumbling';
        if (still > SETTLED) {
          from = keep();
          back = 0;
          ragdoll.stop();
          body.owns = false;
          BONES.forEach(function (n, i) {
            bone[n].position.copy(from[i].p);
            bone[n].quaternion.copy(from[i].q);
          });
          saved = BONES.map(function (n, i) {
            return { p: ragdoll.home[i].clone(), q: new THREE.Quaternion() };
          });
          posed = true;
          state.phase = 'recovering';
        }
      } else if (from) {
        /* ease from where the body left him into what the caller posed */
        back += dt;
        var k = clamp(back / RECOVER, 0, 1);
        saved = keep();
        BONES.forEach(function (n, i) {
          bone[n].position.lerpVectors(from[i].p, saved[i].p, k);
          bone[n].quaternion.copy(from[i].q).slerp(saved[i].q, k);
        });
        posed = true;
        state.phase = 'recovering';
        if (k === 1) from = null;
      } else {
        sway(dt);
      }
      asked = false;
      twistTo = 0;
      return state;
    };

    body.stop = function () {
      body.restore();
      if (body.owns) ragdoll.stop();
      body.owns = false;
      from = null;
      lean.set(0, 0, 0);
      rate.set(0, 0, 0);
      twist = twistRate = twistTo = reach = 0;
      state.phase = 'steady';
      state.sway = 0;
    };

    body.ragdoll = ragdoll;
    return body;
  }

  return { create: create };
})();
