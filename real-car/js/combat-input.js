/* Combat on foot. The pistol and its ammunition remain in the inventory
   when holstered. Melee consumes the two edges once after weapons.update;
   the guard lasts until released (or toggled off on a phone). */
window.RC = window.RC || {};
RC.combatInput = (function () {
  'use strict';

  var fists = false, guard = false, pending = null;
  var heavy = null;                /* what else than the pistol is in hand, or none */
  var HEAVY = { launcher: ['Launcher', 'Digit3'], grenade: ['Grenade', 'Digit4'], tnt: ['TNT', 'Digit5'],
    shotgun: ['Shotgun', 'Digit6'], smg: ['SMG', 'Digit7'], rifle: ['Rifle', 'Digit8'],
    warhead: ['Warhead', 'Digit9'] };
  var LONG = { shotgun: true, smg: true, rifle: true };   /* the HUD counts their rounds */
  var bar, stance, choice, revision = 0, attackedAt = -Infinity;

  function onFoot() { return RC.player.state.mode === 'foot'; }

  function available() {
    var controls = document.getElementById('controls-overlay');
    return RC.app.getState() === 'play' && !RC.vehicleEntry.active && !RC.player.down &&
      !(RC.arrest && RC.arrest.disarmed) && !(RC.flight && RC.flight.active()) &&
      !(RC.struggleControls && RC.struggleControls.active) &&
      !(controls && controls.style.display !== 'none') && !document.querySelector('dialog[open]');
  }

  function clear() {
    pending = null;
    guard = false;
    revision++;
  }

  /* value: 'fists', 'pistol' or a heavy one he carries */
  function select(value) {
    if (!onFoot() || !RC.weapons.canAct() || value === held()) return;
    if (value !== 'fists' && !RC.weapons.state.equipped) return;
    if (HEAVY[value] && !RC.weapons.carried(value)) return;
    if (value === 'pistol' && RC.weapons.state.dropped && !RC.weapons.pickUp()) return;
    fists = value === 'fists';
    heavy = HEAVY[value] ? value : null;
    RC.weapons.cancelFire();
  }

  /* nothing in his hands: by choice, or his pistol lies where he gave up */
  function bare() { return fists || !heavy && !!RC.weapons.state.dropped; }

  function held() { return bare() ? 'fists' : heavy || 'pistol'; }

  /* the one button goes round what he has */
  function next() {
    var all = ['fists', 'pistol'].concat(Object.keys(HEAVY).filter(RC.weapons.carried))
      .filter(function (v) {
        return v !== 'pistol' || !RC.weapons.state.dropped || RC.weapons.pickupInReach;
      });
    select(all[(all.indexOf(held()) + 1) % all.length]);
  }

  function init() {
    if (bar) return;
    bar = document.createElement('div');
    bar.className = 'combat-choice';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'On foot');
    stance = document.createElement('button');
    stance.type = 'button';
    stance.id = 'btn-crouch';
    stance.addEventListener('click', toggle);
    bar.appendChild(stance);
    choice = document.createElement('button');
    choice.type = 'button';
    choice.id = 'btn-weapon';
    /* a tap goes round; held, the button opens the wheel */
    var timer = 0, wheeled = false;
    choice.addEventListener('pointerdown', function (e) {
      wheeled = false;
      var id = e.pointerId;
      timer = setTimeout(function () { wheeled = !!RC.weaponWheel && RC.weaponWheel.open(true, id); }, 400);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (type) {
      choice.addEventListener(type, function () { clearTimeout(timer); });
    });
    choice.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    choice.addEventListener('click', function () {
      if (!wheeled) next();
      wheeled = false;
    });
    bar.appendChild(choice);
    name();
    document.querySelector('.dash').appendChild(bar);
    window.addEventListener('keydown', function (e) {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.target.isContentEditable ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      var keys = RC.data.inputMap.keys;
      if (keys.crouch.indexOf(e.code) !== -1) toggle();
      if (keys.fists.indexOf(e.code) !== -1) select('fists');
      if (keys.pistol.indexOf(e.code) !== -1) select('pistol');
      Object.keys(HEAVY).forEach(function (k) { if (e.code === HEAVY[k][1]) select(k); });
    });
  }

  function sync(show, held) {
    guard = show && bare() && held;
    if (!show) pending = null;
    if (!bar) return;
    if (bar.hidden === show) bar.hidden = !show;
    if (show) name();
  }

  function toggle() {
    if (onFoot() && available() && !RC.arrest.active) RC.player.toggleCrouch();
  }

  function name() {
    if (stance.hidden !== RC.arrest.active) stance.hidden = RC.arrest.active;
    var low = !!RC.player.state.crouch;
    if (stance.getAttribute('aria-pressed') !== String(low)) {
      stance.setAttribute('aria-pressed', String(low));
      stance.textContent = low ? 'Stand' : 'Crouch';
    }
    var text = bare() ? 'Fists' : heavy ? HEAVY[heavy][0] + (LONG[heavy] ? '' : ' ' + RC.weapons.carried(heavy)) : 'Pistol';
    if (choice.textContent === text + ' \u21c4') return;
    choice.textContent = text + ' \u21c4';
    choice.setAttribute('aria-label', text + ' in hand. Switch weapon');
  }

  function consume() {
    var active = bare() && onFoot() && RC.weapons.canAct();
    var action = active && pending;
    pending = null;
    return { punch: action === 'punch', kick: action === 'kick', guard: active && guard };
  }

  return {
    init: init, sync: sync, clear: clear, select: select, available: available, consume: consume,
    attack: function (action) {
      if (!pending) pending = action;
      attackedAt = performance.now();
    },
    get attackAge() { return performance.now() - attackedAt; },
    get unarmed() { return bare() && onFoot(); },
    get heavy() { return onFoot() ? heavy : null; },
    /* the last one is gone, or a new start: back to the pistol */
    holster: function () { heavy = null; },
    get guarding() { return guard; },
    get revision() { return revision; }
  };
})();
