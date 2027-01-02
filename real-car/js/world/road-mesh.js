/* Real Car — js/world/road-mesh.js: road surface geometry that follows
 * the shared surface profile (road-profile.js), so the drawn mesh and
 * the collision/ground query agree everywhere.
 *
 * RC.roadMesh = { surfaceRibbon, profileStrip, terrain, tiles, drape }
 *
 * surfaceRibbon(ax, az, bx, bz, cls, width, material, edgeA, edgeB)
 * builds one road edge's drivable surface as a segmented triangle
 * strip: the centreline follows the profile's crest, the cross-section
 * carries the camber crown (5 points across), and side skirts close
 * the edges down to the terrain so an elevated section never floats.
 * The mesh is tagged userData.profileShaped so markings.js skips the
 * flat-lighting pass (the computed normals already carry the slope).
 *
 * terrain(size, cells) is the ground plane (to be laid flat by a quarter
 * turn about X), finely cut where RC.roadProfile says the land rises or
 * falls. drape(object, skip) sets what stands on the level ground down or
 * up onto that land: small things are moved, long shapes are cut and bent.
 * tiles(mesh, size) cuts the drawing of an indexed mesh into squares of its
 * own x-y plane, size on a side, so that those out of view are not drawn.
 *
 * Classic script, self-registers on window.RC, touches THREE only
 * inside function bodies. Needs RC.roadProfile loaded first.
 */
