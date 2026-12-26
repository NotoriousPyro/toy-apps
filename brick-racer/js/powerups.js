/* Brick Racer — powerups: three brick pickups (Boost, Shield, Grip) with
 * timed driving effects, HUD exposure and respawn. Classic script;
 * defines BR.powerups:
 *
 *   BR.powerups = { update(dt), draw(ctx), speedFactor(), gripFactor(),
 *     shieldActive(), consumeShield(), activeName, activeUntil, pickups }
 *
 * - Boost: speed surge while active (speedFactor() > 1).
 * - Shield: absorbs one wall hit. track.js checks shieldActive() on a
 *   wall hit and calls consumeShield(); no penalty while shielded.
 * - Grip: sharper steering and less off-road penalty (gripFactor() > 1;
 *   car.js divides the off-road drag by it).
 * - activeName / activeUntil expose the most recently activated powerup
 *   that is still active; activeUntil is a performance.now() ms timestamp.
 * - pickups: the live pickup list [{ type, x, y, taken, respawnAt }],
 *   exposed for tests and for track.js integration.
 *
 * Spawn positions: BR.track.powerupSpots ([{ x, y }]) when track.js
 * provides them, otherwise spots along the placeholder BR.road rect.
 * Effects only apply while BR.game.state is 'racing'; a new countdown
 * resets all effects and pickups.
 */
