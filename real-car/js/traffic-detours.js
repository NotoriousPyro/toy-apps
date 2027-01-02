/* Real Car — js/traffic-detours.js: what ordinary drivers do about a street
 * that stays shut. Police road blocks, fallen rubble and broken-down cars are
 * obstacles like any wreck: js/traffic.js brakes for them and passes where
 * there is room. Where there is none the driver stops well short, waits as in
 * a queue, turns round in three moves and plans another way. Streets found
 * shut are remembered for a while, so others turn off before them.
 *
 * RC.trafficDetours = { frame, obstacles, watch, turning, drive, blocked,
 *   mark, footClear, reset }
 *
 * js/traffic.js passes in `net`:
 *   { width(edge), length(edge), locate(x, z) -> { edge, dist } | null,
 *     turnable(edge) -> bool, trafficNear(v) -> may I turn round here,
 *     shove(v, dx, dz, turn) -> bool } */
window.RC = window.RC || {};
RC.trafficDetours = (function () {
  'use strict';

  var WAIT = 6;          /* s standing behind something before giving up */
  var STUCK = 25;        /* s a car stands mid-road before it counts as broken down */
  var KEEP = 90;         /* s a shut street is remembered */
  var ROOM = 9;          /* m left ahead of the bumper to turn round in */
  var RADIUS = 5.5;      /* m of the turn */
  var PACE = 2.5;        /* m/s while turning */
  var REACH = 60;        /* m an obstacle is looked for */
  var LEFT = 8;          /* s the player's empty car stands before it is just a thing */

  var shut = new Map();  /* 'a|b|dir' -> time it is forgotten */
  var blocks = [], time = 0, scan = 0, turned = false, leftT = 0;
  var pseudo = new WeakMap();

  function key(e, dir) { return e.a + '|' + e.b + '|' + dir; }
  function mark(e, dir, seconds) { shut.set(key(e, dir), time + (seconds || KEEP)); }
  function blocked(e, dir) {
    var until = shut.get(key(e, dir));
    if (until === undefined) return false;
    if (until > time) return true;
    shut.delete(key(e, dir));
    return false;
  }

  /* not on a call: an ambulance or engine with its siren off is one too */
  function quiet(v) {
    return v.type !== 'cruiser' && !v.directPursuit && !v.burning &&
      !(v.mesh && v.mesh.userData && v.mesh.userData.sirenActive);
  }

  function civilian(v) { return !v.emergency && quiet(v); }

  /* A stationary thing as traffic.js sees a car, the same object each time. */
  function thing(source, i, x, z, sx, sz) {
    var list = pseudo.get(source);
    if (!list) pseudo.set(source, list = []);
    var o = list[i] || (list[i] = { speed: 0, fx: 0, fz: -1, wreck: true, obstacle: true,
      mesh: { userData: { size: { x: sx, z: sz } } } });
    o.x = x; o.z = z; o.wreck = true;
    return o;
  }

  /* points two metres apart over a rectangle, a dozen at most */
  function cover(q, out) {
    var nx = Math.max(1, Math.min(4, Math.round((q.x1 - q.x0) / 2)));
    var nz = Math.max(1, Math.min(3, Math.round((q.z1 - q.z0) / 2)));
    for (var i = 0; i < nx; i++) {
      for (var j = 0; j < nz; j++) {
        out.push(thing(q, i * 3 + j, q.x0 + (q.x1 - q.x0) * (i + 0.5) / nx,
          q.z0 + (q.z1 - q.z0) * (j + 0.5) / nz, 2, 2));
      }
    }
  }

  /* The player's own car with nobody in it, standing still. */
  function empty() {
    var mine = RC.car && RC.car.state, walker = RC.player && RC.player.state;
    return !!(mine && mine.pos && walker && walker.mode === 'foot' &&
      Math.abs(mine.speed || 0) < 0.3);
  }

  /* After a reasonable wait an ordinary driver stops taking it for a car
     with somebody in it, and passes it or turns round like any other thing. */
  function abandoned(v) { return leftT > LEFT && quiet(v); }

  /* the car as an obstacle, facing as it was left */
  function own() {
    var mine = RC.car.state, o = thing(mine, 0, mine.pos.x, mine.pos.z, 1.9, 4.4);
    o.fx = -Math.sin(mine.heading); o.fz = -Math.cos(mine.heading);
    return o;
  }

  function frame(dt, net) {
    time += dt;
    leftT = empty() ? leftT + dt : 0;
    turned = false;
    scan -= dt;
    if (scan > 0) return;
    scan = 0.5;
    blocks = [];
    var count = new Map();
    ((RC.police && RC.police.roadblocks) || []).forEach(function (rb) {
      if (!rb.mesh) return;
      /* a cruiser across the road: its length lies along its own z axis */
      var h = rb.mesh.rotation.y, ax = -Math.sin(h), az = -Math.cos(h);
      blocks.push(thing(rb, 0, rb.x + ax * 1.3, rb.z + az * 1.3, 2, 2),
        thing(rb, 1, rb.x - ax * 1.3, rb.z - az * 1.3, 2, 2));
      var at = net.locate(rb.x, rb.z);
      if (at) count.set(at.edge, (count.get(at.edge) || 0) + 1);
    });
    /* two cars across close the street: plan round it from further off */
    count.forEach(function (n, e) {
      if (n > 1) { mark(e, 1, 5); mark(e, -1, 5); }
    });
  }

  /* What stands about near v that the road lists of traffic.js do not have,
     plus the cars without a driver and broken-down ones, to be passed. */
  function obstacles(v, standing, vehicles) {
    if (!civilian(v)) return abandoned(v) ? standing.concat(own()) : standing;
    var out = standing.slice();
    function near(o) { return Math.abs(o.x - v.x) < REACH && Math.abs(o.z - v.z) < REACH; }
    blocks.forEach(function (o) { if (near(o)) out.push(o); });
    if (RC.structuralDebris) {
      RC.structuralDebris.near(v.x, v.z, 30).forEach(function (q) { cover(q, out); });
    }
    function stuck(car) {
      if (car === v || !near(car)) return;
      var size = (car.mesh && car.mesh.userData && car.mesh.userData.size) || { x: 1.9, z: 4.4 };
      var o = thing(car, 0, car.x, car.z, size.x, size.z);
      o.fx = car.fx || 0; o.fz = car.fz === undefined ? -1 : car.fz;
      out.push(o);
    }
    standing.forEach(function (car) { if (!(car.speed > 0.3)) stuck(car); });
    /* the player's own car, left standing in the road */
    if (empty() && near(RC.car.state.pos)) out.push(own());
    vehicles.forEach(function (car) {
      if (!car.dead && !(car.speed > 0.3) && car.brokenDown) stuck(car);
      else if (pseudo.has(car) && pseudo.get(car)[0]) pseudo.get(car)[0].wreck = false;
    });
    return out;
  }

  /* Nobody on foot where the pass would go: `side` m right of the lane, as
     far as `ahead` m and a little beyond. */
  function footClear(v, f, side, ahead) {
    if (!RC.pedestrians || !RC.pedestrians.near) return true;
    var lane = v.swerve || 0;
    return !RC.pedestrians.near(v.x, v.z, ahead + 10).some(function (p) {
      var x = p.x - v.x, z = p.z - v.z, a = x * f.x + z * f.z;
      var l = x * -f.z + z * f.x + lane;
      return a > -2 && a < ahead + 8 && Math.abs(l - side) < 1.6;
    });
  }

  /* The nearest thing in v's lane that is not going to move. */
  function ahead(v, list) {
    var best = null, bestA = 25;
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (o === v || !(o.wreck || o.blockT > WAIT) || o.speed > 0.3) continue;
      var x = o.x - v.x, z = o.z - v.z, a = x * v.fx + z * v.fz;
      if (a > 0 && a < bestA && Math.abs(x * -v.fz + z * v.fx) < 2.4) { best = o; bestA = a; }
    }
    return best && { what: best, a: bestA };
  }

  /* Called once a frame for a driver on the road, with everything around it.
     Returns a speed cap, or null for none. */
  function watch(v, dt, list, net) {
    if (!civilian(v)) { v.blockT = 0; return null; }
    /* mid-road, not held at a junction: a car that never moves is broken down */
    var mid = !v.turn && net.length(v.edge) - v.progress > 45;
    var queued = list.some(function (o) {
      if (o === v) return false;
      var x = o.x - v.x, z = o.z - v.z, a = x * v.fx + z * v.fz;
      return a > 0.5 && a < 14 && Math.abs(x * -v.fz + z * v.fx) < 2.4;
    });
    v.stillT = v.speed < 0.3 && mid && !queued ? (v.stillT || 0) + dt : 0;
    v.brokenDown = v.stillT > STUCK ||
      !!(RC.aiVehicleDamage && v.speed < 0.3 && !RC.aiVehicleDamage.mobile(v.mesh));
    /* under way round it; a pass that has come to a halt has failed */
    if (v.turn || v.wreckPass && v.speed > 0.3) { v.blockT = 0; return null; }
    var p = v.wreckPass;
    var b = ahead(v, list) || p && p.wreck &&
      { what: p, a: (p.x - v.x) * v.fx + (p.z - v.z) * v.fz };
    if (!b) { v.blockT = 0; return null; }
    var size = v.mesh.userData && v.mesh.userData.size;
    var half = size ? size.z / 2 : 2.2;
    var room = b.a - half - ((b.what.mesh && b.what.mesh.userData.size ?
      b.what.mesh.userData.size.z : 4.4) / 2);
    var cap = Math.sqrt(2 * 5 * Math.max(0, room - ROOM + 3));
    if (v.speed > 0.3) { v.blockT = 0; return cap; }
    v.blockT = (v.blockT || 0) + dt;
    if (v.blockT > WAIT) {
      mark(v.edge, v.dir);
      if (!turned && net.turnable(v.edge) && v.progress > 10 &&
          net.length(v.edge) - v.progress > 12 && net.trafficNear(v)) {
        turned = true;               /* one new way a frame */
        begin(v);
      }
    }
    return cap;
  }

  function begin(v) {
    v.uturn = { angle: 0, wait: 0.5, gear: 1 };
    v.body = null;
    v.overtake = v.wreckPass = null;
    v.wreckReturn = false;
    v.steerYaw = v.steerYaw || 0;
    v.blockT = 0;
  }

  function turning(v) { return !!v.uturn; }

  /* Forward on left lock, back on right lock, forward again: 70, 40 and 70
     degrees. The road frame flips only when the car faces the other way. */
  function drive(v, dt, net) {
    var u = v.uturn, deg = u.angle * 180 / Math.PI;
    var gear = deg >= 70 && deg < 110 ? -1 : 1;
    if (gear !== u.gear) { u.gear = gear; u.wait = 0.6; }
    v.speed = 0;
    if (u.wait > 0) { u.wait -= dt; return; }
    if (!net.trafficNear(v, true)) return;
    var turn = Math.min(Math.PI - u.angle, PACE * dt / RADIUS), go = turn * RADIUS * gear;
    var h = v.mesh.rotation.y + turn / 2;
    if (!net.shove(v, -Math.sin(h) * go, -Math.cos(h) * go, turn)) return;
    v.knockYaw -= turn;
    v.steerYaw -= turn;
    v.speed = PACE;
    u.angle += turn;
    if (u.angle < Math.PI - 1e-6) return;
    var off = net.offset(v);
    v.dir = -v.dir;
    v.progress = net.length(v.edge) - v.progress;
    v.swerve = -off - net.lane;
    v.steerYaw += Math.PI;
    v.uturn = null;
    v.steerBack = true;
    v.speed = 0;
    if (v.trip) {
      var t = v.trip, k = key(v.edge, v.dir);
      t.path = [];
      t.stuck = 0;
      t.turns = t.turns || {};
      t.turns[k] = (t.turns[k] || 0) + 1;
      if (t.turns[k] > 1) v.trip = null;      /* no way there: somewhere else */
    }
  }

  function reset() { shut.clear(); blocks = []; scan = 0; leftT = 0; }

  return { frame: frame, obstacles: obstacles, watch: watch, turning: turning, drive: drive,
    blocked: blocked, mark: mark, abandoned: abandoned, footClear: footClear, reset: reset };
})();
