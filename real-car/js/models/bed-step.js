/* The legs of a person crossing stairs, beds and uneven ground. It lays hips, knees and shoes over the walk of gait.js; arms
 * and the turn of the chest are left as they are, so aiming is not touched.
 *
 * RC.models.bedStep.make(rig, root) -> step, one for each figure with a walk
 *   step.step(dt, x, y, z, yaw, surface, keep, flight)   call each frame after walk.step,
 *                  with the same place and heading of the figure.
 *                  surface(x, z) is the height of what a shoe would stand on
 *                  there (floor or bedding), measured like y. The caller
 *                  moves the figure; y may change as gently as it likes, the
 *                  hips follow the shoes, not the root
 *                  keep(spot, dx, dz), optional, may move spot.x/z so that
 *                  the shoe from spot-0.6d to spot+d stays clear of anything
 *                  flight is the optional tread frame from homes.stairAt or
 *                  hospitalFloors.stairAt
 *   step.active    the legs are (still partly) posed here
 *   step.feet      two of { x, y, z, load } while active, under the soles;
 *                  load is 0 in the air (for bed-support.js update)
 *   step.reset()   back to the plain walk at once */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.bedStep = (function () {
  'use strict';

  var LEVEL = 0.04;       /* m, less than this is flat ground */
  var SWING = 0.4;        /* s a shoe is in the air */
  var SHOE = 0.13;        /* m from the ankle to toe or heel, about */

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function mix(a, b, k) { return a + (b - a) * k; }
  function smooth(a, b, x) {
    var t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function wrap(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

  function stairSpeed(flight, quick) {
    return quick ? Math.min(2, flight.run / 0.14) : Math.min(1.3, flight.run / 0.2);
  }

  function stairSwing(flight, speed) {
    var walk = stairSpeed(flight, false), run = stairSpeed(flight, true);
    return mix(0.19, 0.135, smooth(walk, run, speed));
  }

  function make(rig, root) {
    var walk = rig && (rig.gait || RC.gait.make(rig, root));
    if (!walk) return null;
    walk.rest();
    var legs = walk.feet, spine = rig.spine, pivot = legs[0].hip.parent;
    root.updateMatrixWorld(true);
    var into = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(pivot.matrixWorld);
    var size = into.getMaxScaleOnAxis() * root.scale.x;      /* world metres per rig metre */
    var midX = into.elements[12] * root.scale.x, midZ = into.elements[14] * root.scale.x;
    var hipY = spine.position.y;
    var floor = hipY + legs[0].kneeY + legs[0].foot.position.y - legs[0].sole.height;
    var stand = (hipY - floor) * size;                       /* hip above the sole */

    var feet = [0, 1].map(function () {
      return { x: 0, y: 0, z: 0, yaw: 0, t: 1, from: null, to: null, pitch: 0, load: 0 };
    });
    var stair = null, sway = 0;
    var weight = 0, hipAt = 0, started = false, last = 1;
    var px = 0, pz = 0, vx = 0, vz = 0, keep = null;
    var api = { active: false, feet: feet, step: step, reset: reset };

    function reset() { weight = sway = vx = vz = 0; started = false; api.active = false; }

    /* where a shoe belongs: beside the middle, a little the way he goes */
    function home(i, x, z, yaw, lead) {
      var side = legs[i].side * Math.max(0.09, Math.abs(legs[i].homeX) * size);
      return {
        x: x + side * Math.cos(yaw) + vx * lead,
        z: z - side * Math.sin(yaw) + vz * lead
      };
    }

    // The ankle sits just behind the centre of the sole. Leave room
    // for the toes at the next riser, whichever way the player faces.
    function tread(spot, yaw) {
      var x = spot.x - stair.x, z = spot.z - stair.z;
      var along = x * stair.dx + z * stair.dz;
      var across = clamp(z * stair.dx - x * stair.dz, 0.1 - stair.half, stair.half - 0.1);
      var index = clamp(Math.floor(along / stair.run) + 1, 0, stair.steps);
      var face = -Math.sin(yaw) * stair.dx - Math.cos(yaw) * stair.dz;
      if (!index) along = Math.min(along, -0.13);
      else if (index === stair.steps) along = Math.max(along, (index - 0.5) * stair.run);
      else along = (index - 0.5) * stair.run - 0.035 * face;
      spot.x = stair.x + along * stair.dx - across * stair.dz;
      spot.z = stair.z + along * stair.dz + across * stair.dx;
      spot.y = stair.height ? stair.height(index) : stair.base + index * stair.rise;
      return spot;
    }

    /* a sole rests on the highest of what is under it, but not on the bed
       it only touches with a toe from the floor */
    function rest(x, z, yaw, surface) {
      var fx = -Math.sin(yaw) * SHOE, fz = -Math.cos(yaw) * SHOE;
      var mid = surface(x, z), y = mid;
      [surface(x + fx, z + fz), surface(x - fx * 0.6, z - fz * 0.6)].forEach(function (end) {
        if (end - mid < 0.2) y = Math.max(y, end);
      });
      return y;
    }

    function clear(spot, yaw) {
      if (keep) keep(spot, -Math.sin(yaw) * SHOE, -Math.cos(yaw) * SHOE);
    }

    /* a whole sole on one level, not across the edge of the mattress */
    function footing(spot, yaw, surface) {
      if (stair) return tread(spot, yaw);
      var fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      var way = vx * fx + vz * fz < -0.05 ? -1 : 1;
      for (var i = 0; i < 3; i++) {
        var toe = surface(spot.x + fx * SHOE, spot.z + fz * SHOE);
        var heel = surface(spot.x - fx * SHOE * 0.6, spot.z - fz * SHOE * 0.6);
        if (Math.abs(toe - heel) < 0.1) break;
        spot.x += fx * way * 0.09;
        spot.z += fz * way * 0.09;
      }
      clear(spot, yaw);
      spot.y = rest(spot.x, spot.z, yaw, surface);
      return spot;
    }

    function plan(dt, x, z, yaw, surface) {
      var speed = Math.hypot(vx, vz);
      var duration = stair ? stairSwing(stair, speed) : clamp(0.28 / Math.max(speed, 0.1), 0.19, SWING);
      var swinging = feet[0].t < 1 || feet[1].t < 1;
      var far = feet.map(function (f, i) {
        var h = home(i, x, z, yaw, 0);
        return Math.hypot(f.x - h.x, f.z - h.z) + Math.abs(wrap(yaw - f.yaw)) * 0.15;
      });

      /* where shoe i comes down, `lead` seconds further along his way */
      function landing(i, lead) {
        // At a run, no further ahead than a leg reaches.
        if (!stair) lead = Math.min(lead, 0.3 / Math.max(speed, 0.1));
        var dest = footing(home(i, x, z, yaw, lead), yaw, surface);
        // On a steep edge the horizontal search may pick the far lip.
        // Land closer instead of stretching the leg across the obstacle.
        if (!stair && Math.hypot(dest.x - x, dest.z - z) > 0.39) {
          dest = home(i, x, z, yaw, 0);
          clear(dest, yaw);
          dest.y = rest(dest.x, dest.z, yaw, surface);
        }
        return dest;
      }

      function lift(i, time) {
        var f = feet[i], lead = stair ? duration * 0.95 : duration * 0.72;
        var dest = landing(i, lead);
        if (f.t >= 1 && Math.hypot(dest.x - f.x, dest.z - f.z) < 0.045 &&
            Math.abs(wrap(yaw - f.yaw)) < 0.3 && Math.abs(dest.y - f.y) < LEVEL) return false;
        f.t = 0;
        f.duration = time;
        f.from = { x: f.x, y: f.y, z: f.z, yaw: f.yaw };
        f.to = dest;
        last = i;
        return true;
      }

      if (!swinging) {
        var next = 1 - last;
        if (far[last] > far[next] + 0.09) next = last;
        var threshold = stair ? stair.run * 0.54 : speed > 0.15 ? 0.135 : 0.09;
        if (far[next] > threshold && !lift(next, duration) && far[1 - next] > threshold) {
          lift(1 - next, duration);
        }
      }
      feet.forEach(function (f, i) {
        if (f.t >= 1) {
          if (!stair) f.y = rest(f.x, f.z, f.yaw, surface);
          f.load = 1;
          return;
        }
        if (stair) {
          // Release the old destination on a reversal. Start from the
          // current shoe pose so no foot jumps back to its take-off tread.
          var h = home(i, x, z, yaw, 0);
          var dx = f.to.x - h.x, dz = f.to.z - h.z;
          if (f.t > 0 && (dx * vx + dz * vz < -0.09 || Math.hypot(dx, dz) > 0.41 ||
              Math.abs(wrap(yaw - f.from.yaw)) > 1.1)) lift(i, 0.18);
        } else {
          // The landing place goes along with him. Lifting the shoe afresh
          // each time he ran past it would keep it in the air for good.
          f.to = landing(i, duration * 0.72 * (1 - f.t));
        }
        var support = far[1 - i];
        var rate = 1 + clamp((support - 0.22) * 8, 0, 1.5);
        f.t = Math.min(1, f.t + dt * rate / f.duration);
        var up = f.to.y - f.from.y, t = f.t;
        var along = up > LEVEL ? smooth(0.23, 1, t) : up < -LEVEL ? smooth(0, 0.77, t) : smooth(0, 1, t);
        var rise = up > LEVEL ? smooth(0, 0.54, t) : up < -LEVEL ? smooth(0.46, 1, t) : t;
        f.x = mix(f.from.x, f.to.x, along);
        f.z = mix(f.from.z, f.to.z, along);
        var arc = stair ? 0.075 : up > LEVEL ? 0.11 : up < -LEVEL ? 0.18 : 0.07;
        f.y = mix(f.from.y, f.to.y, rise) + arc * Math.sin(Math.PI * t);
        f.yaw = f.from.yaw + wrap(yaw - f.from.yaw) * along;
        f.load = f.t >= 1 ? 1 : 0;
      });
    }

    /* the ankle in rig space with the sole tilted about ball or heel */
    function ankle(leg, f, pitch, x, y, z, yaw) {
      var h = leg.sole.height, at = pitch < 0 ? leg.sole.ball : leg.sole.heel;
      var pc = Math.cos(pitch), ps = Math.sin(pitch);
      var up = -h + h * pc + at * ps, back = at + h * ps - at * pc;
      var wx = f.x - x + back * Math.sin(f.yaw) * size, wz = f.z - z + back * Math.cos(f.yaw) * size;
      var sin = Math.sin(yaw), cos = Math.cos(yaw);
      return {
        x: (wx * cos - wz * sin - midX) / size,
        y: (f.y - y) / size + floor + h + up,
        z: (wx * sin + wz * cos - midZ) / size
      };
    }

    /* two bones from the hip to the ankle, the knee toward the toes */
    function bend(leg, to, turn, pitch) {
      var dx = to.x - leg.hip.position.x, dy = to.y - leg.hip.position.y, dz = to.z - leg.hip.position.z;
      var c = Math.cos(turn), s = Math.sin(turn);
      var x = dx * c - dz * s, z = dx * s + dz * c;
      var down = Math.sqrt(Math.max(0.0025, x * x + dy * dy - leg.outX * leg.outX));
      /* a knee drawn right up has the ankle level with the hip */
      if (dy > -0.05) down = 0.05;
      var roll = clamp(Math.atan2(x, Math.max(0.15, -dy)) - Math.atan2(leg.outX, Math.max(0.15, down)), -0.35, 0.35);
      var d = RC.gait.reachDistance(leg, Math.hypot(down, z)), aim = Math.atan2(-z, down);
      var a = leg.a, b = leg.b;
      var thigh = aim + Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1)) - leg.thigh;
      var shin = aim - Math.acos(clamp((b * b + d * d - a * a) / (2 * b * d), -1, 1)) - leg.shin;
      thigh = clamp(thigh, -0.78, 1.92);
      leg.hip.rotation.set(thigh, turn, roll);
      var r = clamp(shin - thigh, -2.37, -0.04);
      leg.knee.rotation.x = r;
      leg.knee.position.set(leg.kneeX, leg.kneeY + leg.hinge * Math.sin(r), leg.kneeZ + leg.hinge * (1 - Math.cos(r)));
      leg.foot.rotation.set(clamp(pitch - thigh - r, -1, 0.9), 0, -roll);
    }

    function pose(dt, x, y, z, yaw) {
      /* The hips go by the lower shoe, and rise or sink with a shoe on its
         way to another level, but stay well above the higher one. */
      var low = Infinity, high = -Infinity;
      feet.forEach(function (f) {
        low = Math.min(low, f.t >= 1 ? f.y : mix(f.from.y, f.to.y, smooth(0.1, 0.8, f.t)));
        high = Math.max(high, f.y);
      });
      var want = Math.min(low + stand * 1.1, Math.max(low + stand * 0.96, high + stand * 0.55));
      var support = feet[1].load - feet[0].load;
      sway += (support * 0.035 / size - sway) * (1 - Math.exp(-15 * dt));
      // Fit the pelvis to the reach of each supporting leg. A little
      // reserve leaves the loaded knee flexed instead of locking it.
      feet.forEach(function (f, i) {
        if (!f.load) return;
        var leg = legs[i], h = home(i, x, z, yaw, 0);
        var flat = Math.hypot(f.x - h.x, f.z - h.z);
        var reach = leg.reach * size;
        var shorten = reach - Math.sqrt(Math.max(0, reach * reach - flat * flat));
        want = Math.min(want, f.y + stand - Math.min(0.16, shorten + 0.025));
      });
      hipAt += (want - hipAt) * (1 - Math.exp(-14 * dt));
      var drop = (hipAt - y) / size - (hipY - floor);

      /* what the walk has put there, to blend from */
      var was = legs.map(function (leg) {
        return [leg.hip.rotation.x, leg.hip.rotation.y, leg.hip.rotation.z, leg.knee.rotation.x,
          leg.knee.position.y, leg.knee.position.z, leg.foot.rotation.x, leg.foot.rotation.z,
          leg.hip.position.x, leg.hip.position.y, leg.hip.position.z];
      });
      var spineWas = spine.position.y;

      legs.forEach(function (leg, i) {
        var f = feet[i];
        leg.hip.position.set(leg.hipX + sway, hipY + drop, leg.hipZ);
        var pitch = f.t < 1 ? (stair ? 0.16 : -0.35) * Math.sin(Math.PI * f.t) : 0;
        /* left below and behind, the heel comes up to push off */
        if (f.t >= 1) {
          var lo = -1.0, hi = 0;
          var short = function (p) {
            var a = ankle(leg, f, p, x, y, z, yaw);
            return Math.hypot(a.x - leg.hip.position.x - leg.outX, a.y - leg.hip.position.y, a.z - leg.hipZ) > leg.reach;
          };
          if (short(0)) {
            for (var n = 0; n < 7; n++) {
              var half = (lo + hi) / 2;
              if (short(half)) hi = half; else lo = half;
            }
            pitch = lo;
          }
        }
        f.pitch += (pitch - f.pitch) * (1 - Math.exp(-25 * dt));
        bend(leg, ankle(leg, f, f.pitch, x, y, z, yaw), clamp(wrap(f.yaw - yaw), -0.58, 0.58), f.pitch);
      });
      spine.position.x = mix(spine.position.x, sway, weight);
      spine.position.y = hipY + drop;

      legs.forEach(function (leg, i) {
        var w = was[i], k = weight;
        leg.hip.rotation.x = mix(w[0], leg.hip.rotation.x, k);
        leg.hip.rotation.y = mix(w[1], leg.hip.rotation.y, k);
        leg.hip.rotation.z = mix(w[2], leg.hip.rotation.z, k);
        leg.knee.rotation.x = mix(w[3], leg.knee.rotation.x, k);
        leg.knee.position.y = mix(w[4], leg.knee.position.y, k);
        leg.knee.position.z = mix(w[5], leg.knee.position.z, k);
        leg.foot.rotation.x = mix(w[6], leg.foot.rotation.x, k);
        leg.foot.rotation.z = mix(w[7], leg.foot.rotation.z, k);
        leg.hip.position.x = mix(w[8], leg.hip.position.x, k);
        leg.hip.position.y = mix(w[9], leg.hip.position.y, k);
        leg.hip.position.z = mix(w[10], leg.hip.position.z, k);
      });
      spine.position.y = mix(spineWas, spine.position.y, weight);
    }

    function step(dt, x, y, z, yaw, surface, clearOf, flight) {
      if (!(dt > 0)) return;
      keep = clearOf;
      stair = flight;
      if (Math.hypot(x - px, z - pz) > 1.5) { reset(); vx = vz = 0; px = x; pz = z; }
      // A direction change should not keep projecting a step in the
      // previous direction for the lifetime of the velocity filter.
      if ((x - px) * vx + (z - pz) * vz < 0) vx = vz = 0;
      var k = 1 - Math.exp(-12 * dt);
      vx += ((x - px) / dt - vx) * k;
      vz += ((z - pz) / dt - vz) * k;
      px = x; pz = z;

      /* needed when a shoe, or the ground just ahead, is on another level */
      var fx = -Math.sin(yaw), fz = -Math.cos(yaw), speed = Math.hypot(vx, vz);
      var ahead = speed > 0.1 ? 0.4 / speed : 0;
      var levels = [surface(x, z), surface(x + vx * ahead, z + vz * ahead),
        surface(x + fx * SHOE, z + fz * SHOE)];
      if (started) feet.forEach(function (f) { levels.push(surface(f.x, f.z)); });
      else legs.forEach(function (leg) { levels.push(surface(leg.x, leg.z)); });
      var uneven = !!stair || Math.max.apply(null, levels) - Math.min.apply(null, levels) > LEVEL ||
        Math.abs(levels[0] - y) > LEVEL;

      weight = clamp(weight + (uneven ? dt / 0.18 : -dt / 0.25), 0, 1);
      if (!uneven && weight === 0) { started = false; api.active = false; return; }
      if (!started) {
        /* take the shoes over from where the walk has them */
        legs.forEach(function (leg, i) {
          var f = feet[i];
          f.x = leg.x; f.z = leg.z; f.yaw = leg.yaw;
          clear(f, f.yaw);
          if (stair) tread(f, f.yaw);
          else f.y = rest(f.x, f.z, f.yaw, surface);
          f.t = 1; f.pitch = 0;
        });
        hipAt = Math.min(feet[0].y, feet[1].y) + stand * 0.97;
        started = true;
      }
      api.active = true;
      plan(dt, x, z, yaw, surface);
      pose(dt, x, y, z, yaw);
    }

    return api;
  }

  return { make: make, stairSpeed: stairSpeed, stairSwing: stairSwing };
})();
