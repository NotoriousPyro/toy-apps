/* Real Car — fist fights between the players of a LAN game.
 *
 * Each machine plays its own punches, kicks and guard at once (melee.js) and
 * tells the host what it did. The host alone judges a blow, once, when the
 * limb is fully out: from where it has both of them, how far the limb goes,
 * which way they face, what stands between and whether the guard is up. It
 * tells everybody, so all see the same hit, recoil and fall.
 *
 * RC.lanFoot = { init(), update(dt), swung(kind), guard(on), friends(),
 *                harm(seat, amount, push, kind, by, guarded) }
 *   harm   host only: the one way a player on foot gets hurt by another, for
 *          whatever else one player can do to another. amount of 100, push
 *          the world direction it throws him. */
window.RC = window.RC || {};
RC.lanFoot = (function () {
  'use strict';

  var KINDS = ['punch', 'kick'], UP = 2, DOWN = 3;   /* the guard */
  var LAID = 3.4;              /* s from the knockdown until he stands */

  var seats = {};              /* host: id -> what it knows of his fight */
  var clock = 0, held = false;

  function seat(id) {
    return seats[id] || (seats[id] = { health: 100, hurt: -1e9, ready: 0, laid: 0,
      stagger: 0, guard: null, swing: null });
  }

  function host() { return RC.lan.role === 'host'; }

  /* the highest seat: a city seats more than four, and nobody in its seat 1 */
  function top() { return RC.lan.capacity + (RC.lan.dedicated ? 1 : 0); }

  /* on foot, out of doors and on his feet; else null */
  function there(id) {
    var w = RC.lanMotion.player(id);
    if (!w || !w.m || seat(id).laid > clock) return null;
    if (id === RC.lan.id ? RC.homes.active || RC.player.down : w.room) return null;
    return w;
  }

  function figure(w, reach) {
    return { root: { position: w, rotation: { y: w.h } }, poses: { reach: reach } };
  }

  /* ---- what a player does ---- */

  function act(id, a) {
    var s = seat(id), rules = RC.melee.rules;
    if (a === UP || a === DOWN) {
      if ((a === UP) === (s.guard !== null)) return;
      s.guard = a === UP ? clock : null;
    } else {
      /* a little early is the network, not a quicker fist */
      var kind = KINDS[a];
      if (clock < s.ready || s.stagger > clock || !there(id)) return;
      s.ready = clock + rules.cooldown[kind] * 0.8;
      var move = RC.fightPoses.MOVES[kind];
      s.swing = { kind: kind, at: clock + move.windup + move.strike };
    }
    RC.lan.send('swing', [id, a]);
    if (id !== RC.lan.id) show([id, a]);
  }

  function tell(a) {
    if (!RC.lan.id) return;
    if (host()) act(1, a);
    else RC.lan.send('fist', a);
  }

  function swung(kind) { tell(KINDS.indexOf(kind)); }

  function guard(on) {
    if (!RC.lan.id) { held = false; return; }
    if (on === held) return;
    held = on;
    tell(on ? UP : DOWN);
  }

  /* ---- the host judges ---- */

  function strike(id, kind) {
    var w = there(id), me = RC.melee.player;
    if (!w || !me) return;
    var from = figure(w, me.poses.reach), best = null, near = Infinity, at;
    [RC.lan.id].concat(RC.lan.peers).forEach(function (other) {
      var v = other !== id && there(other);
      if (!v) return;
      var d = RC.melee.inReach(from, figure(v), kind);
      if (d !== null && d < near) { best = other; near = d; at = v; }
    });
    if (best === null) return;
    var rules = RC.melee.rules, v = seat(best);
    var d = Math.hypot(at.x - w.x, at.z - w.z) || 1;
    var push = { x: (at.x - w.x) / d, z: (at.z - w.z) / d };
    var facing = Math.atan2(at.x - w.x, at.z - w.z) - at.h;
    var guarded = v.guard !== null && clock - v.guard >= 0.12 &&
      Math.abs(Math.atan2(Math.sin(facing), Math.cos(facing))) < 1.1;
    var amount = rules.damage[kind] * (0.75 + Math.random() * 0.5) * rules.hurts *
      (guarded ? rules.guarded : 1);
    harm(best, amount, push, kind, id, guarded);
  }

  function harm(id, amount, push, kind, by, guarded) {
    if (!host() || seat(id).laid > clock) return;
    var s = seat(id), rules = RC.melee.rules;
    /* he gets his breath back, as melee.js has it */
    s.health = Math.min(100, s.health + 10 * Math.max(0, clock - s.hurt - 2));
    s.hurt = clock;
    s.health = Math.max(0, s.health - amount);
    var down = s.health <= 0;
    s.stagger = clock + (guarded ? 0.12 : rules.stagger[kind] || 0.35);
    var d = [id, by || 0, kind === 'kick' ? 1 : 0, guarded ? 1 : 0, Math.round(s.health),
      down ? 1 : 0, Math.round(push.x * 1000), Math.round(push.z * 1000)];
    if (down) {
      s.health = 40;
      s.laid = clock + LAID;
      s.hurt = s.laid;
      s.swing = null;
    }
    RC.lan.send('punched', d);
    feel(d);
  }

  /* ---- what everybody sees ---- */

  function show(d) {
    var a = RC.lanWorld.avatar(d[0]);
    if (!a || !a.fight) return;
    if (d[1] === UP || d[1] === DOWN) a.fight.guard(d[1] === UP);
    else if (a.fight[KINDS[d[1]]]()) RC.melee.sound('swing', a.root, KINDS[d[1]], 10 + d[0]);
  }

  function feel(d) {
    var id = d[0], kind = KINDS[d[2]], guarded = !!d[3], down = !!d[5];
    var push = { x: d[6] / 1000, z: d[7] / 1000 };
    var recoil = down ? 1 : guarded ? 0.5 : d[2] ? 1 : 0.65;
    var a = id !== RC.lan.id && RC.lanWorld.avatar(id);
    var root = id === RC.lan.id ? RC.melee.player && RC.melee.player.root : a && a.root;
    if (!root) return;
    RC.melee.sound(guarded ? 'block' : 'hit', root, kind, 10 + (d[1] || id));
    if (id === RC.lan.id) {
      RC.melee.suffer({ health: d[4], push: push, recoil: recoil, kind: kind,
        stagger: guarded ? 0.12 : RC.melee.rules.stagger[kind], down: down });
      return;
    }
    a.fight.hit(push, recoil);
    if (down) {
      a.fight.stop();
      a.fall = RC.player.fallFrom(push.x, push.z, a.root.rotation.y);
    }
  }

  /* the friends before him, for turning to as a blow starts */
  function friends() {
    var list = [];
    if (!RC.lan.id) return list;
    for (var id = 1; id <= top(); id++) {
      var a = id !== RC.lan.id && RC.lanWorld.avatar(id);
      if (a && a.root.visible && !a.fall) list.push(a);
    }
    return list;
  }

  function update(dt) {
    clock += dt;
    if (!RC.lan.id || !host()) return;
    Object.keys(seats).forEach(function (key) {
      var s = seats[key], swing = s.swing;
      if (!swing || clock < swing.at) return;
      s.swing = null;
      if (s.stagger <= clock) strike(Number(key), swing.kind);
    });
  }

  function whole(n, low, high) { return Number.isInteger(n) && n >= low && n <= high; }

  function init() {
    var lan = RC.lan;
    lan.define('fist', { valid: function (a) { return whole(a, 0, 3) ? a : null; } });
    function aSeat(n, low) { return whole(n, low, top()); }
    lan.define('swing', { valid: function (d) {
      return Array.isArray(d) && d.length === 2 && aSeat(d[0], 1) && whole(d[1], 0, 3) ? d : null;
    } });
    lan.define('punched', { valid: function (d) {
      var limits = [[0, 1], [0, 1], [0, 100], [0, 1], [-1000, 1000], [-1000, 1000]];
      return Array.isArray(d) && d.length === 8 && aSeat(d[0], 1) && aSeat(d[1], 0) &&
        limits.every(function (l, i) { return whole(d[i + 2], l[0], l[1]); }) ? d : null;
    } });
    /* a guest's word is only about himself; only the host's is about others */
    lan.on('fist', function (a, from) { if (host()) act(from, a); });
    lan.on('swing', function (d) { if (!host() && d[0] !== lan.id) show(d); });
    lan.on('punched', function (d) { if (!host()) feel(d); });
    lan.on('leave', function (id) { delete seats[id]; });
    lan.on('end', function () { seats = {}; held = false; });
  }

  return { init: init, update: update, swung: swung, guard: guard, harm: harm, friends: friends };
})();
