/* Resolved shots in world metres. Start a member's cursor at latest, then
 * query(figure, cursor) before moving the figure and advance to latest.
 * Player shots identify RC.player; other shooters use their figure root.
 * Crew fire can record(shooter, muzzle, stoppedPoint, victimRoot) too. */
window.RC = window.RC || {};
RC.crewThreats = (function () {
  'use strict';

  var shots = [], latest = 0;
  var NEAR = 1.25;

  function record(shooter, from, to, victim) {
    if (shots.length === 32) shots.shift();
    shots.push({ id: ++latest, shooter: shooter, victim: victim,
      from: new THREE.Vector3().copy(from), to: new THREE.Vector3().copy(to) });
  }

  function passes(shot, feet) {
    var a = shot.from, b = shot.to;
    var dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    var span = dx * dx + dz * dz;
    /* A round must actually pass the person. Clamping to the end would
       alert someone standing just beyond a thin wall. */
    var t = span > 0.000001 ? ((feet.x - a.x) * dx + (feet.z - a.z) * dz) / span :
      (feet.y + 1 - a.y) / dy;
    if (!(t > 0 && t < 1)) return false;
    var point = new THREE.Vector3().lerpVectors(a, b, t);
    var body = feet.clone();
    body.y = Math.max(feet.y + 0.15, Math.min(feet.y + 1.75, point.y));
    if (point.distanceToSquared(body) > NEAR * NEAR) return false;
    /* A parallel shot can pass close by on the far side of a wall. */
    return !RC.weapons.policeCover(point, body, shot.shooter);
  }

  function query(figure, since) {
    var result = [], feet;
    if (since >= latest) return result;
    for (var i = 0; i < shots.length; i++) {
      var shot = shots[i];
      if (shot.id <= since || shot.shooter === figure) continue;
      var direct = shot.victim === figure;
      if (!direct) {
        if (!feet) feet = figure.getWorldPosition(new THREE.Vector3());
        if (!passes(shot, feet)) continue;
      }
      result.push({ id: shot.id, shooter: shot.shooter, direct: direct,
        from: shot.from, to: shot.to });
    }
    return result;
  }

  return { record: record, query: query, get latest() { return latest; },
    since: function (id) { return shots.filter(function (shot) { return shot.id > id; }); },
    clear: function () { shots.length = 0; } };
})();
