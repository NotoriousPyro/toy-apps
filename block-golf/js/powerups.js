/* Block Golf — powerups (BG.powerups)
 *
 * Classic script, attaches to window.BG. Works headless (no THREE: pickup
 * meshes are simply skipped).
 *
 * Types (extras: wideHole and spring):
 *   magnet    — pulls the ball toward the cup for a few seconds while the
 *               ball is within ~4 units of it (timed, ticks while rolling).
 *   ghost     — the next wall is passed through once (sets ball.ghostWalls;
 *               js/physics.js does the rest; a turn-start reset clears it).
 *   secondTry — refunds one stroke, min 0 (calls game.refundStroke()).
 *   wideHole  — the cup captures at a larger radius for a while (timed).
 *   spring    — the next wall bounce is extra bouncy (restitution 0.95
 *               instead of the default 0.45), then walls are restored.
 *
 *   BG.powerups.spawn(holeRuntime, scene)  -> pickups at
 *     holeRuntime.powerupSpots; adds a small bobbing mesh per pickup when
 *     THREE + scene exist. The type order ROTATES PER HOLE so every type
 *     appears across the shipped course: a hole's first spot takes the type
 *     at offset (the hole's index in BG.holes) mod the number of types, and
 *     the spots cycle round-robin from there. Holes that are not in
 *     BG.holes (builder-made custom holes) start at offset 0,
 *     which is the plain round-robin from the first type.
 *   BG.powerups.respawn()  — every pickup back, all timed effects cleared
 *     (the game calls this at every turn start: fair hot-seat).
 *   BG.powerups.update(dt, ball, holeRuntime, game)  — ball is the physics
 *     ball state (BG.ball.state); pickup collision, magnet force, effect
 *     timers, spring impact watch.
 *   BG.powerups.activeEffect()  -> {id, name} | null for the HUD (the most
 *     recent effect still active; ghost shows until it is used or reset).
 *   BG.powerups.clear()  — restore everything and remove pickup meshes
 *     (hole change / game end).
 *
 * Timed effects only tick while the ball rolls (the game calls update from
 * its rolling state), so an effect never expires while a player aims.
 * wideHole and spring temporarily mutate the hole runtime's public
 * descriptors (zone radius / collider restitution) and always restore the
 * exact previous values on expiry, respawn or clear.
 */
