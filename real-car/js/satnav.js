/* Real Car — satnav: driving directions over the real road network.
 *
 * RC.satnav = {
 *   start(target)   guide him there. target: an id from the destination list
 *                   (RC.minimap3d.destinations()) or RC.data.pois, or a point
 *                   { x, z, name?, approach? }. Returns the state
 *   stop()          no guidance
 *   mission         a second route beside his own, with the same state,
 *                   start() and stop(): the way to the mission's objective
 *                   (js/mission-guide.js)
 *   update(dt)      every frame while playing: follows him along both routes
 *                   and plans each again after a missed turn
 *   state           what a display needs, always the same object:
 *     status        'idle' | 'driving' | 'arrived' | 'unreachable'
 *     reason        why unreachable: 'unknown', 'outside', 'no-access',
 *                   'no-road'; else null
 *     target        { id, name, x, z, radius, approach }
 *     route         the route below, or null
 *     version       counts up with every new route: draw the line again then
 *     progress      m driven along route.points
 *     remaining     m to go, with the way back to the road when he left it
 *     next          the manoeuvre ahead, with .distance in m from here
 *     offRoad       m from here to the route when he is beside the road, or 0
 *   route(from, target)   plans only, for a preview: from { x, z, heading? }.
 *                   Returns { ok: true, ...route } or { ok: false, reason }
 * }
 *
 * A route: {
 *   points       [{ x, z, at }] along the middle of the roads, at = m from
 *                the start; ends where he leaves the road for the target, or
 *                on its driveway
 *   length       m
 *   manoeuvres   [{ type, at, x, z, road }], the last one is 'arrive'.
 *                type: 'left', 'right', 'slight-left', 'slight-right',
 *                'straight' (onto another road), 'ramp-left', 'ramp-right',
 *                'u-turn', 'arrive'; road is a name or ''. 'arrive' has
 *                side: 'left' | 'right' | 'ahead'
 *   join         m from the start position to the first point
 *   gap          m from the last point to the target, across the pavement or
 *                open ground
 *   leg          [{ x, z }] from the last point to the target, round what
 *                stands between them when the target is a picked spot
 *   blocked      true when something stands between him and the first point:
 *                do not draw a line from him to it then
 * }
 *
 * The roads are RC.world's: the graph for junctions and one-way rules, the
 * drawn centre lines for the shape. A closed-road barrier cuts its road.
 * Roads are joined only at junctions, so a route never changes road where two
 * merely pass near each other. He turns round in the road only when he faces
 * the wrong way and going round would take much longer. */
