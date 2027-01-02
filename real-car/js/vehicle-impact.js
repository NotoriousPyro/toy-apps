/* Real Car — vehicle impact: what happens when two vehicles touch.
 *
 * Interface: RC.vehicleImpact = { massOf, body, contact, collide,
 *   slide, spinBrake }
 *
 * A body is a vehicle seen from above:
 *   { x, z, heading, hx, hz (half width and half length, m),
 *     vx, vz (m/s, world), yawRate (rad/s, + = turning left),
 *     invMass, invInertia }
 * The heading follows RC.car: forward is (-sin h, -cos h).
 *
 * - massOf(mesh): kg, from the vehicle's name, else from its size.
 * - body(mesh, x, z, heading, vx, vz, yawRate, fixed): a body with the
 *   real dimensions of the mesh. fixed = it cannot be moved.
 * - contact(a, b): null, or { nx, nz (from b towards a), pen, x, z }.
 * - collide(a, b, hit): changes vx, vz and yawRate of both and returns
 *   { closing, energy, dvA, dvB }: m/s they met at the contact, joules
 *   gone into bending metal, m/s each centre changed. Null when they
 *   are not closing. The total energy never grows.
 * - slide(m, heading, length, dt): tyres rub off the velocity
 *   and turning of m = { vx, vz, yawRate }; true while it still skids.
 */
