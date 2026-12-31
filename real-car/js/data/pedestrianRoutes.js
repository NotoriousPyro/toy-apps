/* Real Car — deterministic pedestrian walking routes (derived data).
 *
 * RC.data.pedestrianRoutes = { routes: [ ... ], forEdge: function (edgeId) }
 *
 * Walking routes for the pedestrians module, derived at load from the
 * merged road graph (RC.data.graph, js/data/map-graph.js — tag this
 * file after it). Every route follows one sidewalk side of one edge;
 * pedestrians walk the waypoint polyline.
 *
 * Conventions (plan addenda 4/6): classic script, self-registers via
 * window.RC = window.RC || {}; RC.data = RC.data || {}; derived data
 * and small lookup functions only, no THREE, no DOM, no behavior.
 * Units meters; +Y up; north = -Z; east = +X; drive on the right.
 *
 * Route fields:
 * - edgeId: "a-b", the graph edge (a and b are node ids).
 * - side: +1 = the right-hand side of travel a->b, -1 = the left-hand
 *   side (same convention as the parked-car data file).
 * - class: the edge class (street, arterial, country).
 * - offset: the sidewalk offset from the centerline; the signed
 *   offset is side * offset. street 7.5 (center of the 3 m sidewalk
 *   spanning 6..9), arterial 9.5 (spanning 8..11), country 4.5
 *   (middle of the 1 m gravel shoulder spanning 4..5).
 * - inset: meters kept clear at each node end (8..12), so waypoints
 *   stay outside the intersection boxes (the widest crossing
 *   half-width is 8).
 * - waypoints: ordered [{x, z}, ...] along the offset line, rounded
 *   to 0.01 m. Side +1 runs a->b, side -1 runs b->a (each sidewalk
 *   runs with its adjacent traffic lane). Points every 10 m plus the
 *   far end.
 *
 * Derivation rule (exact, re-derivable):
 * Iterate RC.data.graph.edges in array order. Each edge has its own
 * PRNG, so edges never affect each other:
 *   seed = fnv1a(edgeId); rng = mulberry32(seed).
 *   fnv1a (exact): h = 2166136261; for each character code c of the
 *   edgeId: h ^= c; h = Math.imul(h, 16777619); seed = h >>> 0.
 *   mulberry32: the same public-domain PRNG the parked-car data
 *   file uses.
 * - class street or arterial: draw r1, r2. Route side +1 with
 *   inset = 8 + floor(r1 * 5); route side -1 with
 *   inset = 8 + floor(r2 * 5). Both sides always get a route.
 * - class country: an exact seeded quarter of the country edges gets
 *   one route each. Each country edge's first draw r1 is its score;
 *   the round(countryTotal / 4) edges with the lowest scores (ties
 *   by graph order) are selected. A selected edge draws r2 (side =
 *   r2 < 0.5 ? +1 : -1) and r3 (inset = 8 + floor(r3 * 5)); one
 *   route only, on the gravel shoulder.
 * - class highway or ramp: no routes (guardrail / grass).
 * Waypoints of a route: with u = unit(a->b), len = |b - a| and
 * r = (-u.z, u.x) the right-hand normal of a->b, the route covers
 * distances d in [inset, len - inset] measured from a; points at
 * d = inset, inset + 10, ... while d <= len - inset, plus the far
 * end len - inset when the step does not land on it; position
 * p = a + u * d + r * (side * offset), x/z rounded to 0.01 m.
 * A route with len - 2 * inset <= 0 is skipped.
 * forEdge(edgeId) returns the routes of that edge (both sides when
 * present) or []; treat the returned arrays as read-only.
 *
 * Derived data plus lookup, classic script, self-registers on
 * window.RC. No THREE, no DOM.
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.pedestrianRoutes = (function () {
  'use strict';

  var OFFSETS = { street: 7.5, arterial: 9.5, country: 4.5 };
  var STEP = 10;

  function fnv1a(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function round2(v) {
    return Math.round(v * 100) / 100;
  }

  function buildRoute(graph, edge, side, inset) {
    var a = graph.nodes[edge.a];
    var b = graph.nodes[edge.b];
    var dx = b.x - a.x;
    var dz = b.z - a.z;
    var len = Math.sqrt(dx * dx + dz * dz);
    if (len - 2 * inset <= 0) return null;
    var ux = dx / len;
    var uz = dz / len;
    var rx = -uz;
    var rz = ux;
    var signed = side * OFFSETS[edge.class];
    var end = len - inset;
    var points = [];
    var d = inset;
    while (d <= end) {
      points.push({
        x: round2(a.x + ux * d + rx * signed),
        z: round2(a.z + uz * d + rz * signed)
      });
      d += STEP;
    }
    var last = points.length ? points[points.length - 1] : null;
    var lastD = inset + (points.length - 1) * STEP;
    if (!last || lastD < end) {
      points.push({
        x: round2(a.x + ux * end + rx * signed),
        z: round2(a.z + uz * end + rz * signed)
      });
    }
    if (side < 0) points.reverse();
    return {
      edgeId: edge.a + '-' + edge.b,
      side: side,
      class: edge.class,
      offset: OFFSETS[edge.class],
      inset: inset,
      waypoints: points
    };
  }

  function derive(graph) {
    var routes = [];
    if (!graph || !graph.nodes || !graph.edges) return routes;
    /* Country selection: an exact seeded quarter. Each country edge's
       first draw is its score; the lowest-scoring quarter (ties by
       graph order) gets a route. */
    var country = [];
    graph.edges.forEach(function (edge, i) {
      if (edge.class !== 'country') return;
      country.push({ i: i, score: mulberry32(fnv1a(edge.a + '-' + edge.b))() });
    });
    var quarter = Math.round(country.length / 4);
    var chosen = {};
    country.slice().sort(function (p, q) {
      return p.score - q.score || p.i - q.i;
    }).slice(0, quarter).forEach(function (c) { chosen[c.i] = true; });

    graph.edges.forEach(function (edge, i) {
      var cls = edge.class;
      if (cls !== 'street' && cls !== 'arterial' && cls !== 'country') return;
      var rng = mulberry32(fnv1a(edge.a + '-' + edge.b));
      if (cls === 'country') {
        rng();                 /* r1: the selection score drawn above */
        if (!chosen[i]) return;
        var side = rng() < 0.5 ? 1 : -1;
        var inset = 8 + Math.floor(rng() * 5);
        var route = buildRoute(graph, edge, side, inset);
        if (route) routes.push(route);
        return;
      }
      var insetPos = 8 + Math.floor(rng() * 5);
      var insetNeg = 8 + Math.floor(rng() * 5);
      var pos = buildRoute(graph, edge, 1, insetPos);
      var neg = buildRoute(graph, edge, -1, insetNeg);
      if (pos) routes.push(pos);
      if (neg) routes.push(neg);
    });
    return routes;
  }

  var routes = derive(RC.data.graph);
  var byEdge = {};
  routes.forEach(function (route) {
    if (!byEdge[route.edgeId]) byEdge[route.edgeId] = [];
    byEdge[route.edgeId].push(route);
  });

  return {
    routes: routes,
    forEdge: function (edgeId) {
      return byEdge[edgeId] || [];
    }
  };
})();
