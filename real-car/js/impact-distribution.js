/* Real Car — what an aeroplane flying into a building does to it: a hole
 * where it touched, as large as its speed into the wall makes it, and
 * nothing far from there.
 *
 * RC.impactDistribution.aircraft(solid, at, yaw, speed, tip)
 *   solid  what it flew into { obj, x, z, hx, hz, cos, sin }
 *   at     the point of the airframe inside it; tip: a wing tip
 * -> [{ point, normal, energy, torn }], the blows to give the building */
window.RC = window.RC || {};
RC.impactDistribution = (function () {
  'use strict';

  var HARD = 700000;            /* J: a jet's nose, square on at FAST */
  var FAST = 60;                /* m/s */
  var WING = 3.5;               /* m from the nose: where the wings meet a wall */

  function aircraft(s, at, yaw, speed, tip) {
    /* the point in the box's own frame, and the face it came in through */
    var dx = at.x - s.x, dz = at.z - s.z;
    var lx = dx * s.cos - dz * s.sin, lz = dx * s.sin + dz * s.cos;
    var vx = -Math.sin(yaw), vz = -Math.cos(yaw);
    var ux = vx * s.cos - vz * s.sin, uz = vx * s.sin + vz * s.cos;
    /* seconds back along its way to each face it is heading through */
    var tx = Math.abs(ux) > 1e-3 ? (s.hx + lx * Math.sign(ux)) / Math.abs(ux) : Infinity;
    var tz = Math.abs(uz) > 1e-3 ? (s.hz + lz * Math.sign(uz)) / Math.abs(uz) : Infinity;
    var t = Math.min(tx, tz), nx = 0, nz = 0;
    if (tx < tz) nx = -Math.sign(ux); else nz = -Math.sign(uz);
    lx -= ux * t;
    lz -= uz * t;
    var normal = new THREE.Vector3(nx * s.cos + nz * s.sin, 0, nz * s.cos - nx * s.sin);
    var square = Math.abs(vx * normal.x + vz * normal.z);
    var pace = Math.min(1.3, Math.abs(speed) / FAST);
    var energy = HARD * pace * (0.3 + 0.7 * square) * (tip ? 0.35 : 1);
    function blow(along, share) {
      /* just outside the face: a wall counts only a blow in front of it */
      var x = lx + Math.abs(nz) * along + nx * 0.3, z = lz + Math.abs(nx) * along + nz * 0.3;
      return { point: new THREE.Vector3(s.x + x * s.cos + z * s.sin, at.y, s.z - x * s.sin + z * s.cos),
        normal: normal, energy: energy * share,
        /* only the fuselage goes through: half its opening, in m */
        torn: !tip && share === 1 ? Math.min(4.5, energy / 160000) : 0 };
    }
    var blows = [blow(0, 1)];
    /* nose first and square, the wings scar it either side */
    if (!tip && square > 0.7) blows.push(blow(-WING, 0.25), blow(WING, 0.25));
    return blows;
  }

  return { aircraft: aircraft };
})();
