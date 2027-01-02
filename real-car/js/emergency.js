/* Real Car — emergency dispatch: ambulances and fire engines respond.
 *
 * RC.emergency = { init(), update(dt), active(), reset() }
 *
 * Event source: a seeded random schedule (own mulberry32 stream, fixed
 * seed, so every reload replays the same timeline) raises emergencies —
 * a building fire (fire engine) and a person down at a road node
 * (ambulance), alternating — and a shot-at-person report arriving
 * through the police module dispatches an ambulance momentarily.
 *
 * Dispatch: picks the nearest free vehicle of the needed type from the
 * traffic module's exposed vehicle list; when none is free it requests
 * one through the traffic module's request spawn (spawnEmergency), so
 * an emergency brings its own unit instead of waiting for the occasional
 * ambient schedule. It sets mesh.userData.sirenActive = true (the only
 * siren source — the traffic module then owns the light right-of-way,
 * the same-lane yield, the lightbar and the siren sound; consumed, not
 * duplicated here), clears any ambient lifetime on the unit (a
 * dispatched unit is never recycled mid-response), drives it to the
 * scene along the road graph, and clears when the service time ends:
 * siren off, fire out, vehicle released back to roaming with a leaving
 * time counted on this module's own clock (traffic.js keeps a private,
 * diverging clock, so an absolute ambientUntil cannot be set from here)
 * handing the unit to traffic's own sweep when the
 * time expires, out of view when possible. Arrival is
 * reaching the scene point itself (a shot or a person down can sit
 * mid-edge) or its road node (a building set back from the road). The
 * scene node is kept in its own field (sceneNode) — the walking head
 * node moves along the path and is never reused as the scene, so a
 * re-queued emergency paths to the scene, not to a waypoint. A fire
 * keeps burning until an engine arrives.
 *
 * Driving: the traffic module owns all motion (speed, lights,
 * avoidance, placement). This module only steers at node arrivals:
 * when the traffic module chooses the next edge at a node, this module
 * re-aims the unit onto the computed path through the traffic module's
 * redirectTurn (the police.js pattern), which rebuilds the corner
 * curve instead of snapping the heading. update(dt) must run after
 * RC.traffic.update(dt) every frame.
 *
 * Shot at a person: the police module exposes no event hook, so init()
 * wraps RC.police.report once and observes 'personHarm' events with a
 * pedestrian victim (the shot report from the weapons module), then
 * always calls through — the wanted-level response stays entirely with
 * the police module. Without the police module this path is dormant.
 * Repeated hits close to an open shot emergency join it instead of
 * stacking new ones — one ambulance per scene.
 *
 * Fire: a building-fire emergency ignites through the fire module when
 * it is present (RC.fire.ignite) and puts it out through the per-fire
 * seam (RC.fire.extinguish) when the engine arrives — ending a fire is
 * a dispatch decision, and only this emergency's own fire is put out.
 * The fire burns at the building wall facing the nearest road (wallSpot
 * below), size about 6, so it is visible from the road day and night —
 * not at the footprint center, where a small flame hides inside the
 * walls. Without the fire module, a documented emissive flame column
 * (this file) marks the scene instead at the same wall spot.
 * The fire module's own update(dt) must
 * be called by the frame loop for its effect to animate.
 *
 * Wiring: load after the traffic and police modules; call init() once
 * and update(dt) every frame after RC.traffic.update(dt). On a new
 * round the shell calls reset() (puts out every burning fire, releases
 * every dispatched unit and empties the list) — that round-start call
 * belongs to the shell/join, not this file. Nothing else calls this
 * module yet.
 *
 * Known gap: no pedestrian module exists yet, so a person-down
 * emergency dispatches to a road-node point with no person visual —
 * the responding vehicle is the visible response.
 *
 * Deterministic: own mulberry32 stream with a fixed seed; the schedule,
 * scene picks and service times replay identically every reload.
 *
 * Classic script, self-registers on window.RC. THREE inside function
 * bodies only. file:// safe.
 */