window.RC = window.RC || {};
RC.satnav = (function () {
  'use strict';

  var SPEED = { street: 12, arterial: 15, country: 19, highway: 26, ramp: 13, lane: 8 }; /* m/s */
  var TURN_COST = 4;          /* s a turn takes */
  var U_TURN_COST = 25;       /* s, turning round in the road, */
  var U_TURN_HIGHWAY = 90;    /*   and on the highway */
  var STRAIGHT = 0.35;        /* rad: less is straight on, */
  var SLIGHT = 0.95;          /*   less than this a slight turn */
  var BARRIER_ROOM = 6;       /* m before a closed-road barrier the road ends */
  var EDGE = 580;             /* m: the map ends here */
  var SEARCH = 150;           /* m further than the nearest road he may join */
  var DRIVEWAY = 6;           /* m from the middle of a driveway counts as on it */
  var ARRIVED = 12;           /* m */
  var CELL = 8;               /* m: the step of a walk round what is in the way */
  var CELLS = 6000;           /*   and how many are tried before giving up */
  var LOST_AFTER = 0.6;       /* s off the route before it is planned again */
  var WRONG_WAY = 1.5;        /* s against the route, likewise */

  /* Streets by the line they run on; the other roads have no name. */
  var NAMES = {
    x: { '-500': '1st Ave', '-400': '2nd Ave', '-300': 'Central Ave', '-200': '4th Ave', '-100': '5th Ave' },
    z: { '-500': 'North St', '-300': 'Main St', '-100': 'South St' }
  };

  var links = null;           /* { a, b, cls, oneWay, pts, at, len, name } */
  var from = {};              /* node id -> [{ link, dir }] that leave it */
  var driveways = [];         /* { x, z, ux, uz, len }, x, z at the road end */
  var walls = null, wallsOf = -1;

  function world() {
    var scene = RC.core && RC.core.scene;
    return scene && scene.getObjectByName('world');
  }

  /* ---------- the road network ---------- */

  function nameOf(a, b, cls) {
    if (cls === 'lane') return 'Mill Lane';      /* the only one there is */
    if (cls !== 'street' && cls !== 'arterial') return cls === 'highway' ? 'Highway' : '';
    return (a.x === b.x ? NAMES.x[a.x] : a.z === b.z ? NAMES.z[a.z] : '') || '';
  }

  function measure(link) {
    var at = 0;
    link.at = link.pts.map(function (p, i) {
      if (i) at += Math.hypot(p.x - link.pts[i - 1].x, p.z - link.pts[i - 1].z);
      return at;
    });
    link.len = at;
    return link;
  }

  function add(a, b, cls, oneWay, pts, name) {
    var link = measure({ a: a, b: b, cls: cls, oneWay: !!oneWay, pts: pts, name: name });
    links.push(link);
    (from[a] = from[a] || []).push({ link: link, dir: 1 });
    if (!oneWay) (from[b] = from[b] || []).push({ link: link, dir: -1 });
  }

  /* The part of a road before the barrier that closes it: the side that
     leads somewhere. */
  function cut(a, b, barriers, degree) {
    var dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz), found = null;
    barriers.forEach(function (o) {
      var s = ((o.position.x - a.x) * dx + (o.position.z - a.z) * dz) / len;
      var off = Math.abs((o.position.x - a.x) * dz - (o.position.z - a.z) * dx) / len;
      if (s > 0 && s < len && off < 3) found = s;
    });
    if (found === null) return null;
    var keepA = degree.a >= degree.b;
    var s = found + (keepA ? -BARRIER_ROOM : BARRIER_ROOM);
    return { keepA: keepA, end: { x: a.x + dx * s / len, z: a.z + dz * s / len } };
  }

  function build() {
    var graph = RC.world && RC.world.graph, root = world();
    if (!graph || !root) return false;
    var nodes = graph.nodes, degree = {}, out = {};
    graph.edges.forEach(function (e) {
      degree[e.a] = (degree[e.a] || 0) + 1;
      degree[e.b] = (degree[e.b] || 0) + 1;
      if (e.class === 'ramp') out[e.a] = e;
    });
    var barriers = root.children.filter(function (o) { return o.name === 'road-closed-barrier'; });
    links = [];
    from = {};
    graph.edges.forEach(function (e, i) {
      var a = nodes[e.a], b = nodes[e.b];
      if (!a || !b || e.class === 'ramp') return;
      var closed = cut(a, b, barriers, { a: degree[e.a], b: degree[e.b] });
      var ends = [{ x: a.x, z: a.z }, { x: b.x, z: b.z }];
      if (closed) ends[closed.keepA ? 1 : 0] = closed.end;
      add(closed && !closed.keepA ? 'closed' + i : e.a, closed && closed.keepA ? 'closed' + i : e.b,
        e.class, e.oneWay, ends, nameOf(a, b, e.class));
    });
    /* a ramp is one curve through its in-between nodes, as it is drawn */
    var curves = {};
    RC.world.roadSegments.forEach(function (s) {
      if (s.cls !== 'ramp' || !s.edge) return;
      var pts = curves[s.edge[0] + '|' + s.edge[1]] = curves[s.edge[0] + '|' + s.edge[1]] ||
        [{ x: s.ax, z: s.az }];
      pts.push({ x: s.bx, z: s.bz });
    });
    graph.edges.forEach(function (e) {
      if (e.class !== 'ramp' || nodes[e.a].class === 'ramp') return;
      var last = e, straight = [nodes[e.a], nodes[e.b]];
      while (nodes[last.b].class === 'ramp' && out[last.b] && straight.length < 9) {
        last = out[last.b];
        straight.push(nodes[last.b]);
      }
      add(e.a, last.b, 'ramp', e.oneWay, curves[e.a + '|' + e.b] || straight, '');
    });
    driveways = [];
    root.children.forEach(function (o) {
      if (o.name !== 'driveway' || !o.userData.size) return;
      var half = o.userData.size.z / 2, ux = Math.sin(o.rotation.y), uz = Math.cos(o.rotation.y);
      var ends = [-1, 1].map(function (s) {
        return { x: o.position.x + s * ux * half, z: o.position.z + s * uz * half, ux: -s * ux, uz: -s * uz, len: 2 * half };
      });
      var d = ends.map(function (p) { return near(p)[0].dist; });
      driveways.push(ends[d[0] <= d[1] ? 0 : 1]);
    });
    return true;
  }

  /* Every road by its distance from p: { link, s, x, z, dist }. */
  function near(p) {
    return links.map(function (link) {
      var best = { link: link, s: 0, x: 0, z: 0, dist: Infinity };
      for (var i = 1; i < link.pts.length; i++) {
        var a = link.pts[i - 1], b = link.pts[i], dx = b.x - a.x, dz = b.z - a.z;
        var t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        var x = a.x + dx * t, z = a.z + dz * t, d = Math.hypot(p.x - x, p.z - z);
        if (d < best.dist) {
          best.dist = d;
          best.x = x;
          best.z = z;
          best.s = link.at[i - 1] + (link.at[i] - link.at[i - 1]) * t;
        }
      }
      return best;
    }).sort(function (a, b) { return a.dist - b.dist; });
  }

  /* ---------- what stands in the way beside the roads ---------- */

  function findWalls(root) {
    if (walls && wallsOf === root.children.length) return walls;
    wallsOf = root.children.length;
    walls = root.children.filter(function (o) {
      var size = o.userData.size;
      if (!size || !size.x || !size.z) return false;
      if (/^(fence|guardrail|pond)/.test(o.name)) return true;
      return size.height > 2 && Math.min(size.x, size.z) > 4.8 &&
        !/tree|bush|gantry|vehicle|truck|ambulance|sedan|van/i.test(o.name);
    }).map(function (o) {
      return { x: o.position.x, z: o.position.z, cos: Math.cos(o.rotation.y), sin: Math.sin(o.rotation.y),
        hx: o.userData.size.x / 2, hz: o.userData.size.z / 2 };
    });
    return walls;
  }

  /* Nothing between the two points, but for what either stands in. */
  function clear(a, b) {
    return !findWalls(world()).some(function (w) {
      function local(p) {
        var dx = p.x - w.x, dz = p.z - w.z;
        return [dx * w.cos - dz * w.sin, dx * w.sin + dz * w.cos];
      }
      var p = local(a), q = local(b), half = [w.hx, w.hz], t0 = 0, t1 = 1;
      if (Math.min(w.hx, w.hz) > 1 && [p, q].some(function (e) {
        return Math.abs(e[0]) <= w.hx && Math.abs(e[1]) <= w.hz;
      })) return false;
      for (var i = 0; i < 2; i++) {
        var d = q[i] - p[i];
        if (Math.abs(d) < 1e-6) {
          if (Math.abs(p[i]) > half[i]) return false;
          continue;
        }
        var u = (-half[i] - p[i]) / d, v = (half[i] - p[i]) / d;
        t0 = Math.max(t0, Math.min(u, v));
        t1 = Math.min(t1, Math.max(u, v));
      }
      return t0 < t1;
    });
  }

  /* Where p meets the road: straight across, or along its driveway. */
  function access(p, useDrive) {
    var list = near(p), best = null;
    for (var i = 0; i < list.length && list[i].dist <= list[0].dist + SEARCH; i++) {
      if (clear(p, list[i])) { best = list[i]; break; }
    }
    var drive = null, off = DRIVEWAY;
    driveways.forEach(function (d) {
      var s = Math.max(0, Math.min(d.len, (p.x - d.x) * d.ux + (p.z - d.z) * d.uz));
      var on = { x: d.x + d.ux * s, z: d.z + d.uz * s };
      var gap = Math.hypot(p.x - on.x, p.z - on.z);
      if (s > 1 && gap <= off) { off = gap; drive = { road: d, on: on, gap: gap }; }
    });
    if (drive && (useDrive || !best || best.dist > 12)) {
      var foot = near(drive.road)[0];
      return { link: foot.link, s: foot.s, gap: drive.gap, clear: true,
        lane: [{ x: drive.road.x, z: drive.road.z }, drive.on] };
    }
    if (!best) return list[0] && { link: list[0].link, s: list[0].s, gap: list[0].dist, clear: false, lane: [] };
    return { link: best.link, s: best.s, gap: best.dist, clear: true, lane: [] };
  }

  /* The way on foot from a point to a road it can be seen from, round fences
     and houses: [road point, ..., p], or null if it is shut in. */
  function around(p) {
    var queue = [{ x: p.x, z: p.z, prev: null }], seen = { '0,0': true };
    for (var head = 0; head < queue.length && head < CELLS; head++) {
      var c = queue[head], road = near(c)[0];
      if (clear(c, road)) {
        var path = [road];
        for (var at = c; at; at = at.prev) path.push(at);
        /* straight from each corner to the furthest one in sight */
        var out = [{ x: road.x, z: road.z }], i = 0;
        while (i < path.length - 1) {
          var j = path.length - 1;
          while (j > i + 1 && !clear(path[i], path[j])) j--;
          out.push({ x: path[j].x, z: path[j].z });
          i = j;
        }
        return out;
      }
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
        var i = Math.round((c.x - p.x) / CELL) + d[0], j = Math.round((c.z - p.z) / CELL) + d[1];
        var next = { x: p.x + i * CELL, z: p.z + j * CELL, prev: c };
        if (seen[i + ',' + j] || Math.abs(next.x) > EDGE || Math.abs(next.z) > EDGE || !clear(c, next)) return;
        seen[i + ',' + j] = true;
        queue.push(next);
      });
    }
    return null;
  }

  /* How far along the walk from the road, and how far off it, he is. */
  function beside(leg, p) {
    var best = { d: Infinity, left: 0 }, after = 0;
    for (var i = leg.length - 1; i > 0; i--) {
      var a = leg[i - 1], b = leg[i], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
      var t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (len * len || 1)));
      var d = Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
      if (d < best.d) best = { d: d, left: after + len * (1 - t) };
      after += len;
    }
    return best;
  }

  /* ---------- the way ---------- */

  /* Which way a link runs at s, driven in direction dir. */
  function tangent(link, s, dir) {
    var i = 1;
    while (i < link.pts.length - 1 && link.at[i] < s) i++;
    var a = link.pts[i - 1], b = link.pts[i], d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: (b.x - a.x) / d * dir, z: (b.z - a.z) / d * dir };
  }

  /* rad from direction a to b, to the right above 0. North is -z. */
  function turn(a, b) {
    return Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z);
  }

  function leaving(step) { return tangent(step.link, step.dir > 0 ? 0 : step.link.len, step.dir); }
  function reaching(step) { return tangent(step.link, step.dir > 0 ? step.link.len : 0, step.dir); }
  function seconds(link, metres) { return metres / (SPEED[link.cls] || 12); }

  /* The quickest way as a list of { link, dir, s0, s1 }. Each road is
     searched in each direction, so that turning round at a junction can be
     refused: only a dead end allows it. */
  function search(start, goal, heading) {
    var open = [], done = [], best = null;
    function push(step, cost, prev) {
      var link = step.link, s0 = step.s0;
      if (link === goal.link && (goal.s - s0) * step.dir >= -0.01) {
        var total = cost + seconds(link, Math.abs(goal.s - s0));
        if (!best || total < best.cost) {
          best = { cost: total, step: { link: link, dir: step.dir, s0: s0, s1: goal.s }, prev: prev };
        }
      }
      var end = step.dir > 0 ? link.len : 0;
      open.push({ cost: cost + seconds(link, Math.abs(end - s0)),
        step: { link: link, dir: step.dir, s0: s0, s1: end }, prev: prev });
    }
    [1, -1].forEach(function (dir) {
      if (dir < 0 && start.link.oneWay) return;
      var back = false;
      if (typeof heading === 'number') {
        var t = tangent(start.link, start.s, dir);
        back = -Math.sin(heading) * t.x - Math.cos(heading) * t.z < -0.3;
      }
      push({ link: start.link, dir: dir, s0: start.s }, !back ? 0 :
        start.link.cls === 'highway' ? U_TURN_HIGHWAY : U_TURN_COST, null);
    });
    while (open.length) {
      var k = 0;
      for (var i = 1; i < open.length; i++) if (open[i].cost < open[k].cost) k = i;
      var cur = open.splice(k, 1)[0];
      if (best && cur.cost >= best.cost) break;
      if (done.some(function (d) { return d.link === cur.step.link && d.dir === cur.step.dir; })) continue;
      done.push(cur.step);
      var ways = from[cur.step.dir > 0 ? cur.step.link.b : cur.step.link.a] || [];
      var end = ways.every(function (w) { return w.link === cur.step.link; });
      ways.forEach(function (w) {
        var back = w.link === cur.step.link;
        if (back && !end) return;
        var angle = Math.abs(turn(reaching(cur.step), leaving(w)));
        push({ link: w.link, dir: w.dir, s0: w.dir > 0 ? 0 : w.link.len },
          cur.cost + (back ? U_TURN_COST : angle > STRAIGHT ? TURN_COST : 0), cur);
      });
    }
    if (!best) return null;
    var steps = [];
    for (var at = best; at; at = at.prev) steps.unshift(at.step);
    return steps;
  }

  function stretch(step) {
    var link = step.link, lo = Math.min(step.s0, step.s1), hi = Math.max(step.s0, step.s1);
    function point(s) {
      var i = 1;
      while (i < link.pts.length - 1 && link.at[i] < s) i++;
      var a = link.pts[i - 1], b = link.pts[i], t = (s - link.at[i - 1]) / (link.at[i] - link.at[i - 1] || 1);
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    }
    var pts = [point(lo)];
    link.pts.forEach(function (p, i) { if (link.at[i] > lo + 0.01 && link.at[i] < hi - 0.01) pts.push({ x: p.x, z: p.z }); });
    pts.push(point(hi));
    return step.dir > 0 ? pts : pts.reverse();
  }

  function sideOf(angle, name) { return name + (angle > 0 ? 'right' : 'left'); }

  function describe(prev, step) {
    var angle = turn(reaching(prev), leaving(step)), size = Math.abs(angle);
    if (prev.link === step.link) return 'u-turn';
    if (step.link.cls === 'ramp') {
      /* it may leave straight on: go by where it bends to */
      if (size < STRAIGHT) angle = turn(reaching(prev), tangent(step.link, step.link.len / 3, step.dir));
      return sideOf(angle, 'ramp-');
    }
    if (size >= SLIGHT) return sideOf(angle, '');
    if (size >= STRAIGHT) return sideOf(angle, 'slight-');
    return prev.link.cls === 'ramp' || (step.link.name && step.link.name !== prev.link.name) ? 'straight' : null;
  }

  function resolve(target) {
    var list = RC.minimap3d && RC.minimap3d.destinations ? RC.minimap3d.destinations() : [];
    var id = typeof target === 'string' ? target : target && target.id;
    var poi = id && RC.data.pois && RC.data.pois[id];
    var known = id && (list.filter(function (d) { return d.id === id; })[0] || poi);
    var t = known || target;
    if (!t || !isFinite(t.x) || !isFinite(t.z) || typeof t.x !== 'number' || typeof t.z !== 'number') return null;
    return { id: id || null, name: t.name || (target && target.name) || id || '', x: t.x, z: t.z,
      radius: (poi && poi.radius) || t.radius || 0, approach: t.approach || null, mission: t.mission || null,
      lane: t.lane || null, around: t.around || null };
  }

  // The short service drives end within the ordinary road arrival radius.
  function service(target) {
    return target.id === 'garage' || target.id === 'dealership';
  }

  /* A place off the road may come with its own way in, target.lane, from the
     road to the spot. Turns on it are told where both legs are long. */
  function laneTurns(points, from, manoeuvres) {
    for (var i = Math.max(1, from); i < points.length - 1; i++) {
      var a = points[i - 1], p = points[i], b = points[i + 1];
      if (p.at - a.at < 8 || b.at - p.at < 8) continue;
      var angle = turn({ x: p.x - a.x, z: p.z - a.z }, { x: b.x - p.x, z: b.z - p.z });
      if (Math.abs(angle) >= SLIGHT) {
        manoeuvres.push({ type: sideOf(angle, ''), at: p.at, x: p.x, z: p.z, road: '' });
      }
    }
  }

  function laneRoute(list, join) {
    var points = [{ x: list[0].x, z: list[0].z, at: 0 }], manoeuvres = [];
    list.slice(1).forEach(function (p) {
      var last = points[points.length - 1], step = Math.hypot(p.x - last.x, p.z - last.z);
      if (step >= 0.05) points.push({ x: p.x, z: p.z, at: last.at + step });
    });
    laneTurns(points, 1, manoeuvres);
    var end = points[points.length - 1];
    manoeuvres.push({ type: 'arrive', at: end.at, x: end.x, z: end.z, road: '', side: 'ahead' });
    return { ok: true, points: points, length: end.at, manoeuvres: manoeuvres,
      leg: [{ x: end.x, z: end.z }], join: join, gap: 0, blocked: false };
  }

  /* does the straight line from a to b cross the box */
  function crosses(a, b, box) {
    var from = 0, to = 1;
    [[a.x, b.x - a.x, box.x0, box.x1], [a.z, b.z - a.z, box.z0, box.z1]].forEach(function (s) {
      if (!s[1]) {
        if (s[0] <= s[2] || s[0] >= s[3]) to = -1;
        return;
      }
      var m = (s[2] - s[0]) / s[1], n = (s[3] - s[0]) / s[1];
      from = Math.max(from, Math.min(m, n));
      to = Math.min(to, Math.max(m, n));
    });
    return from < to;
  }

  /* Close by, on any side of it: over to where one comes in, going round. */
  function roundIt(start, goal) {
    var box = goal.around;
    if (!box || Math.hypot(start.x - goal.x, start.z - goal.z) > 32) return null;
    var x0 = box.x0 - 1, x1 = box.x1 + 1, z0 = box.z0 - 1, z1 = box.z1 + 1;
    var nodes = [start, { x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }, box.door];
    var dist = [0], way = [[start]], done = [];
    for (;;) {
      var at = -1;
      for (var i = 0; i < nodes.length; i++) {
        if (!done[i] && dist[i] !== undefined && (at < 0 || dist[i] < dist[at])) at = i;
      }
      if (at < 0) return null;
      if (at === nodes.length - 1) break;
      done[at] = true;
      for (var j = 1; j < nodes.length; j++) {
        var d = dist[at] + Math.hypot(nodes[j].x - nodes[at].x, nodes[j].z - nodes[at].z);
        if (!done[j] && !crosses(nodes[at], nodes[j], box) && !(dist[j] <= d)) {
          dist[j] = d;
          way[j] = way[at].concat(nodes[j]);
        }
      }
    }
    return laneRoute(way[at].concat(goal.lane.slice(-2)), 0);
  }

  /* Already on that way in: only the rest of it, not back out to the road. */
  function alongLane(start, goal) {
    var best = null;
    for (var i = 1; i < goal.lane.length; i++) {
      var a = goal.lane[i - 1], b = goal.lane[i], dx = b.x - a.x, dz = b.z - a.z;
      var t = Math.max(0, Math.min(1, ((start.x - a.x) * dx + (start.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      var x = a.x + dx * t, z = a.z + dz * t, d = Math.hypot(start.x - x, start.z - z);
      if (d <= 10 && (!best || d < best.d)) best = { d: d, x: x, z: z, next: i };
    }
    return best && laneRoute([{ x: best.x, z: best.z }].concat(goal.lane.slice(best.next)), best.d);
  }

  function plan(start, target) {
    if (!links && !build()) return { ok: false, reason: 'no-road' };
    var goalAt = resolve(target);
    if (!goalAt) return { ok: false, reason: 'unknown' };
    if (Math.abs(goalAt.x) > EDGE || Math.abs(goalAt.z) > EDGE) return { ok: false, reason: 'outside' };
    var short = goalAt.lane && (roundIt(start, goalAt) || alongLane(start, goalAt));
    if (short) return short;
    var a = access(start), b = access(goalAt.approach || goalAt, service(goalAt));
    if (!a || !b) return { ok: false, reason: 'no-road' };
    if (goalAt.lane) {
      var foot = near(goalAt.lane[0])[0];
      b = { link: foot.link, s: foot.s, gap: 0, clear: true,
        lane: [{ x: foot.x, z: foot.z }].concat(goalAt.lane) };
    }
    /* a spot on the map with something between it and the road: walk round */
    var walk = null;
    if (!b.clear && !goalAt.id && !goalAt.approach) {
      walk = around(goalAt);
      if (walk) {
        var road = near(walk[0])[0];
        b = { link: road.link, s: road.s, gap: 0, clear: true, lane: [] };
      }
    }
    if (!b.clear) return { ok: false, reason: 'no-access' };
    var onDrive = a.lane.length > 0;
    var heading = onDrive || a.gap > 12 ? undefined : start.heading;
    var steps = search(a, b, heading);

    /* At the ramp mouth the nearest lane can be one-way toward the
       junction. Compare the drive plus the final walk from each adjoining
       street within 5 m. Keep the actual ramp and all origins directional. */
    if (!goalAt.approach && b.link.cls === 'ramp' && b.gap <= 5 &&
        Math.min(b.s, b.link.len - b.s) <= 5) {
      var node = b.s < b.link.len / 2 ? b.link.a : b.link.b;
      function distance(path, gap) {
        return path ? path.reduce(function (sum, step) {
          return sum + Math.abs(step.s1 - step.s0);
        }, gap) : Infinity;
      }
      near(goalAt).forEach(function (p) {
        if (p.dist > 5 || p.link.cls === 'ramp' || p.link.cls === 'highway' ||
            (p.link.a !== node && p.link.b !== node) || !clear(goalAt, p)) return;
        var candidate = search(a, p, heading);
        if (distance(candidate, p.dist) < distance(steps, b.gap)) {
          b = { link: p.link, s: p.s, gap: p.dist, clear: true, lane: [] };
          steps = candidate;
        }
      });
    }
    if (!steps) return { ok: false, reason: 'no-road' };

    var points = [], manoeuvres = [];
    function put(p) {
      var last = points[points.length - 1];
      var d = last ? Math.hypot(p.x - last.x, p.z - last.z) : 0;
      if (last && d < 0.05) return;
      points.push({ x: p.x, z: p.z, at: last ? last.at + d : 0 });
    }
    function say(type, road) {
      var p = points[points.length - 1], m = { type: type, at: p.at, x: p.x, z: p.z, road: road || '' };
      manoeuvres.push(m);
      return m;
    }
    a.lane.slice().reverse().forEach(put);
    steps.forEach(function (step, i) {
      var pts = stretch(step);
      if (!i) {
        put(pts[0]);
        var way = tangent(step.link, step.s0, step.dir), before = points[points.length - 2];
        if (onDrive && before) {
          var out = { x: pts[0].x - before.x, z: pts[0].z - before.z };
          say(sideOf(turn(out, way), ''), step.link.name);
        } else if (a.gap <= 12 && typeof start.heading === 'number' &&
            -Math.sin(start.heading) * way.x - Math.cos(start.heading) * way.z < -0.3) {
          say('u-turn', step.link.name);
        }
      } else {
        var type = describe(steps[i - 1], step);
        if (type) say(type, step.link.name);
      }
      pts.forEach(put);
    });
    var last = steps[steps.length - 1], dir = tangent(last.link, last.s1, last.dir), end = points[points.length - 1];
    if (goalAt.lane) {
      var joined = points.length - 1;
      b.lane.forEach(put);
      laneTurns(points, joined, manoeuvres);
      end = points[points.length - 1];
    } else if (b.lane.length) {
      say(sideOf(turn(dir, { x: b.lane[1].x - end.x, z: b.lane[1].z - end.z }), ''), '');
      dir = { x: b.lane[1].x - b.lane[0].x, z: b.lane[1].z - b.lane[0].z };
      b.lane.forEach(put);
      end = points[points.length - 1];
    }
    var to = { x: goalAt.x - end.x, z: goalAt.z - end.z }, gap = Math.hypot(to.x, to.z);
    var side = turn(dir, to);
    say('arrive', last.link.name).side = gap < 2 || Math.abs(side) < 0.5 ? 'ahead' : side > 0 ? 'right' : 'left';
    var leg = [{ x: end.x, z: end.z }].concat(walk ? walk.slice(1) : [{ x: goalAt.x, z: goalAt.z }]);
    if (walk) {
      gap = leg.reduce(function (sum, p, i) { return i ? sum + Math.hypot(p.x - leg[i - 1].x, p.z - leg[i - 1].z) : 0; }, 0);
    }
    return { ok: true, points: points, length: end.at, manoeuvres: manoeuvres, leg: leg,
      join: Math.hypot(points[0].x - start.x, points[0].z - start.z), gap: gap,
      blocked: !a.clear || (!onDrive && !clear(start, points[0])) };
  }

  /* ---------- on the way ---------- */

  function me() {
    var p = RC.player && RC.player.state;
    var foot = p && p.mode === 'foot', own = RC.satnavPosition.state();
    if (!own || !own.pos) return null;
    return { x: own.pos.x, z: own.pos.z, heading: foot ? undefined : own.heading,
      speed: Math.abs(own.speed || 0) };
  }

  /* One route being followed, planned anew on its own: { state, start, stop, update } */
  function channel() {
    var state = { status: 'idle', reason: null, target: null, route: null, version: 0,
      progress: 0, remaining: 0, next: null, offRoad: 0 };
    var lost = 0, wrong = 0, planned = { t: 0, x: 0, z: 0 };

    function replan(here) {
      var r = plan(here, state.target);
      lost = wrong = 0;
      planned = { t: 0, x: here.x, z: here.z };
      state.version++;
      state.progress = 0;
      state.next = null;
      state.route = r.ok ? r : null;
      state.reason = r.ok ? null : r.reason;
      state.status = r.ok ? 'driving' : 'unreachable';
      state.remaining = r.ok ? r.length + r.join : 0;
      state.offRoad = 0;
      if (r.ok) follow(here, 0);
    }

    function follow(here, dt) {
      var r = state.route, best = null;
      for (var i = 1; i < r.points.length; i++) {
        var a = r.points[i - 1], b = r.points[i];
        /* only the part around him: a route may pass the same place twice */
        if (b.at < state.progress - 25 || a.at > state.progress + 90) continue;
        var dx = b.x - a.x, dz = b.z - a.z, len = b.at - a.at || 1;
        var t = Math.max(0, Math.min(1, ((here.x - a.x) * dx + (here.z - a.z) * dz) / (len * len)));
        var d = Math.hypot(here.x - a.x - dx * t, here.z - a.z - dz * t);
        if (!best || d < best.d - 0.01) best = { d: d, at: a.at + len * t, x: dx / len, z: dz / len };
      }
      var road = RC.world.nearestRoad(here), width = RC.roads.widths[road['class']] || 12;
      var on = !best || best.d <= width / 2 + 3;
      if (best && on) state.progress = best.at;
      state.offRoad = !best || on ? 0 : best.d;
      /* a picked spot off the road: the guidance goes on to it */
      var leg = !state.target.id && r.gap > ARRIVED ? beside(r.leg, here) : null;
      var walking = leg && state.progress > r.length - 40 && leg.d < ARRIVED;
      if (walking) {
        on = true;
        state.progress = r.length;
        state.offRoad = 0;
      }
      lost = on ? 0 : lost + dt;
      var along = best && typeof here.heading === 'number' ?
        -Math.sin(here.heading) * best.x - Math.cos(here.heading) * best.z : 1;
      wrong = !walking && on && along < -0.5 && here.speed > 3 ? wrong + dt : 0;
      state.remaining = r.length - state.progress + state.offRoad + (walking ? leg.left : leg ? r.gap : 0);
      state.next = null;
      for (var k = 0; k < r.manoeuvres.length && !state.next; k++) {
        var m = r.manoeuvres[k];
        var due = m.type === 'u-turn' && m.at < 1 ? along < 0.3 && state.progress < 40 :
          m.type === 'arrive' || m.at > state.progress + 1;
        if (due) {
          state.next = { type: m.type, x: m.x, z: m.z, road: m.road, side: m.side,
            distance: m.type === 'arrive' && leg ? state.remaining :
              Math.max(0, m.at - state.progress) + state.offRoad };
        }
        /* off the road the side is seen from where he faces, not from the road */
        if (due && walking && m.type === 'arrive' && typeof here.heading === 'number') {
          var side = turn({ x: -Math.sin(here.heading), z: -Math.cos(here.heading) },
            { x: state.target.x - here.x, z: state.target.z - here.z });
          state.next.side = Math.abs(side) < 0.5 ? 'ahead' : side > 0 ? 'right' : 'left';
        }
      }
      return road.dist <= width / 2 + 3;
    }

    function update(dt) {
      if (state.status !== 'driving') return;
      var here = me();
      if (!here) return;
      planned.t += dt;
      var onRoad = follow(here, dt), end = state.route.points[state.route.points.length - 1], t = state.target;
      var atEnd = Math.hypot(here.x - end.x, here.z - end.z);
      var atTarget = Math.hypot(here.x - t.x, here.z - t.z);
      /* a picked spot is reached at the spot, not where the road ends */
      var off = !t.id && state.route.gap > ARRIVED;
      /* at the end of a way in: near enough to get in on foot, or to get out */
      var reach = t.lane ? (here.heading === undefined ? 2.5 : 6) : service(t) ? 4 : 0;
      /* a mission is reached only inside its marker, where it counts */
      if (t.mission ? atTarget < Math.max(t.radius * 0.8, 5) : reach ? atEnd < reach : off ? atTarget < 8 : atEnd < ARRIVED || atTarget < Math.max(t.radius, 6)) {
        state.status = 'arrived';
        state.remaining = 0;
        state.next = null;
        return;
      }
      /* beside the road the way back changes slowly, on it a turn was missed */
      var moved = Math.hypot(here.x - planned.x, here.z - planned.z);
      if ((lost > LOST_AFTER || wrong > WRONG_WAY) && moved > 8 && planned.t > (onRoad ? 1 : 2)) replan(here);
    }

    function start(target) {
      if (!links) build();
      state.target = resolve(target);
      var here = me();
      if (here && state.target) {
        replan(here);
      } else {
        state.status = 'unreachable';
        state.reason = state.target ? 'no-road' : 'unknown';
        state.route = state.next = null;
        state.remaining = state.progress = state.offRoad = 0;
        state.version++;
      }
      return state;
    }

    function stop() {
      state.status = 'idle';
      state.reason = state.target = state.route = state.next = null;
      state.progress = state.remaining = state.offRoad = 0;
      state.version++;
    }

    return { state: state, start: start, stop: stop, update: update };
  }

  var own = channel(), mission = channel();

  return {
    state: own.state,
    start: own.start,
    stop: own.stop,
    mission: mission,
    route: plan,
    edge: EDGE,
    update: function (dt) {
      own.update(dt);
      mission.update(dt);
    }
  };
})();
