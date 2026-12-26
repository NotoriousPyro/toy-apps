/* Brick Racer — track. Classic script, no modules.
 * The interface the game core relies on:
 * - window.BR namespace; core.js each frame calls, only if present:
 *   BR.car.update(dt, BR.input); BR.track.update(dt); BR.powerups.update(dt);
 *   then draws BR.track.draw(ctx), BR.car.draw(ctx), BR.powerups.draw(ctx), HUD.
 * - BR.track provides: update(dt), draw(ctx), onRoad(x, y), lap, totalLaps,
 *   lapTimes (seconds), bestLap (seconds), raceState, powerupSpots.
 *
 * Integration with the game core (all defensive, only-if-present):
 * - Race flow belongs to core.js (BR.game.state: 'start' | 'countdown' |
 *   'racing' | 'finished'). This file watches BR.game.state: while it is
 *   'start' or 'countdown' the car is held at this track's start line and
 *   the lap data is reset (core.js calls BR.car.reset() at race start,
 *   which places the car on the placeholder road; we reposition it here).
 *   Without BR.game the track behaves as if always racing.
 * - Off-road slowdown is car.js's job: it prefers BR.track.onRoad(x, y)
 *   over the placeholder BR.road rect. This file only answers onRoad.
 * - Wall collision belongs to this file. On a wall hit it checks
 *   BR.powerups.shieldActive() first; if a shield is up it calls
 *   BR.powerups.consumeShield() and applies no penalty (small bounce),
 *   otherwise it bounces the car back and cuts its speed.
 * - The race ends by setting BR.track.raceState = 'finished'; core.js then
 *   shows the finish screen with lapTimes/bestLap. (Setting BR.game.state
 *   directly would NOT show the finish screen in the current core.js.)
 * - BR.track.powerupSpots = [{ x, y }, ...] on the road, for powerups.js.
 * - index.html gains exactly one line for this file, after the car.js tag.
 */
