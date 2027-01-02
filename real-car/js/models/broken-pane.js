/* Real Car — js/models/broken-pane.js: a window that has been struck: cracks
 * around the place, a jagged hole with the dark inside behind it, and the
 * glass that still hangs in the frame. Needs RC.glassCrack
 * (js/assets/glass-crack.js).
 *
 * RC.models.brokenPane.create(pane) -> a group to add to the scene, lying
 * just in front of the pane. The pane itself may stay where it is.
 *   pane.center   middle of the glass (world)
 *   pane.normal   out of the window, towards the street (world, level)
 *   pane.width, pane.height   of the glass in the frame, m
 *   pane.clear   true for glass that is seen through, as a shop window: the
 *                hole then shows what stands behind, not the dark
 *
 * group.userData.hit(point, speed, radius) -> the share of the glass gone
 *   (0..1). point is the contact (world), speed in m/s; radius (m) sets the
 *   size of the hole outright, 0 only cracks. A slow touch (under 2.5 m/s)
 *   only cracks. Every further hit widens what is broken.
 * group.userData.far(yes) leaves out the fine parts, for a pane far off.
 * group.userData.dispose() frees it; take it out of the scene yourself. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.brokenPane = (function () {
  'use strict';

  var CELL = 0.085;                /* m, about the size of a shard */

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  /* one set of materials for every broken pane: they carry no per-pane
     state, and a blast must not build a hundred copies of the same three */
  var shared = null;
  function materials() {
    if (!shared) {
      var inside = new THREE.MeshBasicMaterial({ vertexColors: true });
      var edges = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9,
        depthWrite: false, side: THREE.DoubleSide });
      // A single sheet has no back layer to sort. Draw both sides together.
      edges.forceSinglePass = true;
      shared = { inside: inside, edges: edges,
        crack: new THREE.MeshBasicMaterial({ map: RC.glassCrack.texture(), transparent: true,
          depthWrite: false }) };
    }
    return shared;
  }

  /* the few inks rebuild() paints with, parsed once: setting a colour from
     its css string for every vertex of every pane was the hot spot of a
     blast frame */
  var inks = null;
  function ink(css) {
    if (!inks) inks = {};
    var c = inks[css];
    if (!c) c = inks[css] = new THREE.Color(css).convertSRGBToLinear();
    return c;
  }

  function create(pane) {
    var out = new THREE.Vector3(pane.normal.x, 0, pane.normal.z).normalize();
    var up = new THREE.Vector3(0, 1, 0);
    var along = new THREE.Vector3().crossVectors(up, out);
    var w = pane.width, h = pane.height, hw = w / 2, hh = h / 2;

    var group = new THREE.Group();
    group.name = 'broken-pane';
    group.position.copy(pane.center).addScaledVector(out, 0.008);
    group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, up, out));

    var state = (Math.abs(Math.round(pane.center.x * 37 + pane.center.y * 101 + pane.center.z * 53)) % 2147483000) + 1;
    function random() {
      state = state * 16807 % 2147483647;
      return state / 2147483647;
    }
    random(); random();

    /* the pane in shards: a shaken grid, cut into triangles, its rim on the
       frame */
    var nx = clamp(Math.round(w / CELL), 3, 40), ny = clamp(Math.round(h / CELL), 3, 40);
    var points = [], shards = [];
    for (var j = 0; j <= ny; j++) {
      for (var i = 0; i <= nx; i++) {
        var x = -hw + w * i / nx, y = -hh + h * j / ny;
        if (i > 0 && i < nx) x += (random() - 0.5) * w / nx * 0.8;
        if (j > 0 && j < ny) y += (random() - 0.5) * h / ny * 0.8;
        points.push([x, y]);
      }
    }
    for (j = 0; j < ny; j++) {
      for (i = 0; i < nx; i++) {
        var a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
        var pair = random() < 0.5 ? [[a, b, d], [a, d, c]] : [[a, b, c], [b, d, c]];
        pair.forEach(function (t) {
          shards.push({ t: t, gone: false, ragged: random(), shade: random(),
            x: (points[t[0]][0] + points[t[1]][0] + points[t[2]][0]) / 3,
            y: (points[t[0]][1] + points[t[1]][1] + points[t[2]][1]) / 3 });
        });
      }
    }

    /* what is behind a hole, and the edges of the glass that stayed */
    var mat = materials();
    var inside = mat.inside, edges = mat.edges;
    var holeMesh = new THREE.Mesh(new THREE.BufferGeometry(), inside);
    var edgeMesh = new THREE.Mesh(new THREE.BufferGeometry(), edges);
    edgeMesh.renderOrder = 2;
    holeMesh.visible = edgeMesh.visible = false;
    group.add(holeMesh, edgeMesh);
    var cracks = [];
    /* seen through: the glass that stays is a little milky, so that the hole
       stands out by being clear */
    var film = pane.clear ? new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
      color: 0xbfd6de, transparent: true, opacity: 0.22, depthWrite: false })) : null;
    if (film) { film.visible = false; group.add(film); }

    function standing(list) {
      var at = [];
      list.forEach(function (s) {
        if (!s.gone) s.t.forEach(function (n) { at.push(points[n][0], points[n][1]); });
      });
      return at;
    }

    function flat(mesh, xy, z, uvOf) {
      var at = [], uv = [];
      for (var i = 0; i < xy.length; i += 2) {
        at.push(xy[i], xy[i + 1], z);
        if (uvOf) uv.push.apply(uv, uvOf(xy[i], xy[i + 1]));
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
      if (uvOf) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      mesh.geometry.dispose();
      mesh.geometry = geo;
      mesh.visible = at.length > 0;
    }

    /* cracks run through glass only, not across the hole */
    function cut(mesh) {
      var c = mesh.userData;
      mesh.position.z = 0;
      flat(mesh, standing(shards.filter(function (s) {
        return Math.abs(s.x - c.x) < c.size - CELL && Math.abs(s.y - c.y) < c.size - CELL;
      })), 0.004, function (x, y) {
        return [0.5 + (x - c.x) / (2 * c.size), 0.5 + (y - c.y) / (2 * c.size)];
      });
    }
    var crackMaterial = mat.crack;
    var paint = new THREE.Color();

    function rebuild() {
      var hole = [], holeColour = [], edge = [], edgeColour = [];
      function push(list, colours, p, z, css, shade) {
        paint.copy(ink(css)).multiplyScalar(shade);
        list.push(p[0], p[1], z);
        colours.push(paint.r, paint.g, paint.b);
      }
      /* which sides are shared between a hole and standing glass; point
         indices pair into one numeric key, cheaper than string keys when a
         blast rebuilds a hundred panes */
      var sides = new Map();
      shards.forEach(function (s) {
        for (var k = 0; k < 3; k++) {
          var p = s.t[k], q = s.t[(k + 1) % 3];
          var key = p < q ? p * 65536 + q : q * 65536 + p;
          var side = sides.get(key);
          if (!side) { side = { p: p, q: q, gone: null, kept: null, of: 0 }; sides.set(key, side); }
          side.of++;
          side[s.gone ? 'gone' : 'kept'] = s;
        }
        if (!s.gone || pane.clear) return;
        s.t.forEach(function (n) {
          /* darker high up, as a room is seen from the street */
          push(hole, holeColour, points[n], 0, '#3f4750', 0.5 + (0.5 - points[n][1] / h) * 0.8);
        });
      });
      sides.forEach(function (side) {
        /* nothing hangs between two shards that are both out */
        if (!side.gone || (!side.kept && side.of > 1)) return;
        var p = points[side.p], q = points[side.q];
        var mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
        /* where the hole reaches the frame a splinter is left standing */
        if (!side.kept && side.gone.ragged > 0.55) return;
        var from = side.kept || null;
        var dx = from ? from.x - mx : side.gone.x - mx, dy = from ? from.y - my : side.gone.y - my;
        var len = Math.hypot(dx, dy) || 1;
        /* a tooth of glass pointing into the hole */
        var reach = (from ? -1 : 1) * CELL * (0.12 + side.gone.ragged * 0.55);
        var tip = [clamp(mx + dx / len * reach, -hw, hw), clamp(my + dy / len * reach, -hh, hh)];
        push(edge, edgeColour, p, 0.002, '#54707c', 0.9);
        push(edge, edgeColour, q, 0.002, '#54707c', 0.9);
        push(edge, edgeColour, tip, 0.012, '#a9c6d0', 0.6 + side.gone.shade * 0.4);
        /* and the bright line of its broken edge */
        var t = 0.0025, sx = -(q[1] - p[1]), sy = q[0] - p[0], sl = Math.hypot(sx, sy) || 1;
        sx *= t / sl; sy *= t / sl;
        [p, q, [q[0] + sx, q[1] + sy], p, [q[0] + sx, q[1] + sy], [p[0] + sx, p[1] + sy]].forEach(function (v) {
          push(edge, edgeColour, [clamp(v[0], -hw, hw), clamp(v[1], -hh, hh)], 0.003, '#cfe4ea', 1);
        });
      });
      [[holeMesh, hole, holeColour], [edgeMesh, edge, edgeColour]].forEach(function (m) {
        m[0].geometry.dispose();
        var geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(m[1], 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(m[2], 3));
        m[0].geometry = geo;
        m[0].visible = m[1].length > 0;
      });
      if (film) flat(film, standing(shards), 0.001);
    }

    /* the crack picture around a place, cut off at the frame */
    function crack(x, y, size) {
      var x0 = Math.max(-hw, x - size), x1 = Math.min(hw, x + size);
      var y0 = Math.max(-hh, y - size), y1 = Math.min(hh, y + size);
      if (x1 <= x0 || y1 <= y0) return;
      var geo = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
      geo.translate((x0 + x1) / 2, (y0 + y1) / 2, 0.004);
      var at = geo.attributes.position, uv = geo.attributes.uv;
      for (var i = 0; i < at.count; i++) {
        uv.setXY(i, 0.5 + (at.getX(i) - x) / (2 * size), 0.5 + (at.getY(i) - y) / (2 * size));
      }
      var mesh = new THREE.Mesh(geo, crackMaterial);
      mesh.userData = { x: x, y: y, size: size };
      mesh.renderOrder = 1;
      cracks.push(mesh);
      group.add(mesh);
      if (cracks.length > 6) {
        var old = cracks.shift();
        group.remove(old);
        old.geometry.dispose();
      }
    }

    group.userData.hit = function (point, speed, radius) {
      var from = new THREE.Vector3().subVectors(point, pane.center);
      var x = clamp(from.dot(along), -hw, hw), y = clamp(from.y, -hh, hh);
      var r = radius !== undefined ? radius : speed < 2.5 ? 0 : clamp((speed - 1.5) * 0.06, 0.07, 1.2);
      crack(x, y, clamp(r * 2.2 + 0.25, 0.3, 1.6));
      var gone = 0;
      if (r > 0) {
        /* one hole with long points: its reach in thirteen directions */
        var reach = [], k;
        for (k = 0; k < 13; k++) reach.push(r * (0.65 + random() * 0.75));
        shards.forEach(function (s) {
          var turn = (Math.atan2(s.y - y, s.x - x) / (Math.PI * 2) + 1) % 1 * 13, at = Math.floor(turn) % 13;
          var rim = reach[at] + (reach[(at + 1) % 13] - reach[at]) * (turn - Math.floor(turn));
          if (Math.hypot(s.x - x, s.y - y) < rim) s.gone = true;
        });
        rebuild();
        /* cracks do not cross the air */
        if (!pane.clear) {
          cracks.forEach(function (m) { m.position.z = -0.0005; });
          holeMesh.position.z = 0.005;
        }
      }
      shards.forEach(function (s) { if (s.gone) gone++; });
      /* also a crack made by a light touch after the hole */
      if (pane.clear && gone) cracks.forEach(cut);
      return gone / shards.length;
    };

    /* from a way off the cracks and the teeth of glass are too fine to see:
       only the hole, or the milky glass, is drawn */
    group.userData.far = function (far) {
      edgeMesh.visible = !far && edgeMesh.geometry.getAttribute('position') !== undefined &&
        edgeMesh.geometry.getAttribute('position').count > 0;
      cracks.forEach(function (m) { m.visible = !far; });
    };

    group.userData.dispose = function () {
      cracks.forEach(function (m) { m.geometry.dispose(); });
      holeMesh.geometry.dispose();
      edgeMesh.geometry.dispose();
      /* the materials are shared by every pane and live with the module */
      if (film) { film.geometry.dispose(); film.material.dispose(); }
    };

    return group;
  }

  return { create: create };
})();
