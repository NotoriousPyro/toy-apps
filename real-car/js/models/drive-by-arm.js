/* Real Car — js/models/drive-by-arm.js: the driver at the wheel, seen from
 * outside: the character himself, sitting on the seat of that car with both
 * hands on its wheel, which they follow as he steers.
 *
 * RC.models.driveByArm = {
 *   seat(root, rig, mesh, steer, hand)  every frame; steer -1 left .. 1 right;
 *                                 hand: where the left goes instead (world).
 *                                 false for a car without a door to a seat
 *   rest(rig)                     arms as they were, once he is out of it
 *   points(mesh, rig)             world places for aiming: shoulder, elbow,
 *                                 wrist, window, hand { position, quaternion }
 * } */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.driveByArm = (function () {
  'use strict';

  var HIP_UP = -0.09;                /* hip joints in the cushion, as it gives */
  var WHEEL = { y: 0.34, z: -0.43, r: 0.16, tilt: -0.28 };   /* from the seat */
  var TURN = 0.7;                    /* rad the hands go round at full lock */
  /* the cabs' own seats (vehicle-cabins.js): top of the cushion, place */
  var CABS = { ambulance: [-0.46, 0.93, -0.9], 'fire-truck': [-0.55, 1.26, -2.05] };
  var places = new WeakMap();

  /* the seat point in its sprung frame, so the frame can move under it */
  function place(mesh) {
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

  function seat(root, rig, mesh, steer, out) {
    var placed = place(mesh);
    if (!placed) return false;
    var at = placed.point;
    mesh = placed.frame;
    mesh.updateWorldMatrix(true, false);
    var turned = mesh.getWorldQuaternion(new THREE.Quaternion());
    root.quaternion.copy(turned);
    rig.seated = true;
    rig.armR.parent.rotation.set(0.24, 0, 0);       /* leaning on the backrest */
    ['L', 'R'].forEach(function (side) {
      rig['leg' + side].rotation.set(1.5, 0, 0);
      rig['knee' + side].rotation.set(-0.7, 0, 0);
    });
    if (rig.fists) rig.fists(1, 1);
    /* his hips go onto the cushion, whatever his size */
    root.updateMatrixWorld(true);
    var hips = rig.legL.getWorldPosition(new THREE.Vector3())
      .add(rig.legR.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
    var cushion = new THREE.Vector3(at.x, at.y + HIP_UP, at.z).applyMatrix4(mesh.matrixWorld);
    root.position.add(cushion.sub(hips));
    root.updateMatrixWorld(true);
    var turn = -Math.max(-1, Math.min(1, steer || 0)) * TURN;
    [['L', -1, Math.PI - 0.4], ['R', 1, 0.4]].forEach(function (hand) {
      var a = hand[2] + turn, up = Math.sin(a) * WHEEL.r;
      var rim = new THREE.Vector3(at.x + Math.cos(a) * WHEEL.r,
        at.y + WHEEL.y + up * Math.cos(WHEEL.tilt),
        at.z + WHEEL.z + up * Math.sin(WHEEL.tilt)).applyMatrix4(mesh.matrixWorld);
      reach(rig['arm' + hand[0]], rig['elbow' + hand[0]], rig['palm' + hand[0]],
        out && hand[0] === 'L' ? out : rim, hand[1]);
    });
    root.updateMatrixWorld(true);
    return true;
  }

  function rest(rig) {
    if (!rig || !rig.seated) return;
    rig.seated = false;
    rig.armR.parent.rotation.set(0, 0, 0);
    ['armL', 'armR', 'elbowL', 'elbowR', 'legL', 'legR', 'kneeL', 'kneeR'].forEach(function (name) {
      rig[name].rotation.set(0, 0, 0);
    });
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

  return { seat: seat, rest: rest, points: points };
})();
