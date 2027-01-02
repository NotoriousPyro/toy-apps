/* Real Car — js/models/interior-damage.js: what a blow did to the outer wall
 * of a house, seen from its rooms. The pieces of fractured-wall.js are the
 * only source: where one is struck the plaster cracks and spalls, where one
 * is gone the wall, skirting, trim and floor edge behind it are cut away.
 * Furnished rooms, the simple ones behind the windows and the copy left
 * after a storey fell are all cut, whenever they appear.
 *
 * RC.models.interiorDamage.update() once a frame, clear() after a rebuild */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.interiorDamage = (function () {
  'use strict';

  var REACH = 0.3;              /* m from the facade inwards that a hole goes */
  var SLICE = 4;                /* ms a frame for cutting a room */
  var houses = new Map(), material = null;

  function house(body) {
    var h = houses.get(body);
    if (!h) houses.set(body, h = { stamp: '', boxes: [], gaps: [], blows: [], torn: [], key: '', marks: null, cut: new Set() });
    return h;
  }

  function doorway(body, p) {
    var front = body.userData.plan && body.userData.plan.front;
    return front && !p.face.axis && Math.abs(p.face.plane - front.z) < 0.3 && Math.abs(p.center.x - front.x) < 0.55;
  }

  /* the gone pieces as boxes [x0, x1, y0, y1, z0, z1], neighbours in a course as
     one: the wall they made, with the trim and floor edge right behind it */
  function holes(pieces) {
    var rows = new Map();
    pieces.forEach(function (p) {
      var f = p.face, k = 2 - f.axis, inward = -(f.nx || f.nz);
      var box = [p.lo[0], p.hi[0], p.lo[1], p.hi[1], p.lo[2], p.hi[2]];
      box[k * 2] = Math.min(f.plane - inward * 0.02, f.plane + inward * REACH);
      box[k * 2 + 1] = Math.max(f.plane - inward * 0.02, f.plane + inward * REACH);
      var key = f.i + '/' + p.row;
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push({ axis: f.axis, box: box });
    });
    var out = [];
    rows.forEach(function (row) {
      var a = row[0].axis * 2, last = null;
      row.sort(function (x, y) { return x.box[a] - y.box[a]; }).forEach(function (r) {
        if (last && r.box[a] <= last[a + 1] + 0.01) last[a + 1] = Math.max(last[a + 1], r.box[a + 1]);
        else out.push(last = r.box);
      });
    });
    return out;
  }

  /* m from a facade to just before the plaster of the rooms behind it: the
     street houses have thicker walls than the family homes */
  function face(f, rooms) {
    var lo = f.axis ? 'x' : 'z', far = (f.nx || f.nz) > 0, inset = Infinity;
    (rooms || []).forEach(function (r) {
      inset = Math.min(inset, far ? f.plane - r[lo + '1'] : r[lo + '0'] - f.plane);
    });
    return (inset < 0.3 ? Math.max(0, inset) : 0) + 0.104;
  }

  /* Cracks, fallen plaster and the broken rim, flat on the wall. */
  function marks(body, pieces, gone, rooms) {
    var pos = [], col = [], c = new THREE.Color(), floor = floorOf(body);
    function missing(face, u, y) {
      return gone.some(function (q) {
        return q.face.i === face.i && u > q.lo[face.axis] && u < q.hi[face.axis] && y > q.lo[1] && y < q.hi[1];
      });
    }
    /* plaster and brick left jagged round a hole, and crumbs on the floor under it */
    gone.forEach(function (p) {
      if (doorway(body, p)) return;
      var f = p.face, along = f.axis, inward = -(f.nx || f.nz);
      var u0 = p.lo[along], u1 = p.hi[along], y0 = p.lo[1], y1 = p.hi[1];
      var seed = 19 * p.col + 43 * p.row + 11 * f.i;
      function rnd() { seed++; var s = Math.sin(seed * 12.9898) * 43758.5453; return s - Math.floor(s); }
      function point(a, y, depth, css) {
        var v = [0, y, 0];
        v[along] = a;
        v[2 - along] = f.plane + inward * depth;
        pos.push(v[0], v[1], v[2]);
        c.set(css);
        col.push(c.r, c.g, c.b);
      }
      function teeth(a, b, into, out) {
        if (out) return;
        for (var i = 0; i < 4; i++) {
          var from = i / 4, to = (i + 1) / 4, tip = from + rnd() * 0.25, deep = 0.015 + 0.05 * rnd();
          var css = rnd() < 0.5 ? '#c9bba5' : '#8a4632';
          [from, to, tip].forEach(function (t, k) {
            var q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            if (k === 2) { q[0] += into[0] * deep; q[1] += into[1] * deep; }
            point(q[0], Math.max(floor, q[1]), face(f, rooms), css);
          });
        }
      }
      var um = (u0 + u1) / 2, ym = (y0 + y1) / 2;
      if (y1 > floor) {
        teeth([u0, y1], [u1, y1], [0, -1], missing(f, um, y1 + 0.03));
        teeth([u0, y0], [u0, y1], [1, 0], missing(f, u0 - 0.04, ym));
        teeth([u1, y0], [u1, y1], [-1, 0], missing(f, u1 + 0.04, ym));
      }
      for (var n = 0; n < 3; n++) {
        var u = u0 + rnd() * (u1 - u0), d = 0.16 + 0.45 * rnd() * rnd(), r = 0.025 + 0.04 * rnd();
        var css = ['#8a4632', '#9b5a41', '#c9bba5', '#d8d0c2'][Math.floor(rnd() * 4)];
        var tip = [u, floor + r, d];
        var base = [[u - r, floor, d - r * 0.6], [u + r, floor, d - r * 0.3], [u + r * 0.2, floor, d + r]];
        for (var k = 0; k < 3; k++) {
          c.set(css).multiplyScalar(1 - k * 0.16);
          var shade = '#' + c.getHexString();
          [base[k], base[(k + 1) % 3], tip].forEach(function (q) { point(q[0], q[1], q[2], shade); });
        }
      }
    });
    pieces.forEach(function (p) {
      if (p.detached || p.removed || doorway(body, p)) return;
      var f = p.face, along = f.axis, inward = -(f.nx || f.nz);
      var u = p.center.getComponent(along), y = p.center.y;
      var w = p.size.getComponent(along) / 2, h = p.size.y / 2;
      var seed = 31 * p.col + 67 * p.row + 13 * f.i;
      function rnd() { seed++; var s = Math.sin(seed * 12.9898) * 43758.5453; return s - Math.floor(s); }
      function point(a, b, lift, css) {
        var v = [0, b, 0];
        v[along] = a;
        v[2 - along] = f.plane + inward * (face(f, rooms) + lift);
        pos.push(v[0], v[1], v[2]);
        c.set(css);
        col.push(c.r, c.g, c.b);
      }
      /* a ragged patch where the plaster has come off the bricks */
      function patch(rx, ry, lift, css) {
        var ring = [];
        for (var i = 0; i < 9; i++) {
          var a = i / 9 * Math.PI * 2, r = 0.55 + 0.6 * rnd();
          ring.push([u + Math.cos(a) * rx * r, Math.max(0.29, y + Math.sin(a) * ry * r)]);
        }
        ring.forEach(function (q, i) {
          var n = ring[(i + 1) % 9];
          point(u, y, lift, css); point(q[0], q[1], lift, css); point(n[0], n[1], lift, css);
        });
      }
      if (p.damage > 0.55) {
        patch(w * 1.05, h * 1.6, 0, '#c9bba5');
        patch(w * 0.8, h * 1.05, 0.002, rnd() < 0.5 ? '#8a4632' : '#9b5a41');
      }
      var reach = Math.min(1.3, 0.8 + p.damage * 0.6);
      for (var k = 0; k < 3; k++) {
        var x0 = u + (rnd() - 0.5) * w, y0 = y + (rnd() - 0.5) * h;
        var angle = rnd() * Math.PI * 2, thick = 0.007 + 0.005 * Math.min(1, p.damage);
        for (var step = 0; step < 4; step++) {
          angle += (rnd() - 0.5) * 1.3;
          var x1 = x0 + Math.cos(angle) * 0.11 * reach, y1 = Math.max(0.29, y0 + Math.sin(angle) * 0.09 * reach);
          var dx = -Math.sin(angle) * thick, dy = Math.cos(angle) * thick;
          point(x0 + dx, y0 + dy, 0.004, '#3f362e'); point(x0 - dx, y0 - dy, 0.004, '#3f362e'); point(x1, y1, 0.004, '#3f362e');
          x0 = x1; y0 = y1; thick *= 0.75;
        }
      }
    });
    if (!pos.length) return null;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    material = material || new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    var mesh = new THREE.Mesh(geo, material);
    mesh.name = 'interior-damage';
    mesh.renderOrder = 1;
    mesh.userData.ruin = true;
    mesh.raycast = function () {};
    mesh.onBeforeRender = function () {
      material.color.setScalar(1 - 0.6 * RC.models.interiors.night.value);
    };
    return mesh;
  }

  /* Read the wall again; only a blow changes it. */
  function read(body, h) {
    var pieces = RC.models.fracturedWall.pieces(body);
    if (!pieces) return;
    var gone = [], hurt = [], total = 0;
    pieces.forEach(function (p) {
      if (p.detached || p.removed) gone.push(p);
      else if (p.damage > 0.22) { hurt.push(p); total += p.damage; }
    });
    var home = homeOf(body), rooms = home && home.inside && home.inside.userData.rooms;
    var stamp = gone.length + '/' + hurt.length + '/' + total.toFixed(2) + (rooms ? '' : ' empty');
    if (stamp === h.stamp || (!gone.length && !hurt.length)) return;
    h.stamp = stamp;
    if (gone.length) {
      gone.forEach(function (p) { h.cut.add(p); });
      h.boxes = holes(Array.from(h.cut).filter(function (p) { return !doorway(body, p); }));
      h.key = JSON.stringify(h.boxes);
    }
    if (h.marks) { h.marks.removeFromParent(); h.marks.geometry.dispose(); }
    h.marks = marks(body, hurt, Array.from(h.cut), rooms);
    if (h.marks) {
      h.marks.position.copy(body.position);
      h.marks.quaternion.copy(body.quaternion);
      body.parent.add(h.marks);
      h.marks.updateMatrixWorld(true);
    }
  }

  function homeOf(body) {
    return RC.homes.list.filter(function (h) { return h.shell === body; })[0];
  }

  function targets(body) {
    var list = [];
    function take(o) { if (o.isMesh && !o.isInstancedMesh && !o.userData.edges) list.push(o); }
    var home = homeOf(body);
    if (home && home.inside) home.inside.children[0].children.forEach(take);
    if (home && home.upper) home.upper.forEach(function (room) { if (room) room.traverse(take); });
    var real = RC.buildingDamage.indoors(body);
    if (real) real.children.forEach(take);
    if (RC.buildingStream) RC.buildingStream.ensure(body);
    body.children.forEach(function (o) { if (o.name === 'distant-rooms') take(o); });
    return list;
  }

  /* Bedding under his feet moves a few centimetres, every frame: the holes
     stay where they are, so only the moved corners go across. False when
     something has gone further and must be cut anew. */
  var SMALL = 0.08;
  function follow(done) {
    var was = done.bare.attributes.position, b = was.array, at = done.at;
    /* measured from where it was cut: many small shoves add up */
    function far(v) {
      var dx = b[v] - at[v], dy = b[v + 1] - at[v + 1], dz = b[v + 2] - at[v + 2];
      return dx * dx + dy * dy + dz * dz > SMALL * SMALL;
    }
    for (var k = 0; k < b.length; k += 3) if (far(k)) return false;
    /* else it is drawn from these very numbers already */
    if (done.geo.attributes.position !== was) {
      var from = done.geo.userData.from, now = done.geo.attributes.position, a = now.array;
      if (!from) return false;
      for (var n = 0; n < from.length; n++) {
        var v = from[n] * 3, o = n * 3;
        if (v < 0) continue;
        a[o] = b[v]; a[o + 1] = b[v + 1]; a[o + 2] = b[v + 2];
      }
      now.needsUpdate = true;
    }
    done.moved = was.version;
    return true;
  }

  /* A little a frame, so a blow never stalls the drive. */
  function cut(body, h) {
    var boxes = h.boxes.concat(h.gaps);
    if (!boxes.length) return false;
    var list = targets(body), home = homeOf(body);
    /* the light of a room is baked after it appears: cut again then */
    var key = h.key + '/' + h.gaps.length + (home && home.job ? 'unlit' : '');
    for (var i = 0; i < list.length; i++) {
      var mesh = list[i], done = mesh.userData.holed;
      /* furniture moves inside the whole geometry: cut that again */
      if (done && done.key === key && done.geo === RC.buildingDamage.unbent(body, mesh)) {
        if (done.moved === done.bare.attributes.position.version) continue;
        var followed = false;
        if (mesh.geometry === done.geo) followed = follow(done);
        else RC.buildingDamage.straight(body, function () { followed = follow(done); });
        if (followed) continue;
      }
      var was = RC.buildingDamage.unbent(body, mesh);
      var job = h.job;
      if (!job || job.mesh !== mesh || job.key !== key || job.was !== was) {
        /* always from the whole geometry, which holds the newest light */
        var bare = done && done.geo === was ? done.bare : was;
        var toBody = new THREE.Matrix4().copy(body.matrixWorld).invert();
        mesh.updateWorldMatrix(true, false);
        job = h.job = { mesh: mesh, key: key, was: was, bare: bare,
          moved: bare.attributes.position.version,
          at: bare.attributes.position.array.slice(),
          cut: RC.buildingDamage.carve(bare, toBody.multiply(mesh.matrixWorld), boxes, true) };
      }
      /* a room of many thousand faces: a few ms of it a frame */
      var until = performance.now() + SLICE, step;
      do { step = job.cut.next(); } while (!step.done && performance.now() < until);
      if (step.done) put(body, job, step.value);
      return true;
    }
    return false;
  }

  /* A cut shape borrows the whole one's lists: throwing it away as it is
     would take them off the graphics card, to be sent all over again. */
  function free(geo) {
    /* let go of only for the card: somebody may be half way through reading it */
    var lists = geo.attributes;
    geo.attributes = {};
    geo.dispose();
    geo.attributes = lists;
  }

  /* the pieces of the triangles a hole runs through, drawn beside the rest */
  function addEdges(mesh, geo) {
    var edges = new THREE.Mesh(geo, mesh.material);
    edges.name = mesh.name + '-edges';
    edges.userData.edges = true;
    edges.renderOrder = mesh.renderOrder;
    edges.castShadow = mesh.castShadow;
    edges.receiveShadow = mesh.receiveShadow;
    mesh.add(edges);
    edges.updateMatrixWorld(true);
  }

  function dropEdges(mesh) {
    mesh.children.filter(function (o) { return o.userData.edges; }).forEach(function (o) {
      o.removeFromParent();
      o.geometry.dispose();
    });
  }

  function put(body, job, cut) {
    var mesh = job.mesh, bare = job.bare;
    house(body).job = null;
    RC.buildingDamage.straight(body, function () {
      var was = mesh.geometry, geo = bare;
      dropEdges(mesh);
      if (cut) {
        geo = cut.keep;
        if (geo.edges) addEdges(mesh, geo.edges);
      }
      if (was !== bare && was !== geo) free(was);
      mesh.geometry = geo;
      mesh.userData.holed = { key: job.key, geo: geo, bare: bare, moved: job.moved, at: job.at };
    });
  }

  function update() {
    var busy = false;
    houses.forEach(function (h, body) {
      read(body, h);
      busy = busy || cut(body, h);
    });
  }

  function floorOf(body) {
    return body.userData.floorY || body.userData.plan && body.userData.plan.floorY || 0.3;
  }

  /* A blow to this house; only those one can walk into have rooms. */
  function struck(body) { if (homeOf(body)) house(body); }

  /* What is left round a hole through a wall between rooms: torn plasterboard
     on both faces, snapped studs, and the pieces on the floor. */
  function torn(body, boxes, alongX, solid) {
    var pos = [], col = [], c = new THREE.Color(), floor = boxes[0][2], k = alongX ? 0 : 4;
    var across = alongX ? 4 : 0, near = boxes[0][across] + 0.05, far = boxes[0][across + 1] - 0.05;
    var seed = boxes[0][k] * 5.1 + near;
    function rnd() { seed += 1.3; var s = Math.sin(seed * 12.9898) * 43758.5453; return s - Math.floor(s); }
    function point(u, y, d, css) {
      pos.push(alongX ? u : d, y, alongX ? d : u);
      c.set(css).convertSRGBToLinear();
      col.push(c.r, c.g, c.b);
    }
    function tri(a, b, t, d, css) { [a, b, t].forEach(function (q) { point(q[0], q[1], d, css); }); }
    /* a stick from (u, y) leaning to (u + du, y + dy) */
    function stick(u, y, du, dy, d, css) {
      var len = Math.hypot(du, dy), w = -dy / len * 0.03, h = du / len * 0.03;
      [d - 0.025, d + 0.025].forEach(function (face) {
        tri([u - w, y - h], [u + w, y + h], [u + du + w, y + dy + h], face, css);
        tri([u - w, y - h], [u + du + w, y + dy + h], [u + du, y + dy], face, '#8a6a42');
      });
    }
    boxes.forEach(function (b) {
      [[b[k], 1], [b[k + 1], -1]].forEach(function (end) {
        [near - 0.004, far + 0.004].forEach(function (d) {
          for (var i = 0; i < 2; i++) {
            if (!solid(end[0], b[2] + i * 0.12 + 0.06)) continue;
            var y = b[2] + i * 0.12, u = end[0] - end[1] * 0.02;
            tri([u, y], [u, y + 0.12], [end[0] + end[1] * (0.03 + 0.13 * rnd()), y + 0.12 * rnd()], d,
              rnd() < 0.5 ? '#d9d4c8' : '#bdb5a5');
          }
        });
      });
    });
    var lo = boxes[0][k], hi = boxes[0][k + 1], mid = (near + far) / 2;
    var top = boxes[boxes.length - 1];
    [[lo + 0.04, floor, 0.14, 0.45 + 0.4 * rnd(), lo, floor + 0.1],
      [hi - 0.06, floor, -0.2, 0.3 + 0.3 * rnd(), hi, floor + 0.1],
      [top[k] + 0.25, top[3], 0.12, -0.55 - 0.3 * rnd(), top[k] + 0.25, top[3] - 0.1],
      [top[k + 1] - 0.3, top[3], -0.06, -0.3 - 0.3 * rnd(), top[k + 1] - 0.3, top[3] - 0.1]
    ].forEach(function (t) {
      if (solid(t[4], t[5])) stick(t[0], t[1], t[2], t[3], mid, '#c79c62');
    });
    for (var n = 0; n < 40; n++) {
      var u = lo + rnd() * (hi - lo), d = mid + (rnd() - 0.5) * 1.4, r = 0.03 + 0.09 * rnd();
      var css = ['#d9d4c8', '#bdb5a5', '#e6e2d8', '#a5824f'][n % 4];
      var a = [u - r, floor + 0.005, d - r], b = [u + r, floor + 0.005, d - r * 0.3],
        e = [u - r * 0.2, floor + 0.005, d + r], tip = [u, floor + r * 0.7, d];
      [[a, b], [b, e], [e, a]].forEach(function (side, i) {
        c.set(css).convertSRGBToLinear().multiplyScalar(1 - i * 0.18);
        [side[0], side[1], tip].forEach(function (q) {
          pos.push(alongX ? q[0] : q[2], q[1], alongX ? q[2] : q[0]);
          col.push(c.r, c.g, c.b);
        });
      });
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    var mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.name = 'torn-wall';
    mesh.userData.ruin = true;
    mesh.raycast = function () {};
    mesh.onBeforeRender = function () {
      mesh.material.color.setScalar(1 - 0.6 * RC.models.interiors.night.value);
    };
    mesh.position.copy(body.position);
    mesh.quaternion.copy(body.quaternion);
    body.parent.add(mesh);
    mesh.updateMatrixWorld(true);
    return mesh;
  }

  function inPlan(box, x, z, by) {
    return x > box.x0 + by && x < box.x1 - by && z > box.z0 - by && z < box.z1 + by;
  }

  /* a wall between rooms driven through: boxes [x0, x1, y0, y1, z0, z1];
     walls are those that stood there, [{ x0, x1, z0, z1 }] */
  function gap(body, boxes, alongX, walls) {
    var h = house(body);
    Array.prototype.push.apply(h.gaps, boxes);
    h.blows.push({ boxes: boxes, alongX: alongX, walls: walls });
    h.torn.forEach(drop);
    /* torn edges hang on wall only: not in a doorway, nor in another hole */
    h.torn = h.blows.map(function (blow) {
      var across = blow.alongX ? 4 : 0;
      var mid = (blow.boxes[0][across] + blow.boxes[0][across + 1]) / 2;
      return torn(body, blow.boxes, blow.alongX, function (u, y) {
        var x = blow.alongX ? u : mid, z = blow.alongX ? mid : u;
        var stood = blow.walls.some(function (w) {
          return blow.alongX ? inPlan(w, x, z, 0.02) : inPlan({ x0: w.z0, x1: w.z1, z0: w.x0, z1: w.x1 }, z, x, 0.02);
        });
        return stood && !h.blows.some(function (other) {
          return other !== blow && other.boxes.some(function (b) {
            return x > b[0] + 0.02 && x < b[1] - 0.02 && y > b[2] - 0.01 && y < b[3] + 0.01 &&
              z > b[4] + 0.02 && z < b[5] - 0.02;
          });
        });
      });
    });
  }

  function drop(m) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); }

  /* one house, or all of them */
  function clear(only) {
    houses.forEach(function (h, body) {
      if (only && body !== only) return;
      if (h.marks) { h.marks.removeFromParent(); h.marks.geometry.dispose(); }
      h.torn.forEach(drop);
      targets(body).forEach(function (mesh) {
        var done = mesh.userData.holed;
        if (!done) return;
        dropEdges(mesh);
        if (mesh.geometry === done.geo && done.geo !== done.bare) { mesh.geometry = done.bare; free(done.geo); }
        delete mesh.userData.holed;
      });
      houses.delete(body);
    });
  }

  return { struck: struck, gap: gap, update: update, clear: clear };
})();
