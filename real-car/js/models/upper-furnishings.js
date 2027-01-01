/* Real Car — js/models/upper-furnishings.js: how the upper floors of the
   street homes are furnished, to the standard of the ground floor in
   interiors.js. The household's own colours (the same themes and the same
   pick as downstairs), room functions that differ between homes and
   floors, light baked from the floor's own windows and lamps for day and
   for night, and the surfaces and small valuables a loot system can
   reach. All coordinates are the floor group's own, heights above its
   floor. Needs three.js and js/models/interiors.js. */
(function () {
  'use strict';
  var models = RC.models;

  /* ---- the household's colours ---- */
  var FALLBACK = { wall: ['#e4dcc8', '#dfe3d6', '#cdd6da', '#e7ece9', '#d9d2c0'],
    wood: '#b27f4e', tile: '#c9b79c', drape: '#8f5a4a', sofa: '#6d7f72',
    quilt: '#8aa0ad', joinery: '#7d4c2b', unit: '#dfe2d6',
    art: ['landscape', 'botanic'], rug: 'rugA' };
  function themeOf(variant) {
    var themes = models.interiors.themes, n = themes && themes.length ? themes.length : 1;
    return (themes && themes.length ? themes : [FALLBACK])[(variant >> 1) % n];
  }
  /* which wall colour a room function takes, as the ground floor tints */
  var TINT = { landing: 3, bedroom: 2, child: 2, dressing: 2, study: 4, hobby: 4,
    bath: 3, family: 0, hall: 3, console: 3 };

  /* ---- what each room of a floor is for ---- */
  var MAIN = ['bedroom', 'child', 'bedroom', 'study', 'hobby', 'dressing', 'bedroom', 'study'];
  var LANDING = ['console', 'family', 'hall'];
  function functions(variant, k, style) {
    var main = MAIN[(variant + 3 * k + style) % MAIN.length];
    /* every house sleeps upstairs: the first floor up keeps a bed */
    if (k === 1 && main !== 'child') main = 'bedroom';
    return { main: main,
      landing: LANDING[(variant + k + style) % LANDING.length], bath: 'bath' };
  }

  /* ---- light: the terms of interiors.js lightPart, without its rays ---- */
  var AOD = new Float32Array(30);
  for (var ai = 0; ai < 10; ai++) {
    var az = ai * 2.399963, ay = 0.15 + 0.8 * (ai + 0.5) / 10, ar = Math.sqrt(1 - ay * ay);
    AOD[ai * 3] = Math.cos(az) * ar; AOD[ai * 3 + 1] = ay; AOD[ai * 3 + 2] = Math.sin(az) * ar;
  }
  /* a wide landing is more than a way past: somewhere to sit on it */
  function sitting(c) {
    if (c.w < 5) return;
    var t = c.theme, free = c.freeSide();
    var order = [c.side2(free), c.back(free), c.side(free), free];
    for (var i = 0; i < order.length; i++) {
      var w = c.wall(order[i]);
      if (!c.freeWall(w, 0.5, 1.0, 2.2)) continue;
      var at = w.at(0.5);
      c.put(['sofa', { w: Math.min(2.1, w.len - 1.2), css: t.sofa,
        pillows: [t.quilt, '#e8dfcf'], throw: THROWS[(c.variant + c.k) % THROWS.length] }],
        at[0], at[1], w.dx, w.dz, 0);
      c.put(['coffeeTable', { css: t.joinery, w: 1.1 }], c.cx, c.cz, w.dx, w.dz, 0);
      return;
    }
  }

  function roomAt(rooms, x, z) { return models.interiors.roomAt(rooms, x, z); }

  /* a room's light samples, flat: each window as one centre point, then
     its lamps. Stride 8: px py pz wnx wnz area power isWindow. Cleared
     whenever the room gains a lamp. */
  function samplesOf(room) {
    var s = room._samples;
    if (s) return s;
    var wins = room.windows || [], lamps = room.lamps || [];
    s = new Float32Array((wins.length + lamps.length) * 8);
    var k = 0, i, m;
    for (i = 0; i < wins.length; i++) {
      var w = wins[i], cx = 0, cy = 0, cz = 0;
      for (m = 0; m < w.p.length; m++) { cx += w.p[m][0]; cy += w.p[m][1]; cz += w.p[m][2]; }
      m = w.p.length || 1;
      s[k] = cx / m; s[k + 1] = cy / m; s[k + 2] = cz / m;
      s[k + 3] = w.n[0]; s[k + 4] = w.n[1]; s[k + 5] = w.area; s[k + 6] = 0; s[k + 7] = 1;
      k += 8;
    }
    for (i = 0; i < lamps.length; i++) {
      var l = lamps[i];
      s[k] = l.p[0]; s[k + 1] = l.p[1]; s[k + 2] = l.p[2];
      s[k + 3] = 0; s[k + 4] = 0; s[k + 5] = 0; s[k + 6] = l.power; s[k + 7] = 0;
      k += 8;
    }
    return (room._samples = s);
  }

  /* how open a point is: corners and gaps go dark, counted against the
     room's own box only, so no rays are cast */
  function openness(x, y, z, nx, ny, nz, room, H) {
    var open = 0, sum = 0;
    var tx = Math.abs(ny) < 0.9 ? 0 : 1, ty = Math.abs(ny) < 0.9 ? 1 : 0, tz = 0;
    var bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    var bn = Math.sqrt(bx * bx + by * by + bz * bz) || 1;
    bx /= bn; by /= bn; bz /= bn;
    var cx = by * nz - bz * ny, cy = bz * nx - bx * nz, cz = bx * ny - by * nx;
    var x0 = room.x0, x1 = room.x1, z0 = room.z0, z1 = room.z1;
    for (var a = 0; a < 30; a += 3) {
      var qx = AOD[a], qy = AOD[a + 1], qz = AOD[a + 2], w = qy;
      var dx = bx * qx + nx * qy + cx * qz, dy = by * qx + ny * qy + cy * qz, dz = bz * qx + nz * qy + cz * qz;
      sum += w;
      var rx = x + dx * 0.75, ry = y + dy * 0.75, rz = z + dz * 0.75;
      var ex = Math.max(x0 - rx, rx - x1, z0 - rz, rz - z1, -ry, ry - H);
      open += w * (ex > 0.02 ? 0.55 : 1);
    }
    return open / sum;
  }

  /* One part's day and lamp colours, in place. M places the part in the
     floor frame (null when it already is); room is the room it stands in
     (null to look it up per vertex, for parts that span rooms). fine
     samples the corner shading per vertex; otherwise once per part, which
     suits small furniture and keeps a floor's bake to a few milliseconds. */
  /* One part's day and lamp colours, in place. M places the part in the
     floor frame (null when it already is); room is the room it stands in
     (null to look it up per vertex, for parts that span rooms). fine
     samples the corner shading per vertex; otherwise once per part. coarse
     takes each light's direction and distance from the part's centre and
     keeps only the face's own normal per vertex, which suits small
     furniture and keeps a floor's bake to a few milliseconds. */
  var scratch = new Float32Array(6 * 64);
  function bakePart(part, rooms, H, M, fine, room, coarse) {
    var n = part.pos.length / 3, i, k, q;
    var day = part.day && part.day.length === n * 3 ? part.day : (part.day = new Float32Array(n * 3));
    var lamp = part.lamp && part.lamp.length === n * 3 ? part.lamp : (part.lamp = new Float32Array(n * 3));
    var e = M ? M.elements : null;
    var pos = part.pos, nor = part.nor, css = part.css, glow = part.glow;
    var open = 0, s = room ? samplesOf(room) : null;
    var bright = room && room.bright !== undefined ? room.bright : 1;
    var lit = room && room.lit !== undefined ? room.lit : 1;
    var ns = 0;
    if (coarse && s) {
      /* directions and distances from the part's centre, once per part */
      var cx = 0, cy = 0, cz = 0;
      for (i = 0; i < n; i++) { cx += pos[i * 3]; cy += pos[i * 3 + 1]; cz += pos[i * 3 + 2]; }
      cx /= n; cy /= n; cz /= n;
      if (e) {
        var wx = e[0] * cx + e[4] * cy + e[8] * cz + e[12];
        var wy = e[1] * cx + e[5] * cy + e[9] * cz + e[13];
        var wz = e[2] * cx + e[6] * cy + e[10] * cz + e[14];
        cx = wx; cy = wy; cz = wz;
      }
      for (q = 0; q < s.length && ns < 384; q += 8) {
        var dx = s[q] - cx, dy = s[q + 1] - cy, dz = s[q + 2] - cz;
        var d2 = dx * dx + dy * dy + dz * dz;
        var inv = 1 / (Math.sqrt(d2) || 1);
        scratch[ns] = dx; scratch[ns + 1] = dy; scratch[ns + 2] = dz; scratch[ns + 3] = inv;
        if (s[q + 7]) {
          var out = -(dx * s[q + 3] + dz * s[q + 4]) * inv;
          scratch[ns + 4] = out > 0 ? out * s[q + 5] / (d2 + 0.35) : 0;
          scratch[ns + 5] = 0;
        } else {
          scratch[ns + 4] = 0;
          scratch[ns + 5] = s[q + 6] / (d2 + 0.6);
        }
        ns += 6;
      }
    }
    var lastRoom = null, lastSamples = null, lastBright = 1, lastLit = 1;
    for (i = 0; i < n; i++) {
      k = i * 3;
      var x = pos[k], y = pos[k + 1], z = pos[k + 2];
      var nx = nor[k], ny = nor[k + 1], nz = nor[k + 2];
      if (e) {
        var wx = e[0] * x + e[4] * y + e[8] * z + e[12];
        var wy = e[1] * x + e[5] * y + e[9] * z + e[13];
        var wz = e[2] * x + e[6] * y + e[10] * z + e[14];
        var ux = e[0] * nx + e[4] * ny + e[8] * nz;
        var uy = e[1] * nx + e[5] * ny + e[9] * nz;
        var uz = e[2] * nx + e[6] * ny + e[10] * nz;
        x = wx; y = wy; z = wz; nx = ux; ny = uy; nz = uz;
      }
      if (glow) {
        day[k] = css[0] * glow * 0.62; day[k + 1] = css[1] * glow * 0.62; day[k + 2] = css[2] * glow * 0.62;
        lamp[k] = css[0] * glow; lamp[k + 1] = css[1] * glow; lamp[k + 2] = css[2] * glow;
        continue;
      }
      var rm = room, b = bright, l = lit, sl = s;
      if (!rm) {
        /* the room this face looks into, as interiors.js roomAt finds it */
        var px = x + nx * 0.05, pz = z + nz * 0.05;
        if (!lastRoom || px < lastRoom.x0 - 0.01 || px > lastRoom.x1 + 0.01 ||
            pz < lastRoom.z0 - 0.01 || pz > lastRoom.z1 + 0.01) {
          var bd = 1e9;
          rm = rooms[0];
          for (var ri = 0; ri < rooms.length; ri++) {
            var rr = rooms[ri];
            var d = Math.max(rr.x0 - px, px - rr.x1, 0) + Math.max(rr.z0 - pz, pz - rr.z1, 0);
            if (d < bd) { bd = d; rm = rr; }
          }
          lastRoom = rm;
          lastSamples = samplesOf(rm);
          lastBright = rm.bright === undefined ? 1 : rm.bright;
          lastLit = rm.lit === undefined ? 1 : rm.lit;
        } else {
          rm = lastRoom;
        }
        sl = lastSamples; b = lastBright; l = lastLit;
      }
      if (fine || i === 0) open = openness(x, y, z, nx, ny, nz, rm, H);
      var soft = open * open * (0.86 + 0.14 * ny);
      var sky = 0, warm = 0;
      if (coarse && ns) {
        for (q = 0; q < ns; q += 6) {
          var face = (scratch[q] * nx + scratch[q + 1] * ny + scratch[q + 2] * nz) * scratch[q + 3];
          if (face > 0) {
            sky += face * scratch[q + 4];
            warm += scratch[q + 5] * (0.10 + face);
          } else {
            warm += scratch[q + 5] * 0.10;
          }
        }
      } else {
        for (q = 0; q < sl.length; q += 8) {
          var dx = sl[q] - x, dy = sl[q + 1] - y, dz = sl[q + 2] - z;
          var d2 = dx * dx + dy * dy + dz * dz;
          var inv = 1 / (Math.sqrt(d2) || 1);
          var face = (dx * nx + dy * ny + dz * nz) * inv;
          if (sl[q + 7]) {
            var out = -(dx * sl[q + 3] + dz * sl[q + 4]) * inv;
            if (face > 0 && out > 0) sky += face * out * sl[q + 5] / (d2 + 0.35);
          } else {
            var t = 0.10 * sl[q + 6] / (d2 + 0.6);
            if (face > 0) t += sl[q + 6] * face / (d2 + 0.6);
            warm += t;
          }
        }
      }
      var dl = 0.42 * soft * b + 1.2 * sky + 0.10 * warm;
      var nl = 0.20 * soft * l + 0.62 * warm;
      day[k] = css[0] * dl; day[k + 1] = css[1] * dl * 0.99; day[k + 2] = css[2] * dl * 0.96;
      lamp[k] = css[0] * nl * 1.12; lamp[k + 1] = css[1] * nl * 0.86; lamp[k + 2] = css[2] * nl * 0.58;
    }
  }

  /* ---- pieces: one item of furniture, placed with its own light ---- */
  var cache = {};

  /* merge parts per surface into typed arrays that every copy can share */
  function mergeParts(parts) {
    var byMap = {};
    parts.forEach(function (p) {
      var e = byMap[p.map] || (byMap[p.map] = { n: 0, m: 0, parts: [] });
      e.parts.push({ part: p, offset: e.n });
      e.n += p.pos.length / 3;
      e.m += p.idx.length;
    });
    var maps = {};
    Object.keys(byMap).forEach(function (name) {
      var e = byMap[name];
      var pos = new Float32Array(e.n * 3), nor = new Float32Array(e.n * 3),
        uv = new Float32Array(e.n * 2), idx = new Uint32Array(e.m), pol = new Float32Array(e.n);
      var v = 0, k = 0;
      e.parts.forEach(function (entry) {
        var p = entry.part, count = p.pos.length / 3;
        pos.set(p.pos, v * 3);
        nor.set(p.nor, v * 3);
        uv.set(p.uv, v * 2);
        pol.fill(p.gloss || 0, v, v + count);
        for (var i = 0; i < p.idx.length; i++) idx[k++] = p.idx[i] + v;
        v += count;
      });
      maps[name] = {
        position: new THREE.BufferAttribute(pos, 3),
        normal: new THREE.BufferAttribute(nor, 3),
        uv: new THREE.BufferAttribute(uv, 2),
        index: new THREE.BufferAttribute(idx, 1),
        polish: new THREE.BufferAttribute(pol, 1),
        count: e.n, parts: e.parts
      };
    });
    return maps;
  }

  function partsOf(item) {
    var key = JSON.stringify(item), made = cache[key];
    if (made) return made;
    var s = new models.interiors.Shop();
    s.lamps = [];
    models.interiors.piece(item, s, new THREE.Matrix4());
    made = cache[key] = { maps: mergeParts(s.parts), lamps: s.lamps,
      colliders: s.colliders, supports: s.supports, valuables: [] };
    s.valuables.forEach(function (v) {
      var owned = s.parts.filter(function (p) { return p.owner === v; });
      var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      owned.forEach(function (p) {
        for (var i = 0; i < p.pos.length; i += 3) {
          for (var k = 0; k < 3; k++) {
            lo[k] = Math.min(lo[k], p.pos[i + k]);
            hi[k] = Math.max(hi[k], p.pos[i + k]);
          }
        }
      });
      made.valuables.push({ kind: v.kind, name: v.name, maps: mergeParts(owned),
        center: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] });
    });
    return made;
  }

  /* warm the cache for one item, in a spare slice */
  function warm(item) { partsOf(item); }

  /* the meshes of one merged set, with this copy's own colour arrays. The
     light is baked later, once every lamp on the floor is known: each job
     names the part, its place, its room and the arrays to fill. */
  function copyMeshes(maps, M, into, offset, room, jobs) {
    Object.keys(maps).forEach(function (name) {
      var m = maps[name];
      var color = new Float32Array(m.count * 3), lampTint = new Float32Array(m.count * 3);
      m.parts.forEach(function (entry) {
        jobs.push({ part: entry.part, M: M, room: room, color: color, lampTint: lampTint, offset: entry.offset });
      });
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', m.position);   /* shared with the cache */
      geo.setAttribute('normal', m.normal);
      geo.setAttribute('uv', m.uv);
      geo.setAttribute('polish', m.polish);
      geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
      geo.setAttribute('lampTint', new THREE.BufferAttribute(lampTint, 3));
      geo.setIndex(m.index);
      var mesh = models.interiors.finishRoom(geo, name);
      if (offset) mesh.position.set(-offset[0], -offset[1], -offset[2]);
      into.add(mesh);
    });
  }

  /* Run the bake jobs of a floor, once all its lamps are known. */
  function bakeJobs(jobs, rooms, H) {
    for (var i = 0; i < jobs.length; i++) {
      var j = jobs[i];
      bakePart(j.part, rooms, H, j.M, false, j.room, true);
      j.color.set(j.part.day, j.offset * 3);
      j.lampTint.set(j.part.lamp, j.offset * 3);
    }
  }

  /* Bake parts now and merge them into one mesh per surface, in a group.
     For a floor's fixed fittings, its floors and its door leaves. */
  function bakeGroup(parts, rooms, H, M, fine) {
    parts.forEach(function (p) { bakePart(p, rooms, H, M, fine !== false, null); });
    var maps = mergeParts(parts), group = new THREE.Group();
    Object.keys(maps).forEach(function (name) {
      var m = maps[name];
      var color = new Float32Array(m.count * 3), lampTint = new Float32Array(m.count * 3);
      m.parts.forEach(function (entry) {
        color.set(entry.part.day, entry.offset * 3);
        lampTint.set(entry.part.lamp, entry.offset * 3);
      });
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', m.position);
      geo.setAttribute('normal', m.normal);
      geo.setAttribute('uv', m.uv);
      geo.setAttribute('polish', m.polish);
      geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
      geo.setAttribute('lampTint', new THREE.BufferAttribute(lampTint, 3));
      geo.setIndex(m.index);
      group.add(models.interiors.finishRoom(geo, name));
    });
    return group;
  }

  /* Place one item at matrix M in the floor frame, in the room given.
     Returns the group to add, the bake jobs for its light, and what the
     item carries, all transformed into that frame: colliders, supports
     (surfaces to reach or stand on), lamps and the valuables, each a
     group of its own that a loot system can hide. */
  function place(item, M, rooms, H, room) {
    var made = partsOf(item), group = new THREE.Group(), e = M.elements, jobs = [];
    group.userData.item = item;
    group.applyMatrix4(M);   /* the shared piece geometry stays local; the group carries the place */
    function point(x, y, z) {
      return [e[0] * x + e[4] * y + e[8] * z + e[12],
        e[1] * x + e[5] * y + e[9] * z + e[13],
        e[2] * x + e[6] * y + e[10] * z + e[14]];
    }
    function box(b) {
      var xs = [], zs = [];
      [[b.x0, b.z0], [b.x1, b.z0], [b.x1, b.z1], [b.x0, b.z1]].forEach(function (c) {
        var p = point(c[0], 0, c[1]);
        xs.push(p[0]); zs.push(p[2]);
      });
      return { x0: Math.min.apply(null, xs), x1: Math.max.apply(null, xs),
        z0: Math.min.apply(null, zs), z1: Math.max.apply(null, zs), top: b.top + e[13] };
    }
    copyMeshes(made.maps, M, group, null, room, jobs);
    var valuables = made.valuables.map(function (v) {
      var object = new THREE.Group(), c = v.center, w = point(c[0], c[1], c[2]);
      object.name = 'valuable-' + v.kind;
      object.position.set(w[0], w[1], w[2]);
      object.quaternion.setFromRotationMatrix(M);
      copyMeshes(v.maps, M, object, c, room, jobs);
      return { kind: v.kind, name: v.name, object: object };
    });
    var colliders = made.colliders.map(box), supports = made.supports.map(box);
    var lamps = made.lamps.map(function (l) {
      return { p: point(l.p[0], l.p[1], l.p[2]), power: l.power };
    });
    var footprint = null;
    colliders.forEach(function (c) {
      if (!footprint) footprint = { x0: c.x0, x1: c.x1, z0: c.z0, z1: c.z1 };
      else {
        footprint.x0 = Math.min(footprint.x0, c.x0); footprint.x1 = Math.max(footprint.x1, c.x1);
        footprint.z0 = Math.min(footprint.z0, c.z0); footprint.z1 = Math.max(footprint.z1, c.z1);
      }
    });
    return { group: group, jobs: jobs, valuables: valuables, colliders: colliders,
      supports: supports, lamps: lamps, box: footprint };
  }

  /* ---- the furnishing sets ---- */
  /* Each set furnishes one room through its context c: c.r the room's
     bounds, c.wall(side) a wall to stand things against, c.put(item, x,
     z, dx, dz, bottom) to place a piece facing (dx, dz), c.freeWall(w, t,
     depth, width) to ask whether a piece stands clear of doors, the stair
     well and what is already placed, and c.corner(item, inset) for a
     corner. Sides are 'W', 'E', 'N', 'S'; a piece stands with its back at
     (x, z) and faces (dx, dz); rugs and tables are centred on their spot. */
  var THROWS = ['#c9854e', '#5b6a72', '#d9c49a', '#8b4f3a', '#c7893f', '#6d9a92'];
  var KIDQUILTS = ['#c98f3c', '#7d93a3', '#a3483f', '#6d9a92', '#b9803f'];

  var sets = {
    bedroom: function (c) {
      var t = c.theme, j = t.joinery, far = c.far();
      var order = [far, c.side(far), c.side2(far), c.back(far)];
      function firstWall(t2, depth, width, skip) {
        for (var i = 0; i < order.length; i++) {
          if (order[i] === skip) continue;
          var w2 = c.wall(order[i]);
          if (c.freeWall(w2, t2, depth, width)) return { s: order[i], w: w2 };
        }
        return null;
      }
      /* the bed takes the first wall with room for it, opposite the door first */
      var bed = null, bw = 1.12;
      for (var i = 0; i < order.length && !bed; i++) {
        var wl = c.wall(order[i]), wlen = wl.len;
        var wdt = Math.max(1.12, Math.min(1.6, wlen - 2.4));
        if (wlen >= 2.6 && c.freeWall(wl, 0.5, 2.3, wdt + 0.2)) { bed = { s: order[i], w: wl }; bw = wdt; }
      }
      if (bed) {
        var at = bed.w.at(0.5), blen = bed.w.len;
        c.put(['bed', { w: bw, css: j, quilt: t.quilt, soft: '#d6cdbb',
          throw: THROWS[(c.variant + c.k) % THROWS.length], pillow: t.quilt }],
          at[0], at[1], bed.w.dx, bed.w.dz, 0);
        [-1, 1].forEach(function (s, i2) {
          var f = 0.5 + (bw / 2 + 0.34) * s / blen, p = bed.w.at(f);
          if (c.freeWall(bed.w, f, 0.5, 0.5))
            c.put(['nightstand', { css: j, item: i2 ? null : 'phone' }], p[0], p[1], bed.w.dx, bed.w.dz, 0);
        });
        c.put(['picture', { art: t.art[0], w: 0.95, h: 0.68, css: j, y: 1.72 }],
          at[0], at[1], bed.w.dx, bed.w.dz, 0);
      }
      var skip = bed ? bed.s : null;
      var ward = firstWall(0.32, 0.7, 1.3, skip);
      if (ward && ward.w.len > 1.9) {
        var p1 = ward.w.at(0.32);
        c.put(['wardrobe', { w: Math.min(1.25, ward.w.len - 1.2), css: j }], p1[0], p1[1], ward.w.dx, ward.w.dz, 0);
      }
      var dress = firstWall(0.78, 0.6, 1.3, skip);
      if (dress && dress.w.len > 2.3) {
        var p2 = dress.w.at(0.78);
        c.put(['dresser', { w: Math.min(1.2, dress.w.len - 1.6), css: j }], p2[0], p2[1], dress.w.dx, dress.w.dz, 0);
      }
      c.put(['rug', { w: Math.min(2.4, c.w - 1.4), d: Math.min(1.5, c.d - 1.4), art: t.rug }],
        c.cx, c.cz, 0, 1, 0.005);
      var pic = firstWall(0.5, 0.15, 0.8, skip);
      if (pic) {
        var bp = pic.w.at(0.5);
        c.put(['picture', { art: t.art[1], w: 0.7, h: 0.9, css: j, y: 1.62 }],
          bp[0], bp[1], pic.w.dx, pic.w.dz, 0);
      }
      c.corner(['plant', { h: 1.15 }], 0.45);
      c.corner(['basket', {}], 0.4);
      if (c.w > 5.2 && c.d > 4.2) c.corner(['chair', { css: j, seat: t.drape }], 0.55);
    },

    child: function (c) {
      var t = c.theme, j = t.joinery, far = c.far();
      var q = KIDQUILTS[(c.variant + c.k + c.style) % KIDQUILTS.length];
      var order = [far, c.side(far), c.side2(far), c.back(far)];
      /* the bed takes the first wall with room for it, opposite the door first */
      var bed = null;
      for (var i = 0; i < order.length && !bed; i++) {
        var wl = c.wall(order[i]);
        if (wl.len >= 2.4 && c.freeWall(wl, 0.42, 2.3, 1.3)) bed = { s: order[i], w: wl };
      }
      if (bed) {
        var at = bed.w.at(0.42);
        c.put(['bed', { w: 1.12, css: j, quilt: q, pillow: '#f6f4ee', throw: THROWS[(c.variant + 2) % THROWS.length] }],
          at[0], at[1], bed.w.dx, bed.w.dz, 0);
        var f = 0.42 + 0.95 / bed.w.len, p = bed.w.at(f);
        if (c.freeWall(bed.w, f, 0.5, 0.5))
          c.put(['nightstand', { css: j, item: 'phone' }], p[0], p[1], bed.w.dx, bed.w.dz, 0);
      }
      var skip = bed ? bed.s : null;
      function firstWall(t2, depth, width) {
        for (var i2 = 0; i2 < order.length; i2++) {
          if (order[i2] === skip) continue;
          var w2 = c.wall(order[i2]);
          if (c.freeWall(w2, t2, depth, width)) return w2;
        }
        return null;
      }
      var side = firstWall(0.3, 0.7, 1.0);
      if (side && side.len > 2.4) {
        var s1 = side.at(0.3);
        c.put(['wardrobe', { w: Math.min(0.95, side.len - 1.4), css: j }], s1[0], s1[1], side.dx, side.dz, 0);
      }
      var shelfWall = firstWall(0.75, 0.4, 1.0);
      if (shelfWall && shelfWall.len > 2.8) {
        var s2 = shelfWall.at(0.75);
        c.put(['shelf', { w: Math.min(0.95, shelfWall.len - 1.8), h: 1.5, css: j }], s2[0], s2[1], shelfWall.dx, shelfWall.dz, 0);
      }
      c.put(['rug', { w: Math.min(1.8, c.w - 1.6), d: Math.min(1.2, c.d - 1.6), art: t.rug }],
        c.cx, c.cz, 0, 1, 0.005);
      var picWall = firstWall(0.5, 0.15, 0.6);
      if (picWall) {
        var bp = picWall.at(0.5);
        c.put(['picture', { art: 'photo', w: 0.5, h: 0.62, css: j, y: 1.5 }], bp[0], bp[1], picWall.dx, picWall.dz, 0);
      }
      c.corner(['basket', { css: '#b99a6b', cloth: q }], 0.4);
      c.corner(['plant', { h: 0.8 }], 0.35);
      if (c.w > 5.4 && c.side2(far) !== skip) {
        var d = c.wall(c.side2(far));
        if (c.freeWall(d, 0.22, 1.4, 1.2)) {
          var dp = d.at(0.22);
          c.put(['desk', { w: 1.1, css: j }], dp[0], dp[1], d.dx, d.dz, 0);
        }
      }
    },

    study: function (c) {
      var t = c.theme, j = t.joinery, far = c.far();
      var w = c.wall(far), at = w.at(0.5);
      if (c.freeWall(w, 0.5, 1.5, 1.6))
        c.put(['desk', { w: Math.min(1.5, w.len - 1.6), css: j }], at[0], at[1], w.dx, w.dz, 0);
      c.put(['picture', { art: t.art[1] || 'view', w: 1.0, h: 0.66, css: j, y: 1.75 }],
        at[0], at[1], w.dx, w.dz, 0);
      var side = c.wall(c.side(far));
      [0.28, 0.72].forEach(function (f) {
        if (!c.freeWall(side, f, 0.4, 1.1)) return;
        var p = side.at(f);
        c.put(['shelf', { w: Math.min(1.05, side.len / 2 - 0.5), h: 2.0, css: j }], p[0], p[1], side.dx, side.dz, 0);
      });
      c.put(['rug', { w: Math.min(2.0, c.w - 1.6), d: Math.min(1.4, c.d - 1.6), art: t.rug }],
        c.cx, c.cz, 0, 1, 0.005);
      c.corner(['floorLamp', { css: j }], 0.4);
      c.corner(['plant', { h: 1.2 }], 0.45);
      var back = c.wall(c.side2(far)), bp = back.at(0.5);
      c.put(['clock', { y: 1.95 }], bp[0], bp[1], back.dx, back.dz, 0);
    },

    hobby: function (c) {
      var t = c.theme, j = t.joinery, far = c.far();
      var w = c.wall(far), at = w.at(0.5);
      if (c.freeWall(w, 0.5, 1.5, 1.7))
        c.put(['desk', { w: Math.min(1.6, w.len - 1.4), css: j }], at[0], at[1], w.dx, w.dz, 0);
      var side = c.wall(c.side(far));
      [0.3, 0.7].forEach(function (f, i) {
        if (!c.freeWall(side, f, 0.4, 1.1)) return;
        var p = side.at(f);
        c.put(['shelf', { w: Math.min(1.0, side.len / 2 - 0.6), h: i ? 1.4 : 2.0, css: j }], p[0], p[1], side.dx, side.dz, 0);
      });
      c.put(['rug', { w: Math.min(2.2, c.w - 1.4), d: Math.min(1.5, c.d - 1.4), art: t.rug }],
        c.cx, c.cz, 0, 1, 0.005);
      c.corner(['basket', {}], 0.4);
      c.corner(['basket', { css: '#8d9a7c' }], 0.4);
      c.corner(['floorLamp', {}], 0.4);
      var back = c.wall(c.side2(far)), bp = back.at(0.5);
      c.put(['picture', { art: t.art[0], w: 0.8, h: 0.6, css: j, y: 1.66 }], bp[0], bp[1], back.dx, back.dz, 0);
      if (c.w > 5.2) c.corner(['plant', { h: 1.1 }], 0.45);
    },

    dressing: function (c) {
      var t = c.theme, j = t.joinery, far = c.far();
      var w = c.wall(far);
      [0.3, 0.72].forEach(function (f) {
        if (!c.freeWall(w, f, 0.7, 1.3)) return;
        var p = w.at(f);
        c.put(['wardrobe', { w: Math.min(1.25, w.len / 2 - 0.5), css: j }], p[0], p[1], w.dx, w.dz, 0);
      });
      var side = c.wall(c.side(far)), p = side.at(0.5);
      if (c.freeWall(side, 0.5, 0.6, 1.3))
        c.put(['dresser', { w: Math.min(1.2, side.len - 1.4), css: j }], p[0], p[1], side.dx, side.dz, 0);
      c.put(['picture', { art: t.art[1], w: 0.6, h: 0.8, css: j, y: 1.66 }], p[0], p[1], side.dx, side.dz, 0);
      c.put(['rug', { w: Math.min(2.2, c.w - 1.6), d: Math.min(1.1, c.d - 1.8), art: t.rug }],
        c.cx, c.cz, 0, 1, 0.005);
      c.corner(['basket', {}], 0.4);
      c.corner(['chair', { css: j, seat: t.drape }], 0.5);
      c.corner(['plant', { h: 1.0 }], 0.4);
    },

    bath: function (c) {
      var t = c.theme, j = t.joinery, far = c.far();
      var w = c.wall(far);
      if (c.freeWall(w, 0.36, 0.6, 1.1)) {
        var at = w.at(0.36);
        c.put(['vanity', { w: Math.min(1.05, w.len * 0.4), css: t.unit }], at[0], at[1], w.dx, w.dz, 0);
      }
      var wf = 0.36 + 1.25 / w.len;
      if (c.freeWall(w, wf, 0.75, 0.5)) {
        var wc = w.at(wf);
        c.put(['toilet', {}], wc[0], wc[1], w.dx, w.dz, 0);
      }
      /* the tub along the first wall with a long free stretch */
      var tubAt = null;
      [c.side(far), c.side2(far), far, c.back(far)].forEach(function (s) {
        if (tubAt) return;
        var sw = c.wall(s), len = Math.min(1.75, sw.len - 0.7);
        if (len < 1.2) return;
        [0.5, 0.32, 0.68, 0.2, 0.8].forEach(function (f) {
          if (tubAt || !c.freeWall(sw, f, 0.85, len + 0.15)) return;
          tubAt = { w: sw, f: f, len: len };
        });
      });
      if (tubAt) {
        var tp = tubAt.w.at(tubAt.f);
        c.put(['tub', { w: tubAt.len, curtain: '#e9efee' }], tp[0], tp[1], tubAt.w.dx, tubAt.w.dz, 0);
      }
      /* towels and a picture on free stretches, clear of the door */
      var hung = 0;
      [c.side2(far), c.back(far), c.side(far), far].forEach(function (s) {
        var bw = c.wall(s);
        [0.3, 0.7, 0.5, 0.15, 0.85].forEach(function (f) {
          if (hung >= 2 || !c.freeWall(bw, f, 0.25, 0.7)) return;
          var p = bw.at(f);
          c.put(['towels', { css: hung ? t.drape : '#b7685a' }], p[0], p[1], bw.dx, bw.dz, 0);
          hung++;
        });
      });
      var pict = false;
      [c.back(far), c.side2(far), far, c.side(far)].forEach(function (s) {
        var bw = c.wall(s);
        [0.5, 0.3, 0.7, 0.15, 0.85].forEach(function (f) {
          if (pict || !c.freeWall(bw, f, 0.15, 0.5)) return;
          var p = bw.at(f);
          c.put(['picture', { art: t.art[0], w: 0.42, h: 0.52, css: j, y: 1.6 }], p[0], p[1], bw.dx, bw.dz, 0);
          pict = true;
        });
      });
      c.put(['rug', { w: 0.95, d: 0.6, art: t.rug }], c.cx, c.cz, 0, 1, 0.005);
      c.corner(['basket', {}], 0.35);
      if (c.w > 4.6) c.corner(['plant', { h: 0.7 }], 0.3);
    },

    /* the landing: three ways a household uses the space by the stairs */
    console: function (c) {
      var t = c.theme, j = t.joinery;
      var w = c.wall(c.freeSide());
      if (c.freeWall(w, 0.5, 0.4, 1.0)) {
        var at = w.at(0.5);
        c.put(['entry', { css: j }], at[0], at[1], w.dx, w.dz, 0);
        c.put(['mirrorWall', { css: j }], at[0], at[1], w.dx, w.dz, 0);
      }
      c.put(['rug', { w: Math.min(2.4, c.w - 1.6), d: 1.1, art: t.rug }], c.cx, c.cz, 0, 1, 0.005);
      var s = c.wall(c.side(c.freeSide())), sp = s.at(0.5);
      c.put(['picture', { art: t.art[0], w: 0.9, h: 0.66, css: j, y: 1.66 }], sp[0], sp[1], s.dx, s.dz, 0);
      var b = c.wall(c.back(c.freeSide())), bp = b.at(0.5);
      c.put(['clock', { y: 1.95 }], bp[0], bp[1], b.dx, b.dz, 0);
      sitting(c);
      c.corner(['plant', { h: 1.25 }], 0.5);
    },

    family: function (c) {
      var t = c.theme, j = t.joinery;
      var w = c.wall(c.freeSide());
      if (!c.freeWall(w, 0.5, 1.0, 2.2)) return sets.console(c);   /* too tight by the stairs */
      var at = w.at(0.5);
      c.put(['sofa', { w: Math.min(2.1, w.len - 1.2), css: t.sofa,
        pillows: [t.quilt, '#e8dfcf'], throw: THROWS[(c.variant + c.k) % THROWS.length] }],
        at[0], at[1], w.dx, w.dz, 0);
      var back = c.wall(c.back(c.freeSide()));
      if (c.freeWall(back, 0.5, 0.5, 1.6)) {
        var bp = back.at(0.5);
        c.put(['tv', { w: Math.min(1.5, back.len - 1.4), css: j }], bp[0], bp[1], back.dx, back.dz, 0);
      }
      c.put(['coffeeTable', { css: j, w: 1.1 }], c.cx, c.cz, w.dx, w.dz, 0);
      c.put(['rug', { w: Math.min(2.8, c.w - 1.2), d: Math.min(2.0, c.d - 1.2), art: t.rug }],
        c.cx, c.cz, 0, 1, 0.005);
      var s = c.wall(c.side(c.freeSide()));
      if (c.freeWall(s, 0.5, 0.4, 1.1)) {
        var sp = s.at(0.5);
        c.put(['shelf', { w: Math.min(1.0, s.len - 1.6), h: 1.9, css: j }], sp[0], sp[1], s.dx, s.dz, 0);
      }
      c.corner(['floorLamp', {}], 0.45);
      c.corner(['plant', { h: 1.2 }], 0.45);
    },

    hall: function (c) {
      var t = c.theme, j = t.joinery;
      var w = c.wall(c.freeSide());
      if (c.freeWall(w, 0.5, 0.4, 1.0)) {
        var at = w.at(0.5);
        c.put(['coats', {}], at[0], at[1], w.dx, w.dz, 0);
        c.put(['shoes', {}], at[0], at[1], w.dx, w.dz, 0);
      }
      var s = c.wall(c.side(c.freeSide()));
      if (c.freeWall(s, 0.3, 0.5, 0.5)) {
        var sp = s.at(0.3);
        c.put(['umbrellas', {}], sp[0], sp[1], s.dx, s.dz, 0);
      }
      if (c.freeWall(s, 0.75, 0.1, 0.3)) {
        var cp = s.at(0.75);
        c.put(['clock', { y: 1.95 }], cp[0], cp[1], s.dx, s.dz, 0);
      }
      var e = c.wall(c.back(c.freeSide()));
      if (c.freeWall(e, 0.5, 0.4, 1.0)) {
        var ep = e.at(0.5);
        c.put(['entry', { css: j }], ep[0], ep[1], e.dx, e.dz, 0);
        c.put(['mirrorWall', { css: j }], ep[0], ep[1], e.dx, e.dz, 0);
      }
      c.put(['rug', { w: Math.min(2.2, c.w - 1.6), d: 1.0, art: t.rug }], c.cx, c.cz, 0, 1, 0.005);
      sitting(c);
      c.corner(['plant', { h: 1.1 }], 0.45);
    }
  };

  /* every item the sets can place, gathered by running them dry over the
     themes and a room shape: warmed before the first floor is built */
  function allItems() {
    var seen = {}, out = [];
    function record(item) {
      var key = JSON.stringify(item);
      if (!seen[key]) { seen[key] = 1; out.push(item); }
    }
    [0, 2, 4, 6].forEach(function (variant) {
      Object.keys(sets).forEach(function (name) {
        sets[name](dryContext(variant, 6, 4.5, name));
      });
    });
    return out;
    function dryContext(variant, w, d, name) {
      var theme = themeOf(variant);
      var r = { x0: 0, z0: 0, x1: w, z1: d, name: name, 'function': name };
      function wall(side) {
        var horiz = side === 'N' || side === 'S';
        var len = horiz ? w : d;
        return { len: len, dx: side === 'W' ? 1 : side === 'E' ? -1 : 0,
          dz: side === 'N' ? 1 : side === 'S' ? -1 : 0,
          at: function (t) {
            return side === 'W' ? [r.x0, r.z0 + t * d] : side === 'E' ? [r.x1, r.z0 + t * d] :
              side === 'N' ? [r.x0 + t * w, r.z0] : [r.x0 + t * w, r.z1];
          } };
      }
      return { r: r, w: w, d: d, cx: w / 2, cz: d / 2, theme: theme, variant: variant,
        k: 1, style: 0, H: 2.5, door: 'W',
        wall: wall, far: function () { return 'E'; }, side: function () { return 'N'; },
        side2: function () { return 'S'; },
        back: function () { return 'W'; }, freeSide: function () { return 'E'; },
        free: function () { return true; }, freeWall: function () { return true; },
        put: function (item) { record(item); },
        corner: function (item) { record(item); } };
    }
  }

  models.upperFurnishings = { themeOf: themeOf, TINT: TINT, functions: functions,
    bakePart: bakePart, bakeGroup: bakeGroup, bakeJobs: bakeJobs, place: place,
    warm: warm, sets: sets, roomAt: roomAt, items: allItems() };
})();
