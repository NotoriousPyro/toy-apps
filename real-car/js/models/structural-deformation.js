/* Real Car — js/models/structural-deformation.js: how a damaged frame moves
 * while its remaining joints still hold it. The support rules live in
 * building-damage.js; this reads those walls and bays and turns them into a
 * continuous deformation of spans, columns, roofs and everything fixed to
 * them. It also measures the bond graph of fractured-wall.js and prepares
 * the per-vertex crumple of a section that has lost its support.
 *
 * RC.models.structuralDeformation.sample(f, sag, x, y, z, out)
 *   where a point in the building's frame goes now
 * .delayAt(f, x, y, z)       when that connection answers, 0..0.75 s
 * .attachment(f, sag, at, position, quaternion, scale)
 *   the same movement as a position, turn and stretch for a fitted part
 * .connection(f, bay, level, at)
 *   the remaining hinge, release delay and initial tip for a loose section
 * .measurePieces(pieces)     support, load and open joints in a bond graph
 * .advancePiece(piece, dt)   ease a piece towards its present strain
 * .releaseDelay(piece)       a fragment's place in the breaking connection
 * .prepareCrumple(falling)   generator: per-vertex targets for a lost section
 * .crumple(falling, t)       draw those targets at their own connection times
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.structuralDeformation = (function () {
  'use strict';

  var SKIRT = 0.35, SIDES = [['x0', -1, 0], ['x1', 1, 0], ['z0', 0, -1], ['z1', 0, 1]];
  var states = new WeakMap(), spaces = new WeakMap();

  function clamp(v, low, high) { return Math.max(low, Math.min(high, v)); }
  function hash(a, b, c) {
    var x = Math.sin(a * 12.9898 + b * 78.233 + (c || 0) * 37.719) * 43758.5453;
    return x - Math.floor(x);
  }
  function wallsAt(bay, level) { return (level ? bay.upper[level - 1] : bay.walls) || {}; }
  function live(w, bay) { return !!w && !w.broken && w.level < bay.top; }
  function next(f, bay, side) { return f.grid && f.grid[(bay.i + side[1]) + ',' + (bay.j + side[2])]; }
  function worn(w) {
    if (!w) return 0;
    if (w.broken) return 1;
    return clamp(Math.max(w.taken / Math.max(1, w.holds), (w.stress || 0) - 0.32,
      1 - (w.section == null ? 1 : w.section)), 0, 1);
  }

  function space(f) {
    var s = spaces.get(f);
    if (s && s.bays === f.bays) return s;
    var cell = 4, map = new Map();
    f.bays.forEach(function (b) {
      for (var x = Math.floor(b.x0 / cell); x <= Math.floor(b.x1 / cell); x++) {
        for (var z = Math.floor(b.z0 / cell); z <= Math.floor(b.z1 / cell); z++) {
          var key = x + ',' + z;
          if (!map.has(key)) map.set(key, []);
          map.get(key).push(b);
        }
      }
    });
    s = { bays: f.bays, cell: cell, map: map };
    spaces.set(f, s);
    return s;
  }

  function bayAt(f, x, z) {
    var s = space(f), list = s.map.get(Math.floor(x / s.cell) + ',' + Math.floor(z / s.cell));
    if (list) for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) return b;
    }
    /* Eaves and signs reach beyond the frame: find their nearest bay. */
    var best = null, near = Infinity;
    for (var j = 0; j < f.bays.length; j++) {
      var bay = f.bays[j];
      var dx = Math.max(bay.x0 - x, 0, x - bay.x1), dz = Math.max(bay.z0 - z, 0, z - bay.z1);
      var d = dx * dx + dz * dz;
      if (d < near) { near = d; best = bay; if (!d) break; }
    }
    return near <= 36 ? best : null;
  }

  /* One bay and storey: which of its four connections still carry it, how
     worn those connections are, and which way the lost support pulls. */
  function state(f, bay, level, sag) {
    level = clamp(level | 0, 0, Math.max(0, Math.min(f.storeys - 1, bay.top - 1)));
    var byLevel = states.get(bay);
    if (!byLevel) { byLevel = new Map(); states.set(bay, byLevel); }
    var rec = byLevel.get(level);
    if (!rec) {
      rec = { index: f.bays.indexOf(bay), level: level };
      byLevel.set(level, rec);
    }
    var below = level ? state(f, bay, level - 1, sag) : null;
    var walls = wallsAt(bay, level);
    var revision = bay.top * 17 + (below ? below.revision * 31 : 0),
      load = Math.round((sag ? sag[rec.index] || 0 : 0) * 1000) + (below ? below.load : 0);
    for (var i = 0; i < SIDES.length; i++) {
      var side = SIDES[i], own = walls[side[0]], other = next(f, bay, side);
      var upper = other && wallsAt(other, level)[side[0]];
      revision = revision * 33 + (other ? other.top + 1 : 0) * 7 + (own && own.broken ? 3 : 0) + (upper && upper.broken ? 2 : 0);
      if (own) load += Math.round(own.taken / Math.max(1, own.holds) * 100) + Math.round((own.stress || 0) * 100) +
        Math.round((own.section == null ? 1 : own.section) * 100);
      if (upper) load += Math.round(upper.taken / Math.max(1, upper.holds) * 100) + Math.round((upper.stress || 0) * 100);
    }
    if (rec.sagRef === sag && rec.revision === revision && rec.load === load) return rec;
    rec.sagRef = sag;
    rec.revision = revision;
    rec.load = load;
    var sides = [];
    for (var j = 0; j < SIDES.length; j++) {
      var side = SIDES[j], own = walls[side[0]], other = next(f, bay, side);
      var upper = other && wallsAt(other, level)[side[0]];
      var ownLive = live(own, bay), otherLive = !!other && other.top > level && live(upper, other);
      sides.push({ side: side, own: own, other: other, upper: upper,
        ownLive: ownLive, otherLive: otherLive, held: ownLive || otherLive, wear: worn(own) });
    }
    rec.sides = sides;
    rec.walls = walls;
    rec.wallList = Object.keys(walls).map(function (k) { return walls[k]; });
    rec.below = below;
    var ownWear = rec.wallList.map(function (w) { return worn(w); });
    rec.wear = Math.max(sag ? sag[rec.index] || 0 : 0, ownWear.length ? Math.max.apply(null, ownWear) : 0);
    rec.missing = 0;
    rec.support = 0;
    rec.nx = 0;
    rec.nz = 0;
    rec.compression = 0;
    rec.buckle = 0;
    sides.forEach(function (s) {
      if (s.held) rec.support++;
      var w = s.own, side = s.side;
      var lostHere = w && !live(w, bay);
      var lostNext = s.other && (s.other.top <= level || s.upper && !live(s.upper, s.other));
      if (lostHere || lostNext) {
        rec.missing++;
        rec.nx += side[1];
        rec.nz += side[2];
      }
      if (!w) return;
      var section = w.section == null ? 1 : w.section;
      rec.compression = Math.max(rec.compression,
        Math.min(0.2, w.taken / Math.max(1, w.holds) * 0.12) +
        Math.max(0, (w.stress || 0) - 0.45) * 0.12 + (1 - section) * 0.08);
      rec.buckle = Math.max(rec.buckle, Math.max(0, worn(w) - 0.22) * 0.3 +
        Math.max(0, (w.stress || 0) - 0.55) * 0.16);
    });
    var length = Math.hypot(rec.nx, rec.nz);
    if (length) { rec.nx /= length; rec.nz /= length; }
    rec.missing = Math.min(4, rec.missing);
    rec.compression = Math.min(0.38, rec.compression + rec.wear * 0.08);
    rec.buckle = Math.min(0.34, rec.buckle + Math.max(0, rec.wear - 0.3) * 0.12);
    rec.twistX = (sides[1].wear - sides[0].wear) * 0.22;
    rec.twistZ = (sides[3].wear - sides[2].wear) * 0.22;
    rec.response = clamp(0.04 + rec.wear * 0.12 + rec.missing * 0.07 + (1 - rec.support / 4) * 0.08 +
      hash(bay.i, bay.j, level) * 0.12, 0, 0.55);
    rec.belowCompression = (below ? below.belowCompression + below.compression : 0);
    return rec;
  }

  function span(u, negative, positive) {
    u = clamp(u, 0, 1);
    if (negative && positive) return Math.sin(Math.PI * u);
    if (negative) return u;
    if (positive) return 1 - u;
    return 1;
  }

  function weights(st, u, v) {
    var wx = span(u, st.sides[0].held, st.sides[1].held);
    var wz = span(v, st.sides[2].held, st.sides[3].held);
    return wx * wz;
  }

  /* The same continuous field is used for every vertex and fitted part.
     Supported edges have zero span movement; a free end moves the most. */
  function sample(f, sag, x, y, z, out) {
    out.x = x; out.y = y; out.z = z;
    out.delay = 0;
    if (y < SKIRT || !f || !f.bays || !f.bays.length) return out;
    var bay = bayAt(f, x, z);
    if (!bay) return out;
    var level = clamp(Math.floor((y - SKIRT) / f.storey), 0, f.storeys - 1);
    var st = state(f, bay, level, sag);
    var u = (x - bay.x0) / Math.max(0.001, bay.x1 - bay.x0);
    var v = (z - bay.z0) / Math.max(0.001, bay.z1 - bay.z0);
    var h = clamp((y - level * f.storey) / f.storey, 0, 1);
    var pinned = weights(st, u, v);
    out.delay = clamp(st.response + (1 - pinned) * 0.12, 0, 0.75);
    out.y -= (st.belowCompression || 0) + st.compression * h;
    out.y -= st.wear * 0.55 * pinned;
    out.y += ((u - 0.5) * st.twistX + (v - 0.5) * st.twistZ) * pinned;

    /* A pier bows between its own ends rather than shaking as a whole. */
    var nearest = null, distance = Infinity, along = 0;
    for (var i = 0; i < st.wallList.length; i++) {
      var w = st.wallList[i];
      var dx = w.bx - w.ax, dz = w.bz - w.az;
      var t = clamp(((x - w.ax) * dx + (z - w.az) * dz) / Math.max(0.001, dx * dx + dz * dz), 0, 1);
      var d = Math.hypot(x - w.ax - dx * t, z - w.az - dz * t);
      if (d < distance) { distance = d; nearest = w; along = t; }
    }
    if (nearest && distance < 0.75) {
      var sign = hash(bay.i + along, bay.j, level + nearest.level) < 0.5 ? -1 : 1;
      var dx = st.nx || nearest.nx * sign, dz = st.nz || nearest.nz * sign;
      var bow = st.buckle * Math.sin(Math.PI * h) * (1 - distance / 0.75);
      out.x += dx * bow;
      out.z += dz * bow;
    }
    if (y >= SKIRT) out.y = Math.max(SKIRT, out.y);
    return out;
  }

  function delayAt(f, x, y, z) {
    if (y < SKIRT || !f || !f.bays || !f.bays.length) return 0;
    var bay = bayAt(f, x, z);
    if (!bay) return 0;
    var level = clamp(Math.floor((y - SKIRT) / f.storey), 0, f.storeys - 1);
    var st = state(f, bay, level, f.sag);
    var u = (x - bay.x0) / Math.max(0.001, bay.x1 - bay.x0);
    var v = (z - bay.z0) / Math.max(0.001, bay.z1 - bay.z0);
    return clamp(st.response + (1 - weights(st, u, v)) * 0.12, 0, 0.75);
  }

  var ax = new THREE.Vector3(), ay = new THREE.Vector3(), az = new THREE.Vector3();
  var px = new THREE.Vector3(), py = new THREE.Vector3(), pz = new THREE.Vector3();
  var basis = new THREE.Matrix4();
  /* Fitted parts get the derivative of the same field, not just a translated
     centre: a twisting floor turns its doors and windows with it. */
  function attachment(f, sag, at, position, quaternion, scale) {
    var eps = 0.05;
    sample(f, sag, at.x, at.y, at.z, position);
    sample(f, sag, at.x + eps, at.y, at.z, px);
    sample(f, sag, at.x, at.y + eps, at.z, py);
    sample(f, sag, at.x, at.y, at.z + eps, pz);
    ax.subVectors(px, position).divideScalar(eps);
    ay.subVectors(py, position).divideScalar(eps);
    az.subVectors(pz, position).divideScalar(eps);
    var lx = ax.length(), ly = ay.length(), lz = az.length();
    scale.set(Math.max(0.05, lx), Math.max(0.05, ly), Math.max(0.05, lz));
    if (lx > 1e-6) ax.divideScalar(lx); else ax.set(1, 0, 0);
    if (ly > 1e-6) ay.divideScalar(ly); else ay.set(0, 1, 0);
    if (lz > 1e-6) az.divideScalar(lz); else az.set(0, 0, 1);
    basis.makeBasis(ax, ay, az);
    quaternion.setFromRotationMatrix(basis);
    return position.delay;
  }

  /* Where a loose roof or floor is still pinned, and when its connection
     lets go. The hinge is on a live wall, never at an arbitrary group centre. */
  function connection(f, bay, level, at) {
    bay = bay || bayAt(f, at.x, at.z);
    level = clamp(level | 0, 0, f.storeys - 1);
    var st = state(f, bay, level, f.sag);
    var chosen = null, score = Infinity;
    st.sides.forEach(function (s) {
      if (!s.held) return;
      var side = s.side;
      var value = st.nx * side[1] + st.nz * side[2] + hash(bay.i + side[1], bay.j + side[2], level) * 0.08;
      if (value < score) { score = value; chosen = s; }
    });
    var point = new THREE.Vector3(at.x, at.y, at.z), axis = new THREE.Vector3(1, 0, 0);
    if (chosen) {
      var side = chosen.side;
      if (side[1]) {
        point.x = side[1] < 0 ? bay.x0 : bay.x1;
        point.z = clamp(at.z, bay.z0, bay.z1);
        axis.set(0, 0, 1);
      } else {
        point.z = side[2] < 0 ? bay.z0 : bay.z1;
        point.x = clamp(at.x, bay.x0, bay.x1);
        axis.set(1, 0, 0);
      }
    } else {
      point.set((bay.x0 + bay.x1) / 2, at.y, (bay.z0 + bay.z1) / 2);
      axis.set(st.nz, 0, -st.nx);
      if (!axis.lengthSq()) axis.set(1, 0, 0);
    }
    var rx = (bay.x0 + bay.x1) / 2 - point.x, rz = (bay.z0 + bay.z1) / 2 - point.z;
    var crossY = axis.z * rx - axis.x * rz;
    if (crossY > 0) axis.negate();
    axis.normalize();
    var reach = Math.hypot(rx, rz);
    var delay = clamp(st.response + reach * 0.035 +
      hash(bay.i + at.x * 0.17, bay.j + at.z * 0.13, level + 9) * 0.12, 0.02, 0.9);
    return { point: point, axis: axis, delay: delay,
      preTip: Math.min(0.22, 0.04 + st.wear * 0.12 + st.missing * 0.015),
      preSag: Math.min(0.09, 0.015 + st.wear * 0.06), state: st };
  }

  /* ---- the bond graph of individual bricks and boards ---- */

  function measurePieces(pieces) {
    if (!pieces) return pieces;
    var rows = new Map();
    pieces.forEach(function (p) {
      p.links = p.links || [];
      var row = p.row || 0;
      if (!rows.has(row)) rows.set(row, []);
      rows.get(row).push(p);
    });
    var order = Array.from(rows.keys()).sort(function (a, b) { return a - b; });
    order.forEach(function (row) {
      rows.get(row).forEach(function (p) {
        var support = row ? 0 : 1, below = false;
        p.links.forEach(function (link) {
          var o = link.other;
          if ((o.row || 0) >= row) return;
          below = true;
          if (link.bond.strength <= 0 || o.detached || o.removed) return;
          support = Math.max(support, Math.min(o.support || 0, link.bond.strength));
        });
        /* A jamb can start on a continuous sill above the foundation. */
        if (!below) support = 1;
        p.support = p.detached || p.removed ? 0 : clamp(Math.min(support, Math.max(0, 1 - p.damage)), 0, 1);
        p.load = 1;
      });
    });
    for (var i = order.length - 1; i >= 0; i--) {
      rows.get(order[i]).forEach(function (p) {
        var row = p.row || 0, lower = [];
        p.links.forEach(function (link) {
          var o = link.other;
          if ((o.row || 0) < row && link.bond.strength > 0 && !o.detached && !o.removed) lower.push(link);
        });
        lower.forEach(function (link) {
          link.other.load = (link.other.load || 1) + p.load * link.bond.strength / lower.length;
        });
      });
    }
    pieces.forEach(function (p) {
      var open = 0;
      p.links.forEach(function (link) {
        if (link.bond.strength <= 0.02 || link.other.detached || link.other.removed) open = Math.max(open, 1 - link.bond.strength);
      });
      p.seam = clamp(Math.max(open, p.damage * 0.18), 0, 1);
      p.strain = clamp((1 - p.support) * 0.72 + Math.max(0, p.load - 1) * 0.1 + p.damage * 0.24, 0, 1);
      p.response = clamp(0.03 + p.seam * 0.18 + hash(p.col || 0, p.row || 0, p.face ? p.face.i : 0) * 0.14, 0, 0.55);
    });
    return pieces;
  }

  function advancePiece(p, dt) {
    var target = p.strain || 0;
    if (p.strainTarget === target && p.poseStrain === target && p.poseSeam === (p.seam || 0)) return false;
    if (p.strainTarget !== target) {
      p.strainTarget = target;
      p.strainFrom = p.poseStrain || 0;
      p.seamFrom = p.poseSeam || 0;
      p.strainTime = 0;
    }
    p.strainTime = (p.strainTime || 0) + dt;
    var u = clamp((p.strainTime - (p.response || 0)) / 0.45, 0, 1);
    var k = u * u * (3 - 2 * u);
    var strain = (p.strainFrom || 0) + (target - (p.strainFrom || 0)) * k;
    var seam = (p.seamFrom || 0) + ((p.seam || 0) - (p.seamFrom || 0)) * k;
    if (Math.abs(strain - (p.poseStrain || 0)) < 0.0001 && Math.abs(seam - (p.poseSeam || 0)) < 0.0001) return false;
    p.poseStrain = strain;
    p.poseSeam = seam;
    return true;
  }

  function releaseDelay(p) {
    var near = Infinity;
    (p.links || []).forEach(function (link) {
      if (link.bond.strength <= 0 || link.other.detached || link.other.removed || !(link.other.support > 0)) return;
      near = Math.min(near, Math.abs((link.other.row || 0) - (p.row || 0)) +
        Math.abs((link.other.col || 0) - (p.col || 0)) * 0.2);
    });
    return clamp(0.03 + (near === Infinity ? 0.24 : near * 0.07) +
      hash(p.col || 0, p.row || 0, p.face ? p.face.i : 0) * 0.16, 0, 0.55);
  }

  /* ---- a lost section crumples vertex by vertex, not as one rigid group ---- */

  function* prepareCrumple(p) {
    var body = p.f.body;
    body.updateWorldMatrix(true, true);
    p.walls.updateWorldMatrix(true, true);
    var inverse = body.matrixWorld.clone().invert(), meshes = [];
    p.walls.traverse(function (o) { if (o.isMesh && o.geometry.attributes.position) meshes.push(o); });
    p.crumpleMeshes = [];
    for (var m of meshes) {
      var pos = m.geometry.attributes.position;
      var toBody = new THREE.Matrix4().multiplyMatrices(inverse, m.matrixWorld);
      var back = toBody.clone().invert();
      var base = new Float32Array(pos.array), target = new Float32Array(base.length);
      var delays = new Float32Array(pos.count), v = new THREE.Vector3(), q = new THREE.Vector3();
      for (var i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(toBody);
        var x = v.x, y = v.y, z = v.z;
        sample(p.f, p.f.sag, x, y, z, q);
        var bay = bayAt(p.f, x, z);
        var level = bay ? clamp(Math.floor((y - SKIRT) / p.f.storey), 0, p.f.storeys - 1) : 0;
        var st = bay ? state(p.f, bay, level, p.f.sag) : null;
        var h = clamp((y - level * p.f.storey) / p.f.storey, 0, 1);
        var varied = hash(Math.floor(x * 3), Math.floor(y * 3), Math.floor(z * 3));
        q.y = SKIRT + Math.max(0, q.y - SKIRT) * (0.06 + varied * 0.08) + varied * 0.12;
        if (st) {
          q.x += st.nx * st.wear * (0.18 + h * 0.3);
          q.z += st.nz * st.wear * (0.18 + h * 0.3);
        }
        q.applyMatrix4(back);
        target[i * 3] = q.x; target[i * 3 + 1] = q.y; target[i * 3 + 2] = q.z;
        delays[i] = q.delay;
        if (i % 1024 === 0) yield;
      }
      m.frustumCulled = false;
      p.crumpleMeshes.push({ mesh: m, base: base, target: target, delays: delays });
      yield;
    }
  }

  function crumple(p, t) {
    if (!p.crumpleMeshes) return;
    p.crumpleMeshes.forEach(function (rec) {
      var at = rec.mesh.geometry.attributes.position, array = at.array;
      for (var i = 0; i < rec.delays.length; i++) {
        var span = Math.max(0.12, p.time - rec.delays[i]);
        var u = clamp((t - rec.delays[i]) / span, 0, 1), k = u * u * (3 - 2 * u);
        var o = i * 3;
        for (var c = 0; c < 3; c++) array[o + c] = rec.base[o + c] + (rec.target[o + c] - rec.base[o + c]) * k;
      }
      at.needsUpdate = true;
    });
  }

  return { sample: sample, delayAt: delayAt, attachment: attachment, connection: connection,
    measurePieces: measurePieces, advancePiece: advancePiece, releaseDelay: releaseDelay,
    prepareCrumple: prepareCrumple, crumple: crumple };
})();
