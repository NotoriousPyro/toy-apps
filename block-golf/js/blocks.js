/* Block Golf — blocks: the studded toy-block palette.
 * Classic script; defines window.BG.blocks. Needs three.min.js and works
 * standalone (no engine needed to build meshes).
 *
 * Collider conventions are PINNED by js/physics.js (read its header):
 *   - pos.x/pos.z = CENTER of the footprint; pos.y = BASE (bottom) of the
 *     collider, which occupies y in [pos.y, pos.y + size.h].
 *   - shape 'ramp': walkable surface rising from pos.y at local z=-size.d/2
 *     to pos.y+size.h at local z=+size.d/2 (local +z is UPHILL). Courses
 *     turn a ramp with rotY to aim the slope (the default camera sits on
 *     the +z side, so a ramp along the shooting direction uses rotY=PI).
 *   - tag 'ground' (box/moving): walkable top at pos.y + size.h; sides
 *     solid below the top. tag 'wall': solid. tags 'water'/'hole' are
 *     skipped by physics collision — their zones do the work.
 *   - cylinders carry their height in size.h (physics reads size.h or h
 *     for the top; a cylinder without height never collides).
 *   - shape 'moving' / tag 'mover': solid, pushes the ball. update(t)
 *     must set the collider's vel:{x,z} (physics reads it for the push;
 *     without vel it finite-differences pos, which cannot see rotation).
 *
 * Every factory returns {mesh, colliders, zones} built at the origin:
 *   mesh      — a THREE.Group; position/rotate it to place the block.
 *   colliders — local-space descriptors as pinned above.
 *   zones     — local-space triggers: {type:'water', pos:{x,z}, size:{w,d},
 *               rotY} or {type:'hole', pos:{x,z}, radius}.
 *
 * BG.blocks.place(result, x, z, rotY) positions the mesh and returns
 * {mesh, colliders, zones} with WORLD-space colliders and zones (the
 * returned copies are what BG.physics should get). For moving colliders
 * the returned update(t) yields world-space pos/rotY/vel and still moves
 * the mesh part together with the collider. Call the factory again for a
 * second instance; place() moves the mesh it is given.
 *
 * Other conventions: ground top is y=0; a mover ping-pongs along its path
 * waypoints; windmill blades turn at `speed` radians per second; update(t)
 * is deterministic in t so physics and visuals always agree. Studs are one
 * per unit cell on flat top faces (InstancedMesh, one draw call per block);
 * ramp slopes and water stay smooth so the ball rolls and splashes cleanly.
 */
