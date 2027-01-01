/* The warhead from the bunker vault: taken once, carried, armed on a second
 * press of Fire and left on the ground to go off. Dying or being arrested
 * before it does puts it back on its cradle.
 *
 * RC.warhead = { update(dt), use(), recover(), reset(), hide(), state, net,
 *   heard(msg, from), left(seat), ended(), tell(seat) }
 *   state  'vault', 'carried', 'armed', 'spent' (gone until a new game), or
 *          'lent': a friend in a LAN game has it
 * There is one for everybody in a LAN game. The host says who has it and sets
 * it off; net(msg, seat) is how that is said (lan/bunker.js). */
window.RC = window.RC || {};
RC.warhead = (function () {
  'use strict';

  var CONFIRM = [0.6, 6];      /* s after the first press in which the second counts */
  var FUSE = 30;               /* s from armed to the blast */

  var state = 'vault', clock = 0, asked = -1e9, left = 0, mesh = null, line = null;
  var holder = null;           /* host: the seat of the friend who has or armed it */
  var copy = false;            /* a guest's sight of one somebody else armed */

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

  /* host: how it stands, for one friend or all */
  function tell(seat) {
    if (guest()) return;
    say(['state', state !== 'vault', state === 'armed' ?
      [mesh.position.x, mesh.position.y, mesh.position.z, mesh.rotation.y, left] : null], seat);
  }

  function take() {
    if (state !== 'vault') return;
    if (guest()) say(['take']);
    else {
      obtain();
      tell();
    }
  }

  function obtain() {
    state = 'carried';
    asked = -1e9;
    copy = false;
    var vault = RC.armyBunker.vault;
    vault.warhead.visible = false;
    RC.weapons.giveWarhead();
    RC.armyBunker.raiseAlarm();
    RC.police.exceptional('warhead', vault.rest);
    RC.hud.flash('You stole a warhead. The army is coming');
  }

  /* it stands on the ground in front of whoever set it down */
  function before(who, heading) {
    return [who.x - Math.sin(heading) * 0.8, who.y + 0.2, who.z - Math.cos(heading) * 0.8, heading + Math.PI / 2];
  }

  function place(p) {
    clearMesh();
    mesh = RC.models.heavyWeapons.make('warhead');
    mesh.position.set(p[0], p[1], p[2]);
    mesh.rotation.y = p[3];
    mesh.traverse(function (o) { o.userData.weaponEffect = true; });
    RC.core.scene.add(mesh);
  }

  function clearMesh() {
    if (mesh) RC.core.scene.remove(mesh);
    mesh = null;
  }

  /* Fire with it in his hands. The first press only warns. */
  function use() {
    if (state !== 'carried') return { fired: false, reason: 'empty' };
    var since = clock - asked;
    if (since < CONFIRM[0]) return { fired: false, reason: 'confirm' };
    if (since > CONFIRM[1]) {
      asked = clock;
      return { fired: false, reason: 'confirm' };
    }
    state = 'armed';
    left = FUSE;
    var ps = RC.player.state;
    place(before(ps.pos, ps.heading));
    RC.weapons.takeWarhead();
    if (guest()) say(['arm']);
    else tell();
    return { fired: true, reason: 'armed' };
  }

  /* what stands on the screen about it */
  function words() {
    var touch = RC.player.touch() && !document.body.classList.contains('keys-play');
    if (state === 'armed') return 'WARHEAD ARMED: ' + Math.ceil(left) + ' s. GET FAR AWAY';
    if (state !== 'carried' || RC.weaponWheel && RC.weaponWheel.isOpen) return '';
    if (clock - asked <= CONFIRM[1]) {
      return (touch ? 'Tap Arm' : 'Fire') + ' again to ARM the warhead. It levels everything around it';
    }
    if (RC.combatInput.heavy === 'warhead') {
      return 'Live warhead in your hands. ' + (touch ? 'Arm' : 'Fire') + ' twice to set it down and arm it';
    }
    return 'Stolen warhead with you';
  }

  function update(dt) {
    var vault = RC.armyBunker.vault;
    clock += dt;
    if (state === 'armed') {
      left -= dt;
      if (left <= 0) {
        state = 'spent';
        var at = mesh.position;
        clearMesh();
        if (!guest()) {
          RC.blast.detonate(at, holder ? { kind: 'warhead', remote: holder } : { kind: 'warhead', owner: 'player' });
          tell();
        }
      }
    }
    vault.action = state === 'vault' ? offer : null;
    show(copy && state === 'armed' ? 'WARHEAD ARMED: ' + Math.ceil(left) + ' s. GET FAR AWAY' : words());
  }

  function offer(pos) {
    /* from any side of the cradle, not only its end */
    var c = RC.armyBunker.vault.cradle;
    if (Math.hypot(Math.max(0, Math.abs(pos.x - c.x) - c.hx), Math.max(0, Math.abs(pos.z - c.z) - c.hz)) >
        RC.armyBunker.vault.reach) return null;
    return { text: 'Take', hint: 'Press F to take the warhead (five stars)', run: take };
  }

  /* he was arrested or died: the army has it back, unless it has gone off */
  function recover() {
    if (state === 'spent' || state === 'lent' || holder || copy) return;
    var had = state !== 'vault';
    back();
    if (had && guest()) say(['back']);
  }

  function back() {
    clear();
    var warhead = RC.armyBunker && RC.armyBunker.vault.warhead;
    if (warhead) warhead.visible = true;
  }

  /* host: the friend who had it has left */
  function gone(seat) { if (holder === seat && state !== 'spent') { back(); } }

  /* what the host and the guests say to each other about it */
  function heard(msg, from) {
    var what = msg[0];
    if (!guest()) {
      if (what === 'take' && state === 'vault') {
        var w = RC.lanMotion.player(from), c = RC.armyBunker.vault.cradle;
        if (!w || Math.hypot(w.x - c.x, w.z - c.z) > 5) return;
        state = 'lent';
        holder = from;
        RC.armyBunker.vault.warhead.visible = false;
        RC.police.exceptional('warhead', RC.armyBunker.vault.rest, from);
        tell();
        say(['yours'], from);
      } else if (what === 'arm' && state === 'lent' && holder === from) {
        var at = RC.lanMotion.player(from);
        state = 'armed';
        left = FUSE;
        place(before(at, at.h));
        tell();
      } else if (what === 'back') {
        if (holder === from && state !== 'spent') back();
        tell();
      }
    } else if (what === 'yours') obtain();
    else if (what === 'state') {
      if (!msg[1]) {
        if (state !== 'vault') back();
        return;
      }
      if (state === 'carried' || state === 'armed' && !copy) return;
      RC.armyBunker.vault.warhead.visible = false;
      if (msg[2]) {
        state = 'armed';
        copy = true;
        left = msg[2][4];
        place(msg[2]);
      } else {
        if (state === 'armed') clearMesh();
        state = 'lent';
      }
    }
  }

  /* the LAN game is over: what a friend has or armed is his, not this one's */
  function ended() { if (holder || copy || state === 'lent') back(); }

  /* a new game; armyBunker.reset() puts the thing back. In a LAN game the
     others hear of it: a guest gives back what he held and asks how it
     stands, and the host's new one takes theirs away */
  function reset() {
    var had = state;
    clear();
    if (guest()) say(['back']);
    else if (had !== 'vault') tell();
  }

  function clear() {
    state = 'vault';
    asked = -1e9;
    holder = null;
    copy = false;
    clearMesh();
    if (RC.weapons && RC.weapons.takeWarhead) RC.weapons.takeWarhead();
    show('');
  }

  var api = { update: update, use: use, recover: recover, reset: reset, hide: function () { show(''); },
    net: null, heard: heard, left: gone, ended: ended, tell: tell,
    get state() { return state; } };
  return api;
})();
