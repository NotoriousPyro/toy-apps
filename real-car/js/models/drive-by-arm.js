/* Real Car — js/models/drive-by-arm.js: the driver at the wheel, seen from
 * outside: the character himself, sitting on the seat of that car with both
 * hands on its wheel, which they follow as he steers. Aiming out of the
 * window (js/drive-by.js) leans his torso after the aim, turns the shoulder
 * within joint limits, fits the gun hand to the grip and kicks the arm with
 * each round.
 *
 * RC.models.driveByArm = {
 *   seat(root, rig, mesh, steer, hand, aim)  every frame; steer -1 left ..
 *                                 1 right; hand: where the left goes instead
 *                                 (world), false for a car without a door to
 *                                 a seat; aim: null or { blend, turn, recoil }
 *                                 - blend 0..1 into the aim, turn rad the aim
 *                                 is off the car's nose, recoil rad of kick
 *   sit(root, rig, frame, at, steer, hand, aim, rim, pedals)
 *                                 the pose itself, on a cushion at `at`;
 *                                 steer null: a passenger; pedals: the
 *                                 footwell's pedal anchor in frame coords,
 *                                 which heels and knees are set against
 *   rest(rig)                     arms as they were, once he is out of it
 *   points(mesh, rig)             world places for aiming: shoulder, elbow,
 *                                 wrist, window, hand { position, quaternion }
 *   WHEEL                         { y, z, r, tilt } of the rim, from the seat
 * } */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.driveByArm = (function () {
  'use strict';

  var HIP_UP = -0.09;                /* hip joints in the cushion, as it gives */
  var WHEEL = { y: 0.34, z: -0.43, r: 0.16, tilt: -0.28 };   /* from the seat */
  var LAP = { x: 0.12, y: 0.1, z: -0.25 };      /* a passenger's hands */
  var TURN = 0.7;                    /* rad the hands go round at full lock */
  /* the cabs' own seats (vehicle-cabins.js): top of the cushion, place */
  var CABS = { ambulance: [-0.46, 0.93, -0.9], 'fire-truck': [-0.55, 1.26, -2.05] };
  var places = new WeakMap();
  var KICK = new THREE.Quaternion(), EULER = new THREE.Euler();
  /* rad the shoulder turns and the torso leans at full aim, and the most
     the shoulder may turn after the aim (joint limits) */
  var LEAN = 0.30, TURN_MAX = 0.5;

  /* the seat point in its sprung frame, so the frame can move under it */
  function place(mesh) {
    /* the car's own fitted cabin gives every seat its real anchor */
    var occ = RC.models && RC.models.cabinOccupants;
    if (occ) {
      var mine = occ.place(mesh, 0);
      if (mine) { places.set(mesh, mine); return mine; }
    }
    var detailed = RC.models.firetruckCabin && RC.models.firetruckCabin.place(mesh);
    if (detailed) { places.set(mesh, detailed); return detailed; }
    var fleet = RC.models.fleetCabins && RC.models.fleetCabins.place(mesh);
    if (fleet) { places.set(mesh, fleet); return fleet; }
    var at = places.get(mesh);
    if (at !== undefined) return at;
    mesh.updateWorldMatrix(true, true);
    var cab = CABS[mesh.name], door = !cab && RC.models.vehicleAccess.get(mesh, -1);
    var frame = mesh, point = null;
    if (cab) {
      point = new THREE.Vector3(cab[0], cab[1], cab[2]);
      var interior = mesh.getObjectByName('cab-interior');
      if (interior && interior.parent) frame = interior.parent;
    } else if (door) {
      point = door.seat.clone();
      if (door.pivot && door.pivot.parent) frame = door.pivot.parent;
    }
    if (point && frame !== mesh) {
      point.applyMatrix4(mesh.matrixWorld);
      frame.updateWorldMatrix(true, false);
      point = frame.worldToLocal(point);
    }
    at = point ? { point: point, frame: frame } : null;
    places.set(mesh, at);
    return at;
  }

  /* one arm from the shoulder to `target` (world), the elbow down and out */
  function reach(arm, elbow, palm, target, side) {
    arm.parent.updateWorldMatrix(true, false);
    var upper = elbow.position, lower = palm.clone().sub(upper);
    var axis = arm.parent.worldToLocal(target.clone()).sub(arm.position);
    var a = upper.length(), b = lower.length();
    var d = Math.min(a + b - 0.005, Math.max(axis.length(), Math.abs(a - b) + 0.08));
    axis.normalize();
    var along = (a * a + d * d - b * b) / (2 * d);
    var bend = new THREE.Vector3(side * 0.6, -1, 0);
    bend.addScaledVector(axis, -bend.dot(axis)).normalize();
    var joint = bend.multiplyScalar(Math.sqrt(Math.max(0, a * a - along * along))).addScaledVector(axis, along);
    var fore = axis.multiplyScalar(d).sub(joint);
    var shoulder = new THREE.Quaternion().setFromUnitVectors(upper.clone().normalize(), joint.normalize());
    var forearm = new THREE.Quaternion().setFromUnitVectors(lower.normalize(), fore.normalize());
    arm.quaternion.copy(shoulder);
    elbow.quaternion.copy(shoulder.invert().multiply(forearm));
  }

  /* the sitting pose: hips on the cushion at `at` (in `frame`), hands on the
     wheel, or in the lap when steer is null; `out` takes the left hand.
     `aim` (null or { blend, turn, recoil }) leans the torso out of the
     window, turns the shoulder after the aim within joint limits, eases the
     gun hand out to `out` and back with blend, and kicks the arm with the
     recoil of each round */
  function sit(root, rig, frame, at, steer, out, aim, rim, pedals) {
    frame.updateWorldMatrix(true, false);
    root.quaternion.copy(frame.getWorldQuaternion(new THREE.Quaternion()));
    rig.seated = true;
    var lean = aim ? aim.blend : 0;
    var aimTurn = aim ? Math.max(-TURN_MAX, Math.min(TURN_MAX, aim.turn)) : 0;
    /* leaning on the backrest, and out of the window after the aim */
    rig.armR.parent.rotation.set(0.24 - 0.10 * lean, aimTurn * lean, LEAN * lean);
    /* with a pedal anchor the heels are set on the footwell once the hips are
     * on the cushion; without one to plant against, the legs keep their old
     * fixed bend */
    var plant = pedals && RC.vehicleEntry && RC.vehicleEntry.plant;
    if (!plant) {
      ['L', 'R'].forEach(function (side) {
        rig['leg' + side].rotation.set(1.5, 0, 0);
        rig['knee' + side].rotation.set(-0.7, 0, 0);
      });
    }
    if (steer !== null) {
      /* the wheel hand keeps its wrap; the gun hand closes on the grip the
         way the right hand does on foot (characters.js grip's third weight),
         so the pistol sits in the fingers and not just off them */
      if (out && rig.grip) rig.grip(1, 0, 1);
      else {
        if (rig.grip) rig.grip(0, 0);
        if (rig.fists) rig.fists(1, 1);
      }
    }
    /* his hips go onto the cushion, whatever his size */
    root.updateMatrixWorld(true);
    var hips = rig.legL.getWorldPosition(new THREE.Vector3())
      .add(rig.legR.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
    var cushion = new THREE.Vector3(at.x, at.y + HIP_UP, at.z).applyMatrix4(frame.matrixWorld);
    root.position.add(cushion.sub(hips));
    root.updateMatrixWorld(true);
    if (plant) {
      /* heels on the footwell floor behind the pedals, knees bent to them:
       * the right foot at the pedals, the left resting beside them */
      frame.updateWorldMatrix(true, false);
      [['L', -0.17, pedals.aheadL === undefined ? 0.22 : pedals.aheadL],
        ['R', 0.02, pedals.aheadR === undefined ? 0.12 : pedals.aheadR]].forEach(function (heel) {
        var target = frame.localToWorld(new THREE.Vector3(
          pedals.x + heel[1], pedals.y - 0.08, pedals.z + heel[2]));
        plant(rig['leg' + heel[0]], rig['knee' + heel[0]],
          rig['foot' + heel[0]], target, 1);
      });
    }
    var turn = -Math.max(-1, Math.min(1, steer || 0)) * TURN;
    var wheel = rim || { x: at.x, y: at.y + WHEEL.y, z: at.z + WHEEL.z, r: WHEEL.r, tilt: WHEEL.tilt };
    [['L', -1, Math.PI - 0.4], ['R', 1, 0.4]].forEach(function (hand) {
      var a = hand[2] + turn, up = Math.sin(a) * wheel.r;
      var to = steer === null ?
        new THREE.Vector3(at.x + hand[1] * LAP.x, at.y + LAP.y, at.z + LAP.z) :
        new THREE.Vector3(wheel.x + Math.cos(a) * wheel.r,
          wheel.y + up * Math.cos(wheel.tilt),
          wheel.z + up * Math.sin(wheel.tilt));
      to.applyMatrix4(frame.matrixWorld);
      var target = to, weight = 0;
      if (out && hand[0] === 'L') {
        /* out to the gun and back with the aim's blend, so letting go
           retracts the arm to the wheel instead of snapping it */
        weight = aim ? aim.blend : 1;
        target = to.clone().lerp(out, weight);
      }
      var chars = RC.models.characters;
      if (weight > 0 && chars && chars.reachGrip) {
        /* reachGrip solves in spine space and bends the elbow like a hand
           closing on a grip, not a hand on a rim */
        chars.reachGrip(rig.armL, rig.elbowL, rig.palmL,
          rig.armL.parent.worldToLocal(target.clone()), -1, 1);
      } else {
        reach(rig['arm' + hand[0]], rig['elbow' + hand[0]], rig['palm' + hand[0]],
          target, hand[1]);
      }
    });
    /* the round kicks wrist, forearm and shoulder together, from the one
       impulse js/drive-by.js keeps - never a second one here */
    if (aim && aim.recoil > 0) {
      var k = Math.min(1, aim.recoil);
      rig.armL.quaternion.multiply(KICK.setFromEuler(EULER.set(-0.45 * k, 0, 0)));
      rig.elbowL.quaternion.multiply(KICK.setFromEuler(EULER.set(-0.8 * k, 0, 0)));
    }
    root.updateMatrixWorld(true);
  }

  function seat(root, rig, mesh, steer, out, aim) {
    var placed = place(mesh);
    if (!placed) return false;
    sit(root, rig, placed.frame, placed.point, steer || 0, out, aim, placed.rim, placed.pedals);
    return true;
  }

  function rest(rig) {
    if (!rig || !rig.seated) return;
    rig.seated = false;
    rig.armR.parent.rotation.set(0, 0, 0);
    ['armL', 'armR', 'elbowL', 'elbowR', 'legL', 'legR', 'kneeL', 'kneeR', 'footL', 'footR'].forEach(function (name) {
      if (rig[name]) rig[name].rotation.set(0, 0, 0);
    });
    if (rig.grip) rig.grip(0, 0);
    if (rig.fists) rig.fists(0, 0);
  }

  function points(mesh, rig) {
    var placed = place(mesh);
    if (!placed) return null;
    var at = placed.point;
    mesh = placed.frame;
    function world(o, local) { o.updateWorldMatrix(true, false); return o.localToWorld(local); }
    var wrist = world(rig.elbowR, rig.palmR.clone().sub(rig.elbowR.position).multiplyScalar(0.85));
    return {
      shoulder: world(rig.armR, new THREE.Vector3()),
      elbow: world(rig.elbowR, new THREE.Vector3()),
      wrist: wrist,
      hand: { position: world(rig.elbowR, rig.palmR.clone().sub(rig.elbowR.position)),
        quaternion: rig.elbowR.getWorldQuaternion(new THREE.Quaternion()) },
      /* the middle of the driver's window opening */
      window: world(mesh, new THREE.Vector3(at.x - 0.4, at.y + 0.62, at.z))
    };
  }

  function forget(mesh) { places.delete(mesh); }

  return { WHEEL: WHEEL, seat: seat, sit: sit, rest: rest, points: points, forget: forget };
})();
