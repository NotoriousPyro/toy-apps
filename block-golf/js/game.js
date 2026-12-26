/* Block Golf — game flow (BG.game)
 *
 * Classic script, attaches to window.BG. Drives a hot-seat round of 1-4
 * players over the BG.course holes, or a single custom (builder) hole.
 * Works headless: BG.ui, BG.input, BG.sound and a scene are all optional
 * and called defensively; the app wires the real ones.
 *
 * States (BG.game.state):
 *   'menu'      initial; also set by the app when it shows the menu
 *   'setup'     set by the app while the player setup screen is up
 *   'aim'       current player may shoot (BG.input enabled)
 *   'rolling'   ball is moving; input disabled
 *   'holed'     a player just holed; short pause (holedDelay), then the
 *               turn passes
 *   'holeEnd'   all players finished the hole; short pause (holeEndDelay),
 *               then the scorecard
 *   'scorecard' scorecard is up; BG.ui.showScorecard(data, cb) was called
 *               if UI exists, otherwise wait for BG.game.continue()
 *   'gameOver'  winner announced (onGameOver, BG.ui.showWinner if present)
 *   'builder'   set by the app while the builder is open
 *   'custom'    set by the app when a custom hole is being set up; actual
 *               custom play runs through the normal aim/rolling/... states
 *               with BG.game.mode === 'custom'
 *
 * Rules implemented (game rules + the physics conventions in js/physics.js):
 *   - Hot-seat: on each hole players play in order, each until holed (or
 *     the stroke cap); then the next hole; scorecard after every hole and
 *     the winner after the last (lowest total strokes, to-par shown).
 *   - Stroke cap 10 per player per hole: at rest without holing on stroke
 *     10 the ball is picked up and the hole is recorded as exactly 10.
 *   - Water / out-of-bounds (ball.inWater from course zones): +1 penalty
 *     stroke and the ball resets to its last dry position. lastDry is
 *     recorded only at GROUND level (ball bottom <= 0.05) — never on a
 *     bridge deck, because reset() lands at ground level and a deck spot
 *     would drop the ball under the bridge and re-flag water (penalty
 *     loop). If no dry spot was recorded yet, the reset goes to the tee.
 *   - Every turn start respawns the ball at the tee (BG.ball.spawn ->
 *     physics reset: fresh state, ghostWalls cleared) and respawns the
 *     powerup pickups (fair hot-seat).
 *   - Sounds: hit on shot, wall/bounce from ball.impactCount/lastImpact,
 *     water on penalty, hole + party on drop-in.
 *
 *   BG.game.start(playerNames[])            1-4 players, full round
 *   BG.game.startCustom(holeDef, names[])   single custom hole
 *   BG.game.setScene(scene)                 optional, for course/ball meshes
 *   BG.game.onShot(shot)                    from BG.input: {dir:{x,z}, power}
 *   BG.game.update(dt)                      render loop: animates the hole,
 *                                           steps ball + powerups, flow
 *   BG.game.continue()                      advance past the scorecard when
 *                                           no UI callback drove it
 *   BG.game.refundStroke()                  secondTry powerup: -1 stroke
 *   BG.game.currentPlayer() / currentHole() / holeIndex() / strokes()
 *   BG.game.onStateChange(cb) / onHoleEnd(cb) / onGameOver(cb)
 *   BG.game.setState(s)                     for the app ('menu'/'builder'/...)
 *   BG.game.mode                            'round' | 'custom'
 *   BG.game.holedDelay / holeEndDelay       pause lengths in seconds (tests
 *                                           may set them to 0)
 */
