/* Real Car — js/world/markings.js: the surface of the roads: their
 * textures, lane and edge lines, and where the stop lines are. */
window.RC = window.RC || {};
RC.worldParts = RC.worldParts || {};
RC.worldParts.markings = function (W) {
  'use strict';

  var incident = W.incident, mergeStaticGeos = W.mergeStaticGeos,
    nodeWidth = W.nodeWidth, patchHalf = W.patchHalf, widthOf = W.widthOf;

  var MARKING_Y = 0.03;   /* paint height (roadPaint convention) */

  /* ---------------- small geometry helpers ---------------- */

  function planarUV(mesh, tile) {
    mesh.updateMatrixWorld(true);
    var geo = mesh.geometry;
    var pos = geo.attributes.position;
    if (!pos) return;
    var uv = new Float32Array(pos.count * 2);
    var v = new THREE.Vector3();
    for (var i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      uv[i * 2] = v.x / tile;
      uv[i * 2 + 1] = v.z / tile;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }

  /* Push one flat quad (two triangles) into arr: centerline p1->p2,
     lateral offset, width, at MARKING_Y. */
  /* Deterministic paint wear brightness at a world position, from
     decals.js when loaded (patchy noise, ~0.2..1 linear); 1 when absent. */
  function paintWear(x, z) {
    var D = RC.models && RC.models.decals;
    if (D && typeof D.wearAt === 'function') return D.wearAt(x, z);
    return 1;
  }

  /* `along` is how far the piece starts from the start of its dashed line,
     in metres; without it the line is solid. Only quadPush1 and
     thinLines use it. */
  function quadPush(arr, colArr, x1, z1, x2, z2, offset, width, along) {
    var dx = x2 - x1, dz = z2 - z1;
    var l = Math.sqrt(dx * dx + dz * dz);
    if (l < 0.001) return;
    /* split into ~0.5 m pieces so the per-vertex wear varies within a
       stroke instead of grading corner to corner over metres */
    var n = Math.max(1, Math.round(l / 0.5));
    for (var i = 0; i < n; i++) {
      quadPush1(arr, colArr,
        x1 + dx * (i / n), z1 + dz * (i / n),
        x1 + dx * ((i + 1) / n), z1 + dz * ((i + 1) / n), offset, width,
        along === undefined ? along : along + l * i / n);
    }
  }

  function quadPush1(arr, colArr, x1, z1, x2, z2, offset, width, along) {
    var dx = x2 - x1, dz = z2 - z1;
    var l = Math.sqrt(dx * dx + dz * dz);
    if (l < 0.001) return;
    var ux = dx / l, uz = dz / l;
    var nx = -uz, nz = ux;
    var ox = nx * offset, oz = nz * offset;
    var hw = width / 2;
    var ax = x1 + ox + nx * hw, az = z1 + oz + nz * hw;
    var bx = x1 + ox - nx * hw, bz = z1 + oz - nz * hw;
    var cx = x2 + ox + nx * hw, cz = z2 + oz + nz * hw;
    var ex = x2 + ox - nx * hw, ez = z2 + oz - nz * hw;
    arr.push(ax, MARKING_Y, az, bx, MARKING_Y, bz, cx, MARKING_Y, cz);
    arr.push(bx, MARKING_Y, bz, ex, MARKING_Y, ez, cx, MARKING_Y, cz);
    /* per-vertex wear brightness so the paint reads patchy and faded */
    var wa = paintWear(ax, az), wb = paintWear(bx, bz);
    var wc = paintWear(cx, cz), we = paintWear(ex, ez);
    colArr.push(wa, wa, wa, wb, wb, wb, wc, wc, wc);
    colArr.push(wb, wb, wb, we, we, we, wc, wc, wc);
    if (!arr.line) return;
    var s1 = along === undefined ? -1 : along;
    var s2 = along === undefined ? -1 : along + l;
    arr.line.push(nx, nz, width, s1, -nx, -nz, width, s1, nx, nz, width, s2);
    arr.line.push(-nx, -nz, width, s1, -nx, -nz, width, s2, nx, nz, width, s2);
  }

  function emitSolid(arr, colArr, sx, sz, ux, uz, usable, offset, width) {
    /* quadPush splits the stroke into ~0.5 m pieces for the wear */
    quadPush(arr, colArr, sx, sz, sx + ux * usable, sz + uz * usable, offset, width);
  }

  var DASH = 3, DASH_GAP = 6;   /* m */

  function emitDashed(arr, colArr, sx, sz, ux, uz, usable, offset, width) {
    var period = DASH + DASH_GAP;
    for (var s = 0; s + DASH <= usable + 0.001; s += period) {
      quadPush(arr, colArr, sx + ux * s, sz + uz * s,
        sx + ux * (s + DASH), sz + uz * (s + DASH), offset, width, s);
      /* thinLines needs the gap too, to blend it with the dashes far away */
      if (arr.line && s + period + DASH <= usable + 0.001) {
        quadPush1(arr, colArr, sx + ux * (s + DASH), sz + uz * (s + DASH),
          sx + ux * (s + period), sz + uz * (s + period), offset, width, s + DASH);
      }
    }
  }

  /* Weak computers draw few pixels and no antialiasing: far off, a painted
     line gets thinner than a pixel and breaks into pieces. There it is
     drawn at least LINE_PX wide and as much fainter, and dashes shorter
     than a pixel melt into an even line. Needs the `line` attribute:
     direction to this side of the line (x, z), width, metres along it. */
  var LINE_PX = 1.5;

  function thinLines(mat, mesh) {
    var size = { value: new THREE.Vector4(0, 0, 1, 1) };
    mat.transparent = true;
    mat.forceSinglePass = true;   /* else both sides are drawn, one after the other */
    mesh.renderOrder = -1;   /* below the see-through shadows on the road */
    mesh.onBeforeRender = function (renderer) {
      renderer.getCurrentViewport(size.value);
      mat.uniformsNeedUpdate = true;
    };
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.lineView = size;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', [
          '#include <common>',
          'attribute vec4 line;',
          'uniform vec4 lineView;',
          'varying float vLineAlpha;',
          'varying float vLineAlong;'].join('\n'))
        .replace('#include <begin_vertex>', [
          '#include <begin_vertex>',
          'vLineAlpha = 1.0;',
          'vLineAlong = line.w;',
          'vec3 across = vec3(line.x, 0.0, line.y);',
          'mat4 toClip = projectionMatrix * modelViewMatrix;',
          'vec4 at = toClip * vec4(position, 1.0);',
          'if (at.w > 2.0) {',
          /* how far one metre across and one along move on the screen */
          '  vec4 a = toClip * vec4(across, 0.0);',
          '  vec4 b = toClip * vec4(-line.y, 0.0, line.x, 0.0);',
          '  vec2 px = lineView.zw * 0.5 / (at.w * at.w);',
          '  vec2 wide = (a.xy * at.w - at.xy * a.w) * px;',
          '  vec2 run = (b.xy * at.w - at.xy * b.w) * px;',
          '  float perMetre = abs(wide.x * run.y - wide.y * run.x) / max(length(run), 1e-6);',
          '  float drawn = clamp(' + LINE_PX.toFixed(2) + ' / max(perMetre, 1e-4), line.z, line.z * 100.0);',
          '  vLineAlpha = line.z / drawn;',
          '  transformed += across * (drawn - line.z) * 0.5;',
          '}'].join('\n'));
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', [
          '#include <common>',
          'varying float vLineAlpha;',
          'varying float vLineAlong;',
          /* metres of paint between the start of the line and s */
          'float linePaint(float s) {',
          '  return floor(s / ' + (DASH + DASH_GAP).toFixed(1) + ') * ' + DASH.toFixed(1) +
            ' + min(mod(s, ' + (DASH + DASH_GAP).toFixed(1) + '), ' + DASH.toFixed(1) + ');',
          '}'].join('\n'))
        .replace('#include <color_fragment>', [
          '#include <color_fragment>',
          'float lineStep = max(fwidth(vLineAlong), 0.01);',
          'diffuseColor.a *= vLineAlpha;',
          'if (vLineAlong > -0.5) {',
          '  diffuseColor.a *= (linePaint(vLineAlong + lineStep * 0.5) -',
          '    linePaint(vLineAlong - lineStep * 0.5)) / lineStep;',
          '}',
          'if (diffuseColor.a < 0.01) discard;'].join('\n'));
    };
  }

  /* quadPush1 writes six corners for each half metre. Let a piece use the
     end of the piece before it: a third of the corners to compute. */
  function shareCorners(geo) {
    var names = Object.keys(geo.attributes), from = geo.attributes;
    var count = from.position.count, keep = [], index = [], end = null;
    function same(i, j) {
      return names.every(function (n) {
        var a = from[n], k = a.itemSize;
        for (var c = 0; c < k; c++) {
          if (Math.abs(a.array[i * k + c] - a.array[j * k + c]) > 0.0005) return false;
        }
        return true;
      });
    }
    function add(i) { keep.push(i); return keep.length - 1; }
    for (var i = 0; i < count; i += 6) {
      var joined = end && same(i, keep[end[0]]) && same(i + 1, keep[end[1]]);
      var a = joined ? end[0] : add(i), b = joined ? end[1] : add(i + 1);
      end = [add(i + 2), add(i + 4)];
      index.push(a, b, end[0], b, end[1], end[0]);
    }
    names.forEach(function (n) {
      var k = from[n].itemSize, out = new Float32Array(keep.length * k);
      keep.forEach(function (v, at) {
        for (var c = 0; c < k; c++) out[at * k + c] = from[n].array[v * k + c];
      });
      geo.setAttribute(n, new THREE.BufferAttribute(out, k));
    });
    geo.setIndex(index);
  }

  function markingsMesh(arr, colArr, color) {
    if (!arr.length) return null;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
    geo.computeVertexNormals();
    var mat = new THREE.MeshStandardMaterial({
      color: color, roughness: 0.85, metalness: 0,
      side: THREE.DoubleSide, vertexColors: true,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
    });
    var m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    if (arr.line) {
      geo.setAttribute('line', new THREE.Float32BufferAttribute(arr.line, 4));
      shareCorners(geo);
      thinLines(mat, m);
    }
    return m;
  }

  /* Roads are thin slabs laid over one another where they meet. Lit as a
     side face, the few millimetres of edge that stand proud draw a dark
     seam across the junction; lit as the top they cannot be told apart. */
  function flatLit(mesh) {
    var normal = mesh.geometry.attributes.normal;
    for (var i = 0; i < normal.count; i++) normal.setXYZ(i, 0, 1, 0);
  }

  /* Country asphalt is browner than the rest. A ramp keeps that colour
     for as long as any of it lies on a country road, and turns grey over
     the next stretch, once it has a bed of its own. */
  var BLEND = 12;   /* metres further out, sideways, until fully grey */

  function countryShare(x, z) {
    var share = 0;
    var full = (widthOf('country') + widthOf('ramp')) / 2;
    W.graph.edges.forEach(function (e) {
      if (e['class'] !== 'country') return;
      var a = W.graph.nodes[e.a], b = W.graph.nodes[e.b];
      var dx = b.x - a.x, dz = b.z - a.z;
      var t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      var apart = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
      share = Math.max(share, Math.min(1, (full + BLEND - apart) / BLEND));
    });
    return share;
  }

  /* the point of a curved ramp's centre line nearest to v, in place */
  function onCentre(rows, v) {
    var best = Infinity, x = v.x, z = v.z;
    for (var i = 1; i < rows.length; i++) {
      var ax = (rows[i - 1][0] + rows[i - 1][2]) / 2, az = (rows[i - 1][1] + rows[i - 1][3]) / 2;
      var dx = (rows[i][0] + rows[i][2]) / 2 - ax, dz = (rows[i][1] + rows[i][3]) / 2 - az;
      var t = Math.max(0, Math.min(1, ((v.x - ax) * dx + (v.z - az) * dz) / (dx * dx + dz * dz || 1)));
      var d = Math.hypot(ax + dx * t - v.x, az + dz * t - v.z);
      if (d < best) { best = d; x = ax + dx * t; z = az + dz * t; }
    }
    v.x = x;
    v.z = z;
    return v;
  }

  function tintRoad(mesh, cls, country) {
    var pos = mesh.geometry.attributes.position;
    var colors = new Float32Array(pos.count * 3);
    var v = new THREE.Vector3(), c = new THREE.Color();
    for (var i = 0; i < pos.count; i++) {
      var k = cls === 'country' ? 1 : 0;
      if (cls === 'ramp') {
        v.fromBufferAttribute(pos, i);
        /* a curved ramp takes its centre line's colour, so that it does
           not change across the ramp */
        if (mesh.userData.arc) onCentre(mesh.userData.rows, v);
        v.applyMatrix4(mesh.matrixWorld);
        k = countryShare(v.x, v.z);
      }
      c.setRGB(1, 1, 1).lerp(country, k);
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    mesh.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  /* The slopes beside a raised road look like the ground they run into:
     its texture, tint and place on the map. A copy, because road meshes
     set a depth offset on their material that the ground must not get. */
  function lawnCopy(material) {
    var copy = material.clone();
    copy.onBeforeCompile = material.onBeforeCompile;
    return copy;
  }

  /* The UVs of the ground plane (4800 m, laid flat) at each vertex. */
  function lawnUV(mesh) {
    planarUV(mesh, 4800);
    var uv = mesh.geometry.attributes.uv;
    for (var i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + uv.getX(i), 0.5 - uv.getY(i));
  }

  function textureRoads(roadsGroup) {
    var mats = {};
    function roadMat(key, texName, tile, css) {
      if (mats[key]) return mats[key];
      var m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
      if (RC.textures && typeof RC.textures[texName] === 'function') {
        m.map = RC.textures[texName]();
        /* Gravel must keep its true size at driving (grazing) angles:
           without anisotropy the mip chain smears the stones into big
           soft blobs down the road. Clamp to what the renderer supports. */
        var maxAniso = 1;
        if (RC.core && RC.core.renderer && RC.core.renderer.capabilities &&
            typeof RC.core.renderer.capabilities.getMaxAnisotropy === 'function') {
          maxAniso = RC.core.renderer.capabilities.getMaxAnisotropy();
        }
        if (maxAniso > 1) m.map.anisotropy = maxAniso;
      }
      m.color = new THREE.Color(css);
      if (key === 'road' && m.map && RC.asphaltWear) RC.asphaltWear.apply(m);
      mats[key] = m;
      return m;
    }
    var country = new THREE.Color('#e6ddcc');
    roadsGroup.traverse(function (o) {
      if (!o.isMesh) return;
      var ud = o.userData || {};
      if (ud.kind === 'surface' || ud.kind === 'intersection') {
        o.material = roadMat('road', 'asphalt', 8, '#ffffff');
        o.material.vertexColors = true;
        planarUV(o, 8);
        /* profile-shaped surfaces keep their computed normals: the
           slope is the point. Flat slabs get the flat-lighting pass. */
        if (!ud.profileShaped) flatLit(o);
        tintRoad(o, ud['class'], country);
      } else if (ud.kind === 'sidewalk') {
        o.material = roadMat('sidewalk', 'sidewalk', 3, '#ffffff');
        planarUV(o, 3);
      } else if (ud.kind === 'shoulder') {
        if (ud.profileShaped) {
          /* profile-following shoulder strip: planar UVs with the dirt
             texture; vergeSurface's box mapping needs BoxGeometry
             parameters this custom geometry does not have */
          o.material = roadMat('shoulder', 'dirt', 4, '#ffffff');
          planarUV(o, 4);
        } else {
          planarUV(o, 4);
          RC.models.vergeSurface(o);
        }
      } else if (ud.kind === 'verge') {
        /* embankment under an elevated country road: grassy verge */
        var lawn = W.root && W.root.getObjectByName && W.root.getObjectByName('ground');
        if (lawn && lawn.material.map) {
          o.material = mats.verge || (mats.verge = lawnCopy(lawn.material));
          lawnUV(o);
        } else {
          o.material = roadMat('verge', 'grass', 4, '#ffffff');
          planarUV(o, 4);
        }
      }
      o.castShadow = false;
      o.receiveShadow = true;
    });
  }

  /* Segments and markings need individual arcs first. Keep sidewalks
     distinct for the car's kerb raycasts and retain the road depth bias. */
  function batchRoads(group) {
    var batches = new Map();
    group.children.forEach(function (mesh) {
      var items = batches.get(mesh.material);
      if (!items) {
        items = [];
        batches.set(mesh.material, items);
      }
      mesh.updateMatrix();
      items.push({ geo: mesh.geometry, matrix: mesh.matrix, mesh: mesh });
    });
    group.clear();
    batches.forEach(function (items, material) {
      var first = items[0].mesh;
      var part = new THREE.Mesh(mergeStaticGeos(items), material);
      part.userData.kind = first.userData.kind;
      part.receiveShadow = first.receiveShadow;
      part.onBeforeRender = first.onBeforeRender;
      group.add(part);
    });
  }

  /* Where a city approach's road paint starts, measured from the node
     along the edge: the stop-line spot — behind the crosswalk
     when decals.js placed one on the approach, else crossHalf + 2.
     Null when the approach gets no stop line (not a city node, or a
     one-way edge that starts at the node). Also returns the frame
     the stop-line bar is drawn in. */
  function approachStop(id, e2) {
    var nd = W.graph.nodes[id];
    if (!nd || nd.class !== 'city') return null;
    if (e2.oneWay === 1 && e2.a === id) return null;
    var other = W.graph.nodes[e2.a === id ? e2.b : e2.a];
    if (!other) return null;
    var ddx = nd.x - other.x, ddz = nd.z - other.z;
    var dl = Math.sqrt(ddx * ddx + ddz * ddz) || 1;
    var ux2 = ddx / dl, uz2 = ddz / dl;       /* travel direction */
    var rx = -uz2, rz = ux2;                  /* right of travel */
    var crossHalf = (nodeWidth[id] || 12) / 2;
    var appHalf = widthOf(e2.class) / 2;
    var stopDist = crossHalf + 2;
    var marks = W.intersectionMarks || [];
    for (var mi = 0; mi < marks.length; mi++) {
      var mk = marks[mi];
      if (mk.make !== 'crosswalk') continue;
      var ax2 = mk.x - nd.x, az2 = mk.z - nd.z;
      /* along = distance from the node toward the APPROACH side
         (opposite the travel direction) — the approach's own
         crosswalk sits there; the one across the node must not
         match (it used to, by the flipped sign, which put stop
         lines on the box side of the zebra at T-junctions) */
      var along = -(ax2 * ux2 + az2 * uz2);
      var lat = ax2 * rx + az2 * rz;
      /* crosswalk on this approach: band half-depth 1.5 + GAP */
      if (along > 0 && along < crossHalf + 9 && Math.abs(lat) <= appHalf) {
        var outer = along + 1.5 + 0.3;
        if (outer + 0.2 > stopDist) stopDist = outer + 0.2;
      }
    }
    return { dist: stopDist, ux: ux2, uz: uz2, rx: rx, rz: rz,
      appHalf: appHalf };
  }

  /* Distance from a city node along the edge from fromNodeId where the
     stop line is drawn (null when that approach has none) — traffic.js
     holds red-light cars at this line. */
  function stopLineDist(nodeId, fromNodeId) {
    if (!W.graph || !W.graph.edges) return null;
    for (var i = 0; i < W.graph.edges.length; i++) {
      var e = W.graph.edges[i];
      var other = e.a === nodeId ? e.b : (e.b === nodeId ? e.a : null);
      if (other !== fromNodeId) continue;
      var st = approachStop(nodeId, e);
      return st ? st.dist : null;
    }
    return null;
  }

  function buildMarkings(roadsGroup) {
    var white = [], yellow = [], colWhite = [], colYellow = [];
    var core = RC.core;
    if (core && core.weak && core.renderer && core.renderer.capabilities.isWebGL2) {
      white.line = [];
      yellow.line = [];
    }
    /* Both interchanges meet the west edge of the north-south highway.
       Clip each ramp stripe there and leave the shoulder open between
       the two intersections. The paired semicircles share this opening. */
    var openings = {};
    var shoulder = 7;
    if (roadsGroup) {
      roadsGroup.traverse(function (o) {
        if (!o.isMesh || !o.userData || !o.userData.arc) return;
        var arc = o.userData.arc, ids = o.userData.nodes;
        var h = W.graph.nodes[ids[0]].class === 'highway' ? ids[0] : ids[ids.length - 1];
        /* Walk the actual strip from the highway, clipping the first
           segment of each stripe at the shoulder. */
        var edgeX = W.graph.nodes[h].x - shoulder;
        var rows = o.userData.rows;
        var fromHighway = ids[0] === h;
        var country = W.graph.nodes[fromHighway ? ids[ids.length - 1] : ids[0]];
        var joinsRoad = Math.abs(W.graph.nodes[ids[1]].z) < Math.abs(country.z);
        var inset = 0.1 / o.userData.width;
        var gap = openings[h] = {};
        for (var side = 0; side < 2; side++) {
          var x, z;
          for (var j = 0; j < rows.length; j++) {
            var row = rows[fromHighway ? j : rows.length - 1 - j];
            var a = side * 2, b = 2 - a;
            var nx = row[a] + (row[b] - row[a]) * inset;
            var nz = row[a + 1] + (row[b + 1] - row[a + 1]) * inset;
            /* End before the country junction or its continuing lane. */
            if ((nx < arc.x && Math.abs(nz - country.z) < 4) ||
                (joinsRoad && Math.abs(nx - country.x) <= 4)) break;
            if (j && nx < edgeX) {
              if (x >= edgeX) {
                z += (nz - z) * (edgeX - x) / (nx - x);
                x = edgeX;
                gap[side ? 'inner' : 'outer'] = Math.abs(z - arc.z);
              }
              quadPush(white, colWhite, x, z, nx, nz, 0, 0.15);
            }
            x = nx; z = nz;
          }
        }
      });
    }
    var edges = W.graph.edges;
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i];
      if (e.class === 'ramp') continue; /* arcs handled below */
      var a = W.graph.nodes[e.a], b = W.graph.nodes[e.b];
      if (!a || !b) continue;
      var dx = b.x - a.x, dz = b.z - a.z;
      var len = Math.sqrt(dx * dx + dz * dz);
      if (len < 0.001) continue;
      var ux = dx / len, uz = dz / len;
      var trimA = patchHalf(e.a), trimB = patchHalf(e.b);
      /* Lane paint stops at each approach's stop line (0.3 m clear) —
         never through the stop line or the zebra in front of it.
         Approaches without a stop line keep the patch-edge trim. */
      var stA = approachStop(e.a, e), stB = approachStop(e.b, e);
      var offA = stA ? Math.max(trimA, stA.dist + 0.3) : trimA;
      var offB = stB ? Math.max(trimB, stB.dist + 0.3) : trimB;
      var usable = len - offA - offB;
      if (usable < 2) continue;
      var sx = a.x + ux * offA, sz = a.z + uz * offA;
      if (e.class === 'street') {
        emitDashed(white, colWhite, sx, sz, ux, uz, usable, 0, 0.15);
        emitSolid(white, colWhite, sx, sz, ux, uz, usable, 5.9, 0.15);
        emitSolid(white, colWhite, sx, sz, ux, uz, usable, -5.9, 0.15);
      } else if (e.class === 'arterial') {
        emitSolid(yellow, colYellow, sx, sz, ux, uz, usable, 0.16, 0.12);
        emitSolid(yellow, colYellow, sx, sz, ux, uz, usable, -0.16, 0.12);
        emitDashed(white, colWhite, sx, sz, ux, uz, usable, 3.5, 0.15);
        emitDashed(white, colWhite, sx, sz, ux, uz, usable, -3.5, 0.15);
        emitSolid(white, colWhite, sx, sz, ux, uz, usable, 7, 0.15);
        emitSolid(white, colWhite, sx, sz, ux, uz, usable, -7, 0.15);
      } else if (e.class === 'country') {
        emitDashed(white, colWhite, sx, sz, ux, uz, usable, 0, 0.15);
      } else if (e.class === 'highway') {
        emitSolid(yellow, colYellow, sx, sz, ux, uz, usable, 0.16, 0.12);
        emitSolid(yellow, colYellow, sx, sz, ux, uz, usable, -0.16, 0.12);
        emitDashed(white, colWhite, sx, sz, ux, uz, usable, 3.5, 0.15);
        emitDashed(white, colWhite, sx, sz, ux, uz, usable, -3.5, 0.15);
        var ga = openings[e.a], gb = openings[e.b];
        var from = ga ? ga.outer : offA, to = gb ? len - gb.outer : len - offB;
        emitSolid(white, colWhite, a.x + ux * from, a.z + uz * from, ux, uz, to - from, shoulder, 0.15);
        if (ga) emitSolid(white, colWhite, sx, sz, ux, uz, ga.inner - offA, shoulder, 0.15);
        if (gb) emitSolid(white, colWhite, b.x - ux * gb.inner, b.z - uz * gb.inner,
                          ux, uz, gb.inner - offB, shoulder, 0.15);
        emitSolid(white, colWhite, sx, sz, ux, uz, usable, -shoulder, 0.15);
      }
    }
    /* stop lines at city approaches: across the approach lanes,
       before the crossing road's edge. Skipped on one-way edges that
       start at the node (no approaching traffic). Placed behind this
       approach's crosswalk when decals.js placed one — the real order
       is box, zebra, stop line — else ~2 m before the edge. */
    var nodes = W.graph.nodes;
    for (var id in nodes) {
      if (nodes[id].class !== 'city') continue;
      var list = incident[id] || [];
      for (var k2 = 0; k2 < list.length; k2++) {
        var st = approachStop(id, list[k2]);
        if (!st) continue;
        var nd = nodes[id];
        var cx = nd.x - st.ux * st.dist + st.rx * (st.appHalf / 2);
        var cz = nd.z - st.uz * st.dist + st.rz * (st.appHalf / 2);
        var barLen = Math.max(2, st.appHalf - 0.5);
        quadPush(white, colWhite,
          cx - st.rx * barLen / 2, cz - st.rz * barLen / 2,
          cx + st.rx * barLen / 2, cz + st.rz * barLen / 2, 0, 0.4);
      }
    }
    /* Lift painted markings onto the shaped road surface: every vertex
     keeps its height above the surface (MARKING_Y - SURFACE_Y on the
     flat convention) and follows the profile's crest and camber, so
     paint on an elevated country road sits on the road, not under it. */
  function conformToProfile(mesh) {
    var P = RC.roadProfile;
    if (!P || !P.ready) return;
    var pos = mesh.geometry.attributes.position;
    var lift = MARKING_Y - P.SURFACE_Y;
    for (var i = 0; i < pos.count; i++) {
      var h = P.heightAt(pos.getX(i), pos.getZ(i));
      if (h !== 0) pos.setY(i, h + lift);
    }
    pos.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  }

    var wm = markingsMesh(white, colWhite, 0xf0f0e8);
    if (wm) { conformToProfile(wm); wm.name = 'markings-white'; W.root.add(wm); }
    var ym = markingsMesh(yellow, colYellow, 0xe8c21a);
    if (ym) { conformToProfile(ym); ym.name = 'markings-yellow'; W.root.add(ym); }
  }

  return {
    textureRoads: textureRoads,
    buildMarkings: buildMarkings,
    batchRoads: batchRoads,
    stopLineDist: stopLineDist
  };
};
