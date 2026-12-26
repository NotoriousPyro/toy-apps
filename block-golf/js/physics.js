/* Block Golf — ball physics (BG.physics)
 *
 * Classic script, attaches to window.BG. Pure math on plain descriptors:
 * no THREE, no DOM, no rendering — testable headless.
 *
 * Conventions the whole game codes against (fixed by this file):
 * - Units: 1 block = 1 unit. Ground top at y = 0. Ball radius 0.35.
 * - Ball: {pos:{x,y,z}, vel:{x,y,z}, radius, resting, inWater, holed, ghostWalls}.
 *   pos.y is the ball CENTER height; rolling on flat ground pos.y = radius.
 * - Collider: {shape:'box'|'cylinder'|'ramp'|'moving', pos:{x,y,z},
 *   size:{w,h,d} | radius, rotY, tag:'wall'|'ground'|'water'|'hole'|'mover',
 *   restitution, vel?, update?}.
 *   pos.x/pos.z = CENTER of the footprint; pos.y = BASE (bottom) of the
 *   collider, which then occupies y in [pos.y, pos.y + size.h].
 *   rotY rotates the footprint around Y (three.js convention).
 * - shape 'ramp': walkable surface rising linearly from pos.y at local
 *   z = -size.d/2 to pos.y + size.h at local z = +size.d/2 (local +z is
 *   uphill). A ball below the surface hits the ramp's side and bounces off.
 * - tag 'ground' (box/moving): walkable top at pos.y + size.h (bridge deck);
 *   its sides are solid for a ball whose bottom is below the top.
 * - tag 'mover' / shape 'moving': solid and pushes the ball with the
 *   surface velocity AT THE CONTACT POINT. physics finite-differences
 *   pos (linear velocity) and rotY (omega around Y) between step() calls
 *   and uses v = linear + omega x r at the contact point, so a rotating
 *   bar (windmill blade) whacks on BOTH halves, not only where a single
 *   sampled vector points. A rotating collider must update its rotY in
 *   update(t). collider.vel:{x,z} is read only on the first step (no
 *   history yet) — never rely on a vel sampled at one point of a
 *   rotating collider; update pos/rotY instead.
 *   Snap guard: a discontinuous rotY jump is not real rotation. A step
 *   with |omega| > 25 rad/s, or a rotY jump > 0.25 rad on a collider
 *   that also translated (blocks.js path movers snap rotY by the turn
 *   angle at waypoint corners), falls back to translation-only
 *   (omega = 0) for that step, so the impulse stays ~ the mover's own
 *   speed. Whatever slips through, the surface velocity a mover imparts
 *   is capped at 12 u/s — below a full-power shot (14 u/s), so no mover
 *   can ever hit the ball harder than the player can.
 * - zones: [{type:'water'|'out', pos:{x,z}, size:{w,d}, rotY?},
 *   {type:'bounds', minX, maxX, minZ, maxZ}, {type:'hole', pos:{x,z}, radius}].
 *   'water'/'out'/outside-'bounds' set ball.inWater (the game applies the
 *   penalty and resets the ball); 'hole' captures a slow ball (ball.holed).
 * - ball.ghostWalls: how many walls (tag 'wall') the ball may still pass
 *   through (ghost powerup). Each wall passed decrements it; a wall being
 *   passed through keeps not colliding until the ball has fully left it.
 * - Bounce events for sound: ball.impactCount increments on every bounce
 *   and on every mover whack (throttled to about 8 per second so a ball
 *   pinned against a blade cannot machine-gun the sound),
 *   ball.lastImpact = {strength, tag} describes the latest one.
 * - reset(ball, {x,z}) returns the ball to a brand-new state at (x,z):
 *   still, dry, not holed, no ghost walls left. Call it at every turn start.
 */
