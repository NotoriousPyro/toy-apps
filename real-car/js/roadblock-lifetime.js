/* Real Car — how long a road block stands. Its cars are things in the road:
 * driving past them, turning the camera away or the chase ending does not
 * take them. They go only where nobody can see it happen. */
window.RC = window.RC || {};
RC.roadblockLifetime = (function () {
  'use strict';
  var SIGHT = 260;     /* m: further than this from every player, a car is a speck */
  var APPROACH = 120;  /* m: a police car this near may still be on its way to it */
  var SPACE = 40;      /* m between a new block and one already standing */
  var MOST = 4;        /* cars left standing before no more are sent */
  var GONE = 450;      /* m: a block he never reached is given up beyond this */
  var ASIDE = 2.2;     /* m each car of a pair pulls aside */
  var LIFE = 40;       /* s he is given to reach a block before another is sent */

  function near(rb, list, range) {
    return list.some(function (p) { return Math.hypot(p.x - rb.x, p.z - rb.z) < range; });
  }

  function past(rb, pp) {
    return (pp.x - rb.x) * rb.fx + (pp.z - rb.z) * rb.fz > 0;
  }

  /* players: the hunted one first, then everyone else who can see it.
     units: the police cars on the move. on: the chase still calls for
     blocks, so one placed far ahead of him is waiting, out of sight. */
  function removable(rb, players, units, on) {
    var pp = players[0];
    if (on && !past(rb, pp) && Math.hypot(pp.x - rb.x, pp.z - rb.z) < GONE) return false;
    return !near(rb, players, SIGHT) && !near(rb, units, APPROACH);
  }

  /* may another block be placed, or is one still waiting for him? */
  function due(blocks, pp, time) {
    return blocks.length < MOST && !blocks.some(function (rb) {
      return !past(rb, pp) && time - rb.born < LIFE;
    });
  }

  function room(blocks, spot) {
    return !near(spot, blocks, SPACE);
  }

  /* Two cars across leave the police no way by: once he is through and one
     of theirs comes up, both pull to the sides (aside: the way each goes). */
  function open(rb, pp, units, dt) {
    var a = rb.aside;
    if (!a || a.gone >= ASIDE || !a.gone && !(past(rb, pp) && near(rb, units, 30))) return;
    var step = Math.min(ASIDE - a.gone, 2 * dt);
    a.gone += step;
    rb.x += a.x * step;
    rb.z += a.z * step;
    rb.mesh.position.x = rb.x;
    rb.mesh.position.z = rb.z;
    if (RC.parkedGround) RC.parkedGround.pose(rb.mesh);
  }

  return { open: open, removable: removable, due: due, room: room };
})();
