/* Real Car — js/structural-debris.js: what has broken off a building falls as
 * a solid thing: it turns about what it hits first, lies on the ground, the
 * floors still standing, cars and the pieces already down, and then sleeps.
 * On the way it strikes the vehicles and the other falling sections
 * (js/models/structural-contact.js).
 * What lies too high to climb stops cars and feet just there. One at rest is
 * woken again when what held it goes, or a car drives into it. In a crowd
 * each takes longer steps and tries only what it can reach this frame.
 * One that comes down too hard breaks (js/models/impact-fracture.js): its
 * halves fall on, and the body that was handed out answers for both.
 *
 * RC.structuralDebris = {
 *   body(object, o) -> body   object falls from where it is. o: { v, w } its
 *                             speed and turning, { floor(x, z, y) } the height
 *                             of what is under a point (default: the ground);
 *                             up: which of its own ways a sheet ends facing.
 *                             site: what stands about it, { around(b) ->
 *                             [{ part, at, q, half, points }], bear(solid, energy),
 *                             floor(point, energy, seen) -> it gave way }
 *   step(dt)                  moves all that is awake, once a frame
 *   settle(body, key, o)      key: the building it came from. o: { block }
 *                             the ground height, to block as it stands;
 *                             after() once it lies on nothing that may leave.
 *                             On a vehicle it waits for that, its object
 *                             userData.held meanwhile
 *   unsettle(key, gone)       the piles of it where gone(x, y, z) have lost
 *                             what they lay on: nothing rests there now
 *   block(key, objects, groundY)  what of these stands too high to climb
 *   blockers(key)             [{ x0, x1, z0, z1, top }] in the world
 *   near(x, z, reach)         the same, of every building, round a point
 *   clear(key)                forgets one building's; without key, all
 * } */
/* Where RC.physicsDetail is reduced, fragments under SMALL go together: one
 * flies for those that broke off beside it, in longer steps, and rests sooner;
 * each marks one cell of the pile. Larger pieces and what blocks are as ever. */
