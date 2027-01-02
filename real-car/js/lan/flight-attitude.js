/* Real Car — how a friend's aircraft lies in the air. A row's heading, pitch
 * and roll eased each by themselves take a crooked way through a steep roll,
 * so a flown craft also says its whole orientation, as a quaternion in the
 * four spare numbers of its row, and is turned the short way towards it.
 * A row without them is drawn from its three angles; one at rest or burnt
 * always is, so a wreck lies as the game left it. */
(function () {
  'use strict';

  var UNIT = 1e4, EXTRA = 4;
  var air = RC.lanAircraft, state = RC.lanAircraftState;

  function flown(flags) { return !!(flags & state.PILOTED) && !(flags & state.BURNT); }

  air.hook('row', function (next, i, piloted) {
    var r = next(i, piloted);
    if (!flown(r[8])) return r;
    var q = RC.flight.crafts()[i].mesh.quaternion;
    return r.concat([q.x, q.y, q.z, q.w].map(function (v) { return Math.round(v * UNIT); }));
  });

  air.hook('where', function (next, r) {
    var pose = next(r), q = r.slice(-EXTRA);
    /* nine numbers before them, and together they make one turn */
    if (r.length === 9 + EXTRA && flown(r[8]) && Math.abs(Math.hypot.apply(Math, q) / UNIT - 1) < 0.01) {
      pose.q = new THREE.Quaternion(q[0], q[1], q[2], q[3]).normalize();
    }
    return pose;
  });

  air.hook('glide', function (next, c, dt) {
    var to = c.to;
    if (!to || !to.q || c.burnt) return next(c, dt);
    var p = c.mesh.position, from = c.mesh.quaternion.clone();
    /* one far behind is put there at once, as its place is */
    var k = Math.hypot(to.x - p.x, to.y - p.y, to.z - p.z) > 12 ? 1 : Math.min(1, dt * 12);
    next(c, dt);
    c.mesh.quaternion.copy(from.slerp(to.q, k));
  });
})();
