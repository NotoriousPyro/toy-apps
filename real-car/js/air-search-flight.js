/* Real Car — js/air-search-flight.js: how a police helicopter flies a
 * search. Steering only: whoever calls it places the aircraft.
 *
 *   pose = RC.airSearchFlight.step(reported, pose, time)
 *
 *   reported  {x, z}: where the suspect was last seen
 *   pose      {x, y, z, heading} of the aircraft, or what step() returned
 *             last (that also carries its speed and how far the search got)
 *   time      seconds, on any clock that only runs forward
 *
 * The answer has x, y, z and heading, pitch, roll for a mesh with rotation
 * order 'YXZ' and its nose to -Z. It flies to the reported point, circles it
 * and widens the circle; a new report starts the circle over. It keeps its
 * rotor clear of what stands in the city, and slows rather than fly into
 * something it has not yet climbed over. */
window.RC = window.RC || {};
RC.airSearchFlight = (function () {
  'use strict';

  var HEIGHT = 28;              /* m over the ground where nothing is taller */
  var OVER = 12, LEAST = 7;     /* m over a roof: aimed for, never under */
  var SIDE = 9;                 /* m from a wall: rotor and tail */
  var FAST = 20, ACCEL = 3.5;   /* m/s, m/s^2 */
  var CLIMB = 6, LIFT = 3;      /* m/s, m/s^2 */
  var FIRST = 35, WIDEST = 120, GROW = 1.5;   /* the circle, m and m/s */

  var world = null, tall = [];

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* What stands high enough to matter, as boxes; measured once. */
  function prepare() {
    var scene = RC.core && RC.core.scene;
    var found = scene && scene.getObjectByName('world');
    if (!found || found === world) return;
    world = found;
    tall = [];
    scene.updateMatrixWorld(true);
    var box = new THREE.Box3();
    world.children.forEach(function (o) {
      box.setFromObject(o);
      /* the sky and what is strung across the whole map are no obstacle:
         lamps and wires end far below the flying height */
      if (box.isEmpty() || box.max.y < HEIGHT - OVER - 4 || box.max.x - box.min.x > 300) return;
      tall.push({ x0: box.min.x, x1: box.max.x, z0: box.min.z, z1: box.max.z, top: box.max.y });
    });
  }

  function ground(x, z) {
    return RC.car && RC.car.groundHeight ? RC.car.groundHeight(x, z) : 0;
  }

  /* The highest roof within reach of a rotor at x, z. */
  function roof(x, z) {
    var top = -Infinity;
    for (var i = 0; i < tall.length; i++) {
      var b = tall[i];
      var dx = Math.max(b.x0 - x, 0, x - b.x1), dz = Math.max(b.z0 - z, 0, z - b.z1);
      if (dx * dx + dz * dz < SIDE * SIDE) top = Math.max(top, b.top);
    }
    return top;
  }

  function step(reported, pose, time) {
    prepare();
    var p = {
      x: pose.x, y: pose.y, z: pose.z, heading: pose.heading || 0,
      pitch: pose.pitch || 0, roll: pose.roll || 0,
      vx: pose.vx || 0, vy: pose.vy || 0, vz: pose.vz || 0,
      time: time, from: pose.from, radius: pose.radius || FIRST, side: pose.side
    };
    var left = pose.time === undefined ? 0 : clamp(time - pose.time, 0, 0.5);
    if (!p.from || Math.hypot(reported.x - p.from.x, reported.z - p.from.z) > 8) {
      p.from = { x: reported.x, z: reported.z };
      p.radius = FIRST;
    }
    /* go round the way it already leans */
    if (!p.side) p.side = (p.x - p.from.x) * p.vz - (p.z - p.from.z) * p.vx < 0 ? -1 : 1;
    while (left > 1e-6) {
      var dt = Math.min(left, 0.05);
      left -= dt;
      fly(p, dt);
    }
    return p;
  }

  function fly(p, dt) {
    var dx = p.x - p.from.x, dz = p.z - p.from.z, dist = Math.hypot(dx, dz);
    var speed = Math.hypot(p.vx, p.vz);
    if (dist < p.radius + 15) p.radius = Math.min(WIDEST, p.radius + GROW * dt);

    /* steer for a point a little further round the circle */
    var around = Math.atan2(dz, dx) + p.side * Math.max(0.35, speed * 2 / p.radius);
    var tx = p.from.x + Math.cos(around) * p.radius - p.x;
    var tz = p.from.z + Math.sin(around) * p.radius - p.z;
    var to = Math.hypot(tx, tz) || 1;
    /* slow enough on a tight circle that the turn stays within its means */
    var want = dist > p.radius * 1.5 ? FAST : Math.min(FAST, Math.sqrt(0.7 * ACCEL * p.radius));
    var ux = tx / to, uz = tz / to;

    /* look ahead, along where it wants to go and where it is still going:
       climb for what is there, and go no faster than the climb allows */
    var need = ground(p.x, p.z) + HEIGHT;
    var ways = [[ux, uz]];
    if (speed > 1) ways.push([p.vx / speed, p.vz / speed]);
    ways.forEach(function (w) {
      for (var s = 0; s <= 100; s += 4) {
        var x = p.x + w[0] * s, z = p.z + w[1] * s, top = roof(x, z);
        need = Math.max(need, ground(x, z) + HEIGHT - s * 0.2, top + OVER);
        var short = top + LEAST - p.y;
        if (short > 0) {
          var room = Math.max(0, s - 4);
          want = Math.min(want, room / (short / (CLIMB * 0.6) + 1.5), Math.sqrt(1.2 * ACCEL * room));
        }
      }
    });

    var ax = ux * want - p.vx, az = uz * want - p.vz, a = Math.hypot(ax, az);
    var most = ACCEL * dt;
    if (a > most) { ax *= most / a; az *= most / a; }
    p.vx += ax;
    p.vz += az;
    var rise = clamp((need - p.y) * 0.8, -CLIMB * 0.6, CLIMB);
    p.vy += clamp(rise - p.vy, -LIFT * dt, LIFT * dt);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;

    /* nose along the flight, banked into the turn, dipped with speed */
    var now = Math.hypot(p.vx, p.vz), turn = 0;
    if (now > 1.5) {
      var off = Math.atan2(-p.vx, -p.vz) - p.heading;
      off = Math.atan2(Math.sin(off), Math.cos(off));
      turn = clamp(off * 2, -0.9, 0.9);
      p.heading += turn * dt;
    }
    var k = Math.min(1, dt * 2);
    p.roll += (clamp(Math.atan(now * turn / 9.81), -0.45, 0.45) - p.roll) * k;
    p.pitch += (-clamp(now * 0.008, 0, 0.16) - p.pitch) * k;
  }

  return { step: step, prepare: prepare };
})();
