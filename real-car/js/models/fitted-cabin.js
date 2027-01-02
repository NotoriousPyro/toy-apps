/* Real Car — js/models/fitted-cabin.js: the cockpit of models/cockpit.js
 * fitted into the starter car's own body, so that it is the same car from
 * outside, through an open door and from the seat behind its wheel.
 *
 * RC.fittedCabin = { fit(model), of(model), view(cabin, on), anchors,
 *                    underGlass(x, z, screen) }
 * fit      build the set into a packed player sedan (models/sedan-parts.js):
 *          -> { group, wheel, gauges(speed, rpm, odometer), driver, pose }
 * view     on: the driver's own eyes are in it (hands and legs, no head)
 * anchors  points in the car model's metres (-Z ahead): seat, eye, rim,
 *          pedals, doorLeft, doorRight
 * underGlass  the highest anything may stand at x, z and still be under
 *          that car's windscreen (the pane table of the model, or the
 *          starter's own); the turbo pod is seated by it (seatPod) */
window.RC = window.RC || {};
RC.fittedCabin = (function () {
  'use strict';

  /* where cockpit coordinates lie in the model: its floor on the car's floor,
     narrowed to fit between its doors */
  var SCALE = 0.86, AT = { x: -0.06, y: -0.72, z: -0.08 };
  var cabins = new WeakMap(), cloth = null;

  /* The starter car's windscreen, in the model's metres: how far ahead the
     glass is at height GLASS_AT, by distance from the middle, and how far it
     comes back for each metre higher. */
  var GLASS = [[0, -0.909], [0.2, -0.901], [0.4, -0.868], [0.5, -0.818], [0.6, -0.768],
    [0.7, -0.695], [0.8, -0.62]];
  var GLASS_AT = 0.3, RAKE = 1.7, UNDER = 0.025;

  /* the highest anything may stand at x, z and still be under that glass */
  function underGlass(x, z, screen) {
    var across = Math.abs(x), i = 1, table = screen ? screen.samples : GLASS;
    while (i < table.length - 1 && table[i][0] < across) i++;
    var a = table[i - 1], b = table[i];
    var part = (across - a[0]) / (b[0] - a[0] || 1);
    if (screen) {
      var y = a[1] + (b[1] - a[1]) * part;
      var ahead = a[2] + (b[2] - a[2]) * part;
      var rake = a[3] + (b[3] - a[3]) * part;
      return y + (z - ahead) / (Math.abs(rake) < 0.05 ? 0.05 : rake) - UNDER;
    }
    var foot = a[1] + (b[1] - a[1]) * part;
    return GLASS_AT + (z - foot) / RAKE - UNDER;
  }

  /* The outer glass edge at a height, including the A pillar's rake. */
  function screenEdge(screen, y) {
    var last = screen.samples[screen.samples.length - 1];
    var lower = [last[0], last[1]], upper = [last[4], last[5]];
    var a = y < lower[1] ? screen.post[0] : lower, b = y < lower[1] ? lower :
      y <= upper[1] ? upper : screen.post[1];
    if (y > upper[1]) a = upper;
    var part = (y - a[1]) / (b[1] - a[1] || 1);
    return a[0] + (b[0] - a[0]) * part;
  }

  /* The same surface in triangles no wider than SPAN across the car, so that
     pressing its ends down does not drag its middle down with them. */
  var SPAN = 0.16;
  function sliced(geometry) {
    var source = geometry.index ? geometry.toNonIndexed() : geometry;
    var names = Object.keys(source.attributes), out = {};
    names.forEach(function (name) { out[name] = []; });
    function split(corners) {
      var wide = 0, edge = -1;
      for (var i = 0; i < 3; i++) {
        var span = Math.abs(corners[i].position[0] - corners[(i + 1) % 3].position[0]);
        if (span > wide) { wide = span; edge = i; }
      }
      if (wide <= SPAN) {
        corners.forEach(function (c) { names.forEach(function (name) { out[name].push.apply(out[name], c[name]); }); });
        return;
      }
      var a = corners[edge], b = corners[(edge + 1) % 3], c = corners[(edge + 2) % 3], middle = {};
      names.forEach(function (name) { middle[name] = a[name].map(function (v, k) { return (v + b[name][k]) / 2; }); });
      split([a, middle, c]);
      split([middle, b, c]);
    }
    for (var t = 0; t < source.attributes.position.count; t += 3) {
      split([0, 1, 2].map(function (corner) {
        var vertex = {};
        names.forEach(function (name) {
          var size = source.attributes[name].itemSize, from = (t + corner) * size;
          vertex[name] = Array.prototype.slice.call(source.attributes[name].array, from, from + size);
        });
        return vertex;
      }));
    }
    var result = new THREE.BufferGeometry();
    names.forEach(function (name) {
      result.setAttribute(name, new THREE.Float32BufferAttribute(out[name], source.attributes[name].itemSize));
    });
    return result;
  }

  /* Press the dash down where it would come out through the glass: the pad
     follows the glass down to the cowl, and the corners wrap under it.
     The turbo's pod is not pressed: it is seated whole first (seatPod), so
     nothing of it stands above the pane for tuck to flatten. */
  function tuck(dash, model, screen) {
    model.updateMatrixWorld(true);
    var toModel = new THREE.Matrix4(), back = new THREE.Matrix4(), point = new THREE.Vector3();
    var home = new THREE.Matrix4().copy(model.matrixWorld).invert();
    dash.traverse(function (o) {
      if (!o.isMesh) return;
      toModel.multiplyMatrices(home, o.matrixWorld);
      back.copy(toModel).invert();
      o.geometry = sliced(o.geometry);
      var at = o.geometry.attributes.position;
      for (var i = 0; i < at.count; i++) {
        point.fromBufferAttribute(at, i).applyMatrix4(toModel);
        var moved = false;
        if (screen && point.y >= screen.post[0][1]) {
          var edge = Math.max(0.02, screenEdge(screen, point.y) - UNDER);
          if (Math.abs(point.x) > edge) {
            point.x = (point.x < 0 ? -1 : 1) * edge;
            moved = true;
          }
        }
        var top = underGlass(point.x, point.z, screen);
        if (point.y > top) { point.y = top; moved = true; }
        if (!moved) continue;
        point.applyMatrix4(back);
        at.setXYZ(i, point.x, point.y, point.z);
      }
    });
  }

  /* The turbo's pod is a rigid instrument, not a moulding: seat it whole
     under the glass instead of letting tuck() press its top flat, which
     cut the dial in half through the needle pivot. Lowering it by what
     stands out keeps the gauge round and its whole needle sweep inside
     the pane; the y of the cabin chain is never scaled, so the pod's own
     position answers in the model's metres. */
  var POD_GAP = 0.005;   /* m below the pane's own margin */
  function seatPod(dash, model, screen) {
    var pod = dash.getObjectByName('cockpit-boost');
    if (!pod) return;
    model.updateMatrixWorld(true);
    var home = new THREE.Matrix4().copy(model.matrixWorld).invert();
    var toModel = new THREE.Matrix4(), point = new THREE.Vector3(), worst = -Infinity;
    pod.traverse(function (o) {
      if (!o.isMesh) return;
      toModel.multiplyMatrices(home, o.matrixWorld);
      var at = o.geometry.attributes.position;
      for (var i = 0; i < at.count; i++) {
        point.fromBufferAttribute(at, i).applyMatrix4(toModel);
        var over = point.y - underGlass(point.x, point.z, screen);
        if (over > worst) worst = over;
      }
    });
    if (worst > -POD_GAP) pod.position.y -= worst + POD_GAP;
  }

  function place(x, y, z, scale, at) {
    scale = scale === undefined ? SCALE : scale;
    at = at || AT;
    return { x: x * scale + at.x, y: y + at.y, z: z + at.z };
  }

  function defaultAnchors(scale, at) {
    return {
      seat: place(-0.28, 0.5, 0.18, scale, at), eye: place(-0.28, 1.2, 0, scale, at),
      rim: place(-0.28, RC.models.cockpit.rim.y, RC.models.cockpit.rim.z, scale, at), pedals: place(-0.28, 0.12, -0.9, scale, at),
      doorLeft: { x: -0.78, y: -0.1, z: -0.2 }, doorRight: { x: 0.78, y: -0.1, z: -0.2 }
    };
  }

  /* Trim on the inside of every painted panel: the back of the car's own
     skin, so pillars, roof and door frames meet the glass exactly. It goes
     with a door that opens and follows a dent. */
  function line(model) {
    if (!cloth) {
      cloth = RC.cabinMaterials().headlining.clone();
      cloth.side = THREE.BackSide;
      cloth.polygonOffset = true;                /* over a two-faced paint */
      cloth.polygonOffsetFactor = -2;
      cloth.polygonOffsetUnits = -4;
    }
    var skins = [], linings = [];
    model.traverse(function (o) { if (o.isMesh && /body-paint$/.test(o.name)) skins.push(o); });
    skins.forEach(function (skin) {
      var lining = new THREE.Mesh(skin.geometry, cloth);
      lining.name = 'cabin-lining';
      lining.raycast = function () {};
      lining.onBeforeRender = function () {
        if (this.geometry !== this.parent.geometry) this.geometry = this.parent.geometry;
      };
      skin.add(lining);
      linings.push(lining);
    });
    return linings;
  }

  /* A round post has no back face for the lining to show on, so each
     windscreen post gets its own trim, worn only from inside: painted
     outside. The post stays with the body when its door opens. */
  function pillars(model, profile) {
    var post = profile && profile.screen ? { ends: profile.screen.post, radius: profile.pillarRadius || 0.03 } :
      RC.models.sedan && RC.models.sedan.windscreenPost;
    if (!post) return [];
    return [-1, 1].map(function (side) {
      var ends = post.ends.map(function (p) { return new THREE.Vector3(side * p[0], p[1], p[2]); });
      var trim = RC.cabinTrim.pillar(ends[0], ends[1], post.radius);
      trim.name = 'cabin-post';
      model.add(trim);
      return trim;
    });
  }

  /* The closed door's own extent in the model's metres, measured on the
     pivot's local geometry: a world-axis box would swell with the swing the
     door hangs at when the cabin is fitted (entering a car fits it with the
     door open) and with the heading the car is parked at, and a swollen box
     stretches the card out of its door — into the skin, or into the seat. */
  function doorBounds(model, door, side) {
    model.updateMatrixWorld(true);
    var toDoor = new THREE.Matrix4().copy(door.matrixWorld).invert();
    var box = new THREE.Box3(), part = new THREE.Box3(), m = new THREE.Matrix4();
    door.traverse(function (o) {
      if (!o.isMesh || !o.geometry) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      m.multiplyMatrices(toDoor, o.matrixWorld);
      part.copy(o.geometry.boundingBox).applyMatrix4(m);
      box.union(part);
    });
    /* pivot-local back to model metres: the pivot's parent is the model, so
       this is the hinge, and the swing never enters the measure */
    box.translate(door.position);
    var hinge = door.position;
    return { x: side < 0 ? box.max.x + 0.025 : box.min.x - 0.025,
      bottom: box.min.y + 0.04, top: hinge.y - 0.04,
      front: box.min.z + 0.03, back: box.max.z - 0.03 };
  }

  /* Thin edge panels joining the door's skin to its inner card at the
     front, rear and bottom, on the swinging pivot. The skin is a sheet
     and the card hangs inboard of it, so with the door open they read as
     two separate sheets with the cavity between them open at the edges.
     Each panel's outer edge follows the skin's own cut boundary (the
     panels are tagged in js/models/sedan-parts.js), sampled in buckets
     and tucked a few millimetres behind the skin; the inner edge tucks
     into the card's face. The top stays open, so the window opening and
     the seat are left alone, and closed the panels hide inside the door. */
  function edges(model, door, side, card) {
    var skins = [];
    door.traverse(function (o) { if (o.isMesh && o.userData.skin) skins.push(o); });
    if (!skins.length || !card) return null;
    model.updateMatrixWorld(true);
    var toDoor = new THREE.Matrix4().copy(door.matrixWorld).invert();
    var m = new THREE.Matrix4(), part = new THREE.Box3(), v = new THREE.Vector3();
    function boxOf(list) {
      var box = new THREE.Box3();
      list.forEach(function (o) {
        o.traverse(function (c) {
          if (!c.isMesh || !c.geometry) return;
          if (!c.geometry.boundingBox) c.geometry.computeBoundingBox();
          m.multiplyMatrices(toDoor, c.matrixWorld);
          part.copy(c.geometry.boundingBox).applyMatrix4(m);
          box.union(part);
        });
      });
      return box;
    }
    var skinBox = boxOf(skins), cardBox = boxOf([card]);
    var faceX = side < 0 ? cardBox.min.x : cardBox.max.x;
    var EPS = 0.004, BUCKET = 0.03;
    function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
    /* the skin's cut boundary along one edge: the outboard-most vertex in
       each bucket along the edge, as { along, across, x } in pivot metres */
    function boundary(kind) {
      var buckets = {};
      skins.forEach(function (o) {
        o.traverse(function (c) {
          if (!c.isMesh || !c.geometry) return;
          var pos = c.geometry.attributes.position;
          m.multiplyMatrices(toDoor, c.matrixWorld);
          for (var i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(m);
            var along, across;
            if (kind === 'bottom') {
              if (v.y > skinBox.min.y + EPS) continue;
              along = v.z; across = v.y;
            } else {
              if (kind === 'front' ? v.z > skinBox.min.z + EPS : v.z < skinBox.max.z - EPS) continue;
              if (v.y > cardBox.max.y + EPS) continue;   /* never into the window */
              along = v.y; across = v.z;
            }
            var key = Math.round(along / BUCKET), old = buckets[key];
            if (!old || side * v.x > side * old.x) {
              buckets[key] = { along: along, across: across, x: v.x };
            }
          }
        });
      });
      return Object.keys(buckets).map(function (k) { return buckets[k]; })
        .sort(function (a, b) { return a.along - b.along; });
    }
    var positions = [];
    function wall(samples, outer, inner) {
      for (var i = 0; i + 1 < samples.length; i++) {
        var p = outer(samples[i]), q = outer(samples[i + 1]);
        var r = inner(samples[i]), s = inner(samples[i + 1]);
        positions.push(p[0], p[1], p[2], q[0], q[1], q[2], s[0], s[1], s[2]);
        positions.push(p[0], p[1], p[2], s[0], s[1], s[2], r[0], r[1], r[2]);
      }
    }
    function outerSide(s) { return [s.x - side * EPS, s.along, s.across]; }
    function outerBottom(s) { return [s.x - side * EPS, s.across, s.along]; }
    wall(boundary('front'), outerSide, function (s) {
      return [faceX - side * EPS, clamp(s.along, cardBox.min.y, cardBox.max.y), cardBox.min.z + EPS];
    });
    wall(boundary('rear'), outerSide, function (s) {
      return [faceX - side * EPS, clamp(s.along, cardBox.min.y, cardBox.max.y), cardBox.max.z - EPS];
    });
    wall(boundary('bottom'), outerBottom, function (s) {
      return [faceX - side * EPS, cardBox.min.y + EPS, clamp(s.along, cardBox.min.z, cardBox.max.z)];
    });
    if (!positions.length) return null;
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    /* a plain dark trim, like the cabin's own fallback: no maps, so the
     * panel costs no new shader program */
    var material = new THREE.MeshLambertMaterial({ color: 0x4a515c, emissive: 0x2a2d33,
      side: THREE.DoubleSide });
    var mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'door-edge';
    mesh.raycast = function () {};
    mesh.userData.noDent = true;   /* nothing here stops a bullet: the skin does */
    door.add(mesh);
    return mesh;
  }

  /* each door's inner trim is part of the door: it opens and is lost with it */
  function cards(model, profile) {
    var made = [];
    [['doorLeft', -1], ['doorRight', 1]].forEach(function (side) {
      var door = model.getObjectByName(side[0]);
      if (!door) return;
      if (RC.models.vehicleAccess && RC.models.vehicleAccess.detail) {
        RC.models.vehicleAccess.detail(door, true);
      } else {
        door.traverse(function (o) {       /* the garage renames a door's meshes */
          if (/door-plain-card$/.test(o.name)) o.visible = false;
        });
      }
      var bounds = profile && profile.screen ? doorBounds(model, door, side[1]) : null;
      var card = RC.cabinTrim.doorCard(side[1], bounds);
      card.position.sub(door.position);
      door.add(card);
      made.push({ door: door, card: card, edge: edges(model, door, side[1], card) });
    });
    return made;
  }

  function fit(model, profile) {
    if (cabins.has(model)) return cabins.get(model);
    var c = RC.models && RC.models.cockpit;
    if (!c) return null;
    profile = profile || {};
    var scale = profile.scale === undefined ? SCALE : profile.scale, at = profile.at || AT;
    var group = new THREE.Group();
    group.name = profile.driver === false ? 'fitted-cabin' : 'car-interior';
    var dash = c.dashboard(), wheel = c.wheel(), seat = c.seat(), passenger = c.seat();
    var roof = profile.frame === false ? null : c.frame(true);
    group.add(dash, wheel, seat, passenger);
    if (roof) {
      group.add(roof);
      /* the mirror inside this raked windscreen, which meets its roof further back */
      roof.position.set(0, -0.11, 0.3);
    }
    group.add(RC.cabinTrim.centre());
    group.name = profile.name || 'fitted-cabin';
    passenger.position.x = profile.passengerX === undefined ? 0.76 : profile.passengerX;
    if (profile.wheelScale && wheel.userData.wheel) wheel.userData.wheel.scale.setScalar(profile.wheelScale);
    [['dashOffset', dash], ['wheelOffset', wheel], ['seatOffset', seat], ['seatOffset', passenger]].forEach(function (entry) {
      var offset = profile[entry[0]];
      if (offset) entry[1].position.add(new THREE.Vector3(offset[0], offset[1], offset[2]));
    });
    var cluster = dash.getObjectByName('cockpit-cluster');
    if (cluster && profile.clusterOffset) cluster.position.add(new THREE.Vector3(
      profile.clusterOffset[0], profile.clusterOffset[1], profile.clusterOffset[2]));
    var driver = profile.driver === false ? null : c.driver && c.driver();
    if (driver) group.add(driver);
    group.scale.x = scale;
    group.position.set(at.x, at.y, at.z);
    if (profile.equipment) profile.equipment({ group: group, dash: dash, wheel: wheel, seat: seat, passenger: passenger });
    /* nothing here stops a bullet or takes a dent: the skin round it does */
    group.traverse(function (o) { if (o.isMesh) o.raycast = function () {}; });
    model.add(group);
    seatPod(dash, model, profile.screen);
    tuck(dash, model, profile.screen);
    /* the plain seats and dash it takes the place of; an opened bonnet
       keeps its engine when the whole road-car interior is replaced */
    var plain = profile.screen ? model.getObjectByName('sedan-interior') || model.getObjectByName('cab-interior') :
      model.getObjectByName('front-furniture');
    if (!plain && profile.screen) plain = model.getObjectByName('front-furniture');
    var plainVisible = plain ? plain.visible : true, engine = null, engineParent = null;
    if (plain && profile.screen && plain.name === 'sedan-interior') {
      engine = plain.getObjectByName('engine-block');
      if (engine) { engineParent = engine.parent; model.attach(engine); }
    }
    if (plain) plain.visible = false;
    var linings = profile.line === false ? [] : line(model);
    var doorCards = profile.cards === false ? [] : cards(model, profile);
    var cabin = { group: group, pillars: pillars(model, profile), wheel: wheel.userData.wheel || null,
      gauges: dash.userData.updateGauges || null, driver: driver || null,
      pose: driver && driver.userData.update || null,
      hands: group.getObjectByName('driver-hands') || null,
      anchors: profile.anchors || defaultAnchors(scale, at), plain: plain, plainVisible: plainVisible,
      engine: engine, engineParent: engineParent, linings: linings, cards: doorCards, profile: profile };
    cabins.set(model, cabin);
    view(cabin, false);
    return cabin;
  }

  function view(cabin, on) {
    if (cabin.driver) cabin.driver.visible = on;
    if (cabin.hands) cabin.hands.visible = on;
    cabin.pillars.forEach(function (pillar) { pillar.visible = on; });
    if (RC.models.vehicleGlass) RC.models.vehicleGlass.lookingOut(cabin.group.parent, on);
  }

  function dispose(model) {
    var cabin = cabins.get(model);
    if (!cabin) return;
    var shared = RC.cabinMaterials ? RC.cabinMaterials() : {}, keep = [];
    Object.keys(shared).forEach(function (key) { keep.push(shared[key]); });
    var geometries = [], materials = [], maps = [];
    function own(root, geometry) {
      root.traverse(function (o) {
        if (geometry && o.geometry && geometries.indexOf(o.geometry) < 0) geometries.push(o.geometry);
        var ms = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
        ms.forEach(function (m) {
          if (!m || keep.indexOf(m) >= 0 || materials.indexOf(m) >= 0) return;
          materials.push(m);
          ['map', 'emissiveMap', 'bumpMap'].forEach(function (key) {
            var map = m[key];
            if (map && map.dispose && maps.indexOf(map) < 0) maps.push(map);
          });
        });
      });
    }
    own(cabin.group, true);
    cabin.cards.forEach(function (entry) {
      if (RC.models.vehicleAccess && RC.models.vehicleAccess.detail) RC.models.vehicleAccess.detail(entry.door, false);
      entry.door.traverse(function (o) { if (/door-plain-card$/.test(o.name)) o.visible = true; });
      if (entry.card.parent) entry.card.parent.remove(entry.card);
      own(entry.card, true);
      if (entry.edge) {
        if (entry.edge.parent) entry.edge.parent.remove(entry.edge);
        own(entry.edge, true);
      }
    });
    cabin.pillars.forEach(function (pillar) {
      if (pillar.parent) pillar.parent.remove(pillar);
      own(pillar, true);
    });
    cabin.linings.forEach(function (lining) { if (lining.parent) lining.parent.remove(lining); });
    if (cabin.group.parent) cabin.group.parent.remove(cabin.group);
    if (cabin.engine && cabin.engineParent) cabin.engineParent.attach(cabin.engine);
    if (cabin.plain) cabin.plain.visible = cabin.plainVisible;
    geometries.forEach(function (g) { if (g.dispose) g.dispose(); });
    maps.forEach(function (map) { map.dispose(); });
    materials.forEach(function (m) { if (m.dispose) m.dispose(); });
    cabins.delete(model);
  }

  return { fit: fit, view: view, dispose: dispose, underGlass: underGlass,
    /* read when asked: the rim is the cockpit's, which may load later */
    get anchors() { return defaultAnchors(SCALE, AT); },
    of: function (model) { return cabins.get(model) || null; } };
})();
