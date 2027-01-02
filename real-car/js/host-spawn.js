/* Real Car — pickups the host puts down from Settings → Cheats → Spawn.
 * Only the host (or a player on his own) creates them; friends see and
 * collect them, the host says who got which, and each goes once. Ids are
 * never used twice, and a friend who comes later hears of what still lies
 * there.
 *
 * RC.hostSpawn = { register(key, { name, model(), room(), take() }),
 *   items() -> [{ key, name }], spawn(key) -> { ok, reason }, init(),
 *   update(dt, scene), list() -> [{ id, key, x, y, z }] }
 * register adds other things to the picker (vehicles, cases): model() is
 * what lies there, room() whether he can carry it now, take() hands it
 * over. A spec may instead carry spawn(at, heading), distances[], count()
 * and occupied(x, z, reach). Host-spawn chooses a clear at; the spec puts
 * its own item there, outside this list, with its own prompt and LAN channel. */
window.RC = window.RC || {};
RC.hostSpawn = (function () {
  'use strict';

  var MOST = 20;               /* lying about at once: phones draw each */
  var REACH = 1.3;             /* m to take one, as the town's own */
  var PERSON = 0.9, APART = 0.65;
  var registry = {}, keys = [];
  var things = [], next = 1, asked = {}, full = null;

  function register(key, spec) {
    if (!registry[key]) keys.push(key);
    registry[key] = spec;
  }

  function rounds(kind, name) {
    register(kind + '-ammo', {
      name: name,
      model: function () { return RC.ammoCaches.model(kind); },
      room: function () { return RC.weapons.ammoRoom(kind) > 0; },
      take: function () {
        var got = RC.weapons.addAmmo(kind, RC.ammoCaches.KINDS[kind].count);
        return name + ': +' + got;
      }
    });
  }

  function longGun(id, name) {
    register(id, {
      name: name,
      model: function () { return RC.models.extraWeapons.pickup(id); },
      room: function () {
        return !RC.extraWeapons.owned(id) || RC.weapons.ammoRoom(id) > 0;
      },
      take: function () {
        RC.extraWeapons.collect(id);
        return RC.extraWeapons.collected(id);
      }
    });
  }

  function heavy(kind, name, count) {
    register(kind, {
      name: name,
      model: function () { return RC.models.heavyWeapons.pickup(kind); },
      room: function () { return RC.weapons.ammoRoom(kind) > 0; },
      take: function () {
        var got = RC.weapons.addAmmo(kind, count);
        return name + ': +' + got;
      }
    });
  }

  longGun('shotgun', 'Shotgun');
  longGun('smg', 'SMG');
  longGun('rifle', 'Rifle');
  heavy('launcher', 'Rocket launcher', 1);
  heavy('grenade', 'Grenades', 2);
  heavy('tnt', 'TNT', 1);
  rounds('pistol', 'Pistol rounds');
  rounds('shotgun', 'Shotgun shells');
  rounds('smg', 'SMG rounds');
  rounds('rifle', 'Rifle rounds');

  function role() { return RC.lan && RC.lan.role; }

  function note(text) { if (RC.hud) RC.hud.flash(text); }

  function total() {
    return things.length + keys.reduce(function (n, key) {
      var count = registry[key].count;
      return n + (count ? count() : 0);
    }, 0);
  }

  /* ---- a place for it ---- */

  function inSolid(x, z, margin) {
    return RC.car.solidsNear(x, z, 3).some(function (s) {
      var dx = x - s.x, dz = z - s.z;
      return Math.abs(dx * s.cos - dz * s.sin) < s.hx + margin &&
        Math.abs(dx * s.sin + dz * s.cos) < s.hz + margin;
    });
  }

  function inBuilding(p) {
    return !!(RC.homes && RC.homes.active ||
      RC.hospitalFloors && RC.hospitalFloors.active ||
      RC.hospital && RC.hospital.inLobby(p) ||
      RC.armyBunker && RC.armyBunker.inside(p));
  }

  function near(x, z, p, reach) { return !!p && Math.hypot(p.x - x, p.z - z) < reach; }

  /* inside a car's footprint, whatever way it stands */
  function underCar(x, z, p, heading, size) {
    if (!p) return false;
    var dx = x - p.x, dz = z - p.z, c = Math.cos(heading || 0), s = Math.sin(heading || 0);
    return Math.abs(dx * c - dz * s) < ((size && size.x) || 1.9) / 2 + 0.2 &&
      Math.abs(dx * s + dz * c) < ((size && size.z) || 4.5) / 2 + 0.2;
  }

  function occupied(x, z) {
    var traffic = RC.traffic || {};
    var cars = (traffic.vehicles || []).concat(traffic.wrecks || [], RC.player.props || []);
    if (cars.some(function (v) {
      return v && !v.dead && v.mesh &&
        underCar(x, z, v.mesh.position, v.mesh.rotation.y, v.mesh.userData && v.mesh.userData.size);
    })) return true;
    var own = RC.car.state;
    if (own && underCar(x, z, own.pos, own.heading)) return true;
    if (role() === 'host' && RC.lan.peers.some(function (id) {
      return near(x, z, RC.lanMotion.player(id), PERSON);
    })) return true;
    return things.some(function (t) { return near(x, z, t, APART); }) || keys.some(function (key) {
      var spec = registry[key];
      return spec.occupied && spec.occupied(x, z, APART);
    });
  }

  /* Level enough and nothing in the way, all the way from him: no walls,
     parked cars, drops or steps he could not take. */
  function clear(from, x, z) {
    var to = { x: x, z: z }, homes = RC.homes;
    function walk() { RC.player.walk({ x: from.x, z: from.z }, to); }
    /* a tried step must not move him to another room or storey */
    if (homes && homes.aside) homes.aside(walk); else walk();
    if (Math.hypot(to.x - x, to.z - z) > 0.05) return null;
    var base = RC.player.floor(from.x, from.z), last = base;
    /* in a building its outline is all round him: the walk above has
       kept to its walls and furniture */
    var indoors = inBuilding(from);
    var wards = RC.hospitalFloors && RC.hospitalFloors.active && RC.hospitalFloors;
    var length = Math.hypot(x - from.x, z - from.z), n = Math.ceil(length / 0.25);
    for (var i = 1; i <= n; i++) {
      var px = from.x + (x - from.x) * i / n, pz = from.z + (z - from.z) * i / n;
      var y = RC.player.floor(px, pz);
      if (Math.abs(y - last) > 0.3 || Math.abs(y - base) > 0.6) return null;
      last = y;
      /* the walk does not try the hospital's upper walls for us */
      if (wards && wards.group && wards.stand(px - wards.group.position.x,
          pz - wards.group.position.z, y) === null) return null;
      /* not the first step: he may stand right against something */
      if (!indoors && length * i / n > 0.6 && inSolid(px, pz, 0.1)) return null;
    }
    if (!indoors && inSolid(x, z, 0.4) || occupied(x, z)) return null;
    return { x: x, y: last, z: z };
  }

  function place(distances) {
    var me = RC.player.state, foot = me.mode === 'foot';
    var far = distances || (foot ? [2.1, 2.7, 3.3, 1.7] : [4, 5, 6, 3.5]);
    var turns = [0, 0.35, -0.35, 0.7, -0.7, 1, -1];
    for (var i = 0; i < far.length; i++) {
      for (var j = 0; j < turns.length; j++) {
        var h = me.heading + turns[j];
        var spot = clear(me.pos, me.pos.x - Math.sin(h) * far[i], me.pos.z - Math.cos(h) * far[i]);
        if (spot) { spot.heading = h; return spot; }
      }
    }
    return null;
  }

  /* ---- what lies there ---- */

  function add(id, key, x, y, z) {
    if (things.some(function (t) { return t.id === id; })) return;
    things.push({ id: id, key: key, x: x, y: y, z: z, mesh: null });
  }

  function remove(t) {
    things.splice(things.indexOf(t), 1);
    delete asked[t.id];
    if (t.mesh && t.mesh.parent) t.mesh.parent.remove(t.mesh);
  }

  function show(t, scene) {
    if (!t.mesh) {
      t.mesh = registry[t.key].model();
      t.mesh.position.set(t.x, t.y, t.z);
      t.mesh.traverse(function (o) { o.userData.weaponEffect = true; });   /* no bullet stops at it */
      t.mesh.name = 'host-spawn';
    }
    if (!t.mesh.parent) scene.add(t.mesh);
  }

  function tell(t, to) { RC.lan.send('spawn', [t.id, t.key, t.x, t.y, t.z], to); }

  function spawn(key) {
    function no(reason) { return { ok: false, reason: reason }; }
    var city = role() === 'guest' && RC.lan.owner;   /* the server puts it down */
    if (role() === 'guest' && !city) return no('Only the LAN host can spawn things.');
    if (!registry[key]) return no('No such thing.');
    if (!RC.player.state.pos || RC.player.down) return no('Not while he is down.');
    if (RC.flight && RC.flight.active()) return no('Get out of the aircraft first.');
    /* a spec with its own spawn places it itself, outside this list:
       the warhead case lives in warhead.js's cases with that module's
       own pickup prompt, arming and LAN sync, not in the things here */
    if (registry[key].spawn) {
      var spec = registry[key];
      if (total() >= MOST) return no('Too much lying about. Pick some up first.');
      var at = place(spec.distances);
      if (!at) return no('No room in front of you. Turn or step back.');
      return spec.spawn(at, at.heading)
        ? { ok: true, reason: null }
        : no('Could not put it down.');
    }
    if (total() >= MOST) return no('Too much lying about. Pick some up first.');
    var at = place();
    if (!at) return no('No room in front of you. Turn or step back.');
    if (city) {
      RC.lan.send('spawnput', [key, at.x, at.y, at.z]);
      return { ok: true, reason: null };
    }
    add(next++, key, at.x, at.y, at.z);
    var t = things[things.length - 1];
    if (RC.core.scene) show(t, RC.core.scene);
    if (role() === 'host') tell(t);
    return { ok: true, reason: null };
  }

  /* ---- taking ---- */

  /* the host's word, or a game of one's own: `who` has it */
  function settle(t, who) {
    remove(t);
    if (who !== (RC.lan && RC.lan.id || 0)) return;
    var said = registry[t.key].take();
    if (RC.audio && RC.audio.click) RC.audio.click();
    note(said);
  }

  function claim(t, who) {
    if (RC.lan && RC.lan.id) RC.lan.send('spawngone', [t.id, who]);
    settle(t, who);
  }

  function take(t) {
    if (!registry[t.key].room()) {
      if (full !== t.id) note('No room for more ' + registry[t.key].name);
      full = t.id;
    } else if (!RC.lan || !RC.lan.id) claim(t, 0);
    else if (role() === 'host') claim(t, RC.lan.id);
    else if (!(performance.now() - asked[t.id] < 1000)) {
      asked[t.id] = performance.now();
      RC.lan.send('spawntake', t.id);
    }
  }

  function update(dt, scene) {
    if (!scene || !things.length) return;
    var me = RC.player.state;
    var foot = me.mode === 'foot' && !RC.player.down;
    things.slice().forEach(function (t) {
      show(t, scene);
      var far = me.pos ? Math.hypot(me.pos.x - t.x, me.pos.z - t.z) : Infinity;
      t.mesh.visible = far < 90;
      if (foot && far <= REACH && Math.abs(RC.player.floor(me.pos.x, me.pos.z) - t.y) < 1) take(t);
      else if (full === t.id && far > REACH + 1) full = null;
    });
  }

  function clearAll() {
    things.slice().forEach(remove);
    asked = {};
    full = null;
  }

  function id(n) { return Number.isSafeInteger(n) && n > 0; }

  function init() {
    var lan = RC.lan;
    lan.define('spawn', { valid: function (d) {
      return Array.isArray(d) && d.length === 5 && id(d[0]) && keys.indexOf(d[1]) >= 0 &&
        d.slice(2).every(function (v) { return typeof v === 'number' && Math.abs(v) <= 1e5; }) ? d : null;
    } });
    lan.define('spawntake', { valid: function (n) { return id(n) ? n : null; } });
    lan.define('spawngone', { valid: function (d) {
      return Array.isArray(d) && d.length === 2 && id(d[0]) && id(d[1]) && d[1] <= 65 ? d : null;   /* a city's most */
    } });
    function find(n) { return things.filter(function (t) { return t.id === n; })[0]; }
    /* a friend's 'spawn' is nobody's: only the host's is ever read */
    lan.on('spawn', function (d, from) {
      if (lan.role === 'guest' && from === 1) add(d[0], d[1], d[2], d[3], d[4]);
    });
    lan.on('spawntake', function (n, from) {
      if (lan.role !== 'host') return;
      var t = find(n), w = RC.lanMotion.player(from);
      if (t && w && Math.hypot(w.x - t.x, w.z - t.z) <= REACH + 3) claim(t, from);
    });
    lan.on('spawngone', function (d, from) {
      if (lan.role !== 'guest' || from !== 1) return;
      var t = find(d[0]);
      if (t) settle(t, d[1]);
    });
    lan.on('join', function (peer) {
      if (lan.role === 'host') things.forEach(function (t) { tell(t, peer); });
    });
    lan.on('welcome', clearAll);
    lan.on('end', function () { if (things.length && lan.role !== 'host') clearAll(); });
  }

  return {
    register: register, spawn: spawn, init: init, update: update,
    items: function () {
      return keys.map(function (k) { return { key: k, name: registry[k].name }; });
    },
    list: function () {
      return things.map(function (t) { return { id: t.id, key: t.key, x: t.x, y: t.y, z: t.z }; });
    }
  };
})();
