/* Real Car — js/building-damage.js: what a crash or a blast breaks on a
 * building, from a house to the hospital, the airport's and a farm's: individual bonded wall pieces shift and fall, struck
 * windows crack and lose their glass, and the pieces fly. Each blow on the
 * same place breaks more of it.
 *
 * Heavy blows also wear down what holds the building up. Its footprint is
 * cut into bays, and its height into storeys; each length of outer wall on
 * each storey carries what is over it. A storey of a bay stands while its
 * own wall does, or while walls on both sides can span it. When it loses
 * that, it and all above come down, and what falls on a lower storey loads
 * the walls there; with most of the ground walls gone, the rest follows.
 *
 * RC.buildingDamage.covers(obj) -> true for a building it breaks
 * RC.buildingDamage.hit(obj, contact, speed, wallSpot)
 *   obj       what the car ran into (car.js's solid)
 *   contact   { x, z, nx, nz }: where, and out of the wall
 *   speed     closing speed, m/s
 *   wallSpot  unused, retained for older callers
 *   painted   () -> the window painted on a house front there, or null
 * RC.buildingDamage.porch(home, contact, speed) the same for a porch
 * RC.buildingDamage.blast(point, radius, joules, sees, only) an explosion at a world
 *   point wears every wall within radius (measured in all three directions),
 *   less the further off; returns how many buildings it reached.
 *   sees(building, nearestPoint) may leave one out: blast-effects.js
 *   only, a list of buildings, looks at those and no others
 * RC.buildingDamage.exposed(entry, point, radius, sees) whether such a blast
 *   gets at that building of the registry
 * RC.buildingDamage.update(dt)     what is falling
 * RC.buildingDamage.fallen(obj)    true once any of it has come down
 * RC.buildingDamage.furnished(obj) true once such a ruin shows its real rooms
 * RC.buildingDamage.storeysAt(obj, x, z)  storeys standing there, or null
 * RC.buildingDamage.fallenAt(obj, x, z)  has the bay at (or next to) there
 * RC.buildingDamage.sightHoles(obj) every hole one may see through, or null
 *                                  while nobody can tell
 * RC.buildingDamage.openings(obj) null while every wall holds, else where
 *                                  one can walk through, for homes.js
 * RC.buildingDamage.follow(obj, part)  swings a ruin's real rooms along
 * RC.buildingDamage.footprint(obj) null while whole, else what still stands
 *   and the large rubble, as [{ x, z, hx, hz }] in the building's own frame
 * RC.buildingDamage.columns(obj)   its inner columns as they are now
 * RC.buildingDamage.column(obj, i, joules)  one of them is driven into
 * RC.buildingDamage.clear() puts everything back.
 * RC.buildingDamage.restore(building) puts that one back; false if whole.
 * RC.buildingDamage.revision(building) changes with every ruin and repair.
 * RC.buildingDamage.busy(building)   is something of it still coming down?
 * RC.buildingDamage.version()      changes whenever a footprint does
 * RC.buildingDamage.surface(x, z)  the height of what one can stand on there
 *   among a ruin's settled roof and floors, or null
 * On window: 'rc:structure-damaged' { body, level, x0, x1, z0, z1 } as a
 *   length of outer wall gives, 'rc:structure-removed' { body, level, bays }
 *   as these bays come down from that storey up (all in the building's own
 *   frame), and 'rc:structure-restored' after clear() ({}) and after
 *   restore() ({ body, revision }). */
