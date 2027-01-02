/* Whether the police saw him take his car into the garage's open bay. A new
 * colour throws them off only if they did not.
 *
 * RC.garageSighting = {
 *   update(dt)          from js/police.js, once its units have looked
 *   visit(seat)         null, or { car, witnessed, used } while a car he
 *                       drove in has not left the bay again; without a
 *                       seat, the player here
 *   respray(from, to)   for the garage, after it has painted: once a visit,
 *                       and only for another colour; true when that has
 *                       cleared his stars, null for a guest of a LAN game,
 *                       whom the host answers (js/lan/respray.js)
 *   grant(seat)         that answer, for a guest who has a new colour
 *   reset()
 * }
 * In a LAN game the host follows every player's car, each by his seat. */
window.RC = window.RC || {};
RC.garageSighting = (function () {
  'use strict';

  /* m from the middle of the building, which faces west: the doorway, how
     far out the last approach begins, and half of the bay's width */
  var DOOR = -5, APPROACH = -8, HALF = 1.9, BAY_Z = -2.9, BACK = 4;
  var LOOK = 0.1;      /* s between looks */
  var tracks = {};     /* by seat */

  function track(seat) {
    return tracks[seat] || (tracks[seat] = { visit: null, prev: null, seen: false, wait: 0 });
  }

  function reset() { tracks = {}; }

  function wanted(seat) { return RC.police.wantedOf(seat) > 0; }

  function guest() { return !!RC.lan && RC.lan.role === 'guest'; }

  function place(pos) {
    var b = RC.data.pois.garage.building;
    return { x: pos.x - b.x, z: pos.z - b.z - BAY_Z };
  }

  function watched(seat, mesh, pos) {
    return wanted(seat) && RC.police.watches(new THREE.Vector3(pos.x, pos.y + 1, pos.z), mesh);
  }

  /* seen going back in to his car on foot: they know where it stands */
  function walking(seat, t, dt, pos) {
    var at = place(pos);
    if (Math.abs(at.z) > HALF || at.x < APPROACH || at.x > BACK || (t.wait -= dt) > 0) return;
    t.wait = LOOK;
    if (watched(seat, undefined, pos)) t.visit.witnessed = true;
  }

  /* One player this frame: { car, mesh, pos } at the wheel, { foot } out of
     it, {} neither. car tells one car of his from another. */
  function step(seat, who, dt) {
    var t = track(seat);
    /* out of his seat the car stays where he left it */
    if (!who.pos) {
      t.prev = null;
      if (t.visit && who.foot) walking(seat, t, dt, who.foot);
      return;
    }
    var car = who.car, pos = who.pos, at = place(pos), prev = t.prev, visit = t.visit;
    var lane = Math.abs(at.z) <= HALF;
    if (visit && visit.car === car && (at.x < APPROACH || at.x > BACK + 3 || !lane)) visit = t.visit = null;
    var near = lane && at.x >= APPROACH && at.x <= BACK;
    /* not a car that was put down inside: it has to come through the door */
    var came = prev && prev.car === car && Math.abs(at.x - prev.x) < 3;
    var entering = near && came && prev.x < DOOR && at.x >= DOOR;
    var inside = !!visit && visit.car === car;
    if (!near) t.seen = false;
    else {
      t.wait -= dt;
      if (entering || t.wait <= 0) {
        t.wait = LOOK;
        if (watched(seat, who.mesh, pos)) {
          if (inside) visit.witnessed = true;
          else t.seen = true;
        }
      }
    }
    if (entering && !inside) t.visit = { car: car, witnessed: t.seen, used: false };
    /* backed away without going in: that was no approach */
    if (near && came && at.x < prev.x - 0.02 && at.x < DOOR) t.seen = false;
    t.prev = { car: car, x: at.x };
  }

  function update(dt) {
    var ps = RC.player.state, mesh = ps.car && ps.car.mesh || RC.car.mesh;
    step(1, ps.mode === 'driving' ? { car: mesh, mesh: mesh, pos: RC.car.state.pos } :
      { foot: ps.mode === 'foot' && ps.pos }, dt);
    if (RC.lanRespray) RC.lanRespray.follow(function (seat, who) { step(seat, who, dt); });
  }

  function grant(seat) {
    var visit = track(seat).visit;
    if (!visit || visit.used) return false;
    visit.used = true;
    if (visit.witnessed || !wanted(seat)) return false;
    RC.police.pardon(seat);
    return true;
  }

  function respray(from, to) {
    if (from == null || to == null || JSON.stringify(from) === JSON.stringify(to)) return false;
    if (guest()) {
      RC.lanRespray.ask(to);
      return null;
    }
    return grant(1);
  }

  function visit(seat) {
    return guest() ? RC.lanRespray.visit() : track(seat || 1).visit;
  }

  return { update: update, respray: respray, grant: grant, reset: reset, visit: visit };
})();