window.RC = window.RC || {};
RC.emergency = (function () {
  'use strict';

  /* Own random stream (mulberry32), distinct seed from the traffic
   * module's, so the two schedules never share state. */
  var rngState = 20261228;
  function rand() {
    rngState |= 0;
    rngState = (rngState + 0x6D2B79F5) | 0;
    var t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  var FIRST_MIN = 60, FIRST_MAX = 100;    /* first random emergency, s */
  var GAP_MIN = 100, GAP_MAX = 160;        /* between random ones, s */
  var SERVICE_MIN = 6, SERVICE_MAX = 12;   /* on-scene stay, s */
  var SHOT_SERVICE_MIN = 4, SHOT_SERVICE_MAX = 8;  /* "momentarily", s */
  var ARRIVE_DIST = 12;                    /* m, arrival radius at node */
  var FORCE_WAIT = 20;                     /* s a call waits before the farthest-point fallback */
  var SHOT_JOIN_DIST = 20;                 /* m, repeated hits join an open shot */
  var BARRIER_NODES = { H1: true, H5: true };  /* road-closed ends */

  var time = 0;
  var seeded = false;
  var wrapped = false;
  var nextRandomAt = 0;
  var randomCount = 0;
  var emergencies = [];
  var markers = [];
  var leaving = [];       /* released units waiting out their leaving time */
  var scene = null;

  function graph() { return RC.data && RC.data.graph; }

  function discover() {
    if (!scene && RC.core && RC.core.scene) scene = RC.core.scene;
    return !!scene;
  }

  /* ---------- graph helpers ---------- */

  function nodes() { var g = graph(); return g ? g.nodes : null; }
  function edges() { var g = graph(); return g ? g.edges : null; }

  function nearestNode(x, z) {
    var ns = nodes();
    if (!ns) return null;
    var best = null, bestD = Infinity;
    for (var id in ns) {
      if (!ns.hasOwnProperty(id) || BARRIER_NODES[id]) continue;
      var dx = ns[id].x - x, dz = ns[id].z - z;
      var d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = id; }
    }
    return best;
  }

  function nodePos(id) {
    var ns = nodes();
    return ns && ns[id] ? ns[id] : null;
  }

  /* Edge connecting a->b in the direction of travel (one-way respected). */
  function findEdge(a, b) {
    var es = edges();
    if (!es) return null;
    for (var i = 0; i < es.length; i++) {
      var e = es[i];
      if (e.a === a && e.b === b) return e;
      if (e.a === b && e.b === a && !e.oneWay) return e;
    }
    return null;
  }

  /* Breadth-first node path from -> to over the road graph.
   * Returns [from, ..., to] or null when unreachable. */
  function bfsPath(from, to) {
    var es = edges();
    if (!es || !from || !to) return null;
    if (from === to) return [from];
    var prev = {};
    var seen = {};
    seen[from] = true;
    var queue = [from];
    while (queue.length) {
      var cur = queue.shift();
      for (var i = 0; i < es.length; i++) {
        var e = es[i], next = null;
        if (e.a === cur) next = e.b;
        else if (e.b === cur && !e.oneWay) next = e.a;
        if (!next || seen[next] || BARRIER_NODES[next]) continue;
        seen[next] = true;
        prev[next] = cur;
        if (next === to) {
          var path = [to];
          var p = cur;
          while (p !== undefined && p !== from) { path.unshift(p); p = prev[p]; }
          path.unshift(from);
          return path;
        }
        queue.push(next);
      }
    }
    return null;
  }

  /* ---------- scene markers (fallback when the fire module is absent) ---------- */

  function addMarker(x, z) {
    if (!discover()) return null;
    var group = new THREE.Group();
    group.position.set(x, 0, z);
    var mat = new THREE.MeshStandardMaterial({
      color: 0x000000, emissive: 0xff7a1a, emissiveIntensity: 1.6,
      roughness: 1, flatShading: true
    });
    /* A flame column, not a ground marker: building models sit at the
       ground center of their footprint, so a low marker would be hidden
       inside the walls. Stacked cones rise past typical rooftops (house
       walls 5-10 m plus gable) so the burning scene stays visible. */
    var levels = [
      [1.2, 0.55, 1.8], [3.4, 0.5, 2.0], [5.6, 0.44, 2.2],
      [7.8, 0.36, 2.4], [10.0, 0.28, 2.6], [12.2, 0.2, 2.8]
    ];
    for (var i = 0; i < levels.length; i++) {
      var cone = new THREE.Mesh(
        new THREE.ConeGeometry(levels[i][1], levels[i][2], 6), mat);
      cone.position.set((i % 2) * 0.3 - 0.15, levels[i][0], (i % 3) * 0.2 - 0.2);
      group.add(cone);
    }
    scene.add(group);
    var marker = { group: group, mat: mat, phase: rand() * 6.28 };
    markers.push(marker);
    return marker;
  }

  function removeMarker(marker) {
    if (!marker) return;
    var i = markers.indexOf(marker);
    if (i >= 0) markers.splice(i, 1);
    if (marker.group.parent) marker.group.parent.remove(marker.group);
  }

  function flickerMarkers() {
    for (var i = 0; i < markers.length; i++) {
      var m = markers[i];
      var f = 1 + 0.18 * Math.sin(time * 13 + m.phase) + 0.08 * Math.sin(time * 29 + m.phase * 2);
      m.group.scale.set(1, f, 1);
      m.mat.emissiveIntensity = 1.3 + 0.5 * f;
    }
  }

  /* ---------- fire consumption ---------- */

  function fireModule() {
    return (RC.fire && typeof RC.fire.ignite === 'function') ? RC.fire : null;
  }

  function igniteScene(e) {
    var fire = fireModule();
    if (fire) {
      fire.ignite(e.x, e.z, e.size);
    } else {
      e.marker = addMarker(e.x, e.z);
    }
    e.burning = true;
  }

  function extinguishScene(e) {
    if (!e.burning) return;          /* never touch another emergency's fire */
    e.burning = false;
    var fire = fireModule();
    if (fire && typeof fire.extinguish === 'function') {
      fire.extinguish(e.x, e.z);
    } else if (e.marker) {
      removeMarker(e.marker);
      e.marker = null;
    }
  }

  /* ---------- emergencies ---------- */

  function isDispatched(v) {
    for (var i = 0; i < emergencies.length; i++) {
      var e = emergencies[i];
      if (e.vehicle === v && (e.phase === 'driving' || e.phase === 'service')) return true;
    }
    return false;
  }

  /* The built placement object at (x, z), for its measured footprint
     (userData.size = full extents; the models convention grounds every
     building at its footprint center). */
  function placedBuildingAt(x, z) {
    var scene = RC.core && RC.core.scene;
    if (!scene || typeof scene.traverse !== 'function') return null;
    var found = null;
    scene.traverse(function (o) {
      if (found || !o.userData || !o.userData.size) return;
      if (Math.abs(o.position.x - x) < 0.01 && Math.abs(o.position.z - z) < 0.01) found = o;
    });
    return found;
  }

  /* Where a building fire should burn: the wall facing the nearest
     road, not the footprint center (a mid-house flame is invisible
     from outside). Steps from the center towards the
     nearest road point by the wall distance along that direction
     (ray vs the rotated footprint box), plus a hand's width so the
     flames lick out of the wall. Falls back to the center when the
     built object or the road query is unavailable. */
  function wallSpot(b) {
    var obj = placedBuildingAt(b.x, b.z);
    var road = (RC.world && typeof RC.world.nearestRoad === 'function')
      ? RC.world.nearestRoad({ x: b.x, z: b.z }) : null;
    if (!obj || !obj.userData.size || !road || !road.point) return { x: b.x, z: b.z };
    var dx = road.point.x - b.x, dz = road.point.z - b.z;
    var dl = Math.sqrt(dx * dx + dz * dz);
    if (dl < 0.001) return { x: b.x, z: b.z };
    dx /= dl; dz /= dl;
    var rot = obj.rotation.y || 0;
    var cs = Math.cos(rot), sn = Math.sin(rot);
    var lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
    var sz = obj.userData.size;
    var tx = Math.abs(lx) > 0.0001 ? (sz.x / 2) / Math.abs(lx) : Infinity;
    var tz = Math.abs(lz) > 0.0001 ? (sz.z / 2) / Math.abs(lz) : Infinity;
    var reach = Math.min(tx, tz);
    if (!isFinite(reach)) return { x: b.x, z: b.z };
    reach += 0.3;
    return { x: b.x + dx * reach, z: b.z + dz * reach };
  }

  function raiseFire() {
    var list = (RC.data && RC.data.placements) || [];
    var buildings = [];
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].model || '').indexOf('buildings.') === 0) buildings.push(list[i]);
    }
    if (!buildings.length) return;
    var b = buildings[Math.floor(rand() * buildings.length) % buildings.length];
    var spot = wallSpot(b);
    var e = {
      kind: 'fire', x: spot.x, z: spot.z,
      node: nearestNode(b.x, b.z),
      size: 5 + rand() * 2,
      service: SERVICE_MIN + rand() * (SERVICE_MAX - SERVICE_MIN),
      phase: 'pending', vehicle: null, marker: null,
      waitFrom: time
    };
    if (!e.node) return;
    e.sceneNode = e.node;   /* the scene node never moves; e.node walks the path */
    igniteScene(e);           /* the fire exists from the moment it starts */
    emergencies.push(e);
  }

  function raisePerson() {
    var ns = nodes();
    if (!ns) return;
    var ids = [];
    for (var id in ns) {
      if (ns.hasOwnProperty(id) && !BARRIER_NODES[id]) ids.push(id);
    }
    if (!ids.length) return;
    var id = ids[Math.floor(rand() * ids.length) % ids.length];
    var n = ns[id];
    var e = {
      kind: 'person',
      x: n.x + (rand() - 0.5) * 10,
      z: n.z + (rand() - 0.5) * 10,
      node: id,
      sceneNode: id,
      service: SERVICE_MIN + rand() * (SERVICE_MAX - SERVICE_MIN),
      phase: 'pending', vehicle: null, marker: null,
      waitFrom: time
    };
    emergencies.push(e);
  }

  function raiseShot(x, z) {
    /* Repeated hits close to an open shot join it instead of stacking
       new emergencies — one ambulance per scene. */
    for (var i = 0; i < emergencies.length; i++) {
      var o = emergencies[i];
      if (o.kind !== 'shot' || o.phase === 'done') continue;
      var ox = o.x - x, oz = o.z - z;
      if (ox * ox + oz * oz < SHOT_JOIN_DIST * SHOT_JOIN_DIST) return;
    }
    var node = nearestNode(x, z);
    if (!node) return;
    emergencies.push({
      kind: 'shot', x: x, z: z, node: node, sceneNode: node,
      service: SHOT_SERVICE_MIN + rand() * (SHOT_SERVICE_MAX - SHOT_SERVICE_MIN),
      phase: 'pending', vehicle: null, marker: null,
      waitFrom: time
    });
  }

  function raiseRandom() {
    /* Alternate the two random kinds so both see service early. */
    if (randomCount % 2 === 0) raiseFire(); else raisePerson();
    randomCount += 1;
  }

  /* ---------- dispatch ---------- */

  function tryDispatch(e) {
    var need = e.kind === 'fire' ? 'firetruck' : 'ambulance';
    var vs = (RC.traffic && RC.traffic.vehicles) || [];
    var best = null, bestD = Infinity;
    for (var i = 0; i < vs.length; i++) {
      var v = vs[i];
      if (v.dead || v.type !== need || !RC.aiVehicleDamage.mobile(v.mesh) || isDispatched(v)) continue;
      var dx = v.x - e.x, dz = v.z - e.z;
      var d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = v; }
    }
    if (!best && RC.traffic && typeof RC.traffic.spawnEmergency === 'function') {
      /* No free unit: the emergency brings its own (request spawn).
         A call that has waited FORCE_WAIT seconds falls back to the
         farthest starting point, even in view. */
      var force = e.waitFrom !== undefined && time - e.waitFrom >= FORCE_WAIT;
      best = RC.traffic.spawnEmergency(need, force);
    }
    if (!best || !best.mesh) return;   /* still none: wait and retry */

    var path = bfsPath(best.dir > 0 ? best.edge.b : best.edge.a, e.sceneNode);
    if (!path) return;                  /* unreachable: keep waiting */

    /* A dispatched unit stays on the map until released: clear any
       ambient lifetime (the traffic module already exempts siren-active
       units from the far recycle). */
    delete best.ambientUntil;
    e.vehicle = best;
    e.path = path;
    e.pathIndex = 0;
    e.node = path[0];                   /* node the vehicle heads to now */
    e.lastEdge = best.edge;
    e.lastDir = best.dir;
    e.lastProgress = best.progress;
    e.phase = 'driving';
    if (best.mesh.userData) best.mesh.userData.sirenActive = true;
  }

  /* At the scene: within reach of the scene point itself (a shot or a
   person down can sit mid-edge, far from any node) or of the node the
   path ends at (a building set back from the road). */
  function atScene(e, v) {
    var dx = v.x - e.x, dz = v.z - e.z;
    if (dx * dx + dz * dz < 14 * 14) return true;
    var np = nodePos(e.sceneNode);
    if (np) {
      var nx = v.x - np.x, nz = v.z - np.z;
      if (nx * nx + nz * nz < ARRIVE_DIST * ARRIVE_DIST) return true;
    }
    return false;
  }

  /* When the path ends at the scene node but the scene point still lies
   * out on an edge (mid-edge shot, building beside the road), extend one
   * leg into that edge: project the scene point onto each incident edge
   * and take the one whose segment contains it within road distance. */
  function extensionLeg(e) {
    var es = edges(), np = nodePos(e.sceneNode);
    if (!es || !np) return null;
    var best = null, bestPerp = 14;
    for (var i = 0; i < es.length; i++) {
      var ed = es[i], other = null;
      if (ed.a === e.sceneNode) other = ed.b;
      else if (ed.b === e.sceneNode && !ed.oneWay) other = ed.a;
      if (!other || BARRIER_NODES[other]) continue;
      var op = nodePos(other);
      if (!op) continue;
      var vx = op.x - np.x, vz = op.z - np.z;
      var len2 = vx * vx + vz * vz;
      if (len2 < 1) continue;
      var t = ((e.x - np.x) * vx + (e.z - np.z) * vz) / len2;
      if (t <= 0.02 || t >= 0.98) continue;
      var dx = e.x - (np.x + vx * t), dz = e.z - (np.z + vz * t);
      var perp = Math.sqrt(dx * dx + dz * dz);
      if (perp < bestPerp) {
        bestPerp = perp;
        best = { edge: ed, next: other, dir: ed.a === e.sceneNode ? 1 : -1 };
      }
    }
    return best;
  }

  /* Re-aim onto a path edge the police.js way: when the traffic module's
   * own choice this frame already is that edge and direction, keep it —
   * its curve is already the right one; otherwise rebuild the corner
   * curve onto the path edge through redirectTurn instead of snapping
   * the exposed fields. */
  function aimAt(v, edge, dir) {
    if (edge.a === v.edge.a && edge.b === v.edge.b && dir === v.dir) return true;
    if (RC.traffic && typeof RC.traffic.redirectTurn === 'function') {
      return RC.traffic.redirectTurn(v, edge, dir) !== false;
    }
    v.edge = edge;
    v.dir = dir;
    v.progress = 0;
    return true;
  }

  /* Steering: only at node arrivals. The traffic module chooses a random
   * next edge when a vehicle reaches a node; we detect that choice (edge,
   * direction or progress discontinuity) and re-aim the unit onto the
   * path. Everything else — speed, lights, right-of-way,
   * avoidance, placement — stays with the traffic module. */
  function steer(e) {
    var v = e.vehicle;
    if (!v || v.dead || !v.mesh || !RC.aiVehicleDamage.mobile(v.mesh)) {
      /* The unit was recycled mid-run. A fire that already burned out
       * stays out; otherwise re-queue — a fire keeps burning until an
       * engine actually arrives. */
      if (v && v.mesh && v.mesh.userData) silence(v);
      e.vehicle = null;
      if (e.kind === 'fire' && !e.burning) clearEmergency(e);
      else e.phase = 'pending';
      return;
    }
    var finalLeg = e.pathIndex >= e.path.length - 1;
    /* Within reach of the scene point on any leg: stop there. */
    var dx = v.x - e.x, dz = v.z - e.z;
    if (dx * dx + dz * dz < 14 * 14) { arrive(e); return; }
    var arrived = (v.edge !== e.lastEdge) || (v.dir !== e.lastDir) ||
                  (v.progress < e.lastProgress - 1);
    if (arrived) {
      /* The vehicle reached e.node; walk the path one leg further. */
      var aimed = true;
      if (finalLeg) {
        /* Path end at the scene node: extend into the edge the scene
         * point lies on, or stop here when it is off the road. */
        var ext = extensionLeg(e);
        if (!ext) { arrive(e); return; }
        aimed = aimAt(v, ext.edge, ext.dir);
        if (aimed) {
          e.node = ext.next;
          e.path.push(ext.next);
          e.pathIndex += 1;
        }
      } else {
        var next = e.path[e.pathIndex + 1];
        var edge = findEdge(e.node, next);
        if (!edge) {
          /* Path broke (should not happen: same edge set as the search):
           * release the unit and re-queue the emergency. */
          releaseUnit(v);
          e.vehicle = null;
          if (e.kind === 'fire' && !e.burning) clearEmergency(e);
          else e.phase = 'pending';
          return;
        }
        aimed = aimAt(v, edge, edge.a === e.node ? 1 : -1);
        if (aimed) {
          e.node = next;
          e.pathIndex += 1;
        }
      }
      if (!aimed) {
        /* The re-aim was refused: the unit is no longer at the path
         * node (a stale leg). Re-plan from the node it drives to, the
         * same reset the on-scene drift resume uses. */
        var from = v.dir > 0 ? v.edge.b : v.edge.a;
        var replan = bfsPath(from, e.sceneNode);
        if (replan) { e.path = replan; e.pathIndex = 0; e.node = replan[0]; }
      }
    }
    e.lastEdge = v.edge;
    e.lastDir = v.dir;
    e.lastProgress = v.progress;
  }

  function arrive(e) {
    e.phase = 'service';
    e.serviceUntil = time + e.service;
    if (e.kind === 'fire') extinguishScene(e);  /* engine on scene: fire out */
  }

  function serviceTick(e) {
    var v = e.vehicle;
    if (!v || v.dead || !v.mesh) {
      if (v && v.mesh && v.mesh.userData) silence(v);
      e.vehicle = null;
      if (e.kind === 'fire' && !e.burning) clearEmergency(e);
      else e.phase = 'pending';
      return;
    }
    v.speed = 0;                       /* hold on scene; traffic re-accels */
    if (!atScene(e, v)) {
      /* drifted off (traffic keeps rolling): resume steering */
      e.phase = 'driving';
      e.path = bfsPath(v.dir > 0 ? v.edge.b : v.edge.a, e.sceneNode);
      e.pathIndex = 0;
      if (!e.path) { e.phase = 'service'; return; }
      e.node = e.path[0];
      e.lastEdge = v.edge;
      e.lastDir = v.dir;
      e.lastProgress = v.progress;
      return;
    }
    if (time >= e.serviceUntil) clearEmergency(e);
  }

  /* Releasing a live unit back to roaming: siren off and a leaving time
   * counted HERE, on this module's own clock. traffic.js keeps its own
   * clock and does not expose it; the two clocks diverge after a restart
   * (this module resets its time, traffic does not) and over menu time
   * (traffic updates in the menu, this module does not). An absolute
   * ambientUntil set from this module's clock can therefore land in
   * traffic's past and despawn the unit the moment it is released.
   * So the leaving time runs on this module's dt and
   * hands the unit to traffic's own sweep (v.dead) when it expires —
   * once it is far away and out of sight (behind the camera or deep
   * in the haze, 300 m or more), or 30 s past it as soon as it is
   * behind the camera: a unit never vanishes in clear view. No
   * traffic.js edit; a re-dispatch drops the entry (isDispatched below). */
  function releaseUnit(v) {
    if (!v || !v.mesh || !v.mesh.userData) return;
    silence(v);
    var until = time + 35 + rand() * 45;
    for (var i = 0; i < leaving.length; i++) {
      if (leaving[i].v === v) { leaving[i].until = until; return; }
    }
    leaving.push({ v: v, until: until });
  }

  /* behind the camera: the player cannot see the unit go */
  function behindCamera(v) {
    var cam = RC.camera && RC.camera.camera;
    if (!cam) return true;
    var d = cam.getWorldDirection(new THREE.Vector3());
    return (v.x - cam.position.x) * d.x + (v.z - cam.position.z) * d.z < -5;
  }

  function leavingTick() {
    if (!leaving.length) return;
    var st = (RC.car && RC.car.state) || null;
    var px = st && st.pos ? st.pos.x : null;
    var pz = st && st.pos ? st.pos.z : null;
    var vs = (RC.traffic && RC.traffic.vehicles) || [];
    for (var i = leaving.length - 1; i >= 0; i--) {
      var e = leaving[i], v = e.v;
      var present = false;
      for (var j = 0; j < vs.length; j++) {
        if (vs[j] === v) { present = true; break; }
      }
      /* recycled or re-dispatched meanwhile: nothing left to time */
      if (!present || v.dead || isDispatched(v)) { leaving.splice(i, 1); continue; }
      if (time < e.until) continue;
      var dx = px === null ? 0 : v.x - px;
      var dz = pz === null ? 0 : v.z - pz;
      var dist2 = dx * dx + dz * dz;
      /* past 150 m the unit counts as out of view only when the camera
         cannot see it either: behind the camera, or deep in the haze
         (300 m or more) - at 150-300 m ahead of the camera it stays */
      var outOfView = px === null ||
        (dist2 > 150 * 150 && (behindCamera(v) || dist2 > 300 * 300));
      if (outOfView || (time > e.until + 30 && behindCamera(v))) {
        v.dead = true;              /* traffic's own sweep removes it */
        leaving.splice(i, 1);
      }
    }
  }

  function clearEmergency(e) {
    var v = e.vehicle;
    releaseUnit(v);
    if (e.kind === 'fire') extinguishScene(e);
    e.vehicle = null;
    e.phase = 'done';
  }

  /* ---------- the shot report seam ---------- */

  function wrapReport() {
    if (wrapped || !RC.police || typeof RC.police.report !== 'function') return;
    wrapped = true;
    var orig = RC.police.report;
    RC.police.report = function (event, detail) {
      try {
        if (event === 'personHarm') {
          var d = detail || {};
          var victim = d.victim || 'pedestrian';
          if (victim === 'pedestrian' &&
              typeof d.x === 'number' && typeof d.z === 'number') {
            raiseShot(d.x, d.z);
          }
        }
      } catch (err) { /* a broken observer never blocks the report */ }
      return orig.apply(this, arguments);
    };
  }

  /* ---------- public interface ---------- */

  function init() {
    discover();
    wrapReport();
    if (!seeded) {
      seeded = true;
      nextRandomAt = FIRST_MIN + rand() * (FIRST_MAX - FIRST_MIN);
    }
  }

  /* Traffic alternates the lens materials. Read that same phase for the
   * flares and rear repeaters, including when a twin is built mid-call. */
  var lights = new WeakMap();
  var lit = [];                  /* vehicles on the map that have glows */
  var glowMaps = {};

  function flare(lamp, colour, list) {
    if (!glowMaps[colour]) {
      var canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      var ctx = canvas.getContext('2d');
      var g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.09, '#ffffff');
      g.addColorStop(0.2, colour);
      g.addColorStop(0.46, colour + '66');
      g.addColorStop(1, colour + '00');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
      glowMaps[colour] = new THREE.CanvasTexture(canvas);
      glowMaps[colour].colorSpace = THREE.SRGBColorSpace;
    }
    var sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowMaps[colour], blending: THREE.AdditiveBlending,
      depthWrite: false, depthTest: true, toneMapped: false, fog: false
    }));
    sprite.raycast = function () {};
    sprite.userData.weaponEffect = true;
    sprite.visible = false;
    lamp.geometry.computeBoundingBox();
    sprite.position.y = lamp.geometry.boundingBox.max.y;
    lamp.add(sprite);
    var scale = lamp.getWorldScale(new THREE.Vector3());
    sprite.userData.lampScale = scale;
    list.push(sprite);
  }

  function fitLights(group, model, list) {
    var size = group.userData.size;
    var lamps = [];
    model.traverse(function (o) {
      if (o.isMesh && /^(lod-)?(lightbar-(red|blue)|(red|amber)-beacon)$/.test(o.name)) lamps.push(o);
    });
    group.updateWorldMatrix(true, true);
    var down = new THREE.Vector3(0, -1, 0).transformDirection(group.matrixWorld);
    lamps.forEach(function (lamp) {
      var red = lamp.name.indexOf('red') >= 0;
      var colour = red ? '#ff2415' : lamp.name.indexOf('amber') >= 0 ? '#ff9909' : '#246aff';
      flare(lamp, colour, list);
      /* The high rear body masks the cab. Seat a repeater on the
       * rear roof, which differs between the two models. */
      var start = new THREE.Vector3((red ? -1 : 1) * size.x * 0.29, size.height + 1, size.z * 0.35);
      var ray = new THREE.Raycaster(group.localToWorld(start), down);
      var hit = ray.intersectObject(model, true)[0];
      if (!hit || group.worldToLocal(hit.point.clone()).y < size.height * 0.35) return;
      var rear = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.22), lamp.material);
      rear.name = 'rear-flasher';
      /* on the body that carries the lamp, so it pitches and rolls with it */
      rear.position.copy(lamp.parent.worldToLocal(hit.point));
      rear.position.y += 0.06;
      lamp.parent.add(rear);
      flare(rear, colour, list);
    });
  }

  function addTwinLights(group, twin) {
    var list = lights.get(group);
    if (list) fitLights(group, twin, list);
  }

  function lightUp(v) {
    var group = v.mesh;
    var list = lights.get(group);
    if (!list) {
      list = [];
      lights.set(group, list);
      fitLights(group, group.getObjectByName('lod-full') || group, list);
      var twin = group.getObjectByName('lod-twin');
      if (twin) fitLights(group, twin, list);
    }
    if (lit.indexOf(group) < 0) lit.push(group);
  }

  /* Each glow shows while its lamp does, whoever flashes the lamp: the
     dispatch here or police.js under a player who has taken the vehicle. */
  function drawLights(group) {
    var list = lights.get(group);
    var cam = RC.camera && RC.camera.camera;
    var distance = cam ? group.position.distanceTo(cam.position) : 0;
    var width = 1.55 * Math.min(4.5, Math.max(1, distance / 14));
    for (var i = 0; i < list.length; i++) {
      var sprite = list[i];
      sprite.visible = sprite.parent.material.emissiveIntensity > 1;
      var scale = sprite.userData.lampScale;
      sprite.scale.set(width / scale.x, width / scale.y, 1);
    }
  }

  function silence(v) {
    v.mesh.userData.sirenActive = false;
    var list = lights.get(v.mesh) || [];
    for (var i = 0; i < list.length; i++) {
      list[i].visible = false;
      list[i].parent.material.emissiveIntensity = 0;
    }
  }

  function update(dt) {
    if (!(dt > 0)) return;
    /* a friend's cars are copies of the host's, on no road of their own:
       only the host sends units out */
    if (RC.lanPopulation && RC.lanPopulation.guest()) { reset(); return; }
    if (!seeded) init();
    if (!wrapped) wrapReport();   /* police may load after the first init */
    time += dt;
    if (time >= nextRandomAt) {
      raiseRandom();
      nextRandomAt = time + GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
    }
    for (var i = emergencies.length - 1; i >= 0; i--) {
      var e = emergencies[i];
      if (e.phase === 'pending') tryDispatch(e);
      else if (e.phase === 'driving') steer(e);
      else if (e.phase === 'service') serviceTick(e);
      if (e.vehicle && e.vehicle.mesh && e.vehicle.mesh.userData.sirenActive) lightUp(e.vehicle);
      if (e.phase === 'done') emergencies.splice(i, 1);
    }
    lit = lit.filter(function (group) { return group.parent; });
    lit.forEach(drawLights);
    leavingTick();
    flickerMarkers();
  }

  function active() {
    return emergencies.length;
  }

  /* where buildings burn now, as [x, z, size] */
  function fires() {
    return emergencies.filter(function (e) { return e.burning; })
      .map(function (e) { return [e.x, e.z, e.size]; });
  }

  /* New round: put out every burning fire, release every dispatched
   * unit (siren off), drop every marker and empty the list; the random
   * schedule re-arms on the next update. The shell calls this on a new
   * round — that call is the shell's wiring, not this file's. */
  function reset() {
    for (var i = 0; i < emergencies.length; i++) {
      var e = emergencies[i];
      if (e.vehicle && e.vehicle.mesh && e.vehicle.mesh.userData) {
        silence(e.vehicle);
      }
      if (e.kind === 'fire') extinguishScene(e);
      if (e.marker) { removeMarker(e.marker); e.marker = null; }
    }
    emergencies.length = 0;
    leaving.length = 0;
    time = 0;
    seeded = false;         /* re-arm the schedule on the next update */
    randomCount = 0;
    rngState = 20261228;    /* the same timeline replays every round */
  }

  return { addTwinLights: addTwinLights, init: init, update: update, active: active, fires: fires,
    reset: reset };
})();
