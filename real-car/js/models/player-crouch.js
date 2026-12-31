/* Real Car — js/models/player-crouch.js: the player down low. It goes over
 * the walk of gait.js: the walk still decides where each foot comes down, and
 * this lowers the hips, bends the legs to those same places and hunches the
 * back, so that walking, side steps and turning stay planted.
 *
 * RC.models.playerCrouch(rig, figure) -> crouch, or null without the walk rig
 *
 * Each frame: crouch.restore(); (the walk); crouch.update(dt, want);
 * (the pistol arms).
 *   want.down  true: crouch
 *   want.peek  true: come up far enough to aim over what he hides behind
 *   want.lean  -1 out to his left, 1 out to his right, 0 neither
 *   want.speed m/s over the ground; standing still he sets one foot forward
 *
 * crouch.head(v), .chest(v), .muzzle(v)  where they are now, in the world
 *                  (muzzle: the pistol's mouth, or the chest without one)
 * crouch.active    not fully standing
 * crouch.amount    0..1, how far down
 * crouch.low       fully down, head in
 * crouch.stop()    standing again at once
 * RC.models.playerCrouch.SPEED  the fastest he should move while down, m/s */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.playerCrouch = function (rig, figure) {
  'use strict';
  if (!rig || !rig.footL || !rig.footR) return null;

  var TIME = 0.3;                  /* s to go down or come up */
  var pivot = rig.spine.parent;
  var bones = [rig.spine, rig.legL, rig.legR, rig.kneeL, rig.kneeR, rig.footL, rig.footR,
    rig.armL, rig.armR, rig.elbowL, rig.elbowR];
  var places = bones.map(function (b) { return b.position.clone(); });
  var turns = bones.map(function (b) { return b.quaternion.clone(); });
  var held = false, down = 0, peek = 0, side = 0, still = 1;
  var box = rig.body.geometry.boundingBox ||
    (rig.body.geometry.computeBoundingBox(), rig.body.geometry.boundingBox);
  var restHip = rig.spine.position.y;
  var thigh = [rig.kneeL.position.clone(), rig.kneeR.position.clone()];
  var shin = [rig.footL.position.clone(), rig.footR.position.clone()];
  var legs = [[rig.legL, rig.kneeL, rig.footL], [rig.legR, rig.kneeR, rig.footR]];
  var scale = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0);

  function unit() {                /* bone units to a metre */
    pivot.updateWorldMatrix(true, false);
    return 1 / pivot.getWorldScale(scale).y;
  }
  function smooth(t) { return t * t * (3 - 2 * t); }
  function toward(v, to, most) { return v + Math.max(-most, Math.min(most, to - v)); }
  /* from the hips to the middle of the head, along the trunk */
  function headUp(m) { return box.max.y - restHip - 0.11 * m; }

  /* thigh and shin from the hip to where the ankle is, the knee forward;
     the shoe stays turned the way the walk had it */
  function leg(i, hip, to, sole, low) {
    var a = thigh[i].length(), b = shin[i].length();
    var axis = to.clone().sub(hip);
    var d = Math.min(a + b - 1e-3, Math.max(axis.length(), Math.abs(a - b) + 1e-3));
    axis.normalize();
    var along = (a * a + d * d - b * b) / (2 * d);
    var out = Math.sqrt(Math.max(0, a * a - along * along));
    var knee, aim = new THREE.Vector3(i ? 0.09 : -0.09, 0.12, -1);
    /* knees apart down low: straight ahead they hide behind the hips from
       the camera behind him */
    aim.x *= 1 + 6 * smooth(down);
    /* never through the ground */
    for (var n = 0; n < 12; n++) {
      var bend = aim.clone().addScaledVector(axis, -aim.dot(axis)).normalize();
      knee = hip.clone().addScaledVector(axis, along).addScaledVector(bend, out);
      if (knee.y >= low) break;
      aim.y += 0.2;
    }
    var upper = new THREE.Quaternion().setFromUnitVectors(thigh[i].clone().normalize(),
      knee.clone().sub(hip).normalize());
    var lower = new THREE.Quaternion().setFromUnitVectors(shin[i].clone().normalize(),
      to.clone().sub(knee).normalize().applyQuaternion(upper.clone().invert()));
    legs[i][0].position.copy(hip);
    legs[i][0].quaternion.copy(upper);
    legs[i][1].quaternion.copy(lower);
    legs[i][2].quaternion.copy(upper).multiply(lower).invert().multiply(sole);
  }

  function pose() {
    var m = unit(), c = smooth(down), up = smooth(peek), l = side;
    figure.updateMatrixWorld(true);
    var inverse = pivot.getWorldQuaternion(new THREE.Quaternion()).invert();
    /* where the walk has the ankles, and how the shoes are turned */
    var feet = legs.map(function (g) {
      return { at: pivot.worldToLocal(g[2].getWorldPosition(new THREE.Vector3())),
        sole: inverse.clone().multiply(g[2].getWorldQuaternion(new THREE.Quaternion())) };
    });
    var floor = pivot.worldToLocal(figure.getWorldPosition(new THREE.Vector3())).y;
    var drop = 0.45 * m * c * (1 - 0.62 * up);
    var shift = new THREE.Vector3(0.18 * m * l * c, -drop, 0.09 * m * c);
    var pitch = 0.68 * c * (1 - 0.6 * up);

    rig.spine.position.add(shift);
    rig.spine.quaternion.premultiply(new THREE.Quaternion().setFromEuler(
      new THREE.Euler(-pitch, 0, -0.38 * l * c)));
    /* the arms hang from the hunched shoulders, elbows a little bent */
    [rig.armL, rig.armR].forEach(function (arm) {
      arm.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(X, pitch * 1.05));
    });
    [rig.elbowL, rig.elbowR].forEach(function (elbow) {
      elbow.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(X, 1.15 * c));
    });

    var stance = still * c;
    [0, 1].forEach(function (i) {
      var at = feet[i].at;
      at.x += (i ? 1 : -1) * (0.07 * c + 0.025 * stance) * m;
      at.z += (i ? 0.15 : -0.12) * m * stance;
      /* lifted on the way there, not slid */
      at.y += Math.sin(Math.PI * stance) * 0.05 * m;
      leg(i, legs[i][0].position.clone().add(shift), at, feet[i].sole, floor + 0.09 * m);
    });
    pivot.updateMatrixWorld(true);
  }

  var api = {
    active: false, low: false, amount: 0,
    restore: function () {
      if (!held) return;
      bones.forEach(function (b, i) {
        b.position.copy(places[i]);
        b.quaternion.copy(turns[i]);
      });
      held = false;
    },
    update: function (dt, want) {
      api.restore();
      down = toward(down, want.down ? 1 : 0, dt / TIME);
      peek = toward(peek, want.down && want.peek ? 1 : 0, dt / 0.22);
      side = toward(side, want.down ? Math.max(-1, Math.min(1, want.lean || 0)) : 0, dt / 0.25);
      still = toward(still, Math.abs(want.speed || 0) < 0.15 ? 1 : 0, dt / 0.2);
      api.active = down > 0;
      api.low = down === 1 && peek === 0 && side === 0;
      api.amount = smooth(down) * (1 - peek);
      if (!down) return;
      held = true;
      bones.forEach(function (b, i) {
        places[i].copy(b.position);
        turns[i].copy(b.quaternion);
      });
      pose();
    },
    head: function (v) {
      var m = unit();
      return rig.spine.localToWorld(v.set(0, headUp(m), 0));
    },
    chest: function (v) {
      var m = unit();
      return rig.spine.localToWorld(v.set(0, headUp(m) - 0.34 * m, -0.04 * m));
    },
    muzzle: function (v) {
      var gun = rig.pistol;
      if (!gun || !gun.visible || !gun.userData.muzzle) return api.chest(v);
      gun.updateWorldMatrix(true, true);
      return gun.userData.muzzle.getWorldPosition(v);
    },
    stop: function () {
      api.restore();
      down = peek = side = 0;
      still = 1;
      api.active = api.low = false;
      api.amount = 0;
    }
  };
  return api;
};
RC.models.playerCrouch.SPEED = 1.4;
