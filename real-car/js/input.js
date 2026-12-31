/* Real Car — js/input.js: which controls are on screen. The occasional
   commands wait behind one More button, and the touch controls step aside
   while he plays with the keyboard. Where they stand is in css/style.css
   (body.touch-ui, body.more-open, body.keys-play). */
(function () {
  'use strict';
  var KEYS = /^(Arrow|Key[WASDFR]$|Space$|Shift)/;
  var body = document.body, more = null, menu = null;

  function open(on) {
    body.classList.toggle('more-open', on);
    more.setAttribute('aria-expanded', String(on));
  }

  /* the same rule the touch controls themselves follow (player.js) */
  function touchUi() {
    body.classList.toggle('touch-ui', window.innerWidth < 761 ||
      (navigator.maxTouchPoints || 0) > 0 || window.matchMedia('(pointer: coarse)').matches);
  }

  /* Two presses of Horn close together work the siren and lights of a car
     that has them; car.js then keeps the second press silent. One press,
     long or short, is the horn. */
  var TWICE_MS = 350;
  var last = null, told = false;

  function driven() {
    var p = window.RC && RC.player && RC.player.state;
    return p && p.mode === 'driving' && p.car && p.car.mesh || null;
  }

  function forget() { last = null; }

  function hornPress() {
    var car = driven(), now = performance.now();
    if (!car || RC.app.getState() !== 'play') return forget();
    if (last && last.car === car && now - last.at <= TWICE_MS) {
      forget();
      if (RC.police.togglePlayerSiren()) RC.hornTaken = true;
    } else last = { car: car, at: now };
  }

  /* said once, the first time he sits in an emergency vehicle */
  function hint() {
    var car = driven();
    if (told || !car || !(car.userData.lightbar || car.userData.beacons) || RC.app.getState() !== 'play') return;
    told = true;
    var line = document.createElement('div');
    line.className = 'shop-msg';
    line.setAttribute('role', 'status');
    line.textContent = body.classList.contains('touch-ui') && !body.classList.contains('keys-play') ?
      'Siren: More, then Horn twice' : 'Press H twice for the siren';
    document.body.appendChild(line);
    setTimeout(function () { line.remove(); }, 4000);
  }

  window.addEventListener('keydown', function (e) {
    var keys = window.RC && RC.data && RC.data.inputMap && RC.data.inputMap.keys.horn;
    if (keys && keys.indexOf(e.code) !== -1 && !e.repeat &&
        !/INPUT|TEXTAREA/.test(e.target.tagName)) hornPress();
  });
  window.addEventListener('blur', forget);
  document.addEventListener('visibilitychange', forget);

  /* fingers, not clicks: a second finger on a held button is not a press */
  function watchHorn(horn) {
    var fingers = new Set();
    horn.addEventListener('pointerdown', function (e) {
      if (!fingers.size) hornPress();
      fingers.add(e.pointerId);
    });
    function lift(e) { fingers.delete(e.pointerId); }
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (type) {
      horn.addEventListener(type, lift);
    });
    window.addEventListener('blur', function () { fingers.clear(); });
  }

  /* the HUD is built after the page has loaded its scripts */
  function mount() {
    menu = document.querySelector('.hud-buttons');
    var horn = document.getElementById('btn-horn');
    var reload = document.getElementById('btn-reload');
    if (!menu || !horn || !reload) return void requestAnimationFrame(mount);
    menu.id = 'more-menu';
    menu.appendChild(horn);
    watchHorn(horn);
    /* driving, Reload waits behind More; on foot the same button is Kick or
       Reload among the combat buttons, where it came from */
    var strip = reload.parentNode, after = reload.nextSibling;
    (function share() {
      var p = window.RC && RC.player && RC.player.state;
      if (p && p.mode === 'foot') {
        if (reload.parentNode === menu) strip.insertBefore(reload, after);
      } else if (reload.parentNode !== menu) menu.appendChild(reload);
      hint();
      requestAnimationFrame(share);
    })();
    more = document.createElement('button');
    more.id = 'btn-more';
    more.type = 'button';
    more.textContent = 'More';
    more.setAttribute('aria-controls', 'more-menu');
    menu.parentNode.insertBefore(more, menu);
    open(false);
    more.addEventListener('click', function () {
      more.blur();
      open(!body.classList.contains('more-open'));
    });
    /* a tap anywhere else puts it away; horn and reload stay for another */
    document.addEventListener('pointerdown', function (e) {
      if (e.target !== more && !menu.contains(e.target)) open(false);
    }, true);
    menu.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (b && b !== horn && b !== reload) open(false);
    });
  }

  window.addEventListener('keydown', function (e) {
    if (e.code === 'Escape' && more) open(false);
    if (KEYS.test(e.code) && !/INPUT|TEXTAREA/.test(e.target.tagName)) body.classList.add('keys-play');
  });
  window.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'touch') body.classList.remove('keys-play');
  }, true);
  window.addEventListener('resize', touchUi);
  touchUi();
  mount();
})();
