/* Real Car — js/world/shared.js: what the parts of the world have in
 * common. world.js calls this once and hands the result, W, to the other
 * files of js/world/.
 *
 * W.scene, root, graph, intersectionMarks and startPos are null until
 * RC.world.init, and walkPts and walkTotal change there too: read them as
 * W.name at the moment of use, never copy them when a file loads. The
 * rest of W stays the same object (incident, nodeWidth and cullables are
 * filled in place) and may be copied. */
window.RC = window.RC || {};
RC.worldParts = RC.worldParts || {};
RC.worldParts.shared = function () {
  'use strict';

  var W = {
    scene: null,
    root: null,               /* the group named 'world' */
    graph: null,
    intersectionMarks: null,  /* decals.js placement list, computed once in init */
    startPos: null,
    walkPts: [],              /* pointAt shim polyline ({x,z}) */
    walkTotal: 0
  };

  var LANE_OFFSET = 1.75; /* lane center offset (sec.1) */
  var segs = [];          /* nearestRoad segments */
  var walkCum = [0];      /* cumulative length per walk point */
  var patchCache = {};
  var incident = {};
  var nodeWidth = {};
  var startHeading = 0;
  /* Distance-culling registry (occlusion culling, leader ruling
     M-1819): small props register {obj, x, z} at build time; the tick
     hides them beyond the current fog far — fully fogged means
     invisible, so drawing them is pure waste. */
  var cullables = [];

  function nowMs() {
    return (typeof performance !== 'undefined' && performance.now)
      ? performance.now() : Date.now();
  }

  /* Deterministic hash -> [0,1). */
  function hash01(n) {
    n = n | 0;
    n = (n ^ 61) ^ (n >>> 16);
    n = n + (n << 3);
    n = n ^ (n >>> 4);
    n = Math.imul(n, 0x27d4eb2d);
    n = n ^ (n >>> 15);
    return (n >>> 0) / 4294967296;
  }

  function widthOf(cls) {
    var w = RC.roads && RC.roads.widths;
    return (w && w[cls]) || 12;
  }

  /* ---------------- graph prep (mirrors the roads builder's rules) ---- */

  function prepGraph() {
    var edges = W.graph.edges;
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i];
      var w = widthOf(e.class);
      (incident[e.a] = incident[e.a] || []).push(e);
      (incident[e.b] = incident[e.b] || []).push(e);
      nodeWidth[e.a] = Math.max(nodeWidth[e.a] || 0, w);
      nodeWidth[e.b] = Math.max(nodeWidth[e.b] || 0, w);
    }
  }

  function isRampMid(id) {
    var nd = W.graph.nodes[id];
    if (nd && nd.class === 'ramp') return true;
    var list = incident[id] || [];
    if (!list.length) return false;
    for (var k = 0; k < list.length; k++) {
      if (list[k].class !== 'ramp') return false;
    }
    return true;
  }

  function needsPatch(id) {
    if (patchCache[id] !== undefined) return patchCache[id];
    var list = incident[id] || [];
    var res = false;
    if (list.length >= 2 && !isRampMid(id)) {
      if (list.length > 2) {
        res = true;
      } else {
        var e1 = list[0], e2 = list[1];
        if (e1.class !== e2.class) {
          res = true;
        } else {
          var n1 = W.graph.nodes[e1.a === id ? e1.b : e1.a];
          var n2 = W.graph.nodes[e2.a === id ? e2.b : e2.a];
          var n0 = W.graph.nodes[id];
          var d1x = n1.x - n0.x, d1z = n1.z - n0.z;
          var d2x = n2.x - n0.x, d2z = n2.z - n0.z;
          var l1 = Math.sqrt(d1x * d1x + d1z * d1z) || 1;
          var l2 = Math.sqrt(d2x * d2x + d2z * d2z) || 1;
          res = (d1x * d2x + d1z * d2z) / (l1 * l2) > -0.999;
        }
      }
    }
    patchCache[id] = res;
    return res;
  }

  function patchHalf(id) {
    return needsPatch(id) ? (nodeWidth[id] || 12) / 2 : 0;
  }

  /* ---------------- start pose (sec.9) ---------------- */

  function computeStart() {
    var p = RC.data && RC.data.pois && RC.data.pois.start;
    if (p) {
      W.startPos = new THREE.Vector3(p.x, 0, p.z);
      var hv = p.headingVector || { x: 0, z: -1 };
      /* car convention: forward = (-sin h, -cos h) */
      startHeading = Math.atan2(-hv.x, -hv.z);
    } else {
      W.startPos = new THREE.Vector3(-497, 0, -150);
      startHeading = 0;
    }
  }

  function startPose() {
    if (!W.startPos) computeStart();
    return { pos: W.startPos.clone(), heading: startHeading };
  }

  /* ---------------- nearestRoad ---------------- */

  function buildSegments(roadsGroup) {
    var edges = W.graph.edges;
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i];
      if (e.class === 'ramp') continue; /* arcs sampled from geometry */
      var a = W.graph.nodes[e.a], b = W.graph.nodes[e.b];
      if (!a || !b) continue;
      segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, cls: e.class, edge: [e.a, e.b] });
    }
    if (roadsGroup) {
      roadsGroup.traverse(function (o) {
        if (!o.isMesh || !o.userData || !o.userData.arc) return;
        var pos = o.geometry && o.geometry.attributes && o.geometry.attributes.position;
        if (!pos) return;
        var prev = null;
        for (var k = 0; k + 1 < pos.count; k += 2) {
          /* arc ribbon vertices come in left/right pairs; the midpoint
             of each pair is a centerline sample */
          var x = (pos.getX(k) + pos.getX(k + 1)) / 2;
          var z = (pos.getZ(k) + pos.getZ(k + 1)) / 2;
          if (prev) {
            segs.push({
              ax: prev.x, az: prev.z, bx: x, bz: z, cls: 'ramp',
              edge: (o.userData.edges && o.userData.edges[0]) || null
            });
          }
          prev = { x: x, z: z };
        }
      });
    }
  }

  function nearestRoad(pos) {
    var best = {
      dist: Infinity, point: null, index: 0, t: 0,
      tangent: null, edge: null, 'class': null
    };
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      var abx = s.bx - s.ax, abz = s.bz - s.az;
      var apx = pos.x - s.ax, apz = pos.z - s.az;
      var len2 = abx * abx + abz * abz;
      var t = len2 > 0 ? (apx * abx + apz * abz) / len2 : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      var px = s.ax + abx * t, pz = s.az + abz * t;
      var dx = pos.x - px, dz = pos.z - pz;
      var dist = Math.sqrt(dx * dx + dz * dz);
      if (dist < best.dist) {
        var l = Math.sqrt(len2) || 1;
        best.dist = dist;
        best.point = new THREE.Vector3(px, 0, pz);
        best.index = i;
        best.t = t;
        best.tangent = new THREE.Vector3(abx / l, 0, abz / l);
        best.edge = s.edge;
        best['class'] = s.cls;
      }
    }
    return best;
  }

  /* ---------------- pointAt compatibility shim ---------------- */

  function buildWalk() {
    var nodes = W.graph.nodes;
    var adj = {};
    var edges = W.graph.edges;
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i];
      (adj[e.a] = adj[e.a] || []).push({ to: e.b, i: i });
      (adj[e.b] = adj[e.b] || []).push({ to: e.a, i: i });
    }
    /* start from the node nearest the start pose */
    var startId = null, bestD = Infinity;
    for (var id in nodes) {
      var d = (nodes[id].x - W.startPos.x) * (nodes[id].x - W.startPos.x) +
              (nodes[id].z - W.startPos.z) * (nodes[id].z - W.startPos.z);
      if (d < bestD) { bestD = d; startId = id; }
    }
    var visited = {};
    W.walkPts = [{ x: nodes[startId].x, z: nodes[startId].z }];
    (function dfs(cur) {
      var list = adj[cur] || [];
      for (var k = 0; k < list.length; k++) {
        if (visited[list[k].i]) continue;
        visited[list[k].i] = true;
        var n = nodes[list[k].to];
        W.walkPts.push({ x: n.x, z: n.z });
        dfs(list[k].to);
        W.walkPts.push({ x: nodes[cur].x, z: nodes[cur].z }); /* backtrack */
      }
    })(startId);
    walkCum = [0];
    W.walkTotal = 0;
    for (var j = 1; j < W.walkPts.length; j++) {
      var dx = W.walkPts[j].x - W.walkPts[j - 1].x;
      var dz = W.walkPts[j].z - W.walkPts[j - 1].z;
      W.walkTotal += Math.sqrt(dx * dx + dz * dz);
      walkCum.push(W.walkTotal);
    }
  }

  function pointAt(t) {
    if (W.walkPts.length < 2) {
      return {
        pos: W.startPos ? W.startPos.clone() : new THREE.Vector3(),
        tangent: new THREE.Vector3(0, 0, -1),
        right: new THREE.Vector3(1, 0, 0)
      };
    }
    var f = (((t % 1) + 1) % 1) * W.walkTotal;
    var i = 0;
    while (i < walkCum.length - 2 && walkCum[i + 1] < f) i++;
    var segLen = walkCum[i + 1] - walkCum[i];
    var frac = segLen > 0 ? (f - walkCum[i]) / segLen : 0;
    var a = W.walkPts[i], b = W.walkPts[i + 1];
    var dx = b.x - a.x, dz = b.z - a.z;
    var l = Math.sqrt(dx * dx + dz * dz) || 1;
    var tan = new THREE.Vector3(dx / l, 0, dz / l);
    return {
      pos: new THREE.Vector3(a.x + dx * frac, 0, a.z + dz * frac),
      tangent: tan,
      right: new THREE.Vector3(-tan.z, 0, tan.x)
    };
  }

  function canvasTexture(w, h, draw) {
    if (typeof document === 'undefined') return null;
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c);
    if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  /* Merge transformed position/normal/uv geometries into one. The
     vendored three r152 has no BufferGeometryUtils; inputs are disposed
     after their vertices are copied. Batch items may also carry car and
     own: their original index ranges let a driven root leave and rejoin
     its shared batch without moving the other cars' geometry. */
  function mergeStaticGeos(items) {
    var vTotal = 0, iTotal = 0;
    for (var a = 0; a < items.length; a++) {
      var g = items[a].geo;
      vTotal += g.attributes.position.count;
      iTotal += g.index ? g.index.count : g.attributes.position.count;
    }
    var positions = new Float32Array(vTotal * 3);
    var normals = new Float32Array(vTotal * 3);
    var uvs = new Float32Array(vTotal * 2);
    var colors = items.length && items[0].geo.attributes.color ? new Float32Array(vTotal * 3) : null;
    var indices = new (vTotal > 65535 ? Uint32Array : Uint16Array)(iTotal);
    var ranges = [];
    var v = new THREE.Vector3();
    var nm = new THREE.Matrix3();
    var vOff = 0, iOff = 0;
    for (var m = 0; m < items.length; m++) {
      var geo = items[m].geo, mat4 = items[m].matrix;
      var pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
      var index = geo.index;
      var vCount = pos.count;
      var iCount = index ? index.count : vCount;
      nm.getNormalMatrix(mat4);
      for (var i = 0; i < vCount; i++) {
        var o3 = (vOff + i) * 3, o2 = (vOff + i) * 2;
        v.fromBufferAttribute(pos, i).applyMatrix4(mat4);
        positions[o3] = v.x; positions[o3 + 1] = v.y; positions[o3 + 2] = v.z;
        v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        normals[o3] = v.x; normals[o3 + 1] = v.y; normals[o3 + 2] = v.z;
        uvs[o2] = uv.getX(i); uvs[o2 + 1] = uv.getY(i);
        if (colors) v.fromBufferAttribute(geo.attributes.color, i).toArray(colors, o3);
      }
      var rangeStart = iOff;
      for (var k = 0; k < iCount; k++) {
        indices[iOff + k] = (index ? index.getX(k) : k) + vOff;
      }
      if (items[m].car) {
        ranges.push({ car: items[m].car, own: items[m].own,
          start: rangeStart, count: iCount,
          indices: indices.slice(rangeStart, rangeStart + iCount) });
      }
      vOff += vCount; iOff += iCount;
      geo.dispose();
    }
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    if (colors) out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    out.setIndex(new THREE.BufferAttribute(indices, 1));
    if (ranges.length) out.userData.parkedRanges = ranges;
    return out;
  }

  W.nowMs = nowMs;
  W.incident = incident;
  W.canvasTexture = canvasTexture;
  W.mergeStaticGeos = mergeStaticGeos;
  W.nodeWidth = nodeWidth;
  W.widthOf = widthOf;
  W.patchHalf = patchHalf;
  W.needsPatch = needsPatch;
  W.hash01 = hash01;
  W.nearestRoad = nearestRoad;
  W.roadSegments = segs;
  W.cullables = cullables;
  W.LANE_OFFSET = LANE_OFFSET;
  W.computeStart = computeStart;
  W.prepGraph = prepGraph;
  W.buildSegments = buildSegments;
  W.buildWalk = buildWalk;
  W.startPose = startPose;
  W.pointAt = pointAt;
  return W;
};
