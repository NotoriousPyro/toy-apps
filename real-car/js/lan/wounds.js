/* Real Car — gunshot wounds (js/wounds.js) in a LAN game.
 *
 * A shot is rolled once, on the host. A friend who is hit gets that wound and
 * bleeds from it on his own machine, as alone; he tells what has become of it.
 * The host tells the same of the people of his town and of the bunker guards.
 * Everybody else copies that state, bleeding included (told anew at every
 * twentieth): nobody rolls it or counts it on. The host keeps it
 * for those who join later, and for a friend who lost the connection.
 *
 * RC.lanWounds = { init(), update(dt), hit(seat, from, at, power),
 *                  guard(root, from, hit, power), out(seat) }
 *
 * A state is [kind, id, health, outcome, bleed, ...wounds of 7 numbers];
 * kind 0 a player by seat, 1 one of the town by its net id, 2 a guard. */
window.RC = window.RC || {};
RC.lanWounds = (function () {
  'use strict';

  var PARTS = ['torso', 'head', 'heart', 'arm', 'leg'], SIDES = [null, 'L', 'R'];
  var OUTCOMES = ['unhurt', 'wounded', 'down', 'dead'];
  var MOST = 12;               /* wounds of one body in a message */
  var SETTLE = 1.5;            /* s after joining until his name is known */

  var book = {};               /* 'kind:id' -> { row, state, sig, mine } */
  var left = {};               /* host: name -> the row of one who left */
  var names = {}, coming = {}; /* host: seat -> name; seat -> s until looked up */

  function host() { return RC.lan.role === 'host'; }
  function guest() { return RC.lan.role === 'guest' && !!RC.lan.id; }
  function m(v) { return Math.round(v * 1000); }

  /* ---- the state on the wire ---- */

  function wound(w) {
    return [Math.max(0, PARTS.indexOf(w.part)), Math.max(0, SIDES.indexOf(w.side)), m(w.severity),
      w.armoured ? 1 : 0, Math.round(w.harm * 10), Math.round(w.rate * 1e5), Math.round(w.blood * 1e4)];
  }

  function unwound(a) {
    return { part: PARTS[a[0]], side: SIDES[a[1]], severity: a[2] / 1000, armoured: !!a[3],
      harm: a[4] / 10, rate: a[5] / 1e5, blood: a[6] / 1e4 };
  }

  function pack(kind, id, state, health) {
    var row = [kind, id, Math.round(health)];
    if (!state) return row.concat(0, 0);
    row.push(OUTCOMES.indexOf(state.outcome), Math.round(state.bleed * 1e4));
    state.wounds.slice(-MOST).forEach(function (w) { row = row.concat(wound(w)); });
    return row;
  }

  function unpack(row) {
    var state = { outcome: OUTCOMES[row[3]], bleed: row[4] / 1e4, wounds: [] };
    for (var i = 5; i < row.length; i += 7) state.wounds.push(unwound(row.slice(i, i + 7)));
    return state.wounds.length ? state : null;
  }

  /* what is worth telling anew */
  function sig(state, health) {
    if (!state) return '';
    return [state.outcome, state.wounds.length, state.wounds.some(function (w) { return w.blood > 0; }),
      Math.floor(state.bleed * 20), Math.floor(health / 10)].join();
  }

  /* ---- whom a row is about ---- */

  function guards() { return (RC.armyBunker && RC.armyBunker.guards) || []; }

  /* host: everybody of the town and the bunker, [kind, id, root] */
  function people() {
    var out = [], id = RC.lanPopulation && RC.lanPopulation.netId;
    if (id) {
      ((RC.pedestrians && RC.pedestrians.walking()) || []).forEach(function (w) {
        out.push([1, id(w), w.root]);
      });
      var police = RC.police || {};
      [].concat(police.footOfficers || [], police.fallenOfficers || [], (RC.arrest && RC.arrest.figure) || [])
        .forEach(function (f) { if (f.root) out.push([1, id(f.root), f.root]); });
    }
    guards().forEach(function (g) { out.push([2, g.n, g.m.root]); });
    return out;
  }

  /* host: tell of one whose wounds are not as last told */
  function tell(kind, id, state, health, mine) {
    var key = kind + ':' + id, had = book[key], now = sig(state, health);
    if (now === (had ? had.sig : '')) return;
    var row = pack(kind, id, state, health);
    if (state) book[key] = { row: row, state: state, sig: now, mine: mine };
    else delete book[key];
    RC.lan.send('wounds', row);
  }

  /* somebody else's state, copied */
  function copy(row) {
    var key = row[0] + ':' + row[1], state = unpack(row);
    if (!state) {
      if (book[key]) dress(book[key], row, null);
      delete book[key];
      return;
    }
    var entry = book[key] || (book[key] = {});
    entry.row = row;
    entry.state = state;
    entry.mine = false;
  }

  /* the figure that stands for him here */
  function figure(row) {
    if (row[0] === 0) {
      var a = RC.lanWorld && RC.lanWorld.avatar(row[1]);
      return a ? { root: a.root, down: !!a.fall } : null;
    }
    if (row[0] === 2) {
      var g = guards().filter(function (one) { return one.n === row[1]; })[0];
      return g ? { root: g.m.root, down: !!g.m.root.userData.shotDown } : null;
    }
    var w = RC.pedestrians.walking().filter(function (one) { return one.net === row[1]; })[0];
    return w ? { root: w.root, down: !!w.down } : null;
  }

  /* his wounds onto the figure, for the poses and what depends on them */
  function dress(entry, row, state) {
    var who = figure(row);
    if (!who) return;
    var data = who.root.userData;
    if (!state) {
      delete data.wounds;
      delete data.downed;
    } else {
      data.wounds = state;
      data.woundsFell = false;
      data.downed = state.outcome === 'down';
      if (RC.woundPoses) RC.woundPoses.watch(who.root);
    }
    /* a guard's own machine knocks him down (npc-falls.js) */
    if (row[0] !== 2) data.shotDown = who.down;
  }

  /* ---- the host rolls ---- */

  /* A gunshot has reached the friend in this seat, at `at`. */
  function hit(seat, from, at, power) {
    if (!host()) return;
    var mine = seat === RC.lan.id, a = !mine && RC.lanWorld.avatar(seat);
    var root = mine ? RC.player.body && RC.player.body.figure : a && a.root;
    if (!root) return;
    var key = '0:' + seat, had = mine ? RC.player.state.wounds : book[key] && book[key].state;
    if (had && had.outcome === 'dead') return;
    var state = had ? { outcome: had.outcome, bleed: had.bleed, wounds: had.wounds.slice() } :
      RC.wounds.create();
    var report = RC.weapons.woundSpot(root, from,
      { point: new THREE.Vector3(at.x, at.y, at.z), object: root });
    var w = RC.wounds.resolve(state, { part: report.part, side: report.side, power: power });
    var d = wound(w).concat(OUTCOMES.indexOf(state.outcome), m(report.dir.x), m(report.dir.z),
      Math.round(at.x * 100), Math.round(at.y * 100), Math.round(at.z * 100));
    if (mine) return struck(d);
    /* until he says how it is with him, so that the next pellet counts on */
    if (book[key]) book[key].state = state;
    else book[key] = { row: pack(0, seat, state, 100), state: state, mine: false };
    RC.lan.send('struck', d, seat);
  }

  /* on the machine of the one who is hit */
  function struck(d) {
    RC.weapons.shot(unwound(d), OUTCOMES[d[7]], { x: d[8] / 1000, z: d[9] / 1000 },
      { x: d[10] / 100, y: d[11] / 100, z: d[12] / 100 });
    /* tell of it whatever came of it: the host has counted it */
    book['0:' + RC.lan.id] = { sig: '-', mine: true };
  }

  /* A guest's gun has struck a guard: where, and the host rolls it. */
  function guard(root, from, strike, power) {
    if (!guest()) return false;
    var g = guards().filter(function (one) { return one.m.root === root; })[0];
    if (!g) return false;
    var report = RC.weapons.woundSpot(root, from, strike);
    /* and where he stands here: everybody walks his own guards, so it is
       here that he falls */
    RC.lan.send('guardhit', [g.n, PARTS.indexOf(report.part), SIDES.indexOf(report.side),
      m(report.direct), m(power), report.armoured ? 1 : 0, m(report.dir.x), m(report.dir.z),
      Math.round(root.position.x * 100), Math.round(root.position.z * 100), m(root.rotation.y)]);
    return true;
  }

  function guardHit(d) {
    var g = guards().filter(function (one) { return one.n === d[0]; })[0];
    if (!g) return;
    if (!g.m.root.userData.shotDown) {
      g.m.root.position.x = d[8] / 100;
      g.m.root.position.z = d[9] / 100;
      g.m.root.rotation.y = d[10] / 1000;
    }
    RC.weapons.strikeAt(g.m.root, { part: PARTS[d[1]], side: SIDES[d[2]], direct: d[3] / 1000,
      power: d[4] / 1000, armoured: !!d[5] }, { x: d[6] / 1000, y: 0, z: d[7] / 1000 });
  }

  /* down or dead of his wounds: he fires no more */
  function out(seat) {
    var e = book['0:' + seat];
    return !!e && !!e.state && (e.state.outcome === 'down' || e.state.outcome === 'dead');
  }

  /* ---- each frame ---- */

  function own() {
    var key = '0:' + RC.lan.id, state = RC.player.state.wounds || null;
    var health = RC.satnavHealth ? RC.satnavHealth.value : 100;
    if (host()) return tell(0, RC.lan.id, state, health, true);
    var had = book[key], now = sig(state, health);
    if (now === (had ? had.sig : '')) return;
    if (state) book[key] = { sig: now, mine: true };
    else delete book[key];
    RC.lan.send('wounds', pack(0, RC.lan.id, state, health));
  }

  function update(dt) {
    if (!RC.lan.id) return;
    own();
    Object.keys(book).forEach(function (key) {
      var e = book[key];
      if (e.mine || !e.row) return;
      dress(e, e.row, e.state);
    });
    if (!host()) return;
    var here = {};
    people().forEach(function (p) {
      here[p[0] + ':' + p[1]] = true;
      tell(p[0], p[1], p[2].userData.wounds || null, 100, true);
    });
    Object.keys(book).forEach(function (key) {
      if (key.charAt(0) !== '0' && !here[key]) delete book[key];
    });
    RC.lan.peers.forEach(function (seat) { names[seat] = RC.lanNames.of(seat); });
    Object.keys(coming).forEach(function (seat) {
      if ((coming[seat] -= dt) > 0) return;
      delete coming[seat];
      var name = RC.lanNames.of(Number(seat)), row = left[name];
      if (!row) return;
      delete left[name];
      row = [0, Number(seat)].concat(row.slice(2));
      copy(row);
      RC.lan.send('wounds', row, Number(seat));    /* his own again */
      RC.lan.peers.forEach(function (id) {
        if (id !== Number(seat)) RC.lan.send('wounds', row, id);
      });
    });
  }

  /* ---- the wire ---- */

  function whole(a, low, high) {
    return Array.isArray(a) && a.length >= low && a.length <= high &&
      a.every(function (v) { return Number.isInteger(v) && Math.abs(v) <= 1e9; });
  }

  function woundOk(d, i) { return d[i] >= 0 && d[i] < PARTS.length && d[i + 1] >= 0 && d[i + 1] < SIDES.length; }

  function valid(d) {
    if (!whole(d, 5, 5 + 7 * MOST) || (d.length - 5) % 7 || d[0] < 0 || d[0] > 2 ||
        d[3] < 0 || d[3] >= OUTCOMES.length) return null;
    for (var i = 5; i < d.length; i += 7) if (!woundOk(d, i)) return null;
    return d;
  }

  function heard(row, from) {
    if (guest()) {
      if (from !== 1) return;
      if (row[0] === 0 && row[1] === RC.lan.id) {
        RC.player.state.wounds = unpack(row);
        if (RC.satnavHealth) RC.satnavHealth.hurt(RC.satnavHealth.value - row[2]);
        return;
      }
      return copy(row);
    }
    /* a friend speaks of himself only */
    if (row[0] !== 0) return;
    row = [0, from].concat(row.slice(2));
    copy(row);
    RC.lan.peers.forEach(function (id) { if (id !== from) RC.lan.send('wounds', row, id); });
  }

  function clear() { book = {}; left = {}; names = {}; coming = {}; }

  function init() {
    var lan = RC.lan;
    lan.define('wounds', { valid: valid });
    lan.define('struck', { valid: function (d) {
      return whole(d, 13, 13) && woundOk(d, 0) && d[7] >= 0 && d[7] < OUTCOMES.length ? d : null;
    } });
    lan.define('guardhit', { valid: function (d) {
      return whole(d, 11, 11) && woundOk(d, 1) && d[3] >= 0 && d[3] <= 1000 && d[4] >= 0 && d[4] <= 2000 ? d : null;
    } });
    lan.on('wounds', heard);
    lan.on('struck', function (d, from) { if (guest() && from === 1) struck(d); });
    lan.on('guardhit', function (d) { if (host()) guardHit(d); });
    lan.on('join', function (seat) {
      if (!host()) return;
      coming[seat] = SETTLE;
      Object.keys(book).forEach(function (key) {
        var e = book[key];
        if (e.state) lan.send('wounds', pack(e.row[0], e.row[1], e.state, e.row[2]), seat);
      });
    });
    lan.on('leave', function (seat) {
      delete coming[seat];
      var e = book['0:' + seat];
      if (host() && e && e.row && names[seat]) {
        left[names[seat]] = pack(0, seat, e.state, e.row[2]);
      }
      if (e) { if (e.row) dress(e, e.row, null); delete book['0:' + seat]; }
    });
    lan.on('end', clear);
    lan.on('welcome', clear);
  }

  return { init: init, update: update, hit: hit, guard: guard, out: out };
})();
