/* Real Car — deterministic street furniture placements (pure data).
 *
 * RC.data.streetFurniture = [ { type, x, z, rotationY }, ... ]
 *
 * One entry per prop. type is a builder name in RC.models.street
 * ('signPost', 'hydrant', 'litterBin', 'bollard'). x/z is the prop's
 * ground position on the SIDEWALK center line, so the join places the
 * group at y = 0.15 (the sidewalk top, roads.js SIDEWALK_H).
 * rotationY turns the prop to face the road (models face -Z at
 * rotation 0; rotationY = atan2(-fx, -fz) for facing direction f, the
 * parkedCars convention).
 *
 * Load AFTER js/data/map-graph.js and js/data/pois.js: the list is
 * derived from RC.data.graph and RC.data.pois at load time. With the
 * graph missing the list is empty.
 *
 * Derivation rule (exact, re-derivable; same style as the parkedCars
 * data file):
 * - Walk RC.data.graph.edges in array order; keep class 'street' and
 *   'arterial' edges (the classes roads.js builds sidewalks along).
 * - Per edge: u = unit(a->b), L = |b - a|, w = class width (street 12,
 *   arterial 16 — the roads.js WIDTHS table), right = (-u.z, u.x) (the
 *   right-hand normal of a->b). rng = mulberry32(edgeSeed(a + '-' + b))
 *   with edgeSeed(id) = 8400 + (h >>> 0) % 997, where h = 0 and per
 *   character h = (h * 31 + charCode) | 0.
 * - Draw r1, r2: spacing = 25 + r1 * 15 meters (25..40, sparse) and
 *   phase = r2 * spacing. Stops at distance d = 10 + phase from a,
 *   then every spacing meters, while d <= L - 10 — the 10 m end skip
 *   clears the intersection patches and corner radius.
 * - Per stop draw r3, r4 (consumed whether or not the stop is kept):
 *   type from r3: < 0.30 'signPost', < 0.55 'hydrant', < 0.80
 *   'litterBin', else 'bollard'; side from r4: < 0.5 ? -1 : +1.
 * - Position: a + u * d + right * side * (w / 2 + 1.5) — the center of
 *   the 3 m sidewalk (roads.js SIDEWALK_W) on the chosen side.
 * - Skip the stop when the position is within radius + 4 m of any
 *   RC.data.pois entry that has a numeric radius (the POI entrance
 *   trigger areas at the road edge).
 * - rotationY = atan2(-fx, -fz) with facing direction
 *   f = (side * u.z, -side * u.x), so the prop faces the road.
 * - x/z rounded to 0.01 m, rotationY to 6 decimals.
 *
 * mulberry32 (the exact PRNG, standard public-domain algorithm):
 *   function mulberry32(a) {
 *     return function () {
 *       a |= 0; a = (a + 0x6D2B79F5) | 0;
 *       var t = Math.imul(a ^ (a >>> 15), 1 | a);
 *       t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
 *       return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
 *     };
 *   }
 *
 * Conventions (plan addenda 4/6): classic script, self-registers via
 * window.RC = window.RC || {}; RC.data = RC.data || {}; pure data and
 * pure functions only — no THREE, no DOM, no Math.random.
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.streetFurniture = (function () {
  'use strict';

  var WIDTHS = { street: 12, arterial: 16 };
  var SIDEWALK_HALF = 1.5;  /* half the 3 m sidewalk (roads.js SIDEWALK_W) */
  var END_SKIP = 10;        /* m cleared at each edge end (patches, corners) */
  var POI_MARGIN = 4;       /* m kept clear around POI entrance areas */

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function strHash(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return h;
  }

  function edgeSeed(id) {
    return 8400 + (strHash(id) >>> 0) % 997;
  }

  function round2(v) { return Math.round(v * 100) / 100; }
  function round6(v) { return Math.round(v * 1000000) / 1000000; }

  var out = [];
  var graph = RC.data.graph;
  if (!graph || !graph.nodes || !graph.edges) return out;

  var poiList = [];
  var pois = RC.data.pois;
  if (pois) {
    for (var k in pois) {
      var p = pois[k];
      if (p && typeof p.radius === 'number' && typeof p.x === 'number') poiList.push(p);
    }
  }

  for (var i = 0; i < graph.edges.length; i++) {
    var e = graph.edges[i];
    if (e.class !== 'street' && e.class !== 'arterial') continue;
    var a = graph.nodes[e.a], b = graph.nodes[e.b];
    if (!a || !b) continue;
    var dx = b.x - a.x, dz = b.z - a.z;
    var L = Math.sqrt(dx * dx + dz * dz) || 1;
    var ux = dx / L, uz = dz / L;
    var w = WIDTHS[e.class] || 12;
    var rx = -uz, rz = ux; /* right-hand normal of a->b */
    var rng = mulberry32(edgeSeed(e.a + '-' + e.b));
    var spacing = 25 + rng() * 15;
    var phase = rng() * spacing;
    for (var d = END_SKIP + phase; d <= L - END_SKIP; d += spacing) {
      var r3 = rng(), r4 = rng();
      var type = r3 < 0.30 ? 'signPost'
        : r3 < 0.55 ? 'hydrant'
        : r3 < 0.80 ? 'litterBin' : 'bollard';
      var side = r4 < 0.5 ? -1 : 1;
      var px = a.x + ux * d + rx * side * (w / 2 + SIDEWALK_HALF);
      var pz = a.z + uz * d + rz * side * (w / 2 + SIDEWALK_HALF);
      var skip = false;
      for (var j = 0; j < poiList.length; j++) {
        var q = poiList[j];
        var qdx = px - q.x, qdz = pz - q.z;
        var lim = q.radius + POI_MARGIN;
        if (qdx * qdx + qdz * qdz < lim * lim) { skip = true; break; }
      }
      if (skip) continue;
      var fx = side * uz, fz = -side * ux; /* face the road */
      out.push({
        type: type,
        x: round2(px),
        z: round2(pz),
        rotationY: round6(Math.atan2(-fx, -fz))
      });
    }
  }
  return out;
})();
