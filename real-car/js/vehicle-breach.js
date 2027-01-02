/* Real Car — js/vehicle-breach.js: a fast car goes through a timber wall or
 * a shop window.
 *
 * The solids of a building that can be broken into (js/models/building-parts.js)
 * are its outer walls as drawn, not one box round it; one that already stops
 * cars by its own walls and posts (their userData.shell names it) keeps them
 * where they stand, less the holes. A car that brings more
 * energy against a wall than what is across its width holds, breaks that
 * stretch and drives on with what is left; anything less is stopped as by any
 * wall. The corners carry the building and stay. The holes add up, for car and
 * walker alike.
 *
 * RC.vehicleBreach.solids(o)       the car's boxes in place of obstacle o, or
 *                                  null when no car can break o
 * .strike(shell, hit, car, mass)   breaks the wall hit if the car can; returns
 *                                  the share of its speed it keeps, or null
 * .drive(car, mass)                once a step: furniture in its way. Returns
 *                                  the share of speed kept
 * .floorAt(x, z)                   floor height in a breached home, or null
 * .gaps(home)                      holes [{ x0, x1, z0, z1 }], home's frame
 * .clear(shell)                    every hole, or that one house's, closed */
window.RC = window.RC || {};
RC.vehicleBreach = (function () {
  'use strict';

  var LEAST = 4;          /* m/s against the wall before anything gives */
  var THICK = 0.25;       /* m, the outer wall */
  var CEILING = 2.6;      /* m above the floor */
  var holes = new Map();  /* shell -> gaps */
  var changes = 0;

  function homeOf(shell) {
    var list = RC.homes ? RC.homes.list : [];
    for (var i = 0; i < list.length; i++) if (list[i].shell === shell) return list[i];
    return null;
  }

  /* the building behind an obstacle, if any stretch of it can be broken */
  function breakable(obj) {
    var shell = obj && (obj.userData.shell || (obj.parent && obj.parent.isLOD ? obj.parent : obj));
    var body = shell && RC.buildingParts.register(shell);
    return body && body.faces.some(function (f) {
      return f.parts.some(function (p) { return RC.buildingParts.span(f, p.u0); });
    }) ? shell : null;
  }

  function sides(shell) { return RC.buildingParts.register(shell).faces; }

  function rect(side, u0, u1, d0, d1) {
    var lo = Math.min(d0, d1), hi = Math.max(d0, d1);
    return side.alongX ? { x0: u0, x1: u1, z0: lo, z1: hi, top: 3 } :
      { x0: lo, x1: hi, z0: u0, z1: u1, top: 3 };
  }

  function cut(boxes, gaps) {
    gaps.forEach(function (g) {
      var out = [];
      boxes.forEach(function (b) {
        if (b.x1 <= g.x0 || b.x0 >= g.x1 || b.z1 <= g.z0 || b.z0 >= g.z1) return out.push(b);
        function keep(x0, x1, z0, z1) {
          if (x1 - x0 > 0.001 && z1 - z0 > 0.001) out.push({ x0: x0, x1: x1, z0: z0, z1: z1, top: b.top, outer: b.outer });
        }
        keep(b.x0, g.x0, b.z0, b.z1);
        keep(g.x1, b.x1, b.z0, b.z1);
        keep(Math.max(b.x0, g.x0), Math.min(b.x1, g.x1), b.z0, g.z0);
        keep(Math.max(b.x0, g.x0), Math.min(b.x1, g.x1), g.z1, b.z1);
      });
      boxes = out;
    });
    return boxes;
  }

  function gaps(home) { return holes.get(home.shell) || []; }

  function holed(shell, boxes) {
    var down = RC.buildingDamage.openings(shell);
    return cut(boxes, (holes.get(shell) || []).concat(down ? down.holes : []));
  }

  /* one wall or post of a building, in the building's frame: they stand
     square to it */
  function piece(shell, o) {
    var at = shell.worldToLocal(new THREE.Vector3(o.x, 0, o.z));
    return { x0: at.x - o.hx, x1: at.x + o.hx, z0: at.z - o.hz, z1: at.z + o.hz, outer: true };
  }

  /* Outer walls and, once a hole lets the car in, what stands in the rooms.
     Furniture is not among them: it gives way (furniture-impact.js). */
  function boxes(shell) {
    var home = homeOf(shell), list = holes.get(shell);
    var out = sides(shell).map(function (s) {
      var wall = rect(s, s.from, s.to, s.plane, s.plane - s.out * THICK);
      wall.outer = true;
      return wall;
    });
    if (list && home && home.inside) {
      var loose = new Set();
      (home.inside.userData.pieces || []).forEach(function (p) {
        p.colliders.forEach(function (c) { loose.add(c); });
      });
      /* walls, stairs and the fireplace stand; what is low gives way */
      var tall = home.inside.userData.height - 0.1;
      out = out.concat(home.inside.userData.colliders.filter(function (c) {
        return !loose.has(c) && (c.stairs || c.solid || c.top >= tall);
      }), home.jambs);
    }
    return holed(shell, out);
  }

  function solids(o) {
    var shell = breakable(o.obj);
    if (!shell || o.porch) return null;
    var home = homeOf(shell), stamp = changes + ':' + RC.buildingDamage.version() + ':' +
      (home && home.inside ? home.inside.id : 0);
    var own = !!o.obj.userData.shell;     /* one of a building's own walls */
    if (!own) {
      /* a house of two boxes, or with levels, is replaced once */
      var first = shell.userData.breachFirst || (shell.userData.breachFirst = o);
      if (first !== o) return [];
    }
    if (o.breachStamp !== stamp) {
      o.breachStamp = stamp;
      var turn = shell.getWorldQuaternion(new THREE.Quaternion());
      var heading = new THREE.Euler().setFromQuaternion(turn, 'YXZ').y;
      shell.updateWorldMatrix(true, false);
      var whole = own && piece(shell, o);
      var left = own ? holed(shell, [whole]) : boxes(shell);
      /* untouched, it stays as it is */
      o.breached = own && left[0] === whole ? null : left.map(function (b) {
        var at = shell.localToWorld(new THREE.Vector3((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2));
        var hx = (b.x1 - b.x0) / 2, hz = (b.z1 - b.z0) / 2;
        return { x: at.x, z: at.z, cos: Math.cos(heading), sin: Math.sin(heading), hx: hx, hz: hz,
          /* what stops a car indoors is no blow on the house's frame */
          bound: Math.hypot(hx, hz) + 5, obj: o.obj, inner: !b.outer };
      });
    }
    return o.breached;
  }

  function covered(list, side, u0, u1) {
    var spans = list.filter(function (g) {
      var lo = side.alongX ? g.z0 : g.x0, hi = side.alongX ? g.z1 : g.x1;
      return lo < side.plane && hi > side.plane;
    }).map(function (g) {
      return side.alongX ? [g.x0, g.x1] : [g.z0, g.z1];
    }).sort(function (a, b) { return a[0] - b[0]; });
    var sum = 0, at = u0;
    spans.forEach(function (s) {
      var a = Math.max(at, s[0]), b = Math.min(u1, s[1]);
      if (b > a) { sum += b - a; at = b; }
    });
    return sum;
  }

  function strike(obj, hit, car, mass) {
    var shell = breakable(obj);
    if (!shell || RC.buildingDamage.fallen(shell)) return null;
    var speed = Math.hypot(car.vx, car.vz);
    if (speed < LEAST) return null;
    shell.updateWorldMatrix(true, false);
    var at = shell.worldToLocal(new THREE.Vector3(hit.x, 0, hit.z));
    var middle = shell.worldToLocal(new THREE.Vector3(car.x, 0, car.z));
    var turn = shell.getWorldQuaternion(new THREE.Quaternion()).invert();
    var v = new THREE.Vector3(car.vx, 0, car.vz).applyQuaternion(turn);
    var side = null, near = 1.2, into = 0;
    sides(shell).forEach(function (s) {
      var u = s.alongX ? at.x : at.z, d = s.alongX ? at.z : at.x;
      var from = ((s.alongX ? middle.z : middle.x) - s.plane) * s.out >= 0 ? 1 : -1;
      var toward = -from * s.out * (s.alongX ? v.z : v.x);
      var far = Math.hypot(Math.max(s.from - u, 0, u - s.to), d - s.plane);
      if (toward >= LEAST && far < near) { near = far; side = s; into = toward; }
    });
    if (!side) return null;
    /* the strip the body sweeps, where it meets the wall */
    var forward = new THREE.Vector3(-Math.sin(car.heading), 0, -Math.cos(car.heading)).applyQuaternion(turn);
    var along = Math.abs(forward.x * v.x + forward.z * v.z) / speed;
    var half = (car.hx * along + car.hz * Math.sqrt(Math.max(0, 1 - along * along))) * speed / into + 0.15;
    var drift = (side.alongX ? v.x : v.z) / into;
    var ahead = Math.abs((side.alongX ? middle.z : middle.x) - side.plane);
    var u = (side.alongX ? middle.x : middle.z) + drift * ahead;
    /* the parts end at the corner posts, which carry the building and stay */
    var first = side.parts[0], last = side.parts[side.parts.length - 1];
    if (!first) return null;
    var span = RC.buildingParts.span(side, Math.max(first.u0, Math.min(last.u1, u)));
    if (!span) return null;
    var u0 = Math.max(span.from, u - half);
    var u1 = Math.min(span.to, u + half);
    var list = holes.get(shell) || [];
    var fresh = u1 - u0 - covered(list, side, u0, u1);
    if (!(fresh > 0.04)) return null;
    var energy = 0.5 * mass * into * into, cost = span.holds * fresh;
    if (energy <= cost) return null;
    api.open(shell, [side.alongX ? 1 : 0, u0, u1, side.plane,
      hit.x, hit.z, hit.nx, hit.nz, car.vx, car.vz]);
    return Math.sqrt(1 - cost / (0.5 * mass * speed * speed));
  }

  /* The hole itself, as numbers another machine can do the same with:
     [alongX, from, to, plane, contact x, z, nx, nz, speed x, z]. False when
     the house has that one already. */
  function open(shell, d) {
    var side = { alongX: d[0] === 1 }, plane = d[3];
    var hole = rect(side, d[1], d[2], plane - 0.45, plane + 0.45);
    var list = holes.get(shell) || [];
    if (list.some(function (g) {
      return g.x0 === hole.x0 && g.x1 === hole.x1 && g.z0 === hole.z0 && g.z1 === hole.z1;
    })) return false;
    list.push(hole);
    holes.set(shell, list);
    changes++;
    RC.buildingDamage.breach(shell, rect(side, d[1], d[2], plane - 0.3, plane + 0.3),
      { x: d[4], z: d[5], nx: d[6], nz: d[7] }, { x: d[8], z: d[9] });
    return true;
  }

  function inside(shell, x, z) {
    var at = shell.worldToLocal(new THREE.Vector3(x, 0, z)), size = shell.userData.size;
    if (Math.abs(at.x) > size.x || Math.abs(at.z) > size.z) return false;
    var line = shell.userData.plan.outline, odd = false;
    for (var i = 0, j = line.length - 1; i < line.length; j = i++) {
      var a = line[i], b = line[j];
      if ((a[1] > at.z) !== (b[1] > at.z) &&
          at.x < a[0] + (at.z - a[1]) / (b[1] - a[1]) * (b[0] - a[0])) odd = !odd;
    }
    return odd;
  }

  function floorAt(x, z) {
    var found = null;
    holes.forEach(function (list, shell) {
      if (found === null && inside(shell, x, z)) found = shell.position.y + (shell.userData.floorY || 0);
    });
    return found;
  }

  /* For the driving camera, the car being in a breached home: the ceiling,
     and how far (dx, dz, a unit step) runs before an outer wall, holes or
     not, at most far. Null outdoors. */
  function room(pos, dx, dz, far) {
    var found = null;
    holes.forEach(function (list, shell) {
      if (found || !inside(shell, pos.x, pos.z)) return;
      var clear = 0;
      while (clear < far && inside(shell, pos.x + dx * (clear + 0.3), pos.z + dz * (clear + 0.3))) clear += 0.1;
      found = { clear: Math.min(clear, far), ceiling: shell.position.y + (shell.userData.floorY || 0) + CEILING };
    });
    return found;
  }

  function drive(car, mass) {
    var kept = 1;
    if (!RC.furnitureImpact) return kept;
    var energy = 0.5 * mass * (car.vx * car.vx + car.vz * car.vz);
    if (!energy) return kept;
    holes.forEach(function (list, shell) {
      var home = homeOf(shell);
      if (!home || !home.inside || Math.hypot(car.x - shell.position.x, car.z - shell.position.z) > 14) return;
      var took = RC.furnitureImpact.strike(home, car, { x: car.vx, z: car.vz }, mass);
      if (took) kept *= Math.sqrt(Math.max(0, 1 - took / energy));
    });
    return kept;
  }

  var api = { open: open, solids: solids, strike: strike, drive: drive, floorAt: floorAt, room: room, gaps: gaps,
    breached: function (shell) { return holes.has(shell); },
    /* one house, or all of them */
    clear: function (only) {
      if (only) holes.delete(only);
      else holes.clear();
      RC.buildingParts.mend(only);
      changes++;
    } };
  return api;
})();
