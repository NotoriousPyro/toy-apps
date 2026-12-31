/* Real Car — js/models/officer-cover.js: an officer behind cover, down on
 * one knee, and leaning out of it to aim.
 *
 * RC.models.officerCover(figure, rig) -> cover, or null without the walk rig.
 * Make it once per officer. figure stands with its origin on the ground and
 * faces the threat (-Z).
 *
 * Each frame: weapon.restore(); cover.restore(); (gait, while he walks);
 * cover.update(dt, crouched, lean); weapon.update(dt, 'ready'|'aim', target).
 *   crouched  true: behind cover. False: he rises again
 *   lean      0 sheltered, -1 out to his left, 1 out to his right
 * Do not move him or run the gait while cover.active: his feet are planted.
 *
 * cover.head(v), cover.chest(v)  where they are now, in the world (for hits)
 * cover.sheltered   down, and not out on either side
 * cover.aimable     settled far enough out to fire: take the muzzle from
 *                   RC.models.crewWeapon (weapon.muzzle.getWorldPosition)
 * cover.stop()      standing again at once
 *
 * Heads and chests (m above the ground): sheltered about 0.78 and 0.50,
 * leaning out about 1.15 and 0.83, the head 0.4 to the side. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.officerCover = function (figure, rig) {
  'use strict';
  if (!rig || !rig.footL || !rig.footR) return null;

  var DOWN = 0.42, OUT = 0.3;      /* s to kneel or rise, and to lean */
  var pivot = rig.spine.parent;
  var bones = [rig.spine, rig.legL, rig.legR, rig.kneeL, rig.kneeR, rig.footL, rig.footR];
  var places = bones.map(function (b) { return b.position.clone(); });
  var turns = bones.map(function (b) { return b.quaternion.clone(); });
  var held = false, down = 0, side = 0;
  var box = rig.body.geometry.boundingBox ||
    (rig.body.geometry.computeBoundingBox(), rig.body.geometry.boundingBox);
  var rest = [rig.spine.position.clone(), rig.legL.position.clone(), rig.legR.position.clone()];
  var thigh = [rig.kneeL.position.clone(), rig.kneeR.position.clone()];
  var shin = [rig.footL.position.clone(), rig.footR.position.clone()];
  var ankle = [0, 1].map(function (i) { return rest[i + 1].clone().add(thigh[i]).add(shin[i]); });
  var legs = [[rig.legL, rig.kneeL, rig.footL], [rig.legR, rig.kneeR, rig.footR]];
  var scale = new THREE.Vector3();

  function unit() {                /* bone units to a metre */
    pivot.updateWorldMatrix(true, false);
    return 1 / pivot.getWorldScale(scale).y;
  }
  function smooth(t) { return t * t * (3 - 2 * t); }
  function mix(a, b, t) { return a + (b - a) * t; }
  /* from the hips to the middle of the head, along the trunk */
  function headUp(m) { return box.max.y - rest[0].y - 0.11 * m; }

  /* thigh and shin from the hip to where the ankle is to be, the knee
     pushed the way of pole */
  function leg(i, hip, to, pole, heel, low) {
    var a = thigh[i].length(), b = shin[i].length();
    var axis = to.clone().sub(hip);
    var d = Math.min(a + b - 1e-3, Math.max(axis.length(), Math.abs(a - b) + 1e-3));
    axis.normalize();
    var along = (a * a + d * d - b * b) / (2 * d);
    var out = Math.sqrt(Math.max(0, a * a - along * along));
    var knee, aim = pole.clone();
    /* never through the ground: swing the knee up until it rests on it */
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
    /* the sole as it was, or up on the toes */
    legs[i][2].quaternion.copy(upper).multiply(lower).invert()
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -heel));
  }

  function pose() {
    var m = unit();
    var floor = pivot.worldToLocal(figure.getWorldPosition(new THREE.Vector3())).y;
    var c = smooth(down), out = Math.abs(side), l = smooth(out) * (side < 0 ? -1 : 1);
    /* sheltered the head is at 0.78 m; leaning out it comes up and over */
    var pitch = mix(0.78, 0.32, Math.abs(l)), roll = -0.4 * l;
    var head = mix(0.78, 1.15, Math.abs(l)) * m;
    var kneeling = head - headUp(m) * Math.cos(pitch) * Math.cos(roll);
    var hipY = mix(rest[0].y - floor, kneeling, c);
    var hip = new THREE.Vector3(rest[0].x + 0.17 * m * l * c, floor + hipY, rest[0].z + 0.05 * m * c);
    rig.spine.position.copy(hip);
    rig.spine.quaternion.setFromEuler(new THREE.Euler(-pitch * c, 0, roll * c, 'XYZ'));
    /* the feet step into the stance as he starts down, then stay */
    var step = smooth(Math.min(1, down * 2.5));
    [0, 1].forEach(function (i) {
      var at = ankle[i].clone();
      at.x += (i ? 0.05 : -0.05) * m * step;
      at.z += (i ? 0.34 : -0.27) * m * step;
      at.y += (Math.sin(Math.PI * step) * 0.07 + (i ? 0.05 * step : 0)) * m;
      var from = new THREE.Vector3(rest[i + 1].x + hip.x - rest[0].x, hip.y, hip.z);
      /* left knee forward over its foot, right knee down to the ground */
      var pole = i ? new THREE.Vector3(0.1, -c, -1) : new THREE.Vector3(-0.12, 0, -1);
      leg(i, from, at, pole, i ? 1.15 * step : 0, floor + 0.075 * m);
    });
    pivot.updateMatrixWorld(true);
  }

  var api = {
    active: false, sheltered: false, aimable: false,
    restore: function () {
      if (!held) return;
      bones.forEach(function (b, i) {
        b.position.copy(places[i]);
        b.quaternion.copy(turns[i]);
      });
      held = false;
    },
    update: function (dt, crouched, lean) {
      api.restore();
      down = Math.max(0, Math.min(1, down + (crouched ? dt : -dt) / DOWN));
      /* out only once he is down; back in before he gets up */
      var want = crouched && down === 1 ? Math.max(-1, Math.min(1, lean || 0)) : 0;
      side += Math.max(-dt / OUT, Math.min(dt / OUT, want - side));
      api.active = down > 0;
      api.sheltered = down === 1 && side === 0;
      api.aimable = down === 0 || Math.abs(side) === 1;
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
    stop: function () {
      api.restore();
      down = side = 0;
      api.active = api.sheltered = false;
      api.aimable = true;
      pivot.updateMatrixWorld(true);
    }
  };
  api.stop();
  return api;
};
