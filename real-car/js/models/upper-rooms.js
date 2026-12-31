/* One street-house storey per request. Coordinates are local to the shell,
   heights on the walking and furniture boxes relative to this floor. */
(function () {
  'use strict';
  var models = RC.models;

  /* Upper front bays repeat the back wall without a ground-floor doorway.
     A pane takes half a bay. Use the unbroken bays from streetPlan. */
  function count(plan, axis, half, span) {
    var pane = plan.windows.find(function (w) { return w[axis] === -half; });
    return Math.round(span / (2 * pane[2]));
  }

  /* Batch the fixed fittings, keeping just the two hinged leaves separate. */
  function batch(map) {
    var pos = [], colors = [], index = [], normals = [], uv = [], warm = [];
    var cube = new THREE.BoxGeometry(), oval = new THREE.SphereGeometry(0.5, 12, 8);
    var tint = new THREE.Color();
    function part(x, y, z, w, h, d, css, round) {
      var shape = round ? oval : cube, a = shape.attributes;
      var first = pos.length / 3;
      tint.set(css);
      for (var i = 0; i < a.position.count; i++) {
        var v = a.position.getY(i) + 0.5;
        pos.push(x + w * a.position.getX(i), y + h * v, z + d * a.position.getZ(i));
        var light = 0.77 + 0.14 * v + 0.08 * a.normal.getY(i) + 0.06 * a.normal.getX(i);
        var nx = a.normal.getX(i), ny = a.normal.getY(i), nz = a.normal.getZ(i);
        normals.push(nx, ny, nz);
        uv.push((nx ? pos[pos.length - 1] : pos[pos.length - 3]) / 3,
          (ny ? pos[pos.length - 1] : pos[pos.length - 2]) / 3);
        light *= (map ? 0.52 : 0.78) * (0.7 + 0.3 * Math.min(1, y + h * v));
        colors.push(tint.r * light, tint.g * light, tint.b * light);
        warm.push(tint.r * light * 0.44, tint.g * light * 0.33, tint.b * light * 0.22);
      }
      for (var j = 0; j < shape.index.count; j++) index.push(first + shape.index.getX(j));
    }
    function mesh() {
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.setIndex(index);
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setAttribute('lampTint', new THREE.Float32BufferAttribute(warm, 3));
      geo.setAttribute('polish', new THREE.BufferAttribute(new Float32Array(pos.length / 3).fill(map ? 0.22 : 0), 1));
      return models.interiors.finishRoom(geo, map || 'plaster');
    }
    return { part: part, mesh: mesh };
  }

  var items = {
    bed0: ['bed', { w: 1.48, quilt: '#416576', throw: '#d3ac79' }],
    bed1: ['bed', { w: 1.12, quilt: '#97525a', pillow: '#ad793b' }],
    bed2: ['bed', { w: 1.48, quilt: '#537365', soft: '#b0997c', throw: '#b5bcad' }],
    wardrobe: ['wardrobe', { w: 1.18 }], stand: ['nightstand'], dresser: ['dresser'],
    desk: ['desk'], art: ['picture'], vanity: ['vanity'], toilet: ['toilet'],
    library: ['shelf', { w: 1.2 }], low: ['shelf', { w: 1.8, h: 0.72 }],
    botanical: ['picture', { art: 'botanic', w: 0.52, h: 0.68 }],
    print: ['picture', { art: 'abstract', w: 1.14, h: 0.65 }],
    runner: ['rug', { w: 2.2, d: 1.5, art: 'rugC' }],
    plant: ['plant'], rug: ['rug', { w: 2.12, d: 1.42 }],
    chair: ['sofa', { w: 1.18, css: '#526754', throw: '#b2783d' }],
    tub: ['tub'], curtain: ['curtain', { css: '#586954' }],
    basket: ['basket'], towels: ['towels']
  };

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
  function build(plan, k, draw) {
    var stairs = plan.stairs;
    if (!stairs || k < 1 || k >= stairs.levels.length) return null;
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
    var g = new THREE.Group(), fixed = draw ? { part: draw } : batch(), floor = draw ? fixed : batch('planks');
    g.name = 'upper-' + plan.kind + '-' + k;
    g.position.y = plan.floorY + y;
    var data = g.userData = {
      kind: plan.kind, floorY: g.position.y, height: H, rooms: [], windows: [],
      doors: [], colliders: [], supports: [], valuables: []
    };
    /* Work with the stairs on the left. Reflect the geometry and boxes
       together so that the passage stays beside the stair rail. */
    var white = '#fffaf0', paint = '#ebdfca', brass = '#d6aa65';
    var style = (variant + k + nx + nz) % 3, study = k > 1;
    var mainRoom = study ? 'study' : 'bedroom';
    var cloth = ['#35677a', '#905056', '#537365'][style];

    function box(x, y0, z, w, h, d, color, round) {
      fixed.part(x * m, y0, z, w, h, d, color, round);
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
        if (bottom >= 0) return;
        floor.part((a + b) / 2, 0, (c + d) / 2, b - a, 0.003, d - c, '#f7e5cf');
      }
      if (!hole) return panel(-X, X, -Z, Z);
      panel(-X, hole.x0, -Z, Z);
      panel(hole.x1, X, -Z, Z);
      panel(hole.x0, hole.x1, -Z, hole.z0);
      panel(hole.x0, hole.x1, hole.z1, Z);
    }
    var well = data.opening = stairs.openings[k - 1];
    /* These guards are drawn with the flight, but obstruct this floor. */
    solid(m * (stairs.side > 0 ? well.x0 : well.x1) - 0.04,
      (well.z0 + well.z1) / 2, 0.06, well.z1 - well.z0, 1.01);
    if (!next) solid(m * (well.x0 + well.x1) / 2, well.z1, well.x1 - well.x0, 0.06, 1.01);
    slab(-0.04, data.opening, '#866044');
    slab(H, stairs.openings[k], white);

    function exterior(alongX, sign) {
      var n = alongX ? nx : nz, bay = alongX ? bayX : bayZ;
      var edge = (alongX ? Z : X) * sign;
      function strip(at, width, bottom, top, depth, inset, color) {
        var line = edge - sign * inset;
        box(alongX ? at : line, bottom, alongX ? line : at,
          alongX ? width : depth, top - bottom, alongX ? depth : width, color);
      }
      var span = n * bay;
      solid(alongX ? 0 : edge, alongX ? edge : 0, alongX ? span : 0.2, alongX ? 0.2 : span, H);
      strip(0, span, 0, sill, 0.09, 0.055, paint);
      strip(0, span, head, H, 0.09, 0.055, paint);
      strip(0, span, 0, 0.11, 0.04, 0.11, white);
      for (var i = 0; i < n; i++) {
        var at = (i + 0.5) * bay - span / 2;
        data.windows.push([m * (alongX ? at : edge), alongX ? edge : at, bay / 2, head - sill, sill]);
        [-1, 1].forEach(function (side) {
          strip(at + side * bay * 0.375, bay / 4, sill, head, 0.09, 0.055, paint);
          strip(at + side * bay / 4, 0.075, sill, head, 0.12, 0.065, white);
        });
        if (alongX ? sign === end && at > split : sign === 1 && (at - cross) * end > 0) {
          strip(at, bay / 2 + 0.62, head + 0.08, head + 0.112, 0.032, 0.25, '#493423');
          [-1, 1].forEach(function (side) {
            var line = edge - sign * 0.25, offset = at + side * bay / 4;
            var curtain = put(items.curtain, alongX ? offset : line, alongX ? line : offset,
              alongX ? 0 : -sign, alongX ? -sign : 0, 0, 0, 0.08);
            curtain.scale.y = head;
          });
        }
        strip(at, 0.045, sill, head, 0.055, 0.06, white);
        strip(at, bay / 2 + 0.2, sill - 0.055, sill, 0.19, 0.1, white);
        strip(at, bay / 2 + 0.12, head - 0.12, head + 0.07, 0.065, 0.13, '#d6c6aa');
      }
    }

    /* Partition on bay boundaries. The smaller end room gets the bath.
       Opposite floors put the bedroom at opposite ends of the house. */
    var split = nx % 2 ? bayX / 2 : 0;
    var end = (variant + k) % 2 ? 1 : -1;
    var cross = nz % 2 ? -end * bayZ / 2 : 0;
    [-1, 1].forEach(function (s) { exterior(true, s); exterior(false, s); });
    function room(name, a, b, c, d) {
      var r = bounds((a + b) / 2, (c + d) / 2, b - a, Math.abs(d - c), H);
      r.name = name;
      var x = (a + b) / 2, z = (c + d) / 2;
      r.lamps = [{ p: [x * m, H - 0.08, z], power: 1 }];
      box(x, H - 0.06, z, 0.44, 0.06, 0.44, brass, true);
      box(x, H - 0.1, z, 0.38, 0.08, 0.38, white, true);
      data.rooms.push(r);
    }
    room('landing', -X, split, -Z, Z);
    room(mainRoom, split, X, cross, end * Z);
    room('bath', split, X, -end * Z, cross);
    box((split + X) / 2, 0, cross, X - split, H, 0.14, white);
    solid((split + X) / 2, cross, X - split, 0.14, H);

    function doorway(name, hinge, dir, start, far) {
      var width = 0.94, top = Math.min(2.03, H - 0.04);
      function wall(a, b) {
        var length = Math.abs(b - a), mid = (a + b) / 2;
        box(split, 0, mid, 0.14, H, length, paint);
        solid(split, mid, 0.14, length, H);
      }
      wall(start, hinge);
      wall(hinge + dir * width, far);
      box(split, top, hinge + dir * width / 2, 0.19, H - top, width, white);
      [hinge, hinge + dir * width].forEach(function (z) {
        box(split, 0, z, 0.19, top, 0.045, white);
      });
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
      door.add(panel.mesh());
      door.position.set(m * (split + 0.08), 0, hinge);
      g.add(door);
      data.doors.push({
        room: name, object: door, width: width, closed: -dir * m * Math.PI / 2,
        collider: solid(split + 0.08 + width / 2, hinge, width, 0.05, top),
        shut: bounds(split + 0.08, hinge + dir * width / 2, 0.05, width, top)
      });
    }
    doorway(mainRoom, cross + end * 0.28, end, cross, end * Z);
    doorway('bath', -end * (Z - 0.38), end, -end * Z, cross);

    function put(item, x, z, dx, dz, w, d, bottom) {
      var piece = draw ? new THREE.Group() : models.interiors.furniture(item);
      if (draw) piece.userData.item = item;
      piece.position.set(m * x, bottom || 0, z);
      piece.rotation.y = Math.atan2(dx * m, dz);
      g.add(piece);
      if (w && !draw) {
        var shade = contact();
        shade.position.set(m * (x + dx * d / 2), 0.028, z + dz * d / 2);
        shade.scale.set(dx ? d : w, dx ? w : d, 1);
        g.add(shade);
      }
      return piece;
    }

    var bx = X - 1.49, bz = cross + end * 1.19;
    var bw = style === 1 ? 1.12 : 1.48;
    var wallZ = cross + end * 0.085;
    function desk(x) {
      put(items.desk, x, wallZ, 0, end, 1.4, 0.72);
      solid(x, wallZ + end * 0.35, 1.4, 0.7, 0.75);
      solid(x - m * end * 0.12, wallZ + end * 0.98, 0.6, 0.6, 1.1);
    }
    if (study) {
      desk(bx);
    } else {
      put(items['bed' + style], bx, wallZ, 0, end, bw, 2.12);
      data.supports.push(bounds(bx, bz, bw, 2.01, 0.575));
      solid(bx, cross + end * 0.15, bw, 0.12, 1.02);
      if (style === 1) {
        put(items.stand, bx + 0.88, wallZ, 0, end, 0.46, 0.4);
        solid(bx + 0.88, wallZ + end * 0.2, 0.46, 0.4, 0.55);
      }
    }
    put(study ? items.print : style === 1 ? items.botanical : items.art, bx, wallZ, 0, end);
    put(style === 1 ? items.rug : items.runner, (split + X) / 2, cross + end * (Z - end * cross) * 0.56, 0, end, 0, 0, 0.005);
    if (X - split >= 5.5) {
      var accent = bx - 1.7;
      if (study) {
        put(items.library, accent, wallZ, 0, end, 1.2, 0.32);
        solid(accent, wallZ + end * 0.16, 1.2, 0.32, 2);
      } else if (style === 1) {
        desk(accent);
      } else {
        put(items.stand, bx - 1.08, wallZ, 0, end, 0.46, 0.4);
        solid(bx - 1.08, wallZ + end * 0.2, 0.46, 0.4, 0.55);
      }
    }
    if (study || style === 2) {
      put(items.chair, bx, end * (Z - 0.28), 0, -end, 1.18, 0.93);
      solid(bx, end * (Z - 0.75), 1.18, 0.92, 0.8);
    }
    if (X - split > 4.5) {
      put(items.plant, split + 1.6, end * (Z - 0.35), 0, -end, 0.44, 0.4);
      solid(split + 1.6, end * (Z - 0.55), 0.4, 0.4, 0.65);
    }

    var cz = end * (Z - 1);
    var storage = study ? items.library : style === 2 ? items.dresser : items.wardrobe;
    var depth = study ? 0.32 : style === 2 ? 0.49 : 0.63;
    var cupboard = put(storage, split + 0.08, cz, 1, 0, 1.22, depth);
    cupboard.scale.y = Math.min(1, (H - 0.05) / 2.36);
    solid(split + 0.08 + depth / 2, cz, depth, 1.24, study ? 2 : style === 2 ? 0.82 : 2.13);

    /* Plumbing shares the bedroom partition. Leave the exterior wall
       below the windows free, even in the shallowest bathroom. */
    var sink = split + 0.77, wc = split + 1.93;
    function bath(x, y0, offset, w, h, d, color, round) {
      box(x, y0, cross - end * offset, w, h, d, color, round);
    }
    bath((split + X) / 2, 0.01, 0.076, X - split, 1.05, 0.01, '#92b3ad');
    bath((split + X) / 2, 1.06, 0.08, X - split, 0.055, 0.02, cloth);
    var bathDepth = Z + end * cross;
    bath((X + split) / 2, 0, bathDepth / 2, X - split, 0.01, bathDepth, '#9fbbb8');
    for (var line = 0.4; line < bathDepth; line += 0.4) {
      bath((X + split) / 2, 0.01, line, X - split, 0.002, 0.012, white);
    }
    for (var tile = split + 0.4; tile < X; tile += 0.4) {
      bath(tile, 0.01, bathDepth / 2, 0.012, 0.002, bathDepth, white);
    }
    var wet = cross - end * 0.095;
    put(items.vanity, sink, wet, 0, -end, 0.94, 0.51, 0.012);
    solid(sink, wet - end * 0.255, 0.94, 0.51, 0.95);
    put(items.toilet, wc, wet, 0, -end, 0.42, 0.68, 0.012);
    solid(wc, wet - end * 0.34, 0.42, 0.68, 0.81);
    put(items.towels, X - 0.62, wet, 0, -end);
    if (X - wc > 3.2 && H > 2.22) {
      put(items.tub, wc + 1.37, wet, 0, -end, 1.65, 0.77, 0.012);
      solid(wc + 1.37, wet - end * 0.38, 1.65, 0.77, 0.56);
    }
    if (style && X - wc > 1.02) {
      put(items.basket, X - 0.55, wet, 0, -end, 0.44, 0.44, 0.012);
      solid(X - 0.55, wet - end * 0.22, 0.44, 0.44, 0.46);
    }

    var shelf = (split - X) / 2 + 0.55;
    var low = put(items.low, shelf, -Z + 0.17, 0, 1, 1.8, 0.32);
    low.scale.y = Math.min(1, (sill - 0.045) / 0.72);
    solid(shelf, -Z + 0.33, 1.8, 0.32, low.scale.y * 0.72);
    if (Z >= 5 && !study && style !== 1) {
      var along = end * (Z - 1.23);
      put(items.desk, split - 0.09, along, -1, 0, 1.4, 0.7);
      solid(split - 0.44, along, 0.7, 1.4, 0.75);
      solid(split - 1.07, along - m * 0.12, 0.6, 0.6, 1.1);
    }
    if (!draw) g.add(floor.mesh(), fixed.mesh());
    return g;
  }

  models.upperRooms = { build: build, items: Object.values(items) };
})();
