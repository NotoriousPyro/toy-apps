/* Real Car — clear passing gaps for a pursuing cruiser.
 *
 * RC.pursuitClearance = { plan(v, options), holds(v, plan, options) }
 *
 * plan() drives the cruiser's whole body ahead in thought: out of its lane,
 * past what stands in it, back into it, and to a stop there if need be. It
 * tests that sweep against where every other vehicle and person will be by
 * then, and against everything fixed beside the road. Nothing is moved.
 *
 *   var pass = RC.pursuitClearance.plan(v, { speed: 20 });
 *   if (pass.ok) follow pass.points; else brake: pass.gap metres are left.
 *
 * v is a vehicle of the traffic module: x, z, speed, edge, dir and mesh.
 * options, all optional:
 *   speed   m/s wanted; slower passes are tried too (default: v.speed, min 8)
 *   next    the edge v takes after this one. A pass may run on into it when
 *           it goes straight on; without it v is back in lane by the junction
 *   offset  offset of the pass under way: a new plan stays close to it
 *   ignore  a vehicle, or 'player', to leave out
 *
 * A plan that is ok has:
 *   offset  metres the line lies beside the lane centre, + right, - left,
 *           as v.swerve; 0 when the lane itself is clear
 *   road    'lane' (his own half of the road), 'oncoming' (over the centre
 *           line) or 'shoulder' (off the tarmac)
 *   speed   m/s to aim for; time (s) and length (m) until back in lane
 *   points  every metre or less: { x, z, heading, speed, time, offset } of
 *           the cruiser's middle; heading as mesh.rotation.y
 * One that is not has:
 *   reason  what stands in the way of the best line: 'traffic', 'person',
 *           'roadside', 'junction' (no room to return before it) or 'road'
 *           (a ramp, or the cruiser is not driving along its road)
 * Both have blocker (the first thing in the lane: a vehicle, 'player',
 * 'person' or 'fixed'; null when there is none) and gap, the metres from
 * the front bumper to it (Infinity when there is none).
 *
 * holds() tests the rest of a plan again from where v is now, against the
 * traffic of this moment. Call it while a pass is under way and keep the plan
 * as long as it holds, so the cruiser does not weave between two lines.
 */
