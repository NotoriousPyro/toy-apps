/* How far the camera can stand off inside a furnished house before a wall
 * or tall furniture hides him. It only measures; camera.js places.
 *
 * RC.interiorView.clear(from, to, width, home) -> metres
 *   from   the world point the camera must see (his head)
 *   to     the world point where the camera would like to be
 *   width  m around the sightline that must be free, default 0.15
 *   home   defaults to the one he is in
 * The answer is a distance on the ground from `from` toward `to`, at most
 * the whole way: a camera there, at the height of `to`, sees `from` past
 * every solid box of the room. The front door leaf and the porch are
 * RC.homes.cameraRoom's business. */
window.RC = window.RC || {};
RC.interiorView = (function () {
  'use strict';

  var WIDTH = 0.15;

  var over = {};                   /* kind -> the wall above each doorway */

  /* The room's colliders end at a doorway, the wall above it does not. */
  function lintels(kind) {
    if (over[kind]) return over[kind];
    var plan = RC.models.buildings.homePlans[kind] ||
      RC.models.interiors.streetPlan.apply(null, kind.split(':').slice(1).map(Number));
    var doors = plan.doors.concat([[plan.front.x, plan.front.z - 0.1, 0.96]]);
    over[kind] = doors.map(function (d) {
      var alongX = plan.rooms.some(function (r) {
        return (Math.abs(r[2] - d[1]) < 0.02 || Math.abs(r[4] - d[1]) < 0.02) && d[0] > r[1] && d[0] < r[3];
      });
      var half = d[2] / 2, thin = 0.1;
      return {
        x0: d[0] - (alongX ? half : thin), x1: d[0] + (alongX ? half : thin),
        z0: d[1] - (alongX ? thin : half), z1: d[1] + (alongX ? thin : half),
        bottom: d[2] > 1.1 ? 2.25 : 2.05
      };
    });
    return over[kind];
  }

  /* the wall over a shop's, shed's or garage's doorway */
  function lintel(home) {
    var door = home.front;
    return [{ x0: door.x - 0.5, x1: door.x + 0.5, z0: door.z - 0.15, z1: door.z, bottom: 2.08 }];
  }

  /* where the line a + u t enters (or leaves) the box, or Infinity if it
     passes it by */
  function entry(a, ux, uz, far, box, grow, leaving) {
    var t0 = 0, t1 = far;
    var axes = [[a.x, ux, box.x0 - grow, box.x1 + grow], [a.z, uz, box.z0 - grow, box.z1 + grow]];
    for (var i = 0; i < 2; i++) {
      var at = axes[i][0], u = axes[i][1], lo = axes[i][2], hi = axes[i][3];
      if (Math.abs(u) < 1e-6) {
        if (at < lo || at > hi) return Infinity;
        continue;
      }
      var n = (lo - at) / u, m = (hi - at) / u;
      t0 = Math.max(t0, Math.min(n, m));
      t1 = Math.min(t1, Math.max(n, m));
    }
    return t0 <= t1 ? (leaving ? t1 : t0) : Infinity;
  }

  function clear(from, to, width, home) {
    home = home || (RC.homes && RC.homes.active);
    var grow = width === undefined ? WIDTH : width;
    var whole = Math.hypot(to.x - from.x, to.z - from.z);
    if (!home || !home.inside || !(whole > 1e-6)) return whole;
    var a = home.shell.worldToLocal(from.clone()), b = home.shell.worldToLocal(to.clone());
    var far = Math.hypot(b.x - a.x, b.z - a.z);
    var ux = (b.x - a.x) / far, uz = (b.z - a.z) / far;
    var floor = home.shell.userData.floorY, rise = b.y - a.y, best = far;
    home.inside.userData.colliders.forEach(function (box) {
      /* how far the box, and the room the camera needs, reach above his head */
      var above = floor + box.top + grow - a.y;
      if (above <= 0) return;            /* he is seen over it from anywhere */
      var t = entry(a, ux, uz, far, box, grow);
      if (t >= best) return;
      /* the line climbs to the camera: from further back it is flatter, and
         up to this distance it still passes over the near edge */
      best = Math.min(best, Math.max(t, rise > 0 ? t * rise / above : 0));
    });
    (home.commercial || home.shell.userData.plan.outbuilding ? lintel(home) : lintels(home.kind)).forEach(function (box) {
      var under = floor + box.bottom - grow - a.y;
      if (rise <= under) return;         /* the camera is below it */
      var t = entry(a, ux, uz, far, box, grow);
      if (t >= best) return;
      /* from far enough back the line passes under it, through the door */
      if (under > 0 && best > entry(a, ux, uz, far, box, grow, true) * rise / under) return;
      best = t;
    });
    return best;
  }

  return { clear: clear };
})();
