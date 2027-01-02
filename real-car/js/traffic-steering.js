/* Real Car — js/traffic-steering.js: ordinary drivers steer their cars.
 *
 * js/traffic.js works out where a driver means to be: the lane, the corner
 * curve and the dodge to the side (the corridor). The car itself has its own
 * place, heading and front wheels. It gets about as a car does, forwards
 * along its heading, and the driver steers it back to the corridor.
 *
 * RC.trafficSteering = { drives, drive, shift, pose }
 *   drives(v)              whether this vehicle is steered just now
 *   drive(v, dt, corridor) move v.body a frame on; corridor(ahead) is
 *                          { x, z, h } that many metres further on
 *   shift(v, dx, dz, turn) a blow moved the car
 *   pose(v)                put v and its mesh where the body is */
window.RC = window.RC || {};
RC.trafficSteering = (function () {
  'use strict';

  var LOCK = 0.6;         /* rad, the most the front wheels turn */
  var RATE = 1.8;         /* rad/s at the wheels */
  var GRIP = 6;           /* m/s² sideways on a dry road */
  var CORNER = 3.5;       /* m/s² a driver takes a bend with */
  var REACH = 2.5;        /* m over which an error is steered out */
  var LOST = 8;           /* m from the corridor: no steering gets back */

  function wrap(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

  /* police, sirens and cars nobody drives are moved by their own code */
  function drives(v) {
    return !v.skid && !v.wreck && !v.dead && !v.uturn && !v.directPursuit && v.type !== 'cruiser' &&
      !(v.steerBack && Math.abs(v.steerYaw || 0) > 0.42) &&   /* backing round */
      !(v.mesh.userData && v.mesh.userData.sirenActive);
  }

  function wheelbase(v) {
    if (v.wheelBase) return v.wheelBase;
    var size = v.mesh.userData && v.mesh.userData.size;
    return size ? size.z * 0.6 : 2.6;
  }

  function drive(v, dt, corridor) {
    if (!drives(v)) { v.body = null; return; }
    var at = corridor(0);
    var b = v.body;
    if (!b || Math.hypot(at.x - b.x, at.z - b.z) > LOST) {
      v.body = { x: at.x, z: at.z, h: at.h, wheel: 0, turned: 0, cap: Infinity };
      return;
    }
    var speed = Math.max(0, v.speed || 0);
    var base = wheelbase(v);

    /* the bend a little ahead, since the wheels take a moment to turn */
    var lead = speed * 0.2;
    var from = corridor(lead), to = corridor(lead + 1);
    var bend = wrap(to.h - from.h);

    /* right of the corridor (+) asks for left lock, as does a nose that
       points right of it */
    var fx = -Math.sin(at.h), fz = -Math.cos(at.h);
    var right = (b.x - at.x) * -fz + (b.z - at.z) * fx;
    var off = wrap(b.h - at.h);
    var want = Math.atan(base * (bend + right / (REACH * REACH) - 2 * off / REACH));
    var slick = RC.roadGrip ? RC.roadGrip.road() : 1;
    var grip = GRIP * slick;
    var lock = Math.min(LOCK, Math.atan(base * grip / Math.max(1, speed * speed)));
    want = Math.max(-lock, Math.min(lock, want));
    b.wheel += Math.max(-RATE * dt, Math.min(RATE * dt, want - b.wheel));

    var go = speed * dt;
    var turn = go * Math.tan(b.wheel) / base;
    var mid = b.h + turn / 2;
    b.x -= Math.sin(mid) * go;
    b.z -= Math.cos(mid) * go;
    b.h = wrap(b.h + turn);
    b.turned = turn;

    /* brake for the sharpest bend within stopping distance */
    b.cap = Infinity;
    var far = 4 + speed * speed / 12;
    var last = at;
    for (var d = 3; d <= far; d += 3) {
      var next = corridor(d);
      var curve = Math.abs(wrap(next.h - last.h)) / 3;
      if (curve > 0.02) {
        var through = CORNER * slick / curve;
        b.cap = Math.min(b.cap, Math.sqrt(through + 2 * 5 * slick * Math.max(0, d - 3)));
      }
      last = next;
    }
  }

  function shift(v, dx, dz, turn) {
    if (!v.body) return;
    v.body.x += dx;
    v.body.z += dz;
    v.body.h = wrap(v.body.h + turn);
  }

  function pose(v) {
    var b = v.body;
    v.x = b.x; v.z = b.z;
    v.fx = -Math.sin(b.h); v.fz = -Math.cos(b.h);
    v.mesh.position.set(b.x, 0, b.z);
    v.mesh.rotation.y = b.h;
    if (RC.trafficGround) RC.trafficGround.apply(v);
  }

  return { drives: drives, drive: drive, shift: shift, pose: pose };
})();
