/* Real Car — js/blast-effects.js: what an explosion does. One event: fire,
 * flash, smoke, dust, flying lumps, a scorch, rumble and a shaken camera;
 * harm that falls off with distance to cars, people, the player and
 * buildings, none of it through a building that stands in the way.
 *
 * RC.blast.detonate(point, opts) -> the event's chain
 *   point       { x, y, z } in the world; y may be left out (the ground)
 *   opts.kind   'car', 'grenade', 'rocket', 'tnt' or 'warhead'
 *   opts.owner  'player' when he set it off: the police hear of it once
 *   opts.chain  the chain of the blast that set this one off, if any
 *   opts.source a car that blows up: it has its own fireball and takes no harm
 *   opts.ghost  only to be seen: a LAN host has judged it
 *   opts.remote the seat of the friend who set it off
 * RC.blast.witness(at, age) -> a LAN guest's share of the host's warhead
 * RC.blast.clear(from, to) -> true with no building between the two points
 * RC.blast.update(dt), RC.blast.reset()
 * RC.blast.prepare() -> makes what is seen, ahead of the first blast */
window.RC = window.RC || {};
RC.blast = (function () {
  'use strict';

  /* radius m; cars: health at the centre; joules: on a building wall;
     push: m/s given to a car at the centre; size: of what is seen and heard */
  var KINDS = {
    car: { radius: 8, cars: 100, joules: 90000, push: 4, size: 1 },
    grenade: { radius: 7, cars: 70, joules: 140000, push: 4, size: 0.8 },
    rocket: { radius: 9, cars: 140, joules: 320000, push: 8, size: 1.3 },
    tnt: { radius: 13, cars: 200, joules: 650000, push: 11, size: 2 },
    /* in stages: each takes the ring outside the one before */
    warhead: { radius: 70, cars: 320, joules: 2200000, push: 16, size: 7,
      stages: [[0, 22], [0.7, 44], [1.6, 70]] }
  };
  var MAX_PENDING = 12, PUFFS = 260, LUMPS = 140, SCORCHES = 8;

  var pending = [], walls = null, built = null;

  /* ---- cover ---- */

  /* The footprints of the buildings, as boxes on the ground; what has come
     down of one no longer covers anybody. */
  function buildings() {
    var damage = RC.buildingDamage, scene = RC.core.scene;
    var stamp = damage ? damage.version() : 0;
    if (walls && walls.stamp === stamp) return walls;
    walls = [];
    walls.stamp = stamp;
    if (!damage) return walls;
    /* Only down to the buildings: what is inside one is that building (its
       levels of detail too), and only their own places are brought up to
       date, not every matrix of the town at each crack in a wall. */
    (function visit(o) {
      if (!damage.covers(o)) return o.children.forEach(visit);
      if (o.userData.size) stand(o, damage);
    })(scene);
    return walls;
  }

  function stand(o, damage) {
    o.updateWorldMatrix(true, false);
    var size = o.userData.size;
    var boxes = damage.footprint(o) || [{ x: 0, z: 0, hx: size.x / 2, hz: size.z / 2 }];
    var at = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
    var turn = new THREE.Euler().setFromRotationMatrix(
      new THREE.Matrix4().extractRotation(o.matrixWorld), 'YXZ').y;
    var cos = Math.cos(turn), sin = Math.sin(turn);
    var parts = boxes.map(function (b) {
      return { body: o, x: at.x + b.x * cos + b.z * sin, z: at.z - b.x * sin + b.z * cos,
        ox: b.x, oz: b.z, cos: cos, sin: sin, hx: b.hx, hz: b.hz,
        base: at.y, tall: size.height || 5 };
    });
    parts.forEach(function (part) { part.parts = parts; walls.push(part); });
  }

  function local(box, p) {
    var dx = p.x - box.x, dz = p.z - box.z;
    return [dx * box.cos - dz * box.sin, dx * box.sin + dz * box.cos];
  }

  /* Does a wall or the roof of this box stand on the way? An end indoors
     is behind the walls around it like anything else; a broken wall, and
     the line where one part of a building meets the next, let through. */
  function crosses(box, from, to) {
    var a = local(box, from), b = local(box, to), t0 = 0, t1 = 1;
    var half = [box.hx, box.hz];
    for (var k = 0; k < 2; k++) {
      var d = b[k] - a[k];
      if (Math.abs(d) < 1e-6) {
        if (Math.abs(a[k]) > half[k]) return false;
        continue;
      }
      var p = (-half[k] - a[k]) / d, q = (half[k] - a[k]) / d;
      t0 = Math.max(t0, Math.min(p, q));
      t1 = Math.min(t1, Math.max(p, q));
      if (t0 > t1) return false;
    }
    function height(t) { return from.y + (to.y - from.y) * t; }
    function wall(t, outward) {
      var y = height(t) - box.base;
      if (y >= box.tall || y < 0) return false;
      var x = a[0] + (b[0] - a[0]) * t + box.ox, z = a[1] + (b[1] - a[1]) * t + box.oz;
      var step = outward * 0.05 / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
      var nx = x + (b[0] - a[0]) * step, nz = z + (b[1] - a[1]) * step;
      if (box.parts.some(function (o) {
        return o !== box && Math.abs(nx - o.ox) <= o.hx && Math.abs(nz - o.oz) <= o.hz;
      })) return false;
      return !(RC.buildingDamage.holed && RC.buildingDamage.holed(box.body, x, y, z));
    }
    var roof = box.base + box.tall;
    return (height(t0) - roof) * (height(t1) - roof) < 0 ||
      (t0 > 0 && wall(t0, -1)) || (t1 < 1 && wall(t1, 1));
  }

  /* skip: the building being asked about, which does not cover itself. */
  function clear(from, to, skip) {
    var x0 = Math.min(from.x, to.x), x1 = Math.max(from.x, to.x);
    var z0 = Math.min(from.z, to.z), z1 = Math.max(from.z, to.z);
    return !buildings().some(function (box) {
      /* most of the town is nowhere near the way */
      var r = box.hx + box.hz;
      if (box.x + r < x0 || box.x - r > x1 || box.z + r < z0 || box.z - r > z1) return false;
      return box.body !== skip && crosses(box, from, to);
    });
  }

  /* ---- what is seen ---- */

  /* One draw call for all puffs of a kind: squares that face the camera (or
     lie flat on the ground), each with a torn flame or a turning billow of
     smoke on it (flame-texture.js). */
  function puffs(additive, order, shapeOf, allowance) {
    var quad = new THREE.PlaneGeometry(1, 1), geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('uv', quad.attributes.uv);
    function per(name, size) {
      var a = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    }
    var at = per('at', 3), look = per('look', 4), shape = per('shape', 4), age = per('age', 1);
    var material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { first: { value: shapeOf(0) }, second: { value: shapeOf(1) } },
      vertexShader: 'attribute vec3 at; attribute vec4 look; attribute vec4 shape; attribute float age;\n' +
        'varying vec2 vUv; varying vec4 vLook; varying float vPick, vAge, vHigh, vSoft, vFlat;\n' +
        'void main() { vFlat = shape.z; vLook = look; vAge = age; vPick = fract(shape.y);\n' +
        /* each turns its own way as it lives, which rolls the billows */
        'float turn = shape.y * 6.0 + age * (fract(shape.y * 7.0) - 0.5) * 2.4;\n' +
        'vec2 c = uv - 0.5; vUv = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * c + 0.5;\n' +
        'vec2 p = position.xy * shape.x; vec4 eye;\n' +
        'if (shape.z > 0.5) eye = viewMatrix * vec4(at + vec3(p.x, 0.0, -p.y), 1.0);\n' +
        'else { eye = viewMatrix * vec4(at, 1.0); eye.xy += p; }\n' +
        /* height of this corner over the ground: a puff thins out where it
           meets it, else the ground cuts it off in a hard straight line */
        'vHigh = shape.z > 0.5 ? 1.0 : at.y + p.y * viewMatrix[1][1] - shape.w;\n' +
        'vSoft = shape.z > 0.5 ? 1.0 : min(shape.x * 0.25, 1.5);\n' +
        'gl_Position = projectionMatrix * eye; }',
      fragmentShader: 'uniform sampler2D first, second;\n' +
        'varying vec2 vUv; varying vec4 vLook; varying float vPick, vAge, vHigh, vSoft, vFlat;\n' +
        'void main() { vec4 t = vPick < 0.5 ? texture2D(first, vUv) : texture2D(second, vUv);\n' +
        /* eaten from the thin places inward as it ages: it tears apart */
        'float a = smoothstep(vAge * 0.75, vAge * 0.75 + 0.25, t.a);\n' +
        'float light = 0.35 + 0.95 * t.r;\n' +
        /* the glow on the road is light, with no edge and no shape of its own */
        'if (vFlat > 0.5) { a = smoothstep(0.5, 0.05, length(vUv - 0.5)); light = 1.0; }\n' +
        'gl_FragColor = vec4(vLook.rgb * light, vLook.a * a * smoothstep(0.0, vSoft, vHigh)); }'
    });
    var mesh = new THREE.Mesh(geo, material);
    mesh.name = 'blast-puffs';
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    mesh.raycast = function () {};
    mesh.userData.weaponEffect = true;
    var live = [];
    return {
      mesh: mesh,
      add: function (p) {
        p.t = -(p.delay || 0);
        p.seed = Math.random() * 20;
        live.push(p);
        if (live.length > PUFFS) live.shift();
      },
      step: function (dt) {
        if (!live.length && !mesh.visible) return;
        var n = 0;
        live = live.filter(function (p) { return (p.t += dt) < p.life; });
        var view = allowance && allowance();
        function where(p) {
          var k = p.t / p.life, slow = (1 - Math.exp(-p.drag * p.t)) / p.drag;
          return [p.x + p.vx * slow, p.y + p.vy * slow + (p.lift || 0) * p.t, p.z + p.vz * slow,
            p.size * (1 + (p.grow || 0) * Math.sqrt(k))];
        }
        var fits = view && view.newest(live, function (p) {
          if (p.t < 0 || p.flat) return null;
          var s = where(p);
          s[3] /= 2;
          return s;
        });
        live.forEach(function (p, i) {
          if (p.t < 0) return;
          var fit = fits ? fits[i] : 1;
          if (!fit) return;
          var k = p.t / p.life, s = where(p), x = s[0], y = s[1], z = s[2], size = s[3];
          at.setXYZ(n, x, y, z);
          var c = p.colour, to = p.to || c, mix = Math.min(1, k * 2);
          look.setXYZW(n, c[0] + (to[0] - c[0]) * mix, c[1] + (to[1] - c[1]) * mix, c[2] + (to[2] - c[2]) * mix,
            fit * p.alpha * Math.min(1, p.t / (p.rise || 0.04)) * (1 - k * k));
          shape.setXYZW(n, size, p.seed, p.flat ? 1 : 0,
            p.floor === undefined ? -1000 : p.floor);
          age.setX(n, p.flat ? 0 : k);
          n++;
        });
        geo.instanceCount = n;
        mesh.visible = n > 0;
        at.needsUpdate = look.needsUpdate = shape.needsUpdate = age.needsUpdate = true;
      },
      clear: function () { live = []; geo.instanceCount = 0; mesh.visible = false; }
    };
  }

  /* Lumps of the road and whatever stood there, thrown up to fall back. */
  /* a torn lump: no two corners the same, so it does not read as a block */
  function rough() {
    var geo = new THREE.IcosahedronGeometry(0.65, 0), p = geo.attributes.position;
    for (var i = 0; i < p.count; i++) {
      var x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      /* by where the corner is, so the faces that share it stay joined */
      var k = 0.45 + 1.1 * Math.abs(Math.sin(x * 12.9 + y * 78.2 + z * 37.7) * 43758.5 % 1);
      p.setXYZ(i, x * k, y * k * 0.65, z * k * 0.8);
    }
    geo.computeVertexNormals();
    return geo;
  }

  /* What flies. heavy: share of its speed a bounce gives back, and how the
     air holds it; flat lies on its broad side once it has stopped. */
  var STUFF = {
    brick: { colour: 0x9a5138, shape: [1.3, 0.8, 0.8], bounce: 0.22, drag: 0.05, spin: 9 },
    timber: { colour: 0xa8865c, shape: [2.8, 0.3, 0.45], bounce: 0.38, drag: 0.35, spin: 16 },
    plaster: { colour: 0xc9c2b2, shape: [1.2, 0.4, 1], bounce: 0.12, drag: 0.7, spin: 8 },
    stone: { colour: 0x77726a, shape: [1, 0.8, 0.9], bounce: 0.25, drag: 0.05, spin: 9 },
    tarmac: { colour: 0x3f3b37, shape: [1.1, 0.55, 1], bounce: 0.15, drag: 0.1, spin: 8 },
    metal: { colour: 0x4a4d52, shape: [2, 0.16, 1.1], bounce: 0.42, drag: 0.5, spin: 18 },
    /* light: grit, splinters and paper, which the air catches at once */
    litter: { colour: 0xb7ab93, shape: [1, 0.1, 0.7], bounce: 0, drag: 3.2, spin: 14, light: true }
  };

  function lumps() {
    var mesh = new THREE.InstancedMesh(rough(),
      new THREE.MeshLambertMaterial({ flatShading: true }), LUMPS);
    mesh.name = 'blast-lumps';
    mesh.frustumCulled = false;
    mesh.userData.weaponEffect = true;
    mesh.raycast = function () {};
    mesh.count = 0;
    var live = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    var s = new THREE.Vector3(), v = new THREE.Vector3(), colour = new THREE.Color();

    /* one step through the air; a wall that stands stops it */
    function fly(p, dt) {
      var held = Math.exp(-p.stuff.drag * dt);
      p.vy = p.vy * held - 9.8 * dt;
      p.vx *= held; p.vz *= held;
      var from = { x: p.x, y: p.y, z: p.z };
      var to = { x: p.x + p.vx * dt, y: p.y + p.vy * dt, z: p.z + p.vz * dt };
      var wall = p.walls && p.walls.find(function (box) { return crosses(box, from, to); });
      if (wall) {
        /* off the face it struck, most of its speed gone */
        var at = local(wall, to), vx = p.vx * wall.cos - p.vz * wall.sin, vz = p.vx * wall.sin + p.vz * wall.cos;
        if (Math.abs(at[0]) / wall.hx > Math.abs(at[1]) / wall.hz) vx *= -0.25; else vz *= -0.25;
        p.vx = vx * wall.cos + vz * wall.sin;
        p.vz = vz * wall.cos - vx * wall.sin;
      } else { p.x = to.x; p.z = to.z; }
      p.y = to.y;
      p.turn += p.spin * dt;
      var floor = RC.car.groundHeight(p.x, p.z) + p.size * 0.35 * p.stuff.shape[1];
      if (p.y >= floor || p.vy >= 0) return;
      p.y = floor;
      if (p.landed && !p.hit) { p.hit = true; p.landed(p); }
      p.vy *= -p.stuff.bounce; p.vx *= 0.5; p.vz *= 0.5; p.spin *= 0.45;
      p.rest = p.vy < 0.8;
    }

    return {
      mesh: mesh,
      add: function (p) {
        p.t = 0;
        p.stuff = STUFF[p.stuff] || STUFF.stone;
        p.shade = 0.8 + Math.random() * 0.35;
        p.spin = (Math.random() - 0.5) * 2 * p.stuff.spin;
        p.life = p.stuff.light ? 3.5 + Math.random() * 2 : 9;
        live.push(p);
        if (live.length > LUMPS) live.shift();
      },
      step: function (dt) {
        live = live.filter(function (p) { return (p.t += dt) < p.life; });
        live.forEach(function (p, n) {
          if (!p.rest) fly(p, dt);
          /* at rest it lies flat, whichever way it was turned in the air */
          q.setFromEuler(e.set(p.rest ? 0 : p.turn, p.turn * 0.4, p.rest ? 0 : p.turn * 0.7));
          s.fromArray(p.stuff.shape).multiplyScalar(p.size * Math.min(1, (p.life - p.t) / 1.2));
          mesh.setColorAt(n, colour.setHex(p.stuff.colour).multiplyScalar(p.shade));
          mesh.setMatrixAt(n, m.compose(v.set(p.x, p.y, p.z), q, s));
        });
        mesh.count = live.length;
        mesh.visible = live.length > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      },
      clear: function () { live = []; mesh.count = 0; mesh.visible = false; }
    };
  }

  function build() {
    if (built) return built;
    var flame = function (i) { return RC.flameTexture.flame(i); };
    built = { smoke: null, fire: puffs(true, 5, flame), flames: puffs(false, 4, flame), lumps: lumps(),
      scorches: [] };
    RC.core.scene.add(built.flames.mesh, built.fire.mesh, built.lumps.mesh);
    if (RC.effectsQuality) RC.effectsQuality.onChange(function (q) {
      if (!q.particles && built.smoke) built.smoke.clear();
    });
    return built;
  }

  /* made ahead by prepare(), or else for the first puff of smoke */
  function smoke() {
    var b = build();
    if (!b.smoke) {
      b.smoke = puffs(false, 3, function (i) { return RC.flameTexture.smoke(i); }, function () {
        var q = RC.effectsQuality;
        return q && q.smoke(0.15, RC.camera && RC.camera.camera);
      });
      RC.core.scene.add(b.smoke.mesh);
    }
    return b.smoke;
  }

  /* Everything a first blast would otherwise make in the middle of play:
     the meshes and their pictures, in the scene before the menu builds its
     shaders. */
  function prepare() {
    build().lumps.mesh.setColorAt(0, new THREE.Color());  /* part of its shader */
    smoke();
  }

  function scorch(x, z, size) {
    if (!RC.scorchMark) return;
    var list = build().scorches, mesh;
    if (list.length >= SCORCHES) mesh = list.shift();
    else {
      mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
        map: RC.scorchMark.texture(), transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.name = 'blast-scorch';
      mesh.userData.weaponEffect = true;
      mesh.raycast = function () {};
      RC.core.scene.add(mesh);
    }
    mesh.position.set(x, RC.car.groundHeight(x, z) + 0.04, z);
    mesh.scale.set(size, size, 1);
    list.push(mesh);
  }

  /* how many of n puffs the settings allow; flashes and lumps always show */
  function few(n) {
    return RC.effectsQuality ? RC.effectsQuality.count(n) : n;
  }

  function between(a, b) { return a + Math.random() * (b - a); }

  function show(at, kind, own) {
    var b = build(), size = kind.size, ground = RC.car.groundHeight(at.x, at.z);
    var wide = Math.pow(size, 0.8), i, a, speed;
    function puff(batch, o) {
      o.x = o.x === undefined ? at.x : o.x;
      o.y = o.y === undefined ? at.y : o.y;
      o.z = o.z === undefined ? at.z : o.z;
      o.vx = o.vx || 0; o.vy = o.vy || 0; o.vz = o.vz || 0;
      o.drag = o.drag || 2;
      o.floor = ground;
      batch.add(o);
    }
    /* the flash, and the light it throws on the ground */
    if (!own) {
      puff(b.fire, { colour: [1, 0.94, 0.75], alpha: 0.7, size: 2.6 * wide, grow: 1.2, life: 0.14 });
    }
    puff(b.fire, { colour: [1, 0.55, 0.2], alpha: 0.22, size: 9 * wide, grow: 0.3, life: 0.45,
      y: ground + 0.08, flat: true });
    /* dust running out along the ground */
    var dust = few(22);
    for (i = 0; i < dust; i++) {
      a = i / dust * 6.283 + Math.random() * 0.2;
      speed = between(0.7, 1) * kind.radius * 1.7;
      puff(smoke(), { colour: [0.55, 0.49, 0.41], alpha: 0.6, size: between(1, 1.7) * wide, grow: 2,
        life: between(1.6, 2.6) * Math.sqrt(size), y: ground + 0.4 * wide, drag: 2,
        vx: Math.cos(a) * speed, vz: Math.sin(a) * speed, lift: 0.25 });
    }
    /* the column of smoke, black at the foot of it and greying as it climbs */
    var puffed = few(Math.min(60, Math.round(14 + size * 7)));
    for (i = 0; i < puffed; i++) {
      var up = i / puffed;
      puff(smoke(), { colour: [0.09, 0.08, 0.07], to: [0.36, 0.34, 0.32], alpha: 0.72,
        size: between(1.1, 2) * wide * (1 + (size > 3 ? up * up * 2 : 0)), grow: 1.6,
        life: between(3, 5) * Math.sqrt(size), delay: up * 0.7 * Math.sqrt(size), rise: 0.25,
        x: at.x + between(-0.8, 0.8) * wide, z: at.z + between(-0.8, 0.8) * wide,
        vy: between(1.5, 3) * wide * (0.1 + 1.6 * up), vx: between(-0.7, 0.7) * wide, vz: between(-0.7, 0.7) * wide,
        lift: 0.5, drag: 0.8 });
    }
    throwPieces(at, kind, own);
    /* the fireball: a white core gone in an instant, torn tongues of flame
       leaping out of it, and soot rolling up where they burn out */
    var balls = own ? 0 : Math.max(5, few(12 + Math.round(size * 4)));
    for (i = 0; i < balls; i++) {
      a = Math.random() * 6.283;
      speed = between(2, 9) * wide;
      var out = { x: at.x + between(-0.4, 0.4) * wide, z: at.z + between(-0.4, 0.4) * wide,
        y: at.y + between(-0.2, 0.6) * wide, vx: Math.cos(a) * speed, vz: Math.sin(a) * speed,
        vy: between(0.5, 7) * wide, drag: 4 };
      puff(b.flames, Object.assign({}, out, { colour: i % 3 ? [1, 0.45, 0.06] : [1, 0.72, 0.2],
        to: [0.75, 0.2, 0.01], alpha: 0.96, size: between(1, 2.3) * wide, grow: 1.1,
        life: between(0.3, 0.75) * Math.sqrt(size) }));
      /* licks that shoot well clear of the ball and break off */
      for (var lick = 1; i % 3 === 1 && lick <= 3; lick++) {
        puff(b.flames, Object.assign({}, out, { colour: [1, 0.62, 0.12], to: [0.7, 0.14, 0.01], alpha: 0.9,
          vx: out.vx * (1 + lick * 0.6), vz: out.vz * (1 + lick * 0.6), vy: out.vy * (0.8 + lick * 0.45),
          size: (1.1 - lick * 0.24) * wide, grow: 0.6, life: between(0.25, 0.5) * Math.sqrt(size) }));
      }
      if (i % 3 === 0) {
        puff(b.fire, Object.assign({}, out, { colour: [1, 0.72, 0.3], to: [0.9, 0.25, 0.02], alpha: 0.5,
          size: between(0.7, 1.3) * wide, grow: 0.8, life: between(0.14, 0.26) * Math.sqrt(size),
          vx: out.vx * 0.4, vz: out.vz * 0.4, vy: out.vy * 0.4 }));
      }
      if (i % 2 === 0 && few(1)) {
        puff(smoke(), Object.assign({}, out, { colour: [0.2, 0.11, 0.06], to: [0.1, 0.09, 0.085],
          alpha: 0.85, size: between(1.1, 2) * wide, grow: 1.7, delay: between(0.12, 0.35),
          life: between(1.4, 2.4) * Math.sqrt(size), lift: 0.8, drag: 2.5 }));
      }
    }
    if (at.y - ground < 3) scorch(at.x, at.z, 4.5 * wide);
  }

  /* Heavy pieces of what stood there, and the light stuff with them. A car
     gives sheet metal and road; beside a building, its brick or its boards. */
  function throwPieces(at, kind, own) {
    var b = build(), size = kind.size, i, a, speed;
    var near = buildings().filter(function (box) {
      return Math.hypot(box.x - at.x, box.z - at.z) < Math.hypot(box.hx, box.hz) + kind.radius;
    });
    var struck = near.some(function (box) {
      return Math.hypot(box.x - at.x, box.z - at.z) < Math.hypot(box.hx, box.hz) + kind.radius * 0.6;
    });
    var timber = near.some(function (box) { return box.body.name === 'home'; });
    var stuff = own ? ['metal', 'metal', 'tarmac', 'stone'] : ['tarmac', 'tarmac', 'stone'];
    if (struck) stuff = stuff.concat(timber ? ['timber', 'timber', 'timber', 'plaster', 'plaster'] :
      ['brick', 'brick', 'brick', 'plaster', 'stone']);
    var dusts = few(8);
    function thump(p) {
      if (dusts <= 0 || p.size < 0.18) return;
      dusts--;
      smoke().add({ x: p.x, y: p.y + 0.15, z: p.z, floor: p.y - 0.1, vx: p.vx * 0.15, vy: 0.5,
        vz: p.vz * 0.15, drag: 1.2, colour: [0.6, 0.55, 0.47], alpha: 0.45, size: p.size * 3,
        grow: 2.5, life: between(1.4, 2.4), lift: 0.15 });
    }
    function piece(what, p) {
      a = Math.random() * 6.283;
      p.stuff = what;
      p.x = at.x; p.y = at.y - 0.4; p.z = at.z;
      p.vx = Math.cos(a) * speed; p.vz = Math.sin(a) * speed;
      p.turn = a;
      p.walls = near;
      b.lumps.add(p);
    }
    for (i = 0; i < Math.min(60, 14 + size * 8); i++) {
      speed = between(3, 11) * Math.sqrt(size);
      piece(stuff[Math.floor(Math.random() * stuff.length)],
        { vy: between(3, 9) * Math.sqrt(size), size: between(0.1, 0.42), landed: thump });
    }
    for (i = few(Math.min(40, 14 + size * 6)); i > 0; i--) {
      speed = between(5, 18) * Math.sqrt(size);
      piece('litter', { vy: between(5, 16) * Math.sqrt(size), size: between(0.04, 0.11) });
    }
  }

  /* How far the one who listens and watches is. */
  /* where the player's middle is, on whatever floor */
  function playerAt() {
    var ps = RC.player && RC.player.state;
    /* aloft he is as high as what he flies */
    if (RC.flight && RC.flight.active()) {
      var craft = RC.flight.craft.mesh.position;
      return { x: craft.x, y: craft.y + 0.9, z: craft.z };
    }
    var p = ps && ps.mode === 'foot' && ps.pos ? ps.pos : RC.car.state.pos;
    /* indoors his height is the floor's: state.pos stays at the ground */
    var floor = p !== RC.car.state.pos && RC.homes ? RC.homes.floorAt(p.x, p.z) : null;
    var y = floor !== null ? floor : RC.car.groundHeight(p.x, p.z);
    return { x: p.x, y: y + 0.9, z: p.z };
  }

  function apart(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }

  function away(at) { return apart(playerAt(), at); }

  function sensed(at, kind, own) {
    var d = away(at);
    /* a burning car sounds its own explosion */
    /* the warhead's roar comes with its own cloud, when the sound arrives */
    if (!own && !(kind.stages && RC.warheadEffects) && RC.audio && RC.audio.explosion) {
      RC.audio.explosion(d, kind.size);
    }
    var reach = kind.radius * 5;
    if (d < reach && RC.camera.shake) {
      RC.camera.shake(Math.min(1, Math.sqrt(kind.size) * 0.6) * Math.pow(1 - d / reach, 2));
    }
  }

  /* ---- what it does ---- */

  /* The police hear of the player's blast once, however far it runs on. */
  function attribute(chain, at, harmed) {
    if (chain.owner !== 'player' || chain.told || !RC.police) return;
    if (harmed.length) {
      chain.told = true;
      var worst = harmed.filter(function (w) {
        return w.root.userData.victimType === 'officer';
      })[0] || harmed[0];
      RC.pedestrians.reportHarm(worst);
    } else if (!pending.some(function (p) { return p.chain === chain; })) {
      /* nobody struck by any ring: the noise alone */
      chain.told = true;
      RC.police.report('shooting', { x: at.x, y: at.y, z: at.z, source: 'noise' });
    }
  }

  function harmPlayer(at, kind, reached) {
    var ps = RC.player && RC.player.state;
    if (ps && RC.app.getState() !== 'dead' && RC.weapons && RC.weapons.playerBlastHarm) {
      var p = playerAt();
      if (reached(p)) RC.weapons.playerBlastHarm(apart(p, at), at, kind.radius);
    }
  }

  /* The warhead's flash takes him at once, on foot or in any seat. */
  if (RC.warheadImpact) {
    RC.warheadImpact.add(function () {
      if (!RC.player || !RC.player.state || RC.app.getState() === 'dead') return [];
      return [{ at: playerAt(), die: function () {
        if (!(RC.cheats && RC.cheats.invincible)) RC.satnavHealth.hurt(Infinity);
      } }];
    });
  }

  /* his own car, one he stepped out of and one he has taken */
  function harmCars(at, kind, reached) {
    var ps = RC.player && RC.player.state, cars = [RC.car.mesh];
    ((RC.player && RC.player.props) || []).forEach(function (p) { if (p.kind === 'own') cars.push(p.mesh); });
    if (ps && ps.mode === 'driving' && ps.car) cars.push(ps.car.mesh);
    cars.forEach(function (mesh, i) {
      if (!mesh || !mesh.visible || cars.indexOf(mesh) !== i) return;
      var p = mesh.position;
      var middle = { x: p.x, y: RC.car.groundHeight(p.x, p.z) + 0.8, z: p.z };
      if (reached(middle)) RC.car.health.damage(mesh, kind.cars * (1 - apart(middle, at) / kind.radius));
    });
  }

  /* The ring of the blast from inner to outer m. */
  function harm(e, inner, outer) {
    var at = e.at, kind = e.kind;
    function reached(p) {
      var d = apart(p, at);
      return d >= inner && d < outer && clear(at, p) &&
        !(kind.stages && RC.warheadImpact.spares(e.life, p));
    }
    /* the warhead's people went with its flash: the rings are not for them */
    var people = !kind.stages;
    /* a guest's share: himself and his own car, the rest is the host's */
    if (e.own) {
      if (people) harmPlayer(at, kind, reached);
      harmCars(at, kind, reached);
      return;
    }
    var harmed = [];
    if (people && RC.pedestrians && RC.pedestrians.blast) {
      harmed = RC.pedestrians.blast(at.x, at.z, outer, reached) || [];
    }
    attribute(e.chain, at, harmed);
    if (RC.airPursuit && RC.airPursuit.blast) RC.airPursuit.blast(at, kind.radius, kind.cars, reached);
    if (RC.car.blast) {
      RC.car.blast(at, kind.radius, outer, kind.cars, kind.push, e.source, e.chain, reached);
    }
    if (people) harmPlayer(at, kind, reached);
    /* Walls and furniture take the blow as it fades over the whole reach:
       faded out at a stage's own edge it would spare what stands nearest. */
    /* the warhead's friends take their own share: witness() */
    if (RC.lanCombat && RC.lan && RC.lan.id && !kind.stages) {
      RC.lanCombat.blasted(at, kind.radius, inner, outer, e.remote, kind.cars);
    }
    /* the warhead's walls are warhead-wave.js's, once each */
    if (!e.remote && !kind.stages && RC.buildingDamage && RC.buildingDamage.blast) {
      function sees(body, near) {
        if (body === e.spared) return false;
        var d = apart(near, at);
        return d >= inner && d < outer && clear(at, near, body);
      }
      /* a LAN guest's blow is dealt by the host, who must spare it too */
      sees.spared = e.spared;
      RC.buildingDamage.blast(at, kind.radius, kind.joules, sees);
    }
    /* the bunker is no house: one blow of the whole charge, by its own plan */
    if (!e.remote && RC.armyBunker && outer >= kind.radius) RC.armyBunker.blast(at, kind.radius, kind.joules);
    /* after the walls: it reaches in where they gave way */
    if (!e.remote && RC.furnitureImpact && outer >= kind.radius) RC.furnitureImpact.blast(at, kind.radius, kind.joules);
  }

  function detonate(point, opts) {
    opts = opts || {};
    var kind = KINDS[opts.kind] || KINDS.car;
    var at = new THREE.Vector3(point.x, point.y, point.z);
    if (!(point.y > -1e9)) at.y = RC.car.groundHeight(at.x, at.z);
    at.y = Math.max(at.y, RC.car.groundHeight(at.x, at.z) + 0.8);
    var chain = opts.chain || { owner: opts.owner || null };
    /* before anything breaks, drives off or climbs out */
    var flash = kind.stages && !opts.ghost ? RC.warheadImpact.strike(at) : null;
    if (opts.kind === 'warhead' && chain.owner === 'player' && !chain.escalated && RC.police) {
      chain.escalated = true;
      RC.police.exceptional('warhead', at);
    }
    if (flash && flash.struck.length) attribute(chain, at, flash.struck);
    var own = !!opts.source;
    if (!opts.remote && !opts.ghost && !own && !kind.stages && RC.lanCombat && RC.lan && RC.lan.id) RC.lanCombat.boom(opts.kind, at);
    show(at, kind, own);
    if (kind.stages && RC.warheadEffects) RC.warheadEffects.start(at, kind.stages);
    if (kind.stages && RC.warheadWave) RC.warheadWave.start(at);
    sensed(at, kind, own);
    if (!opts.ghost) {
      stages(at, kind, { chain: chain, source: opts.source, remote: opts.remote, spared: opts.spared });
    }
    return chain;
  }

  /* A LAN guest's sight of the host's warhead: all that shows and sounds,
     none of the harm, which the host deals. age: s since it went off. */
  function witness(at, age) {
    var kind = KINDS.warhead;
    build();
    if (age < 1) {
      show(at, kind, false);
      if (RC.warheadEffects) RC.warheadEffects.start(at, kind.stages);
      sensed(at, kind, false);
      RC.warheadImpact.strike(at, true);
      stages(at, kind, { own: true });
    }
    if (RC.warheadWave) RC.warheadWave.start(at, true, age);
  }

  /* The rings it goes out in, each in its own time. */
  function stages(at, kind, e) {
    var inner = 0;
    (kind.stages || [[0, kind.radius]]).forEach(function (stage) {
      pending.push({ at: at, kind: kind, chain: e.chain, source: e.source || null, own: e.own,
        remote: e.remote || 0, spared: e.spared || null,
        life: kind.stages ? RC.warheadImpact.life : 0,
        inner: inner, outer: stage[1], wait: stage[0] });
      inner = stage[1];
    });
    while (pending.length > MAX_PENDING) pending.shift();
  }

  function update(dt) {
    if (RC.warheadImpact) RC.warheadImpact.tick(dt);
    if (RC.warheadVehicles) RC.warheadVehicles.update();
    if (!built) return;
    /* one a frame: harm is the slow part */
    pending.forEach(function (e) { e.wait -= dt; });
    var next = pending.findIndex(function (e) { return e.wait <= 0; });
    if (next >= 0) {
      var e = pending.splice(next, 1)[0];
      if (e.inner) {                       /* the further rings are seen arriving */
        for (var i = 0, ring = few(18); i < ring; i++) {
          var a = i / ring * 6.283, x = e.at.x + Math.cos(a) * e.outer * 0.8, z = e.at.z + Math.sin(a) * e.outer * 0.8;
          var floor = RC.car.groundHeight(x, z);
          smoke().add({ x: x, y: floor + 1.5, z: z, floor: floor, vx: Math.cos(a) * 9, vy: 0,
            vz: Math.sin(a) * 9, drag: 1, colour: [0.55, 0.49, 0.41], alpha: 0.6, size: e.outer * 0.16,
            grow: 1.5, life: 3.5, lift: 0.7, rise: 0.3 });
        }
        sensed(e.at, e.kind, true);
      }
      harm(e, e.inner, e.outer);
    }
    if (built.smoke && (!RC.effectsQuality || RC.effectsQuality.particles)) built.smoke.step(dt);
    built.flames.step(dt);
    built.fire.step(dt);
    built.lumps.step(dt);
    if (RC.warheadEffects) RC.warheadEffects.update(dt);
    if (RC.warheadWave) RC.warheadWave.update(dt);
  }

  /* scorch marks where near(position) says so */
  function sweep(near) {
    if (!built) return;
    built.scorches = built.scorches.filter(function (m) {
      if (!near(m.position)) return true;
      RC.core.scene.remove(m);
      m.geometry.dispose();
      m.material.dispose();
      return false;
    });
  }

  function reset() {
    pending = [];
    walls = null;
    if (RC.warheadVehicles) RC.warheadVehicles.reset();
    if (RC.warheadEffects) RC.warheadEffects.reset();
    if (RC.warheadWave) RC.warheadWave.reset();
    if (!built) return;
    if (built.smoke) built.smoke.clear();
    built.flames.clear();
    built.fire.clear();
    built.lumps.clear();
    built.scorches.forEach(function (m) {
      RC.core.scene.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    });
    built.scorches = [];
  }

  return { prepare: prepare, detonate: detonate, witness: witness, clear: clear, update: update, reset: reset, sweep: sweep };
})();
