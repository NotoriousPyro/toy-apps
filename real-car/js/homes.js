/* Real Car — homes: the houses the player can walk into, the four family
 * homes and the street houses.
 *
 * RC.homes = {
 *   add(id, kind, shell)   placement.js hands in each house it has set down;
 *                    id is "x,z" of the place, the same after a reload
 *   list             [{ id, kind, shell, inside }], inside is null until
 *                    preparation finishes
 *   active           the one he is in, or null: decided by where he stands
 *   action(pos)      what the enter key does at a front door: swing it open
 *                    or shut, { text, hint, run } or null
 *   move(from, pos)  keeps a step out of walls, furniture and the door leaf;
 *                    changes pos. He walks through the doorway himself
 *   depth(pos)       0 outside and on the threshold, 1 well inside: for the
 *                    camera to change over without a jump
 *   threshold(pos)   1 in an open doorway, 0 away from it
 *   floorAt(x, z)    height of a floor, porch or doorstep there, or null
 *   cameraRoom(pos, x, z, far)   clear metres from him towards x, z, at most
 *                    far, before a wall of the room or of a home beside him;
 *                    an open doorway lets the view through
 *   update()         once a frame, for nearby rooms and the hint line
 *   clear()          back to nobody indoors, at every round start
 *   survey(home)     a job that finds where its doors and valuables are, for
 *                    a server: yields between steps, returns the answer
 * }
 *
 * The house stays standing while he is inside: its walls and panes face
 * outward only, so from a room one sees the street through the windows. The
 * furnished inside (models/interiors.js) is prepared on approach and
 * kept. player.js asks all of this and burglary.js lets him take things. */
