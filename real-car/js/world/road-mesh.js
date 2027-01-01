/* Real Car — js/world/road-mesh.js: road surface geometry that follows
 * the shared surface profile (road-profile.js), so the drawn mesh and
 * the collision/ground query agree everywhere.
 *
 * RC.roadMesh = { surfaceRibbon, vergeSkirt }
 *
 * surfaceRibbon(ax, az, bx, bz, cls, width, material, edgeA, edgeB)
 * builds one road edge's drivable surface as a segmented triangle
 * strip: the centreline follows the profile's crest, the cross-section
 * carries the camber crown (5 points across), and side skirts close
 * the edges down to the terrain so an elevated section never floats.
 * The mesh is tagged userData.profileShaped so markings.js skips the
 * flat-lighting pass (the computed normals already carry the slope).
 *
 * vergeSkirt(ax, az, bx, bz, cls, width, material, edgeA, edgeB, side)
 * builds the embankment strip on one side of a country road, from the
 * road edge (at profile height) sloping down and out to the terrain.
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

    /* side skirts: close each edge down to y=0 so the slab has no
       open underside. For flat city streets the skirt is the same
       2 cm the old box ribbon had; for elevated country sections it
       becomes the upper part of the embankment (the verge skirt
       continues from there down and out). */
    for (var side = 0; side < 2; side++) {
      var jEdge = side === 0 ? 0 : STRIDE - 1;
      var base = verts.length / 3;
      for (i = 0; i <= nSeg; i++) {
        var src = i * STRIDE + jEdge;
        var vx = verts[src * 3], vy = verts[src * 3 + 1], vz = verts[src * 3 + 2];
        /* the road's edge, and its foot straight down at y=0 */
        verts.push(vx, vy, vz, vx, 0, vz);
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
    var flipped = (seg.ax !== ax || seg.az !== az);
    var nSeg = Math.max(1, Math.ceil(len / SEG_LEN));
    var hw = stripW / 2;
    var verts = [], idx = [];
    for (var i = 0; i <= nSeg; i++) {
      var d = len * i / nSeg;
      var pd = flipped ? len - d : d;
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

  /* Embankment strip on one side of a country road: from the road
     edge (at the profile height for that chainage) sloping down and
     out to the terrain at y=0 over the profile's verge width. side is
     +1 (left of a->b) or -1 (right). Only the part where the road is
     elevated gets geometry; flat sections return null. */
  function vergeSkirt(ax, az, bx, bz, cls, width, material, edgeA, edgeB, side) {
    var P = profile();
    if (!P || cls !== 'country') return null;
    var seg = P.segmentFor(edgeA, edgeB);
    if (!seg || seg.bumpA === 0) return null;
    var dx = bx - ax, dz = bz - az;
    var len = Math.sqrt(dx * dx + dz * dz);
    if (len < 0.001) return null;
    var ux = dx / len, uz = dz / len;
    var nx = -uz * side, nz = ux * side;
    var halfW = width / 2;
    var shoulderW = P.SHOULDER_W;
    var vergeW = P.VERGE_W;
    var flipped = (seg.ax !== ax || seg.az !== az);

    var nSeg = Math.max(1, Math.ceil(len / SEG_LEN));
    var verts = [], idx = [];
    var any = false;
    for (var i = 0; i <= nSeg; i++) {
      var d = len * i / nSeg;
      var cx = ax + ux * d, cz = az + uz * d;
      var pd = flipped ? len - d : d;
      /* road edge height (camber is 0 at the edge) */
      var edgeH = P.centerHeight(seg, pd) + P.SURFACE_Y;
      if (edgeH > 0.001) any = true;
      /* inner: at the road edge; outer: vergeW further out at y=0 */
      var ix = cx + nx * halfW, iz = cz + nz * halfW;
      var mx = cx + nx * (halfW + shoulderW), mz = cz + nz * (halfW + shoulderW);
      var ox = cx + nx * (halfW + shoulderW + vergeW),
          oz = cz + nz * (halfW + shoulderW + vergeW);
      verts.push(ix, edgeH, iz);
      verts.push(mx, edgeH, mz);
      verts.push(ox, 0, oz);
    }
    if (!any) return null;
    for (i = 0; i < nSeg; i++) {
      for (var k = 0; k < 2; k++) {
        var p0 = 3 * i + k, p1 = p0 + 1, q0 = p0 + 3, q1 = p0 + 4;
        if (side > 0) {
          idx.push(p0, p1, q0, p1, q1, q0);
        } else {
          idx.push(p0, q0, p1, p1, q0, q1);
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

  return {
    surfaceRibbon: surfaceRibbon,
    profileStrip: profileStrip,
    vergeSkirt: vergeSkirt
  };
})();
