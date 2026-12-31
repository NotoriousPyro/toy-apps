/* Real Car — fence shop: the screen of the corrupt cash-n-carry, on the
 * pattern of dealership.js. RC.fence does the selling, this shows it.
 *
 * RC.fenceShop = {
 *   update()   call once a frame while playing, and when play stops. Draws
 *              the hint line and the panel, and sells when the interact key
 *              goes down
 *   hint()     null out of reach or with an empty bag on phones, else { name, price, count, reason, phone }:
 *              what a sale pays now and why it would fail (null = it works).
 *              For the HUD's action button, which only presses the key
 *   sell()     sells everything; the record of the sale, or null
 * }
 *
 * The shop stands where RC.data.pois.cashAndCarry { x, z, radius } says;
 * without that place it never shows. Wanted stars do not stop a sale and a
 * sale does not change them. Needs save.js, loot.js and fence.js; the icons
 * (assets/loot-icons.js) and the till (sounds/fence-sale.js) are optional. */
window.RC = window.RC || {};
RC.fenceShop = (function () {
  'use strict';

  var POI = 'cashAndCarry';
  var NAME = 'Cash & carry';
  var STOP_KMH = 5;        /* shop rule: stop inside the marker to sell */
  var TOAST_MS = 3500;

  var el = null;           /* the panel and its changing parts */
  var hintEl = null;
  var shown = { key: '', goods: false };   /* what the panel shows now */
  var toastText = '', toastUntil = 0;
  var prevInteract = false;
  var pressed = false;     /* keydown edge: a tap between two frames counts */

  function playerAt() {
    var p = RC.player && RC.player.state;
    if (p && p.mode === 'foot' && p.pos) return { pos: p.pos, kmh: 0 };
    var c = RC.car && RC.car.state;
    return c && c.pos ? { pos: c.pos, kmh: Math.abs(c.speed || 0) * 3.6 } : null;
  }

  function isPhoneLike() {
    return window.innerWidth < 761 || (navigator.maxTouchPoints || 0) > 0;
  }

  function interactCode() {
    var keys = RC.data && RC.data.inputMap && RC.data.inputMap.keys;
    return (keys && keys.interact && keys.interact[0]) || 'KeyE';
  }

  function countOf(items) {
    return items.reduce(function (n, item) { return n + item.count; }, 0);
  }

  function things(n) { return n + (n === 1 ? ' thing' : ' things'); }

  /* closed during an arrest and behind the menus */
  function playing() { return !RC.app || RC.app.getState() === 'play'; }

  function shopState() {
    if (!playing()) return null;
    var poi = RC.data && RC.data.pois && RC.data.pois[POI];
    var at = playerAt();
    if (!poi || !at) return null;
    var dx = poi.x - at.pos.x, dz = poi.z - at.pos.z, r = poi.radius || 10;
    if (dx * dx + dz * dz > r * r) return null;
    var count = countOf(RC.loot.list());
    var reason = null;
    if (at.kmh >= STOP_KMH) reason = 'stop the car to sell';
    else if (!count) reason = 'nothing to sell';
    return { name: NAME, price: RC.fence.offer(), count: count, reason: reason,
      phone: isPhoneLike() };
  }

  /* The HUD action is optional; the receipt stays in the shop. */
  function hint() {
    var h = shopState();
    return h && h.phone && !h.count ? null : h;
  }

  function hintText(h) {
    if (h.reason) return h.name + ' - ' + h.reason;
    if (compactPhone()) return NAME + ' · Tap Sell all';
    return h.name + ' - ' + (h.phone ? 'tap Sell all' : 'press E to sell all') +
      ' for $' + h.price;
  }

  function toast(msg) {
    toastText = msg;
    toastUntil = Date.now() + TOAST_MS;
  }

  function sell() {
    var h = shopState();
    if (!h) return null;             /* E elsewhere: stay silent */
    if (h.reason) {
      toast(h.reason.charAt(0).toUpperCase() + h.reason.slice(1));
      return null;
    }
    var record = RC.fence.sell();
    if (!record) return null;
    toast('Sold for $' + record.paid + ' - no questions asked');
    try {
      if (RC.synth && RC.synth.fenceSale) RC.synth.fenceSale();
      else if (RC.audio && RC.audio.click) RC.audio.click();
    } catch (e) { /* a broken sound never blocks */ }
    return record;
  }

  function add(parent, tag, css, text) {
    var node = document.createElement(tag);
    node.style.cssText = css;
    if (text !== undefined) node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  function buildPanel() {
    /* the dealership's panel class: its place on every screen size */
    var root = document.createElement('div');
    root.id = 'fence-shop';
    root.className = 'dealership-choice';
    el = { root: root };
    var head = add(root, 'div', 'flex:none;display:flex;flex-wrap:wrap;' +
      'justify-content:space-between;gap:0 8px;margin-bottom:4px');
    el.head = head;
    add(head, 'b', '', NAME);
    var purse = add(head, 'span', '');
    el.walletWord = add(purse, 'span', '', 'Wallet ');
    el.wallet = add(purse, 'span', '');
    /* the goods scroll, the offer and the button stay in sight */
    el.rows = add(root, 'div', 'flex:0 1 auto;min-height:0;overflow-y:auto;touch-action:pan-y');
    el.total = add(root, 'div', 'flex:none;margin-top:6px');
    el.sell = add(root, 'button', 'flex:none;margin-top:6px;min-height:40px;padding:6px;' +
      'border:0;border-radius:8px;background:#ffd479;color:#1b1b1b;font:inherit;' +
      'font-weight:700;cursor:pointer;pointer-events:auto;touch-action:manipulation');
    el.sell.id = 'fence-shop-sell';
    el.sell.type = 'button';
    el.sell.addEventListener('click', function () {
      el.sell.blur();                /* Space belongs to the game again */
      sell();
    });
    document.body.appendChild(root);
  }

  function row(item) {
    var line = add(el.rows, 'div', 'display:flex;align-items:center;gap:8px;padding:2px 0');
    var icon = RC.lootIcons && (RC.lootIcons[item.item] || RC.lootIcons[item.kind]);
    if (icon) {
      var img = add(line, 'img', 'flex:none;width:30px;height:30px');
      if (compactPhone()) img.style.width = img.style.height = '20px';
      img.src = icon.src;
      img.alt = '';
    }
    add(line, 'span', 'flex:1;min-width:0;overflow-wrap:anywhere',
      item.name + (item.count > 1 ? ' \u00d7' + item.count : ''));
    add(line, 'span', 'flex:none', '$' + item.count * item.value);
  }

  /* Where the speed number begins; lower on foot or without the pistol. */
  function dashTop() {
    var dash = document.querySelector('.dash');
    return dash ? dash.offsetTop : window.innerHeight - 132;
  }

  /* The stylesheet places the panel; here only what the goods need. A big
     window shows them all above the speed number. A low one, such as a phone
     on its side, drops the sum, which the button and the HUD repeat. */
  function compactPhone() {
    return window.innerWidth <= 760 &&
      window.innerHeight < 820;
  }

  function fit() {
    var low = window.innerHeight <= 500, wide = window.innerWidth > 760;
    var lowDesk = low && wide && !window.matchMedia('(pointer: coarse)').matches;
    /* Between the mission banner and the horn. The HUD already shows
       the wallet, and the phone HUD supplies the Sell all button. */
    var compact = compactPhone();
    el.root.style.top = compact && !low ? '32vh' : '';
    el.root.style.left = compact ? (low ? 'min(264px, 46.5vw)' : '19vw') : '';
    el.root.style.padding = compact ? '4px 8px' : '';
    el.root.style.fontSize = compact && low ? '12px' : '';
    el.head.style.display = compact ? 'none' : 'flex';
    el.root.style.maxHeight = compact && !low ? 'calc(19vh - 5px)' :
      (lowDesk || (wide && !low) ? Math.max(120, dashTop() - el.root.offsetTop - 8) + 'px' : '');
    el.root.style.width = compact && low ? 'min(180px, 26vw)' : lowDesk ? '236px' : '';   /* clear of the hint line */
    var phoneSell = compact && document.getElementById('btn-buy');
    el.sell.style.display = phoneSell ? 'none' : '';
    el.total.style.display = (low || compact) && !phoneSell && shown.goods ? 'none' : '';
    if (phoneSell && shown.goods) {
      el.total.style.fontWeight = 'bold';
      el.total.style.color = '#ffd479';
    } else {
      el.total.style.fontWeight = el.total.style.color = '';
    }
    el.sell.style.minHeight = low || compact ? '32px' : '40px';
    el.sell.style.marginTop = low || compact ? '2px' : '6px';
    el.total.style.marginTop = compact ? '4px' : '6px';
    el.walletWord.style.display = low ? 'none' : '';
  }

  function renderPanel(h) {
    var open = !!h && h.reason !== 'stop the car to sell';
    if (!open) {
      if (el) el.root.style.display = 'none';
      return;
    }
    if (!el) buildPanel();
    el.root.style.display = 'flex';
    el.root.style.flexDirection = 'column';
    var items = RC.loot.list(), wallet = RC.save.wallet();
    var sales = RC.fence.sales(), last = sales[sales.length - 1];
    if (last && !Array.isArray(last.items)) last = null;   /* damaged save */
    var now = JSON.stringify([items, wallet, sales.length, h.price,
      window.innerWidth, window.innerHeight, dashTop()]);
    if (now === shown.key) return;
    shown = { key: now, goods: !!(h.count || last) };
    el.wallet.textContent = '$' + wallet;
    el.rows.textContent = '';
    if (h.count) {
      items.forEach(row);
      el.total.textContent = things(h.count) + ' worth $' + RC.loot.totalValue() +
        '. The owner pays $' + h.price + '.';
    } else {
      /* the empty bag: what the last sale was, if there was one */
      if (last) {
        add(el.rows, 'div', 'font-weight:600', 'Your last sale');
        last.items.forEach(row);
      }
      el.total.textContent = last ?
        things(countOf(last.items)) + ' worth $' + last.value + '. The owner paid $' + last.paid + '.' :
        'Bring stolen goods here. The owner pays about a third and asks nothing.';
    }
    if (compactPhone() && shown.goods) {
      el.total.textContent = h.count ? 'Value $' + RC.loot.totalValue() + ' · Offer $' + h.price :
        'Value $' + last.value + ' · Paid $' + last.paid;
    }
    el.sell.textContent = h.count ? 'Sell all for $' + h.price : 'Nothing to sell';
    el.sell.disabled = !h.count;
    el.sell.style.opacity = h.count ? '1' : '0.55';
    fit();
  }

  function renderHint(h) {
    var text = playing() && Date.now() < toastUntil ? toastText : (h ? hintText(h) : '');
    if (!hintEl) {
      if (!text) return;
      hintEl = document.createElement('div');
      hintEl.className = 'shop-msg dealership-msg';
      document.body.appendChild(hintEl);
    }
    /* Keep the centred desktop hint clear of the 300px stock panel. */
    hintEl.style.left = window.innerWidth > 760 && window.innerHeight > 500 ? 'max(50%, 510px)' : '';
    hintEl.style.top = compactPhone() && window.innerHeight > 500 && !document.body.classList.contains('on-foot') ? '58.5vh' : '';
    if (hintEl.textContent !== text) hintEl.textContent = text;
    hintEl.style.display = text ? '' : 'none';
  }

  function update() {
    var input = RC.core && RC.core.input;
    var down = !!(input && input.keys && input.keys[interactCode()]);
    if (pressed || (down && !prevInteract)) sell();
    pressed = false;
    prevInteract = down;
    var h = shopState();
    renderPanel(h);
    renderHint(h);
  }

  window.addEventListener('keydown', function (e) {
    /* a key in the pause menu or a scene must not sell afterwards, also
       not when it is still held as play goes on */
    if (e.repeat || e.code !== interactCode()) return;
    if (playing()) pressed = true;
    else prevInteract = true;
  });

  return { update: update, hint: hint, sell: sell };
})();
