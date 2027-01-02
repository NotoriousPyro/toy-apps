/* Real Car — js/world/road-profile.js: the deterministic shared surface
 * sampler for road height, normal, material and drainage direction.
 *
 * RC.roadProfile = { init, heightAt, groundAt, sloped, sample, materialAt, segHeight,
 *   centerHeight, camberHeight, segmentFor, segments, ready,
 *   SURFACE_Y, WIDTHS }
 *
 * One shape function drives both the drawn road mesh (road-mesh.js) and
 * the collision/ground query (car.js groundHeight, pedestrians.js
 * surfaceY), so the surface a car drives on is the surface a player
 * sees. Same input, same output on every load: every parameter is
 * derived from a hash of the edge identity, never from Math.random.
 *
 * Height model:
 * - Every graph node stays at height 0, so junctions, driveway mouths,
 *   building thresholds, the runway and Mill Lane house entrances all
 *   meet the road exactly where they did before.
 * - Country edges between two country nodes, at least BUMP_MIN_LEN
 *   long, rise over a gentle crest or, every other one, sink into a dip,
 *   the depth from the edge hash. Some town streets climb a little. Both
 *   start and end level, clear of the junctions. The airport road (N24),
 *   short edges and the streets by the park and the places stay flat.
 * - groundAt is that rise or fall of the land itself: under the road, its
 *   shoulders or pavements, and blending out to 0 beside them.
 * - Every road class carries a camber (crowned cross-section): the
 *   centre is CROWNS[class] above the edges, fading to 0 at the road
 *   edge and near junction nodes so intersection patches stay flush.
 * - Country roads blend from the road edge height down to the terrain
 *   (y = 0) over a verge zone, so an elevated section never floats.
 * - Off the road corridor the height is 0 (the flat ground plane).
 *
 * A uniform-grid index over the segment list keeps heightAt fast
 * enough for per-wheel per-frame physics queries and for build-time
 * marking placement.
 *
 * Classic script, self-registers on window.RC. No THREE, no DOM: pure
 * data and math, so the vm tests can load it alone.
 */
