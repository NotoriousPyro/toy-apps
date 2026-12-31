/* Leaving a car that is still moving: brace at the door, swing out, drop,
 * roll along the road and get up.
 *
 * RC.bailout.start(car, body, options) -> a run, or false for a car without
 *   doors. body is { figure, rig } of the player (RC.player.body); options
 *   { side: -1 driver's (default) / +1, velocity: the car's, in m/s }.
 * run.update(dt), once a frame after whatever else poses him, returns
 *   { phase: 'brace' | 'air' | 'roll' | 'rise' | 'done', x, z, heading,
 *     speed, released } with x, z the ground under his hips.
 * run.release is null until he leaves the seat, then { side, position,
 *   velocity }: from there the car may do as it likes.
 * run.stop() shuts the door and hands the figure back.
 *
 * It moves only his figure and the car's door: the caller drives the car,
 * the camera and whatever the landing costs him. */
window.RC = window.RC || {};
RC.bailout = (function () {
  'use strict';

  var RELEASE = 0.7;            /* s from the seat until he lets go */
  var PUSH = 3.4, HOP = 1.9;    /* m/s sideways and up off the sill */
  var FALL = 9.8;
  var LYING = 0.22;             /* m, his hips over the road as he rolls */
  var DRAG = 7;                 /* m/s^2 of the road on a rolling body */
  var SPIN = 13;                /* rad/s, the fastest he can be followed */
  var RISE = 1.2;               /* s to get up */
  var HIPS = 0.79;              /* m from his feet to his hips */

  var V = function (x, y, z) { return new THREE.Vector3(x, y, z); };
  var UP = V(0, 1, 0);

  function ease(t, a, b) {
    var k = Math.max(0, Math.min(1, (t - a) / (b - a)));
    return k * k * (3 - 2 * k);
  }
  function mix(a, b, k) { return a + (b - a) * k; }

  /* one value per joint pair: hips, knees, shoulders, elbows, back */
  var SIT = [1.5, -1.45, 0.75, 0.9, -0.05], BRACE = [1.25, -0.7, 1.15, 0.5, -0.45];
  var DIVE = [0.35, -0.55, 2.1, 0.45, -0.12];
  var TUCK = [1.05, -1.5, 0.95, 1.9, -0.45], ROLL = [0.55, -0.9, 0.85, 2.0, -0.2];
  var KNEEL = [1.25, -2.0, 0.6, 0.35, -0.6], STAND = [0, 0, 0, 0, 0];

  function limbs(rig, a, b, k) {
    var p = a.map(function (v, i) { return mix(v, b[i], k); });
    ['L', 'R'].forEach(function (s) {
      rig['leg' + s].rotation.set(p[0], 0, 0);
      rig['knee' + s].rotation.set(p[1], 0, 0);
      rig['foot' + s].rotation.set(0, 0, 0);
      rig['arm' + s].rotation.set(p[2], 0, 0);
      rig['elbow' + s].rotation.set(p[3], 0, 0);
    });
    rig.armR.parent.rotation.set(p[4], 0, 0);
  }

  function start(car, body, options) {
    options = options || {};
    var side = options.side === 1 ? 1 : -1;
    car.updateWorldMatrix(true, false);
    var door = RC.models.vehicleAccess.get(car, side);
    var driver = RC.models.vehicleAccess.get(car, -1);
    if (!door || !driver || !body) return false;
    var figure = body.figure, rig = body.rig;
    var heading = car.rotation.y;
    var speed = options.velocity || V(0, 0, 0);
    var drive = V(speed.x, 0, speed.z);
    var t = 0, phase = 'brace', opened = 0;
    var hip = V(), vel = V(), travel = V(), spinAxis = V(), lying = new THREE.Quaternion();
    var from = new THREE.Quaternion(), turned = 0, rolled = 0, riseFrom = null, faceTo = heading;

    var run = { release: null, update: update, stop: stop };
    var shade = RC.player && RC.player.makeContactShadow && RC.player.makeContactShadow();
    if (shade) {
      shade.visible = false;
      if (shade.material) shade.material.opacity *= 0.65;
      if (figure.parent) figure.parent.add(shade);
    }

    /* what tells him apart from a body floating over the road */
    function shadow() {
      if (!shade) return;
      shade.visible = phase !== 'brace' && phase !== 'done';
      shade.position.set(hip.x, onGround(hip) + 0.015, hip.z);
      var up = V(0, 1, 0).applyQuaternion(figure.quaternion);
      shade.rotation.y = Math.atan2(up.x, up.z);
      shade.scale.set(1, 1, 1 + 1.6 * Math.hypot(up.x, up.z));
    }

    function drop() {
      if (shade && shade.parent) shade.parent.remove(shade);
    }

    function onGround(p) { return RC.car.groundHeight(p.x, p.z); }

    /* the figure's feet are its origin: hang it from the hips instead */
    function place() {
      figure.position.copy(hip).addScaledVector(V(0, HIPS, 0).applyQuaternion(figure.quaternion), -1);
      figure.updateMatrixWorld(true);
    }

    function hits(p, o) {
      var x = p.x - o.x, z = p.z - o.z;
      return Math.abs(x * o.cos - z * o.sin) < o.hx + 0.25 &&
        Math.abs(x * o.sin + z * o.cos) < o.hz + 0.25;
    }

    /* traffic and its wrecks are not among the car's solids */
    function vehicleAt(p, v) {
      var mesh = v && !v.dead && v.mesh;
      if (!mesh || mesh === car) return false;
      var size = mesh.userData.size || { x: 1.9, z: 4.4 }, rot = mesh.rotation.y;
      return hits(p, { x: mesh.position.x, z: mesh.position.z, cos: Math.cos(rot),
        sin: Math.sin(rot), hx: size.x / 2, hz: size.z / 2 });
    }

    function solidAt(p) {
      var traffic = RC.traffic || {};
      return RC.car.solidsNear(p.x, p.z, 3).some(function (o) {
        return o.obj !== car && hits(p, o);
      }) || [].concat(traffic.vehicles || [], traffic.wrecks || []).some(function (v) {
        return vehicleAt(p, v);
      });
    }

    function brace() {
      car.updateWorldMatrix(true, false);
      heading = car.rotation.y;
      var open = ease(t, 0, 0.3);
      door.swing(open);
      opened = open;
      var seat = driver.seat.clone().add(V(0, -0.12, 0.09)).applyMatrix4(car.matrixWorld);
      var sill = door.sill.clone().add(V(side * 0.22, 0.3, 0)).applyMatrix4(car.matrixWorld);
      hip.copy(seat).lerp(sill, ease(t, 0.22, RELEASE));
      /* he turns his front to the open door */
      figure.quaternion.setFromAxisAngle(UP, heading - side * 1.25 * ease(t, 0.1, 0.55));
      limbs(rig, SIT, BRACE, ease(t, 0.2, RELEASE));
      place();
      /* one hand throws the door, the other pushes off the frame */
      var reach = RC.models.characters && RC.models.characters.reachGrip;
      var hold = ease(t, 0, 0.12) * (1 - ease(t, 0.5, RELEASE));
      if (reach && door.handle && hold) {
        var name = side < 0 ? 'L' : 'R';
        var grip = door.handle.clone().applyMatrix4(car.matrixWorld);
        reach(rig['arm' + name], rig['elbow' + name], rig['palm' + name],
          rig.spine.worldToLocal(grip), side, hold);
      }
    }

    function letGo() {
      var right = V(Math.cos(heading), 0, -Math.sin(heading));
      vel.copy(drive).addScaledVector(right, side * PUSH);
      run.release = { side: side, position: hip.clone(), velocity: vel.clone() };
      travel.copy(vel).normalize();
      vel.y = HOP;
      /* he rolls about his own length, lying across the way he goes */
      spinAxis.crossVectors(UP, travel);
      lying.setFromRotationMatrix(new THREE.Matrix4().makeBasis(travel, spinAxis, UP));
      from.copy(figure.quaternion);
      phase = 'air';
      turned = 0;
    }

    function move(dt) {
      var next = hip.clone().addScaledVector(V(vel.x, 0, vel.z), dt);
      if (solidAt(next)) { vel.x = vel.z = 0; return; }
      hip.x = next.x;
      hip.z = next.z;
    }

    function spin(angle) {
      return new THREE.Quaternion().setFromAxisAngle(spinAxis, angle).multiply(lying);
    }

    function air(dt) {
      move(dt);
      vel.y -= FALL * dt;
      hip.y += vel.y * dt;
      turned += dt;
      figure.quaternion.copy(from).slerp(lying, ease(turned, 0, 0.3));
      /* stretched out as he leaps, drawn together to meet the road */
      if (turned < 0.22) limbs(rig, BRACE, DIVE, ease(turned, 0, 0.16));
      else limbs(rig, DIVE, TUCK, ease(turned, 0.22, 0.42));
      var floor = onGround(hip) + LYING;
      if (hip.y <= floor) {
        hip.y = floor;
        vel.y = 0;
        phase = 'roll';
        from.copy(figure.quaternion);
        turned = 0;
      }
      place();
    }

    function roll(dt) {
      var v = Math.hypot(vel.x, vel.z);
      var slower = Math.max(0, v - DRAG * dt);
      if (v) { vel.x *= slower / v; vel.z *= slower / v; }
      move(dt);
      hip.y = onGround(hip) + LYING;
      turned += dt;
      /* over and over, and on to lie face down where it ends */
      var rate = Math.min(SPIN, slower / LYING);
      var down = Math.PI * 2 * Math.ceil(rolled / (Math.PI * 2) - 1e-6);
      if (slower > 1.2) rolled += rate * dt;
      else rolled = Math.min(down, rolled + Math.max(rate, 5) * dt);
      figure.quaternion.copy(from).slerp(spin(rolled), ease(turned, 0, 0.15));
      limbs(rig, TUCK, ROLL, ease(turned, 0, 0.25));
      place();
      if (slower <= 1.2 && rolled >= down && turned >= 0.3) {
        phase = 'rise';
        turned = 0;
        vel.set(0, 0, 0);
        riseFrom = figure.quaternion.clone();
        faceTo = Math.atan2(-travel.x, -travel.z);
      }
    }

    function rise(dt) {
      turned += dt / RISE;
      var k = Math.min(1, turned);
      /* up onto his knees, then onto his feet */
      figure.quaternion.copy(riseFrom).slerp(
        new THREE.Quaternion().setFromAxisAngle(UP, faceTo), ease(k, 0, 0.65));
      if (k < 0.45) limbs(rig, ROLL, KNEEL, ease(k, 0, 0.45));
      else limbs(rig, KNEEL, STAND, ease(k, 0.55, 1));
      hip.y = onGround(hip) + mix(mix(LYING, 0.46, ease(k, 0, 0.45)), HIPS, ease(k, 0.55, 1));
      place();
      if (k === 1) {
        phase = 'done';
        door.swing(0);
      }
    }

    function update(dt) {
      if (phase !== 'done') {
        figure.visible = true;
        if (rig.body) rig.body.visible = true;
        if (rig.pistol) rig.pistol.visible = false;
        t += dt;
        if (phase === 'brace') {
          brace();
          if (t >= RELEASE) letGo();
        } else {
          /* the wind of the drive pushes the door to again */
          if (opened) {
            opened = Math.max(0, opened - dt * 1.4);
            door.swing(opened);
          }
          if (phase === 'air') air(dt);
          else if (phase === 'roll') roll(dt);
          else rise(dt);
        }
        shadow();
        if (phase === 'done') drop();
      }
      return { phase: phase, released: !!run.release, x: hip.x, z: hip.z,
        heading: phase === 'brace' ? heading : faceTo,
        speed: phase === 'brace' ? drive.length() : Math.hypot(vel.x, vel.z) };
    }

    function stop() {
      phase = 'done';
      door.swing(0);
      limbs(rig, STAND, STAND, 0);
      drop();
    }

    return run;
  }

  return { start: start, RELEASE: RELEASE };
})();