(function () {
  'use strict';

  var BG = (window.BG = window.BG || {});

  var STROKE_CAP = 10;
  var GROUND_EPS = 0.05; // ball bottom at or below this = ground level

  var state = 'menu';
  var mode = 'round';
  var scene = null;
  var runtime = null;
  var customDef = null;
  var holeList = [];
  var holeCount = 0;
  var holeIndex = 0;
  var holeId = null;
  var currentPlayer = 0;
  var done = [];
  var strokesThisTurn = 0;
  var lastDry = { x: 0, z: 0 };
  var lastImpactCount = 0;
  var time = 0;
  var holedTimer = 0;
  var holeEndTimer = 0;
  var pendingAdvance = null;

  var stateCbs = [];
  var holeEndCbs = [];
  var gameOverCbs = [];

  function fire(cbs, arg) {
    for (var i = 0; i < cbs.length; i++) cbs[i](arg);
  }

  function setState(s) {
    if (state === s) return;
    var prev = state;
    state = s;
    fire(stateCbs, { state: s, previous: prev });
  }

  function inputEnabled(b) {
    if (BG.input && typeof BG.input.enabled === 'function') BG.input.enabled(b);
  }

  function toast(msg) {
    if (BG.ui && typeof BG.ui.toast === 'function') BG.ui.toast(msg);
  }

  function playerColor(idx) {
    var p = BG.score.players[idx];
    return p ? p.color : undefined;
  }

  function buildHoleList() {
    var defs = BG.holes || [];
    return defs.map(function (def, i) {
      return {
        id: def.id != null ? def.id : i,
        name: def.name || ('Hole ' + (i + 1)),
        par: typeof def.par === 'number' ? def.par : 3
      };
    });
  }

  function loadHole(i) {
    if (runtime && typeof runtime.dispose === 'function') runtime.dispose();
    if (BG.powerups) BG.powerups.clear();
    runtime = (mode === 'custom')
      ? BG.course.custom(customDef, scene)
      : BG.course.load(i, scene);
    var def = runtime.def || {};
    holeId = def.id != null ? def.id : (mode === 'custom' ? 'custom' : i);
    BG.score.setPar(holeId, runtime.par);
    if (BG.powerups) BG.powerups.spawn(runtime, scene);
    time = 0;
    done = BG.score.players.map(function () { return false; });
  }

  function turnStart() {
    var tee = runtime.tee || { x: 0, z: 0 };
    // spawn resets the physics state: still, dry, ground level, no ghost
    // walls — a fresh state is required at every turn start.
    BG.ball.spawn({ x: tee.x, z: tee.z, color: playerColor(currentPlayer) });
    lastDry.x = tee.x;
    lastDry.z = tee.z;
    strokesThisTurn = 0;
    lastImpactCount = 0;
    if (BG.powerups) BG.powerups.respawn();
    setState('aim');
    inputEnabled(true);
  }

  function advance() {
    done[currentPlayer] = true;
    var n = BG.score.players.length;
    for (var step = 1; step <= n; step++) {
      var idx = (currentPlayer + step) % n;
      if (!done[idx]) {
        currentPlayer = idx;
        turnStart();
        return;
      }
    }
    endHole();
  }

  function endHole() {
    setState('holeEnd');
    holeEndTimer = api.holeEndDelay;
    var results = BG.score.players.map(function (p, i) {
      return { playerIdx: i, name: p.name, strokes: BG.score.strokesFor(i, holeId) };
    });
    fire(holeEndCbs, {
      mode: mode,
      holeIndex: holeIndex,
      holeId: holeId,
      name: runtime.name,
      par: runtime.par,
      results: results
    });
  }

  function toScorecard() {
    setState('scorecard');
    var data = BG.score.scorecardData(holeList);
    pendingAdvance = afterScorecard;
    if (BG.ui && typeof BG.ui.showScorecard === 'function') {
      BG.ui.showScorecard(data, function () { api.continue(); });
    }
    // without a UI the app (or a test) calls BG.game.continue()
  }

  function afterScorecard() {
    if (mode === 'custom' || holeIndex >= holeCount - 1) {
      toGameOver();
      return;
    }
    holeIndex += 1;
    currentPlayer = 0;
    loadHole(holeIndex);
    turnStart();
  }

  function toGameOver() {
    setState('gameOver');
    var data = {
      mode: mode,
      winner: BG.score.winner(),
      totals: BG.score.totals(),
      players: BG.score.players,
      scorecard: BG.score.scorecardData(holeList)
    };
    fire(gameOverCbs, data);
    if (BG.ui && typeof BG.ui.showWinner === 'function') {
      BG.ui.showWinner(data, function () {});
    }
  }

  function penaltyToast() {
    // bounds zones flag out-of-bounds; water/out zones flag water — say which
    var st = BG.ball.state;
    var zones = (runtime && runtime.zones) || [];
    for (var i = 0; i < zones.length; i++) {
      var z = zones[i];
      if (z.type === 'bounds' && st &&
          (st.pos.x < z.minX || st.pos.x > z.maxX || st.pos.z < z.minZ || st.pos.z > z.maxZ)) {
        return 'Out of bounds! +1 stroke';
      }
    }
    return 'Water! +1 stroke';
  }

  function applyWaterPenalty() {
    if (BG.sound && BG.sound.water) BG.sound.water();
    BG.score.recordStroke(currentPlayer, holeId, 1);
    strokesThisTurn += 1;
    toast(penaltyToast());
    if (strokesThisTurn >= STROKE_CAP) {
      applyPickUp();
      return;
    }
    // reset to the last dry spot; spawn() lands at ground level with a
    // fresh state, so a re-flag loop is impossible from a dry ground spot
    BG.ball.spawn({ x: lastDry.x, z: lastDry.z, color: playerColor(currentPlayer) });
    lastImpactCount = 0;
    setState('aim');
    inputEnabled(true);
  }

  function applyHoled() {
    setState('holed');
    holedTimer = api.holedDelay;
    if (BG.sound) {
      if (BG.sound.hole) BG.sound.hole();
      if (BG.sound.party) BG.sound.party();
    }
    if (BG.ui && BG.ui.party) BG.ui.party();
    var p = BG.score.players[currentPlayer];
    if (p) toast(p.name + ' holed in ' + strokesThisTurn + '!');
  }

  function applyPickUp() {
    BG.score.setStrokes(currentPlayer, holeId, STROKE_CAP);
    strokesThisTurn = STROKE_CAP;
    var p = BG.score.players[currentPlayer];
    if (p) toast(p.name + ' reaches ' + STROKE_CAP + ' strokes — ball picked up');
    advance();
  }

  function stepRolling(dt) {
    var st = BG.ball.state;
    if (!st) { setState('aim'); return; }
    BG.ball.update(dt, runtime.colliders || [], runtime.zones || []);
    if (BG.powerups) BG.powerups.update(dt, st, runtime, api);

    // bounce sounds from the physics impact events
    if (st.impactCount > lastImpactCount) {
      lastImpactCount = st.impactCount;
      var impact = st.lastImpact || { strength: 0, tag: 'wall' };
      if (BG.sound) {
        if ((impact.tag || 'wall') === 'wall') {
          if (BG.sound.wall) BG.sound.wall();
        } else if (BG.sound.bounce) {
          BG.sound.bounce(Math.min(1, (impact.strength || 0) / 8));
        }
      }
    }

    // last dry position — GROUND LEVEL only (never a bridge deck: see header)
    if (!st.inWater && !st.holed && (st.pos.y - st.radius) <= GROUND_EPS) {
      lastDry.x = st.pos.x;
      lastDry.z = st.pos.z;
    }

    if (st.inWater) { applyWaterPenalty(); return; }
    if (st.holed) { applyHoled(); return; }

    if (!BG.ball.isMoving()) {
      if (strokesThisTurn >= STROKE_CAP) { applyPickUp(); return; }
      setState('aim');
      inputEnabled(true);
    }
  }

  function validNames(playerNames) {
    if (!Array.isArray(playerNames) || playerNames.length < 1 || playerNames.length > 4) {
      throw new Error('BG.game: 1-4 player names required');
    }
    return playerNames.map(function (n, i) {
      return (n == null || String(n).trim() === '') ? ('Player ' + (i + 1)) : String(n);
    });
  }

  var api = {
    mode: 'round',
    holedDelay: 1.6,
    holeEndDelay: 1.0,

    setScene: function (s) {
      scene = s || null;
      if (BG.ball && typeof BG.ball.init === 'function') BG.ball.init(scene);
    },

    setState: setState,

    start: function (playerNames) {
      var names = validNames(playerNames);
      if (!BG.course || typeof BG.course.load !== 'function') {
        throw new Error('BG.game.start: BG.course is missing');
      }
      mode = 'round';
      api.mode = 'round';
      customDef = null;
      holeList = buildHoleList();
      holeCount = typeof BG.course.count === 'function' ? BG.course.count() : holeList.length;
      if (!holeCount) throw new Error('BG.game.start: the course has no holes');
      BG.score.newGame(names, holeList);
      holeIndex = 0;
      currentPlayer = 0;
      pendingAdvance = null;
      loadHole(0);
      turnStart();
    },

    startCustom: function (holeDef, playerNames) {
      var names = validNames(playerNames);
      if (!holeDef || typeof holeDef.build !== 'function') {
        throw new Error('BG.game.startCustom: a holeDef with build(BG) is required');
      }
      if (!BG.course || typeof BG.course.custom !== 'function') {
        throw new Error('BG.game.startCustom: BG.course is missing');
      }
      mode = 'custom';
      api.mode = 'custom';
      customDef = holeDef;
      holeList = [{
        id: holeDef.id != null ? holeDef.id : 'custom',
        name: holeDef.name || 'Custom hole',
        par: typeof holeDef.par === 'number' ? holeDef.par : 3
      }];
      holeCount = 1;
      BG.score.newGame(names, holeList);
      holeIndex = 0;
      currentPlayer = 0;
      pendingAdvance = null;
      loadHole(0);
      turnStart();
    },

    onShot: function (shot) {
      if (state !== 'aim' || !runtime) return;
      shot = shot || {};
      strokesThisTurn += 1;
      BG.score.recordStroke(currentPlayer, holeId, 1);
      if (BG.sound && BG.sound.hit) BG.sound.hit(shot.power != null ? shot.power : 0.5);
      BG.ball.shoot(shot);
      lastImpactCount = BG.ball.state ? BG.ball.state.impactCount : 0;
      setState('rolling');
      inputEnabled(false);
    },

    update: function (dt) {
      if (!(dt > 0)) return;
      if (runtime && typeof runtime.update === 'function') {
        time += dt;
        runtime.update(time, dt);
      }
      if (state === 'rolling') {
        stepRolling(dt);
      } else if (state === 'holed') {
        // keep stepping so the ball's cup-sink animation plays; physics.step
        // early-returns on a holed ball, so this only syncs the mesh
        if (BG.ball.state) BG.ball.update(dt, runtime.colliders || [], runtime.zones || []);
        holedTimer -= dt;
        if (holedTimer <= 0) advance();
      } else if (state === 'holeEnd') {
        holeEndTimer -= dt;
        if (holeEndTimer <= 0) toScorecard();
      }
    },

    continue: function () {
      if (state === 'scorecard' && pendingAdvance) {
        var fn = pendingAdvance;
        pendingAdvance = null;
        fn();
      }
    },

    refundStroke: function () {
      if (!runtime) return;
      if (strokesThisTurn > 0) strokesThisTurn -= 1;
      BG.score.recordStroke(currentPlayer, holeId, -1);
      toast('Second Try: one stroke back');
    },

    currentPlayer: function () { return currentPlayer; },
    currentHole: function () { return runtime; },
    holeIndex: function () { return holeIndex; },
    strokes: function () {
      if (!runtime) return 0;
      return BG.score.strokesFor(currentPlayer, holeId);
    },

    onStateChange: function (cb) { stateCbs.push(cb); },
    onHoleEnd: function (cb) { holeEndCbs.push(cb); },
    onGameOver: function (cb) { gameOverCbs.push(cb); },

    STROKE_CAP: STROKE_CAP
  };

  Object.defineProperty(api, 'state', {
    get: function () { return state; }
  });

  BG.game = api;
})();
