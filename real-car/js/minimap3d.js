/* Real Car — 3D satnav minimap, visual only.
 *
 * RC.minimap3d = { build(panel), update(carState, force), active(),
 *                  density(), zoom(), blips(center), destinations() }
 *
 * destinations() shares stable IDs, names, icon kinds, entrance x/z and
 * the road approach {x,z} with the trip planner. Treat the list as read-only.
 *
 * build(panel) puts a perspective 3D view of the road network into the
 * hud's minimap panel and returns true; it returns false when WebGL is
 * unavailable so the hud keeps its 2D canvas map. update(carState) renders
 * the view — the hud calls it from its update loop; nothing self-starts.
 * density() and zoom() expose the last road-density count and the eased
 * zoom factor (0 = far country view, 1 = close city view) as read-only
 * state for tests.
 *
 * The view is a satnav chase: a perspective camera behind the car at low
 * height looking the way the game's camera looks (heading(fallback)), roads drawn as flat colored
 * ribbons on a dark ground plane, a cyan dart on the car and a yellow
 * beacon on the active mission marker. On foot the view follows the
 * player instead of the car (RC.player.state mirrors the active mode).
 *
 * Automatic zoom: every rendered frame counts the road segments within
 * DENSITY_RADIUS of the car; a dense city grid keeps the camera close and
 * low, sparse country or highway pulls it back and up so more road shows.
 * The zoom eases toward its target so it never pops.
 *
 * Road geometry is built once from RC.world.graph (the same segment
 * extraction as the hud's 2D map; ramp edges become arc chords from the
 * road meshes' userData) and merged into one mesh per road class, each
 * class on its own height layer so crossings never z-fight. All materials
 * are unlit MeshBasicMaterial so the map reads the same day and night.
 *
 * Classic script, self-registers on window.RC. Needs THREE. THREE and DOM
 * objects are created only inside functions.
 */
