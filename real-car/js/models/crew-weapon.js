/* Make once after dressing and rigging the walker. Call restore() before
 * gait and update(seconds, 'holster' | 'ready' | 'aim', worldTarget) after.
 * Turn the figure towards its target. When ready, read muzzle.getWorldPosition
 * and call fire() on a shot. stop() drops the overlay immediately. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.crewWeapon = function (figure, rig) {
  'use strict';
  if (!rig || !rig.grip) return null;

  var spine = rig.spine, gun = RC.models.pistol(null, true, true);
  var muzzle = gun.userData.muzzle, flash = gun.userData.flash;
  var bones = [rig.armR, rig.elbowR, rig.armL, rig.elbowL];
  var saved = bones.map(function () { return new THREE.Quaternion(); });
  var held = false, phase = 0, age = Infinity, yaw = 0, pitch = 0;
  var hand = new THREE.Vector3(0.195, 0.055, 0.075);
  var palmL = rig.palmR.clone();
  palmL.x *= -1;
  /* A high belt loop and tapered leather pouch. The barrel slides
     vertically down its middle, leaving the grip above the opening. */
  var pouch = new THREE.Shape();
  pouch.moveTo(-0.026, 0.018);
  pouch.lineTo(0.065, 0.012);
  pouch.lineTo(0.059, -0.034);
  pouch.lineTo(0.029, -0.063);
  pouch.lineTo(0.019, -0.14);
  pouch.lineTo(-0.021, -0.14);
  pouch.closePath();
  var leather = new THREE.MeshStandardMaterial({ color: 0x493328, roughness: 0.85 });
  var holster = new THREE.Mesh(new THREE.ExtrudeGeometry(pouch, {
    depth: 0.039, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2
  }), leather);
  holster.rotation.y = -Math.PI / 2;
  holster.position.x = hand.x + 0.007;
  var loop = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.142, 0.038), leather);
  loop.position.set(0.02, 0.039, 0.043);
  loop.rotation.x = 0.23;
  holster.add(loop);
  holster.userData.weaponEffect = loop.userData.weaponEffect = true;
  spine.add(holster, gun);

  var api = { muzzle: muzzle, ready: false, restore: restore, update: update,
    fire: function () {
      if (!api.ready) return;
      age = 0;
      flash.visible = true;
    },
    stop: function () {
      phase = 0;
      age = Infinity;
      update(0, 'holster');
    }
  };

  function restore() {
    if (!held) return;
    bones.forEach(function (bone, i) { bone.quaternion.copy(saved[i]); });
    held = false;
  }

  function ease(a, b, t) {
    var u = Math.max(0, Math.min(1, (t - a) / (b - a)));
    return u * u * (3 - 2 * u);
  }

  function update(dt, mode, target) {
    restore();
    var goal = mode === 'aim' ? 1 : mode === 'ready' ? 0.68 : 0;
    phase += Math.max(-dt / 0.85, Math.min(dt / 0.62, goal - phase));
    age += dt;
    api.ready = phase === 1 && mode === 'aim';
    flash.visible = age < 0.045;
    gun.userData.showHand(phase >= 0.28);
    if (!phase) {
      yaw = pitch = 0;
      rig.grip(0, 0);
      gun.rotation.set(-Math.PI / 2, 0, 0);
      gun.position.set(hand.x - 0.013, hand.y - 0.011, hand.z - 0.077);
      return;
    }

    held = true;
    bones.forEach(function (bone, i) { saved[i].copy(bone.quaternion); });
    /* Reach the belt, lift vertically out of the pouch, then turn the
       barrel forward. Reverse the same track if interrupted mid-draw. */
    var take = ease(0, 0.28, phase), lift = ease(0.28, 0.49, phase);
    var draw = ease(0.43, 0.68, phase), aim = ease(0.68, 1, phase);
    var kick = ease(0, 0.035, age) * (1 - ease(0.035, 0.2, age));
    var grip = hand.clone();
    grip.y += 0.235 * lift;
    grip.lerp(new THREE.Vector3(0.065, rig.armR.position.y - 0.17, -0.34), draw);
    var high = new THREE.Vector3(0.035, rig.armR.position.y + 0.04, -0.49);
    var to = target && spine.worldToLocal(new THREE.Vector3().copy(target));
    if (to) yaw = Math.atan2(-to.x, -to.z);
    else if (mode === 'aim') yaw = pitch = 0;
    high.z += kick * 0.045;
    high.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    grip.lerp(high, aim);
    var support = new THREE.Vector3(-0.047, -0.019, -0.019).add(grip);
    var reach = RC.models.characters.reachGrip;
    reach(rig.armR, rig.elbowR, rig.palmR, grip, 1, take);
    reach(rig.armL, rig.elbowL, palmL, support, -1, draw);
    rig.grip(phase >= 0.28 ? 1 : 0, draw);

    if (phase >= 0.28) {
      /* Use the actual palm, even when the arm reaches its limit. */
      grip.copy(rig.palmR).sub(rig.elbowR.position).applyQuaternion(rig.elbowR.quaternion)
        .add(rig.elbowR.position).applyQuaternion(rig.armR.quaternion).add(rig.armR.position);
    }
    if (to && aim) {
      /* Account for the palm being below and to one side of the bore. */
      to.sub(grip);
      var flat = Math.hypot(to.x, to.z);
      yaw = Math.atan2(-to.x, -to.z) - Math.asin(Math.min(1, 0.013 / flat));
      pitch = Math.atan2(to.y, flat) - Math.asin(Math.min(1, 0.077 / to.length()));
    }
    gun.rotation.set(-Math.PI / 2 + draw * (Math.PI / 2 - 0.55) +
      aim * (0.55 + pitch) + kick * 0.12, yaw * aim, 0, 'YXZ');
    gun.position.set(-0.013, 0.077, -0.011).applyQuaternion(gun.quaternion).add(grip);
  }

  api.stop();
  return api;
};
