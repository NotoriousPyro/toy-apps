/* Brick Racer — core: canvas, game loop, input, race flow, placeholder
 * road and HUD. Classic script; owns the window.BR namespace together
 * with the other scripts. The scripts meet at these hooks:
 * - BR.input = { up, down, left, right }
 * - each frame calls, only if present: BR.car.update(dt, BR.input),
 *   BR.track.update(dt), BR.powerups.update(dt)
 * - then draws: placeholder road (only while BR.track is absent),
 *   BR.track.draw(ctx), BR.car.draw(ctx), BR.powerups.draw(ctx), HUD
 *
 * Hooks this file adds (defensive, read only if present):
 * - BR.game = { state, countdownLeft, goLeft, time, bestLap } — race flow.
 *   state is 'start' | 'countdown' | 'racing' | 'finished'. track.js may
 *   set BR.game.state = 'finished' (or provide BR.track.raceState =
 *   'finished') when the last lap is done; core.js then shows the finish
 *   screen. Parts read BR.game.state to know whether input counts.
 * - BR.road = { x, y, w, h } — the placeholder road rectangle, so car.js
 *   can slow down off the road. track.js may instead provide
 *   BR.track.onRoad(x, y), which car.js prefers.
 * - HUD reads, only if present: BR.track.lap, BR.track.totalLaps,
 *   BR.track.lapTimes (array of seconds), BR.track.bestLap (seconds),
 *   and BR.powerups.activeName with BR.powerups.activeUntil
 *   (a performance.now() timestamp in ms).
 * - restart calls BR.car.reset() if present.
 */
