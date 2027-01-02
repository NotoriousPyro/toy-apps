/* Real Car — js/traffic.js: ambient AI vehicles on the road graph.
 *
 * RC.traffic = { init(scene), update(dt), reset(), vehicles,
 * spawnEmergency(type) } — the interface app.js already calls (init at
 * boot, reset() on round start, update(dt) in the play/menu/passed/
 * busted states); spawnEmergency is the dispatch module's request
 * spawn (see the emergency-vehicle notes below).
 *
 * Vehicles are built from RC.models.vehicles geometry (sedan(color),
 * van, ambulance, firetruck; a plain box fallback if the models are not
 * loaded). Spawn points, vehicle types and target densities come from
 * RC.data.routes (spawns per area, densities {city, country, highway});
 * per that data no cruisers spawn here — police vehicles are the police
 * module's job. Highway spawns are H2/H4 inside the playable extent;
 * southbound cars wait at the H5 barrier until out of view.
 * Far-from-player vehicles are
 * recycled so the population stays near the action — except a
 * dispatched unit with its siren on, which is never far-recycled
 * mid-response and stays until the dispatch module releases it.
 * Spawns stay out of sight: a candidate point within the minimum
 * distance of the viewer or inside the active camera's frustum is
 * skipped (dispatch spawns use a smaller minimum so a called unit is
 * not delayed), so a vehicle never appears in plain view.
 *
 * Behavior:
 * - Follows the RC.world road graph edge by edge. Straight edges are
 *   driven as segments; one-way ramp edges are driven as the semicircle
 *   arcs the road builder draws (circumcircle through the chain nodes,
 *   sampled), so ramp traffic curves instead of cutting the chord.
 * - Keeps right: lane center offset +1.75 m from the centerline on the
 *   right-hand side of travel, centred on single-lane ramps.
 * - Obeys lights: approaching a signalized node, RC.world.lightState(
 *   nodeId, dir) is queried with the travel direction; red (and yellow
 *   when far enough to stop) holds the vehicle at the stop line, green
 *   lets it through at reduced speed.
 * - Never drives through the player: vehicles slow for the player car
 *   ahead in their lane and hard-stop inside 5.5 m; they also keep
 *   distance from each other.
 * - Brakes for a person on the road ahead in or beside its lane, and
 *   drives on once they are clear; only one who steps out too late for
 *   it to stop is hit (RC.pedestrians knocks them down).
 * - Steers round burnt wrecks and people lying on the road: ordinary
 *   traffic takes the right side when the road has room and the corridor
 *   is clear, else the oncoming lane when its scan is clear, else waits
 *   behind for a gap.
 * - Collision course: any vehicle whose projected path
 *   meets the player's within 3 s — including oncoming — swerves toward
 *   the right edge of its road (never off it) or stops when the course
 *   is imminent or there is no room to swerve. Normal oncoming passing
 *   in the other lane is untouched.
 * - Presence varies per road: spawn points and turn
 *   choices weigh arterials higher and carry a seeded per-road factor,
 *   so main roads are busier and some side streets sit empty at times.
 *   The 18-20 total and the city/highway/country split are unchanged.
 * - Ambulance and firetruck spawn at round start from their pinned
 *   nodes and rejoin the ambient pool only occasionally (seeded gaps,
 *   counting within the total); emergency dispatch is a separate
 *   module's job. That module can request a unit on demand through
 *   spawnEmergency(type): the request spawn starts from the type's
 *   pinned base node like the round-start pair, bypasses the one-alive
 *   and cooldown gates (an emergency brings its own unit when none is
 *   free) and carries no ambient lifetime — the dispatch module owns
 *   the unit from there (siren, route, release).
 * - Headlights follow the day cycle: RC.daycycle.isNight() when that
 *   module is present; until it lands, the fallback is the dusk trigger:
 *   lamps on only at or below the dusk preset's sun intensity (0.85),
 *   read live from RC.core.sun.intensity — off in bright day (sun 2.2).
 *   Lamp emissive only — light cones belong to the vehicle models.
 * - Brake lights: taillights brighten (3x the model's base emissive) when
 *   a vehicle is slowing or held — red lights, queues, the player ahead —
 *   and dim when driving on or pulling away. Held includes creeping under
 *   0.5 m/s (a queued car inches at cm/s and is still on the brakes); a
 *   clear acceleration (pulling away) dims them again. The brake state is
 *   read from the vehicle's own physics (speed delta per frame), so it
 *   needs no new input; updateBrakeLights runs in the update loop after
 *   updateVehicle, which also covers the early returns that hold a
 *   stopped vehicle.
 * - Emergency vehicles (ambulance, firetruck) drive SILENT like normal
 *   traffic: no siren, no light bar flash, and they
 *   obey lights like any other vehicle. Siren and light bar run only
 *   when dispatched — the siren state comes solely from the dispatch
 *   module setting mesh.userData.sirenActive = true on the dispatched
 *   vehicle (no other source; until dispatch exists, no vehicle has an
 *   active siren). A siren-active vehicle has right of way at lights
 *   (on green it keeps its speed through a clear box; at red or yellow
 *   an ambulance or engine slows to a crawl and goes on once nothing
 *   comes) and same-lane traffic ahead of it yields (stops and pulls
 *   toward the edge) — both dormant until
 *   dispatch sets the flag. The yield is kept simple : on a
 *   narrow country road (8 m) the car ahead stops and pulls over about a
 *   meter toward the edge and the siren vehicle squeezes past close —
 *   the road leaves no more room (maker choice, stands in the goal).
 * - Hardware vehicle batching: on a real GPU (RC.core.weak === false)
 *   the packed vans' and sedans' body, wheels and contact shadow draw
 *   through one shared InstancedMesh per part across the fleet (sedan
 *   body-paint batches key by paint colour and lamp intensity). Only
 *   parts inside the drawing camera's frustum are batched, at render
 *   time; the rest keep their own culled draws. Each vehicle keeps its
 *   own meshes and they stay visible between frames — only inside the
 *   render call are batched parts hidden and the batches shown, so
 *   shots and scene walks are unchanged. Taillights and burnt-out
 *   vehicles keep their own draws. Weak mode never enters this path.
 * - Speeds per road class (calmed): city ~12 m/s, country
 *   ~18, highway ~24, ramps ~11, slower through intersections.
 *
 * Conventions: classic script, self-registers on window.RC, THREE
 * touched only inside function bodies, file:// safe, no external
 * assets, deterministic seeded randomness for spawn/route choices.
 */
