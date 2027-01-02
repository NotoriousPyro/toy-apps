/* Real Car — js/traffic-trips.js: every civilian driver is on the way
 * somewhere. A destination is a kerbside stop by a real place (a home's
 * drive, a business, the airport, a farm) or the far end of the highway.
 * The driver plans a legal way there, pulls in, waits and sets off again;
 * js/traffic-parking.js says which space by the place is free.
 *
 * RC.trafficTrips = { frame, turn, approach, parked, plan, stops }
 *
 * js/traffic.js does the driving and passes in `net`:
 *   { nodes, edges, rand(), length(edge), speed(edge),
 *     exits(edge, dir) -> [{ e, dir }],        the legal ways on
 *     blocked(edge, dir) -> bool }             a wreck stands there
 * A driver's state is v.trip = { goal, path: [{ e, dir }], phase }. */
window.RC = window.RC || {};
RC.trafficTrips = (function () {
  'use strict';

  var LANE = 1.75;
  var CURB = { street: 3.2, arterial: 3.2, country: 2.7, lane: 0.9 }; /* m right of the lane */
  var HEAD = 22, TAIL = 32;     /* m a stop keeps from either junction */
  var REACH = 60;               /* m a place may lie from its road */
  var PULL_IN = 30;             /* m before the stop the driver moves over */
  var TURN_COST = 4;            /* s */
  var BLOCKED_COST = 1000;
  var STUCK = 30;               /* s standing before another way is tried */
  var PLANS = 1;                /* new destinations a frame, all drivers */

  var plans = 0, stopList = null, stopsFor = null;

  function frame() { plans = PLANS; }

  function civilian(v) {
    return !v.emergency && v.type !== 'cruiser' && !v.directPursuit && !v.burning &&
      !(v.mesh && v.mesh.userData && v.mesh.userData.sirenActive);
  }

  /* ---------- places ---------- */

  function places() {
    var list = [], data = RC.data || {};
    var pois = data.pois || {};
    Object.keys(pois).forEach(function (id) {
      if (isFinite(pois[id].x)) list.push({ name: id, x: pois[id].x, z: pois[id].z });
    });
    ((RC.homeDriveways && RC.homeDriveways.drives) || []).forEach(function (d) {
      if (d.row.lot) list.push({ name: 'home ' + d.id, x: d.row.lot.x, z: d.row.lot.z });
    });
    var nodes = (data.graph && data.graph.nodes) || {};
    [['airport', 'N24'], ['Mill Lane', 'M2'], ['Mill Lane end', 'M3']].forEach(function (p) {
      if (nodes[p[1]]) list.push({ name: p[0], x: nodes[p[1]].x, z: nodes[p[1]].z });
    });
    [['farm', 144, -430], ['farm', 250, 66], ['farm', -150, 266], ['farm', 250, 444]].forEach(function (p) {
      list.push({ name: p[0], x: p[1], z: p[2] });
    });
    return list;
  }

  /* The kerb point by a place: on the nearest road that has room for a
     stop, driving the way that puts the place on the right. */
  function stopFor(net, place) {
    var best = null;
    net.edges.forEach(function (e) {
      if (CURB[e.class] === undefined) return;
      [1, -1].forEach(function (dir) {
        if (dir < 0 && e.oneWay) return;
        var a = net.nodes[dir > 0 ? e.a : e.b], b = net.nodes[dir > 0 ? e.b : e.a];
        var len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < HEAD + TAIL) return;
        var ux = (b.x - a.x) / len, uz = (b.z - a.z) / len;
        var along = (place.x - a.x) * ux + (place.z - a.z) * uz;
        var at = Math.max(HEAD, Math.min(len - TAIL, along));
        var right = (place.x - a.x) * -uz + (place.z - a.z) * ux;
        var dist = Math.hypot(along - at, right);
        if (dist > REACH + TAIL) return;
        var cost = dist + (right < 0 ? 20 : 0);
        if (!best || cost < best.cost) {
          var off = LANE + CURB[e.class];
          best = { e: e, dir: dir, at: at, curb: CURB[e.class], name: place.name, cost: cost,
            x: a.x + ux * at - uz * off, z: a.z + uz * at + ux * off };
        }
      });
    });
    return best;
  }

  function stops(net) {
    if (stopList && stopsFor === net.edges) return stopList;
    stopsFor = net.edges;
    stopList = places().map(function (p) { return stopFor(net, p); }).filter(Boolean);
    /* out of town and gone: down the highway past the map's end */
    net.edges.forEach(function (e) {
      if (e.a === 'H4' && e.b === 'H5') stopList.push({ e: e, dir: 1, through: true, name: 'south' });
    });
    return stopList;
  }

  /* ---------- the way ---------- */

  /* Quickest legal way from where the driver is to the goal, as the roads
     still to turn into. [] when it lies ahead on this road; null if none. */
  function plan(net, from, goal, avoid) {
    if (from.e === goal.e && from.dir === goal.dir &&
        (goal.through || goal.at - from.progress > PULL_IN * 0.6)) return [];
    var open = [{ e: from.e, dir: from.dir, cost: 0, prev: null }], done = [];
    while (open.length) {
      var k = 0;
      for (var i = 1; i < open.length; i++) if (open[i].cost < open[k].cost) k = i;
      var cur = open.splice(k, 1)[0];
      if (cur.prev && cur.e === goal.e && cur.dir === goal.dir) {
        var path = [];
        for (var at = cur; at.prev; at = at.prev) path.unshift({ e: at.e, dir: at.dir });
        return path;
      }
      if (cur.prev) {
        if (done.some(function (d) { return d.e === cur.e && d.dir === cur.dir; })) continue;
        done.push(cur);
      }
      net.exits(cur.e, cur.dir).forEach(function (w) {
        var shut = net.blocked(w.e, w.dir) || (avoid && avoid.e === w.e && avoid.dir === w.dir);
        open.push({ e: w.e, dir: w.dir, prev: cur,
          cost: cur.cost + TURN_COST + net.length(w.e) / net.speed(w.e) + (shut ? BLOCKED_COST : 0) });
      });
    }
    return null;
  }

  function here(v) { return { e: v.edge, dir: v.dir, progress: v.progress }; }

  function depart(v, net, others) {
    if (plans <= 0) return false;
    plans--;
    var list = stops(net);
    for (var tries = 0; tries < 4 && list.length; tries++) {
      var goal = list[Math.floor(net.rand() * list.length)];
      if (!goal.through && Math.hypot(goal.x - v.x, goal.z - v.z) < 150) continue;
      if (!goal.through) goal = RC.trafficParking.space(net, goal, v, others);
      if (!goal) continue;
      var path = plan(net, here(v), goal);
      if (!path) continue;
      v.trip = { goal: goal, path: path, phase: 'drive', stuck: 0 };
      return true;
    }
    return false;
  }

  /* At a junction: the road to turn into, or null for the driver to roam. */
  function turn(v, net, others) {
    var t = v.trip;
    if (!civilian(v)) return null;
    if (!t) {
      if (!depart(v, net, others)) return null;
      t = v.trip;
    }
    var next = t.path[0];
    var ok = next && !net.blocked(next.e, next.dir) && net.exits(v.edge, v.dir).some(function (w) {
      return w.e === next.e && w.dir === next.dir;
    });
    if (!ok) {
      /* off the route (a crash, a wreck ahead): same goal, another way */
      var path = plan(net, here(v), t.goal, t.avoid);
      if (path && !path.length) path = plan(net, { e: v.edge, dir: v.dir, progress: Infinity }, t.goal, t.avoid);
      if (!path || !path.length) { v.trip = null; return null; }
      t.path = path;
    }
    t.avoid = null;
    return t.path.shift();
  }

  /* On the last road: slow down and move to the kerb. Returns null, or
     { cap: m/s, curb: m right of the lane or 0 }. */
  function approach(v, net, dt, others) {
    var t = v.trip, parking = RC.trafficParking;
    /* out in the lane again: the lamp goes off */
    if (v.leftKerb && Math.abs(v.swerve || 0) < 0.4) {
      v.leftKerb = false;
      parking.signal(v, null);
    }
    if (!civilian(v)) return null;
    if (!t) { depart(v, net, others); return null; }
    t.stuck = v.speed < 0.3 ? t.stuck + dt : 0;
    var g = t.goal;
    if (t.path.length || v.turn || v.edge !== g.e || v.dir !== g.dir || g.through) {
      if (t.stuck > STUCK && t.path.length) {
        t.avoid = t.path[0];
        var other = plan(net, here(v), g, t.avoid);
        if (other && other.length) t.path = other;
        t.stuck = 0;
      }
      return null;
    }
    var rest = g.at - v.progress;
    if (rest < -3) { v.trip = null; return null; }      /* driven past: on to another */
    if (rest > PULL_IN + 10) return null;
    /* somebody got there first: the next space, or another place */
    t.check = (t.check || 0) - dt;
    if (t.check <= 0 && rest > 8) {
      t.check = 1;
      if (!parking.clear(net, g, v, others)) {
        var next = parking.space(net, g, v, others, v.progress + 12);
        if (!next) {
          v.trip = null;
          parking.signal(v, null);
          return null;
        }
        t.goal = next;
        return null;
      }
    }
    parking.signal(v, 'right');
    if (rest <= 0.4 || (rest < PULL_IN && t.stuck > 6)) {
      t.phase = 'park';
      parking.signal(v, null);
      t.dwell = 8 + net.rand() * 20;
      t.swerve = v.swerve || 0;
      return { cap: 0, curb: t.swerve };
    }
    return { cap: Math.max(1.2, Math.sqrt(4.4 * Math.max(0, rest))),
      curb: rest < PULL_IN ? g.curb : 0 };
  }

  /* Standing at the kerb. True while it stays; `clear()` says whether
     nothing comes from behind. */
  function parked(v, dt, clear) {
    var t = v.trip;
    if (!t || t.phase !== 'park') return false;
    /* shoved, burning or called away: drive again */
    if (!civilian(v) || Math.abs((v.swerve || 0) - t.swerve) > 0.3) {
      v.trip = null;
      RC.trafficParking.signal(v, null);
      return false;
    }
    v.speed = 0;
    v.steerYaw = (v.steerYaw || 0) * Math.max(0, 1 - 3 * dt);
    t.dwell -= dt;
    if (t.dwell > 0) return true;
    RC.trafficParking.signal(v, 'left');
    if (!clear()) return true;
    v.trip = null;
    v.leftKerb = true;
    v.steerBack = true;                                  /* nose out into the lane */
    return false;
  }

  return { frame: frame, turn: turn, approach: approach, parked: parked, plan: plan, stops: stops };
})();
