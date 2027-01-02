/* Real Car — what a LAN game says about its aircraft: the live row, which
 * pilots and passengers can be true, and what a late joiner is told.
 *
 * A row is [craft, x, y, z, heading, pitch, roll, speed, flags], lengths in
 * centimetres and headings in milliradians; the flags carry the throttle in
 * tenths above their three bits. Up to four whole numbers may follow, for a
 * module that has more to say (see RC.lanAircraft.hook).
 *
 * RC.lanAircraftState = { PILOTED, GROUNDED, BURNT, SEATS, row, where,
 *   validRow, validRotor, validAir, validCrew, snapshot } */
window.RC = window.RC || {};
RC.lanAircraftState = (function () {
  'use strict';

  var PILOTED = 1, GROUNDED = 2, BURNT = 4, THROTTLE = 8;
  var SEATS = 4;             /* in one craft, the pilot's among them */
  var CRAFTS = 8, ROW = 9, SPARE = 4;

  function cm(v) { return Math.round(v * 100); }
  function mrad(v) { return Math.round(Math.atan2(Math.sin(v), Math.cos(v)) * 1000); }

  function row(c, i, piloted) {
    var p = c.mesh.position, r = c.mesh.rotation;
    return [i, cm(p.x), cm(p.y), cm(p.z), mrad(c.yaw), mrad(r.x), mrad(r.z), cm(c.speed),
      (piloted ? PILOTED : 0) | (c.grounded ? GROUNDED : 0) | (c.burnt ? BURNT : 0) |
      THROTTLE * Math.round((c.power || 0) * 10)];
  }

  function where(r) {
    return { x: r[1] / 100, y: r[2] / 100, z: r[3] / 100, yaw: r[4] / 1000, pitch: r[5] / 1000,
      roll: r[6] / 1000, speed: r[7] / 100, grounded: !!(r[8] & GROUNDED),
      power: Math.floor(r[8] / THROTTLE) / 10 };
  }

  function whole(a, low, high) {
    return Array.isArray(a) && a.length >= low && a.length <= high && a.every(function (v) {
      return Number.isInteger(v) && Math.abs(v) <= 1e6;
    });
  }
  function craftNo(v) { return Number.isInteger(v) && v >= 0 && v < CRAFTS; }

  /* A browser room has seats 1 to 4. A city numbers its players from 2, as
     many as it holds; 1 is the city itself. */
  function highest() { return RC.lan.dedicated ? RC.lan.capacity + 1 : RC.lan.capacity || 4; }
  function seat(v, lowest) { return Number.isInteger(v) && v >= lowest && v <= highest(); }

  function validRow(r) {
    return whole(r, ROW, ROW + SPARE) && craftNo(r[0]) && r[8] >= 0 && r[8] < THROTTLE * 11 ? r : null;
  }
  function validRotor(d) { return whole(d, 6, 16) && craftNo(d[0]) ? d : null; }

  /* [whose, ...row] */
  function validAir(d) {
    return Array.isArray(d) && seat(d[0], 1) && validRow(d.slice(1)) ? d : null;
  }

  /* [[passenger, craft]]: players of this game, each in one place, and no
     craft with more than its seats beside the pilot */
  function validCrew(list) {
    if (!Array.isArray(list) || list.length >= highest()) return null;
    var seated = {}, aboard = {};
    var ok = list.every(function (s) {
      if (!whole(s, 2, 2) || !seat(s[0], RC.lan.dedicated ? 2 : 1) || !craftNo(s[1]) || seated[s[0]]) return false;
      seated[s[0]] = true;
      aboard[s[1]] = (aboard[s[1]] || 0) + 1;
      return aboard[s[1]] < SEATS;
    });
    return ok ? list : null;
  }

  /* one who joins hears where every craft is, what is wrong with it and who
     sits where */
  function snapshot(state, send, to) {
    Object.keys(state.said).forEach(function (i) {
      send('air', [state.said[i].by].concat(state.said[i].row), to);
      if (state.rotors[i]) send('rotor', state.rotors[i], to);
    });
    send('aircrew', state.crew, to);
  }

  return { PILOTED: PILOTED, GROUNDED: GROUNDED, BURNT: BURNT, SEATS: SEATS, row: row, where: where,
    validRow: validRow, validRotor: validRotor, validAir: validAir, validCrew: validCrew,
    snapshot: snapshot };
})();