(function () {
  var BG = (window.BG = window.BG || {});

  var GRAVITY = 9.8;          // u/s^2
  var ROLL_FRICTION = 1.7;    // u/s^2 constant deceleration while rolling
  var ROLL_DRAG = 0.25;       // fraction of speed lost per second while rolling
  var REST_SPEED = 0.08;      // below this, on flat enough ground, the ball rests
  var DEFAULT_RESTITUTION = 0.45;
  var CUP_CAPTURE_SPEED = 2.5; // a ball slower than this drops into the cup
  var MAX_STEP = 1 / 60;      // physics substep; larger dt is split up
  var STEP_UP = 0.3;          // how far a surface may rise under the ball per step
  var SKIN = 0.001;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  // world offset -> collider-local (inverse of the three.js Y rotation)
  function toLocal(dx, dz, rotY) {
    var c = Math.cos(rotY || 0), s = Math.sin(rotY || 0);
    return { x: dx * c - dz * s, z: dx * s + dz * c };
  }
  // collider-local -> world offset (three.js Y rotation)
  function toWorld(lx, lz, rotY) {
    var c = Math.cos(rotY || 0), s = Math.sin(rotY || 0);
    return { x: lx * c + lz * s, z: -lx * s + lz * c };
  }

  function createBall(spot) {
    return {
      pos: { x: spot.x, y: 0.35, z: spot.z },
      vel: { x: 0, y: 0, z: 0 },
      radius: 0.35,
      resting: true,
      inWater: false,
      holed: false,
      ghostWalls: 0,
      impactCount: 0,
      lastImpact: null,
      _ghostCollider: null,
      _whackCool: 0
    };
  }

  function reset(ball, spot) {
    ball.pos.x = spot.x;
    ball.pos.z = spot.z;
    ball.pos.y = ball.radius;
    ball.vel.x = 0; ball.vel.y = 0; ball.vel.z = 0;
    ball.resting = true;
    ball.inWater = false;
    ball.holed = false;
    ball.ghostWalls = 0;
    ball.impactCount = 0;
    ball.lastImpact = null;
    ball._ghostCollider = null;
    ball._whackCool = 0;
  }

  function colliderBase(c) { return c.pos.y || 0; }
  function colliderTop(c) {
    var h = (c.size && c.size.h) || c.h || 0;
    return colliderBase(c) + h;
  }

  function verticalOverlap(ball, c) {
    var bBot = ball.pos.y - ball.radius;
    var bTop = ball.pos.y + ball.radius;
    return bBot < colliderTop(c) - SKIN && bTop > colliderBase(c) + SKIN;
  }

  // Highest walkable surface under (x,z) that the ball can reach from
  // ballBottom (surfaces more than STEP_UP above the ball's bottom are
  // ignored, so a ball at ground level is not teleported onto a bridge).
  // Returns {height, ramp} — ramp is the ramp collider providing the height.
  function surfaceAt(x, z, colliders, ballBottom) {
    var best = { height: 0, ramp: null };
    for (var i = 0; i < colliders.length; i++) {
      var c = colliders[i];
      if (c.shape === 'ramp') {
        var l = toLocal(x - c.pos.x, z - c.pos.z, c.rotY);
        var hw = c.size.w / 2, hd = c.size.d / 2;
        if (Math.abs(l.x) <= hw && Math.abs(l.z) <= hd) {
          var t = (l.z + hd) / c.size.d;
          var s = colliderBase(c) + c.size.h * t;
          if (s <= ballBottom + STEP_UP && s > best.height) {
            best = { height: s, ramp: c };
          }
        }
      } else if (c.tag === 'ground' && c.shape !== 'cylinder' && c.size) {
        var l2 = toLocal(x - c.pos.x, z - c.pos.z, c.rotY);
        if (Math.abs(l2.x) <= c.size.w / 2 && Math.abs(l2.z) <= c.size.d / 2) {
          var top = colliderTop(c);
          if (top <= ballBottom + STEP_UP && top > best.height) {
            best = { height: top, ramp: null };
          }
        }
      }
    }
    return best;
  }

  function rampSurfaceAt(c, lx, lz) {
    var hd = c.size.d / 2;
    var t = clamp((lz + hd) / c.size.d, 0, 1);
    return colliderBase(c) + c.size.h * t;
  }

  // --- collision resolution -------------------------------------------------

  function resolveHit(ball, c, nx, nz, pen) {
    var tag = c.tag || 'wall';
    if (tag === 'wall') {
      if (ball._ghostCollider === c) return; // already passing through this wall
      if (ball.ghostWalls > 0) {             // ghost powerup: pass through
        ball.ghostWalls--;
        ball._ghostCollider = c;
        return;
      }
    }
    // positional correction
    ball.pos.x += nx * pen;
    ball.pos.z += nz * pen;
    // bounce with restitution
    var counted = false;
    var rest = (c.restitution != null) ? c.restitution : DEFAULT_RESTITUTION;
    var vn = ball.vel.x * nx + ball.vel.z * nz;
    if (vn < 0) {
      ball.vel.x -= (1 + rest) * vn * nx;
      ball.vel.z -= (1 + rest) * vn * nz;
      ball.vel.x *= 0.98; ball.vel.z *= 0.98; // slight tangential loss
      ball.impactCount++;
      ball.lastImpact = { strength: -vn, tag: tag };
      counted = true;
    }
    // moving colliders push the ball along the contact normal, using the
    // surface velocity AT THE CONTACT POINT (linear + omega x r), so a
    // rotating bar whacks on both halves, not only where a single sampled
    // vel vector happens to point
    if (tag === 'mover' || c.shape === 'moving') {
      var mv = c._bgVel || c.vel || { x: 0, z: 0 };
      var omega = c._bgOmega || 0;
      if (omega) {
        // contact point: the ball surface facing the collider
        var rx = ball.pos.x - nx * ball.radius - c.pos.x;
        var rz = ball.pos.z - nz * ball.radius - c.pos.z;
        // Y-up rotation (three.js convention): v = omega x r = (omega*rz, -omega*rx)
        mv = { x: mv.x + omega * rz, z: mv.z - omega * rx };
      }
      // backstop: whatever the snap guards let through, a mover never
      // imparts more than MAX_MOVER_SPEED (below a full-power shot)
      var msp = Math.sqrt(mv.x * mv.x + mv.z * mv.z);
      if (msp > MAX_MOVER_SPEED) {
        var mk = MAX_MOVER_SPEED / msp;
        mv.x *= mk; mv.z *= mk;
      }
      var mn = mv.x * nx + mv.z * nz;
      var bn = ball.vel.x * nx + ball.vel.z * nz;
      if (mn > bn) {
        var gain = mn - bn;
        ball.vel.x += gain * nx;
        ball.vel.z += gain * nz;
        // a real whack counts as an impact (bounce sound), throttled so a
        // ball pinned against a moving blade cannot machine-gun the sound
        if (!counted && gain > 0.3 && !(ball._whackCool > 0)) {
          ball.impactCount++;
          ball.lastImpact = { strength: gain, tag: tag };
          ball._whackCool = 0.12;
        }
      }
    }
    ball.resting = false;
  }

  function collideBox(ball, c) {
    if (!verticalOverlap(ball, c)) return false;
    var l = toLocal(ball.pos.x - c.pos.x, ball.pos.z - c.pos.z, c.rotY);
    var hw = c.size.w / 2, hd = c.size.d / 2;
    var cx = clamp(l.x, -hw, hw), cz = clamp(l.z, -hd, hd);
    var dx = l.x - cx, dz = l.z - cz;
    var d2 = dx * dx + dz * dz;
    if (d2 > ball.radius * ball.radius) return false;
    var nx, nz, pen;
    if (d2 > 1e-12) {
      var d = Math.sqrt(d2);
      nx = dx / d; nz = dz / d;
      pen = ball.radius - d;
    } else {
      // center inside the footprint: out along the nearest face
      var px = hw - Math.abs(l.x), pz = hd - Math.abs(l.z);
      if (px < pz) { nx = l.x >= 0 ? 1 : -1; nz = 0; pen = px + ball.radius; }
      else { nx = 0; nz = l.z >= 0 ? 1 : -1; pen = pz + ball.radius; }
    }
    var w = toWorld(nx, nz, c.rotY);
    resolveHit(ball, c, w.x, w.z, pen);
    return true;
  }

  function cylinderRadius(c) {
    if (c.radius != null) return c.radius;
    if (c.size && c.size.w) return c.size.w / 2;
    return 0.5;
  }

  function collideCylinder(ball, c) {
    if (!verticalOverlap(ball, c)) return false;
    var dx = ball.pos.x - c.pos.x, dz = ball.pos.z - c.pos.z;
    var d = Math.sqrt(dx * dx + dz * dz);
    var minD = ball.radius + cylinderRadius(c);
    if (d >= minD) return false;
    var nx, nz;
    if (d > 1e-9) { nx = dx / d; nz = dz / d; }
    else { nx = 1; nz = 0; d = 0; }
    resolveHit(ball, c, nx, nz, minD - d);
    return true;
  }

  function collideAll(ball, colliders) {
    for (var i = 0; i < colliders.length; i++) {
      var c = colliders[i];
      var tag = c.tag || 'wall';
      if (tag === 'water' || tag === 'hole') continue;
      if (c.shape === 'cylinder') { collideCylinder(ball, c); continue; }
      if (c.shape === 'ramp') {
        // solid only where the ball is below the ramp surface (its sides)
        var l = toLocal(ball.pos.x - c.pos.x, ball.pos.z - c.pos.z, c.rotY);
        var hw = c.size.w / 2 + ball.radius, hd = c.size.d / 2 + ball.radius;
        if (Math.abs(l.x) <= hw && Math.abs(l.z) <= hd) {
          var s = rampSurfaceAt(c, l.x, l.z);
          if (ball.pos.y - ball.radius < s - 0.25) collideBox(ball, c);
        }
        continue;
      }
      if (tag === 'ground') {
        // bridge deck etc.: solid sides below the walkable top
        if (ball.pos.y - ball.radius < colliderTop(c) - 0.25 &&
            ball.pos.y + ball.radius > colliderBase(c) + SKIN) {
          collideBox(ball, c);
        }
        continue;
      }
      // walls and movers
      if (c.shape === 'box' || c.shape === 'moving' || !c.shape) collideBox(ball, c);
      else if (c.shape === 'cylinder') collideCylinder(ball, c);
    }
  }

  // rough overlap test, used to re-arm a ghosted wall once the ball has left it
  function overlapsCollider(ball, c) {
    if (!verticalOverlap(ball, c)) return false;
    if (c.shape === 'cylinder') {
      var dx = ball.pos.x - c.pos.x, dz = ball.pos.z - c.pos.z;
      var rr = ball.radius + cylinderRadius(c);
      return dx * dx + dz * dz < rr * rr;
    }
    if (!c.size) return false;
    var l = toLocal(ball.pos.x - c.pos.x, ball.pos.z - c.pos.z, c.rotY);
    return Math.abs(l.x) <= c.size.w / 2 + ball.radius &&
           Math.abs(l.z) <= c.size.d / 2 + ball.radius;
  }

  // --- zones ------------------------------------------------------------------

  function insideZone(x, z, zone) {
    var l = toLocal(x - zone.pos.x, z - zone.pos.z, zone.rotY);
    var w = (zone.size && zone.size.w) || (zone.size && zone.size.x) || 0;
    var d = (zone.size && zone.size.d) || (zone.size && zone.size.z) || 0;
    return Math.abs(l.x) <= w / 2 && Math.abs(l.z) <= d / 2;
  }

  function checkZones(ball, zones) {
    var r = ball.radius;
    for (var i = 0; i < zones.length; i++) {
      var z = zones[i];
      if (z.type === 'water' || z.type === 'out') {
        if (ball.inWater) continue;
        // only at ground level: a ball on a bridge over water stays dry
        if (ball.pos.y - r > 0.05) continue;
        if (insideZone(ball.pos.x, ball.pos.z, z)) {
          ball.inWater = true;
          ball.vel.x *= 0.3; ball.vel.z *= 0.3;
        }
      } else if (z.type === 'bounds') {
        if (ball.inWater) continue;
        if (ball.pos.x < z.minX || ball.pos.x > z.maxX ||
            ball.pos.z < z.minZ || ball.pos.z > z.maxZ) {
          ball.inWater = true;
          ball.vel.x *= 0.3; ball.vel.z *= 0.3;
        }
      } else if (z.type === 'hole') {
        if (ball.holed || ball.inWater) continue;
        if (ball.pos.y - r > 0.3) continue; // flying over the cup
        var dx = ball.pos.x - z.pos.x, dz = ball.pos.z - z.pos.z;
        var dist = Math.sqrt(dx * dx + dz * dz);
        var rad = z.radius || 0.6;
        var speed = Math.sqrt(ball.vel.x * ball.vel.x + ball.vel.z * ball.vel.z);
        if (dist < rad && speed < CUP_CAPTURE_SPEED) {
          ball.holed = true;
          ball.vel.x = 0; ball.vel.y = 0; ball.vel.z = 0;
          ball.resting = true;
        }
      }
    }
  }

  // --- movers -------------------------------------------------------------------

  var OMEGA_MAX = 25;        // rad/s — a rotY change faster than this in one
                             // step is a discontinuity (snap), not a spin
  var ROT_SNAP = 0.25;       // rad in one step — a rotation jump this large on
                             // a collider that also TRANSLATED is a path-corner
                             // snap (blocks.js movers snap rotY at waypoints)
  var MAX_MOVER_SPEED = 12;  // u/s — backstop cap on the surface velocity a
                             // mover can impart (below a full-power shot, 14)

  function updateMovers(colliders, dt) {
    for (var i = 0; i < colliders.length; i++) {
      var c = colliders[i];
      if (c.tag !== 'mover' && c.shape !== 'moving') continue;
      var pdx = 0, pdz = 0;
      if (c._bgPrev) {
        pdx = c.pos.x - c._bgPrev.x;
        pdz = c.pos.z - c._bgPrev.z;
      }
      // linear velocity of the center: finite difference of pos when
      // history exists (exact for any rigid motion); collider.vel only on
      // the first step, where no history exists yet
      if (c._bgPrev && dt > 0) {
        c._bgVel = { x: pdx / dt, z: pdz / dt };
      } else if (c.vel && typeof c.vel.x === 'number') {
        c._bgVel = { x: c.vel.x, z: c.vel.z };
      } else {
        c._bgVel = { x: 0, z: 0 };
      }
      c._bgPrev = { x: c.pos.x, z: c.pos.z };
      // angular velocity around Y from the rotY difference, normalized to
      // (-PI, PI] so a wrapped angle still differences correctly; the
      // surface velocity at a contact point is linear + omega x r
      var omega = 0;
      if (typeof c.rotY === 'number') {
        if (c._bgPrevRotY != null && dt > 0) {
          var d = c.rotY - c._bgPrevRotY;
          d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
          omega = d / dt;
          // Guard against discontinuous rotY jumps: blocks.js path movers
          // snap rotY by the turn angle at waypoint corners (a 90-degree
          // corner reads as ~94 rad/s for one frame and rockets a touching
          // ball), and a t reset jumps too. Such a step is not real
          // rotation — fall back to translation-only (omega = 0) for it.
          // Real spins (windmills) are far below OMEGA_MAX and never
          // translate, so they are never caught by these guards.
          if (Math.abs(omega) > OMEGA_MAX ||
              (Math.abs(d) > ROT_SNAP && (Math.abs(pdx) + Math.abs(pdz)) > 1e-4)) {
            omega = 0;
          }
        }
        c._bgPrevRotY = c.rotY;
      }
      c._bgOmega = omega;
    }
  }

  // --- the step ------------------------------------------------------------------

  function substep(ball, colliders, zones, dt) {
    var r = ball.radius;
    if (ball._whackCool > 0) ball._whackCool -= dt;

    // gravity, always (contact zeroes it again when grounded)
    ball.vel.y -= GRAVITY * dt;

    // horizontal forces while grounded
    var g0 = surfaceAt(ball.pos.x, ball.pos.z, colliders, ball.pos.y - r);
    var grounded = (ball.pos.y - r) <= g0.height + 0.02;
    if (grounded) {
      if (g0.ramp) {
        // gravity pulls the ball down the ramp (local -z is downhill)
        var slope = g0.ramp.size.h / g0.ramp.size.d;
        var sinT = slope / Math.sqrt(1 + slope * slope);
        var down = toWorld(0, -1, g0.ramp.rotY);
        ball.vel.x += down.x * GRAVITY * sinT * dt;
        ball.vel.z += down.z * GRAVITY * sinT * dt;
      }
      var sp = Math.sqrt(ball.vel.x * ball.vel.x + ball.vel.z * ball.vel.z);
      if (sp > 0) {
        var ns = Math.max(0, sp - ROLL_FRICTION * dt) * Math.max(0, 1 - ROLL_DRAG * dt);
        var k = ns / sp;
        ball.vel.x *= k; ball.vel.z *= k;
      }
      if (ball.inWater) {
        ball.vel.x *= Math.max(0, 1 - 4 * dt);
        ball.vel.z *= Math.max(0, 1 - 4 * dt);
      }
    }

    // integrate
    ball.pos.x += ball.vel.x * dt;
    ball.pos.z += ball.vel.z * dt;
    ball.pos.y += ball.vel.y * dt;

    // ground contact at the new position
    var g1 = surfaceAt(ball.pos.x, ball.pos.z, colliders, ball.pos.y - r);
    if (ball.pos.y - r <= g1.height + 0.02) {
      var impact = ball.vel.y;
      ball.pos.y = g1.height + r;
      ball.vel.y = 0;
      if (impact < -3.5) ball.vel.y = -impact * 0.2; // small bounce on hard landings
      if (g1.ramp) {
        // riding the slope: vertical speed follows the surface, so a ball
        // leaving the top edge keeps its upward speed and flies (ramp jump)
        var slope2 = g1.ramp.size.h / g1.ramp.size.d;
        var up = toWorld(0, 1, g1.ramp.rotY);
        ball.vel.y = slope2 * (ball.vel.x * up.x + ball.vel.z * up.z);
      }
    }

    collideAll(ball, colliders);
    checkZones(ball, zones);

    // resting: slow, on the ground, and no slope steep enough to keep pulling
    var speed = Math.sqrt(ball.vel.x * ball.vel.x + ball.vel.z * ball.vel.z);
    var g2 = surfaceAt(ball.pos.x, ball.pos.z, colliders, ball.pos.y - r);
    var onGround = (ball.pos.y - r) <= g2.height + 0.02;
    var slopePush = 0;
    if (g2.ramp) {
      var sl = g2.ramp.size.h / g2.ramp.size.d;
      slopePush = GRAVITY * sl / Math.sqrt(1 + sl * sl);
    }
    if (onGround && speed < REST_SPEED && slopePush <= ROLL_FRICTION && !ball.inWater) {
      ball.vel.x = 0; ball.vel.z = 0;
      ball.resting = true;
    } else {
      ball.resting = false;
    }
  }

  function step(ball, colliders, zones, dt) {
    colliders = colliders || [];
    zones = zones || [];
    if (ball.holed) {
      ball.vel.x = 0; ball.vel.y = 0; ball.vel.z = 0;
      ball.resting = true;
      return;
    }
    if (!(dt > 0)) return;
    var rawDt = dt;               // real frame time: pos/rotY changed over this
    dt = Math.min(dt, 0.1);
    updateMovers(colliders, rawDt);
    if (ball._ghostCollider && !overlapsCollider(ball, ball._ghostCollider)) {
      ball._ghostCollider = null;
    }
    var n = Math.max(1, Math.ceil(dt / MAX_STEP));
    var h = dt / n;
    for (var i = 0; i < n; i++) substep(ball, colliders, zones, h);
  }

  BG.physics = {
    createBall: createBall,
    step: step,
    reset: reset,
    // exposed for tests and for parts that need the same conventions
    surfaceAt: surfaceAt,
    GRAVITY: GRAVITY,
    ROLL_FRICTION: ROLL_FRICTION,
    CUP_CAPTURE_SPEED: CUP_CAPTURE_SPEED
  };
})();