window.RC = window.RC || {};
RC.pursuitClearance = (function () {
  'use strict';

  var LANE = 1.75;            /* m from the middle of the road, as traffic drives */
  var WHEELBASE = 2.7;        /* m */
  var REAR_AXLE = 1.35;       /* m behind the middle of the car */
  var STEER_MAX = 0.5;        /* rad: a little is left to correct with */
  var STEER_RATE = 1.5;       /* rad/s */
  var SIDE_GRIP = 7;          /* m/s2 sideways */
  var ACCEL = 5, BRAKE = 8;   /* m/s2 */
  var STEP = 1;               /* m between the poses tested */
  var OFFSET_STEP = 0.25;     /* m between the lines tried */
  var HOLD_STEP = 3;          /* m between the places tried for the return */
  var MAX_LENGTH = 220;       /* m: longest pass looked at */
  var MAX_TIME = 14;          /* s: beyond this nobody can tell */
  var LOOK_MIN = 25;          /* m of clear lane that make a pass needless */
  var ROOM_FIXED = 0.3;       /* m kept from what stands still, */
  var ROOM_MOVING = 0.45;     /*    from what moves */
  var ROOM_PERSON = 0.8;      /*    and from people */
  var TIME_ROOM = 0.4;        /* s kept before and behind what moves, */
  var TIME_DRIFT = 0.12;      /*    and as much more for each second ahead; */
  var WITH_US = 0.35;         /*    this share of it for who drives the same way */
  var SHOULDER = { country: 2.2, highway: 2.2 };  /* m past the tarmac: gravel, then level verge */
  var EDGE_ROOM = 0.1;        /* m kept from the kerb or the verge's end */
  var SPEEDS = [1, 0.7, 0.45];  /* shares of the wanted speed tried */
  var TURNED = 1;             /* rad across the road: not driving along it */

  function angle(a) {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a < -Math.PI) a += 2 * Math.PI;
    return a;
  }

  function sizeOf(mesh) {
    return (mesh && mesh.userData && mesh.userData.size) || { x: 1.9, z: 4.5 };
  }

  /* ---- the road ahead ---- */

  /* The lane as a straight line: a point of it beside v, the direction, how
     far it runs, and how far a body may reach to each side of it. */
  function roadOf(v, next) {
    var graph = RC.world && RC.world.graph, e = v.edge;
    if (!graph || !e || e.class === 'ramp') return null;
    var a = graph.nodes[v.dir > 0 ? e.a : e.b], b = graph.nodes[v.dir > 0 ? e.b : e.a];
    var len = Math.hypot(b.x - a.x, b.z - a.z);
    if (!(len > 0)) return null;
    var fx = (b.x - a.x) / len, fz = (b.z - a.z) / len;
    var along = (v.x - a.x) * fx + (v.z - a.z) * fz;
    var width = RC.roads.widths[e.class], shoulder = SHOULDER[e.class] || 0;
    var room = len - along;
    if (next && next !== e && next.class !== 'ramp') {
      var end = v.dir > 0 ? e.b : e.a;
      var on = graph.nodes[next.a === end ? next.b : next.a];
      var nx = on.x - b.x, nz = on.z - b.z, nl = Math.hypot(nx, nz);
      if ((next.a === end || next.b === end) && nl > 0 && (nx * fx + nz * fz) / nl > 0.999) {
        room += nl;
        width = Math.min(width, RC.roads.widths[next.class]);
        shoulder = Math.min(shoulder, SHOULDER[next.class] || 0);
      }
    }
    return {
      x: a.x + fx * along - fz * LANE, z: a.z + fz * along + fx * LANE,
      fx: fx, fz: fz, heading: Math.atan2(-fx, -fz),
      room: Math.min(room, MAX_LENGTH), tarmac: width / 2 - LANE,
      /* never across to the far side of who comes the other way */
      left: -Math.min(width / 2 + LANE - EDGE_ROOM, 2 * LANE + 2),
      right: width / 2 - LANE + shoulder - EDGE_ROOM
    };
  }

  /* ---- who and what is about ---- */

  /* Boxes in the road's own frame: a along it from v, s to its right. */
  function gather(v, road, ignore) {
    var list = [], reach = road.room + 15;
    var mine = -(v.x - road.x) * road.fz + (v.z - road.z) * road.fx;
    function add(what, kind, x, z, heading, hx, hz, vx, vz) {
      if (what === ignore || what === v) return;
      var dx = x - road.x, dz = z - road.z;
      var a = dx * road.fx + dz * road.fz, s = -dx * road.fz + dz * road.fx;
      var va = vx * road.fx + vz * road.fz, vs = -vx * road.fz + vz * road.fx;
      var size = Math.hypot(hx, hz);
      if (kind === 'roadside') {
        if (a < -size - 10 || a > reach + size ||
            s < road.left - size - 1 || s > road.right + size + 1) return;
      } else if (a < -80 || a > reach + 40 * MAX_TIME || Math.abs(s) > 20 + Math.abs(vs) * MAX_TIME) return;
      /* who follows in his track brakes for him */
      else if (a < 0 && va > 0 && Math.abs(s - mine) < 1.9) return;
      var turn = heading - road.heading;
      list.push({ what: what, kind: kind, a: a, s: s, va: va, vs: vs,
        pace: Math.hypot(va, vs), cos: Math.cos(turn), sin: Math.sin(turn),
        hx: hx, hz: hz, size: size });
    }
    function vehicle(what, o, mesh, heading, speed) {
      var size = sizeOf(mesh);
      add(what, 'traffic', o.x, o.z, heading, size.x / 2, size.z / 2,
        -Math.sin(heading) * speed, -Math.cos(heading) * speed);
    }
    var i, t = RC.traffic, P = RC.player, car = RC.car, st = P && P.state;
    for (i = 0; i < t.vehicles.length; i++) {
      var o = t.vehicles[i];
      if (!o.dead && o.mesh) vehicle(o, o, o.mesh, o.mesh.rotation.y, (o.speed || 0) * (o.gear < 0 ? -1 : 1));
    }
    for (i = 0; i < t.wrecks.length; i++) {
      vehicle(t.wrecks[i], t.wrecks[i], t.wrecks[i].mesh, t.wrecks[i].mesh.rotation.y, 0);
    }
    var blocks = (RC.police && RC.police.roadblocks) || [];
    for (i = 0; i < blocks.length; i++) vehicle(blocks[i], blocks[i], blocks[i].mesh, blocks[i].mesh.rotation.y, 0);
    var strip = RC.stingers && RC.stingers.obstacle();
    if (strip) add('strip', 'roadside', strip.x, strip.z, strip.heading, strip.hx, strip.hz, 0, 0);
    var props = (P && P.props) || [];
    for (i = 0; i < props.length; i++) {
      vehicle(props[i], props[i].mesh.position, props[i].mesh, props[i].mesh.rotation.y, 0);
    }
    if (car && car.state && car.state.pos) {
      /* a taken car has its own size; the last one he left is among the props */
      var driven = (st && st.mode !== 'foot' && st.car && st.car.mesh) || car.mesh;
      vehicle('player', car.state.pos, driven, car.state.heading, car.state.speed || 0);
    }
    if (st && st.mode === 'foot' && st.pos) {
      add('player', 'person', st.pos.x, st.pos.z, 0, 0.3, 0.3, 0, 0);
    }
    var walkers = RC.pedestrians ? RC.pedestrians.near(v.x, v.z, reach) : [];
    for (i = 0; i < walkers.length; i++) {
      add('person', 'person', walkers[i].x, walkers[i].z, 0, 0.3, 0.3, walkers[i].vx, walkers[i].vz);
    }
    var lying = RC.pedestrians ? RC.pedestrians.lyingOnRoad() : [];
    for (i = 0; i < lying.length; i++) {
      add('person', 'person', lying[i].x, lying[i].z, 0, 0.8, 0.8, 0, 0);
    }
    var fixed = car.solidsNear(road.x + road.fx * road.room / 2,
      road.z + road.fz * road.room / 2, road.room / 2 + 12);
    for (i = 0; i < fixed.length; i++) {
      add('fixed', 'roadside', fixed[i].x, fixed[i].z, Math.atan2(fixed[i].sin, fixed[i].cos),
        fixed[i].hx, fixed[i].hz, 0, 0);
    }
    return list;
  }

  /* What the cruiser would touch with its middle at (a, s), its nose turned
     by yaw to the left and t seconds from now; null when nothing. */
  function touches(body, list, a, s, yaw, t) {
    var c = Math.cos(yaw), n = Math.sin(yaw);
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      var da = o.a + o.va * t - a, ds = o.s + o.vs * t - s;
      var room = o.kind === 'person' ? ROOM_PERSON : o.pace > 0.5 ? ROOM_MOVING : ROOM_FIXED;
      var drift = o.pace > 0.5 ? o.pace * (TIME_ROOM + TIME_DRIFT * t) * (o.va > 0 ? WITH_US : 1) : 0;
      var far = body.size + o.size + room + drift;
      if (da > far || da < -far || ds > far || ds < -far) continue;
      /* what moves is longer the way it goes, for all it may gain or lose */
      var hz = o.hz, hx = o.hx;
      if (drift) {
        if (o.kind === 'person') hx = hz = o.hx + Math.min(drift, 1.5);
        else hz += drift;
      }
      var hit = true;
      for (var k = 0; k < 4 && hit; k++) {
        /* lengthways and sideways of the cruiser, then of the other */
        var cc = k < 2 ? c : o.cos, nn = k < 2 ? n : o.sin;
        var ax = k % 2 ? nn : cc, as = k % 2 ? cc : -nn;
        var mine = body.hz * Math.abs(ax * c - as * n) + body.hx * Math.abs(ax * n + as * c);
        var its = hz * Math.abs(ax * o.cos - as * o.sin) + hx * Math.abs(ax * o.sin + as * o.cos);
        hit = Math.abs(da * ax + ds * as) < mine + its + room;
      }
      if (hit) return o;
    }
    return null;
  }

  /* ---- driving ahead in thought ---- */

  /* Side move over `len` metres from s0, already drifting by m0 metres a
     metre, to s1 and straight: no jump of the steering wheel at either end. */
  function curve(s0, m0, s1, len, u) {
    var d = s1 - s0 - m0 * len, m = -m0 * len;
    var A = 10 * d - 4 * m, B = -15 * d + 7 * m, C = 6 * d - 3 * m;
    var u2 = u * u;
    return {
      s: s0 + m0 * len * u + u2 * u * (A + u * (B + u * C)),
      m: m0 + u2 * (3 * A + u * (4 * B + u * 5 * C)) / len,
      k: u * (6 * A + u * (12 * B + u * 20 * C)) / (len * len)
    };
  }

  function faster(speed, aim, dist) {
    return speed < aim ? Math.min(aim, Math.sqrt(speed * speed + 2 * ACCEL * dist)) :
      Math.sqrt(Math.max(aim * aim, speed * speed - 2 * BRAKE * dist));
  }

  /* Metres of road the side move needs so that wheels and grip can do it. */
  function moveLength(s0, m0, s1, speed, aim) {
    var len = Math.max(3, 1.5 * Math.abs(s1 - s0));
    for (var tries = 0; tries < 30; tries++, len *= 1.15) {
      var ok = true, sp = speed, steer = null, n = 16, dist = len / n;
      for (var i = 0; i <= n && ok; i++) {
        var p = curve(s0, m0, s1, len, i / n), slope = 1 + p.m * p.m;
        var bend = p.k / (slope * Math.sqrt(slope));
        var now = Math.atan(bend * WHEELBASE);
        ok = Math.abs(now) <= STEER_MAX && Math.abs(bend) * sp * sp <= SIDE_GRIP &&
          (steer === null || Math.abs(now - steer) <= STEER_RATE * dist / Math.max(sp, 1));
        steer = now;
        sp = faster(sp, aim, dist);
      }
      if (ok) return len;
    }
    return Infinity;
  }

  /* Drives on from `at` along line(distance) for len metres. Adds the poses
     to at.points and says what stopped it, or null. */
  function drive(body, road, list, at, line, len, aim) {
    var steps = Math.max(1, Math.ceil(len / STEP)), dx = len / steps;
    for (var i = 1; i <= steps; i++) {
      var p = line(i * dx), way = dx * Math.sqrt(1 + p.m * p.m);
      var speed = faster(at.speed, aim, way);
      at.time += 2 * way / Math.max(at.speed + speed, 0.5);
      at.speed = speed;
      at.a += dx;
      at.s = p.s;
      var why = place(body, road, list, at, p.m);
      if (why) return why;
    }
    return null;
  }

  /* The body with its rear axle at (at.a, at.s), going m metres sideways for
     each one ahead. */
  function place(body, road, list, at, m) {
    var yaw = Math.atan(m), c = Math.cos(yaw), n = Math.sin(yaw);
    var a = at.a + REAR_AXLE * c, s = at.s + REAR_AXLE * n;
    var half = body.hx * c + body.hz * Math.abs(n);
    if (at.time > MAX_TIME) return { kind: 'junction' };
    /* where it is over the edge already it may stay, on its way back */
    var over = Math.max(s + half - road.right, road.left - s + half);
    if (over > Math.max(0.01, at.over)) return { kind: 'roadside', what: 'fixed' };
    at.over = Math.max(0, Math.min(at.over, over));
    var hit = touches(body, list, a, s, -yaw, at.time);
    if (hit) return hit;
    at.points.push({ x: road.x + road.fx * a - road.fz * s, z: road.z + road.fz * a + road.fx * s,
      heading: road.heading - yaw, speed: at.speed, time: at.time, offset: s });
    return null;
  }

  function copy(at) {
    return { a: at.a, s: at.s, speed: at.speed, time: at.time, over: at.over, points: at.points.slice() };
  }

  /* Where the cruiser is now, in the road's frame. */
  function stand(v, road) {
    var heading = v.mesh ? v.mesh.rotation.y : Math.atan2(-v.fx, -v.fz);
    var yaw = angle(road.heading - heading);
    if (Math.abs(yaw) > TURNED) return null;
    var s = -(v.x - road.x) * road.fz + (v.z - road.z) * road.fx;
    return { a: -REAR_AXLE * Math.cos(yaw), s: s - REAR_AXLE * Math.sin(yaw), m: Math.tan(yaw),
      speed: Math.max(0, v.speed || 0), time: 0, over: 1, points: [] };
  }

  function bodyOf(v) {
    var size = sizeOf(v.mesh), hx = size.x / 2, hz = size.z / 2;
    return { hx: hx, hz: hz, size: Math.hypot(hx, hz) };
  }

  /* One line: out to `offset`, along it, and back as soon as that is clear
     and leaves behind what stood in the lane. Returns the finished run, or what stopped it. */
  function pass(body, road, list, from, first, offset, aim) {
    var at = copy(from), s0 = at.s, m0 = from.m;
    var out = moveLength(s0, m0, offset, at.speed, aim);
    if (at.a + out > road.room) return { why: { kind: 'junction' }, far: 0 };
    var why = drive(body, road, list, at, function (d) { return curve(s0, m0, offset, out, d / out); }, out, aim);
    var last = null;
    while (!why) {
      var back = moveLength(offset, 0, 0, at.speed, aim);
      if (at.a + back + body.hz > road.room) return { why: last || { kind: 'junction' }, far: at.a };
      var home = copy(at);
      last = drive(body, road, list, home, function (d) { return curve(offset, 0, 0, back, d / back); }, back, aim);
      if (!last && home.a > first.a + first.pace * home.time) {
        /* in lane again, with room to stop behind what is next there */
        var end = { length: home.a - from.a, time: home.time, points: home.points };
        last = drive(body, road, list, copy(home), function () { return { s: 0, m: 0 }; },
          home.speed * home.speed / (2 * BRAKE) + 1, 0);
        if (!last) return end;
      }
      why = drive(body, road, list, at, function () { return { s: offset, m: 0 }; }, HOLD_STEP, aim);
    }
    return { why: why, far: at.a };
  }

  /* First thing in the lane if the cruiser just drives on, and the metres
     from its bumper, whether it stands or drives. */
  function ahead(body, road, list, from) {
    var best = { blocker: null, gap: Infinity, a: -Infinity, pace: 0 };
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      var side = o.hx * Math.abs(o.cos) + o.hz * Math.abs(o.sin);
      var length = o.hz * Math.abs(o.cos) + o.hx * Math.abs(o.sin);
      if (Math.abs(o.s) > side + body.hx + ROOM_FIXED) continue;
      var gap = o.a - length - body.hz;
      if (o.a > 0 && gap < best.gap) best = { blocker: o.what, gap: Math.max(0, gap), a: o.a, pace: o.va };
    }
    return best;
  }

  function plan(v, options) {
    options = options || {};
    var road = roadOf(v, options.next), from = road && stand(v, road);
    if (!from) return { ok: false, reason: 'road', blocker: null, gap: Infinity };
    var body = bodyOf(v), list = gather(v, road, options.ignore);
    var first = ahead(body, road, list, from);
    var want = Math.max(options.speed || Math.max(from.speed, 8), 3);
    var best = null, wrong = null;

    function take(run, offset, aim, cost) {
      if (best && best.cost <= cost) return;
      var reach = Math.abs(offset) + body.hx;
      best = { ok: true, offset: offset, speed: aim, time: run.time, length: run.length, points: run.points,
        road: offset > 0 && reach > road.tarmac ? 'shoulder' : offset < 0 && reach > LANE ? 'oncoming' : 'lane',
        blocker: first.blocker, gap: first.gap, cost: cost };
    }

    /* the lane itself: clear for as far as he sees and could stop in */
    var look = Math.min(road.room, Math.max(LOOK_MIN, want * 2 + want * want / (2 * BRAKE)));
    var lane = copy(from), into = moveLength(from.s, from.m, 0, from.speed, want);
    var why = into < Infinity ? drive(body, road, list, lane, function (d) {
      return d < into ? curve(from.s, from.m, 0, into, d / into) : { s: 0, m: 0 };
    }, Math.max(look, into), want) : { kind: 'road' };
    if (!why) {
      take({ time: lane.time, length: lane.a - from.a, points: lane.points }, 0, want, 0);
      return finish(best);
    }

    /* a line and its price: slower, further out and over the centre line cost */
    var lines = [];
    for (var k = Math.ceil((road.left + body.hx) / OFFSET_STEP); k * OFFSET_STEP <= road.right - body.hx; k++) {
      var off = k * OFFSET_STEP;
      if (Math.abs(off) < 0.5) continue;
      var price = Math.abs(off) * 0.3 + (off < 0 && body.hx - off > LANE ? 1.5 : 0) +
        (off + body.hx > road.tarmac ? 1 : 0) +
        (options.offset ? Math.abs(off - options.offset) * 0.6 : 0);
      for (var q = 0; q < SPEEDS.length; q++) {
        lines.push({ offset: off, aim: Math.max(3, want * SPEEDS[q]), cost: price + q * 1.2 });
      }
    }
    lines.sort(function (a, b) { return a.cost - b.cost; });
    for (var i = 0; i < lines.length && !best; i++) {
      var run = pass(body, road, list, from, first, lines[i].offset, lines[i].aim);
      if (!run.why) take(run, lines[i].offset, lines[i].aim, lines[i].cost);
      else if (!wrong || run.far > wrong.far) wrong = run;
    }
    if (best) return finish(best);
    return { ok: false, reason: wrong ? wrong.why.kind : why.kind, blocker: first.blocker, gap: first.gap };
  }

  function finish(best) {
    delete best.cost;
    return best;
  }

  /* The rest of the plan from the pose nearest to v, at the speed v has. */
  function holds(v, done, options) {
    if (!done || !done.ok) return false;
    var road = roadOf(v, options && options.next);
    if (!road) return false;
    var pts = done.points, near = 0, best = Infinity, i;
    for (i = 0; i < pts.length; i++) {
      var d = Math.hypot(pts[i].x - v.x, pts[i].z - v.z);
      if (d < best) { best = d; near = i; }
    }
    if (best > 1.5) return false;           /* no longer on it */
    var body = bodyOf(v), list = gather(v, road, options && options.ignore);
    var speed = Math.max(0, v.speed || 0), time = 0;
    for (i = near + 1; i < pts.length; i++) {
      var p = pts[i], way = Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
      var now = faster(speed, done.speed, way);
      time += 2 * way / Math.max(speed + now, 0.5);
      speed = now;
      var dx = p.x - road.x, dz = p.z - road.z;
      if (touches(body, list, dx * road.fx + dz * road.fz, -dx * road.fz + dz * road.fx,
        p.heading - road.heading, time)) return false;
    }
    return true;
  }

  return { plan: plan, holds: holds };
})();
