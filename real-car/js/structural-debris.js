/* Real Car — js/structural-debris.js: what has broken off a building falls as
 * a solid thing: it turns about what it hits first, lies on the ground, the
 * floors still standing, cars and the pieces already down, and then sleeps.
 * What lies too high to climb stops cars and feet just there.
 *
 * RC.structuralDebris = {
 *   body(object, o) -> body   object falls from where it is. o: { v, w } its
 *                             speed and turning, { floor(x, z, y) } the height
 *                             of what is under a point (default: the ground);
 *                             up: which of its own ways a sheet ends facing
 *   step(dt)                  moves all that is awake, once a frame
 *   settle(body, key)         key: the building it came from
 *   unsettle(key, gone)       the piles of it where gone(x, y, z) have lost
 *                             what they lay on: nothing rests there now
 *   block(key, objects, groundY)  what of these stands too high to climb
 *   blockers(key)             [{ x0, x1, z0, z1, top }] in the world
 *   near(x, z, reach)         the same, of every building, round a point
 *   clear(key)                forgets one building's; without key, all
 * } */
window.RC = window.RC || {};
RC.structuralDebris = (function () {
  'use strict';

  var G = 9.81, TICK = 1 / 90;
  var MOST_TICKS = 24;          /* a frame: a slow machine falls no slower */
  var LONGEST = 5;              /* s, then it lies where it has got to */
  var BOUNCE = 0.18, GRIP = 0.7;
  var TIP = 14;                 /* rad/s2 that lays a standing sheet down */
  var CLIMB = 0.65;             /* m: as building-damage.js */
  var CELL = 0.4;               /* m, fineness of the piles and what they block */

  var awake = [];
  var piles = new Map();        /* cell -> top of what lies there */
  var blocked = new Map();      /* building -> rectangles */
  var owners = new Map();       /* building -> its cells of piles */
  var version = 0;

  function ground(x, z) {
    return RC.car && RC.car.groundHeight ? RC.car.groundHeight(x, z) : 0;
  }

  function cellKey(x, z) { return Math.floor(x / CELL) + ',' + Math.floor(z / CELL); }

  /* the box of what is drawn, in the object's own frame turned by `turn`:
     a slope boxed square to its building would be thick and mostly air */
  function boxOf(object, turn) {
    var box = new THREE.Box3(), v = new THREE.Vector3();
    (object.isMesh ? [object] : object.children).forEach(function (m) {
      if (!m.geometry) return;
      if (m !== object && m.matrixAutoUpdate) m.updateMatrix();
      var pos = m.geometry.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        if (m !== object) v.applyMatrix4(m.matrix);
        box.expandByPoint(v.applyQuaternion(turn));
      }
    });
    if (box.isEmpty()) box.set(new THREE.Vector3(-0.1, -0.1, -0.1), new THREE.Vector3(0.1, 0.1, 0.1));
    return box;
  }

  /* for each way out, the drawn corner that reaches furthest that way */
  function outermost(object, turn, middle, ways) {
    var best = ways.map(function () { return { far: -Infinity, at: null }; }), v = new THREE.Vector3();
    (object.isMesh ? [object] : object.children).forEach(function (m) {
      if (!m.geometry) return;
      var pos = m.geometry.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        if (m !== object) v.applyMatrix4(m.matrix);
        v.applyQuaternion(turn).sub(middle);
        for (var n = 0; n < ways.length; n++) {
          var far = ways[n].dot(v);
          if (far > best[n].far) { best[n].far = far; best[n].at = v.clone(); }
        }
      }
    });
    return best[0].at ? best.map(function (w) { return w.at; }) : ways;
  }

  function body(object, o) {
    o = o || {};
    /* the body's own frame: a sheet's with its outer side along y */
    var turn = new THREE.Quaternion();
    if (o.up) turn.setFromUnitVectors(o.up, new THREE.Vector3(0, 1, 0));
    var q = object.quaternion.clone().multiply(turn.clone().invert());
    var box = boxOf(object, turn), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    half.set(Math.max(half.x, 0.03), Math.max(half.y, 0.03), Math.max(half.z, 0.03));
    var middle = box.getCenter(new THREE.Vector3());
    var b = {
      object: object, half: half, middle: middle, turn: turn, q: q,
      at: middle.clone().applyQuaternion(q).add(object.position),
      v: o.v ? o.v.clone() : new THREE.Vector3(),
      w: o.w ? o.w.clone() : new THREE.Vector3(),
      /* per unit of mass, about its own axes */
      inertia: new THREE.Vector3((half.y * half.y + half.z * half.z) / 3,
        (half.x * half.x + half.z * half.z) / 3, (half.x * half.x + half.y * half.y) / 3),
      floor: o.floor || ground, points: [], age: 0, still: 0, asleep: false, hit: 0, owed: 0
    };
    /* a sheet does not stand on its edge: it tips over, outer side up */
    var size = [half.x, half.y, half.z], thin = size.indexOf(Math.min.apply(null, size));
    if (size[thin] < 0.35 * size.slice().sort(function (p, q) { return p - q; })[1]) {
      b.up = new THREE.Vector3().setComponent(thin, 1);
      /* a side given that is not across the sheet says nothing of it */
      if (!(o.up && thin === 1) && b.up.clone().applyQuaternion(q).y < 0) b.up.negate();
    }
    /* corners, and the middles of edges and faces: a long piece must not
       straddle a car or a pile between its ends */
    for (var i = -1; i <= 1; i++) {
      for (var j = -1; j <= 1; j += 2) {
        for (var k = -1; k <= 1; k++) b.points.push(new THREE.Vector3(i * half.x, j * half.y, k * half.z));
      }
    }
    /* a bundle of boards and slopes is mostly air in its box: it lands on
       what it is made of */
    if (!b.up) b.points = outermost(object, turn, middle, b.points);
    awake.push(b);
    return b;
  }

  function support(b, p) {
    var under = b.floor(p.x, p.z, b.at.y);
    var pile = piles.get(cellKey(p.x, p.z));
    /* only what is under its middle: nothing is thrown up onto a pile */
    return pile !== undefined && pile > under && pile < b.at.y + 0.1 ? pile : under;
  }

  var r = null, vel = null, arm = null, tmp = null, inverse = null, spin = null;
  var UP = null;

  /* the turning that an impulse j at r gives, in the world */
  function turned(b, rr, j, out) {
    out.crossVectors(rr, j);
    inverse.copy(b.q).invert();
    out.applyQuaternion(inverse);
    out.x /= b.inertia.x;
    out.y /= b.inertia.y;
    out.z /= b.inertia.z;
    return out.applyQuaternion(b.q);
  }

  /* one push at r along dir that changes the speed there by `want` */
  function push(b, rr, dir, want) {
    var give = turned(b, rr, dir, tmp).cross(rr).dot(dir);
    var j = want / (1 + Math.max(0, give));
    arm.copy(dir).multiplyScalar(j);
    b.v.add(arm);
    b.w.add(turned(b, rr, arm, tmp));
    return j;
  }

  function tick(b, dt) {
    b.v.y -= G * dt;
    b.at.addScaledVector(b.v, dt);
    var rate = b.w.length();
    if (rate > 1e-6) b.q.premultiply(spin.setFromAxisAngle(tmp.copy(b.w).divideScalar(rate), rate * dt)).normalize();
    var deepest = 0, touching = 0;
    for (var i = 0; i < b.points.length; i++) {
      r.copy(b.points[i]).applyQuaternion(b.q);
      var p = vel.copy(b.at).add(r), depth = support(b, p) - p.y;
      if (depth <= 0) continue;
      touching++;
      deepest = Math.max(deepest, depth);
      vel.crossVectors(b.w, r).add(b.v);
      if (vel.y >= 0) continue;
      b.hit = Math.max(b.hit, -vel.y);
      var j = push(b, r, UP, -vel.y * (vel.y < -2 ? 1 + BOUNCE : 1));
      vel.crossVectors(b.w, r).add(b.v).setY(0);
      var slide = vel.length();
      if (slide > 1e-4) push(b, r, vel.divideScalar(-slide).clone(), Math.min(slide, GRIP * Math.abs(j)));
    }
    b.at.y += Math.min(deepest, 0.12) * 0.6;
    var tipped = false;
    if (b.up && touching) {
      var n = vel.copy(b.up).applyQuaternion(b.q), lean = Math.acos(Math.min(1, Math.max(-1, n.y)));
      tipped = lean > 0.6;
      if (lean > 0.05) {
        tmp.crossVectors(n, UP);
        if (tmp.lengthSq() < 1e-6) tmp.set(1, 0, 0);
        b.w.addScaledVector(tmp.normalize(), TIP * Math.min(1, lean) * dt);
      }
    }
    if (touching) {
      b.v.multiplyScalar(1 - 0.8 * dt);
      b.w.multiplyScalar(1 - 2.5 * dt);
    }
    b.age += dt;
    b.still = touching && !tipped && b.v.lengthSq() < 0.09 && b.w.lengthSq() < 0.16 ? b.still + dt : 0;
    /* one still in the air is not laid down there: it falls on */
    if (b.still > 0.3 || b.age > LONGEST && (touching || b.age > 3 * LONGEST)) rest(b);
  }

  /* neither hanging over what it lies on nor sunk in it */
  function rest(b) {
    var gap = Infinity, gaps = b.points.map(function (point) {
      var p = vel.copy(point).applyQuaternion(b.q).add(b.at), over = p.y - support(b, p);
      gap = Math.min(gap, over);
      return { over: over, aside: Math.hypot(p.x - b.at.x, p.z - b.at.z) };
    });
    /* held only far out to one side of its middle, it cannot have stopped
       there: it comes down flat on what is under the middle */
    /* and a sheet does not stand on its edge */
    var stood = b.up && Math.abs(vel.copy(b.up).applyQuaternion(b.q).y) < 0.75;
    if (stood || gaps.every(function (g) { return g.over - gap > 0.15 || g.aside > 0.8; })) {
      var h = b.half, thin = h.x < h.y && h.x < h.z ? 0 : h.y < h.z ? 1 : 2;
      var face = b.up || new THREE.Vector3().setComponent(thin, 1);
      var now = face.clone().applyQuaternion(b.q);
      if (!b.up && now.y < 0) now.negate();
      b.q.premultiply(spin.setFromUnitVectors(now, UP));
      b.at.y = support(b, b.at) + h.getComponent(thin);
    } else if (isFinite(gap)) b.at.y -= gap;
    b.asleep = true;
    place(b);
  }

  function place(b) {
    b.object.quaternion.copy(b.q).multiply(b.turn);
    b.object.position.copy(b.middle).applyQuaternion(b.q).negate().add(b.at);
  }

  function step(dt) {
    if (!awake.length) return;
    if (!r) {
      r = new THREE.Vector3(); vel = new THREE.Vector3(); arm = new THREE.Vector3(); tmp = new THREE.Vector3();
      inverse = new THREE.Quaternion(); spin = new THREE.Quaternion(); UP = new THREE.Vector3(0, 1, 0);
    }
    for (var n = awake.length - 1; n >= 0; n--) {
      var b = awake[n];
      b.owed = Math.min(b.owed + dt, MOST_TICKS * TICK);
      for (; !b.asleep && b.owed >= TICK; b.owed -= TICK) tick(b, TICK);
      if (b.asleep) awake.splice(n, 1);
      else place(b);
    }
  }

  /* points all over what is drawn, in the world, near enough for a cell */
  function eachPoint(object, low, ceiling, use) {
    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3();
    object.updateMatrixWorld(true);
    (object.isMesh ? [object] : object.children).forEach(function (m) {
      if (!m.geometry) return;
      var pos = m.geometry.attributes.position, index = m.geometry.index;
      var count = index ? index.count : pos.count;
      var world = m === object ? m.matrixWorld :
        new THREE.Matrix4().multiplyMatrices(object.matrixWorld, m.matrix);
      for (var t = 0; t + 2 < count; t += 3) {
        [a, b, c].forEach(function (v, k) {
          v.fromBufferAttribute(pos, index ? index.getX(t + k) : t + k).applyMatrix4(world);
        });
        if (Math.max(a.y, b.y, c.y) < low || Math.min(a.y, b.y, c.y) > ceiling) continue;
        var long = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
        var n = Math.max(1, Math.ceil(long / (CELL * 0.7)));
        for (var i = 0; i <= n; i++) {
          for (var j = 0; i + j <= n; j++) {
            p.copy(a).multiplyScalar(1 - (i + j) / n).addScaledVector(b, i / n).addScaledVector(c, j / n);
            if (p.y >= low && p.y <= ceiling) use(p);
          }
        }
      }
    });
  }

  function raise(tops, p) {
    var at = cellKey(p.x, p.z);
    if (!(tops.get(at) >= p.y)) tops.set(at, p.y);
    return at;
  }

  /* it is down: the ones still falling lie on it */
  function settle(b, key) {
    var cells = owners.get(key);
    if (!cells) owners.set(key, cells = new Set());
    eachPoint(b.object, -Infinity, Infinity, function (p) { cells.add(raise(piles, p)); });
  }

  function unsettle(key, gone) {
    (owners.get(key) || []).forEach(function (cell) {
      var top = piles.get(cell), at = cell.split(',');
      if (top !== undefined && gone((+at[0] + 0.5) * CELL, top, (+at[1] + 0.5) * CELL)) piles.delete(cell);
    });
  }

  /* cells as few rectangles: runs along x, then equal runs joined along z */
  function rectangles(cells) {
    var rows = new Map(), done = [], open = new Map();
    cells.forEach(function (top, key) {
      var at = key.split(',');
      if (!rows.has(+at[1])) rows.set(+at[1], []);
      rows.get(+at[1]).push({ i: +at[0], top: top });
    });
    Array.from(rows.keys()).sort(function (a, b) { return a - b; }).forEach(function (row) {
      var list = rows.get(row).sort(function (a, b) { return a.i - b.i; }), next = new Map();
      for (var n = 0; n < list.length;) {
        var from = n, top = list[n].top;
        for (n++; n < list.length && list[n].i === list[n - 1].i + 1; n++) top = Math.max(top, list[n].top);
        var span = list[from].i + ':' + list[n - 1].i, rect = open.get(span);
        if (rect && rect.row === row - 1) {
          rect.z1 = (row + 1) * CELL;
          rect.top = Math.max(rect.top, top);
        } else {
          done.push(rect = { x0: list[from].i * CELL, x1: (list[n - 1].i + 1) * CELL,
            z0: row * CELL, z1: (row + 1) * CELL, top: top });
        }
        rect.row = row;
        next.set(span, rect);
      }
      open = next;
    });
    done.forEach(function (q) { delete q.row; });
    return done;
  }

  /* From the triangles that are drawn, so that the gaps between them stay
     open. A leaning slab blocks only where it is too high to climb. */
  function block(key, objects, groundY) {
    var high = new Map(), low = groundY + CLIMB, ceiling = groundY + 2.2;
    objects.forEach(function (object) {
      eachPoint(object, low, ceiling, function (p) { raise(high, p); });
    });
    if (!high.size) return;
    blocked.set(key, (blocked.get(key) || []).concat(rectangles(high)));
    version++;
  }

  function blockers(key) { return blocked.get(key) || []; }

  function near(x, z, reach) {
    var list = [];
    blocked.forEach(function (rects) {
      rects.forEach(function (q) {
        if (x > q.x0 - reach && x < q.x1 + reach && z > q.z0 - reach && z < q.z1 + reach) list.push(q);
      });
    });
    return list;
  }

  function clear(key) {
    var gone = key === undefined ? Array.from(owners.keys()) : [key];
    gone.forEach(function (k) {
      (owners.get(k) || []).forEach(function (cell) { piles.delete(cell); });
      owners.delete(k);
    });
    if (key === undefined) {
      awake = [];
      piles.clear();
      blocked.clear();
    } else blocked.delete(key);
    version++;
  }

  return { body: body, step: step, settle: settle, unsettle: unsettle, block: block, blockers: blockers, near: near,
    clear: clear, version: function () { return version; } };
})();
