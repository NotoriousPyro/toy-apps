/* One street-house storey per request. Coordinates are local to the shell,
   heights on the walking and furniture boxes relative to this floor. The
   furnishing, the household's colours and the baked light come from
   models/upper-furnishings.js, to the standard of the ground floor. */
(function () {
  'use strict';
  var models = RC.models;

  /* Upper front bays repeat the back wall without a ground-floor doorway.
     A pane takes half a bay. Use the unbroken bays from streetPlan. */
  function count(plan, axis, half, span) {
    var pane = plan.windows.find(function (w) { return w[axis] === -half; });
    return Math.round(span / (2 * pane[2]));
  }

  /* The fixed fittings as parts, so their light can be baked once the
     rooms are known. box() takes the plan's own metres and mirrors them;
     part() takes shell metres raw. */
  function batch(map) {
    var parts = [];
    var cube = new THREE.BoxGeometry(), oval = new THREE.SphereGeometry(0.5, 12, 8);
    var tint = new THREE.Color();
    /* the same texture scale interiors.js gives the ground floor */
    var sizes = models.interiors.TILE || {}, tile = sizes[map || 'plaster'] || 3;
    function part(x, y, z, w, h, d, css, round, glow) {
      var shape = round ? oval : cube, a = shape.attributes;
      var n = a.position.count;
      var pos = new Float32Array(n * 3), nor = new Float32Array(n * 3),
        uv = new Float32Array(n * 2), idx = new Uint16Array(shape.index.count);
      tint.set(css);
      for (var i = 0; i < n; i++) {
        var v = a.position.getY(i) + 0.5;
        pos[i * 3] = x + w * a.position.getX(i);
        pos[i * 3 + 1] = y + h * v;
        pos[i * 3 + 2] = z + d * a.position.getZ(i);
        var nx = a.normal.getX(i), ny = a.normal.getY(i), nz = a.normal.getZ(i);
        nor[i * 3] = nx; nor[i * 3 + 1] = ny; nor[i * 3 + 2] = nz;
        uv[i * 2] = (nx ? pos[i * 3 + 2] : pos[i * 3]) / tile;
        uv[i * 2 + 1] = (ny ? pos[i * 3 + 2] : pos[i * 3 + 1]) / tile;
      }
      for (var j = 0; j < shape.index.count; j++) idx[j] = shape.index.getX(j);
      parts.push({ pos: pos, nor: nor, uv: uv, idx: idx, map: map || 'plaster',
        css: [tint.r, tint.g, tint.b], glow: glow || 0, gloss: map === 'planks' ? 0.22 : 0 });
    }
    return { part: part, parts: parts };
  }

  var BEHIND = 0.01;   /* m, the floor's own parts stop short of the footprint */

  /* The shell's wall is all there is at the footprint: a slab or a partition
     drawn flush with it flickers through as a dark seam across the front. */
  function within(into, X, Z) {
    function part(x, y, z, w, h, d, css, round, glow) {
      var x0 = Math.max(x - w / 2, BEHIND - X), x1 = Math.min(x + w / 2, X - BEHIND);
      var z0 = Math.max(z - d / 2, BEHIND - Z), z1 = Math.min(z + d / 2, Z - BEHIND);
      return into.part((x0 + x1) / 2, y, (z0 + z1) / 2, x1 - x0, h, z1 - z0, css, round, glow);
    }
    return { part: part, parts: into.parts };
  }

  var shadow;
  function contact() {
    if (!shadow) {
      var c = document.createElement('canvas');
      c.width = c.height = 64;
      var ctx = c.getContext('2d'), fade = ctx.createRadialGradient(32, 32, 10, 32, 32, 32);
      fade.addColorStop(0, '#20130699');
      fade.addColorStop(1, '#20130600');
      ctx.fillStyle = fade;
      ctx.fillRect(0, 0, 64, 64);
      shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 1.55),
        new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
      shadow.rotation.x = -Math.PI / 2;
    }
    return shadow.clone();
  }

  /* With draw(x, y, z, w, h, d, css, round) nothing is made: draw gets every
     fixed part, standing on y, and the group holds an empty object with
     userData.item in the place of each piece of furniture. */
  /* build(), in steps for who must not be held up: yields between the rooms
     and the baking, and returns the same floor. */
  function* stages(plan, k, draw) {
    var stairs = plan.stairs;
    if (!stairs || k < 1 || k >= stairs.levels.length) return null;
    var UF = models.upperFurnishings;
    var variant = Number(plan.kind.split(':')[1]), m = variant % 2 ? -1 : 1;
    var X = plan.outline[1][0], Z = plan.front.z;
    var nx = count(plan, 1, Z, X * 2), nz = count(plan, 0, X, Z * 2);
    var bayX = 2 * X / nx, bayZ = 2 * Z / nz;
    var height = Number(plan.kind.split(':')[4]);
    var pitch = (height - plan.floorY) / stairs.levels.length;
    var y = stairs.levels[k], next = stairs.levels[k + 1];
    /* The eaves have a solid 16 cm soffit across the whole footprint. */
    var H = (next ? next - 0.055 : height - plan.floorY - 0.17) - y;
    var sill = k * pitch - y + pitch / 4, head = sill + pitch * 0.5625;
    var g = new THREE.Group();
    var fixed = within(draw ? { part: draw, parts: null } : batch('plaster'), X, Z);
    var floors = draw ? { planks: fixed, tiles: fixed }
      : { planks: within(batch('planks'), X, Z), tiles: within(batch('tiles'), X, Z) };
    g.name = 'upper-' + plan.kind + '-' + k;
    g.position.y = plan.floorY + y;
    var data = g.userData = {
      kind: plan.kind, floorY: g.position.y, height: H, rooms: [], windows: [],
      doors: [], colliders: [], supports: [], valuables: []
    };
    var white = '#fffaf0', trim = '#f3f0e8', brass = '#d6aa65';
    var style = (variant + k + nx + nz) % 3;
    var funcs = UF.functions(variant, k, style);
    var theme = UF.themeOf(variant);
    function wallCss(func) { return theme.wall[UF.TINT[func] || 0]; }

    function box(x, y0, z, w, h, d, color, round, glow) {
      fixed.part(x * m, y0, z, w, h, d, color, round, glow);
    }
    function bounds(x, z, w, d, top) {
      return { x0: x * m - w / 2, x1: x * m + w / 2, z0: z - d / 2, z1: z + d / 2, top: top };
    }
    function solid(x, z, w, d, top) {
      var b = bounds(x, z, w, d, top);
      data.colliders.push(b);
      return b;
    }
    function slab(bottom, hole, css) {
      function panel(a, b, c, d) {
        if (b <= a || d <= c) return;
        fixed.part((a + b) / 2, bottom, (c + d) / 2, b - a, 0.04, d - c, css);
      }
      if (!hole) return panel(-X, X, -Z, Z);
      panel(-X, hole.x0, -Z, Z);
      panel(hole.x1, X, -Z, Z);
      panel(hole.x0, hole.x1, -Z, hole.z0);
      panel(hole.x0, hole.x1, hole.z1, Z);
    }
    var well = data.opening = stairs.openings[k - 1];
    data.well = well;
    /* These guards are drawn with the flight, but obstruct this floor. */
    solid(m * (stairs.side > 0 ? well.x0 : well.x1) - 0.04,
      (well.z0 + well.z1) / 2, 0.06, well.z1 - well.z0, 1.01);
    if (!next) solid(m * (well.x0 + well.x1) / 2, well.z1, well.x1 - well.x0, 0.06, 1.01);
    slab(-0.04, well, '#866044');
    slab(H, stairs.openings[k], white);

    /* The rooms of this floor, known before the walls are drawn so every
       surface can take its own room's colour. a..d are the plan's metres;
       the room itself is kept in shell metres, as its users expect. */
    var split = nx % 2 ? bayX / 2 : 0;
    var end = (variant + k) % 2 ? 1 : -1;
    var cross = nz % 2 ? -end * bayZ / 2 : 0;
    var rects = [];
    function rect(name, func, a, b, c, d) {
      var r = bounds((a + b) / 2, (c + d) / 2, b - a, Math.abs(d - c), H);
      r.name = name;
      r['function'] = func;
      r.pre = { x0: Math.min(a, b), x1: Math.max(a, b), z0: Math.min(c, d), z1: Math.max(c, d) };
      r.windows = []; r.lamps = []; r.bright = 1; r.lit = 1;
      rects.push(r);
      data.rooms.push(r);
      return r;
    }
    rect('landing', funcs.landing, -X, split, -Z, Z);
    rect(funcs.main, funcs.main, split, X, cross, end * Z);
    rect('bath', 'bath', split, X, -end * Z, cross);
    function roomAtPre(x, z) {
      for (var i = 0; i < rects.length; i++) {
        var p = rects[i].pre;
        if (x >= p.x0 - 0.01 && x <= p.x1 + 0.01 && z >= p.z0 - 0.01 && z <= p.z1 + 0.01) return rects[i];
      }
      return rects[0];
    }

    var curtains = [], leaves = [];

    function exterior(alongX, sign) {
      var n = alongX ? nx : nz, bay = alongX ? bayX : bayZ;
      var edge = (alongX ? Z : X) * sign;
      function strip(at, width, bottom, top, depth, inset, color, glow) {
        var line = edge - sign * inset;
        box(alongX ? at : line, bottom, alongX ? line : at,
          alongX ? width : depth, top - bottom, alongX ? depth : width, color, false, glow);
      }
      /* a span strip, cut where the rooms along the wall change colour */
      function spans(at0, at1, bottom, top, depth, inset) {
        var cuts = [at0, at1];
        rects.forEach(function (r) {
          var lo = alongX ? r.pre.x0 : r.pre.z0, hi = alongX ? r.pre.x1 : r.pre.z1;
          if (lo > at0 && lo < at1) cuts.push(lo);
          if (hi > at0 && hi < at1) cuts.push(hi);
        });
        cuts.sort(function (a, b) { return a - b; });
        for (var i = 0; i < cuts.length - 1; i++) {
          var a = cuts[i], b = cuts[i + 1];
          if (b - a < 0.001) continue;
          var mid2 = (a + b) / 2, line = edge - sign * inset;
          var room = roomAtPre(alongX ? mid2 : line, alongX ? line : mid2);
          strip(mid2, b - a, bottom, top, depth, inset, wallCss(room['function']));
        }
      }
      var span = n * bay;
      solid(alongX ? 0 : edge, alongX ? edge : 0, alongX ? span : 0.2, alongX ? 0.2 : span, H);
      spans(-span / 2, span / 2, 0, sill, 0.09, 0.055);
      spans(-span / 2, span / 2, head, H, 0.09, 0.055);
      strip(0, span, 0, 0.11, 0.04, 0.11, trim);
      for (var i = 0; i < n; i++) {
        var at = (i + 0.5) * bay - span / 2;
        data.windows.push([m * (alongX ? at : edge), alongX ? edge : at, bay / 2, head - sill, sill]);
        [-1, 1].forEach(function (side) {
          var pat = at + side * bay * 0.375, pline = edge - sign * 0.055;
          var prot = roomAtPre(alongX ? pat : pline, alongX ? pline : pat);
          strip(pat, bay / 4, sill, head, 0.09, 0.055, wallCss(prot['function']));
          strip(at + side * bay / 4, 0.075, sill, head, 0.12, 0.065, white);
        });
        /* curtains where the room behind the window keeps drapes */
        var wline = edge - sign * 0.25;
        var wroom = UF.roomAt(data.rooms, m * (alongX ? at : wline), alongX ? wline : at);
        if (wroom && wroom['function'] !== 'bath') {
          strip(at, bay / 2 + 0.62, head + 0.08, head + 0.112, 0.032, 0.25, '#493423');
          [-1, 1].forEach(function (side) {
            var line = edge - sign * 0.25, offset = at + side * bay / 4;
            curtains.push({ item: ['curtain', { css: theme.drape }],
              x: m * (alongX ? offset : line), z: alongX ? line : offset,
              dx: m * (alongX ? 0 : -sign), dz: alongX ? -sign : 0,
              bottom: 0.08, scaleY: head });
          });
        }
        strip(at, 0.045, sill, head, 0.055, 0.06, white);
        strip(at, bay / 2 + 0.2, sill - 0.055, sill, 0.19, 0.1, white);
        strip(at, bay / 2 + 0.12, head - 0.12, head + 0.07, 0.065, 0.13, '#d6c6aa');
      }
    }

    [-1, 1].forEach(function (s) { exterior(true, s); exterior(false, s); });

    /* The partition between the main room and the bath, in each room's
       colour, with its baseboards. */
    var mid = (split + X) / 2, partW = X - split;
    box(mid, 0, cross + end * 0.035, partW, H, 0.07, wallCss(funcs.main));
    box(mid, 0, cross - end * 0.035, partW, H, 0.07, wallCss('bath'));
    solid(mid, cross, partW, 0.14, H);
    box(mid, 0, cross + end * 0.085, partW, 0.11, 0.03, trim);
    box(mid, 0, cross - end * 0.085, partW, 0.11, 0.03, trim);

    /* A ceiling fixture in every room: a brass ring and a glowing bowl. */
    rects.forEach(function (r) {
      var cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
      fixed.part(cx, H - 0.06, cz, 0.44, 0.06, 0.44, brass, true);
      fixed.part(cx, H - 0.1, cz, 0.38, 0.08, 0.38, white, true, 1.05);
      r.lamps.push({ p: [cx, H - 0.08, cz], power: 1 });
    });

    function doorway(name, hinge, dir, start, far) {
      var width = 0.94, top = Math.min(2.03, H - 0.04);
      var room = null;
      rects.forEach(function (r) { if (r.name === name) room = r; });
      var roomCss = room ? wallCss(room['function']) : white;
      function wall(a, b) {
        var length = Math.abs(b - a), mid2 = (a + b) / 2;
        box(split - 0.035, 0, mid2, 0.07, H, length, wallCss(funcs.landing));
        box(split + 0.035, 0, mid2, 0.07, H, length, roomCss);
        solid(split, mid2, 0.14, length, H);
        box(split - 0.085, 0, mid2, 0.03, 0.11, length, trim);
        box(split + 0.085, 0, mid2, 0.03, 0.11, length, trim);
      }
      wall(start, hinge);
      wall(hinge + dir * width, far);
      box(split, top, hinge + dir * width / 2, 0.19, H - top, width, white);
      [hinge, hinge + dir * width].forEach(function (z) {
        box(split, 0, z, 0.19, top, 0.045, white);
      });
      /* the light switch beside the door, on the room side */
      box(split + 0.08, 1.02, hinge + dir * (width + 0.16), 0.02, 0.12, 0.08, trim);
      if (draw) {
        return box(split, 0.015, hinge + dir * width / 2, 0.045, top - 0.03, width - 0.035, white);
      }
      var panel = batch(), door = new THREE.Group();
      panel.part(m * width / 2, 0.015, 0, width - 0.035, top - 0.03, 0.045, white);
      [0.15, 1.05].forEach(function (y0) {
        panel.part(m * width / 2, y0, 0, width - 0.24, 0.76, 0.052, '#ded4c4');
      });
      [-1, 1].forEach(function (sign) {
        panel.part(m * (width - 0.1), 0.95, sign * 0.045, 0.06, 0.06, 0.065, brass, true);
        panel.part(m * (width - 0.15), 0.96, sign * 0.08, 0.14, 0.03, 0.03, brass);
      });
      door.position.set(m * (split + 0.08), 0, hinge);
      g.add(door);
      leaves.push({ parts: panel.parts, door: door,
        M: new THREE.Matrix4().setPosition(m * (split + 0.08), 0, hinge) });
      data.doors.push({
        room: name, object: door, width: width, closed: -dir * m * Math.PI / 2,
        collider: solid(split + 0.08 + width / 2, hinge, width, 0.05, top),
        shut: bounds(split + 0.08, hinge + dir * width / 2, 0.05, width, top)
      });
    }
    doorway(funcs.main, cross + end * 0.28, end, cross, end * Z);
    doorway('bath', -end * (Z - 0.38), end, -end * Z, cross);

    /* The bathroom's tiled face on the partition, capped with a wood rail. */
    box((split + X) / 2, 0.01, cross - end * 0.076, X - split, 1.05, 0.01, '#eef2f0');
    box((split + X) / 2, 1.06, cross - end * 0.08, X - split, 0.055, 0.02, theme.joinery);

    /* Daylight comes in at four points of every window, as the ground
       floor's rooms have it; each room's brightness follows its glass. */
    data.windows.forEach(function (w) {
      var side = Math.abs(w[0]) > X - 0.01, wnx = side ? Math.sign(w[0]) : 0, wnz = side ? 0 : Math.sign(w[1]);
      var r = UF.roomAt(data.rooms, w[0], w[1]);
      if (!r) return;
      var pts = [];
      [[-0.25, 0.3], [0.25, 0.3], [-0.25, 0.75], [0.25, 0.75]].forEach(function (kk) {
        pts.push([w[0] + wnz * kk[0] * w[2], w[4] + w[3] * kk[1], w[1] - wnx * kk[0] * w[2]]);
      });
      r.windows.push({ p: pts, n: [-wnx, -wnz], area: w[2] * w[3] });
    });
    data.rooms.forEach(function (r) {
      var glass = r.windows.reduce(function (n, w) { return n + w.area; }, 0);
      var area = Math.max(1, (r.x1 - r.x0) * (r.z1 - r.z0));
      r.bright = Math.max(0.55, Math.min(1.25, 0.5 + 5 * glass / area));
      r.lit = 0.9 + 0.1 * ((variant + k) % 3);
    });

    /* The finished floor of each room: boards but in the bath, where the
       household's tile lies; the stair well stays open. */
    rects.forEach(function (r) {
      var batch2 = r['function'] === 'bath' ? floors.tiles : floors.planks;
      var css = r['function'] === 'bath' ? theme.tile : theme.wood;
      function panel(a, b, c, d) {
        if (b <= a || d <= c) return;
        batch2.part((a + b) / 2, 0, (c + d) / 2, b - a, 0.003, d - c, css);
      }
      var ix0 = Math.max(r.x0, well.x0), ix1 = Math.min(r.x1, well.x1);
      var iz0 = Math.max(r.z0, well.z0), iz1 = Math.min(r.z1, well.z1);
      if (ix0 >= ix1 || iz0 >= iz1) { panel(r.x0, r.x1, r.z0, r.z1); return; }
      panel(r.x0, ix0, r.z0, r.z1);
      panel(ix1, r.x1, r.z0, r.z1);
      panel(ix0, ix1, r.z0, iz0);
      panel(ix0, ix1, iz1, r.z1);
    });

    /* ---- furnish each room ---- */
    var taken = [], jobs = [];
    /* Keep the doorway passage and the standing leaf clear, but not the
       whole swing: a small room still needs its walls for a bed. */
    var doorZones = [];
    data.doors.forEach(function (d) {
      doorZones.push({ x0: d.shut.x0 - 0.35, x1: d.shut.x1 + 0.35,
        z0: d.shut.z0 - 0.35, z1: d.shut.z1 + 0.35 });
      doorZones.push({ x0: d.collider.x0 - 0.15, x1: d.collider.x1 + 0.15,
        z0: d.collider.z0 - 0.15, z1: d.collider.z1 + 0.15 });
    });
    function overlaps(a, b) {
      return a.x0 < b.x1 - 0.01 && a.x1 > b.x0 + 0.01 && a.z0 < b.z1 - 0.01 && a.z1 > b.z0 + 0.01;
    }
    function free(x, z, w, d, r) {
      var b = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
      if (b.x0 < r.x0 - 0.02 || b.x1 > r.x1 + 0.02 || b.z0 < r.z0 - 0.02 || b.z1 > r.z1 + 0.02) return false;
      if (r.name === 'landing' && overlaps(b, { x0: well.x0 - 0.5, x1: well.x1 + 0.5, z0: well.z0 - 0.5, z1: well.z1 + 0.5 })) return false;
      for (var i = 0; i < doorZones.length; i++) if (overlaps(b, doorZones[i])) return false;
      for (i = 0; i < taken.length; i++) if (overlaps(b, taken[i])) return false;
      return true;
    }
    function put(item, x, z, dx, dz, bottom, r) {
      var roomName = r ? r.name : 'landing';
      if (draw) {
        var holder = new THREE.Group();
        holder.userData.item = item;
        holder.position.set(x, bottom || 0, z);
        holder.rotation.y = Math.atan2(dx, dz);
        g.add(holder);
        return holder;
      }
      var M = new THREE.Matrix4().makeRotationY(Math.atan2(dx, dz)).setPosition(x, bottom || 0, z);
      var made = UF.place(item, M, data.rooms, H, r);
      g.add(made.group);
      for (var i = 0; i < made.jobs.length; i++) jobs.push(made.jobs[i]);
      made.colliders.forEach(function (c) {
        data.colliders.push(c);
        /* a table-top height is a surface a loot system can reach */
        if (c.top > 0.35 && c.top <= 1.15 && item[0] !== 'rug')
          data.supports.push({ x0: c.x0, x1: c.x1, z0: c.z0, z1: c.z1, top: c.top, room: roomName });
      });
      made.supports.forEach(function (s) { s.room = roomName; data.supports.push(s); });
      made.valuables.forEach(function (v) { v.room = roomName; data.valuables.push(v); g.add(v.object); });
      made.lamps.forEach(function (l) {
        var rm = UF.roomAt(data.rooms, l.p[0], l.p[2]);
        if (rm && rm.lamps) { rm.lamps.push(l); rm._samples = null; }
      });
      if (made.box && item[0] !== 'rug') {
        taken.push(made.box);
        var sh = contact();
        sh.position.set((made.box.x0 + made.box.x1) / 2, 0.028, (made.box.z0 + made.box.z1) / 2);
        sh.scale.set((made.box.x1 - made.box.x0 + 0.45) / 1.55, (made.box.z1 - made.box.z0 + 0.45) / 1.55, 1);
        g.add(sh);
      }
      return made.group;
    }
    function context(r) {
      var doorSide = null;
      data.doors.forEach(function (d) {
        if (d.room !== r.name) return;
        /* the shut leaf lies in the wall plane; the open one swings clear */
        var s = d.shut, cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2;
        if (Math.abs(cx - r.x0) < 0.35) doorSide = 'W';
        else if (Math.abs(cx - r.x1) < 0.35) doorSide = 'E';
        else if (Math.abs(cz - r.z0) < 0.35) doorSide = 'N';
        else if (Math.abs(cz - r.z1) < 0.35) doorSide = 'S';
      });
      function wall(side) {
        var horiz = side === 'N' || side === 'S';
        return { len: horiz ? r.x1 - r.x0 : r.z1 - r.z0,
          dx: side === 'W' ? 1 : side === 'E' ? -1 : 0,
          dz: side === 'N' ? 1 : side === 'S' ? -1 : 0,
          at: function (t) {
            return side === 'W' ? [r.x0 + 0.09, r.z0 + t * (r.z1 - r.z0)] :
              side === 'E' ? [r.x1 - 0.09, r.z0 + t * (r.z1 - r.z0)] :
              side === 'N' ? [r.x0 + t * (r.x1 - r.x0), r.z0 + 0.09] :
              [r.x0 + t * (r.x1 - r.x0), r.z1 - 0.09];
          } };
      }
      var OPP = { W: 'E', E: 'W', N: 'S', S: 'N' };
      function perps(f) {
        var ps = f === 'N' || f === 'S' ? ['W', 'E'] : ['N', 'S'];
        return ps.sort(function (a, b) { return wall(b).len - wall(a).len; });
      }
      function far() {
        if (doorSide) return OPP[doorSide];
        var best = 'N', bl = -1;
        ['N', 'S', 'W', 'E'].forEach(function (s) {
          var l = wall(s).len;
          if (l > bl) { bl = l; best = s; }
        });
        return best;
      }
      function freeSide() {
        var order = doorSide ? [OPP[doorSide]].concat(perps(OPP[doorSide]), [doorSide]) : ['N', 'E', 'S', 'W'];
        for (var i = 0; i < order.length; i++) {
          var w = wall(order[i]), p = w.at(0.5);
          if (free(p[0] + w.dx * 0.6, p[1] + w.dz * 0.6, 1.4, 1.4, r)) return order[i];
        }
        return order[0];
      }
      function corner(item, inset) {
        var cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
        var spots = [[r.x0 + inset, r.z0 + inset], [r.x1 - inset, r.z0 + inset],
          [r.x1 - inset, r.z1 - inset], [r.x0 + inset, r.z1 - inset]];
        for (var i = 0; i < spots.length; i++) {
          var x = spots[i][0], z = spots[i][1];
          if (!free(x, z, 0.6, 0.6, r)) continue;
          put(item, x, z, cx - x, cz - z, 0, r);
          return true;
        }
        return false;
      }
      return { r: r, w: r.x1 - r.x0, d: r.z1 - r.z0,
        cx: (r.x0 + r.x1) / 2, cz: (r.z0 + r.z1) / 2,
        theme: theme, variant: variant, k: k, style: style, H: H, door: doorSide,
        wall: wall, far: far, side: function (f) { return perps(f)[0]; },
        side2: function (f) { return perps(f)[1]; },
        back: function (f) { return OPP[f]; }, freeSide: freeSide,
        free: function (x, z, w, d) { return free(x, z, w, d, r); },
        freeWall: function (wl, t, depth, width) {
          var p = wl.at(t);
          return free(p[0] + wl.dx * depth / 2, p[1] + wl.dz * depth / 2,
            wl.dx ? depth : width, wl.dz ? depth : width, r);
        },
        corner: corner,
        put: function (item, x, z, dx, dz, bottom) { return put(item, x, z, dx, dz, bottom, r); } };
    }
    for (var room of rects) {
      yield;
      (UF.sets[room['function']] || UF.sets.bedroom)(context(room));
    }

    /* the curtains collected on the walls, now that the rooms are lit */
    curtains.forEach(function (c) {
      var r = UF.roomAt(data.rooms, c.x, c.z);
      var piece = put(c.item, c.x, c.z, c.dx, c.dz, c.bottom, r);
      if (piece) piece.scale.y = c.scaleY;
    });

    if (draw) return g;

    /* Bake the light of every piece now that all lamps are known, then the
       fixed parts, the floors and the door leaves, merged per surface. */
    yield;
    UF.bakeJobs(jobs, data.rooms, H);
    yield;
    leaves.forEach(function (l) {
      l.door.add(UF.bakeGroup(l.parts, data.rooms, H, l.M, true));
    });
    g.add(UF.bakeGroup(fixed.parts, data.rooms, H, null, true));
    g.add(UF.bakeGroup(floors.planks.parts.concat(floors.tiles.parts), data.rooms, H, null, true));
    yield;
    if (window.RC.upperLoot) yield* window.RC.upperLoot.placing(g);
    return g;
  }

  function build(plan, k, draw) {
    var job = stages(plan, k, draw), step;
    do step = job.next(); while (!step.done);
    return step.value;
  }

  models.upperRooms = { build: build, stages: stages, items: models.upperFurnishings.items };
})();