window.RC = window.RC || {};
RC.traffic = (function () {
  'use strict';

  var LANE = 1.75;             /* lane center offset */
  var SPEEDS = { street: 12, arterial: 12, country: 18, highway: 24, ramp: 11, lane: 7 };
  var ACCEL = 6, DRY_BRAKE = 10, BRAKE = DRY_BRAKE;   /* less on a slick road */
  var RED_CREEP = 4, RED_BRAKE = 3;   /* a siren unit at a red: m/s, m/s² */
  var RED_LOOK = 2.5;                 /* s of cross traffic it looks ahead */
  var HOLD_YIELD_MARGIN = 0.5; /* m/s above the braking curve that marks a ram push */
  var YIELD_PAST = 10;         /* m a siren unit is past before a yielded car drives on */
  var HOLD_YIELD_GAP = 0.15;   /* m before the stop line where a yielded roll stops */
  var WHEEL_STEER_MAX = 0.6;    /* rad, front wheel steer cap (~34 deg) */
  var WHEEL_STEER_LERP = 8;     /* 1/s, steer easing toward the turn */
  var WHEEL_YAW_LP = 3;         /* 1/s, yaw-rate low-pass (~0.3 s window) */
  var WHEELBASE_DEFAULT = 2.6;  /* m, fallback when pivots are missing */
  var BODY_CLEAR = 1.9;      /* m beside a car's middle where it would touch somebody lying */
  var BODY_WAIT = 12;        /* s behind somebody lying before a car creeps on */
  var BODY_WAIT_JUNCTION = 4; /* the same at a junction, which others wait for */
  var TURN_LEAD = 6;         /* m down the new lane where a corner curve rejoins */
  var CORNER_LEAD = 7.5;    /* start ordinary turns earlier for a wider radius */
  var TURN_SPEED = 6;        /* m/s cap while a car corners through a node */
  var BARRIER_Z = 566;         /* stop short of the z=+/-570 barriers */
  var FAR_DESPAWN = 320;       /* recycle vehicles far from the player */
  var WRECK_FAR = 150;         /* m — dispose a retained wreck beyond this */
  var SIREN_RANGE = 70;
  var PALETTE = [0x4f86c6, 0xb8bcc0, 0x2e3438, 0x8c3a3a, 0x3f6b4f, 0xd9d4c7, 0x6a4f8c];
  /* every other car is a sedan; MIX counts through BODIES */
  var BODIES = ['sedan', 'hatch', 'coupe', 'estate'], MIX = [0, 1, 0, 2, 0, 3], spawned = 0;

  var scene = null;
  var vehicles = [];
  var wrecks = [];             /* burnt meshes kept as solid road obstacles */
  var graph = null, nodes = null, edges = null;
  var polylines = {};          /* "a|b" -> { pts, cum, len } oriented a->b */
  var incident = {};           /* nodeId -> [edge indexes] */
  var nodeWidth = {};
  var rngState = 20261227;
  var time = 0;
  var sirenType = null;
  var emergencyCooldown = { ambulance: 0, firetruck: 0 };
  var emergencyAmbientAt = { ambulance: 0, firetruck: 0 };
  /* Out-of-sight spawn rule: a vehicle may only appear where the viewer
     cannot see it — beyond a minimum distance and outside the active
     camera's frustum (tested as a sphere around the spot, so a body at
     the frustum edge still counts as visible). Dispatch spawns use a
     smaller minimum so a called unit is not delayed by a distant base.
     The viewer is the active camera (it defines what is visible), with
     the car position as fallback when no camera exists. Built lazily
     because THREE is only touched inside function bodies. */
  var MIN_SPAWN_DIST = 60;
  var MIN_SPAWN_DIST_DISPATCH = 20;
  /* A spawn never lands on the player's car either: on foot the camera
   * follows the player away from the car, so the out-of-sight rule
   * alone would let a new vehicle appear on top of the car that was
   * left behind, and the overlap would push it. Same 12 m the spot
   * check keeps from other traffic. */
  var MIN_SPAWN_DIST_CAR = 12;
  var VIEW_SPHERE_R = 4;
  var viewPos = null, viewFrustum = null, viewMatrix = null, viewSphere = null;
  /* Hardware vehicle batching state (see the block above init). */
  var vehicleBatches = {};   /* batch key -> { mesh, capacity, shown, warmed } */
  var vehicleEntries = [];   /* { v, kind, parts: [{ mesh, mat, visible, batched, paint }] } */
  var batchWrapInstalled = false;
  var batchFrustum = null, batchProjMatrix = null, batchSphere = null;
  var VAN_PART_NAME = /^(body|contact-shadow|wheel-(front|back)-(left|right))$/;
  var SEDAN_PART_NAME = /^(body|body-paint|contact-shadow|wheel-(front|back)-(left|right))$/;

  /* Physical road checks see active vehicles, retained wrecks and cars
     without a driver. Dead
     AI entries are ignored; a wreck stays solid after its AI is retired. */
  var standing = [];           /* cars without a driver, refreshed each update */
  function roadCount() { return vehicles.length + wrecks.length + standing.length; }
  function roadAt(i) {
    if (i < vehicles.length) return vehicles[i];
    i -= vehicles.length;
    return i < wrecks.length ? wrecks[i] : standing[i - wrecks.length];
  }
  /* People lying on the road, seen as something to drive round. */
  function lying() {
    return (RC.pedestrians && RC.pedestrians.lyingOnRoad &&
      RC.pedestrians.lyingOnRoad()) || [];
  }
  function roadDead(v) { return !v || (v.dead && !v.wreck); }

  function rand() {
    /* mulberry32 */
    rngState |= 0;
    rngState = (rngState + 0x6D2B79F5) | 0;
    var t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function hash01(str) {
    /* fnv1a -> [0,1): stable per id, independent of the rand() stream,
       so per-road factors survive any change in call order */
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) / 4294967296;
  }

  function roamWeight(e) {
    /* main roads busier + per-road variation: arterials
       weigh more — enough to outweigh the same-class retention below —
       and a seeded per-edge factor makes some side streets rarely
       chosen, so presence varies per road instead of uniform */
    var w = 1;
    if (e.class === 'arterial') w *= 3.5;
    w *= 0.25 + 1.5 * hash01('edge|' + e.a + '|' + e.b);
    return w;
  }

  function widthOf(cls) {
    var w = RC.roads && RC.roads.widths;
    return (w && w[cls]) || 12;
  }

  function edgeKey(a, b) { return a + '|' + b; }

  function angDiff(a) {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a <= -Math.PI) a += 2 * Math.PI;
    return a;
  }

  function circumcircle(A, M, B) {
    var d = 2 * (A.x * (M.z - B.z) + M.x * (B.z - A.z) + B.x * (A.z - M.z));
    if (Math.abs(d) < 1e-9) return null;
    var a2 = A.x * A.x + A.z * A.z, m2 = M.x * M.x + M.z * M.z, b2 = B.x * B.x + B.z * B.z;
    var ux = (a2 * (M.z - B.z) + m2 * (B.z - A.z) + b2 * (A.z - M.z)) / d;
    var uz = (a2 * (B.x - M.x) + m2 * (A.x - B.x) + b2 * (M.x - A.x)) / d;
    var r = Math.sqrt((A.x - ux) * (A.x - ux) + (A.z - uz) * (A.z - uz));
    if (!isFinite(r) || r < 0.001) return null;
    return { x: ux, z: uz, r: r };
  }

  function makePoly(pts) {
    var cum = [0], len = 0;
    for (var i = 1; i < pts.length; i++) {
      var dx = pts[i].x - pts[i - 1].x, dz = pts[i].z - pts[i - 1].z;
      len += Math.sqrt(dx * dx + dz * dz);
      cum.push(len);
    }
    return { pts: pts, cum: cum, len: len };
  }

  /* Graph prep: incidence, node widths, per-edge polylines (ramp edges
     get their arc sampled from the circumcircle through the chain). */
  function buildGraphData() {
    graph = (RC.world && RC.world.graph) || (RC.data && RC.data.graph);
    if (!graph || !graph.nodes || !graph.edges) { graph = null; return; }
    nodes = graph.nodes;
    edges = graph.edges;
    polylines = {};
    incident = {};
    nodeWidth = {};
    var i, e;
    for (i = 0; i < edges.length; i++) {
      e = edges[i];
      (incident[e.a] = incident[e.a] || []).push(i);
      (incident[e.b] = incident[e.b] || []).push(i);
      var w = widthOf(e.class);
      nodeWidth[e.a] = Math.max(nodeWidth[e.a] || 0, w);
      nodeWidth[e.b] = Math.max(nodeWidth[e.b] || 0, w);
      if (e.class !== 'ramp') {
        polylines[edgeKey(e.a, e.b)] = makePoly([
          { x: nodes[e.a].x, z: nodes[e.a].z },
          { x: nodes[e.b].x, z: nodes[e.b].z }
        ]);
      }
    }
    /* ramp chains: walks of one-way ramp edges from a non-ramp node */
    var used = {};
    for (i = 0; i < edges.length; i++) {
      e = edges[i];
      if (e.class !== 'ramp' || used[i]) continue;
      if (nodes[e.a] && nodes[e.a].class === 'ramp') continue;
      var chain = [e.a], cur = i, guard = 0;
      while (cur !== null && guard++ < 8) {
        used[cur] = true;
        var ce = edges[cur];
        chain.push(ce.b);
        var next = null;
        for (var k = 0; k < edges.length; k++) {
          if (edges[k].class === 'ramp' && !used[k] && edges[k].a === ce.b) { next = k; break; }
        }
        cur = next;
        if (cur !== null && nodes[edges[cur].b] && nodes[edges[cur].b].class !== 'ramp') {
          used[cur] = true;
          chain.push(edges[cur].b);
          cur = null;
        }
      }
      if (chain.length < 3) {
        /* stray ramp edge: straight fallback */
        var se = edges[i];
        polylines[edgeKey(se.a, se.b)] = makePoly([
          { x: nodes[se.a].x, z: nodes[se.a].z },
          { x: nodes[se.b].x, z: nodes[se.b].z }
        ]);
        continue;
      }
      var A = nodes[chain[0]], B = nodes[chain[chain.length - 1]];
      var M = nodes[chain[1]], bestD = -1;
      for (var m = 1; m < chain.length - 1; m++) {
        var P = nodes[chain[m]];
        var dx = B.x - A.x, dz = B.z - A.z;
        var l = Math.sqrt(dx * dx + dz * dz) || 1;
        var dd = Math.abs((P.x - A.x) * dz - (P.z - A.z) * dx) / l;
        if (dd > bestD) { bestD = dd; M = P; }
      }
      var circle = circumcircle(A, M, B);
      if (!circle) continue;
      var thA = Math.atan2(A.z - circle.z, A.x - circle.x);
      var thM = Math.atan2(M.z - circle.z, M.x - circle.x);
      var thB = Math.atan2(B.z - circle.z, B.x - circle.x);
      var sweep = angDiff(thM - thA) + angDiff(thB - thM);
      var path = RC.roads.rampPath(circle, thA, sweep);
      var step = path.len / (chain.length - 1);
      for (var c = 0; c + 1 < chain.length; c++) {
        polylines[edgeKey(chain[c], chain[c + 1])] = {
          circle: path, start: step * c, len: step
        };
      }
    }
  }

  function samplePoly(poly, d) {
    if (d < 0) d = 0;
    if (d > poly.len) d = poly.len;
    if (poly.circle) return RC.roads.sampleRamp(poly.circle, poly.start + d);
    var i = 0;
    while (i < poly.cum.length - 2 && poly.cum[i + 1] < d) i++;
    var segLen = poly.cum[i + 1] - poly.cum[i];
    var f = segLen > 0 ? (d - poly.cum[i]) / segLen : 0;
    var a = poly.pts[i], b = poly.pts[i + 1];
    var dx = b.x - a.x, dz = b.z - a.z;
    var l = Math.sqrt(dx * dx + dz * dz) || 1;
    return {
      x: a.x + dx * f, z: a.z + dz * f,
      fx: dx / l, fz: dz / l
    };
  }

  /* Nearest distance-along on a polyline to a world point, expressed as
     progress in the travel direction, plus the off-edge distance.
     Coarse scan, then refine. */
  function projectOnPoly(poly, x, z, dir) {
    var bestD = 0, bestDist = Infinity;
    var step = Math.max(1, poly.len / 48);
    for (var d = 0; d <= poly.len; d += step) {
      var s = samplePoly(poly, d);
      var dx = s.x - x, dz = s.z - z;
      var dist = dx * dx + dz * dz;
      if (dist < bestDist) { bestDist = dist; bestD = d; }
    }
    var lo = Math.max(0, bestD - step), hi = Math.min(poly.len, bestD + step);
    for (var d2 = lo; d2 <= hi; d2 += step / 8) {
      var s2 = samplePoly(poly, d2);
      var dx2 = s2.x - x, dz2 = s2.z - z;
      var dist2 = dx2 * dx2 + dz2 * dz2;
      if (dist2 < bestDist) { bestDist = dist2; bestD = d2; }
    }
    return { d: dir > 0 ? bestD : poly.len - bestD, dist: Math.sqrt(bestDist) };
  }

  function dirLetter(fx, fz) {
    if (Math.abs(fx) >= Math.abs(fz)) return fx > 0 ? 'e' : 'w';
    return fz > 0 ? 's' : 'n';
  }

  function buildMesh(type, colour) {
    var V = RC.models && RC.models.vehicles;
    if (V) {
      if (type === 'van' && typeof V.van === 'function') return V.van();
      if (type === 'ambulance' && typeof V.ambulance === 'function') return V.ambulance();
      if (type === 'firetruck' && typeof V.firetruck === 'function') return V.firetruck();
      if (type === 'cruiser' && typeof V.cruiser === 'function') return V.cruiser();
      if (typeof V.sedan === 'function') {
        if (colour == null) {
          colour = Math.floor(rand() * PALETTE.length) % PALETTE.length;
          colour += PALETTE.length * MIX[spawned++ % MIX.length];
        }
        var make = V[BODIES[Math.floor(colour / PALETTE.length)]] || V.sedan;
        var sedan = make(PALETTE[colour % PALETTE.length] || PALETTE[0]);
        sedan.userData.colour = colour;
        return sedan;
      }
    }
    /* fallback body if the model file is not loaded */
    var g = new THREE.Group();
    var body = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.7, 4.4),
      new THREE.MeshLambertMaterial({ color: 0x3a6ea8 })
    );
    body.position.y = 0.7;
    body.castShadow = true;
    g.add(body);
    return g;
  }

  function travelDir(v, sample) {
    /* unit travel direction at the current position */
    return { x: sample.fx * v.dir, z: sample.fz * v.dir };
  }

  function placeVehicle(v) {
    if (v.turn) return placeTurn(v);
    var key = edgeKey(v.edge.a, v.edge.b);
    var poly = polylines[key];
    if (!poly) return null;
    var d = v.dir > 0 ? v.progress : poly.len - v.progress;
    var s = samplePoly(poly, d);
    var f = travelDir(v, s);
    /* right of travel = (-fz, fx); lane center on the right, plus the
       avoidance swerve (0 when no collision course) */
    var rx = -f.z, rz = f.x;
    /* One-way ramps have a single lane centred on the arc. */
    var off = (poly.circle ? 0 : LANE) + (v.swerve || 0);
    v.x = s.x + rx * off;
    v.z = s.z + rz * off;
    v.fx = f.x; v.fz = f.z;
    v.mesh.position.set(v.x, 0, v.z);
    /* the ram knock's little turn, eased by car.js on the public
       v.knockYaw field (0 when no knock is active) */
    v.mesh.rotation.y = Math.atan2(-f.x, -f.z) + (v.knockYaw || 0) - (v.steerYaw || 0);
    settle(v);
    /* tyre spray on a wet road, throttled per car */
    if (RC.wetRoads && v.speed > 3) {
      v.sprayT = (v.sprayT || 0) - 1;
      if (v.sprayT <= 0) {
        v.sprayT = 6;
        RC.wetRoads.spray(v.x, v.mesh.position.y, v.z, Math.abs(v.speed), v.mesh.rotation.y);
      }
    }
    return s;
  }

  /* A steered car stands where its body is, not where its driver means to
     be; otherwise it rides the surface under its wheels. */
  function settle(v) {
    if (v.asMeant) return;
    if (v.body && RC.trafficSteering.drives(v)) RC.trafficSteering.pose(v);
    else if (RC.trafficGround) RC.trafficGround.apply(v);
  }

  /* Where the driver means to be, `ahead` metres further on: the lane or the
     corner curve, with whatever dodge is under way. */
  function corridor(v, ahead) {
    var turn = v.turn, u = turn && turn.u, progress = v.progress;
    var x = v.x, z = v.z, fx = v.fx, fz = v.fz, past = 0;
    v.asMeant = true;
    if (turn) {
      turn.u = u + ahead / turn.len;
      if (turn.u > 1) {
        v.progress = v.turnLead + (turn.u - 1) * turn.len;
        v.turn = null;
      }
    } else v.progress += ahead;
    if (!v.turn) {
      var poly = polylines[edgeKey(v.edge.a, v.edge.b)];
      past = Math.max(0, v.progress - poly.len);
    }
    placeVehicle(v);
    var at = { x: v.x + v.fx * past, z: v.z + v.fz * past,
      h: v.mesh.rotation.y - (v.knockYaw || 0) };
    v.turn = turn;
    if (turn) turn.u = u;
    v.progress = progress;
    v.x = x; v.z = z; v.fx = fx; v.fz = fz;
    v.asMeant = false;
    return at;
  }

  /* Steer the car a frame on, and take how far it has really got along its
     way from where that leaves it. */
  function steer(v, dt) {
    var steering = RC.trafficSteering;
    if (!steering || v.dead || !polylines[edgeKey(v.edge.a, v.edge.b)]) return;
    var had = v.body;
    steering.drive(v, dt, function (ahead) { return corridor(v, ahead); });
    if (!v.body) { if (had) placeVehicle(v); return; }
    if (had && v.speed > 0) {
      var at = corridor(v, 0);
      var behind = (at.x - v.body.x) * -Math.sin(at.h) + (at.z - v.body.z) * -Math.cos(at.h);
      var back = behind * Math.min(1, dt * 5);
      if (v.turn) v.turn.u = Math.max(0, v.turn.u - back / v.turn.len);
      else v.progress = Math.max(0, v.progress - back);
    }
    steering.pose(v);
  }

  /* Pursuit and dispatch can re-aim mid-turn. Keep their shorter
     quadratic joins, including the original entry and exit distances. */
  function turnLead(v, nodeId) {
    /* Keep the lane handoff inside the 8 m city junction box. */
    if (nodes[nodeId].class !== 'city' || v.type === 'cruiser' ||
        v.mesh.userData.sirenActive) return TURN_LEAD;
    return CORNER_LEAD;
  }

  function placeTurn(v) {
    var t = v.turn;
    var u = t.u > 1 ? 1 : t.u;
    var x, z;
    if (t.radius) {
      /* Travel in metres along the entry, quarter circle and exit.
         The lane tangents form the local axes for either turn direction. */
      var d = u * t.len - t.entry;
      var angle = Math.max(0, Math.min(Math.PI / 2, d / t.radius));
      var sin = Math.sin(angle), cos = Math.cos(angle);
      var along = Math.min(0, d) - t.radius * (1 - sin);
      var across = t.radius * (1 - cos) + Math.max(0, d - t.radius * Math.PI / 2);
      x = t.p1x + along * t.inX + across * t.outX;
      z = t.p1z + along * t.inZ + across * t.outZ;
      v.fx = cos * t.inX + sin * t.outX;
      v.fz = cos * t.inZ + sin * t.outZ;
    } else {
      var iu = 1 - u;
      x = iu * iu * t.p0x + 2 * iu * u * t.p1x + u * u * t.p2x;
      z = iu * iu * t.p0z + 2 * iu * u * t.p1z + u * u * t.p2z;
      var tx = 2 * iu * (t.p1x - t.p0x) + 2 * u * (t.p2x - t.p1x);
      var tz = 2 * iu * (t.p1z - t.p0z) + 2 * u * (t.p2z - t.p1z);
      if (t.c1x !== undefined) {
        x = iu * iu * iu * t.p0x + 3 * iu * iu * u * t.c1x + 3 * iu * u * u * t.c2x + u * u * u * t.p2x;
        z = iu * iu * iu * t.p0z + 3 * iu * iu * u * t.c1z + 3 * iu * u * u * t.c2z + u * u * u * t.p2z;
        tx = iu * iu * (t.c1x - t.p0x) + 2 * iu * u * (t.c2x - t.c1x) + u * u * (t.p2x - t.c2x);
        tz = iu * iu * (t.c1z - t.p0z) + 2 * iu * u * (t.c2z - t.c1z) + u * u * (t.p2z - t.c2z);
      }
      var tl = Math.sqrt(tx * tx + tz * tz) || 1;
      v.fx = tx / tl; v.fz = tz / tl;
    }
    /* Blend lane changes, but keep the full displacement of a side hit and
       of a siren unit, which points its nose along it. */
    var sw = ((v.swerve || 0) - t.swerve) * (t.sideHit || dispatched(v) ? 1 : u);
    x += -v.fz * sw; z += v.fx * sw;
    v.x = x; v.z = z;
    v.mesh.position.set(x, 0, z);
    var rotY = Math.atan2(-v.fx, -v.fz);
    /* Re-blend a rebuilt curve's entry: ease the displayed heading from
       the pose heading onto the curve tangent (blend length is chosen
       when the curve is built). */
    if (t.h0 !== undefined && u < t.blendU) {
      var dh = rotY - t.h0;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      rotY = t.h0 + dh * (u / t.blendU);
    }
    v.mesh.rotation.y = rotY + (v.knockYaw || 0) - (v.steerYaw || 0);
    settle(v);
    return { x: x, z: z };
  }

  function startTurn(v, fromX, fromZ, fromH, travel) {
    var np = polylines[edgeKey(v.edge.a, v.edge.b)];
    if (np.len < 2) { placeVehicle(v); return; }
    /* rejoin point down the new lane, ahead of where the unit is now
       (at a node arrival the progress is only the frame's overflow) */
    var lead = Math.min(turnLead(v, v.dir > 0 ? v.edge.a : v.edge.b), np.len - 0.5);
    var save = v.progress;
    var body = v.body;
    v.body = null;
    var rejoin = Math.min(save + lead, np.len - 0.5);
    if (rejoin < save + 0.5) rejoin = Math.min(save + 0.5, np.len - 0.5);
    v.progress = rejoin;
    placeVehicle(v);
    var toX = v.x, toZ = v.z;
    var toH = Math.atan2(-v.fx, -v.fz);
    v.progress = save;
    v.body = body;
    /* control point where the old and new lane lines meet; near-parallel
       lines (a dead-end turnaround) bulge to the side instead */
    var d0x = -Math.sin(fromH), d0z = -Math.cos(fromH);
    var d2x = -Math.sin(toH), d2z = -Math.cos(toH);
    var cross = d0x * d2z - d0z * d2x;
    var p1x, p1z, a, fallback = false, cubic = false, c1x, c1z, c2x, c2z;
    var dot = d0x * d2x + d0z * d2z;
    if (Math.abs(cross) > 0.15) {
      a = ((toX - fromX) * d2z - (toZ - fromZ) * d2x) / cross;
      if (a < 0 || a > 40) {
        p1x = (fromX + toX) / 2; p1z = (fromZ + toZ) / 2;
        fallback = true;
      } else {
        p1x = fromX + d0x * a; p1z = fromZ + d0z * a;
      }
    } else {
      /* straight on: the middle; turning round: a loop ahead of the car */
      var ahead = dot < 0 ? TURN_LEAD : 0;
      p1x = (fromX + toX) / 2 + d0x * ahead;
      p1z = (fromZ + toZ) / 2 + d0z * ahead;
      fallback = true;
    }
    /* Round a square corner with the largest circle tangent to both
       lane segments. A frame of approach travel can make them unequal.
       Dispatched siren units take the arc too, and at a slightly wider
       angle: the quadratic join below turns much tighter at speed and
       snapped the heading when a mid-turn re-aim rebuilt it, and their
       arrival heading carries curve noise a strict perpendicular test
       rejects. Cruisers keep the quadratic (pursuit re-aims constantly,
       police.js domain). */
    var sirenUnit = !!(v.mesh && v.mesh.userData && v.mesh.userData.sirenActive) &&
      v.type !== 'cruiser';
    if (Math.abs(dot) < (sirenUnit ? 0.02 : 1e-6) && v.type !== 'cruiser') {
      var exit = (toX - p1x) * d2x + (toZ - p1z) * d2z;
      var radius = Math.min(a, exit);
      if (radius > 0.5 && a <= 40) {
        var arcLength = a + exit + radius * (Math.PI / 2 - 2);
        v.turn = { u: (travel || 0) / arcLength, len: arcLength,
          swerve: v.swerve || 0, slow: true, radius: radius, entry: a - radius,
          p1x: p1x, p1z: p1z, inX: d0x, inZ: d0z, outX: d2x, outZ: d2z };
        v.turnLead = rejoin;
        placeTurn(v);
        return;
      }
    }
    if (fallback && sirenUnit) {
      /* Fallback control points sit off the new lane line, so the curve
         arrives at an angle and snaps when it hands back to the lane.
         On the line instead, the exit tangent is the lane direction;
         the entry angle is eased by the heading blend below. */
      var fdx = toX - fromX, fdz = toZ - fromZ;
      var ct = Math.max(1, Math.min(40, Math.sqrt(fdx * fdx + fdz * fdz) * 0.5));
      p1x = toX - d2x * ct; p1z = toZ - d2z * ct;
      /* Leave along the heading the unit has and arrive along the lane:
         with one control point a U-turn starts off backwards, and the
         heading blend then slides the unit round sideways. */
      ct = Math.max(4, Math.min(12, ct));
      c1x = fromX + d0x * ct; c1z = fromZ + d0z * ct;
      c2x = toX - d2x * ct; c2z = toZ - d2z * ct;
      cubic = true;
    }
    /* curve length and tightest bend, sampled */
    var len = 0, px = fromX, pz = fromZ;
    var t0x = cubic ? d0x : p1x - fromX, t0z = cubic ? d0z : p1z - fromZ;
    var hTan0 = Math.atan2(-t0x, -t0z);   /* curve tangent heading at u = 0 */
    var ph = hTan0, minR = Infinity;
    var parts = cubic ? 24 : 12;
    for (var i = 1; i <= parts; i++) {
      var u = i / parts, iu = 1 - u;
      var x = iu * iu * fromX + 2 * iu * u * p1x + u * u * toX;
      var z = iu * iu * fromZ + 2 * iu * u * p1z + u * u * toZ;
      if (cubic) {
        x = iu * iu * iu * fromX + 3 * iu * iu * u * c1x + 3 * iu * u * u * c2x + u * u * u * toX;
        z = iu * iu * iu * fromZ + 3 * iu * iu * u * c1z + 3 * iu * u * u * c2z + u * u * u * toZ;
      }
      var segLen = Math.sqrt((x - px) * (x - px) + (z - pz) * (z - pz));
      len += segLen;
      var tx = 2 * iu * (p1x - fromX) + 2 * u * (toX - p1x);
      var tz = 2 * iu * (p1z - fromZ) + 2 * u * (toZ - p1z);
      if (cubic) {
        tx = iu * iu * (c1x - fromX) + 2 * iu * u * (c2x - c1x) + u * u * (toX - c2x);
        tz = iu * iu * (c1z - fromZ) + 2 * iu * u * (c2z - c1z) + u * u * (toZ - c2z);
      }
      var h = Math.atan2(-tx, -tz);
      var dh = h - ph;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      if (segLen > 1e-4 && Math.abs(dh) > 1e-4) {
        var r = segLen / Math.abs(dh);
        if (r < minR) minR = r;
      }
      px = x; pz = z; ph = h;
    }
    if (len < 0.5) { placeVehicle(v); return; }
    var turn = { u: 0, len: len, swerve: v.swerve || 0, slow: dot < 0.9, p0x: fromX, p0z: fromZ,
      p1x: p1x, p1z: p1z, p2x: toX, p2z: toZ };
    if (cubic) { turn.c1x = c1x; turn.c1z = c1z; turn.c2x = c2x; turn.c2z = c2z; }
    /* Tight bends get the same 3 m/s² speed cap the arcs use (dispatched
       siren units only; other traffic keeps its original cap). */
    if (minR < Infinity && sirenUnit) turn.curveR = Math.max(0.5, minR);
    /* A rebuilt curve can leave at an angle to the pose heading (a
       re-aim onto a different edge): ease the displayed heading onto
       the curve over the first metres instead of snapping it. */
    var mismatch = hTan0 - fromH;
    while (mismatch > Math.PI) mismatch -= 2 * Math.PI;
    while (mismatch < -Math.PI) mismatch += 2 * Math.PI;
    if (sirenUnit && Math.abs(mismatch) > 0.05) {
      turn.h0 = fromH;
      /* Spread the correction over enough metres that no single frame
         turns more than ~2°: a sharp re-aim at speed needs a longer
         blend than a gentle one. */
      var blendLen = Math.max(3, Math.abs(mismatch) * v.speed / 60 / 0.035);
      turn.blendU = Math.min(1, blendLen / len);
    }
    v.turn = turn;
    v.turnLead = rejoin;
    placeTurn(v);
  }

  /* Re-point a vehicle onto a different edge mid-drive — police.js uses
     this to re-aim a cruiser at a node. The switch is driven, not
     snapped: the corner curve is rebuilt from the current pose onto the
     new edge, the same curve normal traffic drives at a node arrival. */
  function redirectTurn(v, edge, dir) {
    var fromX = v.x, fromZ = v.z;
    var fromH = (typeof v.arriveH === 'number') ? v.arriveH
      : Math.atan2(-v.fx, -v.fz);
    var np = polylines[edgeKey(edge.a, edge.b)];
    if (!np) { v.dead = true; return false; }
    var proj = projectOnPoly(np, fromX, fromZ, dir);
    /* A re-aim that catches the unit at the target edge's far end (the
       leg is already driven) or far off the edge (a stale path node)
       cannot build a sane curve: leave the unit on its current edge and
       report the refusal — the caller re-plans from where it is. */
    if (proj.dist > 14 || proj.d > np.len - 0.75) return false;
    v.edge = edge;
    v.dir = dir;
    /* Start from where the unit actually is on the new edge, not from
       the edge's travel start: a re-aim can catch the unit mid-edge,
       and a rejoin point measured from the wrong end stretches the
       curve across the map. */
    v.progress = proj.d;
    /* drop any active curve first: startTurn measures the rejoin point
       through placeVehicle, which would otherwise delegate to the old
       curve and rebuild a degenerate one */
    v.turn = null;
    startTurn(v, fromX, fromZ, fromH);
    return true;
  }

  /* Pose every car on the surface under its wheels (crests, dips,
     camber, town slopes), not on the flat y=0 plane; near a kerb or on
     a slope the full ground query may lift single wheels higher. The
     shared module caches the wheel contacts and the last pose, so this
     costs no new height queries when placeVehicle already posed the
     car this frame. */
  function rideKerb(v) {
    if (!RC.trafficGround || !v.mesh) return;
    var cls = v.directPursuit && v.directRoadClass ? v.directRoadClass :
      (v.edge ? v.edge.class : 'street');
    var halfWidth = widthOf(cls) / 2;
    /* a guest's copy has no lane to judge by: ask wherever it is seen */
    var near = v.skid || v.net ? true : v.directPursuit ?
      (typeof v.directRoadDist === 'number' &&
       v.directRoadDist > halfWidth - 2.5 && v.directRoadDist < halfWidth + 2.5) :
      ((cls === 'street' || cls === 'arterial') &&
       Math.abs(LANE + v.swerve) + 1.5 >= halfWidth);
    /* crests, dips and town slopes are ridden wherever the car is */
    if (!near && RC.roadProfile && RC.roadProfile.ready) near = RC.roadProfile.groundAt(v.x, v.z) !== 0;
    var cam = RC.camera && RC.camera.camera;
    if (near && cam && scene && scene.fog) {
      var dx = v.x - cam.position.x, dz = v.z - cam.position.z;
      var reach = Math.min(scene.fog.far, 420);
      near = dx * dx + dz * dz < reach * reach;
    }
    /* only near a kerb is the expensive full query (kerbs, ramps,
       debris) worth casting; everywhere else the shared profile poses
       the car, which placeVehicle already did this frame */
    var lift = near && RC.car && RC.car.groundHeight ? RC.car.groundHeight : null;
    RC.trafficGround.apply(v, lift);
  }

  function lightFor(v, endNode, f) {
    if (!RC.world || typeof RC.world.lightState !== 'function') return 'green';
    try {
      return RC.world.lightState(endNode, dirLetter(f.x, f.z));
    } catch (e) { return 'green'; }
  }

  /* Wheel spin and steer, once per frame after the pose settles. The
     pivots in userData.wheels are the visible wheels; spinning is
     rotation around the axle, NEGATIVE for forward rolling (checked
     against real rim vertices: positive turns the top of the wheel
     toward the tail). Front pivots also steer into the turn — the
     bicycle-model angle from the yaw rate, eased so polyline corners
     do not snap. The yaw rate is low-passed first: edges are straight
     and node turns are one-frame heading jumps, so the instantaneous
     rate is all spikes — the filter's average is the true curvature.
     Cached per vehicle: radius from the wheel mesh geometry in local
     space (kerb ride offsets and body lean cannot skew it), rotation
     order YXZ so steer and spin compose without wobble. Vehicles
     without separate wheels (packed trucks) skip. */
  function spinWheels(v, dt) {
    var list = v.wheelSpin;
    if (!list) {
      list = v.wheelSpin = [];
      var wheels = (v.mesh && v.mesh.userData && v.mesh.userData.wheels) || [];
      for (var i = 0; i < wheels.length; i++) {
        var node = wheels[i];
        if (!node) continue;
        var r = node.userData.radius || 0;
        if (!r) {
          var h = 0;
          for (var j = 0; j < node.children.length; j++) {
            var c = node.children[j];
            if (!c.isMesh || !c.geometry) continue;
            if (!c.geometry.boundingBox) c.geometry.computeBoundingBox();
            var bb = c.geometry.boundingBox;
            if (bb.max.y - bb.min.y > h) h = bb.max.y - bb.min.y;
          }
          r = h / 2 || 0.33;
        }
        node.rotation.order = 'YXZ';
        list.push({ node: node, r: r, front: !!node.userData.front });
      }
      /* front axle to rear axle, from the pivot positions (front
         left/right then rear left/right) */
      v.wheelBase = (wheels.length >= 3 && wheels[0] && wheels[2]) ?
        Math.abs(wheels[0].position.z - wheels[2].position.z) || WHEELBASE_DEFAULT :
        WHEELBASE_DEFAULT;
      v.prevYaw = null;
      v.yawRateLP = 0;
      v.steerVis = 0;
    }
    if (!list.length) return;
    var yaw = Math.atan2(-v.fx, -v.fz) - (v.steerYaw || 0);
    if (v.prevYaw === null) v.prevYaw = yaw;
    var dyaw = yaw - v.prevYaw;
    if (dyaw > Math.PI) dyaw -= 2 * Math.PI;
    else if (dyaw < -Math.PI) dyaw += 2 * Math.PI;
    v.prevYaw = yaw;
    var speed = Math.abs(v.speed || 0);
    var yawRateInst = dt > 0 ? dyaw / dt : 0;
    v.yawRateLP += (yawRateInst - v.yawRateLP) * Math.min(1, dt * WHEEL_YAW_LP);
    var target = v.body ? v.body.wheel : speed > 0.5 ?
      Math.atan2(v.wheelBase * v.yawRateLP, Math.max(speed, 3)) : 0;
    if (target > WHEEL_STEER_MAX) target = WHEEL_STEER_MAX;
    else if (target < -WHEEL_STEER_MAX) target = -WHEEL_STEER_MAX;
    /* off its lane the police module steers it, in reverse too */
    if (v.directPursuit) target = v.wheelAngle || 0;
    /* turning round: full lock one way, then the other backing up */
    if (v.uturn) target = v.uturn.gear > 0 ? WHEEL_STEER_MAX : -WHEEL_STEER_MAX;
    v.steerVis += (target - v.steerVis) * (v.body ? 1 : Math.min(1, dt * WHEEL_STEER_LERP));
    var back = v.directPursuit && v.gear < 0 || v.uturn && v.uturn.gear < 0;
    var spin = (v.speed || 0) * dt * (back ? -1 : 1);
    for (var k = 0; k < list.length; k++) {
      var w = list[k];
      if (!w.node.parent || !w.node.visible) continue;
      w.node.rotation.y = w.front ? v.steerVis : 0;
      w.node.rotation.x -= spin / w.r;
    }
    RC.models.wheelDamage.visual(v.mesh);
  }

  /* is the intersection box around nodeId free of other vehicles? */
  function boxClear(nodeId, self, ignoreSameWaySirens, lookAhead, passStanding) {
    var nd = nodes[nodeId];
    if (!nd) return true;
    var r = (nodeWidth[nodeId] || 12) / 2 + 2;
    for (var i = 0; i < roadCount(); i++) {
      var o = roadAt(i);
      if (o === self || roadDead(o)) continue;
      /* a siren-active vehicle driving the same way does not count as
         occupying the junction for the siren car behind it, so a
         convoy does not stop for each other at every light; cross
         traffic and normal cars still count. Callers that pass no
         option (normal cars) keep the old rule. */
      if (ignoreSameWaySirens && o.mesh && o.mesh.userData &&
          o.mesh.userData.sirenActive &&
          self.fx * o.fx + self.fz * o.fz > 0.5) continue;
      if (passStanding && !(o.speed > 0.3)) continue;
      var dx = o.x - nd.x, dz = o.z - nd.z;
      if (dx * dx + dz * dz < r * r) return false;
      /* Check the nearest point on the other car's path during braking.
         Only approaching traffic can enter a currently clear box. */
      if (lookAhead && o.speed > 0) {
        var travel = Math.min(o.speed * lookAhead, -(dx * o.fx + dz * o.fz));
        if (travel > 0) {
          dx += travel * o.fx;
          dz += travel * o.fz;
          if (dx * dx + dz * dz < r * r) return false;
        }
      }
    }
    return true;
  }

  /* Still out to the side from a pass, with a car of its own road next to
     it: both would enter the junction side by side and clip each other. */
  function besideQueue(v, f) {
    if (Math.abs(v.swerve || 0) < 1 || sirenResponse(v)) return false;
    for (var i = 0; i < vehicles.length; i++) {
      var o = vehicles[i];
      if (o === v || o.dead || o.turn || !o.edge || o.edge.a !== v.edge.a ||
          o.edge.b !== v.edge.b || o.dir !== v.dir ||
          Math.abs(o.swerve || 0) > Math.abs(v.swerve) ||
          Math.abs((o.swerve || 0) - v.swerve) < 1) continue;   /* in line, not beside */
      var along = (o.x - v.x) * f.x + (o.z - v.z) * f.z;
      if (Math.abs(along) < halfLength(v) + halfLength(o) + 2) return true;
    }
    return false;
  }

  /* Metres from a car's nose to its stop line for the node ahead. */
  function roomToLine(v, poly, nodeId) {
    var line = null;
    if (RC.world && typeof RC.world.stopLineDist === 'function') {
      line = RC.world.stopLineDist(nodeId, v.dir > 0 ? v.edge.a : v.edge.b);
    }
    if (line == null) line = (nodeWidth[nodeId] || 12) / 2 + 3;
    return poly.len - v.progress - halfLength(v) - line;
  }

  /* May this car cross the stop line into the box? The box must be free
     of traffic that is not its own queue (same edge, same direction): a
     crossing or oncoming car inside the box would stop nose-to-nose with
     the entering car and lock the junction into a circular wait. */
  function boxFreeForEntry(nodeId, self) {
    var nd = nodes[nodeId];
    if (!nd) return true;
    var r = (nodeWidth[nodeId] || 12) / 2 + 2;
    var selfRoom = roomToLine(self, polylines[edgeKey(self.edge.a, self.edge.b)], nodeId);
    for (var i = 0; i < roadCount(); i++) {
      var o = roadAt(i);
      if (o === self || roadDead(o)) continue;
      if (!o.wreck && o.edge && self.edge && o.edge.a === self.edge.a &&
          o.edge.b === self.edge.b && o.dir === self.dir) continue;
      var dx = o.x - nd.x, dz = o.z - nd.z;
      if (dx * dx + dz * dz < r * r) return false;
      /* A car whose nose is over its own stop line for this node has
         claimed the box: it is committed and drives on to clear it, so
         a crossing approach waits instead of entering at the same
         moment — two turn curves converging in the box was the corner
         overlap. A car resting before its line claims nothing. */
      /* A wreck never drives on to clear the box, so its nose over the
         line claims nothing — only its body inside the box (the distance
         check above) blocks entry. */
      var oEnd = o.edge && !o.wreck ? (o.dir > 0 ? o.edge.b : o.edge.a) : null;
      if (oEnd === nodeId) {
        var op = polylines[edgeKey(o.edge.a, o.edge.b)];
        if (op) {
          var oRoom = roomToLine(o, op, nodeId);
          if (oRoom < 0) return false;
          /* Two cars that reach their lines together, on a green for both,
             would enter in the same moment, and one turning left then
             clips the other: the nearer one goes first, or the one that
             cannot stop any more. */
          if (o.speed > 1 && !o.turn && oRoom < o.speed * 1.5 &&
              (oRoom < o.speed * o.speed / (2 * BRAKE) + 0.3 || oRoom < selfRoom ||
               (oRoom === selfRoom && i < vehicles.indexOf(self))) &&
              (sirenResponse(o) || lightFor(o, nodeId, { x: o.fx, z: o.fz }) === 'green')) return false;
        }
      }
    }
    return true;
  }

  /* The roads a driver may take from the end of `from`, driven `dir`. */
  function legalWays(from, dir) {
    var endNode = dir > 0 ? from.b : from.a;
    var list = incident[endNode] || [];
    var cands = [];
    for (var i = 0; i < list.length; i++) {
      var e = edges[list[i]];
      if (e === from) continue;
      var other = e.a === endNode ? e.b : e.a;
      /* H4 southbound continues to the existing barrier despawn. */
      var continueToBarrier = endNode === 'H4' && other === 'H5' &&
        from.class === 'highway' && dir > 0;
      if ((other === 'H1' || other === 'H5') && !continueToBarrier) continue; /* barrier ends */
      if (e.oneWay && e.a !== endNode) continue;      /* one-way against us */
      cands.push({ e: e, dir: e.a === endNode ? 1 : -1 });
    }
    return cands;
  }

  /* what js/traffic-trips.js plans with */
  var tripNet = {
    rand: function () { return rand(); },
    get nodes() { return nodes; },
    get edges() { return edges; },
    length: function (e) { return polylines[edgeKey(e.a, e.b)].len; },
    speed: function (e) { return SPEEDS[e.class] || 12; },
    exits: function (e, dir) {
      var poly = polylines[edgeKey(e.a, e.b)];
      var end = samplePoly(poly, dir > 0 ? poly.len : 0);
      var ways = forwardWays(legalWays(e, dir), end.fx * dir, end.fz * dir);
      return ways.length ? ways : [{ e: e, dir: -dir }];
    },
    blocked: function (e, dir) {
      return wrecks.some(function (w) { return w.edge === e && w.dir === dir; }) ||
        !!(RC.trafficDetours && RC.trafficDetours.blocked(e, dir));
    }
  };

  /* what js/traffic-detours.js needs of the town */
  var detourNet = {
    lane: LANE,
    length: function (e) { return polylines[edgeKey(e.a, e.b)].len; },
    locate: function (x, z) {
      var best = null;
      edges.forEach(function (e) {
        var poly = polylines[edgeKey(e.a, e.b)];
        var at = poly && projectOnPoly(poly, x, z, 1);
        if (at && at.dist < widthOf(e.class) / 2 && (!best || at.dist < best.dist)) {
          best = { edge: e, dist: at.dist };
        }
      });
      return best;
    },
    /* a street wide enough, where turning round is allowed */
    turnable: function (e) {
      return !e.oneWay && e.class !== 'highway' && e.class !== 'ramp' &&
        !polylines[edgeKey(e.a, e.b)].circle && widthOf(e.class) >= 9;
    },
    /* metres right of the road's middle */
    offset: function (v) { return LANE + (v.swerve || 0); },
    /* Nothing coming either way and nobody close. Under way (`going`) only
       what has come right up is waited for. */
    trafficNear: function (v, going) {
      var pp = playerPos();
      if (pp && Math.hypot(pp.x - v.x, pp.z - v.z) < (going ? 6 : 12)) return false;
      /* playerPos is his car: out of it, he is somewhere else too */
      var me = RC.player && RC.player.state;
      if (me && me.mode === 'foot' && me.pos &&
          Math.hypot(me.pos.x - v.x, me.pos.z - v.z) < (going ? 6 : 12)) return false;
      if (RC.pedestrians && RC.pedestrians.near &&
          RC.pedestrians.near(v.x, v.z, going ? 5 : 8).length) return false;
      var reach = going ? 9 : 30;
      return !vehicles.some(function (o) {
        return o !== v && !o.dead && o.speed > 0.5 && Math.hypot(o.x - v.x, o.z - v.z) < reach;
      });
    },
    shove: function (v, dx, dz, turn) { return RC.car.shoveVehicle(v, dx, dz, turn); }
  };

  /* A ramp can double back across oncoming traffic. Compare the departure
     tangent (not the chord of a curved ramp) to the current heading. Keep
     the original choices if every exit turns over 120 degrees. */
  function forwardWays(cands, fx, fz) {
    if (cands.length < 2) return cands;
    var forward = cands.filter(function (candidate) {
      var poly = polylines[edgeKey(candidate.e.a, candidate.e.b)];
      var start = samplePoly(poly, candidate.dir > 0 ? 0 : poly.len);
      return candidate.dir * (fx * start.fx + fz * start.fz) >= -0.5;
    });
    return forward.length ? forward : cands;
  }

  function chooseNextEdge(v, endNode) {
    var cands = legalWays(v.edge, v.dir);
    cands.forEach(function (c) {
      var e = c.e, w = 1;
      if (e.class === v.edge.class) w = 3;
      if (e.class === 'ramp') w = (v.edge.class === 'highway' || v.edge.class === 'country') ? 0.4 : 0.05;
      if (e.class === 'lane' && v.edge.class !== 'lane') w = 0.2;  /* few live there */
      c.w = w * roamWeight(e);
    });
    if (!cands.length) {
      /* dead end (airport turnaround N24 etc.): turn around */
      v.dir = -v.dir;
      v.progress = 0;
      return;
    }
    cands = forwardWays(cands, v.fx, v.fz);
    var open = cands.filter(function (c) { return !tripNet.blocked(c.e, c.dir); });
    if (open.length) cands = open;
    var planned = RC.trafficTrips && RC.trafficTrips.turn(v, tripNet, vehicles);
    if (planned) {
      v.edge = planned.e;
      v.dir = planned.dir;
      v.progress = 0;
      return;
    }
    var total = 0;
    for (var c = 0; c < cands.length; c++) total += cands[c].w;
    var r = rand() * total, pick = cands[0].e;
    for (var c2 = 0; c2 < cands.length; c2++) {
      r -= cands[c2].w;
      if (r <= 0) { pick = cands[c2].e; break; }
    }
    v.edge = pick;
    v.dir = pick.a === endNode ? 1 : -1;
    v.progress = 0;
    /* v.area stays the spawn pool for life: maintain() counts pools,
       and far-despawn recycles vehicles that wander too far */
  }

  function playerPos() {
    /* in a tank he has left the car behind */
    if (RC.tankDrive && RC.tankDrive.active()) return RC.tankDrive.tank.state.pos;
    return (RC.car && RC.car.state && RC.car.state.pos) || null;
  }

  /* Emergency overtake (maker choice kept simple): a siren-active
     emergency vehicle eases into the adjacent lane to pass a slow or
     stopped vehicle — or a stopped player — ahead in its lane, and
     returns once the blocker is clearly behind. When the adjacent lane
     is not free it waits; the keep-distance block below holds it
     there. Dormant until dispatch sets userData.sirenActive. Returns
     the swerve target to hold this frame, 0 when not overtaking. */
  /* How far short of the player's middle v comes to a stand. A tall one
     behind a standing player stays clear of the chase camera too. */
  function gapBehind(v, parked) {
    var size = v.mesh && v.mesh.userData.size;
    if (!parked || !size || !(size.height > 2)) return 5.5;
    var camera = RC.data && RC.data.tuning && RC.data.tuning.camera;
    return (camera ? camera.chaseDistance : 8) + size.z / 2 + 1;
  }

  function playerParked(pp) {
    return !!(pp && RC.car && RC.car.state && Math.abs(RC.car.state.speed || 0) < 2);
  }

  /* How far a car pulls over to the right when both lanes are full: on a
     narrow road with two wheels on the verge, or no unit fits between. */
  function pullOver(cls) {
    return Math.max(1.9, widthOf(cls) / 2 - LANE - 1.0);
  }

  /* A car of the other lane that has pulled over for siren unit u. */
  function madeRoom(w, u) {
    return w.yieldTo === u && w.dir !== u.dir &&
      (w.swerve || 0) > pullOver(w.edge.class) - 0.1;
  }

  /* Both lanes full: a siren unit that has waited 3 s behind something
     (laneWait) gets the standing cars of the other lane to pull over too,
     until it is past them. Returns the unit. */
  function oncomingSiren(v, f) {
    if (v.speed > 3 || v.turn || dispatched(v) || v.type === 'cruiser') return null;
    for (var i = 0; i < vehicles.length; i++) {
      var u = vehicles[i];
      if (u.dead || !(u.laneWait > 3) || u.edge !== v.edge || u.dir === v.dir || !sirenResponse(u)) continue;
      var a = (u.x - v.x) * f.x + (u.z - v.z) * f.z;
      if (a > -YIELD_PAST && a < 45) return u;
    }
    return null;
  }

  function overtakeSwerve(v, f, pp) {
    if (!sirenResponse(v)) { v.overtake = null; return 0; }
    /* In a turn, what is ahead may stand in any lane of the next road:
       start no pass there, or both wait for each other. */
    if (v.turn && (v.swerve || 0) > -1.0) { v.overtake = null; return 0; }
    var blocker = v.overtake;
    if (blocker === 'player' && !pp) blocker = v.overtake = null;
    if (blocker && blocker !== 'player' && roadDead(blocker)) blocker = v.overtake = null;
    /* past this one: look at once for the next, also for one beside me
       while still out, so as not to cut back into it */
    if (blocker) {
      var was = blocker === 'player' ? pp : blocker;
      if ((was.x - v.x) * f.x + (was.z - v.z) * f.z < -5) blocker = v.overtake = null;
    }
    var from = (v.swerve || 0) < -1.0 ? -5 : 0;
    if (!blocker) {
      /* Look far enough ahead to commit before the player avoidance
         would steer this unit right (siren units do not pull right for
         a parked player — see updateVehicle). Sideways distances count
         from my lane, not from where a pass has taken me, so a car parked
         in the oncoming lane is never taken as a blocker, and the next
         one standing in my lane is passed in the same go. */
      var best = null, bestD = 30, out = v.swerve || 0;
      for (var i = 0; i < roadCount(); i++) {
        var o = roadAt(i);
        if (o === v || roadDead(o) || o.speed >= 2) continue;
        var ox = o.x - v.x, oz = o.z - v.z;
        var od = Math.sqrt(ox * ox + oz * oz);
        if (od >= bestD) continue;
        var oa = ox * f.x + oz * f.z;
        var ol = ox * -f.z + oz * f.x + out;
        /* in my lane or pulled right to yield, not in the oncoming lane */
        if (oa > from && ol > -1.5 && ol < 3.0) { best = o; bestD = od; }
      }
      if (pp) {
        var px = pp.x - v.x, pz = pp.z - v.z;
        var pd = Math.sqrt(px * px + pz * pz);
        var pa = px * f.x + pz * f.z;
        var pl = px * -f.z + pz * f.x + out;
        var ps = RC.car && RC.car.state ? Math.abs(RC.car.state.speed || 0) : 99;
        /* the player may stop on the centre line or up to 0.8 m into
           the oncoming lane (pl = -LANE - 0.8 = -2.55), which is outside
           a traffic vehicle's lane discipline — give the player a wider
           berth than vehicles; at 1.2 m left (pl = -2.95) the player is
           clear of this lane and is not acquired */
        if (pd < bestD && pa > from && pl > -2.7 && pl < 3.0 && ps < 2) { best = 'player'; bestD = pd; }
      }
      if (best) v.overtake = blocker = best;
    }
    if (!blocker) return 0;
    var bx = (blocker === 'player' ? pp.x : blocker.x) - v.x;
    var bz = (blocker === 'player' ? pp.z : blocker.z) - v.z;
    var ba = bx * f.x + bz * f.z;
    if (ba < -5 || ba > 25) { v.overtake = null; return 0; }   /* fully past, or pulled away: back to lane */
    /* picked up while turning, it can turn out to stand in another lane */
    if (!v.turn && bx * -f.z + bz * f.x + (v.swerve || 0) <
        (blocker === 'player' ? -2.7 : -1.5)) { v.overtake = null; return 0; }
    /* the blocker moves off again: drop the pass while still behind it
       (alongside, the pass is completed instead) */
    var bSpeed = blocker === 'player'
      ? (RC.car && RC.car.state ? Math.abs(RC.car.state.speed || 0) : 0)
      : blocker.speed;
    if (ba > 4 && bSpeed >= 2) { v.overtake = null; return 0; }
    /* Keep testing the adjacent lane until this unit has crossed the
       centre line (swerve <= -LANE): up to there it returns and waits,
       after that it finishes the pass, since cutting back would hit the
       blocker. How far ahead must be free depends on how fast the
       oncoming car drives: the pass takes about 5 s, and at highway
       speed that car covers over 100 m meanwhile. Its lateral is
       measured from my lane center (swerve removed), so it stays in
       view while I move left; the outer bound leaves parallel roads
       out. Cars in my own lane do not occupy the lane I swerve into. */
    var besideOncoming = -Infinity;
    for (var k = 0; k < roadCount(); k++) {
      var y = roadAt(k);
      if (roadDead(y) || !madeRoom(y, v)) continue;
      var yl = (y.x - v.x) * -f.z + (y.z - v.z) * f.x + (v.swerve || 0);
      besideOncoming = Math.max(besideOncoming, yl + 2.35);
    }
    /* the player parked in the other lane before or beside the blocker:
       no way past there, so stay in (or go back to) my own lane */
    if (blocker !== 'player' && playerParked(pp)) {
      var hx = pp.x - v.x, hz = pp.z - v.z, ha = hx * f.x + hz * f.z;
      var hl = hx * -f.z + hz * f.x + (v.swerve || 0);
      if (ha > 0 && ha < ba + 12 && hl <= -2.7 && hl > -6) return 0;
    }
    if ((v.swerve || 0) > -LANE) {
      /* no room between the two even so */
      if (besideOncoming > bx * -f.z + bz * f.x + (v.swerve || 0) - 2.25) return 0;
      var passTime = (v.swerve || 0) > -0.2 ? 6 : 4.5;   /* s; less once under way */
      for (var j = 0; j < roadCount(); j++) {
        var w = roadAt(j);
        if (w === v || roadDead(w) || w === blocker || madeRoom(w, v)) continue;
        var wx = w.x - v.x, wz = w.z - v.z;
        var wa = wx * f.x + wz * f.z;
        var wl = wx * -f.z + wz * f.x + (v.swerve || 0);
        if (wl > -1.0 || wl < -9) continue;
        var closing = w.fx * f.x + w.fz * f.z < 0 ? (w.speed || 0) : 0;
        if (wa > -8 && wa < Math.max(35, ba + 12 + closing * passTime)) return 0;
      }
    }
    /* Measure the pass from where the blocker stands, not from my
       lane: a fixed one-lane swerve leaves only 1.75 m between centres
       when the blocker is on the centre line — two ~1.9 m-wide cars
       would overlap. Keep at least one lane-width of swerve and 2.6 m
       between centres, clamped to stay 1 m inside the road edge.
       The blocker lateral is measured from my lane center (swerve
       removed): v.x already includes the swerve offset, and measuring
       from the current swerved position feeds back and stops the
       swerve short of the intended gap. */
    var bl = bx * -f.z + bz * f.x + (v.swerve || 0);
    var maxLeft = widthOf(v.edge.class) / 2 + LANE - 1.0;
    var passTarget = Math.min(bl - 2.6, -2 * LANE);
    /* the player standing close to the blocker is passed in the same go */
    if (blocker !== 'player' && playerParked(pp)) {
      var qx = pp.x - v.x, qz = pp.z - v.z, qa = qx * f.x + qz * f.z;
      var ql = qx * -f.z + qz * f.x + (v.swerve || 0);
      if (qa > -5 && qa < ba + 15 && ql > -2.7 && ql < 3.0) passTarget = Math.min(passTarget, ql - 2.6);
    }
    if (passTarget < -maxLeft) passTarget = -maxLeft;
    /* between the blocker and a car that has pulled over in the other lane */
    if (passTarget < besideOncoming) passTarget = besideOncoming;
    return passTarget;
  }

  /* Ordinary traffic steering round a burnt wreck instead of queueing
     behind it. Returns this frame's swerve target (negative left,
     positive right) or 0 to stay in lane. A wreck in the lane ahead is
     acquired within a reach that grows with speed; the right side is
     taken when the road has room and the corridor is clear, otherwise
     the oncoming lane when its scan is clear, otherwise the car waits
     behind the wreck and tries again next frame. A committed pass holds
     until the wreck is behind; a left pass still short of the centre
     line eases back and waits when oncoming traffic appears. The
     keep-distance gate keeps braking for the wreck until the swerve has
     carried the car clear of its lane, so the pass never clips it. */
  function wreckPassSwerve(v, f) {
    /* ambient emergency vehicles pass wrecks like ordinary traffic; a
       dispatched siren unit's swerve belongs to its own overtake logic
       (steerSwerve cannot move sideways at a standstill) */
    if (dispatched(v) || v.burning || v.turn) {
      v.wreckPass = null;
      v.wreckReturn = !dispatched(v) && !v.burning && Math.abs(v.swerve || 0) > 0.05;
      return 0;
    }
    /* another behaviour owns the swerve this frame (player dodge,
       hold): leave the swerve to it and keep the commitment for the
       next frame, so the pass is not stranded mid-swerve */
    if (v.swerveTarget) return 0;
    var out = v.swerve || 0;
    var blocker = v.wreckPass || null;
    if (blocker && !blocker.wreck) blocker = v.wreckPass = null;
    var bx = 0, bz = 0, ba = 0;
    if (blocker) {
      bx = blocker.x - v.x; bz = blocker.z - v.z;
      ba = bx * f.x + bz * f.z;
      if (ba > 90) { blocker = v.wreckPass = null; v.wreckReturn = false; }
      else if (ba < -6) {
        /* past the wreck: ease back only when the lane is clear, else
           hold the pass lane until it is — returning into a queued car
           would clip it while the car moves over */
        if (wreckReturnClear(v, f, out)) {
          v.wreckPass = null;
          v.wreckReturn = true;
          return 0;
        }
        return v.wreckPassTarget || 0;   /* hold the pass lane */
      }
    }
    /* easing back from a finished or aborted pass: hold the swerve while
       the lane alongside or ahead is occupied, else keep easing */
    if (v.wreckReturn) {
      if (Math.abs(out) < 0.05) { v.wreckReturn = false; return 0; }
      var blocked = !wreckReturnClear(v, f, out);
      if (blocked && Math.abs(out) < 2.2) {
        /* do not freeze inside the overlap zone of the lane being
           returned into: step back out to a body width (left returns
           only when already across and the oncoming scan allows) */
        if (out > 0) return 2.2;
        if (out < -LANE && wreckLeftClear(v, f, null, 0, out)) return -2.2;
      }
      if (blocked) return out;
      return 0;
    }
    if (!blocker) {
      var reach = Math.max(30, v.speed * 3);
      var best = null, bestD = reach;
      for (var i = 0; i < roadCount(); i++) {
        var o = roadAt(i);
        if (o === v || !o.wreck) continue;
        var ox = o.x - v.x, oz = o.z - v.z;
        var od = Math.sqrt(ox * ox + oz * oz);
        if (od >= bestD) continue;
        var oa = ox * f.x + oz * f.z;
        var ol = ox * -f.z + oz * f.x + out;
        if (oa > 0 && ol > -2.0 && ol < 2.5) { best = o; bestD = od; }
      }
      var people = lying();
      for (var pi = 0; pi < people.length; pi++) {
        var px = people[pi].x - v.x, pz = people[pi].z - v.z;
        var pd = Math.sqrt(px * px + pz * pz);
        if (pd < bestD && px * f.x + pz * f.z > 0 &&
            Math.abs(px * -f.z + pz * f.x + out) < BODY_CLEAR) {
          best = people[pi]; bestD = pd;
        }
      }
      if (!best) return 0;
      blocker = best;
      bx = blocker.x - v.x; bz = blocker.z - v.z;
      ba = bx * f.x + bz * f.z;
    }
    var bl = bx * -f.z + bz * f.x + out;
    /* room on each side in swerve metres from this car's lane line;
       one-way circle roads centre their single lane on the arc */
    var poly = polylines[edgeKey(v.edge.a, v.edge.b)];
    var base = poly && poly.circle ? 0 : LANE;
    var half = widthOf(v.edge.class) / 2;
    /* the last 20 m of a ramp lie on the road it joins: use its width */
    if (v.edge.class === 'ramp' && poly) {
      var joins = v.dir > 0 ? v.edge.b : v.edge.a;
      if (nodes[joins].class !== 'ramp' && poly.len - v.progress < 20) {
        half = (nodeWidth[joins] || 12) / 2;
      }
    }
    var maxRight = half - 1.2 - base;
    var maxLeft = half - 1.2 + base;
    var side = v.wreckPassSide || 0;
    var want = v.wreckPassTarget || 0;
    if (!v.wreckPass) {
      /* only commit with room to stop behind the wreck if the pass
         falls through: a late commit at speed cannot shed the speed in
         the room left and would clip the wreck */
      if (ba - halfLength(v) - 2.3 < (v.speed * v.speed) / (2 * BRAKE) - 1) return 0;
      var rWant = Math.min(Math.max(bl + 2.6, 2 * LANE), maxRight);
      var lWant = Math.max(Math.min(bl - 2.6, -2 * LANE), -maxLeft);
      /* Round somebody lying close before a junction there is no room to be
         back in lane, and cars turn into the other lane: do not pass. */
      var beyond = blocker.person && poly ? poly.len - v.progress - ba : Infinity;
      if (beyond < 20) return 0;
      function walked(side) {
        return RC.trafficDetours && !RC.trafficDetours.footClear(v, f, side, ba);
      }
      if (rWant - bl >= 2.4 && wreckRightClear(v, f, blocker, rWant, out) && !walked(rWant)) {
        side = 1; want = rWant;
      } else if (beyond > 35 && bl - lWant >= 2.4 && wreckLeftClear(v, f, blocker, ba, out) &&
          !walked(lWant)) {
        side = -1; want = lWant;
      } else {
        return 0;               /* no room either side: wait behind */
      }
      v.wreckPass = blocker;
      v.wreckPassTarget = want;
      v.wreckPassSide = side;
      v.wreckReturn = false;
      return want;
    }
    /* committed: hold the pass until the wreck is behind. Only a left
       pass still short of the centre line eases back when oncoming
       traffic appears; a right pass never abandons the lane it has
       pulled into — the pass-lane distance keeping below paces it. */
    if (side < 0 && ba > 2 && out > -LANE &&
        !wreckLeftClear(v, f, blocker, ba, out)) {
      v.wreckPass = null; v.wreckReturn = true; return 0;
    }
    /* a pass begun in a bend was measured askew: widen it on the straight */
    if (side > 0 && ba > 0 && bl + 2.6 > want) {
      want = v.wreckPassTarget = Math.max(want, Math.min(Math.max(bl + 2.6, 2 * LANE), maxRight));
    }
    return want;
  }

  /* Right corridor for a wreck pass: nobody in the band the pass line
     runs through, from just behind to well ahead. */
  function wreckRightClear(v, f, blocker, want, out) {
    var lo = want - 1.3, hi = want + 1.3;
    for (var i = 0; i < roadCount(); i++) {
      var o = roadAt(i);
      if (o === v || o === blocker || roadDead(o)) continue;
      var ox = o.x - v.x, oz = o.z - v.z;
      var oa = ox * f.x + oz * f.z;
      /* a faster car behind arrives while this one is still moving over */
      var same = o.fx * f.x + o.fz * f.z > 0.7;
      var back = same && !o.wreck ? Math.max(0, o.speed - v.speed) * 3 : 0;
      /* as far as the thing passed, which may be over 35 m off */
      if (oa < -3 - back || oa > Math.max(35, (blocker.x - v.x) * f.x + (blocker.z - v.z) * f.z + 5)) continue;
      var ol = ox * -f.z + oz * f.x + out;
      if (ol > lo && ol < hi) return false;
      /* and it may be on its way into the same lane */
      if (same && o.wreckPass) {
        ol += (o.wreckPassTarget || 0) - (o.swerve || 0);
        if (ol > lo && ol < hi && oa < 0) return false;
      }
    }
    return true;
  }

  /* The lane this car would ease back into must be clear: a queued car
     ahead or alongside would be clipped while the swerve moves over.
     The look-ahead spans what the remaining ease covers at this speed. */
  function wreckReturnClear(v, f, out) {
    var look = 5 + Math.max(v.speed, 10) * Math.abs(out) / 2.5;
    var lo = Math.min(0, out) - 1.3, hi = Math.max(0, out) + 1.3;
    for (var i = 0; i < roadCount(); i++) {
      var o = roadAt(i);
      if (o === v || roadDead(o)) continue;
      var ox = o.x - v.x, oz = o.z - v.z;
      var oa = ox * f.x + oz * f.z;
      if (oa < -5 || oa > look) continue;
      var ol = ox * -f.z + oz * f.x + out;
      if (ol > lo && ol < hi) return false;
    }
    return true;
  }

  /* Oncoming scan for a left wreck pass, mirroring the emergency
     overtake: anybody in the left window within the closing reach. */
  function wreckLeftClear(v, f, blocker, ba, out) {
    var passTime = out > -0.2 ? 6 : 4.5;
    for (var i = 0; i < roadCount(); i++) {
      var w = roadAt(i);
      if (w === v || w === blocker || roadDead(w)) continue;
      var wx = w.x - v.x, wz = w.z - v.z;
      var wa = wx * f.x + wz * f.z;
      var wl = wx * -f.z + wz * f.x + out;
      var closing = w.fx * f.x + w.fz * f.z < 0 ? w.speed : 0;
      /* a road may bend: the farther an oncoming car is, the farther to
         the side it can stand; and this car covers ground itself */
      var bend = closing && wa > 20 ? (wa - 20) * 0.5 : 0;
      if (wl > -9 - bend && wl < -1 + bend && wa > -8 &&
          wa < Math.max(35, ba + 45 + closing * (passTime + 2))) return false;
    }
    return true;
  }

  /* The right dodge needs a clear corridor: a vehicle ahead in or beside
     the lane would be clipped while the car moves sideways through the
     gap — the keep-distance loop below only looks along the lane. */
  function dodgeClear(v, f) {
    for (var i = 0; i < roadCount(); i++) {
      var w = roadAt(i);
      if (w === v || roadDead(w)) continue;
      var wx = w.x - v.x, wz = w.z - v.z;
      var wa = wx * f.x + wz * f.z;
      if (wa < -4 || wa > 35) continue;
      var wl = wx * -f.z + wz * f.x;
      if (wl > -2.5 && wl < 2.5) return false;
    }
    return true;
  }

  /* Behind the camera: the player cannot see the unit go. The ambient
     time-up sweep below uses it so an overdue unit leaves only out of
     view instead of vanishing in front of the player. */
  function behindCamera(v) {
    var cam = RC.camera && RC.camera.camera;
    if (!cam) return true;
    var d = cam.getWorldDirection(new THREE.Vector3());
    return (v.x - cam.position.x) * d.x + (v.z - cam.position.z) * d.z < -5;
  }

  /* A siren unit on its way: it steers around things instead of being
     moved sideways, so it needs room ahead (passRoom) to pull out. */
  function dispatched(v) {
    return !!(v.emergency && v.mesh && v.mesh.userData && v.mesh.userData.sirenActive);
  }

  /* A cruiser with its pursuit siren on has the same yield/overtake
     right-of-way as a dispatched emergency unit; police.js owns its
     lights and audio. */
  function sirenResponse(v) {
    return !!((v.emergency || v.type === 'cruiser') && v.mesh && v.mesh.userData &&
      v.mesh.userData.sirenActive);
  }

  function halfLength(v) {
    return (v.mesh && v.mesh.userData && v.mesh.userData.size
      ? v.mesh.userData.size.z : 4.4) / 2;
  }

  /* Metres between the centres that a unit needs to get within 1 m of a
     line `side` metres to its left, as steerSwerve drives: 1.1 m to turn
     the nose, then 0.45 m sideways for each metre. */
  function passRoom(v, side) {
    var turned = Math.max(0, Math.min(1, -(v.steerYaw || 0) / 0.42));
    return halfLength(v) + 2.3 + 1.1 * (1 - turned) + (side - 1) / 0.45;
  }

  /* Move sideways only by driving with the nose turned: the front wheels
     turn it at most once around a 5 m circle, up to 24 degrees, and less
     at speed (2.5 m/s sideways). steerYaw is to the right. */
  function steerSwerve(v, want, dt) {
    v.swerve = v.swerve || 0;   /* a fresh cruiser has none yet: NaN from here on */
    var yaw = v.steerYaw || 0;
    /* Never steer through another vehicle: if the bodies overlap, aim
       at the free side instead. At a standstill the turned nose cannot
       drive the car sideways, so a unit that stopped mid-swerve inside
       another vehicle would stay overlapped and then sweep through it
       when it rolls again — ease out at the ordinary rate instead. */
    var esc = null, escLat = 0, escHalfX = 0;
    for (var i = 0; i < roadCount(); i++) {
      var o = roadAt(i);
      if (o === v || roadDead(o)) continue;
      var ox = o.x - v.x, oz = o.z - v.z;
      if (Math.abs(ox) + Math.abs(oz) > 8) continue;
      var oa = ox * v.fx + oz * v.fz, ol = ox * -v.fz + oz * v.fx;
      var sz = ((v.mesh && v.mesh.userData.size ? v.mesh.userData.size.z : 4.4) +
                (o.mesh && o.mesh.userData.size ? o.mesh.userData.size.z : 4.4)) / 2;
      var sx = ((v.mesh && v.mesh.userData.size ? v.mesh.userData.size.x : 1.8) +
                (o.mesh && o.mesh.userData.size ? o.mesh.userData.size.x : 1.8)) / 2;
      if (Math.abs(oa) < sz - 0.05 && Math.abs(ol) < sx - 0.05) {
        esc = o; escLat = ol; escHalfX = sx;
        break;
      }
    }
    if (esc) {
      want = escLat > 0 ? Math.min(want, escLat - escHalfX - 0.4)
                        : Math.max(want, escLat + escHalfX + 0.4);
      if (v.speed < 0.5) {
        var rate = 2.5 * dt;
        if (v.swerve < want) v.swerve = Math.min(want, v.swerve + rate);
        else if (v.swerve > want) v.swerve = Math.max(want, v.swerve - rate);
        v.steerYaw = 0;
        return;
      }
    }
    var err = want - v.swerve;   /* after the escape guard, so the dodge steers */
    var most = Math.min(0.42, Math.atan(2.5 / Math.max(v.speed, 0.1)));
    var aim = Math.atan(err / Math.max(3, v.speed * 0.8));
    aim = Math.max(-most, Math.min(most, aim));
    var step = Math.min(1, v.speed / 5) * dt;
    yaw += Math.max(-step, Math.min(step, aim - yaw));
    v.swerve += Math.tan(yaw) * v.speed * dt;
    if (Math.abs(want - v.swerve) < 0.02 && Math.abs(yaw) < 0.01) {
      v.swerve = want;
      yaw = 0;
    }
    v.steerYaw = yaw;
  }

  /* Nothing is coming up behind a car that wants to leave the kerb. */
  function roadBehindClear(v) {
    for (var i = 0; i < roadCount(); i++) {
      var o = roadAt(i);
      if (o === v || roadDead(o) || !(o.speed > 0.3)) continue;
      var x = o.x - v.x, z = o.z - v.z, a = x * v.fx + z * v.fz;
      if (a < 0 && a > -8 - o.speed * 2 && Math.abs(x * -v.fz + z * v.fx) < 6) return false;
    }
    var pp = playerPos();
    if (!pp) return true;
    var px = pp.x - v.x, pz = pp.z - v.z, ahead = px * v.fx + pz * v.fz;
    return !(ahead > -12 && ahead < 8 && Math.abs(px * -v.fz + pz * v.fx) < 4.5);
  }

  /* Room to roll back a little: nothing close behind in the way. */
  function clearBehind(v, f, pp) {
    if (v.turn || v.progress < 3) return false;
    var reach = halfLength(v) + 5;
    function inWay(o) {
      var x = o.x - v.x, z = o.z - v.z, a = x * f.x + z * f.z;
      return a < 0 && a > -reach && Math.abs(x * -f.z + z * f.x) < 2.2;
    }
    if (pp && inWay(pp)) return false;
    for (var i = 0; i < roadCount(); i++) {
      var o = roadAt(i);
      if (o !== v && !roadDead(o) && inWay(o)) return false;
    }
    return true;
  }

  /* The tyres have caught a car after a crash. Its driver goes on from
     where it came to stand, along the road that lies nearest to its nose:
     the place, the offset and the turned nose all stay as they are. */
  function recover(v) {
    var h = v.mesh.rotation.y, best = null;
    edges.forEach(function (e) {
      var poly = polylines[edgeKey(e.a, e.b)];
      if (!poly) return;
      for (var dir = 1; dir >= (e.oneWay ? 1 : -1); dir -= 2) {
        var at = projectOnPoly(poly, v.x, v.z, dir);
        if (at.dist > 40) return;
        var s = samplePoly(poly, dir > 0 ? at.d : poly.len - at.d);
        var road = Math.atan2(-s.fx * dir, -s.fz * dir), yaw = angDiff(road - h);
        var same = e === v.edge && dir === v.dir;
        var cost = Math.max(0, at.dist - widthOf(e.class) / 2) + Math.abs(yaw) * 2 +
          (same ? 0 : dispatched(v) ? 6 : 1.5) + (e.class === 'ramp' && !same ? 4 : 0) +
          /* past the end of this road */
          Math.abs((v.x - s.x) * s.fx + (v.z - s.z) * s.fz) * 6 +
          (poly.len - at.d < TURN_LEAD + 3 ? 4 : 0);
        if (!best || cost < best.cost) {
          best = { cost: cost, edge: e, dir: dir, d: at.d, yaw: yaw, circle: poly.circle,
            side: (v.x - s.x) * -s.fz * dir + (v.z - s.z) * s.fx * dir };
        }
      }
    });
    if (!best) { v.dead = true; return; }
    v.edge = best.edge;
    v.dir = best.dir;
    v.progress = best.d;
    v.turn = null;
    v.swerve = best.side - (best.circle ? 0 : LANE);
    v.swerveTarget = 0;
    v.overtake = v.wreckPass = null;
    v.wreckReturn = false;
    v.knockYaw = 0;
    v.steerYaw = best.yaw;
    v.steerBack = true;
    placeVehicle(v);
  }

  /* A crash left this car across the road: drive it round on a 5 m
     circle until its nose is near the lane again. It waits while the
     player stands before it. With no room to drive it shuffles round. */
  function turnBack(v, dt) {
    var pp = playerPos();
    var fx = -Math.sin(v.mesh.rotation.y), fz = -Math.cos(v.mesh.rotation.y);
    var reach = halfLength(v) + 4;
    if (pp && (v.backWait = (v.backWait || 0) + dt) < 6) {
      var px = pp.x - v.x, pz = pp.z - v.z, ahead = px * fx + pz * fz;
      if (ahead > 0 && ahead < reach && Math.abs(px * fz - pz * fx) < 2.2) {
        v.speed = 0;
        return;
      }
    }
    var pace = Math.min(4, (v.nosePace || 0) + ACCEL / 2 * dt);
    var yaw = v.steerYaw, step = Math.min(Math.abs(yaw), pace / 5 * dt);
    var turn = Math.sign(yaw) * step;            /* + = left, back to the lane */
    if (!RC.car.shoveVehicle(v, fx * pace * dt, fz * pace * dt, turn)) {
      pace = 0;
      turn = Math.sign(yaw) * Math.min(Math.abs(yaw), 0.5 * dt);
      v.mesh.rotation.y += turn;
    } else v.knockYaw -= turn;
    v.steerYaw = yaw - turn;
    v.nosePace = pace;
    v.speed = Math.max(0, pace * Math.cos(v.steerYaw));
  }

  /* rise per metre ahead of the car */
  function slope(v) {
    var road = RC.roadProfile;
    if (!road || !road.ready) return 0;
    var rise = road.groundAt(v.x + v.fx * 2, v.z + v.fz * 2) -
      road.groundAt(v.x - v.fx * 2, v.z - v.fz * 2);
    return Math.max(-0.2, Math.min(0.2, rise / 4));
  }

  function updateVehicle(v, dt) {
    var key = edgeKey(v.edge.a, v.edge.b);
    var poly = polylines[key];
    if (!poly) { v.dead = true; return; }
    var endNode = v.dir > 0 ? v.edge.b : v.edge.a;
    BRAKE = DRY_BRAKE * (RC.roadGrip ? RC.roadGrip.road() : 1);
    /* ease the avoidance swerve toward this frame's target (re-decided
       below every frame, so it returns to the lane when clear) */
    /* A car skidding after a crash is moved by RC.car: nobody drives it
       until its tyres have caught it, and then it steers back. */
    if (v.skid) {
      v.swerveTarget = v.nosePace = v.backWait = 0;
      spinWheels(v, dt);
      return;
    }
    /* at its destination, at the kerb (js/traffic-trips.js) */
    if (RC.trafficTrips && RC.trafficTrips.parked(v, dt, function () { return roadBehindClear(v); })) {
      v.swerveTarget = v.swerve;
      if (!placeVehicle(v)) v.dead = true;
      spinWheels(v, dt);
      var near = playerPos();
      if (near && Math.hypot(v.x - near.x, v.z - near.z) > FAR_DESPAWN &&
          farFromFriends(v.x, v.z, FAR_DESPAWN)) v.dead = true;
      return;
    }
    /* a pursuing cruiser on its way round something drives its own line */
    if (v.pursuitDrive && v.pursuitDrive(v, dt)) {
      v.swerveTarget = 0;
      v.overtake = v.sirenStopSpeed = null;
      spinWheels(v, dt);
      return;
    }
    /* turning round before a shut street (js/traffic-detours.js) */
    if (RC.trafficDetours && RC.trafficDetours.turning(v)) {
      v.swerveTarget = 0;
      RC.trafficDetours.drive(v, dt, detourNet);
      if (!placeVehicle(v)) v.dead = true;
      spinWheels(v, dt);
      return;
    }
    var across = v.steerBack && Math.abs(v.steerYaw || 0) > 0.42;
    if (across && !(v.turn ? v.turn.u >= 1 :
      v.progress >= poly.len - Math.min(turnLead(v, endNode), poly.len / 2))) {
      v.swerveTarget = 0;
      turnBack(v, dt);
      if (!placeVehicle(v)) v.dead = true;
      spinWheels(v, dt);
      return;
    }
    var swTarget = v.swerveTarget || 0;
    var tyres = RC.models.wheelDamage.effects(v.mesh);
    /* A lane driver corrects the pull, but runs off centre at speed. */
    if (tyres && !swTarget) swTarget = tyres.pull * Math.min(14, v.speed);
    if (v.steerBack && !v.steerYaw && Math.abs(v.swerve - swTarget) < 0.02) v.steerBack = false;
    var swRate = 2.5 * dt;
    if (sirenResponse(v) || v.steerYaw || v.steerBack) steerSwerve(v, swTarget, dt);
    else if (v.swerve < swTarget) v.swerve = Math.min(swTarget, v.swerve + swRate);
    else if (v.swerve > swTarget) v.swerve = Math.max(swTarget, v.swerve - swRate);
    v.swerveTarget = 0;
    var s = placeVehicle(v);
    if (!s) { v.dead = true; return; }
    var f = { x: v.fx, z: v.fz };
    var cls = v.edge.class;
    var target = (SPEEDS[cls] || 12) * (RC.roadGrip ? RC.roadGrip.pace() : 1);
    if (v.burning) target = 0;       /* brake to a stop before the boom */
    var waitingUnit = oncomingSiren(v, f);
    if (waitingUnit) {
      v.yieldTo = waitingUnit;
      v.swerveTarget = pullOver(cls);
      v.speed = 0;
      return;
    }

    /* intersection approach: lights + reduced speed through the box */
    var distToNode = poly.len - v.progress;
    var startNode = v.dir > 0 ? v.edge.a : v.edge.b;
    /* Hold at the stop line world.js drew (behind the zebra when the
       approach has one), not at the old box-edge + 3 spot: the line
       distance plus a bumper gap plus this vehicle's own half length,
       so long units (ambulance, fire engine) stop with the nose before
       the line. A car whose nose is already over the line is never
       snapped back — it drives on and clears the box. */
    var lineDist = null;
    if (RC.world && typeof RC.world.stopLineDist === 'function') {
      lineDist = RC.world.stopLineDist(endNode, startNode);
    }
    if (lineDist == null) lineDist = (nodeWidth[endNode] || 12) / 2 + 3;
    var halfLen = (v.mesh && v.mesh.userData && v.mesh.userData.size
      ? v.mesh.userData.size.z : 4.4) / 2;
    /* The loop crosses the opposing lane 37 m before the end
       (20 m straight plus 17 m around the bend). Wait clear of both
       lanes, including room for a long vehicle's nose. */
    var merge = cls === 'ramp' && nodes[endNode].class !== 'ramp';
    if (merge) lineDist = Math.max(lineDist, 50 - 0.7 - halfLen);
    var stopDist = lineDist + 0.2 + 0.5 + halfLen;
    var sirenOn = !!(v.mesh && v.mesh.userData && v.mesh.userData.sirenActive);
    v.sirenStopSpeed = null;
    if (v.turn || distToNode > 30) v.boxWait = 0;
    /* somebody lying on the road ahead, and how long this car stands for it */
    var people = lying(), bodyRoom = Infinity;
    for (var li = 0; li < people.length; li++) {
      var lx = people[li].x - v.x, lz = people[li].z - v.z;
      var la = lx * f.x + lz * f.z;
      if (la > 0 && la < bodyRoom && Math.abs(lx * -f.z + lz * f.x) < BODY_CLEAR) bodyRoom = la;
    }
    if (bodyRoom > 30) v.bodyWait = 0;
    else if (v.speed < 0.3) v.bodyWait = (v.bodyWait || 0) + dt;
    var atJunction = v.turn || distToNode < 25 || v.progress < 15;
    var bodyWaited = v.bodyWait > (atJunction ? BODY_WAIT_JUNCTION : BODY_WAIT);
    /* Somebody lies between the stop line and the junction: wait at the
       line, not with the nose over it, so that only one car at a time
       creeps on into the junction. */
    var bodyPastLine = !bodyWaited && bodyRoom < distToNode &&
      bodyRoom > distToNode - lineDist - 1;
    /* Leaving H4, the ramp shares the northbound lane before it bends
       across southbound traffic 37 m into the loop. Keep the nose in
       our lane until there is time to clear the crossing from rest. */
    if (startNode === 'H4' && endNode === 'RS1' && !v.turn) {
      var roomToYield = 26 - halfLen - v.progress;
      if (roomToYield >= 0) {
        for (var ri = 0; ri < roadCount(); ri++) {
          var roadCar = roadAt(ri);
          if (roadDead(roadCar) || roadCar.wreck || !roadCar.edge || roadCar.edge.class !== 'highway') continue;
          var roadEnd = roadCar.dir > 0 ? roadCar.edge.b : roadCar.edge.a;
          if (roadEnd !== startNode || roadCar.fz <= 0) continue;
          var toNode = nodes[startNode].z - roadCar.z;
          /* Allow four seconds for the departing car to accelerate,
             cross the opposing lane and clear it with its tail. */
          if (toNode < 20 || toNode > 46 + roadCar.speed * 4) continue;
          var brakeStep = BRAKE * dt;
          var yieldSpeed = Math.sqrt(brakeStep * brakeStep + 2 * BRAKE * roomToYield) - brakeStep;
          target = Math.min(target, yieldSpeed);
          if (sirenOn) v.sirenStopSpeed = yieldSpeed;
          break;
        }
      }
    }
    /* every frame: beyond 45 m this only cancels a finished approach */
    var junction = RC.trafficJunctions &&
      RC.trafficJunctions.approach(v, distToNode, endNode, f, vehicles);
    if (distToNode < (merge ? 75 : 45)) {
      /* Only the ramp yields. Check the whole crossing and allow an
         approaching road vehicle time to reach it as we pull away. */
      var yieldRamp = false;
      if (merge && !v.turn && distToNode - halfLen > lineDist) {
        var mnd = nodes[endNode];
        for (var mi = 0; mi < roadCount(); mi++) {
          var mo = roadAt(mi);
          if (mo === v || roadDead(mo) || mo.wreck || !mo.edge || mo.edge.class === 'ramp') continue;
          var mEnd = mo.dir > 0 ? mo.edge.b : mo.edge.a;
          var mStart = mo.dir > 0 ? mo.edge.a : mo.edge.b;
          if (mEnd !== endNode && mStart !== endNode) continue;
          var mdx = mo.x - mnd.x, mdz = mo.z - mnd.z;
          var range = 45 + (mEnd === endNode ? mo.speed * 3 : 0);
          if (mdx * mdx + mdz * mdz < range * range) {
            yieldRamp = true;
            break;
          }
        }
      }
      var light = lightFor(v, endNode, f);
      /* A green light only lets a car cross when the box is free of
         crossing or oncoming traffic (its own queue excepted); otherwise
         it holds at the stop line like a red. Entering an occupied box is
         what locks junctions into circular waits. */
      var hold = yieldRamp || light !== 'green' || bodyPastLine ||
        besideQueue(v, f) || !boxFreeForEntry(endNode, v) ||
        !!(junction && junction.hold);
      /* A responding ambulance or engine does not wait for green, but
         comes up to a red or yellow at a crawl it can stop from, and
         looks further for traffic coming across before it goes on. */
      var careful = sirenOn && v.emergency && light !== 'green' &&
        distToNode - halfLen > lineDist;
      if (careful) {
        target = Math.min(target, Math.sqrt(RED_CREEP * RED_CREEP +
          2 * RED_BRAKE * (distToNode - halfLen - lineDist)));
        if (!boxClear(endNode, v, true, RED_LOOK, v.boxWait > 5)) hold = true;
      }
      if (hold && sirenOn) {
        /* Brake for vehicles in or entering the junction. Share
           this frame's braking limit with the police pursuit boost. */
        var approachSpeed = Math.max(v.speed, v.pursuitReal || 0);
        if (distToNode - halfLen > lineDist &&
            (yieldRamp || !boxClear(endNode, v, true,
              careful ? RED_LOOK : approachSpeed / BRAKE, v.boxWait > 5))) {
          /* A car stuck in the junction would hold the unit for good: after
             5 s it goes round those that stand, and the distance keeping
             below still stops it for one in its way. */
          if (v.speed < 0.3) v.boxWait = (v.boxWait || 0) + dt;
          var lineRoom = distToNode - stopDist;
          /* A new obstruction can appear after the nose has already
             entered the bumper gap. Use what remains up to the stripe. */
          if (lineRoom <= 0 && v.speed > 0) lineRoom += 0.7;
          if (lineRoom <= 0.03) {
            v.progress = Math.max(v.progress, poly.len - stopDist);
            v.speed = 0;
            placeVehicle(v);
            return;
          }
          /* Allow for this step's travel. If a car enters late, spread
             the extra braking over the remaining distance. */
          var step = BRAKE * dt;
          v.sirenStopSpeed = Math.sqrt(step * step + 2 * BRAKE * lineRoom) - step;
          if (approachSpeed > v.sirenStopSpeed + step) {
            v.sirenStopSpeed = Math.min(v.sirenStopSpeed,
              approachSpeed * lineRoom / (lineRoom + approachSpeed * dt));
          }
          target = Math.min(target, v.sirenStopSpeed);
        }
      } else if (hold) {
        if (distToNode - halfLen > lineDist) {
          /* nose still before the line: hold at the stop distance */
          if (distToNode <= stopDist + 0.3) {
            /* A ram shove counts for a moment: a car moving faster than
               the braking curve allows at this distance was pushed from
               behind (the push arrives as v.speed). It yields — the hold
               lets go and the light rule resumes by itself once the push
               has decayed. Room is measured from the nose to the line, so
               a car resting close to the line still lurches instead of
               having the push wiped by a zero room. */
            var holdCurve = Math.sqrt(2 * BRAKE * Math.max(0, distToNode - stopDist));
            if (v.speed > holdCurve + HOLD_YIELD_MARGIN) {
              var noseRoom = (distToNode - halfLen) - lineDist;
              var minAhead = Infinity;
              for (var pi = 0; pi < roadCount(); pi++) {
                var pv = roadAt(pi);
                if (pv === v || roadDead(pv)) continue;
                var pdx = pv.x - v.x, pdz = pv.z - v.z;
                var pAlong = pdx * f.x + pdz * f.z;
                var pLat = Math.abs(pdx * -f.z + pdz * f.x);
                if (pAlong > 0 && pLat < 2.5 && pAlong < minAhead) minAhead = pAlong;
              }
              var rollDist = v.speed * v.speed / (2 * BRAKE);
              /* the roll may cross the line only when it cannot reach the
                 car ahead (5 m buffer kept) and the box is clear */
              var queueClear = (minAhead - 5) >= rollDist;
              var hardPush = rollDist > Math.max(0, noseRoom) + 1;
              if (hardPush && queueClear && boxClear(endNode, v)) {
                /* too fast to stop before the line and the way is clear:
                   brake only — the car rolls over the line, and the
                   over-the-line rule takes over from there */
                target = 0;
              } else {
                /* roll up to the line (or the queue buffer) and stop: the
                   target rests the nose at the line gap, the speed caps
                   shed exactly the room left, and the per-frame cap keeps
                   the advance inside one frame at any frame rate. The 2 cm
                   margin keeps the nose strictly before the line. */
                var rollRoom = Math.max(0, Math.min(noseRoom, minAhead - 5));
                var safeRoom = Math.max(0, rollRoom - 0.02);
                target = Math.min(target, Math.sqrt(2 * BRAKE * Math.max(0, rollRoom - HOLD_YIELD_GAP)));
                var capRoom = Math.sqrt(2 * BRAKE * safeRoom);
                if (v.speed > capRoom) v.speed = capRoom;
                var stepRoom = safeRoom / dt;
                if (v.speed > stepRoom) v.speed = stepRoom;
              }
            } else {
              if (distToNode > stopDist) {
                /* alignment only — never snap a car backward */
                v.progress = poly.len - stopDist;
                if (v.progress < 0) v.progress = 0;
              }
              v.speed = 0;
              /* keep any avoidance swerve while holding here: this
                 return skips the swerve-hold block below, and letting
                 the swerve decay slides the stopped car sideways back
                 into the player it swerved around */
              var hpp = playerPos();
              var holdSwerve = false;
              if (hpp && (v.swerve || 0) > 0.05) {
                var hdx = hpp.x - v.x, hdz = hpp.z - v.z;
                if (Math.sqrt(hdx * hdx + hdz * hdz) < 12 &&
                    hdx * f.x + hdz * f.z > -8) holdSwerve = true;
              }
              /* the same for anything alongside that the decaying
                 swerve would slide back into while held (a wreck, a
                 queued car): reuse the return-clear check */
              if (!holdSwerve && Math.abs(v.swerve || 0) > 0.05 &&
                  !wreckReturnClear(v, f, v.swerve)) holdSwerve = true;
              if (holdSwerve) v.swerveTarget = v.swerve;
              /* this return skips the wreck-pass helper below: drop a
                 stranded commitment so it cannot freeze mid-pass */
              if (v.wreckPass) {
                v.wreckPass = null;
                v.wreckReturn = Math.abs(v.swerve || 0) > 0.05;
              }
              placeVehicle(v);
              return;
            }
          } else {
            var brakeDist = Math.max(0, distToNode - stopDist);
            target = Math.min(target, Math.sqrt(2 * BRAKE * brakeDist));
          }
        } else {
          /* nose over the line: drive on and clear the box */
          target = Math.min(target, 8);
        }
      } else if (distToNode < 22) {
        target = Math.min(target, 8);
      }
    }

    /* collision course with the player, including oncoming: project both paths forward; if they meet within 3 s,
       swerve toward the right edge of the road or stop when the course
       is imminent or there is no room. Evaluated before the close-in
       hard stop below, so a stopped vehicle keeps its swerve instead of
       drifting back into the player's path while the player passes.
       Normal oncoming passing in the other lane projects a wide
       separation and is left alone. */
    /* not a car long left empty: that one is passed as a thing in the road */
    var pp = RC.trafficDetours && RC.trafficDetours.abandoned(v) ? null : playerPos();
    /* an emergency vehicle committed to a pass (helper below) holds its
       lane until the blocker is behind; the player avoidance must not
       steer it back into what it is passing. When the blocker is the
       parked player, the pass owns the interaction entirely — a moving
       player still gets the projection below. */
    var midOvertake = !!(v.overtake && (v.swerve || 0) < -1.0);
    var passingPlayer = midOvertake && v.overtake === 'player' &&
      !(RC.car && RC.car.state && Math.abs(RC.car.state.speed || 0) >= 2);
    /* A siren-active emergency does not pull right for a parked player
       ahead in its lane: the overtake below owns passing them (left
       when the adjacent lane is free, a wait behind them when it is
       not). The projection's hard stop still guards the player. */
    var sirenUnit = sirenResponse(v);
    var parkedPlayerAhead = false;
    if (sirenUnit && pp && RC.car && RC.car.state) {
      var ppx = pp.x - v.x, ppz = pp.z - v.z;
      parkedPlayerAhead = Math.abs(RC.car.state.speed || 0) < 2 &&
        ppx * f.x + ppz * f.z > 0 &&
        ppx * ppx + ppz * ppz < 45 * 45 &&
        Math.abs(ppx * -f.z + ppz * f.x) < 2.8;
    }
    /* The player's lateral half-extent along this car's lateral axis,
       and whether he stands turned across the road (heading over ~30
       degrees off this car's axis). A turned body reaches far into the
       lane although his centre may sit outside it; a player parked
       along the road keeps his width only. Box from the player car's
       collision circles: r 1.05 at +/-1.25 along the heading. */
    var latHalf = 1.05, turned = false;
    if (pp && RC.car && RC.car.state && typeof RC.car.state.heading === 'number') {
      var ph = RC.car.state.heading;
      var ux = -Math.sin(ph), uz = -Math.cos(ph);
      var nlx = -f.z, nlz = f.x;
      latHalf = 1.05 * Math.abs(-Math.cos(ph) * nlx + Math.sin(ph) * nlz) +
                2.3 * Math.abs(ux * nlx + uz * nlz);
      turned = Math.abs(ux * f.x + uz * f.z) < 0.87;
    }
    if (!sirenUnit || v.speed > 4) v.stoodFor = 0;
    else if (v.speed < 0.3) v.stoodFor = (v.stoodFor || 0) + dt;
    /* stood for a while although the parked player leaves room beside me */
    if (v.stoodFor > 5 && !passingPlayer && playerParked(pp)) {
      passingPlayer = Math.abs((pp.x - v.x) * -f.z + (pp.z - v.z) * f.x) > 2.3;
    }
    /* out in the other lane, with the parked player well to the right */
    if (sirenUnit && (v.swerve || 0) < -1.0 && !passingPlayer && playerParked(pp)) {
      passingPlayer = (pp.x - v.x) * -f.z + (pp.z - v.z) * f.x - latHalf > 1.2;
    }
    if (pp && !passingPlayer && RC.car && RC.car.state && typeof RC.car.state.heading === 'number') {
      var cst = RC.car.state;
      var pvx = -Math.sin(cst.heading) * cst.speed;
      var pvz = -Math.cos(cst.heading) * cst.speed;
      var rvx = pvx - v.speed * f.x, rvz = pvz - v.speed * f.z;
      var rr = rvx * rvx + rvz * rvz;
      if (rr > 0.04) {
        var rx2 = pp.x - v.x, rz2 = pp.z - v.z;
        var tStar = -(rx2 * rvx + rz2 * rvz) / rr;
        /* a player behind is a ram, not a collision course: the push
           rules own that interaction, and this projection must not stop
           the car while he closes in from behind */
        if (tStar > 0 && tStar < 3 && rx2 * f.x + rz2 * f.z > -3) {
          var cx = rx2 + rvx * tStar, cz = rz2 + rvz * tStar;
          var thr = 2.6 + Math.max(0, latHalf - 1.05);
          if (cx * cx + cz * cz < thr * thr) {
            var plS2 = rx2 * -f.z + rz2 * f.x;
            var turnedClear = turned &&
              (plS2 + latHalf <= -1.25 || plS2 - latHalf >= 1.25);
            var room = widthOf(cls) / 2 - LANE - 1.0;
            if (turnedClear) {
              /* turned body clear of this lane on both sides: no dodge,
                 no stop — the car passes with room to spare */
            } else if (sirenOn && tStar < 1.5) {
              /* Brake along the projected collision course, keeping the
                 current pass lane. The close contact guard still applies. */
              v.swerveTarget = v.swerve;
              target = Math.min(target, Math.sqrt(2 * BRAKE *
                Math.max(0, Math.sqrt(rx2 * rx2 + rz2 * rz2) - 5)));
            } else if (midOvertake) {
              /* mid-pass: hold the lane and stop rather than steer
                 back into the vehicle being passed */
              v.swerveTarget = v.swerve;
              if (tStar < 0.6) {
                v.speed = 0;
                placeVehicle(v);
                return;
              }
            } else if (room > 0.4) {
              /* swerve within the road, earlier and further the closer
                 the course; the target is set before any stop so a
                 stopped vehicle holds its swerve instead of drifting
                 back into the player's path. A siren unit with a
                 parked player ahead keeps its lane instead — the
                 overtake passes them, and the stop below still guards. */
              if (!parkedPlayerAhead && !turned && dodgeClear(v, f)) {
                var swerveWant = Math.min(room, 1.2 + (3 - tStar) * 0.8);
                /* the swerve must actually clear him in the time left:
                   after the shift the centres must stand a full body
                   width apart, and the shift eases at 2.5 m/s, so a
                   close course cannot develop it — a narrow road caps
                   it below that anyway. Steering right without
                   clearing only clips his corner, and the impact
                   pushes his state sideways until the lane bounds
                   below read him as clear and the car grinds through.
                   When the swerve cannot clear, brake for him like
                   for a stopped vehicle ahead; when even braking
                   cannot stop in time, stop at once like the imminent
                   stop below instead of grinding into him. */
                var swerveCan = Math.min(swerveWant, (v.swerve || 0) + 2.5 * tStar);
                var plAfter = plS2 + (v.swerve || 0) - swerveCan;
                if (Math.abs(plAfter) < latHalf + 1.15) {
                  var pd2 = Math.sqrt(rx2 * rx2 + rz2 * rz2);
                  var stopCurve = Math.sqrt(2 * BRAKE * Math.max(0, pd2 - 5));
                  if (v.speed > stopCurve + 0.5) {
                    v.speed = 0;         /* too close to brake: stop at once */
                    v.swerveTarget = v.swerve;   /* stop holding the swerve */
                    placeVehicle(v);
                    return;
                  }
                  target = Math.min(target, stopCurve);
                } else {
                  v.swerveTarget = swerveWant;
                }
              }
              if (tStar < 0.6) {
                v.speed = 0;         /* imminent: stop, holding the swerve */
                placeVehicle(v);
                return;
              }
            } else if (tStar < 1.5) {
              v.speed = 0;           /* no room to swerve: stop early */
              placeVehicle(v);
              return;
            }
          }
        }
      }
      /* hold the swerve while the player is still near and not clearly
         past: a crawling player can fall outside the 3 s projection
         mid-approach, and the swerve must not decay back into the
         player's path while they pass. Released once the player is
         clearly behind or far away, so the vehicle returns to its lane. */
      if (!v.swerveTarget && !parkedPlayerAhead && (v.swerve || 0) > 0.05) {
        var hdx = pp.x - v.x, hdz = pp.z - v.z;
        var hdist = Math.sqrt(hdx * hdx + hdz * hdz);
        var hahead = hdx * f.x + hdz * f.z;
        if (hdist < 12 && hahead > -8) {
          v.swerveTarget = v.swerve;
        }
      }
    }

    /* player avoidance: slow for the player ahead in the lane, hard
       stop close in — traffic never drives through the player */
    if (pp && !passingPlayer) {
      var rx = pp.x - v.x, rz = pp.z - v.z;
      var dist = Math.sqrt(rx * rx + rz * rz);
      var ahead = rx * f.x + rz * f.z;
      var plSigned = rx * -f.z + rz * f.x;
      /* hard stop only for the player directly ahead in this lane —
         oncoming traffic in the other lane passes without stopping.
         Siren units use the wide bound (they are preparing an
         overtake); ordinary traffic uses a narrow bound so an
         oncoming car treats a centre-line player as peripheral and
         its collision projection swerves it clear rather than
         stopping dead and deadlocking the road. */
      var stopLeft = sirenUnit ? -2.7 : -1.5;
      /* The bounds read the player's body edges, not his centre, so a
         turned body reaching into the lane still stops the car; for a
         player parked along the road they reduce to the centre bounds
         exactly. The turned clause stops for any body within a car
         width plus margin of this car's corridor. */
      var nearL = plSigned + latHalf, nearR = plSigned - latHalf;
      /* a siren unit still a little out counts from its lane, as the
         overtake does, or it stops for a car that neither of them passes */
      var out = sirenUnit ? Math.min(0, v.swerve || 0) : 0;
      var inStop = (nearL + out > stopLeft + 1.05 && nearR < 1.55) ||
                   (turned && nearL > -1.25 && nearR < 1.25);
      if (dist < 4.2 + Math.max(0, latHalf - 1.05) && ahead > -0.5 && inStop) {
        if (midOvertake) v.swerveTarget = v.swerve;   /* hold the pass lane */
        v.speed = 0;
        placeVehicle(v);
        /* a siren unit with a pending pass must still reach the
           overtake logic below — an early return here locks it behind
           the player forever once it has closed to hard-stop range
           (e.g. after waiting for an oncoming car to clear) */
        if (!(sirenUnit && v.overtake && !midOvertake)) return;
      }
      /* slow only for a player on this side of the centre line — one
         parked in the oncoming lane leaves this lane free. Siren units
         use a wide bound (they are preparing an overtake and must not
         creep up on a centre-line player); ordinary traffic uses a
         narrow bound so an oncoming car treats a centre-line player as
         a peripheral obstacle and its collision projection swerves it
         clear instead of stopping dead and deadlocking the junction. */
      var slowLeft = sirenUnit ? -2.7 : -1.0;
      var inSlow = (nearL + out > slowLeft + 1.05 && nearR < 2.15) ||
                   (turned && nearL > -1.25 && nearR < 1.25);
      var keep = gapBehind(v, !sirenUnit && playerParked(pp));
      if (sirenOn && ahead > 0 && (inSlow ||
          (distToNode < 10 && dist < 9 && !v.overtake &&
           !(playerParked(pp) && (nearL < -1.25 || nearR > 1.25))))) {
        var playerRoom = Math.max(0, dist - keep);
        target = Math.min(target, Math.sqrt(2 * BRAKE * playerRoom));
      }
      if (ahead > 0 && dist < keep + 8.5 && inSlow) {
        target = Math.min(target, Math.max(0, (dist - keep) * 1.2));
      }
    }

    /* brake for a person crossing the road ahead, as a real driver does;
       the knock-down is left for one who steps out too late to stop */
    if (RC.pedestrians && RC.pedestrians.roomAhead) {
      var walkRoom = RC.pedestrians.roomAhead(v.x, v.z, f.x, f.z, 30);
      if (walkRoom < 30) {
        target = Math.min(target, Math.sqrt(2 * BRAKE * Math.max(0, walkRoom - halfLen - 1.5)));
      }
    }

    /* yield to an approaching siren-active emergency vehicle behind in
       the same lane (kept simple): stop and
       pull toward the edge while it passes. Dormant until dispatch sets
       userData.sirenActive on the emergency vehicle. Siren units do not
       yield to each other — two of them would wait for each other
       forever at a crossing; the one behind passes via the overtake.
       Once stopped for a unit, stay so until it is past: pulled over with
       the unit swinging out, the two are no longer in line, and a car that
       drives on then makes the unit drop back behind it, over and over. */
    var yieldingTo = v.yieldTo;
    v.yieldTo = null;
    if (!sirenUnit) {
      for (var yi = 0; yi < vehicles.length; yi++) {
        var ev = vehicles[yi];
        if (ev === v || ev.dead || !sirenResponse(ev)) continue;
        if (ev.edge !== v.edge || ev.dir !== v.dir) continue;
        /* not in a corner: a unit that turns starts no pass, so a car
           standing there would hold it for good */
        if (v.turn || ev.turn) continue;
        var ydx = v.x - ev.x, ydz = v.z - ev.z;
        var yAhead = ydx * f.x + ydz * f.z;      /* I am ahead of it */
        var yLat = Math.abs(ydx * -f.z + ydz * f.x);
        var held = ev === yieldingTo;
        if (yAhead > (held ? -YIELD_PAST : 0) && yAhead < 25 && (held || yLat < 2.6)) {
          v.yieldTo = ev;
          var yRoom = widthOf(cls) / 2 - LANE - 1.0;
          if (yRoom > 0.4) {
            v.swerveTarget = Math.max(v.swerveTarget || 0, yRoom);
          }
          /* The unit has no room to swing out and cannot roll back: roll
             on slowly to make some, as far as the road ahead allows. */
          if (ev.overtake === v && ev.passWait > 8 && ev.passWait < 14) {
            target = Math.min(target, 1.5);
            break;
          }
          v.speed = 0;
          placeVehicle(v);
          return;
        }
      }
    }

    /* emergency overtake: pass a slow vehicle or a stopped player ahead
       in the lane when the adjacent lane is free (helper above); the
       swerve eases back once the blocker is behind */
    var ovTarget = v.passCap != null ? (v.overtake = 0) : overtakeSwerve(v, f, pp);
    if (ovTarget) {
      v.swerveTarget = Math.min(v.swerveTarget || 0, ovTarget);
    }
    /* Pulling out takes room ahead, so wait that far back, slow down when
       it gets short while pulling out, and roll back if it is too short. */
    var blk = v.overtake === 'player' ? pp : v.overtake;
    var rolling = false;
    /* not in a turn: the cars ahead there are in another road, and would
       wait for this unit while it waits for them */
    if (!blk || v.turn) { if (v.turn || (v.swerve || 0) > -0.5) v.laneWait = 0; }
    else if (!ovTarget && v.speed < 0.5) v.laneWait = (v.laneWait || 0) + dt;
    if (blk) {
      var bAhead = (blk.x - v.x) * f.x + (blk.z - v.z) * f.z;
      var side = Math.max(0, (v.swerve || 0) - (ovTarget || -2 * LANE));
      /* pulled over far enough: drive straight past, as the distance
         keeping below allows */
      var beside = (blk.x - v.x) * -f.z + (blk.z - v.z) * f.x + (v.swerve || 0);
      if (bAhead > 0 && side > 1 && (ovTarget || beside < 2.5)) {
        var spare = bAhead - passRoom(v, side);
        if (!ovTarget) target = Math.min(target, Math.sqrt(2 * BRAKE * Math.max(0, spare - 1)));
        else {
          var gap = bAhead - halfLen - 2.3;
          /* still not out after a while: squeeze out anyway */
          v.passWait = (v.passWait || 0) + dt;
          var canRoll = v.passWait < 8 && spare < -0.3 && clearBehind(v, f, pp);
          /* last resort, when the car ahead could not make room either:
             rather brush past than stand there for good */
          var creep = !canRoll && (gap > 1 || v.passWait > 14) ? 1.5 : 0;
          target = Math.min(target, canRoll ? 0 : Math.max(creep, gap / (side / 2.5 + 0.6)));
        }
        rolling = v.speed < 0.3 && !(v.passWait > 8) &&
          spare < (v.rollingBack ? 1 : -0.3) && clearBehind(v, f, pp);
      }
    } else v.passWait = 0;
    v.rollingBack = rolling;
    if (rolling) {
      var back = 1.5 * dt;
      v.progress -= back;
      v.swerve -= Math.tan(v.steerYaw || 0) * back;
      v.swerveTarget = v.swerve;
      placeVehicle(v);
      v.speed = -1.5;                /* for the wheels only */
      spinWheels(v, dt);
      v.speed = 0;
      return;
    }

    /* wreck pass: ordinary traffic steers round a burnt wreck instead of
       queueing behind it (helper above); the gate below keeps braking
       for the wreck until the swerve has carried the car clear */
    var wpTarget = wreckPassSwerve(v, f);
    if (wpTarget) {
      if (wpTarget < 0) v.swerveTarget = Math.min(v.swerveTarget || 0, wpTarget);
      else v.swerveTarget = Math.max(v.swerveTarget || 0, wpTarget);
    }
    /* pace the approach so the swerve finishes before the bumper reaches
       the wreck, the same shaping an overtake pull-out uses */
    if (v.wreckPass) {
      var wAhead = (v.wreckPass.x - v.x) * f.x + (v.wreckPass.z - v.z) * f.z;
      var wRemain = Math.abs((v.wreckPassTarget || 0) - (v.swerve || 0));
      if (wAhead > 0 && wRemain > 0.3) {
        var wGap = wAhead - halfLen - 2.3;
        /* a person is shoved aside at a crawl in the worst case: standing
           for good is worse, when the parked player holds the swerve */
        target = Math.min(target, Math.max(wGap > 0 || v.wreckPass.person ? 1.5 : 0,
          wGap / (wRemain / 2.5 + 0.6)));
      }
      /* keep distance from same-direction traffic ahead in the pass lane
         too: the gate's own window reads the raw lateral and is blind
         once this car has swerved out, so a follower closing at speed on
         a slow pass would rear-end it. Read against the nominal lane so
         the car ahead stays visible through the whole swerve. */
      var passWant = v.wreckPassTarget || 0;
      var passLo = passWant - 1.3, passHi = passWant + 1.3;
      for (var qi = 0; qi < roadCount(); qi++) {
        var qo = roadAt(qi);
        if (qo === v || qo === v.wreckPass || roadDead(qo)) continue;
        if (qo.fx * f.x + qo.fz * f.z <= 0) continue;   /* oncoming: scanned */
        var qx = qo.x - v.x, qz = qo.z - v.z;
        var qd = Math.sqrt(qx * qx + qz * qz);
        if (qd < 0.01 || qd > 10 + v.speed * v.speed / (2 * BRAKE)) continue;
        var qa = qx * f.x + qz * f.z;
        var ql = qx * -f.z + qz * f.x + (v.swerve || 0);
        if (qa > 0 && ql > passLo && ql < passHi) {
          target = Math.min(target, Math.max(0, (qd - 5) * 1.1),
                            Math.sqrt(2 * BRAKE * Math.max(0, qd - 5)));
        }
      }
    }

    /* The same for somebody lying on the road: stop short, until the pass
       above has carried the car clear. With no way round for long, creep on
       and shove the body aside; a siren unit does so at once. */
    if (bodyRoom < 30) {
      target = Math.min(target, Math.max(sirenUnit ? 4 : bodyWaited ? 1.5 : 0,
        Math.sqrt(2 * BRAKE * Math.max(0, bodyRoom - halfLen - 2.4))));
    }

    /* keep distance from other vehicles ahead — the gate reaches out by
       the braking distance, and the target never exceeds the speed the
       car can still shed before the gap closes, so even a full-speed
       approach to a stopped vehicle stops short of it */
    var crossing = false;
    for (var i = 0; i < roadCount(); i++) {
      var o = roadAt(i);
      if (o === v || roadDead(o)) continue;
      if (ovTarget && o === v.overtake) continue;   /* paced above */
      var ox = o.x - v.x, oz = o.z - v.z;
      var od = Math.sqrt(ox * ox + oz * oz);
      /* already inside a car that waits for me: drive out of it */
      if (v.stoodFor > 8 && od < 4 && !(o.speed > 0.3)) continue;
      if (od > 0.01 && od < 10 + v.speed * v.speed / (2 * BRAKE)) {
        var oahead = ox * f.x + oz * f.z;
        var olateral = Math.abs(ox * -f.z + oz * f.x);
        /* One that stands crosswise in the junction, such as an ambulance
           in its turn, blocks this lane with its nose or tail while its
           middle is still to the side: stop short, but not for good. */
        if (o.turn && !v.turn && !(o.speed > 0.3) && oahead > halfLen && olateral >= 2.5 &&
            olateral < 1.3 + halfLength(o) * Math.abs(f.x * o.fz - f.z * o.fx) &&
            !(v.crossWait > 8)) {
          if (v.speed < 0.3) crossing = true;
          target = Math.min(target, Math.sqrt(2 * BRAKE * Math.max(0, oahead - halfLen - 2)));
        }
        if (oahead > 0 && olateral < 2.5) {
          /* Turning into a road, an oncoming car that stands in its own
             lane there is only in front until the turn is done. It waits
             for the junction to clear, so waiting for it locks both. */
          if (v.turn && !o.wreck && !o.turn && !(o.speed > 0.3) &&
              Math.abs(o.swerve || 0) < 0.5 && o.edge && v.edge &&
              o.edge.a === v.edge.a && o.edge.b === v.edge.b && o.dir !== v.dir) continue;
          /* A car on another edge — one that just changed road, is
             mid-turn, or crosses at a junction — still gates when the
             wait is one-way, and a one-way wait cannot deadlock. Only
             a pair that would stop for each other (each ahead in the
             other's cone, within its own gate reach) is skipped: that
             mutual wait was the old junction deadlock, and crossing
             traffic is yielded through the stop-line box rule instead.
             Same-edge queueing is unchanged. */
          if (!o.wreck && (!o.edge || !v.edge || o.edge.a !== v.edge.a ||
              o.edge.b !== v.edge.b || o.dir !== v.dir)) {
            var bx = -ox, bz = -oz;
            /* one that is out in this lane to pass something is braked for */
            var inMyLane = o.edge && v.edge && o.edge.a === v.edge.a &&
              o.edge.b === v.edge.b && (o.swerve || 0) < -1 && !((v.swerve || 0) < -1);
            if (!inMyLane && od < 10 + o.speed * o.speed / (2 * BRAKE) &&
                bx * o.fx + bz * o.fz > 0 &&
                Math.abs(bx * -o.fz + bz * o.fx) < 2.5) continue;
          }
          /* Long bodies need more than the fixed 5 m centre distance:
             scale the stop with both lengths when they would otherwise
             overlap at 5 m. Emergency vehicles, and cars behind one,
             always; ordinary ones only behind a wreck long enough to
             reach them, so short wrecks and moving cars keep the old
             fixed 5 m. */
          var bodyDist = halfLen + halfLength(o) + 0.6;
          var stopDist = v.emergency || o.emergency ? Math.max(5, bodyDist)
            : (o.wreck && halfLen + halfLength(o) > 5 ? bodyDist : 5);
          var gateCurve = Math.sqrt(2 * BRAKE * Math.max(0, od - stopDist));
          target = Math.min(target, Math.max(0, (od - stopDist) * 1.1), gateCurve);
          /* police.js matchSpeeds adds pursuit progress on top of this
             integration, which would defeat the braking above; cap its
             target at the same curve through the channel it reads, so a
             siren unit never closes faster than it can still stop. */
          if (sirenOn) v.sirenStopSpeed = v.sirenStopSpeed == null ? gateCurve
            : Math.min(v.sirenStopSpeed, gateCurve);
        }
      }
    }

    if (crossing) v.crossWait = (v.crossWait || 0) + dt;
    else if (v.speed > 3) v.crossWait = 0;

    /* H5 is beyond the closure. Brake for the barrier like a stopped
       vehicle, leaving extra room for long emergency vehicles. */
    var barrierStop = Infinity;
    if (endNode === 'H5') {
      barrierStop = BARRIER_Z - Math.max(0, halfLen - 3);
      target = Math.min(target, Math.sqrt(2 * BRAKE * Math.max(0, barrierStop - v.z)));
    }

    var hold = RC.trafficDetours && RC.trafficDetours.watch(v, dt,
      standing.length ? vehicles.concat(wrecks, standing) : vehicles.concat(wrecks), detourNet);
    if (hold != null) target = Math.min(target, hold);

    var pullIn = RC.trafficTrips && RC.trafficTrips.approach(v, tripNet, dt, vehicles);
    if (pullIn) {
      target = Math.min(target, pullIn.cap);
      if (pullIn.curb && !v.swerveTarget) {
        v.swerveTarget = pullIn.curb;
        v.steerBack = true;                       /* nose first, not sideways */
      }
    }

    /* accelerate / brake toward the target; a cornering car stays slow */
    var sirenCap = sirenOn && v.type !== 'cruiser';
    if (v.turn && v.turn.slow) {
      /* Tighter bends need a lower speed to keep lateral acceleration
         near 3 m/s². Approach and exit use the usual braking and throttle.
         Quads carry their tightest bend only for dispatched siren units;
         everyone else keeps the original flat cap. */
      var bendR = v.turn.radius || (sirenCap ? v.turn.curveR : null);
      var cornerSpeed = bendR ? Math.sqrt(3 * bendR) : TURN_SPEED;
      target = Math.min(target, TURN_SPEED, cornerSpeed);
    } else if (v.turn && sirenCap && v.turn.curveR && v.turn.curveR < 12) {
      /* A bulging join can loop tightly even when its entry and exit
         directions are parallel, so a tight bend caps a siren unit even
         when the join is not flagged slow. */
      target = Math.min(target, TURN_SPEED, Math.sqrt(3 * v.turn.curveR));
    }
    /* A siren unit runs the lights, so no junction rule slows it on the
       approach: brake toward the node early enough to enter the corner
       at a speed its radius can hold, or the heading whips round. */
    if (sirenOn && v.type !== 'cruiser' && !v.turn) {
      var room = distToNode - Math.min(turnLead(v, endNode), poly.len / 2);
      if (room > 0) target = Math.min(target, Math.sqrt(36 + 2 * BRAKE * room));
    }
    if (v.body) target = Math.min(target, v.body.cap);
    var climb = v.body ? slope(v) : 0;
    v.speed = RC.aiVehicleDamage.speed(v.mesh, v.speed, target,
      Math.max(1, ACCEL * RC.vehicleHandling.of(v.mesh).accel - 9.8 * climb),
      BRAKE + 9.8 * climb, dt, tyres);
    if (v.sirenStopSpeed != null) v.speed = Math.min(v.speed, v.sirenStopSpeed);
    if (v.passCap != null) v.speed = Math.max(Math.min(v.speed, v.passCap), v.speed - BRAKE * dt);

    /* arriveH lives for one frame only: the arrival block below sets it
       fresh, and emergency steer (which runs after this update) may read
       it in that same frame. Any later rebuild must start from the
       heading the car actually has now, not a stale pre-turn heading. */
    v.arriveH = undefined;
    if (v.turn) {
      /* cornering: the curve owns the position; progress picks up at the
         rejoin point when the curve completes */
      v.turn.u += v.speed * dt / v.turn.len;
      if (v.turn.u >= 1) {
        /* Keep the fraction of the step beyond the tangent point. */
        var extra = v.turn.radius ? (v.turn.u - 1) * v.turn.len : 0;
        v.turn = null;
        v.progress = v.turnLead + extra;
      }
    } else {
      v.progress += v.speed * dt;
      if (endNode === 'H5') v.progress = Math.min(v.progress, barrierStop - nodes[startNode].z);
    }

    /* arrival at the end node */
    /* The curve starts before the node, so that the new lane is
       still ahead of the car on a right turn too */
    var early = Math.min(turnLead(v, endNode), poly.len / 2);
    /* The midpoint of a continuous ramp is not a junction. */
    var midRamp = poly.circle && nodes[endNode].class === 'ramp';
    if (midRamp) early = 0;
    if (!v.turn && v.progress >= poly.len - early) {
      var overflow = Math.max(0, v.progress - poly.len);
      var meant = v.body ? corridor(v, 0) : null;
      var fromX = meant ? meant.x : v.x, fromZ = meant ? meant.z : v.z;
      var fromH = meant ? meant.h : Math.atan2(-v.fx, -v.fz);
      /* true pre-turn heading, stashed so a same-frame re-aim
         (redirectTurn) rebuilds the curve from the heading the car
         actually arrived with, not from the new curve's first tangent */
      v.arriveH = fromH;
      chooseNextEdge(v, endNode);
      var np = polylines[edgeKey(v.edge.a, v.edge.b)];
      if (!np) { v.dead = true; return; }
      v.progress = Math.min(overflow, np.len);
      if (!midRamp) startTurn(v, fromX, fromZ, fromH, v.speed * dt);
    }

    placeVehicle(v);
    spinWheels(v, dt);

    /* Keep the lead car in the fleet so following traffic queues up.
       Use the same whole-vehicle visibility check as spawning. */
    if (v.z >= barrierStop - 0.001) {
      v.speed = 0;
      prepareView();
      if (viewFrustum) {
        viewSphere.center.set(v.x, 1, v.z);
        var hidden = !viewFrustum.intersectsSphere(viewSphere);
        /* Fog uses camera-space depth. Clear the queue even when a
           distant player keeps looking towards the closed road. */
        if (!hidden && scene && scene.fog && scene.fog.isFog) {
          var depth = -viewSphere.center.applyMatrix4(RC.camera.camera.matrixWorldInverse).z;
          hidden = depth > scene.fog.far + viewSphere.radius;
        }
        if (hidden) v.dead = true;
      } else if (outOfSight(v.x, v.z, false)) {
        v.dead = true;
      }
      return;
    }
    /* Other approaches to the edge of the playable road. */
    if ((cls === 'highway' || cls === 'ramp') && Math.abs(v.z) > BARRIER_Z) {
      v.dead = true;
      return;
    }
    /* recycle vehicles far from the player, but only old ones — newly
       spawned vehicles get a grace period to drive into range. A
       dispatched unit (siren on) is never far-recycled mid-response:
       it stays until the dispatch module releases it. */
    v.age += dt;
    var farSiren = !!(v.mesh && v.mesh.userData && v.mesh.userData.sirenActive);
    if (pp && !farSiren) {
      var fdx = v.x - pp.x, fdz = v.z - pp.z;
      if (fdx * fdx + fdz * fdz > FAR_DESPAWN * FAR_DESPAWN && v.age > 20 &&
          farFromFriends(v.x, v.z, FAR_DESPAWN)) {
        v.dead = true;
      }
    }
    /* ambient emergency vehicles leave after their seeded lifetime so
       their presence stays occasional. Haze starts at
       90 m, so a unit past 150 m can still be seen: distance alone
       never kills it in view — past 150 m it leaves only behind the
       camera, or deep in the haze at 300 m. Within 150 m an overdue
       unit leaves once behind the camera (30 s grace), so a unit never
       vanishes while the player looks at it */
    if (v.ambientUntil && time > v.ambientUntil) {
      var adx = pp ? v.x - pp.x : 0, adz = pp ? v.z - pp.z : 0;
      var ad2 = adx * adx + adz * adz;
      if (!pp || (ad2 > 150 * 150 && (ad2 >= 300 * 300 || behindCamera(v))) ||
          (time > v.ambientUntil + 30 && behindCamera(v))) {
        v.dead = true;
        return;
      }
    }
  }

  function flashLights(v) {
    /* light bar / beacons only when dispatched: the
       dispatch module sets mesh.userData.sirenActive; ambient emergency
       vehicles drive silent like normal traffic */
    if (!v.emergency || !v.mesh.userData || !v.mesh.userData.sirenActive) return;
    var phase = (time * 3 + v.phase) % 1;
    var on = phase < 0.5;
    var bar = v.mesh.userData.lightbar;
    if (bar && bar.red && bar.blue) {
      bar.red.emissiveIntensity = on ? 1.5 : 0.05;
      bar.blue.emissiveIntensity = on ? 0.05 : 1.5;
    }
    var beacons = v.mesh.userData.beacons;
    if (beacons && beacons.length >= 2) {
      beacons[0].emissiveIntensity = on ? 1.5 : 0.05;
      beacons[1].emissiveIntensity = on ? 0.05 : 1.5;
    }
  }

  function updateSiren() {
    if (!RC.audio || typeof RC.audio.siren !== 'function') return;
    var pp = playerPos();
    if (!pp) return;
    var best = null, bestD = SIREN_RANGE * SIREN_RANGE;
    for (var i = 0; i < vehicles.length; i++) {
      var v = vehicles[i];
      if (!v.emergency || v.dead) continue;
      /* siren only for dispatched vehicles: the
         dispatch module sets mesh.userData.sirenActive; ambient
         emergency vehicles are silent */
      if (!v.mesh || !v.mesh.userData || !v.mesh.userData.sirenActive) continue;
      var dx = v.x - pp.x, dz = v.z - pp.z;
      var d2 = dx * dx + dz * dz;
      if (d2 < bestD) { bestD = d2; best = v; }
    }
    var want = best ? (best.type === 'firetruck' ? 'fire' : 'ambulance') : null;
    if (want !== sirenType) {
      try { RC.audio.siren(want || undefined); } catch (e) {}
      sirenType = want;
    }
  }

  /* Headlights follow the day cycle: RC.daycycle.isNight()
     when that module is present; until it lands, the fallback is the dusk
     trigger — lamps on only at or below the dusk preset's sun intensity
     (RC.data.atmosphere.dusk.sun.intensity), read live from
     RC.core.sun.intensity, so bright day keeps the lamps off. Lamp
     emissive only — the light cones belong to the vehicle models. */
  function lightsAreOn() {
    if (RC.daycycle && typeof RC.daycycle.isNight === 'function') {
      try { return !!RC.daycycle.isNight(); } catch (e) { /* fall through */ }
    }
    var atmo = RC.data && RC.data.atmosphere;
    var dusk = atmo && atmo.dusk && atmo.dusk.sun;
    var sun = RC.core && RC.core.sun;
    if (dusk && typeof dusk.intensity === 'number' && sun &&
        typeof sun.intensity === 'number') {
      return sun.intensity <= dusk.intensity;
    }
    return false;  /* no sun information: assume bright day, lamps off */
  }

  function lampMeshes(v) {
    /* the sedan exposes userData.headlights; the packed vehicles name
       their lamp meshes 'headlight-...' — collect both. Materials are
       created per model call, so dimming one vehicle dims no other. */
    var out = [];
    var ud = v.mesh.userData || {};
    var i;
    if (ud.headlights) {
      for (i = 0; i < ud.headlights.length; i++) out.push(ud.headlights[i]);
    }
    v.mesh.traverse(function (o) {
      if (o.isMesh && o.name && o.name.toLowerCase().indexOf('headlight') === 0 &&
          out.indexOf(o) === -1) out.push(o);
    });
    return out;
  }

  function updateLights(v) {
    var on = lightsAreOn();
    if (v.lightsOn === on) return;
    v.lightsOn = on;
    if (!v.lamps) v.lamps = lampMeshes(v);
    var data = RC.data && RC.data.atmosphere && RC.data.atmosphere.headlights;
    for (var i = 0; i < v.lamps.length; i++) {
      var mesh = v.lamps[i];
      var m = mesh.material;
      if (!m || !m.emissive) continue;
      /* one material serves both lamp meshes of a vehicle — capture the
         base on the material, so an off phase cannot poison the second
         mesh's capture with the already-dimmed intensity */
      if (m.userData.lampBase === undefined) {
        m.userData.lampBase = m.emissiveIntensity === undefined ? 1 : m.emissiveIntensity;
      }
      if (on) {
        if (data && data.emissiveColor && m.emissive.set) m.emissive.set(data.emissiveColor);
        m.emissiveIntensity = m.userData.lampBase;
      } else {
        m.emissiveIntensity = 0.05;  /* bright day: lamps off */
      }
    }
  }

  /* Taillight meshes of one vehicle ('taillight-left/right' from the
   * models' addLights). Materials are created per model call, so one
   * vehicle's brake glow never leaks into another. */
  function brakeLampMeshes(v) {
    if (v.brakeLamps) return v.brakeLamps;
    var out = [];
    v.mesh.traverse(function (o) {
      if (o.isMesh && o.name && o.name.toLowerCase().indexOf('taillight') === 0) {
        out.push(o);
      }
    });
    v.brakeLamps = out;
    return out;
  }

  /* Brake lights: a traffic vehicle brightens its taillights when it is
   * slowing or held (red lights, queues, the player ahead) and dims them
   * when driving on — reading the traffic ahead by its brake lights is
   * core driving realism. The brake state comes from the vehicle's own
   * physics in updateVehicle: decelerating since the last frame, or held
   * at a crawl (under 0.5 m/s — a queued car inches at a few cm/s and is
   * still on the brakes) without clearly accelerating away. Runs in the
   * update() loop after updateVehicle, so the early returns that hold a
   * stopped vehicle still get their lights. The base intensity is
   * captured per material on first use (one material serves both
   * taillight meshes of a vehicle). */
  function updateBrakeLights(v) {
    var prev = v.prevSpeed === undefined ? v.speed : v.prevSpeed;
    var accelerating = v.speed > prev + 0.01;
    var braking = v.speed < prev - 0.01 || (v.speed < 0.5 && !accelerating);
    v.prevSpeed = v.speed;
    if (v.braking === braking) return;
    v.braking = braking;
    var lamps = brakeLampMeshes(v);
    for (var i = 0; i < lamps.length; i++) {
      var m = lamps[i].material;
      if (!m || !m.emissive) continue;
      if (m.userData.brakeBase === undefined) {
        m.userData.brakeBase = m.emissiveIntensity === undefined ? 1 : m.emissiveIntensity;
      }
      m.emissiveIntensity = braking ? m.userData.brakeBase * 3 : m.userData.brakeBase;
    }
  }

  /* Road cars share their original buffers. Bend only this car's rear
     skin, trim and lamps, with the same displacement at seams. */
  function dentRear(v, hit, severity) {
    var centre = v.mesh.worldToLocal(new THREE.Vector3(hit.x, hit.y, hit.z));
    var radius = 0.48 + severity * 0.48;
    var depth = 0.04 + severity * 0.24;
    var point = new THREE.Vector3();
    var normal = new THREE.Vector3(), slope = new THREE.Vector3();
    var inverse = v.mesh.matrixWorld.clone().invert();
    v.mesh.traverse(function (o) {
      if (!o.isMesh || !/^(body|body-paint|taillight)$/.test(o.name)) return;
      var toCar = new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld);
      var back = toCar.clone().invert();
      var toNormal = new THREE.Matrix3().getNormalMatrix(toCar);
      var fromNormal = new THREE.Matrix3().getNormalMatrix(back);
      var pos = o.geometry.attributes.position;
      var changed = false;
      for (var i = 0; i < pos.count; i++) {
        point.fromBufferAttribute(pos, i).applyMatrix4(toCar);
        var weight = 1 - point.distanceToSquared(centre) / (radius * radius);
        if (weight <= 0) continue;
        if (!o.damageBase) {
          o.damageBase = o.geometry;
          o.geometry = o.geometry.clone();
          pos = o.geometry.attributes.position;
        }
        /* Apply the inverse transpose of the local bend to the authored
           normal. Rebuilding face normals would flatten the entire van. */
        var normals = o.geometry.attributes.normal;
        normal.fromBufferAttribute(normals, i).applyMatrix3(toNormal);
        slope.subVectors(point, centre).multiplyScalar(4 * depth * weight / (radius * radius));
        normal.addScaledVector(slope, -normal.z / (1 + slope.z));
        normal.applyMatrix3(fromNormal).normalize();
        normals.setXYZ(i, normal.x, normal.y, normal.z);
        point.z -= depth * weight * weight;
        point.applyMatrix4(back);
        pos.setXYZ(i, point.x, point.y, point.z);
        changed = true;
      }
      if (!changed) return;
      pos.needsUpdate = true;
      o.geometry.attributes.normal.needsUpdate = true;
      o.geometry.computeBoundingSphere();
      o.geometry.computeBoundingBox();
    });
  }

  function removeVehicle(v, keepMesh) {
    if (!v) return false;
    if (keepMesh) {
      /* Retire the AI but keep its mesh as a static burnt obstacle. A
         car already taken by the player is not in the traffic list. */
      if (v.wreck) return false;
      var i = vehicles.indexOf(v);
      if (i < 0) return false;
      vehicles.splice(i, 1);
      v.dead = true;
      v.wreck = true;
      v.speed = 0;
      v.burning = false;
      v.swerveTarget = 0;
      v.overtake = null;
      v.directPursuit = false;
      if (v.mesh && v.mesh.userData) v.mesh.userData.sirenActive = false;
      if (v.emergency) emergencyCooldown[v.type] = time + 25;
      wrecks.push(v);
      return true;
    }
    var wi = wrecks.indexOf(v);
    if (wi >= 0) wrecks.splice(wi, 1);
    /* Put out any health effect before its target mesh is disposed. */
    if (v.mesh && RC.car && RC.car.health &&
        typeof RC.car.health.reset === 'function') {
      RC.car.health.reset(v.mesh);
    }
    if (v.mesh) {
      if (v.mesh.parent) v.mesh.parent.remove(v.mesh);
      /* Each vehicle owns its geometry and materials. Packed textures
         are shared across the fleet and stay in the asset cache. */
      v.mesh.traverse(function (o) {
        if (o.name === 'crashDent') return;   /* shared decal assets */
        if (o.geometry) o.geometry.dispose();
        if (Array.isArray(o.material)) {
          o.material.forEach(function (m) { m.dispose(); });
        } else if (o.material) {
          o.material.dispose();
        }
      });
    }
    v.dead = true;
    v.wreck = false;
    return true;
  }

  function updateWrecks() {
    var ps = RC.player && RC.player.state;
    var pp = ps && ps.mode === 'foot' && ps.pos ? ps.pos : playerPos();
    for (var i = wrecks.length - 1; i >= 0; i--) {
      var v = wrecks[i];
      if (!v.mesh || !v.mesh.parent) { removeVehicle(v); continue; }
      if (!pp) continue;
      var dx = v.x - pp.x, dz = v.z - pp.z;
      if (dx * dx + dz * dz > WRECK_FAR * WRECK_FAR && farFromFriends(v.x, v.z, WRECK_FAR)) {
        removeVehicle(v);
      }
    }
  }

  function countArea(area) {
    var n = 0;
    for (var i = 0; i < vehicles.length; i++) {
      if (!vehicles[i].dead && vehicles[i].area === area) n++;
    }
    return n;
  }

  function hasType(type) {
    for (var i = 0; i < vehicles.length; i++) {
      if (!vehicles[i].dead && vehicles[i].type === type) return true;
    }
    return false;
  }

  /* Snapshot the viewer for the out-of-sight rule: the active camera
     (position + frustum), or the car position when no camera exists. */
  function prepareView() {
    viewPos = null;
    var cam = RC.camera && RC.camera.camera;
    if (cam && cam.isPerspectiveCamera && typeof THREE !== 'undefined') {
      if (!viewMatrix) {
        viewMatrix = new THREE.Matrix4();
        viewFrustum = new THREE.Frustum();
        viewSphere = new THREE.Sphere(new THREE.Vector3(), VIEW_SPHERE_R);
      }
      cam.updateMatrixWorld();
      viewPos = cam.position;
      viewMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      viewFrustum.setFromProjectionMatrix(viewMatrix);
    } else {
      /* no perspective camera: distance rule only, no frustum */
      viewFrustum = null;
      viewPos = playerPos();
    }
  }

  /* True when a spot at (x,z) is out of the viewer's plain sight. */
  function outOfSight(x, z, dispatch) {
    if (!viewPos) return true;
    var dx = x - viewPos.x, dz = z - viewPos.z;
    var minD = dispatch ? MIN_SPAWN_DIST_DISPATCH : MIN_SPAWN_DIST;
    if (dx * dx + dz * dz < minD * minD) return false;
    if (!farFromFriends(x, z, minD)) return false;
    if (viewFrustum) {
      viewSphere.center.set(x, 1, z);
      if (viewFrustum.intersectsSphere(viewSphere)) return false;
    }
    return true;
  }

  /* Spawn one vehicle from the area's spawn points (weighted pick).
   * onlyType restricts the candidates to one vehicle type; dispatch
   * (the dispatch module's request spawn) additionally bypasses the
   * one-alive and cooldown gates for emergency types, so an emergency
   * brings its own unit when none is free. forceSpot restricts the
   * candidates to that one entry and skips the out-of-sight rule (the
   * dispatch fallback). Returns the vehicle object, or null when
   * nothing could be placed — existing callers use the
   * return in boolean context only. */
  function spawnInArea(area, onlyType, dispatch, forceSpot) {
    var routes = RC.data && RC.data.routes;
    var spawns = (routes && routes.spawns) || [];
    var pp = playerPos();
    /* each in turn gets the new car */
    var friends = RC.lanPopulation ? RC.lanPopulation.watchers() : [];
    var turn = friends.length ? Math.floor(rand() * (friends.length + 1)) : 0;
    var focus = turn ? friends[turn - 1] : pp;
    prepareView();
    var cands = [];
    for (var i = 0; i < spawns.length; i++) {
      var sp = spawns[i];
      if (forceSpot && sp !== forceSpot) continue;
      if (sp.area !== area) continue;
      if (onlyType && sp.vehicleType !== onlyType) continue;
      if ((sp.vehicleType === 'ambulance' || sp.vehicleType === 'firetruck')) {
        if (!dispatch && hasType(sp.vehicleType)) continue;
        if (!dispatch && time < emergencyCooldown[sp.vehicleType]) continue;
        /* ambient returns are occasional: only when the
           seeded schedule allows. Round-start (onlyType) and request
           (dispatch) spawns bypass this gate. */
        if (!onlyType && time < emergencyAmbientAt[sp.vehicleType]) continue;
      }
      if (!nodes || !nodes[sp.nodeId]) continue;
      var nd = nodes[sp.nodeId];
      /* out-of-sight rule: skip points the viewer can see or that are
         too close; the spot check below re-tests the exact placement.
         A forced spot skips the view test (dispatch fallback). */
      if (!forceSpot && !outOfSight(nd.x, nd.z, dispatch)) continue;
      /* prefer spawn points near the player so traffic feels alive
         around them; far points remain as fallback */
      var w = 1;
      if (focus) {
        var dx = nd.x - focus.x, dz = nd.z - focus.z;
        if (dx * dx + dz * dz < 300 * 300) w = friends.length ? 20 : 3;
      }
      /* main roads busier + per-road variation: nodes
         on an arterial weigh more, and a seeded per-node factor varies
         how often each entry is used */
      var ilist = incident[sp.nodeId] || [];
      for (var q = 0; q < ilist.length; q++) {
        if (edges[ilist[q]].class === 'arterial') { w *= 2.5; break; }
      }
      w *= 0.35 + 1.3 * hash01('spawn|' + sp.nodeId);
      cands.push({ sp: sp, w: w });
    }
    if (!cands.length) return null;
    var total = 0;
    for (var c = 0; c < cands.length; c++) total += cands[c].w;
    var r = rand() * total, sp2 = cands[0].sp;
    for (var c2 = 0; c2 < cands.length; c2++) {
      r -= cands[c2].w;
      if (r <= 0) { sp2 = cands[c2].sp; break; }
    }
    var nodeId = sp2.nodeId;
    var list = incident[nodeId] || [];
    var opts = [];
    for (var k = 0; k < list.length; k++) {
      var e = edges[list[k]];
      var other = e.a === nodeId ? e.b : e.a;
      if (other === 'H1' || other === 'H5') continue;
      if (e.oneWay && e.a !== nodeId) continue;
      opts.push(e);
    }
    if (!opts.length) return null;
    var type = sp2.vehicleType;
    var mesh = buildMesh(type);
    if (scene) scene.add(mesh);
    /* pick the spawn edge weighted like roaming, so cars enter on the
       busier roads */
    var pickEdge = opts[0], pickTotal = 0;
    for (var ow = 0; ow < opts.length; ow++) pickTotal += roamWeight(opts[ow]);
    var pr = rand() * pickTotal;
    for (var ow2 = 0; ow2 < opts.length; ow2++) {
      pr -= roamWeight(opts[ow2]);
      if (pr <= 0) { pickEdge = opts[ow2]; break; }
    }
    /* find a spawn spot clear of other vehicles: with raised densities
       several vehicles can share one spawn node, and overlapping
       bodies at birth look broken. Try every edge at the node, nearest
       spots first. */
    var spots = [rand() * 6, 14, 24, 34, 44, 54];
    var v = null, placed = false;
    for (var o2 = 0; o2 < opts.length && !placed; o2++) {
      var edge = o2 === 0 ? pickEdge
        : opts[(o2 + Math.floor(rand() * opts.length)) % opts.length];
      v = {
        mesh: mesh, type: type, edge: edge,
        dir: edge.a === nodeId ? 1 : -1,
        progress: 0,
        speed: 0,
        age: 0,
        /* the pool this vehicle belongs to is the spawn entry's area,
           not the edge class — a city exit spawn can start on a
           country-class edge and must still count as city */
        area: sp2.area,
        emergency: type === 'ambulance' || type === 'firetruck',
        phase: rand(),
        swerve: 0, swerveTarget: 0,
        x: 0, z: 0, fx: 0, fz: -1, dead: false
      };
      for (var s = 0; s < spots.length && !placed; s++) {
        v.progress = spots[s];
        if (!placeVehicle(v)) break;
        var carDx = pp ? v.x - pp.x : 0, carDz = pp ? v.z - pp.z : 0;
        var carClear = !pp || carDx * carDx + carDz * carDz >=
          MIN_SPAWN_DIST_CAR * MIN_SPAWN_DIST_CAR;
        placed = clearOfTraffic(v.x, v.z, 12) && carClear &&
          (forceSpot || outOfSight(v.x, v.z, dispatch));
      }
    }
    if (!placed || !v) { removeVehicle(v || { mesh: mesh }); return null; }
    vehicles.push(v);
    if (type === 'ambulance' || type === 'firetruck') {
      if (!onlyType) {
        /* ambient pool member: leaves after a seeded lifetime and
           returns only per the occasional schedule */
        v.ambientUntil = time + 35 + rand() * 45;
        emergencyAmbientAt[type] = v.ambientUntil + 60 + rand() * 90;
      }
    }
    return v;
  }

  /* Request spawn for the dispatch module: bring a unit of the wanted
   * type on demand — even while one is already out on another call and
   * inside the ambient cooldown — because an emergency must bring its
   * own unit when none is free. The unit starts from
   * the type's pinned base node like the round-start pair and carries
   * no ambient lifetime; the dispatch module owns it from there
   * (siren, route, release). Returns the vehicle object, or null when
   * no spawn point could be placed.
   * With force set (a call that waited too long), the unit starts at
   * the starting point FARTHEST from the player and the out-of-sight
   * rule is skipped — the pop-in happens far away. */
  function spawnEmergency(type, force) {
    if (type !== 'ambulance' && type !== 'firetruck') return null;
    if (!graph) buildGraphData();
    if (!graph) return null;
    if (force) {
      var pp = playerPos();
      var routes = RC.data && RC.data.routes;
      var spawns = (routes && routes.spawns) || [];
      var best = null, bestD = -1;
      for (var f = 0; f < spawns.length; f++) {
        var sp = spawns[f];
        if (sp.vehicleType !== type) continue;
        if (!nodes || !nodes[sp.nodeId]) continue;
        var nd = nodes[sp.nodeId];
        var fdx = nd.x - (pp ? pp.x : 0), fdz = nd.z - (pp ? pp.z : 0);
        var fd = fdx * fdx + fdz * fdz;
        if (fd > bestD) { bestD = fd; best = sp; }
      }
      if (!best) return null;
      return spawnInArea(best.area, type, true, best);
    }
    var areas = ['city', 'country', 'highway'];
    for (var i = 0; i < areas.length; i++) {
      var v = spawnInArea(areas[i], type, true);
      if (v) return v;
    }
    return null;
  }

  function clearOfTraffic(x, z, minDist) {
    for (var i = 0; i < roadCount(); i++) {
      var o = roadAt(i);
      if (roadDead(o)) continue;
      var dx = o.x - x, dz = o.z - z;
      if (dx * dx + dz * dz < minDist * minDist) return false;
    }
    return true;
  }

  function densities() {
    var r = RC.data && RC.data.routes;
    var d = (r && r.densities) || { city: 6, country: 2, highway: 4 };
    /* the data defaults keep the roads calm; scale them up so the city
       and highway feel alive (roughly 15-25 active vehicles around
       them), while the country stays sparse */
    return {
      city: Math.max(d.city || 0, 10),
      country: Math.min(d.country || 0, 3),
      highway: Math.max(d.highway || 0, 8)
    };
  }

  function spawnInitial() {
    var d = densities();
    /* seed the occasional ambient-return schedule for the emergency
       pair (round-start spawn stays, returns are rare) */
    emergencyAmbientAt.ambulance = time + 25 + rand() * 35;
    emergencyAmbientAt.firetruck = time + 25 + rand() * 35;
    /* both emergency services start on the road from their pinned
       spawns, so they are seen and heard from the first minute */
    ['ambulance', 'firetruck'].forEach(function (type) {
      if (!hasType(type)) spawnInArea('city', type);
    });
    /* the round-start pair also leaves after a seeded while, then
       returns only per the occasional schedule */
    for (var ei = 0; ei < vehicles.length; ei++) {
      var ev = vehicles[ei];
      if (ev.emergency && ev.ambientUntil === undefined) {
        ev.ambientUntil = time + 45 + rand() * 45;
      }
    }
    var guard = 0;
    while (guard++ < 40) {
      var spawned = false;
      ['city', 'country', 'highway'].forEach(function (area) {
        if (countArea(area) < (d[area] || 0)) spawned = spawnInArea(area) || spawned;
      });
      if (!spawned) break;
    }
    /* stagger the initial cohort's ages so far-despawn recycling
       spreads over time instead of arriving in one synchronized wave */
    for (var vi = 0; vi < vehicles.length; vi++) {
      vehicles[vi].age = rand() * 18;
    }
  }

  function maintain() {
    var d = densities();
    var towns = 1 + (RC.lanPopulation ? RC.lanPopulation.groups() : 0);
    ['city', 'country', 'highway'].forEach(function (area) {
      /* close the gap to the target within one tick so the total stays
         in its band even while far vehicles are recycled */
      var guard = 0;
      while (countArea(area) < (d[area] || 0) * towns && guard++ < 4) {
        if (!spawnInArea(area)) break;
      }
    });
  }

  /* ---------- hardware-side vehicle batching ----------
   * On a real GPU every traffic van draws its body, four wheels and
   * contact shadow as six separate calls, and every sedan its body,
   * body-paint, four wheels and contact shadow as seven. The packed
   * parts are byte-identical across the fleet, so one InstancedMesh
   * per part draws every batched vehicle at once. Each vehicle keeps
   * its own meshes and they stay visible between frames — only inside
   * the render call are the batched parts hidden and the shared
   * batches shown, so shots, rays and every system that walks the
   * scene find the car exactly as before. A vehicle whose part
   * material changes (a burnt-out car wears charred clones) leaves
   * the batch and keeps its own draws; one that leaves the fleet list
   * (despawned or taken by the player) is unbatched the same frame.
   * Taillights are never batched: each vehicle's brake glow is its
   * own material. A sedan's body-paint wears the car's own paint tint
   * and shares its material with the taillight, which the brake
   * system writes per car, so those batches key by paint colour,
   * current lamp intensity and colormap, and the batch mirrors the
   * intensity every frame. Weak mode never enters any of this — the
   * far-detail twins own the vehicles there. */

  function hardwareGPU() {
    return !!(RC.core && RC.core.weak === false);
  }

  function visibleChain(o) {
    for (var p = o; p; p = p.parent) {
      if (!p.visible) return false;
    }
    return true;
  }

  /* The colormap image can arrive after the first cars are registered:
     the key carries it, so a part moves to a textured batch then. */
  function partKey(p) {
    var m = p.mesh.material;
    return p.mesh.name + '|' + (m && m.map ? m.map.uuid.slice(0, 8) : '');
  }

  /* body-paint keys by paint colour, current lamp intensity and
     colormap; every other part is fleet-identical */
  function sedanPartKey(p) {
    var m = p.mesh.material;
    if (p.mesh.name !== 'body-paint' || !m) return partKey(p);
    var intensity = m.emissiveIntensity;
    if (intensity === undefined) intensity = 1;
    return 'body-paint|' + (m.color ? m.color.getHexString() : '') + '|' +
      Math.round(intensity * 100) / 100 + '|' + (m.map ? m.map.uuid.slice(0, 8) : '');
  }

  /* what each batchable kind looks like: packed part layout, batch
     name prefix and the per-part key rule */
  var BATCH_KINDS = {
    van: {
      regex: VAN_PART_NAME, count: 6, prefix: 'traffic-van-',
      key: partKey
    },
    sedan: {
      regex: SEDAN_PART_NAME, count: 7, prefix: 'traffic-sedan-',
      key: sedanPartKey
    }
  };

  function makeBatch(key, kindId, mesh) {
    var kind = BATCH_KINDS[kindId];
    var src = mesh.material;
    var mat = src.clone();
    /* the lamp shader and its cache key must survive the clone */
    if (src.onBeforeCompile) mat.onBeforeCompile = src.onBeforeCompile;
    if (src.customProgramCacheKey) mat.customProgramCacheKey = src.customProgramCacheKey;
    var inst = new THREE.InstancedMesh(mesh.geometry.clone(), mat, 32);
    inst.name = kind.prefix + key.slice(kindId.length + 1).replace(/\|/g, '-') + '-batch';
    /* render-only proxy: scene rays find each vehicle's own meshes */
    inst.raycast = function () {};
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    /* matrices are rewritten every frame; a batch bounding sphere
       would either cull visible vehicles or draw the whole map */
    inst.frustumCulled = false;
    inst.castShadow = mesh.castShadow;
    inst.receiveShadow = mesh.receiveShadow;
    inst.renderOrder = mesh.renderOrder;
    inst.count = 0;
    inst.visible = false;
    scene.add(inst);
    var b = { mesh: inst, capacity: 32, shown: false, warmed: false };
    vehicleBatches[key] = b;
    return b;
  }

  function growBatch(b) {
    var old = b.mesh;
    var mesh = new THREE.InstancedMesh(old.geometry, old.material, b.capacity * 2);
    mesh.name = old.name;
    mesh.raycast = function () {};
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = old.castShadow;
    mesh.receiveShadow = old.receiveShadow;
    mesh.renderOrder = old.renderOrder;
    mesh.count = old.count;
    mesh.instanceMatrix.array.set(old.instanceMatrix.array.subarray(0, old.count * 16));
    mesh.visible = old.visible;
    scene.add(mesh);
    scene.remove(old);
    if (typeof old.dispose === 'function') old.dispose();
    b.mesh = mesh;
    b.capacity *= 2;
  }

  function entryFor(v) {
    for (var i = 0; i < vehicleEntries.length; i++) {
      if (vehicleEntries[i].v === v) return vehicleEntries[i];
    }
    return null;
  }

  /* a batch draws one shape: each body has its own */
  function bodyKey(v) {
    var body = v.mesh.userData.variant;
    return body && body !== 'sedan' ? '|' + body : '';
  }

  function registerVehicle(v, kindId) {
    var kind = BATCH_KINDS[kindId];
    var meshes = [];
    v.mesh.traverse(function (o) {
      if (o.isMesh && !o.damageBase && kind.regex.test(o.name || '')) meshes.push(o);
    });
    if (meshes.length !== kind.count) return;
    var e = { v: v, kind: kindId, parts: [] };
    for (var i = 0; i < meshes.length; i++) {
      var p = { mesh: meshes[i], mat: meshes[i].material,
        visible: meshes[i].visible, batched: true,
        paint: meshes[i].name === 'body-paint' };
      e.parts.push(p);
      /* create the batch now so its program warms up behind the menu */
      var key = kindId + '|' + kind.key(p) + bodyKey(v);
      if (!vehicleBatches[key]) makeBatch(key, kindId, p.mesh);
    }
    vehicleEntries.push(e);
    installBatchWrap();
  }

  function unbatchEntry(e) {
    for (var i = 0; i < e.parts.length; i++) {
      var p = e.parts[i];
      if (p.batched) {
        p.mesh.visible = p.visible;
        p.batched = false;
      }
    }
  }

  function clearVehicleBatches() {
    for (var i = 0; i < vehicleEntries.length; i++) unbatchEntry(vehicleEntries[i]);
    vehicleEntries.length = 0;
    for (var key in vehicleBatches) {
      vehicleBatches[key].mesh.count = 0;
      vehicleBatches[key].mesh.visible = false;
    }
  }

  /* Once per frame, after every vehicle has its final pose: drop
   * vehicles that left the fleet, unbatch parts whose material changed,
   * register new vehicles and refresh their world matrices. The
   * instance matrices themselves are written at render time, where the
   * camera is known. */
  function syncVehicleBatches() {
    if (!hardwareGPU() || !scene) return;
    var i, j, e, p, v, kindId;
    for (i = vehicleEntries.length - 1; i >= 0; i--) {
      e = vehicleEntries[i];
      if (e.v.dead || !e.v.mesh || !e.v.mesh.parent ||
          (vehicles.indexOf(e.v) < 0 && wrecks.indexOf(e.v) < 0)) {
        unbatchEntry(e);
        vehicleEntries.splice(i, 1);
        continue;
      }
      /* a burnt-out car wears charred material clones: its parts keep
         their own draws from then on */
      for (j = 0; j < e.parts.length; j++) {
        p = e.parts[j];
        if (p.batched && (p.mesh.damageBase || p.mesh.material !== p.mat ||
            e.v.mesh.userData.damaged)) {
          p.mesh.visible = p.visible;
          p.batched = false;
        }
      }
    }
    for (i = 0; i < vehicles.length; i++) {
      v = vehicles[i];
      if (v.dead || !v.mesh || !v.mesh.parent || entryFor(v) || v.mesh.userData.damaged) continue;
      kindId = v.type === 'van' ? 'van' : v.type === 'sedan' ? 'sedan' : null;
      if (kindId) registerVehicle(v, kindId);
    }
    for (i = 0; i < vehicleEntries.length; i++) {
      vehicleEntries[i].v.mesh.updateMatrixWorld(true);
    }
  }

  /* Render time, camera known: write one instance per batched part
   * inside the drawing camera's frustum and hide that part, so the
   * shared batch draws it instead. A part outside the frustum is left
   * visible and untouched — the renderer culls it from the main pass
   * and still draws it into the shadow map exactly as before. Vehicles
   * under a hidden root (card vignettes) stay out entirely. Between
   * renders every vehicle is back to its own meshes, so shots and scene
   * walks see the old tree. */
  function renderVehicleBatches(camera) {
    if (!batchFrustum) {
      batchFrustum = new THREE.Frustum();
      batchProjMatrix = new THREE.Matrix4();
      batchSphere = new THREE.Sphere();
    }
    camera.updateMatrixWorld();
    batchProjMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    batchFrustum.setFromProjectionMatrix(batchProjMatrix);
    var i, j, key, e, p, b, kind;
    for (key in vehicleBatches) {
      vehicleBatches[key].mesh.count = 0;
      vehicleBatches[key].shown = false;
    }
    for (i = 0; i < vehicleEntries.length; i++) {
      e = vehicleEntries[i];
      kind = BATCH_KINDS[e.kind];
      for (j = 0; j < e.parts.length; j++) {
        p = e.parts[j];
        if (!p.batched) continue;
        /* same tests the renderer itself applies per object: an
           invisible ancestor prunes the subtree, layers cull per object */
        if (!visibleChain(p.mesh) || !p.mesh.layers.test(camera.layers)) continue;
        if (!p.mesh.geometry.boundingSphere) p.mesh.geometry.computeBoundingSphere();
        batchSphere.copy(p.mesh.geometry.boundingSphere).applyMatrix4(p.mesh.matrixWorld);
        if (!batchFrustum.intersectsSphere(batchSphere)) continue;
        /* the key is recomputed every frame: a braking car or an
           arrived colormap routes its paint to another batch */
        key = e.kind + '|' + kind.key(p) + bodyKey(e.v);
        b = vehicleBatches[key] || makeBatch(key, e.kind, p.mesh);
        if (b.mesh.count >= b.capacity) growBatch(b);
        b.mesh.setMatrixAt(b.mesh.count++, p.mesh.matrixWorld);
        p.mesh.visible = false;
        b.shown = true;
        /* the lamps are switched on the car's own material; the shared
           batch mirrors it (cars in one batch agree on it) */
        if (p.mesh.material.emissive) b.mesh.material.emissiveIntensity = p.mesh.material.emissiveIntensity;
      }
    }
    for (key in vehicleBatches) {
      b = vehicleBatches[key];
      /* The instanced shaders are built on the first draw. Do that at once,
         behind the menu, with a vehicle of size zero, not when the first
         one comes into view in play (a 0.1 s freeze). */
      if (!b.warmed) {
        b.warmed = true;
        if (!b.mesh.count) {
          b.mesh.setMatrixAt(b.mesh.count++, new THREE.Matrix4().makeScale(0, 0, 0));
          b.shown = true;
        }
      }
      b.mesh.instanceMatrix.needsUpdate = true;
      b.mesh.visible = b.shown && b.mesh.count > 0;
    }
  }

  function restoreVehicleBatches() {
    var i, j, key;
    for (i = 0; i < vehicleEntries.length; i++) {
      var e = vehicleEntries[i];
      for (j = 0; j < e.parts.length; j++) {
        var p = e.parts[j];
        if (p.batched) p.mesh.visible = p.visible;
      }
    }
    for (key in vehicleBatches) vehicleBatches[key].mesh.visible = false;
  }

  function installBatchWrap() {
    if (batchWrapInstalled || !RC.core || !RC.core.renderer) return;
    var r = RC.core.renderer;
    var orig = r.render.bind(r);
    r.render = function (s, camera) {
      var on = vehicleEntries.length > 0 && hardwareGPU() && !!camera;
      if (on) renderVehicleBatches(camera);
      try {
        orig(s, camera);
      } finally {
        if (on) restoreVehicleBatches();
      }
    };
    batchWrapInstalled = true;
  }

  function init(s) {
    scene = s || null;
    buildGraphData();
    spawnInitial();
  }

  function reset() {
    if (RC.trafficDetours) RC.trafficDetours.reset();
    clearVehicleBatches();
    for (var i = 0; i < vehicles.length; i++) removeVehicle(vehicles[i]);
    /* keep the same array objects: the exported references must stay
       live across resets */
    vehicles.length = 0;
    for (var w = wrecks.length - 1; w >= 0; w--) removeVehicle(wrecks[w]);
    wrecks.length = 0;
    sirenType = null;
    if (RC.audio && typeof RC.audio.siren === 'function') {
      try { RC.audio.siren(); } catch (e) {}
    }
    emergencyCooldown = { ambulance: 0, firetruck: 0 };
    if (!graph) buildGraphData();
    spawnInitial();
  }

  /* police.js owns flagged cruisers only while play is running. A round
     that ends mid-pursuit retires them instead of freezing off-graph or
     teleporting them back to a stale edge when traffic resumes. */
  function directOwned(v) {
    if (!v.directPursuit) return false;
    if (RC.app && typeof RC.app.getState === 'function') {
      var state = RC.app.getState();
      if (state === 'menu' || state === 'passed' || state === 'busted') {
        v.directPursuit = false;
        v.dead = true;
        return false;
      }
    }
    return true;
  }

  /* Visual completion for a cruiser after police.js moves it directly.
     The ordinary loops skip flagged cars, so this keeps their wheels,
     kerb pose, headlights and brake lights in the same order as traffic. */
  function finishDirectVehicle(v, dt) {
    if (!v || v.dead || !v.mesh) return;
    spinWheels(v, dt);
    rideKerb(v);
    flashLights(v);
    updateLights(v);
    updateBrakeLights(v);
  }

  function update(dt) {
    if (dt <= 0) return;
    time += dt;
    if (!graph) buildGraphData();
    if (!graph) return;
    if (RC.lanPopulation && RC.lanPopulation.guest()) return;   /* mirror() */
    var i;
    if (RC.trafficTrips) RC.trafficTrips.frame();
    var left = RC.car && RC.car.standing ? RC.car.standing() : [];
    if (RC.trafficDetours) RC.trafficDetours.frame(dt, detourNet);
    for (i = 0; i < vehicles.length; i++) {
      if (!vehicles[i].dead && !directOwned(vehicles[i]) && !vehicles[i].dead) {
        var v = vehicles[i];
        if (v === RC.vehicleEntry.vehicle && !v.skid) continue;
        standing = RC.trafficDetours ? RC.trafficDetours.obstacles(v, left, vehicles) : left;
        var sweep = v.type === 'cruiser' && !v.skid && RC.police && RC.police.driveCruiser;
        if (sweep) sweep(v, dt, updateVehicle);
        else updateVehicle(v, dt);
        steer(v, dt);
        if (!v.dead && !v.driverOut && Math.abs(v.speed) < 0.05 &&
            !RC.aiVehicleDamage.mobile(v.mesh) &&
            (!RC.police || !RC.police.ownsCruiser(v)) &&
            RC.pedestrians && typeof RC.pedestrians.bailOut === 'function') {
          v.driverOut = true;
          RC.pedestrians.bailOut(v.x, v.z, Math.atan2(-v.fx, -v.fz),
            v.type === 'cruiser');
        }
      }
    }
    standing = left;
    /* sweep dead vehicles */
    for (i = vehicles.length - 1; i >= 0; i--) {
      if (vehicles[i].dead) {
        if (vehicles[i].emergency) {
          emergencyCooldown[vehicles[i].type] = time + 25;
        }
        removeVehicle(vehicles[i]);
        vehicles.splice(i, 1);
      }
    }
    updateWrecks();
    for (i = 0; i < vehicles.length; i++) {
      if (directOwned(vehicles[i])) continue;
      rideKerb(vehicles[i]);
      flashLights(vehicles[i]);
      updateLights(vehicles[i]);
      updateBrakeLights(vehicles[i]);
      indicate(vehicles[i]);
    }
    if (RC.models && RC.models.trafficIndicators) RC.models.trafficIndicators.sweep();
    /* every frame, so the total stays in its band while far vehicles
       are recycled (cheap when at target: three count passes) */
    maintain();
    updateSiren();
    syncVehicleBatches();
  }

  function indicate(v) {
    if (RC.models && RC.models.trafficIndicators && !v.dead) RC.models.trafficIndicators.update(v, time);
  }

  /* A guest's traffic: the cars the host names, eased to where it has
     them. Nothing here drives. */
  function mirror(rows, dt) {
    /* the host's clock does not run here: this one times the flashing */
    time += dt;
    var have = {}, i, v;
    for (i = vehicles.length - 1; i >= 0; i--) {
      v = vehicles[i];
      if (v.net) have[v.net] = v;
      else { removeVehicle(v); vehicles.splice(i, 1); }
    }
    var k = Math.min(1, dt * 12);
    rows.forEach(function (r) {
      var c = have[r.id];
      if (!c) {
        var mesh = buildMesh(r.type, r.colour);
        if (scene) scene.add(mesh);
        mesh.userData.net = r.id;
        c = { net: r.id, mesh: mesh, type: r.type, x: r.x, z: r.z, h: r.h, speed: 0, area: 'lan',
          emergency: r.type === 'ambulance' || r.type === 'firetruck', phase: 0.5,
          swerve: 0, swerveTarget: 0, age: 0, progress: 0, dead: false };
        vehicles.push(c);
      }
      delete have[r.id];
      if (c.over) return;                /* lies where vehicle-roll.js has it */
      var jump = Math.hypot(r.x - c.x, r.z - c.z) > 8;
      var x = jump ? r.x : c.x + (r.x - c.x) * k, z = jump ? r.z : c.z + (r.z - c.z) * k;
      c.speed = jump ? 0 : Math.hypot(x - c.x, z - c.z) / dt;
      c.x = x; c.z = z;
      c.h += Math.atan2(Math.sin(r.h - c.h), Math.cos(r.h - c.h)) * (jump ? 1 : k);
      c.fx = -Math.sin(c.h); c.fz = -Math.cos(c.h);
      c.mesh.position.set(c.x, 0, c.z);
      c.mesh.rotation.y = c.h;
      /* rows carry no height: the guest's own road and kerbs pose it, from
         the same x, z and heading */
      rideKerb(c);
      c.mesh.userData.sirenActive = r.siren;
      spinWheels(c, dt);
      flashLights(c);
      updateLights(c);
      c.indicatorIntent = r.signal;
      indicate(c);
      if (r.over && RC.vehicleRoll) c.over = RC.vehicleRoll.topple(c.mesh, r.over);
    });
    for (i = vehicles.length - 1; i >= 0; i--) {
      if (have[vehicles[i].net] === vehicles[i]) {
        removeVehicle(vehicles[i]);
        vehicles.splice(i, 1);
      }
    }
    if (RC.models && RC.models.trafficIndicators) RC.models.trafficIndicators.sweep();
    updateSiren();
    syncVehicleBatches();
  }

  /* far from the host and from every friend */
  function farFromFriends(x, z, far) {
    return !RC.lanPopulation || RC.lanPopulation.watchers().every(function (w) {
      return Math.hypot(x - w.x, z - w.z) > far;
    });
  }

  return {
    gapBehind: gapBehind,
    mirror: mirror,
    build: buildMesh,
    init: init,
    update: update,
    reset: reset,
    vehicles: vehicles,
    wrecks: wrecks,
    spawnEmergency: spawnEmergency,
    finishDirectVehicle: finishDirectVehicle,
    redirectTurn: redirectTurn,
    recover: recover,
    dentRear: dentRear,
    removeVehicle: removeVehicle
  };
})();
