/* Real Car — js/weapon-wheel.js: hold Q (on a phone: hold the weapon
 * button) for a wheel of everything he can carry. The mouse points at one,
 * letting go takes it; the middle and Escape take nothing. The game goes on
 * meanwhile. Ownership and ammunition are read from RC.weapons each time.
 *
 * RC.weaponWheel.open(touch), .close(take), .isOpen
 * RC.weaponWheel.sector(dx, dy, n) -> index from the middle, or -1
 * RC.weaponWheel.describe(id) -> { name, note, owned } */
window.RC = window.RC || {};
RC.weaponWheel = (function () {
  'use strict';

  var USUAL = ['fists', 'pistol', 'shotgun', 'smg', 'rifle', 'launcher', 'grenade', 'tnt'], ITEMS = USUAL;
  var NAMES = { fists: 'Fists', pistol: 'Pistol', shotgun: 'Shotgun', smg: 'SMG', rifle: 'Rifle',
    launcher: 'Launcher', grenade: 'Grenade', tnt: 'TNT', warhead: 'Warhead' };
  var DEAD = 40, REACH = 110;      /* px of mouse travel: the middle, the rim */
  var isOpen = false, touching = false, finger = null, box = null, cells = [], at = -1, x = 0, y = 0;

  /* clockwise, the first at the top */
  function sector(dx, dy, n) {
    if (Math.hypot(dx, dy) < DEAD) return -1;
    var turn = (Math.atan2(dy, dx) + Math.PI / 2) / (2 * Math.PI);
    return ((Math.round(turn * n) % n) + n) % n;
  }

  function describe(id) {
    var w = RC.weapons, name = NAMES[id], endless = RC.cheats && RC.cheats.infiniteAmmo;
    if (id === 'fists') return { name: name, note: '', owned: true };
    if (id === 'pistol') {
      var a = w.ammoState('pistol');
      return { name: name, note: endless ? '\u221e' : a.mag + ' / ' + a.reserve, owned: true };
    }
    var long = RC.extraWeapons && RC.extraWeapons.GUNS[id];
    if (long) {
      if (!w.carried(id)) {
        /* rounds found in a cache wait for the gun: say so */
        var spare = RC.extraWeapons.ammo(id).reserve;
        return { name: name, note: 'Not found: ' + long.where +
          (spare ? ' (' + spare + ' rounds kept)' : ''), owned: false };
      }
      var s = RC.extraWeapons.ammo(id);
      return { name: name, note: endless ? '\u221e' : s.mag + ' / ' + s.reserve, owned: true };
    }
    var n = w.carried(id);
    if (n) return { name: name, note: endless ? '\u221e' : n + ' left', owned: true };
    if (w.found(id)) return { name: name, note: 'Empty: more by the start', owned: false, empty: true };
    return { name: name, note: 'Not found: by the road at the start', owned: false };
  }

  function icon(id) {
    if (id === 'fists' || id === 'pistol') {
      return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="#e8edf2">' +
        (id === 'fists' ?
          /* four curled fingers, the thumb folded across them, the wrist */
          '<g stroke="#0b1525" stroke-width="2"><rect x="8" y="10" width="9" height="20" rx="4"/>' +
          '<rect x="16" y="8" width="9" height="22" rx="4"/><rect x="24" y="9" width="9" height="21" rx="4"/>' +
          '<rect x="32" y="12" width="8" height="18" rx="4"/><path d="M10 27h30v4q0 6-8 8v7H17v-7q-7-3-7-9z"/>' +
          '<path d="M8 27q0-5 5-5h15q4 0 4 4t-4 4H14q-6 1-6-3z"/></g>' :
          '<path d="M6 14h36v9H25l-3 5h-4l-3 12H7l4-17H6z"/>') + '</svg>');
    }
    var long = RC.models.extraWeapons;
    if (long && long.kinds.indexOf(id) !== -1) return long.icon(id).src;
    return RC.models.heavyWeapons.icon(id).src;
  }

  function build() {
    box = document.createElement('div');
    box.className = 'weapon-wheel';
    box.id = 'weapon-wheel';
    box.setAttribute('role', 'menu');
    box.setAttribute('aria-label', 'Choose a weapon');
    ITEMS.forEach(function (id, i) {
      var cell = document.createElement('button');
      cell.type = 'button';
      cell.setAttribute('role', 'menuitem');
      var angle = -Math.PI / 2 + i * 2 * Math.PI / ITEMS.length;
      cell.style.left = 'calc(50% + ' + Math.cos(angle).toFixed(3) + ' * var(--ring))';
      cell.style.top = 'calc(50% + ' + Math.sin(angle).toFixed(3) + ' * var(--ring))';
      var img = document.createElement('img');
      img.src = icon(id);
      img.alt = '';
      cell.appendChild(img);
      cell.appendChild(document.createElement('b'));
      cell.appendChild(document.createElement('small'));
      cell.addEventListener('click', function () {
        if (!describe(id).owned) return;
        at = i;
        close(true);
      });
      box.appendChild(cell);
      cells.push(cell);
    });
    var middle = document.createElement('span');
    middle.textContent = 'Cancel';
    box.appendChild(middle);
    box.addEventListener('click', function (e) { if (e.target === box || e.target === middle) close(false); });
    document.body.appendChild(box);
  }

  function draw() {
    var held = RC.combatInput.unarmed ? 'fists' : RC.combatInput.heavy || 'pistol';
    cells.forEach(function (cell, i) {
      var d = describe(ITEMS[i]);
      cell.children[1].textContent = d.name;
      cell.children[2].textContent = d.note;
      cell.className = (d.owned ? '' : d.empty ? 'empty' : 'unfound') +
        (ITEMS[i] === held ? ' held' : '') + (i === at ? ' pointed' : '');
      cell.setAttribute('aria-disabled', String(!d.owned));
    });
    box.lastChild.className = at < 0 && !touching ? 'pointed' : '';
  }

  function may() {
    return RC.player.state.mode === 'foot' && RC.weapons.state.equipped && RC.weapons.canAct() &&
      !(RC.flight && RC.flight.active()) &&
      !(RC.arrest && RC.arrest.active);
  }

  function watch() {
    if (!isOpen) return;
    if (!may()) return close(false);
    draw();
    requestAnimationFrame(watch);
  }

  /* hold: the pointer id of the finger that held the button */
  function open(touch, hold) {
    if (isOpen || !may()) return false;
    RC.weapons.cancelFire(true);
    /* the stolen warhead has a place only while he has it */
    var items = RC.weapons.carried('warhead') ? USUAL.concat('warhead') : USUAL;
    if (box && items.length !== cells.length) {
      box.remove();
      box = null;
      cells = [];
    }
    ITEMS = items;
    if (!box) build();
    isOpen = true;
    touching = !!touch;
    finger = touching && hold !== undefined ? hold : null;
    at = -1;
    x = y = 0;
    box.style.display = 'block';
    watch();
    return true;
  }

  function close(take) {
    if (!isOpen) return;
    isOpen = false;
    box.style.display = 'none';
    if (take && at >= 0 && describe(ITEMS[at]).owned) RC.combatInput.select(ITEMS[at]);
    RC.weapons.cancelFire();     /* what is still held down is no shot */
  }

  /* while it is open the mouse is the wheel's: no looking round, no shot */
  function mouse(e) {
    if (!isOpen) return;
    if (touching) return drag(e);
    e.stopPropagation();
    if (e.type !== 'pointermove') return;
    if (document.pointerLockElement) {
      x += e.movementX;
      y += e.movementY;
      var far = Math.hypot(x, y);
      if (far > REACH) { x *= REACH / far; y *= REACH / far; }
    } else {
      x = e.clientX - window.innerWidth / 2;
      y = e.clientY - window.innerHeight / 2;
    }
    at = sector(x, y, ITEMS.length);
  }

  /* The finger that held the button slides to a weapon and lifts. It never
     went down on the wheel, so no click comes of it. Lifted on nothing, the
     wheel stays for a tap. */
  function drag(e) {
    if (e.pointerId !== finger || e.type === 'pointerdown') return;
    var under = document.elementFromPoint(e.clientX, e.clientY);
    at = cells.indexOf(under && under.closest('button'));
    if (e.type !== 'pointerup') return;
    finger = null;
    if (under === box.lastChild) close(false);
    else if (at >= 0 && describe(ITEMS[at]).owned) close(true);
    else at = -1;
  }

  if (typeof document !== 'undefined' && window.addEventListener) {
    ['pointermove', 'pointerdown', 'pointerup'].forEach(function (type) { window.addEventListener(type, mouse, true); });
    window.addEventListener('keydown', function (e) {
      if (isOpen && e.code === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();    /* it closes the wheel, not the game */
        return close(false);
      }
      /* a number would change the weapon behind the wheel's back */
      if (isOpen && /^(Digit|Numpad)\d$/.test(e.code)) return e.stopImmediatePropagation();
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.target.isContentEditable ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (RC.data.inputMap.keys.wheel.indexOf(e.code) !== -1) open(false);
    }, true);
    window.addEventListener('keyup', function (e) {
      if (!touching && RC.data.inputMap.keys.wheel.indexOf(e.code) !== -1) close(true);
    }, true);
    window.addEventListener('blur', function () { close(false); });
    /* the browser takes Escape for itself while it holds the mouse */
    document.addEventListener('pointerlockchange', function () {
      if (!document.pointerLockElement) close(false);
    });
  }

  return { open: open, close: close, sector: sector, describe: describe,
    get isOpen() { return isOpen; } };
})();
