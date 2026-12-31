/* Paired arrest poses for two upright, skinned characters.
 * RC.grapple.create(officer, player) returns a single encounter or null.
 * Call restore() before normal posing, then update(dt, options) afterwards.
 * Foot: start facing the player with a clear step between them. This owns
 * the officer's short step, never the player's world position.
 * Door: pass {body: officerRagdoll, seated: 1..0} after body.update and
 * posing the driver. The ragdoll owns locomotion and can break the hold.
 * effort (0..1) is a resistance pulse. release() blends out through a
 * recovery step. stop() cancels immediately. fall(body) passes the live
 * pose and velocity to a ragdoll. Held pistols are hidden until restore().
 */
window.RC = window.RC || {};
RC.grapple = (function () {
  'use strict';

  function vec(x, y, z) { return new THREE.Vector3(x, y, z); }
  function at(node) { return node.getWorldPosition(vec()); }
  function unit(x) { return Math.max(0, Math.min(1, x)); }
  function ease(t) { t = unit(t); return t * t * (3 - 2 * t); }
  function flat(a, b) { return b.clone().sub(a).setY(0); }

  // Average a narrow slice across the palm on the actual weighted mesh.
  // The officer and player have different forearm lengths and rest angles.
  function palmOffset(skin, elbow, origin, side) {
    var index = skin.skeleton.bones.indexOf(elbow), attrs = skin.geometry.attributes;
    var vertices = attrs.position, hand = [], low = Infinity;
    for (var i = 0; i < vertices.count; i++) {
      for (var j = 0; j < 4; j++) {
        var k = i * 4 + j;
        if (attrs.skinIndex.array[k] !== index || attrs.skinWeight.array[k] < 0.75) continue;
        low = Math.min(low, vertices.getY(i));
        hand.push(i);
        break;
      }
    }
    var palm = vec(), count = 0;
    hand.forEach(function (n) {
      if (Math.abs(vertices.getY(n) - low - 0.09) < 0.025) {
        palm.add(vec().fromBufferAttribute(vertices, n));
        count++;
      }
    });
    return count ? palm.divideScalar(count).sub(origin) : vec(side * 0.015, -0.25, -0.05);
  }

  function character(root) {
    if (!root) return null;
    var bones = {}, skin;
    root.traverse(function (o) {
      if (o.isBone) bones[o.name] = o;
      if (o.isSkinnedMesh && !skin) skin = o;
    });
    if (!skin || !bones.spine) return null;
    var geo = skin.geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    var floor = geo.boundingBox.min.y;
    var person = { root: root, spine: bones.spine, limbs: [], step: null,
      saved: [], sway: vec(), speed: vec() };
    for (var i = 0; i < 2; i++) {
      var suffix = i ? '-r' : '-l', side = i ? 1 : -1;
      var arm = bones['arm' + suffix], elbow = bones['elbow' + suffix];
      var leg = bones['leg' + suffix], knee = bones['knee' + suffix];
      if (!arm || !elbow || !leg || !knee) return null;
      var origin = bones.spine.position.clone().add(arm.position).add(elbow.position);
      person.limbs.push({ side: side, arm: arm, elbow: elbow, leg: leg, knee: knee,
        palm: palmOffset(skin, elbow, origin, side),
        ankle: vec(side * 0.01, floor + 0.07 - leg.position.y - knee.position.y, 0.01) });
      [arm, elbow, leg, knee].forEach(save);
    }
    save(person.spine);
    function save(bone) {
      person.saved.push({ bone: bone, pos: vec(), q: new THREE.Quaternion() });
    }
    return person;
  }

  // Solve in the upper joint's parent frame. The bend plane follows the
  // body, so a change of facing cannot swap the two elbows or knees.
  function bend(upper, lower, tip, goal, pole, weight) {
    if (!weight) return;
    var frame = upper.parent;
    var dir = frame.worldToLocal(goal.clone()).sub(upper.position);
    var a = lower.position.length(), b = tip.length(), d = dir.length();
    if (d < 0.001) return;
    dir.divideScalar(d);
    d = Math.max(Math.abs(a - b) + 0.055, Math.min(a + b - 0.001, d));
    var along = (a * a + d * d - b * b) / (2 * d);
    var across = Math.sqrt(Math.max(0, a * a - along * along));
    pole.addScaledVector(dir, -pole.dot(dir));
    if (pole.lengthSq() < 1e-6) return;
    var joint = dir.clone().multiplyScalar(along).addScaledVector(pole.normalize(), across);
    var first = new THREE.Quaternion().setFromUnitVectors(lower.position.clone().normalize(), joint.clone().normalize());
    var end = dir.multiplyScalar(d).sub(joint).applyQuaternion(first.clone().invert());
    var second = new THREE.Quaternion().setFromUnitVectors(tip.clone().normalize(), end.normalize());
    upper.quaternion.slerp(first, weight);
    lower.quaternion.slerp(second, weight);
  }

  function stance(p, dt, drive, twist, drop, weight) {
    var scale = p.spine.parent.getWorldScale(vec()).y;
    // A damped pelvis follows the load. Feet below it keep their last
    // ground positions until one has to move to catch the weight.
    p.speed.addScaledVector(drive.clone().sub(p.sway), 115 * dt).multiplyScalar(Math.exp(-15 * dt));
    p.sway.addScaledVector(p.speed, dt);
    var shift = p.sway.clone().applyQuaternion(p.root.quaternion.clone().invert()).divideScalar(scale);
    shift.y = -drop / scale;
    var lean = drive.clone().applyQuaternion(p.root.quaternion.clone().invert());
    var ground = RC.car && RC.car.groundHeight;
    var base = ground && ground(p.root.position.x, p.root.position.z);
    var feet = p.limbs.map(function (l) {
      var rest = l.leg.position.clone().add(l.knee.position).add(l.ankle);
      rest.x += l.side * 0.07 / scale;
      rest.z += l.side * 0.10 / scale;
      var goal = p.spine.parent.localToWorld(rest);
      if (ground) goal.y += ground(goal.x, goal.z) - base;
      if (!l.plant) l.plant = l.knee.localToWorld(l.ankle.clone());
      return goal;
    });
    // A fast dodge can move the hips beyond both planted legs. Hand
    // those strides back to the live locomotion pose until it slows.
    if (p.limbs.every(function (l, i) { return l.plant.distanceTo(feet[i]) > 0.42; })) {
      p.step = null;
      p.limbs.forEach(function (l) { l.plant = l.knee.localToWorld(l.ankle.clone()); });
    }
    if (!p.step) {
      var worst = 0.105;
      p.limbs.forEach(function (l, i) {
        var distance = l.plant.distanceTo(feet[i]);
        if (distance > worst) {
          worst = distance;
          p.step = { leg: l, from: l.plant.clone(), to: feet[i], age: 0 };
        }
      });
    }
    if (p.step) {
      var step = p.step, t = unit((step.age += dt) / 0.19);
      step.leg.plant.lerpVectors(step.from, step.to, ease(t));
      step.leg.plant.y += Math.sin(t * Math.PI) * 0.065;
      if (t === 1) p.step = null;
    }
    p.spine.position.addScaledVector(shift, weight);
    p.spine.rotation.x += (lean.z * 2.4 - drop * 0.8) * weight;
    p.spine.rotation.y += twist * weight;
    p.spine.rotation.z -= lean.x * 2.4 * weight;
    p.limbs.forEach(function (l) {
      l.leg.position.addScaledVector(shift, weight);
      bend(l.leg, l.knee, l.ankle, l.plant, vec(l.side * 0.17, 0, -1), weight);
    });
  }

  function chestAt(person) {
    return at(person.limbs[0].arm).lerp(at(person.limbs[1].arm), 0.5);
  }

  // At the door the driver passes close beside a planted officer. Turn
  // about the hips, leaving the door solver's ground contacts untouched.
  function leanAway(person, direction, angle) {
    var local = direction.clone().applyQuaternion(person.spine.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
    var axis = vec(local.z, 0, -local.x).normalize();
    person.spine.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, angle));
  }

  function create(officer, player) {
    var cop = character(officer), subject = character(player);
    if (!cop || !subject) return null;
    var state = { phase: 'lunge', holding: false, reach: 0, pull: 0, slip: 0, done: false };
    var saved = cop.saved.concat(subject.saved), applied = false;
    var props = [officer, player].map(function (root) {
      var gun = root.getObjectByName('held-pistol');
      return gun && { gun: gun, visible: gun.visible };
    }).filter(Boolean);
    var time = 0, released = 0, lettingGo = false, startReach, effort = 0;
    var velocity = vec(), axis = flat(player.position, officer.position).normalize();
    var forward = vec(0, 0, -1).applyQuaternion(officer.quaternion);
    var right = vec(-forward.z, 0, forward.x), travelled = 0;
    var last = officer.position.clone(), body;

    function restore() {
      if (!applied) return;
      saved.forEach(function (s) {
        s.bone.position.copy(s.pos);
        s.bone.quaternion.copy(s.q);
      });
      props.forEach(function (p) { p.gun.visible = p.visible; });
      applied = false;
    }
    function release() {
      if (lettingGo || state.done) return;
      lettingGo = true;
      startReach = state.reach;
      state.holding = false;
      if (body && body.state.holding) body.release();
    }
    function stop() {
      restore();
      state.holding = false;
      state.phase = 'done';
      state.done = true;
    }
    function fall(ragdoll) {
      if (!ragdoll || state.done) return;
      if (ragdoll.state.phase === 'idle') ragdoll.start(velocity);
      ragdoll.release();
      stop();
    }

    function update(dt, options) {
      if (state.done) return state;
      restore();
      options = options || {};
      body = options.body;
      if (body && ['falling', 'down', 'rising'].indexOf(body.state.phase) >= 0) {
        stop();
        return state;
      }
      dt = Math.min(0.05, Math.max(0, dt));
      time += dt;
      if (body && !body.state.holding) release();
      if (lettingGo) released += dt;
      if (released >= 0.72) {
        stop();
        return state;
      }
      saved.forEach(function (s) {
        s.pos.copy(s.bone.position);
        s.q.copy(s.bone.quaternion);
      });
      props.forEach(function (p) {
        p.visible = p.gun.visible;
        p.gun.visible = false;
      });
      applied = true;
      var back = ease(released / 0.19), weight = ease(time / 0.22) * (1 - ease((released - 0.34) / 0.38));
      state.reach = lettingGo ? startReach * (1 - back) : ease(time / 0.29);
      effort = Math.max(unit(options.effort || 0), effort * Math.exp(-7 * dt));
      var recoil = Math.sin(Math.PI * unit(released / 0.55));
      var tug = state.holding ? ease((time - 0.24) / 0.28) * (0.7 + 0.3 * Math.sin(time * 9)) : 0;
      var gap = flat(officer.position, player.position);
      if (gap.lengthSq() > 0.01) axis.copy(gap).normalize().negate();
      if (!body) {
        // Commit in the opening direction. A sidestep can beat this reach.
        var speed = Math.min(2, Math.max(0, (gap.dot(forward) - 0.61) * 13));
        if (lettingGo) speed = -1.1 * recoil;
        else if (state.holding) speed = Math.max(-0.65, Math.min(0.75, (gap.length() - 0.65) * 6 - tug * 0.25));
        velocity.lerp(forward.clone().multiplyScalar(speed), 1 - Math.exp(-24 * dt));
        if (!state.holding && !lettingGo && dt > 0) {
          velocity.clampLength(0, Math.max(0, 0.46 - travelled) / dt);
        }
        officer.position.addScaledVector(velocity, dt);
        travelled += velocity.length() * dt;
      } else if (dt) velocity.copy(officer.position).sub(last).divideScalar(dt);
      last.copy(officer.position);

      var twist = 0.09 * Math.sin(time * 8) + effort * 0.18;
      var load = axis.clone().multiplyScalar(tug * 0.056 - effort * 0.075 - recoil * 0.10);
      load.addScaledVector(right, twist * 0.14);
      var seated = unit(options.seated || 0);
      if (!body) {
        var push = forward.clone().multiplyScalar(0.075 * (1 - tug) - recoil * 0.11);
        push.addScaledVector(right, -twist * 0.2);
        stance(cop, dt, push, twist, 0.09 + effort * 0.04, weight);
      }
      if (body) {
        // posePulled already moves the seated legs over the sill. Keep
        // them there until the player's weight can return to the soles.
        var clearance = flat(chestAt(subject), chestAt(cop));
        var crowd = Math.min(0.4, Math.max(0, 0.53 - clearance.length()));
        leanAway(cop, axis, weight * crowd);
        leanAway(subject, axis, weight * (seated * 0.36 - crowd));
        subject.spine.rotation.y -= twist * weight;
      } else {
        stance(subject, dt, load, -twist, 0.045 + 0.055 * tug, weight);
        var close = Math.min(0.3, Math.max(0, 0.55 - gap.length())) * weight;
        if (close) {
          leanAway(cop, axis, close);
          leanAway(subject, axis, -close);
        }
      }

      // Always take the nearest side of the chest first at a car window.
      var shoulders = subject.limbs.map(function (l) { return at(l.arm); });
      var chest = shoulders[0].clone().lerp(shoulders[1], 0.5);
      var across = shoulders[1].clone().sub(shoulders[0]);
      var sideOn = Math.abs(across.clone().normalize().dot(axis));
      var separation = 0;
      var windowReach = body ? ease((seated - 0.45) / 0.35) : 0;
      var near = across.dot(axis) > 0 ? subject.limbs[1] : subject.limbs[0];
      if (windowReach) {
        // The near arm comes through the opening first. Both hands can
        // reach its forearm before they can reach either shoulder.
        var out = at(near.arm).addScaledVector(axis, 0.48);
        out.y += 0.04;
        bend(near.arm, near.elbow, near.palm, out, vec(near.side * 0.3, -1, 0),
          weight * windowReach);
      }
      cop.limbs.forEach(function (l, i) {
        var index = across.dot(right) < 0 ? 1 - i : i;
        var target = shoulders[index].clone();
        target.y -= 0.09;
        target.addScaledVector(axis, 0.08);
        var torso = chest.clone().addScaledVector(axis, 0.16).addScaledVector(right, l.side * 0.105);
        torso.y -= i ? 0.16 : 0.04;
        target.lerp(torso, ease((sideOn - 0.45) / 0.4));
        if (windowReach) {
          var sleeve = at(near.elbow).lerp(near.elbow.localToWorld(near.palm.clone()), i ? 0.38 : 0.8);
          sleeve.addScaledVector(right, l.side * 0.045);
          sleeve.y += 0.04;
          target.lerp(sleeve, windowReach);
        }
        target.y -= state.slip * 0.13;
        bend(l.arm, l.elbow, l.palm, target, vec(l.side * 0.65, -1, 0.45), state.reach);
        separation = Math.max(separation, l.elbow.localToWorld(l.palm.clone()).distanceTo(target));
      });
      // Brace against the forearms or lift the hands defensively when
      // grabbed from behind. Do not fold a shoulder through the torso.
      var facing = vec(0, 0, -1).applyQuaternion(player.quaternion);
      subject.limbs.forEach(function (l, i) {
        var other = cop.limbs[across.dot(right) < 0 ? 1 - i : i];
        var guard = at(l.arm).addScaledVector(facing, 0.32);
        guard.y += 0.03 + effort * 0.08;
        var brace = at(other.elbow).lerp(other.elbow.localToWorld(other.palm.clone()), 0.44);
        brace.y += 0.045 + effort * 0.065;
        guard.lerp(brace, ease(facing.dot(axis)) * state.reach);
        bend(l.arm, l.elbow, l.palm, guard, vec(l.side * 0.55, -1, 0.4), weight * (1 - back * 0.65) * (1 - windowReach));
      });

      if (!lettingGo) {
        if (!state.holding && time >= 0.25 && separation < 0.105) state.holding = true;
        var strain = state.holding ? unit(unit((separation - 0.06) / 0.15) + effort * 0.7) : 0;
        state.slip += (strain - state.slip) * (1 - Math.exp(-10 * dt));
        // Resistance makes the grip slide. Only a real gap or a missed
        // reach breaks it here; arrest owns the result of the struggle.
        if (!body && (state.holding ? separation > 0.20 : time > 0.43)) release();
      }
      state.pull = tug * (1 - state.slip);
      state.phase = lettingGo ? (released < 0.18 ? 'release' : 'stagger') :
        state.holding ? (state.slip > 0.4 ? 'slip' : time < 0.5 ? 'grasp' : 'pull') : 'lunge';
      return state;
    }
    return { update: update, restore: restore, release: release, stop: stop, fall: fall, state: state };
  }
  return { create: create };
})();
