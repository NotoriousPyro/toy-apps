/* Real Car — js/models/wheel-damage.js: what a hard blow does to a wheel
 * (bent suspension, puncture, the wheel torn off) and what that does to the
 * car: how it sits, pulls, grips, drives and stops. The state stays on the
 * car (car.userData.wheelDamage), so it goes with it to whoever drives it.
 *
 * A car is described as { car, body, wheels: [{ x, z, restY, node }] }: the
 * object that carries the state, the sprung part that leans (or null) and the
 * wheels in the car's own frame (x right, z back). A flat tyre keeps its rim
 * round: the hub comes down by .sink(wheel) and the road hides the flattening.
 *
 * RC.models.wheelDamage.strike(rig, at, speed, rear, most)
 *   a blow at `at` {x, z} (car frame), closing at speed m/s; `rear` for a
 *   car run into from behind, `most` wheels it may lose. Returns
 *   { index, lost } where lost says that wheel has just come off, or null.
 * .effects(car)  null while sound, else { pull, steer, muFront, muRear,
 *   drive, brake, drag, maxSpeed, pitch, roll, heave, lost: [wheels], can,
 *   hubDrag, flatFront, flatRear }. drag and maxSpeed are what an AI
 *   driver goes by; a driven car loses .resistance() instead
 * .visual(car)   leans the damaged wheels; call after steering them
 * .pose(rig)     sits a car that is not being driven the way it now stands
 * .puncture(rig, index)  true only for a newly pierced tyre
 * .of(car)     [[flat, bend, lost] per wheel], null while sound
 * .restore(rig, that)  the same state on a sound car, with no blow
 * .repair(car), .clear() */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.wheelDamage = (function () {
  'use strict';

  /* closing speeds, m/s: a wheel bends, its tyre bursts, it comes off */
  var FELT = 11, PUNCTURE = 16, TEAR = 23;
  /* m from the hub the blow must land: panels take up what strikes further
     off, save in a wreck at SMASH, which reaches in from nose or flank */
  var NEAR = 0.8, SMASH = 34, SMASH_NEAR = 1.4;
  var ONCE = 1000;        /* ms: one long contact is one crash */
  var FLAT_DROP = 0.08, LOST_DROP = 0.24, FLAT_SINK = 0.07;
  /* a flat rolls this many m/s² worse per unit of the car's weight on it,
     and its rim and flapping rubber drag more the faster it goes */
  var FLAT_ROLL = 0.8, RIM_DRAG = 0.0012;

  function sink(w) { return w && w.flat && !w.lost ? FLAT_SINK : 0; }
  var damaged = [];

  function stateOf(car) { return car && car.userData && car.userData.wheelDamage; }

  function ensure(rig) {
    var s = stateOf(rig.car);
    if (s) return s;
    s = rig.car.userData.wheelDamage = { body: rig.body, wheels: rig.wheels.map(function (w) {
      return { x: w.x, z: w.z, restY: w.restY, node: w.node, flat: false, bend: 0, lost: false };
    }), effects: null };
    damaged.push(rig.car);
    return s;
  }

  function work(s) {
    var fx = { pull: 0, steer: 1, muFront: 1, muRear: 1, drive: 1, brake: 1, drag: 0,
      maxSpeed: Infinity, pitch: 0, roll: 0, heave: 0, lost: [], can: true,
      hubDrag: 0, flatFront: 0, flatRear: 0 };
    var drop = { left: 0, right: 0, front: 0, back: 0 }, xs = 0, zs = 0, frontLost = 0;
    var n = s.wheels.length, half = n / 2;
    s.wheels.forEach(function (w) {
      /* a bike's wheels are on the centre line */
      var front = w.z < 0, side = Math.abs(w.x) < 0.1 ? 0 : w.x < 0 ? -1 : 1;
      var sag = w.lost ? LOST_DROP : w.flat ? FLAT_DROP : 0;
      if (side) drop[side < 0 ? 'left' : 'right'] += sag / half;
      drop[front ? 'front' : 'back'] += sag / half;
      fx.heave += sag / n;
      xs += Math.abs(w.x) / half;
      zs += Math.abs(w.z) / half;
      var mu = 1;
      if (w.lost) {
        /* the hub drags on the road */
        fx.lost.push(w);
        fx.pull += side * (front ? 0.075 : 0.035);
        mu = 0.55;
        fx.drag += 3;
        fx.hubDrag += 3;
        fx.brake *= 0.65;
        fx.maxSpeed = Math.min(fx.maxSpeed, 8);
        /* the front wheels drive and steer */
        fx.drive *= front ? 0.4 : 0.8;
        if (front) { fx.steer *= 0.55; frontLost++; }
      } else {
        if (w.flat) {
          fx.pull += side * (front ? 0.018 : 0.008);
          mu = 0.65;
          fx.drag += 0.7;
          if (front) { fx.flatFront++; fx.steer *= 0.83; }
          else fx.flatRear++;
          fx.drive *= front ? 0.89 : 0.93;
          fx.brake *= 0.88;
          fx.maxSpeed = Math.min(fx.maxSpeed, 22);
        }
        fx.pull += side * w.bend * (front ? 0.022 : 0.012);
        fx.brake *= 1 - 0.1 * w.bend;
      }
      if (front) fx.muFront -= (1 - mu) / 1.5;
      else fx.muRear -= (1 - mu) / 1.5;
    });
    fx.pitch = Math.atan2(drop.back - drop.front, zs * 2 || 2.7);
    fx.roll = Math.atan2(drop.left - drop.right, xs * 2 || 1.5);
    if (fx.lost.length >= Math.min(2, half) || frontLost >= 2) {
      fx.can = false;
      fx.drive = 0;
      fx.drag += 3;
      fx.hubDrag += 3;
    }
    return fx;
  }

  /* What a damaged car loses each second while it moves, m/s². frontN and
     rearN are the loads on the axles now: a flat under more weight drags
     more. No step in it, so a puncture at speed bleeds the speed off. */
  function resistance(fx, speed, frontN, rearN) {
    var v = Math.abs(speed), weight = frontN + rearN || 1;
    var carried = (fx.flatFront * frontN + fx.flatRear * rearN) / 2 / weight;
    return fx.hubDrag * Math.min(1, v / 7) +
      (fx.lost.length && v > fx.maxSpeed ? 4 : 0) +
      carried * (FLAT_ROLL * Math.min(1, v) + RIM_DRAG * v * v);
  }

  /* A hollow spike releases air without bending an axle or tearing
     the wheel loose. Preserve any earlier suspension damage. */
  function puncture(rig, index) {
    if (!rig.wheels[index]) return false;
    var s = ensure(rig), w = s.wheels[index];
    if (!w || w.lost || w.flat) return false;
    w.flat = true;
    s.effects = work(s);
    return true;
  }

  function strike(rig, at, speed, rear, most) {
    if (speed < FELT || !rig || !rig.car || rig.wheels.length < 2) return null;
    var list = stateOf(rig.car) ? stateOf(rig.car).wheels : rig.wheels;
    var index = -1, near = speed >= SMASH ? SMASH_NEAR : NEAR, lost = 0;
    list.forEach(function (w, i) {
      if (w.lost) { lost++; return; }
      var d = Math.hypot(w.x - at.x, w.z - at.z);
      if (d < near) { near = d; index = i; }
    });
    /* a bumper takes a blow from behind: only a crushed corner reaches */
    if (index < 0 || (rear && near > 0.65)) return null;
    var s = ensure(rig), w = s.wheels[index], now = performance.now();
    /* still the same crash, unless it has grown much harder */
    if (now - w.struckAt < ONCE && speed < w.blow * 1.25) return null;
    w.struckAt = now;
    w.blow = speed;
    var torn = speed >= TEAR && lost < most;
    if (torn) w.lost = true;
    else if (speed < PUNCTURE) w.bend = Math.max(w.bend, 0.3);   /* knocks never add up */
    else {
      w.bend = Math.min(1, w.bend + 0.4 + (speed - PUNCTURE) / 10);
      w.flat = true;
    }
    s.effects = work(s);
    return { index: index, lost: torn };
  }

  function of(car) {
    var s = stateOf(car);
    return s ? s.wheels.map(function (w) { return [w.flat ? 1 : 0, Math.round(w.bend * 100) / 100, w.lost ? 1 : 0]; }) : null;
  }

  function restore(rig, told) {
    var s = ensure(rig);
    s.wheels.forEach(function (w, i) {
      if (!told[i]) return;
      w.flat = !!told[i][0];
      w.bend = told[i][1];
      w.lost = !!told[i][2];
    });
    s.effects = work(s);
  }

  function effects(car) {
    var s = stateOf(car);
    return s ? s.effects : null;
  }

  /* The squashed sidewall where a flat meets the road, spilling out past
     the rim. It does not spin, so it hangs beside the wheel, not on it. */
  var bulgeGeometry, bulgeMaterial;
  function bulge(w) {
    var node = w.node, show = w.flat && !w.lost;
    if (!show || !node.parent) {
      if (w.bulge && w.bulge.parent) w.bulge.parent.remove(w.bulge);
      return;
    }
    if (!w.bulge) {
      if (!bulgeGeometry) {
        bulgeGeometry = new THREE.SphereGeometry(1, 16, 5, 0, Math.PI * 2, 0, Math.PI / 2);
        bulgeGeometry.scale(0.17, 0.09, 0.27);
        bulgeMaterial = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 1 });
      }
      w.bulge = new THREE.Mesh(bulgeGeometry, bulgeMaterial);
      w.bulge.name = 'flatBulge';
    }
    if (w.bulge.parent !== node.parent) node.parent.add(w.bulge);
    var radius = node.userData.radius || 0.33;
    w.bulge.position.set(node.position.x, node.position.y - radius + FLAT_SINK, node.position.z);
    w.bulge.rotation.y = w.z < 0 ? node.rotation.y : 0;
  }

  function visual(car) {
    var s = stateOf(car);
    if (!s) return;
    s.wheels.forEach(function (w) {
      var node = w.node;
      if (!node) return;
      var side = w.x < 0 ? -1 : 1;
      if (node.rotation.order !== 'YXZ') node.rotation.reorder('YXZ');
      /* top leaning in, and pointing a little wide */
      node.userData.bent = side * w.bend * 0.2;
      node.rotation.z = (node.userData.camber || 0) + node.userData.bent;
      if (w.z >= 0) node.rotation.y = -side * w.bend * 0.1;
      else node.rotation.y += -side * w.bend * 0.1;
      bulge(w);
    });
  }

  function wheelHeight(wheel, effects) {
    var cp = Math.cos(effects.pitch), sp = Math.sin(effects.pitch);
    return (wheel.restY - sink(wheel) + effects.heave -
      cp * Math.sin(effects.roll) * wheel.x + sp * wheel.z) / (cp * Math.cos(effects.roll));
  }

  function pose(rig) {
    var s = stateOf(rig.car);
    if (!s || !rig.body) return;
    var fx = s.effects, body = rig.body;
    lower(body, fx.heave);
    body.rotation.set(fx.pitch, 0, fx.roll);
    s.wheels.forEach(function (w) {
      if (!w.node) return;
      w.node.position.y = wheelHeight(w, fx);
      if (w.z < 0) w.node.rotation.y = 0;   /* parked: straight ahead */
    });
    visual(rig.car);
  }

  /* lets the sprung part down by `by` from where it was built */
  function lower(body, by) {
    if (body.userData.builtAt === undefined) body.userData.builtAt = body.position.y;
    body.position.y = body.userData.builtAt - by;
  }

  function repair(car) {
    var s = stateOf(car);
    if (!s) return;
    s.wheels.forEach(function (w) {
      var node = w.node;
      if (!node) return;
      delete node.userData.bent;
      node.rotation.set(node.rotation.x, 0, node.userData.camber || 0);
      node.position.y = w.restY;
      if (w.bulge && w.bulge.parent) w.bulge.parent.remove(w.bulge);
    });
    /* the body stands as it was built again, parked or not */
    if (s.body) {
      if (s.body.userData.builtAt !== undefined) s.body.position.y = s.body.userData.builtAt;
      s.body.rotation.set(0, 0, 0);
    }
    delete car.userData.wheelDamage;
    damaged.splice(damaged.indexOf(car), 1);
  }

  function clear() {
    damaged.slice().forEach(repair);
  }

  return { of: of, restore: restore, strike: strike, puncture: puncture, effects: effects, visual: visual, pose: pose, lower: lower, sink: sink, resistance: resistance, wheelHeight: wheelHeight,
    repair: repair, clear: clear };
})();
