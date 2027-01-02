/* Real Car — js/models/roof-debris.js: a roof or a floor comes apart into
 * the things it is built of. js/building-damage.js decides what has lost its
 * support; this cuts that into panels, lays rafters and boards under them,
 * lets each go in turn and tumble, and batches them again once they lie.
 *
 * RC.roofDebris.cells(bounds, across)  boxes [x0,x1,y0,y1,z0,z1] to cut along;
 *                                      across: m, sections of walls that wide,
 *                                      whole from bottom to top
 * RC.roofDebris.sheets(geo, place)     slopes and walls of a panel, apart
 * RC.roofDebris.timbers(bay, ys)       rafters and boards: [{ geo, flat }]
 * RC.roofDebris.wood()                 their material
 * RC.roofDebris.gather(parts, to)      which of them fall as one (a generator)
 * RC.roofDebris.piece(g, floor, delay) the fall of group g, origin at its middle
 * RC.roofDebris.step(piece, t)         sets g for t s after the break; true: at rest
 *                                      piece.spin0: rad/s it already turned
 *                                      about its hinge
 * RC.roofDebris.batch(groups)          fewer groups holding the same things */
window.RC = window.RC || {};
RC.roofDebris = (function () {
  'use strict';

  var PANEL = 1.6, MOST = 64;      /* m across; panels of one roof surface */
  var HAIR = 0.003;
  var BUSY = 90;                   /* pieces falling apart from each other */
  var BOUNCE = 0.28;               /* s a landed piece takes to settle */
  var timber = null, seed = 7;

  function random() { seed = seed * 16807 % 2147483647; return seed / 2147483647; }
  function wood() {
    return timber || (timber = new THREE.MeshStandardMaterial({ color: 0x8a6440, roughness: 0.9 }));
  }

  function cells(bounds, across) {
    var w = bounds.max.x - bounds.min.x, d = bounds.max.z - bounds.min.z;
    var size = across || Math.max(PANEL, Math.sqrt(w * d / MOST));
    var nx = Math.max(1, Math.round(w / size)), nz = Math.max(1, Math.round(d / size));
    var h = bounds.max.y - bounds.min.y, ny = h > 2.6 && !across ? Math.round(h / 2) : 1;
    if (nx * nz * ny < 2) return [];
    var list = [];
    for (var i = 0; i < nx; i++) {
      for (var j = 0; j < nz; j++) {
        /* joints are not in one line: every other row is offset */
        var shift = j % 2 ? w / nx * 0.3 : 0;
        /* reaching a hair past the joint: a face lying in it is in no box
           otherwise, and all of those stay behind as one great frame */
        list.push([i ? bounds.min.x + w * i / nx + shift : -999,
          i < nx - 1 ? bounds.min.x + w * (i + 1) / nx + shift + HAIR : 999, -999, 999,
          j ? bounds.min.z + d * j / nz : -999, j < nz - 1 ? bounds.min.z + d * (j + 1) / nz + HAIR : 999]);
        /* a gable is high: it breaks across too */
        var whole = list.pop();
        for (var k = 0; k < ny; k++) {
          var part = whole.slice();
          if (k) part[2] = bounds.min.y + h * k / ny;
          if (k < ny - 1) part[3] = bounds.min.y + h * (k + 1) / ny + HAIR;
          list.push(part);
        }
      }
    }
    return list;
  }

  var corners = null;
  /* which way triangle t lies: 0 floor or slope, 1 a wall across x, 2 across z */
  function lie(geo, t, place) {
    corners = corners || [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    var p = geo.attributes.position, a = corners[0], b = corners[1], c = corners[2];
    for (var k = 0; k < 3; k++) corners[k].fromBufferAttribute(p, t + k).applyMatrix4(place);
    var n = b.sub(a).cross(c.sub(a));
    if (Math.abs(n.y) >= n.length() * 0.5) return 0;
    return Math.abs(n.x) >= Math.abs(n.z) ? 1 : 2;
  }

  /* A panel with a gable and the slope over it cannot lie down as one: give
     each way it faces a sheet of its own. Small things stay whole.
     place: the geometry in the building's own coordinates */
  function sheets(geo, place) {
    geo.computeBoundingBox();
    var size = geo.boundingBox.getSize(new THREE.Vector3());
    if (Math.max(size.x, size.y, size.z) < 1.2) return [geo];
    var count = geo.attributes.position.count, sets = [[], [], []];
    var groups = geo.groups.length ? geo.groups : [{ start: 0, count: count, materialIndex: 0 }];
    groups.forEach(function (g) {
      for (var t = g.start; t + 2 < Math.min(count, g.start + g.count); t += 3) {
        sets[lie(geo, t, place)].push({ t: t, material: g.materialIndex });
      }
    });
    sets = sets.filter(function (set) { return set.length; });
    if (sets.length < 2) return [geo];
    var out = sets.map(function (set) {
      var part = new THREE.BufferGeometry();
      Object.keys(geo.attributes).forEach(function (name) {
        var a = geo.attributes[name], n = a.itemSize, array = new Float32Array(set.length * 3 * n);
        set.forEach(function (tri, i) {
          array.set(a.array.subarray(tri.t * n, (tri.t + 3) * n), i * 3 * n);
        });
        part.setAttribute(name, new THREE.BufferAttribute(array, n));
      });
      if (geo.groups.length) {
        for (var from = 0, i = 1; i <= set.length; i++) {
          if (i < set.length && set[i].material === set[from].material) continue;
          part.addGroup(from * 3, (i - from) * 3, set[from].material);
          from = i;
        }
      }
      return part;
    });
    geo.dispose();
    return out;
  }

  /* In the building's own coordinates: two rafters under the roof, and at
     each floor height a few lengths of boarding. */
  function timbers(bay, ys) {
    var w = bay.x1 - bay.x0, d = bay.z1 - bay.z0, x = (bay.x0 + bay.x1) / 2, list = [];
    function add(width, height, depth, px, py, pz) {
      var geo = new THREE.BoxGeometry(width, height, depth).toNonIndexed();
      geo.translate(px, py, pz);
      list.push(geo);
    }
    ys.forEach(function (y, n) {
      [0.27, 0.73].forEach(function (k) { add(w * 0.96, 0.16, 0.1, x, y - 0.14, bay.z0 + d * k); });
      if (!n) return;                  /* the top one carries the roof */
      for (var i = 0; i < 2; i++) {
        /* three boards side by side, ends not flush */
        for (var b = 0; b < 3; b++) {
          add(0.19, 0.035, d * (0.36 + random() * 0.1), x - w * 0.22 + i * w * 0.44 + (b - 1) * 0.21,
            y, bay.z0 + d * (0.3 + random() * 0.4));
        }
      }
    });
    return list;
  }

  /* a sheet with its underside: the same triangles the other way round,
     facing away and in the dark of a roof space */
  function backed(geo) {
    var out = new THREE.BufferGeometry(), count = geo.attributes.position.count;
    Object.keys(geo.attributes).forEach(function (name) {
      var a = geo.attributes[name], size = a.itemSize, array = new Float32Array(count * size * 2);
      var shade = name === 'normal' ? -1 : name === 'color' ? 0.45 : 1;
      for (var i = 0; i < count; i++) {
        var turned = count + i - i % 3 + [0, 2, 1][i % 3];
        for (var c = 0; c < size; c++) {
          var v = a.array[i * size + c];
          array[i * size + c] = v;
          array[turned * size + c] = v * shade;
        }
      }
      out.setAttribute(name, new THREE.BufferAttribute(array, size));
    });
    geo.groups.forEach(function (g) {
      out.addGroup(g.start, g.count, g.materialIndex);
      out.addGroup(count + g.start, g.count, g.materialIndex);
    });
    return out;
  }

  /* parts ({ mesh, geo }) as lists that fall as one: each its own while there
     are few, else neighbours together, so that a great hall draws no more
     than a house. to: the building's inverse world matrix */
  function* gather(parts, to) {
    if (parts.length <= BUSY) return parts.map(function (p) { return [p]; });
    var at = [], ways = [], place = new THREE.Matrix4();
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      p.geo.computeBoundingBox();
      at.push(p.geo.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(p.mesh.matrixWorld).applyMatrix4(to));
      /* only like lies with like: a pile of floor and wall would stay standing */
      place.multiplyMatrices(to, p.mesh.matrixWorld);
      var tally = [0, 0, 0];
      for (var t = 0; t + 2 < p.geo.attributes.position.count; t += 3) tally[lie(p.geo, t, place)]++;
      /* and slopes only of one plane: two make a box of air that stands up */
      var n = facing({ children: [{ geometry: p.geo, matrix: place }] });
      ways.push(!n ? tally.indexOf(Math.max.apply(null, tally)) :
        [Math.round(n.x * 4), Math.round(n.y * 4), Math.round(n.z * 4), Math.round(n.dot(at[i]) / 0.8)].join(':'));
      yield;
    }
    for (var size = PANEL; ; size *= 1.4) {
      var piles = new Map();
      at.forEach(function (c, i) {
        var key = [Math.floor(c.x / size), Math.floor(c.y / 2.7), Math.floor(c.z / size), ways[i]].join();
        if (!piles.has(key)) piles.set(key, []);
        piles.get(key).push(parts[i]);
      });
      if (piles.size <= BUSY || size > 40) return Array.from(piles.values());
    }
  }

  var up = null;
  /* the way a sheet faces, or null for something with body to it */
  function facing(g) {
    var sum = new THREE.Vector3(), area = 0;
    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    g.children.forEach(function (m) {
      var p = m.geometry.attributes.position;
      for (var t = 0; t + 2 < p.count; t += 3) {
        a.fromBufferAttribute(p, t).applyMatrix4(m.matrix);
        b.fromBufferAttribute(p, t + 1).applyMatrix4(m.matrix);
        c.fromBufferAttribute(p, t + 2).applyMatrix4(m.matrix);
        var n = b.sub(a).cross(c.sub(a));
        /* both faces of an upright sheet count the same way, or they cancel */
        if (Math.abs(n.y) > n.length() * 0.1 ? n.y < 0 : n.dot(sum) < 0) n.negate();
        area += n.length();
        sum.add(n);
      }
    });
    return area && sum.length() / area > 0.75 ? sum.normalize() : null;
  }

  /* g stands where the piece was, turned as the building is; floor is the
     height it comes to rest on. */
  /* A slope off a pitched roof, its box squared to the building, is half air
     and would rest on that: g turns to lie along the sheet, and what it holds
     turns back, so that nothing moves. */
  function square(g, normal) {
    var across = normal.toArray().map(Math.abs), thin = across.indexOf(Math.max.apply(null, across));
    var axis = new THREE.Vector3().setComponent(thin, Math.sign(normal.getComponent(thin)));
    var turn = new THREE.Quaternion().setFromUnitVectors(axis, normal);
    var back = new THREE.Matrix4().makeRotationFromQuaternion(turn.clone().invert());
    g.children.forEach(function (m) {
      m.updateMatrix();
      m.geometry.applyMatrix4(m.matrix).applyMatrix4(back);
      m.position.set(0, 0, 0);
      m.quaternion.identity();
      m.scale.set(1, 1, 1);
      m.updateMatrix();
    });
    g.quaternion.multiply(turn);
    normal.copy(axis);
  }

  function piece(g, floor, delay) {
    up = up || new THREE.Vector3(0, 1, 0);
    var normal = facing(g), box = new THREE.Box3();
    if (normal) square(g, normal);
    g.children.forEach(function (m) {
      m.geometry.computeBoundingBox();
      box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrix));
    });
    var start = g.quaternion.clone(), end = start.clone();
    if (normal) {
      var world = normal.clone().applyQuaternion(start);
      end.premultiply(new THREE.Quaternion().setFromUnitVectors(world, up));
    }
    end.premultiply(new THREE.Quaternion().setFromAxisAngle(up, (random() - 0.5) * 0.7));
    /* leaning on what is under it, no two alike: else they read as one sheet */
    var lean = random() * 6.283, tilt = 0.06 + random() * 0.2;
    end.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(lean), 0, Math.sin(lean)), tilt));
    var reach = box.isEmpty() ? 0 : Math.min(1, Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2);
    var rest = floor + 0.05 + random() * 0.16 + reach * Math.sin(tilt) * 0.6 + (normal || box.isEmpty() ? 0 : (box.max.y - box.min.y) / 2);
    var drop = Math.max(0, g.position.y - rest), angle = random() * 6.283;
    return { g: g, normal: normal, from: g.position.y, drop: drop, delay: delay, start: start, end: end,
      x: g.position.x, z: g.position.z, drift: null,
      axis: new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)),
      tumble: Math.min(1.4, drop * 0.35) * (0.4 + random() * 0.6),
      lands: delay + Math.sqrt(drop / 4.905), over: delay + Math.sqrt(drop / 4.905) + BOUNCE };
  }

  var turn = null, hingeOffset = null, hingeTurn = null;
  function step(s, t) {
    turn = turn || new THREE.Quaternion();
    var own = Math.max(0, t - s.delay), whole = Math.sqrt(s.drop / 4.905);
    var k = whole ? Math.min(1, own / whole) : own > 0 ? 1 : 0;
    var after = Math.min(1, Math.max(0, t - s.lands) / BOUNCE);
    s.g.position.y = s.from - s.drop * k * k + Math.sin(after * Math.PI) * Math.min(0.14, s.drop * 0.04);
    if (s.drift) {
      var slide = Math.min(0.42, s.drop * 0.12) * k * k;
      s.g.position.x = s.x + s.drift.x * slide;
      s.g.position.z = s.z + s.drift.z * slide;
    }
    s.g.quaternion.copy(s.start).slerp(s.end, k * k);
    s.g.quaternion.premultiply(turn.setFromAxisAngle(s.axis, s.tumble * Math.sin(k * Math.PI)));
    if (s.hinge && s.hingeAxis) {
      /* Before the joint lets go the free edge is already sagging and the
         supported edge stays put. The same hinge then carries into the fall. */
      var waiting = s.delay > 0 ? Math.max(0, Math.min(1, t / s.delay)) : 1;
      var before = t < s.delay;
      /* it goes on at the speed it brought, and sags further from there */
      var brought = (s.spin0 || 0) * s.delay;
      var most = Math.max((s.preTip || 0) + (s.preSag || 0) * 0.5, brought);
      /* held along one side it swings as gravity pulls it, until it breaks */
      if (s.pull) most = brought + s.pull * s.delay * s.delay / 2;
      var angle = before ? brought * waiting + (most - brought) * waiting * waiting : most * (1 - k);
      hingeOffset = hingeOffset || new THREE.Vector3();
      hingeTurn = hingeTurn || new THREE.Quaternion();
      hingeOffset.subVectors(s.g.position, s.hinge).applyAxisAngle(s.hingeAxis, angle);
      s.g.position.copy(s.hinge).add(hingeOffset);
      s.g.quaternion.premultiply(hingeTurn.setFromAxisAngle(s.hingeAxis, angle));
    }
    return t >= s.over;
  }

  /* One group per bay and storey, one mesh per material in it: what lies
     still costs a few draws, and can still fall further with its bay. */
  function batch(groups) {
    var piles = [];
    groups.forEach(function (g) {
      var pile = piles.find(function (p) {
        return p.bay === g.supportBay && p.high === g.userData.high;
      });
      if (!pile) piles.push(pile = { bay: g.supportBay, high: g.userData.high, groups: [] });
      pile.groups.push(g);
    });
    return piles.map(function (pile) {
      var out = new THREE.Group(), materials = new Map(), loose = [];
      pile.groups.forEach(function (g) { out.position.add(g.position); });
      out.position.divideScalar(pile.groups.length);
      out.position.y = Math.min.apply(null, pile.groups.map(function (g) { return g.position.y; }));
      out.updateMatrixWorld(true);
      var inverse = out.matrixWorld.clone().invert();
      pile.groups.forEach(function (g) {
        if (g.parent) g.parent.remove(g);
        g.updateMatrixWorld(true);
        g.children.slice().forEach(function (m) {
          var matrix = inverse.clone().multiply(g.matrixWorld).multiply(m.matrix);
          if (Array.isArray(m.material)) {
            m.matrix.copy(matrix);
            loose.push(m);
            return;
          }
          var names = Object.keys(m.geometry.attributes).sort().join();
          var key = m.material.uuid + names;
          if (!materials.has(key)) materials.set(key, { material: m.material, geos: [] });
          materials.get(key).geos.push(m.geometry.applyMatrix4(matrix));
        });
      });
      materials.forEach(function (set) {
        var geo = new THREE.BufferGeometry();
        Object.keys(set.geos[0].attributes).forEach(function (name) {
          var size = set.geos[0].attributes[name].itemSize;
          var length = set.geos.reduce(function (n, g) { return n + g.attributes[name].count * size; }, 0);
          var array = new Float32Array(length), at = 0;
          set.geos.forEach(function (g) {
            var a = g.attributes[name];
            for (var i = 0; i < a.count; i++) {
              for (var c = 0; c < size; c++) array[at++] = a.array[i * size + c];
            }
          });
          geo.setAttribute(name, new THREE.BufferAttribute(array, size));
        });
        set.geos.forEach(function (g) { g.dispose(); });
        var mesh = new THREE.Mesh(geo, set.material);
        mesh.matrixAutoUpdate = false;
        mesh.castShadow = true;
        out.add(mesh);
      });
      loose.forEach(function (m) { out.add(m); });
      out.userData.high = pile.high;
      out.supportBay = pile.bay;
      return out;
    });
  }

  return { sheets: sheets, backed: backed, gather: gather, cells: cells, timbers: timbers, wood: wood, piece: piece, step: step, batch: batch };
})();
