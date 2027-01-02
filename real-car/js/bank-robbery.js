/* Real Car — robbing the Town Bank and the corner shop's till.
 *
 * RC.bankRobbery = {
 *   update(dt)  once a frame while playing, and when play stops
 *   hint()      what the interact key does here, { name, label }, or null
 *   take(id)    the thing itself, as if the key were pressed on it
 *   clear()     at every round start; the game itself keeps what is gone
 * }
 *
 * The drawers behind the counter are open to anybody who goes there. The
 * vault has to be cracked, which takes a while at its door. The till is
 * handed over at gunpoint. Each sets off an alarm after a few seconds, and
 * whoever sees it may call too.
 *
 * What is taken goes into a bag, not the wallet: it is his once the police
 * have lost him, and theirs when he is caught or killed. The bag is in the
 * save (`heist`), and so is what is gone (`robbed`), so that neither a
 * reload nor a second visit pays twice. In a LAN game the host says who got
 * what. */
window.RC = window.RC || {};
RC.bankRobbery = (function () {
  'use strict';

  var PAY = { drawer: 60, vault: 200, till: 45 };
  var REACH = 1.15, DOOR_REACH = 1.6;   /* m */
  var CRACK = 9;                   /* s at the vault door */
  var ALARM = { drawer: 8, vault: 1, till: 5 };         /* s until it calls */
  var CLEAR = 4;                   /* s with no police before the bag is his */
  /* numbers for the list of what is gone */
  var IDS = { 'drawer-1': 0, 'drawer-2': 1, 'drawer-3': 2, 'vault-1': 3, 'vault-2': 4, 'vault-3': 5 };
  var TILL = 6, OPEN = 7;          /* the till; the vault door, once cracked */

  var alarms = [], cracking = 0, quiet = 0, resume = false;
  var rung = {};                   /* alarms tripped since he last got away */
  var asked = {}, wired = false, hintEl = null, bagEl = null, pressed = false, prevDown = false;

  function playing() { return !RC.app || RC.app.getState() === 'play'; }
  function guest() { return !!(RC.lan && RC.lan.role === 'guest' && RC.lan.id); }

  function interactCode() {
    var keys = RC.data && RC.data.inputMap && RC.data.inputMap.keys;
    return (keys && keys.interact && keys.interact[0]) || 'KeyE';
  }

  function gone(n) {
    return (RC.save.load().robbed.bank || []).indexOf(n) >= 0;
  }

  function mark(n) {
    var robbed = RC.save.load().robbed;
    if (!gone(n)) robbed.bank = (robbed.bank || []).concat(n);
  }

  function bag() {
    var n = RC.save.load().heist;
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  /* ---- what is in reach ---- */

  function target() {
    var ps = RC.player && RC.player.state;
    if (!ps || !playing() || ps.mode !== 'foot' || RC.player.down ||
        (RC.arrest && RC.arrest.active)) return null;
    var aiming = !!(RC.weapons && RC.weapons.state.aiming);
    var shop = RC.data.pois.shop;
    if (aiming) {
      /* at the counter inside the corner shop, not through the wall */
      var rooms = RC.legacyShopRooms;
      var b = shop.building || shop;
      var shell = rooms && rooms.shellAt('buildings.shop', b.x, b.z);
      var c = shell && rooms.counter(shell);
      return !gone(TILL) && shell && c && rooms.inside(shell, ps.pos) &&
        Math.hypot(ps.pos.x - c.x, ps.pos.z - c.z) <= 2.4 ?
        { n: TILL, kind: 'till', name: 'Hold up the till', label: 'Rob till' } : null;
    }
    var bank = RC.models.bank;
    if (!bank.inside()) return null;
    function away(p) { return Math.hypot(p.x - ps.pos.x, p.z - ps.pos.z); }
    var near = REACH, best = null;
    bank.loot().forEach(function (l) {
      var n = IDS[l.id], d = away(l.position);
      if (l.taken || gone(n) || d > near || l.kind === 'vault' && !gone(OPEN)) return;
      near = d;
      best = { n: n, id: l.id, kind: l.kind, at: l.position, label: 'Take',
        name: l.kind === 'vault' ? 'Take the vault cash' : 'Take the drawer cash' };
    });
    if (best || gone(OPEN) || cracking) return best;
    var door = bank.vaultDoor();
    return door && away(door) <= DOOR_REACH ?
      { n: OPEN, kind: 'door', at: door, name: 'Crack the vault', label: 'Crack' } : null;
  }

  function hint() {
    var t = target();
    return t && !asked[t.n] ? { name: t.name, label: t.label } : null;
  }

  /* ---- taking ---- */

  function call(kind, at) {
    if (rung[kind]) return;
    rung[kind] = true;
    alarms.push({ left: ALARM[kind], x: at.x, z: at.z });
  }

  /* somebody who sees it calls the police too */
  function witnessed() {
    var p = RC.player.state.pos;
    RC.police.report('burglary', { x: p.x, z: p.z });
  }

  /* it is his: into the bag */
  function gain(n) {
    var kind = n === TILL ? 'till' : n >= 3 ? 'vault' : 'drawer';
    var data = RC.save.load(), p = RC.player.state.pos;
    data.heist = bag() + PAY[kind];
    RC.save.save();
    quiet = 0;
    /* what is in the vault is behind an alarm already ringing */
    if (kind !== 'vault') call(kind, p);
    witnessed();
    RC.hud.flash('+$' + PAY[kind] + ' in the bag');
  }

  function opened() {
    var door = RC.models.bank.vaultDoor();
    if (door) call('vault', door);
    RC.hud.flash('The vault is open. The alarm is ringing!');
    try { if (RC.synth && RC.synth.houseAlarm) RC.synth.houseAlarm(8); } catch (e) { /* no sound */ }
  }

  /* the thing is gone, and seat got it */
  function settle(n, seat) {
    delete asked[n];
    var mine = !RC.lan || !RC.lan.role || seat === RC.lan.id;
    if (gone(n)) return;
    mark(n);
    RC.save.save();
    if (!mine) return;
    if (n === OPEN) opened();
    else gain(n);
  }

  function claim(n) {
    if (gone(n) || asked[n]) return;
    if (guest()) {
      asked[n] = true;
      /* a dedicated city gives the till only to one who aims */
      RC.lan.send('heist', [n, n === TILL && RC.weapons && RC.weapons.state.aiming ? 1 : 0]);
      return;
    }
    var me = RC.lan && RC.lan.role === 'host' ? RC.lan.id || 1 : 1;
    if (RC.lan && RC.lan.role === 'host') RC.lan.send('heist', [n, me]);
    settle(n, me);
  }

  function take(id) {
    if (id === 'till') return claim(TILL);
    if (IDS[id] !== undefined) claim(IDS[id]);
  }

  function act() {
    var t = target();
    if (!t || asked[t.n]) return;
    if (t.kind !== 'door') return claim(t.n);
    cracking = CRACK;
    /* a dedicated city times the crack itself, from here */
    if (RC.lan && RC.lan.id && RC.lan.dedicated) RC.lan.send('heist', [OPEN, 1]);
    /* the sensors notice the drill long before he is through */
    call('drawer', t.at);
  }

  function wire() {
    if (wired || !RC.lan) return;
    wired = true;
    RC.lan.define('heist', { valid: function (d) {
      return Array.isArray(d) && d.length === 2 && d.every(Number.isInteger) &&
        d[0] >= 0 && d[0] <= OPEN && d[1] >= 0 && d[1] <= Math.max(4, (RC.lan.capacity || 0) + 1) ? d : null;
    } });
    RC.lan.on('heist', function (d, from) {
      if (guest()) {
        if (from === 1) settle(d[0], d[1]);
        return;
      }
      /* a friend asks; the first to ask gets it */
      var seat = gone(d[0]) ? 0 : from;
      RC.lan.send('heist', [d[0], seat]);
      settle(d[0], seat);
    });
    RC.lan.on('join', function (id) {
      if (RC.lan.role !== 'host') return;
      (RC.save.load().robbed.bank || []).forEach(function (n) { RC.lan.send('heist', [n, 0], id); });
    });
    RC.lan.on('end', function () { asked = {}; alarms = []; rung = {}; cracking = 0; });
  }

  /* ---- every frame ---- */

  /* The shelves and the door as the game has them. */
  function show() {
    var bank = RC.models.bank;
    bank.vaultLocked = !gone(OPEN);
    var robbed = RC.save.load().robbed.bank;
    if (!robbed) return;
    Object.keys(IDS).forEach(function (id) {
      if (robbed.indexOf(IDS[id]) >= 0) bank.take(id);
    });
  }

  function alarmsRing(dt) {
    for (var i = alarms.length - 1; i >= 0; i--) {
      var a = alarms[i];
      a.left -= dt;
      if (a.left > 0) continue;
      alarms.splice(i, 1);
      RC.police.report('alarm', { x: a.x, z: a.z });
    }
  }

  function crack(dt) {
    var door = RC.models.bank.vaultDoor(), ps = RC.player.state;
    if (!door || ps.mode !== 'foot' || RC.player.down || (RC.arrest && RC.arrest.active) ||
        Math.hypot(door.x - ps.pos.x, door.z - ps.pos.z) > DOOR_REACH + 0.4) {
      cracking = 0;
      RC.hud.flash('You left the vault door');
      return;
    }
    cracking = Math.max(0, cracking - dt);
    if (!cracking) claim(OPEN);
  }

  function payOut(dt) {
    var amount = bag();
    if (!amount) return;
    quiet = RC.police.state.wanted || alarms.length || cracking ? 0 : quiet + dt;
    if (quiet < CLEAR) return;
    quiet = 0;
    rung = {};
    RC.save.load().heist = 0;
    RC.save.addWallet(amount);       /* writes the empty bag with it */
    RC.hud.flash('You got away with $' + amount);
  }

  function caught() {
    var amount = bag();
    alarms = [];
    rung = {};
    cracking = 0;
    if (!amount) return;
    RC.save.load().heist = 0;
    RC.save.save();
    RC.hud.flash('The bag with $' + amount + ' is gone');
  }

  /* a line of the game's own kind, made when first needed */
  function say(el, cls, text) {
    if (!el) {
      if (!text) return el;
      el = document.createElement('div');
      el.className = 'shop-msg ' + cls;
      document.body.appendChild(el);
    }
    if (el.textContent !== text) el.textContent = text;
    el.style.display = text ? '' : 'none';
    return el;
  }

  /* what to do stands where the hint lines do; the bag, which stays, at the
     top, clear of him */
  function render() {
    var doing = [], amount = playing() ? bag() : 0, t = target();
    if (playing() && cracking) doing.push('Cracking the vault… ' + Math.ceil(cracking) + ' s');
    if (t && !asked[t.n]) {
      doing.push((RC.player.touch() && !document.body.classList.contains('keys-play') ? '' : 'Press E: ') + t.name);
    }
    hintEl = say(hintEl, 'burglary-msg', doing.join('\n'));
    bagEl = say(bagEl, 'bag-msg', amount ?
      'Bag: $' + amount + (RC.police.state.wanted ? ' - lose the police to keep it' : '') : '');
    /* under the mission line, wherever this screen has that */
    var line = amount && document.querySelector && document.querySelector('.objective');
    if (line && bagEl) {
      var box = line.getBoundingClientRect();
      bagEl.style.top = box.height ? Math.round(box.bottom + 6 + bagEl.offsetHeight / 2) + 'px' : '';
    }
  }

  function update(dt) {
    wire();
    var input = RC.core && RC.core.input;
    var down = !!(input && input.keys && input.keys[interactCode()]);
    var state = RC.app && RC.app.getState();
    if (state === 'busted' || state === 'dead') caught();
    if (playing()) {
      show();
      /* back in the game with a full bag: the police have not forgotten */
      if (resume && dt) {
        resume = false;
        if (bag()) {
          var p = RC.player.state.pos;
          RC.police.report('alarm', { x: p.x, z: p.z });
          RC.police.report('alarm', { x: p.x, z: p.z });
        }
      }
      if (pressed || down && !prevDown) act();
      if (dt) {
        if (cracking) crack(dt);
        alarmsRing(dt);
        payOut(dt);
      }
    }
    pressed = false;
    prevDown = down;
    render();
  }

  function clear() {
    alarms = [];
    asked = {};
    rung = {};
    cracking = quiet = 0;
    resume = bag() > 0;
  }

  if (window.addEventListener) {
    window.addEventListener('keydown', function (e) {
      /* a tap between two frames counts; a key held in a menu does not */
      if (e.repeat || e.code !== interactCode()) return;
      if (playing()) pressed = true;
      else prevDown = true;
    });
  }

  return { update: update, hint: hint, take: take, clear: clear };
})();
