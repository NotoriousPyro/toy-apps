/* Guest prediction uses the normal player controller. Send its requested
 * steps, not world positions. The host sweeps them through its own town,
 * acknowledges consumed inputs and publishes one frame for all seats.
 * Distances on the wire are millimetres, headings milliradians. */
window.RC = window.RC || {};
RC.lanMotion = (function () {
  'use strict';

  var PERIOD = 0.05, HISTORY = 5, DELAY = 100;
  var players = {}, pending = [], doors = {}, dirty = {};
  var arrivals = {};
  var elapsed = 0, serial = 0, height = null, last = null, correction = null, present;
  var round = Math.round;

  function integer(n, limit) { return Number.isInteger(n) && Math.abs(n) <= limit; }

  /* Input [last sequence, pose, heading, ...[dx,dz,ms]], newest five
     repeated so a single dropped datagram does not lose a footstep.
     Snapshot rows [seat, incarnation, x,y,z, heading, pose, ack]. */
  /* top: the highest seat there is, 4 unless a dedicated city has more */
  function clean(d, input, top) {
    top = top || 4;
    if (!Array.isArray(d)) return null;
    if (input) {
      if (d.length < 4 || d.length > HISTORY + 3 || !integer(d[0], 1e9) || d[0] < d.length - 3 ||
          !integer(d[1], 127) || d[1] < 0 || !integer(d[2], 3142)) return null;
      for (var i = 3; i < d.length; i++) {
        var s = d[i];
        if (!Array.isArray(s) || s.length !== 3 || !integer(s[0], 1200) ||
            !integer(s[1], 1200) || !integer(s[2], 250) || s[2] <= 0) return null;
      }
      return d;
    }
    return d.length && d.length <= top && d.every(function (r) {
      return Array.isArray(r) && r.length === 8 && integer(r[0], top) && r[0] > 0 &&
        integer(r[1], 1e9) && integer(r[2], 1500000) && integer(r[3], 100000) &&
        integer(r[4], 1500000) && integer(r[5], 3142) && integer(r[6], 127) && r[6] >= 0 &&
        integer(r[7], 1e9) && r[7] >= 0;
    }) ? d : null;
  }

  var stoodAt = 0;

  function local() {
    /* a pilot is not seen walking: his aircraft is */
    var ps = RC.player.state, foot = ps.mode === 'foot' && !(RC.flight && RC.flight.active());
    var body = foot && RC.player.body;
    /* The foot controller already includes the stair height. */
    var pose = foot ? 1 | (ps.crouch ? 2 : 0) | (ps.peek ? 4 : 0) |
      (ps.lean < 0 ? 8 : ps.lean > 0 ? 16 : 0) : 0;
    /* 32: knocked off his feet, with 64 on his face. His figure's height
       is then no floor: keep the one he stood on. */
    var fall = foot && RC.player.fallen;
    if (fall) pose |= fall.front ? 96 : 32;
    else if (body) stoodAt = body.figure.position.y;
    return { x: ps.pos.x, z: ps.pos.z, y: body ? stoodAt : 0,
      h: Math.atan2(Math.sin(ps.heading), Math.cos(ps.heading)), pose: pose, m: pose & 1 };
  }

  function place(id, x, z, h) {
    var old = players[id];
    players[id] = { x: x, y: RC.car.groundHeight(x, z), z: z, h: h, pose: 1, m: 1,
      ack: old ? old.ack : 0, credit: 100, at: performance.now() };
    return players[id];
  }

  /* he sits in a car: the town still needs to know where */
  function ride(id, x, z, h) {
    var w = place(id, x, z, h);
    w.pose = w.m = 0;
  }

  function accept(d, id) {
    var w = players[id];
    if (!w || d[0] <= w.ack || (w.input && w.input[0] >= d[0])) return;
    /* Keep only the newest input bundle until the next simulation tick. */
    w.input = d;
  }

  /* The steps a walker asked for, no faster and no longer than he can have
     walked: the one rule of the host's browser and the dedicated server.
     step(x, z, ms) takes him there. */
  function stride(w, run, crouched, step) {
    var d = w.input;
    if (!d) return;
    w.input = null;
    var now = performance.now();
    w.credit = Math.min(300, w.credit + now - w.at);
    w.at = now;
    w.pose = d[1]; w.m = w.pose & 1; w.h = d[2] / 1000;
    var speed = w.pose & 2 ? crouched : run;
    for (var i = 3; i < d.length; i++) {
      var n = d[0] - (d.length - 1 - i);
      if (n <= w.ack) continue;
      w.ack = n;
      var ask = d[i], ms = Math.min(w.credit, ask[2]);
      w.credit -= ms;
      if (!w.m || !ms) continue;
      var scale = Math.min(1, speed * ms / (Math.hypot(ask[0], ask[1]) || 1)) / 1000;
      step(w.x + ask[0] * scale, w.z + ask[1] * scale, ms);
    }
  }

  function advance(w) {
    stride(w, RC.player.runSpeed, w.input && w.input[1] & 2 ? RC.models.playerCrouch.SPEED : 0, function (x, z, ms) {
      var pos = { x: x, z: z };
      w.y = RC.homes.remoteStep(w, w, pos, ms);
      w.x = pos.x; w.z = pos.z;
    });
  }

  function row(id, w) {
    return [id, RC.lan.generation(id), round(w.x * 1000), round(w.y * 1000),
      round(w.z * 1000), round(w.h * 1000), w.pose, w.ack || 0];
  }

  function predict(me) {
    if (!last) return;
    var ms = Math.min(250, Math.max(1, round(elapsed * 1000)));
    var moving = me.m && last.m;
    var dx = moving ? me.x - last.x : 0, dz = moving ? me.z - last.z : 0;
    /* A dedicated city has no cars: out of the walking steps (driving, just
       out, or put somewhere else) he says where he is. */
    if (RC.lan.dedicated && (!moving || Math.hypot(dx, dz) > 3)) {
      RC.lan.send('at', [round(me.x * 100), round(me.z * 100)]);
      dx = dz = 0;
      pending.length = 0;
    }
    /* a dedicated city has no floors or stairs of its own */
    var high = round(me.y * 100);
    if (RC.lan.dedicated && high !== height) {
      height = high;
      RC.lan.send('up', high);
    }
    var k = Math.min(1000, 1200 / (Math.hypot(dx, dz) || 1));
    pending.push([round(dx * k), round(dz * k), ms]);
    if (pending.length > 32) pending.shift();
    last = me;
    RC.lan.motion([++serial, me.pose, round(me.h * 1000)].concat(pending.slice(-HISTORY)));
  }

  function reconcile(p, ack) {
    if (!last || ack > serial) return;
    /* in a car, or out of it before the host has heard: he says where he is */
    if (RC.lanVehicles && RC.lanVehicles.carOf(RC.lan.id) !== null) { correction = null; return; }
    pending.splice(0, Math.max(0, pending.length - (serial - ack)));
    correction = null;
    if (!last.m || !p.m) return;
    var x = p.x - last.x, z = p.z - last.z;
    pending.forEach(function (s) { x += s[0] / 1000; z += s[1] / 1000; });
    if (Math.hypot(x, z) > 0.015) correction = { x: x, z: z };
  }

  function correct(dt) {
    if (!correction || RC.player.state.mode !== 'foot') return;
    var k = Math.hypot(correction.x, correction.z) > 1 ? 1 : Math.min(1, dt * 14);
    var dx = correction.x * k, dz = correction.z * k;
    var p = RC.player.state.pos;
    p.x += dx; p.z += dz;
    /* A correction is never a fresh input. */
    last.x += dx; last.z += dz;
    correction.x -= dx; correction.z -= dz;
  }

  function receive(d, from) {
    if (RC.lan.role === 'host') return accept(d, from);
    if (!last) return;
    d.forEach(function (r) {
      var id = r[0];
      if (RC.lan.generation(id) !== r[1]) return;
      var p = { x: r[2] / 1000, y: r[3] / 1000, z: r[4] / 1000,
        h: r[5] / 1000, pose: r[6], m: r[6] & 1 };
      if (id === RC.lan.id) reconcile(p, r[7]);
      else {
        /* one a dedicated city has no height of (driving, or just in) */
        if (RC.lan.dedicated && !p.y) p.y = RC.car.groundHeight(p.x, p.z);
        players[id] = p; present(p, id);
      }
    });
  }

  function sample(trail) {
    var t = performance.now() - DELAY;
    while (trail.length > 1 && trail[1].at <= t) trail.shift();
    var a = trail[0], b = trail[1] || a;
    var k = Math.max(0, Math.min(1, (t - a.at) / Math.max(1, b.at - a.at)));
    if (a.m !== b.m || Math.hypot(a.x - b.x, a.z - b.z) > 3) return a;
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k,
      z: a.z + (b.z - a.z) * k, h: a.h + Math.atan2(Math.sin(b.h - a.h), Math.cos(b.h - a.h)) * k,
      m: a.m, pose: a.pose };
  }

  /* Reliable door changes, including the final resting angle. A closed
     front door and an open interior leaf are the initial states. */
  function floors(h) { return [h.inside].concat(h.upper ? h.upper.slice(1) : []); }

  function door(h, leaf, fraction) {
    if (!RC.lan.id) return;
    var level = 0, index = -1;
    if (leaf) {
      level = floors(h).findIndex(function (g) {
        index = g.userData.doors.indexOf(leaf);
        return index >= 0;
      });
      if (level < 0) return;
    }
    var d = [h.id, level, index, round(fraction * 100)];
    dirty[d.slice(0, 3).join(':')] = d;
  }

  /* A house may stream in well after the reliable door snapshot. */
  function restore(h, level, group) {
    if (!RC.lan.id) return;
    group.userData.doors.forEach(function (leaf, index) {
      var d = doors[[h.id, level, index].join(':')];
      if (d) RC.interiorDoors.setRemote(h, group.userData, leaf, d[3] / 100);
    });
  }

  /* The town started over here and every door is back as built. The host's
     town is the shared one, so he tells the others; a guest puts the doors
     back the way the others still have them. */
  function cleared() {
    if (!RC.lan.id) return;
    Object.keys(doors).forEach(function (key) {
      var d = doors[key];
      if (RC.lan.role === 'host') {
        dirty[key] = [d[0], d[1], d[2], 0];
        return;
      }
      var h = RC.homes.list.find(function (home) { return home.id === d[0]; });
      if (h) set(h, d);
    });
  }

  /* a friend's door as he has it, if this machine has built that floor */
  function set(h, d) {
    if (d[2] < 0) {
      var front = h.shell.userData.frontDoor;
      front.angle = front.maxAngle * d[3] / 100;
      return;
    }
    var floor = floors(h)[d[1]], leaf = floor && floor.userData.doors[d[2]];
    if (leaf) RC.interiorDoors.setRemote(h, floor.userData, leaf, d[3] / 100);
  }

  /* the others who are about on foot */
  function walkers() {
    return Object.keys(players).map(function (id) { return players[id]; })
      .filter(function (w) { return w.m; });
  }

  function occupied(h) {
    for (var id in players) if (players[id].m && players[id].room === h) return true;
    return false;
  }

  function validDoor(d) {
    return Array.isArray(d) && d.length === 4 && typeof d[0] === 'string' && d[0].length <= 48 &&
      integer(d[1], 12) && d[1] >= 0 && integer(d[2], 32) && d[2] >= -1 &&
      integer(d[3], 100) && d[3] >= 0 ? d : null;
  }

  function applyDoor(d, from) {
    var h = RC.homes.list.find(function (home) { return home.id === d[0]; });
    if (!h || RC.buildingDamage.fallen(h.shell)) return;
    var host = RC.lan.role === 'host', w = players[from];
    var floor = floors(h)[d[1]], leaf = floor && floor.userData.doors[d[2]];
    if (host && from !== 1) {
      if (!w || !w.m || (d[2] >= 0 && (!leaf || w.room !== h || w.storey !== d[1]))) return;
      var at = h.shell.worldToLocal(new THREE.Vector3(w.x, 0, w.z));
      var target = leaf ? leaf.object.position : h.front;
      if (Math.hypot(at.x - target.x, at.z - target.z) > 3) return;
    }
    var key = d.slice(0, 3).join(':');
    doors[key] = d;
    if (from !== RC.lan.id) set(h, d);
    if (host) RC.lan.peers.forEach(function (id) {
      if (id !== from) RC.lan.send('leaf', d, id);
    });
  }

  function update(dt) {
    var lan = RC.lan;
    if (!lan.id) return;
    if (lan.role === 'guest') correct(dt);
    elapsed += dt;
    if (elapsed < PERIOD) return;
    Object.keys(dirty).forEach(function (key) {
      if (lan.role === 'host') applyDoor(dirty[key], 1);
      else {
        doors[key] = dirty[key];
        lan.send('leaf', dirty[key]);
      }
      delete dirty[key];
    });
    var me = local();
    if (lan.role === 'host') {
      for (var seat in arrivals) if (performance.now() >= arrivals[seat]) join(Number(seat));
      var frame = [row(1, me)];
      lan.peers.forEach(function (id) {
        var w = players[id];
        if (!w) return;
        advance(w);
        present({ x: w.x, y: w.y, z: w.z, h: w.h, m: w.m, pose: w.pose }, id);
        frame.push(row(id, w));
      });
      lan.motion(frame);
    } else predict(me);
    elapsed = 0;
  }

  /* Try the path first, beyond a full door swing. Recheck the live
     walkers on every join, since a previous guest may have moved. */
  function entrance(home) {
    var front = home.front;
    for (var row = 0; row < 6; row++) {
      for (var i = 0; i < 9; i++) {
        var x = front.x + Math.ceil(i / 2) * (i % 2 ? -1.25 : 1.25);
        var z = front.z + 2.2 + row * 1.25;
        var p = home.shell.localToWorld(new THREE.Vector3(x, 0, z));
        if (home.jambs.some(function (b) {
          return x > b.x0 - 0.45 && x < b.x1 + 0.45 && z > b.z0 - 0.45 && z < b.z1 + 0.45;
        })) continue;
        if (RC.car.solidsNear(p.x, p.z, 0.45).length) continue;
        if (p.distanceTo(RC.car.state.pos) < 3) continue;
        if (RC.traffic.vehicles.concat(RC.traffic.wrecks).some(function (v) {
          return Math.hypot(p.x - v.x, p.z - v.z) < 3;
        })) continue;
        if (Object.keys(players).some(function (id) {
          return Math.hypot(p.x - players[id].x, p.z - players[id].z) < 1.1;
        })) continue;
        return p;
      }
    }
    return null;
  }

  function join(id) {
    var lan = RC.lan;
    if (lan.role !== 'host') return;
    var me = local(), back = id === 3 ? 2.8 : 1.6, side = (id - 3) * 1.65;
    var home = RC.homes.active;
    var outside = home && entrance(home);
    if (home && !outside) {
      arrivals[id] = performance.now() + 500;
      return;
    }
    delete arrivals[id];
    var spawn = outside ? place(id, outside.x, outside.z, home.shell.rotation.y) :
      place(id, me.x + Math.sin(me.h) * back + Math.cos(me.h) * side,
        me.z + Math.cos(me.h) * back - Math.sin(me.h) * side, me.h);
    lan.send('here', { x: spawn.x, z: spawn.z, h: spawn.h }, id);
    /* The host may have opened doors before inviting anyone. */
    RC.homes.list.forEach(function (home) {
      var front = home.shell.userData.frontDoor;
      if (front.angle) door(home, null, front.angle / front.maxAngle);
      floors(home).forEach(function (floor) {
        if (floor) floor.userData.doors.forEach(function (leaf) {
          if (leaf.object.rotation.y) door(home, leaf, leaf.object.rotation.y / leaf.closed);
        });
      });
    });
    Object.keys(doors).forEach(function (key) { if (!dirty[key]) lan.send('leaf', doors[key], id); });
  }

  function init(moved, arrive) {
    present = moved;
    var lan = RC.lan;
    lan.on('motion', receive);
    lan.on('leave', function (id) { delete players[id]; delete arrivals[id]; });
    lan.on('end', function () {
      players = {}; doors = {}; dirty = {}; pending = []; arrivals = {};
      serial = elapsed = 0; height = last = correction = null;
    });
    lan.define('leaf', { valid: validDoor });
    lan.on('leaf', applyDoor);
    lan.on('join', join);
    lan.on('here', function (d, from) {
      if (lan.role !== 'guest' || from !== 1) return;
      arrive(d);
      last = local();
    });
  }

  return { stride: stride, restore: restore, occupied: occupied, cleared: cleared, walkers: walkers, init: init, update: update, sample: sample, clean: clean, door: door, place: place, ride: ride,
    player: function (id) { return id === RC.lan.id ? local() : players[id] || null; } };
})();
