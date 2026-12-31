/* The warhead from the bunker vault: taken once, carried, armed on a second
 * press of Fire and left on the ground to go off. Dying or being arrested
 * before it does puts it back on its cradle.
 *
 * RC.warhead = { update(dt), use(), recover(), reset(), hide(), state }
 *   state  'vault', 'carried', 'armed' or 'spent' (gone until a new game) */
window.RC = window.RC || {};
RC.warhead = (function () {
  'use strict';

  var CONFIRM = [0.6, 6];      /* s after the first press in which the second counts */
  var FUSE = 30;               /* s from armed to the blast */

  var state = 'vault', clock = 0, asked = -1e9, left = 0, mesh = null, line = null;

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

  function take() {
    if (state !== 'vault' || guest()) return;
    state = 'carried';
    asked = -1e9;
    var vault = RC.armyBunker.vault;
    vault.warhead.visible = false;
    RC.weapons.giveWarhead();
    RC.armyBunker.raiseAlarm();
    RC.police.exceptional('warhead', vault.rest);
    RC.hud.flash('You stole a warhead. The army is coming');
  }

  function place() {
    var ps = RC.player.state, at = ps.pos;
    mesh = RC.models.heavyWeapons.make('warhead');
    mesh.position.set(at.x - Math.sin(ps.heading) * 0.8, at.y + 0.2, at.z - Math.cos(ps.heading) * 0.8);
    mesh.rotation.y = ps.heading + Math.PI / 2;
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
    place();
    RC.weapons.takeWarhead();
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
        RC.blast.detonate(at, { kind: 'warhead', owner: 'player' });
      }
    }
    vault.action = state === 'vault' && !guest() ? offer : null;
    show(words());
  }

  function offer(pos) {
    var vault = RC.armyBunker.vault;
    if (Math.hypot(pos.x - vault.x, pos.z - vault.z) > vault.reach) return null;
    return { text: 'Take', hint: 'Press F to take the warhead (five stars)', run: take };
  }

  /* he was arrested or died: the army has it back, unless it has gone off */
  function recover() {
    if (state === 'spent') return;
    reset();
    var warhead = RC.armyBunker && RC.armyBunker.vault.warhead;
    if (warhead) warhead.visible = true;
  }

  /* a new game; armyBunker.reset() puts the thing back */
  function reset() {
    state = 'vault';
    asked = -1e9;
    clearMesh();
    if (RC.weapons && RC.weapons.takeWarhead) RC.weapons.takeWarhead();
    show('');
  }

  return { update: update, use: use, recover: recover, reset: reset, hide: function () { show(''); },
    get state() { return state; } };
})();
