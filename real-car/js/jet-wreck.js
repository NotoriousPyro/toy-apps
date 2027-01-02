/* Real Car — js/jet-wreck.js: an aircraft that falls as a wreck: the fighter
 * jet after a crash, and whatever flies when the warhead's flash takes it.
 *
 * RC.jetWreck = { launch(craft, speed), update(dt), active(), clear() }
 *
 * A jet that strikes a building used to be teleported to ground level with
 * a fixed tilt, so a wreck that hit an upper ward snapped down through the
 * floors. This module takes the wreck at the impact pose with the pre-impact
 * velocity, carries it through the breach the strike opened, and settles it
 * on the first floor or ground it reaches — or drops it through a real gap.
 *
 * launch(craft, speed)  capture the motion and begin; called from
 *                       flight.js in place of the old teleport
 * update(dt)            advance the wrecks; called every frame from the
 *                       shell while a wreck is in motion
 * active()              true while a wreck is still moving
 * clear(mesh)           forget that wreck, or all (round reset, replacement)
 *
 * Collision uses the same sources as the rest of the game: RC.car.groundHeight
 * for the terrain, RC.car.solidsNear for walls and columns, and the hospital
 * floors' own surface list (via RC.buildingDamage.breaches and
 * RC.jetBreach.holed) so a wreck falls through a floor the strike removed
 * and lands on one that still stands. Each wreck costs at most WRECK_LIFE
 * seconds of simulation.
 *
 * Classic script, self-registers on window.RC. Needs RC.car and THREE only
 * inside function bodies.
 */