window.RC = window.RC || {};
RC.roadProfile = (function () {
  'use strict';

  var SURFACE_Y = 0.02;   /* road surface height (map convention) */
  var WIDTHS = { street: 12, arterial: 16, country: 8, highway: 17, ramp: 6, lane: 7 };
  /* Camber crown: centre-of-road height above the edge, per class.
     Real roads drain at 1-3% cross slope; these give ~1.3-1.5%. */
  var CROWNS = { street: 0.08, arterial: 0.10, country: 0.06, highway: 0.12, ramp: 0.03, lane: 0.04 };
  var SHOULDER_W = 1;     /* country gravel shoulder width (roads.js) */
  var VERGE_W = 5;        /* verge blend: road edge height down to terrain */
  var CAMBER_FADE = 8;    /* m over which camber fades in from a node */
  var BUMP_MIN_LEN = 80;  /* country edges shorter than this stay flat */
  var BUMP_MAX_A = 1.5;   /* tallest crest, m */
  var AIRPORT_NODE = 'N24'; /* airport turnaround: keep the road flat */
  var FLAT = { country: 10, street: 16 };  /* m level at each end of a slope */
  var PAVEMENT = 3.2;     /* a town street's land reaches this far past it */
  var STREET_BLEND = 2.3; /* and is level again this much further out */
  /* the park's ramps and the places people stand at are laid out level */
  var PARK = { x0: -500, x1: -400, z0: -200, z1: -100 };
  var slopes = [];        /* { x0, x1, z0, z1 } of the land that is not level */
  var GRID_CELL = 32;     /* m, spatial index cell for heightAt */

  var segs = [];
  var grid = {};
  var initialized = false;

  /* Deterministic hash -> [0,1). Same as world/shared.js. */
  function hash01(n) {
    n = n | 0;
    n = (n ^ 61) ^ (n >>> 16);
    n = n + (n << 3);
    n = n ^ (n >>> 4);
    n = Math.imul(n, 0x27d4eb2d);
    n = n ^ (n >>> 15);
    return (n >>> 0) / 4294967296;
  }

  function edgeSeed(a, b, cls) {
    var key = a + '|' + b + '|' + cls;
    var h = 0;
    for (var k = 0; k < key.length; k++) h = (h * 31 + key.charCodeAt(k)) | 0;
    return h;
  }

  /* whether a street has somewhere near it that must stay level */
  function builtOn(a, b) {
    function touches(x0, x1, z0, z1, room) {
      return Math.max(a.x, b.x) > x0 - room && Math.min(a.x, b.x) < x1 + room &&
        Math.max(a.z, b.z) > z0 - room && Math.min(a.z, b.z) < z1 + room;
    }
    var pois = (RC.data && RC.data.pois) || {};
    return touches(PARK.x0, PARK.x1, PARK.z0, PARK.z1, 5) || Object.keys(pois).some(function (id) {
      var p = pois[id];
      return touches(p.x, p.x, p.z, p.z, 45);
    });
  }

  function init(graph) {
    graph = graph || (RC.data && RC.data.graph);
    if (!graph || !graph.nodes || !graph.edges) return false;

    /* patch half-width per node: widest incident road / 2, mirroring
       roads.js patchSide — camber fades out inside this radius so
       intersection patches stay flush with the approaching surface */
    var nodePatchHalf = {};
    var i, e, w;
    for (i = 0; i < graph.edges.length; i++) {
      e = graph.edges[i];
      w = (WIDTHS[e.class] || 12) / 2;
      nodePatchHalf[e.a] = Math.max(nodePatchHalf[e.a] || 0, w);
      nodePatchHalf[e.b] = Math.max(nodePatchHalf[e.b] || 0, w);
    }

    segs = [];
    for (i = 0; i < graph.edges.length; i++) {
      e = graph.edges[i];
      if (e.class === 'ramp') continue; /* arcs keep their own geometry */
      var a = graph.nodes[e.a], b = graph.nodes[e.b];
      if (!a || !b) continue;
      var dx = b.x - a.x, dz = b.z - a.z;
      var len = Math.sqrt(dx * dx + dz * dz);
      if (len < 0.001) continue;
      var ux = dx / len, uz = dz / len;
      var width = WIDTHS[e.class] || 12;

      /* deterministic crest amplitude: only country edges between two
         country nodes, long enough to carry a gentle grade, away from
         the airport turnaround */
      var bumpA = 0;
      var bothCountry = a.class === 'country' && b.class === 'country';
      var r = hash01(edgeSeed(e.a, e.b, e.class));
      if (e.class === 'country' && bothCountry && len >= BUMP_MIN_LEN &&
          e.a !== AIRPORT_NODE && e.b !== AIRPORT_NODE) {
        var maxA = Math.min(BUMP_MAX_A, len / 80);
        bumpA = 0.5 + r * (maxA - 0.5);
        /* along a road a crest, then a dip */
        if ((Math.floor((a.x + b.x) / 200) + Math.floor((a.z + b.z) / 200)) & 1) bumpA = -bumpA;
      } else if (e.class === 'street' && len >= BUMP_MIN_LEN && r < 0.5 && !builtOn(a, b)) {
        bumpA = 0.4 + r * 0.6;
      }
      var town = e.class === 'street';

      segs.push({
        ax: a.x, az: a.z, bx: b.x, bz: b.z,
        cls: e.class,
        width: width,
        halfW: width / 2,
        crown: CROWNS[e.class] || 0.06,
        len: len, ux: ux, uz: uz, nx: -uz, nz: ux,
        bumpA: bumpA,
        flat: FLAT[e.class] || 0,
        core: width / 2 + (town ? PAVEMENT : e.class === 'country' ? SHOULDER_W : 0),
        blend: town ? STREET_BLEND : e.class === 'country' ? VERGE_W : 0,
        patchA: nodePatchHalf[e.a] || 0,
        patchB: nodePatchHalf[e.b] || 0,
        edge: [e.a, e.b]
      });
    }

    /* spatial index: cell -> list of segment indices whose corridor
       (road + shoulder + verge) reaches into the cell */
    grid = {};
    slopes = [];
    for (i = 0; i < segs.length; i++) {
      var s = segs[i];
      var reach = s.core + s.blend + 1;
      if (s.bumpA !== 0) {
        slopes.push({ x0: Math.min(s.ax, s.bx) - reach, x1: Math.max(s.ax, s.bx) + reach,
          z0: Math.min(s.az, s.bz) - reach, z1: Math.max(s.az, s.bz) + reach });
      }
      var minX = Math.floor((Math.min(s.ax, s.bx) - reach) / GRID_CELL);
      var maxX = Math.floor((Math.max(s.ax, s.bx) + reach) / GRID_CELL);
      var minZ = Math.floor((Math.min(s.az, s.bz) - reach) / GRID_CELL);
      var maxZ = Math.floor((Math.max(s.az, s.bz) + reach) / GRID_CELL);
      for (var gx = minX; gx <= maxX; gx++) {
        for (var gz = minZ; gz <= maxZ; gz++) {
          var key = gx + ',' + gz;
          (grid[key] = grid[key] || []).push(i);
        }
      }
    }

    initialized = true;
    return true;
  }

  /* Find the profile segment for a graph edge by its endpoint ids. */
  function segmentFor(edgeA, edgeB) {
    if (!initialized) init();
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      if ((s.edge[0] === edgeA && s.edge[1] === edgeB) ||
          (s.edge[0] === edgeB && s.edge[1] === edgeA)) return s;
    }
    return null;
  }

  /* Camber fade factor at distance d along segment s: 0 inside the
     junction patch radius, ramping to 1 over CAMBER_FADE metres. */
  function camberFade(s, d) {
    var fadeA = (d - s.patchA) / CAMBER_FADE;
    var fadeB = (s.len - d - s.patchB) / CAMBER_FADE;
    var f = Math.min(fadeA, fadeB);
    return f < 0 ? 0 : f > 1 ? 1 : f;
  }

  /* Centerline height at distance d along segment s (the crest). */
  function centerHeight(s, d) {
    if (s.bumpA === 0) return 0;
    var t = (d - s.flat) / (s.len - 2 * s.flat);
    if (t <= 0 || t >= 1) return 0;
    var rise = Math.sin(Math.PI * t);
    return s.bumpA * rise * rise;
  }

  /* the land at a point nearest segment n.seg */
  function landAt(n) {
    var s = n.seg;
    if (!s || s.bumpA === 0) return 0;
    var out = n.dist - s.core;
    if (out >= s.blend) return 0;
    return centerHeight(s, n.d) * (out <= 0 ? 1 : 1 - out / s.blend);
  }

  function groundAt(x, z) { return landAt(nearestSegment(x, z)); }

  /* whether any of a rectangle of the world may not be level */
  function sloped(x0, z0, x1, z1) {
    if (!initialized) init();
    for (var i = 0; i < slopes.length; i++) {
      var r = slopes[i];
      if (x1 > r.x0 && x0 < r.x1 && z1 > r.z0 && z0 < r.z1) return true;
    }
    return false;
  }

  /* Camber height at lateral offset lat, distance d along segment s. */
  function camberHeight(s, lat, d) {
    var f = lat / s.halfW;
    if (f * f >= 1) return 0;
    return s.crown * (1 - f * f) * camberFade(s, d);
  }

  /* Full surface height on segment s at along-distance d, lateral
     offset lat: crest + camber + the map's surface convention. */
  function segHeight(s, d, lat) {
    if (d < 0) d = 0; else if (d > s.len) d = s.len;
    return centerHeight(s, d) + camberHeight(s, lat, d) + SURFACE_Y;
  }

  /* Nearest segment to (x, z) via the spatial grid. Returns null when
     no segment corridor reaches the point. Fills out with the segment,
     along-distance d, signed lateral offset lat, and distance dist. */
  var nearest = { seg: null, d: 0, lat: 0, dist: 0 };
  function nearestSegment(x, z) {
    if (!initialized) init();
    nearest.seg = null;
    if (!initialized) return nearest;
    var key = Math.floor(x / GRID_CELL) + ',' + Math.floor(z / GRID_CELL);
    var list = grid[key];
    if (!list) return nearest;
    var bestDist = Infinity, best = null, bestD = 0, bestLat = 0;
    for (var k = 0; k < list.length; k++) {
      var s = segs[list[k]];
      var apx = x - s.ax, apz = z - s.az;
      var d = apx * s.ux + apz * s.uz;
      if (d < 0) d = 0; else if (d > s.len) d = s.len;
      var px = s.ax + s.ux * d, pz = s.az + s.uz * d;
      var ddx = x - px, ddz = z - pz;
      var dist = Math.sqrt(ddx * ddx + ddz * ddz);
      if (dist < bestDist) {
        bestDist = dist;
        best = s;
        bestD = d;
        bestLat = ddx * s.nx + ddz * s.nz;
      }
    }
    nearest.seg = best;
    nearest.d = bestD;
    nearest.lat = bestLat;
    nearest.dist = bestDist;
    return nearest;
  }

  /* Surface height at world (x, z): the road surface (land + camber)
     inside the roadway, its edge height on the shoulder, and the land
     (groundAt) elsewhere. */
  function heightAt(x, z) {
    var n = nearestSegment(x, z);
    var s = n.seg;
    if (!s) return 0;
    var edgeH = centerHeight(s, n.d) + SURFACE_Y;
    if (n.dist <= s.halfW) {
      return edgeH + camberHeight(s, n.lat, n.d);
    }
    var shoulderW = s.cls === 'country' ? SHOULDER_W : 0;
    var outerW = s.halfW + shoulderW;
    if (n.dist <= outerW) return edgeH;
    if (s.cls === 'country' && n.dist <= outerW + VERGE_W) {
      var f = (n.dist - outerW) / VERGE_W;
      return edgeH * (1 - f);
    }
    return landAt(n);
  }

  /* Surface material at world (x, z): the road class on the roadway,
     'shoulder' on a country gravel shoulder, 'verge' in the blend
     zone, 'ground' elsewhere. */
  function materialAt(x, z) {
    var n = nearestSegment(x, z);
    var s = n.seg;
    if (!s) return 'ground';
    if (n.dist <= s.halfW) return s.cls;
    var shoulderW = s.cls === 'country' ? SHOULDER_W : 0;
    var outerW = s.halfW + shoulderW;
    if (n.dist <= outerW) return s.cls === 'country' ? 'shoulder' : s.cls;
    if (s.cls === 'country' && n.dist <= outerW + VERGE_W) return 'verge';
    return 'ground';
  }

  /* Full surface sample at world (x, z): height, unit normal, material
     and drainage direction (horizontal downhill, where water runs).
     The normal and drainage come from central differences of heightAt. */
  function sample(x, z) {
    var h = heightAt(x, z);
    var eps = 0.35;
    var gx = (heightAt(x + eps, z) - heightAt(x - eps, z)) / (2 * eps);
    var gz = (heightAt(x, z + eps) - heightAt(x, z - eps)) / (2 * eps);
    var nlen = Math.sqrt(gx * gx + 1 + gz * gz);
    var glen = Math.sqrt(gx * gx + gz * gz);
    return {
      height: h,
      normal: { x: -gx / nlen, y: 1 / nlen, z: -gz / nlen },
      material: materialAt(x, z),
      drainage: glen > 1e-6 ? { x: -gx / glen, z: -gz / glen } : { x: 0, z: 0 }
    };
  }

  return {
    init: init,
    heightAt: heightAt,
    groundAt: groundAt,
    sloped: sloped,
    sample: sample,
    materialAt: materialAt,
    segHeight: segHeight,
    centerHeight: centerHeight,
    camberHeight: camberHeight,
    camberFade: camberFade,
    segmentFor: segmentFor,
    nearestSegment: nearestSegment,
    get segments() { return segs; },
    get ready() { return initialized; },
    SURFACE_Y: SURFACE_Y,
    WIDTHS: WIDTHS,
    CROWNS: CROWNS,
    SHOULDER_W: SHOULDER_W,
    VERGE_W: VERGE_W
  };
})();
