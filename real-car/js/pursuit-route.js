/* Cruiser routing. Pass simulation seconds and the populated police collision
 * grid's blocked(x,z,radius) query. Only use the read-only satnav preview. */
RC.pursuitRoute = (function () {
  'use strict';
  var memory = new WeakMap();

  function distance(a, b) { return Math.hypot(b.x - a.x, b.z - a.z); }
  function interpolate(a, b, t) {
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  }

  function progress(m, v, player, time) {
    var d = distance(v, player), e = v.edge;
    if (m.best == null || d < m.best - 5 || time - m.since > 12) {
      m.best = d;
      m.since = time;
      m.seen = new Set();
      m.loop = false;
    }
    // A reversal counts even when both directions share one edge object.
    var segment = e && [e.a, e.b, v.dir].join('/');
    if (segment && segment !== m.segment) {
      if (m.seen.has(segment)) m.loop = true;
      m.seen.add(segment);
    }
    m.segment = segment;
    return d > 8 && (m.loop || time - m.since > 6);
  }

  function select(v, target, time, options) {
    var player = target.pos || target, graph = RC.world.graph;
    if (!graph || !RC.satnav || !options || !options.blocked) return null;
    var m = memory.get(v);
    if (!m || time < m.time) {
      m = {};
      memory.set(v, m);
    }
    m.time = time;
    var stalled = progress(m, v, player, time), old = m.plan;
    var size = v.mesh && v.mesh.userData.size;
    var radius = Math.max(1.8, size ? size.x / 2 + 0.4 : 0);
    function clear(a, b) {
      var count = Math.ceil(distance(a, b));
      for (var i = 1; i <= count; i++) {
        var p = interpolate(a, b, i / count);
        if (options.blocked(p.x, p.z, radius)) return false;
        // The police grid already pads obstacles by 1.8 m on each side.
        if (radius > 1.8) {
          var scale = (radius - 1.8) / distance(a, b);
          var x = (b.z - a.z) * scale, z = (a.x - b.x) * scale;
          if (options.blocked(p.x + x, p.z + z, 1.8) ||
              options.blocked(p.x - x, p.z - z, 1.8)) return false;
        }
      }
      return true;
    }

    if (old) {
      while (old.points.length > 1 && distance(v, old.points[0]) < 5 &&
          clear(v, old.points[1])) old.points.shift();
      old.aim = old.points[0];
    }
    if (time < m.refresh && stalled === m.stalled &&
        (!old || distance(player, m.player) < 9 && clear(v, old.aim))) return old;
    m.refresh = time + 0.5;
    m.stalled = stalled;
    m.player = { x: player.x, z: player.z };

    var lead = options.lead == null ? distance(v, player) / 30 : options.lead;
    var advance = Math.max(0, Math.min(2.5, lead)) * (target.speed || 0);
    var goal = { x: player.x, z: player.z };
    if (Number.isFinite(target.heading)) {
      var predicted = { x: player.x - Math.sin(target.heading) * advance,
        z: player.z - Math.cos(target.heading) * advance };
      if (clear(player, predicted)) goal = predicted;
    }

    // A steady gap can trip the stall timer on a straight chase. Check
    // the whole shortcut, including junctions between consecutive streets.
    function alongRoad() {
      var steps = Math.max(1, Math.ceil(distance(v, goal) / 10));
      for (var i = 0; i <= steps; i++) {
        var road = RC.world.nearestRoad(interpolate(v, goal, i / steps));
        if (road.dist > RC.roads.widths[road.class] / 2) return false;
      }
      return true;
    }
    var paved = distance(v, goal) < 160 && alongRoad();
    var best, retained;
    function consider(mode, points, keep) {
      var a = v, fx = v.fx, fz = v.fz, speed = Math.abs(v.speed || 0), seconds = 0;
      for (var i = 0; i < points.length; i++) {
        var b = points[i], length = distance(a, b);
        if (!length) continue;
        if (!clear(a, b)) return;
        var dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
        var grass = b.terrain, limit = grass ? 14 : 24, grip = grass ? 4 : 8;
        var angle = Math.acos(Math.max(-1, Math.min(1, (fx || 0) * dx + (fz || 0) * dz)));
        // Slow to corner at the available radius, then accelerate out.
        var turnRadius = Math.max(5, Math.min(30, length / 2) / Math.max(0.2, angle));
        var entry = Math.min(speed, limit, Math.sqrt(grip * turnRadius));
        seconds += (speed - entry) / grip + angle * 5 / Math.max(4, entry);
        if (!i && angle > 2) seconds += 5;   // turning round takes several moves
        speed = Math.min(limit, Math.sqrt(entry * entry + 2 * grip * length));
        var accelerating = (speed * speed - entry * entry) / (2 * grip);
        seconds += (speed - entry) / grip + (length - accelerating) / limit;
        a = b;
        fx = dx;
        fz = dz;
      }
      if (stalled && !paved && mode === 'road') seconds += 6;
      var plan = { mode: mode, points: points, aim: points[0], intercept: goal,
        seconds: seconds, stalled: stalled, loop: m.loop };
      if (keep) retained = plan;
      if (!best || seconds < best.seconds) best = plan;
    }

    function finish(points, terrain) {
      points.push({ x: goal.x, z: goal.z, terrain: terrain });
      return points;
    }
    function road(start, join) {
      var route = RC.satnav.route(start, goal);
      if (!route.ok || route.blocked) return;
      var points = route.points.map(function (p) { return { x: p.x, z: p.z }; });
      if (points.length && distance(start, points[0]) < 5) points.shift();
      if (points.length && distance(goal, points[points.length - 1]) < 5) points.pop();
      if (points.length && route.join > 5) points[0].terrain = true;
      if (join) points.unshift(join);
      consider(join ? 'rejoin' : 'road', finish(points, route.gap > 5 || (!points.length && route.join > 5)));
    }

    if (old && !stalled && (!paved || old.mode === 'road') && distance(old.intercept, goal) < 12) {
      consider(old.mode, finish(old.points.slice(0, -1), old.points[old.points.length - 1].terrain), true);
    }
    road(v);
    if (!paved && distance(v, goal) < 160) consider('direct', finish([], true));

    // Try nearby surface streets beyond the nearest road, including across
    // an open field. Never project onto the chord of a ramp or raised road.
    if (!best || stalled || best.seconds > distance(v, goal) / 14 + 1) {
      var joins = [];
      function closest(e, point) {
        var a = graph.nodes[e.a], b = graph.nodes[e.b], dx = b.x - a.x, dz = b.z - a.z;
        var t = ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz);
        return interpolate(a, b, Math.max(0, Math.min(1, t)));
      }
      function onEdge(e, point) {
        return distance(point, closest(e, point)) < 6;
      }
      // Adjacent edges share junctions. Driving along the current road
      // to one of those junctions must not be priced as crossing grass.
      var streets = graph.edges.filter(function (e) {
        return e.class !== 'ramp' && e.class !== 'highway';
      });
      var under = streets.filter(function (e) { return onEdge(e, v); });
      streets.forEach(function (e) {
        var p = closest(e, v), d = distance(v, p);
        if (d > 6 && d < 105 && !under.some(function (u) { return onEdge(u, p); }) && clear(v, p)) {
          joins.push({ point: p, cost: d / 14 + distance(p, goal) / 24 });
        }
      });
      joins.sort(function (a, b) { return a.cost - b.cost; });
      joins.slice(0, 3).forEach(function (j) {
        road(j.point, { x: j.point.x, z: j.point.z, terrain: true });
      });
    }
    if (retained && retained.seconds < best.seconds * 1.15 + 0.5) best = retained;
    m.plan = best || null;
    return m.plan;
  }

  function next(plan, id) {
    if (!plan || (plan.loop && plan.points.length === 1) || plan.mode === 'direct' || plan.aim.terrain) return null;
    var graph = RC.world.graph, node = graph.nodes[id], best = 0.7, choice = null;
    var aim = plan.points.find(function (p) { return distance(node, p) > 5; });
    if (!aim) return null;
    graph.edges.forEach(function (e) {
      var dir = e.a === id ? 1 : e.b === id && !e.oneWay ? -1 : 0;
      if (!dir) return;
      var end = graph.nodes[dir > 0 ? e.b : e.a];
      var dot = ((aim.x - node.x) * (end.x - node.x) + (aim.z - node.z) * (end.z - node.z)) /
        (distance(node, aim) * distance(node, end));
      if (dot > best) {
        best = dot;
        choice = { edge: e, dir: dir };
      }
    });
    return choice;
  }

  return { select: select, next: next, reset: function (v) { memory.delete(v); } };
})();
