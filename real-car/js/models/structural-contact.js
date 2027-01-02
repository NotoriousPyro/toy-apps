/* Real Car — js/models/structural-contact.js: what a falling section hits on
 * its way: vehicles on the move and other sections still falling. And what
 * holds up a section that has come to rest, so that it falls on when that
 * goes.
 *
 * RC.structuralContact = {
 *   vehicles() -> list        who can be hit this frame, where they end it
 *   carsNear(b, cars, s), piecesNear(b, others, s) -> those of them b can
 *                             reach within s seconds
 *   vehicle(b, v, lag, solver) -> v's speed over the ground, or null when b
 *                             does not touch it. lag: s before the end of
 *                             the frame that b is at, so that a slow frame
 *                             does not carry a car past what falls on it
 *   piece(a, b, solver) -> true when a lies in b; the two push each other
 *   standing(a, s, solver)    a against a standing wall or column
 *   energy(b, speed)          J that b brings to what stops it
 *   moving(speed)             too fast to come to rest on
 *   sleep(b)                  b has come to rest; on b.on, where that names a
 *                             vehicle's mesh (b.car: that vehicle then)
 *   watching()                is anything at rest that could be disturbed?
 *   stirred(vehicles) -> those whose vehicle has left, or that one drives into
 *   over(b) -> those at rest above b
 *   within(gone) -> those at rest where gone(x, y, z)
 *   forget(b), clear()
 * }
 * a and b are bodies of js/structural-debris.js: { at, q, half, points, v, w }.
 * solver: { give(b, r, n) how far turning lets b yield at r along n,
 *           push(b, r, dv) the change of speed dv, felt at r } */
