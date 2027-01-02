/* Real Car — a helicopter on a friend's car in a LAN game.
 *
 * Every contact is resolved once, on the pilot's machine: it flies against
 * his copy of the car (aircraft-contact.js) and says where on the car he
 * is, how hard he met it and how much he shoved it. The driver's machine
 * gives his own car that push, weight and damage; he and everybody else draw
 * the helicopter on the car as they have it, so it does not trail behind at
 * speed. The driver in turn says how his car lies when it has gone over.
 *
 * A contact is [n, craft, driver, driver's generation, x, h, z, yaw, met,
 * rest, load, what, support x, z, way, push x, z]: x, z and the way in the
 * car's frame, h above its road; cm, mrad, cm/s and N. While one is on his
 * car the driver tells how it speeds up, brakes and turns: [right, aft] in
 * the car's frame, cm/s2.
 *
 * RC.lanAircraftContact = { init(), cars(), pull(mesh), settle(dt) } */
window.RC = window.RC || {};
RC.lanAircraftContact = (function () {
  'use strict';

  var PERIOD = 0.1, FRESH = 350;      /* s between tellings; ms one holds */
  var SUPPORT = 1, SIDE = 2, FLANK = 4, HIGH = 8;
  var held = {};                      /* by craft: a friend's contact as drawn here */
  var out = null, since = 0, count = 0;   /* mine, not yet told */
  var tipped = false, told = 0;       /* my car lies over */
  var lying = {};                     /* by driver: how his lies */
  var pulls = {};                     /* by driver: how his speeds up */
  var last = null, span = 0, pulled = false;   /* my car's speed, a moment ago */

  function cm(v) { return Math.round(v * 100); }
  function mrad(v) { return Math.round(Math.atan2(Math.sin(v), Math.cos(v)) * 1000); }

  /* the friends' driven cars, for the solver */
  function cars() {
    if (!RC.lan || !RC.lan.id) return [];
    return RC.lanVehicles.occupied().filter(function (c) { return c.driver !== RC.lan.id; });
  }

  /* a car's frame is that of aircraft-contact.js: x to its right, z aft */
  function local(car, x, z) {
    var c = Math.cos(car.heading), s = Math.sin(car.heading);
    return { x: x * c - z * s, z: x * s + z * c };
  }
  function world(car, x, z) {
    var c = Math.cos(car.heading), s = Math.sin(car.heading);
    return { x: x * c + z * s, z: -x * s + z * c };
  }

  /* the car that player drives, as this machine has it */
  function carOf(driver) {
    var mine = driver === RC.lan.id;
    var found = !mine && cars().find(function (c) { return c.driver === driver; });
    if (!mine && !found) return null;
    return RC.car.contactVehicles().find(function (c) {
      return mine ? c.own : c.mesh === found.mesh;
    }) || null;
  }

  /* ---- what I fly ---- */

  function gather(dt) {
    var craft = RC.flight.craft;
    since += dt;
    if (!craft || craft.kind !== 'heli') { out = null; return; }
    var friends = cars();
    var now = RC.aircraftContact.touches;
    for (var i = 0; i < now.length; i++) {
      var t = now[i];
      var friend = friends.find(function (c) { return c.mesh === t.vehicle; });
      if (!friend) continue;
      if (!out || out.driver !== friend.driver) {
        out = { driver: friend.driver, met: 0, push: { x: 0, z: 0 }, at: true };
        since = PERIOD;
      }
      out.car = t.vehicle;
      out.touch = t;
      out.fresh = true;
      out.met = Math.max(out.met, t.severity);
      out.push.x += t.push.x;
      out.push.z += t.push.z;
    }
    if (!out || !out.fresh || since < PERIOD && out.met < 2.5) return;
    var car = out.car, p = craft.mesh.position, h = { heading: car.rotation.y };
    var at = local(h, p.x - car.position.x, p.z - car.position.z);
    var u = out.touch;
    var way = u.way ? local(h, u.way.x, u.way.z) : null;
    var push = local(h, out.push.x, out.push.z);
    RC.lan.send('aircontact', [++count, RC.flight.crafts().indexOf(craft), out.driver,
      RC.lan.generation(out.driver) || 0, cm(at.x),
      cm(p.y - RC.car.groundHeight(car.position.x, car.position.z)), cm(at.z),
      mrad(craft.yaw - car.rotation.y), cm(out.met), cm(Math.min(1, u.severity)), Math.round(u.load),
      (u.support ? SUPPORT : 0) | (u.side ? SIDE : 0) | (u.flank ? FLANK : 0) | (u.high ? HIGH : 0),
      u.support ? cm(u.support.x) : 0, u.support ? cm(u.support.z) : 0,
      way ? mrad(Math.atan2(way.x, way.z)) : 0, cm(push.x), cm(push.z)]);
    since = out.met = out.push.x = out.push.z = 0;
    out.fresh = false;
  }

  /* ---- what a friend flies ---- */

  function heard(d, from) {
    var i = d[1], craft = RC.flight.crafts()[i], h = held[i];
    /* only its pilot speaks for it; old words and a seat's last owner do not count */
    if (!craft || craft.kind !== 'heli' || craft.remote !== from) return;
    if (h && h.by === from && d[0] <= h.n) return;
    var gen = RC.lan.generation(d[2]);
    if (gen !== undefined && d[3] !== gen) return;
    var to = { x: d[4] / 100, y: d[5] / 100, z: d[6] / 100, yaw: d[7] / 1000 };
    if (!h || h.by !== from || h.driver !== d[2]) {
      h = held[i] = { by: from, driver: d[2], w: 0,
        rel: { x: to.x, y: to.y, z: to.z, yaw: to.yaw } };
    }
    h.n = d[0];
    h.to = to;
    h.at = performance.now();
    var what = d[11];
    h.rest = d[9] / 100;
    h.load = d[10];
    h.support = what & SUPPORT ? { x: d[12] / 100, z: d[13] / 100 } : null;
    var car = carOf(d[2]);
    if (!car) return;
    if (car.own) {
      var shove = world(car, d[15] / 100, d[16] / 100);
      if (shove.x || shove.z) RC.car.contactPush(car, shove.x, shove.z);
    }
    var way = what & SIDE ? world(car, Math.sin(d[14] / 1000), Math.cos(d[14] / 1000)) : null;
    var at = craft.mesh.position;
    RC.aircraftContact.take(car, { vehicle: car.mesh, craft: craft.mesh, x: at.x, y: at.y, z: at.z,
      load: h.load, severity: d[8] / 100, side: !!(what & SIDE), flank: !!(what & FLANK),
      high: !!(what & HIGH), way: way, support: h.support, mass: car.mass, dt: PERIOD });
  }

  function ride(dt) {
    var k = Math.min(1, dt * 12);
    Object.keys(held).forEach(function (i) {
      var h = held[i], craft = RC.flight.crafts()[i];
      var car = craft && craft.remote === h.by && carOf(h.driver);
      var on = car && performance.now() - h.at < FRESH;
      h.w = Math.max(0, Math.min(1, h.w + (on ? dt : -dt) * 4));
      if (!car || !on && !h.w) {
        if (craft) craft.lanOn = false;
        delete held[i];
        return;
      }
      var r = h.rel, t = h.to;
      r.x += (t.x - r.x) * k;
      r.y += (t.y - r.y) * k;
      r.z += (t.z - r.z) * k;
      r.yaw += Math.atan2(Math.sin(t.yaw - r.yaw), Math.cos(t.yaw - r.yaw)) * k;
      var off = world(car, r.x, r.z), p = craft.mesh.position;
      var turn = car.heading + r.yaw - craft.yaw;
      p.x += (car.x + off.x - p.x) * h.w;
      p.y += (car.y + r.y - p.y) * h.w;
      p.z += (car.z + off.z - p.z) * h.w;
      craft.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * h.w;
      craft.mesh.rotation.y = craft.yaw;
      craft.lanOn = true;
      /* the springs are set afresh every frame */
      if (on && h.support) RC.aircraftContact.weigh(car, h.load, h.support, h.rest);
    });
  }

  /* ---- how a car under one speeds up ---- */

  /* from my car's speed in the game's own time: the words about where it
     is arrive too unevenly to work it out from them */
  function tellPull(dt) {
    var under = Object.keys(held).some(function (i) { return held[i].driver === RC.lan.id; });
    var car = under && carOf(RC.lan.id);
    if (!car) {
      last = null;
      span = 0;
      return;
    }
    if (!last) {
      last = { x: car.vx, z: car.vz };
      return;
    }
    span += dt;
    if (span < PERIOD) return;
    var a = local(car, (car.vx - last.x) / span, (car.vz - last.z) / span);
    var hard = Math.hypot(a.x, a.z) > 0.5;
    if (hard || pulled) {
      RC.lan.send('carpull', [Math.max(-3000, Math.min(3000, cm(a.x))),
        Math.max(-3000, Math.min(3000, cm(a.z)))]);
    }
    pulled = hard;
    last = { x: car.vx, z: car.vz };
    span = 0;
  }

  /* for the solver: how a friend's car speeds up now, in the world, or null */
  function pull(mesh) {
    var car = cars().find(function (c) { return c.mesh === mesh; });
    var p = car && pulls[car.driver];
    if (!p || performance.now() - p.at >= FRESH) return null;
    return world({ heading: mesh.rotation.y }, p.x, p.z);
  }

  /* ---- a car that has gone over ---- */

  function tellTilt(dt) {
    var ps = RC.player.state;
    var over = ps.mode === 'driving' && !!ps.car && !!RC.vehicleRoll.state &&
      Math.abs(RC.vehicleRoll.state.angle) > 0.15;
    told += dt;
    if (over && told >= PERIOD) {
      var m = ps.car.mesh || RC.car.mesh, q = m.quaternion;
      RC.lan.send('cartilt', [cm(m.position.x), cm(m.position.y), cm(m.position.z),
        Math.round(q.x * 1e4), Math.round(q.y * 1e4), Math.round(q.z * 1e4), Math.round(q.w * 1e4)]);
      told = 0;
    } else if (!over && tipped) RC.lan.send('cartilt', []);
    tipped = over;
  }

  function showTilts(dt) {
    var k = Math.min(1, dt * 12);
    cars().forEach(function (c) {
      var l = lying[c.driver];
      if (!l) return;
      if (!l.length) {
        c.mesh.rotation.set(0, c.mesh.rotation.y, 0);
        delete lying[c.driver];
        return;
      }
      c.mesh.position.lerp(new THREE.Vector3(l[0] / 100, l[1] / 100, l[2] / 100), k);
      c.mesh.quaternion.slerp(new THREE.Quaternion(l[3], l[4], l[5], l[6]).normalize(), k);
    });
  }

  /* once a frame, when every car has made its move */
  function settle(dt) {
    if (!RC.lan || !RC.lan.id || !(dt > 0)) return;
    gather(dt);
    ride(dt);
    tellPull(dt);
    tellTilt(dt);
    showTilts(dt);
  }

  function clear() {
    Object.keys(held).forEach(function (i) {
      var c = RC.flight.crafts()[i];
      if (c) c.lanOn = false;
    });
    held = {};
    lying = {};
    pulls = {};
    last = null;
    out = null;
    tipped = false;
  }

  function whole(d, n) {
    return Array.isArray(d) && d.length === n && d.every(function (v) {
      return Number.isSafeInteger(v) && Math.abs(v) <= 1e9;
    });
  }

  function init() {
    var net = RC.lan;
    net.define('aircontact', { relay: true, valid: function (d) {
      return whole(d, 17) && d[1] >= 0 && d[1] < 16 && d[2] >= 1 && Math.abs(d[4]) <= 1000 &&
        Math.abs(d[6]) <= 1000 && d[5] >= -500 && d[5] <= 1000 && d[8] >= 0 && d[8] <= 3000 &&
        d[10] >= 0 && d[10] <= 40000 && Math.abs(d[15]) <= 1500 && Math.abs(d[16]) <= 1500 ? d : null;
    } });
    net.define('cartilt', { relay: true, valid: function (d) {
      return Array.isArray(d) && !d.length || whole(d, 7) ? d : null;
    } });
    net.define('carpull', { relay: true, valid: function (d) {
      return whole(d, 2) && Math.abs(d[0]) <= 3000 && Math.abs(d[1]) <= 3000 ? d : null;
    } });
    net.on('aircontact', heard);
    net.on('carpull', function (d, from) {
      pulls[from] = { x: d[0] / 100, z: d[1] / 100, at: performance.now() };
    });
    net.on('cartilt', function (d, from) {
      lying[from] = d.length ? d.slice(0, 3).concat(d.slice(3).map(function (v) { return v / 1e4; })) : d;
    });
    net.on('welcome', clear);
    net.on('end', clear);
    net.on('leave', function (id) {
      delete lying[id];
      delete pulls[id];
    });
  }

  return { init: init, cars: cars, pull: pull, settle: settle };
})();