(function () {
  'use strict';

  window.BG = window.BG || {};

  var STUD_R = 0.16;
  var STUD_H = 0.1;

  function studMaterial(color) {
    return new THREE.MeshStandardMaterial({
      color: color,
      roughness: 0.38,
      metalness: 0.02
    });
  }

  /* One stud per unit cell on a flat top face at height topY. */
  function addStuds(group, w, d, topY, color, cx, cz) {
    var nx = Math.max(1, Math.round(w));
    var nz = Math.max(1, Math.round(d));
    var geo = new THREE.CylinderGeometry(STUD_R, STUD_R, STUD_H, 10);
    var inst = new THREE.InstancedMesh(geo, studMaterial(color), nx * nz);
    var m = new THREE.Matrix4();
    var i = 0;
    for (var ix = 0; ix < nx; ix++) {
      for (var iz = 0; iz < nz; iz++) {
        var x = (cx || 0) - w / 2 + (ix + 0.5) * (w / nx);
        var z = (cz || 0) - d / 2 + (iz + 0.5) * (d / nz);
        m.makeTranslation(x, topY + STUD_H / 2, z);
        inst.setMatrixAt(i++, m);
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
    return inst;
  }

  /* Box whose BOTTOM sits at y (mesh helper; colliders use base too). */
  function box(w, h, d, color, y) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), studMaterial(color));
    mesh.position.y = (y || 0) + h / 2;
    return mesh;
  }

  /* Collider descriptor with the pinned base convention: pos.y is the
   * BOTTOM of the collider. Cylinders carry radius plus size.h (their
   * height) so physics can compute the top (pos.y + size.h). */
  function collider(shape, pos, size, tag, restitution) {
    var c = {
      shape: shape,
      pos: { x: pos.x || 0, y: pos.y || 0, z: pos.z || 0 },
      rotY: 0,
      tag: tag,
      restitution: restitution
    };
    if (typeof size === 'number') {
      c.radius = size;
      c.size = { w: size * 2, h: size * 2, d: size * 2 };
    } else {
      c.size = { w: size.w, h: size.h, d: size.d };
      if (shape === 'cylinder') c.radius = size.w / 2;
    }
    return c;
  }

  /* Triangular-prism ramp pinned to physics: low edge at local z=-d/2
   * (y = base), slope rising toward local +z up to y = base + h, small
   * flat cap (capDepth) at the top, vertical back face at z=+d/2. */
  function wedgeGeometry(w, d, h, capDepth) {
    var hw = w / 2;
    var cap = Math.min(capDepth, d * 0.5);
    var A = [-hw, 0, -d / 2], B = [hw, 0, -d / 2];
    var C = [hw, 0, d / 2], D = [-hw, 0, d / 2];
    var E = [-hw, h, d / 2 - cap], F = [hw, h, d / 2 - cap];
    var G = [-hw, h, d / 2], H = [hw, h, d / 2];
    var tris = [
      A, B, C, A, C, D,       /* bottom */
      A, E, F, A, F, B,       /* slope, rising toward +z */
      E, G, H, E, H, F,       /* top cap */
      G, D, C, G, C, H,       /* back */
      A, D, G, A, G, E,       /* left side */
      B, F, H, B, H, C        /* right side */
    ];
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
    geo.computeVertexNormals();
    return geo;
  }

  /* Point at distance s along a polyline, ping-ponging: 0..len..0..len.. */
  function pathPoint(path, s) {
    var total = 0;
    var segs = [];
    for (var i = 1; i < path.length; i++) {
      var dx = path[i].x - path[i - 1].x;
      var dz = path[i].z - path[i - 1].z;
      var len = Math.sqrt(dx * dx + dz * dz);
      segs.push({ a: path[i - 1], b: path[i], len: len, dx: dx, dz: dz });
      total += len;
    }
    if (!segs.length || total === 0) {
      return { x: path[0].x, z: path[0].z, angle: 0 };
    }
    var cycle = total * 2;
    var u = ((s % cycle) + cycle) % cycle;
    if (u > total) u = cycle - u;
    for (var j = 0; j < segs.length; j++) {
      if (u <= segs[j].len || j === segs.length - 1) {
        var f = segs[j].len ? Math.min(1, u / segs[j].len) : 0;
        return {
          x: segs[j].a.x + segs[j].dx * f,
          z: segs[j].a.z + segs[j].dz * f,
          angle: Math.atan2(segs[j].dx, segs[j].dz)
        };
      }
      u -= segs[j].len;
    }
    return { x: path[0].x, z: path[0].z, angle: 0 };
  }

  function pathLength(path) {
    var total = 0;
    for (var i = 1; i < path.length; i++) {
      var dx = path[i].x - path[i - 1].x;
      var dz = path[i].z - path[i - 1].z;
      total += Math.sqrt(dx * dx + dz * dz);
    }
    return total;
  }

  var blocks = {
    studMaterial: studMaterial,

    grass: function (w, d) {
      var group = new THREE.Group();
      group.add(box(w, 0.5, d, 0x58c24b, -0.5)); /* top face at y=0 */
      addStuds(group, w, d, 0, 0x6fd35f);
      return {
        mesh: group,
        colliders: [collider('box', { x: 0, y: -0.5, z: 0 }, { w: w, h: 0.5, d: d }, 'ground', 0.15)],
        zones: []
      };
    },

    wall: function (w, h, d) {
      var group = new THREE.Group();
      group.add(box(w, h, d, 0xe8503a, 0));
      addStuds(group, w, d, h, 0xf4705c);
      return {
        mesh: group,
        colliders: [collider('box', { x: 0, y: 0, z: 0 }, { w: w, h: h, d: d }, 'wall', 0.55)],
        zones: []
      };
    },

    water: function (w, d) {
      var group = new THREE.Group();
      var mat = new THREE.MeshStandardMaterial({
        color: 0x2f9bff,
        roughness: 0.15,
        metalness: 0.1,
        transparent: true,
        opacity: 0.8
      });
      var slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.4, d), mat);
      slab.position.y = -0.22; /* surface just below ground level */
      group.add(slab);
      return {
        mesh: group,
        colliders: [collider('box', { x: 0, y: -0.42, z: 0 }, { w: w, h: 0.4, d: d }, 'water', 0)],
        zones: [{ type: 'water', pos: { x: 0, z: 0 }, size: { w: w, d: d }, rotY: 0 }]
      };
    },

    ramp: function (w, d, h, rotY) {
      var group = new THREE.Group();
      var geo = wedgeGeometry(w, d, h, 0.3);
      var mat = studMaterial(0xf2a33c);
      mat.side = THREE.DoubleSide;
      var slope = new THREE.Mesh(geo, mat);
      group.add(slope);
      addStuds(group, w, 0.3, h, 0xf7b95c, 0, d / 2 - 0.15); /* studs on the top cap */
      var c = collider('ramp', { x: 0, y: 0, z: 0 }, { w: w, h: h, d: d }, 'ground', 0.1);
      c.rotY = rotY || 0;
      group.rotation.y = c.rotY;
      return { mesh: group, colliders: [c], zones: [] };
    },

    bridge: function (w, d, h) {
      var group = new THREE.Group();
      var deckH = 0.3;
      group.add(box(w, deckH, d, 0x8e6bbf, h - deckH)); /* deck top at y=h */
      addStuds(group, w, d, h, 0xa583d6);
      /* rails along the two long sides, standing on the deck */
      [-1, 1].forEach(function (side) {
        var rail = box(0.15, 0.35, d, 0xf2c14e, h);
        rail.position.x = side * (w / 2 - 0.075);
        group.add(rail);
      });
      /* legs from the ground up to the deck */
      var legH = Math.max(0.1, h - deckH);
      var legGeo = new THREE.CylinderGeometry(0.14, 0.14, legH, 8);
      var legMat = studMaterial(0x6b4f9e);
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (corner) {
        var leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(corner[0] * (w / 2 - 0.25), legH / 2, corner[1] * (d / 2 - 0.25));
        group.add(leg);
      });
      var colliders = [
        collider('box', { x: 0, y: h - deckH, z: 0 }, { w: w, h: deckH, d: d }, 'ground', 0.2)
      ];
      [-1, 1].forEach(function (side) {
        colliders.push(collider('box',
          { x: side * (w / 2 - 0.075), y: h, z: 0 },
          { w: 0.15, h: 0.35, d: d }, 'wall', 0.4));
      });
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (corner) {
        colliders.push(collider('cylinder',
          { x: corner[0] * (w / 2 - 0.25), y: 0, z: corner[1] * (d / 2 - 0.25) },
          { w: 0.28, h: legH, d: 0.28 }, 'wall', 0.4));
      });
      return { mesh: group, colliders: colliders, zones: [] };
    },

    windmill: function (radius, speed) {
      var group = new THREE.Group();
      var postH = 2.2;
      var post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.28, postH, 12),
        studMaterial(0xf5f0e6)
      );
      post.position.y = postH / 2;
      group.add(post);
      addStuds(group, 0.5, 0.5, postH, 0xe8503a);

      var bladeH = 0.35;
      var bladeBase = 0.55 - bladeH / 2;
      var rotor = new THREE.Group();
      rotor.position.y = 0.55;
      var bar = box(radius * 2, bladeH, 0.28, 0xe8503a, -bladeH / 2);
      rotor.add(bar);
      [-1, 1].forEach(function (side) {
        var paddle = box(0.5, 0.7, 0.3, 0xf2c14e, -0.35);
        paddle.position.x = side * (radius - 0.25);
        rotor.add(paddle);
      });
      addStuds(rotor, radius * 2, 0.28, bladeH / 2, 0xf4705c);
      group.add(rotor);

      var blade = collider('moving', { x: 0, y: bladeBase, z: 0 },
        { w: radius * 2, h: bladeH, d: 0.28 }, 'mover', 0.6);
      blade.update = function (t) {
        var omega = speed || 0;
        var angle = (t || 0) * omega;
        rotor.rotation.y = angle;
        blade.pos = { x: 0, y: bladeBase, z: 0 };
        blade.rotY = angle;
        /* Surface velocity of the sweeping bar, sampled at an effective
         * arm length (physics pushes along the contact normal with this
         * single vector; exact velocity varies along the bar). Local +x
         * maps to world (cos, -sin) under rotation.y = angle. */
        var arm = radius * 0.6;
        blade.vel = {
          x: -arm * omega * Math.sin(angle),
          z: -arm * omega * Math.cos(angle)
        };
      };

      return {
        mesh: group,
        colliders: [
          collider('cylinder', { x: 0, y: 0, z: 0 }, { w: 0.56, h: postH, d: 0.56 }, 'wall', 0.5),
          blade
        ],
        zones: []
      };
    },

    mover: function (w, h, d, path, speed) {
      var group = new THREE.Group();
      var inner = new THREE.Group();
      inner.add(box(w, h, d, 0x3fb8af, 0));
      addStuds(inner, w, d, h, 0x5fd0c8);
      group.add(inner);

      var pts = (path && path.length) ? path : [{ x: 0, z: 0 }];
      var len = pathLength(pts);
      var start = pathPoint(pts, 0);
      inner.position.set(start.x, 0, start.z);
      inner.rotation.y = start.angle;

      var c = collider('moving', { x: start.x, y: 0, z: start.z },
        { w: w, h: h, d: d }, 'mover', 0.5);
      c.rotY = start.angle;
      c.update = function (t) {
        var s = (t || 0) * (speed || 0);
        var p = pathPoint(pts, s);
        /* velocity from a small deterministic step ahead (ping-pong
         * flips direction at the ends, and this follows it exactly) */
        var p2 = pathPoint(pts, s + 0.02);
        inner.position.set(p.x, 0, p.z);
        inner.rotation.y = p.angle;
        c.pos = { x: p.x, y: 0, z: p.z };
        c.rotY = p.angle;
        c.vel = { x: (p2.x - p.x) / 0.02, z: (p2.z - p.z) / 0.02 };
      };
      /* exposed so callers can size delays */
      c.pathLength = len;

      return { mesh: group, colliders: [c], zones: [] };
    },

    holeCup: function (radius) {
      var group = new THREE.Group();
      var cup = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, 0.5, 20),
        new THREE.MeshStandardMaterial({ color: 0x1a1a2e, roughness: 0.9 })
      );
      cup.position.y = -0.26;
      group.add(cup);
      /* the dark opening lies above the floor studs, which would hide the cup */
      var opening = new THREE.Mesh(
        new THREE.CircleGeometry(radius, 24),
        new THREE.MeshBasicMaterial({ color: 0x14141f })
      );
      opening.rotation.x = -Math.PI / 2;
      opening.position.y = STUD_H + 0.005;
      group.add(opening);
      var rim = new THREE.Mesh(
        new THREE.RingGeometry(radius, radius + 0.09, 24),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, side: THREE.DoubleSide })
      );
      rim.rotation.x = -Math.PI / 2;
      rim.position.y = STUD_H + 0.01;
      group.add(rim);
      /* small flag so the cup is easy to spot */
      var pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.045, 2.2, 8),
        studMaterial(0xf5f0e6)
      );
      pole.position.set(0, 1.1, 0);
      group.add(pole);
      var flag = box(0.75, 0.48, 0.04, 0xffd23f, 1.72);
      flag.position.x = 0.375;
      group.add(flag);
      return {
        mesh: group,
        colliders: [collider('cylinder', { x: 0, y: -0.51, z: 0 }, { w: radius * 2, h: 0.5, d: radius * 2 }, 'hole', 0)],
        zones: [{ type: 'hole', pos: { x: 0, z: 0 }, radius: radius }]
      };
    },

    teeMarker: function () {
      var group = new THREE.Group();
      var disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.45, 0.06, 20),
        studMaterial(0xffd23f)
      );
      disc.position.y = 0.03;
      group.add(disc);
      addStuds(group, 0.5, 0.5, 0.06, 0xffe27a);
      return { mesh: group, colliders: [], zones: [] };
    },

    /* Positions a factory result and returns world-space colliders/zones.
     * Moving colliders keep working: their update(t) then yields
     * world-space pos/rotY/vel and still moves the mesh part. */
    place: function (result, x, z, rotY) {
      var theta = rotY || 0;
      var cos = Math.cos(theta);
      var sin = Math.sin(theta);
      function xp(p) {
        return {
          x: x + p.x * cos + p.z * sin,
          y: p.y,
          z: z - p.x * sin + p.z * cos
        };
      }
      function xv(v) {
        return { x: v.x * cos + v.z * sin, z: -v.x * sin + v.z * cos };
      }
      result.mesh.position.set(x, 0, z);
      result.mesh.rotation.y = (result.mesh.rotation.y || 0) + theta;

      var colliders = result.colliders.map(function (c) {
        var copy = {};
        for (var k in c) {
          if (k === 'update') continue;
          copy[k] = c[k];
        }
        copy.pos = xp(c.pos);
        copy.rotY = (c.rotY || 0) + theta;
        if (c.size) copy.size = { w: c.size.w, h: c.size.h, d: c.size.d };
        if (typeof c.update === 'function') {
          var orig = c.update;
          copy.update = function (t) {
            orig(t); /* moves the original collider locally + the mesh part */
            copy.pos = xp(c.pos);
            copy.rotY = (c.rotY || 0) + theta;
            if (c.vel) copy.vel = xv(c.vel);
          };
        }
        return copy;
      });

      var zones = result.zones.map(function (zn) {
        var copy = {};
        for (var k in zn) copy[k] = zn[k];
        var p = xp({ x: zn.pos.x, y: 0, z: zn.pos.z });
        copy.pos = { x: p.x, z: p.z };
        if (zn.size) copy.size = { w: zn.size.w, d: zn.size.d };
        copy.rotY = (zn.rotY || 0) + theta;
        return copy;
      });

      return { mesh: result.mesh, colliders: colliders, zones: zones };
    }
  };

  BG.blocks = blocks;
})();
