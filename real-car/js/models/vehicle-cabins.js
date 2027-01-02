/* Real Car — see-through windows and what is behind them, for the police
 * car, the van, the ambulance and the fire engine (models/road-cars.js),
 * and a pilot under the glass of the aeroplane and the jet.
 *
 * RC.vehicleCabins = {
 *   fit(model, kind)   model is a roadCars.build(kind): clears its glass,
 *                      puts a cab behind a lorry's and returns its seats
 *                      (models/vehicle-crew.js)
 *   update()           once a frame: who sits in what
 *   board(mesh)        seats the crew of a vehicle outside the traffic
 * }
 * Needs three.js and models/road-cars.js, sedan-parts.js. */
window.RC = window.RC || {};
RC.vehicleCabins = (function () {
  'use strict';

  var SEATING = 2;           /* ms of a frame of play for seating crews */
  var SEEN = '0.4';          /* how much of a pane is left over the cabin */
  var KINDS = {
    sedan: { seat: [0.485, 0.05], role: 'civilian', crew: 1 },
    hatch: { seat: [0.485, 0.05], role: 'civilian', crew: 1 },
    coupe: { seat: [0.485, 0.05], role: 'civilian', crew: 1 },
    estate: { seat: [0.485, 0.05], role: 'civilian', crew: 1 },
    van: { seat: [0.485, 0.05], role: 'courier', crew: 1 },
    cruiser: { seat: [0.485, 0.05], role: 'officer', crew: 2 },
    /* the cabs: height and place of the seat, of the dash */
    ambulance: { seat: [0.95, -0.9], dash: -1.5, wide: 0.46, role: 'paramedic', crew: 2 },
    firetruck: { seat: [1.28, -2.05], dash: -2.85, wide: 0.55, role: 'firefighter', crew: 2 }
  };
  var shapes = {}, cloth = null, next = 0, made = 0;

  /* the road cars keep their windows in two corners of their atlas */
  function clearGlass(shader, thin) {
    var pane = '(vMapUv.x >= 0.328125 && vMapUv.x < 0.375 && vMapUv.y > 0.9375) || ' +
      '(vMapUv.x < 0.5 && vMapUv.y <= 0.46875 && vMapUv.y > 0.34375)';
    shader.fragmentShader = shader.fragmentShader
      /* no seats painted on glass that shows the real ones */
      .replace('#include <map_fragment>', '#include <map_fragment>\n' +
        'if (' + pane + ') diffuseColor.rgb = vec3(0.006, 0.009, 0.012);');
    /* vehicle-glass.js may have thinned the pane already: once is enough */
    if (thin) shader.fragmentShader = shader.fragmentShader
      .replace('#include <output_fragment>', '#include <output_fragment>\n' +
        'if (' + pane + ') gl_FragColor.a *= ' + SEEN + ';');
  }

  function see(material) {
    var before = material.onBeforeCompile, key = material.customProgramCacheKey;
    material.transparent = true;
    material.onBeforeCompile = function (shader, renderer) {
      before.call(material, shader, renderer);
      clearGlass(shader, !material.userData.vehicleGlass);
    };
    material.customProgramCacheKey = function () { return 'clear ' + key.call(material); };
    material.userData.clear = true;
    /* parked cars and shared draws use copies: these stay clear */
    var clone = material.clone;
    material.clone = function () {
      var copy = clone.call(material);
      copy.onBeforeCompile = before;
      copy.customProgramCacheKey = key;
      see(copy);
      return copy;
    };
  }

  /* one geometry of many boxes, coloured per box */
  function boxes(list) {
    var positions = [], normals = [], colors = [];
    list.forEach(function (b) {
      var g = new THREE.BoxGeometry(b[0], b[1], b[2]).toNonIndexed();
      if (b[7]) g.rotateX(b[7]);
      g.translate(b[3], b[4], b[5]);
      var c = new THREE.Color(b[6]);
      positions.push.apply(positions, g.attributes.position.array);
      normals.push.apply(normals, g.attributes.normal.array);
      for (var i = 0; i < g.attributes.position.count; i++) colors.push(c.r, c.g, c.b);
      g.dispose();
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    /* parked cars merge their meshes, and that reads uv */
    out.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3 * 2), 2));
    return out;
  }

  function mesh(key, make, name) {
    cloth = cloth || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    shapes[key] = shapes[key] || boxes(make());
    var m = new THREE.Mesh(shapes[key], cloth);
    m.name = name;
    return m;
  }

  function cab(k) {
    var y = k.seat[0], z = k.seat[1], w = k.wide, dark = 0x191e24, seat = 0x59606b;
    var list = [
      [w * 3.8, 0.06, z - k.dash + 0.5, 0, y - 0.42, (z + k.dash) / 2 + 0.2, dark],
      [w * 3.8, 0.75, 0.08, 0, y - 0.05, z + 0.42, dark],
      [w * 3.6, 0.22, 0.26, 0, y + 0.08, k.dash, dark],
      [0.05, 0.05, 0.3, -w, y + 0.2, z - 0.55, dark, 0.5]
    ];
    /* a round wheel, its rim where the driver's hands are */
    var wheel = RC.models.driveByArm.WHEEL;
    for (var n = 0; n < 28; n++) {
      var a = n / 28 * Math.PI * 2, up = Math.sin(a) * wheel.r;
      list.push([0.04, 0.04, 0.035, -w + Math.cos(a) * wheel.r,
        y + wheel.y + up * Math.cos(wheel.tilt), z + wheel.z + up * Math.sin(wheel.tilt), dark]);
    }
    [-w, w].forEach(function (x) {
      list.push([0.46, 0.12, 0.46, x, y - 0.08, z, seat],
        [0.46, 0.62, 0.11, x, y + 0.27, z + 0.24, seat, 0.12],
        [0.26, 0.16, 0.11, x, y + 0.68, z + 0.29, seat, 0.12]);
    });
    return list;
  }

  function fit(model, kind) {
    var k = KINDS[kind], body = k && model.getObjectByName('body');
    if (!body) return;
    model.userData.cabinKind = kind;
    see(body.material);
    var x = k.wide || 0.4;
    if (k.dash !== undefined) model.add(mesh('cab-' + kind, function () { return cab(k); }, 'cab-interior'));
    var crew = [], first = made++;
    for (var i = 0; RC.models.vehicleCrew && i < k.crew; i++) {
      var one = RC.models.vehicleCrew.seat(k.role, first % 2 ^ i, !i);
      one.position.set(i ? x : -x, k.seat[0], k.seat[1]);
      model.add(one);
      crew.push(one);
    }
    return crew;
  }

  function seats(crew, on) {
    var built = false;
    if (!RC.models.vehicleCrew) return built;
    for (var i = 0; i < crew.length; i++) built = RC.models.vehicleCrew.show(crew[i], on) || built;
    return built;
  }

  /* the car he drives shows him himself (drive-by-arm.js): whoever sat in it
     is out of it for good */
  function taken() {
    var ps = RC.player && RC.player.state;
    if (!ps || ps.mode !== 'driving') return null;
    var mesh = (ps.car && ps.car.mesh) || (RC.car && RC.car.mesh);
    if (mesh && mesh.crew && RC.models.vehicleCrew) mesh.crew.forEach(RC.models.vehicleCrew.vacate);
    return mesh;
  }

  /* the pilot: somebody sitting, the origin on the seat under him, facing -Z */
  function sitter(shirt) {
    var skin = 0xb98265, hair = 0x2a1d14, legs = 0x252a33;
    return [
      [0.36, 0.48, 0.22, 0, 0.27, 0.03, shirt, 0.1],
      [0.13, 0.14, 0.13, 0, 0.56, 0.02, skin],
      [0.19, 0.21, 0.2, 0, 0.69, 0.01, skin],
      [0.21, 0.08, 0.22, 0, 0.81, 0.02, hair],
      [0.09, 0.09, 0.36, -0.22, 0.31, -0.16, shirt, 0.25],
      [0.09, 0.09, 0.36, 0.22, 0.31, -0.16, shirt, 0.25],
      [0.07, 0.07, 0.09, -0.2, 0.27, -0.36, skin],
      [0.07, 0.07, 0.09, 0.2, 0.27, -0.36, skin],
      [0.34, 0.14, 0.44, 0, 0.03, -0.2, legs]
    ];
  }

  /* a pilot, made the first time somebody flies the thing */
  function pilot(c, on) {
    var body = c.mesh.userData.pilot;
    if (!body) {
      if (!on) return;
      var jet = !!c.mesh.userData.jet;
      body = c.mesh.userData.pilot = mesh('pilot', function () { return sitter(0x3f4a34); }, 'cabin-crew');
      body.position.set(jet ? 0 : -0.3, jet ? 2.15 : 1.56, jet ? -2.2 : -0.1);
      c.mesh.add(body);
    }
    body.visible = on;
  }

  function update() {
    var traffic = RC.traffic && RC.traffic.vehicles, mine = taken(), i, v;
    /* few change in a frame: look at a handful each time. Seating a crew for
       the first time builds it, so building shares the frame's spare time:
       at the start of a drive one crew a frame, not a town's at once. Looking
       costs nothing, so who has got out is hidden as soon as ever */
    if (traffic && traffic.length) {
      var look = function (until) {
        var left = Math.min(8, traffic.length), built = false;
        do {
          v = traffic[next++ % traffic.length];
          if (v.mesh && v.mesh !== mine && v.mesh.crew) built = seats(v.mesh.crew, !v.parked && !v.dead && !v.driverOut && !v.officerDown) || built;
        } while (--left && !(built && until && performance.now() >= until));
      };
      if (RC.frameBudget) RC.frameBudget.run(SEATING, look);
      else look();
    }
    var flying = RC.flight && RC.flight.craft;
    if (RC.flight && RC.flight.crafts) {
      RC.flight.crafts().forEach(function (c) {
        /* not before his own eyes */
        if (c.kind !== 'heli') pilot(c, c === flying && RC.flight.view !== 'cockpit');
      });
    }
  }

  /* everybody aboard, for a vehicle that is not in the traffic */
  function board(mesh) {
    if (mesh.crew) seats(mesh.crew, true);
  }

  return { fit: fit, update: update, board: board };
})();
