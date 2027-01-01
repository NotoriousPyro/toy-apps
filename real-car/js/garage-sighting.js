/* Whether the police saw him take his car into the garage's open bay. A new
 * colour throws them off only if they did not.
 *
 * RC.garageSighting = {
 *   update(dt)          from js/police.js, once its units have looked
 *   visit()             null, or { car, witnessed, used } while a car he
 *                       drove in has not left the bay again
 *   respray(from, to)   for the garage, after it has painted: once a visit,
 *                       and only for another colour; true when that has
 *                       cleared his stars
 *   reset()
 * } */
window.RC = window.RC || {};
RC.garageSighting = (function () {
  'use strict';

  /* m from the middle of the building, which faces west: the doorway, how
     far out the last approach begins, and half of the bay's width */
  var DOOR = -5, APPROACH = -8, HALF = 1.9, BAY_Z = -2.9, BACK = 4;
  var LOOK = 0.1;      /* s between looks */
  var visit = null, prev = null, seen = false, wait = 0;

  function reset() {
    visit = prev = null;
    seen = false;
    wait = 0;
  }

  function wanted() { return RC.police.wantedOf(1) > 0; }

  function place(pos) {
    var b = RC.data.pois.garage.building;
    return { x: pos.x - b.x, z: pos.z - b.z - BAY_Z };
  }

  function watched(mesh, pos) {
    return wanted() && RC.police.watches(new THREE.Vector3(pos.x, pos.y + 1, pos.z), mesh);
  }

  /* seen going back in to his car on foot: they know where it stands */
  function walking(dt, pos) {
    var at = place(pos);
    if (Math.abs(at.z) > HALF || at.x < APPROACH || at.x > BACK || (wait -= dt) > 0) return;
    wait = LOOK;
    if (watched(undefined, pos)) visit.witnessed = true;
  }

  function update(dt) {
    var ps = RC.player.state;
    /* out of his seat the car stays where he left it */
    if (ps.mode !== 'driving') {
      prev = null;
      if (visit && ps.mode === 'foot') walking(dt, ps.pos);
      return;
    }
    var mesh = ps.car && ps.car.mesh || RC.car.mesh, pos = RC.car.state.pos, at = place(pos);
    var lane = Math.abs(at.z) <= HALF;
    if (visit && visit.car === mesh && (at.x < APPROACH || at.x > BACK + 3 || !lane)) visit = null;
    var near = lane && at.x >= APPROACH && at.x <= BACK;
    /* not a car that was put down inside: it has to come through the door */
    var came = prev && prev.car === mesh && Math.abs(at.x - prev.x) < 3;
    var entering = near && came && prev.x < DOOR && at.x >= DOOR;
    var inside = !!visit && visit.car === mesh;
    if (!near) seen = false;
    else {
      wait -= dt;
      if (entering || wait <= 0) {
        wait = LOOK;
        if (watched(mesh, pos)) {
          if (inside) visit.witnessed = true;
          else seen = true;
        }
      }
    }
    if (entering && !inside) visit = { car: mesh, witnessed: seen, used: false };
    /* backed away without going in: that was no approach */
    if (near && came && at.x < prev.x - 0.02 && at.x < DOOR) seen = false;
    prev = { car: mesh, x: at.x };
  }

  function respray(from, to) {
    if (!visit || visit.used || from == null || to == null ||
        JSON.stringify(from) === JSON.stringify(to)) return false;
    visit.used = true;
    if (visit.witnessed || !wanted()) return false;
    RC.police.pardon();
    return true;
  }

  return { update: update, respray: respray, reset: reset, visit: function () { return visit; } };
})();
