/* Real Car — tanks in a LAN game. Each player says where the tank is that
 * they took and how its turret and gun lie; the others draw it. A shell is
 * flown on every machine, but only the host's copy harms vehicles, people
 * and tanks (walls are broken by the gunner's own shell, state.js). What a
 * blast does to armour is the host's to say, and a late friend gets it all.
 *
 * RC.lanTanks = { init(), update(dt), tanks(), abandoned() } */
RC.lanTanks = (function () {
  'use strict';

  var PERIOD = 0.1, MOST = 200;       /* s between poses; hits remembered per tank */
  var others = {};                    /* by seat: { tank, pose, at } */
  var hits = {};                      /* by seat: host: what it told; else not yet shown */
  var shells = [], elapsed = 0, had = null, passing = false;

  function lan() { return RC.lan; }
  function host() { return lan().role === 'host'; }
  function cm(v) { return Math.round(v * 100); }
  function mrad(v) { return Math.round(Math.atan2(Math.sin(v), Math.cos(v)) * 1000); }

  function whole(a, length) {
    return Array.isArray(a) && a.length === length && a.every(function (v) {
      return Number.isInteger(v) && Math.abs(v) <= 1e9;
    });
  }

  function own() { return RC.tankDrive.tank; }
  function tankOf(seat) { return seat === lan().id ? own() : others[seat] && others[seat].tank; }

  /* ---- armour ---- */

  function local(tank, p) {
    var v = tank.group.worldToLocal(new THREE.Vector3(p.x, p.y, p.z));
    return [cm(v.x), cm(v.y), cm(v.z)];
  }

  function world(tank, d, i) {
    tank.group.updateMatrixWorld(true);
    return tank.group.localToWorld(new THREE.Vector3(d[i] / 100, d[i + 1] / 100, d[i + 2] / 100));
  }

  /* puts the host in charge of what explosions do to this tank */
  function watch(tank, seat) {
    var data = tank.group.userData;
    data.lanSeatOfTank = seat;
    if (data.lanPlate || !data.plate) return;
    var plate = data.lanPlate = data.plate;
    data.plate = function (amount, at, blast, from) {
      var who = data.lanSeatOfTank;
      if (passing || !blast || !at || !lan().id) return plate(amount, at, blast, from);
      tank.group.updateMatrixWorld(true);
      var hit = [Math.round(amount * 10)].concat(local(tank, at), local(tank, from || at));
      if (!host()) {
        if (who === lan().id) lan().send('hurt', hit, 1);
        return 0;
      }
      var harm = plate(amount, at, blast, from);
      if (harm > 0) {
        var list = hits[who] || (hits[who] = []);
        if (list.length < MOST) list.push(hit);
        lan().send('armour', [who].concat(hit));
      }
      return harm;
    };
  }

  function strike(tank, d, i) {
    RC.car.health.damage(tank.group, d[i] / 10, null, world(tank, d, i + 1), true, world(tank, d, i + 4));
  }

  function told(d) {
    var tank = tankOf(d[0]);
    if (!tank) return (hits[d[0]] || (hits[d[0]] = [])).push(d.slice(1));
    passing = true;
    strike(tank, d, 1);
    passing = false;
  }

  /* what seat's tank had suffered before they took it */
  function carried(d, seat) {
    var o = others[seat];
    if (!o) return;
    passing = true;
    strike(o.tank, d, 0);
    passing = false;
    (hits[seat] || (hits[seat] = [])).push(d);
    lan().peers.forEach(function (id) { if (id !== seat) lan().send('armour', [seat].concat(d), id); });
  }

  /* ---- the others' tanks ---- */

  function drop(seat) {
    var o = others[seat];
    delete others[seat];
    delete hits[seat];
    if (!o) return;
    RC.car.removeDynamicStatic(o.tank.group);
    RC.car.health.reset(o.tank.group);
    o.tank.dispose();
  }

  function place(o, k) {
    var s = o.tank.state, d = o.pose;
    var dx = d[0] / 100 - s.pos.x, dz = d[1] / 100 - s.pos.z;
    if (Math.hypot(dx, dz) > 8) k = 1;
    s.pos.x += dx * k;
    s.pos.z += dz * k;
    s.pos.y = RC.car.groundHeight(s.pos.x, s.pos.z);
    function towards(now, to) { return now + Math.atan2(Math.sin(to - now), Math.cos(to - now)) * k; }
    s.heading = towards(s.heading, d[2] / 1000);
    o.tank.turret.rotation.y = towards(o.tank.turret.rotation.y, d[3] / 1000);
    o.tank.barrel.rotation.x = towards(o.tank.barrel.rotation.x, d[4] / 1000);
  }

  function show(d, seat) {
    if (seat === lan().id) return;
    var o = others[seat];
    if (!o) {
      var tank = RC.models.armyTank.create();
      o = others[seat] = { tank: tank, pose: d };
      place(o, 1);
      tank.update(0);
      tank.group.userData.size = { x: tank.bounds.halfWidth * 2, z: tank.bounds.halfLength * 2 };
      RC.core.scene.add(tank.group);
      RC.car.addDynamicStatic(tank.group);
      watch(tank, seat);
      if (!host()) {
        (hits[seat] || []).forEach(function (h) { told([seat].concat(h)); });
        delete hits[seat];
      }
    }
    o.pose = d;
  }

  function pose() {
    var t = own(), s = t.state;
    return [cm(s.pos.x), cm(s.pos.z), mrad(s.heading), mrad(t.turret.rotation.y), mrad(t.barrel.rotation.x),
      RC.tankDrive.active() ? 1 : 0];
  }

  /* ---- shells ---- */

  function loosed(d, seat) {
    if (seat === lan().id) return;
    var from = new THREE.Vector3(d[0] / 100, d[1] / 100, d[2] / 100);
    var way = new THREE.Vector3(d[3] / 1000, d[4] / 1000, d[5] / 1000);
    var gun = others[seat] && others[seat].tank.group;
    shells.push(RC.tankShells.fire(from, way, gun, false, host() ? 'host' : 'shown'));
    RC.audio.explosion(2, 0.35);
  }

  /* my own shell has left the barrel */
  function fired(from, dir) {
    if (!lan().id) return;
    lan().send('tankfire', [cm(from.x), cm(from.y), cm(from.z),
      Math.round(dir.x * 1000), Math.round(dir.y * 1000), Math.round(dir.z * 1000)]);
  }

  function update(dt) {
    if (!lan().id) return;
    var mine = own();
    if (mine) watch(mine, lan().id);
    for (var seat in others) {
      place(others[seat], Math.min(1, dt * 12));
      others[seat].tank.update(dt);
    }
    shells = shells.filter(function (shell) { return !shell.fly(dt); });
    elapsed += dt;
    if (elapsed < PERIOD) return;
    elapsed = 0;
    /* out of it, or into another: the old one is gone for the others */
    if (had && had !== mine) {
      delete hits[lan().id];
      lan().send('tankgone', 1);
    }
    if (mine) {
      lan().send('tank', pose());
      if (had !== mine) (mine.hits || []).slice().forEach(function (d) {
        if (!host()) return lan().send('carried', d, 1);
        (hits[1] || (hits[1] = [])).push(d);
        lan().send('armour', [1].concat(d));
      });
    }
    had = mine;
  }

  function clear() {
    Object.keys(others).forEach(drop);
    shells.forEach(function (s) { s.remove(); });
    shells = [];
    hits = {};
    had = null;
  }

  /* friends' tanks that stand with nobody in them, for the host to time */
  function abandoned() {
    return Object.keys(others).filter(function (seat) { return !others[seat].pose[5]; })
      .map(function (seat) { return { seat: Number(seat), tank: others[seat].tank }; });
  }

  function tanks() { return Object.keys(others).map(function (seat) { return others[seat].tank; }); }

  function init() {
    var net = lan();
    net.define('tank', { relay: true, valid: function (d) { return whole(d, 6) ? d : null; } });
    net.define('tankgone', { relay: true, valid: function (d) { return d === 1 ? d : null; } });
    net.define('tankfire', { relay: true, valid: function (d) { return whole(d, 6) ? d : null; } });
    net.define('hurt', { valid: function (d) { return whole(d, 7) && d[0] > 0 && d[0] <= 10000 ? d : null; } });
    net.define('armour', { valid: function (d) { return whole(d, 8) ? d : null; } });
    net.define('carried', { valid: function (d) { return whole(d, 7) && d[0] > 0 && d[0] <= 10000 ? d : null; } });
    net.on('carried', function (d, from) { if (host()) carried(d, from); });
    net.on('tank', show);
    net.on('tankgone', function (d, from) { drop(from); });
    net.on('tankfire', loosed);
    net.on('hurt', function (d, from) {
      if (host() && others[from]) strike(others[from].tank, d, 0);
    });
    net.on('armour', function (d, from) { if (!host() && from === 1) told(d); });
    net.on('join', function (id) {
      if (own()) net.send('tank', pose(), id);
      Object.keys(hits).forEach(function (seat) {
        hits[seat].forEach(function (h) { net.send('armour', [Number(seat)].concat(h), id); });
      });
    });
    net.on('welcome', clear);
    net.on('end', clear);
    net.on('leave', drop);
  }

  return { init: init, update: update, fired: fired, tanks: tanks, abandoned: abandoned };
})();
