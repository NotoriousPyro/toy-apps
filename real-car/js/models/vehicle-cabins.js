/* Real Car — see-through windows and what is behind them, for the police
 * car, the van, the ambulance and the fire engine (models/road-cars.js),
 * and a pilot under the glass of the aeroplane and the jet.
 *
 * RC.vehicleCabins = {
 *   fit(model, kind)   model is a roadCars.build(kind): clears its glass,
 *                      puts a cabin behind it and a crew on the seats
 *   update()           once a frame: who sits in what
 * }
 * Needs three.js and models/road-cars.js, sedan-parts.js. */
window.RC = window.RC || {};
RC.vehicleCabins = (function () {
  'use strict';

  var SEEN = '0.4';          /* how much of a pane is left over the cabin */
  var KINDS = {
    van: { shirt: 0x4a6072, seat: [0.485, 0.05], crew: 1 },
    cruiser: { shirt: 0x17233d, seat: [0.485, 0.05], crew: 2 },
    /* the cabs: height and place of the seat, of the dash */
    ambulance: { shirt: 0x2f6b4a, seat: [0.95, -0.9], dash: -1.5, wide: 0.46, crew: 2 },
    firetruck: { shirt: 0x8a6a1f, seat: [1.28, -2.05], dash: -2.85, wide: 0.55, crew: 2 }
  };
  var shapes = {}, cloth = null, fitted = [], next = 0;
  var left = null;           /* the crew of the car he sits in */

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

  /* somebody sitting, the origin on the seat under him, facing -Z */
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

  function cab(k) {
    var y = k.seat[0], z = k.seat[1], w = k.wide, dark = 0x191e24, seat = 0x59606b;
    var list = [
      [w * 3.8, 0.06, z - k.dash + 0.5, 0, y - 0.42, (z + k.dash) / 2 + 0.2, dark],
      [w * 3.8, 0.75, 0.08, 0, y - 0.05, z + 0.42, dark],
      [w * 3.6, 0.22, 0.26, 0, y + 0.08, k.dash, dark],
      [0.34, 0.04, 0.04, -w, y + 0.24, z - 0.42, dark],
      [0.34, 0.04, 0.04, -w, y + 0.34, z - 0.47, dark],
      [0.04, 0.14, 0.04, -w - 0.17, y + 0.29, z - 0.45, dark],
      [0.04, 0.14, 0.04, -w + 0.17, y + 0.29, z - 0.45, dark],
      [0.05, 0.05, 0.3, -w, y + 0.2, z - 0.55, dark, 0.5]
    ];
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
    see(body.material);
    var x = k.wide || 0.4;
    if (k.dash !== undefined) model.add(mesh('cab-' + kind, function () { return cab(k); }, 'cab-interior'));
    else if (RC.models.sedanParts && RC.models.sedanParts.cabin) model.add(RC.models.sedanParts.cabin(model));
    var crew = [];
    for (var i = 0; i < k.crew; i++) {
      var one = mesh('crew-' + kind, function () { return sitter(k.shirt); }, 'cabin-crew');
      one.position.set(i ? x : -x, k.seat[0], k.seat[1]);
      one.visible = false;
      model.add(one);
      crew.push(one);
    }
    return crew;
  }

  function seat(crew, on) {
    for (var i = 0; i < crew.length; i++) crew[i].visible = on;
  }

  /* the car he drives shows him himself (drive-by-arm.js), not a crew */
  function occupy(crew) {
    if (left && left !== crew) left = null;
    if (!crew) return;
    left = crew;
    seat(crew, false);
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
    var traffic = RC.traffic && RC.traffic.vehicles, mine = null, i, v;
    if (RC.car && RC.car.contactVehicles && RC.player && RC.player.state.mode === 'driving') {
      var own = RC.car.contactVehicles()[0];
      if (own && own.own) mine = own.mesh;
    }
    /* few change in a frame: look at a handful each time */
    if (traffic && traffic.length) {
      for (i = 0; i < Math.min(8, traffic.length); i++) {
        v = traffic[next++ % traffic.length];
        if (v.mesh && v.mesh !== mine && v.mesh.crew) seat(v.mesh.crew, !v.parked && !v.dead && !v.driverOut && !v.officerDown);
      }
    }
    occupy(mine && mine.crew || null);
    var flying = RC.flight && RC.flight.craft;
    if (RC.flight && RC.flight.crafts) {
      RC.flight.crafts().forEach(function (c) {
        /* not before his own eyes */
        if (c.kind !== 'heli') pilot(c, c === flying && RC.flight.view !== 'cockpit');
      });
    }
  }

  return { fit: fit, update: update };
})();