(function () {
  'use strict';

  window.BR = window.BR || {};

  var DURATION_MS = { Boost: 6000, Shield: 8000, Grip: 6000 };
  var RESPAWN_MS = 5000;
  var PICKUP_RADIUS = 24; // px, pickup half-size for overlap
  var CAR_RADIUS = 22;    // px, car half-size for overlap

  var TYPES = {
    Boost: { color: '#ffd23f', dark: '#a8760b', letter: 'B' },
    Shield: { color: '#4f8ef7', dark: '#2b5cb8', letter: 'S' },
    Grip: { color: '#7ee081', dark: '#3f9b4f', letter: 'G' }
  };
  var ORDER = ['Boost', 'Shield', 'Grip'];

  function now() {
    return performance.now();
  }

  // activeUntil per type (performance.now() ms), 0 when inactive
  var activeUntil = { Boost: 0, Shield: 0, Grip: 0 };
  var shieldSpent = false; // set when consumeShield() uses the shield
  var lastTaken = null;    // { name, until } of the most recent activation
  var lastState = null;    // BR.game.state last frame, to detect a new race

  var pickups = [];
  var placed = false; // pickups wait for track geometry before first placement

  function spawnSpots() {
    if (BR.track && BR.track.powerupSpots && BR.track.powerupSpots.length) {
      return BR.track.powerupSpots;
    }
    var road = BR.road;
    var w = window.innerWidth;
    var h = window.innerHeight;
    if (road && road.w > 0) {
      var cx = road.x + road.w / 2;
      // kept clear of the car's start position (road center, 0.8h)
      return [
        { x: cx - road.w * 0.24, y: h * 0.22 },
        { x: cx + road.w * 0.24, y: h * 0.42 },
        { x: cx - road.w * 0.18, y: h * 0.6 }
      ];
    }
    return [
      { x: w * 0.32, y: h * 0.28 },
      { x: w * 0.68, y: h * 0.48 },
      { x: w * 0.38, y: h * 0.62 }
    ];
  }

  // Places pickups only once track geometry exists (track.js builds on the
  // first draw, after all scripts have loaded), so the real track spots are
  // used from the start instead of the placeholder fallback spots.
  function tryPlace() {
    if (BR.track && !BR.track.built) return false;
    placePickups();
    return true;
  }

  function placePickups() {
    var spots = spawnSpots();
    pickups.length = 0;
    for (var i = 0; i < ORDER.length; i += 1) {
      var spot = spots[i % spots.length];
      pickups.push({ type: ORDER[i], x: spot.x, y: spot.y, taken: false, respawnAt: 0 });
    }
  }

  function resetRace() {
    activeUntil.Boost = 0;
    activeUntil.Shield = 0;
    activeUntil.Grip = 0;
    shieldSpent = false;
    lastTaken = null;
    if (tryPlace()) placed = true;
  }

  function isActive(name, t) {
    return activeUntil[name] > t;
  }

  function take(pickup, t) {
    pickup.taken = true;
    pickup.respawnAt = t + RESPAWN_MS;
    activeUntil[pickup.type] = t + DURATION_MS[pickup.type];
    if (pickup.type === 'Shield') shieldSpent = false;
    lastTaken = { name: pickup.type, until: activeUntil[pickup.type] };
  }

  // HUD exposure: the most recently activated powerup still active
  function refreshExposure(t) {
    if (lastTaken && isActive(lastTaken.name, t)) {
      BR.powerups.activeName = lastTaken.name;
      BR.powerups.activeUntil = lastTaken.until;
      return;
    }
    var best = null;
    for (var i = 0; i < ORDER.length; i += 1) {
      var name = ORDER[i];
      if (isActive(name, t) && (!best || activeUntil[name] > activeUntil[best])) {
        best = name;
      }
    }
    BR.powerups.activeName = best;
    BR.powerups.activeUntil = best ? activeUntil[best] : 0;
  }

  BR.powerups = {
    activeName: null,
    activeUntil: 0,
    pickups: pickups,

    update: function (dt) {
      var t = now();
      var state = BR.game ? BR.game.state : 'racing';

      // first placement waits for track geometry (see tryPlace)
      if (!placed) placed = tryPlace();

      // a new countdown means a fresh race
      if (state === 'countdown' && lastState !== 'countdown') resetRace();
      lastState = state;

      // respawn taken pickups, but never on top of the car
      for (var i = 0; i < pickups.length; i += 1) {
        var p = pickups[i];
        if (p.taken && t >= p.respawnAt) {
          var spots = spawnSpots();
          var reach = PICKUP_RADIUS + CAR_RADIUS + 12;
          var spot = null;
          for (var k = 0; k < spots.length; k += 1) {
            var s = spots[(i + k) % spots.length];
            if (!BR.car || Math.hypot(s.x - BR.car.x, s.y - BR.car.y) > reach) {
              spot = s;
              break;
            }
          }
          if (spot) {
            p.x = spot.x;
            p.y = spot.y;
            p.taken = false;
          } else {
            p.respawnAt = t + 1000; // every spot is near the car; retry shortly
          }
        }
      }

      // pickup overlap with the car, only while racing
      if (state === 'racing' && BR.car) {
        var overlap = PICKUP_RADIUS + CAR_RADIUS;
        for (var j = 0; j < pickups.length; j += 1) {
          var q = pickups[j];
          if (q.taken) continue;
          var dx = BR.car.x - q.x;
          var dy = BR.car.y - q.y;
          if (dx * dx + dy * dy <= overlap * overlap) take(q, t);
        }
      }

      refreshExposure(t);
    },

    draw: function (ctx) {
      var t = now();
      for (var i = 0; i < pickups.length; i += 1) {
        var p = pickups[i];
        if (p.taken) continue;
        var style = TYPES[p.type];
        var bob = Math.sin(t / 350 + i * 2) * 3;
        var x = p.x;
        var y = p.y + bob;
        var w = 34;
        var h = 26;

        // shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
        ctx.beginPath();
        ctx.ellipse(x, p.y + h / 2 + 4, w / 2, 5, 0, 0, Math.PI * 2);
        ctx.fill();

        // brick body with dark outline
        ctx.fillStyle = style.color;
        ctx.strokeStyle = style.dark;
        ctx.lineWidth = 2;
        ctx.fillRect(x - w / 2, y - h / 2, w, h);
        ctx.strokeRect(x - w / 2, y - h / 2, w, h);

        // four studs
        ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
        for (var sx = -1; sx <= 1; sx += 2) {
          for (var sy = -1; sy <= 1; sy += 2) {
            ctx.beginPath();
            ctx.arc(x + sx * 9, y + sy * 6.5, 3.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // letter on the brick face
        ctx.fillStyle = style.dark;
        ctx.font = 'bold 15px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(style.letter, x, y + 1);
      }
      ctx.textBaseline = 'top';
    },

    speedFactor: function () {
      return isActive('Boost', now()) ? 1.5 : 1;
    },

    gripFactor: function () {
      return isActive('Grip', now()) ? 1.6 : 1;
    },

    shieldActive: function () {
      return !shieldSpent && isActive('Shield', now());
    },

    consumeShield: function () {
      if (!this.shieldActive()) return false;
      shieldSpent = true;
      activeUntil.Shield = 0;
      if (lastTaken && lastTaken.name === 'Shield') lastTaken = null;
      refreshExposure(now());
      return true;
    }
  };
})();
