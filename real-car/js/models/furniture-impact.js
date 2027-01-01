/* Real Car — js/models/furniture-impact.js: living room furniture that a
 * blast or a car shoves and breaks. The pieces stay inside the room's merged
 * meshes: a piece that is hit has its own vertices moved, so it costs no
 * draw calls. Its box in the home's colliders moves with it; a broken one
 * loses its box and lies flat in bits.
 *
 * RC.furnitureImpact.blast(point, radius, joules)   an explosion in the world
 * RC.furnitureImpact.strike(home, box, velocity, mass) -> joules taken
 *   the swept contact for a car (vehicle breach): call once a step with its
 *   body's footprint box { x, z, hx, hz, heading } and velocity { x, z } in
 *   the world; take the joules off the car's energy. home is from
 *   RC.homes.list.
 * RC.furnitureImpact.update(dt)   pieces on the move
 * RC.furnitureImpact.clear()      all back where it stood
 * The damage is remembered by home id and put back on a room built anew.
 *
 * models/interiors.js asks movable(name) and hands over
 * inside.userData.pieces: [{ name, colliders, valuables, parts }], parts
 * [{ geo, first, count }] filled in while it merges. */
window.RC = window.RC || {};
RC.furnitureImpact = (function () {
  'use strict';

  /* kg, and the joules that break it */
  var KINDS = {
    sofa: { mass: 60, holds: 1200, debris: 'timber' },
    coffeeTable: { mass: 16, holds: 320, debris: 'timber' },
    dining: { mass: 45, holds: 450, debris: 'timber' },
    tv: { mass: 25, holds: 280, debris: 'glass' },
    dresser: { mass: 55, holds: 500, debris: 'timber' },
    shelf: { mass: 30, holds: 360, debris: 'timber' },
    entry: { mass: 20, holds: 320, debris: 'timber' },
    bed: { mass: 70, holds: 1500, debris: 'timber' },
    nightstand: { mass: 18, holds: 250, debris: 'timber' },
    wardrobe: { mass: 75, holds: 700, debris: 'timber' },
    desk: { mass: 35, holds: 400, debris: 'timber' },
    officeChair: { mass: 12, holds: 250, debris: 'timber' },
    kitchen: { mass: 130, holds: 1800, debris: 'timber' },
    island: { mass: 80, holds: 1200, debris: 'timber' },
    toilet: { mass: 30, holds: 300, debris: 'masonry' },
    vanity: { mass: 40, holds: 400, debris: 'timber' },
    tub: { mass: 90, holds: 2500, debris: 'masonry' },
    basket: { mass: 4, holds: 200, debris: 'timber' },
    plant: { mass: 9, holds: 250, debris: 'masonry' },
    floorLamp: { mass: 6, holds: 220, debris: 'glass' }
  };
  var TAKE = 0.004;       /* of a blast's joules one piece catches up close */
  var GRIP = 5;           /* m/s2 a sliding piece loses on the floor */
  var TIME = 0.5;         /* s to come to rest */
  var saved = {};         /* home id -> { index: { dx, dz, turn, broken } } */
  var moving = [];

  function walls(inside) {
    var own = new Set();
    inside.userData.pieces.forEach(function (p) { p.colliders.forEach(function (c) { own.add(c); }); });
    return inside.userData.colliders.filter(function (c) {
      return !own.has(c) && !c.stairs && c.top >= inside.userData.height - 0.1;
    });
  }

  /* where the piece stands as built, kept from before its first move */
  function rest(p) {
    if (p.rest) return p.rest;
    var x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    p.colliders.forEach(function (c) {
      x0 = Math.min(x0, c.x0); x1 = Math.max(x1, c.x1);
      z0 = Math.min(z0, c.z0); z1 = Math.max(z1, c.z1);
    });
    p.parts.forEach(function (r) {
      r.pos = r.geo.attributes.position.array.slice(r.first * 3, (r.first + r.count) * 3);
      r.nor = r.geo.attributes.normal.array.slice(r.first * 3, (r.first + r.count) * 3);
    });
    p.rest = { x: (x0 + x1) / 2, z: (z0 + z1) / 2,
      boxes: p.colliders.map(function (c) { return { x0: c.x0, x1: c.x1, z0: c.z0, z1: c.z1 }; }),
      things: p.valuables.map(function (v) {
        return { at: v.object.position.clone(), turn: v.object.quaternion.clone() };
      }) };
    return p.rest;
  }

  /* the box of the piece shifted and turned, from above */
  function boxAt(p, s) {
    var r = rest(p), cos = Math.abs(Math.cos(s.turn)), sin = Math.abs(Math.sin(s.turn));
    return r.boxes.map(function (b) {
      var x = (b.x0 + b.x1) / 2 - r.x, z = (b.z0 + b.z1) / 2 - r.z;
      var hx = (b.x1 - b.x0) / 2, hz = (b.z1 - b.z0) / 2;
      var cx = r.x + s.dx + x * Math.cos(s.turn) + z * Math.sin(s.turn);
      var cz = r.z + s.dz - x * Math.sin(s.turn) + z * Math.cos(s.turn);
      var wx = hx * cos + hz * sin, wz = hx * sin + hz * cos;
      return { x0: cx - wx, x1: cx + wx, z0: cz - wz, z1: cz + wz };
    });
  }

  function overlaps(a, b) { return a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0; }

  function clear1(inside, p, s) {
    return boxAt(p, s).every(function (a) {
      return inside.userData.colliders.every(function (c) {
        /* what already touches it as it stands does not hold it */
        return p.colliders.indexOf(c) >= 0 || !overlaps(a, c) || p.colliders.some(function (o) { return overlaps(o, c); });
      });
    });
  }

  /* writes the piece's vertices at fraction k of the way from a to b */
  function pose(p, a, b, k, broken) {
    var r = rest(p), dx = a.dx + (b.dx - a.dx) * k, dz = a.dz + (b.dz - a.dz) * k;
    var turn = a.turn + (b.turn - a.turn) * k, fall = broken ? k * k : 0;
    var m = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion();
    var whole = new THREE.Matrix4().makeTranslation(r.x + dx, 0, r.z + dz)
      .multiply(new THREE.Matrix4().makeRotationY(turn))
      .multiply(new THREE.Matrix4().makeTranslation(-r.x, 0, -r.z));
    p.parts.forEach(function (part, n) {
      m.copy(whole);
      if (fall) {
        /* each board and leg for itself: down on the floor, a little apart */
        var box = new THREE.Box3(), low = Infinity;
        for (var i = 0; i < part.pos.length; i += 3) box.expandByPoint(v.fromArray(part.pos, i));
        var c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
        /* what stood upright ends flat on its broad side */
        var flatX = size.x < size.y && size.x <= size.z, flatZ = size.z < size.y && size.z < size.x;
        var long = size.y > size.x && size.y > size.z;
        var lieX = flatZ || long && size.z <= size.x ? Math.PI / 2 : 0;
        var lieZ = !lieX && (flatX || long) ? Math.PI / 2 : 0;
        var h = function (j) { var t = Math.sin(n * 12.9898 + j * 78.233) * 43758.5453; return t - Math.floor(t) - 0.5; };
        q.setFromEuler(new THREE.Euler((lieX + h(1) * 0.2) * fall, h(2) * 2 * fall, (lieZ + h(3) * 0.2) * fall,
          'YXZ'));
        for (i = 0; i < part.pos.length; i += 3) low = Math.min(low, v.fromArray(part.pos, i).sub(c).applyQuaternion(q).y);
        var to = c.clone();
        to.x += h(4) * 0.7 * fall;
        to.z += h(5) * 0.7 * fall;
        to.y += (0.01 - low + (h(6) + 0.5) * 0.08 - c.y) * fall;
        m.multiply(new THREE.Matrix4().makeTranslation(to.x, to.y, to.z))
          .multiply(new THREE.Matrix4().makeRotationFromQuaternion(q))
          .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
      }
      var pos = part.geo.attributes.position, nor = part.geo.attributes.normal;
      var turned = new THREE.Matrix3().setFromMatrix4(m);
      for (var j = 0; j < part.count; j++) {
        v.fromArray(part.pos, j * 3).applyMatrix4(m);
        pos.setXYZ(part.first + j, v.x, v.y, v.z);
        v.fromArray(part.nor, j * 3).applyMatrix3(turned);
        nor.setXYZ(part.first + j, v.x, v.y, v.z);
      }
      pos.needsUpdate = nor.needsUpdate = true;
    });
    p.valuables.forEach(function (thing, i) {
      var was = r.things[i], o = thing.object;
      o.position.copy(was.at).applyMatrix4(whole);
      o.position.y += (0.06 - was.at.y) * fall;
      /* face down on its broad side, not on edge */
      var size = new THREE.Box3();
      o.children.forEach(function (mesh) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        size.union(mesh.geometry.boundingBox);
      });
      size = size.getSize(new THREE.Vector3());
      var x = size.z <= size.x && size.z < size.y ? Math.PI / 2 : 0;
      var z = !x && size.x < size.y ? Math.PI / 2 : 0;
      o.quaternion.setFromEuler(new THREE.Euler(x * fall, turn, z * fall, 'YXZ')).multiply(was.turn);
      o.updateMatrixWorld(true);
    });
  }

  /* The bake left the piece's shadow on floor and wall. Where it stood,
     dark points get the light of the same surface just around. */
  function unshade(inside, p) {
    var r = rest(p), own = new Map(), box = new THREE.Box3(), v = new THREE.Vector3();
    inside.userData.pieces.forEach(function (o) {
      o.parts.forEach(function (part) {
        var list = own.get(part.geo) || [];
        list.push(part);
        own.set(part.geo, list);
      });
    });
    p.parts.forEach(function (part) {
      for (var i = 0; i < part.pos.length; i += 3) box.expandByPoint(v.fromArray(part.pos, i));
    });
    var near = box.clone().expandByScalar(0.3), ring = box.clone().expandByScalar(0.8);
    var sums = {}, dark = [];
    inside.children[0].children.forEach(function (mesh) {
      /* a room cut open is drawn from the whole shape, which owns the parts */
      var holed = mesh.userData.holed;
      var geo = mesh.isMesh && (holed ? holed.bare : mesh.geometry), a = geo && geo.attributes;
      if (!a || !a.lampTint) return;
      var taken = new Uint8Array(a.position.count);
      (own.get(geo) || []).forEach(function (part) { taken.fill(1, part.first, part.first + part.count); });
      for (var i = 0; i < a.position.count; i++) {
        v.fromBufferAttribute(a.position, i);
        if (taken[i] || !ring.containsPoint(v)) continue;
        var nx = Math.round(a.normal.getX(i)), ny = Math.round(a.normal.getY(i)), nz = Math.round(a.normal.getZ(i));
        /* the same face: floor boards and wall paint each by their colour */
        var key = mesh.name + nx + ny + nz;
        if (near.containsPoint(v)) { dark.push({ geo: geo, i: i, key: key }); continue; }
        var s = sums[key] || (sums[key] = [0, 0, 0, 0, 0, 0, 0]);
        s[0] += a.color.getX(i); s[1] += a.color.getY(i); s[2] += a.color.getZ(i);
        s[3] += a.lampTint.getX(i); s[4] += a.lampTint.getY(i); s[5] += a.lampTint.getZ(i);
        s[6]++;
      }
    });
    var shaded = inside.userData.shaded || (inside.userData.shaded = new Map());
    dark.forEach(function (d) {
      var s = sums[d.key], a = d.geo.attributes;
      if (!s) return;
      if (!shaded.has(d.geo)) shaded.set(d.geo, [a.color.array.slice(), a.lampTint.array.slice()]);
      [a.color, a.lampTint].forEach(function (attr, n) {
        var now = attr.getX(d.i) + attr.getY(d.i) + attr.getZ(d.i);
        var want = (s[n * 3] + s[n * 3 + 1] + s[n * 3 + 2]) / s[6] * 0.85;
        if (now < want && now > 0) {
          attr.setXYZ(d.i, attr.getX(d.i) * want / now, attr.getY(d.i) * want / now, attr.getZ(d.i) * want / now);
        }
        attr.needsUpdate = true;
      });
    });
  }

  /* boxes to where the piece ends up, then the meshes follow */
  function set(inside, p, s) {
    var all = inside.userData.colliders;
    if (s.broken) {
      p.colliders.forEach(function (c) { var i = all.indexOf(c); if (i >= 0) all.splice(i, 1); });
      return;
    }
    boxAt(p, s).forEach(function (b, i) { Object.assign(p.colliders[i], b); });
  }

  function done(p) {
    p.parts.forEach(function (part) { part.geo.computeBoundingSphere(); part.geo.boundingBox = null; });
  }

  function state(inside, index) { return inside.userData.state[index]; }

  /* speed (m/s) along x, z of the home's frame, and the joules it caught */
  function shove(home, inside, index, ux, uz, joules) {
    var p = inside.userData.pieces[index], kind = KINDS[p.name];
    var was = state(inside, index) || { dx: 0, dz: 0, turn: 0, broken: false };
    if (was.broken) return 0;
    var broken = joules >= kind.holds;
    var far = Math.min(2.5, joules / (kind.mass * GRIP));
    var s = { dx: was.dx, dz: was.dz, turn: was.turn, broken: broken };
    for (var d = 0.05; d <= far; d += 0.05) {
      var next = { dx: was.dx + ux * d, dz: was.dz + uz * d, turn: was.turn };
      if (!clear1(inside, p, next)) break;
      s.dx = next.dx; s.dz = next.dz;
    }
    var spin = (index % 2 ? 1 : -1) * Math.min(0.9, far * 0.6);
    if (clear1(inside, p, { dx: s.dx, dz: s.dz, turn: was.turn + spin })) s.turn = was.turn + spin;
    if (RC.buildingDamage) RC.buildingDamage.refresh(home.shell, false);
    unshade(inside, p);
    set(inside, p, s);
    inside.userData.state[index] = s;
    (saved[home.id] = saved[home.id] || {})[index] = s;
    moving = moving.filter(function (m) { return m.p !== p; });
    moving.push({ p: p, home: home, from: was, to: s, t: 0 });
    if (broken && RC.impactDebris) {
      var at = home.shell.localToWorld(new THREE.Vector3(rest(p).x + s.dx, 0.8, rest(p).z + s.dz));
      RC.impactDebris.emit(kind.debris, at, { x: 0, y: 1, z: 0 }, 6);
    }
    return Math.min(joules, broken ? kind.holds : joules);
  }

  function ready(home) {
    var inside = home.inside;
    if (!inside || !inside.userData.pieces) return null;
    if (!inside.userData.state) {
      /* a room built anew gets its damage back at once */
      inside.userData.state = {};
      var old = saved[home.id] || {};
      Object.keys(old).forEach(function (i) {
        var p = inside.userData.pieces[i], s = old[i];
        rest(p);
        unshade(inside, p);
        set(inside, p, s);
        pose(p, s, s, 1, s.broken);
        done(p);
        inside.userData.state[i] = s;
      });
    }
    return inside;
  }

  /* does a wall stand between? a broken stretch of the outer wall lets through */
  function shielded(home, list, a, b) {
    var n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.08);
    for (var i = 0; i <= n; i++) {
      var x = a.x + (b.x - a.x) * i / n, z = a.z + (b.z - a.z) * i / n;
      if (list.some(function (c) { return x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1; }) &&
          !(RC.buildingDamage && RC.buildingDamage.holed(home.shell, x, 1, z))) return true;
    }
    return false;
  }

  /* A blast higher than the ceiling: the floor above or the roof is in
     the way, unless that part of the house has come down. */
  function covered(home, inside, from, x, z) {
    if (from.y <= inside.userData.floorY + inside.userData.height) return false;
    var at = home.shell.localToWorld(new THREE.Vector3(x, 0, z));
    return !(RC.buildingDamage && RC.buildingDamage.fallenAt(home.shell, at.x, at.z));
  }

  function blast(point, radius, joules) {
    if (!RC.homes) return;
    RC.homes.list.forEach(function (home) {
      var near = home.shell.position;
      if (Math.hypot(near.x - point.x, near.z - point.z) > radius + 10) return;
      var inside = ready(home);
      if (!inside) return;
      var from = home.shell.worldToLocal(new THREE.Vector3(point.x, point.y, point.z));
      var list = walls(inside);
      inside.userData.pieces.forEach(function (p, i) {
        if (!KINDS[p.name]) return;
        var s = state(inside, i) || { dx: 0, dz: 0 };
        var x = rest(p).x + s.dx, z = rest(p).z + s.dz;
        var dx = x - from.x, dz = z - from.z, flat = Math.hypot(dx, dz);
        var d = Math.hypot(flat, from.y - inside.userData.floorY - 0.5);
        if (d >= radius || covered(home, inside, from, x, z) ||
            shielded(home, list, from, { x: x, z: z })) return;
        shove(home, inside, i, dx / (flat || 1), dz / (flat || 1), joules * (1 - d / radius) * TAKE);
      });
    });
  }

  function strike(home, box, velocity, mass) {
    var inside = ready(home), speed = Math.hypot(velocity.x, velocity.z);
    if (!inside || speed < 0.3) return 0;
    var at = home.shell.worldToLocal(new THREE.Vector3(box.x, 0, box.z));
    var v = home.shell.worldToLocal(new THREE.Vector3(box.x + velocity.x, 0, box.z + velocity.z)).sub(at);
    var h = box.heading - home.shell.rotation.y;
    var fx = -Math.sin(h), fz = -Math.cos(h), taken = 0;
    inside.userData.pieces.forEach(function (p, i) {
      var kind = KINDS[p.name], s = state(inside, i);
      if (!kind || s && s.broken) return;
      var hit = p.colliders.some(function (c) {
        var x = Math.max(c.x0, Math.min(c.x1, at.x)) - at.x, z = Math.max(c.z0, Math.min(c.z1, at.z)) - at.z;
        if (Math.abs(x * fx + z * fz) > box.hz || Math.abs(x * fz - z * fx) > box.hx) return false;
        /* only what he drives into: backing away from a piece costs nothing */
        return ((c.x0 + c.x1) / 2 - at.x) * v.x + ((c.z0 + c.z1) / 2 - at.z) * v.z > 0;
      });
      if (!hit) return;
      /* what a car hits gets its speed: the two masses meet */
      var share = kind.mass * mass / (kind.mass + mass);
      taken += shove(home, inside, i, v.x / speed, v.z / speed, 0.5 * share * speed * speed);
    });
    return taken;
  }

  function update(dt) {
    if (RC.homes) RC.homes.list.forEach(function (home) { if (saved[home.id]) ready(home); });
    moving = moving.filter(function (m) {
      m.t = Math.min(1, m.t + dt / TIME);
      pose(m.p, m.from, m.to, 1 - (1 - m.t) * (1 - m.t), m.to.broken);
      if (m.t < 1) return true;
      done(m.p);
      if (RC.buildingDamage) RC.buildingDamage.refresh(m.home.shell, true);
      return false;
    });
  }

  /* the furniture of one home where it was built; what was taken stays taken */
  function putBack(home) {
    delete saved[home.id];
    moving = moving.filter(function (m) { return m.home !== home; });
    var inside = home.inside;
    if (!inside || !inside.userData.state) return;
    Object.keys(inside.userData.state).forEach(function (i) {
      var p = inside.userData.pieces[i], still = { dx: 0, dz: 0, turn: 0 };
      if (inside.userData.state[i].broken) inside.userData.colliders.push.apply(inside.userData.colliders, p.colliders);
      set(inside, p, still);
      pose(p, still, still, 1, false);
      done(p);
    });
    inside.userData.state = {};
    (inside.userData.shaded || []).forEach(function (was, geo) {
      [geo.attributes.color, geo.attributes.lampTint].forEach(function (attr, n) {
        attr.array.set(was[n]);
        attr.needsUpdate = true;
      });
    });
  }

  function restore(shell) {
    ((RC.homes && RC.homes.list) || []).forEach(function (home) { if (home.shell === shell) putBack(home); });
  }

  function clearAll() {
    moving = [];
    saved = {};
    if (RC.homes) RC.homes.list.forEach(putBack);
  }

  return {
    movable: function (name) { return !!KINDS[name]; },
    blast: blast, strike: strike, update: update, clear: clearAll, restore: restore
  };
})();
