/* Block Golf — scorekeeping (BG.score)
 *
 * Classic script, attaches to window.BG. Pure data, no THREE, no DOM —
 * testable headless.
 *
 *   BG.score.newGame(playerNames[], holes?)  -> players [{name, color,
 *     strokes:{holeId:n}, total}]; holes (optional) is [{id, name, par}]
 *     or a {holeId: par} map and registers the pars up front.
 *   BG.score.setPar(holeId, par) / setPars(holesOrMap)  register pars
 *     (the game does this as each hole loads; toPar needs them).
 *   BG.score.recordStroke(playerIdx, holeId, n)  add n strokes (default 1;
 *     negative refunds, clamped at 0 — the secondTry powerup refunds one).
 *   BG.score.setStrokes(playerIdx, holeId, n)  absolute value (the cap-10
 *     pick-up records exactly 10).
 *   BG.score.strokesFor(playerIdx, holeId)  -> n (0 when not played)
 *   BG.score.totalFor(playerIdx)  -> total strokes over played holes
 *   BG.score.totals()  -> [{name, color, total, toPar}]; toPar is against
 *     the pars of the holes that player has actually played.
 *   BG.score.winner()  -> playerIdx of the unique lowest total, or null
 *     (no players yet, or a tie — the UI announces a tie instead).
 *   BG.score.scorecardData(holes?)  -> {holes, rows, winner} for BG.ui;
 *     rows are [{name, color, cells:[{holeId, played, strokes, toPar}],
 *     total, toPar}]; holes defaults to the registered pars.
 *
 * Player colors are bright toy colors, indexed by player number.
 */
(function () {
  'use strict';

  var BG = (window.BG = window.BG || {});

  var COLORS = [0xe74c3c, 0x3498db, 0x2ecc71, 0xf1c40f]; // red, blue, green, yellow

  var players = [];
  var pars = {};      // holeId -> par
  var holeOrder = []; // holeIds in registration order

  function recomputeTotal(p) {
    var total = 0;
    for (var id in p.strokes) {
      if (Object.prototype.hasOwnProperty.call(p.strokes, id)) total += p.strokes[id];
    }
    p.total = total;
  }

  function parSumFor(p) {
    var sum = 0;
    for (var id in p.strokes) {
      if (Object.prototype.hasOwnProperty.call(p.strokes, id)) {
        sum += (typeof pars[id] === 'number' ? pars[id] : 0);
      }
    }
    return sum;
  }

  function registerHoles(holesOrMap) {
    if (!holesOrMap) return;
    if (Array.isArray(holesOrMap)) {
      holesOrMap.forEach(function (h) {
        if (h && h.id != null && typeof h.par === 'number') api.setPar(h.id, h.par);
      });
    } else {
      for (var id in holesOrMap) {
        if (Object.prototype.hasOwnProperty.call(holesOrMap, id)) {
          api.setPar(id, holesOrMap[id]);
        }
      }
    }
  }

  var api = {
    players: players,

    newGame: function (playerNames, holesOrMap) {
      players = (playerNames || []).map(function (name, i) {
        return { name: String(name), color: COLORS[i % COLORS.length], strokes: {}, total: 0 };
      });
      api.players = players;
      pars = {};
      holeOrder = [];
      registerHoles(holesOrMap);
      return players;
    },

    setPar: function (holeId, par) {
      if (typeof par !== 'number') return;
      if (typeof pars[holeId] !== 'number') holeOrder.push(holeId);
      pars[holeId] = par;
    },

    setPars: registerHoles,

    recordStroke: function (playerIdx, holeId, n) {
      var p = players[playerIdx];
      if (!p) return;
      if (n == null) n = 1;
      var cur = p.strokes[holeId] || 0;
      p.strokes[holeId] = Math.max(0, cur + n);
      recomputeTotal(p);
    },

    setStrokes: function (playerIdx, holeId, n) {
      var p = players[playerIdx];
      if (!p) return;
      p.strokes[holeId] = Math.max(0, n);
      recomputeTotal(p);
    },

    strokesFor: function (playerIdx, holeId) {
      var p = players[playerIdx];
      if (!p) return 0;
      return p.strokes[holeId] || 0;
    },

    totalFor: function (playerIdx) {
      var p = players[playerIdx];
      return p ? p.total : 0;
    },

    totals: function () {
      return players.map(function (p) {
        return {
          name: p.name,
          color: p.color,
          total: p.total,
          toPar: p.total - parSumFor(p)
        };
      });
    },

    winner: function () {
      if (!players.length) return null;
      var best = null;
      var tie = false;
      for (var i = 0; i < players.length; i++) {
        var t = players[i].total;
        if (best === null || t < players[best].total) { best = i; tie = false; }
        else if (t === players[best].total) { tie = true; }
      }
      return tie ? null : best;
    },

    scorecardData: function (holes) {
      var cols = holes;
      if (!cols) {
        cols = holeOrder.map(function (id) { return { id: id, par: pars[id] }; });
      }
      var rows = players.map(function (p, idx) {
        var cells = cols.map(function (h) {
          var played = Object.prototype.hasOwnProperty.call(p.strokes, h.id);
          var s = played ? p.strokes[h.id] : null;
          return {
            holeId: h.id,
            played: played,
            strokes: s,
            toPar: played && typeof h.par === 'number' ? s - h.par : null
          };
        });
        return {
          name: p.name,
          color: p.color,
          cells: cells,
          total: p.total,
          toPar: p.total - parSumFor(p)
        };
      });
      return { holes: cols, rows: rows, winner: api.winner() };
    }
  };

  BG.score = api;
})();