window.RC = window.RC || {};
RC.structuralDebris = (function () {
  'use strict';

  var G = 9.81, TICK = 1 / 90;
  var MOST_TICKS = 24;          /* a frame: a slow machine falls no slower */
  var LONGEST = 5;              /* s, then it lies where it has got to */
  var BOUNCE = 0.18, GRIP = 0.7;
  var CROWD = 60;               /* more in the air than this are stepped less finely */
  var COARSEST = 4;             /* times TICK, at most */
  var TIP = 14;                 /* rad/s2 that lays a standing sheet down */
  var CLIMB = 0.65;             /* m: as building-damage.js */
  var CELL = 0.4;               /* m, fineness of the piles and what they block */
  var SAME = 0.1;               /* m a point may move and stand over the same ground */
  var SMALL = 0.45;             /* m, half the length of a fragment */
  var BESIDE = 1.5;             /* m: this near, fragments fly as one */
  var GROUP = 6;                /* followers of one fragment */
  var LEVEL = 0.3;              /* m: more above or below, it falls on its own */
  var SOON = 2;                 /* s, LONGEST of a grouped fragment */
  var STILL_ON = 0.3;           /* s since a car was last felt: it lies on it */
  var SPAN = 0.5;               /* m each way, over which a floor's slope is read */
  var MOST_NEAR = 8;            /* other sections one is tried against a step */
  var BREAKS = 2;               /* times over one section parts; once where reduced */
  var OVERSIZED = 4.5;          /* m: longer, it breaks even in a crowd: such are few */
  var SAME_BLOW = 0.3;          /* s a new half is spared: it is still landing */
  var HARD = 2;                 /* m/s: slower, a landing or a knock loads nothing */
  var THROUGH = 0.6;            /* of its speed left, through a floor that gives */

  var awake = [];
  var piles = new Map();        /* cell -> top of what lies there */
  var blocked = new Map();      /* building -> rectangles */
  var owners = new Map();       /* building -> its cells of piles */
  var version = 0;
  var frame = 0;                /* steps taken */
  var leader = null;            /* the latest small fragment to fly on its own */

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

  function saving() { return !!(RC.physicsDetail && RC.physicsDetail.reduced()); }

  /* b goes where a fragment just broken off beside it goes, if there is one */
  function follow(b) {
    if (!leader || leader.asleep || leader.age > 0 || leader.group.length >= GROUP ||
        leader.at.distanceTo(b.at) > BESIDE || Math.abs(leader.at.y - b.at.y) > LEVEL) return false;
    b.from = b.at.clone();
    b.faced = b.q.clone();
    leader.group.push(b);
    return true;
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
      floor: o.floor || ground, points: [], under: [], age: 0, still: 0, asleep: false, hit: 0, owed: 0,
      /* for js/models/structural-contact.js: what each vehicle was pushed and
         harmed by this one, and the sections it has been clear of */
      pushed: new Map(), harmed: new Set(), apart: new Set(), site: o.site || null, solids: [],
      /* for breaking it: which way was up, how often it has parted; of a
         half, the body it is part of, and of that one its halves */
      up0: o.up, breaks: o.breaks || 0, born: 0, whole: o.whole || null, halves: null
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
    b.light = Math.max(half.x, half.y, half.z) < SMALL;
    if (b.light && saving()) {
      if (follow(b)) return b;
      b.group = [];
      b.from = b.at.clone();
      b.faced = b.q.clone();
      leader = b;
    } else if (!b.up) b.points = outermost(object, turn, middle, b.points);
    awake.push(b);
    return b;
  }

  /* The ground under p. Asking is most of what a fall costs, and it does not
     change within a frame: what point i of b was told serves while it stays
     about there. */
  function groundUnder(b, p, i) {
    var last = b.under[i];
    if (last && last.frame === frame && Math.abs(p.x - last.x) < SAME && Math.abs(p.z - last.z) < SAME) return last.y;
    if (!last) last = b.under[i] = {};
    last.frame = frame;
    last.x = p.x;
    last.z = p.z;
    return (last.y = b.floor(p.x, p.z, b.at.y));
  }

  /* i: which of b's points p is, when it is one that will be asked again */
  function support(b, p, i) {
    var under = i === undefined ? b.floor(p.x, p.z, b.at.y) : groundUnder(b, p, i);
    var pile = piles.get(cellKey(p.x, p.z));
    /* only what is under its middle: nothing is thrown up onto a pile */
    return pile !== undefined && pile > under && pile < b.at.y + 0.1 ? pile : under;
  }

  var r = null, vel = null, arm = null, tmp = null, inverse = null, spin = null, turning = null;
  var came = null;              /* how the one being stepped moved on arriving */
  var UP = null;

  /* which way what is under b faces. A step, as a kerb or the edge of a
     floor, is no slope. Read again only once b has moved on. */
  function facing(b) {
    if (b.read && b.read.distanceToSquared(b.at) < SPAN * SPAN / 4) return b.normal;
    function rise(dx, dz) {
      var d = b.floor(b.at.x + dx, b.at.z + dz, b.at.y) - b.floor(b.at.x - dx, b.at.z - dz, b.at.y);
      return Math.abs(d) < 2 * SPAN ? d / (2 * SPAN) : 0;
    }
    b.read = (b.read || new THREE.Vector3()).copy(b.at);
    return (b.normal || (b.normal = new THREE.Vector3())).set(-rise(SPAN, 0), 1, -rise(0, SPAN)).normalize();
  }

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

  var solver = {
    give: function (b, rr, dir) { return Math.max(0, turned(b, rr, dir, tmp).cross(rr).dot(dir)); },
    push: function (b, rr, dv) {
      b.v.add(dv);
      b.w.add(turned(b, rr, dv, tmp));
    }
  };

  /* what moves about it: { touching, held: by what has not come to rest } */
  function contacts(b, lag) {
    var touching = false, held = false;
    if (!RC.structuralContact) return { touching: touching, held: held };
    b.cars.forEach(function (car) {
      var speed = RC.structuralContact.vehicle(b, car, lag, solver);
      if (speed === null) return;
      touching = true;
      b.on = car.mesh;
      b.car = car;
      b.onAge = b.age;
      if (RC.structuralContact.moving(speed)) held = true;
    });
    if (b.light) return { touching: touching, held: held };
    for (var i = 0, tried = 0; i < b.near.length && tried < MOST_NEAR; i++) {
      var o = b.near[i];
      if (o.asleep || b.at.distanceTo(o.at) > b.half.length() + o.half.length() + 1) continue;
      tried++;
      if (RC.structuralContact.piece(b, o, solver)) touching = held = true;
    }
    return { touching: touching, held: held };
  }

  /* b hit something at `speed`: where that is more than it bears, its halves
     take over, each moving as its part of b did */
  function broke(b, speed) {
    var fracture = RC.models && RC.models.impactFracture;
    var crowded = awake.length >= CROWD && 2 * Math.max(b.half.x, b.half.y, b.half.z) <= OVERSIZED;
    if (!fracture || b.light || crowded || b.breaks >= (saving() ? 1 : BREAKS) ||
        b.breaks && b.age - b.born < SAME_BLOW) return false;
    var whole = b.whole || b;
    place(b);
    var parts = fracture.split(whole.object, b.object, speed);
    if (!parts) return false;
    /* who let it go hears it strike by what it hit */
    whole.hit = Math.max(whole.hit, speed);
    b.v.copy(came.v);
    b.w.copy(came.w);
    awake.splice(awake.indexOf(b), 1);
    if (!whole.halves) whole.halves = [];
    else whole.halves.splice(whole.halves.indexOf(b), 1);
    parts.forEach(function (part) {
      var half = body(part, { v: b.v, w: b.w, up: b.up0, floor: b.floor, site: b.site, breaks: b.breaks + 1, whole: whole });
      half.v.add(vel.crossVectors(b.w, tmp.copy(half.at).sub(b.at)));
      half.age = half.born = b.age;
      half.owed = b.owed;
      half.cars = b.cars;
      half.near = b.near;
      half.solids = b.solids;
      /* the blow of the whole counts once */
      half.harmed = b.harmed;
      whole.halves.push(half);
    });
    return true;
  }

  /* lag: s before the end of the frame that this step is at */
  function tick(b, dt, lag) {
    b.v.y -= G * dt;
    b.at.addScaledVector(b.v, dt);
    var rate = b.w.length();
    if (rate > 1e-6) b.q.premultiply(spin.setFromAxisAngle(tmp.copy(b.w).divideScalar(rate), rate * dt)).normalize();
    var deepest = 0, touching = 0;
    /* as it arrived: what stopping one corner does to the others is no blow */
    came.v.copy(b.v);
    came.w.copy(b.w);
    for (var i = 0; i < b.points.length; i++) {
      r.copy(b.points[i]).applyQuaternion(b.q);
      var p = vel.copy(b.at).add(r), depth = support(b, p, i) - p.y;
      if (depth <= 0) continue;
      var n = facing(b);
      touching++;
      deepest = Math.max(deepest, depth);
      var blow = -vel.crossVectors(came.w, r).add(came.v).dot(n);
      /* what catches it may not hold: then it falls on */
      if (b.site && !b.light && blow > HARD &&
          b.site.floor(tmp.copy(b.at).add(r), RC.structuralContact.energy(b, blow), b.harmed)) {
        b.v.multiplyScalar(THROUGH);
        return;
      }
      if (blow > 0 && broke(b, blow)) return;
      vel.crossVectors(b.w, r).add(b.v);
      var into = vel.dot(n);
      if (into >= 0) continue;
      b.hit = Math.max(b.hit, -into);
      var j = push(b, r, n, -into * (into < -2 ? 1 + BOUNCE : 1));
      vel.crossVectors(b.w, r).add(b.v);
      vel.addScaledVector(n, -vel.dot(n));
      var slide = vel.length();
      if (slide > 1e-4) push(b, r, vel.divideScalar(-slide).clone(), Math.min(slide, GRIP * Math.abs(j)));
    }
    b.at.y += Math.min(deepest, 0.12) * 0.6;
    var met = contacts(b, lag);
    if (met.touching) touching++;
    for (var s = 0; s < b.solids.length; s++) {
      var solid = b.solids[s], speed = RC.structuralContact.standing(b, solid, solver);
      if (speed === null) continue;
      touching++;
      if (speed <= HARD || b.harmed.has(solid.part)) continue;
      b.harmed.add(solid.part);
      b.hit = Math.max(b.hit, speed);
      b.site.bear(solid, RC.structuralContact.energy(b, speed));
      if (broke(b, speed)) return;
    }
    var tipped = false;
    if (b.up && touching) {
      var out = vel.copy(b.up).applyQuaternion(b.q), under = facing(b);
      var lean = Math.acos(Math.min(1, Math.max(-1, out.dot(under))));
      tipped = lean > 0.6;
      if (lean > 0.05) {
        tmp.crossVectors(out, under);
        if (tmp.lengthSq() < 1e-6) tmp.set(1, 0, 0);
        b.w.addScaledVector(tmp.normalize(), TIP * Math.min(1, lean) * dt);
      }
    }
    if (touching) {
      b.v.multiplyScalar(1 - 0.8 * dt);
      b.w.multiplyScalar(1 - 2.5 * dt);
    }
    b.age += dt;
    b.still = touching && !met.held && !tipped && b.v.lengthSq() < 0.09 && b.w.lengthSq() < 0.16 ? b.still + dt : 0;
    /* one still in the air is not laid down there: it falls on */
    var longest = b.light && saving() ? SOON : LONGEST;
    if (b.still > 0.3 || b.age > longest && (touching || b.age > 3 * LONGEST)) rest(b);
  }

  /* neither hanging over what it lies on nor sunk in it */
  function rest(b) {
    /* on a car it stays as it is: what is under it is the car, not the floor */
    if (b.on && b.age - b.onAge < STILL_ON) {
      b.asleep = true;
      place(b);
      return;
    }
    b.on = null;
    var under = facing(b);
    var gap = Infinity, gaps = b.points.map(function (point) {
      var p = vel.copy(point).applyQuaternion(b.q).add(b.at), over = p.y - support(b, p);
      gap = Math.min(gap, over);
      return { over: over, aside: Math.hypot(p.x - b.at.x, p.z - b.at.z) };
    });
    /* held only far out to one side of its middle, it cannot have stopped
       there: it comes down flat on what is under the middle */
    /* and a sheet does not stand on its edge */
    var stood = b.up && Math.abs(vel.copy(b.up).applyQuaternion(b.q).dot(under)) < 0.75;
    if (stood || gaps.every(function (g) { return g.over - gap > 0.15 || g.aside > 0.8; })) {
      var h = b.half, thin = h.x < h.y && h.x < h.z ? 0 : h.y < h.z ? 1 : 2;
      var face = b.up || new THREE.Vector3().setComponent(thin, 1);
      var now = face.clone().applyQuaternion(b.q);
      if (!b.up && now.y < 0) now.negate();
      b.q.premultiply(spin.setFromUnitVectors(now, under));
      b.at.y = support(b, b.at) + h.getComponent(thin);
    } else if (isFinite(gap)) b.at.y -= gap;
    b.asleep = true;
    place(b);
  }

  function place(b) {
    /* what has broken is where its halves are */
    if (b.halves) return;
    b.object.quaternion.copy(b.q).multiply(b.turn);
    b.object.position.copy(b.middle).applyQuaternion(b.q).negate().add(b.at);
    /* a half is not in the scene itself: its meshes go with it */
    if (b.object.follow) b.object.follow();
  }

  /* how far below its middle it reaches, turned as it is */
  function tall(b) {
    var m = turning.makeRotationFromQuaternion(b.q).elements;
    return Math.abs(m[1]) * b.half.x + Math.abs(m[5]) * b.half.y + Math.abs(m[9]) * b.half.z;
  }

  /* the others of a group move and turn as their leader has, and come down
     on whatever is under each when it stops */
  function lead(b) {
    b.group.forEach(function (f) {
      f.at.copy(b.at).sub(b.from).add(f.from);
      f.q.copy(b.q).multiply(inverse.copy(b.faced).invert()).multiply(f.faced);
      /* never under what is below it, and down on that once the leader is */
      var lies = support(f, f.at) + tall(f);
      if (b.asleep || f.at.y < lies) f.at.y = lies;
      f.asleep = b.asleep;
      place(f);
    });
  }

  /* s, one step of b. In a crowd each is stepped less often, so that a town
     falling at once does not hold up the frame; not one a car may meet. */
  function stride(b) {
    var coarse = b.cars.length ? 1 : Math.min(COARSEST, Math.ceil(awake.length / CROWD));
    return TICK * Math.max(coarse, b.light && saving() ? 2 : 1);
  }

  function step(dt) {
    if (RC.physicsDetail) RC.physicsDetail.sample(dt);
    var contact = RC.structuralContact;
    if (!awake.length && !(contact && contact.watching())) return;
    if (!r) {
      r = new THREE.Vector3(); vel = new THREE.Vector3(); arm = new THREE.Vector3(); tmp = new THREE.Vector3();
      inverse = new THREE.Quaternion(); spin = new THREE.Quaternion(); turning = new THREE.Matrix4(); came = { v: new THREE.Vector3(), w: new THREE.Vector3() }; UP = new THREE.Vector3(0, 1, 0);
    }
    frame++;
    var cars = contact ? contact.vehicles() : [];
    if (contact) contact.stirred(cars).forEach(wake);
    var heavy = awake.filter(function (b) { return !b.light; });
    awake.forEach(function (b) {
      b.owed = Math.min(b.owed + dt, MOST_TICKS * TICK);
      b.cars = contact ? contact.carsNear(b, cars, b.owed) : [];
      b.near = !contact || b.light ? [] : contact.piecesNear(b, heavy, b.owed);
      b.solids = !contact || b.light || !b.site ? [] : b.site.around(b);
    });
    /* all a step at a time, so that they meet where and when they are */
    for (var moved = true; moved;) {
      moved = false;
      for (var i = awake.length - 1; i >= 0; i--) {
        var b = awake[i], long = stride(b);
        if (b.asleep || b.owed < long) continue;
        b.owed -= long;
        tick(b, long, b.owed);
        moved = true;
      }
    }
    for (var n = awake.length - 1; n >= 0; n--) {
      var done = awake[n];
      if (done.asleep) awake.splice(n, 1);
      else place(done);
      if (done.group) lead(done);
      if (done.asleep) slept(done);
      if (done.asleep && done.whole) gather(done.whole);
    }
  }

  /* a broken one is at rest once all its halves are; on a car if one is */
  function gather(whole) {
    if (whole.asleep || !whole.halves.every(function (h) { return h.asleep; })) return;
    var held = whole.halves.find(function (h) { return h.on; });
    whole.asleep = true;
    whole.on = held ? held.on : null;
    slept(whole);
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

  function topOf(b) {
    return new THREE.Vector3(b.at.x, b.at.y + Math.min(b.half.x, b.half.y, b.half.z), b.at.z);
  }

  /* it is down: the ones still falling lie on it */
  function settle(b, key, o) {
    b.key = key;
    b.how = o || {};
    if (b.on) b.object.userData.held = true;
    else lie(b);
  }

  /* it lies on nothing that may drive off: part of the heap from now on */
  function lie(b) {
    var cells = owners.get(b.key);
    if (!cells) owners.set(b.key, cells = new Set());
    b.cells = new Map();
    function add(p) {
      var at = raise(piles, p);
      cells.add(at);
      b.cells.set(at, piles.get(at));
    }
    if (b.light && saving()) add(topOf(b));
    else eachPoint(b.object, -Infinity, Infinity, add);
    if (b.how.block !== undefined) b.rects = block(b.key, [b.object], b.how.block);
    b.object.userData.held = false;
    if (b.how.after) b.how.after();
  }

  /* a body has stopped */
  function slept(b) {
    if (!RC.structuralContact) return;
    /* a fragment is only watched while a car holds it; off the car it lies
       like any other. Of a broken one its halves are watched. */
    if (!b.halves && (!b.light || b.on)) RC.structuralContact.sleep(b);
    if (b.key === undefined) return;
    if (b.on) b.object.userData.held = true;
    else if (!b.cells) lie(b);
  }

  /* what it added to the heap and to what is in the way goes */
  function lift(b) {
    (b.cells || []).forEach(function (top, at) { if (piles.get(at) === top) piles.delete(at); });
    if (b.rects) {
      blocked.set(b.key, blockers(b.key).filter(function (q) { return b.rects.indexOf(q) < 0; }));
      version++;
    }
    b.cells = b.rects = b.on = b.read = null;
    b.asleep = false;
  }

  /* it falls on, and what lay on it follows */
  function wake(b) {
    if (!b.asleep) return;
    var above = RC.structuralContact.over(b);
    RC.structuralContact.forget(b);
    if (b.whole && b.whole.asleep) lift(b.whole);
    lift(b);
    b.age = b.still = b.owed = 0;
    awake.push(b);
    above.forEach(wake);
  }

  function unsettle(key, gone) {
    (owners.get(key) || []).forEach(function (cell) {
      var top = piles.get(cell), at = cell.split(',');
      if (top !== undefined && gone((+at[0] + 0.5) * CELL, top, (+at[1] + 0.5) * CELL)) piles.delete(cell);
    });
    if (RC.structuralContact) RC.structuralContact.within(gone).forEach(wake);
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
    var added = rectangles(high);
    blocked.set(key, (blocked.get(key) || []).concat(added));
    version++;
    return added;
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
      leader = null;
      piles.clear();
      blocked.clear();
      if (RC.structuralContact) RC.structuralContact.clear();
    } else blocked.delete(key);
    version++;
  }

  return { body: body, step: step, settle: settle, unsettle: unsettle, block: block, blockers: blockers, near: near,
    clear: clear, version: function () { return version; } };
})();