window.RC = window.RC || {};
RC.jetWreck = (function () {
  'use strict';

  var G = 9.81;
  var WRECK_LIFE = 12;          /* s, then the wreck rests where it is */
  var HIGH = 4, FLOORS = 6;     /* hospital storey height and count */
  var AHEAD = 3, MID = 1.5;     /* m from its origin: forward and up */
  var REST_SPEED = 1.2;         /* m/s below which the wreck settles */
  var BOUNCE = 0.25;            /* fraction of impact speed kept, vertical */
  var FRICTION = 0.55;          /* fraction of horizontal speed kept per bounce */

  var wrecks = [];              /* { mesh, vel, spin, rest, t, building } */
  var wreck = null;             /* the one of them being moved */

  function hospital() {
    var scene = RC.core && RC.core.scene;
    var world = scene && scene.getObjectByName && scene.getObjectByName('world');
    return world && world.getObjectByName && world.getObjectByName('hospital') || null;
  }

  /* Capture the pre-impact motion. flight.js calls this BEFORE release()
     zeroes the craft's speed and climb. */
  function launch(craft, speed) {
    var mesh = craft.mesh;
    var yaw = craft.yaw, pitch = craft.pitch || 0;
    var flat = speed * Math.cos(pitch);
    var building = hospital();
    clear(mesh);
    wrecks.push({
      mesh: mesh,
      craft: craft,
      vel: {
        x: -Math.sin(yaw) * flat + (craft.driftX || 0),
        y: (craft.climb || 0) + speed * Math.sin(pitch),
        z: -Math.cos(yaw) * flat + (craft.driftZ || 0)
      },
      spin: {
        x: (craft.pitch || 0) * 0.8,
        y: (craft.yawRate || 0) * 0.5,
        z: (craft.roll || 0) * 0.8
      },
      rest: false,
      t: 0,
      building: building
    });
    /* keep the impact orientation; gravity and spin take it from here */
    mesh.rotation.reorder('YXZ');
  }

  /* The highest surface at or below fromY at world (x, z): terrain, then
     each hospital floor that still stands there. */
  function surfaceAt(x, z, fromY) {
    var best = RC.car && RC.car.groundHeight ? RC.car.groundHeight(x, z) : 0;
    var b = wreck.building;
    if (!b) return best;
    var torn = breaches();
    var lx = x - b.position.x, lz = z - b.position.z;
    /* inside the hospital footprint? */
    if (Math.abs(lx) > 30 || Math.abs(lz) > 26) return best;
    for (var k = 1; k < FLOORS; k++) {
      var fy = k * HIGH;
      if (fy > fromY + 0.3) continue;
      if (fy <= best) continue;
      /* a floor the strike removed is no floor at all */
      if (torn.length && RC.jetBreach && RC.jetBreach.holed(torn, k, lx, lz)) continue;
      best = fy;
    }
    return best;
  }

  /* The hospital's own walls: open where the strike tore them (the rooms of
     jet-breach.js), standing everywhere else. */
  function walled(x, y, z) {
    var b = wreck.building;
    if (!b || !b.userData.size) return false;
    var lx = x - b.position.x, lz = z - b.position.z, size = b.userData.size;
    if (Math.abs(lx) > size.x / 2 || Math.abs(lz) > size.z / 2 || y > size.height) return false;
    var level = Math.max(0, Math.floor(y / HIGH));
    return !(RC.jetBreach && RC.jetBreach.opened(breaches(), level, lx, lx, lz, lz));
  }

  /* asked each time: the strike tears its hole just after the launch */
  function breaches() {
    var damage = RC.buildingDamage;
    return wreck.building && damage && damage.breaches ? damage.breaches(wreck.building) : [];
  }

  function hospitals(obj) {
    var b = wreck.building, damage = RC.buildingDamage;
    return !!b && !!obj && (obj === b || !!damage && !!damage.bodyOf && damage.bodyOf(obj) === b);
  }

  /* Would the fuselage at (x, y, z) be inside a wall or column? */
  function blocked(x, y, z) {
    if (walled(x, y, z)) return true;
    if (!RC.car || !RC.car.solidsNear) return false;
    var solids = RC.car.solidsNear(x, z, 6);
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      if (s.aircraft === wreck.mesh || hospitals(s.obj)) continue;
      var dx = x - s.x, dz = z - s.z;
      var inside = Math.abs(dx * s.cos - dz * s.sin) < s.hx &&
        Math.abs(dx * s.sin + dz * s.cos) < s.hz;
      if (!inside) continue;
      /* height: a solid only blocks within its own storeys */
      if (s.minY !== undefined && (y < s.minY || y > s.maxY)) continue;
      var size = s.obj && s.obj.userData && s.obj.userData.size;
      var top = size && size.height ? size.height : (s.maxY !== undefined ? s.maxY : 4);
      var base = s.minY !== undefined ? s.minY : (RC.car.groundHeight ? RC.car.groundHeight(s.x, s.z) : 0);
      if (y > base - 0.5 && y < base + top + 0.5) return true;
    }
    return false;
  }

  function clear(mesh) {
    wrecks = mesh ? wrecks.filter(function (w) { return w.mesh !== mesh; }) : [];
  }

  function update(dt) {
    wrecks.forEach(function (one) {
      wreck = one;
      if (!wreck.rest) move(dt);
    });
  }

  function move(dt) {
    var step = Math.min(dt, 0.05);
    var n = Math.max(1, Math.ceil(step / 0.016));
    var h = step / n;
    var p = wreck.mesh.position;

    for (var i = 0; i < n && !wreck.rest; i++) {
      wreck.t += h;
      if (wreck.t > WRECK_LIFE) { wreck.rest = true; break; }

      wreck.vel.y -= G * h;
      var nx = p.x + wreck.vel.x * h;
      var ny = p.y + wreck.vel.y * h;
      var nz = p.z + wreck.vel.z * h;

      /* wall or column in the way: stop horizontal motion, keep falling.
         No bounce, which would throw it back out of the hole it made */
      var pace = Math.hypot(wreck.vel.x, wreck.vel.z);
      if (pace > 0.01 && blocked(nx + wreck.vel.x / pace * AHEAD, ny + MID,
          nz + wreck.vel.z / pace * AHEAD)) {
        wreck.vel.x = 0;
        wreck.vel.z = 0;
        wreck.spin.x *= 0.7;
        wreck.spin.z *= 0.7;
        nx = p.x;
        nz = p.z;
      }

      /* floor or ground under the new position */
      var surf = surfaceAt(nx, nz, p.y);
      if (ny <= surf) {
        ny = surf;
        var impact = Math.abs(wreck.vel.y);
        var horiz = Math.hypot(wreck.vel.x, wreck.vel.z);
        if (impact < REST_SPEED && horiz < REST_SPEED) {
          wreck.rest = true;
          wreck.vel.x = wreck.vel.y = wreck.vel.z = 0;
          /* settle flat on the surface */
          wreck.mesh.rotation.x *= 0.3;
          wreck.mesh.rotation.z *= 0.3;
          break;
        }
        wreck.vel.y = impact * BOUNCE;
        wreck.vel.x *= FRICTION;
        wreck.vel.z *= FRICTION;
        wreck.spin.x *= 0.6;
        wreck.spin.z *= 0.6;
      }

      p.x = nx; p.y = ny; p.z = nz;

      /* tumble: the wreck keeps the spin it had at impact, damping out */
      wreck.mesh.rotation.x += wreck.spin.x * h;
      wreck.mesh.rotation.y += wreck.spin.y * h;
      wreck.mesh.rotation.z += wreck.spin.z * h;
      wreck.spin.x *= (1 - 0.4 * h);
      wreck.spin.y *= (1 - 0.4 * h);
      wreck.spin.z *= (1 - 0.4 * h);
    }
  }

  return {
    launch: launch,
    update: update,
    active: function () { return wrecks.some(function (w) { return !w.rest; }); },
    clear: clear
  };
})();
