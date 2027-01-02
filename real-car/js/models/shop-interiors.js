/* Real Car — js/models/shop-interiors.js: the furnished rooms of the shops,
 * matching their signs.
 *
 * RC.shopInteriors = { prepare(premises), build(premises), stand(premises),
 *   dress(trade, fn) }
 *
 * dress(trade, fn) has fn(room) furnish that trade's rooms instead:
 *   room.x0 x1 z0 z1 height  inside the walls, metres, y = 0 on the floor
 *   room.door    { x, z }: the doorway, in the wall at +z
 *   room.swing   { x0, x1, z0, z1 } kept clear for the leaf and for him
 *   room.stairs  { x0, x1, z0, z1 } kept clear for a way up
 *   room.put(w, h, d, colour, x, y, z, solid)  a box standing on y; solid
 *                ones cannot be walked through
 * Classic script, self-registers on window.RC. Needs THREE and buildings.js. */
window.RC = window.RC || {};
RC.shopInteriors = (function () {
  'use strict';

  var FOOD = ['BAKERY', 'CAFÉ', 'BISTRO', 'TEA ROOMS', 'GROCER', 'GREENGROCER'];
  var OFFICE = ['SOLICITORS', 'ACCOUNTANTS', 'ESTATE AGENT'];
  var GOODS = ['#8c2f2b', '#2f5d8a', '#c9a13b', '#3f7a46', '#e6e0d0', '#7b4a86'];
  var own = {}, mats = {};

  /* nothing of the sun gets past the floor above: the colours carry a little
     light of their own, as a lit shop does */
  function mat(colour) {
    return mats[colour] || (mats[colour] = new THREE.MeshStandardMaterial({
      color: colour, roughness: 0.75, emissive: colour, emissiveIntensity: 0.25
    }));
  }

  /* one mesh a colour, to draw the room cheaply */
  function merged(group) {
    var by = new Map(), out = new THREE.Group();
    group.children.forEach(function (m) {
      if (!by.has(m.material)) by.set(m.material, { pos: [], nor: [] });
      var to = by.get(m.material), geo = m.geometry.toNonIndexed();
      m.updateMatrix();
      geo.applyMatrix4(m.matrix);
      to.pos.push.apply(to.pos, geo.attributes.position.array);
      to.nor.push.apply(to.nor, geo.attributes.normal.array);
      geo.dispose();
      m.geometry.dispose();
    });
    by.forEach(function (part, material) {
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(part.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(part.nor, 3));
      var mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      out.add(mesh);
    });
    return out;
  }

  function roomOf(premises) {
    var r = premises.room, door = premises.plan.front, floor = premises.plan.floorY;
    var group = new THREE.Group(), colliders = [];
    /* the way up goes in a back corner, on a side without windows */
    var side = r.corner < 0 ? 1 : -1;
    var room = {
      x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, height: r.height, corner: r.corner,
      trade: premises.trade, door: { x: door.x, z: r.z1 },
      swing: { x0: door.x - 1.1, x1: door.x + 1.1, z0: r.z1 - 1.8, z1: r.z1 },
      stairs: { x0: side < 0 ? r.x0 : r.x1 - 1.2, x1: side < 0 ? r.x0 + 1.2 : r.x1, z0: r.z0,
        z1: premises.plan.stairs ? premises.plan.stairs.flights[0].zBottom + 0.9 : r.z0 + 3 },
      group: group, colliders: colliders,
      put: function (w, h, d, colour, x, y, z, solid) {
        var box = RC.models.buildings.kit.box(w, h, d, mat(colour), x, floor + y, z);
        group.add(box);
        if (solid) colliders.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, top: y + h });
        return box;
      }
    };
    return room;
  }

  /* shelves against a side wall, from z = a to z = b; out: +1 from the left */
  function shelving(room, x, out, a, b, seed) {
    var len = b - a, z = (a + b) / 2;
    if (len < 0.8) return;
    room.put(0.06, 2, len, '#6b543c', x + out * 0.03, 0, z);
    for (var s = 0; s < 4; s++) {
      room.put(0.42, 0.04, len, '#b9976c', x + out * 0.27, 0.25 + s * 0.5, z);
      for (var k = 0; k * 0.34 < len - 0.3; k++) {
        var n = seed + s * 5 + k;
        room.put(0.24, 0.14 + (n % 3) * 0.08, 0.24, GOODS[n % GOODS.length],
          x + out * 0.28, 0.29 + s * 0.5, a + 0.3 + k * 0.34);
      }
    }
    room.colliders.push({ x0: Math.min(x, x + out * 0.5), x1: Math.max(x, x + out * 0.5), z0: a, z1: b, top: 2 });
  }

  function chair(room, x, z, back) {
    room.put(0.4, 0.45, 0.4, '#5a3f2c', x, 0, z, true);
    room.put(0.4, 0.5, 0.06, '#5a3f2c', x, 0.45, z + back * 0.17);
  }

  function basic(room) {
    var wide = room.x1 - room.x0, deep = room.z1 - room.z0;
    var food = FOOD.indexOf(room.trade) >= 0, office = OFFICE.indexOf(room.trade) >= 0;
    var st = room.stairs, away = st.x0 === room.x0 ? 1 : -1;   /* +1: the stairs are on the left */
    var seed = room.trade.length;

    /* the counter, with room to walk round its end and behind it */
    var long = Math.min(3.4, wide - 3.4), near = away > 0 ? st.x1 + 0.3 : st.x0 - 0.3;
    var cx = near + away * long / 2, cz = room.z0 + 1.75;
    room.put(long, 0.98, 0.6, office ? '#6b543c' : '#7a5a3a', cx, 0, cz, true);
    room.put(long + 0.08, 0.05, 0.68, '#d8d2c4', cx, 0.98, cz);
    room.put(0.36, 0.22, 0.3, '#2c3034', cx + long / 4, 1.03, cz);
    room.put(long, 1.9, 0.35, '#6b543c', cx, 0, room.z0 + 0.18, true);
    for (var s = 0; s < 3; s++) {
      for (var k = 0; k * 0.3 < long - 0.3; k++) {
        var n = seed + s * 3 + k;
        room.put(0.2, 0.18 + (n % 2) * 0.1, 0.06, office ? '#33485c' : GOODS[n % GOODS.length],
          cx - long / 2 + 0.22 + k * 0.3, 0.5 + s * 0.48, room.z0 + 0.38);
      }
    }
    if (room.trade === 'BAKERY') {
      for (var l = 0; l < 5; l++) room.put(0.28, 0.12, 0.18, '#c58b48', cx - long / 2 + 0.3 + l * 0.34, 1.03, cz);
    }

    var front = room.z1 - 1.9, back = cz + 1.4;
    var sides = [[room.x0, 1], [room.x1, -1]].filter(function (w) {
      return !(room.corner && (room.corner > 0) === (w[1] < 0));   /* not before a window */
    });
    if (office) {
      [-1, 1].forEach(function (s) {
        var x = (room.x0 + room.x1) / 2 + s * Math.min(2.4, wide / 2 - 1.2);
        if (x + 0.8 > room.swing.x0 && x - 0.8 < room.swing.x1 && front - back < 1.2) return;
        var z = Math.min((back + front) / 2, front - 0.4);
        room.put(1.4, 0.04, 0.7, '#b9976c', x, 0.72, z);
        room.put(1.3, 0.72, 0.6, '#55493c', x, 0, z, true);
        room.put(0.5, 0.34, 0.05, '#20252b', x, 0.76, z - 0.15);
        chair(room, x, z - 0.75, -1);
      });
      sides.forEach(function (w) {
        var a = w[0] === (away > 0 ? room.x0 : room.x1) ? st.z1 + 0.2 : room.z0 + 0.6;
        for (var z = a; z + 0.6 < front; z += 0.65) room.put(0.45, 1.3, 0.6, '#8b9094', w[0] + w[1] * 0.23, 0, z + 0.3, true);
      });
      return;
    }
    if (['CAFÉ', 'BISTRO', 'TEA ROOMS'].indexOf(room.trade) >= 0) {
      var xs = [room.x0 + 1, room.x1 - 1];
      for (var z = front - 0.3; z > back - 0.2; z -= 2) {
        xs.forEach(function (x) {
          if (x + 0.7 > room.swing.x0 && x - 0.7 < room.swing.x1 && z + 0.9 > room.swing.z0) return;
          if (x + 0.6 > st.x0 && x - 0.6 < st.x1 && z - 0.9 < st.z1) return;
          room.put(0.1, 0.72, 0.1, '#33373b', x, 0, z);
          room.put(0.75, 0.04, 0.75, '#e4ded2', x, 0.72, z, true);
          chair(room, x, z - 0.65, -1);
          chair(room, x, z + 0.65, 1);
        });
      }
      return;
    }
    sides.forEach(function (w, i) {
      var a = w[0] === (away > 0 ? room.x0 : room.x1) ? st.z1 + 0.2 : room.z0 + 0.6;
      shelving(room, w[0], w[1], a, room.z1 - 0.7, seed + i);
    });
    /* an island in the middle of a wide floor, clear of the way in */
    var mid = (room.x0 + room.x1) / 2;
    if (Math.abs(mid - room.door.x) < 1.9) mid = room.door.x + (room.door.x > (room.x0 + room.x1) / 2 ? -2.1 : 2.1);
    var len = front - back;
    if (wide > 6.5 && len > 1 && mid - 1.5 > room.x0 && mid + 1.5 < room.x1) {
      var iz = (front + back) / 2;
      room.put(0.9, food ? 0.75 : 1.2, len, '#8a6f52', mid, 0, iz, true);
      for (var m = 0; m * 0.36 < len - 0.3; m++) {
        var c = food ? ['#d9641e', '#4f8a2f', '#b3262a', '#d8b43a'][(seed + m) % 4] : GOODS[(seed + m) % GOODS.length];
        room.put(0.7, 0.14, 0.28, c, mid, food ? 0.75 : 1.2, iz - len / 2 + 0.25 + m * 0.36);
      }
    }
  }

  function build(premises) {
    var room = roomOf(premises), floor = premises.plan.floorY;
    if (premises.bare) {
      room.colliders.push.apply(room.colliders, premises.solids);
      return roomGroup(room, floor, []);
    }
    var w = room.x1 - room.x0, d = room.z1 - room.z0, x = (room.x0 + room.x1) / 2, z = (room.z0 + room.z1) / 2;
    /* ceiling, its lamps, and the walls' paint */
    var up = premises.plan.stairs, hole = up && up.openings[0];
    (hole ? [[room.x0, hole.x0, room.z0, room.z1], [hole.x1, room.x1, room.z0, room.z1],
      [hole.x0, hole.x1, room.z0, hole.z0], [hole.x0, hole.x1, hole.z1, room.z1]] :
      [[room.x0, room.x1, room.z0, room.z1]]).forEach(function (c) {
      if (c[1] - c[0] > 0.01) {
        room.put(c[1] - c[0], 0.03, c[3] - c[2], '#e8e4da', (c[0] + c[1]) / 2, room.height - 0.03, (c[2] + c[3]) / 2);
      }
    });
    if (up) RC.models.shopUpperFloors.stairs(room, premises.plan);
    var lamps = [];
    [-1, 1].forEach(function (s) {
      room.put(1.2, 0.04, 0.3, '#fff3d6', x + s * w / 4, room.height - 0.08, z);
      lamps.push({ p: [x + s * w / 4, room.height - 0.2, z], power: 2 });
    });
    room.put(w, room.height, 0.02, '#d9d0bd', x, 0, room.z0 + 0.01);
    [[room.x0 + 0.01, -1], [room.x1 - 0.01, 1]].forEach(function (s) {
      if (s[1] !== room.corner) room.put(0.02, room.height, d, '#cfc6b2', s[0], 0, z);
    });
    (own[room.trade] || basic)(room);
    /* the walls, from outside their inner faces */
    var top = room.height;
    room.colliders.push({ x0: room.x0 - 0.3, x1: room.x1 + 0.3, z0: room.z0 - 0.3, z1: room.z0, top: top });
    if (room.corner >= 0) room.colliders.push({ x0: room.x0 - 0.3, x1: room.x0, z0: room.z0, z1: room.z1, top: top });
    if (room.corner <= 0) room.colliders.push({ x0: room.x1, x1: room.x1 + 0.3, z0: room.z0, z1: room.z1, top: top });
    /* the shopfront, which the camera must stay behind too */
    premises.jambs.forEach(function (j) {
      room.colliders.push({ x0: j.x0, z0: j.z0, x1: j.x1, z1: j.z1, top: 3 });
    });
    return roomGroup(room, floor, lamps);
  }

  function roomGroup(room, floor, lamps) {
    /* the ground floor first, as a house's rooms have it: a ruin and a
       breach take what they cut from there */
    var group = new THREE.Group().add(merged(room.group));
    group.userData = {
      floorY: floor, height: room.height, colliders: room.colliders, doors: [], windows: [],
      valuables: [], pieces: [],
      rooms: [{ x0: room.x0, x1: room.x1, z0: room.z0, z1: room.z1, lamps: lamps }]
    };
    return group;
  }

  /* homes.js takes rooms a slice at a time; a shop's is small enough for one */
  function* prepare(premises) { yield build(premises); }

  /* The same goods for the windows further off, drawn in one go; shops of one
     trade and shape share them. */
  var shelved = {}, plain = null;
  function goods(premises) {
    var r = premises.room;
    var key = [premises.trade, r.x0, r.x1, r.z0, r.z1, r.corner, premises.plan.front.x].join();
    if (!shelved[key]) {
      var room = roomOf(premises);
      own[premises.trade](room);
      var pos = [], nor = [], col = [];
      merged(room.group).children.forEach(function (mesh) {
        var at = mesh.geometry.attributes, c = mesh.material.color;
        for (var i = 0; i < at.position.count; i++) col.push(c.r, c.g, c.b);
        for (var k = 0; k < at.position.array.length; k++) {
          pos.push(at.position.array[k]);
          nor.push(at.normal.array[k]);
        }
        mesh.geometry.dispose();
      });
      shelved[key] = new THREE.BufferGeometry();
      shelved[key].setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      shelved[key].setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      shelved[key].setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    }
    plain = plain || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75,
      emissive: '#2a261f' });
    return new THREE.Group().add(new THREE.Mesh(shelved[key], plain));
  }

  /* a counter and shelves for the windows further off */
  function stand(premises) {
    if (premises.bare) return new THREE.Group();
    if (own[premises.trade]) return goods(premises);
    var room = roomOf(premises), long = Math.min(3.4, room.x1 - room.x0 - 3.4);
    var x = (room.x0 + room.x1) / 2;
    room.put(long, 0.98, 0.6, '#7a5a3a', x, 0, room.z0 + 1.75);
    room.put(room.x1 - room.x0 - 2.6, 1.9, 0.35, '#6b543c', x, 0, room.z0 + 0.18);
    return merged(room.group);
  }

  return {
    prepare: prepare, build: build, stand: stand,
    dress: function (trade, fn) { own[trade] = fn; }
  };
})();
