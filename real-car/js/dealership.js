/* Real Car — dealership: a four-car lot just south of town (east of the
 * road that carries on from Central Ave, at z=-66). Stock registers before world.init so the existing
 * parked-car batcher draws it; forsale entries cannot be entered until
 * bought. Ownership, model and last parked pose persist in RC.save. The
 * normal parked-car path then drives and re-enters the car without theft.
 *
 * A radio choice names every available model and price. The existing E key
 * and HUD Buy button purchase the selected car; one hint line gives the
 * price, platform-correct next action and any failed-buy reason. Owned
 * poses save on exit and before reload. A car left in START's clear radius
 * returns to its display spot on reload so it cannot overlap the new round.
 */
window.RC = window.RC || {};
RC.dealership = (function () {
  'use strict';

  /* US new-car benchmarks; every paint variant of a model costs the same */
  var PRICE_SEDAN = 22325;
  var PRICE_VAN = 47400;
  var BUY_RADIUS = 6;    /* m from the display car's center */
  var STOP_KMH = 5;        /* shop rule: stop inside the marker to buy */
  var TOAST_MS = 3500;

  /* forecourt slab between the sales office (placements.js) and the road */
  var LOT = { x: -271, z: -66, w: 38, d: 44 };

  /* Display stock faces west. ids are stable save keys; board is the
     price-board spot just off the car's nose on the road side. */
  var STOCK = [
    { id: 'sedan-red', model: 'vehicles.sedan', name: 'Sedan', variant: 0x8c3a3a,
      price: PRICE_SEDAN, x: -274, z: -60, rotationY: Math.PI / 2, board: [-277.0, -58.0] },
    { id: 'van', model: 'vehicles.van', name: 'Van', price: PRICE_VAN,
      x: -274, z: -72, rotationY: Math.PI / 2, board: [-277.0, -74.0] },
    { id: 'sedan-blue', model: 'vehicles.sedan', name: 'Blue sedan', variant: 0x4f86c6,
      price: PRICE_SEDAN, x: -274, z: -48, rotationY: Math.PI / 2, board: [-277.0, -46.0] },
    { id: 'sedan-green', model: 'vehicles.sedan', name: 'Green sedan', variant: 0x3f6b4f,
      price: PRICE_SEDAN, x: -274, z: -84, rotationY: Math.PI / 2, board: [-277.0, -86.5] },
    { id: 'hatch', model: 'vehicles.hatch', name: 'Hot hatch', variant: 0x8c3a3a,
      price: 33640, x: -274, z: -54, rotationY: Math.PI / 2, board: [-277.0, -52.0] },
    { id: 'estate', model: 'vehicles.estate', name: 'Estate', variant: 0xb8bcc0,
      price: 31195, x: -274, z: -66, rotationY: Math.PI / 2, board: [-277.0, -64.0] },
    { id: 'coupe', model: 'vehicles.coupe', name: 'Muscle coupe', variant: 0x2e3438,
      price: 46560, x: -274, z: -78, rotationY: Math.PI / 2, board: [-277.0, -76.0] }
  ];

  /* one formatting for every displayed amount: signs, menus, wallet
     warnings, receipts */
  function money(n) {
    var s = String(Math.round(n)), out = '';
    while (s.length > 3) { out = ',' + s.slice(-3) + out; s = s.slice(0, -3); }
    return '$' + s + out;
  }

  var initialized = false;
  var built = false;
  var selected = -1;
  var picked = false;   /* true once a radio was tapped */
  var scrolledTo = -1;  /* the row the list last scrolled into view */
  var currentOwned = null;
  var hintEl = null;    /* one element for the persistent hint and toasts */
  var choiceEl = null;
  var toastText = '';
  var toastUntil = 0;
  var prevInteract = false;
  var interactCode = 'KeyE';

  function findStock(id) {
    for (var i = 0; i < STOCK.length; i++) {
      if (STOCK[i].id === String(id)) return STOCK[i];
    }
    return null;
  }

  function findEntry(id) {
    var list = (RC.data && RC.data.parkedCars) || [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e && e.edgeId === 'dealership' && String(e.t) === String(id)) return e;
    }
    return null;
  }

  function isOwnedEntry(e) {
    return !!(e && e.edgeId === 'dealership' && e.owned);
  }

  function validRecord(r) {
    return !!(r && typeof r.id === 'string' && r.id &&
      /^vehicles\.(sedan|hatch|coupe|estate|van)$/.test(r.model) &&
      typeof r.x === 'number' && isFinite(r.x) &&
      typeof r.z === 'number' && isFinite(r.z) &&
      typeof r.rotationY === 'number' && isFinite(r.rotationY));
  }

  function recordFor(e) {
    var s = findStock(e.t);
    var r = { id: String(e.t), model: e.model,
      name: s ? s.name : (e.name || 'Car'), price: s ? s.price : (e.price || 0),
      x: e.x, z: e.z, rotationY: e.rotationY || 0 };
    if (typeof e.variant === 'number') r.variant = e.variant;
    return r;
  }

  function persistOwned(e, pose) {
    if (!isOwnedEntry(e) || !RC.save || typeof RC.save.saveOwnedCar !== 'function') return;
    if (pose && pose.pos && typeof pose.pos.x === 'number' && typeof pose.pos.z === 'number') {
      e.x = pose.pos.x; e.z = pose.pos.z;
      e.rotationY = pose.heading || 0;
    }
    RC.save.saveOwnedCar(recordFor(e));
  }

  /* js/garage-paint.js gave a bought car another colour */
  function repainted(e, colour) {
    e.variant = colour;
    persistOwned(e, RC.car && RC.car.state);
  }

  function saveCurrentOwned() {
    var ps = RC.player && RC.player.state;
    var e = currentOwned;
    if (ps && ps.mode === 'driving' && ps.car && isOwnedEntry(ps.car.entry)) {
      e = ps.car.entry;
    }
    if (e) persistOwned(e, RC.car && RC.car.state);
  }

  function init() {
    if (initialized) return;
    initialized = true;
    if (!RC.data) RC.data = {};
    if (!RC.data.parkedCars) RC.data.parkedCars = [];
    for (var i = 0; i < STOCK.length; i++) {
      var s = STOCK[i];
      var e = findEntry(s.id);
      if (!e) {
        e = { edgeId: 'dealership', t: s.id };
        RC.data.parkedCars.push(e);
      }
      s.entry = e;
      e.x = s.x; e.z = s.z; e.rotationY = s.rotationY;
      e.model = s.model; e.name = s.name; e.price = s.price;
      e.forsale = true; e.owned = false;
      if (s.variant !== undefined) e.variant = s.variant;
      else delete e.variant;
    }
    var records = RC.save && RC.save.load() ? (RC.save.load().ownedCars || []) : [];
    for (var r = 0; r < records.length; r++) {
      var rec = records[r];
      if (!validRecord(rec)) continue;
      var stock = findStock(rec.id);
      var owned = stock ? stock.entry : findEntry(rec.id);
      if (!owned) {
        owned = { edgeId: 'dealership', t: rec.id };
        RC.data.parkedCars.push(owned);
        if (stock) stock.entry = owned;
      }
      var x = rec.x, z = rec.z, heading = rec.rotationY;
      var start = RC.data.pois && RC.data.pois.start;
      var relocated = false;
      if (stock && start) {
        var dx = x - start.x, dz = z - start.z;
        /* also one left on the lot where it used to be, now open country */
        var oldLot = x > 106 && x < 144 && z > -222 && z < -178;
        if (dx * dx + dz * dz < 144 || oldLot) {
          x = stock.x; z = stock.z; heading = stock.rotationY;
          relocated = true;
        }
      }
      owned.x = x; owned.z = z; owned.rotationY = heading;
      owned.model = rec.model; owned.owned = true; owned.forsale = false;
      owned.name = rec.name || (stock ? stock.name : 'Car');
      owned.price = typeof rec.price === 'number' ? rec.price : (stock ? stock.price : 0);
      if (typeof rec.variant === 'number') owned.variant = rec.variant;
      else if (stock && stock.variant !== undefined) owned.variant = stock.variant;
      else delete owned.variant;
      if (relocated) persistOwned(owned, null);
    }
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('beforeunload', saveCurrentOwned);
    }
  }

  /* A bought car left on the start goes back to its lot spot before the
     round reset puts the meshes at their entries (player.js init). */
  function clearStart() {
    var start = RC.data && RC.data.pois && RC.data.pois.start;
    if (!start) return;
    currentOwned = null;
    var kept = {};
    ((RC.save && RC.save.load().ownedCars) || []).forEach(function (r) { kept[r.id] = true; });
    for (var i = 0; i < STOCK.length; i++) {
      var s = STOCK[i], e = s.entry;
      if (!isOwnedEntry(e)) continue;
      if (!kept[s.id]) {
        /* New game emptied the save: the car goes back on sale. */
        var mesh = null;
        RC.core.scene.traverse(function (o) {
          if (!mesh && o.userData.size && Math.abs(o.position.x - e.x) < 0.75 &&
              Math.abs(o.position.z - e.z) < 0.75 && o.children.length) mesh = o;
        });
        if (mesh) {
          mesh.position.set(s.x, 0, s.z);
          mesh.rotation.set(0, s.rotationY, 0);
        }
        e.x = s.x; e.z = s.z; e.rotationY = s.rotationY;
        e.owned = false; e.forsale = true;
        if (s.variant !== undefined) {
          e.variant = s.variant;
          if (mesh && RC.garagePaint) RC.garagePaint.paint(mesh, s.variant);
        }
        continue;
      }
      var dx = e.x - start.x, dz = e.z - start.z;
      if (dx * dx + dz * dz >= 144) continue;
      e.x = s.x; e.z = s.z; e.rotationY = s.rotationY;
      persistOwned(e, null);
    }
  }

  function trackOwned() {
    var ps = RC.player && RC.player.state;
    if (ps && ps.mode === 'driving' && ps.car && isOwnedEntry(ps.car.entry)) {
      currentOwned = ps.car.entry;
      return;
    }
    if (currentOwned) {
      if (ps && ps.mode === 'foot') persistOwned(currentOwned, RC.car && RC.car.state);
      currentOwned = null;
    }
  }

  /* The bought cars left standing, wherever that is now: [{ index, mesh }],
     index into STOCK, which is the same in every game */
  function parked() {
    var ps = RC.player && RC.player.state, list = [];
    if (!built || !ps) return list;
    STOCK.forEach(function (s, index) {
      var e = s.entry;
      if (!isOwnedEntry(e) || ps.car && ps.car.entry === e) return;
      var prop = (RC.player.props || []).find(function (p) { return p.entry === e; });
      var mesh = prop ? !prop.away && prop.mesh : s.mesh;
      if (mesh) list.push({ index: index, mesh: mesh, id: String(e.t) });
    });
    return list;
  }

  function meshAt(world, e) {
    if (!world || !e) return null;
    var kids = world.children;
    for (var i = 0; i < kids.length; i++) {
      var o = kids[i];
      if (Math.abs(o.position.x - e.x) < 0.75 &&
          Math.abs(o.position.z - e.z) < 0.75 && o.children.length) return o;
    }
    return null;
  }

  /* once: behind the loading screen, or on the first frame of a round begun
     before that got here */
  function build() {
    if (built) return true;
    var scene = RC.core && RC.core.scene;
    var world = scene && typeof scene.getObjectByName === 'function' ?
      scene.getObjectByName('world') : null;
    if (!world || typeof THREE === 'undefined') return false;
    world.add(RC.models.townDealer.forecourt(LOT, STOCK));
    /* world.init built and batched these roots from the registered
       entries. Link them for price boards and draw measurements. */
    for (var i = 0; i < STOCK.length; i++) {
      var s = STOCK[i];
      s.mesh = meshAt(world, s.entry);
    }
    /* Price boards face the road. */
    if (RC.models && RC.models.street &&
        typeof RC.models.street.signPost === 'function') {
      for (var b = 0; b < STOCK.length; b++) {
        /* an owned car has one too, hidden: a new game puts it back on sale */
        var board = RC.models.street.signPost(money(STOCK[b].price));
        board.position.set(STOCK[b].board[0], 0, STOCK[b].board[1]);
        board.rotation.y = Math.PI / 2;
        board.name = 'dealership-price-' + b;
        board.visible = !!STOCK[b].entry.forsale;
        world.add(board);
        STOCK[b].boardMesh = board;
      }
    }
    built = true;
    return true;
  }

  function playerPos() {
    var p = RC.player && RC.player.state;
    if (p && p.mode === 'foot' && p.pos) return { pos: p.pos, onFoot: true };
    var c = RC.car && RC.car.state;
    if (c && c.pos) {
      return { pos: c.pos, onFoot: false, speed: Math.abs(c.speed || 0) };
    }
    return null;
  }

  function wantedStars() {
    return RC.police && RC.police.state ? (RC.police.state.wanted || 0) : 0;
  }

  /* The nearest available car opens the lot UI and is the one on offer,
     also on the walk along the row: the cars stand closer than BUY_RADIUS.
     A radio choice then stays selected while the lot is open. */
  function nearestStock(pp) {
    var best = -1, bestD = BUY_RADIUS * BUY_RADIUS;
    for (var i = 0; i < STOCK.length; i++) {
      var s = STOCK[i];
      if (!s.entry || !s.entry.forsale || !s.mesh) continue;
      var dx = s.x - pp.pos.x, dz = s.z - pp.pos.z;
      var d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  function selectedStock(pp) {
    var nearest = nearestStock(pp);
    if (nearest === -1) { selected = -1; picked = false; return -1; }
    if (!picked || !STOCK[selected] || !STOCK[selected].entry.forsale) {
      selected = nearest;
    }
    return selected;
  }

  function isPhoneLike() {
    if (typeof window === 'undefined') return false;
    if (window.innerWidth < 761) return true;
    return (navigator.maxTouchPoints || 0) > 0;
  }

  /* Public hint for the HUD's phone Buy button and the hint line: null
     when the lot is out of reach, else the selected car, its price and
     why a buy would fail right now (reason null = can buy). */
  function hint() {
    if (!built) return null;
    var pp = playerPos();
    if (!pp) return null;
    var i = selectedStock(pp);
    if (i === -1) return null;
    var s = STOCK[i];
    var reason = null;
    if (wantedStars() > 0) reason = 'no buying with wanted stars';
    else if (!pp.onFoot && pp.speed * 3.6 >= STOP_KMH) reason = 'stop the car to buy';
    else if (RC.save && typeof RC.save.wallet === 'function' &&
             RC.save.wallet() < s.price) {
      reason = 'wallet ' + money(RC.save.wallet()) + ', need ' + money(s.price);
    }
    return { index: i, name: s.name, price: s.price, reason: reason,
      phone: isPhoneLike() };
  }

  function hintText(h) {
    if (h.reason) return h.name + ' ' + money(h.price) + ' - ' + h.reason;
    return h.name + ' ' + money(h.price) + ' - ' +
      (h.phone ? 'tap Buy' : 'press E to buy');
  }

  function ensureHintEl() {
    if (typeof document === 'undefined' || !document.body) return;
    if (hintEl && hintEl.parentNode) return;
    hintEl = document.createElement('div');
    hintEl.className = 'shop-msg dealership-msg';
    document.body.appendChild(hintEl);
  }

  function ensureChoiceEl() {
    if (typeof document === 'undefined' || !document.body) return;
    if (choiceEl && choiceEl.parentNode) return;
    choiceEl = document.createElement('div');
    choiceEl.id = 'dealership-choice';
    choiceEl.className = 'dealership-choice';
    var title = document.createElement('div');
    title.className = 'dealership-choice-title';
    title.textContent = 'Choose a car';
    choiceEl.appendChild(title);
    for (var i = 0; i < STOCK.length; i++) {
      (function (index) {
        var s = STOCK[index];
        var label = document.createElement('label');
        label.className = 'dealership-choice-row';
        var input = document.createElement('input');
        input.type = 'radio'; input.name = 'dealership-model';
        input.id = 'dealership-model-' + s.id; input.value = index;
        input.addEventListener('change', function () {
          if (input.checked) { selected = index; picked = true; }
        });
        var text = document.createElement('span');
        text.textContent = s.name + ' — ' + money(s.price);
        label.appendChild(input); label.appendChild(text);
        choiceEl.appendChild(label);
        s.choiceInput = input; s.choiceLabel = label;
      })(i);
    }
    document.body.appendChild(choiceEl);
  }

  function renderChoice(h) {
    if (h) ensureChoiceEl();
    if (typeof document !== 'undefined' && document.body) {
      if (h) document.body.classList.add('dealership-open');
      else document.body.classList.remove('dealership-open');
    }
    for (var i = 0; i < STOCK.length; i++) {
      var s = STOCK[i];
      var available = !!(s.entry && s.entry.forsale);
      if (s.boardMesh) s.boardMesh.visible = available;
      if (s.choiceLabel) s.choiceLabel.style.display = available ? '' : 'none';
      if (s.choiceInput) {
        s.choiceInput.disabled = !available;
        s.choiceInput.checked = available && i === selected;
      }
    }
    if (choiceEl) choiceEl.style.display = h ? '' : 'none';
    /* a short screen cannot show every row: bring a new choice into view,
       once, so that the list can still be scrolled by hand */
    var row = h && STOCK[h.index].choiceLabel;
    if (row && h.index !== scrolledTo) {
      choiceEl.scrollTop = Math.max(0,
        row.offsetTop + row.offsetHeight - choiceEl.clientHeight + 8);
    }
    scrolledTo = h ? h.index : -1;
  }

  /* attempt result: shows over the hint line for TOAST_MS, then the
     hint line returns (update() re-renders every frame) */
  function toast(msg) {
    toastText = msg;
    toastUntil = Date.now() + TOAST_MS;
  }

  function tryBuy() {
    var pp = playerPos();
    if (!pp) return false;
    var i = selectedStock(pp);
    if (i === -1) return false;      /* E elsewhere: stay silent */
    var s = STOCK[i];
    if (wantedStars() > 0) {
      toast('No buying with wanted stars');
      return false;
    }
    if (!pp.onFoot && pp.speed * 3.6 >= STOP_KMH) {
      toast('Stop the car to buy');
      return false;
    }
    if (!RC.save || typeof RC.save.spendWallet !== 'function') return false;
    if (typeof RC.save.wallet === 'function' && RC.save.wallet() < s.price) {
      toast('Need ' + money(s.price) + ' — wallet ' + money(RC.save.wallet()));
      return false;
    }
    if (!RC.save.spendWallet(s.price)) return false;
    var entry = s.entry;
    entry.forsale = false; entry.owned = true;
    persistOwned(entry, null);
    selected = -1; picked = false;
    toast('Bought ' + s.name + ' ' + money(s.price) + ' — ' +
      (isPhoneLike() ? 'tap Enter' : 'press F') + ' near the car');
    if (RC.audio && typeof RC.audio.click === 'function') {
      try { RC.audio.click(); } catch (e) { /* a broken sound never blocks */ }
    }
    return true;
  }

  function update() {
    if (!built && !build()) return;
    trackOwned();
    var keys = (RC.data && RC.data.inputMap && RC.data.inputMap.keys) || {};
    interactCode = (keys.interact && keys.interact[0]) || 'KeyE';
    var input = RC.core && RC.core.input;
    var down = !!(input && input.keys && input.keys[interactCode]);
    if (down && !prevInteract) tryBuy();
    prevInteract = down;
    /* hint line / toast result, re-rendered every frame */
    var h = hint();
    renderChoice(h);
    var now = Date.now();
    var show = now < toastUntil ? toastText : (h ? hintText(h) : null);
    if (show === null) {
      if (hintEl) hintEl.style.display = 'none';
    } else {
      ensureHintEl();
      if (hintEl) {
        if (hintEl.textContent !== show) hintEl.textContent = show;
        hintEl.style.display = '';
      }
    }
  }

  return {
    init: init,
    clearStart: clearStart,
    build: build,
    update: update,
    hint: hint,
    parked: parked,
    repainted: repainted,
    money: money,
    stock: STOCK
  };
})()