window.RC = window.RC || {};
RC.minimap3d = (function () {
  'use strict';

  var DENSITY_RADIUS = 130;   /* meters around the car counted for zoom */
  var SPARSE_AT = 3;          /* segments within radius => full zoom-out */
  var DENSE_AT = 14;          /* segments within radius => full zoom-in */
  /* Satnav tilt: the camera sits behind and above the car looking down
     the road ahead (~35-40 degrees), so the panel reads as a map
     instead of an edge-on strip. City stays close and low, country
     pulls back and up to show more road. */
  var NEAR = { dist: 30, height: 40, ahead: 20, lookY: 0 };
  var FAR = { dist: 130, height: 110, ahead: 80, lookY: 0 };
  var RENDER_MS = 33;         /* ~30 fps is plenty for a map */
  var BLIP_RADIUS = 150;      /* nearby vehicles only, metres around the map centre */
  var BLIP_LIMIT = 16;        /* nearest first, so traffic cannot cover the road */
  var SKY_COLOR = 0x0a141d;
  var GROUND_COLOR = 0x16232e;
  var ROAD_Y = { street: 0.06, arterial: 0.08, country: 0.10, highway: 0.12, ramp: 0.14, lane: 0.05 };
  /* Same widths as the real road surfaces (roads.js builds street 12,
     arterial 16, country 8, highway 17, ramp 6 meters), so the dart
     always sits on its road, even at the lane edge. */
  var ROAD_W = { street: 12, arterial: 16, country: 8, highway: 17, ramp: 6, lane: 7 };
  var ROAD_COLORS = {
    arterial: 0xb0bac4, country: 0xa58355, highway: 0xe39a4e,
    ramp: 0x7c8288, street: 0x77838e, lane: 0x77838e
  };
  var DART_COLOR = 0x62d9ff;
  /* the tracked mission's violet: unlike the yellow shop rings and badges */
  var MARKER_COLOR = 0xb388ff;

  var canvas = null;
  var renderer = null;
  var scene = null;
  var camera = null;
  var lookTarget = null;
  var groundMesh = null;
  var roadsGroup = null;
  var dart = null;
  var dartBack = null;
  var markerGroup = null;
  var edgeDot = null;       /* the target, held at the map's edge while it is out of view */
  var projected = null;
  var segments = [];
  var roadsBuilt = false;
  var arcCache = null;
  var zoom = 0;
  var lastDensity = 0;
  var lastRender = 0;
  var lastW = 0;
  var lastH = 0;
  var blipPools = {};
  var blipGeometry = null;
  var blipDummy = null;
  var blipSize = new THREE.Vector3(), blipLean = new THREE.Matrix4(), blipTurn = new THREE.Matrix4();

  /* ---------- graph extraction (mirrors the hud's 2D map) ---------- */

  function nodePosition(node) {
    if (!node) return null;
    var point = node.pos || node.position || node;
    return point && typeof point.x === 'number' && typeof point.z === 'number' ? point : null;
  }

  function rampArcs() {
    if (arcCache) return arcCache;
    var sceneRef = RC.core && RC.core.scene;
    if (!sceneRef || typeof sceneRef.traverse !== 'function') return {};
    var found = {};
    sceneRef.traverse(function (obj) {
      var ud = obj.userData;
      if (ud && ud.arc && Array.isArray(ud.edges)) {
        ud.edges.forEach(function (pair) {
          if (!Array.isArray(pair) || pair.length < 2) return;
          found[pair[0] + '|' + pair[1]] = ud.arc;
          found[pair[1] + '|' + pair[0]] = ud.arc;
        });
      }
    });
    arcCache = found;
    return arcCache;
  }

  function readSegments() {
    var graph = RC.world && RC.world.graph;
    var out = [];
    if (!graph || !graph.nodes || !graph.edges) return out;
    var nodes = graph.nodes;
    var byId = {};
    function fromRef(ref) {
      if (Array.isArray(nodes) && typeof ref === 'number') return nodes[ref];
      return byId[ref];
    }
    function addNode(node, key) {
      var point = nodePosition(node);
      if (!point) return;
      byId[key] = node;
    }
    if (Array.isArray(nodes)) {
      nodes.forEach(function (node, index) {
        addNode(node, node.id === undefined ? index : node.id);
      });
    } else {
      Object.keys(nodes).forEach(function (id) { addNode(nodes[id], id); });
    }
    graph.edges.forEach(function (edge) {
      var a = nodePosition(fromRef(edge.a));
      var b = nodePosition(fromRef(edge.b));
      if (!a || !b) return;
      var segment = { a: a, b: b, kind: edge.class || edge.kind || 'street' };
      if (typeof edge.a === 'string' && typeof edge.b === 'string') {
        var arc = rampArcs()[edge.a + '|' + edge.b];
        if (arc) segment.arc = arc;
      }
      out.push(segment);
    });
    return out;
  }

  /* ---------- geometry ---------- */

  function pushQuad(pos, a, b, w, y) {
    var dx = b.x - a.x;
    var dz = b.z - a.z;
    var len = Math.hypot(dx, dz) || 1;
    var nx = (-dz / len) * (w / 2);
    var nz = (dx / len) * (w / 2);
    pos.push(a.x + nx, y, a.z + nz, a.x - nx, y, a.z - nz, b.x + nx, y, b.z + nz);
    pos.push(a.x - nx, y, a.z - nz, b.x - nx, y, b.z - nz, b.x + nx, y, b.z + nz);
  }

  function arcChords(seg) {
    var c = seg.arc;
    var r = Math.hypot(seg.a.x - c.x, seg.a.z - c.z) || 1;
    var a0 = Math.atan2(seg.a.z - c.z, seg.a.x - c.x);
    var a1 = Math.atan2(seg.b.z - c.z, seg.b.x - c.x);
    var diff = a1 - a0;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    var n = 10;
    var out = [];
    var prev = seg.a;
    for (var i = 1; i <= n; i++) {
      var ang = a0 + diff * (i / n);
      var p = { x: c.x + Math.cos(ang) * r, z: c.z + Math.sin(ang) * r };
      out.push({ a: prev, b: p });
      prev = p;
    }
    return out;
  }

  function roadMesh(kind, list) {
    var pos = [];
    var w = ROAD_W[kind] || 5;
    var y = ROAD_Y[kind] || 0.06;
    list.forEach(function (seg) {
      if (seg.arc) {
        arcChords(seg).forEach(function (ch) { pushQuad(pos, ch.a, ch.b, w, y); });
      } else {
        pushQuad(pos, seg.a, seg.b, w, y);
      }
    });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    var mat = new THREE.MeshBasicMaterial({
      color: ROAD_COLORS[kind] || 0x77838e,
      side: THREE.DoubleSide
    });
    var mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'minimap3d-road-' + kind;
    mesh.frustumCulled = false;
    return mesh;
  }

  function buildRoads() {
    var list = readSegments();
    if (!list.length) return false;   /* world not ready yet; retry next update */
    segments = list;
    roadsGroup = new THREE.Group();
    roadsGroup.name = 'minimap3d-roads';
    var byKind = {};
    list.forEach(function (seg) {
      var kind = seg.kind || 'street';
      if (!byKind[kind]) byKind[kind] = [];
      byKind[kind].push(seg);
    });
    Object.keys(byKind).forEach(function (kind) {
      roadsGroup.add(roadMesh(kind, byKind[kind]));
    });
    scene.add(roadsGroup);
    roadsBuilt = true;
    return true;
  }

  function buildStatics() {
    var groundGeo = new THREE.PlaneGeometry(6000, 6000);
    groundMesh = new THREE.Mesh(groundGeo, new THREE.MeshBasicMaterial({ color: GROUND_COLOR }));
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.y = 0;
    groundMesh.name = 'minimap3d-ground';
    /* Draw the large backdrop first. On software renderers its depth
       can otherwise obscure the roads just above it. */
    groundMesh.renderOrder = -1;
    groundMesh.material.depthWrite = false;
    scene.add(groundMesh);

    /* Player dart: flat chevron in the XZ plane pointing -Z (heading 0),
       dark outline underneath, cyan on top — the 2D map's dart colors. */
    function dartGeo(scale) {
      var g = new THREE.BufferGeometry();
      var s = scale;
      g.setAttribute('position', new THREE.Float32BufferAttribute([
        0, 0, -1.6 * s, -0.9 * s, 0, 1.0 * s, 0, 0, 0.45 * s,
        0, 0, -1.6 * s, 0, 0, 0.45 * s, 0.9 * s, 0, 1.0 * s
      ], 3));
      return g;
    }
    dartBack = new THREE.Mesh(dartGeo(1.35), new THREE.MeshBasicMaterial({ color: 0x06121a, side: THREE.DoubleSide }));
    dartBack.name = 'minimap3d-dart-back';
    dartBack.frustumCulled = false;
    scene.add(dartBack);
    dart = new THREE.Mesh(dartGeo(1), new THREE.MeshBasicMaterial({ color: DART_COLOR, side: THREE.DoubleSide }));
    dart.name = 'minimap3d-dart';
    dart.frustumCulled = false;
    scene.add(dart);

    /* Mission marker: ground ring + pole + diamond beacon. */
    markerGroup = new THREE.Group();
    markerGroup.name = 'minimap3d-marker';
    var ring = new THREE.Mesh(
      new THREE.RingGeometry(2.2, 3.2, 24),
      new THREE.MeshBasicMaterial({ color: MARKER_COLOR, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.5;
    markerGroup.add(ring);
    var pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 7, 6),
      new THREE.MeshBasicMaterial({ color: MARKER_COLOR })
    );
    pole.position.y = 3.5;
    markerGroup.add(pole);
    var beacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.6, 0),
      new THREE.MeshBasicMaterial({ color: MARKER_COLOR })
    );
    beacon.position.y = 7.5;
    markerGroup.add(beacon);
    markerGroup.visible = false;
    scene.add(markerGroup);
    buildBlips();
  }

  /* ---------- marker (mirrors the hud's 2D map) ---------- */

  function missionMarker() {
    if (RC.missions) {
      var raw = null;
      if (typeof RC.missions.getMarker === 'function') raw = RC.missions.getMarker();
      else if ('currentMarker' in RC.missions) raw = RC.missions.currentMarker;
      else if (RC.missions.marker) raw = RC.missions.marker;
      var point = nodePosition(raw);
      if (point) return point;
    }
    if (RC.world && typeof RC.world.pointAt === 'function') {
      var p = RC.world.pointAt(0.5);
      return p && p.pos ? p.pos : null;
    }
    return null;
  }

  function markerIsActive(marker) {
    if (!marker) return false;
    if (RC.missions && typeof RC.missions.isActive === 'function') {
      return RC.missions.isActive();
    }
    return true;
  }

  /* ---------- zoom ---------- */

  function segDist(px, pz, seg) {
    var dx = seg.b.x - seg.a.x;
    var dz = seg.b.z - seg.a.z;
    var l2 = dx * dx + dz * dz;
    var t = l2 ? ((px - seg.a.x) * dx + (pz - seg.a.z) * dz) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    var qx = seg.a.x + t * dx;
    var qz = seg.a.z + t * dz;
    return Math.hypot(px - qx, pz - qz);
  }

  /* The map turns with the view he sees, not with the way he or the car
     faces. Looking almost straight down or up says nothing about that, so
     the last heading stays. */
  var mapHeading = null, view = null;
  function viewHeading(fallback) {
    var cam = RC.camera && RC.camera.camera;
    if (cam) {
      view = view || new THREE.Vector3();
      cam.getWorldDirection(view);
      if (Math.hypot(view.x, view.z) > 0.2) mapHeading = Math.atan2(-view.x, -view.z);
    }
    return mapHeading === null ? fallback : mapHeading;
  }

  function updateCamera(pos, heading, dt) {
    var density = 0;
    for (var i = 0; i < segments.length; i++) {
      if (segDist(pos.x, pos.z, segments[i]) < DENSITY_RADIUS) density++;
    }
    lastDensity = density;
    var target = Math.max(0, Math.min(1, (density - SPARSE_AT) / (DENSE_AT - SPARSE_AT)));
    zoom += (target - zoom) * Math.min(1, dt * 1.5);
    var dist = FAR.dist + (NEAR.dist - FAR.dist) * zoom;
    var height = FAR.height + (NEAR.height - FAR.height) * zoom;
    var ahead = FAR.ahead + (NEAR.ahead - FAR.ahead) * zoom;
    var lookY = FAR.lookY + (NEAR.lookY - FAR.lookY) * zoom;
    var fx = -Math.sin(heading);
    var fz = -Math.cos(heading);
    camera.position.set(pos.x - fx * dist, height, pos.z - fz * dist);
    lookTarget.set(pos.x + fx * ahead, lookY, pos.z + fz * ahead);
    camera.lookAt(lookTarget);
  }

  /* ---------- vehicle blips (shared with the 2D fallback) ---------- */

  function vehicleBlips(center) {
    if (!center) return [];
    var out = [], seen = [];
    var ps = RC.player && RC.player.state;
    var activeMesh = ps && ps.car ? ps.car.mesh : null;
    function add(mesh, x, z, type, fx, fz) {
      if (!mesh || seen.indexOf(mesh) >= 0 || mesh === activeMesh) return;
      if ((!ps || ps.mode !== 'foot') && RC.car && mesh === RC.car.mesh) return;
      if (typeof x !== 'number' || typeof z !== 'number') {
        if (!mesh.position) return;
        x = mesh.position.x; z = mesh.position.z;
      }
      var distance = Math.hypot(x - center.x, z - center.z);
      if (distance > BLIP_RADIUS) return;
      var ud = mesh.userData || {};
      var police = type === 'cruiser' || ud.roadblock === true;
      var emergency = !police && (type === 'ambulance' || type === 'firetruck');
      var flash = null;
      if (police) {
        var bar = ud.lightbar;
        if (bar && bar.red && bar.blue) {
          var red = bar.red.emissiveIntensity || 0;
          var blue = bar.blue.emissiveIntensity || 0;
          if (red > blue * 1.5) flash = 'red';
          else if (blue > red * 1.5) flash = 'blue';
        }
      }
      var heading = mesh.rotation ? mesh.rotation.y || 0 : 0;
      if (typeof fx === 'number' && typeof fz === 'number' && (fx || fz)) {
        heading = Math.atan2(-fx, -fz);
      }
      out.push({ mesh: mesh, x: x, z: z, distance: distance, heading: heading,
        kind: police ? 'police' : emergency ? 'emergency' : 'traffic', flash: flash });
      seen.push(mesh);
    }
    var list = (RC.traffic && RC.traffic.vehicles) || [];
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      if (!v || v.dead) continue;
      add(v.mesh, v.x, v.z, v.type, v.fx, v.fz);
    }
    /* Roadblock cruisers are direct scene children, not fleet members.
       Checking only the roots avoids walking the whole world every frame. */
    var sceneRef = RC.core && RC.core.scene;
    var roots = sceneRef && sceneRef.children ? sceneRef.children : [];
    for (var r = 0; r < roots.length; r++) {
      var root = roots[r];
      if (root.userData && root.userData.roadblock) {
        add(root, root.position.x, root.position.z, 'cruiser');
      }
    }
    out.sort(function (a, b) { return a.distance - b.distance; });
    return out.slice(0, BLIP_LIMIT);
  }

  function buildBlips() {
    if (typeof THREE.InstancedMesh !== 'function') return;
    blipGeometry = new THREE.CircleGeometry(1, 12);
    blipGeometry.rotateX(-Math.PI / 2);
    blipDummy = new THREE.Object3D();
    var styles = {
      traffic: [0x02060a, 0.85], emergency: [0xc0c8ce, 0.72],
      police: [0x283744, 0.85], red: [0xff3045, 0.95], blue: [0x38a0ff, 0.95]
    };
    Object.keys(styles).forEach(function (key) {
      var style = styles[key];
      var material = new THREE.MeshBasicMaterial({
        color: style[0], transparent: true, opacity: style[1],
        side: THREE.DoubleSide, depthWrite: false
      });
      var pool = new THREE.InstancedMesh(blipGeometry, material, BLIP_LIMIT);
      pool.name = 'minimap3d-blips-' + key;
      pool.frustumCulled = false;
      pool.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      pool.count = 0;
      pool.visible = false;
      pool.userData.next = 0;
      scene.add(pool);
      blipPools[key] = pool;
    });
  }

  /* A police car outside the picture, mostly one close behind, is held at
     the edge of the map on its side, so the chase stays visible. */
  function pinToEdge(pos, center) {
    var dx = pos.x - center.x, dz = pos.z - center.z;
    function seen(k) {
      projected.set(center.x + dx * k, 0.24, center.z + dz * k).applyMatrix4(camera.matrixWorldInverse);
      if (projected.z > -camera.near) return false;
      projected.applyMatrix4(camera.projectionMatrix);
      return Math.hypot(projected.x, projected.y) < 0.9;
    }
    if (seen(1)) return;
    var lo = 0, hi = 1;
    for (var i = 0; i < 9; i++) {
      var mid = (lo + hi) / 2;
      if (seen(mid)) lo = mid; else hi = mid;
    }
    pos.x = center.x + dx * lo;
    pos.z = center.z + dz * lo;
  }

  function updateBlips(center, scale, heading) {
    if (!blipDummy) return;
    camera.updateMatrixWorld();
    var near = Math.hypot(camera.position.x - center.x, camera.position.y, camera.position.z - center.z);
    Object.keys(blipPools).forEach(function (key) { blipPools[key].userData.next = 0; });
    vehicleBlips(center).forEach(function (b) {
      var key = b.kind === 'police' ? (b.flash || 'police') : b.kind;
      var pool = blipPools[key];
      if (!pool) return;
      var index = pool.userData.next++;
      blipDummy.position.set(b.x, 0.24, b.z);
      if (b.kind === 'police') pinToEdge(blipDummy.position, center);
      reserve(blipDummy.position, 4);
      /* same size on the map near and far, like the mission marker; the
         flat ellipse is stretched where the camera looks along the ground */
      var away = camera.position.distanceTo(blipDummy.position);
      /* police a little larger still, so the flash reads at a glance */
      var size = scale * away / near * (b.kind === 'police' ? 1.3 : 1);
      var lean = Math.min(3, away / camera.position.y * 0.62);
      blipDummy.rotation.set(0, b.heading, 0);
      blipDummy.updateMatrix();
      blipDummy.matrix.scale(blipSize.set(size * 0.62, 1, size));
      blipDummy.matrix.premultiply(blipLean.makeTranslation(-blipDummy.position.x, 0, -blipDummy.position.z));
      blipDummy.matrix.premultiply(blipTurn.makeRotationY(-heading));
      blipDummy.matrix.premultiply(blipLean.makeScale(1, 1, lean));
      blipDummy.matrix.premultiply(blipTurn.makeRotationY(heading));
      blipDummy.matrix.premultiply(blipLean.makeTranslation(blipDummy.position.x, 0, blipDummy.position.z));
      pool.setMatrixAt(index, blipDummy.matrix);
    });
    Object.keys(blipPools).forEach(function (key) {
      var pool = blipPools[key];
      pool.count = pool.userData.next;
      pool.visible = pool.count > 0;
      pool.instanceMatrix.needsUpdate = true;
    });
  }

  /* Public entrances and the road stops used by navigation. The station
     in the mission data is the train station, not a police building. */
  var services = {
    garage: ['Garage', 'garage'], dealership: ['Dealership', 'dealer'],
    hospital: ['Hospital', 'hospital'], clinic: ['Clinic', 'medical'],
    station: ['Railway station', 'rail'],
    airport: ['Airport', 'airport'], shop: ['Corner shop', 'shop'],
    cashAndCarry: ['Cash & carry', 'cash'], bank: ['Bank', 'bank'], blueHouse: ['Blue house', 'house']
  };

  function entrance(obj, id) {
    var data = obj.userData, size = data.size, side = data.doorSide;
    if (data.entrance) return obj.localToWorld(data.entrance.clone());
    if (!size || !side) return null;
    var p = new THREE.Vector3();
    var axis = side.charAt(1);
    p[axis] = (side.charAt(0) === '-' ? -1 : 1) * size[axis] / 2;
    if (id === 'shop') p.z = 2.8;  /* offset door in buildings.shop */
    return obj.localToWorld(p);
  }

  /* Follow the front walk to the road it faces, even on a corner lot. */
  function homeStop(home, door, roads) {
    var out = new THREE.Vector3(0, 0, 1).transformDirection(home.shell.matrixWorld);
    var best = Infinity;
    roads.forEach(function (road) {
      var dx = road.b.x - road.a.x, dz = road.b.z - road.a.z;
      var cross = out.x * dz - out.z * dx;
      if (Math.abs(cross) < 0.0001) return;
      var x = road.a.x - door.x, z = road.a.z - door.z;
      var along = (x * out.z - z * out.x) / cross;
      var dist = (x * dz - z * dx) / cross;
      if (along >= 0 && along <= 1 && dist > 0 && dist < best) best = dist;
    });
    return isFinite(best) ? { x: door.x + best * out.x, z: door.z + best * out.z } :
      { x: door.x, z: door.z };
  }

  var places;
  function destinations() {
    if (places) return secret();
    var world = RC.core && RC.core.scene && RC.core.scene.getObjectByName('world');
    if (!world || !RC.data.pois) return [];
    var doors = {}, roads = segments.length ? segments : readSegments();
    world.traverse(function (obj) {
      var id = obj.name === 'airport-terminal' ? 'airport' : obj.userData.poi;
      if (id && services[id] && obj.name !== 'airportHangar') {
        var door = entrance(obj, id);
        if (door) doors[id] = door;
      }
    });
    places = [];
    Object.keys(services).forEach(function (id) {
      var poi = RC.data.pois[id];
      if (!poi) return;
      // Drivers use the paved forecourt, not the building centre.
      var p = id === 'garage' || id === 'dealership' ? poi : doors[id] || poi.building || poi;
      places.push({ id: id, name: services[id][0], kind: services[id][1],
        x: p.x, z: p.z, approach: { x: poi.x, z: poi.z } });
    });
    if (RC.homes) RC.homes.list.forEach(function (home) {
      /* the four family homes are places to drive to; street houses are not */
      if (home.commercial || (home.shell.userData.plan || {}).outbuilding || home.kind.indexOf('street:') === 0) return;
      /* nor are the ones that fill the town's empty plots */
      var lots = RC.cityLots && RC.cityLots.parcels;
      if (lots && lots.some(function (l) { return l.built && l.id === home.id; })) return;
      var p = home.shell.localToWorld(new THREE.Vector3(home.front.x, 0, home.front.z));
      places.push({ id: 'home:' + home.id, kind: 'home',
        name: home.kind.charAt(0).toUpperCase() + home.kind.slice(1),
        x: p.x, z: p.z, approach: homeStop(home, p, roads) });
    });
    var estate = RC.outerSuburb;
    if (estate) {
      places.push({ id: 'district:suburb', name: estate.name, kind: 'home',
        x: estate.centre.x, z: estate.centre.z, approach: { x: estate.centre.x, z: estate.centre.z } });
    }
    return secret();
  }

  /* The bunker is no secret any more once he has been in it. */
  function secret() {
    var bunker = RC.armyBunker.place();
    var list = bunker ? places.concat(bunker) : places;
    /* the jet's stand, reached from the airport's road; it stays a place to
       go when the jet is not on it, and says so */
    var stand = RC.models.fighterJet && RC.models.fighterJet.stand, field = RC.data.pois.airport;
    if (stand && field) {
      var gone = jetGone();
      list = list.concat({ id: 'jet', kind: gone ? 'jetAway' : 'jet',
        name: gone ? 'Fighter jet stand (jet ' + gone + ')' : 'Fighter jet',
        x: stand.x, z: stand.z, lane: stand.lane, around: stand.around, approach: { x: field.x, z: field.z } });
    }
    var at = RC.weapons && RC.weapons.stand('launcher');
    if (!at || RC.weapons.carried('launcher')) return list;
    return [{ id: 'launcher', name: 'Launcher', kind: 'launcher',
      x: at.x, z: at.z }].concat(list);
  }

  /* null while it can be boarded there; also when a friend flies it */
  function jetGone() {
    var c = RC.flight && RC.flight.crafts().find(function (craft) { return craft.mesh.userData.jet; });
    if (!c) return null;
    if (c.burnt) return 'wrecked';
    var at = c.mesh.position;
    return Math.hypot(at.x - c.home.x, at.z - c.home.z) > 8 || at.y - c.home.y > 3 ? 'away' : null;
  }

  /* Small line symbols in a 16-unit square, shared with the trip planner. */
  var symbols = {
    garage: ['#75e7dc', 'M2 13V6L8 2L14 6V13M5 13V8H11V13M5 11H11'],
    dealer: ['#75e7dc', 'M2 11V8L4 7L6 4H11L13 7L14 8V11ZM4 11V13M12 11V13M4 7H12'],
    hospital: ['#ff9191', 'M4 3V13M12 3V13M4 8H12'],
    medical: ['#ff9191', 'M6 2H10V6H14V10H10V14H6V10H2V6H6Z'],
    rail: ['#ceafff', 'M4 11V3H12V11ZM4 8H12M6 11L3 14M10 11L13 14'],
    airport: ['#ceafff', 'M8 2V13M2 9L8 5L14 9M5 14L8 12L11 14'],
    jet: ['#ffd23c', 'M8 1L10 7L15 11L10 11L11 15L8 13L5 15L6 11L1 11L6 7Z'],
    jetAway: ['#9aa7b4', 'M8 1L10 7L15 11L10 11L11 15L8 13L5 15L6 11L1 11L6 7Z'],
    shop: ['#ffbb84', 'M3 7V13H13V7M2 7L4 3H12L14 7ZM7 13V10H9V13'],
    cash: ['#ffbb84', 'M11 5H6Q3 5 5 8L10 8Q13 9 10 11H5M8 3V13'],
    bank: ['#ffbb84', 'M2 6L8 2L14 6ZM4 8V11M8 8V11M12 8V11M2 14H14'],
    bunker: ['#c3cf8f', 'M2 13V9Q8 1 14 9V13ZM6 13V9H10V13'],
    launcher: ['#ffb02e', 'M2 6H12V10H2ZM12 4L14 6V10L12 12M5 10V13H7V10'],
    home: ['#abeb93', 'M2 8L8 2L14 8M4 7V13H12V7M8 10V13'],
    house: ['#89bbff', 'M2 8L8 2L14 8M4 7V13H12V7M8 10V13']
  };
  var ink, overlay, badges = {};
  var launcher = null;        /* the caption over the map, also the planner's button */
  var occupied = [];

  function badge(kind) {
    if (badges[kind]) return badges[kind];
    var icon = document.createElement('canvas');
    icon.width = icon.height = 48;
    var ctx = icon.getContext('2d');
    ctx.scale(2, 2);
    ctx.fillStyle = symbols[kind][0];
    ctx.strokeStyle = '#071621';
    ctx.lineWidth = 2;
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(12, 12, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.translate(4, 4);
    ctx.stroke(new Path2D(symbols[kind][1]));
    return badges[kind] = icon;
  }

  function screenPoint(pos) {
    projected.set(pos.x, 0, pos.z).project(camera);
    if (projected.z > 1 || projected.z < -1) return null;
    return { x: Math.round((1 + projected.x) * lastW / 2),
      y: Math.round((1 - projected.y) * lastH / 2) };
  }

  function reserve(pos, radius) {
    var point = screenPoint(pos);
    if (point) occupied.push({ x: point.x, y: point.y, w: radius, h: radius });
  }

  function fits(x, y, w, h) {
    return x >= w && y >= h && x + w <= lastW && y + h <= lastH &&
      /* the little map is round */
      Math.hypot(x - lastW / 2, y - lastH / 2) + Math.min(w, h) <= lastW / 2 &&
      !occupied.some(function (r) {
        return Math.abs(x - r.x) < w + r.w && Math.abs(y - r.y) < h + r.h;
      });
  }

  function distanceLabel(p) {
    var d = Math.hypot(p.x - dart.position.x, p.z - dart.position.z);
    return d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(1) + ' km';
  }

  function mark(ctx, x, y, angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle || 0);
    ctx.beginPath();
    if (angle == null) ctx.arc(0, 0, 7, 0, Math.PI * 2);
    else {
      ctx.moveTo(8, 0);
      ctx.lineTo(-6, -6);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-6, 6);
      ctx.closePath();
    }
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#160c23';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ff1675';
    ctx.fill();
    ctx.restore();
  }

  function compactTitle(place) {
    if (!launcher) return;
    var target = RC.missionGuide.guided().state.target;
    var title = target ? '◆ ' + distanceLabel(target) : 'Map';      /* the N is on the rim: it is north */
    if (place) title += ' · ' + place;
    if (launcher.textContent !== title) launcher.textContent = title;
    /* in the colour of the marker it measures to */
    launcher.style.color = target ? target.mission ? '#b388ff' : '#ff99ca' : '';
    launcher.style.fontSize = target || place ? '11px' : '';
  }

  function compactPin(center, heading) {
    var t = RC.satnav.state.target;
    if (!t) return;
    var p = screenPoint(t), x = p && p.x, y = p && p.y, angle;
    if (!p || Math.hypot(x - lastW / 2, y - lastH / 2) > lastW / 2 - 10 || !fits(x, y, 8, 8)) {
      var dx = t.x - center.x, dz = t.z - center.z;
      angle = Math.atan2(dz, dx) + heading;
      var u = Math.cos(angle), v = Math.sin(angle);
      var k = lastW / 2 - 10;
      x = lastW / 2 + k * u;
      y = lastH / 2 + k * v;
    }
    occupied.push({ x: x, y: y, w: 10, h: 10 });
    mark(ink, x, y, angle);
  }

  var beacon = null;           /* where the mission's beacon was put this frame */

  /* the friends of a LAN game, laid out for one of the two maps */
  function friendMarks(map) {
    var friends = RC.lanWorld && RC.lanWorld.friends ? RC.lanWorld.friends() : [];
    return friends.length ? RC.minimapFriends.layout(friends, map) : [];
  }

  /* The places, their names, the mission's ring and the friends, on the
     trip planner's map. `symbols` { x, y } are the caller's to draw: each is
     moved off the places' badges, and the names keep off it.
     -> what can be tapped: { x, y, place, label } */
  function streetPlaces(ctx, view, symbols) {
    var t = RC.satnav.state.target, hits = [];
    var mission = missionMarker();
    if (markerIsActive(mission)) {
      var goal = view.project(mission);
      ctx.beginPath();
      ctx.arc(goal.x, goal.y, 13, 0, Math.PI * 2);
      ctx.strokeStyle = '#b388ff';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    var me = RC.satnavPosition.state();
    var player = view.project(me.pos);
    var boxes = [{ x: player.x, y: player.y, w: 13, h: 14 }];
    /* the coordinate label keeps its corner; the map's own labels move */
    var here = RC.satnavPosition && RC.satnavPosition.here();
    var coordBox = here && RC.satnavPosition.rect(ctx, view, here);
    if (coordBox) boxes.push(coordBox);
    function free(x, y, w, h) {
      return x >= w && y >= h && x + w < view.width - 56 && y + h < view.height &&
        !(x - w < 105 && y + h > view.height - 37) &&
        !boxes.some(function (b) { return Math.abs(x - b.x) < w + b.w && Math.abs(y - b.y) < h + b.h; });
    }
    if (t) {
      var pin = view.project(t);
      boxes.push({ x: pin.x, y: pin.y, w: 11, h: 11 });
    }
    destinations().forEach(function (place) {
      if (t && t.id === place.id) return;
      var p = view.project(place);
      /* he starts right beside the launcher: not under his own arrow */
      if (place.id === 'launcher' && !free(p.x, p.y, 11, 11)) p = { x: p.x + 24, y: p.y - 24 };
      if (!free(p.x, p.y, 11, 11)) return;
      ctx.drawImage(badge(place.kind), p.x - 11, p.y - 11, 22, 22);
      p.place = place;
      p.w = p.h = 11;
      boxes.push(p);
      hits.push(p);
    });
    (symbols || []).forEach(function (s) {
      /* where it is, else right beside what is already there */
      [[0, 0], [0, -25], [25, 0], [-25, 0], [0, 25]].some(function (offset) {
        var x = s.x + offset[0], y = s.y + offset[1];
        if (!free(x, y, 12, 12)) return false;
        s.x = x;
        s.y = y;
        return true;
      });
      boxes.push({ x: s.x, y: s.y, w: 12, h: 12 });
    });
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    hits.forEach(function (p) {
      var w = Math.ceil(ctx.measureText(p.place.name).width / 2) + 4;
      [[w + 14, 0], [-w - 14, 0], [0, 25], [0, -25]].some(function (offset) {
        var x = p.x + offset[0], y = p.y + offset[1];
        if (!free(x, y, w, 9)) return false;
        boxes.push({ x: x, y: y, w: w, h: 9 });
        ctx.fillStyle = '#091629';
        ctx.fillRect(x - w, y - 9, w * 2, 18);
        ctx.fillStyle = 'white';
        ctx.fillText(p.place.name, x, y);
        p.label = { x: x, y: y, w: w };
        return true;
      });
    });
    RC.minimapFriends.draw(ctx, friendMarks({ width: view.width, height: view.height, r: 9,
      project: view.project, taken: [{ x: player.x, y: player.y, w: 12 }] }));
    /* his signed X/Z, named so it never reads as the selected point */
    if (RC.satnavPosition) RC.satnavPosition.draw(ctx, view, here);
    return hits;
  }

  // Project the same road width used by the map meshes. Cache the visible
  // polygons for this draw so every candidate label shares the work.
  function labelSurfaces(center) {
    var surfaces = [];
    segments.forEach(function (seg) {
      var reach = 520;
      if (Math.min(seg.a.x, seg.b.x) > center.x + reach ||
          Math.max(seg.a.x, seg.b.x) < center.x - reach ||
          Math.min(seg.a.z, seg.b.z) > center.z + reach ||
          Math.max(seg.a.z, seg.b.z) < center.z - reach) return;
      (seg.arc ? arcChords(seg) : [seg]).forEach(function (ch) {
        var a = ch.a, b = ch.b;
        var dx = b.x - a.x, dz = b.z - a.z;
        var width = (ROAD_W[seg.kind] || 5) / (2 * (Math.hypot(dx, dz) || 1));
        var nx = -dz * width, nz = dx * width;
        var quad = [
          screenPoint({ x: a.x + nx, z: a.z + nz }),
          screenPoint({ x: a.x - nx, z: a.z - nz }),
          screenPoint({ x: b.x - nx, z: b.z - nz }),
          screenPoint({ x: b.x + nx, z: b.z + nz })
        ];
        if (quad.every(Boolean)) surfaces.push({ points: quad, pad: 1 });
      });
    });
    [RC.satnav.state, RC.satnav.mission.state].forEach(function (nav) {
      if (nav.status !== 'driving' || !nav.route) return;
      var prev = null;
      nav.route.points.forEach(function (point) {
        var next = screenPoint(point);
        if (prev && next) surfaces.push({ points: [prev, next], pad: 8 });
        prev = next;
      });
      var goal = nav.target && screenPoint(nav.target);
      if (goal && prev && nav.route.gap > 1) {
        surfaces.push({ points: [prev, goal], pad: 8 });
      }
    });
    return surfaces;
  }

  function coversLabel(surface, x, y, w, h) {
    var points = surface.points;
    w += surface.pad;
    h += surface.pad;
    function separated(nx, ny) {
      var extent = Math.abs(nx) * w + Math.abs(ny) * h;
      return points.every(function (p) {
        return (p.x - x) * nx + (p.y - y) * ny > extent;
      }) || points.every(function (p) {
        return (p.x - x) * nx + (p.y - y) * ny < -extent;
      });
    }
    return !separated(1, 0) && !separated(0, 1) && !points.some(function (p, i) {
      var q = points[(i + 1) % points.length];
      return separated(q.y - p.y, p.x - q.x);
    });
  }

  /* north on the rim, since the map turns with the view */
  function northMark(heading) {
    var r = lastW / 2 - 9;
    var x = lastW / 2 + r * Math.sin(heading);
    var y = lastH / 2 - r * Math.cos(heading);
    ink.save();
    ink.font = 'bold 11px sans-serif';
    ink.textAlign = 'center';
    ink.textBaseline = 'middle';
    ink.lineWidth = 3;
    ink.strokeStyle = '#06121a';
    ink.strokeText('N', x, y);
    ink.fillStyle = '#ffffff';
    ink.fillText('N', x, y);
    ink.restore();
    occupied.push({ x: x, y: y, w: 6, h: 6 });
  }

  function drawPlaces(center, heading) {
    ink.clearRect(0, 0, lastW, lastH);
    /* under the route and the pins */
    RC.policeRadar.draw(ink, screenPoint);
    RC.satnavUI.drawMini(ink, screenPoint, lastW, lastH);
    // The player dart and mission beacon are in the WebGL layer below.
    ink.save();
    ink.globalCompositeOperation = 'destination-out';
    function reveal(pos, radius) {
      var at = screenPoint(pos);
      if (!at) return;
      ink.beginPath();
      ink.arc(at.x, at.y, radius, 0, Math.PI * 2);
      ink.fill();
    }
    reveal(center, Math.max(7, lastH * 0.06));
    if (markerGroup.visible) reveal(markerGroup.position, 7);
    ink.restore();
    var before = occupied.length;
    northMark(heading);
    compactPin(center, heading);
    var small = lastH < 120;
    /* placed before the pins so those keep off them, drawn over everything */
    var me = screenPoint(center), taken = occupied.slice(before);
    if (beacon) taken.push(beacon);
    if (me) taken.push({ x: me.x, y: me.y, w: Math.max(7, lastH * 0.065) });
    /* the health figure sits on the bottom of the rim (satnav-health.js) */
    taken.push({ x: lastW / 2, y: lastH, w: 18 });
    var friends = friendMarks({ width: lastW, height: lastH, round: true, r: small ? 6 : 7,
      center: center, heading: heading, project: screenPoint, taken: taken });
    friends.forEach(function (f) { occupied.push({ x: f.x, y: f.y, w: f.r, h: f.r }); });
    var radius = small ? 8 : 10, pins = [];
    destinations().forEach(function (p) {
      if (RC.satnav.state.status === 'driving' && RC.satnav.state.target.id === p.id) return;
      var point = screenPoint(p);
      if (!point || point.x < 0 || point.y < 0 || point.x > lastW || point.y > lastH) return;
      point.place = p;
      point.distance = Math.hypot(p.x - center.x, p.z - center.z);
      if (point.distance <= (small ? 150 : 250)) pins.push(point);
    });
    pins.sort(function (a, b) { return a.distance - b.distance; });
    var shown = [];
    pins.forEach(function (p) {
      if (p.place.id === 'launcher' && !fits(p.x, p.y, radius, radius)) {
        p.x += radius * 2.2;
        p.y -= radius * 2.2;
      }
      if (!fits(p.x, p.y, radius, radius)) return;
      occupied.push({ x: p.x, y: p.y, w: radius, h: radius });
      ink.drawImage(badge(p.place.kind), p.x - radius, p.y - radius, radius * 2, radius * 2);
      shown.push(p);
    });
    var surfaces = shown.length ? labelSurfaces(center) : [];
    ink.font = 'bold ' + (small ? 10 : 12) + 'px sans-serif';
    ink.textBaseline = 'middle';
    ink.textAlign = 'center';
    var callout = null;
    shown.slice(0, small ? 1 : 3).forEach(function (p) {
      var name = p.place.name;
      var w = Math.ceil(ink.measureText(name).width / 2) + 4;
      var dx = w + radius + 3, dy = radius + 10;
      /* If the pin is close to an edge, slide the label along that
         edge before dropping it. Leave the mission and car markings clear. */
      var slide = Math.max(w, Math.min(lastW - w, p.x)) - p.x;
      var choices = [[dx, 0], [-dx, 0], [slide, -dy], [slide, dy],
        [dx, -dy], [-dx, -dy], [dx, dy], [-dx, dy]];
      if (small) choices.push([w - p.x, -dy], [lastW - w - p.x, -dy]);
      var placed = choices.some(function (offset) {
        var x = p.x + offset[0], y = p.y + offset[1];
        if (!fits(x, y, w, 8) || surfaces.some(function (surface) {
          return coversLabel(surface, x, y, w, 8);
        })) return false;
        occupied.push({ x: x, y: y, w: w, h: 8 });
        ink.fillStyle = '#081521ed';
        ink.fillRect(x - w, y - 8, 2 * w, 16);
        ink.fillStyle = '#fff';
        ink.fillText(name, x, y);
        return true;
      });
      if (!placed && !callout) callout = name;
    });
    // The title is outside the map canvas. It can name the nearest
    // unlabelled pin without covering a road or displacing the pin.
    compactTitle(callout);
    RC.minimapFriends.draw(ink, friends);
    /* last: the objective is never under a pin or a name */
    RC.missionGuide.draw(ink, screenPoint, lastW, lastH, true);
  }

  /* ---------- public API ---------- */

  function resize() {
    if (!renderer || !canvas) return;
    var w = canvas.clientWidth || 284;
    var h = canvas.clientHeight || 200;
    lastW = canvas.clientWidth;
    lastH = canvas.clientHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    overlay.width = w * 2;
    overlay.height = h * 2;
    ink.scale(2, 2);
    overlay.style.left = canvas.offsetLeft + 'px';
    overlay.style.top = canvas.offsetTop + 'px';
    overlay.style.width = w + 'px';
    overlay.style.height = h + 'px';
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }

  function build(panel) {
    if (renderer) return true;
    if (typeof document === 'undefined' || !panel) return false;
    canvas = document.createElement('canvas');
    canvas.className = 'minimap-canvas';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '3D road minimap');
    panel.appendChild(canvas);
    edgeDot = document.createElement('div');
    edgeDot.className = 'minimap-target';
    edgeDot.hidden = true;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    } catch (e) {
      renderer = null;
    }
    if (!renderer) {
      panel.removeChild(canvas);
      canvas = null;
      return false;
    }
    renderer.setClearColor(SKY_COLOR, 1);
    scene = new THREE.Scene();
    scene.fog = new THREE.Fog(SKY_COLOR, 300, 1500);
    camera = new THREE.PerspectiveCamera(55, 1, 5, 2500);
    lookTarget = new THREE.Vector3();
    projected = new THREE.Vector3();
    panel.appendChild(edgeDot);
    /* labels and signs are drawn over the 3D picture */
    overlay = document.createElement('canvas');
    overlay.style.cssText = 'position:absolute;pointer-events:none;border-radius:6px';
    panel.insertBefore(overlay, edgeDot);
    ink = overlay.getContext('2d');
    buildStatics();
    launcher = panel.querySelector('.minimap-title');
    window.addEventListener('resize', function () { fit(); resize(); });
    fit();
    resize();
    return true;
  }

  /* A small map in its corner; a tap on it opens the trip planner
     (js/satnav-ui.js), which is the one large map. */
  function fit() {
    var panel = canvas.parentNode;
    var phone = window.innerWidth < 761 || window.innerHeight <= 500;
    var w = phone ? (window.innerWidth < 360 ? 72 : 86) : 150;
    canvas.style.width = canvas.style.height = w + 'px';
    panel.style.boxSizing = 'border-box';
    panel.style.width = w + (phone ? 22 : 34) + 'px';
  }

  /* The target always shows: as the beacon while it is in view, else as a
     dot on the map's edge on the side where it lies. */
  function placeMarker(m, st, heading) {
    var w = canvas.clientWidth;
    var h = canvas.clientHeight;
    markerGroup.position.set(m.x, 0, m.z);
    var away = camera.position.distanceTo(markerGroup.position);
    markerGroup.scale.setScalar(Math.max(1, away / 70 * Math.max(1, 130 / Math.max(1, h))));
    camera.updateMatrixWorld();
    projected.set(m.x, 0, m.z).applyMatrix4(camera.matrixWorldInverse);
    var ahead = projected.z < -camera.near;
    projected.set(m.x, 0, m.z).project(camera);
    var tx = (projected.x + 1) / 2 * w;
    var ty = (1 - projected.y) / 2 * h;
    var pad = 8;
    var rim = w / 2 - pad;
    var seen = ahead && Math.hypot(tx - w / 2, ty - h / 2) < rim;
    markerGroup.visible = seen;
    edgeDot.hidden = seen;
    if (seen) {
      occupied.push({ x: tx, y: ty - 6, w: 10, h: 17 });
      return;
    }
    projected.set(st.pos.x, 0, st.pos.z).project(camera);
    var cx = (projected.x + 1) / 2 * w;
    var cy = (1 - projected.y) / 2 * h;
    var dx = tx - cx;
    var dy = ty - cy;
    if (!ahead) {
      var ox = m.x - st.pos.x;
      var oz = m.z - st.pos.z;
      dx = ox * Math.cos(heading) - oz * Math.sin(heading);
      dy = ox * Math.sin(heading) + oz * Math.cos(heading);
    }
    /* out from him to the round edge */
    var ox0 = cx - w / 2, oy0 = cy - h / 2, far = dx * dx + dy * dy;
    var along = ox0 * dx + oy0 * dy;
    var k = far ? (Math.sqrt(Math.max(0, along * along - far * (ox0 * ox0 + oy0 * oy0 - rim * rim))) - along) / far : 0;
    occupied.push({ x: cx + dx * k, y: cy + dy * k, w: 8, h: 8 });
    edgeDot.style.left = (canvas.offsetLeft + cx + dx * k) + 'px';
    edgeDot.style.top = (canvas.offsetTop + cy + dy * k) + 'px';
  }

  function update(carState, force) {
    if (!renderer || !camera) return false;
    var st = carState;
    if (RC.player && RC.player.state && RC.player.state.mode === 'foot') st = RC.player.state;
    if (!st || !st.pos) return false;
    var now = performance.now();
    if (!force && now - lastRender < RENDER_MS) return false;
    var dt = Math.min(0.1, Math.max(0.001, (now - lastRender) / 1000));
    lastRender = now;
    if (canvas.clientWidth !== lastW || canvas.clientHeight !== lastH) resize();
    if (!roadsBuilt) buildRoads();
    var heading = st.heading || 0;
    var turn = viewHeading(heading);
    updateCamera(st.pos, turn, dt);
    /* The dart is a map marker, not a scale model: keep it readable at
       both zooms (bigger when the camera is far). */
    var camDist = Math.hypot(FAR.dist + (NEAR.dist - FAR.dist) * zoom, FAR.height + (NEAR.height - FAR.height) * zoom);
    var dartScale = camDist * 0.03 * Math.max(1, 130 / Math.max(1, canvas.clientHeight));
    dart.position.set(st.pos.x, 0.5, st.pos.z);
    dart.rotation.y = heading;
    dart.scale.setScalar(dartScale);
    dartBack.position.set(st.pos.x, 0.4, st.pos.z);
    dartBack.rotation.y = heading;
    dartBack.scale.setScalar(dartScale);
    occupied.length = 0;
    updateBlips(st.pos, dartScale * 0.55, turn);
    var m = missionMarker();
    var show = m && markerIsActive(m);
    beacon = null;
    if (show) {
      placeMarker(m, st, turn);
      beacon = occupied[occupied.length - 1];
    } else { markerGroup.visible = false; edgeDot.hidden = true; }
    renderer.render(scene, camera);
    reserve(st.pos, Math.max(10, lastH * 0.065));
    drawPlaces(st.pos, turn);
    return true;
  }

  function active() {
    return !!renderer;
  }

  function density() {
    return lastDensity;
  }

  function zoomLevel() {
    return zoom;
  }

  return {
    build: build,
    update: update,
    active: active,
    density: density,
    zoom: zoomLevel,
    destinations: destinations,
    streetPlaces: streetPlaces,
    badge: badge,
    blips: vehicleBlips,
    heading: viewHeading
  };
})();
