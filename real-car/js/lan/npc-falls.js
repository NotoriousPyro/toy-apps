/* Real Car — soldiers and police officers knocked down, in a LAN game.
 * Everybody walks the bunker guards of their own screen, so whoever sees
 * one knocked down says so: the blow first, which the others play on their
 * own guard, then how he came to lie. The host keeps both for those who
 * come later, until nobody is left near the bunker, or starts a new game.
 * Officers who step out of their cruisers fall the same way: the host,
 * who runs them, sends the blow and the resting pose keyed above the
 * guard range, and a guest plays them on the officer he mirrors.
 *
 * RC.lanFalls = { init(), update(dt), reset(), AWAY }
 *
 * A fall is [guard, kind, ...]: kind 0 the blow (place in cm, heading and
 * way in thousandths, speed, height and lift in cm), 1 a piece of the pose
 * [index, count, numbers], 2 the guard stands again. A key above the guard
 * range is an officer: guard count plus his net id from lan/population.js. */
window.RC = window.RC || {};
RC.lanFalls = (function () {
  'use strict';

  var GUARDS = 4, CHUNK = 60, PIECES = 10;
  var AWAY = 100;              /* m: as far as the guards stay (army-bunker.js) */
  var STILL = 10;              /* s after which a body is taken to lie still */
  var OFFICER_STILL = 1;       /* s: the host's fall animation runs 0.5 s */
  var falls = {};              /* guard or officer key -> { hit, pose, mine, age } */
  var parts = {};              /* key -> pose pieces still coming in */
  var officers = [];           /* fall shims for the officers out of cruisers */
  var playing = false;

  function host() { return RC.lan.role === 'host'; }

  function record(n) { return falls[n] || (falls[n] = { hit: null, pose: null, mine: false, age: 0 }); }

  /* an officer's key: above the guard range, by his net id on the root */
  function officerKey(root) { return GUARDS + RC.lanPopulation.netId(root); }

  /* every joint of the figure, and the figure itself */
  function joints(root) {
    var list = [root];
    root.traverse(function (o) { if (o.isBone) list.push(o); });
    return list;
  }

  function read(root) {
    var out = [];
    joints(root).forEach(function (o) {
      var p = o.position, q = o.quaternion;
      [p.x, p.y, p.z, q.x, q.y, q.z, q.w].forEach(function (v) { out.push(Math.round(v * 10000)); });
    });
    return out;
  }

  function pieces(n, pose) {
    var out = [], count = Math.ceil(pose.length / CHUNK);
    for (var i = 0; i < count; i++) {
      out.push([n, 1, i, count].concat(pose.slice(i * CHUNK, (i + 1) * CHUNK)));
    }
    return out;
  }

  function tell(msg, except) {
    if (!host()) return RC.lan.send('fall', msg);
    RC.lan.peers.forEach(function (seat) { if (seat !== except) RC.lan.send('fall', msg, seat); });
  }

  /* where the guard stood, and the blow */
  function blow(g, info) {
    var p = g.m.root.position;
    return [g.n, 0, p.x * 100, p.z * 100, g.m.root.rotation.y * 1000, (info.x || 0) * 1000,
      (info.z || 0) * 1000, (info.speed || 0) * 100,
      info.height === undefined ? -1 : info.height * 100, (info.up || 0) * 100].map(Math.round);
  }

  /* the blow that felled one here, before anybody else's is heard of */
  function struck(g, info) {
    if (playing || !RC.lan.id || falls[g.n] && falls[g.n].hit) return;
    var f = record(g.n);
    f.hit = blow(g, info);
    f.mine = true;
    tell(f.hit);
  }

  function watch(g) {
    var data = g.m.root.userData, fall = data.onShot;
    g.fallWatched = true;
    data.onShot = function (info) {
      struck(g, info || {});
      fall(info);
    };
  }

  /* the fall as it was struck, from where he stood there */
  function knock(g, hit) {
    var root = g.m.root;
    root.position.x = hit[2] / 100;
    root.position.z = hit[3] / 100;
    root.rotation.y = hit[4] / 1000;
    var info = { x: hit[5] / 1000, z: hit[6] / 1000, up: hit[9] / 100 };
    if (hit[7]) info.speed = hit[7] / 100;
    if (hit[8] >= 0) info.height = hit[8] / 100;
    playing = true;
    if (hit[7]) {
      root.userData.shotDown = true;
      root.userData.onShot(info);
    } else {
      /* a bullet or a blast names no pace: it draws blood */
      RC.weapons.drop(root, new THREE.Vector3(info.x, 0, info.z),
        { x: root.position.x, y: root.position.y + 1.3, z: root.position.z });
    }
    playing = false;
  }

  /* as he came to lie: no fall is played for it */
  function lay(g, f) {
    var root = g.m.root, list = joints(root);
    if (f.pose.length !== list.length * 7) return;
    if (!root.userData.shotDown) knock(g, f.hit);
    var actor = RC.pedestrians.actor(root);
    if (actor) {
      actor.down = true;
      actor.fall = { dx: 0, dz: 0, body: { update: function () { return false; } } };
    }
    list.forEach(function (o, i) {
      var v = f.pose.slice(i * 7, i * 7 + 7).map(function (x) { return x / 10000; });
      o.position.set(v[0], v[1], v[2]);
      o.quaternion.set(v[3], v[4], v[5], v[6]).normalize();
    });
    g.m.down = true;        /* old news: it raises no alarm */
    g.fallLaid = true;
  }

  function nobodyNear() {
    var site = RC.models.armyBunker.SITE, me = RC.player.state.pos;
    return [me].concat(RC.lanPopulation.watchers()).every(function (p) {
      return p && Math.hypot(p.x - site.x, p.z - site.z) > AWAY;
    });
  }

  /* The officers out of their cruisers, as fall shims shaped like the
     guards. The host takes them from the police lists and wraps the shot
     that fells one; a guest finds them among the walkers he mirrors, by
     the net id the host sent. Roots that left the lists are forgotten. */
  function syncOfficers() {
    if (!RC.police || !RC.pedestrians || !RC.lanPopulation || !RC.lanPopulation.netId) return;
    var live = {};
    function shim(key, m, wrap) {
      var g = null;
      officers.forEach(function (o) { if (o.n === key) g = o; });
      if (!g) {
        g = { n: key, m: m, fallWatched: false, fallLaid: false };
        officers.push(g);
      }
      g.m = m;
      live[key] = true;
      if (wrap && !g.fallWatched) {
        g.fallWatched = true;
        var data = m.root.userData, fall = data.onShot;
        data.onShot = function (info) {
          struck(g, info || {});
          if (fall) fall(info);
        };
      }
      return g;
    }
    if (host()) {
      (RC.police.footOfficers || []).concat(RC.arrest && RC.arrest.figure || []).forEach(function (f) {
        if (f.root) shim(officerKey(f.root), { root: f.root, down: false }, true);
      });
      (RC.police.fallenOfficers || []).forEach(function (b) {
        if (!b.root) return;
        var g = shim(officerKey(b.root), { root: b.root, down: true }, false);
        /* a body with no word of the blow yet - a car can tip him without
           a shot: say where he stood and which way he went over, as the
           late joiner does for guards */
        if (!falls[g.n]) {
          var rec = record(g.n);
          rec.hit = blow(g, { x: b.dx, z: b.dz });
          rec.mine = true;
          tell(rec.hit);
        }
      });
    } else if (typeof RC.pedestrians.walking === 'function') {
      RC.pedestrians.walking().forEach(function (w) {
        if (w.net && w.officer && w.root) shim(GUARDS + w.net, w, false);
      });
    }
    officers = officers.filter(function (g) {
      if (live[g.n]) return true;
      if (host() && falls[g.n]) {
        tell([g.n, 2]);
        delete falls[g.n];
        delete parts[g.n];
      }
      return false;
    });
  }

  function forget() {
    /* the guards stand up when everybody leaves the bunker; officers are
       forgotten on their own despawn, in syncOfficers */
    Object.keys(falls).forEach(function (n) {
      if (Number(n) > GUARDS) return;
      tell([Number(n), 2]);
      delete falls[n];
      delete parts[n];
    });
  }

  /* a new game (armyBunker.reset): the host's stands them up for everybody */
  function reset() {
    if (RC.lan && RC.lan.id && host()) forget();
  }

  function update(dt) {
    if (!RC.lan.id) return;
    if (host() && Object.keys(falls).length && nobodyNear()) forget();
    syncOfficers();
    RC.armyBunker.guards.forEach(function (g) {
      if (!g.fallWatched) watch(g);
      var f = falls[g.n];
      if (!f || !f.hit) return;
      if (f.pose) {
        if (!g.fallLaid) lay(g, f);
        return;
      }
      if (!g.m.root.userData.shotDown) return knock(g, f.hit);
      if (!f.mine) return;
      /* whoever saw the blow says where it left him */
      var actor = RC.pedestrians.actor(g.m.root);
      f.age += dt;
      if (f.age < STILL && !(actor && actor.limp && actor.limp.asleep)) return;
      f.pose = read(g.m.root);
      g.fallLaid = true;
      pieces(g.n, f.pose).forEach(function (msg) { tell(msg); });
    });
    officers.forEach(function (g) {
      var f = falls[g.n];
      if (!f || !f.hit) return;
      if (host()) {
        if (!f.mine || f.pose) return;
        /* the host's own fall animation runs half a second; then the pose */
        f.age += dt;
        if (f.age < OFFICER_STILL) return;
        f.pose = read(g.m.root);
        g.fallLaid = true;
        pieces(g.n, f.pose).forEach(function (msg) { tell(msg); });
        return;
      }
      if (f.pose) {
        if (!g.fallLaid) lay(g, f);
        return;
      }
      if (!g.m.root.userData.shotDown) knock(g, f.hit);
    });
  }

  function valid(d) {
    if (!Array.isArray(d) || d.length > CHUNK + 4 || !d.every(function (v) {
      return Number.isInteger(v) && Math.abs(v) <= 1e8;
    }) || d[0] < 0 || d[0] === GUARDS) return null;
    if (d[1] === 0) return d.length === 10 ? d : null;
    if (d[1] === 1) return d[2] >= 0 && d[2] < d[3] && d[3] <= PIECES ? d : null;
    return d[1] === 2 && d.length === 2 ? d : null;
  }

  function heard(d, from) {
    var n = d[0];
    if (d[1] === 2) {
      if (host()) return;
      delete falls[n];
      delete parts[n];
      /* one lying here gets up: the guards are posted afresh */
      if (RC.armyBunker.guards.some(function (g) { return g.n === n && g.m.root.userData.shotDown; })) {
        RC.armyBunker.relieve();
      }
      return;
    }
    if (d[1] === 0) {
      if (falls[n] && falls[n].hit) return;       /* he is down already */
      record(n).hit = d;
    } else {
      var f = falls[n];
      if (!f || f.pose) return;
      var got = parts[n] || (parts[n] = []);
      got[d[2]] = d.slice(4);
      for (var i = 0; i < d[3]; i++) if (!got[i]) break;
      if (i === d[3]) {
        f.pose = [].concat.apply([], got.slice(0, d[3]));
        f.mine = false;
        delete parts[n];
      }
    }
    if (host()) tell(d, from);
  }

  function init() {
    var lan = RC.lan;
    lan.define('fall', { valid: valid });
    lan.on('fall', heard);
    lan.on('join', function (seat) {
      if (!host()) return;
      /* those felled while the host was still alone, as they lie now */
      RC.armyBunker.guards.forEach(function (g) {
        if (!g.m.root.userData.shotDown || falls[g.n]) return;
        var f = record(g.n);
        f.hit = blow(g, {});
        f.pose = read(g.m.root);
        g.fallLaid = true;
      });
      Object.keys(falls).forEach(function (n) {
        var f = falls[n];
        [f.hit].concat(f.pose ? pieces(Number(n), f.pose) : []).forEach(function (msg) {
          lan.send('fall', msg, seat);
        });
      });
    });
    lan.on('end', function () { falls = {}; parts = {}; officers = []; });
    lan.on('welcome', function () { falls = {}; parts = {}; officers = []; });
  }

  return { init: init, update: update, reset: reset, AWAY: AWAY };
})();
