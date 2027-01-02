/* Real Car — js/models/interior-damage.js: what a blow did to the outer wall
 * of a house, seen from its rooms. The pieces of fractured-wall.js are the
 * only source: where one is struck the plaster cracks and spalls, where one
 * is gone the wall, skirting, trim and floor edge behind it are cut away.
 * Furnished rooms, the simple ones behind the windows and the copy left
 * after a storey fell are all cut, whenever they appear. A shell that
 * carries its room side in its own levels (userData.roomSide, as the town
 * workshop sets) is cut the same way, into the layers its marker names.
 *
 * RC.models.interiorDamage.update() once a frame, clear() after a rebuild
 * .newlyHoled() the bodies whose wall skin went since last asked, and drains
 * the list */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.interiorDamage = (function () {
  'use strict';

  var THROUGH = 0.16;           /* m past the plaster that a hole takes with it:
                                   curtains, radiators, sills */
  var FITTING = 0.6;            /* m out from the plaster: shelving and what hangs */
  var HUNG = 1.2;               /* m over the floor, where a fitting has only the wall */
  var GRAIN = 0.12;             /* m, how closely a wall is asked about openings */
  var SLICE = 4;                /* ms a frame for cutting a room */
  var STEPS = 8;                /* carve steps a call takes when the shared budget
                                   has nothing left: a starved queue still opens
                                   the hole this round, and 8 steps are about a
                                   millisecond */
  var houses = new Map(), newHoles = [], material = null;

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
     one: the wall they made, with what hangs on it and the floor edge behind */
  function holes(body, pieces, rooms) {
    var rows = new Map();
    pieces.forEach(function (p) {
      var f = p.face, k = 2 - f.axis, inward = -(f.nx || f.nz);
      var box = [p.lo[0], p.hi[0], p.lo[1], p.hi[1], p.lo[2], p.hi[2]];
      /* what hangs on the wall comes down with it, and a shop's shelving */
      var hung = body.userData.premises || p.lo[1] > floorOf(body) + HUNG;
      var reach = inset(f, rooms) + (hung ? FITTING : THROUGH);
      box[k * 2] = Math.min(f.plane - inward * 0.02, f.plane + inward * reach);
      box[k * 2 + 1] = Math.max(f.plane - inward * 0.02, f.plane + inward * reach);
      var key = f.i + '/' + p.row;
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push({ face: f, box: box });
    });
    var out = [];
    rows.forEach(function (row) {
      var f = row[0].face, a = f.axis * 2, joined = [], last = null;
      row.sort(function (x, y) { return x.box[a] - y.box[a]; }).forEach(function (r) {
        if (last && r.box[a] <= last[a + 1] + 0.01) last[a + 1] = Math.max(last[a + 1], r.box[a + 1]);
        else joined.push(last = r.box);
      });
      joined.forEach(function (b) { Array.prototype.push.apply(out, besideDoor(body, f, b)); });
    });
    return out;
  }

  /* the box less the front doorway, whose frame and open leaf stay */
  function besideDoor(body, f, b) {
    var front = body.userData.plan && body.userData.plan.front;
    if (!front || f.axis || Math.abs(f.plane - front.z) >= 0.3) return [b];
    var x0 = front.x - 0.48, x1 = front.x + 0.48, top = floorOf(body) + 2.08;
    if (b[1] <= x0 || b[0] >= x1 || b[2] >= top) return [b];
    var out = [];
    if (b[0] < x0) out.push([b[0], x0, b[2], b[3], b[4], b[5]]);
    if (b[1] > x1) out.push([x1, b[1], b[2], b[3], b[4], b[5]]);
    if (b[3] > top) out.push([Math.max(b[0], x0), Math.min(b[1], x1), top, b[3], b[4], b[5]]);
    return out;
  }

  /* m from a facade to the plaster of the rooms behind it. Rooms of another
     wing lie far off or beyond the facade and do not count. */
  function inset(f, rooms) {
    var lo = f.axis ? 'x' : 'z', far = (f.nx || f.nz) > 0, best = Infinity;
    (rooms || []).forEach(function (r) {
      var d = far ? f.plane - r[lo + '1'] : r[lo + '0'] - f.plane;
      if (d > -0.01 && d < 0.45) best = Math.min(best, d);
    });
    return best < Infinity ? Math.max(0, best) : 0.2;
  }

  /* just before that plaster */
  function face(f, rooms) { return inset(f, rooms) + 0.004; }

  /* where shelving has gone, as rectangles {x0, x1, z0, z1} on the ground floor
     that no longer stop anybody; the wall itself is not among them */
  function aisles(body, boxes, rooms) {
    var size = body.userData.size, top = floorOf(body) + HUNG, out = [];
    if (!body.userData.premises) return out;
    (rooms || []).forEach(function (r) {
      boxes.forEach(function (b) {
        var x0 = Math.max(b[0], r.x0), x1 = Math.min(b[1], r.x1);
        var z0 = Math.max(b[4], r.z0), z1 = Math.min(b[5], r.z1);
        if (b[2] <= top && x1 > x0 && z1 > z0) out.push({ x0: x0, x1: x1, z0: z0, z1: z1 });
      });
    });
    return out;
  }

  function cleared(body) {
    var h = houses.get(body);
    return h ? h.aisles || [] : [];
  }

  /* the floors a lump can come to rest on, the ground floor first */
  function floorsOf(body) {
    var home = homeOf(body), out = [floorOf(body)];
    (home && home.upper || []).forEach(function (room) {
      if (room && room.userData.floorY > out[0]) out.push(room.userData.floorY);
    });
    return out;
  }

  /* The room's own wall at a spot beside a hole: its colour, null where the
     room has a window or other opening, undefined while there are no rooms to
     ask. Each wall's triangles are gathered once, the first time it is asked
     about: a ray for every spot would stall the game for seconds. */
  function asker(body, rooms) {
    var walls = new Map(), list = null;
    return {
      gather: function* (f) {
        list = list || targets(body);
        if (!walls.has(f.i)) walls.set(f.i, yield* wallGrid(body, list, f, inset(f, rooms)));
      },
      at: function (f, u, y) {
        if (!list.length) return undefined;
        return walls.get(f.i).get(Math.round(u / GRAIN) + '/' + Math.round(y / GRAIN)) || null;
      }
    };
  }

  /* the spots 'i/j', GRAIN apart, that the room's wall behind facade f covers,
     each with the colour there */
  function* wallGrid(body, list, f, depth) {
    var grid = new Map(), along = f.axis, across = 2 - f.axis, inward = -(f.nx || f.nz);
    var toBody = new THREE.Matrix4(), point = new THREE.Vector3();
    var corners = [[0, 0], [0, 0], [0, 0]];
    body.updateMatrixWorld(true);
    for (var mesh of list) {
      yield;
      var geo = bareOf(body, mesh), position = geo.attributes.position, index = geo.index;
      toBody.copy(body.matrixWorld).invert().multiply(mesh.matrixWorld);
      var count = index ? index.count : position.count;
      for (var i = 0; i < count; i += 3) {
        var k = 0;
        for (; k < 3; k++) {
          point.fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(toBody);
          if (Math.abs((point.getComponent(across) - f.plane) * inward - depth) > 0.03) break;
          corners[k][0] = point.getComponent(along) / GRAIN;
          corners[k][1] = point.y / GRAIN;
        }
        var css = k === 3 && colourOf(mesh, geo, i);
        if (css) fill(grid, corners, css);
      }
    }
    return grid;
  }

  /* a mesh as it was before anything was cut out of it or bent */
  function bareOf(body, mesh) {
    var was = RC.buildingDamage.unbent(body, mesh), done = mesh.userData.holed;
    return done && done.geo === was ? done.bare : was;
  }

  /* marks the spots inside a triangle given in spots */
  function fill(grid, t, css) {
    var a = t[0], b = t[1], c = t[2];
    var turn = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (!turn) return;
    function inside(p, q, i, j) {
      return ((q[0] - p[0]) * (j - p[1]) - (q[1] - p[1]) * (i - p[0])) * turn >= -1e-6;
    }
    var right = Math.max(a[0], b[0], c[0]), top = Math.max(a[1], b[1], c[1]);
    for (var i = Math.ceil(Math.min(a[0], b[0], c[0])); i <= right; i++) {
      for (var j = Math.ceil(Math.min(a[1], b[1], c[1])); j <= top; j++) {
        if (inside(a, b, i, j) && inside(b, c, i, j) && inside(c, a, i, j)) grid.set(i + '/' + j, css);
      }
    }
  }

  /* The colour of the triangle whose corners begin at `at`, or null where it
     has no material and so is not drawn. A mesh with one material wears it
     all over: its groups only choose what is drawn (distant-rooms.js). */
  function colourOf(mesh, geo, at) {
    var material = mesh.material;
    if (Array.isArray(material)) {
      var group = geo.groups.filter(function (g) { return at >= g.start && at < g.start + g.count; })[0];
      material = material[group && group.materialIndex || 0];
    }
    if (!material) return null;
    var colour = material.color.clone(), attribute = geo.attributes.color;
    if (attribute && material.vertexColors) {
      colour.multiply(new THREE.Color().fromBufferAttribute(attribute, geo.index ? geo.index.getX(at) : at));
    }
    return '#' + colour.getHexString();
  }

  function timber(body) {
    return RC.models.wallCourses.timber(body);
  }

  /* Cracks and fallen plaster on the wall that is left; round the holes the
     torn lining of breach-lining.js. */
  function* marks(body, pieces, hurt, gone, rooms) {
    var pos = [], col = [], c = new THREE.Color(), ask = asker(body, rooms);
    var data = body.userData, wood = timber(body), paint = data.wallColour || '#c9bba5';
    var broken = wood ? ['#b08a58', '#c4a372'] : ['#8a4632', '#9b5a41'];
    /* a shop's walls are bare paint behind its shelving, and have no paper */
    var shop = !!data.premises;
    yield* RC.models.breachLining.add({
      gather: ask.gather,
      pieces: pieces, gone: gone, rooms: rooms, floors: floorsOf(body),
      timber: wood,
      inset: function (f) { return inset(f, rooms); },
      paper: function (f, u, y) { return shop ? null : ask.at(f, u, y) || null; },
      opening: function (f, u, y) { return !shop && ask.at(f, u, y) === null; },
      skip: function (p) { return doorway(body, p); },
      tri: function (a, b, d, css, shade) {
        c.set(css).multiplyScalar(shade);
        [a, b, d].forEach(function (v) {
          pos.push(v[0], v[1], v[2]);
          col.push(c.r, c.g, c.b);
        });
      }
    });
    hurt.forEach(function (p) {
      if (doorway(body, p)) return;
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
      /* a ragged patch where the plaster has come off the wall */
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
        patch(w * 1.05, h * 1.6, 0, wood ? paint : '#c9bba5');
        patch(w * 0.8, h * 1.05, 0.002, broken[Math.floor(rnd() * 2)]);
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
    var home = homeOf(body), side = roomSideOf(body);
    var rooms = home ? home.inside && home.inside.userData.rooms : side ? [side] : undefined;
    var stamp = gone.length + '/' + hurt.length + '/' + total.toFixed(2) + (rooms ? '' : ' empty');
    if (stamp === h.stamp || (!gone.length && !hurt.length)) return;
    h.stamp = stamp;
    if (gone.length) {
      /* skin newly gone: the rooms behind the hole are wanted now */
      if (gone.some(function (p) { return !h.cut.has(p); })) newHoles.push(body);
      gone.forEach(function (p) { h.cut.add(p); });
      h.boxes = holes(body, Array.from(h.cut), rooms);
      h.key = JSON.stringify(h.boxes);
      h.aisles = aisles(body, h.boxes, rooms);
    }
    h.found = { pieces: pieces, hurt: hurt, rooms: rooms };
  }

  /* The wall's face drawn anew, a few ms a frame. The old one hangs until the
     new is ready; a blow meanwhile is drawn next, so a long push into a wall
     never starts it over and over. True while it has work. */
  function line(body, h, until) {
    if (!h.lining) {
      if (!h.found) return false;
      h.lining = marks(body, h.found.pieces, h.found.hurt, Array.from(h.cut), h.found.rooms);
      h.found = null;
    }
    var step;
    do { step = h.lining.next(); } while (!step.done && performance.now() < until);
    if (!step.done) return true;
    h.lining = null;
    if (h.marks) { h.marks.removeFromParent(); h.marks.geometry.dispose(); }
    h.marks = step.value;
    if (!h.marks) return true;
    h.marks.position.copy(body.position);
    h.marks.quaternion.copy(body.quaternion);
    body.parent.add(h.marks);
    h.marks.updateMatrixWorld(true);
    return true;
  }

  function homeOf(body) {
    return RC.homes.list.filter(function (h) { return h.shell === body; })[0];
  }

  /* a shell whose own levels carry its room side (the town workshop): the
     marker gives the room rectangle and the name its cuttable meshes share,
     so the blow is read off the same pieces and cut into its own layers */
  function roomSideOf(body) {
    return body.userData && body.userData.roomSide ? body.userData.roomSide : null;
  }

  function targets(body, cuttable) {
    var list = [];
    function take(o) { if (o.isMesh && !o.isInstancedMesh && !o.userData.edges) list.push(o); }
    var home = homeOf(body), side = roomSideOf(body);
    if (home && home.inside) home.inside.children[0].children.forEach(take);
    if (home && home.upper) home.upper.forEach(function (room) { if (room) room.traverse(take); });
    var real = RC.buildingDamage.indoors(body);
    if (real) real.children.forEach(take);
    body.children.forEach(function (o) { if (o.name === 'distant-rooms') take(o); });
    if (side) {
      var near = body.levels && body.levels[0] ? body.levels[0].object : body;
      near.traverse(function (o) {
        if (o.userData.ruin) return;
        if (cuttable && o.name.indexOf(side.inner) !== 0) return;
        take(o);
      });
    }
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

  /* What shows through the hole is what the hole boxes meet, so those
     meshes are cut first: even a queue the frame budget starves opens the
     hole this round. The plain rooms kept for houses far off come last. */
  function order(list, boxes, body) {
    var toBody = new THREE.Matrix4().copy(body.matrixWorld).invert(),
      first = [], rest = [], last = [];
    list.forEach(function (mesh) {
      if (mesh.name === 'distant-rooms') { last.push(mesh); return; }
      mesh.updateWorldMatrix(true, false);
      var geo = bareOf(body, mesh);
      if (!geo.boundingBox) geo.computeBoundingBox();
      var bb = geo.boundingBox.clone()
        .applyMatrix4(new THREE.Matrix4().copy(toBody).multiply(mesh.matrixWorld));
      var hit = boxes.some(function (b) {
        return bb.min.x <= b[1] && bb.max.x >= b[0] && bb.min.y <= b[3] && bb.max.y >= b[2] &&
          bb.min.z <= b[5] && bb.max.z >= b[4];
      });
      (hit ? first : rest).push(mesh);
    });
    return first.concat(rest, last);
  }

  /* A little a frame, so a blow never stalls the drive. */
  function cut(body, h, until) {
    var boxes = h.boxes.concat(h.gaps);
    if (!boxes.length) return false;
    var side = roomSideOf(body);
    var list = targets(body, !!side), home = homeOf(body);
    /* the light of a room is baked after it appears: cut again then */
    var key = h.key + '/' + h.gaps.length + (home && home.job ? 'unlit' : '');
    if (h.orderKey !== key || !h.order || h.order.length !== list.length) {
      h.orderKey = key;
      h.order = order(list, boxes, body);
    }
    list = h.order;
    /* the caller's time budget covers the whole list: a room of many
       thousand faces takes it all, but small ones are cut as many as it
       allows, so a furnishing of a hundred pieces is not a hundred frames */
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
      /* one step at least however late the frame is, and when the shared
         budget has nothing left for this queue, a few steps more, so a
         starved queue still opens the hole this round instead of next */
      var step, n = 0, starved = until - performance.now() < 1;
      do { step = job.cut.next(); n++; } while (!step.done &&
        (performance.now() < until || starved && n < STEPS));
      if (!step.done) return true;        /* out of time: the same mesh next frame */
      put(body, job, step.value);
      if (performance.now() >= until) return true;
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
    /* one house's wall and one house's rooms a frame, however many were hit */
    if (!houses.size) return;
    function work(until) {
      var busy = false, lining = false;
      houses.forEach(function (h, body) {
        read(body, h);
        lining = lining || line(body, h, until);
        busy = busy || cut(body, h, until);
      });
    }
    if (RC.frameBudget) RC.frameBudget.run(SLICE, work);
    else work(performance.now() + SLICE);
  }

  function floorOf(body) {
    return body.userData.floorY || body.userData.plan && body.userData.plan.floorY || 0.3;
  }

  /* A blow to this house; only those one can walk into have rooms, and the
     shells that carry their room side in their own levels. */
  function struck(body) { if (homeOf(body) || roomSideOf(body)) house(body); }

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
    newHoles = only ? newHoles.filter(function (b) { return b !== only; }) : [];
  }

  /* bodies whose wall skin newly went since last asked; asking drains the list */
  function newlyHoled() { var out = newHoles; newHoles = []; return out; }

  return { struck: struck, gap: gap, cleared: cleared, bareOf: bareOf, update: update, clear: clear,
    newlyHoled: newlyHoled };
})();