(function () {
  'use strict';

  window.BR = window.BR || {};

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var startScreen = document.getElementById('startScreen');
  var finishScreen = document.getElementById('finishScreen');
  var finishTimes = document.getElementById('finishTimes');

  var COUNTDOWN_SECONDS = 3;
  var GO_SECONDS = 0.8;

  /* ---------- input ---------- */

  BR.input = { up: false, down: false, left: false, right: false };

  var KEY_MAP = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    w: 'up', s: 'down', a: 'left', d: 'right',
    W: 'up', S: 'down', A: 'left', D: 'right'
  };

  function clearInput() {
    BR.input.up = false;
    BR.input.down = false;
    BR.input.left = false;
    BR.input.right = false;
  }

  window.addEventListener('keydown', function (event) {
    if (event.key === 'r' || event.key === 'R') {
      restart();
      return;
    }
    if ((event.key === 'Enter' || event.key === ' ') && BR.game.state === 'start') {
      event.preventDefault();
      startRace();
      return;
    }
    var action = KEY_MAP[event.key];
    if (action) {
      BR.input[action] = true;
      event.preventDefault();
    }
  });

  window.addEventListener('keyup', function (event) {
    var action = KEY_MAP[event.key];
    if (action) {
      BR.input[action] = false;
      event.preventDefault();
    }
  });

  window.addEventListener('blur', clearInput);

  var touchButtons = document.querySelectorAll('#touchControls button');
  Array.prototype.forEach.call(touchButtons, function (button) {
    var action = button.getAttribute('data-input');
    var press = function (event) {
      event.preventDefault();
      BR.input[action] = true;
    };
    var release = function (event) {
      event.preventDefault();
      BR.input[action] = false;
    };
    button.addEventListener('pointerdown', press);
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('pointerleave', release);
  });

  /* ---------- race flow (BR.game) ---------- */

  BR.game = {
    state: 'start',     // 'start' | 'countdown' | 'racing' | 'finished'
    countdownLeft: 0,   // seconds of 3-2-1 left
    goLeft: 0,          // seconds the GO! text stays up
    time: 0,            // racing time in seconds
    bestLap: null       // seconds; track.js may also provide BR.track.bestLap
  };

  function startRace() {
    BR.game.state = 'countdown';
    BR.game.countdownLeft = COUNTDOWN_SECONDS;
    BR.game.goLeft = 0;
    BR.game.time = 0;
    BR.game.bestLap = null;
    clearInput();
    startScreen.hidden = true;
    finishScreen.hidden = true;
    if (BR.car && BR.car.reset) BR.car.reset();
  }

  function restart() {
    startRace();
  }

  function showFinish() {
    if (!finishScreen.hidden) return; // already shown
    BR.game.state = 'finished';
    clearInput();
    var lines = [];
    var track = BR.track;
    if (track && track.lapTimes && track.lapTimes.length) {
      for (var i = 0; i < track.lapTimes.length; i += 1) {
        lines.push('Lap ' + (i + 1) + ': ' + track.lapTimes[i].toFixed(1) + ' s');
      }
      var best = track.bestLap;
      if (best == null) best = Math.min.apply(null, track.lapTimes);
      lines.push('Best lap: ' + best.toFixed(1) + ' s');
    } else {
      lines.push('Time: ' + BR.game.time.toFixed(1) + ' s');
    }
    finishTimes.innerHTML = lines.join('<br>');
    finishScreen.hidden = false;
  }

  document.getElementById('startButton').addEventListener('click', startRace);
  document.getElementById('restartButton').addEventListener('click', restart);

  /* ---------- placeholder road (only while BR.track is absent) ---------- */

  BR.road = { x: 0, y: 0, w: 0, h: 0 };

  // The placeholder scene is static, so it is rendered once per resize
  // into an offscreen canvas and blitted each frame.
  var background = document.createElement('canvas');

  // The canvas is sized by CSS layout (a flex column: the canvas sits above
  // the touch-control bar on phones), so measure its box instead of the
  // window and let CSS own the element's style size.
  var view = { w: 1, h: 1 };
  function resize() {
    var dpr = window.devicePixelRatio || 1;
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(1, Math.round(rect.width));
    var h = Math.max(1, Math.round(rect.height));
    view.w = w;
    view.h = h;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var roadW = Math.max(230, Math.round(w * 0.42));
    BR.road.w = roadW;
    BR.road.h = h;
    BR.road.x = Math.round((w - roadW) / 2);
    BR.road.y = 0;
    renderBackground(w, h, dpr);
  }

  window.addEventListener('resize', resize);

  function renderBackground(w, h, dpr) {
    background.width = Math.round(w * dpr);
    background.height = Math.round(h * dpr);
    var bctx = background.getContext('2d');
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var road = BR.road;
    // grass baseplate with a faint stud grid
    bctx.fillStyle = '#3d9b4f';
    bctx.fillRect(0, 0, w, h);
    bctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    for (var gx = 24; gx < w; gx += 48) {
      for (var gy = 24; gy < h; gy += 48) {
        bctx.beginPath();
        bctx.arc(gx, gy, 5, 0, Math.PI * 2);
        bctx.fill();
      }
    }
    // asphalt
    bctx.fillStyle = '#4a4a55';
    bctx.fillRect(road.x, road.y, road.w, road.h);
    // brick curbs on both edges
    var curbW = 14;
    for (var side = 0; side < 2; side += 1) {
      var cx = side === 0 ? road.x - curbW : road.x + road.w;
      for (var y = 0; y < h; y += 28) {
        bctx.fillStyle = (y / 28) % 2 === 0 ? '#e03b3b' : '#f5f5f7';
        bctx.fillRect(cx, y, curbW, 28);
      }
    }
    // dashed center line
    bctx.strokeStyle = '#f5f5f7';
    bctx.lineWidth = 4;
    bctx.setLineDash([26, 22]);
    bctx.beginPath();
    bctx.moveTo(road.x + road.w / 2, 0);
    bctx.lineTo(road.x + road.w / 2, h);
    bctx.stroke();
    bctx.setLineDash([]);
  }

  /* ---------- HUD ---------- */

  function drawHud(w, h) {
    ctx.textBaseline = 'top';
    ctx.font = 'bold 20px system-ui, sans-serif';

    // time, top left
    ctx.fillStyle = 'rgba(20, 20, 30, 0.55)';
    ctx.fillRect(10, 10, 150, 34);
    ctx.fillStyle = '#f5f5f7';
    ctx.textAlign = 'left';
    ctx.fillText('Time ' + BR.game.time.toFixed(1), 20, 17);

    // speed, top right
    var speed = BR.car ? Math.abs(BR.car.speed) : 0;
    var kmh = Math.round(speed * 0.25);
    ctx.fillStyle = 'rgba(20, 20, 30, 0.55)';
    ctx.fillRect(w - 170, 10, 160, 34);
    ctx.fillStyle = '#ffd23f';
    ctx.textAlign = 'right';
    ctx.fillText(kmh + ' km/h', w - 20, 17);

    // lap info, only when track.js provides it
    var track = BR.track;
    if (track && track.lap != null) {
      var total = track.totalLaps || 3;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(20, 20, 30, 0.55)';
      ctx.fillRect(w / 2 - 90, 10, 180, 34);
      ctx.fillStyle = '#f5f5f7';
      ctx.fillText('Lap ' + track.lap + '/' + total, w / 2, 17);
      var best = track.bestLap != null ? track.bestLap : BR.game.bestLap;
      if (best != null) {
        ctx.font = 'bold 16px system-ui, sans-serif';
        ctx.fillStyle = '#ffd23f';
        ctx.fillText('Best ' + best.toFixed(1) + ' s', w / 2, 50);
        ctx.font = 'bold 20px system-ui, sans-serif';
      }
    }

    // active powerup, only when powerups.js provides it
    var powerups = BR.powerups;
    if (powerups && powerups.activeName) {
      var left = Math.max(0, (powerups.activeUntil - performance.now()) / 1000);
      ctx.textAlign = 'left';
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(20, 20, 30, 0.55)';
      ctx.fillRect(10, h - 52, 220, 32);
      ctx.fillStyle = '#7ee081';
      ctx.fillText(powerups.activeName + ' ' + left.toFixed(1) + ' s', 20, h - 45);
      ctx.font = 'bold 20px system-ui, sans-serif';
    }
  }

  function drawCountdown(w, h) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (BR.game.state === 'countdown') {
      var n = Math.ceil(BR.game.countdownLeft);
      ctx.font = 'bold 120px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(20, 20, 30, 0.55)';
      ctx.fillText(String(n), w / 2 + 4, h / 2 + 6);
      ctx.fillStyle = '#ffd23f';
      ctx.fillText(String(n), w / 2, h / 2);
    } else if (BR.game.goLeft > 0) {
      ctx.font = 'bold 110px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(20, 20, 30, 0.55)';
      ctx.fillText('GO!', w / 2 + 4, h / 2 + 6);
      ctx.fillStyle = '#7ee081';
      ctx.fillText('GO!', w / 2, h / 2);
    }
    ctx.textBaseline = 'top';
  }

  /* ---------- loop ---------- */

  function update(dt) {
    if (BR.game.state === 'countdown') {
      BR.game.countdownLeft -= dt;
      if (BR.game.countdownLeft <= 0) {
        BR.game.countdownLeft = 0;
        BR.game.state = 'racing';
        BR.game.goLeft = GO_SECONDS;
      }
    } else if (BR.game.goLeft > 0) {
      BR.game.goLeft -= dt;
    }
    if (BR.game.state === 'racing') {
      BR.game.time += dt;
      // track.js may end the race itself
      if (BR.track && BR.track.raceState === 'finished') showFinish();
    }

    // contract: call each part only if present
    if (BR.car && BR.car.update) BR.car.update(dt, BR.input);
    if (BR.track && BR.track.update) BR.track.update(dt);
    if (BR.powerups && BR.powerups.update) BR.powerups.update(dt);

    // finish screen: shown when the race is finished, whether track.js set
    // BR.track.raceState = 'finished' (checked above) or anything set
    // BR.game.state = 'finished' directly
    if (BR.game.state === 'finished') showFinish();
  }

  function draw() {
    var w = view.w;
    var h = view.h;
    if (!BR.track) ctx.drawImage(background, 0, 0, w, h);
    if (BR.track && BR.track.draw) BR.track.draw(ctx);
    if (BR.car && BR.car.draw) BR.car.draw(ctx);
    if (BR.powerups && BR.powerups.draw) BR.powerups.draw(ctx);
    drawHud(w, h);
    drawCountdown(w, h);
  }

  var last = performance.now();
  function frame(now) {
    var dt = (now - last) / 1000;
    last = now;
    if (dt > 0.05) dt = 0.05; // clamp after tab switches
    if (dt < 0) dt = 0;
    update(dt);
    draw();
    window.requestAnimationFrame(frame);
  }

  resize();
  if (BR.car && BR.car.reset) BR.car.reset();
  window.requestAnimationFrame(frame);
})();
