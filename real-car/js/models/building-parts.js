/* Real Car — js/models/building-parts.js: a building as the posts, walls,
 * openings, lintels and floors it is put together from, for whatever breaks
 * it.
 *
 * A generator opts its building in with
 *   userData.construction = { walls: material, windows: material,
 *                             doors: material }
 * (windows and doors default to the walls') next to the userData.plan it
 * already has (outline, windows [x, z, w, h, sill], front door, further doors
 * [x, z, w, h, material?], openings [x, z, w, h] bays that stay open).
 * userData.partsPlan, where set, is read in plan's stead: a business's
 * premises (js/shop-access.js) replace plan with one for its rooms.
 * Materials: timber, shopfront, masonry, steel. userData.wallHeight is floor
 * to ceiling. A collision child tied to its shell with userData.shell is
 * registered, hit and mended as the shell itself.
 *
 * RC.buildingParts.register(shell) -> { floor, top, faces, parts } or null if
 * it did not opt in
 *   face  { alongX, from, to, plane, out, parts }: one side of the outline,
 *         along x or z from..to at `plane`, outside towards `out`; its parts
 *         are the wall, window and door stretches of the ground floor
 *   part  { id, kind: post|wall|window|door|lintel|floor, shape, material,
 *         mass, anchored, links, u0, u1 }: shape [x0, x1, y0, y1, z0, z1] in
 *         the building's frame is what it owns of the drawn shell and of what
 *         is solid; anchored parts stand on the ground, the others on the
 *         parts they link to, never on a window or door; u0..u1 is its
 *         stretch of a side
 * .loads(shell)       { floor: kg/m2, wall: kg/m } by its parts, or null
 * .span(face, u)      { from, to, holds }: the stretch about u that one car
 *                     can break, holds in J per metre; null where none can
 * .hit(shell, rect)   breaks what of the ground floor rect reaches into ->
 *                     { boxes, debris }: boxes (as shape) of the drawn shell
 *                     that go, debris the kinds that fly
 * .supported(shell)   the ids of the parts that still reach the ground
 * .mend(shell)        as built again; all buildings without one
 *
 * A civic canopy (userData.structure.canopy, registered by
 * js/models/civic-structure.js) is read the same way, without a wall plan:
 * .canopy(body)       { parts, frame } — each column an anchored post, each
 *                     roof span linked to the columns that carry its outer
 *                     edge; every part's shape is the box it owns of the
 *                     drawn canopy, its local hit volume, and carries the
 *                     holds of its material. Null where there is no canopy.
 * .canopySupported(body, gone)  the ids that still reach the ground through
 *                     a standing column, gone a Set of ids */
