/* Real Car — how people walk: feet that stay where they are put.
 *
 * RC.gait.make(rig, root) -> walk for a figure skinned by
 * RC.models.characters.skin. The caller moves the figure as it likes; the
 * walk (one for each rig) only looks how far the ground has gone by and which way:
 *   walk.step(dt, x, y, z, yaw, ground)   place and heading of the figure this
 *                  frame, y under its feet; ground(x, z) is optional and
 *                  gives the height where a foot comes down. Sets every
 *                  bone, so whoever lays an aiming arm over it starts from a
 *                  clean pose each frame
 *   walk.fade(k)   for a fall: keeps the part k of what the walk has bent
 *                  besides the forward swing of hips, arms and spine
 *   walk.rest()    all of it straight at once, before another pose. The next
 *                  step starts from standing
 *   walk.feet      two of { x, z, yaw, down }, where the soles are
 *   walk.landed    how many times a foot has come down
 *
 * A foot on the ground keeps its place in the world while the body passes
 * over it, then swings to where the body will need it next. The leg is bent
 * to reach it, heel first and off the toes, and the knee only bends back.
 * Forward, backward, sideways and turning on the spot are the same thing.
 * Sizes are in metres of the rig; figures face -Z. */
window.RC = window.RC || {};
RC.gait = (function () {
  'use strict';

  var HIP_TURN = 0.6;       /* rad the hips turn into a sideways step at most */
  var FOOT_TURN = 0.75;     /* rad between a foot and the body at most */
  var HIP_TWIST = 0.45;     /* rad a thigh turns in its socket at most */
  var APART = 0.14;         /* m, the least between the ankles, side to side */
  var STILL = 0.12;         /* m/s, below this he stands */
  var JUMP = 1.5;           /* m in one frame: he was put somewhere else */

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function mix(a, b, k) { return a + (b - a) * k; }
  function smooth(a, b, x) {
    var t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function wrap(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

  function reachDistance(leg, distance) {
    return clamp(distance, 0.4 * leg.reach, leg.reach);
  }

  function make(rig, root) {
    if (!rig || !rig.footL || !rig.footR) return null;
    if (rig.gait) return rig.gait;
    var pivot = rig.legL.parent, spine = rig.spine;
    root.updateMatrixWorld(true);
    var into = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(pivot.matrixWorld);
    var size = into.getMaxScaleOnAxis() * root.scale.x;      /* world metres per rig metre */
    var midX = into.elements[12] * root.scale.x, midZ = into.elements[14] * root.scale.x;

    var hipY = spine.position.y;
    var legs = [['legL', 'kneeL', 'footL', 'armL', 'elbowL', -1], ['legR', 'kneeR', 'footR', 'armR', 'elbowR', 1]]
      .map(function (n) {
        var hip = rig[n[0]], knee = rig[n[1]], foot = rig[n[2]];
        var ky = knee.position.y, kz = knee.position.z, fy = foot.position.y, fz = foot.position.z;
        /* The knee bone sits behind the line from hip to ankle: hinged there
           the leg would never look straight. The walk turns the shin about
           the place on that line instead, hinge metres along z. */
        var hinge = (kz + fz) * ky / (ky + fy) - kz;
        kz += hinge;
        fz -= hinge;
        hip.rotation.order = 'YZX';
        return {
          side: n[5], hip: hip, knee: knee, foot: foot, arm: rig[n[3]], elbow: rig[n[4]],
          hipX: hip.position.x, hipZ: hip.position.z,
          a: Math.hypot(ky, kz), b: Math.hypot(fy, fz),
          thigh: Math.atan2(-kz, -ky), shin: Math.atan2(-fz, -fy),
          outX: knee.position.x + foot.position.x,
          homeX: hip.position.x + knee.position.x + foot.position.x,
          homeZ: hip.position.z + kz + fz,
          reach: Math.hypot(ky + fy, kz + fz) * 0.998,
          hinge: hinge, kneeX: knee.position.x, kneeY: knee.position.y, kneeZ: knee.position.z,
          sole: foot.userData.sole,       /* { height, heel, ball } from the ankle */
          /* in the world: */
          x: 0, z: 0, y: 0, yaw: 0, down: true, p: 0, p0: 0, from: null, pitch: 0, lift: 0,
          ax: 0, ay: 0, az: 0
        };
      });
    var floor = hipY - (legs[0].hip.position.y - hipY) + legs[0].knee.position.y +
      legs[0].foot.position.y - legs[0].sole.height;
    var legLength = hipY - floor;

    var ready = false, active = false, phase = 0;
    var px = 0, pz = 0, pyaw = 0, vx = 0, vz = 0, spin = 0, push = 0, hipYaw = 0;
    var drop = 0, run = 0, sprint = 0, go = 0, ahead = 1, lead = 0, loose = [0.1, 0.1];
    var walk = { feet: legs, landed: 0 };

    function home(leg, x, z, yaw, narrow, out) {
      var hx = leg.homeX * (1 - 0.4 * narrow) * size + midX, hz = leg.homeZ * size + midZ;
      var c = Math.cos(yaw), s = Math.sin(yaw);
      out.x = x + hx * c + hz * s;
      out.z = z - hx * s + hz * c;
      return out;
    }

    function stand(x, y, z, yaw) {
      legs.forEach(function (leg) {
        home(leg, x, z, yaw, 0, leg);
        leg.y = y;
        leg.yaw = yaw;
        leg.down = true;
        leg.pitch = leg.lift = 0;
      });
      px = x; pz = z; pyaw = yaw;
      vx = vz = spin = push = hipYaw = drop = run = sprint = go = lead = 0;
      loose[0] = loose[1] = 0.1;
      ready = true;
      active = false;
    }

    /* how the sole is tilted while it stands: toes up at the landing, off
       the toes at the end; backward it comes down on the toes */
    function roll(q) {
      var f = Math.max(0, ahead) * go, b = Math.max(0, -ahead) * go, s = go - f - b;
      return f * (mix(0.24, 0.06, run) * (1 - smooth(0, 0.19, q)) - mix(0.67, 0.88, run) * smooth(0.52, 1, q)) +
        b * (0.18 * smooth(0.7, 1, q) - 0.38 * (1 - smooth(0, 0.3, q))) -
        s * 0.25 * smooth(0.6, 1, q);
    }

    var spot = { x: 0, z: 0 };

    walk.step = function (dt, x, y, z, yaw, ground, injury) {
      if (!(dt > 0)) return;
      if (!ready || Math.hypot(x - px, z - pz) > JUMP) stand(x, y, z, yaw);
      var k = 1 - Math.exp(-14 * dt), wasAhead = -vx * Math.sin(yaw) - vz * Math.cos(yaw);
      var travel = Math.hypot(x - px, z - pz);
      vx += ((x - px) / dt - vx) * k;
      vz += ((z - pz) / dt - vz) * k;
      spin += (clamp(wrap(yaw - pyaw) / dt, -12, 12) - spin) * k;
      px = x; pz = z; pyaw = yaw;

      var sin = Math.sin(yaw), cos = Math.cos(yaw);
      var speed = Math.hypot(vx, vz), vf = -vx * sin - vz * cos, vr = vx * cos - vz * sin;
      push += (clamp((vf - wasAhead) / dt, -8, 8) - push) * (1 - Math.exp(-7 * dt));
      var pace = Math.hypot(speed, spin * 0.25), moving = pace > STILL;
      var way = speed > 0.05 ? vf / speed : ahead;
      ahead += (way - ahead) * k;
      go += ((moving ? Math.min(1, speed / 0.9) : 0) - go) * k;
      run += (smooth(1.9, 3.1, speed) - run) * (1 - Math.exp(-8 * dt));
      /* flat out, above a jog: he throws himself into it */
      sprint += (smooth(3.1, 4.2, speed) - sprint) * (1 - Math.exp(-6 * dt));

      /* sideways the hips turn along, forward or backward, the chest does not */
      var side = 0;
      if (speed > 0.25) {
        side = -Math.atan2(vr, vf);
        if (Math.abs(side) > (Math.abs(hipYaw) > 0.1 && hipYaw * side < 0 ? 1.4 : 1.75)) side = wrap(side + Math.PI);
        side = clamp(side, -HIP_TURN, HIP_TURN) * Math.min(1, speed / 0.8);
      }
      hipYaw += (side - hipYaw) * (1 - Math.exp(-9 * dt));

      /* one cycle is two steps; sideways they are short and quick, for the
         one foot only closes up to the other */
      var across = speed > 0.05 ? Math.abs(Math.sin(Math.atan2(vr, vf) + hipYaw)) : 0;
      var stride = mix(0.99, 1.04, run) * Math.sqrt(pace * legLength * size / 0.8) * (1 - 0.22 * (1 - ahead * ahead) - (ahead < 0 ? 0.2 : 0)) *
        (1 - 0.4 * across);
      /* Advance by actual travel, including the arc of a pivot. Keep a
         minimum cadence for short shuffles and finish a step on stopping. */
      var distance = Math.hypot(travel, spin * dt * 0.25);
      var rate = moving ? clamp(distance / (dt * Math.max(stride, 0.1)), 0.8, 2.7 + 0.8 * across) : active ? 1.55 : 0;
      var duty = mix(0.57, 0.32, run);
      if (moving && !active) {
        /* the foot on the side he goes or turns to starts */
        var first = Math.abs(vr) > Math.abs(vf) ? vr > 0 : Math.abs(spin * 0.25) > speed ? spin < 0 : legs[1].p0 < legs[0].p0;
        phase = duty + (first ? 0.5 : 0) + 1;
        active = true;
      } else phase += rate * dt;

      var narrow = go * Math.abs(ahead) * (1 - 0.3 * run), away = false;
      var lc = Math.cos(yaw + hipYaw), ls = Math.sin(yaw + hipYaw);
      legs.forEach(function (leg, i) {
        var other = legs[1 - i], was = leg.p;
        var stance = injury ? duty - leg.side * injury.side * injury.limp * 0.105 : duty;
        leg.p = (phase + (i ? 0.5 : 0)) % 1;
        if (leg.down) {
          home(leg, x, z, yaw, narrow, spot);
          var off = Math.hypot(leg.x - spot.x, leg.z - spot.z), turned = Math.abs(wrap(leg.yaw - yaw - hipYaw));
          var need = moving || off > 0.04 || turned > 0.12;
          if (need && !moving) away = true;
          var due = leg.p >= stance && need;
          /* left too far behind, or twisted: do not drag it, though both
             be off the ground for a moment */
          if (active && (off > 0.75 * legLength * size || other.down && turned > 0.7)) due = true;
          if (due) {
            leg.down = false;
            leg.p0 = Math.min(leg.p, 0.75);
            leg.t = 0;
            leg.from = { x: leg.x, y: leg.y, z: leg.z, yaw: leg.yaw, pitch: leg.pitch };
          }
        }
        if (!leg.down) {
          away = true;
          leg.t += rate * dt / (1 - leg.p0);
          var u = Math.min(1, leg.t), left = (1 - u) * (1 - leg.p0) / Math.max(rate, 0.1);
          /* where the body will be when it lands, and rather less than half
             a step ahead of that: behind him the lifted heel makes the leg longer */
          var on = left + mix(0.43, 0.42, run) * stance / Math.max(rate, 0.1), far = speed * (on - left);
          if (far > 0.5 * legLength * size) on = left + 0.5 * legLength * size / speed;
          var toYaw = yaw + clamp(spin * on, -0.6, 0.6) + hipYaw;
          home(leg, x + vx * on, z + vz * on, toYaw, narrow, spot);
          var e = u * u * (3 - 2 * u), f = leg.from;
          leg.x = mix(f.x, spot.x, e);
          leg.z = mix(f.z, spot.z, e);
          var toY = ground ? ground(spot.x, spot.z) : y;
          leg.y = mix(f.y, toY, smooth(0.1, 0.7, u));
          leg.yaw = f.yaw + wrap(toYaw - f.yaw) * e;
          /* Fold the shin first. Bring the shoe level as it passes the
             other foot, then let the heel lead the last few centimetres. */
          var forward = Math.max(0, ahead) * go;
          var fold = Math.sin(Math.PI * Math.min(1, u / 0.64));
          leg.pitch = mix(f.pitch, roll(0), smooth(0.12, 0.86, u)) -
            mix(0.16, 0.47, run) * forward * fold;
          leg.lift = (0.032 + 0.03 * go + 0.16 * run * forward) * Math.sin(Math.PI * Math.pow(u, 0.74));
          apart(leg, other, lc, ls);
          if (u >= 1) {
            leg.down = true;
            leg.lift = 0;
            walk.landed++;
          }
        } else {
          leg.lift = 0;
          var tilt = roll(clamp(leg.p / stance, 0, 1));
          leg.pitch += (tilt - leg.pitch) * (1 - Math.exp(-30 * dt));
          /* turned further than a leg goes: the sole swivels on its ball */
          var twisted = wrap(leg.yaw - yaw - hipYaw);
          if (Math.abs(twisted) > FOOT_TURN) leg.yaw -= twisted - clamp(twisted, -FOOT_TURN, FOOT_TURN);
        }
      });
      if (!moving && !away) active = false;

      /* ---- the body over the feet ---- */
      var beat = Math.PI * 2 * (phase - duty / 2);         /* 0: the left foot is under him */
      var support = Math.cos(beat + 0.16) * go;
      var sway = -support * mix(0.035, 0.012, run);
      var twist = Math.sin(beat + 0.12) * mix(0.14, 0.17, run) * go * ahead;     /* the hip of the swinging leg goes along */
      var list = support * mix(0.009, 0.006, run);
      /* Compress under the new load and rise over a planted foot.
         At a run the high point moves to the flight between steps. */
      var bob = Math.cos(2 * beat - 0.4);
      var want = -0.008 + go * (mix(-0.024, -0.04, run) + bob * mix(0.022, -0.032, run));
      /* pulling up, the knees take his weight */
      var brake = clamp(-push, 0, 6);
      want -= 0.008 * brake;
      if (injury) {
        sway += injury.shift;
        want -= injury.drop;
      }
      var limit = Infinity;
      var turn = hipYaw + twist, tc = Math.cos(turn), ts = Math.sin(turn);
      legs.forEach(function (leg) {
        leg.hx = leg.hipX * tc + leg.hipZ * ts + sway;
        leg.hz = -leg.hipX * ts + leg.hipZ * tc;
        leg.hy = -leg.side * list;
        /* Keep the injured heel light even during its short stance. */
        if (injury && leg.down && leg.side === injury.side) {
          leg.pitch += (Math.min(leg.pitch, -0.38 * injury.limp) - leg.pitch) * (1 - Math.exp(-25 * dt));
          leg.hy -= 0.035 * injury.limp;
        }
        var high = ankle(leg, leg.pitch);
        /* left behind, the heel comes up as far as the hip needs */
        if (leg.down && high < want && leg.az > leg.hz && ahead > 0) {
          var least = Math.min(leg.pitch, 0), most = -1.1;
          for (var n = 0; n < 7; n++) {
            var half = (least + most) / 2;
            if (ankle(leg, half) < want) least = half; else most = half;
          }
          leg.pitch = most;
          high = ankle(leg, most);
        }
        /* a foot in the air holds nobody down until it has to land */
        if (!leg.down) high = leg.t < 0.5 ? Infinity : high + 0.25 * Math.sin(Math.PI * Math.min(1, leg.t));
        limit = Math.min(limit, high);
      });

      /* Where the ankle is with the sole tilted about ball or heel, and how
         high above its place at rest the hip can be with it. */
      function ankle(leg, pitch) {
        var h = leg.sole.height, at = pitch < 0 ? leg.sole.ball : leg.sole.heel;
        var pc = Math.cos(pitch), ps = Math.sin(pitch);
        var up = -h + h * pc + at * ps, back = at + h * ps - at * pc;
        if (pitch < 0 && leg.sole.roll) {
          var t = Math.min(-pitch / leg.sole.step, leg.sole.roll.length - 1.001), i = Math.floor(t);
          up = mix(leg.sole.lift[i], leg.sole.lift[i + 1], t - i);
          back = mix(leg.sole.roll[i], leg.sole.roll[i + 1], t - i);
        }
        var fy = leg.yaw;
        var wx = leg.x - x + back * Math.sin(fy) * size, wz = leg.z - z + back * Math.cos(fy) * size;
        leg.ax = (wx * cos - wz * sin - midX) / size;
        leg.az = (wx * sin + wz * cos - midZ) / size;
        leg.ay = (leg.y - y) / size + floor + h + up + leg.lift;
        if (injury) injury.ankle(leg, go);
        var flat = Math.hypot(leg.ax - leg.hx - leg.outX, leg.az - leg.hz);
        return leg.ay + Math.sqrt(Math.max(0.01, leg.reach * leg.reach - flat * flat)) - leg.hy - hipY;
      }
      drop += (Math.min(want, limit) - drop) * (1 - Math.exp(-22 * dt));
      drop = clamp(Math.min(drop, limit), -0.22, 0.03);

      legs.forEach(function (leg) {
        leg.hip.position.set(leg.hx, hipY + drop + leg.hy, leg.hz);
        bend(leg, turn + clamp(wrap(leg.yaw - yaw - turn), -HIP_TWIST, HIP_TWIST), wrap(leg.yaw - yaw));
      });
      spine.position.set(sway, hipY + drop, 0);
      var lean = 0.018 * vf + 0.012 * clamp(push, -6, 6) - 0.012 * brake + 0.13 * sprint * Math.max(0, ahead);
      /* head and shoulders go into a turn ahead of the hips */
      lead += (clamp(spin * 0.07, -0.4, 0.4) - lead) * (1 - Math.exp(-10 * dt));
      spine.rotation.set(-lean, lead - twist * 0.82, clamp(vf * spin * 0.02, -0.12, 0.12) -
        clamp(vr * 0.018, -0.07, 0.07) + support * mix(0.019, 0.009, run));

      /* arms against the legs, from the shoulder, bent when he runs */
      var swing = Math.sin(beat - 0.18) * (mix(0.4, 0.58, run) + 0.32 * sprint) * go * (ahead < 0 ? ahead * 0.6 : ahead);
      legs.forEach(function (leg, i) {
        var s = swing * leg.side * -1;
        var reach = -leg.side * Math.sin(beat - 0.48) * go * ahead;
        leg.arm.rotation.set(s + lean * 0.8 - 0.14 * go, 0,
          leg.side * go * (0.06 + 0.04 * run - 0.025 * reach));
        /* the forearm trails the upper arm, and swings on as he stops */
        loose[i] += (mix(0.1 + 0.19 * go, 1.15, run) + 0.3 * sprint +
          reach * (mix(0.19, 0.27, run) + 0.17 * sprint) - loose[i]) * (1 - Math.exp(-16 * dt));
        leg.elbow.rotation.set(loose[i], 0, 0);
      });
    };

    /* A lifted foot goes round the other, never through it: it stays on its
       own side of a line along the hips. */
    function apart(leg, other, c, s) {
      var short = APART * size - leg.side * ((leg.x - other.x) * c - (leg.z - other.z) * s);
      if (short <= 0) return;
      leg.x += leg.side * short * c;
      leg.z -= leg.side * short * s;
    }

    /* Two bones from the hip to the ankle, the knee toward the toes: yaw
       is where the knee points, toes where the sole does. */
    function bend(leg, yaw, toes) {
      var dx = leg.ax - leg.hip.position.x, dy = leg.ay - leg.hip.position.y, dz = leg.az - leg.hip.position.z;
      var c = Math.cos(yaw), s = Math.sin(yaw);
      var x = dx * c - dz * s, z = dx * s + dz * c;
      var down = Math.sqrt(Math.max(0.0025, x * x + dy * dy - leg.outX * leg.outX));
      var roll = Math.atan2(x, -dy) - Math.atan2(leg.outX, down);
      var d = reachDistance(leg, Math.hypot(down, z)), to = Math.atan2(-z, down);
      var a = leg.a, b = leg.b;
      var thigh = to + Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1)) - leg.thigh;
      var shin = to - Math.acos(clamp((b * b + d * d - a * a) / (2 * b * d), -1, 1)) - leg.shin;
      leg.hip.rotation.set(thigh, yaw, roll);
      leg.knee.rotation.x = Math.min(0, shin - thigh);
      var r = leg.knee.rotation.x;
      leg.knee.position.set(leg.kneeX, leg.kneeY + leg.hinge * Math.sin(r), leg.kneeZ + leg.hinge * (1 - Math.cos(r)));
      /* the ankle gives the rest of the way to where the sole lies */
      leg.foot.rotation.order = 'YXZ';
      leg.foot.rotation.set(clamp(leg.pitch - thigh - leg.knee.rotation.x, -1, 0.7),
        clamp(wrap(toes - yaw), -0.4, 0.4), -roll);
    }

    walk.fade = function (k) {
      legs.forEach(function (leg) {
        leg.hip.position.x = mix(leg.hipX, leg.hip.position.x, k);
        leg.hip.position.y = mix(hipY, leg.hip.position.y, k);
        leg.hip.position.z = mix(leg.hipZ, leg.hip.position.z, k);
        leg.hip.rotation.y *= k; leg.hip.rotation.z *= k;
        leg.knee.rotation.x *= k;
        leg.knee.position.y = mix(leg.kneeY, leg.knee.position.y, k);
        leg.knee.position.z = mix(leg.kneeZ, leg.knee.position.z, k);
        leg.foot.rotation.x *= k; leg.foot.rotation.y *= k; leg.foot.rotation.z *= k;
        leg.arm.rotation.y *= k; leg.arm.rotation.z *= k;
        leg.elbow.rotation.x *= k;
      });
      spine.position.x *= k;
      spine.position.y = mix(hipY, spine.position.y, k);
      spine.rotation.y *= k; spine.rotation.z *= k;
      ready = false;
    };
    walk.rest = function () {
      if (!ready) return;
      walk.fade(0);
      legs.forEach(function (leg) { leg.hip.rotation.x = leg.arm.rotation.x = 0; });
      spine.rotation.x = 0;
    };
    rig.gait = walk;
    return walk;
  }

  return { make: make, reachDistance: reachDistance };
})();
