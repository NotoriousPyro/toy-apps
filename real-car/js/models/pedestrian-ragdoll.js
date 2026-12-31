/* Real Car — js/models/pedestrian-ragdoll.js: a person knocked down. The
 * jointed body of models/officer-ragdoll.js takes over from the pose he is
 * in, gets the blow where it lands and stays where it leaves him.
 *
 * RC.pedestrianRagdoll.create(figure, ground) -> body, or null without a
 * skinned figure. ground(x, z) is the height under him.
 *
 * body.knock(velocity, blow, height)
 *        velocity (m/s, world) is what he was moving at, blow what the hit
 *        adds there, height in m above his feet where it lands
 * body.update(dt, obstacles) -> false once he lies still and nothing near
 *        him moves; obstacles are cars and walls with userData.size
 * body.lie        { x, z, dx, dz }: his feet, and the way to his head
 * body.asleep
 * body.stop()     the bones back at rest */
(function () {
  'use strict';
  window.RC = window.RC || {};

  var STILL = 0.8;         /* s without moving before he is left alone */

  function create(figure, ground) {
    var rag = RC.officerRagdoll && RC.officerRagdoll.create(figure, { ground: ground, stays: true });
    if (!rag) return null;
    var p = rag.points, still = 0, seen = new WeakMap();
    var body = { asleep: false, points: p, lie: { x: figure.position.x, z: figure.position.z, dx: 0, dz: 1 } };

    function measure() {
      var x = (p.ankL.x + p.ankR.x) / 2, z = (p.ankL.z + p.ankR.z) / 2;
      var dx = p.head.x - x, dz = p.head.z - z, l = Math.hypot(dx, dz);
      body.lie.x = x;
      body.lie.z = z;
      if (l > 0.2) {
        body.lie.dx = dx / l;
        body.lie.dz = dz / l;
      }
    }

    body.knock = function (velocity, blow, height) {
      rag.start(velocity);
      rag.strike(blow, height);
      body.asleep = false;
      still = 0;
      measure();
    };

    /* a car that has moved since the last look, close enough to touch him */
    function disturbed(obstacles) {
      return obstacles.some(function (o) {
        var at = o.position, was = seen.get(o);
        seen.set(o, at.clone());
        return !!was && was.distanceToSquared(at) > 1e-5 && at.distanceToSquared(p.hipL) < 12;
      });
    }

    body.update = function (dt, obstacles) {
      var moved = disturbed(obstacles);
      if (body.asleep && !moved) return false;
      body.asleep = false;
      var state = rag.update(dt, obstacles);
      measure();
      still = state.phase === 'down' && state.speed < 0.04 && !moved ? still + dt : 0;
      if (still > STILL) body.asleep = true;
      return true;
    };

    body.stop = function () { rag.stop(); };
    return body;
  }

  RC.pedestrianRagdoll = { create: create };
})();
