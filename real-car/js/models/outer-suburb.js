/* Real Car — js/models/outer-suburb.js: what age does to a house on Mill
 * Lane, and the ground of the estate.
 *
 * RC.models.outerSuburb.wear(house, placement)  adds to a buildings.house()
 *   LOD, before the world takes it: fallen render showing brick, boarded
 *   windows, patches on the roof, a porch mended with what was to hand.
 * RC.models.outerSuburb.grounds(suburb)  a Group: the lanes, each home's
 *   railing and path, sheds, and rough grass out towards the fields.
 * placement.worn is 0 (cared for) to 1 (left to go). */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.outerSuburb = (function () {
  'use strict';

  var made = {}, rails = [];

  function random(seed) {
    var n = (Math.round(seed * 1000) ^ 0x2545f491) >>> 0;
    return function () {
      n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
      return n / 4294967296;
    };
  }

  function canvas(w, h, draw) {
    if (typeof document === 'undefined') return null;
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), random(w + h / 7));
    var t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  function speckle(g, r, w, h, colours, count, size) {
    for (var i = 0; i < count; i++) {
      g.fillStyle = colours[i % colours.length];
      g.fillRect(r() * w, r() * h, 1 + r() * size, 1 + r() * size);
    }
  }

  var SKINS = {
    brick: [0xffffff, function (g, r) {
      g.fillStyle = '#b9ab97';
      g.fillRect(0, 0, 128, 128);
      for (var row = 0; row < 16; row++) {
        for (var i = -1; i < 5; i++) {
          g.fillStyle = ['#8f4b39', '#9d5a44', '#7c3f31', '#a4674c'][Math.floor(r() * 4)];
          g.fillRect(i * 32 + (row % 2) * 16 + 1, row * 8 + 1, 30, 6);
        }
      }
    }],
    rust: [0xffffff, function (g, r) {
      g.fillStyle = '#5b3a2a';
      g.fillRect(0, 0, 64, 64);
      speckle(g, r, 64, 64, ['#8a4a22', '#3e2a22', '#a9642c', '#4d4a46'], 500, 5);
    }],
    wood: [0xffffff, function (g, r) {
      g.fillStyle = '#8a7358';
      g.fillRect(0, 0, 64, 64);
      for (var y = 0; y < 64; y += 2) {
        g.fillStyle = r() < 0.5 ? 'rgba(60,45,30,0.35)' : 'rgba(210,190,150,0.25)';
        g.fillRect(0, y, 64, 1);
      }
    }],
    sheet: [0xffffff, function (g, r) {
      for (var x = 0; x < 64; x += 8) {
        g.fillStyle = '#8b9297';
        g.fillRect(x, 0, 4, 64);
        g.fillStyle = '#6a7075';
        g.fillRect(x + 4, 0, 4, 64);
      }
      speckle(g, r, 64, 64, ['#8a5a36', '#74482c'], 70, 5);
    }],
    tarp: [0x35679a, null], felt: [0x34322f, null], paint: [0xe8e4da, null],
    asphalt: [0x8c8c90, function (g, r) {
      g.fillStyle = '#5c5c5e';
      g.fillRect(0, 0, 128, 128);
      speckle(g, r, 128, 128, ['#6a6a6c', '#4c4c4f', '#77746e'], 2600, 1);
      g.fillStyle = '#505053';
      g.fillRect(20, 30, 17, 9);
      g.fillRect(83, 88, 8, 14);
    }],
    earth: [0xffffff, function (g, r) {
      g.fillStyle = '#8c8272';
      g.fillRect(0, 0, 128, 128);
      speckle(g, r, 128, 128, ['#a29883', '#6e6555', '#7a7f52'], 1500, 3);
    }],
    weed: [0x5f6b32, null], bloom: [0xc2476a, null]
  };

  function skin(name) {
    if (!made[name]) {
      var s = SKINS[name];
      var m = new THREE.MeshStandardMaterial({ color: s[0], roughness: 0.93, side: THREE.DoubleSide });
      if (s[1]) {
        var size = name === 'brick' || name === 'asphalt' || name === 'earth' ? 128 : 64;
        var map = canvas(size, size, s[1]);
        if (map) m.map = map;
      }
      m.name = 'suburb-' + name;
      made[name] = m;
    }
    return made[name];
  }

  /* Gathers flat pieces by material and makes one mesh of each. Pictures are
     laid by the metre, so that a brick is a brick on any piece. */
  function batch() {
    var parts = {};
    function add(name, geometry, x, y, z, turn) {
      var g = geometry.index ? geometry.toNonIndexed() : geometry;
      if (turn) g.applyQuaternion(turn);
      g.translate(x, y, z);
      var scale = name === 'asphalt' || name === 'earth' ? 9 : 1.4;
      var p = g.attributes.position, n = g.attributes.normal;
      var to = parts[name] || (parts[name] = { at: [], n: [], uv: [] });
      for (var i = 0; i < p.count; i++) {
        var px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
        to.at.push(px, py, pz);
        to.n.push(n.getX(i), n.getY(i), n.getZ(i));
        var flat = Math.abs(n.getY(i)) > 0.5, side = Math.abs(n.getX(i)) > Math.abs(n.getZ(i));
        to.uv.push((side && !flat ? pz : px) / scale, (flat ? pz : py) / scale);
      }
    }
    function box(name, w, h, d, x, y, z, ry, rx, rz) {
      add(name, new THREE.BoxGeometry(w, h, d), x, y, z, ry || rx || rz ?
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0, 'YXZ')) : null);
    }
    function into(group, shadows) {
      Object.keys(parts).forEach(function (name) {
        var geo = new THREE.BufferGeometry(), part = parts[name];
        geo.setAttribute('position', new THREE.Float32BufferAttribute(part.at, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(part.n, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(part.uv, 2));
        var mesh = new THREE.Mesh(geo, skin(name));
        mesh.name = 'worn-' + name;
        mesh.castShadow = !!shadows;
        mesh.receiveShadow = true;
        group.add(mesh);
      });
    }
    return { add: add, box: box, into: into };
  }

  /* a tuft of rank grass */
  function tuft(out, x, z, wide, high, turn) {
    for (var i = 0; i < 3; i++) {
      var a = turn + i * 2.1;
      out.add('weed', new THREE.ConeGeometry(wide * 0.3, high * (1 - i * 0.2), 4),
        x + Math.cos(a) * wide * 0.3, high * (1 - i * 0.2) / 2, z + Math.sin(a) * wide * 0.3);
    }
  }

  /* a ragged patch of wall, w by h, facing +z */
  function ragged(w, h, r) {
    var shape = new THREE.Shape();
    for (var i = 0; i < 26; i++) {
      /* broken along the courses: notches in and out, no smooth oval */
      var a = i / 26 * Math.PI * 2, k = i % 2 ? 0.75 + r() * 0.25 : 0.45 + r() * 0.5;
      var x = Math.max(-1, Math.min(1, Math.cos(a) * 1.3 * k)) * w / 2;
      var y = Math.max(-1, Math.min(1, Math.sin(a) * 1.3 * k)) * h / 2;
      if (i) shape.lineTo(x, y); else shape.moveTo(x, y);
    }
    return new THREE.ShapeGeometry(shape);
  }

  /* patches lying on whatever the roof is there, found from above */
  function roofPatches(level, w, d, height, count, r, out) {
    var ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), up = new THREE.Vector3(0, 0, 1);
    level.updateMatrixWorld(true);
    for (var i = 0, done = 0; i < count * 5 && done < count; i++) {
      ray.set(new THREE.Vector3((r() - 0.5) * (w - 2.4), height + 8, (r() - 0.5) * (d - 2.4)), down);
      var hit = ray.intersectObject(level, true)[0];
      if (!hit || hit.point.y < height - 0.1 || !hit.face) continue;
      var n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
      if (n.y < 0) n.negate();
      if (n.y < 0.5) continue;
      var turn = new THREE.Quaternion().setFromUnitVectors(up, n);
      var at = hit.point.addScaledVector(n, 0.05);
      out.add(['tarp', 'felt', 'sheet'][Math.floor(r() * 3)], ragged(1 + r() * 1.4, 0.8 + r(), r),
        at.x, at.y, at.z, turn);
      done++;
    }
  }

  function wear(house, p) {
    var size = house.userData.size, plan = house.userData.plan;
    if (!size || !house.levels) return;
    var w = size.x, d = size.z, worn = p.worn, r = random(p.x * 3 + p.z);
    var out = batch(), base = plan ? plan.floorY : 0.3;
    var storeys = Math.max(1, Math.round(size.height / 3)), storey = (size.height - base) / storeys;
    var faces = [[0, w, d], [Math.PI, w, d], [Math.PI / 2, d, w], [-Math.PI / 2, d, w]];
    faces.forEach(function (f) {
      var turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f[0]);
      function on(name, geometry, u, y, off) {
        var at = new THREE.Vector3(u, y, f[2] / 2 + off).applyQuaternion(turn);
        out.add(name, geometry, at.x, at.y, at.z, turn);
      }
      var half = f[1] / 2;
      /* render gone at the corners, between the floors and along the foot,
         where no window is; brick shows under it */
      for (var i = 0; i < Math.round(worn * 5); i++) {
        var pick = r();
        if (pick < 0.4) {
          var high = 0.8 + r() * 2;
          on('brick', ragged(0.55, high, r), (r() < 0.5 ? -1 : 1) * (half - 0.3),
            base + high / 2 + r() * (size.height - base - high), 0.065);
        } else if (pick < 0.7 && storeys > 1 && f[0] !== 0) {
          on('brick', ragged(1 + r() * 2, storey * 0.3, r), (r() - 0.5) * (f[1] - 3),
            base + storey * (1 + Math.floor(r() * (storeys - 1))) + storey * 0.05, 0.065);
        } else if (f[0] !== 0) {
          on('brick', ragged(1 + r() * 2.5, storey * 0.2, r), (r() - 0.5) * (f[1] - 3),
            base + storey * 0.1, 0.065);
        }
      }
    });
    /* boards nailed over some of the windows */
    (plan && plan.windows || []).forEach(function (win) {
      for (var row = 0; row < storeys; row++) {
        if (r() > (worn - 0.4) * 0.6) continue;
        var front = Math.abs(Math.abs(win[1]) - d / 2) < 0.01;
        var sx = front ? 0 : Math.sign(win[0]), sz = front ? Math.sign(win[1]) : 0;
        var y = base + row * storey + win[4];
        for (var k = 0; k < 4; k++) {
          out.box('wood', win[2] + 0.25, win[3] / 4.6, 0.04,
            win[0] + sx * 0.13, y + (k + 0.5) * win[3] / 4, win[1] + sz * 0.13,
            front ? 0 : Math.PI / 2, 0, (r() - 0.5) * 0.12);
        }
      }
    });
    roofPatches(house.levels[0].object, w, d, size.height, Math.round(worn * 4), r, out);
    /* the porch: a sheet on two props, patched, sagging where it is worst */
    var door = plan && plan.front ? plan.front.x : 0, sag = worn > 0.4 ? (r() - 0.5) * worn * 0.25 : 0;
    var post = worn > 0.4 ? 'rust' : 'paint';
    out.box(worn > 0.4 ? 'sheet' : 'felt', 2.6, 0.08, 1.5, door, 2.75, d / 2 + 0.7, 0, 0.14, sag);
    [-1.15, 1.15].forEach(function (x) {
      out.box(post, 0.1, 2.7, 0.1, door + x, 1.35, d / 2 + 1.3, 0, 0, sag / 2);
    });
    if (worn > 0.6) out.box('wood', 0.9, 0.05, 0.7, door + 0.6, 2.84, d / 2 + 0.75, 0.3, 0.14, sag);
    house.levels.forEach(function (level, band) {
      if (band < 2) out.into(level.object, band === 0);
    });
  }

  function grounds(suburb) {
    var root = new THREE.Group();
    rails = [];
    root.name = 'outer-suburb';
    var out = batch(), solids = root.userData.solids = [];
    root.userData.sheds = [];
    suburb.lanes.forEach(function (l) {
      var wide = l.x1 - l.x0, deep = l.z1 - l.z0, across = wide < deep;
      out.box('earth', wide + (across ? 3 : 0), 0.03, deep + (across ? 0 : 3),
        (l.x0 + l.x1) / 2, 0.005, (l.z0 + l.z1) / 2);
      out.box('asphalt', wide, 0.03, deep, (l.x0 + l.x1) / 2, across ? 0.018 : 0.025, (l.z0 + l.z1) / 2);
    });
    suburb.homes.forEach(function (p) {
      var r = random(p.z * 5 + p.x), c = Math.round(Math.cos(p.rotationY)), s = Math.round(Math.sin(p.rotationY));
      var flats = p.height > 7;
      function at(lx, lz) { return { x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c }; }
      function put(name, w, h, d, lx, y, lz, rz) {
        var q = at(lx, lz);
        out.box(name, w, h, d, q.x, y, q.z, p.rotationY, 0, rz);
      }
      function solid(lx0, lx1, lz0, lz1) {
        var a = at(lx0, lz0), b = at(lx1, lz1);
        solids.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2,
          hx: Math.abs(b.x - a.x) / 2, hz: Math.abs(b.z - a.z) / 2 });
      }
      /* the front path, from the door out to the road */
      var end = p.z === 123 ? 13.5 : 7.5;
      put('earth', 1.5, 0.03, end - 4, 0, 0.02, 4 + (end - 4) / 2);
      /* the railing, open at the path; bent and gappy where nobody cares */
      var rail = p.worn > 0.35 ? 'rust' : 'paint', front = 7;
      /* each run stands on its own, so that a car can lay it down */
      [-1, 1].forEach(function (side) {
        var run = new THREE.Group(), parts = batch(), middle = at(side * 3, front);
        for (var x = -2; x <= 2; x += 0.5) {
          if (p.worn > 0.5 && r() < p.worn * 0.18) continue;
          parts.box(rail, 0.05, 1, 0.05, x, 0.5, 0, 0, 0,
            p.worn > 0.5 && r() < 0.25 ? (r() - 0.5) * 0.7 : 0);
        }
        parts.box(rail, 4, 0.06, 0.05, 0, 0.92, 0, 0, 0, p.worn > 0.7 ? side * -0.03 : 0);
        parts.box(rail, 4, 0.06, 0.05, 0, 0.25, 0);
        parts.into(run, false);
        run.position.set(middle.x, 0, middle.z);
        run.rotation.order = 'YXZ';
        run.rotation.y = p.rotationY;
        root.add(run);
        rails.push(run);
      });
      if (p.worn < 0.3) {
        [-3.4, -2.6, 2.6, 3.4].forEach(function (x) {
          put('weed', 0.55, 0.3, 0.55, x, 0.15, 5);
          put('bloom', 0.22, 0.14, 0.22, x, 0.36, 5);
        });
      } else {
        for (var i = 0; i < p.worn * 14; i++) {
          var q = at((r() - 0.5) * 10, 4.4 + r() * 2.4);
          tuft(out, q.x, q.z, 0.2 + r() * 0.35, 0.15 + r() * 0.35, r() * 6);
        }
      }
      /* a shed or a lean-to behind, of what was to hand */
      if (!flats && p.worn > 0.3) {
        var x = (r() < 0.5 ? -1 : 1) * 2.4, wall = r() < 0.5 ? 'wood' : 'sheet';
        /* one he can walk into (models/outbuilding-rooms.js), its door away
           from the house; its boxes are named by material, the floor is felt */
        var q = at(x, -5.25), roof = wall === 'wood' ? 'sheet' : 'felt';
        var shed = RC.models.outbuildings.spec('shed', q.x, q.z, p.rotationY + Math.PI, 3, 2.4,
          { wall: skin(wall), roof: skin(roof), door: '#3f3a33', trim: '#463a2c' });
        root.userData.sheds.push(shed);
      }
    });
    /* out to the fields the grass runs rough */
    var r = random(7);
    for (var i = 0; i < 260; i++) {
      var x = -40 + r() * 128, z = r() < 0.5 ? 196 + r() * 92 : 136 + r() * 158;
      if (z < 196 && x > -32) continue;
      if (x > 66 && z < 232) continue;
      tuft(out, x, z, 0.3 + r() * 0.8, 0.25 + r() * 0.6, r() * 6);
    }
    out.into(root, false);
    if (rails.length) share(root);
    return root;
  }

  /* the railing a run draws by itself */
  function ownMesh(run) {
    return run.children.filter(function (o) { return o.isMesh; })[0];
  }

  /* Standing runs share a mesh per 100 m cell and material. The run groups
     keep their collision and LAN indices; their own meshes draw only when
     that run is lying down, so a fallen run has no standing duplicate. */
  function share(root) {
    var group = new THREE.Group(), chunks = {}, P = RC.roadProfile,
      box = new THREE.Box3(), centre = new THREE.Vector3();
    group.name = 'outer-suburb-railings';
    group.userData.profileShaped = true;
    root.updateMatrixWorld(true);
    rails.forEach(function (run) {
      /* the old small run was moved onto the land, not bent as one chunk */
      if (P) {
        box.setFromObject(run);
        if (!box.isEmpty() && P.sloped(box.min.x, box.min.z, box.max.x, box.max.z)) {
          box.getCenter(centre);
          run.position.y += P.groundAt(centre.x, centre.z);
          run.userData.profileShaped = true;
          run.updateMatrixWorld(true);
        }
      }
      var mesh = ownMesh(run);
      if (!mesh) return;
      var material = mesh.name.slice('worn-'.length);
      var key = Math.floor(run.position.x / 100) + ':' + Math.floor(run.position.z / 100) + ':' + material;
      var chunk = chunks[key] || (chunks[key] = { material: material, at: [], n: [], uv: [], runs: [] });
      var geometry = mesh.geometry, position = geometry.attributes.position,
        normal = geometry.attributes.normal, uv = geometry.attributes.uv;
      var matrix = run.matrixWorld, normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix),
        v = new THREE.Vector3(), n = new THREE.Vector3(), from = chunk.at.length / 3;
      for (var i = 0; i < position.count; i++) {
        v.fromBufferAttribute(position, i).applyMatrix4(matrix);
        chunk.at.push(v.x, v.y, v.z);
        n.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
        chunk.n.push(n.x, n.y, n.z);
        chunk.uv.push(uv.getX(i), uv.getY(i));
      }
      chunk.runs.push({ run: run, mesh: mesh, from: from, count: position.count });
      mesh.visible = false;
    });
    Object.keys(chunks).forEach(function (key) {
      var chunk = chunks[key], geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(chunk.at, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(chunk.n, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(chunk.uv, 2));
      var mesh = new THREE.Mesh(geometry, skin(chunk.material));
      mesh.name = 'suburb-railing-' + chunk.material;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.userData.area = key;
      group.add(mesh);
      chunk.runs.forEach(function (part, index) {
        geometry.addGroup(part.from, part.count, 0);
        part.run.userData.shared = { mesh: mesh, part: index, own: part.mesh.geometry, was: null };
      });
    });
    root.add(group);
  }

  /* a car that meets a railing lays it over, away from itself */
  function flatten(car) {
    if (Math.abs(car.speed) < 1) return;
    var fx = -Math.sin(car.heading), fz = -Math.cos(car.heading), way = car.speed < 0 ? -2 : 2;
    rails.forEach(function (run, i) {
      if (run.rotation.x) return;
      var c = Math.cos(run.rotation.y), s = Math.sin(run.rotation.y);
      var dx = car.pos.x + fx * way - run.position.x, dz = car.pos.z + fz * way - run.position.z;
      var along = dx * c - dz * s, across = dx * s + dz * c;
      if (Math.abs(along) > 2.9 || Math.abs(across) > 1) return;
      var side = across > 0 ? -1 : 1;
      lay(i, side);
      if (RC.gardenBoundaries) RC.gardenBoundaries.railFell(i, side);
    });
  }

  /* The fallen copy comes from the run's range of the shared mesh, which is
     already set onto the land, and goes back into the run's own frame. */
  function cut(run, shared, group) {
    var source = shared.mesh.geometry, geometry = new THREE.BufferGeometry();
    Object.keys(source.attributes).forEach(function (name) {
      var attribute = source.attributes[name], size = attribute.itemSize,
        from = group.start * size, to = (group.start + group.count) * size;
      geometry.setAttribute(name, new THREE.BufferAttribute(attribute.array.slice(from, to),
        size, attribute.normalized));
    });
    run.updateWorldMatrix(true, false);
    shared.mesh.updateWorldMatrix(true, false);
    geometry.applyMatrix4(new THREE.Matrix4().copy(run.matrixWorld).invert()
      .multiply(shared.mesh.matrixWorld));
    return geometry;
  }

  /* one run laid over to a side: by the car here, or by a friend's */
  function lay(i, side) {
    var run = rails[i];
    if (!run || run.rotation.x) return;
    var shared = run.userData.shared, mesh = ownMesh(run);
    if (shared) {
      var group = shared.mesh.geometry.groups[shared.part],
        attribute = shared.mesh.geometry.attributes.position,
        from = group.start * 3, to = from + group.count * 3;
      shared.was = { attribute: attribute, from: from, values: attribute.array.slice(from, to) };
      if (mesh) {
        if (mesh.geometry !== shared.own) mesh.geometry.dispose();
        mesh.geometry = cut(run, shared, group);
      }
      attribute.array.fill(0, from, to);
      attribute.needsUpdate = true;
    }
    run.rotation.x = side * 1.45;
    if (mesh) mesh.visible = true;
  }

  /* [run, side] of those lying */
  function fallen() {
    return rails.reduce(function (out, run, i) {
      if (run.rotation.x) out.push([i, run.rotation.x > 0 ? 1 : -1]);
      return out;
    }, []);
  }

  function reset() {
    rails.forEach(function (run) {
      run.rotation.x = 0;
      var shared = run.userData.shared, mesh = ownMesh(run);
      if (mesh) {
        if (shared && mesh.geometry !== shared.own) {
          mesh.geometry.dispose();
          mesh.geometry = shared.own;
        }
        mesh.visible = false;
      }
      if (!shared || !shared.was) return;
      shared.was.attribute.array.set(shared.was.values, shared.was.from);
      shared.was.attribute.needsUpdate = true;
      shared.was = null;
    });
  }

  return { wear: wear, grounds: grounds, flatten: flatten, lay: lay, fallen: fallen, reset: reset };
})();
