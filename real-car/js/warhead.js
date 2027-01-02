/* The warheads: one lies on the cradle in the bunker vault, and a new one
 * five minutes after it was taken. Each is carried, armed on a second press
 * of Fire and left on the ground to go off, whatever the others are doing.
 * Dying or being arrested defuses and takes away his own; one from the cradle
 * goes back there if it is still empty.
 *
 * RC.warhead = { update(dt), tick(dt), use(), recover(), reset(), hide(),
 *   spawn(at, heading, placed), reach(pos), state, cases, bombs, net,
 *   heard(msg, from), left(seat), ended(), tell(seat) }
 *   state  'carried' (he has one), 'armed' (one is ticking), 'vault' (the
 *          cradle holds one), 'lent' (a friend has one) or 'spent'
 *   spawn  puts a fresh, unarmed case on the ground (the host's or his own
 *          game only); placed marks an already checked ground spot in at;
 *          reach is the prompt for taking one up
 * tick(dt) is the clocks alone, for when he cannot act: update(dt) includes it.
 * In a LAN game the host says who has what and sets them off; net(msg, seat)
 * is how that is said (lan/bunker.js). */
window.RC = window.RC || {};
RC.warhead = (function () {
  'use strict';

  var CONFIRM = [0.6, 6];      /* s after the first press in which the second counts */
  var FUSE = 30;               /* s from armed to the blast */
  var RESTOCK = 300;           /* s of play from taken to the next on the cradle */
  var REACH = 1.6;             /* m to a case on the ground */

  var clock = 0, asked = -1e9, line = null, next = 1;
  var stocked = true, due = 0; /* the cradle, and how long until it is filled */
  var held = null;             /* his: 'cradle' or 'case', where it came from */
  var carriers = {};           /* host: the same, by a friend's seat */
  var lent = false;            /* guest: somebody else has one */
  var mirrored = false;        /* guest: what lies here is the host's town */
  var bombs = [];              /* planted: { id, seat, from, left, at, mesh } */
  var cases = [];              /* lying unarmed: { id, at, mesh } */

  function guest() { return !!(RC.lanPopulation && RC.lanPopulation.guest()); }

  function show(text) {
    if (!line) {
      if (!text) return;
      line = document.createElement('div');
      line.id = 'warhead-line';
      line.setAttribute('role', 'alert');
      document.body.appendChild(line);
    }
    if (line.textContent !== text) line.textContent = text;
    line.style.display = text ? '' : 'none';
  }

  function say(msg, seat) { if (api.net) api.net(msg, seat); }

  function model(p) {
    var m = RC.models.heavyWeapons.make('warhead');
    m.position.set(p[0], p[1], p[2]);
    m.rotation.y = p[3];
    m.traverse(function (o) { o.userData.weaponEffect = true; });
    RC.core.scene.add(m);
    return m;
  }

  function drop(list, item) {
    RC.core.scene.remove(item.mesh);
    list.splice(list.indexOf(item), 1);
  }

  function empty(list) { while (list.length) drop(list, list[0]); }

  function byId(list, id) { return list.filter(function (o) { return o.id === id; })[0]; }

  /* host: how it all stands, for one friend or all */
  function tell(seat, fresh) {
    if (guest()) return;
    say(['state', [stocked ? 1 : 0, held || Object.keys(carriers).length ? 1 : 0,
      bombs.map(function (b) { return [b.id].concat(b.at, b.left); }),
      cases.map(function (c) { return [c.id].concat(c.at); }), fresh ? 1 : 0]], seat);
  }

  /* ---- the cradle ---- */

  function prop() {
    var vault = RC.armyBunker && RC.armyBunker.vault;
    if (vault && vault.warhead) vault.warhead.visible = stocked;
  }

  function keep() {
    if (!RC.save || !RC.save.load || guest()) return;
    RC.save.load().warhead = Math.ceil(due);
    RC.save.save();
  }

  function fill() {
    stocked = true;
    due = 0;
    prop();
    keep();
  }

  function collected() {
    stocked = false;
    due = RESTOCK;
    prop();
    keep();
  }

  /* one of his or a friend's is no more: never two on the cradle */
  function giveBack(from) {
    if (from === 'cradle' && !stocked) fill();
  }

  /* ---- taking and arming ---- */

  /* id: a case on the ground, or none for the cradle's */
  function take(id) {
    if (held) return;
    if (guest()) return say(id ? ['take', id] : ['take']);
    var from = collect(id);
    if (!from) return;
    obtain(from);
    tell();
  }

  /* host: takes it off the cradle or the ground, if it is still there */
  function collect(id) {
    if (id) {
      var c = byId(cases, id);
      if (!c) return null;
      drop(cases, c);
      return 'case';
    }
    if (!stocked) return null;
    collected();
    return 'cradle';
  }

  function obtain(from) {
    held = from || 'cradle';
    asked = -1e9;
    RC.weapons.giveWarhead();
    if (from !== 'cradle') return;
    var vault = RC.armyBunker.vault;
    RC.armyBunker.raiseAlarm();
    RC.police.exceptional('warhead', vault.rest);
    RC.hud.flash('You stole a warhead. The army is coming');
  }

  /* it stands on the ground in front of whoever set it down */
  function before(who, heading) {
    return [who.x - Math.sin(heading) * 0.8, who.y + 0.2, who.z - Math.cos(heading) * 0.8, heading + Math.PI / 2];
  }

  function plant(at, seat, from) {
    bombs.push({ id: next++, seat: seat, from: from, left: FUSE, at: at, mesh: model(at) });
    tell();
  }

  function spawn(at, heading, placed) {
    if (guest()) return false;
    var p = placed ? [at.x, at.y + 0.2, at.z, heading + Math.PI / 2] : before(at, heading);
    cases.push({ id: next++, at: p, mesh: model(p) });
    tell();
    return true;
  }

  function reach(pos) {
    if (held) return null;
    var c = cases.filter(function (o) {
      return Math.hypot(pos.x - o.at[0], pos.z - o.at[2]) <= REACH && Math.abs(pos.y + 0.2 - o.at[1]) < 2;
    })[0];
    return c ? { text: 'Take', hint: 'Press F to take the warhead', run: function () { take(c.id); } } : null;
  }

  /* Fire with it in his hands. The first press only warns. */
  function use() {
    if (!held) return { fired: false, reason: 'empty' };
    var since = clock - asked;
    if (since < CONFIRM[0]) return { fired: false, reason: 'confirm' };
    if (since > CONFIRM[1]) {
      asked = clock;
      /* a dedicated city times the two presses itself */
      if (guest()) say(['press']);
      return { fired: false, reason: 'confirm' };
    }
    var from = held, ps = RC.player.state;
    held = null;
    RC.weapons.takeWarhead();
    if (guest()) say(['arm']);
    else plant(before(ps.pos, ps.heading), 1, from);
    return { fired: true, reason: 'armed' };
  }

  /* what stands on the screen about it */
  function words() {
    var touch = RC.player.touch() && !document.body.classList.contains('keys-play');
    var free = held && !(RC.weaponWheel && RC.weaponWheel.isOpen);
    if (free && clock - asked <= CONFIRM[1]) {
      return (touch ? 'Tap Arm' : 'Fire') + ' again to ARM the warhead. It levels everything around it';
    }
    if (bombs.length) {
      var soonest = Math.min.apply(null, bombs.map(function (b) { return b.left; }));
      return 'WARHEAD ARMED: ' + Math.ceil(Math.max(0, soonest)) + ' s. GET FAR AWAY';
    }
    var ps = RC.player.state;
    if (ps.mode === 'foot' && ps.pos && !RC.player.down) {
      var near = reach(ps.pos);
      if (near) return touch ? 'Tap Take to pick up the warhead' : near.hint;
    }
    if (!free) return '';
    if (RC.combatInput.heavy === 'warhead') {
      return 'Live warhead in your hands. ' + (touch ? 'Arm' : 'Fire') + ' twice to set it down and arm it';
    }
    return 'Stolen warhead with you';
  }

  /* the planted ones' clocks and the cradle's, whatever he is doing meanwhile */
  function tick(dt) {
    var host = !guest();
    if (host && !stocked) {
      var before = Math.ceil(due / 10);
      due -= dt;
      if (due <= 0) {
        fill();
        tell();
      } else if (Math.ceil(due / 10) !== before) keep();
    }
    bombs.slice().forEach(function (b) {
      b.left -= dt;
      /* a friend only counts: the host says when it is gone */
      if (b.left > 0 || !host) return;
      var at = b.mesh.position;
      drop(bombs, b);
      RC.blast.detonate(at, b.seat === 1 ? { kind: 'warhead', owner: 'player' } : { kind: 'warhead', remote: b.seat });
      tell();
    });
  }

  function update(dt) {
    var vault = RC.armyBunker.vault;
    clock += dt;
    tick(dt);
    prop();
    vault.action = stocked && !held ? offer : null;
    show(words());
  }

  function offer(pos) {
    /* from any side of the cradle, not only its end */
    var c = RC.armyBunker.vault.cradle;
    if (Math.hypot(Math.max(0, Math.abs(pos.x - c.x) - c.hx), Math.max(0, Math.abs(pos.z - c.z) - c.hz)) >
        RC.armyBunker.vault.reach) return null;
    return { text: 'Take', hint: 'Press F to take the warhead (five stars)', run: function () { take(); } };
  }

  /* ---- taken away again ---- */

  /* host: what this seat carries and has planted is the army's again */
  function reclaim(seat) {
    var mine = bombs.filter(function (b) { return b.seat === seat; });
    var from = seat === 1 ? held : carriers[seat];
    if (!from && !mine.length) return;
    if (seat === 1) {
      held = null;
      RC.weapons.takeWarhead();
    } else delete carriers[seat];
    mine.forEach(function (b) {
      drop(bombs, b);
      giveBack(b.from);
    });
    giveBack(from);
  }

  /* he was arrested or died */
  function recover() {
    if (guest()) {
      held = null;
      RC.weapons.takeWarhead();
      say(['back']);
    } else {
      reclaim(1);
      tell();
    }
  }

  /* host: the friend has left */
  function gone(seat) { reclaim(seat); }

  /* what the host and the guests say to each other about it */
  function heard(msg, from) {
    var what = msg[0];
    if (!guest()) {
      if (what === 'take' && !carriers[from]) {
        var w = RC.lanMotion.player(from), id = msg[1];
        var c = id ? byId(cases, id) : null;
        var at = id ? c && { x: c.at[0], z: c.at[2] } : RC.armyBunker.vault.cradle;
        if (!w || !at || Math.hypot(w.x - at.x, w.z - at.z) > 5) return;
        var got = collect(id);
        if (!got) return;
        carriers[from] = got;
        if (got === 'cradle') RC.police.exceptional('warhead', RC.armyBunker.vault.rest, from);
        tell();
        say(['yours', got], from);
      } else if (what === 'arm' && carriers[from]) {
        var who = RC.lanMotion.player(from), origin = carriers[from];
        delete carriers[from];
        plant(before(who, who.h), from, origin);
      } else if (what === 'back') {
        reclaim(from);
        tell();
      }
    } else if (what === 'yours') obtain(msg[1]);
    else if (what === 'state') mirror(msg[1]);
  }

  /* guest: the host's picture of it all */
  function mirror(d) {
    /* the host started again: nobody has anything */
    if (d[4] && held) {
      held = null;
      RC.weapons.takeWarhead();
    }
    mirrored = true;
    stocked = !!d[0];
    lent = !!d[1];
    prop();
    [[bombs, d[2]], [cases, d[3]]].forEach(function (pair) {
      var list = pair[0], ids = pair[1].map(function (o) { return o[0]; });
      list.slice().forEach(function (o) { if (ids.indexOf(o.id) < 0) drop(list, o); });
      pair[1].forEach(function (o) {
        var own = byId(list, o[0]), at = o.slice(1, 5);
        if (!own) list.push(own = { id: o[0], at: at, mesh: model(at) });
        if (o.length > 5) own.left = o[5];
      });
    });
  }

  /* the LAN game is over: what a friend has or armed is his, not this one's;
     a guest goes back to his own town */
  function ended() {
    if (mirrored) return clear();
    Object.keys(carriers).map(Number).concat(bombs.map(function (b) { return b.seat; }))
      .forEach(function (seat) { if (seat !== 1) reclaim(seat); });
  }

  /* a new game or a saved one. In a LAN game the others hear of it: a guest
     gives back what he held and asks how it stands */
  function reset() {
    var host = !guest();
    /* one not used up yet goes back to the cradle, as when he dies */
    if (host) [1].concat(Object.keys(carriers).map(Number),
      bombs.map(function (b) { return b.seat; })).forEach(reclaim);
    clear();
    if (!host) say(['back']);
    else tell(undefined, true);
  }

  function clear() {
    var saved = RC.save && RC.save.load ? +RC.save.load().warhead : 0;
    due = saved > 0 ? Math.min(saved, RESTOCK) : 0;
    stocked = !due;
    held = null;
    carriers = {};
    lent = mirrored = false;
    asked = -1e9;
    empty(bombs);
    empty(cases);
    prop();
    if (RC.weapons && RC.weapons.takeWarhead) RC.weapons.takeWarhead();
    show('');
  }

  var api = { update: update, tick: tick, use: use, recover: recover, reset: reset, hide: function () { show(''); },
    spawn: spawn, reach: reach, cases: cases, bombs: bombs,
    net: null, heard: heard, left: gone, ended: ended, tell: tell,
    get state() {
      return held ? 'carried' : bombs.length ? 'armed' : stocked ? 'vault' :
        lent || Object.keys(carriers).length ? 'lent' : 'spent';
    } };
  return api;
})();
