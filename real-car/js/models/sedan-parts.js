/* Load after assets/models.js and models/sedan.js. Call attach(car) once
 * on a packed player sedan. Hide a returned pivot to remove its panel;
 * clone it before hiding to swing or release the original skin. Clones
 * share geometry and the car's live paint/glass, so do not dispose them. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.sedanParts = (function () {
  'use strict';

  /* Planes in the packed body's coordinates, before grounding. Positive
     distance is inside. Keep the sills, roof, lamp clusters and arches. */
  function door(side) {
    return {
      hinge: [side * 0.81, 0.1, -0.83],
      planes: [
        function (p) { return side * p[0] - 0.55; },
        function (p) { return p[1] + 0.47; },
        function (p) { return 0.57 - p[1]; },
        function (p) { return p[2] + 0.83; },
        function (p) { return p[2] + 0.83 - 1.45 * (p[1] - 0.23); },
        function (p) { return 0.13 - p[2]; }
      ]
    };
  }

  var panels = {
    doorLeft: door(-1),
    doorRight: door(1),
    hood: {
      hinge: [0, 0.21, -1.09],
      planes: [
        function (p) { return -1.09 - p[2]; },
        function (p) { return p[1] - 0.16 * (p[2] + 2.05) + 0.04; },
        function (p) { return 0.63 - p[0]; },
        function (p) { return 0.63 + p[0]; }
      ]
    },
    trunk: {
      hinge: [0, 0.33, 1.57],
      planes: [
        function (p) { return p[2] - 1.57; },
        function (p) { return p[1] - 0.015; },
        function (p) { return 0.49 - p[0]; },
        function (p) { return 0.49 + p[0]; }
      ]
    },
    bumper: {
      hinge: [0, -0.31, -1.75],
      planes: [
        function (p) { return -1.74 - p[2]; },
        function (p) { return -0.24 - p[1]; }
      ]
    }
  };
  var names = Object.keys(panels);

  /* Split a convex polygon at a panel edge. Both sides use the exact
     same cut vertices, including interpolated normals and texture UVs. */
  function cut(poly, distance, outside) {
    var positive = false, negative = false;
    for (var i = 0; i < poly.length; i++) {
      if (distance(poly[i]) < 0) negative = true;
      else if (distance(poly[i]) > 0) positive = true;
    }
    if (!negative) return poly;
    if (!positive) {
      outside.push(poly);
      return [];
    }
    var inside = [], rest = [];
    var a = poly[poly.length - 1], da = distance(a);
    poly.forEach(function (b) {
      var db = distance(b);
      if (da * db < 0) {
        var t = da / (da - db);
        var edge = a.map(function (v, i) { return v + t * (b[i] - v); });
        inside.push(edge);
        rest.push(edge);
      }
      if (db >= 0) inside.push(b);
      if (db <= 0) rest.push(b);
      a = b;
      da = db;
    });
    if (rest.length >= 3) outside.push(rest);
    return inside;
  }

  function bake(source, defs) {
    var attrs = source.attributes, vertices = [], remaining = [], result = {};
    for (var i = 0; i < attrs.position.count; i++) {
      var v = new THREE.Vector3().fromBufferAttribute(attrs.position, i);
      var n = new THREE.Vector3().fromBufferAttribute(attrs.normal, i);
      vertices.push([v.x, v.y, v.z, n.x, n.y, n.z, attrs.uv.getX(i), attrs.uv.getY(i)]);
    }
    var index = source.index, count = index ? index.count : vertices.length;
    function vertex(i) { return vertices[index ? index.getX(i) : i]; }
    for (var j = 0; j < count; j += 3) {
      remaining.push([vertex(j), vertex(j + 1), vertex(j + 2)]);
    }
    names.forEach(function (name) {
      var outside = [], panel = [];
      remaining.forEach(function (poly) {
        var planes = defs[name].planes;
        for (var k = 0; k < planes.length && poly.length >= 3; k++) {
          poly = cut(poly, planes[k], outside);
        }
        if (poly.length >= 3) panel.push(poly);
      });
      if (panel.length) result[name] = geometry(panel);
      remaining = outside;
    });
    result.shell = geometry(remaining);
    return result;
  }

  function geometry(polygons) {
    var positions = [], normals = [], uvs = [], indices = [], ids = new Map();
    function id(p) {
      if (!ids.has(p)) {
        ids.set(p, ids.size);
        positions.push(p[0], p[1], p[2]);
        normals.push(p[3], p[4], p[5]);
        uvs.push(p[6], p[7]);
      }
      return ids.get(p);
    }
    polygons.forEach(function (poly) {
      for (var i = 2; i < poly.length; i++) indices.push(id(poly[0]), id(poly[i - 1]), id(poly[i]));
    });
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    return g;
  }

  function skins(car) {
    var meshes = [];
    car.traverse(function (o) {
      if (o.isMesh && (o.name === 'body' || o.name === 'body-paint')) meshes.push(o);
    });
    return meshes;
  }

  /* The back seat's two places, in the model's metres: how far to each side
     of the middle, the cushion's top and centre, and the floor before it. */
  var REAR = { x: 0.33, y: -0.22, z: 0.9, floor: -0.41 };

  /* One shared draw behind the openings. Keep the fittings recessed so
     they cannot poke through an intact car's skin. */
  function interior(under) {
    var positions = [], colors = [];
    function box(x, y, z, w, h, d, tint, tilt) {
      var shape = new THREE.BoxGeometry(w, h, d).toNonIndexed();
      if (tilt) shape.rotateX(tilt);
      shape.translate(x, y, z);
      var p = shape.attributes.position, color = new THREE.Color(tint);
      for (var i = 0; i < p.count; i++) {
        positions.push(p.getX(i), p.getY(i), p.getZ(i));
        colors.push(color.r, color.g, color.b);
      }
    }
    var dark = 0x191e24, fabric = 0x343942, metal = 0x798089, cloth = 0x59606b;
    /* what a fitted cockpit (models/fitted-cabin.js) takes the place of */
    var shell = { positions: positions, colors: colors }, front = { positions: [], colors: [] };
    function into(list) { positions = list.positions; colors = list.colors; }
    function finish(name) {
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3 * 2), 2));
      g.computeVertexNormals();
      var mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
      mesh.name = name;
      mesh.receiveShadow = true;
      /* seen through a hole in the skin: no crash dent is painted on it */
      mesh.userData.noDent = true;
      return mesh;
    }
    if (under) {
      /* Engine cover, intake, battery and front crash bar. */
      box(0, -0.26, -1.44, 1.02, 0.32, 0.94, dark);
      box(0, -0.36, -1.97, 1.12, 0.12, 0.09, metal);
      box(0, -0.08, -1.44, 0.53, 0.19, 0.49, fabric);
      for (var i = 0; i < 4; i++) box(-0.15 + i * 0.10, 0.02, -1.44, 0.04, 0.02, 0.34, metal);
      box(-0.38, -0.065, -1.39, 0.2, 0.12, 0.3, metal);
      box(0.38, -0.05, -1.39, 0.19, 0.14, 0.25, dark);
      box(0.42, 0.03, -1.47, 0.06, 0.03, 0.05, 0xa32620);
      return finish('engine-block');
    }
    box(0, -0.44, 0, 1.51, 0.06, 1.75, dark);
    into(front);
    box(0, -0.04, -0.88, 1.38, 0.23, 0.23, dark);
    box(0, 0.065, -0.86, 1.43, 0.07, 0.29, fabric);
    box(0, 0.015, -0.759, 1.31, 0.012, 0.024, metal);
    box(0, -0.30, -0.04, 0.22, 0.24, 1.2, dark);
    into(shell);
    /* the back seat, narrow enough to sit between the wheel arches */
    var wide = REAR.x * 2 + 0.4;
    box(0, REAR.y - 0.06, REAR.z, wide, 0.12, 0.42, cloth);
    box(0, (REAR.y - 0.12 + REAR.floor) / 2, REAR.z + 0.02, wide - 0.04, REAR.y - 0.12 - REAR.floor, 0.36, dark);
    box(0, REAR.y + 0.24, REAR.z + 0.27, wide, 0.5, 0.12, fabric, 0.18);
    [-REAR.x, REAR.x].forEach(function (x) { box(x, REAR.y + 0.54, REAR.z + 0.31, 0.24, 0.12, 0.09, cloth, 0.13); });
    into(front);
    [-0.4, 0.4].forEach(function (x) {
      // Recessed rails, cushion and bolsters. The centre of the
      // cushion stays at the original seated height.
      box(x, -0.345, -0.16, 0.36, 0.14, 0.39, dark);
      box(x, -0.235, -0.18, 0.46, 0.10, 0.48, cloth);
      box(x, -0.225, -0.415, 0.43, 0.07, 0.06, fabric, -0.32);
      box(x, 0.03, 0.04, 0.44, 0.55, 0.115, fabric, 0.18);
      box(x, 0.04, -0.016, 0.32, 0.47, 0.035, cloth, 0.18);
      [-1, 1].forEach(function (side) {
        box(x + side * 0.21, -0.20, -0.17, 0.075, 0.095, 0.43, fabric, 0.07);
        box(x + side * 0.19, 0.025, 0.005, 0.07, 0.50, 0.15, fabric, 0.18);
        box(x + side * 0.07, 0.325, 0.10, 0.016, 0.075, 0.016, metal);
      });
      box(x, 0.415, 0.108, 0.27, 0.14, 0.12, cloth, 0.13);
    });
    // Steering rim and column share the cabin draw call.
    var rim = new THREE.TorusGeometry(0.15, 0.016, 6, 24).toNonIndexed();
    rim.rotateX(-0.28);
    rim.translate(-0.4, 0.165, -0.6);
    var ring = rim.attributes.position, rubber = new THREE.Color(dark);
    for (var v = 0; v < ring.count; v++) {
      positions.push(ring.getX(v), ring.getY(v), ring.getZ(v));
      colors.push(rubber.r, rubber.g, rubber.b);
    }
    rim.dispose();
    box(-0.4, 0.165, -0.6, 0.3, 0.034, 0.028, dark);
    box(-0.4, 0.096, -0.69, 0.068, 0.072, 0.245, dark, -0.64);
    into(shell);
    /* Carpeted luggage well and rear bulkhead. */
    box(0, -0.34, 1.67, 1.02, 0.06, 0.68, fabric);
    box(0, -0.04, 1.46, 1.08, 0.62, 0.1, dark);
    box(0, -0.17, 1.99, 1.02, 0.34, 0.06, dark);
    [-0.51, 0.51].forEach(function (x) { box(x, -0.08, 1.73, 0.06, 0.52, 0.53, dark); });
    var cabin = finish('sedan-interior');
    into(front);
    cabin.add(finish('front-furniture'));
    cabin.add(interior(true));
    return cabin;
  }

  var fittings = interior();
  var baked = {};
  skins(RC.models.sedan()).forEach(function (mesh) { baked[mesh.name] = bake(mesh.geometry, panels); });
  var attached = new WeakMap();

  function attach(car) {
    if (attached.has(car)) return attached.get(car);
    var meshes = skins(car);
    if (meshes.length !== 2) throw new Error('Expected a packed player sedan');
    var pivots = {};
    var model = meshes[0].parent.parent;
    model.add(fittings.clone());
    names.forEach(function (name) {
      var pivot = new THREE.Group();
      pivot.name = name;
      pivot.position.fromArray(panels[name].hinge);
      model.add(pivot);
      pivots[name] = pivot;
    });
    meshes.forEach(function (mesh) {
      var parts = baked[mesh.name];
      names.forEach(function (name) {
        if (!parts[name]) return;
        var panel = new THREE.Mesh(parts[name], mesh.material);
        panel.name = name + '-' + mesh.name;
        panel.position.copy(pivots[name].position).negate();
        panel.castShadow = panel.receiveShadow = true;
        panel.userData.onBody = mesh.userData.onBody;
        panel.userData.skin = true;   /* the door's own skin, for its edge panels */
        pivots[name].add(panel);
      });
      mesh.geometry = parts.shell;
    });
    /* Keep both plate groups discoverable by the garage. Only the
       front plate leaves with the bumper. */
    var front = car.getObjectByName('license_plate_front');
    if (front) {
      var plates = new THREE.Group();
      pivots.bumper.add(plates);
      plates.attach(front);
      model.userData.licensePlate = plates;
    }
    if (RC.models.vehicleAccess) RC.models.vehicleAccess.fit(car, pivots);
    attached.set(car, pivots);
    return pivots;
  }

  /* of a road car: its door is cut this far out of the half width, and its
     front edge starts to lean this far over the belt line */
  var DOOR_IN = 0.59, LEDGE = 0.05;

  /* Road cars have unindexed skins in metres above the road. Cut the
     actual skins, keeping the atlas and the live lamp and paint materials.
     Only the geometry is shared between cars of the same shape. */
  var roadCuts = new WeakMap();
  /* the front door and its window: z of its front and back edge, y of the
     sill and the head, and how far the front edge leans back each metre up */
  function roadDoor(car) {
    var fire = car.name === 'fire-truck', ambulance = car.name === 'ambulance';
    var van = car.name === 'van', cruiser = car.name === 'police-cruiser';
    var cab = fire || ambulance;
    var front = fire ? -2.98 : ambulance ? -1.20 : van ? -0.90 : cruiser ? -0.88 : -0.82;
    var back = fire ? -2.12 : ambulance ? -0.55 : cruiser || van ? 0.21 : 0.24;
    var belt = fire ? 1.42 : ambulance ? 1.1 : van ? 0.98 : 0.9;
    /* Take the side glass with the door, leaving the sloping A pillar,
       windscreen and roof on the body. */
    var header = fire ? 2.28 : ambulance ? 1.86 : van ? 1.57 : cruiser ? 1.36 : 1.34;
    var rake = fire ? 0.12 : ambulance ? 0.42 : van ? 1.04 : 1.42;
    var own = car.userData.panels;       /* a body with its own shape */
    if (own) {
      front = own.front; back = own.back; belt = own.belt; header = own.header; rake = own.rake;
    }
    return { front: front, back: back, belt: belt, header: header, rake: rake };
  }

  /* for rolling the window down (vehicle-glass.js) */
  function roadWindow(car) {
    if (!car.userData.size) return null;
    var door = roadDoor(car);
    return { x: car.userData.size.x / 2 * DOOR_IN, front: door.front, frontAt: door.belt + LEDGE, rake: door.rake,
      back: door.back, belt: door.belt, top: door.header };
  }

  function roadPanels(car) {
    var fire = car.name === 'fire-truck', ambulance = car.name === 'ambulance';
    var van = car.name === 'van', own = car.userData.panels;
    var cab = fire || ambulance, door = roadDoor(car);
    var front = door.front, back = door.back, belt = door.belt, header = door.header, rake = door.rake;
    var width = car.userData.size.x / 2;
    function sideDoor(side) {
      return { hinge: [side * width, belt, front], planes: [
        function (p) { return side * p[0] - width * DOOR_IN; },
        function (p) { return p[1] - (fire ? 1 : 0.35); },
        function (p) { return header - p[1]; },
        function (p) { return p[2] - front - rake * (p[1] - belt - LEDGE); },
        function (p) { return p[2] - front; },
        function (p) { return back - p[2]; }
      ] };
    }
    var nose = fire ? -3.13 : ambulance ? -2.12 : -1.86;
    var cowl = fire ? -3.12 : ambulance ? -1.72 : -1.04;
    var rear = fire ? 3.14 : ambulance ? 2.4 : van ? 2.12 : 1.64;
    var deck = cab || van ? 0.55 : 0.87;
    if (own) { nose = own.nose; cowl = own.cowl; rear = own.rear; deck = own.deck; }
    return {
      doorLeft: sideDoor(-1), doorRight: sideDoor(1),
      bumper: { hinge: [0, 0.48, nose], planes: [
        function (p) { return nose - p[2]; },
        function (p) { return (fire ? 0.69 : ambulance ? 0.57 : 0.54) - p[1]; }
      ] },
      hood: { hinge: [0, belt, cowl], planes: [
        function (p) { return cowl - p[2]; },
        function (p) { return p[1] - (fire ? 0.7 : ambulance ? 0.86 : van ? 0.8 : 0.69); },
        function (p) { return belt + 0.14 - p[1]; },
        function (p) { return 0.63 - p[0]; },
        function (p) { return 0.63 + p[0]; }
      ] },
      trunk: { hinge: [0, cab ? 2 : van ? 1.5 : 1, rear], planes: [
        function (p) { return p[2] - rear; },
        function (p) { return p[1] - deck; },
        function (p) { return (cab ? 2.1 : 1.55) - p[1]; },
        function (p) { return 0.64 - p[0]; },
        function (p) { return 0.64 + p[0]; }
      ] }
    };
  }

  /* the same seats, wheel and dash in a road car, whose origin is the road */
  function roadCabin(car) {
    var cabin = fittings.clone();
    cabin.position.y = 0.72;
    cabin.scale.z = car.userData.cabinZ || 1.06;
    cabin.scale.y = car.userData.roof || 1;
    return cabin;
  }

  /* The saloons and van have the same cabin and axle spacing as the
     player sedan, but their mesh origin is at road level. Seats, wheel,
     dash and each door's inner card, before any door is split off. */
  function furnish(car) {
    if (car.name === 'ambulance' || car.name === 'fire-truck') return;
    var body = car.getObjectByName('body');
    if (!body || !car.userData.size || body.parent.getObjectByName('sedan-interior')) return;
    var model = body.parent, cabin = roadCabin(model), defs = roadPanels(car);
    /* out of sight under a shut bonnet */
    cabin.getObjectByName('engine-block').visible = false;
    model.add(cabin);
    if (!RC.models.vehicleAccess) return;
    [['doorLeft', -1], ['doorRight', 1]].forEach(function (door) {
      var card = RC.models.vehicleAccess.card(car, door[1], defs[door[0]].hinge);
      if (card) model.add(card);
    });
  }

  function attachRoad(car) {
    if (attached.has(car)) return attached.get(car);
    var body = car.getObjectByName('body');
    if (!body || !body.parent.userData.paint || !car.userData.size) return null;
    var model = body.parent, defs = roadPanels(car), pivots = {};
    furnish(car);
    var engine = model.getObjectByName('engine-block');
    if (engine) engine.visible = true;
    /* the split doors bring their own cards */
    model.children.filter(function (o) { return o.name === 'door-lining'; })
      .forEach(function (o) { model.remove(o); });
    skins(model).forEach(function (mesh) {
      // The atlas is single skinned. The back of a window is visible
      // through an open doorway and on the swinging door itself.
      mesh.material.side = THREE.DoubleSide;
      mesh.material.needsUpdate = true;
      var parts = roadCuts.get(mesh.geometry);
      if (!parts) {
        parts = bake(mesh.geometry, defs);
        roadCuts.set(mesh.geometry, parts);
      }
      names.forEach(function (name) {
        if (!parts[name]) return;
        var pivot = pivots[name];
        if (!pivot) {
          pivot = pivots[name] = new THREE.Group();
          pivot.name = name;
          pivot.position.fromArray(defs[name].hinge);
          pivot.userData.paint = model.userData.paint;
          model.add(pivot);
        }
        var panel = new THREE.Mesh(parts[name], mesh.material);
        panel.name = mesh.name;
        panel.position.copy(pivot.position).negate();
        panel.castShadow = mesh.castShadow;
        panel.receiveShadow = mesh.receiveShadow;
        panel.userData.skin = true;   /* the door's own skin, for its edge panels */
        pivot.add(panel);
      });
      mesh.geometry = parts.shell;
    });
    if (RC.models.vehicleAccess) RC.models.vehicleAccess.fit(car, pivots);
    attached.set(car, pivots);
    return pivots;
  }

  return { rear: REAR, attach: attach, attachRoad: attachRoad, furnish: furnish, cabin: roadCabin, window: roadWindow };
})();
