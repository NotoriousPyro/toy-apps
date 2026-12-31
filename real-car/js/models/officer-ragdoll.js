/* Real Car — js/models/officer-ragdoll.js: the body of an officer who holds
 * on to a car, is pulled along, stumbles or falls, and gets up again.
 *
 * RC.officerRagdoll.create(officer) -> body, or null without a skinned
 * figure. officer is a figure of RC.models.characters with the walk rig
 * (bones spine, leg-l, knee-l, arm-l, elbow-l and the same with -r).
 *
 * body.start(velocity)      takes the figure over in the pose it is in;
 *                           velocity (m/s, optional) is what it moves at
 * body.grab(object, point, across)
 *                           both hands close on a place of the object: point
 *                           and across (from the left hand to the right, 0.12 m
 *                           long along z when left out) are in the object's own
 *                           frame. Left out, it follows the side he stands on;
 *                           given, it is his left to his right: along a car
 *                           that is +z on its left side, -z on its right, or
 *                           his hands cross.
 *                           Starts the body when needed. False when the place
 *                           is out of his arms' reach
 * body.release()            opens the hands; he keeps the speed he has
 * body.update(dt, vehicles) once a frame; vehicles are the meshes he bumps
 *                           into, with userData.size. Returns body.state
 * body.shove(velocity, high, off)
 *                           adds a push (m/s) to a started body; high above 1
 *                           hits the trunk harder than the legs; off takes
 *                           him off his feet
 * body.stop()               gives the bones back in their rest pose
 * body.home                 the rest positions of the bones, in the order
 *                           spine, legs, knees, arms, elbows
 * body.state = { phase, holding, pull, speed }
 *   phase: 'idle', 'standing', 'stumbling', 'falling', 'down', 'rising'
 *   pull: N on his hands; speed: m/s over the ground
 *
 * officer.position stays on the ground under his hips and officer.rotation.y
 * is where he faces, so the code around him can go on reading both.
 *
 * How it works: sixteen points with the weight of the body parts, joined at
 * fixed lengths, with limits at the joints. Standing, he is an inverted
 * pendulum on his feet: he can only push where a foot stands, and steps to
 * where his weight is going. Nothing says when he falls: he does when no
 * step within reach of his legs would catch him. */
