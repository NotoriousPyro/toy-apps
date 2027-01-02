/* Real Car — a friend's jet after it has struck: where the wreck goes and
 * where it comes to rest. The pilot's machine alone flies the wreck
 * (../jet-wreck.js) and says where it is; everybody else puts theirs there,
 * and one who joins late hears where it lies. The hole in the wall travels
 * with the other blows (state.js), the row that says burnt with the other
 * aircraft rows (aircraft.js).
 *
 * A wreck is [craft, x, y, z, rx, ry, rz, flags]: centimetres, milliradians.
 * Load after aircraft.js. */
window.RC = window.RC || {};
(function () {
  'use strict';

  var STRUCK = 1, REST = 2;
  var WAIT = 1.5;           /* s a guest's wreck waits for the hole */
  var held = {};            /* by craft: { d, dressed }, what friends are told */
  var owner = {};           /* by craft: whose wreck it is, as a friend's */
  var mine = null;          /* the wreck this machine flies: { i, struck, done } */
  var wait = null;          /* { body, had, t } */
  var air = RC.lanAircraft, wreck = RC.jetWreck;

  function lan() { return RC.lan; }
  function host() { return lan().role === 'host'; }
  function craft(i) { return RC.flight.crafts()[i]; }
  function mrad(v) { return Math.round(Math.atan2(Math.sin(v), Math.cos(v)) * 1000); }

  function forget(i) {
    delete held[i];
    delete owner[i];
  }
  function clear() { held = {}; owner = {}; mine = wait = null; }

  /* ---- the pilot's own ---- */

  window.addEventListener('rc:vehicle-destroyed', function (e) {
    var c = RC.flight && RC.flight.craft;
    if (!lan() || !lan().id || !c || c.mesh !== e.detail.mesh || !c.mesh.userData.jet) return;
    var solid = c.struck && c.struck.solid.obj, damage = RC.buildingDamage;
    var struck = !!solid && damage.covers(solid);
    mine = { i: RC.flight.crafts().indexOf(c), struck: struck, done: false };
    /* a guest's hole is opened by the host: the wreck must not meet the wall */
    var body = struck && damage.bodyOf(solid);
    if (body && body.name === 'hospital' && !host()) {
      wait = { body: body, had: damage.breaches(body).length, t: 0 };
    }
  });

  var step = wreck.update;
  wreck.update = function (dt) {
    if (wait) {
      wait.t += dt;
      if (wait.t < WAIT && RC.buildingDamage.breaches(wait.body).length <= wait.had) return;
      wait = null;
    }
    step(dt);
  };

  function say() {
    if (!mine) return;
    var c = craft(mine.i);
    if (!c.burnt) {                 /* it stands whole again */
      forget(mine.i);
      mine = null;
      return;
    }
    if (mine.done) return;
    var p = c.mesh.position, r = c.mesh.rotation, rest = !wreck.active();
    var d = [mine.i, Math.round(p.x * 100), Math.round(p.y * 100), Math.round(p.z * 100),
      mrad(r.x), mrad(r.y), mrad(r.z), (mine.struck ? STRUCK : 0) | (rest ? REST : 0)];
    if (host()) {
      held[mine.i] = { d: d };
      lan().send('jetwreck', d);
    } else lan().send('jetwreckmove', d);
    mine.done = rest;
  }

  /* ---- a friend's ---- */

  /* the charred jet, once the row that says so is here too */
  function place(i, k) {
    var h = held[i], c = craft(i);
    if (!h || !c || !c.burnt || mine && mine.i === i) return;
    var m = c.mesh, d = h.d;
    if (!h.dressed) k = 1;
    function turn(from, to) { return from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k; }
    m.position.set(m.position.x + (d[1] / 100 - m.position.x) * k,
      m.position.y + (d[2] / 100 - m.position.y) * k, m.position.z + (d[3] / 100 - m.position.z) * k);
    m.rotation.set(turn(m.rotation.x, d[4] / 1000), turn(m.rotation.y, d[5] / 1000),
      turn(m.rotation.z, d[6] / 1000), 'YXZ');
    c.yaw = d[5] / 1000;
    if (h.dressed) return;
    h.dressed = true;
    var debris = RC.models && RC.models.jetWreck;
    if (!debris) return;
    if (!(d[7] & REST)) debris.burst(m.position.clone(), 40, c.yaw);
    if (d[7] & STRUCK) debris.shear(m);
  }

  function hear(d) {
    held[d[0]] = { d: d, dressed: !!held[d[0]] && held[d[0]].dressed };
    var c = craft(d[0]);
    if (c && !held[d[0]].dressed) place(d[0], 1);
  }

  var update = air.update;
  air.update = function (dt) {
    update(dt);
    if (!lan().id) return;
    Object.keys(held).forEach(function (i) { place(Number(i), Math.min(1, dt * 12)); });
  };

  air.hook('show', function (next, by, r) {
    var i = r[0], c = craft(i), burnt = !!(r[8] & RC.lanAircraftState.BURNT);
    var piloted = !!(r[8] & RC.lanAircraftState.PILOTED);
    /* nothing said of its flight can undo a wreck */
    if (owner[i] && c && c.burnt && piloted && !burnt) return;
    next(by, r);
    if (burnt && c && c.mesh.userData.jet) {
      owner[i] = by;
      place(i, 1);
    } else if (!burnt) forget(i);
  });

  air.hook('sendMine', function (next) { next(); say(); });
  air.hook('retired', function (next, i) {
    if (host()) forget(i);
    next(i);
  });
  air.hook('replay', function (next, id) {
    next(id);
    if (host()) Object.keys(held).forEach(function (i) { lan().send('jetwreck', held[i].d, id); });
  });

  var init = air.init;
  air.init = function () {
    init();
    var net = lan();
    function valid(d) {
      return Array.isArray(d) && d.length === 8 && d.every(function (v) {
        return Number.isInteger(v) && Math.abs(v) <= 1e6;
      }) && d[0] >= 0 && d[0] < 8 && d[7] >= 0 && d[7] <= 3 ? d : null;
    }
    net.define('jetwreck', { valid: valid });
    net.define('jetwreckmove', { valid: valid });
    net.on('jetwreckmove', function (d, from) {
      if (!host() || owner[d[0]] !== from) return;
      hear(d);
      net.send('jetwreck', d);
    });
    net.on('jetwreck', function (d, from) { if (!host() && from === 1) hear(d); });
    net.on('welcome', clear);
    net.on('end', clear);
    net.on('leave', function (id) {
      Object.keys(owner).forEach(function (i) { if (owner[i] === id) forget(i); });
    });
  };
})();