window.RC = window.RC || {};
RC.roadMesh = (function () {
  'use strict';

  /* Cross-section points as fractions of the half width: left edge,
     left lane, crown, right lane, right edge. Enough to carry the
     camber curve without excess vertices. */
  var CROSS = [-1, -0.5, 0, 0.5, 1];
  var STRIDE = CROSS.length;

  /* Segment length target for the longitudinal tessellation: fine
     enough that a 1.5 m crest over 100 m reads as a smooth curve. */
  var SEG_LEN = 3;

  function profile() {
    return RC.roadProfile || null;
  }

  /* Segmented road surface ribbon from (ax,az) to (bx,bz) of the given
     class and width, following RC.roadProfile. edgeA/edgeB are the
     graph node ids, used to find the matching profile segment. When
     the profile has no segment for the edge (or is not loaded), the
     ribbon falls back to a flat strip at SURFACE_Y. */
  function surfaceRibbon(ax, az, bx, bz, cls, width, material, edgeA, edgeB) {
    var P = profile();
    var dx = bx - ax, dz = bz - az;
    var len = Math.sqrt(dx * dx + dz * dz);
    if (len < 0.001) return null;
    var ux = dx / len, uz = dz / len;
    var nx = -uz, nz = ux;
    var halfW = width / 2;
    var seg = P && edgeA !== undefined ? P.segmentFor(edgeA, edgeB) : null;
    /* segmentFor matches either direction; if the edge runs b->a in
       the profile, flip d so heights line up with this ribbon's a->b */
    var flipped = false;
    if (seg && (seg.ax !== ax || seg.az !== az)) flipped = true;
    var SURFACE_Y = P ? P.SURFACE_Y : 0.02;

    var nSeg = Math.max(1, Math.ceil(len / SEG_LEN));
    var verts = [], idx = [];
    var i, j;

    /* top surface: (nSeg+1) rows of STRIDE vertices */
    for (i = 0; i <= nSeg; i++) {
      var d = len * i / nSeg;
      var cx = ax + ux * d, cz = az + uz * d;
      for (j = 0; j < STRIDE; j++) {
        var lat = CROSS[j] * halfW;
        var h = SURFACE_Y;
        if (seg) {
          h = P.segHeight(seg, flipped ? len - d : d, flipped ? -lat : lat);
        }
        verts.push(cx + nx * lat, h, cz + nz * lat);
      }
    }
    for (i = 0; i < nSeg; i++) {
      for (j = 0; j < STRIDE - 1; j++) {
        var a0 = i * STRIDE + j, a1 = a0 + 1;
        var b0 = (i + 1) * STRIDE + j, b1 = b0 + 1;
        idx.push(a0, a1, b0, a1, b1, b0);
      }
    }

    /* side skirts: close each edge down to the land, so the slab has no
       open underside: 2 cm, as the old box ribbon had. */
    for (var side = 0; side < 2; side++) {
      var jEdge = side === 0 ? 0 : STRIDE - 1;
      var base = verts.length / 3;
      for (i = 0; i <= nSeg; i++) {
        var src = i * STRIDE + jEdge;
        var vx = verts[src * 3], vy = verts[src * 3 + 1], vz = verts[src * 3 + 2];
        /* the road's edge, and its foot straight down on the land */
        var land = seg ? P.centerHeight(seg, flipped ? len * (1 - i / nSeg) : len * i / nSeg) : 0;
        verts.push(vx, vy, vz, vx, land, vz);
      }
      for (i = 0; i < nSeg; i++) {
        var t0 = base + 2 * i, f0 = t0 + 1, t1 = t0 + 2, f1 = t0 + 3;
        if (side === 0) {
          idx.push(t0, t1, f0, t1, f1, f0);
        } else {
          idx.push(t0, f0, t1, t1, f0, f1);
        }
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    var mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    mesh.userData.profileShaped = true;
    return mesh;
  }

  /* A narrow strip (gravel shoulder) at a signed lateral offset from
     the centreline, following the profile's crest height. Used for
     country-road shoulders on elevated sections; flat sections keep
     the old box ribbon. baseY is the strip's height above the crest
     (SHOULDER_Y for gravel). */
  function profileStrip(ax, az, bx, bz, stripW, offset, material, edgeA, edgeB, baseY) {
    var P = profile();
    var dx = bx - ax, dz = bz - az;
    var len = Math.sqrt(dx * dx + dz * dz);
    if (len < 0.001) return null;
    var ux = dx / len, uz = dz / len;
    var nx = -uz, nz = ux;
    var seg = P && edgeA !== undefined ? P.segmentFor(edgeA, edgeB) : null;
    if (!seg || seg.bumpA === 0) return null;
    var nSeg = Math.max(1, Math.ceil(len / SEG_LEN));
    var hw = stripW / 2;
    var verts = [], idx = [];
    for (var i = 0; i <= nSeg; i++) {
      var d = len * i / nSeg;
      /* the height where this point lies along the road: the strip may
         be only a piece of it, and may run either way */
      var pd = (ax + ux * d - seg.ax) * seg.ux + (az + uz * d - seg.az) * seg.uz;
      var h = P.centerHeight(seg, pd) + baseY;
      var cx = ax + ux * d + nx * offset, cz = az + uz * d + nz * offset;
      verts.push(cx - nx * hw, h, cz - nz * hw);
      verts.push(cx + nx * hw, h, cz + nz * hw);
    }
    for (i = 0; i < nSeg; i++) {
      var a0 = 2 * i, a1 = a0 + 1, b0 = a0 + 2, b1 = a0 + 3;
      idx.push(a0, a1, b0, a1, b1, b0);
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    var mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    mesh.userData.profileShaped = true;
    return mesh;
  }

  /* The ground: a plane of cells x cells squares, each one that holds
     sloping land cut into CUT x CUT. A cell left whole is level all over,
     its edges too, so no gap opens between the two kinds. */
  var CUT = 20;

  function terrain(size, cells) {
    var P = profile();
    var pos = [], uv = [], idx = [];
    var step = size / cells;
    for (var i = 0; i < cells; i++) {
      for (var j = 0; j < cells; j++) {
        var x = -size / 2 + i * step, y = -size / 2 + j * step;
        /* laid flat, +y of the plane is north: z = -y */
        var n = P && P.sloped(x, -y - step, x + step, -y) ? CUT : 1;
        var base = pos.length / 3;
        for (var a = 0; a <= n; a++) {
          for (var b = 0; b <= n; b++) {
            var px = x + step * a / n, py = y + step * b / n;
            var h = n > 1 ? P.groundAt(px, -py) : 0;
            pos.push(px, py, h ? h - 0.008 : 0);
            uv.push(px / size + 0.5, py / size + 0.5);
          }
        }
        for (a = 0; a < n; a++) {
          for (b = 0; b < n; b++) {
            var v = base + a * (n + 1) + b, w = v + n + 1;
            idx.push(v, w, w + 1, v, w + 1, v + 1);
          }
        }
      }
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  /* The mesh keeps the first tile and holds the others as children. All
     share the corners; each lists and bounds only its own triangles. */
  function tiles(mesh, size) {
    var whole = mesh.geometry, pos = whole.attributes.position, index = whole.index.array;
    var cells = new Map();
    for (var i = 0; i < index.length; i += 3) {
      var a = index[i], b = index[i + 1], c = index[i + 2];
      var key = Math.floor((pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3 / size) + ',' +
        Math.floor((pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3 / size);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(a, b, c);
    }
    var corner = new THREE.Vector3();
    Array.from(cells.values()).forEach(function (own, n) {
      var geo = new THREE.BufferGeometry();
      for (var name in whole.attributes) geo.setAttribute(name, whole.attributes[name]);
      geo.setIndex(own);
      geo.boundingBox = new THREE.Box3();
      own.forEach(function (k) { geo.boundingBox.expandByPoint(corner.fromBufferAttribute(pos, k)); });
      geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere());
      if (!n) { mesh.geometry = geo; return; }
      var tile = new THREE.Mesh(geo, mesh.material);
      tile.receiveShadow = mesh.receiveShadow;
      tile.castShadow = mesh.castShadow;
      mesh.add(tile);
    });
  }

  /* a copy of a geometry, long triangles over sloping land cut short and
     every corner raised by the land under it; null where all is level */
  function bend(geometry, matrix) {
    var P = profile();
    if (!geometry.attributes.position) return null;
    var flat = geometry.index ? geometry.toNonIndexed() : geometry;
    var names = Object.keys(flat.attributes);
    var sizes = names.map(function (k) { return flat.attributes[k].itemSize; });
    var out = names.map(function () { return []; });
    var count = flat.attributes.position.count;
    var at = names.indexOf('position'), w = new THREE.Vector3(), changed = false;
    function world(v) { return w.fromArray(v[at]).applyMatrix4(matrix).clone(); }
    function corner(i) {
      return names.map(function (k, n) {
        var from = flat.attributes[k], v = [];
        var read = [from.getX, from.getY, from.getZ, from.getW];
        for (var c = 0; c < sizes[n]; c++) v.push(read[c].call(from, i));
        return v;
      });
    }
    function middle(a, b) {
      return a.map(function (v, n) {
        return v.map(function (value, c) { return (value + b[n][c]) / 2; });
      });
    }
    function add(a, b, c, depth) {
      var p = world(a), q = world(b), r = world(c);
      var long = Math.max(Math.hypot(p.x - q.x, p.z - q.z), Math.hypot(q.x - r.x, q.z - r.z),
        Math.hypot(r.x - p.x, r.z - p.z));
      if (long > 3 && depth < 7 && P.sloped(Math.min(p.x, q.x, r.x), Math.min(p.z, q.z, r.z),
        Math.max(p.x, q.x, r.x), Math.max(p.z, q.z, r.z))) {
        var ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
        add(a, ab, ca, depth + 1);
        add(ab, b, bc, depth + 1);
        add(ca, bc, c, depth + 1);
        add(ab, bc, ca, depth + 1);
        return;
      }
      [a, b, c].forEach(function (v) {
        v.forEach(function (values, n) {
          if (n !== at) {
            Array.prototype.push.apply(out[n], values);
            return;
          }
          var spot = world(v), h = P.groundAt(spot.x, spot.z);
          if (h) {
            changed = true;
            spot.y += h;
            spot.applyMatrix4(inverse);
            out[n].push(spot.x, spot.y, spot.z);
          } else Array.prototype.push.apply(out[n], values);
        });
      });
    }
    var inverse = new THREE.Matrix4().copy(matrix).invert();
    var groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: count }];
    var made = [], written = 0;
    groups.forEach(function (g) {
      for (var i = g.start; i + 2 < Math.min(count, g.start + g.count); i += 3) {
        add(corner(i), corner(i + 1), corner(i + 2), 0);
      }
      var end = out[at].length / 3;
      made.push({ start: written, count: end - written, material: g.materialIndex });
      written = end;
    });
    if (!changed) return null;
    var geo = new THREE.BufferGeometry();
    names.forEach(function (k, n) {
      geo.setAttribute(k, new THREE.Float32BufferAttribute(out[n], sizes[n]));
    });
    if (geometry.groups.length) {
      made.forEach(function (g) { geo.addGroup(g.start, g.count, g.material); });
    }
    return geo;
  }

  var SMALL = 7;   /* m: a thing no wider than this is moved, not bent */

  var SLICE_MS = 30;

  function drape(object, skip) {
    for (var work = drapeWork(object, skip); !work.next().done;) { /* all at once */ }
  }

  /* the same, handing back { done, total } children whenever it has worked
     for a slice of time */
  function* drapeWork(object, skip) {
    var P = profile();
    if (!P || !P.ready) return;
    object.updateMatrixWorld(true);
    var box = new THREE.Box3(), size = new THREE.Vector3(), centre = new THREE.Vector3();
    /* sets one thing down; true where its children are still to do */
    function settle(o) {
      if (o === skip || o.userData.profileShaped || /^(ground|sky|hill-ridge|hill-range)$|^markings/.test(o.name)) return;
      /* a building stands level, back from the street */
      var own = o.userData.size;
      if (own && own.height > 3 && Math.min(own.x, own.z) > 4 && o.userData.wheels === undefined &&
          !/tree/.test(o.name)) return;
      if (o.isInstancedMesh) {
        var m = new THREE.Matrix4(), moved = false;
        for (var i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m);
          centre.setFromMatrixPosition(m).applyMatrix4(o.matrixWorld);
          var up = P.groundAt(centre.x, centre.z);
          if (!up) continue;
          m.elements[13] += up;
          o.setMatrixAt(i, m);
          moved = true;
        }
        if (moved) o.instanceMatrix.needsUpdate = true;
        return;
      }
      box.setFromObject(o);
      if (box.isEmpty() || !P.sloped(box.min.x, box.min.z, box.max.x, box.max.z)) return;
      box.getSize(size);
      if (o !== object && Math.max(size.x, size.z) < SMALL) {
        box.getCenter(centre);
        o.position.y += P.groundAt(centre.x, centre.z);
        o.updateMatrixWorld(true);
        return;
      }
      if (o.isMesh) {
        var bent = bend(o.geometry, o.matrixWorld);
        if (bent) o.geometry = bent;
      }
      return true;
    }
    function walk(o) {
      if (settle(o)) o.children.slice().forEach(walk);
    }
    if (!settle(object)) return;
    var all = object.children.slice(), began = Date.now();
    for (var k = 0; k < all.length; k++) {
      walk(all[k]);
      if (k + 1 < all.length && Date.now() - began > SLICE_MS) {
        yield { done: k + 1, total: all.length };
        began = Date.now();
      }
    }
  }

  /* Height of the drawn road surface at along-distance d and signed
     lateral offset lat on a profile segment: the same rows, columns and
     triangles as surfaceRibbon, so things laid on the road sit on the
     mesh itself and not on the smooth curve it approximates. */
  function surfaceY(seg, d, lat) {
    var P = profile();
    var n = Math.max(1, Math.ceil(seg.len / SEG_LEN)), step = seg.len / n;
    var i = Math.min(n - 1, Math.max(0, Math.floor(d / step))), u = d / step - i;
    var f = (lat / seg.halfW + 1) / 0.5;
    var j = Math.min(STRIDE - 2, Math.max(0, Math.floor(f))), v = f - j;
    function h(row, col) {
      return P.segHeight(seg, row * step, CROSS[col] * seg.halfW);
    }
    var a1 = h(i, j + 1), b0 = h(i + 1, j);
    if (u + v <= 1) {
      var a0 = h(i, j);
      return a0 + v * (a1 - a0) + u * (b0 - a0);
    }
    var b1 = h(i + 1, j + 1);
    return b1 + (1 - v) * (b0 - b1) + (1 - u) * (a1 - b1);
  }

  return {
    surfaceY: surfaceY,
    surfaceRibbon: surfaceRibbon,
    profileStrip: profileStrip,
    terrain: terrain,
    tiles: tiles,
    drape: drape,
    drapeWork: drapeWork
  };
})();