window.RC = window.RC || {};
RC.homes = (function () {
  'use strict';

  var REACH = 1.45;        /* m from the door, on either side */
  var PLANE = 0.1;         /* m behind the house front: past it he is indoors */
  var LEAF = 0.9;          /* m, width of the door leaf */
  var BODY = 0.22;         /* m, half his width */
  var STEP = 0.1;          /* m, no wall is thinner than two of these */
  var INSET = 0.1;         /* wall centre to plaster, as in interiors.js */
  var TALL = 1.9;          /* m, what is as high as this blocks the view */
  var SWING_MS = 650;      /* the front door opens or shuts */
  var KEPT = 5;            /* furnished insides held at once */

  var list = [];
  var active = null;
  var STREET = 2;          /* nearest detailed views, the rest use the batched plans */
  var preparing = null, waiting = null;   /* a door asked for before its room is ready */
  var opened = new Set();   /* shells with a wall broken through: their rooms are wanted now */
  /* of those, the nearest whose rooms are built and held: what the street
     views and the house he is in leave of KEPT. A blast opens a whole street,
     and more than are held would be built and dropped over and over. */
  var HOLED = KEPT - STREET - 1;
  var hintEl = null;
  var swing = null;        /* the door on the move */
  var ray = null;

  function add(id, kind, shell) {
    /* a shop or other premises: walked into like a home, but nobody's home */
    var plan = shell.userData.plan, o = plan.outline;
    /* the outer walls as boxes; the farmhouse has a wing beside its porch */
    var walls = o.length === 4 ? [box(o[3], o[1])] : [box(o[5], o[1]), box([o[2][0], o[4][1]], o[3])];
    shell.updateMatrixWorld(true);
    /* posts and recess walls beside a front door, indoors or out */
    var jambs = (shell.userData.jambs || []).map(function (j) {
      return { x0: j.x0, z0: j.z0, x1: j.x1, z1: j.z1, top: 3 };
    });
    list.push({ id: id, kind: kind, shell: shell, inside: null, front: plan.front, walls: walls,
      jambs: jambs, commercial: !!plan.commercial,
      /* a long front reaches further from its middle than any house */
      over: Math.max.apply(null, o.map(function (c) { return Math.max(0, Math.hypot(c[0], c[1]) - 12); })) });
    if (RC.models.houseMarker && shell.userData.door) {
      var sign = RC.models.houseMarker();
      shell.userData.door.add(sign);
      list[list.length - 1].sign = sign;
    }
  }

  function box(a, b) { return { x0: a[0], z0: a[1], x1: b[0], z1: b[1], top: 3 }; }

  function toHome(home, x, z) { return home.shell.worldToLocal(new THREE.Vector3(x, 0, z)); }
  function toWorld(home, x, z) { return home.shell.localToWorld(new THREE.Vector3(x, 0, z)); }

  function nearest(x, z, far) {
    var best = null, close = Infinity;
    for (var i = 0; i < list.length; i++) {
      /* a ruin with no real rooms left to show is solid: player.js's business */
      if (shut(list[i])) continue;
      var p = list[i].shell.position;
      var reach = far + (list[i].over || 0);
      if (!(Math.abs(p.x - x) < reach && Math.abs(p.z - z) < reach)) continue;
      /* in a row of buildings, the one whose walls are closest */
      var at = toHome(list[i], x, z);
      for (var j = 0; j < list[i].walls.length; j++) {
        var b = list[i].walls[j];
        var d = Math.hypot(Math.max(b.x0 - at.x, 0, at.x - b.x1), Math.max(b.z0 - at.z, 0, at.z - b.z1));
        if (d < close) { close = d; best = list[i]; }
      }
      /* at a shed or garage door it is that door, not the house beside it */
      if (list[i].shell.userData.plan.outbuilding) {
        var door = Math.hypot(at.x - list[i].front.x, at.z - list[i].front.z) - 0.6;
        if (door < close) { close = door; best = list[i]; }
      }
    }
    return best;
  }

  /* ---- ruins ---- */

  function shut(home) {
    var damage = RC.buildingDamage;
    if (!damage) return false;
    return damage.fallen(home.shell) && !damage.furnished(home.shell);
  }

  function ruin(home) {
    return home.inside && RC.buildingDamage ? RC.buildingDamage.openings(home.shell) : null;
  }

  function inAny(rects, x, z) {
    return rects.some(function (r) { return x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1; });
  }

  /* the boxes less the gap: up to four pieces of each that reaches into it */
  function cutOut(boxes, g) {
    var out = [];
    boxes.forEach(function (b) {
      if (b.x1 <= g.x0 || b.x0 >= g.x1 || b.z1 <= g.z0 || b.z0 >= g.z1) return out.push(b);
      function keep(x0, x1, z0, z1) {
        if (x1 - x0 > 0.001 && z1 - z0 > 0.001) out.push({ x0: x0, x1: x1, z0: z0, z1: z1, top: b.top });
      }
      keep(b.x0, g.x0, b.z0, b.z1);
      keep(g.x1, b.x1, b.z0, b.z1);
      keep(Math.max(b.x0, g.x0), Math.min(b.x1, g.x1), b.z0, g.z0);
      keep(Math.max(b.x0, g.x0), Math.min(b.x1, g.x1), g.z1, b.z1);
    });
    return out;
  }

  /* A shop's window display is solid from the glass out to the pavement:
     where the front wall is through, that goes with it. */
  function shopfront(home, holes) {
    var room = home.shell.userData.premises.room;
    var out = Math.max.apply(null, home.jambs.map(function (j) { return j.z1; }));
    return holes.map(function (h) {
      if (h.z0 > out || h.z1 < room.z1 || h.x1 - h.x0 < h.z1 - h.z0) return h;
      return { x0: h.x0, x1: h.x1, z0: h.z0, z1: Math.max(h.z1, out + 0.05) };
    });
  }

  /* Where a porch's supports are what stands beside the door, left then
     right as the jambs are, one knocked away no longer stops him. */
  function jambs(home) {
    var parts = RC.structuralParts;
    if (!home.shell.userData.porch || !parts) return home.jambs;
    return home.jambs.filter(function (j, i) { return !parts.gone(home.shell, i); });
  }

  /* what stands in the way, or in the way of the camera, on his floor. Once
     a floor is missing the stairs lead nowhere and stand as they are. */
  function obstacles(home) {
    var broken = ruin(home);
    var boxes = !home.inside ? home.walls : data(home).colliders;
    boxes = boxes.concat(jambs(home));
    if (RC.vehicleBreach) RC.vehicleBreach.gaps(home).forEach(function (gap) { boxes = cutOut(boxes, gap); });
    if (home.inside && RC.models.interiorDamage) {
      RC.models.interiorDamage.cleared(home.shell).forEach(function (gap) { boxes = cutOut(boxes, gap); });
    }
    if (!broken) return boxes;
    var holes = home.commercial ? shopfront(home, broken.holes) : broken.holes;
    holes.concat(broken.gone).forEach(function (gap) { boxes = cutOut(boxes, gap); });
    return boxes.concat(broken.cores);
  }

  /* ---- in and out ---- */

  /* ---- what shows outdoors from inside (world/indoor-visibility.js) ---- */

  var NEAR_WALL = 0.25;   /* m: closer to an outer wall, the camera may see past it */
  var FRAME = 0.15;       /* m more than an opening's own size, to be sure of it */
  var REVEAL = 0.6;       /* m of wall, sill and bay on each side of an opening */
  var SHADE = 5;          /* m: a neighbour this close shades a room */

  /* well inside the outline [[x, z]] */
  function wellInside(outline, x, z) {
    var inside = false;
    for (var i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      var a = outline[i], b = outline[j];
      var dx = b[0] - a[0], dz = b[1] - a[1];
      var t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
      if (Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < NEAR_WALL) return false;
      if (a[1] > z !== b[1] > z && x < a[0] + dx * (z - a[1]) / dz) inside = !inside;
    }
    return inside;
  }

  /* A box round each triangle of glass up to the ceiling: not every pane the
     building was drawn with is a window of its plan. */
  function glassBoxes(root, ceiling, list) {
    root.updateWorldMatrix(true, true);
    root.traverse(function (mesh) {
      if (!mesh.isMesh || mesh.name !== 'window-glass') return;
      var at = mesh.geometry.attributes.position, index = mesh.geometry.index;
      var total = index ? index.count : at.count;
      for (var i = 0; i + 2 < total; i += 3) {
        var box = new THREE.Box3();
        for (var k = i; k < i + 3; k++) {
          box.expandByPoint(new THREE.Vector3().fromBufferAttribute(at, index ? index.getX(k) : k)
            .applyMatrix4(mesh.matrixWorld));
        }
        if (box.min.y < ceiling) list.push(box.expandByScalar(FRAME));
      }
    });
  }

  function ceilingOf(home) {
    var shell = home.shell, plan = shell.userData.plan, st = stairsOf(home);
    return st ? st.levels[1] : shell.userData.wallHeight || plan.height || 2.4;
  }

  /* the windows, the glass, the front doorway and the way up the stairs, in
     the world */
  function openings(home) {
    var plan = home.shell.userData.plan, floor = home.shell.userData.floorY;
    var list = [];
    function add(x0, y0, z0, x1, y1, z1) {
      list.push(new THREE.Box3(new THREE.Vector3(x0, floor + y0, z0),
        new THREE.Vector3(x1, floor + y1, z1)).applyMatrix4(home.shell.matrixWorld));
    }
    plan.windows.forEach(function (w) {
      var side = plan.outline.some(function (c, i, all) {
        return c[0] === w[0] && all[(i + 1) % all.length][0] === w[0];
      });
      var half = w[2] / 2 + FRAME, dx = side ? REVEAL : half, dz = side ? half : REVEAL;
      add(w[0] - dx, w[4] - FRAME, w[1] - dz, w[0] + dx, w[4] + w[3] + FRAME, w[1] + dz);
    });
    add(plan.front.x - 0.8, -FRAME, plan.front.z - REVEAL, plan.front.x + 0.8, 2.4, plan.front.z + REVEAL);
    (plan.openings || []).forEach(function (o) { add.apply(null, o); });
    var st = stairsOf(home);
    if (st) {
      var well = st.openings[0];
      add(well.x0, st.levels[1] - 0.5, well.z0, well.x1, st.levels[1], well.z1);
    }
    /* the near level: the farther ones are not drawn round him */
    var near = home.shell.levels ? home.shell.levels[0].object : home.shell;
    var ceiling = home.shell.localToWorld(new THREE.Vector3(0, floor + ceilingOf(home), 0)).y;
    glassBoxes(near, ceiling, list);
    glassBoxes(home.inside, ceiling, list);
    return list;
  }

  /* On the ground floor of a furnished home or premises: what is its own,
     and where one can see out. Null anywhere else, or if unsure. */
  function shelter(eye) {
    var home = nearest(eye.x, eye.z, 12);
    if (!home || !home.inside || !home.inside.visible) return null;
    /* a front that tells of no way to see out may be all glass */
    if (!home.shell.userData.plan.windows.length && !home.shell.userData.plan.openings) return null;
    var shell = home.shell, plan = shell.userData.plan;
    var at = shell.worldToLocal(new THREE.Vector3(eye.x, eye.y, eye.z));
    var up = at.y - shell.userData.floorY;
    if (!(up > 0 && up < ceilingOf(home) && wellInside(plan.outline, at.x, at.z))) return null;
    /* made anew with its rooms, and after damage or repair */
    var made = home.inside.uuid + '/' + (RC.buildingDamage ? RC.buildingDamage.revision(shell) : 0);
    if (home.openingsOf !== made) {
      home.openingsOf = made;
      home.openings = openings(home);
    }
    return { building: shell, keep: [home.inside], shade: SHADE, openings: home.openings };
  }

  function sound(name) {
    try {
      if (RC.synth && RC.synth[name]) RC.synth[name]();
    } catch (e) { /* a broken sound never blocks a door */ }
  }

  /* the makers of a home's floors: the ground floor a step at a time */
  function groundJob(home) {
    var plan = home.shell.userData.plan;
    var premises = home.commercial && home.shell.userData.premises;
    return premises && premises.build ? [premises.build(0)].values() :
      premises ? RC.shopInteriors.prepare(premises) :
      plan && plan.furnish ? plan.furnish() : RC.models.interiors.prepare(home.kind);
  }

  function upperFloor(home, k) {
    var premises = home.commercial && home.shell.userData.premises;
    return premises ?
      (premises.build || RC.models.shopUpperFloors.build.bind(null, premises))(k) :
      RC.models.upperRooms.build(home.shell.userData.plan, k);
  }

  /* Where a home's doors and valuables are, as plain numbers, for the
     dedicated server, which shows no rooms: its floors are made, measured
     and dropped. All but `at`, the home's place, is in the home's own x, z
     and heights over it. */
  function* survey(home) {
    var job = groundJob(home), step = job.next();
    while (!step.done && !(step.value && step.value !== true)) {
      yield;
      step = job.next();
    }
    var floors = [step.value], st = stairsOf(home);
    for (var k = 1; st && k < st.levels.length; k++) {
      yield;
      floors.push(home.commercial && home.shell.userData.premises ? upperFloor(home, k) :
        yield* RC.models.upperRooms.stages(home.shell.userData.plan, k));
    }
    var at = home.shell.getWorldPosition(new THREE.Vector3());
    return { id: home.id, at: { x: at.x, y: at.y, z: at.z, rotationY: home.shell.rotation.y },
      front: { x: home.front.x, z: home.front.z },
      floors: floors.map(function (floor) {
        var u = floor.userData;
        return { y: u.floorY,
          rooms: (u.rooms || []).map(function (r) { return { x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1 }; }),
          doors: u.doors.map(RC.interiorDoors.segments),
          valuables: (u.valuables || []).map(function (v) {
            return { x: v.object.position.x, z: v.object.position.z };
          }) };
      }) };
  }

  /* Advance one nearby house per frame. Discard unfinished geometry only
     when switching houses. Completed rooms keep their lighting jobs. */
  function prepare(home) {
    if (!home.job && home.inside) return;
    if (preparing && preparing !== home && !preparing.inside) {
      preparing.job.return();
      preparing.job = null;
    }
    preparing = home;
    if (!home.inside && !home.job) release(home);
    if (!home.job) home.job = groundJob(home);
    var most = home === waiting || home === active || opened.has(home.shell) ? 3 : 1.5;
    function work(end) {
      do {
        var step = home.job.next();
        if (step.done) {
          preparing = home.job = null;
          return;
        }
        if (step.value === true) {  /* warm furniture, waiting on the lighting worker */
          storeys(home);
          return;
        }
        if (step.value) {
          var inside = home.inside = step.value;
          inside.visible = false;
          inside.traverse(behindWalls);
          showValuables(home, 0);
          inside.position.copy(home.shell.position);
          inside.rotation.copy(home.shell.rotation);
          home.shell.parent.add(inside);
          inside.updateMatrixWorld(true);
          if (RC.lanMotion) RC.lanMotion.restore(home, 0, inside);
          return;   /* open with basic lighting before starting the bake */
        }
      } while (performance.now() < end);
    }
    if (RC.frameBudget) RC.frameBudget.run(most, work);
    else work(performance.now() + most);
  }

  /* A shop's rooms are small enough to make at once: when it is broken open. */
  function furnish(shell) {
    var home = list.filter(function (h) { return h.shell === shell; })[0];
    if (!home || !home.commercial) return;
    do { prepare(home); } while (home.job);
  }

  /* A building made good stands with its door shut. */
  function restored(event) {
    var body = event.detail && event.detail.body;
    if (body) opened.delete(body);
    /* in a friend's town it is the host who says so (js/lan/motion.js) */
    if (RC.lan && RC.lan.id && RC.lan.role === 'guest' && !RC.lan.dedicated) return;
    list.forEach(function (h) {
      if (h.shell !== body || h === active || !door(h).angle ||
          (RC.lanMotion && RC.lanMotion.occupied(h))) return;
      door(h).angle = 0;
      if (RC.lanMotion) RC.lanMotion.door(h, null, 0);
    });
  }

  /* A software frame can take hundreds of milliseconds. Yield to input
     between slices without requiring another render for every slice. */
  function prepareEntry(home) {
    if (entering !== home || home.inside || (RC.app && RC.app.getState() !== 'play')) return;
    prepare(home);
    if (!home.inside) setTimeout(prepareEntry, 0, home);
  }

  function door(home) { return home.shell.userData.frontDoor; }

  /* Evict the least useful cached house, never another street view that
     is being filled. Returning the generator also stops its light worker. */
  function release(next) {
    var at = next.shell.position;
    var held = list.filter(function (h) { return h.inside; });
    if (held.length < KEPT) return;
    held.filter(function (h) {
      return !h.near && !h.holed && h !== active && h !== waiting && !(RC.lanMotion && RC.lanMotion.occupied(h));
    }).sort(function (a, b) {
      return b.shell.position.distanceToSquared(at) - a.shell.position.distanceToSquared(at);
    }).slice(0, held.length - KEPT + 1).forEach(function (h) {
      if (h.job) h.job.return();
      h.job = null;
      h.inside.parent.remove(h.inside);
      h.inside.traverse(function (o) { if (o.isMesh) o.geometry.dispose(); });
      h.inside = h.beds = h.upper = null;
      /* a door friends share stays as they have it */
      if (!(RC.lan && RC.lan.id)) door(h).angle = 0;
    });
  }

  /* The inner face of the leaf, from the hinge, as it hangs at an angle. */
  function leafDistance(home, angle, x, z) {
    var o = door(home).opening;
    if (o.slide) return Infinity;   /* a sliding door has no swinging leaf */
    var hx = o.x - LEAF / 2, hz = o.z - 0.08, ux = Math.cos(angle), uz = -Math.sin(angle);
    var t = Math.max(0, Math.min(LEAF, (x - hx) * ux + (z - hz) * uz));
    return Math.hypot(x - hx - ux * t, z - hz - uz * t);
  }

  /* hides what has been taken from floor k (0 the ground floor) */
  function showValuables(home, k) {
    var floor = k ? home.upper[k] : home.inside;
    var gone = RC.loot ? RC.loot.taken(k ? RC.upperLoot.key(home.id, k) : home.id) : [];
    floor.userData.valuables.forEach(function (v, i) {
      v.object.visible = gone.indexOf(i) < 0;
    });
  }

  function looted() {
    list.forEach(function (h) {
      if (h.inside) showValuables(h, 0);
      if (h.upper) h.upper.forEach(function (floor, k) { if (floor) showValuables(h, k); });
    });
  }

  /* the floor he stands on, 0 the ground floor; null on the stairs */
  function level() {
    if (!active || active !== walking) return 0;
    return flight >= 0 ? null : storey;
  }

  function toggle(home) {
    if (!home.inside) {
      waiting = home;
      setTimeout(prepareWaiting, 0, home);
      return;
    }
    var opening = swing && swing.home === home ? swing.to > 0 : door(home).angle > door(home).maxAngle / 2;
    var to = opening ? 0 : door(home).maxAngle;
    if (swing && swing.home !== home) door(swing.home).angle = swing.to;
    if (to) {
      showValuables(home);
      home.inside.visible = true;
      sound('doorOpen');
    }
    swing = { home: home, from: door(home).angle, to: to, at: performance.now() };
  }

  /* The leaf never pushes into him: it stops where it would touch, and the
     next press swings it back. */
  function swingDoor() {
    if (!swing) return;
    var s = swing, d = door(s.home), ps = RC.player && RC.player.state;
    var t = Math.min(1, (performance.now() - s.at) / (SWING_MS * Math.abs(s.to - s.from) / d.maxAngle || 1));
    var next = s.from + (s.to - s.from) * t * t * (3 - 2 * t);
    if (ps && ps.mode === 'foot' && ps.pos) {
      var at = toHome(s.home, ps.pos.x, ps.pos.z);
      var near = leafDistance(s.home, next, at.x, at.z);
      if (near < BODY && near < leafDistance(s.home, d.angle, at.x, at.z) - 1e-4) {
        swing = null;
        s.home.stuck = s.to;
        return;
      }
    }
    s.home.stuck = null;
    d.angle = next;
    if (RC.lanMotion) RC.lanMotion.door(s.home, null, next / d.maxAngle);
    if (t < 1) return;
    swing = null;
    if (!s.to) sound('doorClose');
  }

  /* A software frame can take hundreds of milliseconds. Yield to input
     between slices without requiring another render for every slice. */
  function prepareWaiting(home) {
    if (waiting !== home || home.inside || (RC.app && RC.app.getState() !== 'play')) return;
    prepare(home);
    if (!home.inside) setTimeout(prepareWaiting, 0, home);
  }

  function within(home, x, z) {
    return home.walls.some(function (b) {
      return x > b.x0 && x < b.x1 && z > b.z0 && z < (b.z1 === home.front.z ? b.z1 - PLANE : b.z1);
    });
  }

  /* who is indoors follows from where he stands */
  function locate(x, z) {
    var home = nearest(x, z, 12);
    if (home && home.inside) {
      var at = toHome(home, x, z);
      var broken = ruin(home);
      if (within(home, at.x, at.z) && !(broken && inAny(broken.gone, at.x, at.z))) return home;
    }
    return null;
  }

  function depth(pos) {
    if (!active) return 0;
    if (upstairs(active)) return 1;
    var at = toHome(active, pos.x, pos.z);
    function ease(v) { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v); }
    return Math.max(ease((active.front.z - PLANE - at.z) / 1.3),
      ease((Math.abs(at.x - active.front.x) - 0.6) / 0.8));
  }

  /* 1 in an open doorway, 0 a step away from it */
  function threshold(pos) {
    var home = active || nearest(pos.x, pos.z, 12);
    if (!home || upstairs(home) || door(home).angle < 0.3) return 0;
    var at = toHome(home, pos.x, pos.z);
    if (Math.abs(at.x - home.front.x) > 0.7) return 0;
    return Math.max(0, Math.min(1, (1 - Math.abs(at.z - home.front.z)) / 0.4));
  }

  /* m from the house front, where a camera would look along the wall */
  function fromFront(x, z) {
    var home = active || nearest(x, z, 12);
    return home ? Math.abs(toHome(home, x, z).z - home.front.z) : Infinity;
  }

  function clear() {
    list.forEach(function (home) {
      door(home).angle = 0;
      home.stuck = null;
      if (home.inside) home.inside.visible = false;
    });
    opened.clear();
    swing = active = waiting = null;
    reset();
    if (RC.interiorDoors) RC.interiorDoors.reset();
    if (RC.lanMotion) RC.lanMotion.cleared();
  }

  function action(pos) {
    if (waiting) return null;
    var home = active || nearest(pos.x, pos.z, 12);
    if (!home) return null;
    var at = toHome(home, pos.x, pos.z);
    if (upstairs(home) || Math.abs(at.x - home.front.x) > 1.1 || Math.abs(at.z - home.front.z) > REACH) {
      return active && RC.interiorDoors ? RC.interiorDoors.action(active, pos) : null;
    }
    var open = swing && swing.home === home ? swing.to > 0 :
      home.stuck != null ? home.stuck > 0 : door(home).angle > door(home).maxAngle / 2;
    return {
      text: open ? 'Close' : 'Open',
      hint: 'Press F to ' + (open ? 'close' : 'open') + ' the door',
      run: function () {
        /* stopped half way: the other way now */
        if (home.stuck != null) {
          var back = home.stuck ? 0 : door(home).maxAngle;
          home.stuck = null;
          swing = { home: home, from: door(home).angle, to: back, at: performance.now() };
          return;
        }
        toggle(home);
      }
    };
  }

  /* ---- storeys ----
   *
   * The flights stand one above the other, so where he is on the plan does
   * not say which floor he is on: that is followed step by step. */

  var storey = 0;          /* the floor he is on, or the flight's foot */
  var flight = -1;         /* the flight he is on, or -1 */
  var walking = null;      /* the home those two belong to */
  var climbZ = 0;          /* where on the flight he is, in the plan */

  function stairsOf(home) {
    var plan = home && home.shell.userData.plan;
    return plan && plan.stairs && plan.stairs.flights.length ? plan.stairs : null;
  }

  function reset() { storey = 0; flight = -1; walking = null; }

  function upstairs(home) { return home === walking && (storey > 0 || flight >= 0); }

  /* the rooms of the floor he is on: walls, furniture and doors */
  function data(home) {
    var up = home === walking && storey > 0 && home.upper && home.upper[storey];
    return up ? up.userData : home.inside.userData;
  }

  /* above the ground floor of the house */
  function height() {
    if (!active || active !== walking) return 0;
    var st = stairsOf(active);
    if (flight >= 0) return RC.models.houseStairs.walkY(st.flights[flight], climbZ);
    return st ? st.levels[storey] : 0;
  }

  /* the ceiling over an upper floor, in the world; null elsewhere */
  function ceiling() {
    if (!active || active !== walking || flight >= 0 || !storey) return null;
    var up = data(active);
    return up.floorY + up.height;
  }

  function ends(f, x) { return x > f.x0 + 0.1 && x < f.x1 - 0.1; }

  /* One small step over the floor: false where the stairs or the well are in
     the way; steps onto a flight from its foot or its head. */
  function ontoStairs(home, x, z, nx, nz) {
    var st = stairsOf(home);
    if (!st) return true;
    var f = st.flights[0];
    if (!(nx > f.x0 - BODY && nx < f.x1 + BODY && nz > f.zTop && nz < f.zBottom)) return true;
    var up = z >= f.zBottom && storey < st.flights.length, down = z <= f.zTop && storey > 0;
    if ((!up && !down) || !ends(f, x) || !ends(f, nx) || !home.inside) return false;
    if (gone('flightGone', home, up ? storey : storey - 1)) return false;
    flight = up ? storey : storey - 1;
    walking = home;
    climbZ = nz;
    return true;
  }

  /* asks what of a house has come down (building-damage.js) */
  function gone(what, home, level, x, z) {
    return !!(RC.buildingDamage && RC.buildingDamage[what] && RC.buildingDamage[what](home.shell, level, x, z));
  }

  /* what he stood on has fallen: he is on the ground floor */
  function dropped(home, at) {
    return walking === home && (flight >= 0 ? gone('flightGone', home, flight) :
      storey > 0 && gone('floorGone', home, storey, at.x, at.z));
  }

  /* Walks him along the flight he is on, between its wall and its rail. */
  function climb(st, x, z) {
    var f = st.flights[flight];
    /* a finger clear of the outer wall, whose plaster stands INSET into the
       flight: left inside it he counts as stuck on the landing, and a stuck
       man walks through walls */
    var lo = f.x0 + BODY + 0.02 + (st.side < 0 ? INSET : 0);
    var hi = f.x1 - BODY - 0.02 - (st.side > 0 ? INSET : 0);
    x = Math.max(lo, Math.min(hi, x));
    climbZ = z;
    if (z > f.zBottom) { storey = flight; flight = -1; }
    else if (z < f.zTop) { storey = flight + 1; flight = -1; }
    return x;
  }

  /* Let opaque facades fill the depth buffer before shading furniture. */
  function behindWalls(o) {
    if (o.isMesh && !o.renderOrder) o.renderOrder = 1;
  }

  /* Furniture that projects entirely below the sill cannot be seen from
     the street. Cache its bounds in floor coordinates before attaching
     the group to the house. Leave hinged doors and partitions alone. */
  function fittings(floor) {
    floor.traverse(behindWalls);
    var boxes = [];
    floor.children.forEach(function (item) {
      if (floor.userData.doors.some(function (d) { return d.object === item; })) return;
      item.updateMatrixWorld(true);
      item.traverse(function (mesh) {
        if (!mesh.isMesh) return;
        var geo = mesh.geometry;
        if (!geo.boundingBox) geo.computeBoundingBox();
        boxes.push({ item: mesh, box: geo.boundingBox.clone().applyMatrix4(mesh.matrixWorld) });
      });
    });
    return boxes;
  }

  var streetEye = new THREE.Vector3();
  function sightlines(home) {
    var camera = RC.camera && RC.camera.camera;
    if (!camera || !home.upper) return;
    var eye = home.shell.worldToLocal(streetEye.copy(camera.position));
    var plan = home.shell.userData.plan, x = plan.outline[1][0], z = plan.front.z;
    var dx = Math.abs(eye.x) - x, dz = Math.abs(eye.z) - z;
    home.upper.forEach(function (floor) {
      if (!floor || !floor.visible) return;
      var data = floor.userData, windows = data.windows;
      /* No window data was generated for this floor — still streaming, or a
         builder that never made any: leave it as it is and go on to the
         other storeys. */
      if (!windows || !floor.fittings) return;
      if (!windows.length) {
        /* Generated with no windows: a solid wall. From the street only
           what stands in the wall plane itself shows; everything inside
           waits until the viewer is inside, so no view opens through the
           solid wall. */
        var inside = home === active || (dx <= 0 && dz <= 0);
        floor.fittings.forEach(function (entry) {
          var b = entry.box;
          entry.item.visible = inside ||
            b.max.x >= x - 0.015 || b.min.x <= -x + 0.015 ||
            b.max.z >= z - 0.015 || b.min.z <= -z + 0.015;
        });
        return;
      }
      var sill = windows[0][4] - 0.1;
      var below = data.floorY + sill - eye.y;
      var clear = home === active || below <= 0 || (dx <= 0 && dz <= 0);
      floor.fittings.forEach(function (entry) {
        var b = entry.box;
        var over = b.max.y - sill;
        entry.item.visible = clear ||
          (dx > 0 && over * dx >= below * (x - (eye.x > 0 ? b.max.x : -b.min.x))) ||
          (dz > 0 && over * dz >= below * (z - (eye.z > 0 ? b.max.z : -b.min.z)));
      });
    });
  }

  /* Keep the simple upper floors until the whole stack is ready. Build
     one per frame from outside, immediately if the player takes the stairs. */
  function storeys(home) {
    var st = stairsOf(home);
    if (!st || !home.inside) return;
    var on = home === walking && (flight >= 0 || storey > 0);
    if (home.upper && home.upper.length === st.levels.length) return;
    if (!home.upper) home.upper = [null];
    while (home.upper.length < st.levels.length) {
      var made = upperFloor(home, home.upper.length);
      made.fittings = fittings(made);
      home.inside.add(made);
      made.updateMatrixWorld(true);
      home.upper.push(made);
      showValuables(home, home.upper.length - 1);
      if (RC.lanMotion) RC.lanMotion.restore(home, home.upper.length - 1, made);
      if (!on) break;
    }
    var ready = home.upper.length === st.levels.length;
    home.upper.forEach(function (g) { if (g) g.visible = ready; });
  }

  /* The flight under his feet, null on every floor and landing. The body
     and camera follow walkY's continuous grade; only shoe placement and
     his pace need the actual treads. */
  function stairAt(x, z, remoteY) {
    var remote = remoteY !== undefined;
    var home = remote ? nearest(x, z, 12) : active;
    var st = stairsOf(home);
    if (!st || (!remote && (!home.inside || home !== walking || flight < 0))) return null;
    var at = toHome(home, x, z), first = st.flights[0];
    if (!ends(first, at.x) || at.z < first.zTop || at.z > first.zBottom) return null;
    var f = st.flights[flight];
    if (remote) {
      /* The flights overlap in plan. Use the interpolated foot height,
         never the viewer's current flight, to pick the right treads. */
      f = st.flights.find(function (candidate) {
        var y = home.shell.userData.floorY + RC.models.houseStairs.walkY(candidate, at.z);
        return Math.abs(y - remoteY) < 0.35;
      });
    }
    if (!f) return null;
    var origin = toWorld(home, (f.x0 + f.x1) / 2, f.zBottom);
    var m = home.shell.matrixWorld.elements;
    return { x: origin.x, z: origin.z, dx: -m[8], dz: -m[10],
      base: home.shell.userData.floorY + f.from, rise: (f.to - f.from) / f.steps,
      run: (f.zBottom - f.zTop) / f.steps, steps: f.steps, half: (f.x1 - f.x0) / 2 };
  }

  /* On the stairs the camera stays in the well, a little behind him. */
  function stairView(heading) {
    if (!active || active !== walking || flight < 0) return null;
    var st = stairsOf(active), f = st.flights[flight];
    var q = active.shell.getWorldQuaternion(new THREE.Quaternion()).invert();
    var ahead = new THREE.Vector3(-Math.sin(heading), 0, -Math.cos(heading)).applyQuaternion(q);
    var x = (f.x0 + f.x1) / 2, up = ahead.z < 0;
    /* going up under another flight, that one hangs low behind him: stay close */
    var under = up && flight + 1 < st.flights.length;
    var back = (under ? 0.7 : 1.5) * (up ? 1 : -1);
    var z = Math.max(f.zTop - 0.6, Math.min(f.zBottom + 0.6, climbZ + back));
    var floor = active.shell.userData.floorY - active.shell.position.y;
    var walk = RC.models.houseStairs.walkY, floor0 = active.shell.userData.plan.floorY;
    var eye = walk(f, climbZ) + (up ? 1.92 : 2.15);
    /* over a landing it stays under that floor's ceiling */
    if (z > f.zBottom) eye = Math.min(eye, f.from + 2.4);
    if (z < f.zTop) eye = Math.min(eye, f.to + 2.4);
    /* and nowhere through the ceiling over the well, or the steps overhead */
    var above = active.upper && active.upper[flight + 1];
    if (above) eye = Math.min(eye, above.userData.floorY + above.userData.height - floor0 - 0.2);
    if (flight + 1 < st.flights.length) eye = Math.min(eye, walk(st.flights[flight + 1], z) - 0.3);
    return {
      eye: active.shell.localToWorld(new THREE.Vector3(x, floor + eye, z)),
      look: active.shell.localToWorld(new THREE.Vector3(x, floor + walk(f, climbZ) + 1.12, climbZ - back * 0.14))
    };
  }

  /* ---- walls and floors ---- */

  /* He turns a shoulder to get past furniture; walls keep him further off. */
  var SIDEWAYS = 0.19;

  /* how far the body reaches into a box: rounded, so he slides off corners */
  function overlap(box, x, z) {
    var b = box.head || box, r = b.top < 1.5 ? SIDEWAYS : BODY;
    var nx = x - Math.max(b.x0, Math.min(b.x1, x)), nz = z - Math.max(b.z0, Math.min(b.z1, z));
    var d = Math.hypot(nx, nz);
    if (!d) return x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 ? { depth: r, x: 0, z: 0 } : null;
    return d < r ? { depth: r - d, x: nx / d, z: nz / d } : null;
  }

  function blocked(boxes, x, z) {
    for (var i = 0; i < boxes.length; i++) if (overlap(boxes[i], x, z)) return true;
    return false;
  }

  /* ---- beds: he can get up on them, only the headboard stays solid ---- */

  function beds(home) {
    if (home.commercial || upstairs(home)) return null;
    if (!home.beds && home.inside && home.inside.userData.supports && RC.models.bedSupport) {
      var damage = RC.models.interiorDamage;
      home.beds = RC.models.bedSupport.make(home.inside, damage && damage.bareOf.bind(null, home.shell));
      home.beds.beds.forEach(function (bed) {
        /* the frame stands out more along the bed than across it, and most
           at the head */
        var c = bed.collider, alongX = c.x1 - c.x0 - (bed.x1 - bed.x0) > c.z1 - c.z0 - (bed.z1 - bed.z0);
        var k = alongX ? ['x0', 'x1'] : ['z0', 'z1'];
        var low = bed[k[0]] - c[k[0]], high = c[k[1]] - bed[k[1]];
        var head = { x0: c.x0, x1: c.x1, z0: c.z0, z1: c.z1, top: c.top };
        if (low > high) head[k[1]] = bed[k[0]]; else head[k[0]] = bed[k[1]];
        c.head = head;
        bed.headEnd = { axis: alongX ? 'x' : 'z', way: low > high ? -1 : 1,
          at: low > high ? bed[k[0]] : bed[k[1]] };
      });
    }
    return home.beds;
  }

  /* A shoe at spot, its toe (dx, dz) ahead, is drawn back off the
     headboard: past the mattress there it would drop to the floor. */
  function clearHead(spot, dx, dz) {
    var on = active && beds(active);
    if (!on) return;
    var p = toHome(active, spot.x, spot.z);
    var ends = [p, toHome(active, spot.x + dx, spot.z + dz),
      toHome(active, spot.x - dx * 0.6, spot.z - dz * 0.6)];
    on.beds.forEach(function (bed) {
      var c = bed.collider, h = bed.headEnd;
      if (p.x < c.x0 || p.x > c.x1 || p.z < c.z0 || p.z > c.z1) return;
      var over = Math.max.apply(null, ends.map(function (q) { return (q[h.axis] - h.at) * h.way; }));
      if (over <= 0) return;
      var back = p.clone();
      back[h.axis] -= over * h.way;
      active.shell.localToWorld(back);
      spot.x = back.x;
      spot.z = back.z;
    });
  }

  /* something close on both sides of him, as he faces: too narrow to walk
     through square on */
  function narrow(pos, heading) {
    if (!active || !active.inside) return false;
    if (flight >= 0) return false;
    var boxes = data(active).colliders;
    return [1, -1].every(function (side) {
      return [0.25, 0.33, 0.4].some(function (far) {
        var p = toHome(active, pos.x + Math.cos(heading) * far * side, pos.z - Math.sin(heading) * far * side);
        return boxes.some(function (c) {
          var b = c.head || c;
          return p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1;
        });
      });
    });
  }

  /* the feet that stand on a bed press into it: [{ x, z, load }] in the world */
  function press(dt, feet) {
    var b = active && beds(active);
    if (!b) return;
    b.update(dt, feet.map(function (f) {
      var p = toHome(active, f.x, f.z);
      return { x: p.x, z: p.z, load: f.load };
    }));
  }

  /* Small steps, x and z one after the other, so he slides along a wall.
     Whoever stands in one already may walk on: he must get out again. */
  function move(from, pos) {
    var home = active || nearest(pos.x, pos.z, 12);
    if (!home) return;
    /* the walls of the room have the doorway in them */
    if (walking && walking !== home) reset();
    var broken = ruin(home), standing = !broken || broken.whole;
    if (!standing && walking === home) reset();
    function solids() {
      return obstacles(home).filter(function (c) { return !standing || !c.stairs; });
    }
    var a = toHome(home, from.x, from.z), b = toHome(home, pos.x, pos.z);
    if (dropped(home, a)) reset();
    var boxes = solids();
    var n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / STEP));
    var dx = (b.x - a.x) / n, dz = (b.z - a.z) / n, x = a.x, z = a.z;
    var angle = door(home).angle;
    beds(home);
    function free(nx, nz) {
      if (blocked(boxes, nx, nz)) return false;
      if (home === walking && flight < 0 && storey > 0 && gone('floorGone', home, storey, nx, nz)) return false;
      if (!home.inside || upstairs(home)) return true;
      var near = leafDistance(home, angle, nx, nz);
      return near >= BODY || near >= leafDistance(home, angle, x, z);
    }
    for (var i = 0; i < n; i++) {
      if (flight >= 0 && walking === home) {
        var was = storey;
        x = climb(stairsOf(home), x + dx, z + dz);
        z += dz;
        if (flight < 0) { storey !== was && storeys(home); boxes = solids(); }
        continue;
      }
      var stuck = blocked(boxes, x, z), x0 = x, z0 = z;
      if ((stuck || free(x + dx, z)) && (!standing || ontoStairs(home, x, z, x + dx, z))) x += dx;
      if (flight < 0 && (stuck || free(x, z + dz)) && (!standing || ontoStairs(home, x, z, x, z + dz))) z += dz;
      else if (flight < 0) {
        /* a shoulder on the post of an open door: he slips past it */
        var off = home.front.x - x;
        if (angle > 1.2 && Math.abs(off) < 0.55 && Math.abs(z - home.front.z) < 0.6) {
          var side = x + (off < 0 ? -1 : 1) * Math.min(Math.abs(off), Math.abs(dz));
          if (free(side, z)) x = side;
        }
      }
      /* at an end of the flight, a little to one side of it: line him up */
      var st = stairsOf(home), f = st && st.flights[0];
      if (f && flight < 0 && z === z0 && dz && x > f.x0 - 0.25 && x < f.x1 + 0.25 && !ends(f, x) &&
          (dz < 0 ? z >= f.zBottom && z + dz < f.zBottom : z <= f.zTop && z + dz > f.zTop)) {
        var line = x + Math.max(-Math.abs(dz), Math.min(Math.abs(dz), (f.x0 + f.x1) / 2 - x));
        if (free(line, z)) x = line;
      }
      /* stopped dead on a corner: round it */
      if (!stuck && x === x0 && z === z0) {
        var round = push(x + dx, z + dz);
        var step = Math.hypot(round.x - x, round.z - z);
        if (step > 0.002 && step <= Math.hypot(dx, dz) * 1.5 && free(round.x, round.z) &&
            (!standing || ontoStairs(home, x, z, round.x, round.z))) { x = round.x; z = round.z; }
      }
    }
    function push(px, pz) {
      for (var j = 0; j < boxes.length; j++) {
        var o = overlap(boxes[j], px, pz);
        if (o) { px += o.x * (o.depth + 0.001); pz += o.z * (o.depth + 0.001); }
      }
      return { x: px, z: pz };
    }
    var p = toWorld(home, x, z);
    pos.x = p.x;
    pos.z = p.z;
    active = locate(p.x, p.z);
    if (!active) reset();
  }

  /* Share the same collision and stair rules with a remote walker. The
     local player's current room and flight must survive every guest step. */
  function remoteStep(w, from, pos, ms) {
    var near = nearest(from.x, from.z, 12);
    if (near && !near.inside && (!preparing || preparing === near || preparing.inside)) prepare(near);
    var saved = [active, walking, flight, storey, climbZ];
    try {
      active = locate(from.x, from.z);
      walking = active && active === w.room ? active : null;
      flight = walking ? w.flight : -1;
      storey = walking ? w.storey : 0;
      climbZ = walking ? w.climbZ : 0;
      var stair = stairAt(from.x, from.z);
      if (stair) {
        var distance = Math.hypot(pos.x - from.x, pos.z - from.z);
        var limit = RC.models.bedStep.stairSpeed(stair, !(w.pose & 2)) * ms / 1000;
        if (distance > limit) {
          pos.x = from.x + (pos.x - from.x) * limit / distance;
          pos.z = from.z + (pos.z - from.z) * limit / distance;
        }
      }
      RC.player.stopAtWalls(from, pos);
      var remote = walking;
      w.room = active;
      w.flight = flight;
      w.storey = storey;
      w.climbZ = climbZ;
      var floor = floorAt(pos.x, pos.z);
      return floor === null ? RC.car.groundHeight(pos.x, pos.z) : floor;
    } finally {
      active = saved[0]; walking = saved[1]; flight = saved[2]; storey = saved[3]; climbZ = saved[4];
      if (remote && remote !== walking) storeys(remote);
      if (walking) storeys(walking);
    }
  }

  /* runs `tryStep` and leaves him in the room and on the storey he was */
  function aside(tryStep) {
    var saved = [active, walking, flight, storey, climbZ];
    try { tryStep(); } finally {
      active = saved[0]; walking = saved[1]; flight = saved[2]; storey = saved[3]; climbZ = saved[4];
    }
  }

  function floorAt(x, z) {
    if (active) {
      if (upstairs(active)) {
        var st = stairsOf(active), f = flight >= 0 && st.flights[flight];
        return active.shell.userData.floorY + (f ?
          RC.models.houseStairs.walkY(f, toHome(active, x, z).z) : st.levels[storey]);
      }
      var on = beds(active), at = on && toHome(active, x, z);
      var bed = at && on.sample(at.x, at.z);
      return active.shell.userData.floorY + (bed ? bed.height : 0);
    }
    var home = nearest(x, z, 10);
    if (!home) return null;
    if (!ray) ray = new THREE.Raycaster();
    ray.set(new THREE.Vector3(x, 0.4, z), new THREE.Vector3(0, -1, 0));
    ray.far = 0.4;
    var hit = ray.intersectObject(home.shell.levels[0].object, true)[0];
    return hit ? hit.point.y : null;
  }

  function cameraRoom(pos, x, z, far) {
    var home = active || nearest(pos.x, pos.z, 16);
    if (!home) return far;
    var a = toHome(home, pos.x, pos.z), b = toHome(home, pos.x + x, pos.z + z);
    var ux = b.x - a.x, uz = b.z - a.z, len = Math.hypot(ux, uz) || 1;
    var best = far, open = home.inside && door(home).angle > 0.02;
    var boxes = obstacles(home);
    function hit(c, grow) {
      var t0 = 0, t1 = best;
      [[a.x, ux / len, c.x0 - grow, c.x1 + grow], [a.z, uz / len, c.z0, c.z1]].forEach(function (s) {
        if (Math.abs(s[1]) < 1e-6) {
          if (s[0] < s[2] || s[0] > s[3]) t1 = -1;
          return;
        }
        var n = (s[2] - s[0]) / s[1], m = (s[3] - s[0]) / s[1];
        t0 = Math.max(t0, Math.min(n, m));
        t1 = Math.min(t1, Math.max(n, m));
      });
      if (t0 <= t1) best = t0;
    }
    for (var i = 0; i < boxes.length; i++) {
      var c = boxes[i];
      /* keep the picture clear of the door posts */
      /* on a flight he stands inside the stairs' own box: it would pull
         the sights back into his head */
      if (c.stairs && flight >= 0 && home === walking) continue;
      if (c.top >= TALL || c.stairs) hit(c, open && c.z1 === home.front.z ? 0.08 : 0);
    }
    /* The cottage's two 17 cm porch posts sit outside the wall boxes.
       Ease in over the shoulder of the sightline before a post crosses
       the player, so grazing a corner cannot snap the camera forward. */
    if (home.kind === 'cottage') {
      var dz = home.front.z + 1.45 - a.z;
      for (var side = -1; side <= 1; side += 2) {
        var dx = home.front.x + side * 1.2 - a.x;
        var along = (dx * ux + dz * uz) / len;
        if (along <= 0 || along - 0.22 >= best) continue;
        var across = Math.abs(dx * uz - dz * ux) / len;
        if (across >= 0.55) continue;
        var k = Math.max(0, (across - 0.2) / 0.35);
        best += (along - 0.22 - best) * (1 - k * k * (3 - 2 * k));
      }
    }
    if (home.inside && !upstairs(home)) {
      var shut = home.front, angle = door(home).angle;
      for (var t = 0.1; t < best; t += 0.08) {
        if (Math.abs(a.z + uz / len * t - shut.z) < 1.1 &&
            leafDistance(home, angle, a.x + ux / len * t, a.z + uz / len * t) < 0.25) best = t;
      }
    }
    return Math.max(0, best);
  }

  /* Glass on every elevation looks into the same rooms as the door.
     The shell and partitions occlude the furniture. Keep a small working
     set with a distance margin so passing a neighbour cannot cause churn. */
  function streetRooms(pos) {
    var nearby = [];
    list.forEach(function (h) {
      var d = pos ? h.shell.position.distanceTo(pos) : Infinity;
      h.distance = d;
      /* houses come before the sheds behind them */
      h.priority = d - (h.near ? 4 : 0) + (h.shell.userData.plan.outbuilding ? 12 : 0);
      h.near = false;
      if (h.priority < 38 && !(RC.buildingDamage && RC.buildingDamage.fallen(h.shell))) nearby.push(h);
    });
    nearby.sort(function (a, b) { return a.priority - b.priority; });
    nearby.length = Math.min(nearby.length, STREET);
    nearby.forEach(function (h) { h.near = true; });
    return nearby;
  }

  function unfinished(h) {
    var st = stairsOf(h);
    return !h.inside || h.job || (st && (!h.upper || h.upper.length < st.levels.length));
  }

  /* a house with a wall broken through, near enough that the hole shows:
     from the player, or from the camera where a scene holds it apart */
  function openedNear(h, eye) {
    return opened.has(h.shell) && !!eye &&
      Math.min(h.distance, h.shell.position.distanceTo(eye)) < 60;
  }

  /* whether the loaded rooms still hold anything visible to show */
  function standing(inside) {
    var found = false;
    inside.traverse(function (o) {
      if (found || !o.isMesh) return;
      for (var p = o; p && p !== inside; p = p.parent) if (!p.visible) return;
      found = true;
    });
    return found;
  }

  function update() {
    var ps = RC.player && RC.player.state;
    var playing = !RC.app || RC.app.getState() === 'play';
    if (playing) swingDoor();
    if (waiting && (!ps || ps.mode !== 'foot' || RC.player.down)) waiting = null;
    active = ps && ps.mode === 'foot' && ps.pos ? locate(ps.pos.x, ps.pos.z) : null;
    if (walking && active !== walking) reset();
    if (walking && flight >= 0) storeys(walking);
    if (RC.interiorDoors) RC.interiorDoors.update(active);
    var pos = ps && (ps.mode === 'foot' ? ps.pos : RC.car.state.pos);
    var nearby = streetRooms(pos);
    var eye = RC.camera && RC.camera.camera ? RC.camera.camera.position : pos;
    function gap(h) { return Math.min(h.distance, h.shell.position.distanceTo(eye)); }
    var holed = list.filter(function (h) {
      h.holed = false;
      return !h.near && openedNear(h, eye) &&
        !(RC.buildingDamage && RC.buildingDamage.fallen(h.shell));
    }).sort(function (a, b) { return gap(a) - gap(b); }).slice(0, HOLED);
    holed.forEach(function (h) { h.holed = true; });
    if (ps && !RC.player.down && playing) {
      /* Do not build the neighbours while exploring a house. */
      /* Keep the basic rooms behind the glass during a road pursuit.
         Furnishing a passing house can upload geometry on the chase frame.
         A player approaching on foot can still enter and prepare rooms. */
      var pursuing = ps.mode === 'driving' && RC.police.state.wanted > 0;
      /* a car has come through the wall: its rooms are wanted now */
      var entered = RC.vehicleBreach && nearby.find(function (h) {
        return !h.inside && RC.vehicleBreach.breached(h.shell);
      });
      /* a wall broken through: its rooms are wanted now, not only in the two
         nearest street views, so the hole shows rooms, not the plain rooms
         kept for houses seen from afar */
      var broken = holed.find(unfinished);
      var home = waiting || entered || (active ? (unfinished(active) && active) :
        broken || (!pursuing && nearby.find(unfinished)));
      if (home && !(waiting && home.inside)) {
        if (!home.inside || home.job) prepare(home);
        else storeys(home);
      }
      if (waiting && waiting.inside) {
        var asked = waiting;
        waiting = null;
        toggle(asked);
      }
    }
    list.forEach(function (h) {
      var down = !!RC.buildingDamage && RC.buildingDamage.fallen(h.shell);
      /* the ruin's own copy of the rooms is up and shows instead */
      var ready = down && RC.buildingDamage.furnished(h.shell);
      /* From the first bay that falls until that copy is published the rooms
         still standing stay in view just as they were; a house with nothing
         left in its rooms, or none loaded, shows what it showed before. */
      var furnished = !!h.inside && (down
        ? !ready && h.inside.visible && standing(h.inside)
        : (h === active || h.near || openedNear(h, eye) || (door(h).angle > 0.001 && h.distance < 60)));
      if (h.inside) h.inside.visible = furnished;
      if (furnished) sightlines(h);
      if (down && h === active) data(h).doors.forEach(function (d) {
        RC.buildingDamage.follow(h.shell, d.object);
      });
      if (h.shell.userData.rooms) h.shell.userData.rooms(!furnished && !ready,
        !((furnished || ready) && h.upper && h.upper[1] && h.upper[1].visible));
      /* the plaque marks a shut door from the street */
      if (h.sign) h.sign.visible = h !== active && door(h).angle < 0.05 && !down;
    });
    var on = ps && ps.pos && ps.mode === 'foot' && !RC.player.down && !RC.player.touch() &&
      playing && !(RC.weapons && RC.weapons.state.aiming);
    var a = on ? action(ps.pos) : null;
    if (!hintEl) {
      if (!a) return;
      hintEl = document.createElement('div');
      hintEl.className = 'shop-msg';
      hintEl.style.top = '80%';
      document.body.appendChild(hintEl);
    }
    hintEl.style.display = a ? '' : 'none';
    if (a && hintEl.textContent !== a.hint) hintEl.textContent = a.hint;
  }

  if (window.addEventListener) window.addEventListener('rc:structure-restored', restored);
  /* a wall broken through or its skin gone: the rooms behind the hole are
     wanted while the hole can be seen */
  function wantRooms(event) {
    var body = event.detail && event.detail.body;
    if (body) opened.add(body);
  }
  if (window.addEventListener) {
    window.addEventListener('rc:structure-damaged', wantRooms);
    window.addEventListener('rc:wall-holed', wantRooms);
  }

  return {
    furnish: furnish,
    /* does move() look after this house, or is it just a solid ruin? */
    open: function (shell) { return list.some(function (h) { return h.shell === shell && !shut(h); }); },
    remoteStep: remoteStep, aside: aside,
    add: add, shelter: shelter, survey: survey, list: list, action: action, move: move, press: press, clearHead: clearHead, narrow: narrow, floorAt: floorAt,
    data: data, level: level, looted: looted, height: height, ceiling: ceiling, stairView: stairView, stairAt: stairAt,
    upstairs: function () { return !!active && upstairs(active); },
    cameraRoom: cameraRoom, depth: depth, threshold: threshold, fromFront: fromFront, update: update, clear: clear,
    get active() { return active; }
  };
})();