window.RC = window.RC || {};
RC.structuralContact = (function () {
  'use strict';

  var DENSITY = 1800;           /* kg/m3 of masonry */
  var LIGHTEST = 5, HEAVIEST = 6000;   /* kg: a box is more air than a section */
  var BOUNCE = 0.18, GRIP = 0.7;
  /* what only lies on paintwork, closing slower than LYING m/s, slips off it
     as the car pulls away instead of riding along */
  var LYING = 1, SLICK = 0.1;
  var SILL = 0.2;               /* m of a car's height that is open under it */
  var MOST_PUSH = 5;            /* m/s one section can change a vehicle's speed */
  var DENT = 2;                 /* m/s of change that shows on the bodywork */
  var MOST_OUT = 0.12;          /* m a section is moved out of another a step */
  var MARGIN_SPEED = 5;      /* m/s more than now: a blow can speed a body up */
  var MOVING = 0.3;             /* m/s: nothing comes to rest on a car faster */
  var SHIFT = 0.1, TURN = 0.05; /* m, rad: a car gone this far holds no longer */
  var CELL = 4;                 /* m, how finely what lies at rest is looked up */

  var spots = new Map();        /* cell -> Set of what lies at rest there */
  var lying = new Set();        /* all of it */
  var held = new Set();         /* what of it lies on a vehicle */

  function massOf(b) {
    return Math.min(HEAVIEST, Math.max(LIGHTEST, 8 * b.half.x * b.half.y * b.half.z * DENSITY));
  }

  /* is the world point p inside b's box (inverse: of its turn)? then the way
     out of it, and how deep */
  var local = null;
  function inside(b, p, inverse) {
    var l = (local || (local = new THREE.Vector3())).copy(p).sub(b.at)
      .applyQuaternion(inverse || b.q.clone().invert()), best = null;
    for (var axis of ['x', 'y', 'z']) {
      var deep = b.half[axis] - Math.abs(l[axis]);
      if (deep <= 0) return null;
      if (!best || deep < best.depth) best = { depth: deep, axis: axis, way: Math.sign(l[axis]) || 1 };
    }
    best.normal = new THREE.Vector3();
    best.normal[best.axis] = best.way;
    best.normal.applyQuaternion(b.q);
    return best;
  }

  function corners(b) {
    return b.points.map(function (p) { return p.clone().applyQuaternion(b.q).add(b.at); });
  }

  /* how fast the point of b at r from its middle moves */
  function speedAt(b, r) { return b.w.clone().cross(r).add(b.v); }

  /* ---- vehicles ---- */

  function vehicles() {
    var car = RC.car;
    if (!car || !car.contactVehicles) return [];
    return car.contactVehicles().map(function (v) {
      /* the way it came this frame, which a blow does not change */
      v.came = { x: v.vx, z: v.vz };
      return v;
    });
  }

  /* the deepest contact of b with the box of v at (x, z): points of either
     in the other, as a wide slab can lie on a roof with no corner over it */
  function touching(b, v, x, z) {
    var reach = Math.hypot(v.hx, v.hz) + b.half.length();
    if (Math.hypot(b.at.x - x, b.at.z - z) > reach || b.at.y - b.half.length() > v.y + v.height) return null;
    var sin = Math.sin(v.heading), cos = Math.cos(v.heading), best = null;
    var low = v.y + SILL, top = v.y + v.height;
    function keep(at, normal, depth) {
      if (!best || depth > best.depth) best = { at: at, normal: normal, depth: depth };
    }
    corners(b).forEach(function (p) {
      var dx = p.x - x, dz = p.z - z, side = dx * cos - dz * sin, along = dx * sin + dz * cos;
      var aside = v.hx - Math.abs(side), ahead = v.hz - Math.abs(along), under = top - p.y;
      if (aside <= 0 || ahead <= 0 || under <= 0 || p.y < low) return;
      var least = Math.min(aside, ahead, under);
      var normal = least === under ? new THREE.Vector3(0, 1, 0) : least === aside ?
        new THREE.Vector3(cos, 0, -sin).multiplyScalar(Math.sign(side) || 1) :
        new THREE.Vector3(sin, 0, cos).multiplyScalar(Math.sign(along) || 1);
      keep(p, normal, least);
    });
    for (var i = -1; i <= 1; i++) {
      for (var j = -1; j <= 1; j++) {
        var side = i * v.hx, along = j * v.hz;
        var roof = new THREE.Vector3(x + side * cos + along * sin, top, z - side * sin + along * cos);
        var hit = inside(b, roof);
        /* from the car into the section is back along the way out of it */
        if (hit) keep(roof, hit.normal.negate(), hit.depth);
      }
    }
    return best;
  }

  /* Who b can meet within the next `time` s: looked up once a frame, so that
     each of its steps tries only these and not every car and section. */
  function reaches(b, x, z, reach, vx, vz, time) {
    var travel = (Math.hypot(b.v.x - vx, b.v.z - vz) + MARGIN_SPEED) * time;
    return Math.hypot(b.at.x - x, b.at.z - z) <= reach + b.half.length() + travel;
  }

  function carsNear(b, cars, time) {
    return cars.filter(function (v) {
      return reaches(b, v.x, v.z, Math.hypot(v.hx, v.hz), v.came.x, v.came.z, time);
    });
  }

  function piecesNear(b, others, time) {
    return others.filter(function (o) {
      return o !== b && reaches(b, o.at.x, o.at.z, o.half.length() + 1, o.v.x, o.v.z, time);
    });
  }

  /* the dents and the damage of a section's first hard touch */
  function harm(v, hit, change) {
    if (RC.car.crash) RC.car.crash(v.mesh, change * 2);   /* as between two cars */
    if (change * 2 < DENT) return;
    if (RC.vehicleDamage) {
      RC.vehicleDamage.hit(v.mesh, hit.at, { x: -hit.normal.x, z: -hit.normal.z }, change * 2);
    }
    if (RC.audio && RC.audio.crash) RC.audio.crash(Math.min(1, change / 6));
  }

  function vehicle(b, v, lag, solver) {
    var hit = touching(b, v, v.x - v.came.x * lag, v.z - v.came.z * lag);
    if (!hit) return null;
    var n = hit.normal, r = hit.at.clone().sub(b.at), mass = massOf(b);
    var rel = speedAt(b, r).sub(new THREE.Vector3(v.vx, 0, v.vz)), closing = -rel.dot(n);
    b.at.addScaledVector(n, Math.min(hit.depth, MOST_OUT));
    var speed = Math.hypot(v.came.x, v.came.z);
    if (closing <= 0) return speed;
    var flat = n.x * n.x + n.z * n.z;   /* a car does not yield downwards */
    var j = closing * (1 + BOUNCE) / ((1 + solver.give(b, r, n)) / mass + flat / v.mass);
    var slide = rel.addScaledVector(n, closing), sliding = slide.length();
    var impulse = n.clone().multiplyScalar(j);
    if (sliding > 1e-4) impulse.addScaledVector(slide, -Math.min((closing < LYING ? SLICK : GRIP) * j, sliding * mass) / sliding);
    solver.push(b, r, impulse.clone().divideScalar(mass));
    var used = b.pushed.get(v.mesh) || 0;
    var back = new THREE.Vector3(-impulse.x / v.mass, 0, -impulse.z / v.mass).clampLength(0, MOST_PUSH - used);
    b.pushed.set(v.mesh, used + back.length());
    if (back.lengthSq() > 0) RC.car.contactPush(v, back.x, back.z);
    if (!b.harmed.has(v.mesh)) {
      b.harmed.add(v.mesh);
      harm(v, hit, j / v.mass);
    }
    return speed;
  }

  /* ---- one section and another ---- */

  function piece(a, b, solver) {
    if (a.at.distanceTo(b.at) > a.half.length() + b.half.length()) {
      a.apart.add(b);
      return false;
    }
    var hit = null, at = null, inverse = b.q.clone().invert();
    corners(a).forEach(function (p) {
      var found = inside(b, p, inverse);
      if (found && (!hit || found.depth > hit.depth)) { hit = found; at = p; }
    });
    if (!hit) { a.apart.add(b); return false; }
    /* what broke apart together starts inside one another: that is no blow */
    if (!a.apart.has(b)) return false;
    var n = hit.normal, ra = at.clone().sub(a.at), rb = at.clone().sub(b.at);
    var ma = massOf(a), mb = massOf(b), closing = -speedAt(a, ra).sub(speedAt(b, rb)).dot(n);
    a.at.addScaledVector(n, Math.min(hit.depth, MOST_OUT) * mb / (ma + mb));
    b.at.addScaledVector(n, -Math.min(hit.depth, MOST_OUT) * ma / (ma + mb));
    if (closing <= 0) return true;
    var j = closing * (1 + BOUNCE) / ((1 + solver.give(a, ra, n)) / ma + (1 + solver.give(b, rb, n)) / mb);
    solver.push(a, ra, n.clone().multiplyScalar(j / ma));
    solver.push(b, rb, n.clone().multiplyScalar(-j / mb));
    return true;
  }

  /* ---- a section and what still stands ---- */

  /* s: { part, at, q, half, points } of a wall or column, which does not
     yield: points of either in the other, as with a vehicle. The speed
     a closed on it with, or null when a does not touch it. */
  function standing(a, s, solver) {
    var out = s.q.clone().invert(), reach = a.half.length();
    var away = a.at.clone().sub(s.at).applyQuaternion(out);
    if (Math.abs(away.x) > s.half.x + reach || Math.abs(away.y) > s.half.y + reach ||
        Math.abs(away.z) > s.half.z + reach) { a.apart.add(s.part); return null; }
    var hit = null, at = null;
    function keep(found, p) {
      if (found && (!hit || found.depth > hit.depth)) { hit = found; at = p; }
    }
    corners(a).forEach(function (p) { keep(inside(s, p, out), p); });
    var inverse = a.q.clone().invert();
    s.points.forEach(function (p) {
      var found = inside(a, p, inverse);
      /* from the wall into the section is back along the way out of it */
      if (found) found.normal.negate();
      keep(found, p);
    });
    if (!hit) { a.apart.add(s.part); return null; }
    /* what broke off it starts inside it */
    if (!a.apart.has(s.part)) return null;
    var n = hit.normal, r = at.clone().sub(a.at), closing = -speedAt(a, r).dot(n);
    a.at.addScaledVector(n, Math.min(hit.depth, MOST_OUT));
    if (closing <= 0) return 0;
    solver.push(a, r, n.clone().multiplyScalar(closing * (1 + BOUNCE) / (1 + solver.give(a, r, n))));
    return closing;
  }

  /* J that b brings to what stops it at `speed` */
  function energy(b, speed) { return massOf(b) * speed * speed / 2; }

  /* ---- what has come to rest ---- */

  function cells(x, z, reach, use) {
    for (var i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
      for (var j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) use(i + ',' + j);
    }
  }

  function sleep(b) {
    b.spots = [];
    cells(b.at.x, b.at.z, b.half.length(), function (key) {
      if (!spots.has(key)) spots.set(key, new Set());
      spots.get(key).add(b);
      b.spots.push(key);
    });
    lying.add(b);
    if (!b.on) return;
    held.add(b);
    b.onAt = { x: b.car.x, z: b.car.z, heading: b.car.heading };
  }

  function forget(b) {
    (b.spots || []).forEach(function (key) {
      var set = spots.get(key);
      if (set && set.delete(b) && !set.size) spots.delete(key);
    });
    lying.delete(b);
    held.delete(b);
  }

  /* taken out of the scene since: repaired, or merged into a heap */
  function drawn(b) {
    if (b.object.parent) return true;
    forget(b);
    return false;
  }

  function left(b, cars) {
    var v = cars.find(function (car) { return car.mesh === b.on; });
    if (!v) return true;
    var turn = v.heading - b.onAt.heading;
    return Math.hypot(v.x - b.onAt.x, v.z - b.onAt.z) > SHIFT ||
      Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > TURN;
  }

  function moving(speed) { return speed > MOVING; }

  /* only what is held, and what lies where a car is on the move */
  function stirred(cars) {
    var found = new Set();
    held.forEach(function (b) { if (drawn(b) && left(b, cars)) found.add(b); });
    cars.forEach(function (v) {
      if (!moving(Math.hypot(v.vx, v.vz))) return;
      cells(v.x, v.z, Math.hypot(v.hx, v.hz), function (key) {
        (spots.get(key) || []).forEach(function (b) {
          if (!found.has(b) && drawn(b) && touching(b, v, v.x, v.z)) found.add(b);
        });
      });
    });
    return Array.from(found);
  }

  function over(b) {
    var found = new Set();
    (b.spots || []).forEach(function (key) {
      (spots.get(key) || []).forEach(function (o) {
        if (o !== b && o.at.y > b.at.y && drawn(o) &&
            Math.hypot(o.at.x - b.at.x, o.at.z - b.at.z) < o.half.length() + b.half.length()) found.add(o);
      });
    });
    return Array.from(found);
  }

  /* asked only when a building loses more of itself */
  function within(gone) {
    return Array.from(lying).filter(function (b) { return drawn(b) && gone(b.at.x, b.at.y, b.at.z); });
  }

  function clear() {
    spots.clear();
    lying.clear();
    held.clear();
  }

  return { vehicles: vehicles, carsNear: carsNear, piecesNear: piecesNear, vehicle: vehicle, piece: piece,
    standing: standing, energy: energy, moving: moving, sleep: sleep,
    watching: function () { return lying.size > 0; }, stirred: stirred, over: over, within: within,
    forget: forget, clear: clear };
})();
