/* Real Car — stable light-space placement for the sun's shadow map.
 *
 * The sun follows the player (js/world.js followSun), but on the low
 * shadow setting the map itself is redrawn only every third draw
 * (js/core.js frame). Unless the light sits on the shadow map's texel
 * grid, every redraw quantizes the shadow edges differently and they
 * swim — worst when the world tick and the draw loop beat against each
 * other at uneven frame rates. Snapping sun and target together onto
 * the grid in the light's own plane keeps a redraw that sees the same
 * grid cell drawing the same map, so the edges hold still under a slow
 * drive. Both move by the same offset, so the light's direction — and
 * everything the direct light does — is unchanged.
 *
 * RC.shadowStability.snap(sun) -> true when it moved the light.
 * Ultra (js/ultra-lighting.js) uses the same snap for its every-frame
 * map; low calls it from followSun. No other state, no clock of its own.
 */
window.RC = window.RC || {};
RC.shadowStability = (function () {
  'use strict';

  function snap(sun) {
    if (!sun || !sun.target || !sun.shadow) return false;
    var cam = sun.shadow.camera, t = sun.target.position, p = sun.position;
    if (!cam || !t || !p) return false;
    var span = (cam.right - cam.left) || 260;
    var s = span / (sun.shadow.mapSize.x || 4096);
    if (!(s > 0)) return false;
    var dx = t.x - p.x, dy = t.y - p.y, dz = t.z - p.z;
    var len = Math.hypot(dx, dy, dz) || 1;
    dx /= len; dy /= len; dz /= len;             /* dir: sun -> target */
    var rx = -dz, rz = dx;                       /* right = dir x up, y up */
    var rl = Math.hypot(rx, rz);
    if (rl < 1e-6) { rx = 1; rz = 0; } else { rx /= rl; rz /= rl; }
    var ux = dy * rz, uy = dz * rx - dx * rz, uz = -dy * rx;  /* up = dir x right */
    var du = t.x * rx + t.z * rz;
    var dv = t.x * ux + t.y * uy + t.z * uz;
    var mu = Math.round(du / s) * s - du, mv = Math.round(dv / s) * s - dv;
    /* a residual far below a texel is floating-point noise from the last
       snap, not a move: leave the light exactly where it is */
    if (Math.abs(mu) < s * 1e-9 && Math.abs(mv) < s * 1e-9) return false;
    var mx = mu * rx + mv * ux, my = mv * uy, mz = mu * rz + mv * uz;
    t.x += mx; t.y += my; t.z += mz;
    p.x += mx; p.y += my; p.z += mz;
    sun.target.updateMatrixWorld();
    return true;
  }

  return { snap: snap };
})();
