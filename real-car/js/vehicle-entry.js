/* One trip through a real door. Keep the old controller until the
   trailing foot and the panel are clear. Extraction shares this path. */
RC.vehicleEntry = (function () {
  'use strict';
  var V = THREE.Vector3, up = new V(0, 1, 0);
  var trip, blend;

  function ease(x, a, b) {
    var k = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return k * k * (3 - 2 * k);
  }

  function world(t, local) { return local.clone().applyMatrix4(t.car.matrixWorld); }
  function ground(p) { return p.setY(RC.car.groundHeight(p.x, p.z)); }
  function shift(t, p, x, z) {
    return p.clone().addScaledVector(t.right, x).addScaledVector(t.back, z);
  }

  // Use the same rotated footprints as the tyres, plus moving traffic.
  function obstacles(car) {
    var p = car.position;
    var list = RC.car.solidsNear(p.x, p.z, 7).filter(function (o) {
      return o.obj !== car && !(o.obj && o.obj.parent === car);
    });
    function add(v) {
      var m = v.mesh;
      if (!m || m === car || !m.visible || m.position.distanceToSquared(p) > 100) return;
      var s = m.userData.size || { x: 2, z: 4.6 };
      list.push({ x: m.position.x, z: m.position.z, cos: Math.cos(m.rotation.y),
        sin: Math.sin(m.rotation.y), hx: s.x / 2, hz: s.z / 2 });
    }
    RC.traffic.vehicles.forEach(add);
    RC.traffic.wrecks.forEach(add);
    RC.police.roadblocks.forEach(add);
    RC.player.props.forEach(add);
    add(RC.car);
    return list;
  }

  function clear(list, p, radius) {
    return !list.some(function (o) {
      var x = p.x - o.x, z = p.z - o.z;
      return Math.abs(x * o.cos - z * o.sin) < o.hx + radius &&
        Math.abs(x * o.sin + z * o.cos) < o.hz + radius;
    });
  }

  function route(t, from, list) {
    var x = from.clone().sub(t.middle).dot(t.right);
    var z = from.clone().sub(t.middle).dot(t.back);
    var wide = t.half + 0.36, long = (t.car.userData.size ? t.car.userData.size.z / 2 : 2.35) + 0.4;
    function around(end) {
      var points = [from.clone()];
      if (x * t.side < t.half + 0.15) {
        if (Math.abs(z) < long - 0.35) points.push(shift(t, t.middle, -t.side * wide, end));
        points.push(shift(t, t.middle, t.side * wide, end));
      }
      points.push(t.stand);
      var path = new THREE.CurvePath();
      for (var i = 1; i < points.length; i++) {
        var line = new THREE.LineCurve3(points[i - 1], points[i]);
        var n = Math.ceil(line.getLength() / 0.2);
        for (var j = 1; j <= n; j++) if (!clear(list, line.getPoint(j / n), 0.28)) return null;
        if (n) path.add(line);
      }
      return path;
    }
    var end = z < 0 ? -long : long;
    return around(end) || around(-end);
  }

  function opening(car, preferred, from) {
    car.updateWorldMatrix(true, false);
    var h = car.rotation.y, lie = RC.vehicleRoll.lie(car);
    var right = new V(Math.cos(h), 0, -Math.sin(h)), back = new V(-right.z, 0, right.x);
    var list = obstacles(car), middle = car.position.clone().addScaledVector(right, lie ? lie.shift : 0);
    var driver = RC.models.vehicleAccess.get(car, -1);
    if (!driver) return null;
    var best;
    [preferred, -preferred].forEach(function (s) {
      var door = s < 0 ? driver : RC.models.vehicleAccess.get(car, s);
      if (!door) return;
      var half = lie ? lie.half : Math.max(Math.abs(door.hinge.x), car.userData.size ? car.userData.size.x / 2 : 0.9);
      var t = { car: car, door: door, seat: driver.seat, rim: driver.rim,
        step: driver.step, handhold: driver.handhold, side: s, right: right, back: back,
        middle: middle, half: half, heading: h, lie: lie };
      var normal = new V(s, 0, 0).transformDirection(car.matrixWorld);
      if (normal.y < -0.4) return; // pinned under the wreck
      t.above = normal.y > 0.4;
      t.out = normal.dot(right) < 0 ? -1 : 1;
      if (t.above) t.out = s;
      t.stand = ground(shift(t, middle, t.out * Math.max(half + 0.43,
        lie ? 0 : Math.abs(door.approach.x)), door.approach.z));
      if (!clear(list, t.stand, 0.32)) return;
      // Leave the officer space behind the opening during extraction.
      t.helper = shift(t, t.stand, 0, 0.84);
      if (lie && !clear(list, t.helper, 0.31)) return;
      if (!door.missing) {
        // The door's rear edge must clear the entire sweep, not only the latch.
        var hinge = world(t, door.hinge), grip = world(t, door.handle);
        t.open = 0;
        for (var i = 1; i <= 8; i++) {
          var edge = grip.clone().sub(hinge).multiplyScalar(1.12)
            .applyAxisAngle(up.clone().transformDirection(car.matrixWorld), s * 1.15 * i / 8).add(hinge);
          if (!clear(list, edge, 0.09) || !clear(list, edge.clone().lerp(hinge, 0.5), 0.09)) break;
          t.open = i / 8;
        }
        if (t.open < 0.625) return;
      }
      if (from) {
        t.path = route(t, from, list);
        if (!t.path) return;
      }
      t.distance = from && t.path.curves.length ? t.path.getLength() : 0;
      if (!best || t.distance < best.distance - 0.15) best = t;
    });
    return best || false;
  }

  // Bend each knee towards the toes while the foot is carrying weight.
  function plant(hip, knee, foot, target, weight) {
    if (!weight) return;
    var axis = hip.parent.worldToLocal(target).sub(hip.position);
    var a = knee.position.length(), b = foot.position.length();
    var d = Math.max(0.1, Math.min(a + b, axis.length()));
    axis.normalize();
    var along = (a * a + d * d - b * b) / (2 * d);
    var bend = new V(0, 0, -1);
    bend.addScaledVector(axis, -axis.dot(bend)).normalize();
    var joint = bend.multiplyScalar(Math.sqrt(Math.max(0, a * a - along * along))).addScaledVector(axis, along);
    var upper = new THREE.Quaternion().setFromUnitVectors(knee.position.clone().normalize(), joint.clone().normalize());
    var lower = new THREE.Quaternion().setFromUnitVectors(foot.position.clone().normalize(), axis.multiplyScalar(d).sub(joint).normalize());
    hip.quaternion.slerp(upper, weight);
    knee.quaternion.slerp(upper.invert().multiply(lower), weight);
    foot.quaternion.slerp(lower.invert(), weight);
  }

  // k runs from standing to seated. Reverse the weight transfer to climb out.
  function pose(t, k, figure, rig) {
    var d = t.door, s = t.side;
    figure.visible = rig.body.visible = true;
    if (rig.pistol) rig.pistol.visible = false;
    /* the door already stands open after somebody was pulled out of it */
    var open = (t.extract ? 1 : ease(k, 0.11, 0.31)) * (1 - ease(k, 0.77, 0.96));
    d.swing(open * (t.open || 0));
    var sit = ease(k, 0.44, 0.8);
    var duck = ease(k, 0.33, 0.51) * (1 - ease(k, 0.6, 0.82));
    var hip = t.stand.clone().addScaledVector(up, 0.79);
    var edge = world(t, d.sill).addScaledVector(up, t.above ? 0.48 : t.lie ? -0.28 : 0.27);
    var brace = t.above ? ease(k, 0.07, 0.24) * (1 - ease(k, 0.49, 0.7)) : 0;
    if (t.above) {
      duck = Math.max(duck, brace);
      var perch = shift(t, t.middle, t.out * (t.half + 0.13), d.sill.z);
      perch.y = edge.y - 0.52;
      hip.lerp(perch, ease(k, 0.1, 0.34));
    }
    // The pelvis pivot is below the upper thigh, not on top of the cushion.
    var seated = world(t, t.seat.clone().add(new V(0, -0.12, 0.09)));
    hip.lerp(edge, ease(k, 0.26, 0.53)).lerp(seated, ease(k, 0.53, 0.81));
    var yaw = t.heading + t.out * (1.05 * (1 - ease(k, 0.17, 0.38)) +
      0.36 * ease(k, 0.28, 0.48) * (1 - ease(k, 0.48, 0.68)));
    yaw += brace * t.out * 0.56;
    figure.quaternion.setFromAxisAngle(up, yaw).slerp(t.car.quaternion, sit);
    figure.position.copy(hip).addScaledVector(up.clone().applyQuaternion(figure.quaternion), -0.79);
    rig.spine.rotation.set(-(0.62 - 0.22 * sit) * duck - 0.08 * open, 0, 0);
    figure.updateMatrixWorld(true);
    [-1, 1].forEach(function (side) {
      var name = side < 0 ? 'L' : 'R', first = side !== s;
      var leg = rig['leg' + name], knee = rig['knee' + name], foot = rig['foot' + name];
      var lift = ease(k, first ? 0.28 : 0.53, first ? 0.54 : 0.76);
      var tuck = Math.sin(Math.PI * lift);
      if (brace) {
        lift = Math.max(lift, brace * (first ? 0.74 : 0.42));
        tuck = Math.max(tuck, brace);
      }
      leg.rotation.set(1.88 * lift + 0.38 * tuck, 0, side * 0.12 * duck);
      knee.rotation.set(-0.8 * lift - 1.16 * tuck, 0, 0);
      foot.rotation.set(-0.72 * lift, 0, 0);
      var ankle = shift(t, t.stand, side * 0.12, first ? -0.14 : 0.08);
      ankle.y += 0.09;
      if (!t.lie) {
        // Step over the sill before extending the shin into the footwell.
        var threshold = world(t, d.sill.clone().add(new V(0, 0.18, first ? -0.17 : 0)));
        var well = world(t, t.seat.clone().add(new V(side * 0.12, -0.17, -0.48)));
        if (t.step) {
          var step = world(t, t.step.clone().add(new V(0, 0.09, 0)));
          ankle.lerp(step, ease(lift, 0, 0.38)).lerp(threshold, ease(lift, 0.38, 0.68))
            .lerp(well, ease(lift, 0.68, 1));
        } else ankle.lerp(threshold, ease(lift, 0, 0.54)).lerp(well, ease(lift, 0.54, 1));
        plant(leg, knee, foot, ankle, 1);
      } else plant(leg, knee, foot, ankle, 1 - lift);
      var arm = rig['arm' + name], elbow = rig['elbow' + name];
      arm.rotation.set(0.85 * sit + 0.42 * duck, 0, side * 0.12);
      elbow.rotation.set(0.14 + 0.91 * sit, 0, 0);
      var hand = side === s ? ease(k, 0, 0.11) * (1 - ease(k, 0.33, 0.47)) : 0;
      var pull = side === s ? ease(k, 0.64, 0.76) * (1 - ease(k, 0.94, 1)) : 0;
      if (d.handle && (hand || pull)) {
        var grip = world(t, d.handle);
        if (pull) {
          var inset = t.car.name === 'ambulance' ? 0.18 : 0.125;
          grip = d.pivot.localToWorld(new V(-s * inset, (d.sill.y - d.hinge.y) * 0.48,
            (d.handle.distanceTo(d.hinge) + 0.15) * 0.54));
        }
        RC.models.characters.reachGrip(arm, elbow, rig['palm' + name],
          rig.spine.worldToLocal(grip), side, Math.max(hand, pull));
      }
      if (t.handhold && side === s) {
        var rail = world(t, t.handhold);
        var hold = ease(k, 0.18, 0.36) * (1 - ease(k, 0.72, 0.90));
        RC.models.characters.reachGrip(arm, elbow, rig['palm' + name],
          rig.spine.worldToLocal(rail), side, hold);
      }
      if (brace) {
        var ledge = shift(t, t.middle, t.out * t.half, d.sill.z + side * 0.22);
        ledge.y = edge.y - 0.42;
        RC.models.characters.reachGrip(arm, elbow, rig['palm' + name],
          rig.spine.worldToLocal(ledge), side, brace);
      }
      var steer = ease(k, side === s ? 0.92 : 0.57, 1);
      if (steer) {
        var wheel = world(t, t.rim ? t.rim.clone().add(new V(side * 0.15, 0, 0)) :
          t.seat.clone().add(new V(side * 0.15, 0.35, -0.42)));
        RC.models.characters.reachGrip(arm, elbow, rig['palm' + name],
          rig.spine.worldToLocal(wheel), side, steer);
      }
    });
  }

  /* chosen with the view from the driver's seat (t.eye): out of his eyes */
  function firstPerson(t, k) {
    var d = t.door;
    RC.entryCamera.place(RC.camera.camera, t.figure, t.rig, !d.missing && d.handle ? world(t, d.handle) : null,
      ease(k, 0, 0.11) * (1 - ease(k, 0.3, 0.45)));
  }

  /* from beside the car, the door and the whole of him in sight */
  function beside(t) {
    var cam = RC.camera.camera;
    var focus = shift(t, t.middle, t.out * t.half, t.door.seat.z);
    focus.y = t.stand.y + (t.above ? 1.35 : 0.88);
    cam.position.copy(shift(t, focus, t.out * t.viewDistance, t.viewDistance * 0.78)).y += 0.64;
    cam.lookAt(focus);
  }

  /* the view for where he is, k from standing to seated, eased from how the
     trip began */
  function watch(t, k) {
    if (t.eye) firstPerson(t, k);
    else beside(t);
    mixView(t.start, ease(t.age, 0, 0.52));
  }

  function view() {
    var cam = RC.camera.camera;
    return { pos: cam.position.clone(), rot: cam.quaternion.clone(), age: 0 };
  }

  function mixView(from, k) {
    var cam = RC.camera.camera;
    cam.position.lerp(from.pos, 1 - k);
    cam.quaternion.slerp(from.rot, 1 - k);
  }

  function begin(t, vehicle, finish) {
    t.vehicle = vehicle;
    t.finish = finish;
    t.age = 0;
    t.start = view();
    var list = obstacles(t.car);
    t.viewDistance = 3.65;
    for (var d = 0.6; d < 3.65; d += 0.2) {
      if (!clear(list, shift(t, t.middle, t.out * (t.half + d), t.seat.z + d * 0.78), 0.2)) {
        t.viewDistance = d - 0.22;
        break;
      }
    }
    t.origin = t.car.position.clone();
    t.rotation = t.car.quaternion.clone();
    t.approach = t.distance / 2.5;
    t.duration = t.above ? 2.85 : 2.05;
    if (vehicle) vehicle.speed = 0;
    trip = t;
    blend = null;
  }

  /* Broken off part way through the door: on his feet again. pose() turns
     him by quaternion, which leaves a roll behind that setting his heading
     alone does not take away. */
  function stand(t) {
    if (!t.figure) return;
    t.figure.rotation.set(0, t.state.heading || 0, 0, 'XYZ');
    t.rig.spine.rotation.set(0, 0, 0);
    ['leg', 'knee', 'foot', 'arm', 'elbow'].forEach(function (name) {
      [t.rig[name + 'L'], t.rig[name + 'R']].forEach(function (bone) { bone.rotation.set(0, 0, 0); });
    });
  }

  function cancel() {
    if (trip) {
      stand(trip);
      if (trip.eye) RC.entryCamera.release(trip.rig);
      trip.door.swing(0);
      if (trip.camera) RC.camera.setMode(trip.camera);
    }
    trip = blend = null;
  }

  function blockedByArrest() {
    return RC.arrest.active && !(trip && trip.vehicle && RC.police.free(trip.vehicle));
  }

  function update(dt, figure, rig, state, walk) {
    var t = trip;
    if (!t) {
      if (blend) {
        blend.age += dt;
        mixView(blend, ease(blend.age, 0, 0.45));
        if (blend.age >= 0.45) blend = null;
      }
      return;
    }
    t.figure = figure;
    t.rig = rig;
    t.state = state;
    var shoved = t.car.position.distanceToSquared(t.origin) > 0.16;
    /* Getting out of a car stopped in broken walls: they ease it out a
       little each frame. He goes with it; only a knock ends the trip. */
    if (!t.path && !shoved) {
      var moved = t.car.position.clone().sub(t.origin);
      t.stand.add(moved);
      t.middle.add(moved);
      t.origin.copy(t.car.position);
    }
    if (!t.car.parent || shoved ||
        t.rotation.angleTo(t.car.quaternion) > 0.24 ||
        t.path && RC.car.health.state(t.car) !== 'ok' || t.vehicle && (t.vehicle.dead || t.vehicle.skid) || blockedByArrest()) {
      cancel();
      return;
    }
    t.age += dt;
    if (t.age < t.approach) {
      var next = ground(t.path.getPoint(t.age / t.approach));
      state.heading = Math.atan2(state.pos.x - next.x, state.pos.z - next.z);
      state.pos.copy(next).setY(0);
      figure.position.copy(next);
      figure.rotation.set(0, state.heading, 0);
      walk.step(dt, next.x, next.y, next.z, state.heading, RC.car.groundHeight);
      watch(t, 0);
      return;
    }
    if (t.extract && !t.extracted) {
      t.extracted = !RC.driverExtraction.step(t, dt, { figure: figure, rig: rig, state: state, walk: walk });
      if (t.extracted) t.approach = t.age;
      watch(t, 0);
      return;
    }
    if (t.path) state.pos.copy(t.stand).setY(0);
    var u = Math.min(1, (t.age - t.approach) / t.duration);
    if (!t.started) {
      t.started = true;
      t.turn = figure.quaternion.clone();
      walk.rest();
    }
    var k = t.path ? u : 1 - u;
    if (!t.door.missing && !t.sound && u > 0.05) { RC.audio.arrest('doorOpen'); t.sound = true; }
    pose(t, k, figure, rig);
    if (t.path && u < 0.12) figure.quaternion.slerp(t.turn, 1 - ease(u, 0, 0.12));
    watch(t, k);
    if (u < 1) return;
    if (t.sound && !t.door.missing) RC.audio.arrest('doorClose');
    var last = view();
    trip = null;
    if (t.eye) RC.entryCamera.release(rig);
    t.finish(t);
    blend = last;
    mixView(last, 0);
  }

  return { opening: opening, begin: begin, update: update, pose: pose, cancel: cancel,
    plant: plant, blockedByArrest: blockedByArrest,
    get active() { return !!trip; },
    get vehicle() { return trip && trip.vehicle; } };
})();
