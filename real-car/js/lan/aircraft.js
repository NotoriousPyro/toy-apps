/* Real Car — the airport's aircraft in a LAN game. The pilot's machine flies
 * his aircraft and says where it is; the host checks that, hands out the
 * seats and tells everybody. Only the pilot's machine strikes and crashes,
 * so a building is hit once (state.js shares the blow) and everyone aboard
 * shares the end of it.
 *
 * The rows and what of them can be true: aircraft-state.js, loaded first. The
 * craft are numbered in the order flight.js finds them, the same on every
 * machine.
 *
 * RC.lanAircraft = { init(), update(dt), rideable(craft), ride(craft),
 *                    leave(), riding, dials(own), hook(name, fn) }
 *
 * hook puts another module's work round one step; fn(next, ...) gets the step
 * as it was and that step's own arguments:
 *   row(craft no, piloted) -> row     what is sent; may append to it
 *   where(row) -> pose                what a row means
 *   glide(craft, dt)                  each frame, towards craft.to
 *   sendMine()                        each tenth of a second, my own craft
 *   show(seat, row)                   a row arrives; wrecks it if burnt
 *   retired(craft no)                 host: a wreck is back on its stand
 *   replay(seat)                      host: tell one who joins late */
window.RC = window.RC || {};
RC.lanAircraft = (function () {
  'use strict';

  /* SLACK covers rows that arrive bunched: a jet covers 10 m from one to the
     next, and a pilot refused is put out in mid-air */
  var PERIOD = 0.1, FASTEST = 90, SLACK = 24, DOOR = 8;
  var state = RC.lanAircraftState, SEATS = state.SEATS;
  var PILOTED = state.PILOTED, GROUNDED = state.GROUNDED, BURNT = state.BURNT;

  var said = {};            /* by craft: the last row heard or accepted, when, and whose */
  var crew = [];            /* [passenger, craft] as the host has them */
  var seats = null;         /* host: the registry */
  var riding = null;        /* the craft I am a passenger in */
  var mine = null;          /* the craft I fly, or wrecked: { i, burnt, rotor } */
  var rotors = {};          /* by craft: the last rotor damage heard */
  var elapsed = 0;
  var toldStands = 0;

  function lan() { return RC.lan; }
  function craftNo(v) { return Number.isInteger(v) && v >= 0 && v < 8; }
  function host() { return lan().role === 'host'; }
  function crafts() { return RC.flight.crafts(); }
  function cm(v) { return Math.round(v * 100); }

  function row(i, piloted) { return state.row(crafts()[i], i, piloted); }
  function where(r) { return state.where(r); }

  function still(i) {
    /* as last said: what is drawn glides a little behind */
    var s = said[i];
    return !!s && !!(s.row[8] & GROUNDED) && Math.abs(s.row[7]) <= 100;
  }

  /* where one gets out: by the door of the craft as the row has it */
  function doorOf(r) {
    var d = crafts()[r[0]].door, h = r[4] / 1000;
    return { x: r[1] / 100 + d.x * Math.cos(h) + d.z * Math.sin(h),
      z: r[3] / 100 - d.x * Math.sin(h) + d.z * Math.cos(h) };
  }

  /* ---- what a row does to my town ---- */

  function away(c, r) {
    return Math.hypot(r[1] / 100 - c.mesh.position.x, r[3] / 100 - c.mesh.position.z) > 1;
  }

  /* A new round stands every aircraft up again, on that machine alone. The
     host's round is everybody's, so he says where they are now; a friend puts
     them back where they were last said to be. */
  function settle() {
    crafts().forEach(function (c, i) {
      var s = said[i];
      if (!s || s.row[8] & (PILOTED | BURNT) || c.burnt || mine && mine.i === i || !away(c, s.row)) return;
      if (!host()) return RC.flight.pose(c, parts.where(s.row), 0);
      var now = parts.row(i, false);
      said[i] = { row: now, by: 1, at: performance.now() };
      lan().send('air', [1].concat(now));
    });
  }

  /* the host has put one left lying back on its stand: tell everybody */
  function retired(i) {
    if (!host()) return;
    delete rotors[i];
    var now = parts.row(i, false);
    said[i] = { row: now, by: 1, at: performance.now() };
    lan().send('air', [1].concat(now));
  }

  function show(by, r) {
    var i = r[0], c = crafts()[i], old = said[i];
    var flags = r[8], piloted = !!(flags & PILOTED), burnt = !!(flags & BURNT);
    said[i] = { row: r, by: by, at: performance.now() };
    if (!c) return;            /* not stood up here yet: settle() puts it */
    c.remote = piloted ? by : null;
    var to = parts.where(r);
    if (burnt) {
      if (c.burnt) return;
      RC.flight.pose(c, to, 0);
      /* whoever sits in it dies with it */
      var rode = riding === i;
      if (rode) stepOut();
      RC.flight.wreck(c);
      if (rode) RC.app.die(c.mesh.position.clone());
      return;
    }
    if (c.burnt) {
      delete rotors[i];
      RC.flight.stand(c);
      c.remote = piloted ? by : null;
    }
    /* it glides there while flown (update); left alone it is put there */
    if (!piloted) {
      if (old && old.row[8] & PILOTED || !old || away(c, r)) RC.flight.pose(c, to, 0);
      RC.flight.still(c);
      if (riding === i) stepOut();
    } else c.to = to;
  }

  function glide(c, dt) {
    var m = c.mesh, t = c.to, k = Math.min(1, dt * 12), p = m.position;
    if (!t) return;
    /* what was said is a moment old and moving: carried on until the next */
    var on = t.speed * dt, level = Math.cos(t.pitch) * on;
    if (performance.now() - said[crafts().indexOf(c)].at < 3000 * PERIOD) {
      t.x -= Math.sin(t.yaw) * level;
      t.z -= Math.cos(t.yaw) * level;
      if (!t.grounded) t.y += Math.sin(t.pitch) * on;
    }
    if (Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z) > 12) k = 1;
    function turn(from, to) { return from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k; }
    RC.flight.pose(c, { x: p.x + (t.x - p.x) * k, y: p.y + (t.y - p.y) * k, z: p.z + (t.z - p.z) * k,
      yaw: turn(c.yaw, t.yaw), pitch: turn(m.rotation.x, t.pitch), roll: turn(m.rotation.z, t.roll),
      speed: t.speed, grounded: t.grounded, power: t.power }, dt);
  }

  function showRotor(d) {
    var c = crafts()[d[0]];
    rotors[d[0]] = d;
    if (!c || !c.mesh.userData.applyRotorState) return;
    var blades = d.slice(5);
    if (blades.length !== c.mesh.userData.rotorState().blades.length) return;
    c.mesh.userData.applyRotorState({ blades: blades.map(function (v) { return v / 100; }),
      lift: d[1] / 1000, yaw: d[2] / 1000, imbalance: d[3] / 1000, failed: !!d[4] });
  }

  /* ---- the host decides ---- */

  function publishCrew() {
    lan().send('aircrew', crew);
    applyCrew(crew);
  }

  function unseat(id) {
    if (!seats.release(id)) return false;
    crew = crew.filter(function (s) { return s[0] !== id; });
    return true;
  }

  function flownBy(id) {
    return Object.keys(said).some(function (i) { return said[i].by === id && said[i].row[8] & PILOTED; });
  }

  /* the aircraft that seat flies or rides in, or null */
  function meshOf(id) {
    var s = crew.find(function (c) { return c[0] === id; });
    var i = s ? s[1] : Object.keys(said).find(function (k) {
      return said[k].by === id && said[k].row[8] & PILOTED;
    });
    return i === undefined ? null : crafts()[i].mesh;
  }

  /* A pilot says where his aircraft is. False when it cannot be. */
  function accept(id, r) {
    var i = r[0], c = crafts()[i], old = said[i], now = performance.now();
    if (!c) return false;
    var x = r[1] / 100, y = r[2] / 100, z = r[3] / 100, flags = r[8];
    var held = old && old.row[8] & PILOTED;
    var ok;
    if (held) ok = old.by === id;
    else if (old && old.row[8] & BURNT) ok = old.by === id;   /* his wreck, until it is back */
    else {
      /* a new pilot: he walked up to it, and flies nothing else */
      var w = id === 1 ? RC.player.state.pos : RC.lanMotion.player(id);
      ok = !!(flags & PILOTED) && !!w && !seats.seat(id) && !flownBy(id) &&
        (id === 1 || Math.hypot(w.x - c.mesh.position.x, w.z - c.mesh.position.z) <= DOOR);
    }
    /* no faster than an aircraft, unless it has just gone back to its stand */
    if (ok && held && flags & PILOTED) {
      var most = FASTEST * Math.min(1, (now - old.at) / 1000) + SLACK;
      ok = Math.hypot(x - old.row[1] / 100, y - old.row[2] / 100, z - old.row[3] / 100) <= most;
    }
    if (!ok) {
      if (id !== 1 && flags & PILOTED) lan().send('airfix', i, id);
      return false;
    }
    lan().send('air', [id].concat(r));
    if (id !== 1) {
      parts.show(id, r);
      if (flags & PILOTED) RC.lanMotion.ride(id, x, z, r[4] / 1000);
      else if (held) {
        var at = doorOf(r);
        RC.lanMotion.place(id, at.x, at.z, r[4] / 1000);
      }
    } else said[i] = { row: r, by: 1, at: now };
    /* nobody stays in a craft without a pilot; show() has put mine out */
    if (!(flags & PILOTED)) {
      crew.filter(function (s) { return s[1] === i; }).forEach(function (s) {
        if (s[0] !== 1 && !(flags & BURNT)) {
          var at = doorOf(r);
          RC.lanMotion.place(s[0], at.x, at.z, r[4] / 1000);
        }
        unseat(s[0]);
      });
      publishCrew();
    }
    return true;
  }

  /* id asks for a seat in craft i, or with -1 to get out */
  function ask(id, i, fx, fz) {
    var had = seats.seat(id);
    if (i < 0) {
      if (!had || !still(had.id)) return;
      unseat(id);
      if (id !== 1 && said[had.id]) {
        var at = doorOf(said[had.id].row);
        RC.lanMotion.place(id, at.x, at.z, said[had.id].row[4] / 1000);
      }
      return publishCrew();
    }
    var c = crafts()[i], old = said[i];
    var w = id === 1 ? RC.player.state.pos : RC.lanMotion.player(id);
    if (!c || c.mesh.userData.jet || !old || !(old.row[8] & PILOTED) || old.by === id || !w || had || !still(i) || flownBy(id)) return;
    var door = doorOf(old.row);
    if (Math.hypot(w.x - door.x, w.z - door.z) > DOOR) return;
    seats.register(i, c.mesh, SEATS);
    var p = c.mesh.position;
    for (var seat = 1; seat < SEATS; seat++) {
      if (seats.claim(id, i, seat, { x: p.x, y: p.y, z: p.z })) {
        crew.push([id, i]);
        if (id !== 1) RC.lanMotion.ride(id, p.x, p.z, c.yaw);
        return publishCrew();
      }
    }
  }

  /* ---- sitting in another's aircraft ---- */

  function applyCrew(list) {
    crew = list;
    var me = crew.find(function (s) { return s[0] === lan().id; });
    if (me && riding === null) {
      var c = crafts()[me[1]];
      if (!c || RC.player.state.mode !== 'foot') return request(-1);
      riding = me[1];
      RC.player.ride();
      RC.flight.watch(c);
      RC.hud.flash(RC.player.touch() ? 'Riding along. Tap Exit once it has landed.' :
        'Riding along. Press F once it has landed.');
    } else if (!me && riding !== null) stepOut();
  }

  function stepOut() {
    var c = crafts()[riding];
    riding = null;
    var at = doorOf(row(crafts().indexOf(c), false));
    /* down on the ground, also when the pilot dropped out up there */
    RC.player.state.pos.y = RC.car.groundHeight(at.x, at.z);
    RC.player.unride(at, c.yaw);
    if (RC.camera.snap) RC.camera.snap({ pos: RC.player.state.pos, heading: c.yaw, speed: 0 });
  }

  function request(i) {
    var p = RC.player.state.pos;
    if (host()) ask(1, i, p.x, p.z);
    else lan().send('airride', [i, cm(p.x), cm(p.z)]);
  }

  /* may I get in beside the pilot? (flight.js offers it at the door) */
  function rideable(c) {
    var i = crafts().indexOf(c);
    return riding === null && !!c.remote && !c.mesh.userData.jet && still(i) &&   /* one seat */
      crew.filter(function (s) { return s[1] === i; }).length < SEATS - 1;
  }

  function ride(c) {
    if (!rideable(c)) return false;
    request(crafts().indexOf(c));
    return true;
  }

  function leave() {
    if (riding === null) return false;
    if (!still(riding)) {
      RC.hud.flash('Wait until it has landed.');
      return false;
    }
    request(-1);
    return true;
  }

  /* ---- each frame ---- */

  function report(r) {
    if (host()) return accept(1, r);
    said[r[0]] = { row: r, by: lan().id, at: performance.now() };
    lan().send('airmove', r);
  }

  function rotorRow(i) {
    var get = crafts()[i].mesh.userData.rotorState;
    if (!get) return null;
    var s = get();
    return [i, Math.round(s.lift * 1000), Math.round(s.yaw * 1000), Math.round(s.imbalance * 1000),
      s.failed ? 1 : 0].concat(s.blades.map(cm));
  }

  function sendMine() {
    var c = RC.flight.craft;
    if (c && (!mine || mine.i !== crafts().indexOf(c))) mine = { i: crafts().indexOf(c), rotor: '' };
    if (!mine) return;
    var craft = crafts()[mine.i];
    var damage = rotorRow(mine.i), text = String(damage);
    if (damage && text !== mine.rotor) {
      /* whole blades need no word at the start */
      if (mine.rotor || damage[1] < 1000 || damage[2] < 1000) {
        if (host()) { rotors[mine.i] = damage; lan().send('rotor', damage); }
        else lan().send('airrotor', damage);
      }
      mine.rotor = text;
    }
    if (c) report(parts.row(mine.i, true));
    else if (craft.burnt) {
      /* said once; the wreck stays mine until it is back on its stand */
      if (!mine.burnt) report(parts.row(mine.i, false));
      mine.burnt = true;
    } else {
      report(parts.row(mine.i, false));
      mine = null;
    }
  }

  /* a city has no airfield of its own: it is told where the craft stand */
  function tellStands() {
    if (!lan().dedicated || toldStands === crafts().length) return;
    toldStands = crafts().length;
    lan().send('stands', crafts().map(function (c) {
      var h = c.home;
      return [cm(h.x), cm(h.y), cm(h.z), Math.round(c.homeYaw * 1000), cm(c.door.x), cm(c.door.z),
        c.mesh.userData.jet ? 100 : 0];
    }));
  }

  function update(dt) {
    if (!lan().id || !crafts().length) return;
    tellStands();
    settle();
    crafts().forEach(function (c) { if (c.remote) parts.glide(c, dt); });
    /* a new round stood him up again */
    if (riding !== null && RC.player.state.mode !== 'passenger') {
      riding = null;
      request(-1);
    }
    if (riding !== null) {
      var c = crafts()[riding], ps = RC.player.state;
      ps.pos.copy(c.mesh.position);
      ps.heading = c.yaw;
      ps.speed = c.speed;
      if (RC.app.getState() === 'play') RC.flight.look(c, dt);
    }
    elapsed += dt;
    if (elapsed < PERIOD) return;
    elapsed = 0;
    parts.sendMine();
  }

  function clear() {
    if (riding !== null) stepOut();
    crafts().forEach(function (c) {
      if (!c.remote && !c.remoteWreck) return;
      c.remote = c.to = null;
      RC.flight.stand(c);
    });
    said = {}; crew = []; rotors = {}; mine = null; toldStands = 0;
    seats = RC.lanVehicleSeats();
  }

  /* he is gone: his aircraft goes back to its stand */
  function gone(id) {
    Object.keys(said).forEach(function (i) {
      var s = said[i], c = crafts()[i];
      if (s.by !== id || !(s.row[8] & (PILOTED | BURNT))) return;
      delete said[i];
      if (riding === Number(i)) stepOut();
      c.remote = c.to = null;
      RC.flight.stand(c);
    });
    if (!host()) return;
    Object.keys(crafts()).map(Number).forEach(function (i) {
      if (said[i]) return;
      crew.filter(function (s) { return s[1] === i; }).forEach(function (s) { unseat(s[0]); });
    });
    unseat(id);
    publishCrew();
  }

  function replay(id) {
    if (host()) state.snapshot({ said: said, rotors: rotors, crew: crew }, lan().send, id);
  }

  var parts = { row: row, where: where, glide: glide, sendMine: sendMine, show: show,
    retired: retired, replay: replay };
  function hook(name, fn) {
    var next = parts[name];
    if (!next) throw new Error('RC.lanAircraft has no step ' + name);
    parts[name] = function () { return fn.apply(null, [next].concat([].slice.call(arguments))); };
  }

  function init() {
    var net = lan();
    seats = RC.lanVehicleSeats();
    net.define('airmove', { valid: state.validRow });
    net.define('air', { valid: state.validAir });
    net.define('airfix', { valid: function (d) { return craftNo(d) ? d : null; } });
    net.define('airride', { valid: function (d) {
      return Array.isArray(d) && d.length === 3 && d.every(Number.isInteger) &&
        Math.abs(d[1]) <= 1e6 && Math.abs(d[2]) <= 1e6 && (d[0] === -1 || craftNo(d[0])) ? d : null;
    } });
    net.define('aircrew', { valid: state.validCrew });
    net.define('airrotor', { valid: state.validRotor });
    net.define('rotor', { valid: state.validRotor });
    net.on('airmove', function (r, from) { if (host()) accept(from, r); });
    net.on('air', function (d, from) {
      if (!host() && from === 1 && d[0] !== net.id) parts.show(d[0], d.slice(1));
    });
    net.on('airfix', function (i, from) {
      if (host() || from !== 1 || !mine || mine.i !== i) return;
      /* somebody else was first: out again, and the craft is theirs */
      RC.flight.kick();
      delete said[i];
      mine = null;
    });
    net.on('airride', function (d, from) { if (host()) ask(from, d[0], d[1] / 100, d[2] / 100); });
    net.on('aircrew', function (list, from) { if (!host() && from === 1) applyCrew(list); });
    net.on('airrotor', function (d, from) {
      var s = said[d[0]];
      if (!host() || !s || s.by !== from || !(s.row[8] & PILOTED)) return;
      showRotor(d);
      net.send('rotor', d);
    });
    net.on('rotor', function (d, from) {
      if (!host() && from === 1 && !(mine && mine.i === d[0])) showRotor(d);
    });
    net.on('join', function (id) { parts.replay(id); });
    net.on('welcome', clear);
    net.on('end', clear);
    net.on('leave', gone);
  }

  return { init: init, update: update, rideable: rideable, ride: ride, leave: leave, meshOf: meshOf,
    get riding() { return riding; },
    /* what the dials and the map show a passenger */
    dials: function (own) {
      if (riding === null) return own;
      var c = crafts()[riding];
      return Object.assign({}, own, { pos: c.mesh.position, heading: c.yaw, speed: c.speed,
        aloft: true });            /* an aircraft has no gear to show */
    }, retired: function (i) { parts.retired(i); }, hook: hook };
})();