(function () {
  'use strict';

  var BR = (window.BR = window.BR || {});

  var TOTAL_LAPS = 3;
  var WALL_HIT_COOLDOWN = 0.25;
  var SHIELD_GRACE = 0.6;
  var WALL_MARGIN = 15; // car center stays this far inside the wall face
  var WALL_KICK = 22;   // px the car hops away from the wall on a hit

  var WALL_COLORS = ['#d63b2f', '#2f6fd6', '#f2c230', '#3fa34d', '#e8862e', '#9b59b6'];

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  // ---------- geometry ----------

  // Rounded-rectangle circuit, sampled into a closed centerline polyline.
  // Travel direction: along the bottom to the right, up the right side,
  // along the top to the left, down the left side (screen coords, y down).
  function buildCenterline(W, H) {
    // Small screens (phones) get a larger curve radius so a phone player can
    // complete a lap comfortably; the road is widened in build(). The margin
    // floor stays 70 so the outer wall bricks remain inside the canvas.
    // Desktop geometry is unchanged.
    var small = Math.min(W, H);
    var margin = clamp(small * 0.16, 70, 130);
    var left = margin;
    var right = W - margin;
    var top = margin;
    var bottom = H - margin;
    var r = clamp(Math.min(right - left, bottom - top) * (small < 520 ? 0.36 : 0.3), 36, 110);
    var pts = [];

    function line(x0, y0, x1, y1) {
      var len = Math.hypot(x1 - x0, y1 - y0);
      var n = Math.max(2, Math.round(len / 8));
      for (var i = 0; i < n; i++) {
        var t = i / n;
        pts.push({ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t });
      }
    }
    function arc(cx, cy, a0, a1) {
      var len = Math.abs(a1 - a0) * r;
      var n = Math.max(2, Math.round(len / 8));
      for (var i = 0; i < n; i++) {
        var a = a0 + (a1 - a0) * (i / n);
        pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
      }
    }

    var HALF_PI = Math.PI / 2;
    line(left + r, bottom, right - r, bottom); // bottom straight, heading +x
    arc(right - r, bottom - r, HALF_PI, 0); // bottom-right curve
    line(right, bottom - r, right, top + r); // right straight, heading -y
    arc(right - r, top + r, 0, -HALF_PI); // top-right curve
    line(right - r, top, left + r, top); // top straight, heading -x
    arc(left + r, top + r, -HALF_PI, -Math.PI); // top-left curve
    line(left, top + r, left, bottom - r); // left straight, heading +y
    arc(left + r, bottom - r, Math.PI, HALF_PI); // bottom-left curve
    return pts;
  }

  function makeGate(point, tangent) {
    var len = Math.hypot(tangent.x, tangent.y) || 1;
    var t = { x: tangent.x / len, y: tangent.y / len };
    return { x: point.x, y: point.y, tx: t.x, ty: t.y, nx: -t.y, ny: t.x };
  }

  // Nearest distance from (x, y) to the centerline polyline, plus the unit
  // normal from the nearest centerline point toward (x, y) (outward).
  function distToCenterline(pts, x, y) {
    var best = Infinity;
    var bpx = 0;
    var bpy = 0;
    for (var i = 0; i < pts.length; i++) {
      var a = pts[i];
      var b = pts[(i + 1) % pts.length];
      var dx = b.x - a.x;
      var dy = b.y - a.y;
      var lenSq = dx * dx + dy * dy;
      var t = lenSq ? clamp(((x - a.x) * dx + (y - a.y) * dy) / lenSq, 0, 1) : 0;
      var px = a.x + dx * t;
      var py = a.y + dy * t;
      var d = Math.hypot(x - px, y - py);
      if (d < best) {
        best = d;
        bpx = px;
        bpy = py;
      }
    }
    var nx = 0;
    var ny = 0;
    if (best > 0) {
      nx = (x - bpx) / best;
      ny = (y - bpy) / best;
    }
    return { dist: best, nx: nx, ny: ny };
  }

  // ---------- static rendering (brick plates, studs, walls) ----------

  function drawStud(ctx, x, y, radius, baseColor, ringColor) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = baseColor;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = ringColor;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x - radius * 0.25, y - radius * 0.25, radius * 0.45, Math.PI * 1.05, Math.PI * 1.75);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  function renderStatic(track, W, H, dpr) {
    var canvas = document.createElement('canvas');
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var pts = track.pts;
    var halfWidth = track.halfWidth;
    var wallDist = track.wallDist;

    // Grass baseplate with mowing stripes.
    ctx.fillStyle = '#3d9a4e';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.05)';
    for (var g = 0; g < H; g += 48) {
      if ((g / 48) % 2 === 0) ctx.fillRect(0, g, W, 24);
    }

    // Road base: thick round-joined stroke along the centerline.
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#5b5b5b';
    ctx.lineWidth = halfWidth * 2;
    ctx.stroke();

    // Arc-length walk along the centerline for plates, studs and walls.
    var cum = [0];
    for (var c = 1; c <= pts.length; c++) {
      var a = pts[c - 1];
      var b = pts[c % pts.length];
      cum.push(cum[c - 1] + Math.hypot(b.x - a.x, b.y - a.y));
    }
    var totalLen = cum[pts.length];

    function pointAt(s) {
      s = ((s % totalLen) + totalLen) % totalLen;
      var lo = 0;
      var hi = pts.length;
      while (lo < hi) {
        var mid = (lo + hi) >> 1;
        if (cum[mid + 1] < s) lo = mid + 1;
        else hi = mid;
      }
      var i0 = lo;
      var p0 = pts[i0];
      var p1 = pts[(i0 + 1) % pts.length];
      var segLen = cum[i0 + 1] - cum[i0] || 1;
      var t = (s - cum[i0]) / segLen;
      var tl = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
      return {
        x: p0.x + (p1.x - p0.x) * t,
        y: p0.y + (p1.y - p0.y) * t,
        tx: (p1.x - p0.x) / tl,
        ty: (p1.y - p0.y) / tl,
      };
    }
    track.pointAt = pointAt;
    track.totalLen = totalLen;

    // Plate seams and a subtle alternating plate tint. Local +X is the road
    // tangent and local +Y the normal after the rotate below, so the seam
    // runs ACROSS the road (along Y) at the plate boundary and the tint
    // patch is plateLen along the road by the full road width across it.
    var plateLen = 34;
    var plateIndex = 0;
    for (var s = 0; s < totalLen; s += plateLen) {
      var p = pointAt(s + plateLen / 2);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.atan2(p.ty, p.tx));
      if (plateIndex % 2 === 0) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
        ctx.fillRect(-plateLen / 2, -halfWidth, plateLen, halfWidth * 2);
      }
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-plateLen / 2, -halfWidth);
      ctx.lineTo(-plateLen / 2, halfWidth);
      ctx.stroke();
      ctx.restore();
      plateIndex++;
    }

    // Studs on the road plates: a grid across each plate.
    var cols = Math.max(2, Math.round((halfWidth * 2) / 26));
    for (var s2 = plateLen / 2; s2 < totalLen; s2 += plateLen) {
      var q = pointAt(s2);
      var nx = -q.ty;
      var ny = q.tx;
      for (var col = 0; col < cols; col++) {
        var off = (col - (cols - 1) / 2) * ((halfWidth * 2) / cols);
        drawStud(ctx, q.x + nx * off, q.y + ny * off, 6.5, '#6e6e6e', 'rgba(0, 0, 0, 0.4)');
      }
    }

    // Brick walls on both sides of the road, at wallDist from the centerline.
    // Each side is walked along its OWN offset curve, so bricks stay evenly
    // spaced on inside corners (shorter arc) and outside corners (longer arc)
    // instead of overlapping or gapping. Brick size and colors unchanged.
    var brickLen = 32;
    var brickIndex = 0;
    for (var side = -1; side <= 1; side += 2) {
      // offset polyline for this side (one point per centerline vertex)
      var off = [];
      for (var vi = 0; vi < pts.length; vi++) {
        var va = pts[vi];
        var vb = pts[(vi + 1) % pts.length];
        var vtx = vb.x - va.x;
        var vty = vb.y - va.y;
        var vlen = Math.hypot(vtx, vty) || 1;
        off.push({
          x: va.x + (-vty / vlen) * side * wallDist,
          y: va.y + (vtx / vlen) * side * wallDist
        });
      }
      // cumulative arc length along this side's offset curve
      var ocum = [0];
      for (var oi = 1; oi <= off.length; oi++) {
        var oa = off[oi - 1];
        var ob = off[oi % off.length];
        ocum.push(ocum[oi - 1] + Math.hypot(ob.x - oa.x, ob.y - oa.y));
      }
      var ototal = ocum[off.length];
      var opointAt = function (s) {
        s = ((s % ototal) + ototal) % ototal;
        var lo = 0;
        var hi = off.length;
        while (lo < hi) {
          var mid = (lo + hi) >> 1;
          if (ocum[mid + 1] < s) lo = mid + 1;
          else hi = mid;
        }
        var i0 = lo;
        var p0 = off[i0];
        var p1 = off[(i0 + 1) % off.length];
        var segLen = ocum[i0 + 1] - ocum[i0] || 1;
        var t = (s - ocum[i0]) / segLen;
        var tl = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
        return {
          x: p0.x + (p1.x - p0.x) * t,
          y: p0.y + (p1.y - p0.y) * t,
          tx: (p1.x - p0.x) / tl,
          ty: (p1.y - p0.y) / tl
        };
      };
      // Distribute the bricks evenly around the whole loop (step = side
      // length / count), so the last-first pair at the seam keeps the same
      // gap as every other pair. Brick length is capped by the chord to each
      // neighbor, which clears the small chord-vs-arc overlaps on the
      // tightest inside corners. Brick colors unchanged.
      var count = Math.max(1, Math.round(ototal / brickLen));
      var step = ototal / count;
      var centers = [];
      for (var ci = 0; ci < count; ci++) centers.push(opointAt((ci + 0.5) * step));
      for (var bi = 0; bi < count; bi++) {
        var w = centers[bi];
        var next = centers[(bi + 1) % count];
        var prev = centers[(bi - 1 + count) % count];
        var len = brickLen - 3;
        if (count > 2) {
          len = Math.min(len, Math.hypot(next.x - w.x, next.y - w.y) - 3,
                        Math.hypot(w.x - prev.x, w.y - prev.y) - 3);
          len = Math.max(8, len);
        }
        ctx.save();
        ctx.translate(w.x, w.y);
        ctx.rotate(Math.atan2(w.ty, w.tx));
        ctx.fillStyle = WALL_COLORS[brickIndex % WALL_COLORS.length];
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.rect(-len / 2, -7, len, 14);
        ctx.fill();
        ctx.stroke();
        drawStud(ctx, -len / 4, 0, 4.5, 'rgba(255, 255, 255, 0.25)', 'rgba(0, 0, 0, 0.35)');
        drawStud(ctx, len / 4, 0, 4.5, 'rgba(255, 255, 255, 0.25)', 'rgba(0, 0, 0, 0.35)');
        ctx.restore();
        brickIndex++;
      }
    }

    // Start/finish line: checkered strip straight ACROSS the road at the
    // finish gate — spans the gate normal (±halfWidth), thin along the tangent.
    var start = track.gates[track.gates.length - 1];
    ctx.save();
    ctx.translate(start.x, start.y);
    ctx.rotate(Math.atan2(start.ty, start.tx));
    var cell = 14;
    var rows = 2; // cells along the tangent: a thin strip
    var colsStart = Math.ceil((halfWidth * 2) / cell); // cells across the road (normal)
    for (var row = 0; row < rows; row++) {
      for (var c2 = 0; c2 < colsStart; c2++) {
        ctx.fillStyle = (row + c2) % 2 === 0 ? '#f5f5f5' : '#222222';
        ctx.fillRect(
          (row - rows / 2) * cell,
          -halfWidth + c2 * ((halfWidth * 2) / colsStart),
          cell,
          (halfWidth * 2) / colsStart
        );
      }
    }
    ctx.restore();

    // Checkpoint lines: faint dashed white across the road.
    ctx.setLineDash([9, 9]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 2;
    for (var gi = 0; gi < track.gates.length - 1; gi++) {
      var gate = track.gates[gi];
      ctx.beginPath();
      ctx.moveTo(gate.x - gate.nx * halfWidth, gate.y - gate.ny * halfWidth);
      ctx.lineTo(gate.x + gate.nx * halfWidth, gate.y + gate.ny * halfWidth);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    track.staticCanvas = canvas;
  }

  // ---------- the track ----------

  var track = {
    pts: null,
    gates: [],
    halfWidth: 0,
    wallDist: 0,
    staticCanvas: null,
    startPosition: null,
    powerupSpots: [],
    totalLen: 0,
    pointAt: null,

    // HUD contract (read by core.js, only if present):
    lap: 1, // current lap, 1-based
    totalLaps: TOTAL_LAPS,
    lapTimes: [], // seconds per completed lap
    bestLap: null, // seconds
    raceState: 'idle', // 'idle' | 'racing' | 'finished'; core checks === 'finished'

    // internal race state
    laps: 0,
    raceClock: 0,
    lapStartClock: 0,
    expectedGate: 0,
    prevCar: null,
    wallCooldownUntil: 0,
    built: false,
    cssW: 0,
    cssH: 0,
    dpr: 0,

    build: function (W, H, dpr) {
      this.pts = buildCenterline(W, H);
      // wider road relative to the car on small screens (phones)
      var small = Math.min(W, H);
      this.halfWidth = clamp(small * (small < 520 ? 0.105 : 0.075), 26, 55);
      this.wallDist = this.halfWidth * 1.55; // road edge + grass runoff

      // Gates: checkpoints at 25/50/75% of the lap, finish at the start line.
      var n = this.pts.length;
      this.gates = [];
      var fractions = [0.25, 0.5, 0.75];
      for (var f = 0; f < fractions.length; f++) {
        var idx = Math.floor(n * fractions[f]) % n;
        var cur = this.pts[idx];
        var next = this.pts[(idx + 1) % n];
        this.gates.push(makeGate(cur, { x: next.x - cur.x, y: next.y - cur.y }));
      }
      this.gates.push(
        makeGate(this.pts[0], { x: this.pts[1].x - this.pts[0].x, y: this.pts[1].y - this.pts[0].y })
      );

      var t0 = this.gates[this.gates.length - 1];
      this.startPosition = { x: t0.x, y: t0.y, angle: Math.atan2(t0.ty, t0.tx) };

      this.cssW = W;
      this.cssH = H;
      this.dpr = dpr;
      this.built = true;
      renderStatic(this, W, H, dpr);

      // Pickup spots on the road for powerups.js (it prefers these).
      // Alternating sides of the centerline so pickups ask for some steering.
      this.powerupSpots = [];
      var spotFractions = [0.12, 0.37, 0.62, 0.87];
      for (var i = 0; i < spotFractions.length; i++) {
        var p = this.pointAt(this.totalLen * spotFractions[i]);
        var side = i % 2 === 0 ? 1 : -1;
        this.powerupSpots.push({
          x: p.x + -p.ty * side * this.halfWidth * 0.35,
          y: p.y + p.tx * side * this.halfWidth * 0.35,
        });
      }
    },

    // Clears the lap data; called whenever a race is (re)started.
    resetRace: function () {
      this.laps = 0;
      this.lap = 1;
      this.lapTimes = [];
      this.bestLap = null;
      this.raceState = 'idle';
      this.raceClock = 0;
      this.lapStartClock = 0;
      this.expectedGate = 0;
      this.prevCar = null;
      this.wallCooldownUntil = 0;
    },

    // car.js prefers this over the placeholder BR.road rect for off-road drag.
    onRoad: function (x, y) {
      if (!this.built) return true;
      return distToCenterline(this.pts, x, y).dist <= this.halfWidth;
    },

    shieldActive: function () {
      var p = BR.powerups;
      return !!(p && typeof p.shieldActive === 'function' && p.shieldActive());
    },

    consumeShield: function () {
      var p = BR.powerups;
      if (p && typeof p.consumeShield === 'function') p.consumeShield();
    },

    gameState: function () {
      return BR.game && BR.game.state ? BR.game.state : 'racing';
    },

    update: function (dt) {
      if (!this.built) return; // geometry appears at first draw
      dt = clamp(dt, 0, 0.05);
      var state = this.gameState();
      var car = BR.car;

      // Before and during the countdown: reset the lap data and hold the car
      // at this track's start line (core.js placed it on the placeholder road).
      if (state === 'start' || state === 'countdown') {
        this.resetRace();
        if (car && this.startPosition) {
          car.x = this.startPosition.x;
          car.y = this.startPosition.y;
          car.angle = this.startPosition.angle;
          car.speed = 0;
          this.prevCar = { x: car.x, y: car.y };
        }
        return;
      }

      if (state === 'finished') return; // core shows the finish screen

      // racing
      this.raceState = 'racing';
      this.raceClock += dt;
      if (!car) return;

      var near = distToCenterline(this.pts, car.x, car.y);
      var wallLine = this.wallDist - WALL_MARGIN;

      if (near.dist > wallLine) {
        // Keep the car out of the wall zone: push it back to the wall line
        // along the wall normal. Penetration per frame is small, so this is a
        // smooth constraint, never a teleport, and the car can never end up
        // stuck inside a wall.
        var push = near.dist - wallLine;
        car.x -= near.nx * push;
        car.y -= near.ny * push;

        // Bounce only when actually driving INTO the wall (velocity component
        // along the wall normal). A car sliding parallel to the wall or
        // reversing away keeps its speed and drives off freely.
        var intoWall = car.speed * (Math.cos(car.angle) * near.nx + Math.sin(car.angle) * near.ny);
        if (intoWall > 20 && this.raceClock >= this.wallCooldownUntil) {
          if (this.shieldActive()) {
            // Shield absorbs the hit: no penalty, wall still blocks.
            this.consumeShield();
            this.wallCooldownUntil = this.raceClock + SHIELD_GRACE;
          } else {
            // Bounce off: hop away from the wall along its normal and scrub
            // speed, so the car visibly leaves the wall at any speed and
            // angle, and the player can steer or reverse away between hops.
            car.x -= near.nx * WALL_KICK;
            car.y -= near.ny * WALL_KICK;
            car.speed *= 0.5;
            this.wallCooldownUntil = this.raceClock + WALL_HIT_COOLDOWN;
          }
        }
      }

      // Checkpoints and laps: forward gate crossings, in order. Gates span
      // the whole drivable ring (road + grass runoff up to the walls); the
      // walls themselves make cutting through the infield impossible.
      if (this.prevCar) {
        var gate = this.gates[this.expectedGate];
        var prevSigned =
          (this.prevCar.x - gate.x) * gate.tx + (this.prevCar.y - gate.y) * gate.ty;
        var curSigned = (car.x - gate.x) * gate.tx + (car.y - gate.y) * gate.ty;
        var lateral = Math.abs((car.x - gate.x) * gate.nx + (car.y - gate.y) * gate.ny);
        if (prevSigned < 0 && curSigned >= 0 && lateral <= wallLine) {
          var isFinish = this.expectedGate === this.gates.length - 1;
          this.expectedGate = (this.expectedGate + 1) % this.gates.length;
          if (isFinish) {
            var lapTime = this.raceClock - this.lapStartClock;
            this.lapStartClock = this.raceClock;
            this.laps += 1;
            this.lapTimes.push(lapTime);
            this.bestLap = this.bestLap === null ? lapTime : Math.min(this.bestLap, lapTime);
            this.lap = Math.min(this.laps + 1, this.totalLaps);
            if (this.laps >= this.totalLaps) {
              this.raceState = 'finished'; // core.js shows the finish screen
            }
          }
        }
      }

      this.prevCar = { x: car.x, y: car.y };
    },

    draw: function (ctx) {
      // core.js scales the context by devicePixelRatio; geometry lives in
      // CSS pixels, the static layer is rendered at device resolution.
      var dpr = 1;
      if (ctx.getTransform) {
        var m = ctx.getTransform();
        if (m && m.a) dpr = m.a;
      } else if (window.devicePixelRatio) {
        dpr = window.devicePixelRatio;
      }
      var W = Math.round(ctx.canvas.width / dpr);
      var H = Math.round(ctx.canvas.height / dpr);
      if (!this.built || this.cssW !== W || this.cssH !== H || this.dpr !== dpr) {
        this.build(W, H, dpr);
      }
      ctx.drawImage(this.staticCanvas, 0, 0, W, H);
    },
  };

  BR.track = track;
})();
