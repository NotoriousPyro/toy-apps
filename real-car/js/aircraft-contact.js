/* Real Car — a helicopter and the vehicles it touches push on each other.
 *
 * A parked, empty helicopter stays the solid it was. One that is flown, by
 * him or by a friend, is no wall: its skids, belly, sides and boom meet the
 * roofs, bonnets and flanks of cars, and both give way by their masses.
 *
 * RC.aircraftContact = {
 *   press(craft, keys, dt)  his own helicopter, from js/flight.js after it
 *                           has moved: { resting, crash } or null
 *   others(dt)              a friend's helicopter on the car he drives
 *   settle(dt)              springs of the loaded cars, after traffic
 *   live(mesh)              true while these rules, not a wall, apply
 *   solve(heli, car)        where two poses touch (no side effects); the
 *                           heli's quaternion q, if given, tilts it
 *   weigh(car, load, support, impact), take(car, touch)
 *                           springs, and damage, of a contact that was
 *                           resolved on a friend's machine
 *   unload(mesh)            the body back where its owner put it
 *   touches                 this frame's contacts, for damage and friends:
 *                           { vehicle, craft, x, y, z, load (N),
 *                             severity (m/s they met at), side }
 * } */
window.RC = window.RC || {};
RC.aircraftContact = (function () {
  'use strict';

  var G = 9.81, HELI = 1800;
  var GRIP = 0.8;            /* skid on paint */
  var SAG = 0.14;            /* m a car gives under its own weight again */
  var HARD = -4.5, RAM = 14; /* m/s down, and closing, that wreck it */
  var PRESS = { down: 1, hold: 0.6 };

  /* What of the helicopter can touch, in its own frame (nose is -z). */
  var POINTS = [];
  [-1.05, 1.05].forEach(function (x) {
    [-1.8, -0.9, 0, 0.7, 1.3].forEach(function (z) { POINTS.push([x, 0.06, z]); });
  });
  /* the bowed cross tubes between the skids: what meets a narrow roof */
  [-1.05, 0.65].forEach(function (z) {
    [-0.92, -0.55, 0, 0.55, 0.92].forEach(function (x) {
      POINTS.push([x, Math.abs(x) > 0.8 ? 0.36 : 0.56, z]);
    });
  });
  [-2.2, -1.2, 0, 1].forEach(function (z) { POINTS.push([0, 0.6, z]); });
  [-0.85, 0.85].forEach(function (x) {
    [-1.5, -0.5, 0.5].forEach(function (z) { POINTS.push([x, 1.2, z]); });
  });
  [[0, 0.75, -2.55], [0, 1.2, 2.4], [0, 1.25, 3.5], [0, 1.25, 4.6], [0, 1.25, 5.8]]
    .forEach(function (p) { POINTS.push(p); });

  /* The roof line of a vehicle: a car's roof is narrower than its body and
     its bonnet and boot lower, vans and lorries are tall all over. lz is
     along it, the nose at negative. */
  function topAt(car, lx, lz) {
    if (car.height >= 2) return car.height;
    var roof = lz > -0.14 * car.hz * 2 && lz < 0.26 * car.hz * 2 && Math.abs(lx) < car.hx * 0.76;
    return roof ? car.height : car.height * 0.64;
  }

  /* the point p of the helicopter turned by the quaternion q */
  function turned(p, q) {
    var tx = 2 * (q.y * p[2] - q.z * p[1]), ty = 2 * (q.z * p[0] - q.x * p[2]),
      tz = 2 * (q.x * p[1] - q.y * p[0]);
    return [p[0] + q.w * tx + q.y * tz - q.z * ty, p[1] + q.w * ty + q.z * tx - q.x * tz,
      p[2] + q.w * tz + q.x * ty - q.y * tx];
  }

  /* heli: { x, y, z, yaw, q }, car: { x, y, z, heading, hx, hz, height }.
     null, or { lift (m up to clear the top), support: { x, z } in the
     car's frame, side: { nx, nz, depth, high }, x, y, z } */
  function solve(heli, car) {
    var hc = Math.cos(heli.yaw), hs = Math.sin(heli.yaw);
    var cc = Math.cos(car.heading), cs = Math.sin(car.heading);
    var lift = 0, side = null, high = false, n = 0, sx = 0, sz = 0, at = null;
    for (var i = 0; i < POINTS.length; i++) {
      var p = POINTS[i];
      var wx, wz;
      if (heli.q) {
        p = turned(p, heli.q);
        wx = heli.x + p[0];
        wz = heli.z + p[2];
      } else {
        wx = heli.x + p[0] * hc + p[2] * hs;
        wz = heli.z - p[0] * hs + p[2] * hc;
      }
      var h = heli.y + p[1] - car.y;
      var dx = wx - car.x, dz = wz - car.z;
      var lx = dx * cc - dz * cs, lz = dx * cs + dz * cc;
      var inX = car.hx - Math.abs(lx), inZ = car.hz - Math.abs(lz);
      if (inX <= 0 || inZ <= 0) continue;
      var down = topAt(car, lx, lz) - h;
      if (down <= -0.03 || h < -0.3) continue;
      var out = Math.min(inX, inZ);
      at = at || { x: wx, y: car.y + h, z: wz };
      /* come from above, unless it is much nearer to leaving by a side */
      if (down < 0.4 || down <= out) {
        lift = Math.max(lift, down);
        n++;
        sx += lx;
        sz += lz;
        continue;
      }
      /* any part of him that meets it high up can take it over */
      if (h > car.height * 0.5) high = true;
      if (!side || out > side.depth) {
        var alongX = inX < inZ, sign = (alongX ? lx : lz) < 0 ? -1 : 1;
        side = {
          nx: (alongX ? cc : cs) * sign, nz: (alongX ? -cs : cc) * sign,
          depth: out, flank: alongX
        };
        at = { x: wx, y: car.y + h, z: wz };
      }
    }
    if (!n && !side) return null;
    if (side) side.high = high;
    return { lift: lift, support: n ? { x: sx / n, z: sz / n } : null, side: side,
      x: at.x, y: at.y, z: at.z };
  }

  /* ---- the cars' springs ---- */

  var sprung = new Map();

  function spring(mesh) {
    var s = sprung.get(mesh);
    if (!s) {
      sprung.set(mesh, s = { sag: 0, v: 0, roll: 0, rv: 0, pitch: 0, pv: 0,
        want: 0, wantRoll: 0, wantPitch: 0, put: null });
    }
    return s;
  }

  function weigh(car, load, support, impact) {
    var s = spring(car.mesh), share = Math.min(1, load / (car.mass * G));
    s.want = Math.max(s.want, SAG * share);
    /* the corner under the load gives the most */
    s.wantRoll = -0.06 * share * Math.max(-1, Math.min(1, support.x / car.hx));
    s.wantPitch = 0.035 * share * Math.max(-1, Math.min(1, support.z / car.hz));
    s.v += Math.min(4, impact) * 0.22;
  }

  /* Puts the body on its springs, on top of whatever pose the vehicle's
     owner gave it; the wheels stay on the road. */
  function pose(mesh, s, sag, roll, pitch) {
    var p = mesh.position, r = mesh.rotation, put = s.put;
    /* each by itself: the owner may set the height and leave the tilt */
    if (put) {
      if (p.y === put.y) p.y += put.sag;
      if (r.x === put.rx) r.x -= put.pitch;
      if (r.z === put.rz) r.z -= put.roll;
    }
    (mesh.userData.wheels || []).forEach(function (w) {
      var node = w.node || w;
      if (!node.position) return;
      if (node.userData && node.userData.sprung && node.position.y === node.userData.sprung.y) {
        node.position.y -= node.userData.sprung.by;
      }
      node.position.y += sag;
      if (node.userData) node.userData.sprung = { y: node.position.y, by: sag };
    });
    p.y -= sag;
    r.x += pitch;
    r.z += roll;
    s.put = { y: p.y, rx: r.x, rz: r.z, sag: sag, roll: roll, pitch: pitch };
  }

  function unload(mesh) {
    var s = sprung.get(mesh);
    if (s && s.put) {
      pose(mesh, s, 0, 0, 0);
      s.put = null;
    }
  }

  /* a contact resolved on a friend's machine, as it acts on the car here */
  function take(car, t) {
    if (t.support) weigh(car, t.load, t.support, t.severity);
    if (t.side && t.way) {
      tip(car, { nx: t.way.x, nz: t.way.z, flank: t.flank, high: t.high }, t.severity);
    }
    if (RC.roofCrush) RC.roofCrush.touch(t);
  }

  function settle(dt) {
    if (!(dt > 0)) return;
    if (RC.lanAircraftContact) RC.lanAircraftContact.settle(dt);
    if (RC.roofCrush) RC.roofCrush.update(dt);
    var steps = Math.ceil(dt * 120), h = dt / steps;
    sprung.forEach(function (s, mesh) {
      for (var i = 0; i < steps; i++) {
        s.v += ((s.want - s.sag) * 90 - s.v * 7) * h;
        s.rv += ((s.wantRoll - s.roll) * 90 - s.rv * 7) * h;
        s.pv += ((s.wantPitch - s.pitch) * 90 - s.pv * 7) * h;
        s.sag = Math.max(-0.06, Math.min(0.2, s.sag + s.v * h));
        s.roll += s.rv * h;
        s.pitch += s.pv * h;
      }
      /* a car on its side has no springs to show */
      var over = RC.vehicleRoll && RC.vehicleRoll.lie && mesh.userData.size &&
        Math.abs(mesh.rotation.z) > 0.6;
      var still = !s.want && Math.abs(s.sag) + Math.abs(s.roll) + Math.abs(s.pitch) < 0.002 &&
        Math.abs(s.v) + Math.abs(s.rv) + Math.abs(s.pv) < 0.02;
      if (over || still || !mesh.parent) {
        if (!over) pose(mesh, s, 0, 0, 0);
        sprung.delete(mesh);
        return;
      }
      pose(mesh, s, s.sag, s.roll, s.pitch);
      s.want = s.wantRoll = s.wantPitch = 0;
    });
  }

  /* ---- who is flying ---- */

  var seen = new Map();      /* helicopter mesh -> where it was, and when it moved */
  var clock = 0;
  var api = { press: press, others: others, settle: settle, live: live, solve: solve,
    weigh: weigh, take: take, unload: unload, touches: [] };

  function live(mesh) {
    if (!mesh || mesh.name !== 'helicopter') return false;
    var flying = RC.flight && RC.flight.craft;
    if (flying && flying.mesh === mesh) return true;
    var s = seen.get(mesh);
    return !!s && clock - s.moved < 1;
  }

  function heliPose(mesh) {
    return { x: mesh.position.x, y: mesh.position.y, z: mesh.position.z, yaw: mesh.rotation.y,
      q: mesh.quaternion };
  }

  function near(mesh, car) {
    return Math.abs(mesh.position.x - car.x) < 10 && Math.abs(mesh.position.z - car.z) < 10 &&
      mesh.position.y - car.y < car.height + 0.1 && car.mesh.visible && !toppled(car.mesh);
  }

  function toppled(mesh) { return Math.abs(mesh.rotation.z) > 0.6; }

  /* A side blow: both are shoved apart by their masses. Returns the speed
     they met at and what each gains. */
  function bump(side, hv, car) {
    var closing = -((hv.x - car.vx) * side.nx + (hv.z - car.vz) * side.nz);
    if (closing <= 0) return null;
    var j = 1.15 * closing / (1 / HELI + 1 / car.mass);
    return { closing: closing, hx: side.nx * j / HELI, hz: side.nz * j / HELI,
      cx: -side.nx * j / car.mass, cz: -side.nz * j / car.mass };
  }

  /* a hard blow high on a tall vehicle's flank takes it over */
  function tip(car, side, closing) {
    /* the heavier it is, the faster he has to meet it: a lorry weighs
       several times what the helicopter does */
    var least = Math.max(4, Math.sqrt(2 * car.mass * G * 0.45 / HELI));
    /* a friend's car is his to take over */
    if (car.mesh.userData && car.mesh.userData.lanGhost) return;
    if (!side.flank || !side.high || car.height < 1.9 || closing < least || !RC.vehicleRoll) return;
    var right = side.nx * Math.cos(car.heading) - side.nz * Math.sin(car.heading);
    if (RC.vehicleRoll.topple(car.mesh, right > 0 ? -1 : 1) && RC.car.health && !car.own) {
      RC.car.health.damage(car.mesh, 10000);
    }
  }

  function note(car, craft, hit, load, severity, dt, push) {
    var touch = { vehicle: car.mesh, craft: craft, x: hit.x, y: hit.y, z: hit.z,
      load: load, severity: severity, side: !!hit.side, dt: dt, push: push,
      flank: !!hit.side && hit.side.flank, high: !!hit.side && hit.side.high,
      mass: car.mass, support: hit.support, way: hit.side && { x: hit.side.nx, z: hit.side.nz } };
    api.touches.push(touch);
    /* at once: the blow that wrecks him ends the frame before settle() */
    if (RC.roofCrush) RC.roofCrush.touch(touch);
  }

  /* A friend's car is drawn here in the steps its words arrive in, and no
     speed worked out from those holds him on it: what rests there is carried
     with the copy, and his drift counts from it. Its driver says how hard it
     brakes or turns; that drags him along the roof, as far as the skids let. */
  function ghost(mesh) { return !!(mesh.userData && mesh.userData.lanGhost); }

  function carried(c, cars, keys, dt) {
    var on = c.on, car = on && cars.find(function (v) { return v.mesh === on.mesh; });
    if (!car) return;
    var p = c.mesh.position, dx = p.x - on.x, dz = p.z - on.z;
    var turn = car.heading - on.heading, cos = Math.cos(turn), sin = Math.sin(turn);
    p.x = car.x + dx * cos + dz * sin;
    p.z = car.z - dx * sin + dz * cos;
    car.drawn = { x: car.vx, z: car.vz };
    car.vx = car.vz = 0;
    var pull = !keys.up && RC.lanAircraftContact && RC.lanAircraftContact.pull(car.mesh);
    if (pull) {
      c.driftX -= pull.x * dt;
      c.driftZ -= pull.z * dt;
    }
    on.x = car.x;
    on.z = car.z;
  }

  function press(c, keys, dt) {
    if (c.kind !== 'heli' || !(dt > 0) || !RC.car.contactVehicles) return null;
    var mesh = c.mesh, p = mesh.position, result = null;
    var share = keys.up ? 0 : keys.down ? PRESS.down : PRESS.hold;
    var cars = RC.car.contactVehicles();
    api.touches.length = 0;
    /* set down on a car, its weight keeps it there over every bump */
    c.seated = Math.max(0, (c.seated || 0) - dt);
    var friend = c.on && ghost(c.on.mesh) ? c.on : null;
    if (!c.seated) c.on = null;
    if (friend && !c.on) {          /* off it again, at the speed it had */
      c.driftX += friend.vx;
      c.driftZ += friend.vz;
    } else if (friend) carried(c, cars, keys, dt);
    if (c.seated && !keys.up && c.climb > -0.6) { c.climb = -0.6; p.y -= 0.6 * dt; }
    for (var i = 0; i < cars.length; i++) {
      var car = cars[i];
      if (!near(mesh, car)) continue;
      /* a loaded car has sunk on its springs, and he with it */
      var give = sprung.get(car.mesh);
      if (give) car.y -= give.sag;
      mesh.rotation.y = c.yaw;
      var hit = solve(heliPose(mesh), car);
      if (!hit) continue;
      result = result || { resting: false, crash: false };
      var hv = {
        x: -Math.sin(c.yaw) * c.speed + c.driftX + (c.slideX || 0),
        z: -Math.cos(c.yaw) * c.speed + c.driftZ + (c.slideZ || 0)
      };
      var dvx = 0, dvz = 0, cvx = 0, cvz = 0, load = 0, severity = 0;
      if (hit.side) {
        p.x += hit.side.nx * Math.min(hit.side.depth, 0.4);
        p.z += hit.side.nz * Math.min(hit.side.depth, 0.4);
        var b = bump(hit.side, hv, car);
        if (b) {
          severity = b.closing;
          if (b.closing > RAM) result.crash = true;
          dvx += b.hx; dvz += b.hz; cvx += b.cx; cvz += b.cz;
          var across = hit.side.nx * Math.cos(c.yaw) - hit.side.nz * Math.sin(c.yaw);
          c.roll -= across * Math.min(0.2, b.closing * 0.04);
          tip(car, hit.side, b.closing);
        }
      }
      if (hit.support) {
        var speeds = car.drawn || { x: car.vx, z: car.vz };
        if (ghost(car.mesh) && !(c.on && c.on.mesh === car.mesh)) {
          c.driftX -= car.vx; c.driftZ -= car.vz;
          hv.x -= car.vx; hv.z -= car.vz;
          car.vx = car.vz = 0;
        }
        var sink = Math.max(0, -c.climb);
        if (c.climb < HARD) result.crash = true;
        severity = Math.max(severity, sink);
        p.y += hit.lift;
        result.resting = true;
        if (!keys.up) c.seated = 0.3;
        if (c.climb < 0) c.climb = 0;
        load = HELI * G * share;
        /* the skids drag each to the other's speed, as hard as they press */
        var rx = car.vx - hv.x, rz = car.vz - hv.z, rel = Math.hypot(rx, rz);
        var most = GRIP * G * share * dt;
        /* weight beyond the edge: the skids hardly grip there */
        var cos = Math.cos(car.heading), sin = Math.sin(car.heading);
        var off = (p.x - car.x) * cos - (p.z - car.z) * sin;
        var over = share && Math.abs(off) > car.hx * 0.85;
        if (over) most *= 0.25;
        var take = rel > 0 ? Math.min(rel, most) / rel : 0;
        dvx += rx * take; dvz += rz * take;
        cvx -= rx * take * HELI / car.mass; cvz -= rz * take * HELI / car.mass;
        /* it turns with the roof it stands on */
        var was = c.on;
        if (share && was && was.mesh === car.mesh) {
          c.yaw += Math.atan2(Math.sin(car.heading - was.heading), Math.cos(car.heading - was.heading));
        }
        c.on = { mesh: car.mesh, heading: car.heading, x: car.x, z: car.z,
          vx: speeds.x, vz: speeds.z };
        weigh(car, load, hit.support, sink);
        /* it tips that way, no further than this, and slides off */
        if (over) {
          var way = off > 0 ? 1 : -1;
          dvx += cos * way * 3.5 * dt; dvz -= sin * way * 3.5 * dt;
          var lean = cos * way * Math.cos(c.yaw) + sin * way * Math.sin(c.yaw);
          if (-c.roll * lean < 0.3) c.roll -= lean * 0.9 * dt;
        }
      }
      c.driftX += dvx;
      c.driftZ += dvz;
      if (cvx || cvz) RC.car.contactPush(car, cvx, cvz);
      note(car, mesh, hit, load, severity, dt, { x: cvx, z: cvz });
    }
    return result;
  }

  /* The other helicopters: note which move, and let one that a friend flies
     push on the car he drives. Its own pilot's machine moves it. */
  function others(dt) {
    if (!(dt > 0)) return;
    clock += dt;
    var crafts = RC.flight && RC.flight.crafts ? RC.flight.crafts() : [];
    var flying = RC.flight && RC.flight.craft;
    crafts.forEach(function (c) {
      if (c.kind !== 'heli' || c === flying) return;
      var p = c.mesh.position, s = seen.get(c.mesh);
      /* in a LAN game its pilot's machine says what it touches (lan/) */
      var theirs = !!(c.remote && RC.lanAircraftContact);
      if (s && theirs && c.lanOn) s.moved = clock;
      if (!s) {
        seen.set(c.mesh, { x: p.x, y: p.y, z: p.z, moved: -9, vx: 0, vy: 0, vz: 0 });
        return;
      }
      if (Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) > 0.002) s.moved = clock;
      s.vx = (p.x - s.x) / dt; s.vy = (p.y - s.y) / dt; s.vz = (p.z - s.z) / dt;
      s.x = p.x; s.y = p.y; s.z = p.z;
      if (theirs || !live(c.mesh) || Math.hypot(s.vx, s.vz) > 90) return;
      RC.car.contactVehicles().forEach(function (car) {
        if (!car.own || !near(c.mesh, car)) return;
        var hit = solve(heliPose(c.mesh), car);
        if (!hit) return;
        var load = 0, severity = 0;
        if (hit.side) {
          var b = bump(hit.side, { x: s.vx, z: s.vz }, car);
          if (b) {
            severity = b.closing;
            RC.car.contactPush(car, b.cx, b.cz);
            tip(car, hit.side, b.closing);
          }
        }
        if (hit.support) {
          load = HELI * G * PRESS.hold;
          var rx = s.vx - car.vx, rz = s.vz - car.vz, rel = Math.hypot(rx, rz);
          var take = rel > 0 ? Math.min(rel, GRIP * G * PRESS.hold * HELI / car.mass * dt) / rel : 0;
          RC.car.contactPush(car, rx * take, rz * take);
          severity = Math.max(severity, -s.vy);
          weigh(car, load, hit.support, Math.max(0, -s.vy));
        }
        note(car, c.mesh, hit, load, severity, dt);
      });
    });
  }

  return api;
})();