(function () {
  'use strict';

  var RC = window.RC = window.RC || {};

  /* kg, ready to drive */
  var MASS = { sedan: 1500, player_sedan: 1500, 'traffic-sedan': 1500,
    'police-cruiser': 1900,
    van: 2200, ambulance: 4500, 'fire-truck': 12000, firetruck: 12000, motorbike: 330 };
  var BOUNCE = 0.1;            /* bent metal hardly springs back */
  var BOUNCE_MIN = 1;          /* m/s, slower contacts do not bounce at all */
  var RUB = 0.1;               /* friction: crushed corners slip off each other */
  var TYRE_SIDE = 7;           /* m/s^2, tyres dragged sideways */
  var TYRE_ROLL = 3;           /* m/s^2, half braked along the wheels */

  function massOf(mesh) {
    var known = mesh && MASS[mesh.name];
    if (known) return known;
    var s = mesh && mesh.userData && mesh.userData.size;
    return s ? Math.max(200, 130 * s.x * s.z * (s.height || 1.4)) : MASS.sedan;
  }

  function body(mesh, x, z, heading, vx, vz, yawRate, fixed) {
    var size = (mesh && mesh.userData && mesh.userData.size) || { x: 1.9, z: 4.4 };
    /* with what its fitted parts add (js/tuning-mass.js) */
    var mass = massOf(mesh) + (mesh && mesh.userData && mesh.userData.addedKg || 0);
    return { x: x, z: z, heading: heading, hx: size.x / 2, hz: size.z / 2,
      vx: vx, vz: vz, yawRate: yawRate || 0,
      invMass: fixed ? 0 : 1 / mass,
      invInertia: fixed ? 0 : 12 / (mass * (size.x * size.x + size.z * size.z)) };
  }

  function corners(o) {
    var c = Math.cos(o.heading), s = Math.sin(o.heading);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (k) {
      var x = k[0] * o.hx, z = k[1] * o.hz;
      return { x: o.x + x * c + z * s, z: o.z - x * s + z * c };
    });
  }

  /* half extent of a body along a direction */
  function reach(o, nx, nz) {
    var c = Math.cos(o.heading), s = Math.sin(o.heading);
    return o.hx * Math.abs(nx * c - nz * s) + o.hz * Math.abs(nx * s + nz * c);
  }

  function contact(a, b) {
    var dx = a.x - b.x, dz = a.z - b.z;
    var far = a.hx + a.hz + b.hx + b.hz;
    if (dx * dx + dz * dz > far * far) return null;
    var best = null;
    for (var i = 0; i < 4; i++) {
      var h = (i < 2 ? a : b).heading;
      var nx = i % 2 ? Math.sin(h) : Math.cos(h);
      var nz = i % 2 ? Math.cos(h) : -Math.sin(h);
      var apart = dx * nx + dz * nz;
      if (apart < 0) { nx = -nx; nz = -nz; apart = -apart; }
      var pen = reach(a, nx, nz) + reach(b, nx, nz) - apart;
      if (pen <= 0) return null;
      /* At speed they are deep into each other within one step: the side
         that was reached last is the one that was hit, not the shallowest. */
      var closing = -((a.vx - b.vx) * nx + (a.vz - b.vz) * nz);
      var since = pen / Math.max(closing, 0.1);
      if (!best || since < best.since) best = { nx: nx, nz: nz, pen: pen, since: since };
    }
    /* middle of the shared area: cut a's outline with b's four sides */
    var poly = corners(a), cut = corners(b);
    for (var e = 0; e < 4 && poly.length; e++) {
      var p = cut[e], q = cut[(e + 1) % 4], out = [];
      var ex = q.x - p.x, ez = q.z - p.z;
      for (var k = 0; k < poly.length; k++) {
        var u = poly[k], w = poly[(k + 1) % poly.length];
        var su = ex * (u.z - p.z) - ez * (u.x - p.x);
        var sw = ex * (w.z - p.z) - ez * (w.x - p.x);
        if (su >= 0) out.push(u);
        if ((su > 0 && sw < 0) || (su < 0 && sw > 0)) {
          var t = su / (su - sw);
          out.push({ x: u.x + (w.x - u.x) * t, z: u.z + (w.z - u.z) * t });
        }
      }
      poly = out;
    }
    if (!poly.length) return null;
    var x = 0, z = 0;
    poly.forEach(function (v) { x += v.x / poly.length; z += v.z / poly.length; });
    best.x = x;
    best.z = z;
    return best;
  }

  function energy(o) {
    return !o.invMass ? 0 : ((o.vx * o.vx + o.vz * o.vz) / o.invMass +
      o.yawRate * o.yawRate / o.invInertia) / 2;
  }

  function collide(a, b, hit) {
    var ax = hit.x - a.x, az = hit.z - a.z, bx = hit.x - b.x, bz = hit.z - b.z;
    var nx = hit.nx, nz = hit.nz, tx = -nz, tz = nx;
    /* speed of a against b at the contact, along a direction */
    function speed(dx, dz) {
      return (a.vx + a.yawRate * az - b.vx - b.yawRate * bz) * dx +
        (a.vz - a.yawRate * ax - b.vz + b.yawRate * bx) * dz;
    }
    /* how easily the two give way along it, turning included */
    function give(dx, dz) {
      var ta = az * dx - ax * dz, tb = bz * dx - bx * dz;
      return a.invMass + b.invMass + ta * ta * a.invInertia + tb * tb * b.invInertia;
    }
    function push(dx, dz, j) {
      a.vx += dx * j * a.invMass;
      a.vz += dz * j * a.invMass;
      a.yawRate += (az * dx - ax * dz) * j * a.invInertia;
      b.vx -= dx * j * b.invMass;
      b.vz -= dz * j * b.invMass;
      b.yawRate -= (bz * dx - bx * dz) * j * b.invInertia;
    }
    var closing = -speed(nx, nz);
    var giveN = give(nx, nz), giveT = give(tx, tz);
    if (closing <= 0 || !giveN) return null;
    var before = energy(a) + energy(b);
    var avx = a.vx, avz = a.vz, bvx = b.vx, bvz = b.vz;
    var pressed = 0, rubbed = 0;
    /* Rubbing turns the bodies, which can press them together again:
       a few rounds settle both. */
    for (var i = 0; i < 4; i++) {
      var vn = speed(nx, nz);
      var j = Math.max(0, -vn * (i || closing < BOUNCE_MIN ? 1 : 1 + BOUNCE) / giveN);
      push(nx, nz, j);
      pressed += j;
      var want = rubbed - speed(tx, tz) / giveT;
      want = Math.max(-RUB * pressed, Math.min(RUB * pressed, want));
      push(tx, tz, want - rubbed);
      rubbed = want;
    }
    return { closing: closing, energy: before - energy(a) - energy(b),
      dvA: Math.hypot(a.vx - avx, a.vz - avz),
      dvB: Math.hypot(b.vx - bvx, b.vz - bvz) };
  }

  function towardZero(v, step) {
    return Math.abs(v) <= step ? 0 : v - Math.sign(v) * step;
  }

  /* rad/s^2 at which dragged tyres stop a turning vehicle of this length */
  function spinBrake(length) {
    return TYRE_SIDE * 3.4 / Math.max(length, 2);
  }

  function slide(m, heading, length, dt) {
    var s = Math.sin(heading), c = Math.cos(heading);
    var along = towardZero(-m.vx * s - m.vz * c, TYRE_ROLL * dt);
    var side = towardZero(m.vx * c - m.vz * s, TYRE_SIDE * dt);
    m.vx = -along * s + side * c;
    m.vz = -along * c - side * s;
    m.yawRate = towardZero(m.yawRate, spinBrake(length) * dt);
    return Math.abs(side) > 0.15 || Math.abs(m.yawRate) > 0.05 || along < -0.1;
  }

  RC.vehicleImpact = { massOf: massOf, body: body, contact: contact,
    collide: collide, slide: slide, spinBrake: spinBrake };
})();
