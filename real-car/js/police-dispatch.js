/* Real Car — police reinforcements come from somewhere. A car ordered to
 * a scene leaves a patrol post after a turnout delay and drives there, so
 * how long it takes depends on where the scene is. js/police.js owns the
 * cars; this only says when and from where.
 *
 * RC.policeDispatch = { order(count, stars, now), pending(), trim(count),
 *                       reset(), update(now, world), dismount(car, spot, dt),
 *                       leaveRoad(...) }
 * world: { graph, scene {x,z}, player {x,z}, seen(x, z), spawn(nodeId) }
10 */
window.RC = window.RC || {};
RC.policeDispatch = (function () {
  'use strict';

  /* where cars wait, spread over city, highway and country */
  var POSTS = ['C11', 'C15', 'C51', 'C55', 'C33', 'H2', 'H4', 'N5', 'N15'];
  var TURNOUT = [6, 4, 2, 1.5, 1];     /* s from the call, by stars */
  var SPACING = 1.5;                   /* s between cars of one order */
  var REMOTE = 150;                    /* m: nothing appears closer than this */
  var CARS = 2, REFILL = 60;           /* a post has two cars; back in a minute */
  var queue = [], sent = {};

  function reset() { queue = []; sent = {}; }

  function order(count, stars, now) {
    var delay = TURNOUT[Math.max(0, Math.min(TURNOUT.length - 1, stars - 1))];
    for (var i = 0; i < count; i++) queue.push(now + delay + i * SPACING);
  }

  /* keeps the first `count` of those still to leave */
  function trim(count) { queue.length = Math.min(queue.length, Math.max(0, count)); }

  /* road distance from the node nearest the scene to every node */
  function distances(graph, scene) {
    var nodes = graph.nodes, links = {}, far = {}, open = {}, best = null;
    function gap(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
    Object.keys(nodes).forEach(function (id) {
      if (!best || gap(nodes[id], scene) < gap(nodes[best], scene)) best = id;
    });
    graph.edges.forEach(function (e) {
      /* searched outward from the scene, so a one-way road runs backwards */
      (links[e.b] = links[e.b] || []).push(e.a);
      if (!e.oneWay) (links[e.a] = links[e.a] || []).push(e.b);
    });
    far[best] = open[best] = 0;
    for (;;) {
      var next = null;
      for (var id in open) if (next === null || open[id] < open[next]) next = id;
      if (next === null) return far;
      delete open[next];
      (links[next] || []).forEach(function (other) {
        var d = far[next] + gap(nodes[next], nodes[other]);
        if (far[other] === undefined || d < far[other]) far[other] = open[other] = d;
      });
    }
  }

  /* posts that can send a car, the quickest first */
  function posts(world, now) {
    var far = distances(world.graph, world.scene);
    return POSTS.filter(function (id) {
      var n = world.graph.nodes[id];
      sent[id] = (sent[id] || []).filter(function (at) { return now - at < REFILL; });
      return n && far[id] !== undefined && sent[id].length < CARS &&
        Math.hypot(n.x - world.scene.x, n.z - world.scene.z) >= REMOTE &&
        Math.hypot(n.x - world.player.x, n.z - world.player.z) >= REMOTE &&
        !world.seen(n.x, n.z);
    }).sort(function (a, b) { return far[a] - far[b]; });
  }

  var SCENE = 16, WAIT = 1.5;          /* m, s */

  /* True once a car has stood by the spot long enough for its officer to
     get out and look: nobody sees much to the side from the wheel. */
  function dismount(car, spot, dt) {
    var waiting = !car.inbound && !car.officerOut && !car.officerDown &&
      Math.abs(car.speed) <= 0.5 && Math.hypot(car.x - spot.x, car.z - spot.z) <= SCENE;
    car.waited = waiting ? (car.waited || 0) + dt : 0;
    return car.waited >= WAIT;
  }

  function update(now, world) {
    if (!queue.length || queue[0] > now) return;
    var list = posts(world, now);
    for (var i = 0; i < list.length; i++) {
      if (!world.spawn(list[i])) continue;
      sent[list[i]].push(now);
      queue.shift();
      return;
    }
    queue[0] = now + 1;                /* nobody can set out: ask again */
  }

  /* A car after somebody on foot keeps to the roads until it is close (near
     m), or he is off the road and it is within commit m of him or of the
     road beside him: a straight line from across town ends in a house.
     road: { dist from him, point }, limit: m beyond which he is off it */
  function leaveRoad(car, walker, road, limit, near, commit) {
    var d = Math.hypot(car.x - walker.x, car.z - walker.z);
    if (d < near) return true;
    return road.dist > limit &&
      (d < commit || Math.hypot(car.x - road.point.x, car.z - road.point.z) < commit);
  }

  return { dismount: dismount, leaveRoad: leaveRoad, order: order, trim: trim, reset: reset, update: update,
    pending: function () { return queue.length; } };
})();