window.RC = window.RC || {};
RC.officerRagdoll = (function () {
  'use strict';

  var STEP = 1 / 120, ITERATIONS = 12;
  var G = 9.81;
  var GRIP = 330;              /* N one hand holds */
  var GRIP_GIVE = 1 / 30000;   /* m/N: skin, sleeve and shoulder give a little */
  var LET_GO = 2.6;            /* m/s: faster than this he stops running along */
  var REACTION = 0.3;          /* s until he does */
  var STRIDE = 0.44;           /* m ahead of his hips a step can land */
  var ASIDE = 0.3;             /* m the same sideways and back, where legs cross */
  var TOPPLE = 0.5;            /* m his weight can be off his foot before he goes down */
  var LEG_SPEED = 4.7;         /* m/s of a foot that swings */
  var FOOT = 0.09;             /* m a foot reaches around the ankle */
  var FRICTION = 0.75;

  /* kg and radius (m) of every point */
  var POINTS = {
    head: [6, 0.10], chest: [10, 0.03], shL: [10, 0.10], shR: [10, 0.10],
    hipL: [11, 0.11], hipR: [11, 0.11],
    kneeL: [5, 0.06], kneeR: [5, 0.06], ankL: [2.5, 0.07], ankR: [2.5, 0.07],
    toeL: [0.8, 0.03], toeR: [0.8, 0.03],
    elL: [2.2, 0.05], elR: [2.2, 0.05], haL: [1.2, 0.05], haR: [1.2, 0.05]
  };
  var NAMES = Object.keys(POINTS);
  var TRUNK = ['head', 'chest', 'shL', 'shR', 'hipL', 'hipR'];
  var SIDES = ['L', 'R'];
  var LEG = { kneeL: 1, kneeR: 1, ankL: 1, ankR: 1, toeL: 1, toeR: 1 };
  var UP = null;               /* made with the first body: three.js is there then */

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function vec(x, y, z) { return new THREE.Vector3(x || 0, y || 0, z || 0); }
  function flat(v) { v.y = 0; return v; }
  function limit(v, most) { return v.length() > most ? v.setLength(most) : v; }

  function create(officer, options) {
    var bone = {}, skin = null;
    officer.traverse(function (o) {
      if (o.isBone) bone[o.name] = o;
      if (o.isSkinnedMesh) skin = o;
    });
    var need = ['spine', 'leg-l', 'leg-r', 'knee-l', 'knee-r', 'arm-l', 'arm-r', 'elbow-l', 'elbow-r'];
    if (!skin || !need.every(function (n) { return bone[n]; })) return null;
    UP = UP || vec(0, 1, 0);

    var pivot = bone.spine.parent;
    var home = need.map(function (n) { return bone[n].position.clone(); });

    /* ---- the figure at rest, in its own frame: feet at y 0, facing -Z ---- */
    var rest = {};
    (function () {
      var box = skin.geometry.boundingBox || (skin.geometry.computeBoundingBox(), skin.geometry.boundingBox);
      var foot = box.min.y, top = box.max.y;
      var hips = bone.spine.position;
      rest.head = vec(0, top - 0.11, -0.01);
      SIDES.forEach(function (s) {
        var side = s === 'L' ? -1 : 1, l = s.toLowerCase();
        rest['hip' + s] = bone['leg-' + l].position.clone();
        rest['knee' + s] = rest['hip' + s].clone().add(bone['knee-' + l].position);
        var knee = rest['knee' + s];
        rest['ank' + s] = vec(knee.x + side * 0.01, foot + 0.07, 0.04);
        rest['toe' + s] = vec(knee.x + side * 0.03, foot + 0.03, -0.13);
        rest['sh' + s] = hips.clone().add(bone['arm-' + l].position);
        rest['el' + s] = rest['sh' + s].clone().add(bone['elbow-' + l].position);
        rest['ha' + s] = rest['el' + s].clone().add(vec(side * 0.015, -0.25, -0.05));
      });
      rest.chest = rest.shL.clone().add(rest.shR).multiplyScalar(0.5).add(vec(0, -0.1, -0.13));
      NAMES.forEach(function (n) { rest[n].y -= foot; });
    })();
    /* where the bones' own frame starts, seen from the ground */
    var hipHeight = rest.hipL.y;
    var legLength = rest.hipL.distanceTo(rest.kneeL) + rest.kneeL.distanceTo(rest.ankL);
    var armLength = rest.shL.distanceTo(rest.elL) + rest.elL.distanceTo(rest.haL);

    /* how far a knee rests behind the line from hip to ankle: that is straight */
    var straight = (rest.hipL.z + rest.ankL.z) / 2 - rest.kneeL.z;

    var p = {}, old = {}, w = {}, mass = {}, radius = {}, whole = 0;
    NAMES.forEach(function (n) {
      p[n] = vec();
      old[n] = vec();
      mass[n] = POINTS[n][0];
      w[n] = 1 / mass[n];
      whole += mass[n];
      radius[n] = POINTS[n][1];
    });

    /* ---- what holds the points together ---- */
    var rods = [], gaps = [];
    function rod(a, b) { rods.push([a, b, rest[a].distanceTo(rest[b])]); }
    TRUNK.forEach(function (a, i) {
      TRUNK.slice(i + 1).forEach(function (b) { rod(a, b); });
    });
    SIDES.forEach(function (s) {
      rod('hip' + s, 'knee' + s);
      rod('knee' + s, 'ank' + s);
      rod('ank' + s, 'toe' + s);
      rod('knee' + s, 'toe' + s);
      rod('sh' + s, 'el' + s);
      rod('el' + s, 'ha' + s);
      /* a knee and an elbow fold only so far */
      gaps.push(['hip' + s, 'ank' + s, legLength * 0.42], ['sh' + s, 'ha' + s, armLength * 0.38]);
      gaps.push(['ha' + s, 'chest', 0.17], ['el' + s, 'chest', 0.2]);
      gaps.push(['ha' + s, 'hip' + s, 0.14], ['ha' + s, 'head', 0.17]);
    });
    gaps.push(['kneeL', 'kneeR', 0.15], ['ankL', 'ankR', 0.15], ['haL', 'haR', 0.09]);

    var state = { phase: 'idle', holding: false, pull: 0, speed: 0 };
    var body = { state: state };
    var clock = 0, rest0 = 0, spare = 0;
    var hold = null;           /* { object, at: {L, R}, from: {L, R}, to: {L, R}, force: {L, R} } */
    var drifting = vec();      /* m/s of the trunk over the ground, evened out */
    var feet = null;           /* by side: { at, from, to, t, time } and t null while it stands */
    var boxes = [];            /* cars: { from, to, x, z, ... } */
    var facing = 0, calmed = 0, fast = 0, lastStep = 'R', rise = null;

    function mid(a, b, out) { return (out || vec()).copy(a).add(b).multiplyScalar(0.5); }
    function ground(x, z) {
      if (options && options.ground) return options.ground(x, z);
      return RC.car && RC.car.groundHeight ? RC.car.groundHeight(x, z) : 0;
    }

    /* right, up and front of the trunk */
    var right = vec(), up = vec(), front = vec();
    function axes() {
      up.copy(p.shL).add(p.shR).sub(p.hipL).sub(p.hipR).normalize();
      right.copy(p.shR).sub(p.shL).add(p.hipR).sub(p.hipL);
      right.addScaledVector(up, -right.dot(up)).normalize();
      front.crossVectors(up, right).normalize();
    }

    function center(names, points) {
      var sum = vec(), total = 0;
      names.forEach(function (n) {
        sum.addScaledVector(points[n], mass[n]);
        total += mass[n];
      });
      return sum.divideScalar(total);
    }
    function speedOf(n) { return p[n].clone().sub(old[n]).divideScalar(STEP); }
    function motion(names) {
      var sum = vec(), total = 0;
      names.forEach(function (n) {
        sum.addScaledVector(p[n], mass[n]).addScaledVector(old[n], -mass[n]);
        total += mass[n];
      });
      return sum.divideScalar(total * STEP);
    }
    /* a push of a (m/s2) on one point during this step */
    function push(n, a) { old[n].addScaledVector(a, -STEP * STEP); }
    /* a muscle: draws a point to a place, no harder than most (m/s2) */
    function muscle(n, place, base, stiff, most) {
      var a = place.clone().sub(p[n]).multiplyScalar(stiff * stiff);
      a.addScaledVector(speedOf(n).sub(base), -2 * stiff);
      push(n, limit(a, most));
    }

    /* a place given in the frame of the trunk, from the middle of the hips */
    function fromHips(x, y, z) {
      return mid(p.hipL, p.hipR).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(front, z);
    }

    /* ---- standing and stepping ---- */

    function plant() {
      feet = {};
      SIDES.forEach(function (s) {
        var at = p['ank' + s].clone();
        feet[s] = { at: at, from: at.clone(), to: at.clone(), t: null, time: 0 };
      });
    }

    /* where the hands want to go, m/s over the ground */
    function wanted() {
      var v = vec();
      if (!hold) return v;
      SIDES.forEach(function (s) { v.add(hold.to[s]).sub(hold.from[s]); });
      return flat(v.multiplyScalar(0.5 / hold.span));
    }

    function balance() {
      /* the trunk tells it: legs that swing would only confuse him */
      var com = center(TRUNK, p), v = drifting.lerp(flat(motion(TRUNK)), 0.2).clone();
      var omega = Math.sqrt(G / Math.max(0.5, com.y - ground(com.x, com.z)));
      var going = wanted(), standing = SIDES.filter(function (s) { return feet[s].t === null; });

      if (hold) {
        /* he keeps the car at arm's length and turns to it */
        var grip = mid(hold.now.L, hold.now.R);
        var off = flat(grip.clone().sub(com)), far = off.length();
        if (far > 0.05) {
          facing = Math.atan2(-off.x, -off.z);
          var drop = mid(p.shL, p.shR).y - grip.y;
          var reach = Math.sqrt(Math.max(0.06, Math.pow(armLength * 0.88, 2) - drop * drop));
          going.addScaledVector(off, clamp((far - reach + hold.bend * 0.6) * 1.8, -0.6, 0.6) / far);
        }
        fast = wanted().length() > LET_GO ? fast + STEP : 0;
        if (fast > REACTION) body.release();
      }

      /* the point his weight is falling to; he presses there with the foot
         that stands, but no further than the foot reaches */
      var lead = v.clone().sub(going).divideScalar(omega);
      var aim = flat(com.clone()).add(lead), press = aim.clone();
      if (standing.length) {
        var a = flat(feet[standing[0]].at.clone());
        if (standing.length > 1) {
          var line = flat(feet[standing[1]].at.clone()).sub(a), l2 = line.lengthSq();
          a.addScaledVector(line, l2 ? clamp(aim.clone().sub(a).dot(line) / l2, 0, 1) : 0);
        }
        press.sub(a);
        press = a.add(limit(press, FOOT));
        var shove = flat(com.clone()).sub(press).multiplyScalar(omega * omega);
        NAMES.forEach(function (n) { if (w[n]) push(n, shove); });
        var ahead0 = flat(com.clone()).sub(press).length();
        if (ahead0 > TOPPLE) return fall();
      }

      /* the legs carry him, a little lower the wider they stand */
      var hips = mid(p.hipL, p.hipR), lowest = hipHeight - 0.02;
      standing.forEach(function (s) {
        var d = Math.hypot(feet[s].at.x - p['hip' + s].x, feet[s].at.z - p['hip' + s].z);
        lowest = Math.min(lowest, Math.sqrt(Math.max(0.1, Math.pow(legLength * 0.985, 2) - d * d)) + rest.ankL.y);
      });
      var floor = ground(hips.x, hips.z), rate = (speedOf('hipL').y + speedOf('hipR').y) / 2;
      if (hips.y - floor < hipHeight * 0.72 || up.y < 0.55) return fall();
      var carry = standing.length ? clamp(G + (floor + lowest - hips.y) * 180 - rate * 24, 0, 2.4 * G) : 0;
      NAMES.forEach(function (n) { if (w[n]) push(n, vec(0, carry, 0)); });

      /* back and hips hold the trunk over the legs; it leans into the pull */
      var lean = vec(0, 1, 0).add(flat(press.clone().sub(com)).multiplyScalar(-0.35)).normalize();
      var ahead = vec(-Math.sin(facing), 0, -Math.cos(facing));
      /* and bends down to a low place */
      if (hold) lean.addScaledVector(ahead, 0.16 + clamp((mid(p.shL, p.shR).y - mid(hold.now.L, hold.now.R).y - 0.25) * 2.2, 0, 0.6) + hold.bend).normalize();
      var side = vec().crossVectors(ahead, lean).normalize();
      ahead.crossVectors(lean, side);
      var turn = new THREE.Matrix4().makeBasis(side, lean, ahead.clone().negate());
      var heart = center(TRUNK, p), still = center(TRUNK, rest), drift = motion(TRUNK);
      TRUNK.forEach(function (n) {
        muscle(n, rest[n].clone().sub(still).applyMatrix4(turn).add(heart), drift, 11, 45);
      });

      /* arms: out to the sides the more he sways */
      var sway = clamp(lead.length() * 2.2, 0, 1);
      SIDES.forEach(function (s, i) {
        if (hold) return;
        var o = i ? 1 : -1;
        muscle('ha' + s, fromHips(o * (0.27 + 0.3 * sway), 0.02 + 0.32 * sway, 0.1 + 0.22 * sway), v, 9, 40);
        muscle('el' + s, fromHips(o * (0.26 + 0.12 * sway), 0.24 + 0.08 * sway, -0.03), v, 9, 30);
      });

      step(com, v, going, omega, standing, side);
      state.phase = standing.length < 2 || v.length() > 0.25 ? 'stumbling' : 'standing';
    }

    function step(com, v, going, omega, standing, side) {
      function place(s, left) {
        var time = 0.27, reach = flat(v.clone()).multiplyScalar(time / 2)
          .addScaledVector(v.clone().sub(going), 1 / omega - time / 2 + 0.02);
        reach.addScaledVector(side, (s === 'L' ? -1 : 1) * 0.105);
        var on = reach.length() ? clamp(-(reach.x * Math.sin(facing) + reach.z * Math.cos(facing)) / reach.length(), 0, 1) : 0;
        limit(reach, ASIDE + (STRIDE - ASIDE) * on);
        var to = flat(com.clone()).addScaledVector(v, left).add(reach);
        to.y = ground(to.x, to.z) + rest.ankL.y;
        return to;
      }
      if (standing.length === 2) {
        var off = {}, worst;
        SIDES.forEach(function (s) { off[s] = place(s, 0.25).sub(feet[s].at).setY(0).length(); });
        worst = off.L > off.R ? 'L' : 'R';
        /* in full stride the feet take turns */
        if (v.length() > 0.5) worst = lastStep === 'L' ? 'R' : 'L';
        if (off[worst] > 0.13) {
          var f = feet[worst];
          f.t = 0;
          f.span = 0;
          f.time = clamp(0.34 - 0.045 * v.length(), 0.2, 0.34);
          f.from.copy(f.at);
          lastStep = worst;
        }
      }
      SIDES.forEach(function (s) {
        var f = feet[s];
        if (f.t === null) return;
        var left = Math.max(0, f.time - f.t);
        if (f.t < f.time * 0.75) f.to.copy(place(s, left));
        f.t += STEP;
        var k = clamp(f.t / f.time, 0, 1);
        var next = f.from.clone().lerp(f.to, smooth(k));
        next.y += Math.sin(k * Math.PI) * (0.07 + 0.03 * Math.min(3, v.length()));
        f.at.add(limit(next.sub(f.at), LEG_SPEED * STEP));
        if (k === 1) {
          f.at.y = ground(f.at.x, f.at.z) + rest.ankL.y;
          f.t = null;
        }
      });
    }

    /* the feet go where the legs put them, the toes ahead of them */
    function setFeet() {
      var ahead = vec(-Math.sin(facing), 0, -Math.cos(facing));
      SIDES.forEach(function (s) {
        var f = feet[s], ankle = p['ank' + s], toe = p['toe' + s];
        ankle.copy(f.at);
        toe.copy(f.at).addScaledVector(ahead, 0.17);
        toe.y -= 0.04 + (f.t === null ? 0 : 0.05 * Math.sin(f.t / f.time * Math.PI));
      });
    }

    /* ---- falling ---- */

    function fall() {
      if (hold) body.release();
      feet = null;
      /* what the legs were doing ends here; the body keeps its way */
      NAMES.forEach(function (n) {
        old[n].copy(p[n]).addScaledVector(limit(speedOf(n).sub(drifting), 2.5).add(drifting), -STEP);
      });
      SIDES.forEach(function (s) {
        w['ank' + s] = 1 / mass['ank' + s];
        w['toe' + s] = 1 / mass['toe' + s];
      });
      state.phase = 'falling';
      clock = rest0 = 0;
    }

    function tumble() {
      var com = center(NAMES, p), v = motion(NAMES), high = com.y - ground(com.x, com.z);
      clock += STEP;
      /* hands go out to where he is falling; tired once he is down */
      var awake = clamp((high - 0.2) / 0.5, 0, 1);
      if (awake) {
        var way = flat(v.clone());
        if (way.length() < 0.3) way = flat(front.clone());
        way.setLength(0.42);
        SIDES.forEach(function (s, i) {
          var place = p['sh' + s].clone().add(way).addScaledVector(right, (i ? 1 : -1) * 0.12);
          place.y -= 0.34;
          muscle('ha' + s, place, v, 9, 45 * awake);
        });
      }
      /* a body has some tone: hips and knees half bent, not loose */
      SIDES.forEach(function (s, i) {
        var o = i ? 1 : -1, tone = 3 + 19 * awake;
        muscle('knee' + s, fromHips(o * 0.13, -0.36, 0.17), speedOf('hip' + s), 7, tone);
        muscle('ank' + s, fromHips(o * 0.15, -0.74, -0.02), speedOf('hip' + s), 6, tone);
      });
      /* his own muscles bend him, they do not carry him over the ground */
      var gain = motion(NAMES).sub(v);
      NAMES.forEach(function (n) { old[n].addScaledVector(gain, STEP); });
      rest0 = v.length() < 0.25 ? rest0 + STEP : 0;
      if (rest0 > 0.45 || clock > 5) {
        state.phase = 'down';
        clock = 0;
      }
    }

    /* ---- getting up ---- */

    /* The points of a pose: bent at hips (trunk), thighs, knees, shoulders
       and elbows (rad, plus is forward for limbs), turned by yaw. It stands
       on its lowest point. */
    function pose(k, at, yaw) {
      var out = {}, X = vec(1, 0, 0);
      function turned(v, angle) { return v.applyAxisAngle(X, angle); }
      TRUNK.forEach(function (n) {
        out[n] = turned(rest[n].clone().setY(rest[n].y - hipHeight), k.trunk);
      });
      SIDES.forEach(function (s) {
        var leg = k['leg' + s], knee = leg - k['knee' + s];
        out['knee' + s] = out['hip' + s].clone().add(turned(rest['knee' + s].clone().sub(rest['hip' + s]), leg));
        ['ank', 'toe'].forEach(function (n) {
          out[n + s] = out['knee' + s].clone().add(turned(rest[n + s].clone().sub(rest['knee' + s]), knee));
        });
        var arm = k.trunk + k['arm' + s], fore = arm + k['el' + s];
        out['el' + s] = out['sh' + s].clone().add(turned(rest['el' + s].clone().sub(rest['sh' + s]), arm));
        out['ha' + s] = out['el' + s].clone().add(turned(rest['ha' + s].clone().sub(rest['el' + s]), fore));
      });
      var low = Infinity;
      NAMES.forEach(function (n) { low = Math.min(low, out[n].y - radius[n]); });
      var floor = ground(at.x, at.z);
      NAMES.forEach(function (n) {
        out[n].y += floor - low;
        out[n].applyAxisAngle(UP, yaw);
        out[n].x += at.x;
        out[n].z += at.z;
      });
      return out;
    }

    var SIT = { time: 0.9, trunk: 0.25, legL: 2.3, kneeL: 1.65, legR: 1.75, kneeR: 0.5, armL: -0.7, elL: 0.1, armR: -0.7, elR: 0.1 };
    var ALLFOURS = { time: 0.95, trunk: -1.23, legL: 0.12, kneeL: 2, legR: 0, kneeR: 1.88, armL: 1.28, elL: 0.05, armR: 1.28, elR: 0.05 };
    var KNEEL = { time: 0.8, trunk: -0.45, legL: 1.5, kneeL: 1.5, legR: 0.05, kneeR: 1.82, armL: 0.95, elL: 0.4, armR: 0.4, elR: 0.2 };
    var STAND = { time: 0.85, trunk: 0, legL: 0, kneeL: 0, legR: 0, kneeR: 0, armL: 0, elL: 0, armR: 0, elR: 0 };

    /* the car he lies on, if any: nobody gets up on a bonnet */
    function carUnder() {
      var hips = mid(p.hipL, p.hipR);
      if (hips.y - ground(hips.x, hips.z) < 0.45) return null;
      return touch.hipL || touch.hipR || touch.chest || touch.shL || touch.shR || null;
    }
    function besideCar(at, room) {
      var out = null;
      boxes.forEach(function (b) {
        var q = at.clone().applyMatrix4(b.inverse);
        if (Math.abs(q.x) < b.x + room && Math.abs(q.z) < b.z + room) out = { box: b, x: q.x, z: q.z };
      });
      return out;
    }
    /* m/s of a car over the ground */
    function pace(b) {
      return Math.hypot(b.to.elements[12] - b.from.elements[12],
        b.to.elements[14] - b.from.elements[14]) / (b.steps * STEP);
    }
    function traffic(at) {
      return boxes.some(function (b) {
        var q = at.clone().applyMatrix4(b.inverse);
        return Math.abs(q.x) < b.x + 1 && Math.abs(q.z) < b.z + 1.5 && pace(b) > 0.3;
      });
    }
    /* he works his way to the nearer side and over the edge */
    function slideOff(b) {
      var q = mid(p.hipL, p.hipR).applyMatrix4(b.inverse);
      var way = vec(q.x < 0 ? -1 : 1, 0, 0).transformDirection(b.to).multiplyScalar(9);
      NAMES.forEach(function (n) { push(n, way); });
    }

    function getUp() {
      axes();
      var hips = mid(p.hipL, p.hipR), onBack = front.y > 0;
      /* from the back he sits up towards his feet, from the front he
         pushes himself up towards his head */
      var way = flat(up.clone().multiplyScalar(onBack ? -1 : 1));
      if (way.length() < 0.2) way = flat(front.clone());
      facing = Math.atan2(-way.x, -way.z);
      rise = { keys: onBack ? [SIT, KNEEL, STAND] : [ALLFOURS, KNEEL, STAND], i: 0, t: 0, at: flat(hips), from: {} };
      NAMES.forEach(function (n) { rise.from[n] = p[n].clone(); });
      /* with room for his knees beside a car */
      var near = besideCar(rise.at, 0.3);
      if (near) {
        var side = near.x < 0 ? -1 : 1;
        rise.at.addScaledVector(vec(side, 0, 0).transformDirection(near.box.to),
          near.box.x + 0.32 - Math.abs(near.x));
      }
      state.phase = 'rising';
    }

    function rising() {
      /* a car that comes into him takes him down again */
      if (besideCar(rise.at, 0) || traffic(rise.at)) {
        rise = null;
        clock = 0;
        state.phase = 'down';
        return;
      }
      var key = rise.keys[rise.i];
      rise.t += STEP;
      var k = smooth(rise.t / key.time), to = pose(key, rise.at, facing);
      NAMES.forEach(function (n) {
        old[n].copy(p[n]);
        p[n].lerpVectors(rise.from[n], to[n], k);
        heights[n] = ground(p[n].x, p[n].z);
      });
      for (var i = 0; i < ITERATIONS; i++) {
        rods.forEach(function (r) { join(r[0], r[1], r[2]); });
        floors();
      }
      if (rise.t < key.time) return;
      rise.i++;
      rise.t = 0;
      NAMES.forEach(function (n) { rise.from[n].copy(p[n]); });
      if (rise.i < rise.keys.length) return;
      rise = null;
      NAMES.forEach(function (n) { old[n].copy(p[n]); });
      plant();
      drifting.set(0, 0, 0);
      state.phase = 'standing';
    }

    /* ---- the world ---- */

    var d = vec();
    /* While he stands, the hips lead and the knees follow: what the legs do
       to the body is all in balance(). */
    function give(n, other) { return feet && LEG[other] && !LEG[n] ? 0 : w[n]; }
    function join(a, b, length, least) {
      var wa = give(a, b), wb = give(b, a);
      if (!(wa + wb)) return;
      d.subVectors(p[b], p[a]);
      var l = d.length() || 1e-6;
      if (least && l >= length) return;
      d.multiplyScalar((l - length) / l / (wa + wb));
      p[a].addScaledVector(d, wa);
      p[b].addScaledVector(d, -wb);
    }

    /* Keeps point n within `most` along axis, measured from point a; the
       trunk takes the counterpart. */
    function bound(n, a, axis, most) {
      var past = d.subVectors(p[n], p[a]).dot(axis) - most;
      var wn = give(n, a), wa = give(a, n);
      if (past <= 0 || !(wn + wa)) return;
      var share = 0.5 * past / (wn + wa);
      p[n].addScaledVector(axis, -share * wn);
      p[a].addScaledVector(axis, share * wa);
    }

    var back = vec(), out = vec(), bend = vec();
    function joints() {
      axes();
      back.copy(front).negate();
      SIDES.forEach(function (s, i) {
        var hip = 'hip' + s, knee = 'knee' + s, ank = 'ank' + s, sh = 'sh' + s, el = 'el' + s, ha = 'ha' + s;
        out.copy(right).multiplyScalar(i ? 1 : -1);
        var thigh = 0.38, upper = 0.33;
        bound(knee, hip, back, thigh * 0.42);      /* the thigh goes 25 degrees back, */
        bound(knee, hip, out, thigh * 0.7);        /* 45 out, */
        bound(knee, hip, out.negate(), thigh * 0.3);
        bound(knee, hip, up, thigh * 0.45);        /* and 115 up in front */
        bound(el, sh, out, upper * 0.7);          /* now pointing inwards */
        bound(el, sh, back, upper * 0.8);
        /* the knee bends one way only: it stays ahead of the leg's line,
           square to the thigh as far as that points down */
        bend.copy(front).addScaledVector(up, 0.8 * clamp(d.subVectors(p[knee], p[hip]).dot(front) / thigh, 0, 1)).normalize();
        d.addVectors(p[hip], p[ank]).multiplyScalar(0.5).sub(p[knee]);
        var past = d.dot(bend) + straight + 0.004;
        /* on his feet the knees bend ahead, not out */
        if (feet) {
          var aside = 0.3 * d.dot(right);
          p[knee].addScaledVector(right, aside);
          old[knee].addScaledVector(right, aside);
        }
        if (past > 0) {
          var most = give(hip, knee), sum = w[knee] + (most + w[ank]) / 4;
          p[knee].addScaledVector(bend, past * w[knee] / sum);
          p[hip].addScaledVector(bend, -past * most / 2 / sum);
          p[ank].addScaledVector(bend, -past * w[ank] / 2 / sum);
        }
        /* and so does the elbow, back and down, unless the arm is lifted */
        if (d.subVectors(p[ha], p[sh]).dot(up) < 0.05) {
          bend.copy(front).add(up).multiplyScalar(Math.SQRT1_2);
          d.addVectors(p[sh], p[ha]).multiplyScalar(0.5).sub(p[el]);
          past = -d.dot(bend) * 0.5;
          if (past > 0) {
            var all = w[el] + (w[sh] + w[ha]) / 4;
            p[el].addScaledVector(bend, -past * w[el] / all);
            p[sh].addScaledVector(bend, past * w[sh] / 2 / all);
            p[ha].addScaledVector(bend, past * w[ha] / 2 / all);
          }
        }
        /* toes point where the thigh does */
        if (w['toe' + s]) {
          d.subVectors(p['toe' + s], p[ank]);
          p['toe' + s].addScaledVector(right, -0.4 * (d.dot(right) - (i ? 0.02 : -0.02)));
          past = -d.dot(front) - 0.02;
          if (past > 0 && Math.abs(front.y) < 0.8) p['toe' + s].addScaledVector(front, past * 0.4);
        }
      });
    }

    function grips() {
      if (!hold) return;
      SIDES.forEach(function (s) {
        var n = 'ha' + s, give = GRIP_GIVE / (STEP * STEP);
        d.subVectors(hold.now[s], p[n]);
        var gap = d.length();
        if (gap < 1e-7) return;
        /* hold.force is N * STEP^2 here, and never more than a hand can */
        var before = hold.force[s];
        var after = clamp(before + (gap - give * before) / (w[n] + give), 0, GRIP * STEP * STEP);
        hold.force[s] = after;
        p[n].addScaledVector(d, (after - before) * w[n] / gap);
      });
    }

    /* The body and the cabin of a car, in its own frame. */
    function carBoxes(b) {
      return [[b.x, b.z, 0.1, Math.min(b.height * 0.62, 1.6)],
        [b.x - 0.13, b.z * 0.5, 0.1, b.height]];
    }
    function bump(n, k) {
      boxes.forEach(function (b) {
        if (Math.abs(p[n].x - b.to.elements[12]) + Math.abs(p[n].z - b.to.elements[14]) > b.x + b.z + 1.5) return;
        /* the car's place at this moment, between two frames */
        var q = p[n].clone().applyMatrix4(b.inverse);
        var before = q.clone().applyMatrix4(b.from), after = q.clone().applyMatrix4(b.to);
        q = p[n].clone().add(after.clone().sub(before).multiplyScalar(1 - k)).applyMatrix4(b.inverse);
        carBoxes(b).forEach(function (c) {
          var hit = depth(q, c, radius[n]);
          if (!hit) return;
          /* hands at the door are in the opening, not in the metal */
          if (hold && (n === 'haL' || n === 'haR' || n === 'elL' || n === 'elR')) return;
          /* what was in there before this step comes out slowly: it is
             no blow, the hand was in the door */
          var was = depth(b.was[n], c, radius[n]), by = hit.by;
          if (was) by = Math.min(by, Math.max(0, by - was.by) + 0.0015);
          p[n].addScaledVector(hit.way.transformDirection(b.to), by);
          touch[n] = b;
        });
      });
    }

    /* How deep a place is in a box, and the shortest way out of it. */
    function depth(q, c, r) {
      var px = c[0] + r - Math.abs(q.x), pz = c[1] + r - Math.abs(q.z), py = c[3] + r - q.y;
      if (px <= 0 || pz <= 0 || py <= 0 || q.y < c[2] - r) return null;
      if (py < px && py < pz) return { by: py, way: vec(0, 1, 0) };
      return px < pz ? { by: px, way: vec(q.x < 0 ? -1 : 1, 0, 0) } : { by: pz, way: vec(0, 0, q.z < 0 ? -1 : 1) };
    }

    var touch = {}, pressed = {};
    function floors() {
      NAMES.forEach(function (n) {
        if (!w[n]) return;
        var low = heights[n] + radius[n] - p[n].y;
        if (low <= 0) return;
        p[n].y += low;
        pressed[n] = (pressed[n] || 0) + low;
      });
    }
    var heights = {};

    /* skin and cloth drag on the road, and on a car that brushes past */
    /* Joints and road take energy out of a falling body, they put none in.
       Only a car that touches him can. */
    function energy() {
      return NAMES.reduce(function (sum, n) { return sum + mass[n] * p[n].distanceToSquared(old[n]); }, 0);
    }
    function calm(most) {
      NAMES.forEach(function (n) {
        var b = touch[n];
        if (!b) return;
        var q = p[n].clone().applyMatrix4(b.inverse);
        var ride = q.clone().applyMatrix4(b.to).distanceTo(q.applyMatrix4(b.from)) / b.steps;
        most = Math.max(most, whole * ride * ride);
      });
      var now = energy();
      if (now <= most) return;
      var share = Math.sqrt(most / now);
      NAMES.forEach(function (n) { old[n].lerpVectors(p[n], old[n], share); });
    }

    function rub(k) {
      NAMES.forEach(function (n) {
        if (!w[n]) return;
        var slide = d.subVectors(p[n], old[n]), b = touch[n];
        if (b) {
          var q = p[n].clone().applyMatrix4(b.inverse);
          var ride = q.clone().applyMatrix4(b.to).sub(q.applyMatrix4(b.from)).multiplyScalar(1 / b.steps);
          p[n].addScaledVector(slide.sub(ride), -0.12);
          slide.subVectors(p[n], old[n]);
        }
        if (!pressed[n]) return;
        slide.y = 0;
        var l = slide.length(), most = FRICTION * Math.max(pressed[n], G * STEP * STEP);
        if (l > 1e-9) p[n].addScaledVector(slide, -Math.min(1, most / l));
        /* a landing does not bounce */
        if (old[n].y > p[n].y) old[n].y = p[n].y;
      });
    }

    function tick(k) {
      axes();
      if (state.phase === 'rising') return rising();
      if (state.phase === 'down') {
        clock += STEP;
        /* up only from the road, lying still, with no car moving close
           by; a car that stops with him on it, he slides off */
        var hips = mid(p.hipL, p.hipR);
        var safe = hips.y - ground(hips.x, hips.z) < 0.45 && flat(motion(TRUNK)).length() < 0.3 &&
          !traffic(hips);
        calmed = safe ? calmed + STEP : 0;
        /* one who is knocked out (options.stays) does not */
        if (clock > 0.8 && calmed > 0.5 && !(options && options.stays)) return getUp();
        var under = clock > 0.8 && !(options && options.stays) && carUnder();
        if (under && pace(under) < 0.3) slideOff(under);
      }
      if (hold) {
        SIDES.forEach(function (s) {
          hold.now[s].lerpVectors(hold.from[s], hold.to[s], k);
          hold.force[s] = 0;
        });
      }
      if (feet) balance();
      if (!feet && state.phase === 'falling') tumble();

      SIDES.forEach(function (s) {
        w['ank' + s] = feet ? 0 : 1 / mass['ank' + s];
        w['toe' + s] = feet ? 0 : 1 / mass['toe' + s];
      });
      /* lying on a car he goes where it goes */
      var keep = state.phase === 'down' && !Object.keys(touch).length ? 0.94 : 0.9985;
      NAMES.forEach(function (n) {
        if (!w[n]) return;
        d.subVectors(p[n], old[n]).multiplyScalar(keep);
        limit(d, 25 * STEP);
        old[n].copy(p[n]);
        p[n].add(d);
        p[n].y -= G * STEP * STEP;
        heights[n] = ground(p[n].x, p[n].z);
      });
      var had = energy();
      if (feet) {
        SIDES.forEach(function (s) {
          old['ank' + s].copy(p['ank' + s]);
          old['toe' + s].copy(p['toe' + s]);
        });
        setFeet();
      }
      boxes.forEach(function (b) {
        /* where each point stood on the car when this step began */
        b.was = {};
        NAMES.forEach(function (n) {
          var q = old[n].clone().applyMatrix4(b.inverse);
          var moved = q.clone().applyMatrix4(b.to).sub(q.clone().applyMatrix4(b.from));
          b.was[n] = old[n].clone().addScaledVector(moved, 1 - k + 1 / b.steps).applyMatrix4(b.inverse);
        });
      });
      touch = {};
      pressed = {};
      for (var i = 0; i < ITERATIONS; i++) {
        grips();
        joints();
        gaps.forEach(function (g) { join(g[0], g[1], g[2], true); });
        rods.forEach(function (r) { join(r[0], r[1], r[2]); });
        /* a leg that stands holds him when it is stretched out */
        if (feet) SIDES.forEach(function (s) {
          if (feet[s].t !== null) return;
          var hip = p['hip' + s], f = feet[s], long = d.subVectors(f.at, hip).length();
          /* a foot put down too far off does not haul him to it */
          if (i === 0) f.span = Math.max(legLength, Math.min(long, (f.span || long) - 0.6 * STEP));
          long -= f.span;
          if (long <= 0) return;
          hip.addScaledVector(d.normalize(), long * 0.5);
        });
        if (i % 3 === 2) NAMES.forEach(function (n) { if (w[n]) bump(n, k); });
        floors();
      }
      rub(k);
      if (!feet) calm(had);

      if (hold) {
        var unit = STEP * STEP;
        state.pull = (hold.force.L + hold.force.R) / unit;
        /* a hand that is pulled off by more than a hand's width is empty */
        if (SIDES.some(function (s) { return hold.now[s].distanceTo(p['ha' + s]) > 0.09; })) body.release();
      }
      if (feet && SIDES.every(function (s) {
        return p['hip' + s].distanceTo(p['ank' + s]) > legLength * 1.12;
      })) fall();
    }

    /* ---- from the points to the bones ---- */

    var frame = new THREE.Matrix4(), turnQ = new THREE.Quaternion(), toPivot = new THREE.Quaternion();
    function writeBones() {
      axes();
      var hips = mid(p.hipL, p.hipR);
      var ahead = flat(front.clone());
      if (feet || rise) officer.rotation.set(0, facing, 0);
      else if (ahead.length() > 0.3) officer.rotation.set(0, Math.atan2(-ahead.x, -ahead.z), 0);
      officer.position.set(hips.x, ground(hips.x, hips.z), hips.z);
      officer.updateMatrixWorld(true);
      pivot.getWorldQuaternion(toPivot).invert();

      frame.makeBasis(right, up, front.clone().negate());
      turnQ.setFromRotationMatrix(frame);
      var trunk = toPivot.clone().multiply(turnQ);
      bone.spine.quaternion.copy(trunk);
      bone.spine.position.copy(pivot.worldToLocal(hips.clone()));

      /* A limb swings from its rest direction the shortest way. */
      function swing(b, parentQ, a, c, ra, rc) {
        var was = rest[rc].clone().sub(rest[ra]).normalize();
        var is = p[c].clone().sub(p[a]).normalize().applyQuaternion(toPivot)
          .applyQuaternion(parentQ.clone().invert());
        b.quaternion.setFromUnitVectors(was, is);
        return parentQ.clone().multiply(b.quaternion);
      }
      SIDES.forEach(function (s) {
        var l = s.toLowerCase(), leg = bone['leg-' + l];
        var q = swing(leg, trunk, 'hip' + s, 'knee' + s, 'hip' + s, 'knee' + s);
        leg.quaternion.copy(q);              /* the legs hang on the figure, not on the spine */
        leg.position.copy(pivot.worldToLocal(p['hip' + s].clone()));
        swing(bone['knee-' + l], q, 'knee' + s, 'ank' + s, 'knee' + s, 'ank' + s);
        q = swing(bone['arm-' + l], trunk, 'sh' + s, 'el' + s, 'sh' + s, 'el' + s);
        swing(bone['elbow-' + l], q, 'el' + s, 'ha' + s, 'el' + s, 'ha' + s);
      });
      officer.updateMatrixWorld(true);
    }

    /* the points of the pose the bones are in now */
    function readBones() {
      officer.updateMatrixWorld(true);
      var foot = vec(0, rest.hipL.y - home[1].y, 0);   /* rest is measured from the soles */
      function world(b, n, from) {
        /* rest offset of n from the joint `from`, turned like bone b */
        return b.localToWorld(rest[n].clone().sub(from));
      }
      var spineAt = home[0].clone().add(foot);
      TRUNK.forEach(function (n) { p[n].copy(world(bone.spine, n, spineAt)); });
      SIDES.forEach(function (s) {
        var l = s.toLowerCase();
        p['hip' + s].setFromMatrixPosition(bone['leg-' + l].matrixWorld);
        p['knee' + s].setFromMatrixPosition(bone['knee-' + l].matrixWorld);
        ['ank', 'toe'].forEach(function (n) { p[n + s].copy(world(bone['knee-' + l], n + s, rest['knee' + s])); });
        p['el' + s].setFromMatrixPosition(bone['elbow-' + l].matrixWorld);
        p['ha' + s].copy(world(bone['elbow-' + l], 'ha' + s, rest['el' + s]));
      });
    }

    /* ---- for the code around him ---- */

    body.start = function (velocity) {
      readBones();
      NAMES.forEach(function (n) {
        old[n].copy(p[n]);
        if (velocity) old[n].addScaledVector(velocity, -STEP);
      });
      facing = officer.rotation.y;
      spare = clock = fast = 0;
      rise = null;
      boxes = [];
      plant();
      drifting = flat((velocity || vec()).clone());
      state.phase = 'standing';
    };

    function holdPlaces(object, at) {
      object.updateWorldMatrix(true, false);
      return { L: object.localToWorld(at.L.clone()), R: object.localToWorld(at.R.clone()) };
    }

    body.grab = function (object, point, across) {
      if (state.phase === 'idle') body.start();
      if (!feet) return false;
      var half = (across || vec(0, 0, 0.12)).clone().multiplyScalar(0.5);
      if (!across) {
        object.updateWorldMatrix(true, false);
        axes();
        if (half.clone().transformDirection(object.matrixWorld).dot(right) < 0) half.negate();
      }
      var at = { L: point.clone().sub(half), R: point.clone().add(half) };
      var now = holdPlaces(object, at);
      if (SIDES.some(function (s) { return now[s].distanceTo(p['sh' + s]) > armLength + 0.25; })) return false;
      hold = { object: object, at: at, from: { L: vec(), R: vec() }, to: { L: p.haL.clone(), R: p.haR.clone() },
        now: { L: p.haL.clone(), R: p.haR.clone() }, force: { L: 0, R: 0 }, span: STEP, reach: 0, wait: 0, bend: 0 };
      SIDES.forEach(function (s) { hold.off = hold.off || {}; hold.off[s] = p['ha' + s].clone().sub(now[s]); });
      fast = 0;
      state.holding = true;
      return true;
    };

    body.release = function () {
      hold = null;
      fast = 0;
      state.holding = false;
      state.pull = 0;
    };

    body.update = function (dt, vehicles) {
      if (state.phase === 'idle' || !(dt > 0)) return state;
      dt = Math.min(dt, 0.1);
      spare += dt;
      var steps = Math.floor(spare / STEP);
      spare -= steps * STEP;
      if (!steps) return state;

      if (hold) {
        /* the hands close within a third of a second */
        var places = holdPlaces(hold.object, hold.at);
        var near = SIDES.every(function (s) { return places[s].distanceTo(p['sh' + s]) < armLength * 0.97; });
        /* he steps up to it first when it is further than his arms */
        hold.reach = Math.min(near || hold.reach > 0.7 ? 1 : 0.6, hold.reach + dt * 3);
        hold.wait += dt;
        /* and bends until his hands are there */
        if (!near && hold.reach < 1 && hold.wait > 0.3) hold.bend = Math.min(0.8, hold.bend + dt);
        if (hold.reach < 1 && hold.wait > 2) body.release();
      }
      if (hold) {
        var open = 1 - smooth(hold.reach);
        SIDES.forEach(function (s) {
          hold.from[s] = hold.to[s];
          hold.to[s] = places[s].addScaledVector(hold.off[s], open);
        });
        hold.span = steps * STEP;
      }
      boxes = (vehicles || []).map(function (mesh) {
        /* the player's own car carries no size */
        var size = mesh.userData.size || { x: 1.9, z: 4.4, height: 1.4 };
        mesh.updateWorldMatrix(true, false);
        var last = boxes.filter(function (b) { return b && b.mesh === mesh; })[0];
        return { mesh: mesh, x: size.x / 2, z: size.z / 2, height: size.height || 1.4, steps: steps,
          from: last ? last.to : mesh.matrixWorld.clone(), to: mesh.matrixWorld.clone(),
          inverse: mesh.matrixWorld.clone().invert() };
      }).filter(Boolean);

      var before = mid(p.hipL, p.hipR);
      for (var i = 1; i <= steps && state.phase !== 'idle'; i++) tick(i / steps);
      state.speed = flat(mid(p.hipL, p.hipR).sub(before)).length() / (steps * STEP);
      writeBones();
      return state;
    };

    body.shove = function (velocity, high, off) {
      if (state.phase === 'idle') return;
      var push = flat(velocity.clone());
      NAMES.forEach(function (n) {
        /* planted feet stay; the higher the blow, the more the top goes first */
        if (feet && /ank|toe/.test(n)) return;
        old[n].addScaledVector(push, -STEP * (TRUNK.indexOf(n) >= 0 ? high || 1 : 1));
      });
      drifting.addScaledVector(push, high || 1);
      /* knocked off his feet: no step would be quick enough */
      if (off && feet) fall();
    };

    /* A blow that takes him off his feet: velocity (m/s, with what goes up)
       is what the part of him at that height (m above the ground) is given.
       Parts further off get less and follow by the joints, and the side it
       comes from more than the far one, which turns him. */
    body.strike = function (velocity, height) {
      if (state.phase === 'idle') return;
      if (feet) fall();
      var com = center(NAMES, p), way = flat(velocity.clone()).normalize();
      var at = ground(com.x, com.z) + height;
      NAMES.forEach(function (n) {
        var near = Math.max(0.15, 1 - Math.abs(p[n].y - at) / 0.8);
        var facingIt = clamp(-d.subVectors(p[n], com).dot(way) / 0.25, -1, 1);
        old[n].addScaledVector(velocity, -STEP * near * (1 + 0.45 * facingIt));
      });
    };

    body.home = home;
    body.stop = function () {
      if (state.phase === 'idle') return;
      body.release();
      need.forEach(function (n, i) {
        bone[n].position.copy(home[i]);
        bone[n].quaternion.identity();
      });
      feet = rise = null;
      boxes = [];
      state.phase = 'idle';
      state.speed = 0;
    };

    /* Middle of the hips and the points themselves, in the world. */
    body.points = p;
    return body;
  }

  return { create: create };
})();
