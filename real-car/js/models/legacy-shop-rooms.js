/* Real Car — js/models/legacy-shop-rooms.js: the original corner shop and the
 * cash and carry as premises he can walk into. The models author their own
 * premises (door, walls, room); this module hands them to the merged room and
 * door system, dresses their aisles and says where the counter is, so the
 * till, the fence and the ammo counter work inside, not through walls.
 *
 * RC.legacyShopRooms = { inside(shell, pos), counter(shell), shellAt(model, x, z),
 *   counterAt(room), placed }
 * Load after building-access.js and shop-interiors.js. */
window.RC = window.RC || {};
RC.models = RC.models || {};
(function () {
  'use strict';
  var RC = window.RC;
  var GOODS = ['#8c2f2b', '#2f5d8a', '#c9a13b', '#3f7a46', '#e6e0d0', '#7b4a86'];

  /* the counter stands here in every legacy shop room — back left, facing the
     way in; dressLegacy puts it exactly here, and the interactions aim here */
  function counterAt(room) { return { x: room.x0 + 2.6, z: room.z0 + 1.1 }; }

  function dressLegacy(room) {
    var c = counterAt(room);
    var cw = Math.min(3.0, room.x1 - room.x0 - 2.4);
    room.put(cw, 0.95, 0.7, '#7a5a3a', c.x, 0, c.z, true);               /* the counter */
    room.put(cw + 0.1, 0.06, 0.8, '#d8d2c4', c.x, 0.95, c.z);             /* its top */
    room.put(0.36, 0.22, 0.3, '#2c3034', c.x + cw / 2 - 0.45, 1.01, c.z); /* the till */
    /* the back shelf: a thin panel with boards and goods projecting from it */
    room.put(cw, 1.8, 0.06, '#6b543c', c.x, 0, room.z0 + 0.03);
    for (var s = 0; s < 3; s++) {
      room.put(cw, 0.04, 0.3, '#b9976c', c.x, 0.45 + s * 0.5, room.z0 + 0.2);
      for (var k = 0; k * 0.3 < cw - 0.3; k++) {
        var n = s * 3 + k;
        room.put(0.2, 0.16 + (n % 2) * 0.08, 0.06, GOODS[n % GOODS.length],
          c.x - cw / 2 + 0.25 + k * 0.3, 0.49 + s * 0.5, room.z0 + 0.22);
      }
    }
    room.colliders.push({ x0: c.x - cw / 2, x1: c.x + cw / 2, z0: room.z0, z1: room.z0 + 0.4, top: 2 });
    /* aisle shelving down both sides: back panel on the wall, boards and
       goods projecting into the room, the middle left clear door to counter */
    [-1, 1].forEach(function (s) {
      var wallX = s < 0 ? room.x0 : room.x1;
      var out = s < 0 ? 1 : -1;
      var a = room.z0 + 0.6, b = room.z1 - 1.6;
      if (b - a < 1.2) return;
      var zc = (a + b) / 2, len = b - a;
      room.put(0.06, 2.0, len, '#6b543c', wallX + out * 0.03, 0, zc);
      for (var lvl = 0; lvl < 4; lvl++) {
        var y = 0.25 + lvl * 0.5;
        room.put(0.42, 0.04, len, '#b9976c', wallX + out * 0.27, y, zc);
        for (var k = 0; k * 0.34 < len - 0.3; k++) {
          var n = (s + 2) * 7 + lvl * 5 + k;
          room.put(0.24, 0.14 + (n % 3) * 0.08, 0.24, GOODS[n % GOODS.length],
            wallX + out * 0.28, y + 0.04, a + 0.3 + k * 0.34);
        }
      }
      room.colliders.push({ x0: Math.min(wallX, wallX + out * 0.5), x1: Math.max(wallX, wallX + out * 0.5),
        z0: a, z1: b, top: 2 });
    });
  }

  var placed = [];
  function provide(model) {
    if (!RC.buildingAccess) return;
    RC.buildingAccess.provide(model, function (shell) {
      var p = shell.userData && shell.userData.premises;
      if (!p) return null;
      placed.push({ model: model, shell: shell });
      return { premises: p };
    });
  }
  provide('shops.cashAndCarry');
  provide('buildings.shop');

  if (RC.shopInteriors) {
    RC.shopInteriors.dress('CASH & CARRY', dressLegacy);
    RC.shopInteriors.dress('CORNER SHOP', dressLegacy);
  }

  function inside(shell, pos) {
    var r = shell.userData.premises && shell.userData.premises.room;
    if (!r || !pos) return false;
    var q = shell.worldToLocal(new THREE.Vector3(pos.x, 0, pos.z));
    return q.x > r.x0 && q.x < r.x1 && q.z > r.z0 && q.z < r.z1;
  }
  function counter(shell) {
    var r = shell.userData.premises && shell.userData.premises.room;
    if (!r) return null;
    var c = counterAt(r);
    var v = shell.localToWorld(new THREE.Vector3(c.x, 0, c.z));
    return { x: v.x, z: v.z };
  }
  function shellAt(model, x, z) {
    for (var i = 0; i < placed.length; i++) {
      var e = placed[i];
      if (e.model === model &&
          Math.hypot(e.shell.position.x - x, e.shell.position.z - z) < 25) return e.shell;
    }
    return null;
  }

  /* on foot at the counter of the shop that belongs to this place */
  function atCounter(model, poi, ps) {
    if (!poi || !ps || ps.mode !== 'foot' || !ps.pos) return false;
    var b = poi.building || poi, shell = shellAt(model, b.x, b.z);
    var c = shell && counter(shell);
    return !!c && inside(shell, ps.pos) && Math.hypot(ps.pos.x - c.x, ps.pos.z - c.z) <= 2.4;
  }

  RC.legacyShopRooms = { inside: inside, counter: counter, shellAt: shellAt, atCounter: atCounter,
    counterAt: counterAt, placed: placed };
})();