window.RC = window.RC || {};
RC.buildingParts = (function () {
  'use strict';

  /* holds: J a car must bring for each metre, none stops it; density kg/m3 */
  var MATERIALS = {
    timber: { holds: 35000, density: 450, debris: 'timber' },
    shopfront: { holds: 20000, density: 250, debris: 'glass' },
    masonry: { density: 1800, debris: 'masonry' },
    /* the piers, mullions and roller doors of the shops and workshops:
       stouter than timber, and they come down as masonry-colored debris */
    steel: { holds: 60000, density: 7800, debris: 'masonry' }
  };
  var DOOR = { w: 0.96, h: 2.16 };
  var WALL_HEIGHT = 3;           /* m, where the generator does not say */
  var THICK = 0.25;              /* m of wall */
  var POST = 0.3;                /* m of each corner that carries the house */
  var SLAB = 0.2;                /* m of floor over the rooms */
  var BEARING = 0.3;             /* m of wall that still holds a lintel up */
  var ON = 0.05;                 /* m, an opening lies on its wall's line */
  var IN = 0.3, OUT = 0.4;       /* m about the wall that frames and sills reach */
  var HEAD = 0.15;               /* m of frame over an opening */
  var SILL = 0.02;               /* m above the floor, which stays */

  var made = new WeakMap();
  var damage = new Map();        /* shell -> { cuts: id -> [[u0, u1]], gone: Set } */

  /* a collision child (a garage wall, a shop solid) stands for its shell:
     a hit on one lands on the visible part of the whole */
  function rootOf(shell) {
    var seen = shell, guard = 0;
    while (seen && seen.userData && seen.userData.shell && guard++ < 8) seen = seen.userData.shell;
    return seen || shell;
  }

  function sides(outline) {
    return outline.map(function (a, i) {
      var b = outline[(i + 1) % outline.length], alongX = a[1] === b[1];
      var k = alongX ? 0 : 1, sign = Math.sign(b[k] - a[k]);
      return { alongX: alongX, from: Math.min(a[k], b[k]), to: Math.max(a[k], b[k]),
        plane: a[1 - k], out: alongX ? sign : -sign };
    });
  }

  function box(face, u0, u1, y0, y1, d0, d1) {
    var near = Math.min(d0, d1), far = Math.max(d0, d1);
    return face.alongX ? [u0, u1, y0, y1, near, far] : [near, far, y0, y1, u0, u1];
  }

  function part(id, kind, shape, material, anchored) {
    var volume = (shape[1] - shape[0]) * (shape[3] - shape[2]) * (shape[5] - shape[4]);
    return { id: id, kind: kind, shape: shape, material: material,
      mass: volume * MATERIALS[material].density, anchored: anchored, links: [] };
  }

  function link(a, b) {
    a.links.push(b.id);
    b.links.push(a.id);
  }

  /* One side between its corner posts: its openings, the wall between them,
     and the lintels, each resting on what stands or spans beside it. */
  function build(body, face, i, openings, walls, posts) {
    var from = face.from + POST, to = face.to - POST, at = from, bears = posts[0];
    function add(kind, u0, u1, y0, y1, material, anchored) {
      var p = part('f' + i + '/' + body.parts.length, kind,
        box(face, u0, u1, y0, y1, face.plane - face.out * THICK, face.plane), material, anchored);
      p.u0 = u0;
      p.u1 = u1;
      body.parts.push(p);
      return p;
    }
    function carry(p) {
      link(bears, p);
      bears = p;
    }
    function wall(u1) {
      if (u1 - at < 0.001) return;
      var p = add('wall', at, u1, body.floor, body.top, walls, true);
      face.parts.push(p);
      carry(p);
    }
    openings.filter(function (o) {
      var u = face.alongX ? o.x : o.z, d = face.alongX ? o.z : o.x;
      return Math.abs(d - face.plane) < ON && u > face.from && u < face.to;
    }).map(function (o) {
      var u = face.alongX ? o.x : o.z;
      return { kind: o.kind, u0: Math.max(from, u - o.w / 2), u1: Math.min(to, u + o.w / 2),
        material: o.material, top: o.top };
    }).sort(function (a, b) { return a.u0 - b.u0; }).forEach(function (o) {
      var u0 = Math.max(at, o.u0);
      if (o.u1 - u0 < 0.001) return;
      wall(u0);
      if (o.kind === 'open') {
        /* a drive-in bay: no fitting in it, only the header over it */
        carry(add('lintel', u0, o.u1, o.top, Math.max(o.top + HEAD, body.top), walls, false));
        at = o.u1;
        return;
      }
      var fitting = add(o.kind, u0, o.u1, body.floor, o.top, o.material, true);
      face.parts.push(fitting);
      var lintel = add('lintel', u0, o.u1, o.top, Math.max(o.top + HEAD, body.top), walls, false);
      link(fitting, lintel);
      carry(lintel);
      at = o.u1;
    });
    wall(to);
    link(bears, posts[1]);
  }

  function register(shell) {
    shell = rootOf(shell);
    var known = made.get(shell);
    if (known) return known;
    var data = shell.userData, how = data.construction, plan = data.partsPlan || data.plan;
    if (!how || !plan) return null;
    var floor = data.floorY || plan.floorY || 0, door = data.doorSize || DOOR;
    var openings = (plan.windows || []).map(function (w) {
      return { kind: 'window', x: w[0], z: w[1], w: w[2], top: floor + (w[4] || 0) + w[3],
        material: w[5] || how.windows || how.walls };
    });
    if (plan.front) {
      openings.push({ kind: 'door', x: plan.front.x, z: plan.front.z, w: door.w, top: floor + door.h,
        material: how.doors || how.walls });
    }
    /* further doors: [x, z, width, height, material?] */
    (plan.doors || []).forEach(function (d) {
      openings.push({ kind: 'door', x: d[0], z: d[1], w: d[2], top: floor + (d[3] || door.h),
        material: d[4] || how.doors || how.walls });
    });
    /* bays that stay open: [x, z, width, height], under a header */
    (plan.openings || []).forEach(function (o) {
      openings.push({ kind: 'open', x: o[0], z: o[1], w: o[2], top: floor + o[3],
        material: how.walls });
    });
    var body = { floor: floor, top: floor + (data.wallHeight || WALL_HEIGHT),
      faces: sides(plan.outline), parts: [] };
    var xs = plan.outline.map(function (p) { return p[0]; });
    var zs = plan.outline.map(function (p) { return p[1]; });
    var posts = plan.outline.map(function (p, i) {
      var post = part('post' + i, 'post', [p[0] - POST / 2, p[0] + POST / 2, floor, body.top,
        p[1] - POST / 2, p[1] + POST / 2], how.walls, true);
      body.parts.push(post);
      return post;
    });
    body.faces.forEach(function (face, i) {
      face.parts = [];
      var ends = [posts[i], posts[(i + 1) % posts.length]];
      /* in the order of u, whichever way round the outline goes */
      if (ends[0].shape[face.alongX ? 0 : 4] > ends[1].shape[face.alongX ? 0 : 4]) ends.reverse();
      build(body, face, i, openings, how.walls, ends);
    });
    var over = part('floor1', 'floor', [Math.min.apply(null, xs), Math.max.apply(null, xs),
      body.top - SLAB, body.top, Math.min.apply(null, zs), Math.max.apply(null, zs)], how.walls, false);
    body.parts.forEach(function (p) {
      if (p.kind === 'post' || p.kind === 'wall') link(over, p);
    });
    body.parts.push(over);
    made.set(shell, body);
    return body;
  }

  function span(face, u) {
    var found = null;
    face.parts.forEach(function (p) {
      var holds = MATERIALS[p.material].holds;
      if (found && p.u0 - found.to < 0.001 && found.holds === holds) found.to = p.u1;
      else if (!found || u > found.to) found = holds ? { from: p.u0, to: p.u1, holds: holds } : null;
    });
    return found && u >= found.from && u <= found.to ? found : null;
  }

  function reached(body, gone) {
    var byId = new Map(body.parts.map(function (p) { return [p.id, p]; }));
    var held = new Set(), next = body.parts.filter(function (p) { return p.anchored && !gone.has(p.id); });
    next.forEach(function (p) { held.add(p.id); });
    while (next.length) {
      var p = next.pop();
      if (p.kind === 'window' || p.kind === 'door') continue;   /* carries nothing */
      p.links.forEach(function (id) {
        if (held.has(id) || gone.has(id)) return;
        held.add(id);
        next.push(byId.get(id));
      });
    }
    return held;
  }

  /* how much of a part's stretch the cuts have left */
  function left(p, cuts) {
    var at = p.u0, gap = 0;
    cuts.slice().sort(function (a, b) { return a[0] - b[0]; }).forEach(function (c) {
      var a = Math.max(at, c[0]), b = Math.min(p.u1, c[1]);
      if (b > a) { gap += b - a; at = b; }
    });
    return p.u1 - p.u0 - gap;
  }

  function hit(shell, rect) {
    shell = rootOf(shell);
    var body = register(shell), boxes = [], debris = new Set();
    if (!body) return { boxes: boxes, debris: [] };
    var state = damage.get(shell) || { cuts: new Map(), gone: new Set() };
    damage.set(shell, state);
    function fitted(f, u0, u1, y0, y1) {
      boxes.push(box(f, u0, u1, y0, y1, f.plane - f.out * IN, f.plane + f.out * OUT));
    }
    body.faces.forEach(function (f) {
      var lo = f.alongX ? rect.z0 : rect.x0, hi = f.alongX ? rect.z1 : rect.x1;
      if (f.plane < lo || f.plane > hi) return;
      f.parts.forEach(function (p) {
        var a = Math.max(p.u0, f.alongX ? rect.x0 : rect.z0);
        var b = Math.min(p.u1, f.alongX ? rect.x1 : rect.z1);
        if (b <= a) return;
        debris.add(MATERIALS[p.material].debris);
        var cuts = state.cuts.get(p.id) || [];
        state.cuts.set(p.id, cuts.concat([[a, b]]));
        if (left(p, state.cuts.get(p.id)) < Math.min(BEARING, p.u1 - p.u0)) state.gone.add(p.id);
        if (p.kind !== 'wall') fitted(f, a, b, body.floor + SILL, p.shape[3] + HEAD);
      });
    });
    var held = reached(body, state.gone);
    body.parts.forEach(function (p) {
      if (held.has(p.id) || state.gone.has(p.id)) return;
      /* nothing under it any more: it comes down with what was hit */
      state.gone.add(p.id);
      debris.add(MATERIALS[p.material].debris);
      var f = body.faces[+p.id.slice(1, p.id.indexOf('/'))];
      if (f) fitted(f, p.u0, p.u1, p.shape[2], p.shape[3]);
    });
    return { boxes: boxes, debris: Array.from(debris) };
  }

  /* what frameOf loads the walls with: kg on a square metre of floor, and on
     a metre of outer wall one storey high; null if it did not opt in */
  function loads(shell) {
    var body = register(shell);
    if (!body) return null;
    var wall = 0, floor = null;
    body.parts.forEach(function (p) {
      if (p.kind === 'floor') floor = p;
      else wall += p.mass;
    });
    var s = floor.shape;
    return { floor: floor.mass / ((s[1] - s[0]) * (s[5] - s[4])),
      wall: wall / body.faces.reduce(function (n, f) { return n + f.to - f.from; }, 0) };
  }

  function supported(shell) {
    shell = rootOf(shell);
    var body = register(shell), state = damage.get(shell);
    return body ? reached(body, state ? state.gone : new Set()) : new Set();
  }

  function mend(shell) {
    if (shell) damage.delete(rootOf(shell));
    else damage.clear();
  }

  /* ---- canopies ---- */

  /* The canopy of a civic building as parts of the same kind as a wall
     plan's. Each column is an anchored post whose shape is the box it owns
     of the drawn canopy — its local hit volume; each roof span links to
     the columns that carry its outer edge, the joints between them. The
     wall the spans root in is the hinge the frame records, not a load
     path: a cantilever comes down once no column carries it. */
  var canopies = new WeakMap();
  function canopy(body) {
    if (!body || !body.userData) return null;
    var known = canopies.get(body);
    if (known) return known;
    var frame = body.userData.structure && body.userData.structure.canopy;
    if (!frame || !frame.columns || !frame.roof) return null;
    function material(name, fallback) { return MATERIALS[name] ? name : fallback; }
    var parts = [];
    frame.columns.forEach(function (c, i) {
      var p = part('column' + i, 'post',
        [c.x - c.r, c.x + c.r, c.y0, c.y1, c.z - c.r, c.z + c.r],
        material(frame.columnsMaterial, 'masonry'), true);
      p.holds = MATERIALS[p.material].holds;
      parts.push(p);
    });
    frame.roof.forEach(function (span, j) {
      var p = part(span.id || 'roof' + j, 'floor', span.box,
        material(frame.roofMaterial, 'timber'), false);
      p.holds = MATERIALS[p.material].holds;
      (span.columns || []).forEach(function (i) {
        if (parts[i] && parts[i].kind === 'post') link(parts[i], p);
      });
      parts.push(p);
    });
    var made = { parts: parts, frame: frame };
    canopies.set(body, made);
    return made;
  }

  /* the ids of the canopy parts that still reach the ground through a
     standing column; gone is a Set of ids */
  function canopySupported(body, gone) {
    var c = canopy(body);
    return c ? reached(c, gone || new Set()) : new Set();
  }

  return { register: register, span: span, hit: hit, loads: loads, supported: supported,
    mend: mend, canopy: canopy, canopySupported: canopySupported };
})();
