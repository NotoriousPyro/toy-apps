/* Real Car — the driven car's own bonnet, lifted on its hinges at the scuttle
 * while the workshop looks at the engine, with its underside and two struts,
 * over js/models/workshop-engine.js. A bonnet torn off stays off, one that
 * hangs loose is lifted and let back as it was.
 *
 * RC.workshopHood.update(dt, car, wanted, parts, slot)  every frame in the workshop
 *   car     the driven car's mesh
 *   wanted  true while the engine is what is looked at
 *   parts   the fitted or proposed slot map
 *   slot    the selected catalogue slot
 * RC.workshopHood.anchor(name) -> world Vector3 of that component, or null
 * RC.workshopHood.selection(slot) -> { points, face } or null: the world
 *   corners round the largest version of the slot's part, so the view holds
 *   still while versions are compared, and the way its visible side looks.
 *   A part that looks forward sits behind the nose, where a window is cut
 *   (js/models/cutaway.js) while that part is selected.
 * RC.workshopHood.measure(pivot) -> the opening's envelope, with front(x, y)
 *   the real skin's forward limit at that height and side, and sideAt(y, z)
 *   its sideways limit at that height and place along the bay
 * RC.workshopHood.close()  shut at once and take everything away */
window.RC = window.RC || {};
RC.workshopHood = (function () {
  'use strict';

  var OPEN = 0.92;        /* rad */
  var TIME = 1.1;         /* s to lift or lower it */
  var SPARE = 0.02, SPARE_ABOVE = 0.1;   /* m of window round a part: more above, looked down into */
  var copies = [];         /* of the skin's materials, for the window */
  var now = null;

  function ease(t) { return t * t * (3 - 2 * t); }

  /* the opening and the bonnet's height over it, in the model's metres.
   * front(x, y) is the real skin's forward limit at that height and side,
   * measured off the car's own panels with the bonnet shut: ahead of the
   * nose the paint curves back by height and by side, and a single front
   * plane would let the fittings through it. */
  function measure(pivot) {
    var model = pivot.parent;
    /* read the skin with the bonnet shut: the bay must fit the closed car */
    var was = pivot.rotation.x;
    pivot.rotation.x = 0;
    model.updateWorldMatrix(true, true);
    var toLocal = new THREE.Matrix4().copy(model.matrixWorld).invert();
    var m = new THREE.Matrix4(), v = new THREE.Vector3();
    function pointsOf(mesh, out) {
      var at = mesh.geometry && mesh.geometry.attributes.position;
      if (!at) return;
      m.multiplyMatrices(toLocal, mesh.matrixWorld);
      for (var i = 0; i < at.count; i++) {
        v.fromBufferAttribute(at, i).applyMatrix4(m);
        out.push([v.x, v.y, v.z]);
      }
    }
    var points = [];
    pivot.children.forEach(function (mesh) {
      if (mesh.isMesh && mesh.visible) pointsOf(mesh, points);
    });
    var half = 0, nose = Infinity, cowl = -Infinity, crown = -Infinity;
    points.forEach(function (p) {
      half = Math.max(half, Math.abs(p[0]));
      nose = Math.min(nose, p[2]);
      cowl = Math.max(cowl, p[2]);
      crown = Math.max(crown, p[1]);
    });
    /* in slices from nose to cowl: the crown, and the outline's side edge,
       which a rounded nose draws in and lets down */
    var high = [], wide = [], low = [], n = 24;
    function slice(p) { return Math.round((p[2] - nose) / (cowl - nose) * n); }
    points.forEach(function (p) {
      var k = slice(p);
      if (!(high[k] >= p[1])) high[k] = p[1];
      if (!(wide[k] >= Math.abs(p[0]))) wide[k] = Math.abs(p[0]);
    });
    /* the outline bulges and never pinches: a slice narrower than both
       sides of it only has no vertex at the edge of a sparse bonnet */
    var ahead = [], widest = 0, behind = 0;
    for (var f = 0; f <= n; f++) ahead[f] = widest = Math.max(widest, wide[f] || 0);
    for (var r = n; r >= 0; r--) {
      behind = Math.max(behind, wide[r] || 0);
      if (wide[r] !== undefined) wide[r] = Math.max(wide[r], Math.min(ahead[r], behind));
    }
    points.forEach(function (p) {
      var k = slice(p);
      if (Math.abs(p[0]) > wide[k] - 0.05 && !(low[k] >= p[1])) low[k] = p[1];
    });
    /* a slice without a corner takes the lower or narrower neighbour */
    function profile(list) {
      for (var k = 0; k <= n; k++) {
        if (list[k] !== undefined) continue;
        var a = k, b = k;
        while (a > 0 && list[a] === undefined) a--;
        while (b < n && list[b] === undefined) b++;
        list[k] = Math.min(list[a] === undefined ? Infinity : list[a], list[b] === undefined ? Infinity : list[b]);
      }
      return function (z) {
        var t = Math.max(0, Math.min(n, (z - nose) / (cowl - nose) * n)), i = Math.min(n - 1, Math.floor(t));
        return list[i] + (list[i + 1] - list[i]) * (t - i);
      };
    }
    var width = profile(wide);
    var space = { half: half - 0.015, nose: nose + 0.02, cowl: cowl - 0.01,
      top: profile(high), edge: profile(low),
      side: function (z) { return width(z) - 0.015; } };
    /* the skin round the opening: every visible panel but the bay's own
       placeholders, in the same metres */
    var skin = [], skip = { 'engine-block': 1, 'sedan-interior': 1, 'front-furniture': 1,
      'engine-bay': 1, 'engine-upgrades': 1, 'hood-underside': 1 };
    model.traverse(function (o) {
      if (!o.isMesh || !o.visible || skip[o.name] || /^wheel-/.test(o.name)) return;
      for (var p = o; p && p !== model; p = p.parent) if (!p.visible) return;
      pointsOf(o, skin);
    });
    pivot.rotation.x = was;
    model.updateWorldMatrix(true, true);
    space.front = frontLimit(skin, space, crown);
    space.sideAt = sideLimit(skin, space, crown);
    return space;
  }

  /* the forward limit over the nose: the most forward skin at each (x, y) on
   * a grid, with empty cells filled from their neighbours so a gap in the
   * skin keeps the plane round it. The result never reaches ahead of the
   * opening's own plane, and without any skin it is that plane. */
  function frontLimit(skin, space, crown) {
    var CELL = 0.05, MARGIN = 0.035, REACH = 0.06;
    var gx = space.half + REACH;
    var floor = Math.min(space.top(space.cowl), space.top((space.cowl + space.nose) / 2),
      space.top(space.nose)) - 0.4;
    var y0 = floor - 0.1, y1 = crown + 0.05;
    var nx = Math.max(2, Math.round(2 * gx / CELL) + 1),
      ny = Math.max(2, Math.round((y1 - y0) / CELL) + 1);
    var grid = new Float64Array(nx * ny).fill(Infinity);
    /* only skin ahead of the scuttle counts: a column's limit is the paint
       it meets first, and nothing behind the opening can be that */
    var back = space.cowl + 0.15;
    skin.forEach(function (p) {
      if (Math.abs(p[0]) > gx || p[1] < y0 || p[1] > y1 || p[2] > back) return;
      var i = Math.min(nx - 1, Math.max(0, Math.floor((p[0] + gx) / CELL))),
        j = Math.min(ny - 1, Math.max(0, Math.floor((p[1] - y0) / CELL)));
      var idx = j * nx + i;
      if (p[2] < grid[idx]) grid[idx] = p[2];
    });
    /* Empty cells take the plane their neighbours agree on, so a gap in the
       skin (an opening) keeps the plane round it; a cell far deeper than
       the neighbours that agree (a stray vertex row behind the paint)
       takes it too. */
    for (var pass = 0; pass < 8; pass++) {
      var changed = false;
      for (var j = 0; j < ny; j++) {
        for (var i = 0; i < nx; i++) {
          var idx = j * nx + i, near = [];
          for (var b = -1; b <= 1; b++) {
            for (var a = -1; a <= 1; a++) {
              if (!a && !b) continue;
              var ii = i + a, jj = j + b;
              if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
              var q = grid[jj * nx + ii];
              if (q < Infinity) near.push(q);
            }
          }
          if (!near.length) continue;
          var best = Math.min.apply(null, near);
          var agree = near.filter(function (q) { return q <= best + 0.08; });
          var plane = agree.reduce(function (s, q) { return s + q; }, 0) / agree.length;
          if (grid[idx] === Infinity) { grid[idx] = plane; changed = true; }
          else if (agree.length >= 5 && grid[idx] > best + 0.08) { grid[idx] = plane; changed = true; }
        }
      }
      if (!changed) break;
    }
    var unknown = space.nose - MARGIN;
    function cell(i, j) {
      var q = grid[j * nx + i];
      return q < Infinity ? q : unknown;
    }
    return function (x, y) {
      var fx = (x + gx) / CELL - 0.5, fy = (y - y0) / CELL - 0.5;
      if (fx < 0 || fy < 0 || fx > nx - 1 || fy > ny - 1) return space.nose;
      var i = Math.min(nx - 2, Math.floor(fx)), j = Math.min(ny - 2, Math.floor(fy));
      var tx = Math.min(1, Math.max(0, fx - i)), ty = Math.min(1, Math.max(0, fy - j));
      var z = (cell(i, j) * (1 - tx) + cell(i + 1, j) * tx) * (1 - ty) +
        (cell(i, j + 1) * (1 - tx) + cell(i + 1, j + 1) * tx) * ty;
      return Math.max(space.nose, z + MARGIN);
    };
  }

  /* the sideways limit by height: the outermost skin at each (z, y) on a
   * grid, so a fitting low in the bay stops where the body tucks in below
   * the belt line instead of following the bonnet's plan width all the way
   * down. Empty cells take the outermost reach of their neighbours, so an
   * opening (a wheel arch, a door gap) is judged by its rim. The result
   * never exceeds the opening's own plan width, and without any skin it
   * is that width. */
  function sideLimit(skin, space, crown) {
    var CELL = 0.05, MARGIN = 0.015;
    var floor = Math.min(space.top(space.cowl), space.top((space.cowl + space.nose) / 2),
      space.top(space.nose)) - 0.4;
    var z0 = space.nose - 0.08, z1 = space.cowl + 0.08;
    var y0 = floor - 0.05, y1 = crown + 0.05;
    var nz = Math.max(2, Math.round((z1 - z0) / CELL) + 1),
      ny = Math.max(2, Math.round((y1 - y0) / CELL) + 1);
    var grid = new Float64Array(nz * ny).fill(-1);
    skin.forEach(function (p) {
      if (p[2] < z0 || p[2] > z1 || p[1] < y0 || p[1] > y1) return;
      var i = Math.min(nz - 1, Math.max(0, Math.floor((p[2] - z0) / CELL))),
        j = Math.min(ny - 1, Math.max(0, Math.floor((p[1] - y0) / CELL)));
      var idx = j * nz + i;
      if (Math.abs(p[0]) > grid[idx]) grid[idx] = Math.abs(p[0]);
    });
    for (var pass = 0; pass < 6; pass++) {
      var changed = false;
      for (var j = 0; j < ny; j++) {
        for (var i = 0; i < nz; i++) {
          var idx = j * nz + i;
          if (grid[idx] >= 0) continue;
          var best = -1;
          for (var b = -1; b <= 1; b++) {
            for (var a = -1; a <= 1; a++) {
              if (!a && !b) continue;
              var ii = i + a, jj = j + b;
              if (ii < 0 || jj < 0 || ii >= nz || jj >= ny) continue;
              var q = grid[jj * nz + ii];
              if (q > best) best = q;
            }
          }
          if (best >= 0) { grid[idx] = best; changed = true; }
        }
      }
      if (!changed) break;
    }
    function cell(i, j) {
      var q = grid[j * nz + i];
      return q >= 0 ? q : 0;
    }
    return function (y, z) {
      var fz = (z - z0) / CELL - 0.5, fy = (y - y0) / CELL - 0.5;
      var zz = Math.max(0, Math.min(nz - 1.001, fz)),
        yy = Math.max(0, Math.min(ny - 1.001, fy));
      var i = Math.min(nz - 2, Math.floor(zz)), j = Math.min(ny - 2, Math.floor(yy));
      var tz = zz - i, ty = yy - j;
      var w = (cell(i, j) * (1 - tz) + cell(i + 1, j) * tz) * (1 - ty) +
        (cell(i, j + 1) * (1 - tz) + cell(i + 1, j + 1) * tz) * ty;
      return Math.min(w, space.side(z) + MARGIN) - MARGIN;
    };
  }

  /* the painted skin has one face: give it a pressed inner panel */
  function underside(pivot) {
    var group = new THREE.Group();
    group.name = 'hood-underside';
    var lining = RC.models.workshopEngine.material('paint').clone();
    lining.side = THREE.DoubleSide;
    pivot.children.slice().forEach(function (mesh) {
      if (!mesh.isMesh) return;
      var inner = new THREE.Mesh(mesh.geometry, lining);
      inner.position.copy(mesh.position);
      inner.position.y -= 0.012;
      group.add(inner);
    });
    pivot.add(group);
    return group;
  }

  function ribs(group, bay, pivot) {
    var felt = RC.models.workshopEngine.material('felt');
    var ribbing = RC.models.workshopEngine.material('black');
    function strip(material, x0, z0, x1, z1, wide, drop) {
      var a = new THREE.Vector3(x0, bay.top(z0) - drop, z0), b = new THREE.Vector3(x1, bay.top(z1) - drop, z1);
      var mesh = new THREE.Mesh(new THREE.BoxGeometry(wide, 0.012, a.distanceTo(b)), material);
      mesh.position.copy(a).add(b).multiplyScalar(0.5).sub(pivot.position);
      mesh.lookAt(mesh.position.clone().add(b.sub(a)));
      group.add(mesh);
    }
    var w = bay.half, n = bay.nose + 0.09, c = bay.cowl - 0.09, m = (n + c) / 2;
    [[n, m], [m, c]].forEach(function (run) {
      strip(felt, 0, run[0], 0, run[1], w * 1.5, 0.028);
      [-0.82, 0.82].forEach(function (u) { strip(ribbing, u * w, run[0], u * w, run[1], 0.07, 0.035); });
      strip(ribbing, -0.75 * w, run[0], 0.75 * w, run[1], 0.045, 0.04);
      strip(ribbing, 0.75 * w, run[0], -0.75 * w, run[1], 0.045, 0.04);
    });
    strip(ribbing, -0.82 * w, n, 0.82 * w, n, 0.07, 0.035);
    strip(ribbing, -0.82 * w, c, 0.82 * w, c, 0.07, 0.035);
    /* the striker that meets the latch */
    var latch = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.006, 6, 14),
      RC.models.workshopEngine.material('steel'));
    latch.position.set(0, bay.top(n) - 0.05, n).sub(pivot.position);
    group.add(latch);
  }

  function struts(model, bay) {
    var E = RC.models.workshopEngine;
    return [-1, 1].map(function (side) {
      var z = bay.cowl - (bay.cowl - bay.nose) * 0.3;
      var body = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1, 10), E.material('black'));
      var rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 10), E.material('steel'));
      model.add(body, rod);
      var reach = bay.cowl - (bay.cowl - bay.nose) * 0.55;
      return { body: body, rod: rod,
        foot: new THREE.Vector3(side * (bay.half - 0.045), bay.top(z) - 0.14, z),
        head: new THREE.Vector3(side * (bay.half - 0.06), bay.top(reach) - 0.04, reach) };
    });
  }

  function lay(mesh, a, b) {
    var d = b.clone().sub(a), length = d.length();
    mesh.position.copy(a).addScaledVector(d, 0.5);
    mesh.scale.set(1, length, 1);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  }

  function pose() {
    var t = ease(now.t);
    if (now.pivot) now.pivot.rotation.x = now.was + (Math.max(now.was, OPEN) - now.was) * t;
    now.struts.forEach(function (s) {
      var head = s.head.clone().sub(now.pivot.position)
        .applyEuler(now.pivot.rotation).add(now.pivot.position);
      var middle = s.foot.clone().lerp(head, 0.55);
      lay(s.body, s.foot, middle);
      lay(s.rod, middle, head);
      s.body.visible = s.rod.visible = now.t > 0.05;
    });
  }

  function key(parts, slot) {
    var names = Object.keys(parts || {}).sort();
    return (slot || '') + '|' + names.map(function (name) { return name + ':' + parts[name]; }).join('|');
  }

  function fit(parts, slot) {
    now.charged = !!(parts && parts.intercooler);
    if (now.bay) remove(now.bay);
    now.bay = RC.models.workshopEngine.build(now.space, parts, slot);
    now.key = key(parts, slot);
    now.model.add(now.bay);
    uncover(slot);
  }

  /* the slot's largest part, built once a visit only to be measured */
  function largest(slot) {
    /* the oil cooler stands aside only where a charge cooler is fitted */
    var alone = slot === 'oilcooler' && !now.charged;
    var id = alone ? slot + ' alone' : slot;
    if (now.largest[id] === undefined) {
      var parts = RC.models.workshopUpgrades.largest;
      if (alone) { parts = Object.assign({}, parts); delete parts.intercooler; }
      var bay = RC.models.workshopEngine.build(now.space, parts, slot);
      var part = bay.userData.selection[slot] || null;
      /* the coolers in the nose show the side that faces out of the bay —
         forward, or the side an offset mount stands on — not their top tank.
         Measured from the engine to the part's own box, offset mount included */
      if (part && (slot === 'radiator' || slot === 'oilcooler')) {
        var engine = bay.userData.anchors && bay.userData.anchors.engine, box = part.box;
        if (engine && box) {
          var dx = (box.min.x + box.max.x) / 2 - engine.x,
            dz = (box.min.z + box.max.z) / 2 - engine.z;
          if (dz && Math.abs(dz) >= Math.abs(dx)) part.face.set(0, 0, dz < 0 ? -1 : 1);
          else if (dx) part.face.set(dx < 0 ? -1 : 1, 0, 0);
        }
      }
      now.largest[id] = part;
      bay.traverse(function (o) { if (o.geometry) o.geometry.dispose(); });
    }
    return now.largest[id];
  }

  /* a window in the skin ahead of a part whose visible side faces out */
  function uncover(slot) {
    var part = slot && largest(slot);
    var behind = part && Math.max(Math.abs(part.face.x), Math.abs(part.face.z)) >
      Math.abs(part.face.y) ? slot : null;
    if ((behind ? part : null) === (now.window && now.window.part || null)) return;
    cover();
    if (!behind) return;
    var box = part.box, model = now.model;
    model.updateWorldMatrix(true, false);
    var planes = [[1, 0, 0, -box.max.x - SPARE], [-1, 0, 0, box.min.x - SPARE],
      [0, 1, 0, -box.max.y - SPARE_ABOVE], [0, -1, 0, box.min.y - SPARE],
      [0, 0, 1, -box.min.z]].map(function (p) {
      return new THREE.Plane(new THREE.Vector3(p[0], p[1], p[2]), p[3]).applyMatrix4(model.matrixWorld);
    });
    var renderer = RC.core && RC.core.renderer, bay = now.bay;
    now.window = { part: part, clipping: renderer && renderer.localClippingEnabled,
      restore: RC.models.cutaway.open(now.car, function (o) {
        for (var p = o; p; p = p.parent) if (p === bay) return false;
        return true;
      }, planes, copies) };
    if (renderer) renderer.localClippingEnabled = true;
  }

  function cover() {
    if (!now.window) return;
    now.window.restore();
    var renderer = RC.core && RC.core.renderer;
    if (renderer) renderer.localClippingEnabled = now.window.clipping;
    now.window = null;
  }

  function remove(object) {
    object.parent.remove(object);
    object.traverse(function (o) { if (o.geometry) o.geometry.dispose(); });
  }

  function start(car, parts, slot) {
    var set = RC.car && RC.car.panels && RC.car.panels(car);
    if (!set || !set.hood) return;
    var pivot = set.hood.pivot;
    now = { car: car, pivot: pivot, model: pivot.parent, t: 0, was: pivot.rotation.x,
      space: measure(pivot), struts: [], hidden: [], lining: null, largest: {}, window: null };
    /* the plain block that shows behind a lost bonnet makes way */
    now.model.traverse(function (o) {
      if (o.name === 'engine-block' && o.visible) { o.visible = false; now.hidden.push(o); }
    });
    fit(parts, slot);
    if (pivot.visible) {
      now.lining = underside(pivot);
      ribs(now.lining, now.space, pivot);
      now.struts = struts(now.model, now.space);
    }
  }

  function close() {
    if (!now) return;
    now.t = 0;
    now.pivot.rotation.x = now.was;
    if (now.lining) {
      now.pivot.remove(now.lining);
      now.lining.children[0].material.dispose();
      now.lining.children.forEach(function (o) {
        /* the skin's own geometry is the car's */
        if (o.geometry.parameters) o.geometry.dispose();
      });
    }
    now.struts.forEach(function (s) { remove(s.body); remove(s.rod); });
    cover();
    now.hidden.forEach(function (o) { o.visible = true; });
    remove(now.bay);
    now = null;
  }

  function update(dt, car, wanted, parts, slot) {
    if (now && now.car !== car) close();
    if (!now) {
      if (!wanted || !car) return;
      start(car, parts, slot);
      if (!now) return;
    }
    if (key(parts, slot) !== now.key && wanted) fit(parts, slot);
    now.t = Math.max(0, Math.min(1, now.t + (wanted ? dt : -dt) / TIME));
    if (!wanted && now.t === 0) return close();
    pose();
  }

  function anchor(name) {
    var at = now && now.bay.userData.anchors[name];
    if (!at) return null;
    now.model.updateWorldMatrix(true, false);
    return now.model.localToWorld(at.clone());
  }

  function selection(slot) {
    var part = now && slot && largest(slot);
    if (!part) return null;
    var model = now.model, box = part.box;
    model.updateWorldMatrix(true, false);
    var points = [];
    for (var i = 0; i < 8; i++) {
      points.push(model.localToWorld(new THREE.Vector3(i & 1 ? box.max.x : box.min.x,
        i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)));
    }
    return { points: points,
      face: part.face.clone().applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion())) };
  }

  return { update: update, close: close, anchor: anchor, selection: selection, measure: measure };
})();