(function () {
  'use strict';

  var BG = (window.BG = window.BG || {});

  var PICKUP_RADIUS = 0.55;   // ball center within this of a spot collects it
  var MAGNET_RADIUS = 4;      // magnet only pulls inside this distance to the cup
  var MAGNET_ACCEL = 12;      // u/s^2 toward the cup (beats rolling friction 1.7)
  var MAGNET_TIME = 5;        // seconds of rolling
  var WIDE_FACTOR = 1.8;      // cup radius multiplier
  var WIDE_TIME = 8;          // seconds of rolling
  var SPRING_RESTITUTION = 0.95;
  var BOB_HEIGHT = 0.75;

  var pickups = [];
  var sceneRef = null;
  var time = 0;

  var magnetTimer = 0;
  var wideTimer = 0;
  var wideSaved = null;       // {zone, radius} or {hole, radius}
  var springActive = false;
  var springSaved = null;     // [{c, hadOwn, value}]
  var springSeenImpacts = 0;
  var ghostPending = false;
  var activeOrder = [];       // type ids in application order
  var lastBall = null;

  function dist2(ax, az, bx, bz) {
    var dx = ax - bx, dz = az - bz;
    return dx * dx + dz * dz;
  }

  function holeZone(rt) {
    var zones = (rt && rt.zones) || [];
    for (var i = 0; i < zones.length; i++) {
      if (zones[i] && zones[i].type === 'hole') return zones[i];
    }
    return null;
  }

  function cupPos(rt) {
    var z = holeZone(rt);
    if (z && z.pos) return z.pos;
    return (rt && rt.hole) || { x: 0, z: 0 };
  }

  function isWallCollider(c) {
    return (c.tag || 'wall') === 'wall';
  }

  function applyWideHole(rt) {
    if (wideSaved) restoreWideHole();
    var z = holeZone(rt);
    if (z) {
      wideSaved = { zone: z, radius: z.radius };
      z.radius = (z.radius || 0.6) * WIDE_FACTOR;
    } else if (rt && rt.hole) {
      wideSaved = { hole: rt.hole, radius: rt.hole.radius };
      rt.hole.radius = (rt.hole.radius || 0.6) * WIDE_FACTOR;
    }
    wideTimer = WIDE_TIME;
  }

  function restoreWideHole() {
    if (!wideSaved) return;
    if (wideSaved.zone) wideSaved.zone.radius = wideSaved.radius;
    if (wideSaved.hole) wideSaved.hole.radius = wideSaved.radius;
    wideSaved = null;
    wideTimer = 0;
  }

  function applySpring(rt, ball) {
    if (springActive) restoreSpring();
    springSaved = [];
    var colliders = (rt && rt.colliders) || [];
    for (var i = 0; i < colliders.length; i++) {
      var c = colliders[i];
      if (!c || !isWallCollider(c)) continue;
      var hadOwn = Object.prototype.hasOwnProperty.call(c, 'restitution');
      springSaved.push({ c: c, hadOwn: hadOwn, value: c.restitution });
      c.restitution = SPRING_RESTITUTION;
    }
    springActive = true;
    springSeenImpacts = (ball && ball.impactCount) || 0;
  }

  function restoreSpring() {
    if (!springSaved) return;
    for (var i = 0; i < springSaved.length; i++) {
      var s = springSaved[i];
      if (s.hadOwn) s.c.restitution = s.value;
      else delete s.c.restitution;
    }
    springSaved = null;
    springActive = false;
  }

  function clearEffects() {
    magnetTimer = 0;
    restoreWideHole();
    restoreSpring();
    ghostPending = false;
    activeOrder = [];
  }

  var types = [
    {
      id: 'magnet', name: 'Magnet', color: 0xe67e22, duration: MAGNET_TIME,
      apply: function () { magnetTimer = MAGNET_TIME; }
    },
    {
      id: 'ghost', name: 'Ghost', color: 0x9b59b6,
      apply: function (ball) {
        if (!ball) return;
        ball.ghostWalls = Math.max(ball.ghostWalls || 0, 1);
        ghostPending = true;
      }
    },
    {
      id: 'secondTry', name: 'Second Try', color: 0x2ecc71,
      apply: function (ball, game) {
        if (game && typeof game.refundStroke === 'function') game.refundStroke();
      }
    },
    {
      id: 'wideHole', name: 'Wide Hole', color: 0xf1c40f, duration: WIDE_TIME,
      apply: function (ball, game, rt) { applyWideHole(rt); }
    },
    {
      id: 'spring', name: 'Spring', color: 0x3498db,
      apply: function (ball, game, rt) { applySpring(rt, ball); }
    }
  ];

  function makeMesh(type) {
    var THREE = window.THREE;
    if (!THREE || !sceneRef) return null;
    var geo = new THREE.SphereGeometry(0.22, 16, 12);
    var mat = new THREE.MeshPhongMaterial({ color: type.color, emissive: type.color, emissiveIntensity: 0.25 });
    var mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = BOB_HEIGHT;
    sceneRef.add(mesh);
    return mesh;
  }

  function collect(p, ball, rt, game) {
    p.taken = true;
    if (p.mesh) p.mesh.visible = false;
    var t = p.type;
    t.apply(ball, game, rt);
    activeOrder.push(t.id);
    if (BG.sound && BG.sound.click) BG.sound.click();
    if (BG.ui && BG.ui.toast) BG.ui.toast(t.name + '!');
  }

  /* Starting type offset for a hole: its index in BG.holes, modulo the
   * number of types, so the type order rotates per hole and all types
   * appear across the course. Holes not in BG.holes (custom builder
   * holes) get offset 0 — the plain round-robin from the start. */
  function spawnOffset(holeRuntime) {
    var def = holeRuntime && holeRuntime.def;
    var holes = BG.holes || [];
    var idx = def ? holes.indexOf(def) : -1;
    return (idx >= 0 ? idx : 0) % types.length;
  }

  var api = {
    types: types,

    spawn: function (holeRuntime, scene) {
      api.clear();
      sceneRef = scene || null;
      var spots = (holeRuntime && holeRuntime.powerupSpots) || [];
      var offset = spawnOffset(holeRuntime);
      pickups = spots.map(function (spot, i) {
        var type = types[(offset + i) % types.length];
        var p = {
          x: spot.x, z: spot.z,
          type: type,
          taken: false,
          mesh: null,
          phase: i * 1.7
        };
        p.mesh = makeMesh(type);
        if (p.mesh) {
          p.mesh.position.x = spot.x;
          p.mesh.position.z = spot.z;
        }
        return p;
      });
      return pickups;
    },

    respawn: function () {
      clearEffects();
      for (var i = 0; i < pickups.length; i++) {
        pickups[i].taken = false;
        if (pickups[i].mesh) pickups[i].mesh.visible = true;
      }
    },

    update: function (dt, ball, holeRuntime, game) {
      if (!(dt > 0)) return;
      time += dt;
      lastBall = ball || lastBall;

      // pickup collision
      if (ball && !ball.holed && !ball.inWater) {
        for (var i = 0; i < pickups.length; i++) {
          var p = pickups[i];
          if (p.taken) continue;
          if (dist2(ball.pos.x, ball.pos.z, p.x, p.z) < PICKUP_RADIUS * PICKUP_RADIUS) {
            collect(p, ball, holeRuntime, game);
          }
        }
      }

      // magnet: pull the ball toward the cup while close enough
      if (magnetTimer > 0) {
        magnetTimer -= dt;
        if (ball && !ball.holed && !ball.inWater && holeRuntime) {
          var cup = cupPos(holeRuntime);
          var dx = cup.x - ball.pos.x, dz = cup.z - ball.pos.z;
          var d = Math.sqrt(dx * dx + dz * dz);
          if (d > 0.01 && d < MAGNET_RADIUS) {
            ball.vel.x += (dx / d) * MAGNET_ACCEL * dt;
            ball.vel.z += (dz / d) * MAGNET_ACCEL * dt;
          }
        }
        if (magnetTimer <= 0) magnetTimer = 0;
      }

      // wideHole timer
      if (wideTimer > 0) {
        wideTimer -= dt;
        if (wideTimer <= 0) restoreWideHole();
      }

      // spring: the first WALL impact consumes it, then walls are restored
      if (springActive && ball) {
        if (ball.impactCount > springSeenImpacts) {
          var tag = (ball.lastImpact && ball.lastImpact.tag) || 'wall';
          if (tag === 'wall') {
            restoreSpring();
          }
          springSeenImpacts = ball.impactCount;
        }
      }

      // ghost shows until the pass is used or a reset cleared the flag
      if (ghostPending && ball && !(ball.ghostWalls > 0)) ghostPending = false;

      // bobbing pickup meshes
      for (var j = 0; j < pickups.length; j++) {
        var m = pickups[j].mesh;
        if (m && m.visible) {
          m.position.y = BOB_HEIGHT + Math.sin(time * 3 + pickups[j].phase) * 0.12;
          m.rotation.y += dt * 2.5;
        }
      }
    },

    activeEffect: function () {
      for (var i = activeOrder.length - 1; i >= 0; i--) {
        var id = activeOrder[i];
        var t = null;
        for (var k = 0; k < types.length; k++) if (types[k].id === id) t = types[k];
        if (!t) continue;
        var active =
          (id === 'magnet' && magnetTimer > 0) ||
          (id === 'wideHole' && wideTimer > 0) ||
          (id === 'spring' && springActive) ||
          (id === 'ghost' && ghostPending);
        if (active) return { id: t.id, name: t.name };
      }
      return null;
    },

    clear: function () {
      clearEffects();
      for (var i = 0; i < pickups.length; i++) {
        var m = pickups[i].mesh;
        if (m && sceneRef && typeof sceneRef.remove === 'function') sceneRef.remove(m);
      }
      pickups = [];
      sceneRef = null;
      lastBall = null;
    },

    // read-only views for tests and the HUD
    pickups: function () { return pickups; },
    magnetTimeLeft: function () { return magnetTimer; },
    wideTimeLeft: function () { return wideTimer; },
    springActive: function () { return springActive; }
  };

  BG.powerups = api;
})();