window.RC = window.RC || {};
RC.buildingDamage = (function () {
  'use strict';

  var COVERED = { house: 1, home: 1, shop: 1, 'cash-and-carry': 1, 'garage-wall': 1, bank: 1,
    blueHouse: 1, station: 1, clinic: 1, hospital: 1, 'airport-terminal': 1, airportHangar: 1, 'control-tower': 1,
    barn: 1, silo: 1, outbuilding: 1 };
  /* without a house's furniture inside, and a deeper heap */
  var LARGE = { hospital: 1, 'airport-terminal': 1, airportHangar: 1, 'control-tower': 1 };
  /* one room to the roof: no floors to lay bare */
  var HOLLOW = { airportHangar: 1, barn: 1, silo: 1, outbuilding: 1 };
  /* brick and stone between the windows, not a glass front */
  var SOLID = { bank: 1, home: 1, house: 1, blueHouse: 1, station: 1, clinic: 1, hospital: 1,
    'airport-terminal': 1, airportHangar: 1, 'control-tower': 1, barn: 1, silo: 1, outbuilding: 1 };
  var PATCH_SPEED = 4;          /* m/s: below, the wall holds */
  var BRICK_REACH = 9;          /* m from a blast that its bricks still give */
  var panes = [], rails = [];
  var panesOfBody = new Map();   /* body -> its broken panes, for paneAt */
  var RAIL_SPEED = 5;           /* m/s: below, a porch railing holds */

  /* The porch railings of js/models/buildings.js, a section from post to
     post: [x0, z0, x1, z1] in the house's own frame. */
  function railings(home) {
    var plan = home.userData.plan, x = plan.front.x, z = plan.front.z;
    switch (home.userData.kind) {
      case 'cottage':
        return [[x - 1.2, z + 0.1, x - 1.2, z + 1.4], [x + 1.2, z + 0.1, x + 1.2, z + 1.4]];
      case 'bungalow':
        return [[-4.7, z + 1.65, -2.5, z + 1.65], [2.5, z + 1.65, 4.7, z + 1.65]];
      case 'farmhouse':
        return [[1.6, 3.95, 3.6, 3.95], [3.8, 3.95, 5.9, 3.95], [5.95, 2.2, 5.95, 3.85]];
    }
    return [];
  }

  /* The railing is merged into the house: fold its triangles away, in a
     copy of the geometry, so that clear() can put the old one back. */
  /* Fold away the triangles of a home that lie wholly in the box [x0, x1,
     y0, y1, z0, z1] of its own frame; clear() puts them back. Returns null
     if there were none, else { meshes: copies of what went from the near
     model, as { geometry, material, bottom, top } in that frame }. */
  function fold(home, section, box) {
    home.updateWorldMatrix(true, true);
    var toHome = new THREE.Matrix4().copy(home.matrixWorld).invert();
    var near = home.isLOD && home.levels.length ? home.levels[0].object : home;
    var v = new THREE.Vector3(), m = new THREE.Matrix4(), meshes = [], taken = false;
    home.traverse(function (o) {
      if (!o.isMesh || o.userData.weaponEffect) return;
      var pos = o.geometry.attributes.position, index = o.geometry.index;
      var count = index ? index.count : pos.count, inside = [], found = [];
      m.multiplyMatrices(toHome, o.matrixWorld);
      for (var i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m);
        inside[i] = v.x > box[0] && v.x < box[1] && v.y > box[2] && v.y < box[3] &&
          v.z > box[4] && v.z < box[5];
      }
      function corner(k) { return index ? index.getX(k) : k; }
      for (var t = 0; t + 2 < count; t += 3) {
        var a = corner(t), b = corner(t + 1), c = corner(t + 2);
        /* one folded before has no area left */
        if (a !== b && inside[a] && inside[b] && inside[c]) found.push(t);
      }
      if (!found.length) return;
      for (var p = o; p && p !== near; p = p.parent);
      if (p) {
        var groups = Array.isArray(o.material) ? o.geometry.groups : [null];
        groups.forEach(function (g) {
          var mine = found.filter(function (t) { return !g || t >= g.start && t < g.start + g.count; });
          if (mine.length) meshes.push(copy(o, m, mine, corner, g ? o.material[g.materialIndex] : o.material));
        });
      }
      var geo = o.geometry.clone();
      found.forEach(function (t) {
        for (var k = 1; k < 3; k++) {
          if (index) geo.index.setX(t + k, geo.index.getX(t));
          else {
            geo.attributes.position.setXYZ(t + k, geo.attributes.position.getX(t),
              geo.attributes.position.getY(t), geo.attributes.position.getZ(t));
          }
        }
      });
      rails.push({ home: home, section: section, mesh: o, was: o.geometry });
      o.geometry = geo;
      taken = true;
    });
    return taken ? { meshes: meshes } : null;
  }

  function copy(o, matrix, found, corner, material) {
    var geo = new THREE.BufferGeometry(), source = o.geometry.attributes;
    Object.keys(source).forEach(function (name) {
      var from = source[name], size = from.itemSize;
      var out = new from.array.constructor(found.length * 3 * size), n = 0;
      found.forEach(function (t) {
        for (var k = 0; k < 3; k++) {
          var at = corner(t + k);
          for (var c = 0; c < size; c++) out[n++] = from.array[at * size + c];
        }
      });
      geo.setAttribute(name, new THREE.BufferAttribute(out, size, from.normalized));
    });
    geo.applyMatrix4(matrix);
    /* cut from a tinted mesh, it lies or turns in the open: the colours as painted */
    if (o.userData.undersideTint) RC.models.buildings.paintedColours(geo);
    geo.computeBoundingBox();
    return { geometry: geo, material: material,
      bottom: geo.boundingBox.min.y, top: geo.boundingBox.max.y };
  }

  function takeRailing(home, seg, section) {
    var floor = home.userData.floorY;
    /* floorY + 0.12 to + 0.93 is rails and bars; posts reach beyond */
    var got = fold(home, section, [Math.min(seg[0], seg[2]) - 0.05, Math.max(seg[0], seg[2]) + 0.05,
      floor + 0.08, floor + 0.96, Math.min(seg[1], seg[3]) - 0.05, Math.max(seg[1], seg[3]) + 0.05]);
    if (got) got.meshes.forEach(function (m) { m.geometry.dispose(); });
    return !!got;
  }

  function railingGone(home, section) {
    return rails.some(function (r) { return r.home === home && r.section === section; });
  }

  /* Break the railing sections the blow lands on; true if any went. */
  function strikeRailings(home, contact, speed) {
    if (home.name !== 'home' || !home.userData.plan || speed < RAIL_SPEED) return false;
    home.updateWorldMatrix(true, false);
    var at = home.worldToLocal(new THREE.Vector3(contact.x, 0, contact.z));
    var broke = false;
    railings(home).forEach(function (seg, section) {
      var dx = seg[2] - seg[0], dz = seg[3] - seg[1];
      var t = Math.max(0, Math.min(1, ((at.x - seg[0]) * dx + (at.z - seg[1]) * dz) / (dx * dx + dz * dz)));
      if (Math.hypot(at.x - seg[0] - dx * t, at.z - seg[1] - dz * t) > 1.2) return;
      if (railingGone(home, section) || !takeRailing(home, seg, section)) return;
      broke = true;
      if (RC.impactDebris) {
        var mid = home.localToWorld(new THREE.Vector3(seg[0] + dx * t, 0, seg[1] + dz * t));
        mid.y = RC.car.groundHeight(mid.x, mid.z) + 0.6;
        RC.impactDebris.emit('timber', mid, { x: contact.nx, y: 0, z: contact.nz }, speed);
      }
    });
    return broke;
  }

  /* A blow on the porch, short of the wall: the railing, or the brick of
     the pier it stands between. */
  function hurt(body) {
    if (!RC.buildingRestoration) return;
    damaged.add(body);
    RC.buildingRestoration.touch(body);
  }

  function porch(home, contact, speed, mass) {
    if (speed >= PATCH_SPEED) hurt(home);
    straight(home, function () { porchBlow(home, contact, speed, mass); });
  }

  function porchBlow(home, contact, speed, mass) {
    strain(home, contact, 0.5 * (mass || 1400) * speed * speed);
    if (strikeRailings(home, contact, speed) || !RC.impactDebris || speed < PATCH_SPEED) return;
    var point = { x: contact.x, y: RC.car.groundHeight(contact.x, contact.z) + 0.55, z: contact.z };
    RC.impactDebris.emit(home.userData.kind === 'bungalow' ? 'masonry' : 'timber', point,
      { x: contact.nx, y: 0, z: contact.nz }, speed);
  }


  function covers(obj) { return !!obj && !!COVERED[obj.name]; }

  /* The garage is stopped by its walls; its windows belong to the whole. */
  function buildingOf(obj) {
    if (obj.name === 'garage-wall') return obj.parent.parent;
    return obj.parent && obj.parent.isLOD ? obj.parent : obj;
  }

  /* The windows of a building, in its own frame: middle, out, size, and
     whether one sees through it. Those of js/models/ as built. */
  function windowsOf(obj) {
    var list = [];
    function add(x, y, z, nx, nz, w, h, clear) {
      list.push({ x: x, y: y, z: z, nx: nx, nz: nz, w: w, h: h, clear: clear });
    }
    if (obj.name === 'home' && obj.userData.plan) {
      var plan = obj.userData.plan, floor = obj.userData.floorY;
      plan.windows.forEach(function (win) {
        var side = plan.outline.some(function (c, i, all) {
          var e = all[(i + 1) % all.length];
          return c[0] === win[0] && e[0] === win[0];
        });
        var nx = side ? Math.sign(win[0]) : 0, nz = side ? 0 : Math.sign(win[1]);
        add(win[0] - nx * 0.05, floor + win[4] + win[3] / 2, win[1] - nz * 0.05, nx, nz, win[2], win[3], true);
      });
    } else if (obj.name === 'cash-and-carry') {
      add(-1.23, 1.74, 4.39, 0, 1, 5.9, 2.12, true);
      add(5.39, 1.74, -0.3, 1, 0, 4.9, 2.12, true);
    } else if (obj.name === 'bank') {
      add(-4.1, 2, 5.35, 0, 1, 3.8, 2.4, true);
      add(4.1, 2, 5.35, 0, 1, 3.8, 2.4, true);
    } else if (obj.name === 'town-garage') {
      add(-8.4, 1.75, 4.88, 0, 1, 2.16, 1.86, true);
    } else if (obj.name === 'shop' && obj.userData.size.x === 30) {
      /* the showroom's front, but for its sliding doors in the middle */
      for (var i = -5; i <= 5; i++) if (i) add(i * 2.7, 2.43, 5.93, 0, 1, 2.6, 4.45, true);
    } else if (obj.name === 'shop' && !obj.userData.frontage) {
      /* the corner shop's shopfront window, on the +z face of its frame */
      add(-2.2, 2.1, 6.2, 0, 1, 5, 2.2);
    } else if (obj.userData.frontage) {
      /* real glass all round: it breaks clear, the room behind in sight */
      return pictured(obj).map(function (w) { return Object.assign({ clear: true }, w); });
    }
    /* a crash finds the painted windows of house and shop fronts by ray */
    if (/^(blueHouse|station|clinic|hospital|airport-terminal|airportHangar|control-tower)$/.test(obj.name)) {
      var made = RC.models.landmarkDamage;
      return list.concat(made ? made.windows(obj.name) : [], pictured(obj));
    }
    return list;
  }

  var seen = new WeakMap();     /* building -> the windows its walls only picture */

  /* Read off the whole building, so ask before anything of it is broken. A
     house has its glass in one mesh, six corners to a pane; the others tile a
     picture over a box, one window to each half of it either way. */
  function pictured(body) {
    var list = seen.get(body);
    if (list) return list;
    list = [];
    var level = body.levels ? body.levels[0].object : body;
    if (body.name === 'home' || !level.traverse) return list;   /* a home has a plan */
    level.traverse(function (mesh) {
      var glass = mesh.name === 'window-glass', many = Array.isArray(mesh.material);
      if (!mesh.isMesh || !(glass || many)) return;
      var to = new THREE.Matrix4();
      for (var o = mesh; o !== level; o = o.parent) {
        o.updateMatrix();
        to.premultiply(o.matrix);
      }
      var geo = mesh.geometry, index = geo.index;
      var total = index ? index.count : geo.attributes.position.count;
      function corner(i) {
        var n = index ? index.getX(i) : i;
        return { at: new THREE.Vector3().fromBufferAttribute(geo.attributes.position, n).applyMatrix4(to),
          u: geo.attributes.uv.getX(n), v: geo.attributes.uv.getY(n) };
      }
      function facing(c) {
        return c[1].at.clone().sub(c[0].at).cross(c[2].at.clone().sub(c[0].at)).normalize();
      }
      function span(corners, n) {
        var box = new THREE.Box3().setFromPoints(corners.map(function (c) { return c.at; }));
        var mid = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
        return { x: mid.x, y: mid.y, z: mid.z, nx: Math.round(n.x), nz: Math.round(n.z),
          w: Math.abs(n.x) > 0.5 ? size.z : size.x, h: size.y };
      }
      if (glass) {
        for (var i = 0; i + 5 < total; i += 6) {
          var six = [0, 1, 2, 3, 4, 5].map(function (k) { return corner(i + k); });
          var out = facing(six);
          if (Math.abs(out.y) < 0.5) list.push(span(six, out));
        }
        return;
      }
      geo.groups.forEach(function (group) {
        var map = mesh.material[group.materialIndex].map;
        if (!map || map.wrapS !== THREE.RepeatWrapping) return;
        var faces = {};
        for (var i = group.start; i < group.start + group.count; i += 3) {
          var three = [corner(i), corner(i + 1), corner(i + 2)], out = facing(three);
          var key = Math.round(out.x) + '/' + Math.round(out.z);
          if (Math.abs(out.y) > 0.5) continue;
          faces[key] = faces[key] || { out: out, corners: [] };
          faces[key].corners.push.apply(faces[key].corners, three);
        }
        Object.keys(faces).forEach(function (key) {
          var face = span(faces[key].corners, faces[key].out);
          var across = Math.round(map.repeat.x * 2), up = Math.round(map.repeat.y * 2);
          var wide = face.w / across, tall = face.h / up;
          for (var i = 0; i < across; i++) {
            for (var j = 0; j < up; j++) {
              var along = (i + 0.5) * wide - face.w / 2;
              list.push({ x: face.x + face.nz * along, y: face.y - face.h / 2 + (j + 0.53125) * tall,
                z: face.z - face.nx * along, nx: face.nx, nz: face.nz, w: wide / 2, h: tall * 0.5625 });
            }
          }
        });
      });
    });
    seen.set(body, list);
    return list;
  }

  /* Whether a window stood where a plane has torn the wall away. */
  function tornOut(body, at) {
    var f = frames.get(body);
    if (!f || !f.gutted) return false;
    var p = body.worldToLocal(at.clone());
    return f.gutted.some(function (room) {
      return Math.abs(p.y - room.position.y) < 2.4 &&
        Math.hypot(p.x - room.position.x, p.z - room.position.z) < room.userData.half + 0.5;
    });
  }

  /* The broken pane over the window at center, made at its first blow. */
  function paneAt(body, center, normal, w, h, clear) {
    /* only this body's panes are in the running: a blast that breaks a
       hundred windows must not scan every pane in the town for each */
    var list = panesOfBody.get(body);
    if (!list) { list = []; panesOfBody.set(body, list); }
    var pane = null;
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (Math.hypot(p.at.x - center.x, p.at.z - center.z) < w / 2 &&
          Math.abs(p.at.y - center.y) < h / 2) { pane = p; break; }
    }
    if (!pane) {
      /* create() keeps the center vector for its hit closure, so it gets
         its own copy, not a caller's reusable temp */
      var mesh = RC.models.brokenPane.create({ center: center.clone(), normal: normal,
        width: w, height: h, clear: clear });
      mesh.visible = !tornOut(body, center);   /* its glass left with the wall */
      RC.core.scene.add(mesh);
      pane = { body: body, at: center.clone(), w: w, mesh: mesh, gone: 0,
        along: new THREE.Vector3(normal.z, 0, -normal.x) };
      panes.push(pane);
      list.push(pane);
    }
    return pane;
  }

  /* The fittings' glass loses the very section that was struck, once the
     pane has lost any: a crack leaves it in its frame. */
  function openFittings(body, win, pane) {
    var fit = fittingsOf(body);
    if (fit && fit.struck) fit.struck(body, win, pane.gone);
  }

  /* What is left of that section hangs in an opening that is seen through:
     a window marked clear, or glass a fittings module owns. */
  function seenThrough(body, win) {
    var fit = fittingsOf(body);
    return !!(win.clear || fit && fit.panes(body).length);
  }

  /* An explosion takes the glass of every window that faces it within reach,
     on any side and storey. */
  function shatter(body, point, radius) {
    body.updateWorldMatrix(true, false);
    var turn = new THREE.Quaternion().setFromRotationMatrix(body.matrixWorld);
    var list = windowsOf(body);
    if (body.name === 'house' || body.name === 'shop' && !body.userData.frontage) list = list.concat(pictured(body));
    list.forEach(function (win) {
      var center = body.localToWorld(new THREE.Vector3(win.x, win.y, win.z));
      var normal = new THREE.Vector3(win.nx, 0, win.nz).applyQuaternion(turn);
      var to = new THREE.Vector3(point.x, point.y, point.z).sub(center);
      var d = to.length();
      if (d >= radius || to.dot(normal) <= 0 || bayDown(body, center.x, center.z)) return;
      var clear = seenThrough(body, win) || body.name === 'house' && !!body.userData.plan;
      var pane = paneAt(body, center, normal, win.w, win.h, clear);
      /* near, only teeth stay in the frame; far off, a hole */
      pane.gone = pane.mesh.userData.hit(center, 20,
        Math.min(win.w, win.h) * (d < radius * 0.6 ? 0.55 : 1 - d / radius));
      openFittings(body, win, pane);
    });
    /* the fittings' glass is cut once per mesh, not once per pane */
    if (RC.models.paneFittings && RC.models.paneFittings.flush) RC.models.paneFittings.flush();
  }

  /* Crack or break the windows the blow lands on. */
  function strikeWindows(obj, contact, speed) {
    var body = buildingOf(obj);
    body.updateWorldMatrix(true, false);
    var turn = new THREE.Quaternion().setFromRotationMatrix(body.matrixWorld);
    var at = body.worldToLocal(new THREE.Vector3(contact.x, 0, contact.z));
    var out = new THREE.Vector3(contact.nx, 0, contact.nz).applyQuaternion(turn.clone().invert());
    var struck = null;
    windowsOf(body).forEach(function (win) {
      if (out.x * win.nx + out.z * win.nz < 0.7) return;
      var depth = (at.x - win.x) * win.nx + (at.z - win.z) * win.nz;
      var along = (at.x - win.x) * win.nz - (at.z - win.z) * win.nx;
      var low = win.y - win.h / 2;
      /* the car is wider than the one point of contact */
      if (Math.abs(depth) > 1.3 || Math.abs(along) > win.w / 2 + 0.5 || low > 1.6) return;   /* up to a car's roof */
      var pane = paneAt(body, body.localToWorld(new THREE.Vector3(win.x, win.y, win.z)),
        new THREE.Vector3(win.nx, 0, win.nz).applyQuaternion(turn), win.w, win.h, seenThrough(body, win));
      var u = Math.max(-win.w / 2 + 0.1, Math.min(win.w / 2 - 0.1, along));
      var point = body.localToWorld(new THREE.Vector3(win.x + win.nz * u,
        Math.max(low + 0.2, 0.85), win.z - win.nx * u));
      pane.gone = pane.mesh.userData.hit(point, speed);
      openFittings(body, win, pane);
      struck = { point: point, normal: new THREE.Vector3(win.nx, 0, win.nz).applyQuaternion(turn),
        gone: pane.gone, below: null };
      if (body.name === 'home' && low > 0.8) {
        /* under a house window the wall is solid up to the sill */
        var face = body.localToWorld(new THREE.Vector3(win.x + win.nx * 0.05 + win.nz * u,
          0, win.z + win.nz * 0.05 - win.nx * u));
        var w = Math.min(1.4, win.w);
        struck.below = { x: face.x + struck.normal.x * 0.03, y: low - 0.05 - w / 4,
          z: face.z + struck.normal.z * 0.03, nx: struck.normal.x, nz: struck.normal.z, w: w, h: w / 2 };
      }
    });
    if (RC.models.paneFittings && RC.models.paneFittings.flush) RC.models.paneFittings.flush();
    return struck;
  }

  /* A house front's windows are only painted: a pane goes where one is
     struck, and the wall under it is solid. */
  function strikePainted(obj, speed, found) {
    var normal = new THREE.Vector3(found.nx, 0, found.nz);
    var center = new THREE.Vector3(found.x + found.nx * 0.015, found.y, found.z + found.nz * 0.015);
    var pane = paneAt(obj, center, normal, found.w, found.h, obj.name === 'house' && !!obj.userData.plan);
    var low = found.y - found.h / 2, floor = obj.getWorldPosition(new THREE.Vector3()).y;
    var point = new THREE.Vector3(found.x, low + 0.2, found.z);
    pane.gone = pane.mesh.userData.hit(point, speed);
    var h = low - floor - 0.33;
    return { point: point, normal: normal, gone: pane.gone, below: h < 0.25 ? null :
      { x: found.x + found.nx * 0.03, y: floor + 0.3 + h / 2, z: found.z + found.nz * 0.03,
        nx: found.nx, nz: found.nz, w: Math.min(1.6, found.w), h: h } };
  }

  function remove(mesh) {
    if (mesh.parent) mesh.parent.remove(mesh);
    if (mesh.userData.dispose) mesh.userData.dispose();
    else mesh.geometry.dispose();
  }

  function prepare(body) {
    if (COVERED[body.name] || body.name === 'town-garage') {
      if (RC.buildingRegistry) RC.buildingRegistry.clear();
      RC.models.fracturedWall.register(body, isTimber(body));
    }
  }

  function wallChanged(body, mesh, geo) {
    // A repeated impact invalidates any bend made from the old index.
    fines.delete(geo);
    var f = frames.get(body), rec = f && f.kept.get(mesh);
    if (!rec) return;
    if (!f.sag) return drop(f, mesh);
    /* the old bent copy stays up until one of the struck wall is ready */
    rec.stale = true;
    if (f.todo[f.todo.length - 1] === mesh) f.bending = null;
    else f.todo.push(mesh);
  }

  function breakWall(obj, contact, speed) {
    var body = buildingOf(obj);
    return RC.models.fracturedWall.strike(body, contact, speed, isTimber(body));
  }

  var ROUND = { 'control-tower': 1, silo: 1 };
  /* concrete frame and floors: the large buildings with storeys in them */
  function framed(body) { return !!LARGE[body.name] && !HOLLOW[body.name]; }
  function isTimber(body) {
    return RC.models.wallCourses.timber(body);
  }

  /* for whoever owns what stands inside or against a building */
  function tell(type, detail) {
    if (window.dispatchEvent && window.CustomEvent) window.dispatchEvent(new window.CustomEvent(type, { detail: detail }));
  }

  /* vehicle-breach.js: a car takes a stretch of a timber wall with it. rect
     and velocity: the hole in the house's frame, the car's in the world. */
  function breach(body, rect, contact, velocity) {
    var speed = Math.hypot(velocity.x, velocity.z);
    hurt(body);
    pictured(body);
    var glass = strikeWindows(body, contact, speed);
    strikeRailings(body, contact, speed);
    RC.models.fracturedWall.punch(body, rect, velocity, speed);
    /* the frames, bars and sills in the hole go too */
    var broke = RC.buildingParts ? RC.buildingParts.hit(body, rect) : { boxes: [], debris: [] };
    if (broke.boxes.length) {
      var f = frameOf(body);
      f.notches = (f.notches || []).concat(broke.boxes);
    }
    /* and the members of a house that the car went through */
    var floor = body.userData.floorY || 0;
    var through = [rect.x0, rect.x1, floor, floor + DOOR.h, rect.z0, rect.z1];
    var struck = frameOf(body);
    if (structureOf(struck)) {
      through.struck = true;
      (struck.notches || (struck.notches = [])).push(through);
      wreck(struck, through, Infinity,      /* what was driven through goes */
        new THREE.Vector3(velocity.x, 0, velocity.z).multiplyScalar(0.5));
    }
    if (!RC.impactDebris) return;
    var point = { x: contact.x, y: RC.car.groundHeight(contact.x, contact.z) + 0.55, z: contact.z };
    var normal = { x: contact.nx, y: 0, z: contact.nz };
    /* what the broken parts are made of; the struck panes' glass is theirs */
    var kinds = broke.debris.length ? broke.debris : [isTimber(body) ? 'timber' : 'masonry'];
    var panes = glass && glass.gone > 0;
    kinds.forEach(function (kind) {
      if (kind !== 'glass' || !panes) RC.impactDebris.emit(kind, point, normal, speed);
    });
    if (panes) RC.impactDebris.emit('glass', glass.point, glass.normal, speed);
  }

  /* ---- what holds it up ---- */

  var BAY = 3.6;                /* m, about the width of one bay */
  var PANEL = 5;                /* m, about the widest panel a clear span is cut into */
  var STREET_FLOOR = 0.28;      /* m, as models/interiors.js stands a street house */
  var SHRUG = 30000;            /* J a wall takes without harm */
  /* kg on a square metre, of a building that has not said what it is made
     of (building-parts.js) */
  var ROOF_LOAD = 135, FLOOR_LOAD = 315, WALL_LOAD = 145;
  var HOLE = { wide: 1.1, high: 0.8, in: 0.45, out: 1.2 };   /* m from its middle */
  var BANDS = 3;                /* of the wall of a building without floors */
  var POST_SHARE = 0.21;        /* of an impulse, what reaches a sound pier */
  var TIMBER_HOLDS = 170000, BRICK_HOLDS = 250000, LARGE_HOLDS = 330000;
  var WALL = 0.2;               /* m, half the thickness of a standing wall */
  var NEARBY = 2;               /* m, walls this close to a blast indoors all give */
  var SKIRT = 0.35;             /* m: ground slabs and drives stay */
  var SOUND = 1.5;              /* the same for any other building, at least */
  var SPARE = 3;                /* times what it carries whole, a wall can */
  var BENDS = 0.32;             /* of what a wall can carry, before it bends */
  var STUDS = 2.5;              /* m/s: below, a wall between rooms holds */
  var GAP = 1.2;                /* m each way from the blow that it gives */
  var frames = new Map();       /* building -> its bays and walls */
  var falling = [];
  var changes = 0;              /* counts collapses and repairs */
  var ruins = [];               /* frames with something down */
  var damaged = new Set();      /* buildings harmed and not yet restored */
  var CLIMB = 0.65;             /* m: what stands higher is not walked on */
  var CELL = 0.2;               /* m, fineness of the ground over a ruin */
  var rubbleMaterial = null;
  var SIDES = [['x0', -1, 0], ['x1', 1, 0], ['z0', 0, -1], ['z1', 0, 1]];

  function inside(outline, x, z) {
    var odd = false;
    for (var i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      var a = outline[i], b = outline[j];
      if ((a[1] > z) !== (b[1] > z) && x < a[0] + (z - a[1]) / (b[1] - a[1]) * (b[0] - a[0])) odd = !odd;
    }
    return odd;
  }

  function frameOf(body) {
    var f = frames.get(body);
    if (f) return f;
    var plan = body.userData.plan, size = body.userData.size;
    /* the generator's own frame, when it registered one
       (js/models/civic-structure.js, js/models/airfield-structure.js):
       actual floor elevations, footprint and column lines, not guesses */
    var structure = body.userData.structure || null;
    function extents(points, k) {
      var lo = Infinity, hi = -Infinity;
      points.forEach(function (p) { lo = Math.min(lo, p[k]); hi = Math.max(hi, p[k]); });
      return [lo, hi];
    }
    var xs = structure && structure.outline ? extents(structure.outline, 0) :
      plan ? plan.outline.map(function (c) { return c[0]; }) : [-size.x / 2, size.x / 2];
    var zs = structure && structure.outline ? extents(structure.outline, 1) :
      plan ? plan.outline.map(function (c) { return c[1]; }) : [-size.z / 2, size.z / 2];
    // A recessed facade and its projecting wing need distinct support
    // lines. Keep every turn of the outline when dividing long spans.
    function divisions(values, limit) {
      var ends = Array.from(new Set(values)).sort(function (a, b) { return a - b; });
      var list = [ends[0]];
      for (var n = 1; n < ends.length; n++) {
        var start = ends[n - 1], span = ends[n] - start;
        var parts = Math.max(ends.length === 2 ? 2 : 1, Math.min(limit, Math.round(span / BAY)));
        for (var k = 1; k < parts; k++) list.push(start + k * span / parts);
        list.push(ends[n]);
      }
      return list;
    }
    /* the registered column lines stay grid lines - a bay spans between the
       columns that really carry it - but a clear span wider than four
       default bays is cut into panels of about PANEL metres, so one local
       hit cannot take a whole side: the hangar's 25 m front was one slab */
    function registered(lines, limit) {
      var ends = Array.from(new Set(lines)).sort(function (a, b) { return a - b; });
      var list = [ends[0]];
      for (var n = 1; n < ends.length; n++) {
        var start = ends[n - 1], span = ends[n] - start;
        var parts = span > 4 * BAY ? Math.max(2, Math.min(limit, Math.round(span / PANEL))) : 1;
        for (var k = 1; k < parts; k++) list.push(start + k * span / parts);
        list.push(ends[n]);
      }
      return list;
    }
    var high = body.name === 'hospital';     /* 60 by 50 m, six floors of 4 m */
    var xLines = structure && structure.columns ? registered(structure.columns.x, high ? 8 : 6) : divisions(xs, high ? 8 : 6);
    var zLines = structure && structure.columns ? registered(structure.columns.z, high ? 6 : 4) : divisions(zs, high ? 6 : 4);
    /* the stair and lift core, when the generator registered one */
    var core = structure && structure.core;
    var holds = isTimber(body) ? TIMBER_HOLDS :
      body.name === 'home' || body.name === 'house' || body.name === 'blueHouse' ? BRICK_HOLDS : LARGE_HOLDS;
    /* up to the eaves: the roof makes the rest of the height */
    body.updateWorldMatrix(true, true);     /* size.height is what stops cars, not what is drawn */
    var drawn = new THREE.Box3().setFromObject(body).max.y - body.getWorldPosition(new THREE.Vector3()).y;
    var tall = body.userData.wallHeight ? body.userData.floorY + body.userData.wallHeight : drawn - 2.2;
    var storeys = body.userData.storeys || Math.max(1, Math.round(tall / (high ? 4 : 3)));
    var rise = high ? 4 : 2.7;               /* the hospital's floors are 4 m apart */
    if (!body.userData.storeys && structure && structure.floors && structure.floors.length > 2) {
      /* the actual slab elevations, not a guess from the drawn height - only
         when real floors stand between the ground and the top; a record of
         just [0, top] has none, and its walls give in bands like any
         building without floors */
      storeys = Math.max(1, Math.min(8, structure.floors.length - 1));
      tall = structure.top != null ? structure.top : structure.floors[structure.floors.length - 1];
      rise = structure.rise || tall / storeys;
    }
    /* no floors to count: its walls give in bands */
    if (HOLLOW[body.name]) storeys = Math.min(BANDS, storeys);
    var loads = RC.buildingParts && RC.buildingParts.loads(body);
    f = { body: body, loads: loads || { floor: FLOOR_LOAD, wall: WALL_LOAD * tall / storeys },
      bays: [], walls: [], columns: [], grid: {}, down: 0, wait: 0, saved: [], ruin: null, pieces: [],
      storeys: storeys, storey: tall / storeys, rise: rise, kept: new Map(), todo: [], served: 0 };
    for (var i = 0; i + 1 < xLines.length; i++) {
      for (var j = 0; j + 1 < zLines.length; j++) {
        var bay = { i: i, j: j, x0: xLines[i], x1: xLines[i + 1],
          z0: zLines[j], z1: zLines[j + 1], fallen: false, walls: {}, upper: [], roof: null,
          top: storeys,      /* storeys still standing */
          /* the core spans to whichever side still stands, not just across */
          coreBay: !!(core && (xLines[i] + xLines[i + 1]) / 2 > core.x0 && (xLines[i] + xLines[i + 1]) / 2 < core.x1 &&
            (zLines[j] + zLines[j + 1]) / 2 > core.z0 && (zLines[j] + zLines[j + 1]) / 2 < core.z1) };
        if (plan && !inside(plan.outline, (bay.x0 + bay.x1) / 2, (bay.z0 + bay.z1) / 2)) continue;
        f.bays.push(bay);
        f.grid[i + ',' + j] = bay;
      }
    }
    f.bays.forEach(function (bay) {
      SIDES.forEach(function (side) {
        if (next(f, bay, side)) return;
        var alongZ = side[1] !== 0, at = bay[side[0]];
        for (var level = 0; level < storeys; level++) {
          var wall = { bay: bay, level: level, side: side[0], nx: side[1], nz: side[2], taken: 0, holds: holds,
            ax: alongZ ? at : bay.x0, az: alongZ ? bay.z0 : at,
            bx: alongZ ? at : bay.x1, bz: alongZ ? bay.z1 : at, broken: false };
          if (level) (bay.upper[level - 1] = bay.upper[level - 1] || {})[side[0]] = wall;
          else bay.walls[side[0]] = wall;
          f.walls.push(wall);
        }
      });
    });
    if (framed(body) && structure && structure.columns) addColumns(f, structure.columns);
    /* only two column lines along an axis: one clear span between them,
       and the panels it is cut into stand on nothing of their own */
    f.span = structure && structure.columns &&
      ['x', 'z'].filter(function (axis) { return structure.columns[axis].length === 2; })[0];
    /* what each support carries while all stands, which it was built for */
    shed(f);
    f.walls.concat(f.columns).forEach(function (w) { w.rest = w.force; });
    shed(f);
    f.walls.forEach(function (w) { w.asBuilt = w.stress || 0; });
    frames.set(body, f);
    return f;
  }

  /* The inner columns of a framed building: one a storey where its column
     lines cross, each bearing the bays that meet there. The outer lines are
     its walls' piers. */
  function addColumns(f, lines) {
    function inner(values) {
      return values.slice().sort(function (a, b) { return a - b; }).slice(1, -1);
    }
    inner(lines.x).forEach(function (x) {
      inner(lines.z).forEach(function (z) {
        var bays = f.bays.filter(function (b) { return (b.x0 === x || b.x1 === x) && (b.z0 === z || b.z1 === z); });
        var below = null;
        for (var level = 0; bays.length && level < f.storeys; level++) {
          var column = { x: x, z: z, level: level, below: below, bays: bays, taken: 0, holds: LARGE_HOLDS,
            broken: false };
          f.columns.push(column);
          bays.forEach(function (b) {
            var at = b.columns || (b.columns = []);
            (at[level] || (at[level] = [])).push(column);
          });
          below = column;
        }
      });
    });
  }

  function columnsAt(bay, level) { return bay.columns && bay.columns[level] || []; }

  /* a column stands on the ones under it, down to the ground */
  function upright(c) {
    for (var at = c; at; at = at.below) if (at.broken) return false;
    return c.bays.some(function (b) { return c.level < b.top; });
  }

  /* The inner columns of a building with column lines, a section a storey,
     in its own frame: { a: foot, b: head, level, standing }, as bent as what
     they carry. */
  function columns(body) {
    var f = frameOf(body), deformation = RC.models.structuralDeformation;
    return f.columns.map(function (c) {
      function at(y) {
        var p = new THREE.Vector3(c.x, y, c.z);
        if (f.sag && deformation) deformation.sample(f, f.sag, c.x, y, c.z, p);
        return p;
      }
      return { level: c.level, standing: upright(c), a: at(c.level * f.storey), b: at((c.level + 1) * f.storey) };
    });
  }

  function next(f, bay, side) { return f.grid[(bay.i + side[1]) + ',' + (bay.j + side[2])]; }

  function wallsAt(bay, level) { return (level ? bay.upper[level - 1] : bay.walls) || {}; }
  function live(w) { return !w.broken && w.level < w.bay.top; }

  /* The walls that carry the strip of a clear span this bay is in: at each
     end its own, or the two beside it, as a lintel spans. Null once an end
     has neither, and then the roof over the whole strip has lost it. */
  function bearers(f, bay, level) {
    var found = [];
    var beside = SIDES.filter(function (side) { return side[0].charAt(0) !== f.span; });
    var both = SIDES.filter(function (side) { return side[0].charAt(0) === f.span; }).every(function (side) {
      var end = bay;
      while (next(f, end, side)) end = next(f, end, side);
      function wallOf(b) {
        var w = b && wallsAt(b, level)[side[0]];
        return w && live(w) ? w : null;
      }
      var own = wallOf(end);
      var piers = own ? [own] : beside.map(function (s) { return wallOf(next(f, end, s)); });
      found.push.apply(found, piers);
      return piers.every(Boolean);
    });
    return both ? found : null;
  }

  /* Is that storey of the bay still carried? */
  function held(f, bay, level) {
    /* a floor that gave way under what landed on it */
    if (f.razed || bay.smashed <= level) return false;
    if (f.span) return !!bearers(f, bay, level);
    var walls = wallsAt(bay, level), own = Object.keys(walls);
    /* A floor rests on two columns, whatever the cladding does. Without them
       an inner one of a framed building comes down by itself, in the stiff
       core only once it has none left; a bay with an outer wall has the ways
       below as well. */
    var columns = columnsAt(bay, level);
    if (columns.filter(upright).length > 1) return true;
    if (columns.length && !own.length && !(bay.coreBay && columns.some(upright))) return false;
    function up(di, dj) {
      var o = f.grid[(bay.i + di) + ',' + (bay.j + dj)];
      return o && o.top > level ? o : null;
    }
    /* A frame hangs a bay from any one of its piers. Without one, a single
       wall is no support: a second side has to carry, by a wall of its own or
       through the bay next to it. */
    if (own.some(function (k) { return !walls[k].broken; })) {
      var carrying = SIDES.filter(function (side) {
        return walls[side[0]] ? !walls[side[0]].broken : !!up(side[1], side[2]);
      });
      return framed(f.body) || carrying.length > 1;
    }
    /* an inner floor or roof rests on its neighbours; the core spans to
       whichever one still stands */
    if (!own.length) {
      if (bay.coreBay) return !!(up(-1, 0) || up(1, 0) || up(0, -1) || up(0, 1));
      return !!(up(-1, 0) && up(1, 0) || up(0, -1) && up(0, 1));
    }
    /* a lintel spans a lost wall from the walls on both sides of it; the
       frame of a large building hangs a bay from either one */
    return own.some(function (k) {
      var ends = k.charAt(0) === 'z' ? [up(-1, 0), up(1, 0)] : [up(0, -1), up(0, 1)];
      return ends[framed(f.body) ? 'some' : 'every'](function (o) {
        return o && wallsAt(o, level)[k] && !wallsAt(o, level)[k].broken;
      });
    });
  }

  /* Follow the joints from the foundation up. A spanning piece can bear
     on either end, including the end embedded in the next face. Measure
     the weakest course under each pier, not the area of a damage decal. */
  function bearings(f) {
    var pieces = RC.models.fracturedWall.pieces(f.body);
    if (!pieces || !pieces.size) return;
    var deformation = RC.models.structuralDeformation;
    if (deformation) deformation.measurePieces(pieces);
    var rows = [], ground = f.walls.filter(function (w) { return !w.level; });
    ground.forEach(function (w) { w.courses = []; w.bearing = 1; });
    pieces.forEach(function (p) {
      if (p.center) (rows[p.row] || (rows[p.row] = [])).push(p);
    });
    rows.forEach(function (row) {
      row.forEach(function (p) {
        if (!deformation) {
          var support = p.row ? 0 : 1, below = false;
          p.links.forEach(function (link) {
            var o = link.other;
            if (o.row >= p.row) return;
            below = true;
            support = Math.max(support, Math.min(o.support || 0, link.bond.strength));
          });
          // A jamb may start on a continuous sill above the foundation.
          if (!below) support = 1;
          p.support = p.detached || p.removed ? 0 : Math.min(support, Math.max(0, 1 - p.damage));
        }
        var at = p.center;
        ground.forEach(function (w) {
          if (at.y >= RC.models.wallCourses.groundCourses) return;   /* upper courses bear through their joints */
          if (Math.abs(at.x - (w.ax + w.bx) / 2) > Math.abs(w.ax - w.bx) / 2 + 0.16 ||
              Math.abs(at.z - (w.az + w.bz) / 2) > Math.abs(w.az - w.bz) / 2 + 0.16) return;
          var course = w.courses[p.row] || (w.courses[p.row] = { total: 0, held: 0 });
          var width = w.nx ? p.size.z : p.size.x;
          course.total += width;
          course.held += width * p.support;
        });
      });
    });
    ground.forEach(function (w) {
      w.courses.forEach(function (c) {
        if (c.total > 0.25) w.bearing = Math.min(w.bearing, c.held / c.total);
      });
    });
  }

  function strain(body, contact, energy) {
    if (!body.userData.size || energy <= SHRUG && !RC.models.fracturedWall.pieces(body)) return;
    var f = frameOf(body);
    bearings(f);
    var at = body.worldToLocal(new THREE.Vector3(contact.x, 0, contact.z));
    var load = Math.max(0, energy - SHRUG), gap = Infinity;
    // A porch can put the bumper beyond the recessed wall. Transfer
    // its impact to the nearest framing, losing energy across the deck.
    f.walls.forEach(function (w) {
      if (w.level) return;
      w.distance = Math.hypot(outside(at.x, Math.min(w.ax, w.bx), Math.max(w.ax, w.bx)),
        outside(at.z, Math.min(w.az, w.bz), Math.max(w.az, w.bz)));
      gap = Math.min(gap, w.distance);
    });
    var posts = f.columns.filter(function (c) { return !c.level && upright(c); });
    posts.forEach(function (c) {
      c.distance = Math.hypot(at.x - c.x, at.z - c.z);
      gap = Math.min(gap, c.distance);
    });
    load /= 1 + gap;
    f.walls.forEach(function (w) {
      if (!live(w) || w.level) return;
      var d = w.distance - gap;
      var loss = 1 - (w.bearing == null ? 1 : w.bearing);
      // Most of the impulse crushes the car and the outer leaf. The
      // remaining joint area determines what reaches the pier behind it.
      w.taken += load * Math.max(0, 1 - d / 1.65) * (POST_SHARE + 0.42 * loss);
    });
    posts.forEach(function (c) { c.taken += load * Math.max(0, 1 - (c.distance - gap) / 1.65) * POST_SHARE; });
    shed(f);
  }

  /* A wall gone, though the bay behind may still be spanned. */
  /* a hole through the middle of upper wall w: there are no bricks up
     there to give one by one */
  function puncture(f, w) {
    var y = (w.level + 0.5) * f.storey;
    /* from inside the wall to beyond a front that stands forward of it */
    function reach(a, b, n) {
      var at = (a + b) / 2;
      if (!n) return [at - HOLE.wide, at + HOLE.wide];
      return [at - (n > 0 ? HOLE.in : HOLE.out), at + (n > 0 ? HOLE.out : HOLE.in)];
    }
    (f.notches = f.notches || []).push(reach(w.ax, w.bx, w.nx)
      .concat(y - HOLE.high, y + HOLE.high, reach(w.az, w.bz, w.nz)));
  }

  function breakThrough(f, w) {
    changes++;
    /* what is solid changed with it: the car and the walker look again */
    f.body.userData.damageStamp = (f.body.userData.damageStamp || 0) + 1;
    if (w.level) puncture(f, w);
    else {
      var hole = holeOf(w);
      dropPanes(f.body, [[hole.x0, hole.x1, 0, f.storey, hole.z0, hole.z1]]);
    }
    tell('rc:structure-damaged', { body: f.body, level: w.level, x0: Math.min(w.ax, w.bx), x1: Math.max(w.ax, w.bx),
      z0: Math.min(w.az, w.bz), z1: Math.max(w.az, w.bz) });
    if (!RC.impactDebris) return;
    var at = f.body.localToWorld(new THREE.Vector3((w.ax + w.bx) / 2, 1.2 + w.level * f.storey, (w.az + w.bz) / 2));
    var turn = f.body.getWorldQuaternion(new THREE.Quaternion());
    var out = new THREE.Vector3(w.nx, 0, w.nz).applyQuaternion(turn);
    RC.impactDebris.emit(isTimber(f.body) ?
      'timber' : 'masonry', at, out, 16);
  }

  /* Tributary areas in square metres. Pass roof and floor dead loads
     down the piers. A lintel over a gap can share reaction with both
     jambs. A missing beam end cannot carry half a floor on its own. */
  function shed(f) {
    f.walls.concat(f.columns).forEach(function (w) { w.force = 0; });
    for (var level = f.storeys - 1; level >= 0; level--) {
      f.bays.forEach(function (b) {
        if (b.top <= level) return;
        var area = (b.x1 - b.x0) * (b.z1 - b.z0);
        var weight = area * (level === b.top - 1 ? ROOF_LOAD : f.loads.floor) * 9.81;
        var below = wallsAt(b, level), above = wallsAt(b, level + 1);
        var piers = f.span ? bearers(f, b, level) || [] :
          Object.values(below).filter(live).concat(columnsAt(b, level).filter(upright));
        var transfer = weight;
        Object.values(above).forEach(function (upper) {
          if (!live(upper)) return;
          var lower = below[upper.side];
          if (lower && live(lower)) lower.force += upper.force;
          else transfer += upper.force;
        });
        /* one that has lost all its columns is coming down: it leans on
           nobody */
        if (!f.span && !piers.length && !columnsAt(b, level).length) {
          SIDES.forEach(function (side) {
            var other = next(f, b, side);
            if (other) piers.push.apply(piers, Object.values(wallsAt(other, level)).filter(live));
          });
        }
        piers.forEach(function (w) { w.force += transfer / piers.length; });
        Object.values(below).forEach(function (w) {
          if (!live(w)) return;
          var span = Math.hypot(w.bx - w.ax, w.bz - w.az);
          w.force += 9.81 * span * f.loads.wall;
          // The upper courses bend where a lower pier has lost contact.
          var base = b.walls[w.side];
          var bearing = base.bearing == null ? 1 : base.bearing;
          w.section = level ? 1 - (1 - bearing) / (level + 1) : bearing;
        });
      });
      /* then down each column, what the one on it carries */
      f.columns.forEach(function (c) {
        if (c.level === level + 1 && upright(c)) c.below.force += c.force;
      });
    }
    f.columns.forEach(function (c) {
      if (upright(c)) c.stress = c.force / (SPARE * (c.rest || c.force)) + c.taken / c.holds;
    });
    f.walls.forEach(function (w) {
      if (!live(w)) return;
      var span = Math.hypot(w.bx - w.ax, w.bz - w.az);
      /* a frame's piers, a clear span's too, are made for its height: whole,
         none is near giving way, and one that takes a lost neighbour's share
         still holds. No wall is built to give way under what it carries
         whole: the hangar's end piers did, and the first crack brought its
         middle down. */
      var made = (framed(f.body) || f.span ? SPARE : SOUND) * (w.rest || 0);
      var capacity = Math.max(span * 105000, made) * Math.max(0.025, w.section);
      w.stress = w.force / capacity + w.taken / (w.holds * Math.max(0.15, w.section));
    });
    if (!(f.creak > 0) && (f.walls.some(overloaded) || f.columns.some(crushed))) f.creak = 0.32;
  }

  function overloaded(w) { return live(w) && w.stress >= 1; }
  function crushed(c) { return upright(c) && c.stress >= 1; }

  function breakColumn(f, c) {
    c.broken = true;
    changes++;
    if (!RC.impactDebris) return;
    var at = f.body.localToWorld(new THREE.Vector3(c.x, 1.2 + c.level * f.storey, c.z));
    RC.impactDebris.emit('masonry', at, new THREE.Vector3(0, 1, 0), 14);
  }

  /* A ground wall that fails under its load is no longer in anybody's way,
     so it has to be seen to go: it is taken out of the house with a torn
     edge, windows and all, and the lintel stays. */
  function burst(f, w) {
    var body = f.body, x = (w.ax + w.bx) / 2, z = (w.az + w.bz) / 2;
    var gap = w.nx ? { x0: x - 0.5, x1: x + 0.5, z0: Math.min(w.az, w.bz), z1: Math.max(w.az, w.bz) } :
      { x0: Math.min(w.ax, w.bx), x1: Math.max(w.ax, w.bx), z0: z - 0.5, z1: z + 0.5 };
    (f.notches = f.notches || []).push.apply(f.notches, ragged(gap, !w.nx, body.userData.floorY || 0.3));
    if (!RC.impactDebris) return;
    var kind = isTimber(body) ? 'timber' : 'masonry';
    var out = new THREE.Vector3(w.nx, 0, w.nz).transformDirection(body.matrixWorld);
    [0.25, 0.75].forEach(function (t) {
      var at = body.localToWorld(new THREE.Vector3(w.ax + (w.bx - w.ax) * t, 0.8, w.az + (w.bz - w.az) * t));
      RC.impactDebris.emit(kind, at, out, 14);
    });
  }

  /* A ground panel gone while the bay behind it still stands — a clear
     span's cladding, which no collapse will take down — must be seen to go:
     its box is cut out of whatever cladding is drawn across it, outer skin,
     lining and door leaf, and the sections cut out come away as debris.
     What remains hangs bent and stays solid. */
  function panelHole(f, w) {
    var hole = holeOf(w), y0 = w.level * f.storey;
    var box = [hole.x0, hole.x1, y0, y0 + f.storey, hole.z0, hole.z1];
    box.debris = true;
    box.out = { x: w.nx, z: w.nz };
    (f.notches = f.notches || []).push(box);
    (f.exposed = f.exposed || []).push(box);
  }

  function give(f) {
    var through = f.walls.filter(overloaded);
    through.forEach(function (w) {
      w.broken = true;
      breakThrough(f, w);
      /* a ground panel whose bay still stands leaves a hole to see through;
         one whose bay comes down goes with the collapse, as before */
      if (!w.level) {
        if (f.span && held(f, w.bay, 0)) panelHole(f, w);
        else burst(f, w);
      }
    });
    f.columns.filter(crushed).forEach(function (c) { breakColumn(f, c); });
    /* rooms already open to view lose their side of it too */
    if (f.ruin && through.some(function (w) { return !w.level; })) buildRuin(f);
    /* what is solid changed with it: the car and the walker look again */
    if (through.length) f.body.userData.damageStamp = (f.body.userData.damageStamp || 0) + 1;
    settle(f);
  }

  function settle(f) {
    shed(f);
    if (f.wave || f.notching) { f.wait = 0.2; return; }
    var lost = [], lowest = f.storeys;
    f.bays.forEach(function (b) {
      for (var level = 0; level < b.top && level <= lowest; level++) {
        if (held(f, b, level)) continue;
        if (level < lowest) { lowest = level; lost.length = 0; }
        lost.push(b);
        break;
      }
    });
    if (lost.length) f.wave = collapse(f, lost, lowest);
  }

  var SAG = 0.55, LEAN = 0.22;   /* m at the eaves, at the most */
  var FINE = 1.2;                /* m, longer edges are split so they can bend */

  /* How far each bay has given way, 0 to 1. */
  function sagOf(f) {
    /* Only a load beyond what it carries whole bends a wall: many carry more
       than BENDS as they were built. From there to giving way (1) it bends as
       far as one that carries less. */
    function overload(w) {
      var from = Math.max(BENDS, w.asBuilt || 0);
      return ((w.stress || 0) - from) / (1 - from) * (1 - BENDS);
    }
    function worn(w) {
      return w.broken ? 1 : Math.min(1,
        Math.max(w.taken / w.holds, overload(w), 1 - (w.section == null ? 1 : w.section)));
    }
    var own = f.bays.map(function (b) {
      var walls = [];
      [b.walls].concat(b.upper).forEach(function (side) {
        Object.keys(side).forEach(function (k) { walls.push(worn(side[k])); });
      });
      if (!walls.length) return null;
      return 0.6 * Math.max.apply(null, walls) +
        0.4 * walls.reduce(function (a, v) { return a + v; }, 0) / walls.length;
    });
    return f.bays.map(function (b, n) {
      if (b.fallen) return 0;
      var around = SIDES.map(function (side) { return next(f, b, side); }).filter(Boolean);
      var v = own[n];
      if (v === null) {
        v = around.reduce(function (a, o) { return a + (own[f.bays.indexOf(o)] || 0); }, 0) /
          (around.length || 1) * 0.8;
      }
      var gone = around.filter(function (o) { return o.fallen; }).length;
      return Math.min(1, v + 0.35 * gone);
    });
  }

  var TABLE = 0.3;              /* m, between the points of the table below */

  /* How far down and out the eaves are over each point of the ground, worked
     out once for a sag: a vertex then only looks its place up. */
  function tableOf(f, sag) {
    var x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, pad = 0;
    f.bays.forEach(function (b) {
      x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1);
      z0 = Math.min(z0, b.z0); z1 = Math.max(z1, b.z1);
      pad = Math.max(pad, b.x1 - b.x0, b.z1 - b.z0);
    });
    x0 -= pad; z0 -= pad;
    var nx = Math.ceil((x1 + pad - x0) / TABLE) + 1, nz = Math.ceil((z1 + pad - z0) / TABLE) + 1;
    var at = new Float32Array(nx * nz * 3);
    for (var j = 0; j < nz; j++) {
      for (var i = 0; i < nx; i++) {
        var x = x0 + i * TABLE, z = z0 + j * TABLE, total = 0, down = 0, lx = 0, lz = 0;
        for (var n = 0; n < f.bays.length; n++) {
          var b = f.bays[n];
          if (!sag[n]) continue;
          var w = Math.max(0, 1 - Math.abs(x - (b.x0 + b.x1) / 2) / (b.x1 - b.x0)) *
            Math.max(0, 1 - Math.abs(z - (b.z0 + b.z1) / 2) / (b.z1 - b.z0));
          if (!w) continue;
          total += w;
          down += w * Math.pow(sag[n], 1.5);
          for (var k in b.walls) {
            if (!b.walls[k].broken) continue;
            lx += w * b.walls[k].nx;
            lz += w * b.walls[k].nz;
          }
        }
        var share = 1 / Math.max(0.5, total), o = (j * nx + i) * 3;
        at[o] = down * share * SAG;
        at[o + 1] = lx * share * LEAN;
        at[o + 2] = lz * share * LEAN;
      }
    }
    return { x0: x0, z0: z0, nx: nx, nz: nz, at: at };
  }

  /* Where a point of the building, in its own frame, has moved to. */
  function moved(f, sag, x, y, z, out) {
    if (RC.models.structuralDeformation) return RC.models.structuralDeformation.sample(f, sag, x, y, z, out);
    return movedTable(f, sag, x, y, z, out);
  }

  function movedTable(f, sag, x, y, z, out) {
    out.x = x; out.y = y; out.z = z;
    if (!sag) return out;
    var t = sag.table || (sag.table = tableOf(f, sag));
    var h = Math.max(0, Math.min(1, (y - SKIRT) / Math.max(1, (f.eaves || 3) - SKIRT)));
    var u = Math.max(0, Math.min(t.nx - 1.001, (x - t.x0) / TABLE));
    var v = Math.max(0, Math.min(t.nz - 1.001, (z - t.z0) / TABLE));
    var i = u | 0, j = v | 0, at = t.at, o = (j * t.nx + i) * 3, row = t.nx * 3;
    u -= i; v -= j;
    var p = (1 - u) * (1 - v), q = u * (1 - v), r = (1 - u) * v, w = u * v;
    var n = o + 3, m = o + row, k = m + 3;
    out.x = x + (at[o + 1] * p + at[n + 1] * q + at[m + 1] * r + at[k + 1] * w) * h;
    out.y = y - Math.min((at[o] * p + at[n] * q + at[m] * r + at[k] * w) * h, Math.max(0, y - SKIRT));
    out.z = z + (at[o + 2] * p + at[n + 2] * q + at[m + 2] * r + at[k + 2] * w) * h;
    return out;
  }

  /* The same surface in triangles small enough to bend. An edge is split by
     its length alone, so neighbours agree and no seam opens. A vertex that is
     taken as it is goes by its number; only the new ones are made. */
  function* fine(geo) {
    var index = geo.index, pos = geo.attributes.position;
    var count = index ? index.count : pos.count;
    var names = Object.keys(geo.attributes), sizes = names.map(function (n) { return geo.attributes[n].itemSize; });
    var at = names.indexOf('position'), offset = 0;
    for (var i = 0; i < at; i++) offset += sizes[i];
    var px = new Float32Array(pos.count * 3);
    for (var p = 0; p < pos.count; p++) {
      if (p % 4096 === 0) yield;
      px[p * 3] = pos.getX(p); px[p * 3 + 1] = pos.getY(p); px[p * 3 + 2] = pos.getZ(p);
    }
    function corner(k) { return index ? index.getX(k) : k; }
    function apart(a, b) {
      var x = px[a * 3] - px[b * 3], y = px[a * 3 + 1] - px[b * 3 + 1], z = px[a * 3 + 2] - px[b * 3 + 2];
      return x * x + y * y + z * z > FINE * FINE;
    }
    var any = false;
    for (var t0 = 0; !any && t0 + 2 < count; t0 += 3) {
      if (t0 % 6144 === 0) yield;
      var a0 = corner(t0), b0 = corner(t0 + 1), c0 = corner(t0 + 2);
      any = apart(a0, b0) || apart(b0, c0) || apart(c0, a0);
    }
    if (!any) return geo;
    var data = [], groups = [];
    function vertex(k) {
      var out = [];
      names.forEach(function (n, a) {
        for (var c = 0; c < sizes[a]; c++) out.push(geo.attributes[n].array[k * sizes[a] + c]);
      });
      return out;
    }
    function long(a, b) {
      return Math.hypot(a[offset] - b[offset], a[offset + 1] - b[offset + 1], a[offset + 2] - b[offset + 2]) > FINE;
    }
    function mid(a, b) { return a.map(function (v, k) { return (v + b[k]) / 2; }); }
    function tri(a, b, c, depth) {
      var split = depth < 4 ? [long(a, b), long(b, c), long(c, a)] : [false, false, false];
      var n = split.filter(Boolean).length, d = depth + 1;
      if (!n) { data.push(a, b, c); return; }
      /* turn the triangle so that the split edges come first */
      if (n === 1) while (!split[0]) { var t = a; a = b; b = c; c = t; split.push(split.shift()); }
      if (n === 2) while (split[2]) { var u = a; a = b; b = c; c = u; split.push(split.shift()); }
      var ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      if (n === 1) { tri(a, ab, c, d); tri(ab, b, c, d); }
      else if (n === 2) { tri(ab, b, bc, d); tri(a, ab, bc, d); tri(a, bc, c, d); }
      else { tri(a, ab, ca, d); tri(ab, b, bc, d); tri(ca, bc, c, d); tri(ab, bc, ca, d); }
    }
    for (var g of geo.groups.length ? geo.groups : [{ start: 0, count: count, materialIndex: 0 }]) {
      var from = data.length;
      for (var t = g.start; t + 2 < Math.min(count, g.start + g.count); t += 3) {
        if ((t - g.start) % 192 === 0) yield;
        var a = corner(t), b = corner(t + 1), c = corner(t + 2);
        if (apart(a, b) || apart(b, c) || apart(c, a)) tri(vertex(a), vertex(b), vertex(c), 0);
        else data.push(a, b, c);
      }
      groups.push([from, data.length - from, g.materialIndex]);
    }
    var out = new THREE.BufferGeometry(), skip = 0;
    for (var a = 0; a < names.length; a++) {
      var n = names[a];
      var was = geo.attributes[n], size = sizes[a], from = was.array;
      /* packed colours and normals arrive as integers */
      var Type = was.normalized ? from.constructor : Float32Array;
      var array = new Type(data.length * size);
      for (var v = 0; v < data.length; v++) {
        if (v % 4096 === 0) yield;
        var d = data[v];
        if (typeof d === 'number') for (var c = 0; c < size; c++) array[v * size + c] = from[d * size + c];
        else for (var e = 0; e < size; e++) array[v * size + e] = d[skip + e];
      }
      out.setAttribute(n, new THREE.BufferAttribute(array, size, was.normalized));
      skip += size;
    }
    if (geo.groups.length) groups.forEach(function (g) { if (g[1]) out.addGroup(g[0], g[1], g[2]); });
    return out;
  }

  var fines = new WeakMap();    /* a shape -> it in small triangles */
  var SLICE = 4;                /* ms a frame for bending and cutting rooms */
  var turns = 0;                /* how often a building has had its share */

  /* Put the building's own shape back, before anything cuts it. The bent
     copies are kept: most are shown again as they were. */
  function unwarp(f) {
    if (!f.bent) return;
    f.kept.forEach(function (rec, mesh) {
      if (mesh.geometry === rec.geo) mesh.geometry = rec.base;
    });
    f.bent = null;
    f.todo = [];
    f.bending = null;
    panes.forEach(function (p) {
      if (!p.sagFrom || buildingOf(p.obj || p.body) !== f.body) return;
      p.mesh.position.copy(p.sagFrom);
      if (p.sagTurn) p.mesh.quaternion.copy(p.sagTurn);
    });
  }

  function drop(f, mesh) {
    var rec = f.kept.get(mesh);
    if (!rec) return;
    if (mesh.geometry === rec.geo) mesh.geometry = rec.base;
    rec.geo.dispose();
    f.kept.delete(mesh);
  }

  /* Move one mesh toward the shape for the present sag. */
  function* bend(f, o) {
    var rec = f.kept.get(o), q = new THREE.Vector3(), i, n;
    if (!rec) {
      o.updateWorldMatrix(true, false);
      var matrix = new THREE.Matrix4().copy(f.body.matrixWorld).invert().multiply(o.matrixWorld);
      /* splitting is the slow part: done once for each shape */
      var split = fines.get(o.geometry);
      if (!split) {
        // A batched roof can contain long spans alongside thousands of
        // tiny details. Subdivide by edge length just like the ceiling.
        split = yield* fine(o.geometry);
        fines.set(o.geometry, split);
      }
      var geo = split.clone(), pos = geo.attributes.position, p = new THREE.Vector3();
      var rest = new Float32Array(pos.count * 3), own = new Float32Array(pos.count * 3);
      for (i = 0; i < pos.count; i++) {
        if (i % 1024 === 0) yield;
        p.fromBufferAttribute(pos, i).toArray(own, i * 3);
        p.applyMatrix4(matrix).toArray(rest, i * 3);
      }
      geo.setAttribute('position', new THREE.BufferAttribute(own.slice(), 3));
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      geo.boundingBox.expandByScalar(1);
      geo.boundingSphere.radius += 1;
      rec = { base: o.geometry, geo: geo, back: matrix.invert(), rest: rest, own: own,
        from: own.slice(), to: own.slice(), delays: new Float32Array(pos.count), sag: null, moving: false };
      f.kept.set(o, rec);
    }
    var sag = f.sag;
    if (rec.sag === sag) return rec;
    var to = rec.to, moves = false;
    RC.models.supportMotion.carry(rec);
    rec.from.set(rec.geo.attributes.position.array);
    for (i = 0, n = to.length; i < n; i += 3) {
      if (i % 1536 === 0) yield;
      var x = rec.rest[i], y = rec.rest[i + 1], z = rec.rest[i + 2];
      moved(f, sag, x, y, z, q);
      if (RC.models.structuralDeformation) rec.delays[i / 3] = q.delay;
      if (Math.abs(q.x - x) + Math.abs(q.y - y) + Math.abs(q.z - z) > 0.003) {
        q.applyMatrix4(rec.back);
        to[i] = q.x; to[i + 1] = q.y; to[i + 2] = q.z;
      } else {
        to[i] = rec.own[i]; to[i + 1] = rec.own[i + 1]; to[i + 2] = rec.own[i + 2];
      }
      if (to[i] !== rec.from[i] || to[i + 1] !== rec.from[i + 1] || to[i + 2] !== rec.from[i + 2] ||
          rec.push[i] || rec.push[i + 1] || rec.push[i + 2]) moves = true;
    }
    rec.sag = sag;
    rec.moving = moves;
    if (moves && f.spring >= 1) RC.models.supportMotion.shape(rec, 1);
    return rec;
  }

  /* A shape just cut from a sagging building, ready to hang as it does; null
     where nothing sags. The sag is held (shaping()) from here until it is up. */
  function* bentCopy(f, geo, matrix) {
    return f.sag ? yield* posed(f, (yield* fine(geo)).clone(), matrix) : null;
  }

  /* `geo` is what the mesh is about to show; warp() then shows it bent. */
  function hangCut(f, mesh, geo, t) {
    if (!t) return;
    t.geo.computeBoundingSphere();
    t.geo.computeBoundingBox();
    t.geo.boundingBox.expandByScalar(1);
    t.geo.boundingSphere.radius += 1;
    t.base = geo;
    t.moving = true;
    RC.models.supportMotion.shape(t, f.spring == null ? 1 : f.spring);
    f.kept.set(mesh, t);
  }

  /* While shapes are being made to fit the present sag, what comes meanwhile
     waits: they would be stale, and might never catch up. */
  function shaping(f) { return !!(f.posing || f.notching || f.cutting) || restruck(f); }
  function restruck(f) { return Array.from(f.kept.values()).some(function (r) { return r.stale; }); }

  /* the bent copy of a mesh struck since it was made, swapped for the old */
  function* remake(f, mesh, old) {
    mesh.updateWorldMatrix(true, false);
    var matrix = new THREE.Matrix4().copy(f.body.matrixWorld).invert().multiply(mesh.matrixWorld);
    var t = yield* bentCopy(f, old.base, matrix);
    hangCut(f, mesh, old.base, t);
    var at = f.bent ? f.bent.indexOf(old) : -1;
    if (at >= 0) f.bent.splice(at, 1);
    old.geo.dispose();
    return t;
  }

  /* For a shape not yet in the scene: where its points were drawn when the
     present sag began (`from`), where that sag takes them (`to`), and when.
     What is cut is cut true; shape() then draws it as far bent as the rest.
     f.hung is the sags that led there, each with how far its spring had got
     when the next one came. */
  function* posed(f, geo, matrix) {
    var array = geo.attributes.position.array, back = new THREE.Matrix4().copy(matrix).invert();
    var count = array.length / 3, q = new THREE.Vector3(), p = new THREE.Vector3();
    var t = { geo: geo, back: back, rest: new Float32Array(array.length), own: new Float32Array(array),
      from: new Float32Array(array), to: new Float32Array(array), delays: new Float32Array(count) };
    for (var i = 0; i < count; i++) {
      if (i % 512 === 0) yield;
      p.fromArray(t.own, i * 3).applyMatrix4(matrix).toArray(t.rest, i * 3);
    }
    /* one sag at a time: the field remembers the last it was asked about */
    var sags = f.hung.concat({ sag: f.sag, at: 0 });
    t.sag = f.sag;
    for (var s = 0; s < sags.length; s++) {
      var last = s === sags.length - 1;
      for (var n = 0; n < count; n++) {
        if (n % 512 === 0) yield;
        var x = t.rest[n * 3], y = t.rest[n * 3 + 1], z = t.rest[n * 3 + 2];
        moved(f, sags[s].sag, x, y, z, q);
        var delay = q.delay || 0, ease = last ? 0 : RC.models.supportMotion.eased(sags[s].at, delay);
        if (last) t.delays[n] = delay;
        if (Math.abs(q.x - x) + Math.abs(q.y - y) + Math.abs(q.z - z) > 0.003) q.applyMatrix4(back);
        else q.fromArray(t.own, n * 3);
        if (last) q.toArray(t.to, n * 3);
        else for (var c = 0; c < 3; c++) {
          t.from[n * 3 + c] += (q.getComponent(c) - t.from[n * 3 + c]) * ease;
        }
      }
    }
    return t;
  }


  function take(f) {
    var mesh = f.todo[f.todo.length - 1];
    var rec = f.kept.get(mesh);
    if (!f.bending) f.bending = rec && rec.stale ? remake(f, mesh, rec) : bend(f, mesh);
    var step = f.bending.next();
    if (!step.done) return;
    f.todo.pop();
    f.bending = null;
    mesh.geometry = step.value.geo;
    if (f.bent.indexOf(step.value) < 0) f.bent.push(step.value);
    if (rec && rec.stale && !restruck(f)) straight(f.body, function () {});
  }

  /* The slow work on one building, one step at least: its openings first,
     then the ruin, its rooms and what still has to be bent. */
  function labour(f, until) {
    do {
      if (f.notching) {
        if (f.notching.next().done) {
          f.notching = null;
          straight(f.body, function () {});          /* what waited for it */
        }
      } else if (f.wave) {
        if (f.wave.next().done) {
          f.wave = null;
          f.wait = 0.35;
          warp(f);
        }
      } else if (f.cutting) roomCopies().step(f, until);
      else if (f.todo.length) take(f);
      else return;
    } while (performance.now() < until);
  }

  /* One slice of the frame for all of them: a fall with nothing left to hold
     it first, then whoever has waited longest. */
  function share(busy) {
    function waits(f) { return f.razed && f.wave ? 0 : 1; }
    function work(until) {
      busy.sort(function (a, b) { return waits(a) - waits(b) || a.served - b.served; });
      for (var i = 0; i < busy.length; i++) {
        busy[i].served = ++turns;
        labour(busy[i], until);
        if (performance.now() >= until) return;
      }
    }
    if (RC.frameBudget) RC.frameBudget.run(SLICE, work);
    else work(performance.now() + SLICE);
  }

  function paneSpring(item, k) {
    var delay = item.sagDelay || 0;
    var u = Math.max(0, Math.min(1, (k - delay) / Math.max(0.05, 1 - delay)));
    var ease = u >= 1 ? 1 : 1 - Math.exp(-5 * u) * Math.cos(11 * u);
    var was = item.sagWas;        /* where it hung when this sag began */
    item.mesh.position.copy(was ? was.position : item.sagFrom).lerp(item.sagTo, ease);
    if (item.sagTurn && item.sagTurnTo) {
      item.mesh.quaternion.copy(was ? was.turn : item.sagTurn).slerp(item.sagTurnTo, ease);
    }
  }

  /* Glass does not stretch: where the wall under a pane gives more than its
     frame can take up, across or up and down, the frame has split. `turn` is
     the body's, `scale` how far the wall is stretched along its own axes. */
  var GLASS_GIVE = 0.25;

  function frameTorn(item, turn, scale) {
    var along = new THREE.Vector3(1, 0, 0).applyQuaternion(item.mesh.quaternion)
      .applyQuaternion(turn.clone().invert());
    var across = Math.abs(along.x) > Math.abs(along.z) ? scale.x : scale.z;
    return Math.abs(across - 1) > GLASS_GIVE || Math.abs(scale.y - 1) > GLASS_GIVE;
  }

  /* The glass of a split frame falls out in pieces, once. */
  function dropGlass(item) {
    if (item.fallen) return;
    item.fallen = true;
    item.mesh.visible = false;
    if (RC.impactDebris) {
      RC.impactDebris.emit('glass', item.mesh.position,
        new THREE.Vector3(0, 0, 1).applyQuaternion(item.mesh.quaternion), 6);
    }
  }

  /* Bend it to how worn it is now, springing there from how it was. Walls
     already bent follow at once; rooms, and a building not yet bent, take a
     few meshes each frame. */
  function warp(f) {
    var hung = panes.filter(function (p) { return p.sagFrom && buildingOf(p.obj || p.body) === f.body; })
      .map(function (p) {
        return { item: p, position: p.mesh.position.clone(), turn: p.mesh.quaternion.clone() };
      });
    unwarp(f);
    /* what has given way stays given: losing a part, and its weight, never
       lifts the rest */
    var sag = sagOf(f).map(function (v, n) { return Math.max(v, f.sag ? f.sag[n] : 0); });
    if (!sag.some(function (v) { return v > 0.05; })) return;
    var gone = f.walls.filter(function (w) { return w.broken; }).length;
    var waits = shaping(f);
    if (waits && !f.sag) return;
    if (!waits && (!f.sag || gone !== f.gone || sag.some(function (v, n) { return Math.abs(v - f.sag[n]) > 0.01; }))) {
      /* A finished spring leaves nothing of those before it, and one that
         had not started moved nothing. */
      if (!f.sag || f.spring >= 1) f.hung = [];
      if (f.sag && f.spring > 0) f.hung = f.hung.concat({ sag: f.sag, at: f.spring });
      hung.forEach(function (h) { h.item.sagWas = h; });
      f.sag = sag;
      f.gone = gone;
      f.spring = 0;
      f.kept.forEach(function (rec) { rec.moving = false; });
    }
    sag = f.sag;        /* its table is worked out already */
    f.bent = [];
    var body = f.body, later = [];
    body.updateWorldMatrix(true, true);
    function visit(o) {
      if (!o.isMesh || o.isInstancedMesh || o === f.ruin) return;
      var rec = f.kept.get(o);
      /* cut or struck since its copy was made: the copy stays up, bent as it
         was, until a fresh one from what the mesh shows now is ready */
      if (rec && rec.base !== o.geometry) { rec.base = o.geometry; rec.stale = true; }
      if (rec) { o.geometry = rec.geo; f.bent.push(rec); }
      if (!rec || rec.sag !== f.sag || rec.stale) later.push(o);
    }
    body.traverse(visit);
    f.rooted = insideOf(body);
    f.distant = distantOf(body);
    if (f.rooted && !f.hurt) f.rooted.traverse(visit);
    if (f.real) f.real.traverse(visit);
    f.todo = later.reverse();
    if (f.spring < 1) flex(f, 0);
    /* what hangs on the wall goes with the same surface and the same turn */
    var q = new THREE.Vector3(), deformation = RC.models.structuralDeformation;
    panes.forEach(function (item) {
      if (buildingOf(item.obj || item.body) !== body) return;
      item.sagFrom = item.sagFrom || item.mesh.position.clone();
      item.sagTurn = item.sagTurn || item.mesh.quaternion.clone();
      var at = item.spot ? new THREE.Vector3(item.spot.x, item.spot.y, item.spot.z) :
        item.at ? item.at.clone() : null;
      if (!at) return;
      body.worldToLocal(at);
      item.sagTo = item.sagTo || new THREE.Vector3();
      item.sagTurnTo = item.sagTurnTo || new THREE.Quaternion();
      item.sagDelay = 0;
      if (deformation) {
        var localTurn = new THREE.Quaternion(), localScale = new THREE.Vector3();
        item.sagDelay = deformation.attachment(f, sag, at, q, localTurn, localScale);
        var world = body.localToWorld(q.clone()), rest = body.localToWorld(at.clone());
        item.sagTo.copy(item.sagFrom).add(world.sub(rest));
        var turn = body.getWorldQuaternion(new THREE.Quaternion());
        var delta = turn.clone().multiply(localTurn).multiply(turn.clone().invert());
        item.sagTurnTo.copy(delta).multiply(item.sagTurn);
        if (frameTorn(item, turn, localScale)) dropGlass(item);
      } else {
        moved(f, sag, at.x, at.y, at.z, q);
        item.sagTo.copy(item.sagFrom).add(body.localToWorld(q.clone()).sub(body.localToWorld(at)));
        item.sagTurnTo.copy(item.sagTurn);
      }
      paneSpring(item, f.spring == null ? 1 : f.spring);
    });
    f.heights = null;
  }

  /* The furnished inside of a home, once it is finished. */
  function insideOf(body) {
    var home = homeOf(body);
    return home && !home.job && home.inside || null;
  }

  function homeOf(body) {
    return RC.homes && RC.homes.list.filter(function (h) { return h.shell === body; })[0];
  }

  /* the simple rooms behind the windows, once js/world/building-stream.js has them on */
  function distantOf(body) { return body.children.find(function (o) { return o.name === 'distant-rooms'; }); }

  /* the furnished rooms there are, on the ground and over it */
  function furnishedRooms(body) {
    var home = homeOf(body);
    return [insideOf(body)].concat(home && home.upper || []).filter(Boolean);
  }

  function flex(f, dt) {
    if (!f.bent || f.spring >= 1) return;
    f.spring = Math.min(1, f.spring + dt);
    f.bent.forEach(function (rec) { if (rec.moving) RC.models.supportMotion.shape(rec, f.spring); });
    panes.forEach(function (item) {
      if (item.sagTo && buildingOf(item.obj || item.body) === f.body) paneSpring(item, f.spring);
    });
  }

  /* a razed building's standing shell, on its way down */
  function shell(step, f, dt) {
    var collapse = RC.models.warheadCollapse;
    return !!collapse && collapse[step](f, dt);
  }

  /* Work on a building in its true shape, then bend it again. */
  function straight(body, work) {
    var f = frames.get(body);
    if (f) {
      shell('stand', f);
      unwarp(f);
    }
    work();
    f = frames.get(body);
    if (f) warp(f);
  }

  // Rotor cuts use the same triangle clipping and restoration records as
  // collapsed bays. Limit each cut to the material around the actual strike.
  /* An aeroplane through the wall: torn open `half` metres to each side of
     where it struck, two courses high, with the gutted room behind. Hole and
     room keep within the building, however small or near its edge. */
  function tear(f, at, normal, half) {
    var out = normal.clone().applyQuaternion(f.body.getWorldQuaternion(new THREE.Quaternion()).invert());
    var alongX = Math.abs(out.z) > Math.abs(out.x);
    var size = f.body.userData.size;
    var long = alongX ? size.x : size.z, through = alongX ? size.z : size.x;
    half = Math.min(half, long * 0.3);
    var gap = alongX ? { x0: at.x - half, x1: at.x + half, z0: at.z - 1, z1: at.z + 1 } :
      { x0: at.x - 1, x1: at.x + 1, z0: at.z - half, z1: at.z + half };
    f.notches.push.apply(f.notches, ragged(gap, alongX, at.y - 2.16).concat(ragged(gap, alongX, at.y)));
    /* the hospital has real floors behind the wall: those are cut open */
    var breach = f.body.name === 'hospital' && RC.jetBreach && RC.jetBreach.plan(at,
      alongX ? 0 : Math.sign(out.x), alongX ? Math.sign(out.z) : 0, half, size);
    if (breach) {
      (f.breaches || (f.breaches = [])).push(breach);
      var hole = new THREE.Group();     /* for the panes that stood there */
      hole.userData.ruin = true;
      hole.userData.half = half;
      hole.position.set(at.x, at.y, at.z);
      f.body.add(hole);
      (f.gutted || (f.gutted = [])).push(hole);
      panes.forEach(function (p) { if (p.body === f.body && tornOut(f.body, p.at)) p.mesh.visible = false; });
      return;
    }
    var round = !!ROUND[f.body.name];
    var wide = Math.min(half * 2 + 0.6, long * (round ? 0.6 : 1) - 0.6);
    var deep = Math.min(5, through - 1), high = Math.min(5, size.height - 0.4);
    var y = Math.max(high / 2 + 0.1, Math.min(size.height - 0.3 - high / 2, at.y));
    var room = new THREE.Group();
    room.userData.ruin = true;        /* nothing of the shell: never cut */
    var dark = new THREE.MeshStandardMaterial({ color: 0x4a443c, roughness: 1, side: THREE.DoubleSide });
    var concrete = new THREE.MeshStandardMaterial({ color: 0x9b968c, roughness: 0.95 });
    function lump(w, h, d, x, y, z, rx, ry, rz) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), concrete);
      m.userData.ruin = true;
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      room.add(m);
    }
    function slab(w, h, x, y, z, tip, turn) {
      var m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), dark);
      m.userData.ruin = true;
      m.position.set(x, y, z);
      m.rotation.set(tip, turn, 0);
      room.add(m);
    }
    var nx = alongX ? 0 : Math.sign(out.x), nz = alongX ? Math.sign(out.z) : 0;
    var limit = long / 2 - wide / 2 - 0.3;
    var along = Math.max(-limit, Math.min(limit, alongX ? at.x : at.z));
    /* behind a round wall it stands back, so its corners stay inside */
    var face = round ? Math.sqrt(through * through - wide * wide) / 2 : 0;
    if (round) deep = Math.min(deep, face * 2);
    room.position.set(alongX ? along : round ? nx * face : at.x - nx * 0.3, y,
      alongX ? round ? nz * face : at.z - nz * 0.3 : along);
    /* built facing +z, the wall at z = 0, then turned into the wall */
    slab(wide, high, 0, 0, -deep, 0, 0);
    slab(wide, deep, 0, -high / 2, -deep / 2 - 0.15, Math.PI / 2, 0);
    slab(wide, deep, 0, high / 2, -deep / 2 - 0.15, Math.PI / 2, 0);
    slab(deep, high, -wide / 2, 0, -deep / 2 - 0.15, 0, Math.PI / 2);
    slab(deep, high, wide / 2, 0, -deep / 2 - 0.15, 0, Math.PI / 2);
    /* the broken floor between the two storeys, sagging, the stubs of a
       room wall on it, and what came down on the floor below */
    var floor = Math.max(-1.2, Math.min(1.2, Math.round(y / 4) * 4 - y));
    lump(wide * 0.36, 0.3, 3.2, -wide * 0.32, floor - 0.15, -2.3, 0.12, 0, -0.14);
    lump(wide * 0.28, 0.3, 2.6, wide * 0.36, floor, -2.6, 0.05, 0, 0.08);
    lump(0.18, 2.1, 1.8, wide * 0.18, floor + 1, -3.6, 0, 0, 0.07);
    for (var i = 0; i < 16; i++) {
      var s = 0.25 + (i * 7 % 5) * 0.13;
      lump(s * 1.6, s * 0.6, s, ((i * 0.618) % 1 - 0.5) * (wide - 1),
        -high / 2 + 0.25 + (i % 3) * 0.14, -0.5 - ((i * 0.383) % 1) * 2.5,
        i * 0.7, i * 1.9, i * 0.4);
    }
    /* `at` is a step outside the wall */
    room.rotation.y = Math.atan2(nx, nz);
    f.body.add(room);
    room.userData.half = half;
    (f.gutted || (f.gutted = [])).push(room);
    panes.forEach(function (p) { if (p.body === f.body && tornOut(f.body, p.at)) p.mesh.visible = false; });
  }

  function dropRooms(f, gone) {
    f.gutted = (f.gutted || []).filter(function (room) {
      if (gone && !gone(room.position)) return true;
      room.parent.remove(room);
      room.children.forEach(function (m) { m.geometry.dispose(); m.material.dispose(); });
      return false;
    });
  }

  function rotor(obj, point, normal, energy, torn) {
    var body = buildingOf(obj);
    hurt(body);
    var radius = Math.min(1.45, 0.12 + Math.sqrt(energy / 250000));
    var f = frameOf(body);
    var at = body.worldToLocal(point.clone());
    if (!f.notches) f.notches = [];
    if (torn) tear(f, at, normal, torn);
    else {
      var hole = [at.x - radius, at.x + radius, at.y - radius * 0.55,
        at.y + radius * 0.55, at.z - radius, at.z + radius];
      hole.struck = true;              /* shows what the wall is made of */
      f.notches.push(hole);
      wreck(f, hole, energy, normal.clone().multiplyScalar(-Math.min(6, Math.sqrt(energy / 8000))));
    }
    if (RC.impactDebris) RC.impactDebris.emit(isTimber(body) ? 'timber' : 'masonry',
      point, normal, Math.min(28, 6 + Math.sqrt(energy / 1000)));
    straight(body, function () { blastFrame(body, point, radius + 1.6, energy, true); });
    changes++;
  }

  /* All is cut first, over as many frames as it takes, and put up at once:
     until then the building shows as it did, bend and all. */
  /* ---- the members of a house wall (models/residential-parts.js) ---- */

  var DOOR = { w: 0.96, h: 2.16 };
  var LOOSE = 48;               /* members one blow sends flying, at most */
  var STEEL_REACH = 2.5;        /* m each way that a blast gets at steel */
  /* m: a wider blast (the warhead's wave, house after house) draws what it
     breaks grouped: single members from each would be thousands of pieces */
  var CLOSE = 25;
  /* m from its footprint: nearer than this to a wider blast, a building is
     left no support at all, however heavy it is built */
  var TOTAL = 22;
  /* what the wide blast's member response (models/blast-members.js) reads
     from here: the sections that lose their support, and how debris falls */
  var memberHooks = { wall: WALL, floors: floorsGiveWay, roofs: roofsGiveWay,
    standing: standing, floor: memberFloor };

  /* the walls of a house or the steel of the hangar, member by member, made
     when it is first struck */
  function structureOf(f) {
    var body = f.body, data = body.userData, plan = data.plan;
    if (f.structure !== undefined) return f.structure;
    var hangar = RC.models.hangarParts;
    if (hangar && body.name === 'airportHangar') return (f.structure = hangar.register());
    var parts = RC.models.residentialParts;
    if (!parts || !/^(home|house)$/.test(body.name) || !plan || !plan.outline) return (f.structure = null);
    var floor = data.floorY || plan.floorY || STREET_FLOOR, door = data.doorSize || DOOR;
    /* a street house's storeys are those its walls are drawn in */
    var street = body.name === 'house';
    var storey = street ? (data.size.height - floor) / Math.max(1, Math.round(data.size.height / 3)) : f.storey;
    return (f.structure = parts.register({ outline: plan.outline, windows: plan.windows,
      levels: data.windowLevels, floor: floor,
      storey: storey, top: street ? data.size.height : f.eaves || f.storeys * f.storey,
      timber: isTimber(body),
      door: plan.front && { x: plan.front.x, z: plan.front.z, w: door.w, h: door.h } }));
  }

  /* nothing of it is left where its bay has come down */
  function standing(f, m) {
    var x = (m.box[0] + m.box[1]) / 2, z = (m.box[4] + m.box[5]) / 2;
    /* what is above the eaves goes with the storey under them */
    var level = Math.min(f.storeys - 1,
      Math.floor((m.box[2] - (f.body.userData.floorY || 0)) / f.storey + 0.1));
    return !f.bays.some(function (b) {
      return b.top <= level && x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;
    });
  }

  function overlaps(a, b) {
    return a[0] < b[1] && a[1] > b[0] && a[2] < b[3] && a[3] > b[2] && a[4] < b[5] && a[5] > b[4];
  }

  /* the fittings module that owns a body's glass and upper floors, if any:
     js/models/airfield-fittings.js, js/models/civic-fittings.js */
  function fittingsOf(body) {
    var list = [RC.models.airfieldFittings, RC.models.civicFittings], found = null;
    for (var i = 0; i < list.length && !found; i++) {
      var m = list[i];
      if (m && typeof m.owns === 'function' && m.owns(body)) found = m;
    }
    return found;
  }

  /* A blow of `joules` on the wall within `box`, sending what it breaks at
     `push` (world, m/s). */
  function wreck(f, box, joules, push, struck) {
    var s = structureOf(f);
    if (!s) {
      /* a fitted building with no members of its own (the control tower,
         the civic stairs): its floors and flights hang on its walls */
      var fit = fittingsOf(f.body);
      if (fit) {
        f.notches = f.notches || [];
        f.exposed = f.exposed || [];
        floorsGiveWay(f);
        if (fit.giveWay) fit.giveWay(f);
      }
      return;
    }
    var hangar = hangarOf(f.body);
    var result = (hangar || RC.models.residentialParts).strike(s, box, joules, struck);
    (f.exposed || (f.exposed = [])).push(box);
    var loose = result.broke.map(function (m) { return { m: m, v: push }; })
      .concat(result.fell.map(function (m) { return { m: m, v: null }; }))
      .filter(function (l) { return standing(f, l.m); });
    floorsGiveWay(f);
    roofsGiveWay(f, push);
    /* the heavy members before the boards, when there are too many */
    loose.sort(function (a, b) { return (a.m.kind === 'board') - (b.m.kind === 'board'); });
    loose.slice(0, LOOSE).forEach(function (l, i) { cutLoose(f, s, [l.m], l.v, i); });
    if (hangar) {
      var holes = hangar.cuts(result.broke.concat(result.fell));
      if (holes.length) f.notches = (f.notches || []).concat(holes);
      f.exposed = f.exposed.concat(holes);
      redrawHangar(f);
      return;
    }
    /* and the skin goes from what fell, side by side of the house */
    var fallen = {};
    result.fell.forEach(function (m) {
      if (m.kind === 'board') return;
      var side = m.id.split('/')[0], b = fallen[side];
      if (!b) fallen[side] = m.box.slice();
      else for (var k = 0; k < 6; k++) b[k] = (k % 2 ? Math.max : Math.min)(b[k], m.box[k]);
    });
    Object.keys(fallen).forEach(function (side) {
      var b = fallen[side], thin = b[1] - b[0] < b[5] - b[4] ? 0 : 4;
      b[thin] -= WALL; b[thin + 1] += WALL;
      (f.notches || (f.notches = [])).push(b);
      f.exposed.push(b);
    });
  }

  function hangarOf(body) {
    return body.name === 'airportHangar' ? RC.models.hangarParts : null;
  }

  function redrawHangar(f) {
    /* a sagging copy of what stood before would come back otherwise */
    var drawn = f.body.getObjectByName(hangarOf(f.body).NAME);
    if (drawn) drop(f, drawn);
    hangarOf(f.body).draw(f.body, f.structure.members.filter(function (m) {
      return m.kind !== 'sheet' && !m.gone && standing(f, m);
    }));
  }

  /* The upper floors and flights of a house that have lost their wall. */
  function floorsGiveWay(f, gather) {
    var body = f.body, data = body.userData, plan = data.plan;
    var spans = RC.models.residentialSpans, stairs = RC.models.residentialStairs;
    var fit = fittingsOf(body);
    /* a house's upper floors, or a fitted building's (the control tower,
       the clinic, the station), whose flights hang on walls the module reads */
    if (!spans || !stairs || !plan || (!fit && body.name !== 'house') ||
        !plan.stairs || !plan.stairs.flights.length) return;
    var floor = data.floorY || plan.floorY || STREET_FLOOR;
    if (!f.spans) {
      var well = plan.stairs.openings[0];
      f.spans = spans.register({ outline: plan.outline, floor: floor, levels: plan.stairs.levels,
        well: [well.x0, well.x1, well.z0, well.z1] });
      f.flights = stairs.register({ outline: plan.outline, floor: floor, stairs: plan.stairs });
    }
    var lost = stairs.fallen(f.flights, f.spans, function (wall, z0, z1, y) {
      return fit && fit.bears ? fit.bears(f, wall, z0, z1, y) :
        spans.bears(f.structure, wall, z0, z1, y);
    });
    /* one cut to strips that lie together, not one to each; what stands
       between two that do not is left whole */
    var cuts = [];
    lost.forEach(function (part, i) {
      /* clear of the outer walls, which are cut by what fell of them */
      var x0 = Math.max(part.box[0], -data.size.x / 2 + WALL), x1 = Math.min(part.box[1], data.size.x / 2 - WALL);
      var flight = !!part.ends;
      /* with what stood on it */
      var box = [x0, x1, flight ? part.y - f.storey : part.y - 0.35, part.y + 1.1, part.box[2], part.box[3]];
      var key = (flight ? part.id : part.level) + '/' + part.wall;
      var cut = cuts.find(function (c) {
        return c.key === key && box[4] <= c.box[5] + 0.01 && box[5] >= c.box[4] - 0.01;
      });
      if (!cut) cuts.push({ key: key, box: box });
      else for (var k = 0; k < 6; k++) cut.box[k] = (k % 2 ? Math.max : Math.min)(cut.box[k], box[k]);
      if (gather) gather.push({ id: part.parts[0].id,
        geo: RC.models.houseStructure.draw(f.structure, part.parts) });
      else cutLoose(f, f.structure, part.parts, null, i);
    });
    cuts.forEach(function (cut) {
      /* the first blow on a building can be the one that drops its floor */
      (f.notches || (f.notches = [])).push(cut.box);
      (f.exposed || (f.exposed = [])).push(cut.box);
    });
    if (lost.length) {
      changes++;
      body.userData.damageStamp = (body.userData.damageStamp || 0) + 1;
    }
  }

  /* The roof sections of a house that have lost their eaves wall or ridge
     end: each goes as one piece, with its drawn tilt, and the drawn roof is
     cut only where they were. */
  /* gather, when given, takes { id, geo } of what came down instead of a
     piece each flying (models/blast-members.js draws them grouped) */
  function roofsGiveWay(f, push, gather) {
    var body = f.body, data = body.userData, plan = data.plan;
    var rafters = RC.models.residentialRafters, roof = RC.models.residentialRoof;
    if (!rafters || !roof || !plan || !plan.outline) return;
    if (body.name !== 'home' && body.name !== 'house') return;
    if (!f.roof) {
      /* the wall top is the eaves: size.height is authored as exactly that */
      var eavesY = data.size && data.size.height ? data.size.height :
        (data.floorY || 0) + (data.wallHeight || f.storey);
      var slope = roof.slope(body, roof.sampler(body, eavesY), eavesY);
      f.roof = slope ? { slope: slope, sections: rafters.register({
        outline: plan.outline, eaves: slope.eaves, high: slope.high,
        heightAt: slope.heightAt }) } : { sections: [] };
    }
    var structure = f.structure || structureOf(f);
    if (!f.roof.sections.length || !structure) return;
    var lost = rafters.fallen(f.roof.sections, structure);
    /* the frame's own wall books count too: a wall that gave way carries
       nothing, whether or not its members were the ones broken */
    f.roof.sections.forEach(function (s) {
      if (s.gone) return;
      var wall = s.wall;
      var gave = f.walls.some(function (w) {
        if (!w.broken && w.taken < w.holds) return false;
        var c = wall.axis === 'x' ? (w.ax + w.bx) / 2 : (w.az + w.bz) / 2;
        var u0 = wall.axis === 'x' ? Math.min(w.az, w.bz) : Math.min(w.ax, w.bx);
        var u1 = wall.axis === 'x' ? Math.max(w.az, w.bz) : Math.max(w.ax, w.bx);
        return Math.abs(c - wall.at) < 0.6 && u1 > wall.from && u0 < wall.to;
      });
      if (gave) {
        s.gone = true;
        lost.push(s);
      }
    });
    if (!lost.length) return;
    if (!f.notches) f.notches = [];
    if (!f.exposed) f.exposed = [];
    var colour = data.roofColour || '#4d4845';
    lost.forEach(function (section) {
      var cut = roof.box(section, f.roof.slope);
      f.notches.push(cut);
      f.exposed.push(cut);
      var geo = roof.debris(section, f.roof.slope, colour);
      if (gather) { gather.push({ id: section.id, geo: geo }); return; }
      geo.computeBoundingBox();
      var at = geo.boundingBox.getCenter(new THREE.Vector3());
      geo.translate(-at.x, -at.y, -at.z);
      var mesh = new THREE.Mesh(geo, RC.models.houseStructure.material());
      mesh.castShadow = true;
      var piece = new THREE.Group();
      piece.add(mesh);
      piece.name = 'member';
      piece.userData.id = section.id;
      piece.userData.high = true;        /* nothing to stand on while it flies */
      piece.position.copy(body.localToWorld(at));
      body.getWorldQuaternion(piece.quaternion);
      RC.core.scene.add(piece);
      f.pieces.push(piece);
      if (RC.structuralDebris) {
        var v = push ? push.clone() : new THREE.Vector3(
          section.wall.axis === 'x' ? section.wall.out * 2 : 0, 1,
          section.wall.axis === 'z' ? section.wall.out * 2 : 0)
          .applyQuaternion(body.getWorldQuaternion(new THREE.Quaternion()));
        RC.structuralDebris.body(piece, { v: v, w: new THREE.Vector3(1.5, 2.5, 1.5),
          floor: function (x, z, y) { return memberFloor(f, x, z, y); }, site: siteOf(f) });
      }
    });
    changes++;
    body.userData.damageStamp = (body.userData.damageStamp || 0) + 1;
  }

  /* is the floor at (x, z), in the building's frame, gone from that storey? */
  function floorGone(body, level, x, z) {
    var f = frames.get(body);
    var section = f && f.spans && RC.models.residentialSpans.at(f.spans, level, x, z);
    return !!section && section.gone;
  }

  /* the flight that climbs from that storey */
  function flightGone(body, level) {
    var f = frames.get(body);
    return !!(f && f.flights && f.flights[level] && f.flights[level].gone);
  }

  /* the floor or ground under (x, z) for what falls from height y */
  function memberFloor(f, x, z, y) {
    var body = f.body, at = body.worldToLocal(new THREE.Vector3(x, y, z)), size = body.userData.size;
    var ground = RC.car.groundHeight(x, z);
    /* the hangar is one hall: nothing up there to catch its steel */
    if (hangarOf(body) || Math.abs(at.x) > size.x / 2 || Math.abs(at.z) > size.z / 2) return ground;
    var floor = f.structure && body.userData.floorY || 0;
    var level = Math.max(0, Math.floor((at.y - floor - 0.5) / f.storey));
    var bay = f.bays.find(function (b) { return at.x >= b.x0 && at.x <= b.x1 && at.z >= b.z0 && at.z <= b.z1; });
    while (level > 0 && (floorGone(body, level, at.x, at.z) || bay && (level >= bay.top || bay.smashed <= level))) level--;
    return Math.max(ground, body.position.y + floor + level * f.storey);
  }

  /* what stands about a falling section of frame f, for js/structural-debris.js */
  function siteOf(f) {
    if (!RC.models.fallLoad) return null;
    return f.site || (f.site = RC.models.fallLoad.site(f, {
      near: function (at, reach) {
        return RC.buildingRegistry ? RC.buildingRegistry.near(at, reach).map(function (e) { return e.body; })
          .filter(function (body) { return COVERED[body.name] && body.userData.size; }).map(frameOf) : [];
      },
      stands: function (part) { return part.bays ? upright(part) : live(part); },
      framed: function () { return framed(f.body); },
      weigh: weigh
    }));
  }

  /* what the blows did is worked out once for all that land close together:
     update() settles the frame, which bends it anew */
  function weigh(f) {
    hurt(f.body);
    if (!(f.wait > 0)) f.wait = 0.1;
  }

  /* one member, or the parts of one span, breaks free and falls */
  function cutLoose(f, s, parts, push, i) {
    var body = f.body, geo = RC.models.houseStructure.draw(s, parts);
    geo.computeBoundingBox();
    var at = geo.boundingBox.getCenter(new THREE.Vector3());
    geo.translate(-at.x, -at.y, -at.z);
    var mesh = new THREE.Mesh(geo, RC.models.houseStructure.material()), piece = new THREE.Group();
    mesh.castShadow = true;
    piece.add(mesh);
    piece.name = 'member';
    piece.userData.id = parts[0].id;
    piece.userData.high = true;        /* nothing to stand on while it flies */
    piece.position.copy(body.localToWorld(at));
    body.getWorldQuaternion(piece.quaternion);
    RC.core.scene.add(piece);
    f.pieces.push(piece);
    if (!RC.structuralDebris) return;
    /* each a little its own way, the same in every game */
    var odd = function (n) { var v = Math.sin((i + 1) * n) * 43758.5453; return v - Math.floor(v) - 0.5; };
    var v = push ? push.clone().multiplyScalar(1 + odd(12.9898)) : new THREE.Vector3();
    v.x += odd(78.233); v.y += push ? 1 + odd(3.17) : 0; v.z += odd(39.42);
    var flight = RC.structuralDebris.body(piece, { v: v,
      w: new THREE.Vector3(odd(5.1) * 6, odd(9.7) * 4, odd(2.3) * 6),
      floor: function (x, z, y) { return memberFloor(f, x, z, y); }, site: siteOf(f) });
    (f.loose || (f.loose = [])).push(flight);
  }

  /* what has come to rest is in the way of what falls after it */
  function rest(f) {
    f.loose = f.loose.filter(function (b) {
      if (!b.asleep) return true;
      RC.structuralDebris.settle(b, f.body);
      return false;
    });
  }

  /* The members still standing in what has been opened, a mesh to each side
     and floor. Each leaves with the bay it is in and with repair, like a
     gutted room. */
  function* framing(f) {
    var s = f.structure, made = [], groups = {};
    if (!s) return made;
    if (hangarOf(f.body)) {
      redrawHangar(f);          /* it is all on show already */
      return made;
    }
    s.members.forEach(function (m) {
      if (m.gone || !standing(f, m) || !f.exposed.some(function (b) { return overlaps(m.box, b); })) return;
      var key = m.id.slice(0, m.id.lastIndexOf('/'));
      (groups[key] || (groups[key] = [])).push(m);
    });
    for (var key in groups) {
      var geo = RC.models.houseStructure.draw(s, groups[key]);
      geo.computeBoundingBox();
      var at = geo.boundingBox.getCenter(new THREE.Vector3());
      geo.translate(-at.x, -at.y, -at.z);
      made.push({ at: at, geo: geo,
        bent: yield* bentCopy(f, geo, new THREE.Matrix4().makeTranslation(at.x, at.y, at.z)) });
    }
    return made;
  }

  function hang(f, frame) {
    var group = new THREE.Group();
    group.userData.ruin = true;
    group.userData.half = -1;          /* takes no window with it */
    group.position.copy(frame.at);
    var mesh = new THREE.Mesh(frame.geo, RC.models.houseStructure.material());
    mesh.name = 'framing';
    mesh.userData.ruin = true;
    group.add(mesh);
    f.body.add(group);
    (f.gutted || (f.gutted = [])).push(group);
    f.framed.push(group);
    hangCut(f, mesh, frame.geo, frame.bent);
  }

  /* what was drawn of the members before this blow */
  function unframe(f) {
    (f.framed || []).forEach(function (group) {
      var mesh = group.children[0];
      drop(f, mesh);
      f.body.remove(group);
      mesh.geometry.dispose();
    });
    f.gutted = (f.gutted || []).filter(function (g) { return !(f.framed || []).includes(g); });
    f.framed = [];
  }

  /* a cracked pane cannot hang where its wall has gone */
  function dropPanes(body, holes) {
    body.updateWorldMatrix(true, false);
    panes.forEach(function (p) {
      if (p.body !== body) return;
      var at = body.worldToLocal(p.at.clone());
      if (holes.some(function (b) {
        return at.x > b[0] && at.x < b[1] && at.y > b[2] && at.y < b[3] && at.z > b[4] && at.z < b[5];
      })) dropGlass(p);
    });
  }

  function* notch(f, boxes) {
    var body = f.body, meshes = [], rooms = furnishedRooms(body), torn = [];
    f.opened = rooms;
    var known = f.cuts || (f.cuts = []);
    boxes.forEach(function (b) { if (known.indexOf(b) < 0) known.push(b); });
    /* a window left without its masonry goes with this cut */
    var fit = fittingsOf(body), loosed = fit && fit.unseated ? fit.unseated(body, known) : [];
    boxes = boxes.concat(loosed);
    known.push.apply(known, loosed);
    dropPanes(body, loosed);
    var inv = body.matrixWorld.clone().invert();
    function collect(o) {
      if (o.isMesh && !o.isInstancedMesh && !o.userData.ruin && o !== f.ruin) meshes.push(o);
    }
    body.traverse(collect);
    /* a fallen house's furnished rooms are out of sight, and the copy shown
       instead is cut by these boxes too (cutInside): theirs would be wasted */
    var down = fallen(body);
    if (!down) rooms.forEach(function (room) { room.traverse(collect); });
    /* panels cut open while their bay stands come away as debris, once */
    var falling = boxes.filter(function (b) { return b.debris; });
    var rest = boxes.filter(function (b) { return !b.debris; });
    falling.forEach(function (b) { b.debris = false; });
    /* one mesh with the boxes taken out of it, not yet shown; null if untouched */
    function* tear(mesh) {
      mesh.updateWorldMatrix(true, false);
      var matrix = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
      var rec = f.kept.get(mesh);
      var base = rec ? rec.base : mesh.geometry;
      if (!base.boundingBox) base.computeBoundingBox();
      var bound = base.boundingBox.clone().applyMatrix4(matrix);
      if (!boxes.some(function (b) {
        return bound.min.x < b[1] && bound.max.x > b[0] && bound.min.y < b[3] &&
          bound.max.y > b[2] && bound.min.z < b[5] && bound.max.z > b[4];
      })) return null;
      /* only what lies in a box that comes away as debris falls as pieces */
      var out = falling.length ? yield* carve(base, matrix, falling) : null;
      var plain = rest.length ? yield* carve(out ? out.keep : base, matrix, rest) : null;
      if (!out && !plain) return null;
      if (plain) {
        plain.took.dispose();
        if (out) out.keep.dispose();
      }
      var keep = (plain || out).keep;
      return { mesh: mesh, from: base, geo: keep, took: out && out.took,
        bent: yield* bentCopy(f, keep, matrix) };
    }
    for (var mesh of meshes) {
      var t = yield* tear(mesh);
      if (t) torn.push(t);
    }
    var holes = boxes.filter(function (b) { return b.struck; });
    var drawn = yield* framing(f);
    /* what someone else cut or made anew meanwhile is done over, that alone:
       the rest is still good, and all of it is swapped in one step */
    for (var at; (at = torn.findIndex(function (t) { return unbent(body, t.mesh) !== t.from; })) >= 0;) {
      var old = torn.splice(at, 1)[0];
      old.geo.dispose();
      if (old.took) old.took.dispose();
      if (old.bent) old.bent.geo.dispose();
      var again = yield* tear(old.mesh);
      if (again) torn.push(again);
    }
    straight(body, function () {
      torn.forEach(function (t) {
        var mesh = t.mesh, saved = f.saved.find(function (s) { return s.mesh === mesh; });
        drop(f, mesh);
        if (!saved) f.saved.push(saved = { mesh: mesh, was: mesh.geometry });
        else {
          mesh.geometry.dispose();
          if (saved.bare !== mesh.geometry) saved.bare.dispose();
        }
        saved.bare = t.geo;
        mesh.geometry = t.geo;
        hangCut(f, mesh, t.geo, t.bent);
        /* a wall hanging out of true keeps the edge it had */
        if (!t.bent) tearEdge(f, { mesh: mesh, torn: edgeOf(body, saved.was, t.geo) });
        if (t.took) releaseDebris(f, mesh, t.took);
      });
      unframe(f);
      drawn.forEach(function (frame) { hang(f, frame); });
      dropPanes(body, holes);
    });
    if (down) f.cut = !!f.inside;
  }

  /* The sections cut out of a cladding mesh come away as local debris: they
     fall out of the opening, settle where they land and block what they land
     on, like any other fallen piece. Deterministic, as every game sees them. */
  function releaseDebris(f, mesh, geo) {
    if (!geo.attributes.position.count) { geo.dispose(); return; }
    /* cut from a tinted mesh, it lies in the open: the colours as painted */
    if (mesh.userData.undersideTint) RC.models.buildings.paintedColours(geo);
    geo.computeBoundingBox();
    var at = geo.boundingBox.getCenter(new THREE.Vector3());
    geo.translate(-at.x, -at.y, -at.z);
    var piece = new THREE.Group(), m = new THREE.Mesh(geo, mesh.material);
    m.castShadow = m.receiveShadow = true;
    piece.add(m);
    piece.name = 'cladding';
    piece.userData.high = true;        /* nothing to stand on while it flies */
    piece.position.copy(at).applyMatrix4(mesh.matrixWorld);
    piece.quaternion.setFromRotationMatrix(mesh.matrixWorld);
    RC.core.scene.add(piece);
    f.pieces.push(piece);
    if (!RC.structuralDebris) return;
    var odd = function (n) { var v = Math.sin(f.pieces.length * n) * 43758.5453; return v - Math.floor(v) - 0.5; };
    var home = f.body.getWorldPosition(new THREE.Vector3());
    var v = new THREE.Vector3(piece.position.x - home.x, 0, piece.position.z - home.z);
    if (v.lengthSq() < 0.01) v.set(0, 0, 1);
    v.normalize().multiplyScalar(1.5 + odd(12.9898)).setY(1 + odd(3.17));
    v.x += odd(78.233); v.z += odd(39.42);
    var flight = RC.structuralDebris.body(piece, { v: v,
      w: new THREE.Vector3(odd(5.1) * 6, odd(9.7) * 4, odd(2.3) * 6),
      floor: function (x, z, y) { return memberFloor(f, x, z, y); }, site: siteOf(f) });
    (f.loose || (f.loose = [])).push(flight);
  }

  /* The furniture of this home was moved: bent copies and the cut one of
     its rooms are stale. Once it has come to rest they are made again. */
  function refresh(obj, atRest) {
    var f = frames.get(obj), inside = f && insideOf(obj);
    if (!inside) return;
    inside.traverse(function (o) { if (o.isMesh) drop(f, o); });
    if (!atRest) return;
    f.rooted = null;
    f.cut = !!f.inside;
  }

  /* ---- explosions ---- */

  /* How far `value` lies outside low..high. */
  function outside(value, low, high) { return Math.max(0, low - value, value - high); }

  /* Whether a blast gets at a building of the registry: null if it is out of
     reach or out of sight, else { body, under: at the hospital's canopy }. */
  function exposed(entry, point, radius, sees) {
    /* the hangar's size ends at the eaves: its barrel stands above */
    var roof = hangarOf(entry.body) ? hangarOf(entry.body).CROWN : 0;
    var body = entry.body, near = entry.solids.filter(function (o) {
      o.updateWorldMatrix(true, false);
      var at = o.worldToLocal(new THREE.Vector3(point.x, point.y, point.z)), size = o.userData.size;
      return Math.hypot(outside(at.x, -size.x / 2, size.x / 2), outside(at.z, -size.z / 2, size.z / 2),
        outside(at.y, 0, roof || size.height || 5)) < radius;
    });
    /* a canopy stands out well beyond the walls, in the open */
    var under = !!(RC.models.canopyParts && RC.models.canopyParts.owns(body)) &&
      RC.models.canopyParts.reaches(body, point, radius);
    /* not what another building stands in front of */
    if (sees) near = near.filter(function (o) {
      var at = o.worldToLocal(new THREE.Vector3(point.x, point.y, point.z)), size = o.userData.size;
      at.set(Math.max(-size.x / 2, Math.min(size.x / 2, at.x)),
        Math.max(0.5, Math.min((roof || size.height || 5) - 0.1, at.y)),
        Math.max(-size.z / 2, Math.min(size.z / 2, at.z)));
      return sees(body, o.localToWorld(at));
    });
    return near.length || under ? { body: body, under: under } : null;
  }

  function blast(point, radius, joules, sees, only) {
    var reached = only ? only.map(RC.buildingRegistry.of) : RC.buildingRegistry.near(point, radius);
    var count = 0;
    reached.forEach(function (entry) {
      var struck = entry && exposed(entry, point, radius, sees);
      if (!struck) return;
      var body = struck.body, under = struck.under;
      count++;
      hurt(body);
      straight(body, function () {
        /* the porch posts first: they stand out in front of the walls */
        if (RC.structuralParts && joules > SHRUG && !fallen(body) &&
            RC.structuralParts.blast(body, point, radius, joules)) changes++;
        if (RC.residentialExtensions && joules > SHRUG && !fallen(body) &&
            RC.residentialExtensions.blast(body, point, radius, joules)) changes++;
        if (under && joules > SHRUG && RC.models.canopyParts &&
            RC.models.canopyParts.blast(body, point, radius, joules)) changes++;
        blastFrame(body, point, radius, joules);
      });
    });
    return count;
  }

  /* at: in the building's own frame */
  function footprintWithin(body, at, metres) {
    var size = body.userData.size;
    return Math.hypot(outside(at.x, -size.x / 2, size.x / 2),
      outside(at.z, -size.z / 2, size.z / 2)) < metres;
  }

  /* every wall and column gives: nothing is left to stand as a core */
  function raze(f) {
    f.razed = true;
    /* no holes cut one by one first: the fall takes every wall whole */
    f.walls.forEach(function (w) { w.broken = true; });
    f.columns.forEach(function (c) { c.broken = true; });
    /* its glass goes at the flash, not when the cut walls are ready */
    dropPanes(f.body, [[-99, 99, -99, 99, -99, 99]]);
  }

  function blastFrame(body, point, radius, joules, alreadyWrecked) {
    shatter(body, point, radius);     /* before any wall gives */
    if (joules <= SHRUG) return;      /* a pressure that only bursts glass */
    var f = frameOf(body), broke = false;
    var at = body.worldToLocal(new THREE.Vector3(point.x, point.y, point.z));
    var fractureHeight = RC.models.wallCourses.height(body);
    var facing = {};    /* each side turned to the blast: its nearest wall */
    f.walls.forEach(function (w) {
      if (!live(w)) return;
      var dx = w.bx - w.ax, dz = w.bz - w.az;
      var t = Math.max(0, Math.min(1, ((at.x - w.ax) * dx + (at.z - w.az) * dz) / (dx * dx + dz * dz)));
      var x = w.ax + dx * t, z = w.az + dz * t;
      var d = Math.hypot(at.x - x, at.z - z, outside(at.y, w.level * f.storey, (w.level + 1) * f.storey));
      var side = w.nx + '/' + w.nz;
      if ((!w.level || fractureHeight > RC.models.wallCourses.groundCourses) &&
          d < Math.min(radius, BRICK_REACH) &&
          (at.x - x) * w.nx + (at.z - z) * w.nz > 0 &&
          (!facing[side] || d < facing[side].d)) facing[side] = { w: w, t: t, d: d };
      var load = joules * (1 - d / radius) - SHRUG;
      if (load <= 0) return;
      w.taken += load;
      if (w.taken >= w.holds) {
        w.broken = broke = true;
        breakThrough(f, w);
        /* a ground panel whose bay still stands leaves a hole to see through */
        if (!w.level && f.span && held(f, w.bay, 0)) panelHole(f, w);
      }
    });
    f.columns.forEach(function (c) {
      if (!upright(c)) return;
      var d = Math.hypot(at.x - c.x, at.z - c.z, outside(at.y, c.level * f.storey, (c.level + 1) * f.storey));
      c.taken += Math.max(0, joules * (1 - d / radius) - SHRUG);
      if (c.taken < c.holds) return;
      breakColumn(f, c);
      broke = true;
    });
    if (radius > CLOSE && !f.razed && footprintWithin(body, at, TOTAL)) {
      raze(f);
      broke = true;
    }
    /* the studs and boards of a house take the blast where it lands, unless
       the strike already wrecked them (a rotor's own hole) */
    if (!alreadyWrecked) {
      if (radius <= CLOSE) {
        if (structureOf(f)) {
          if (hangarOf(f.body)) wreck(f, about(at, STEEL_REACH), joules - SHRUG);
          else blastWreck(f, at, radius, joules);
        }
      } else if (!hangarOf(f.body) && RC.models.blastMembers) {
        /* a wide blast breaks the same supports, but sends grouped debris */
        var s = structureOf(f);
        if (s) blastHits(f.body, at, radius, joules).forEach(function (hit) {
          RC.models.blastMembers.blast(f, s, hit, blastPush(hit), memberHooks);
        });
      }
    }
    /* a wide blast's roof sections have already gone, grouped, with its
       members */
    if (radius <= CLOSE) roofsGiveWay(f, null);
    /* a fitted building's floors and flights come down with the walls that
       carried them: it has no members of its own to wreck */
    if (broke) {
      var fit = fittingsOf(f.body);
      if (fit) {
        f.notches = f.notches || [];
        f.exposed = f.exposed || [];
        floorsGiveWay(f);
        if (fit.giveWay) fit.giveWay(f);
      }
    }
    if (broke) settle(f); else shed(f);
    /* and the bricks facing it give, over a wider front than a bumper's */
    Object.keys(facing).forEach(function (side) {
      var hit = facing[side], w = hit.w, speed = 20 * (1 - hit.d / radius);
      if (speed < PATCH_SPEED || (w.level ? w.level >= w.bay.top : !live(w))) return;
      var long = Math.hypot(w.bx - w.ax, w.bz - w.az), done = [];
      [0, -1.1, 1.1].forEach(function (along) {
        var t = Math.max(0, Math.min(1, hit.t + along / long));
        if (done.indexOf(t) >= 0) return;
        done.push(t);
        var y = 0;
        if (w.level) y = Math.max(w.level * f.storey + 0.55,
          Math.min((w.level + 1) * f.storey - 0.15, at.y));
        var spot = body.localToWorld(new THREE.Vector3(w.ax + (w.bx - w.ax) * t, y, w.az + (w.bz - w.az) * t));
        var out = new THREE.Vector3(w.nx, 0, w.nz).transformDirection(body.matrixWorld),
          contact = { x: spot.x, z: spot.z, nx: out.x, nz: out.z };
        if (w.level) contact.y = spot.y;
        breakWall(body, contact, speed);
      });
    });
  }

  function about(at, half) {
    return [at.x - half, at.x + half, at.y - half, at.y + half, at.z - half, at.z + half];
  }

  /* is no wall of the outline, other than side i, between the two points? */
  function clearTo(outline, i, x0, z0, x1, z1) {
    function turn(ax, az, bx, bz, cx, cz) {
      return Math.sign((bx - ax) * (cz - az) - (bz - az) * (cx - ax));
    }
    return outline.every(function (a, j) {
      var b = outline[(j + 1) % outline.length];
      return j === i ||
        turn(x0, z0, x1, z1, a[0], a[1]) * turn(x0, z0, x1, z1, b[0], b[1]) >= 0 ||
        turn(a[0], a[1], b[0], b[1], x0, z0) * turn(a[0], a[1], b[0], b[1], x1, z1) >= 0;
    });
  }

  /* The walls a blast reaches, as blastWreck reads them: a box on each, about
   * the nearest point, through the wall's thickness, at the height the blast
   * reached, with the joules faded by distance. From outside it is the one
   * side that faces it: a wall behind an intact one takes nothing. From
   * inside it is the nearest wall and any other in sight within NEARBY, so
   * both sides of a corner give. The nearest comes first, and the hits share `struck`, so that a member in two
   * boxes takes the blast once. */
  function blastHits(body, at, radius, joules) {
    var plan = body.userData.plan, outline = plan && plan.outline;
    if (!outline) return [];
    var within = inside(outline, at.x, at.z), walls = [];
    for (var i = 0; i < outline.length; i++) {
      var a = outline[i], b = outline[(i + 1) % outline.length];
      var alongX = a[1] === b[1];
      var dx = b[0] - a[0], dz = b[1] - a[1], len2 = dx * dx + dz * dz || 1;
      var nx = alongX ? 0 : -Math.sign(b[1] - a[1]), nz = alongX ? Math.sign(b[0] - a[0]) : 0;
      var t = Math.max(0, Math.min(1, ((at.x - a[0]) * dx + (at.z - a[1]) * dz) / len2));
      var x = a[0] + dx * t, z = a[1] + dz * t;
      var d = Math.hypot(at.x - x, at.z - z);
      if (d >= radius) continue;
      if (within ? !clearTo(outline, i, at.x, at.z, x, z) : (at.x - x) * nx + (at.z - z) * nz <= 0) continue;
      walls.push({ d: d, x: x, z: z, nx: nx, nz: nz,
        ax: alongX ? Math.sign(dx) : 0, az: alongX ? 0 : Math.sign(dz) });
    }
    walls.sort(function (a, b) { return a.d - b.d; });
    walls = walls.filter(function (w, i) { return !i || within && w.d < NEARBY; });
    var half = Math.min(1.8, Math.max(0.6, radius * 0.45));
    var y = Math.max(0.2, at.y), struck = new Set();
    return walls.map(function (w) {
      var box = [w.x - Math.abs(w.ax) * half - Math.abs(w.nx) * WALL,
        w.x + Math.abs(w.ax) * half + Math.abs(w.nx) * WALL,
        y - 0.9, y + 0.9,
        w.z - Math.abs(w.az) * half - Math.abs(w.nz) * WALL,
        w.z + Math.abs(w.az) * half + Math.abs(w.nz) * WALL];
      box.struck = true;
      return { box: box, load: joules * (1 - w.d / radius) - SHRUG, nx: w.nx, nz: w.nz, struck: struck };
    }).filter(function (hit) { return hit.load > 0; });
  }

  /* the way the debris of the wall a blast reached leaves, world m/s */
  function blastPush(hit) {
    return new THREE.Vector3(hit.nx, 0, hit.nz).multiplyScalar(-Math.min(6, Math.sqrt(hit.load / 8000)));
  }

  /* The studs and boards of a house take a close blast where it lands. */
  function blastWreck(f, at, radius, joules) {
    blastHits(f.body, at, radius, joules).forEach(function (hit) {
      wreck(f, hit.box, hit.load, blastPush(hit), hit.struck);
    });
  }

  /* ---- cutting the fallen part out of the drawn building ---- */

  /* Polygons of [x, y, z (building frame), attributes...]. */
  function split(poly, axis, limit, sign) {
    var kept = [], cut = [];
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length];
      var da = (a[axis] - limit) * sign, db = (b[axis] - limit) * sign;
      (da >= 0 ? cut : kept).push(a);
      if ((da >= 0) !== (db >= 0)) {
        var t = da / (da - db);
        var m = a.map(function (v, k) { return v + (b[k] - v) * t; });
        kept.push(m);
        cut.push(m);
      }
    }
    return { out: kept.length > 2 ? kept : null, in: cut.length > 2 ? cut : null };
  }

  /* Geometry without what lies in the boxes [x0, x1, y0, y1, z0, z1], and
     what was taken; null if nothing was. */
  /* `share`: keep is not built anew. It draws the untouched triangles from
     the very lists of `geo`, which the graphics card already has, and
     carries the pieces left of the others as keep.edges (or null).
     Nothing is made of what was taken. */
  function* carve(geo, matrix, boxes, share, dropTaken) {
    var names = Object.keys(geo.attributes), index = geo.index, pos = geo.attributes.position;
    var count = index ? index.count : pos.count;
    var groups = geo.groups.length ? geo.groups : [{ start: 0, count: count, materialIndex: 0 }];
    var keep = { data: [], groups: [] }, took = { data: [], groups: [] }, any = false;
    var v = new THREE.Vector3(), placed = new Float32Array(pos.count * 3);
    for (var p = 0; p < pos.count; p++) {
      if (p % 2048 === 0) yield;
      v.fromBufferAttribute(pos, p).applyMatrix4(matrix).toArray(placed, p * 3);
    }
    function corner(n) { return index ? index.getX(n) : n; }
    /* only the boxes that reach the mesh at all are asked of its triangles */
    var bounds = new THREE.Box3().setFromArray(placed), lo = bounds.min, hi = bounds.max;
    boxes = boxes.filter(function (b) {
      return lo.x < b[1] && hi.x > b[0] && lo.y < b[3] && hi.y > b[2] && lo.z < b[5] && hi.z > b[4];
    });
    if (!boxes.length && !share) return null;
    /* whether the triangle reaches into any of the boxes */
    function meets(i, j, k) {
      for (var b = 0; b < boxes.length; b++) {
        var box = boxes[b], axis = 0;
        for (; axis < 3; axis++) {
          var x = placed[i * 3 + axis], y = placed[j * 3 + axis], z = placed[k * 3 + axis];
          if ((x <= box[axis * 2] && y <= box[axis * 2] && z <= box[axis * 2]) ||
              (x >= box[axis * 2 + 1] && y >= box[axis * 2 + 1] && z >= box[axis * 2 + 1])) break;
        }
        if (axis === 3) return true;
      }
      return false;
    }
    function holds(box, n) {
      for (var axis = 0; axis < 3; axis++) {
        var x = placed[n * 3 + axis];
        if (x < box[axis * 2] || x > box[axis * 2 + 1]) return false;
      }
      return true;
    }
    function vertex(k) {
      var p = [placed[k * 3], placed[k * 3 + 1], placed[k * 3 + 2]];
      names.forEach(function (name) {
        var a = geo.attributes[name];
        p.push(a.getX(k));
        if (a.itemSize > 1) p.push(a.getY(k));
        if (a.itemSize > 2) p.push(a.getZ(k));
        if (a.itemSize > 3) p.push(a.getW(k));
      });
      return p;
    }
    function put(to, poly) {
      for (var i = 1; i + 1 < poly.length; i++) to.data.push(poly[0], poly[i], poly[i + 1]);
    }
    for (var group of groups) {
      var from = keep.data.length, gone = took.data.length;
      for (var t = group.start; t + 2 < Math.min(count, group.start + group.count); t += 3) {
        var i = corner(t), j = corner(t + 1), k = corner(t + 2);
        if (t % 384 === 0) yield;
        if (i === j || j === k || k === i) continue;
        /* untouched: by number, not copied out */
        if (!meets(i, j, k)) { keep.data.push(i, j, k); continue; }
        /* and one wholly inside a box goes by number too, uncut */
        if (boxes.some(function (box) { return holds(box, i) && holds(box, j) && holds(box, k); })) {
          took.data.push(i, j, k);
          any = true;
          continue;
        }
        var polys = [[vertex(i), vertex(j), vertex(k)]];
        boxes.forEach(function (box) {
          var rest = [];
          polys.forEach(function (poly) {
            for (var axis = 0; axis < 3; axis++) {
              var lo = Infinity, hi = -Infinity;
              poly.forEach(function (p) { lo = Math.min(lo, p[axis]); hi = Math.max(hi, p[axis]); });
              if (hi <= box[axis * 2] || lo >= box[axis * 2 + 1]) { rest.push(poly); return; }
            }
            var left = poly;
            for (var s = 0; s < 6 && left; s++) {
              var cut = split(left, s >> 1, box[s], s % 2 ? -1 : 1);
              if (cut.out) rest.push(cut.out);
              left = cut.in;
            }
            if (left) { put(took, left); any = true; }
          });
          polys = rest;
        });
        polys.forEach(function (poly) { put(keep, poly); });
      }
      keep.groups.push([from, keep.data.length - from, group.materialIndex]);
      took.groups.push([gone, took.data.length - gone, group.materialIndex]);
    }
    if (!any) return null;
    function* shared() {
      var out = new THREE.BufferGeometry(), whole = [], made = { data: [], groups: [] };
      for (var name of names) out.setAttribute(name, geo.attributes[name]);
      for (var group of keep.groups) {
        var first = whole.length, rest = made.data.length;
        for (var n = group[0]; n < group[0] + group[1]; n += 3) {
          if (n % 768 === 0) yield;
          /* a whole triangle is three numbers, a piece three new corners */
          var to = typeof keep.data[n] === 'number' ? whole : made.data;
          to.push(keep.data[n], keep.data[n + 1], keep.data[n + 2]);
        }
        if (geo.groups.length && whole.length > first) out.addGroup(first, whole.length - first, group[2]);
        made.groups.push([rest, made.data.length - rest, group[2]]);
      }
      out.setIndex(new THREE.BufferAttribute(new Uint32Array(whole), 1));
      out.edges = made.data.length ? yield* build(made) : null;
      return out;
    }
    function* build(part) {
      var out = new THREE.BufferGeometry(), at = 3;
      for (var name of names) {
        var was = geo.attributes[name], size = was.itemSize;
        var array = new Float32Array(part.data.length * size);
        for (var n = 0; n < part.data.length; n++) {
          if (n % 2048 === 0) yield;
          var d = part.data[n], o = n * size;
          if (typeof d !== 'number') {
            for (var c = 0; c < size; c++) array[o + c] = d[at + c];
            continue;
          }
          array[o] = was.getX(d);
          if (size > 1) array[o + 1] = was.getY(d);
          if (size > 2) array[o + 2] = was.getZ(d);
          if (size > 3) array[o + 3] = was.getW(d);
        }
        out.setAttribute(name, new THREE.BufferAttribute(array, size, false));
        at += size;
      }
      /* which corner of `geo` each of these is, -1 for one made by cutting */
      out.userData.from = Int32Array.from(part.data, function (d) { return typeof d === 'number' ? d : -1; });
      if (geo.groups.length) {
        part.groups.forEach(function (g) { if (g[1]) out.addGroup(g[0], g[1], g[2]); });
      }
      return out;
    }
    if (share) return { keep: yield* shared(), took: null };
    return { keep: yield* build(keep), took: dropTaken ? null : yield* build(took) };
  }

  /* A roof is drawn from outside only. Opened up, it needs its underside, lit as
     the sky lights it and not as the grass does:
     the triangles above `above` once more, facing the other way. */
  function* lined(geo, matrix, above, tinted) {
    var names = Object.keys(geo.attributes), pos = geo.attributes.position, v = new THREE.Vector3();
    var groups = geo.groups.length ? geo.groups : [{ start: 0, count: pos.count, materialIndex: 0 }];
    var order = [], ranges = [];
    for (var g of groups) {
      var from = order.length;
      for (var t = g.start; t + 2 < g.start + g.count; t += 3) {
        if (t % 1536 === 0) yield;
        var y = 0;
        for (var k = 0; k < 3; k++) y += v.fromBufferAttribute(pos, t + k).applyMatrix4(matrix).y / 3;
        order.push([t, 1], [t + 1, 1], [t + 2, 1]);
        if (y > above) order.push([t, -1], [t + 2, -1], [t + 1, -1]);
      }
      ranges.push([from, order.length - from, g.materialIndex]);
    }
    var out = new THREE.BufferGeometry(), normal = geo.attributes.normal;
    for (var name of names) {
      var a = geo.attributes[name], size = a.itemSize, array = new Float32Array(order.length * size);
      for (var n = 0; n < order.length; n++) {
        if (n % 2048 === 0) yield;
        var o = order[n];
        for (var c = 0; c < size; c++) array[n * size + c] = o[1] < 0 && name === 'normal' ? (c === 1 ? 1 : 0) : a.array[o[0] * size + c];
        /* turned up, it loses what kept a white underside from looking green:
           under the sky that is pink */
        if (tinted && o[1] < 0 && name === 'color') {
          var tint = RC.models.buildings.undersideTint(normal.getY(o[0]));
          for (var i = 0; i < 3; i++) array[n * size + i] /= tint[i];
        }
      }
      out.setAttribute(name, new THREE.BufferAttribute(array, size));
    }
    if (geo.groups.length) ranges.forEach(function (r) { if (r[1]) out.addGroup(r[0], r[1], r[2]); });
    return out;
  }

  /* The separate pieces of a geometry: those sharing no corner. */
  function loose(geo) {
    var pos = geo.attributes.position, seen = {}, parent = [];
    function root(i) {
      while (parent[i] !== i) i = parent[i] = parent[parent[i]];
      return i;
    }
    for (var t = 0; t * 3 < pos.count; t++) {
      parent[t] = t;
      for (var k = 0; k < 3; k++) {
        var i = t * 3 + k;
        var key = Math.round(pos.getX(i) * 50) + ',' + Math.round(pos.getY(i) * 50) + ',' +
          Math.round(pos.getZ(i) * 50);
        if (key in seen) parent[root(t)] = root(seen[key]);
        else seen[key] = t;
      }
    }
    var sets = new Map();
    for (var n = 0; n < parent.length; n++) {
      var r = root(n);
      if (!sets.has(r)) sets.set(r, []);
      sets.get(r).push(n);
    }
    return Array.from(sets.values()).map(function (triangles) {
      var out = new THREE.BufferGeometry();
      Object.keys(geo.attributes).forEach(function (name) {
        var a = geo.attributes[name], size = a.itemSize;
        var array = new Float32Array(triangles.length * 3 * size), at = 0;
        triangles.forEach(function (t) {
          for (var j = t * 3 * size; j < (t + 1) * 3 * size; j++) array[at++] = a.array[j];
        });
        out.setAttribute(name, new THREE.BufferAttribute(array, size));
      });
      /* a piece keeps the material of the group it was cut from */
      geo.groups.forEach(function (g) {
        var from = -1, count = 0;
        triangles.forEach(function (t, m) {
          if (t * 3 < g.start || t * 3 >= g.start + g.count) return;
          if (from < 0) from = m * 3;
          count += 3;
        });
        if (count) out.addGroup(from, count, g.materialIndex);
      });
      return out;
    });
  }

  /* The reach of a bay: past an outer wall it takes eaves and signs too. */
  function reachOf(bay, low, high) {
    /* porches too; and past the line to the next bay, or a face lying
       exactly on it is cut by neither and hangs in the air */
    function out(k, d) { return bay[k] + d * (bay.walls[k] ? 6 : 0.01); }
    return [out('x0', -1), out('x1', 1), low, high, out('z0', -1), out('z1', 1)];
  }

  /* How high the building is over (x, z), before anything fell. */
  function roofAt(f, x, z) {
    var body = f.body.levels ? f.body.levels[0].object : f.body;
    var ray = new THREE.Raycaster(f.body.localToWorld(new THREE.Vector3(x, 30, z)),
      new THREE.Vector3(0, -1, 0));
    var h = ray.intersectObject(body, true)[0];
    return h ? Math.max(1, 30 - h.distance) : 2.4;
  }

  var WALL_SECTION = 8;       /* m: what is no longer than this is not cut */
  var JOINT = 0.003;          /* m: a hair below a floor line, so a face lying
                                 exactly in the joint belongs to the row above */

  /* The cells a falling section is cut into. A wall never comes off whole in
   * height: each panel keeps to the storey whose support let go, so a facade
   * comes down in rows of floors rather than one sheet over several. Across,
   * a long wall parts in two to a side, as roofDebris.cells cuts it; a short
   * one, a frame or a piece of trim keeps its width. Anything that is not a
   * wall is cut as roofDebris.cells cuts it. */
  function sectionCells(f, bounds, wall) {
    if (!wall) return RC.roofDebris.cells(bounds, false);
    var across = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z) / 2;
    /* the horizontal cuts of a long wall, each still full height */
    var cols = across > WALL_SECTION / 2 ? RC.roofDebris.cells(bounds, across) : [null];
    var cells = [];
    for (var y0 = Math.floor(bounds.min.y / f.storey) * f.storey; y0 < bounds.max.y - JOINT; y0 += f.storey) {
      var y1 = Math.min(y0 + f.storey, bounds.max.y);
      cols.forEach(function (col) {
        var cell = col ? col.slice() : [bounds.min.x, bounds.max.x, 0, 0, bounds.min.z, bounds.max.z];
        cell[2] = y0 - JOINT;
        cell[3] = y1;
        cells.push(cell);
      });
    }
    /* a flat remnant no row reaches: as it was cut before */
    return cells.length ? cells : across > WALL_SECTION / 2 ? RC.roofDebris.cells(bounds, across) : [];
  }

  /* The flat outer wall among what falls comes down brick by brick or board
     by board (models/fractured-wall.js); the rest of each part stays. */
  function* shattered(body, parts, low) {
    var group = new THREE.Group();
    parts.forEach(function (part) {
      var m = new THREE.Mesh(part.geo, part.mesh.material);
      m.matrixAutoUpdate = false;
      m.matrix.copy(part.mesh.matrixWorld);
      group.add(m);
    });
    var release = RC.models.fracturedWall.cut(body, group, low, isTimber(body));
    var left = [];
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i], cut = group.children[i];
      part.mesh = cut;
      if (cut.geometry.index) {
        part.whole = cut.geometry;        /* its points move as it did */
        part.geo = cut.geometry.toNonIndexed();
      }
      if (part.geo.attributes.position.count > 0) left.push(part);
      yield;
    }
    return { parts: left, release: release };
  }

  function edgeOf(body, was, left) {
    var edges = RC.models.fractureEdges;
    return edges ? edges.between(was, left, isTimber(body)) : null;
  }

  /* The thickness shown at the torn border of a wall that stays up. It hangs
     with the wall it edges, and goes when that is cut again or rebuilt. */
  function tearEdge(f, r) {
    var old = r.mesh.getObjectByName('torn-edge');
    if (old) {
      f.kept.delete(old);
      r.mesh.remove(old);
      old.geometry.dispose();
    }
    if (!r.torn) return;
    var edge = r.edge = new THREE.Mesh(r.torn, RC.models.fractureEdges.material());
    edge.name = 'torn-edge';
    edge.userData.ruin = true;
    edge.castShadow = true;
    edge.raycast = function () {};
    r.mesh.add(edge);
    (f.edges || (f.edges = [])).push(edge);
  }

  /* The storeys from `level` up come down in these bays. */
  function* collapse(f, bays, level) {
    var body = f.body, full = body.levels ? body.levels[0].object : body;
    body.updateWorldMatrix(true, true);
    for (var bay of f.bays) {
      if (body.userData.wallHeight) break;
      if (bay.roof === null) {
        bay.roof = roofAt(f, (bay.x0 + bay.x1) / 2, (bay.z0 + bay.z1) / 2);
        yield;
      }
    }
    var height = body.userData.size.height || 5;
    var eaves = body.userData.wallHeight ? body.userData.floorY + body.userData.wallHeight - 0.15 :
      Math.min(height, Math.min.apply(null, f.bays.map(function (b) { return b.roof; }))) - 0.35;
    var low = level ? level * f.storey : SKIRT;
    var boxes = bays.map(function (b) { return reachOf(b, low, 40); });
    /* a chimney leans on the bays beside it: with one of them it goes whole */
    (body.userData.chimneys || []).forEach(function (c) {
      var x0 = c[0] - c[2] / 2, x1 = c[0] + c[2] / 2, z0 = c[1] - c[3] / 2, z1 = c[1] + c[3] / 2;
      if (bays.some(function (b) {
        return x0 < b.x1 + 0.6 && x1 > b.x0 - 0.6 && z0 < b.z1 + 0.6 && z1 > b.z0 - 0.6;
      })) boxes.push([x0 - 0.1, x1 + 0.1, low, 40, z0 - 0.1, z1 + 0.1]);
    });
    var toBody = new THREE.Matrix4().copy(body.matrixWorld).invert();
    var turn = new THREE.Quaternion().setFromRotationMatrix(body.matrixWorld);
    var mid = new THREE.Vector3(), out = new THREE.Vector3();
    bays.forEach(function (b) {
      mid.x += (b.x0 + b.x1) / 2 / bays.length;
      mid.z += (b.z0 + b.z1) / 2 / bays.length;
      Object.keys(b.walls).forEach(function (k) { out.x += b.walls[k].nx; out.z += b.walls[k].nz; });
    });
    if (out.lengthSq()) out.normalize();
    /* roof and walls come apart into sections, which tip out and fall */
    var sections = [];
    function show(group, inverse, mesh, geo) {
      if (!geo.attributes.position.count) { geo.dispose(); return; }
      var m = new THREE.Mesh(geo, mesh.material);
      m.matrixAutoUpdate = false;
      m.matrix.multiplyMatrices(inverse, mesh.matrixWorld);
      m.castShadow = true;
      group.add(m);
    }
    /* of the simple rooms go those next to the gap too: they are built anew */
    var open = boxes.concat(f.bays.filter(function (b) {
      return !b.fallen && SIDES.some(function (side) {
        var other = next(f, b, side);
        return other && (other.fallen || bays.indexOf(other) >= 0);
      });
    }).map(function (b) { return reachOf(b, SKIRT, 40); }));
    // Prepare all replacements off scene. Commit the break together
    // so an intact floor is never left hanging over a half-cut shell.
    var meshes = [], replacements = [];
    /* its rooms are cut too */
    if (RC.buildingStream) yield* RC.buildingStream.steps(body);
    body.traverse(function (o) {
      if (o.isMesh && o.name !== 'pane-stand-in' && !o.isInstancedMesh && o !== f.ruin && !o.userData.ruin && !o.userData.canopy) meshes.push(o);
    });
    for (var o of meshes) {
      yield;
      var matrix = new THREE.Matrix4().multiplyMatrices(toBody, o.matrixWorld);
      var saved = f.saved.filter(function (s) { return s.mesh === o; })[0];
      /* cut from the copy without the linings, or each wave doubles them */
      var rec = f.kept.get(o);
      var base = saved ? saved.bare : rec ? rec.base : o.geometry;
      var cut = yield* carve(base, matrix, o.name === 'distant-rooms' ? open : boxes);
      if (!cut) continue;
      replacements.push({ mesh: o, saved: saved, bare: cut.keep,
        torn: edgeOf(body, saved ? saved.was : o.geometry, cut.keep), geo: yield* lined(cut.keep, matrix, eaves, o.userData.undersideTint) });
      var p = o, drawn = false;
      while (p) { drawn = drawn || p === full; p = p.parent; }
      if (drawn) {
        var parts = yield* carve(cut.took, matrix, [[-99, 99, eaves, 99, -99, 99]]);
        if (parts) {
          if (parts.keep.attributes.position.count) sections.push({ mesh: o, geo: parts.keep, wall: true });
          else parts.keep.dispose();
          loose(parts.took).forEach(function (geo) { sections.push({ mesh: o, geo: geo }); });
          parts.took.dispose();
          cut.took.dispose();
        } else if (cut.took.attributes.position.count) sections.push({ mesh: o, geo: cut.took, wall: true });
        else cut.took.dispose();
      } else cut.took.dispose();
    }
    /* broad surfaces part along their joints, a panel at a time */
    var panels = [];
    for (var roof of sections) {
      var place = new THREE.Matrix4().multiplyMatrices(toBody, roof.mesh.matrixWorld);
      roof.geo.computeBoundingBox();
      var rest = roof.geo;
      var bounds = roof.geo.boundingBox.clone().applyMatrix4(place);
      for (var cell of sectionCells(f, bounds, roof.wall)) {
        var part = yield* carve(rest, place, [cell]);
        if (!part) continue;
        rest.dispose();
        rest = part.keep;
        panels.push({ mesh: roof.mesh, geo: part.took });
      }
      if (rest.attributes.position.count) panels.push({ mesh: roof.mesh, geo: rest });
      else rest.dispose();
    }
    var flat = [];
    for (var whole of panels) {
      var lies = new THREE.Matrix4().multiplyMatrices(toBody, whole.mesh.matrixWorld);
      for (var sheet of RC.roofDebris.sheets(whole.geo, lies)) flat.push({ mesh: whole.mesh, geo: sheet });
      yield;
    }
    panels = flat;
    for (var panel of panels) {
      if (panel.mesh.userData.undersideTint) RC.models.buildings.paintedColours(panel.geo);
      /* a sheet shows from below too while it turns over */
      var both = RC.roofDebris.backed(panel.geo);
      panel.geo.dispose();
      panel.geo = both;
      yield;
    }
    sections = panels;
    /* under them the rafters, and the boards of the floors */
    var base = body.userData.floorY || 0.3;
    var wooden = { matrixWorld: body.matrixWorld, material: RC.roofDebris.wood() };
    bays.forEach(function (b) {
      var floors = [eaves];
      for (var n = 1; n < b.top; n++) {
        if (!HOLLOW[body.name] && n >= level && base + n * f.rise + 1.4 < eaves) floors.push(base + n * f.rise);
      }
      if (!LARGE[body.name]) RC.roofDebris.timbers(b, floors).forEach(function (geo) { sections.push({ mesh: wooden, geo: geo }); });
    });
    var deformation = RC.models.structuralDeformation;
    /* All that takes frames comes first, while the building still stands as
       it was drawn: the break below is made in one. */
    var bentSections = [], bentKept = [], bentEdges = [];
    /* Held to this sag while it is cut and what falls is made ready, over many
       frames: what comes meanwhile is taken up after the break, or the cutting
       might never catch up. */
    var slabs = [], bricks;
    f.posing = true;
    var inside = f.inside || insideOf(body), rooms = null;
    try {
      /* the rooms the break will show are cut while the house still stands,
         so that both appear together */
      if (inside) rooms = yield* roomCopies().prepare(f, inside, goneFromRooms(f, bays, level));
      if (f.bent) {
        for (var section of sections) {
          bentSections.push(yield* posed(f, section.geo,
            new THREE.Matrix4().multiplyMatrices(toBody, section.mesh.matrixWorld)));
        }
        for (var kept of replacements) {
          var hung = yield* bentCopy(f, kept.geo,
            new THREE.Matrix4().multiplyMatrices(toBody, kept.mesh.matrixWorld));
          hung.cut = kept;
          bentKept.push(hung);
          if (kept.torn) {
            var edge = yield* bentCopy(f, kept.torn,
              new THREE.Matrix4().multiplyMatrices(toBody, kept.mesh.matrixWorld));
            edge.cut = kept;
            bentEdges.push(edge);
          }
        }
      }
      var eased = f.spring == null ? 1 : f.spring;     /* shape() eases it */
      bentSections.forEach(function (t, n) {
        RC.models.supportMotion.shape(t, eased);
        sections[n].bent = t;        /* for how it is moving as it breaks loose */
      });
      /* each loose piece drops until its own lowest point lies on the heap */
      var ground = body.localToWorld(new THREE.Vector3()).y, box = new THREE.Box3();
      /* the side that lost its support goes first, the break running inwards */
      var lead = bays.reduce(function (most, b) {
        return Math.max(most, (b.x1 - mid.x) * out.x, (b.x0 - mid.x) * out.x);
      }, 0) + bays.reduce(function (most, b) {
        return Math.max(most, (b.z1 - mid.z) * out.z, (b.z0 - mid.z) * out.z);
      }, 0);
      var floor = ground + (level ? low : body.userData.floorY || 0);
      var drift = out.clone().applyQuaternion(turn);
      /* The building still stands, so the joints read as they were before this
         section let go. */
      var left = yield* shattered(body, sections, low);
      bricks = left.release;
      for (var parts of yield* RC.roofDebris.gather(left.parts, toBody)) {
        box.makeEmpty();
        parts.forEach(function (part) {
          part.geo.computeBoundingBox();
          box.union(part.geo.boundingBox.clone().applyMatrix4(part.mesh.matrixWorld));
        });
        var g = new THREE.Group();
        box.getCenter(g.position);
        g.quaternion.copy(turn);
        g.updateMatrixWorld(true);
        var inverse = new THREE.Matrix4().copy(g.matrixWorld).invert();
        parts.forEach(function (part) { show(g, inverse, part.mesh, part.geo); });
        g.userData.high = level > 0;    /* lying upstairs: not stepped on */
        var at = body.worldToLocal(g.position.clone());
        g.supportBay = bays.find(function (b) {
          return at.x >= b.x0 && at.x <= b.x1 && at.z >= b.z0 && at.z <= b.z1;
        }) || bays[0];
        var behind = Math.max(0, lead - (at.x - mid.x) * out.x - (at.z - mid.z) * out.z);
        var delay = Math.min(1.1, behind * 0.09) + Math.abs(at.x * 7.3 + at.z * 3.1) % 0.12;
        var hinge = deformation && deformation.connection(f, g.supportBay, level, at);
        var motion = motionOf(parts), spin = 0;
        if (hinge) {
          var hingeAxis = hinge.axis.clone().applyQuaternion(turn);
          spin = Math.max(0, Math.min(SPIN_MOST, motion.w.dot(hingeAxis)));
          delay = hinge.pull ? deformation.swing(hinge, spin, g.position.y - ground) : hinge.delay;
        }
        var s = RC.roofDebris.piece(g, floor, delay);
        s.motion = motion;
        if (hinge) {
          s.hinge = body.localToWorld(hinge.point.clone());
          s.hingeAxis = hingeAxis;
          s.preTip = hinge.preTip;
          s.preSag = hinge.preSag;
          s.pull = hinge.pull;
          s.spin0 = spin;
        }
        s.drift = drift;
        slabs.push(s);
        yield;
      }
    } finally {
      f.posing = false;
    }
    replacements.forEach(function (r) {
      var mesh = r.mesh, prev = r.saved;
      drop(f, mesh);
      if (prev) {
        mesh.geometry.dispose();
        if (prev.bare !== mesh.geometry) prev.bare.dispose();
      } else f.saved.push(prev = { mesh: mesh, was: mesh.geometry });
      prev.bare = r.bare;
      mesh.geometry = r.geo;
      tearEdge(f, r);
    });
    /* what stays up goes on hanging as it hung */
    bentKept.forEach(function (t) {
      hangCut(f, t.cut.mesh, t.cut.geo, t);
      t.cut.mesh.geometry = t.geo;
    });
    bentEdges.forEach(function (t) {
      hangCut(f, t.cut.edge, t.cut.torn, t);
      t.cut.edge.geometry = t.geo;
    });
    if (f.bent) {
      f.bent = Array.from(f.kept.values());
      f.bending = null;
    }
    bricks();
    bays.forEach(function (b) {
      b.drop = (b.top - level) * f.storey;
      b.top = level;
      if (!level) {
        b.fallen = true;
        f.down++;
        // A pier retains a solid core in proportion to the bonded section.
        var core = Object.values(b.walls).reduce(function (best, w) {
          return Math.max(best, (w.bearing == null ? 1 : w.bearing) * Math.min(1, w.holds / Math.max(1, w.taken)));
        }, 0);
        if (core > 0.25 && !f.razed) b.core = {
          x: (b.x0 + b.x1) / 2 + out.x * 0.4, z: (b.z0 + b.z1) / 2 + out.z * 0.4,
          hx: 0.38 + core * 0.38, hz: 0.32 + core * 0.3, height: 1.13
        };
      }
    });
    f.hurt = true;
    dropRooms(f, function (p) {
      return p.y > level * f.storey && bays.some(function (b) {
        return p.x > b.x0 - 1 && p.x < b.x1 + 1 && p.z > b.z0 - 1 && p.z < b.z1 + 1;
      });
    });
    tell('rc:structure-removed', { body: body, level: level, bays: bays.map(function (b) {
      return { x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1 };
    }) });
    /* what lay up there is no longer there to be landed on */
    if (RC.structuralDebris) RC.structuralDebris.unsettle(body, function (x, y, z) {
      var p = body.worldToLocal(new THREE.Vector3(x, y, z));
      return p.y > (level ? level * f.storey - 0.3 : 2.5) && bays.some(function (b) {
        return p.x >= b.x0 && p.x <= b.x1 && p.z >= b.z0 && p.z <= b.z1;
      });
    });
    // A slab left on a floor in an earlier wave loses that perch too.
    f.pieces = f.pieces.filter(function (g) {
      if (!g.userData.high || g.userData.held || !bays.includes(g.supportBay)) return true;
      g.userData.high = level > 0;
      var heap = RC.roofDebris.piece(g, floor, 0.2);
      heap.tumble = 0;              /* what lies together falls as it lies */
      heap.end.copy(heap.start);
      slabs.push(heap);
      return false;
    });
    var distance = slabs.reduce(function (most, p) { return Math.max(most, p.drop); }, 0);
    var fall = Math.sqrt(Math.max(distance, f.storey) / 4.905);
    var record = { f: f, slabs: slabs, t: 0, bays: bays, level: level,
      fall: fall, time: slabs.reduce(function (most, p) { return Math.max(most, p.over); }, fall),
      dusted: false, ready: true,
      at: body.localToWorld(new THREE.Vector3(mid.x, 0.9, mid.z)),
      out: out.clone().applyQuaternion(turn) };
    /* the shell has been seen to go down: its pieces are already lying */
    if (shell('end', f)) {
      record.rubble = true;
      slabs.forEach(function (s) { RC.models.warheadCollapse.lay(s.g, s.end.x, s.end.z, floor); });
      record.t = record.time;
    }
    slabs.forEach(function (s) { RC.core.scene.add(s.g); });
    falling.push(record);
    f.eaves = eaves;
    buildRuin(f);
    /* rooms made anew meanwhile are not these: theirs are cut after all */
    if (rooms && insideOf(body) === inside) {
      roomCopies().publish(f, rooms);
      f.cut = false;                 /* openRooms() asked for what is up now */
    }
    tidy(f);
    body.userData.damageStamp = (body.userData.damageStamp || 0) + 1;
    changes++;
    f.heights = null;
    if (ruins.indexOf(f) < 0) ruins.push(f);
  }

  /* The highest climbable surface over each cell of the ground, from the
     meshes' triangles. A roof slab's higher parts are stepped up to CLIMB. */
  function survey(f) {
    var body = f.body, cells = new Map();
    var ground = body.localToWorld(new THREE.Vector3()).y, top = ground + CLIMB;
    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    function add(mesh, slab) {
      var pos = mesh.geometry.attributes.position, index = mesh.geometry.index;
      var count = index ? index.count : pos.count;
      for (var t = 0; t + 2 < count; t += 3) {
        [a, b, c].forEach(function (v, k) {
          v.fromBufferAttribute(pos, index ? index.getX(t + k) : t + k).applyMatrix4(mesh.matrixWorld);
        });
        if (!slab && Math.min(a.y, b.y, c.y) > top) continue;
        var area = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
        if (Math.abs(area) < 1e-6) continue;      /* upright: nothing to stand on */
        var x1 = Math.floor(Math.max(a.x, b.x, c.x) / CELL), z1 = Math.floor(Math.max(a.z, b.z, c.z) / CELL);
        for (var i = Math.floor(Math.min(a.x, b.x, c.x) / CELL); i <= x1; i++) {
          for (var j = Math.floor(Math.min(a.z, b.z, c.z) / CELL); j <= z1; j++) {
            var x = (i + 0.5) * CELL, z = (j + 0.5) * CELL;
            var u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / area;
            var v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / area;
            if (u < -0.01 || v < -0.01 || u + v > 1.01) continue;
            var y = u * a.y + v * b.y + (1 - u - v) * c.y;
            if (y > top) {
              if (!slab) continue;
              y = top;
            }
            var key = i + ',' + j;
            if (!(cells.get(key) >= y)) cells.set(key, y);
          }
        }
      }
    }
    f.pieces.forEach(function (g) {
      if (g.userData.high || g.userData.held) return;
      g.updateMatrixWorld(true);
      g.children.forEach(function (m) {
        m.matrixWorld.multiplyMatrices(g.matrixWorld, m.matrix);
        add(m, true);
      });
    });
    /* the floors and foundations left in the building, and the low rubble */
    (body.levels ? body.levels[0].object : body).traverse(function (o) {
      if (o.isMesh && !o.isInstancedMesh && !o.userData.lightOverlay && !o.userData.canopy) add(o, false);
    });
    if (f.ruin) add(f.ruin, false);
    return cells;
  }

  function surface(x, z) {
    var best = null;
    for (var i = 0; i < ruins.length; i++) {
      var f = ruins[i], at = f.body.position, size = f.body.userData.size;
      var reach = (size.x + size.z) / 2 + 3;
      if (Math.abs(x - at.x) > reach || Math.abs(z - at.z) > reach) continue;
      f.heights = f.heights || survey(f);
      var y = f.heights.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
      if (y !== undefined && !(best >= y)) best = y;
    }
    return best;
  }

  /* Rubble, broken stumps of wall, and the raw ends of what still stands. */
  /* A roof left standing over an opened timber house shows its inside: rafters
     down the slope, not one bare sheet. `height` (x, z) is the underside of
     the roof there, or null under open sky. */
  function rafters(size, eaves, height, block) {
    var half = [size.x / 2 - 0.2, size.z / 2 - 0.2];
    function at(axis, along, across) { return axis ? height(across, along) : height(along, across); }
    function rise(axis) {
      var low = Infinity, high = -Infinity;
      for (var s = -half[axis]; s <= half[axis]; s += 0.5) {
        var y = at(axis, s, 0.4);
        if (y !== null) { low = Math.min(low, y); high = Math.max(high, y); }
      }
      return high > low ? high - low : 0;
    }
    var axis = rise(0) >= rise(1) ? 0 : 1;      /* the way the roof slopes */
    for (var t = -half[1 - axis] + 0.2; t <= half[1 - axis]; t += 0.7) {
      var last = null;
      for (var s = -half[axis]; s <= half[axis]; s += 0.4) {
        var y = at(axis, s, t);
        /* short of the broken edge, where an end would stick out past it */
        if (y !== null && (y < eaves + 0.2 || at(axis, s + 0.3, t) === null)) y = null;
        if (y !== null && last !== null && Math.abs(y - last) < 0.45) {
          var lean = Math.atan2(y - last, 0.4), long = Math.hypot(0.4, y - last) + 0.02;
          var mid = s - 0.2, low = (y + last) / 2 - 0.2;    /* under it where it sags too */
          if (axis) block(t, low, mid, 0.09, 0.15, long, -lean, 0, 0, '#d9b184');
          else block(mid, low, t, long, 0.15, 0.09, 0, 0, lean, '#d9b184');
        }
        last = y;
      }
    }
  }

  /* (x, z) -> the lowest face above the eaves that looks down there, in the
     building's frame, or null. Read off the triangles once: hundreds of rays
     through the whole house would stall the collapse. */
  function underside(shell, body, eaves) {
    body.updateWorldMatrix(true, true);
    var toBody = new THREE.Matrix4().copy(body.matrixWorld).invert(), m = new THREE.Matrix4(), faces = [];
    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    shell.traverse(function (o) {
      if (!o.isMesh || o.userData.ruin) return;
      var pos = o.geometry.attributes.position, index = o.geometry.index;
      var count = index ? index.count : pos.count;
      m.multiplyMatrices(toBody, o.matrixWorld);
      for (var i = 0; i + 2 < count; i += 3) {
        [a, b, c].forEach(function (v, k) {
          v.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(m);
        });
        /* twice its area seen from above, negative when it looks up */
        var area = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
        if (area > 0.01 && Math.max(a.y, b.y, c.y) > eaves + 0.2) {
          faces.push([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, area]);
        }
      }
    });
    return function (x, z) {
      var low = null;
      for (var f of faces) {
        var u = ((f[3] - x) * (f[8] - z) - (f[6] - x) * (f[5] - z)) / f[9];
        var v = ((f[6] - x) * (f[2] - z) - (f[0] - x) * (f[8] - z)) / f[9];
        if (u < 0 || v < 0 || u + v > 1) continue;
        var y = u * f[1] + v * f[4] + (1 - u - v) * f[7];
        if (y > eaves + 0.05 && (low === null || y < low)) low = y;
      }
      return low;
    };
  }

  function buildRuin(f) {
    var body = f.body;
    /* what the wall is clad in says what a break shows, whatever the house */
    var timber = isTimber(body);
    var colours = timber ? ['#8a6a48', '#b9ae97', '#5a4a3a', '#cfc6b0'] :
      ['#9a5a46', '#8d877c', '#b7ad9d', '#6f4a3c'];
    var roofColour = body.userData.plan ? '#4d4845' : '#5b514a';
    var at = [], colour = [], paint = new THREE.Color(), seed = 1;
    function random() { seed = seed * 16807 % 2147483647; return seed / 2147483647; }
    var unit = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), v = new THREE.Vector3();
    var m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    /* what has been blocked out so far, as one mesh in parent */
    function debris(parent, name) {
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
      geo.computeVertexNormals();
      rubbleMaterial = rubbleMaterial || new THREE.MeshStandardMaterial({ vertexColors: true,
        roughness: 0.96, metalness: 0 });
      var mesh = new THREE.Mesh(geo, rubbleMaterial);
      mesh.name = name;
      mesh.userData.ruin = true;
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      mesh.updateWorldMatrix(false, false);
      return mesh;
    }
    function block(x, y, z, w, h, d, rx, ry, rz, css) {
      paint.set(css).convertSRGBToLinear().multiplyScalar(0.8 + random() * 0.35);
      m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), new THREE.Vector3(w, h, d));
      var pos = unit.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m);
        at.push(v.x, v.y, v.z);
        colour.push(paint.r, paint.g, paint.b);
      }
    }
    /* a mesh of their own in the house, so that they sag with the roof */
    if (f.rafters) { drop(f, f.rafters); remove(f.rafters); f.rafters = null; }
    if (timber && body.userData.size && f.bays.some(function (b) { return b.fallen; })) {
      var shell = body.levels ? body.levels[0].object : body, rubble = [at, colour];
      at = []; colour = [];
      rafters(body.userData.size, f.eaves, underside(shell, body, f.eaves), block);
      if (at.length) f.rafters = debris(shell, 'rafters');
      at = rubble[0]; colour = rubble[1];
    }
    f.bays.forEach(function (b) {
      if (!b.fallen) return;
      seed = 11 + b.i * 97 + b.j * 1009;
      var cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, w = b.x1 - b.x0, d = b.z1 - b.z0;
      var i;
      // Expose the perimeter beams of the adjoining rooms.
      SIDES.forEach(function (side) {
        var other = next(f, b, side);
        if (!other || !other.top || HOLLOW[body.name]) return;
        var x = cx + side[1] * w / 2, z = cz + side[2] * d / 2;
        // Match the slab positions used by exposedRoom.create.
        for (var floor = 1; floor < other.top; floor++) {
          var y = roomBase(body) + floor * f.rise;
          if (y + 1.4 >= f.eaves) break;
          block(x, y - 0.12, z, side[1] ? 0.24 : w, 0.24,
            side[2] ? 0.24 : d, 0, 0, 0, '#795641');
        }
      });
      /* the heap, highest in the middle of the bay */
      var base = body.userData.floorY || SKIRT;
      /* what had many storeys leaves a deeper heap, of larger lumps */
      var deep = LARGE[body.name] ? 1.5 : 0.3, lump = LARGE[body.name] ? 1.7 : 1;
      for (i = 0; i < 85; i++) {
        var u = random() + random() - 1, s = random() + random() - 1;
        var high = (1 - Math.abs(u)) * (1 - Math.abs(s));
        var size = (0.16 + random() * random() * 0.7) * lump;
        block(cx + u * w * 0.73, base + high * random() * deep, cz + s * d * 0.73,
          size, size * (0.3 + random() * 0.5), size * (0.5 + random()),
          (random() - 0.5) * 1.1, random() * 6.3, (random() - 0.5) * 1.1, colours[i % 4]);
      }
      /* broken joists and pieces of roof */
      for (i = 0; i < 4; i++) {
        block(cx + (random() - 0.5) * w * 0.7, base + 0.1 + random() * 0.15, cz + (random() - 0.5) * d * 0.7,
          1.4 + random() * 1.4, 0.09, 0.14, 0, random() * 6.3, (random() - 0.5) * 0.2, '#6b4d33');
        if (i < 2) block(cx + (random() - 0.5) * w * 0.5, base + 0.08 + random() * 0.12,
          cz + (random() - 0.5) * d * 0.5, 1 + random(), 0.08, 0.8 + random(),
          (random() - 0.5) * 0.25, random() * 6.3, (random() - 0.5) * 0.25, roofColour);
      }
      /* The larger wall cores also obstruct vehicles. */
      if (largeIn(b)) {
        var big = largeIn(b);
        block(big.x, 0.45, big.z, big.hx * 2, 0.9, big.hz * 2, 0, 0, 0, colours[0]);
        block(big.x + 0.1, 0.98, big.z - 0.05, big.hx * 1.3, 0.3, big.hz * 1.4, 0.2, 0.3, 0.15, colours[1]);
      }
      /* stumps of the outer walls */
      Object.keys(b.walls).forEach(function (k) {
        var wall = b.walls[k], length = Math.hypot(wall.bx - wall.ax, wall.bz - wall.az);
        var n = Math.ceil(length / 0.32);
        for (var j = 0; j < n; j++) {
          var t = (j + 0.5) / n, high = SKIRT + (random() < 0.2 ? 0.02 : 0.05 + random() * 0.1);
          block(wall.ax + (wall.bx - wall.ax) * t - wall.nx * 0.1, high / 2,
            wall.az + (wall.bz - wall.az) * t - wall.nz * 0.1,
            wall.nx ? 0.2 : length / n + 0.01, high, wall.nx ? length / n + 0.01 : 0.2, 0, 0, 0,
            colours[random() < 0.8 ? 0 : 2]);
        }
      });
    });
    unit.dispose();
    if (f.ruin) remove(f.ruin);
    f.ruin = debris(body, 'ruin');
    openRooms(f, colours[0], timber && (body.userData.wallColour || colours[1]));
  }

  /* The ground floor of the rooms laid open. The hospital has floors of its
     own at every storey's height: these lie just under them, not across them. */
  function roomBase(body) {
    return body.name === 'hospital' ? -0.07 : body.userData.floorY || 0.3;
  }

  function openRooms(f, brick, boards) {
    var body = f.body;
    if (f.rooms) remove(f.rooms);
    /* a shop hit before anybody came near it still shows its own fittings */
    if (body.userData.premises && RC.homes && RC.homes.furnish) RC.homes.furnish(body);
    f.rooms = HOLLOW[body.name] ? null : RC.models.exposedRoom.create({ bare: !!LARGE[body.name], storey: f.rise, bays: f.bays, brick: brick, boards: boards || null, real: !!insideOf(body),
      base: roomBase(body), laid: body.name === 'hospital',
      next: function (bay, side) { return next(f, bay, side); },
      top: f.eaves });
    if (f.rooms) {
      f.rooms.userData.ruin = true;
      body.add(f.rooms);
      f.rooms.updateWorldMatrix(false, false);
    }
    // Use the actual furnished rooms if already available. Otherwise
    // exposedRoom supplies the furnishings without baking a new house.
    f.inside = f.inside || insideOf(body);
    f.cut = !!f.inside;
  }

  /* its furnished ground floor stands open to be seen */
  function furnished(body) {
    var f = frames.get(body);
    return !!f && !!f.real;
  }

  var roomCopy = null;
  /* the furnished rooms of a ruin: js/models/collapse-interiors.js */
  function roomCopies() {
    return roomCopy || (roomCopy = RC.models.collapseInteriors.create({
      carve: carve, bent: bentCopy, hang: hangCut, drop: drop, publish: straight }));
  }

  /* what of the rooms is gone with the bays that are down, and with those
     `coming` down to `level` storeys */
  function goneFromRooms(f, coming, level) {
    var boxes = [];
    f.bays.forEach(function (b) {
      var top = coming.indexOf(b) < 0 ? b.top : level;
      if (top < f.storeys) boxes.push(reachOf(b, top ? top * f.storey : SKIRT, 40));
    });
    return boxes.concat(f.cuts || []);
  }

  function cutInside(f) {
    f.cut = false;
    roomCopies().request(f, goneFromRooms(f, [], 0));
  }

  /* rooms made anew since the ruin was opened: theirs are the ones to copy */
  function renewRooms(f) {
    var inside = f.inside && insideOf(f.body);
    if (!inside || inside === f.inside) return;
    f.inside.traverse(function (o) { drop(f, o); });
    f.inside = inside;
    f.cut = true;
  }

  /* Broken faces and windows that went down with their bay. */
  function tidy(f) {
    RC.models.fracturedWall.collapse(f.body, bayDown);
    panes = panes.filter(function (p) {
      if (p.body !== f.body) return true;
      /* each half by itself: one over a gap would hang in the air */
      var halves = [-1, 1].filter(function (side) {
        return !bayDown(f.body, p.at.x + p.along.x * side * p.w / 4, p.at.z + p.along.z * side * p.w / 4);
      });
      if (halves.length === 2) return true;
      if (halves.length === 1) {
        if (!p.cut) {
          p.cut = true;
          var shift = p.along.clone().multiplyScalar(halves[0] * p.w / 4);
          p.mesh.scale.x = 0.5;
          p.mesh.position.add(shift);
          /* every end of the pane's spring is the half's from now on */
          [p.sagFrom, p.sagTo, p.sagWas && p.sagWas.position].forEach(function (v) { if (v) v.add(shift); });
        }
        return true;
      }
      p.mesh.userData.dispose();
      if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
      return false;
    });
    /* the body's own list follows the filter, so paneAt finds what stayed */
    panesOfBody.set(f.body, panes.filter(function (p) { return p.body === f.body; }));
  }

  /* Is the bay at (x, z), or the nearest to it, down? */
  function bayDown(obj, x, z) {
    var f = frames.get(obj);
    if (!f || !f.down) return false;
    var at = obj.worldToLocal(new THREE.Vector3(x, 0, z)), best = null, near = Infinity;
    f.bays.forEach(function (b) {
      var d = Math.hypot(Math.max(b.x0 - at.x, 0, at.x - b.x1), Math.max(b.z0 - at.z, 0, at.z - b.z1)) +
        0.01 * Math.hypot((b.x0 + b.x1) / 2 - at.x, (b.z0 + b.z1) / 2 - at.z);
      if (d < near) { near = d; best = b; }
    });
    return !!best && best.fallen;
  }

  /* how many storeys still stand at (x, z), the floors below that number;
     null while nothing of it has come down */
  function storeysAt(obj, x, z) {
    var f = frames.get(obj);
    if (!f || !f.hurt) return null;
    var at = obj.worldToLocal(new THREE.Vector3(x, 0, z)), best = null, near = Infinity;
    f.bays.forEach(function (b) {
      var d = Math.hypot(Math.max(b.x0 - at.x, 0, at.x - b.x1), Math.max(b.z0 - at.z, 0, at.z - b.z1)) +
        0.01 * Math.hypot((b.x0 + b.x1) / 2 - at.x, (b.z0 + b.z1) / 2 - at.z);
      if (d < near) { near = d; best = b; }
    });
    return best ? best.top : null;
  }

  function fallen(obj) {
    var f = frames.get(obj);
    return !!(f && f.hurt);
  }

  /* The underside of the first floor of a broken building at (x, z), or
     null. A metre round it counts: a car's nose is inside before its middle. */
  function ceilingAt(x, z) {
    var found = null;
    frames.forEach(function (f, body) {
      if (found !== null || !f.hurt) return;
      var size = body.userData.size, at = body.worldToLocal(new THREE.Vector3(x, 0, z));
      if (!size || Math.abs(at.x) > size.x / 2 + 1 || Math.abs(at.z) > size.z / 2 + 1) return;
      found = (body.userData.floorY || 0.3) + Math.min(f.storey, f.rise);    /* as exposed-room.js builds it */
    });
    return found;
  }

  /* How far along the way from (ax, az) to (bx, bz) a ground wall of a
     broken building still stands: 0..1, 1 where the way is clear. The drawn
     walls face outward only, so a look from inside goes through them. */
  function sightAt(ax, az, bx, bz) {
    var first = 1;
    frames.forEach(function (f, body) {
      if (!f.hurt) return;
      var a = body.worldToLocal(new THREE.Vector3(ax, 0, az));
      var b = body.worldToLocal(new THREE.Vector3(bx, 0, bz));
      var dx = b.x - a.x, dz = b.z - a.z;
      f.walls.forEach(function (w) {
        if (w.level || !live(w)) return;
        var ex = w.bx - w.ax, ez = w.bz - w.az, turn = dx * ez - dz * ex;
        if (!turn) return;
        var t = ((w.ax - a.x) * ez - (w.az - a.z) * ex) / turn;
        var u = ((w.ax - a.x) * dz - (w.az - a.z) * dx) / turn;
        if (t > 0 && t < first && u >= 0 && u <= 1) first = t;
      });
    });
    return first;
  }

  /* The one piece of a fallen bay too big to climb or drive over. */
  function largeIn(b) { return b.core; }

  // Plain local coordinates, safe to serialize without scene references.
  function snapshot(body) {
    var f = frames.get(body);
    if (!f || !f.hurt && !f.walls.some(function (w) { return w.broken || w.taken || w.bearing < 1; })) return null;
    return { version: changes, storey: f.storey,
      bays: f.bays.map(function (b) {
        return { x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, top: b.top };
      }),
      walls: f.walls.filter(live).map(function (w) {
        return { ax: w.ax, az: w.az, bx: w.bx, bz: w.bz, level: w.level };
      }),
      rubble: f.bays.filter(function (b) { return b.settled && b.core; })
        .map(function (b) { return Object.assign({}, b.core); }) };
  }

  /* Is there a broken wall at this place (in the building's own frame)? */
  function holed(obj, x, y, z) {
    var f = frames.get(obj);
    return !!f && f.walls.some(function (w) {
      return w.broken && y >= w.level * f.storey && y < (w.level + 1) * f.storey &&
        x > Math.min(w.ax, w.bx) - 0.15 && x < Math.max(w.ax, w.bx) + 0.15 &&
        z > Math.min(w.az, w.bz) - 0.15 && z < Math.max(w.az, w.bz) + 0.15;
    });
  }

  /* Ground floor gaps in the building's own frame: at broken walls, and the
     whole of a fallen bay. whole is false once any floor is missing. */
  /* where a plane has carried into a building's floors (jet-breach.js) */
  function breaches(obj) {
    var f = frames.get(obj);
    return f && f.breaches || [];
  }

  /* The opening a broken ground panel leaves: inset along the wall so the
     panels beside it keep their edge, out through the wall's depth — deep
     enough for the lining. Shared by the holes a walker may pass and the
     notch that cuts the drawn cladding, so what is seen matches what is
     passable. */
  function holeOf(w) {
    var x = w.nx ? 0.45 : -0.15, z = w.nz ? 0.45 : -0.15;
    return { x0: Math.min(w.ax, w.bx) - x, x1: Math.max(w.ax, w.bx) + x,
      z0: Math.min(w.az, w.bz) - z, z1: Math.max(w.az, w.bz) + z };
  }

  /* Every place a damaged building may be seen through, as
     [x0, x1, y0, y1, z0, z1] in its own frame. Null while it moves, once any
     of it is down, or when no hole is known (js/world/indoor-visibility.js). */
  function sightHoles(body) {
    var f = frames.get(body);
    if (!f || f.hurt || f.down || busy(body) || shaping(f) || f.notches && f.notches.length) return null;
    var holes = (f.cuts || []).slice();
    f.walls.forEach(function (w) {
      if (!w.broken) return;
      var h = holeOf(w), y = w.level * f.storey;
      holes.push([h.x0, h.x1, y, y + f.storey, h.z0, h.z1]);
    });
    (RC.models.fracturedWall.pieces(body) || []).forEach(function (p) {
      if (!p.detached && !p.removed) return;
      var c = p.center, s = p.size;
      holes.push([c.x - s.x / 2, c.x + s.x / 2, c.y - s.y / 2, c.y + s.y / 2, c.z - s.z / 2, c.z + s.z / 2]);
    });
    if (RC.vehicleBreach) {
      var floor = body.userData.floorY || 0;
      RC.vehicleBreach.gaps({ shell: body }).forEach(function (g) {
        holes.push([g.x0, g.x1, floor, floor + DOOR.h, g.z0, g.z1]);
      });
    }
    return holes.length ? holes : null;
  }

  function openings(obj) {
    var f = frames.get(obj);
    if (!f || !f.down && !f.walls.some(function (w) { return w.broken && !w.level; })) return null;
    if (f.open && f.open.version === changes) return f.open;
    var holes = f.walls.filter(function (w) { return w.broken && !w.level; }).map(holeOf)
      .concat(f.gaps || []);
    var gone = f.bays.filter(function (b) { return b.fallen; }).map(function (b) {
      var r = reachOf(b, 0, 0);
      return { x0: r[0], x1: r[1], z0: r[4], z1: r[5] };
    });
    f.open = { version: changes, holes: holes, gone: gone,
      whole: f.bays.every(function (b) { return b.top === f.storeys; }),
      cores: f.bays.filter(function (b) { return b.settled && b.core; }).map(function (b) {
        var c = b.core;
        return { x0: c.x - c.hx, x1: c.x + c.hx, z0: c.z - c.hz, z1: c.z + c.hz, top: c.height };
      }).concat(fallenSolids(obj)) };
    return f.open;
  }

  /* what lies too high to climb, in the building's own frame */
  function fallenSolids(obj) {
    return (RC.structuralDebris ? RC.structuralDebris.blockers(obj) : []).map(function (q) {
      var a = obj.worldToLocal(new THREE.Vector3(q.x0, 0, q.z0)), b = obj.worldToLocal(new THREE.Vector3(q.x1, 0, q.z1));
      return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z),
        top: q.top - obj.position.y };
    });
  }

  function follow(obj, part) {
    var f = frames.get(obj);
    if (f && f.real) roomCopies().follow(f, part);
  }

  /* What is solid now: the bays that stand and the large rubble. Where a
     bay is down, the low rest can be driven and walked over. */
  /* Once a ground wall is through, only the lengths still standing and the
     large rubble are solid: a way leads through the gap and across what is
     left of the rooms. */
  /* The boxes less a gap torn through them: up to four pieces of each. */
  function lessGap(list, g) {
    var out = [];
    list.forEach(function (b) {
      var x0 = b.x - b.hx, x1 = b.x + b.hx, z0 = b.z - b.hz, z1 = b.z + b.hz;
      if (x1 <= g.x0 || x0 >= g.x1 || z1 <= g.z0 || z0 >= g.z1) { out.push(b); return; }
      function keep(ax0, ax1, az0, az1) {
        if (ax1 - ax0 > 0.001 && az1 - az0 > 0.001)
          out.push({ x: (ax0 + ax1) / 2, z: (az0 + az1) / 2,
            hx: (ax1 - ax0) / 2, hz: (az1 - az0) / 2 });
      }
      keep(x0, g.x0, z0, z1);
      keep(g.x1, x1, z0, z1);
      keep(Math.max(x0, g.x0), Math.min(x1, g.x1), z0, g.z0);
      keep(Math.max(x0, g.x0), Math.min(x1, g.x1), g.z1, z1);
    });
    return out;
  }

  function footprint(obj) {
    var f = frames.get(obj);
    if (!f || !f.down && !f.walls.some(function (w) { return w.broken && !w.level; })) return null;
    var list = [];
    f.walls.forEach(function (w) {
      if (w.level || !live(w)) return;
      /* its outer face where the whole building's was */
      list.push({ x: (w.ax + w.bx) / 2 - w.nx * WALL, z: (w.az + w.bz) / 2 - w.nz * WALL,
        hx: w.nx ? WALL : Math.abs(w.bx - w.ax) / 2, hz: w.nz ? WALL : Math.abs(w.bz - w.az) / 2 });
    });
    partitions(f).forEach(function (c) {
      list.push({ x: (c.x0 + c.x1) / 2, z: (c.z0 + c.z1) / 2, hx: (c.x1 - c.x0) / 2, hz: (c.z1 - c.z0) / 2 });
    });
    f.bays.forEach(function (b) {
      var big = b.fallen && b.settled && largeIn(b);
      if (big) list.push(Object.assign({}, big));
    });
    /* gaps torn through the walls count too: the car passes where they are */
    if (f.gaps) f.gaps.forEach(function (g) { list = lessGap(list, g); });
    return list;
  }

  function scrap(piece) {
    if (piece.parent) piece.parent.remove(piece);
    piece.children.forEach(function (m) { m.geometry.dispose(); });
  }

  /* js/models/fall-load.js, given what it needs of a frame */
  var loads = null;

  function fallLoads() {
    if (!loads && RC.models.fallLoad) {
      loads = RC.models.fallLoad.frames({ wallsAt: wallsAt, columnsAt: columnsAt, live: live,
        upright: upright, next: next, sides: SIDES, framed: framed });
    }
    return loads;
  }

  function land(p) {
    var load = fallLoads();
    hurt(p.f.body);
    p.bays.forEach(function (b) {
      if (!p.level) b.settled = true;
      var area = (b.x1 - b.x0) * (b.z1 - b.z0);
      var energy = area * (b.drop / p.f.storey) * 210 * 9.81 * b.drop;
      /* the concrete floors of a large building catch what lands on them */
      function strike(bay, level, fraction) {
        if (framed(p.f.body)) return;
        var supports = Object.values(wallsAt(bay, level)).filter(live);
        supports.forEach(function (w) {
          if (!load || !load.struck(w)) w.taken += energy * fraction / supports.length;
        });
      }
      if (p.level) strike(b, load ? load.level(b, p.level) : p.level - 1, 0.4);
      SIDES.forEach(function (side) {
        var neighbour = next(p.f, b, side);
        if (neighbour && !p.bays.includes(neighbour)) strike(neighbour, p.level, 0.06);
      });
    });
    shed(p.f);
    changes++;
  }

  /* The glass of a struck window needs its own shaders and pictures. Draw a
     broken pane once, under the ground, before there is one to strike: else
     the frame of the first blow builds them. It stays, hidden, since the
     shaders go when the last material using them does. */
  var warm = null, warmed = 0;

  function warmUp() {
    if (warmed > 2 || !RC.models.brokenPane || !RC.glassCrack) return;
    if (!warm) {
      warm = new THREE.Group();
      [false, true].forEach(function (clear) {
        var at = new THREE.Vector3(0, -30, 0);
        var pane = RC.models.brokenPane.create({ center: at, normal: new THREE.Vector3(0, 0, 1),
          width: 1, height: 1, clear: clear });
        pane.userData.hit(at, 8);
        pane.traverse(function (o) { o.frustumCulled = false; });
        warm.add(pane);
      });
      RC.core.scene.add(warm);
    }
    if (++warmed > 2) warm.visible = false;
  }

  /* A blast breaks hundreds of windows, each a few draw calls of its own:
     those far from the eye show less, the farthest nothing, until it is
     nearer again. */
  var PANE_FINE = 60, PANE_SEEN = 140;

  function thin() {
    var eye = RC.camera && RC.camera.camera && RC.camera.camera.position;
    if (!eye) return;
    panes.forEach(function (p) {
      var d = Math.hypot(eye.x - p.at.x, eye.z - p.at.z);
      p.mesh.visible = !p.fallen && d < PANE_SEEN && !tornOut(p.body, p.at);
      if (p.mesh.userData.far) p.mesh.userData.far(d > PANE_FINE);
    });
  }

  var SPIN_MOST = 0.6;          /* rad/s a sagging joint can have built up */

  /* how the bending roof under these parts is moving, in the world */
  function motionOf(parts) {
    var points = [], rates = [], p = new THREE.Vector3();
    parts.forEach(function (part) {
      if (!part.bent) return;
      var at = (part.whole || part.geo).attributes.position, move = RC.models.supportMotion.rate(part.bent);
      var turn = new THREE.Matrix3().setFromMatrix4(part.mesh.matrixWorld);
      for (var i = 0; i < at.count; i++) {
        p.fromBufferAttribute(at, i).applyMatrix4(part.mesh.matrixWorld);
        points.push(p.x, p.y, p.z);
        p.fromArray(move, i * 3).applyMatrix3(turn);
        rates.push(p.x, p.y, p.z);
      }
    });
    return RC.models.supportMotion.fit(points, rates);
  }

  /* one slab at time t of its collapse: sagging on its joint until that lets
     go, then loose (js/structural-debris.js) */
  function letGo(p, s, t) {
    var debris = RC.structuralDebris;
    if (p.rubble) return;           /* laid where it ends up */
    if (!debris) return RC.roofDebris.step(s, t);
    if (s.body) {
      if (s.body.asleep && !s.settled) {
        s.settled = true;
        /* one lying on a car blocks, and is stood on, once the car has left */
        debris.settle(s.body, p.f.body, s.body.on && {
          block: p.f.body.position.y, after: function () { p.f.heights = null; } });
      }
      return;
    }
    RC.roofDebris.step(s, Math.min(t, s.delay));
    if (t < s.delay) return;
    var going = RC.models.supportMotion.release(RC.roofDebris.step, s);
    p.floor = p.floor || fallLoads() && fallLoads().floorUnder(p.f) || undefined;
    s.body = debris.body(s.g, { v: going.v, w: going.w, floor: p.floor, up: s.normal, site: siteOf(p.f) });
  }

  function struck(s, before, t) {
    if (!s.body) return s.drop > 1.5 && before < s.lands && t >= s.lands;
    if (s.heard || s.drop <= 1.5 || s.body.hit < 3) return false;
    return s.heard = true;
  }

  function update(dt) {
    if (RC.structuralDebris) RC.structuralDebris.step(dt);
    if (RC.buildingRestoration) RC.buildingRestoration.update(dt);
    if (RC.interiorColumns) RC.interiorColumns.update();
    warmUp();
    thin();
    RC.rotorStrike.update(dt);
    var busy = [];
    frames.forEach(function (f) {
      shell('stand', f);
      if (!f.wave && f.notches && f.notches.length && !f.notching) {
        f.notching = notch(f, f.notches.splice(0));
      }
      if (f.notching) {
        busy.push(f);
        flex(f, dt);                               /* the wall goes on moving */
        return;
      }
      if (f.loose) rest(f);
      /* rooms furnished since a house was opened are cut open too */
      if (f.exposed && f.opened &&
          furnishedRooms(f.body).some(function (room) { return !f.opened.includes(room); })) {
        f.notches = (f.notches || []).concat(f.exposed);
        f.opened = null;
      }
      if (f.wait > 0 && (f.wait -= dt) <= 0) straight(f.body, function () { settle(f); });
      if (f.creak > 0 && (f.creak -= dt) <= 0) straight(f.body, function () { give(f); });
      /* rooms finished, or made anew, since it was bent */
      if (f.bent && (insideOf(f.body) !== f.rooted || distantOf(f.body) !== f.distant)) {
        straight(f.body, function () {});
      }
      flex(f, dt);
      renewRooms(f);
      if (f.cut && f.inside) cutInside(f);
      if (f.wave || f.cutting || f.todo.length) busy.push(f);
    });
    if (busy.length) share(busy);
    /* last, so that all the work above sees the buildings as they are */
    frames.forEach(function (f) { if (f.razed && f.wave) shell('sink', f, dt); });
    RC.models.fracturedWall.update(dt);
    RC.models.interiorDamage.update();
    /* a wall's skin gone: the rooms behind the hole are wanted now */
    if (RC.models.interiorDamage.newlyHoled) RC.models.interiorDamage.newlyHoled().forEach(function (body) {
      tell('rc:wall-holed', { body: body });
    });
    if (RC.structuralParts) RC.structuralParts.update(dt);
    if (RC.residentialExtensions) RC.residentialExtensions.update(dt);
    if (RC.models.canopyParts) RC.models.canopyParts.update(dt);
    for (var i = falling.length - 1; i >= 0; i--) {
      var p = falling[i];
      if (!p.ready) continue;
      var before = p.t;
      p.t = Math.min(p.time, p.t + dt);
      var k = Math.min(1, p.t / p.fall);
      var thud = null;
      p.slabs.forEach(function (s) {
        letGo(p, s, p.t);
        /* the big ones are heard and seen striking, one after another */
        if (struck(s, before, p.t)) {
          if (!s.secondary) {
            s.secondary = true;
            if (fallLoads() && fallLoads().secondary(p.f, s.supportBay, p.level, s.drop)) shed(p.f);
          }
          thud = s;
        }
      });
      if (thud && RC.impactDebris && !(p.thudded > p.t - 0.25)) {
        p.thudded = p.t;
        RC.impactDebris.emit('masonry', thud.g.position, new THREE.Vector3(0, 1, 0), 9);
      }
      if (k > 0.55 && !p.dusted) {
        p.dusted = true;
        if (RC.impactDebris) {
          var kind = isTimber(p.f.body) ? 'timber' : 'masonry';
          RC.impactDebris.emit(kind, p.at, p.out, 18);
          RC.impactDebris.emit('glass', p.at, p.out, 12);
        }
        if (RC.audio && RC.audio.crash) RC.audio.crash(0.8);
      }
      /* one a car has woken again is waited for, not merged where it is */
      if (p.t < p.time || p.slabs.some(function (s) {
        return s.body && !(s.settled && s.body.asleep);
      })) continue;
      /* the sections lie on the heap */
      if (RC.structuralDebris) {
        RC.structuralDebris.block(p.f.body, p.slabs.map(function (s) { return s.g; })
          .filter(function (g) { return !g.userData.high && !g.userData.held; }), p.f.body.position.y);
      }
      land(p);
      /* one on a car may yet fall further: it keeps its own mesh */
      var slabs = p.slabs.map(function (s) { return s.g; });
      RC.roofDebris.batch(slabs.filter(function (g) { return !g.userData.held; })).forEach(function (g) {
        RC.core.scene.add(g);
        p.f.pieces.push(g);
      });
      slabs.forEach(function (g) { if (g.userData.held) p.f.pieces.push(g); });
      p.f.heights = null;       /* more to stand on */
      falling.splice(i, 1);
    }
  }

  function unmake(f) {
    shell('end', f);
    dropRooms(f);
    unwarp(f);
    if (f.cutting || f.real) roomCopies().release(f);
    Array.from(f.kept.keys()).forEach(function (mesh) { drop(f, mesh); });
    f.pieces.forEach(scrap);
    (f.edges || []).forEach(function (edge) {
      if (edge.parent) edge.parent.remove(edge);
      edge.geometry.dispose();
    });
    f.edges = [];
    f.saved.forEach(function (s) {
      s.mesh.geometry.dispose();
      if (s.bare !== s.mesh.geometry) s.bare.dispose();
      s.mesh.geometry = s.was;
    });
    if (f.ruin) remove(f.ruin);
    if (f.rafters) remove(f.rafters);
    if (f.rooms) remove(f.rooms);
    if (f.wave) f.wave.return();
    if (hangarOf(f.body)) hangarOf(f.body).draw(f.body);
    f.body.userData.damageStamp = (f.body.userData.damageStamp || 0) + 1;
  }

  function rebuild() {
    falling.forEach(function (p) {
      p.slabs.forEach(function (s) { scrap(s.g); });
    });
    falling = [];
    if (RC.structuralDebris) RC.structuralDebris.clear();
    frames.forEach(unmake);
    RC.models.interiorDamage.clear();
    frames.clear();
    ruins = [];
    changes++;
  }

  /* A bumper on porch post i: the J it took to break it, or 0 if it holds. */
  function post(home, i, joules, contact) {
    /* a canopy stands when the walls are gone */
    var canopy = !!(RC.models.canopyParts && RC.models.canopyParts.owns(home));
    var parts = canopy ? RC.models.canopyParts : RC.structuralParts;
    if (!parts || !canopy && fallen(home)) return 0;
    var cost = 0;
    straight(home, function () {
      cost = parts.strike(home, i, joules, { x: -contact.nx, z: -contact.nz });
    });
    if (cost) { changes++; hurt(home); }
    return cost;
  }

  /* What drives into an inner column (js/models/interior-columns.js) wears
     it down; returns what breaking it took of those joules, 0 while it holds. */
  function column(body, i, joules) {
    var f = frameOf(body), c = f.columns[i], load = joules - SHRUG;
    if (!c || !upright(c) || load <= 0) return 0;
    var cost = 0;
    hurt(body);
    straight(body, function () {
      if (c.taken + load >= c.holds) {
        cost = SHRUG + c.holds - c.taken;
        breakColumn(f, c);
      } else changes++;
      c.taken += load;
      settle(f);
    });
    return cost;
  }

  function hit(obj, contact, speed, wallSpot, painted, mass) {
    if (speed >= 1) hurt(buildingOf(obj));
    var body = buildingOf(obj);
    straight(body, function () {
      if (RC.residentialExtensions &&
          RC.residentialExtensions.hit(body, contact, 0.5 * (mass || 1400) * speed * speed)) changes++;
      blow(obj, contact, speed, wallSpot, painted, mass);
    });
  }

  /* The walls between the rooms of a broken house, less where one has been
     driven through, as [{ x0, x1, z0, z1 }] in the house's own frame. */
  function roomWalls(f) {
    var inside = f.inside || insideOf(f.body), size = f.body.userData.size;
    return ((inside && inside.userData.colliders) || []).filter(function (c) {
      /* the outer walls answer for themselves */
      return c.wall && !(size && (Math.abs(c.x0 + c.x1) > size.x - 1 || Math.abs(c.z0 + c.z1) > size.z - 1));
    });
  }

  function partitions(f) {
    var list = roomWalls(f);
    (f.gaps || []).forEach(function (g) {
      var left = [];
      list.forEach(function (c) {
        if (c.x1 <= g.x0 || c.x0 >= g.x1 || c.z1 <= g.z0 || c.z0 >= g.z1) return left.push(c);
        var axis = c.x1 - c.x0 > c.z1 - c.z0 ? 'x' : 'z';
        [[c[axis + '0'], g[axis + '0']], [g[axis + '1'], c[axis + '1']]].forEach(function (end) {
          if (end[1] - end[0] < 0.05) return;
          var part = Object.assign({}, c);
          part[axis + '0'] = end[0];
          part[axis + '1'] = end[1];
          left.push(part);
        });
      });
      list = left;
    });
    return list;
  }

  /* The hole broken through it, course by course, so its edges are torn. */
  function ragged(gap, alongX, floor) {
    var boxes = [], seed = gap.x0 * 7.3 + gap.z0 * 3.1;
    function jag() { seed += 1.7; var s = Math.sin(seed * 12.9898) * 43758.5453; return s - Math.floor(s); }
    for (var i = 0; i < 9; i++) {
      var from = (alongX ? gap.x0 : gap.z0) + 0.05 + (jag() - 0.5) * 0.35;
      var to = (alongX ? gap.x1 : gap.z1) - 0.05 + (jag() - 0.5) * 0.35;
      if (i === 8) { from += 0.3; to -= 0.5; }
      boxes.push(alongX ? [from, to, floor + i * 0.24, floor + (i + 1) * 0.24, gap.z0, gap.z1] :
        [gap.x0, gap.x1, floor + i * 0.24, floor + (i + 1) * 0.24, from, to]);
    }
    return boxes;
  }

  /* The car against a wall between two rooms: studs and plaster give way at
     walking pace and more. True when the blow was on such a wall. */
  function studBlow(body, contact, speed) {
    var f = frames.get(body);
    if (!f || !openings(body)) return false;
    var at = body.worldToLocal(new THREE.Vector3(contact.x, 0, contact.z));
    /* from outside it is the outer wall that takes it, also where one meets */
    var size = body.userData.size;
    if (size && (Math.abs(at.x) > size.x / 2 - 0.3 || Math.abs(at.z) > size.z / 2 - 0.3)) return false;
    var wall = partitions(f).filter(function (c) {
      return at.x > c.x0 - 0.3 && at.x < c.x1 + 0.3 && at.z > c.z0 - 0.3 && at.z < c.z1 + 0.3;
    })[0];
    if (!wall) return false;
    if (speed < STUDS) return true;
    var alongX = wall.x1 - wall.x0 > wall.z1 - wall.z0;
    var gap = alongX ? { x0: at.x - GAP, x1: at.x + GAP, z0: wall.z0 - 0.05, z1: wall.z1 + 0.05 } :
      { x0: wall.x0 - 0.05, x1: wall.x1 + 0.05, z0: at.z - GAP, z1: at.z + GAP };
    (f.gaps = f.gaps || []).push(gap);
    changes++;
    body.userData.damageStamp = (body.userData.damageStamp || 0) + 1;
    var floor = body.userData.floorY || 0.3;
    RC.models.interiorDamage.gap(body, ragged(gap, alongX, floor), alongX, roomWalls(f));
    if (RC.impactDebris) {
      RC.impactDebris.emit('timber', { x: contact.x, y: RC.car.groundHeight(contact.x, contact.z) + 0.9,
        z: contact.z }, { x: contact.nx, y: 0, z: contact.nz }, Math.max(speed, 8));
    }
    return true;
  }

  /* A blow that opened a house's wall takes the studs and boards in the hole
   * with it: a box along the struck wall, through its thickness, at the
   * height a car reaches, pushed in the way the blow went. */
  function hitWreck(body, contact, speed, mass) {
    var f = frameOf(body);
    if (!structureOf(f)) return;
    var joules = 0.5 * (mass || 1400) * speed * speed;
    if (joules <= SHRUG) return;
    var at = body.worldToLocal(new THREE.Vector3(contact.x, 0, contact.z));
    var floor = body.userData.floorY || 0;
    var wide = Math.min(1.4, 0.5 + speed * 0.03);
    var ax = -contact.nz, az = contact.nx;      /* along the struck wall */
    var box = [at.x - Math.abs(ax) * wide - Math.abs(contact.nx) * WALL,
      at.x + Math.abs(ax) * wide + Math.abs(contact.nx) * WALL,
      floor + 0.1, floor + 2.0,
      at.z - Math.abs(az) * wide - Math.abs(contact.nz) * WALL,
      at.z + Math.abs(az) * wide + Math.abs(contact.nz) * WALL];
    box.struck = true;
    wreck(f, box, joules,
      new THREE.Vector3(contact.nx, 0, contact.nz).multiplyScalar(-Math.min(6, Math.sqrt(joules / 8000))));
  }

  function blow(obj, contact, speed, wallSpot, painted, mass) {
    var body = buildingOf(obj);
    if (studBlow(body, contact, speed)) return;
    var timber = isTimber(body);
    pictured(body);                   /* read while it is whole */
    var down = bayDown(body, contact.x, contact.z);
    var glass = down ? null : strikeWindows(obj, contact, speed);
    if (!fallen(body)) strikeRailings(body, contact, speed);
    var spot = null;
    if ((body.name === 'house' || body.name === 'shop') && painted && !glass) {
      var found = painted();
      if (found) glass = strikePainted(body, speed, found);
    }
    /* a shop front is all window where one was struck: no wall to break */
    if (!down && speed >= PATCH_SPEED && !(glass && !SOLID[body.name])) {
      spot = breakWall(obj, contact, speed);
    }
    /* the studs and boards in the hole the blow opened go with the wall */
    if (spot) hitWreck(body, contact, speed, mass);
    strain(body, contact, 0.5 * (mass || 1400) * speed * speed);
    if (!RC.impactDebris || speed < PATCH_SPEED) return;
    var normal = { x: contact.nx, y: 0, z: contact.nz };
    var point = { x: contact.x, y: RC.car.groundHeight(contact.x, contact.z) + 0.55, z: contact.z };
    if (!spot && !glass) RC.impactDebris.emit(timber ? 'timber' : 'masonry', point, normal, speed);
    if (glass && glass.gone > 0) {
      RC.impactDebris.emit('glass', glass.point, glass.normal, speed);
    } else if (timber && speed >= 14) RC.impactDebris.emit('glass', point, normal, speed);
    /* shop frames are metal; a house's are wood */
    if (glass && speed >= 10 && !SOLID[body.name]) RC.impactDebris.emit('metal', glass.point, glass.normal, speed);
  }

  function clear() {
    RC.rotorStrike.clear();
    rebuild();     /* first: a railing was taken before any of it fell */
    if (RC.structuralParts) RC.structuralParts.clear();
    if (RC.residentialExtensions) RC.residentialExtensions.clear();
    if (RC.models.canopyParts) RC.models.canopyParts.clear();
    if (RC.models.airfieldFittings) RC.models.airfieldFittings.clear();
    if (RC.models.civicFittings) RC.models.civicFittings.clear();
    RC.models.fracturedWall.clear();
    if (RC.vehicleBreach) RC.vehicleBreach.clear();
    if (RC.buildingParts) RC.buildingParts.mend();
    panes.forEach(function (p) {
      p.mesh.userData.dispose();
      if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
    });
    for (var i = rails.length - 1; i >= 0; i--) {
      rails[i].mesh.geometry.dispose();
      rails[i].mesh.geometry = rails[i].was;
    }
    rails = [];
    panes = [];
    panesOfBody = new Map();
    damaged.clear();
    if (RC.buildingRegistry) RC.buildingRegistry.clear();
    if (RC.buildingRestoration) RC.buildingRestoration.clear();
    tell('rc:structure-restored', {});
  }

  function revision(body) { return body.userData.damageStamp || 0; }

  function busy(body) {
    var f = frames.get(body);
    return !!f && (f.wait > 0 || f.creak > 0 || !!f.wave || falling.some(function (p) { return p.f === f; }));
  }

  /* One building as built. What was looted or taken stays so. */
  function restore(body) {
    if (!damaged.delete(body)) return false;
    falling = falling.filter(function (p) {
      if (p.f.body !== body) return true;
      p.slabs.forEach(function (s) { scrap(s.g); });
      return false;
    });
    if (RC.structuralDebris) RC.structuralDebris.clear(body);
    var f = frames.get(body);
    if (f) {
      unmake(f);
      frames.delete(body);
      ruins = ruins.filter(function (r) { return r !== f; });
    }
    RC.models.interiorDamage.clear(body);
    if (RC.structuralParts) RC.structuralParts.clear(body);
    if (RC.residentialExtensions) RC.residentialExtensions.clear(body);
    if (RC.models.canopyParts) RC.models.canopyParts.clear(body);
    if (RC.models.airfieldFittings) RC.models.airfieldFittings.clear(body);
    if (RC.models.civicFittings) RC.models.civicFittings.clear(body);
    RC.models.fracturedWall.restore(body);
    if (RC.vehicleBreach) RC.vehicleBreach.clear(body);
    if (RC.buildingParts) RC.buildingParts.mend(body);
    if (RC.furnitureImpact) RC.furnitureImpact.restore(body);
    panes = panes.filter(function (p) {
      if (p.body !== body) return true;
      p.mesh.userData.dispose();
      if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
      return false;
    });
    panesOfBody.delete(body);
    /* newest first, as taken */
    for (var i = rails.length - 1; i >= 0; i--) {
      if (rails[i].home !== body) continue;
      rails[i].mesh.geometry.dispose();
      rails[i].mesh.geometry = rails[i].was;
      rails.splice(i, 1);
    }
    body.userData.damageStamp = revision(body) + 1;
    changes++;
    tell('rc:structure-restored', { body: body, revision: revision(body) });
    return true;
  }

  /* for models/interior-damage.js: cut without the sag, then bend again */
  var indoorsOf = function (body) { var f = frames.get(body); return f && f.real; };
  function unbent(body, mesh) {
    var f = frames.get(body), rec = f && f.kept.get(mesh);
    return rec && mesh.geometry === rec.geo ? rec.base : mesh.geometry;
  }

  return { carve: carve, breaches: breaches, restore: restore, revision: revision, busy: busy, bodyOf: buildingOf, straight: straight, indoors: indoorsOf, unbent: unbent, rotor: rotor, prepare: prepare, wallChanged: wallChanged, covers: covers, hit: hit, blast: blast, exposed: exposed, porch: porch, post: post, fold: fold, railingGone: railingGone, clear: clear,
    update: update, ceilingAt: ceilingAt, sightAt: sightAt, fallen: fallen, harmed: function (b) { return damaged.has(b); }, furnished: furnished, fallenAt: bayDown, storeysAt: storeysAt, footprint: footprint,
    openings: openings, sightHoles: sightHoles, follow: follow, floorGone: floorGone, flightGone: flightGone, holed: holed, timber: isTimber, breach: breach,
    refresh: refresh, snapshot: snapshot, surface: surface, columns: columns, column: column, shrug: SHRUG, version: function () { return changes; } };
})();
