/* Real Car — hud: dashboard, menus, minimap, save-aware Continue and touch controls.
   All of its DOM is created here, from JS.
   Minimap: world x/z project linearly onto the canvas (one uniform
   scale, centered on the graph bounds). Road strokes are sized from
   each road's real width (RC.roads.widths) times that scale, floored
   and capped so every class stays visible — fixed pixel widths used
   to draw every road ~30-40 m wide on screen, which merged the city
   grid into a gray slab with the blocks lost inside it and blobbed
   the ramp interchanges into diamonds on the highway instead of
   reading as connections. Ramp edges draw as the same circular arcs
   the road meshes use (userData.arc), not straight chords, so the
   player arrow stays on the drawn road through the interchange.
   Ammo readout: live magazine/reserve from the weapons module's
   documented RC.weapons.ammoState(), shown in the dash readout only
   while a weapon is equipped; hidden when the module is not loaded
   or nothing is equipped — no stand-in numbers.
   Phone action buttons + cash readout: RELOAD and BUY AMMO sit on the
   left edge in the phone layout only and drive RC.core.input.keys for
   the reload/interact codes — the same state the keyboard keys drive,
   so the weapons module's edge-polled actions fire identically; visible
   when armed / in shop range. The cash readout shows the save module's
   wallet in the dash readout, phone layout only, so desktop stays
   unchanged. */
window.RC = window.RC || {};
RC.hud = (function () {
  'use strict';

  var root = null;
  var speedEl = null;
  var gearEl = null;
  var starEls = [];
  var objectiveEl = null;
  var muteBtn = null;
  var pauseMuteBtn = null;
  var speedArc = null;
  var speedGauge = null;
  var gaugeMaxKmh = 220;
  var mapCanvas = null;
  var mapContext = null;
  var lastMapDraw = 0;
  var lastObjective = '';
  var controlsEl = null;
  var phoneSection = null;
  var computerSection = null;
  var pauseEl = null;
  var bustedEl = null;
  var resumeState = null;
  var bodyObserver = null;
  var stateObserver = null;
  var initRequested = false;
  var inputMapLoading = false;
  var controlsOffered = false;
  var firstRunControls = false;
  var ammoEl = null;
  var ammoLabelEl = null;
  var ammoValueEl = null;
  var lastAmmo = '';
  var moneyValueEl = null;
  var lastMoney = '';
  var reloadBtn = null;
  var buyBtn = null;
  var interactOwner = null;   /* what owns the interact key this frame */
  var buyAmmoPrice = 50;   /* ammo price, kept so the label can be restored */
  var actionKeys = {};
  var actionFrame = 0;
  var coarseQuery = null;
  var arcCache = null;
  var shopMsgEl = null;
  var lootEl = null, lootValueEl = null;
  var handbrakeLabelEl = null;
  var lastOnFoot = false;
  var lastCockpit = false;
  var reticleEl = null;
  var lastAiming = false;
  var stickEl = null;
  var stickKnob = null;
  var stickPointer = null;
  var shopMsgTimer = null;
  var interactCode = 'KeyE';
  var prevInteractDown = false;
  var lastShopSig = null;
  var lastPlaceKey = '';
  var lastPillKey = '';
  var pillBottomCache = 0;
  var cardSuppressed = false;   /* a story card vetoed a HUD raise */
  var eraseConfirmEl = null;
  var eraseConfirmOpen = false;
  var eraseBypass = false;
  var eraseOpenedAt = 0;

  function el(tag, className, text) {
    var e = document.createElement(tag);
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  }

  function svgEl(tag, attrs) {
    var ns = 'http://www.w3.org/2000/svg';
    var e = document.createElementNS(ns, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  function starSvg() {
    var svg = svgEl('svg', { viewBox: '0 0 24 24', 'class': 'star' });
    svg.appendChild(
      svgEl('polygon', {
        points: '12,2.5 14.9,8.6 21.5,9.3 16.6,13.8 18,20.5 12,17.2 6,20.5 7.4,13.8 2.5,9.3 9.1,8.6'
      })
    );
    return svg;
  }

  function triangleSvg(dir) {
    var svg = svgEl('svg', { viewBox: '0 0 24 24', 'class': 'tri' });
    svg.appendChild(
      svgEl('polygon', { points: dir < 0 ? '15,4 15,20 5,12' : '9,4 9,20 19,12' })
    );
    return svg;
  }

  var releaseButtons = [];
  function holdButton(id, content, onDown, onUp, className, rectName) {
    var b = el('button', 'ctrl ' + (className || ''));
    b.id = id;
    b.type = 'button';
    if (typeof content === 'string') b.textContent = content;
    else if (content) b.appendChild(content);
    /* Two fingers can share a pedal. Only the last release lets it go. */
    var pointers = new Set();
    function down(e) {
      e.preventDefault();
      pointers.add(e.pointerId);
      b.classList.add('held');
      if (b.setPointerCapture && typeof e.pointerId !== 'undefined') {
        try {
          b.setPointerCapture(e.pointerId);
        } catch (err) { /* ignore */ }
      }
      if (pointers.size === 1) onDown();
    }
    function up(e) {
      if (!pointers.size) return;
      if (e && (!pointers.delete(e.pointerId) || pointers.size)) return;
      pointers.clear();
      b.classList.remove('held');
      onUp();
    }
    releaseButtons.push(up);
    b.addEventListener('pointerdown', down);
    /* Capture can fail when the viewport changes during a press. */
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    b.addEventListener('lostpointercapture', up);
    if (rectName) placeFromInputMap(b, rectName);
    return b;
  }

  function button(id, text, className, handler, rectName) {
    var b = el('button', className, text);
    b.id = id;
    b.type = 'button';
    b.addEventListener('click', function () {
      RC.audio.init();
      RC.audio.click();
      handler();
    });
    if (rectName) placeFromInputMap(b, rectName);
    return b;
  }

  function loadInputMap() {
    if (RC.data && RC.data.inputMap) return true;
    if (!inputMapLoading) {
      /* The shell can add data scripts later; until then, load the real map. */
      inputMapLoading = true;
      var script = el('script');
      script.src = 'js/data/inputMap.js';
      script.onload = function () {
        inputMapLoading = false;
        if (initRequested && RC.data && RC.data.inputMap) init();
      };
      document.body.appendChild(script);
    }
    return false;
  }

  function placeFromInputMap(b, name) {
    var rect = RC.data.inputMap.touch[name];
    b.classList.add('input-rect');
    b.setAttribute('data-input-rect', name);
    b.style.setProperty('--rect-x', (rect.x * 100) + '%');
    b.style.setProperty('--rect-y', (rect.y * 100) + '%');
    b.style.setProperty('--rect-w', (rect.w * 100) + '%');
    b.style.setProperty('--rect-h', (rect.h * 100) + '%');
    return b;
  }

  /* Phone cockpit view: the 3D wheel and dials own the middle of the
     bottom half, so the four pedals sit in one row at the bottom edge,
     under the dials (y 91.5-98.5%), where thumbs reach them; only the
     lower spoke ends and the distance counter sit behind them. Chase
     view keeps the inputMap rects; on foot the pedals hide and the
     movement stick takes over (style.css body.on-foot). */
  var COCKPIT_RECTS = {
    steeringLeft: { x: 0.02, y: 0.915, w: 0.21, h: 0.07 },
    steeringRight: { x: 0.25, y: 0.915, w: 0.21, h: 0.07 },
    brake: { x: 0.54, y: 0.915, w: 0.21, h: 0.07 },
    gas: { x: 0.77, y: 0.915, w: 0.21, h: 0.07 }
  };
  var PEDAL_IDS = {
    steeringLeft: 'btn-left',
    steeringRight: 'btn-right',
    brake: 'btn-brake',
    gas: 'btn-gas'
  };

  /* On-foot movement stick (phone): outside a car one thumbstick
     replaces the four pedals. Dragging it sets the same
     RC.core.input.touch flags the pedals drove, so player.js walking
     is unchanged; style.css shows the stick and hides the pedals only
     while body.on-foot, and the mode toggle in update() swaps them. */

  function stickFlags(dx, dy, rad) {
    var t = RC.core && RC.core.input && RC.core.input.touch;
    if (!t) return;
    /* x right, y up, length 0..1 (the knob travels 0.6 of the radius);
       player.js walks where the stick points, seen from the camera */
    var x = dx / (rad * 0.6), y = -dy / (rad * 0.6);
    var len = Math.sqrt(x * x + y * y);
    t.stick = len < 0.2 ? null : { x: x / len, y: y / len, len: Math.min(1, len) };
  }

  function stickReset() {
    stickPointer = null;
    if (stickKnob) stickKnob.style.transform = '';
    if (stickEl) stickEl.classList.remove('held');
    stickFlags(0, 0, 1);
  }

  function stickMove(e) {
    var r = stickEl.getBoundingClientRect();
    var dx = e.clientX - (r.left + r.width / 2);
    var dy = e.clientY - (r.top + r.height / 2);
    var rad = Math.min(r.width, r.height) / 2;
    var len = Math.sqrt(dx * dx + dy * dy);
    if (len > rad && len > 0) {
      dx = dx / len * rad;
      dy = dy / len * rad;
    }
    /* the knob (40% of the base) stays inside the circle: its center
       travels at most rad - knobRadius = 0.6 * rad */
    var klen = Math.sqrt(dx * dx + dy * dy);
    var kmax = rad * 0.6;
    if (klen > kmax) {
      dx = dx / klen * kmax;
      dy = dy / klen * kmax;
    }
    stickKnob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    stickFlags(dx, dy, rad);
  }

  function layoutStick() {
    if (!stickEl) return;
    var zone = (RC.data && RC.data.inputMap && RC.data.inputMap.touch &&
      RC.data.inputMap.touch.walkStick) || { x: 0.03, y: 0.78, w: 0.40, h: 0.20 };
    var zw = zone.w * window.innerWidth;
    var zh = zone.h * window.innerHeight;
    /* square side from the smaller axis, centered in the zone */
    var side = Math.max(Math.min(zw, zh), 104);   /* a thumb needs this in landscape */
    stickEl.style.left = (zone.x * window.innerWidth + (zw - side) / 2) + 'px';
    stickEl.style.top = Math.min(zone.y * window.innerHeight + (zh - side) / 2, window.innerHeight - side - 6) + 'px';
    stickEl.style.width = side + 'px';
    stickEl.style.height = side + 'px';
  }

  function buildWalkStick(container) {
    stickEl = el('div', 'ctrl walk-stick');
    stickEl.id = 'walk-stick';
    stickKnob = el('div', 'walk-stick-knob');
    stickEl.appendChild(stickKnob);
    stickEl.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      if (stickPointer !== null) return;
      stickPointer = e.pointerId;
      if (stickEl.setPointerCapture) {
        try { stickEl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      }
      stickEl.classList.add('held');
      stickMove(e);
    });
    stickEl.addEventListener('pointermove', function (e) {
      if (e.pointerId !== stickPointer) return;
      stickMove(e);
    });
    function up(e) {
      if (e.pointerId !== stickPointer) return;
      stickReset();
    }
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    stickEl.addEventListener('lostpointercapture', up);
    container.appendChild(stickEl);
    layoutStick();
    if (RC.core && typeof RC.core.onResize === 'function') {
      RC.core.onResize(layoutStick);
      RC.core.onResize(function () { if (lastCockpit) applyDashPlacement(true); });
    }
  }

  function applyDriveRects(onFoot, cockpit) {
    var touch = (RC.data && RC.data.inputMap && RC.data.inputMap.touch) || {};
    for (var name in PEDAL_IDS) {
      var b = document.getElementById(PEDAL_IDS[name]);
      if (!b) continue;
      var r = cockpit ? COCKPIT_RECTS[name] : touch[name];
      if (!r) continue;
      b.style.setProperty('--rect-x', (r.x * 100) + '%');
      b.style.setProperty('--rect-y', (r.y * 100) + '%');
      b.style.setProperty('--rect-w', (r.w * 100) + '%');
      b.style.setProperty('--rect-h', (r.h * 100) + '%');
    }
    applyDashPlacement(cockpit && !onFoot);
  }

  /* In phone cockpit view the DOM dash would sit over the 3D wheel and
     the left dial (the cockpit has its own dials). Upright it moves to
     the clear sky strip between the minimap and the right-hand column,
     centered in that gap rather than in the viewport middle - on a
     390px phone the viewport middle is under the map, which covered the
     speed dial. In short landscape the top band belongs to the mission
     pill, so the dash moves to the left strip below the Handbrake row
     and the pill centers in the map-to-column gap. style.css shrinks
     the dash in this view and it scales down further on narrower phones
     so it fits the strip; any other layout keeps its CSS place. */
  function applyDashPlacement(cockpit) {
    var dash = document.querySelector('.dash');
    if (!dash) return;
    var pill = document.getElementById('objective');
    if (cockpit) {
      var cam = document.getElementById('btn-camera');
      var mapRight = 0;      /* the satnav is bottom right, not in this strip */
      var colLeft = cam ? cam.getBoundingClientRect().left : window.innerWidth;
      if (window.matchMedia('(max-height: 500px)').matches) {
        /* Short landscape: the top band belongs to the mission pill (any
           text length) and the map, so the dash moves to the free strip
           on the left, between the Handbrake/Horn row and the pedals,
           clear of the 3D wheel and dials. The pill centers in the gap
           between the map and the button column instead of the viewport
           middle, which the widened map reaches into. */
        var hb = document.getElementById('btn-handbrake');
        var hbRect = hb ? hb.getBoundingClientRect() : null;
        var rowBottom = (hbRect && hbRect.height) ? hbRect.bottom :
          window.innerHeight * 0.58;
        dash.style.top = (rowBottom + 6) + 'px';
        dash.style.bottom = 'auto';
        dash.style.left = '8px';
        dash.style.transform = '';
        if (pill && colLeft > mapRight + 120) {
          pill.style.left = ((mapRight + colLeft) / 2) + 'px';
          pill.style.transform = 'translateX(-50%)';
          pill.style.maxWidth = (colLeft - mapRight - 8) + 'px';
        }
      } else {
        if (pill) {
          pill.style.left = '';
          pill.style.transform = '';
          pill.style.maxWidth = '';
        }
        var mid = colLeft > mapRight ?
          (mapRight + colLeft) / 2 : window.innerWidth / 2;
        /* Narrower phones leave a smaller strip; scale the dash down so
           it still fits between the map and the button column. */
        var gap = colLeft - mapRight;
        var wide = dash.offsetWidth;
        var fit = gap > 16 && wide > gap - 8 ? (gap - 8) / wide : 1;
        /* level with the map, so that all four rows end above the stars */
        dash.style.top = '4px';
        dash.style.bottom = 'auto';
        dash.style.left = mid + 'px';
        dash.style.transform = 'translateX(-50%)' +
          (fit < 1 ? ' scale(' + fit.toFixed(3) + ')' : '');
      }
    } else {
      dash.style.top = '';
      dash.style.bottom = '';
      dash.style.left = '';
      dash.style.transform = '';
      if (pill) {
        pill.style.left = '';
        pill.style.transform = '';
        pill.style.maxWidth = '';
      }
    }
  }

  function buildGauge(dash) {
    /* Full scale mirrors the cockpit dial: at least 220 km/h, because
       with both engine tiers the car tops out near 209 and the gauge is
       built before any purchase, so the derived value alone would pin
       the needle at top speed. */
    gaugeMaxKmh = 220;
    if (RC.data && RC.data.tuning && RC.data.tuning.car &&
        RC.data.tuning.car.maxSpeed) {
      gaugeMaxKmh = Math.max(220,
        Math.ceil(RC.data.tuning.car.maxSpeed * 3.6 / 20) * 20);
    }
    speedGauge = svgEl('svg', {
      viewBox: '-18 -8 196 196',
      'class': 'speedo',
      role: 'img',
      'aria-label': 'Speedometer, 0 kilometers per hour'
    });
    var arcPath = 'M 28 120 A 60 60 0 1 1 132 120';
    speedGauge.appendChild(svgEl('circle', {
      cx: 80, cy: 90, r: 96, 'class': 'speedo-face'
    }));
    var scale = svgEl('g', { 'class': 'speedo-scale' });
    speedGauge.appendChild(scale);
    scale.appendChild(svgEl('path', {
      d: arcPath,
      'class': 'speedo-arc-back',
      pathLength: '100'
    }));
    speedArc = svgEl('path', {
      d: arcPath,
      'class': 'speedo-arc',
      pathLength: '100',
      'stroke-dasharray': '100',
      'stroke-dashoffset': '100'
    });
    scale.appendChild(speedArc);

    /* Ticks every 20 km/h, long every 40 — the same marking step the
       cockpit dial face uses above 160 full scale. */
    var majorKmh = gaugeMaxKmh > 160 ? 40 : 20;
    for (var i = 0; i * (majorKmh / 2) <= gaugeMaxKmh; i++) {
      var degrees = -120 + (i * (majorKmh / 2) / gaugeMaxKmh) * 240;
      var angle = degrees * Math.PI / 180;
      var major = i % 2 === 0 || i * (majorKmh / 2) === gaugeMaxKmh;
      var inner = major ? 48 : 52;
      scale.appendChild(svgEl('line', {
        x1: 80 + Math.sin(angle) * inner,
        y1: 90 - Math.cos(angle) * inner,
        x2: 80 + Math.sin(angle) * 58,
        y2: 90 - Math.cos(angle) * 58,
        'class': major ? 'speedo-tick major' : 'speedo-tick'
      }));
    }
    /* Place numbers outside the arc, clear of the figures inside it. */
    for (var lv = 0; lv <= gaugeMaxKmh; lv += majorKmh / 2) {
      if (lv % majorKmh && lv !== gaugeMaxKmh) continue;
      var langle = (-120 + (lv / gaugeMaxKmh) * 240) * Math.PI / 180;
      var label = svgEl('text', {
        x: 80 + Math.sin(langle) * 77,
        y: 90 - Math.cos(langle) * 77,
        'class': 'speedo-text'
      });
      label.textContent = String(lv);
      scale.appendChild(label);
    }
    speedEl = svgEl('text', { x: 80, y: 77, 'class': 'speed' });
    speedEl.textContent = '0';
    speedGauge.appendChild(speedEl);
    var unit = svgEl('text', { x: 80, y: 100, 'class': 'unit' });
    unit.textContent = 'km/h';
    speedGauge.appendChild(unit);
    var gearRow = svgEl('text', { x: 80, y: 119, 'class': 'gear-main' });
    var gearName = svgEl('tspan', { 'class': 'gear-label' });
    gearName.textContent = 'GEAR ';
    gearEl = svgEl('tspan', { 'class': 'gear' });
    gearEl.textContent = 'N';
    gearRow.appendChild(gearName);
    gearRow.appendChild(gearEl);
    speedGauge.appendChild(gearRow);
    dash.appendChild(speedGauge);

    var readout = el('div', 'readout');
    var ammoBox = el('div', 'gear-box');
    ammoBox.style.display = 'none';
    ammoLabelEl = el('span', 'gear-label', 'Ammo');
    ammoBox.appendChild(ammoLabelEl);
    ammoValueEl = el('span', 'gear', '');
    ammoBox.appendChild(ammoValueEl);
    readout.appendChild(ammoBox);
    ammoEl = ammoBox;
    var moneyBox = el('div', 'gear-box');
    moneyBox.style.display = 'none';
    moneyBox.appendChild(el('span', 'gear-label', 'Cash'));
    moneyValueEl = el('span', 'gear', '');
    moneyValueEl.id = 'cash-value';
    moneyBox.appendChild(moneyValueEl);
    readout.appendChild(moneyBox);
    lootEl = el('div', 'gear-box');
    lootEl.style.display = 'none';
    lootEl.appendChild(el('span', 'gear-label', 'Loot'));
    lootValueEl = el('span', 'gear', '');
    lootEl.appendChild(lootValueEl);
    readout.appendChild(lootEl);
    dash.appendChild(readout);
  }

  function buildMinimap() {
    var panel = el('div', 'panel minimap');
    RC.satnavUI.bind(panel, clearInput);
    /* his signed X/Z pill rides above the round canvas, in the panel's flow */
    if (RC.satnavPosition) panel.appendChild(RC.satnavPosition.mount(panel));
    root.appendChild(panel);
    /* The 3D satnav module owns the panel when it is loaded and WebGL
       works; the 2D canvas below stays as the fallback. */
    if (RC.minimap3d && RC.minimap3d.build(panel)) return;
    mapCanvas = el('canvas', 'minimap-canvas');
    mapCanvas.width = 240;
    mapCanvas.height = 240;
    mapCanvas.setAttribute('role', 'img');
    mapCanvas.setAttribute('aria-label', 'Road minimap');
    panel.appendChild(mapCanvas);
    mapContext = mapCanvas.getContext('2d');
  }

  function controlRow(label, text) {
    var row = el('div', 'control-row');
    row.appendChild(el('span', 'control-name', label));
    row.appendChild(el('span', 'control-desc', text));
    return row;
  }

  function flyingRows(section, touch) {
    if (!RC.flightGuide) return;
    RC.flightGuide.rows(touch).forEach(function (row) { section.appendChild(controlRow(row[0], row[1])); });
  }

  function buildControls() {
    controlsEl = el('div', 'overlay controls-overlay');
    controlsEl.id = 'controls-overlay';
    controlsEl.style.display = 'none';
    var box = el('div', 'menu-box controls-box');
    box.appendChild(el('h1', 'title', 'Controls'));
    /* The sections scroll between the fixed title and the fixed Back
       footer, so no row ever hides under the Back button. */
    var scroll = el('div', 'controls-scroll');
    box.appendChild(scroll);

    phoneSection = el('section', 'controls-section');
    phoneSection.appendChild(el('h2', '', 'Phone'));
    phoneSection.appendChild(controlRow('Navigation', 'Tap the map to enlarge it, then Plan a trip'));
    phoneSection.appendChild(controlRow('Steer', 'Left and Right buttons'));
    phoneSection.appendChild(controlRow('On foot', 'Move the stick. Push it right out, or hold Run, to run'));
    phoneSection.appendChild(controlRow('Drive', 'Gas pedal'));
    phoneSection.appendChild(controlRow('Brake / reverse', 'Brake pedal'));
    phoneSection.appendChild(controlRow('Handbrake', 'Hold the Handbrake button'));
    phoneSection.appendChild(controlRow('Horn', 'Horn button'));
    phoneSection.appendChild(controlRow('Get in / out', 'Enter / Exit button. Moving: tap Exit to jump out, hold it to stop and step out'));
    phoneSection.appendChild(controlRow('Camera', 'Camera button: cockpit or chase'));
    phoneSection.appendChild(controlRow('Look around', 'Drag the road view to look around, pinch to zoom near or far'));
    phoneSection.appendChild(controlRow('Players', 'Pause, then Multiplayer, then Players, in a shared game'));
    phoneSection.appendChild(controlRow('Pause', 'Pause button'));
    phoneSection.appendChild(controlRow('Weapon', 'Tap the weapon button on foot to switch, hold it for the wheel. Walk onto a weapon to take it: launcher, grenades and TNT by the road where you start (orange mark on the map), shotgun by the corner shop, SMG by the park, scoped rifle by the blue house. Hold Fire for the SMG'));
    phoneSection.appendChild(controlRow('Crouch', 'Tap to toggle. Aim to peek over cover'));
    phoneSection.appendChild(controlRow('Fists', 'Punch or Kick. Tap Guard to toggle'));
    phoneSection.appendChild(controlRow('Fire', 'Fire button: on foot, and from the car while aiming'));
    phoneSection.appendChild(controlRow('Aim', 'Aim button: tap on foot; driving, hold to lean out and shoot, tap to switch gun'));
    phoneSection.appendChild(controlRow('Reload', 'Reload button when armed'));
    phoneSection.appendChild(controlRow('Buy ammo', 'Buy button at the counter in the corner shop'));
    phoneSection.appendChild(controlRow('Steal', 'Take button, inside a house'));
    flyingRows(phoneSection, true);
    scroll.appendChild(phoneSection);

    computerSection = el('section', 'controls-section');
    computerSection.appendChild(el('h2', '', 'Computer'));
    computerSection.appendChild(controlRow('Navigation', 'N, or click the map to enlarge it'));
    computerSection.appendChild(controlRow('Drive', 'W or Up arrow'));
    computerSection.appendChild(controlRow('Steer', 'A / D or Left / Right arrow'));
    computerSection.appendChild(controlRow('On foot', 'W A S D or arrows to walk. Hold Shift to run'));
    computerSection.appendChild(controlRow('Brake / reverse', 'S or Down arrow'));
    computerSection.appendChild(controlRow('Handbrake', 'Hold Space (or Shift)'));
    computerSection.appendChild(controlRow('Horn', 'H'));
    computerSection.appendChild(controlRow('Get in / out', 'F. Moving: tap to jump out, hold to stop and step out'));
    computerSection.appendChild(controlRow('Camera', 'Z in a vehicle: cockpit or chase'));
    computerSection.appendChild(controlRow('View distance', 'V for near or far, the wheel or a pinch between'));
    computerSection.appendChild(controlRow('Look around', 'Mouse on foot and driving, or drag'));
    computerSection.appendChild(controlRow('Players', 'Hold Tab, in a shared game'));
    computerSection.appendChild(controlRow('Pause', 'Esc'));
    computerSection.appendChild(controlRow('Crouch', 'C on foot · aim to peek over cover'));
    computerSection.appendChild(controlRow('Weapon', '1 Fists · 2 Pistol · 3 Launcher · 4 Grenade · 5 TNT · 6 Shotgun · 7 SMG · 8 Rifle on foot. Walk onto a weapon to take it: launcher, grenades and TNT by the road where you start (orange mark on the map), shotgun by the corner shop, SMG by the park, scoped rifle by the blue house. Hold fire for the SMG; aim the rifle to use its scope'));
    computerSection.appendChild(controlRow('Weapon wheel', 'Hold Q, move the mouse to one and let go. Driving: Q switches pistol and SMG. Middle or Esc: no change'));
    computerSection.appendChild(controlRow('Punch / fire', 'Left click fires, on foot and from the car while aiming. Space on foot'));
    computerSection.appendChild(controlRow('Guard', 'Hold right mouse with fists'));
    computerSection.appendChild(controlRow('Aim', 'Hold right mouse: on foot to aim, driving to lean out of the window'));
    computerSection.appendChild(controlRow('Kick / reload', 'R with fists / pistol'));
    computerSection.appendChild(controlRow('Buy ammo', 'E at the counter in the corner shop'));
    computerSection.appendChild(controlRow('Steal', 'E, inside a house'));
    computerSection.appendChild(el('p', 'help', 'On foot you walk the way you press. Click the view to look around with the mouse; ' +
      'Esc gives the mouse back. ' +
      'Driving, the view goes all the way round the car and comes back behind it after a moment. ' +
      'With a pistol or SMG, hold the right mouse button to lean out and aim, left click fires, Q changes the gun.'));
    flyingRows(computerSection, false);
    scroll.appendChild(computerSection);

    /* says that rows are still to come, and takes him there */
    var more = button('btn-controls-more', 'More below \u25BC', 'controls-more', function () {
      scroll.scrollTop += scroll.clientHeight * 0.8;
    });
    box.appendChild(more);
    showMore = function () {
      var rest = scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop;
      more.style.visibility = rest > 4 ? 'visible' : 'hidden';
    };
    scroll.addEventListener('scroll', showMore);
    window.addEventListener('resize', showMore);
    /* core.js keeps the arrows from the page, so scroll by hand */
    window.addEventListener('keydown', function (e) {
      if (controlsEl.style.display === 'none') return;
      var page = scroll.clientHeight * 0.8;
      var by = { ArrowDown: 48, ArrowUp: -48, PageDown: page, PageUp: -page,
        End: scroll.scrollHeight, Home: -scroll.scrollHeight }[e.code];
      if (!by) return;
      e.preventDefault();
      scroll.scrollTop += by;
    });
    box.appendChild(button('btn-controls-back', 'Back', 'big-btn', closeControls));
    controlsEl.appendChild(box);
    document.body.appendChild(controlsEl);
    syncDeviceSections();
  }

  function buildPause() {
    pauseEl = el('div', 'overlay pause-overlay');
    pauseEl.id = 'pause-menu';
    pauseEl.style.display = 'none';
    var box = el('div', 'menu-box');
    box.appendChild(el('h1', 'title', 'Paused'));
    box.appendChild(button('btn-resume', 'Resume', 'big-btn', closePause));
    box.appendChild(button('btn-pause-controls', 'Controls', 'big-btn secondary', openControls));
    box.appendChild(button('btn-restart', 'Restart', 'big-btn secondary', function () {
      /* Restart means the active quest when there is one: missions
         resets its own progress and play continues. Only a round with
         no quest falls back to a full restart. */
      if (RC.missions && RC.missions.restartActive && RC.missions.restartActive()) {
        closePause();
        return;
      }
      hidePause();
      RC.app.startRound();
    }));
    pauseMuteBtn = button('btn-pause-mute', 'Mute', 'big-btn secondary', function () {
      RC.app.toggleMute();
    });
    box.appendChild(pauseMuteBtn);
    pauseEl.appendChild(box);
    document.body.appendChild(pauseEl);
  }

  /* New game erases progress: save.js resets on the #btn-new click in the
     document capture phase. This confirm intercepts that click one phase
     earlier - window capture always runs before document capture - when
     progress exists, so a misclick cannot erase a rich save. Cancel stops
     the click dead (no reset, no round); Erase re-dispatches it under a
     bypass flag, and save.js's reset plus app.js's New game handler run
     exactly as a real click would. Fresh and settings-only saves pass
     through untouched, and Continue is never intercepted. */
  function hasEraseProgress() {
    if (!RC.save || typeof RC.save.load !== 'function') return false;
    var s = RC.save, d = s.load(), def = s.defaults, g = d.garage;
    /* progress only: a finished round, wallet moved,
       quests, owned cars, upgrades, intro seen. Settings (muted,
       showFPS, cameraMode) are kept by the reset and never guard it. */
    return d.roundsCompleted > 0 ||
      d.wallet !== def.wallet ||
      Object.keys(d.quests).length > 0 ||
      d.ownedCars.length > 0 ||
      Object.keys(d.carParts).length > 0 ||
      d.introSeen === true ||
      !!(g && (g.damage > 0 || g.engine > 0 || g.handling > 0 || !!g.plate));
  }

  function closeEraseConfirm() {
    eraseConfirmOpen = false;
    eraseConfirmEl.style.display = 'none';
    var menu = document.getElementById('menu');
    if (menu) menu.inert = false;
    var b = document.getElementById('btn-new');
    if (b) b.focus();
  }

  function buildEraseConfirm() {
    eraseConfirmEl = el('div', 'overlay erase-confirm-overlay');
    eraseConfirmEl.id = 'erase-confirm';
    eraseConfirmEl.style.display = 'none';
    eraseConfirmEl.style.zIndex = '50';   /* above menu (20) and pause (40) */
    var box = el('div', 'menu-box');
    box.appendChild(el('h1', 'title', 'Erase save and start over?'));
    box.appendChild(el('p', 'subtitle', 'Wallet, cars, quests and upgrades will be erased. Sound, FPS and view settings are kept.'));
    box.appendChild(button('btn-erase-confirm', 'Erase and start over', 'big-btn', function () {
      /* a double tap on New game lands here on a phone */
      if (performance.now() - eraseOpenedAt < 600) return;
      closeEraseConfirm();
      /* re-dispatch so save.js's capture reset and app.js's handler run
         exactly as a real New game click would */
      eraseBypass = true;
      var b = document.getElementById('btn-new');
      if (b) b.click();
      eraseBypass = false;
    }));
    box.appendChild(button('btn-erase-cancel', 'Cancel', 'big-btn secondary', function () {
      closeEraseConfirm();
    }));
    eraseConfirmEl.appendChild(box);
    document.body.appendChild(eraseConfirmEl);
  }

  function interceptNewGameClick(e) {
    if (eraseBypass) return;               /* the confirm's own re-dispatch */
    if (!e || !e.target || e.target.id !== 'btn-new') return;
    if (eraseConfirmOpen) {                 /* already asking: swallow extra clicks */
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    if (!hasEraseProgress()) return;        /* fresh or settings-only: pass through */
    e.stopPropagation();                    /* before save.js's document capture */
    e.preventDefault();
    eraseConfirmOpen = true;
    eraseOpenedAt = performance.now();
    if (!eraseConfirmEl) buildEraseConfirm();
    eraseConfirmEl.style.display = 'flex';
    /* the keyboard belongs to the question, and Enter means Cancel */
    var menu = document.getElementById('menu');
    if (menu) menu.inert = true;
    document.getElementById('btn-erase-cancel').focus();
  }

  function buildBusted() {
    bustedEl = el('div', 'overlay busted-overlay');
    bustedEl.id = 'busted-screen';
    bustedEl.style.display = 'none';
    var box = el('div', 'menu-box');
    box.appendChild(el('h1', 'title', 'Busted'));
    var fine = RC.data && RC.data.police &&
      typeof RC.data.police.bustedFine === 'number' ? RC.data.police.bustedFine : 100;
    box.appendChild(el('p', 'subtitle', 'Fine: $' + fine + '. You respawn nearby.'));
    var respawn = el('button', 'big-btn', 'Respawn');
    respawn.id = 'btn-respawn';
    respawn.type = 'button';
    respawn.addEventListener('click', function () {
      if (RC.audio) {
        RC.audio.init();
        RC.audio.click();
      }
      if (RC.police && typeof RC.police.respawn === 'function') RC.police.respawn();
    });
    box.appendChild(respawn);
    bustedEl.appendChild(box);
    document.body.appendChild(bustedEl);
  }

  function showBusted(dead) {
    if (!bustedEl) buildBusted();
    bustedEl.classList.toggle('death', !!dead);
    bustedEl.querySelector('.title').textContent = dead ? 'You died' : 'Busted';
    bustedEl.querySelector('.subtitle').hidden = !!dead;
    bustedEl.style.display = 'flex';
  }

  function hideBusted() {
    if (bustedEl) bustedEl.style.display = 'none';
  }

  var showMore = null;

  function syncDeviceSections() {
    if (!phoneSection || !computerSection) return;
    var phone = window.innerWidth < 761 ||
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
      (navigator.maxTouchPoints || 0) > 0;
    phoneSection.style.order = phone ? '0' : '1';
    computerSection.style.order = phone ? '1' : '0';
  }

  function openControls() {
    if (!controlsEl) return;
    syncDeviceSections();
    controlsEl.style.display = 'flex';
    document.body.classList.add('controls-open');
    controlsEl.querySelector('.controls-scroll').scrollTop = 0;
    showMore();
  }

  function closeControls() {
    if (controlsEl) controlsEl.style.display = 'none';
    document.body.classList.remove('controls-open');
    firstRunControls = false;
    RC.save.markControlsSeen();
  }

  function releaseTouches() {
    releaseButtons.forEach(function (release) { release(); });
    /* Discard even short taps still waiting for their one update frame. */
    for (var code in actionKeys) RC.core.input.keys[code] = false;
    actionKeys = {};
    stickReset();
    if (RC.camera) RC.camera.cancelDrag();
  }

  function clearMovement() {
    if (!RC.core || !RC.core.input) return;
    RC.core.input.keys = {};
    releaseTouches();
  }

  function clearInput() {
    clearMovement();
    if (RC.weapons) RC.weapons.cancelFire();
  }

  function hidePause() {
    if (pauseEl) pauseEl.style.display = 'none';
    resumeState = null;
  }

  function openPause() {
    var state = RC.app.getState();
    if (state === 'pause') {
      closePause();
      return;
    }
    if (state !== 'play' && state !== 'intro') return;
    /* one menu at a time: the first-run card would show through */
    if (controlsEl && controlsEl.style.display !== 'none') closeControls();
    resumeState = state;
    clearMovement();  /* setState clears weapon actions, retaining held aim */
    RC.app.setState('pause');
    RC.audio.engine(0);
    setMuted(RC.audio.isMuted());
    pauseEl.style.display = 'flex';
  }

  function closePause() {
    var next = resumeState || 'play';
    hidePause();
    if (RC.app.getState() === 'pause') RC.app.setState(next);
  }

  function togglePause() {
    var card = controlsEl && controlsEl.style.display !== 'none';
    /* Escape over the list goes back to Paused, not out to the road */
    if (RC.app.getState() === 'pause' && card) closeControls();
    else if (RC.app.getState() === 'pause') closePause();
    else openPause();
  }

  function syncPauseState() {
    if (RC.app.getState() !== 'pause' && pauseEl && pauseEl.style.display !== 'none') {
      hidePause();
    }
  }

  function syncContinue() {
    var continueBtn = document.getElementById('btn-continue');
    if (!continueBtn) return;
    var available = RC.save.hasProgress ? RC.save.hasProgress() :
      (RC.save.load().roundsCompleted > 0 || RC.save.load().introSeen);
    var display = available ? 'block' : 'none';
    if (continueBtn.style.display !== display) continueBtn.style.display = display;
  }

  function observeState() {
    if (typeof MutationObserver === 'undefined') return;
    if (stateObserver) stateObserver.disconnect();
    stateObserver = new MutationObserver(function () {
      syncContinue();
      syncPauseState();
      if (RC.app.getState() === 'passed') enhancePassed();
    });
    ['menu', 'passed', 'btn-continue'].forEach(function (id) {
      var element = document.getElementById(id);
      if (element) stateObserver.observe(element, { attributes: true, attributeFilter: ['style'] });
    });
  }

  function enhanceMenu() {
    var menu = document.getElementById('menu');
    if (!menu || menu.getAttribute('data-hud-enhanced')) return;
    menu.setAttribute('data-hud-enhanced', 'true');
    var box = menu.querySelector('.menu-box');
    if (!box) return;
    var controlsBtn = button('btn-controls', 'Controls', 'big-btn secondary', openControls);
    var help = box.querySelector('.help');
    box.insertBefore(controlsBtn, help || null);
    syncContinue();
    observeState();
  }

  function enhancePassed() {
    var passed = document.getElementById('passed');
    if (!passed) return;
    /* Title, subtitle and button label stay exactly as app.js set
       them; this only keeps the state observer wired. */
    observeState();
  }

  function nodePosition(node) {
    if (!node) return null;
    var point = node.pos || node.position || node;
    return point && typeof point.x === 'number' && typeof point.z === 'number' ? point : null;
  }

  /* Ramp edges are circular arcs in the world (roads.js arcRibbon),
     not straight chords. Cache each edge's arc centre + radius from
     the road meshes' userData so the minimap can draw the same curve.
     Returns {} until the scene exists; caches the first real result. */
  function rampArcs() {
    if (arcCache) return arcCache;
    var scene = RC.core && RC.core.scene;
    if (!scene || typeof scene.traverse !== 'function') return {};
    var found = {};
    scene.traverse(function (obj) {
      var ud = obj.userData;
      if (ud && ud.arc && Array.isArray(ud.edges)) {
        ud.edges.forEach(function (pair) {
          if (!Array.isArray(pair) || pair.length < 2) return;
          found[pair[0] + '|' + pair[1]] = ud.arc;
          found[pair[1] + '|' + pair[0]] = ud.arc;
        });
      }
    });
    arcCache = found;
    return found;
  }

  function roadData() {
    var graph = RC.world && RC.world.graph;
    var segments = [];
    var points = [];
    if (graph && graph.nodes && graph.edges) {
      var nodes = graph.nodes;
      var byId = {};
      function addNode(node, key) {
        var point = nodePosition(node);
        if (!point) return;
        byId[key] = node;
        points.push(point);
      }
      function fromRef(ref) {
        if (Array.isArray(nodes) && typeof ref === 'number') return nodes[ref];
        return byId[ref];
      }
      if (Array.isArray(nodes)) {
        nodes.forEach(function (node, index) {
          addNode(node, node.id === undefined ? index : node.id);
        });
      } else {
        Object.keys(nodes).forEach(function (id) { addNode(nodes[id], id); });
      }
      graph.edges.forEach(function (edge) {
        var a = nodePosition(fromRef(edge.a));
        var b = nodePosition(fromRef(edge.b));
        if (a && b) {
          var segment = { a: a, b: b, kind: edge.class || edge.kind || 'street' };
          if (typeof edge.a === 'string' && typeof edge.b === 'string') {
            var arc = rampArcs()[edge.a + '|' + edge.b];
            if (arc) segment.arc = arc;
          }
          segments.push(segment);
        }
      });
    }
    if (!segments.length && RC.world && typeof RC.world.pointAt === 'function') {
      var previous = null;
      for (var i = 0; i <= 64; i++) {
        var point = RC.world.pointAt(i / 64).pos;
        points.push(point);
        if (previous) segments.push({ a: previous, b: point, kind: 'street' });
        previous = point;
      }
    }
    return segments.length ? { segments: segments, points: points } : null;
  }

  function missionMarker() {
    if (RC.missions) {
      if (typeof RC.missions.getMarker === 'function') {
        return nodePosition(RC.missions.getMarker());
      }
      if ('currentMarker' in RC.missions) return nodePosition(RC.missions.currentMarker);
      if (RC.missions.marker) return nodePosition(RC.missions.marker);
    }
    if (RC.world && typeof RC.world.pointAt === 'function') {
      return RC.world.pointAt(0.5).pos;
    }
    return null;
  }

  function markerIsActive(marker) {
    if (!marker) return false;
    if (RC.missions && typeof RC.missions.isActive === 'function') {
      return RC.missions.isActive();
    }
    return true;
  }

  function roadColor(kind) {
    if (kind === 'arterial') return '#b0bac4';
    if (kind === 'country') return '#a58355';
    if (kind === 'highway') return '#e39a4e';
    if (kind === 'ramp') return '#7c8288';
    return '#77838e';
  }

  function drawMinimap(carState, force) {
    if (!mapContext || !carState || !carState.pos) return;
    var now = performance.now();
    if (!force && now - lastMapDraw < 100) return;
    lastMapDraw = now;
    var data = roadData();
    if (!data) return;
    var marker = missionMarker();
    var showMarker = markerIsActive(marker);
    var points = data.points.slice();
    points.push(carState.pos);
    if (showMarker) points.push(marker);
    var minX = Infinity;
    var maxX = -Infinity;
    var minZ = Infinity;
    var maxZ = -Infinity;
    points.forEach(function (point) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minZ = Math.min(minZ, point.z);
      maxZ = Math.max(maxZ, point.z);
    });
    var spanX = Math.max(1, maxX - minX);
    var spanZ = Math.max(1, maxZ - minZ);
    var width = mapCanvas.width;
    var height = mapCanvas.height;
    var pad = 18;
    var scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanZ);
    var offsetX = (width - spanX * scale) / 2;
    var offsetY = (height - spanZ * scale) / 2;
    function project(point) {
      return {
        x: offsetX + (point.x - minX) * scale,
        y: offsetY + (point.z - minZ) * scale
      };
    }

    mapContext.setTransform(1, 0, 0, 1, 0, 0);
    mapContext.clearRect(0, 0, width, height);
    mapContext.fillStyle = '#08131c';
    mapContext.fillRect(0, 0, width, height);
    mapContext.lineCap = 'round';
    mapContext.lineJoin = 'round';
    /* Stroke width follows each road's real width at the map scale
       (RC.roads.widths, the roads.js WIDTHS table), floored and
       capped so every class stays visible at any zoom. */
    var roadWidths = (RC.roads && RC.roads.widths) || { street: 12, arterial: 16, country: 8, highway: 17, ramp: 6, lane: 7 };
    data.segments.forEach(function (segment) {
      var a = project(segment.a);
      var b = project(segment.b);
      mapContext.strokeStyle = roadColor(segment.kind);
      mapContext.lineWidth = Math.max(1.5, Math.min(6, (roadWidths[segment.kind] || 12) * scale));
      mapContext.beginPath();
      if (segment.arc) {
        /* Ramp curve: draw the circular arc the road mesh uses, not
           the straight chord, so the player arrow stays on the drawn
           road while driving a ramp. Take the short way round. */
        var c = project(segment.arc);
        var radius = Math.hypot(a.x - c.x, a.y - c.y);
        var startAngle = Math.atan2(a.y - c.y, a.x - c.x);
        var endAngle = Math.atan2(b.y - c.y, b.x - c.x);
        var diff = endAngle - startAngle;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        mapContext.arc(c.x, c.y, radius, startAngle, startAngle + diff, diff < 0);
      } else {
        mapContext.moveTo(a.x, a.y);
        mapContext.lineTo(b.x, b.y);
      }
      mapContext.stroke();
    });

    /* Marker and dart scale with the map: at whole-graph zoom a city
       block is ~17px, so the old fixed sizes (marker r7, dart 14px)
       swallowed the road they sat on and hung off the grid edge. */
    /* Never smaller on the screen than a person can see: the canvas is
       shown shrunk (most on phones), so the lower limits are in CSS px. */
    var shrink = mapContext.canvas.width / (mapContext.canvas.clientWidth || mapContext.canvas.width);
    RC.policeRadar.draw(mapContext, project);
    RC.satnavUI.drawMini(mapContext, project, mapCanvas.width, mapCanvas.height);
    var markerR = Math.max(3 * shrink, Math.min(7, 26 * scale));
    var player = project(carState.pos);
    /* Vehicle shadows sit below the mission marker and player dart. Only
       collisions move them; a thin connector preserves the true position. */
    var blipState = RC.player && RC.player.state && RC.player.state.mode === 'foot' ?
      RC.player.state : carState;
    var blips = RC.minimap3d && typeof RC.minimap3d.blips === 'function' && blipState ?
      RC.minimap3d.blips(blipState.pos) : [];
    var placed = [{ x: player.x, y: player.y, radius: 7 * shrink + 1 }];
    if (showMarker) {
      var markerPoint = project(marker);
      placed.push({ x: markerPoint.x, y: markerPoint.y, radius: markerR + 1 });
    }
    function collision(x, y, radius) {
      for (var i = 0; i < placed.length; i++) {
        var other = placed[i];
        if (Math.hypot(x - other.x, y - other.y) < radius + other.radius + shrink) return other;
      }
      return null;
    }
    /* At whole-graph zoom the vehicles of one city block land on the
       same pixels. Give each blip the free spot nearest its true
       position: expanding rings around that point, nearest first, so
       nothing overlaps and the connector shows where it really is. */
    function freeSpot(point, radius) {
      function inside(x, y) {
        return x >= radius + 2 && x <= width - radius - 2 &&
          y >= radius + 2 && y <= height - radius - 2;
      }
      if (inside(point.x, point.y) && !collision(point.x, point.y, radius)) {
        return { x: point.x, y: point.y };
      }
      var gap = radius + shrink * 1.5;
      for (var ring = 1; ring <= 14; ring++) {
        var r = ring * gap;
        var steps = Math.min(48, Math.max(8, Math.ceil(2 * Math.PI * r / Math.max(2, radius))));
        for (var k = 0; k < steps; k++) {
          var angle = (k / steps) * Math.PI * 2 + ring * 0.7;
          var x = point.x + Math.cos(angle) * r;
          var y = point.y + Math.sin(angle) * r;
          if (inside(x, y) && !collision(x, y, radius)) return { x: x, y: y };
        }
      }
      return null;
    }
    var rank = { police: 0, emergency: 1, traffic: 2 };
    blips.slice().sort(function (a, b) {
      return rank[a.kind] - rank[b.kind] || a.distance - b.distance;
    }).forEach(function (b) {
      var point = project(b);
      var radius = (b.kind === 'police' ? 3.4 : b.kind === 'emergency' ? 2.8 : 2.2) * shrink;
      var spot = freeSpot(point, radius);
      if (!spot) return;
      var x = spot.x, y = spot.y;
      /* The map background is near-black, so dark shadows get a faint
         light rim; bright blips keep the dark rim. */
      var color, rim;
      if (b.kind === 'emergency') {
        color = 'rgba(192,200,206,0.78)';
        rim = 'rgba(3,10,16,0.9)';
      } else if (b.kind === 'police') {
        if (b.flash === 'red') {
          color = 'rgba(255,48,69,0.95)';
          rim = 'rgba(3,10,16,0.9)';
        } else if (b.flash === 'blue') {
          color = 'rgba(56,160,255,0.95)';
          rim = 'rgba(3,10,16,0.9)';
        } else {
          color = 'rgba(40,55,68,0.92)';
          rim = 'rgba(126,148,164,0.55)';
        }
      } else {
        color = 'rgba(2,6,10,0.8)';
        rim = 'rgba(126,148,164,0.6)';
      }
      mapContext.save();
      if (Math.hypot(x - point.x, y - point.y) > 0.5) {
        mapContext.globalAlpha = 0.35;
        mapContext.strokeStyle = rim;
        mapContext.lineWidth = Math.max(0.5, 0.45 * shrink);
        mapContext.beginPath();
        mapContext.moveTo(point.x, point.y);
        mapContext.lineTo(x, y);
        mapContext.stroke();
        mapContext.globalAlpha = 1;
      }
      mapContext.translate(x, y);
      mapContext.rotate(-(b.heading || 0));
      mapContext.scale(0.62, 1);
      mapContext.beginPath();
      mapContext.arc(0, 0, radius, 0, Math.PI * 2);
      mapContext.fillStyle = color;
      mapContext.strokeStyle = rim;
      mapContext.lineWidth = Math.max(0.6, 0.7 * shrink);
      mapContext.fill();
      mapContext.stroke();
      placed.push({ x: x, y: y, radius: radius });
      mapContext.restore();
    });
    if (showMarker) {
      var target = project(marker);
      mapContext.fillStyle = '#b388ff';
      mapContext.strokeStyle = '#17202a';
      mapContext.lineWidth = Math.max(1, markerR * 0.3);
      mapContext.beginPath();
      mapContext.arc(target.x, target.y, markerR, 0, Math.PI * 2);
      mapContext.fill();
      mapContext.stroke();
    }

    var dart = Math.max(11 / 18 * shrink, Math.min(1, 2.7 * scale));   /* 18 units long */
    mapContext.save();
    mapContext.translate(player.x, player.y);
    /* Heading 0 drives north (-Z), which is up on this map (screen y
       follows world z), so the dart rotates by -heading; the old
       PI - heading pointed it exactly opposite the car's travel. */
    mapContext.rotate(-(carState.heading || 0));
    mapContext.scale(dart, dart);
    mapContext.fillStyle = '#62d9ff';
    mapContext.strokeStyle = '#06121a';
    mapContext.lineWidth = 1.2 / dart;
    mapContext.beginPath();
    mapContext.moveTo(0, -10);
    mapContext.lineTo(7, 8);
    mapContext.lineTo(0, 4);
    mapContext.lineTo(-7, 8);
    mapContext.closePath();
    mapContext.fill();
    mapContext.stroke();
    mapContext.restore();
  }

  function updateObjective() {
    if (!RC.missions) return;
    var text = null;
    if (typeof RC.missions.getObjective === 'function') text = RC.missions.getObjective();
    else if (typeof RC.missions.currentObjective === 'string') text = RC.missions.currentObjective;
    else if (typeof RC.missions.objective === 'string') text = RC.missions.objective;
    if (typeof text === 'string') setObjective(text);
  }

  function init() {
    initRequested = true;
    if (root) return;
    if (!loadInputMap()) return;
    root = el('div', 'hud');
    root.id = 'hud';

    var dash = el('div', 'dash');
    buildGauge(dash);
    root.appendChild(dash);

    objectiveEl = el('div', 'panel objective', lastObjective);
    objectiveEl.id = 'objective';
    if (!lastObjective) objectiveEl.style.display = 'none';
    root.appendChild(objectiveEl);

    var topRight = el('div', 'top-right');
    var stars = el('div', 'panel stars');
    stars.appendChild(el('span', 'stars-label', 'Wanted'));
    for (var i = 0; i < RC.data.police.maxStars; i++) {
      var star = starSvg();
      starEls.push(star);
      stars.appendChild(star);
    }
    topRight.appendChild(stars);

    var buttons = el('div', 'hud-buttons');
    buttons.appendChild(button('btn-camera', 'Camera', 'hud-btn', function () {
      if (RC.app && RC.app.toggleCamera) RC.app.toggleCamera();
    }, 'cameraButton'));
    muteBtn = button('btn-mute', 'Mute', 'hud-btn', function () {
      if (RC.app && RC.app.toggleMute) RC.app.toggleMute();
    }, 'muteButton');
    buttons.appendChild(muteBtn);
    buttons.appendChild(button('btn-pause', 'Pause', 'hud-btn', togglePause, 'pauseButton'));
    topRight.appendChild(buttons);
    root.appendChild(topRight);

    buildMinimap();

    var touch = el('div', 'touch');
    touch.id = 'touch-controls';
    var steer = el('div', 'ctrl-group');
    steer.appendChild(holdButton('btn-left', triangleSvg(-1), function () {
      RC.core.input.touch.left = true;
    }, function () {
      RC.core.input.touch.left = false;
    }, 'steer', 'steeringLeft'));
    steer.appendChild(holdButton('btn-right', triangleSvg(1), function () {
      RC.core.input.touch.right = true;
    }, function () {
      RC.core.input.touch.right = false;
    }, 'steer', 'steeringRight'));
    var pedals = el('div', 'ctrl-group');
    pedals.appendChild(holdButton('btn-brake', el('span', 'pedal-label', 'Brake'), function () {
      RC.core.input.touch.brake = true;
    }, function () {
      RC.core.input.touch.brake = false;
    }, 'pedal brake', 'brake'));
    pedals.appendChild(holdButton('btn-gas', el('span', 'pedal-label', 'Gas'), function () {
      RC.core.input.touch.gas = true;
    }, function () {
      RC.core.input.touch.gas = false;
    }, 'pedal gas', 'gas'));
    touch.appendChild(steer);
    touch.appendChild(pedals);
    /* Handbrake and horn: hold buttons that press the same raw key codes
       the keyboard drives — car.js polls inputMap.keys.handbrake/.horn
       straight from RC.core.input.keys, the seam pressActionKey uses —
       placed from their inputMap rects like the pedals, so they show in
       the phone layout only (the .touch container hides on desktop). */
    var imKeys = (RC.data && RC.data.inputMap && RC.data.inputMap.keys) || {};
    var handbrakeCode = (imKeys.handbrake && imKeys.handbrake[0]) || 'ShiftLeft';
    var hornCode = (imKeys.horn && imKeys.horn[0]) || 'KeyH';
    handbrakeLabelEl = el('span', 'pedal-label', 'Handbrake');
    touch.appendChild(holdButton('btn-handbrake', handbrakeLabelEl, function () {
      pressActionKey(handbrakeCode);
    }, function () {
      releaseActionKey(handbrakeCode);
    }, 'pedal', 'handbrakeButton'));
    touch.appendChild(holdButton('btn-horn', el('span', 'pedal-label', 'Horn'), function () {
      pressActionKey(hornCode);
    }, function () {
      releaseActionKey(hornCode);
    }, 'pedal', 'hornButton'));
    buildWalkStick(touch);
    root.appendChild(touch);
    buildActionButtons();
    buildReticle();
    document.body.appendChild(root);

    buildControls();
    buildPause();
    buildEraseConfirm();
    /* window capture runs before save.js's document-capture reset */
    window.addEventListener('click', interceptNewGameClick, true);
    window.addEventListener('keydown', function (event) {
      if (!eraseConfirmOpen || event.code !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      closeEraseConfirm();
    }, true);

    window.addEventListener('keydown', function (event) {
      var pauseKeys = RC.data.inputMap.keys.pause;
      if (pauseKeys.indexOf(event.code) === -1 || event.repeat) return;
      var state = RC.app.getState();
      if (event.code === 'Escape' && state === 'play' && RC.camera.freesMouse()) return;
      if (state === 'play' || state === 'intro' || state === 'pause') {
        event.preventDefault();
        togglePause();
      }
    });
    var exitKeys = (RC.data.inputMap.keys && RC.data.inputMap.keys.enterExit) || ['KeyF'];
    /* Only the marked homes have an entrance. Check their local wall
       boxes so a player beside a wing gets the same help as at a corner. */
    function frontDoorHint(pos) {
      var homes = RC.homes && RC.homes.list;
      for (var i = 0; homes && i < homes.length; i++) {
        var home = homes[i];
        if (home.commercial) continue;
        var at = home.shell.worldToLocal(pos.clone());
        var near = home.walls.some(function (wall) {
          var dx = Math.max(wall.x0 - at.x, 0, at.x - wall.x1);
          var dz = Math.max(wall.z0 - at.z, 0, at.z - wall.z1);
          return dx * dx + dz * dz <= 3 * 3;
        });
        if (!near) continue;

        var around = at.z < home.front.z;
        var door = home.shell.localToWorld(at.set(home.front.x, 0, home.front.z));
        var x = door.x - pos.x, z = door.z - pos.z;
        var distance = Math.hypot(x, z);
        var camera = RC.camera.camera.matrixWorld.elements;
        /* Camera right and back projected onto the ground. */
        var side = x * camera[0] + z * camera[2];
        var direction = Math.abs(side) > distance * 0.5 ? (side < 0 ? 'left' : 'right') :
          (x * camera[8] + z * camera[10] > 0 ? 'behind you' : 'ahead');
        return 'Front door · ' + Math.ceil(distance) + ' m ' + direction + (around ? ' · Street side' : '');
      }
      return null;
    }

    function hintEnterRange() {
      if (!RC.app || RC.app.getState() !== 'play') return;
      var ps = RC.player && RC.player.state;
      if (!ps || ps.mode !== 'foot') return;
      if (RC.player.carInReach && !RC.player.carInReach()) {
        flashShopMsg(frontDoorHint(ps.pos) || 'Walk closer to a car');
      }
    }
    window.addEventListener('keydown', function (event) {
      if (exitKeys.indexOf(event.code) === -1 || event.repeat) return;
      hintEnterRange();
    });
    document.addEventListener('click', function (event) {
      if (!event.target || event.target.id !== 'player-enter-exit') return;
      hintEnterRange();
    });
    /* A browser toolbar resize alone must not interrupt steering. */
    var portrait = window.innerHeight > window.innerWidth;
    window.addEventListener('resize', function () {
      var next = window.innerHeight > window.innerWidth;
      if (next !== portrait) clearInput();
      portrait = next;
    });
    window.addEventListener('orientationchange', clearInput);
    window.addEventListener('blur', clearInput);
    window.addEventListener('pagehide', clearInput);
    window.addEventListener('pageshow', clearInput);
    document.addEventListener('visibilitychange', clearInput);
    document.addEventListener('freeze', clearInput);
    document.addEventListener('resume', clearInput);
    window.addEventListener('resize', syncDeviceSections);
    window.addEventListener('resize', placeActionButtons);

    if (typeof MutationObserver !== 'undefined') {
      bodyObserver = new MutationObserver(function () {
        enhanceMenu();
        enhancePassed();
        syncPauseState();
      });
      bodyObserver.observe(document.body, { childList: true });
    }
    window.addEventListener('load', function () {
      enhanceMenu();
      enhancePassed();
      syncContinue();
    });
    enhanceMenu();
    enhancePassed();
    var state = RC.app && RC.app.getState ? RC.app.getState() : 'menu';
    show(state === 'play' || state === 'passed' || state === 'busted' || state === 'intro');
    setMuted(RC.audio && RC.audio.isMuted ? RC.audio.isMuted() : !!RC.save.load().muted);
  }

  function update(carState) {
    if (!root) return;
    /* a story card vetoed a HUD raise (pause + Resume on a card): raise
       the HUD again on the first frame with no card up, so closing the
       card never leaves the driving HUD hidden */
    if (cardSuppressed && !storyCardUp() && RC.app &&
        typeof RC.app.getState === 'function' && RC.app.getState() === 'play') {
      cardSuppressed = false;
      show(true);
    }
    updateActionButtons(carState);
    /* On foot the driving instruments step aside (style.css body.on-foot):
       no speedo, speed or gear to read, and the phone Handbrake button
       becomes the Run modifier it actually is (player.js: Shift runs);
       the Horn button hides there (style.css) — it drives nothing on foot.
       The four car pedals hide on foot too (style.css): one movement
       stick bottom-left drives walking through the same touch flags. */
    var ps = RC.player && RC.player.state;
    var onFoot = !!(ps && ps.mode === 'foot');
    document.body.classList.toggle('passenger', !!(ps && ps.mode === 'passenger'));
    document.body.classList.toggle('inside-home', !!(onFoot && RC.homes && RC.homes.active));
    /* Phone cockpit view: the 3D wheel and dials own the bottom of the
       screen, so the pedals move to one row at the bottom edge under the
       dials and the DOM dash moves to the top-center sky strip
       (applyDriveRects). Chase view and desktop keep their layout. */
    var inCockpit = !onFoot && RC.camera &&
      typeof RC.camera.getMode === 'function' && RC.camera.getMode() === 'cockpit';
    var compact = inCockpit || document.body.classList.contains('touch-ui');
    if (speedGauge.classList.contains('compact') !== compact) {
      speedGauge.classList.toggle('compact', compact);
      speedGauge.setAttribute('viewBox', compact ? '27 37 106 106' : '-18 -8 196 196');
    }
    /* The whole HUD speedometer - digital speed and gear - stays off for
       the entire cockpit view. The road-car camera mode alone decides, not
       the cluster's frame-by-frame readability: no frame shows both
       readouts, whatever the shake, angle, phone layout or viewport, and
       chase restores the gauge at once. */
    speedGauge.classList.toggle('in-cockpit', inCockpit);
    var cockpit = inCockpit && isPhone();
    if (onFoot !== lastOnFoot || cockpit !== lastCockpit) {
      var footChanged = onFoot !== lastOnFoot;
      lastOnFoot = onFoot;
      lastCockpit = cockpit;
      document.body.classList.toggle('on-foot', onFoot);
      /* style.css moves the phone Handbrake/Horn row on short screens
         only outside cockpit view, where the 3D dash owns the bottom */
      document.body.classList.toggle('cockpit-view', cockpit);
      if (handbrakeLabelEl) {
        handbrakeLabelEl.textContent = onFoot ? 'Run' : 'Handbrake';
      }
      applyDriveRects(onFoot, cockpit);
      /* a drag held across the mode switch must not keep walking or
         driving: drop the stick flags and recenter the knob */
      if (footChanged) releaseTouches();
    }
    /* Aim reticle visibility: body.aiming shows the crosshair
       (style.css) while the pistol is aimed on foot — weapons.js owns
       state.aiming; the app-state check keeps it down in the states
       hud.update still sees (passed/busted). */
    var wAim = RC.weapons;
    var aimingNow = !!(wAim && wAim.state && wAim.state.aiming) &&
      !!(RC.app && typeof RC.app.getState === 'function' &&
        RC.app.getState() === 'play');
    if (aimingNow !== lastAiming) {
      lastAiming = aimingNow;
      document.body.classList.toggle('aiming', aimingNow);
    }
    var held = aimingNow && RC.combatInput && RC.combatInput.heavy;
    var scoped = !!(held && RC.extraWeapons && RC.extraWeapons.GUNS[held] && RC.extraWeapons.GUNS[held].scope);
    if (document.body.classList.contains('scoped') !== scoped) document.body.classList.toggle('scoped', scoped);
    /* First play shows the controls once, never over the menu. */
    if (!controlsOffered && !RC.save.load().controlsSeen &&
        RC.app && RC.app.getState() === 'play') {
      controlsOffered = true;
      firstRunControls = true;
      openControls();
    }
    /* The first-run controls step aside as soon as the car drives, so
       they never cover the speed or cash readouts out on the road. */
    if (firstRunControls && Math.abs(carState.speed || 0) > 1) {
      closeControls();
    }
    var kmh = Math.round(Math.abs(carState.speed) * 3.6);
    var fraction = Math.max(0, Math.min(1, kmh / gaugeMaxKmh));
    speedEl.textContent = String(kmh);
    speedArc.setAttribute('stroke-dashoffset', String(100 - fraction * 100));
    speedGauge.setAttribute('aria-label', 'Speedometer, ' + kmh + ' kilometers per hour');
    var gear = 'N';
    if (carState.speed < -0.2) gear = 'R';
    else if (kmh > 1) gear = carState.cvt ? 'D' : String(carState.gear);
    gearEl.textContent = gear;
    gearEl.parentNode.style.display = carState.aloft ? 'none' : '';
    setStars(!RC.police ? 0 : RC.lanPopulation && RC.lanPopulation.guest() ?
      RC.police.state.wanted : RC.police.stars());
    if (starEls.length) starEls[0].parentNode.setAttribute('data-police', RC.policeRadar.phase());
    updateObjective();
    updateAmmo();
    updateMoney();
    updateLoot(onFoot);
    if (RC.minimap3d && RC.minimap3d.active()) RC.minimap3d.update(carState, false);
    else drawMinimap(carState, false);
    if (RC.satnavPosition) RC.satnavPosition.update(carState);
    if (RC.hudNotices && typeof RC.hudNotices.update === 'function') RC.hudNotices.update();
  }

  /* Ammo readout: live mag/reserve from the weapons module's documented
     interface, only while a weapon is equipped. Hidden when the module
     is not loaded (app.js wires it) — no stand-in numbers. */
  function updateAmmo() {
    if (!ammoEl) return;
    var w = RC.weapons;
    var on = !!(w && w.state && w.state.equipped && typeof w.ammoState === 'function');
    ammoEl.style.display = on && !RC.combatInput.unarmed ? '' : 'none';
    if (!on) return;
    var a = w.ammoState();
    var label = a.reloading ? 'Reloading' : 'Ammo';
    var value = a.mag + '/' + a.reserve;
    /* with a heavy one in his hands: how many of those are left */
    var heavy = RC.combatInput && RC.combatInput.heavy;
    var long = heavy && RC.extraWeapons && RC.extraWeapons.GUNS[heavy];
    if (long) {
      if (!a.reloading) label = long.label;
    } else if (heavy) {
      label = { launcher: 'Rockets', grenade: 'Grenades', tnt: 'TNT', warhead: 'Warhead' }[heavy];
      value = String(w.carried(heavy));
    }
    /* at the wheel, name the gun he leans out with (ammoState already
       counts that gun's rounds through weapons.js inHand) */
    var drive = RC.driveBy && RC.driveBy.active ? RC.driveBy.weapon() : null;
    if (drive && !a.reloading) label = drive === 'smg' ? 'SMG' : 'Pistol';
    if (RC.cheats && RC.cheats.infiniteAmmo) value = '\u221e';
    if (label + value !== lastAmmo) {
      lastAmmo = label + value;
      ammoLabelEl.textContent = label;
      ammoValueEl.textContent = value;
    }
  }

  /* Phone layout test, same formula as syncDeviceSections: narrow viewport
     or a coarse pointer or touch points. Gates the action buttons. */
  function isPhone() {
    if (window.innerWidth < 761) return true;
    if ((navigator.maxTouchPoints || 0) > 0) return true;
    if (!coarseQuery && window.matchMedia) {
      try { coarseQuery = window.matchMedia('(pointer: coarse)'); } catch (e) { coarseQuery = null; }
    }
    return !!(coarseQuery && coarseQuery.matches);
  }

  /* Cash readout: the save module's wallet in the dash readout, every
     layout (the money readout is
     wanted on desktop too). */
  function updateMoney() {
    if (!moneyValueEl || !moneyValueEl.parentNode) return;
    moneyValueEl.parentNode.style.display = '';
    var w = RC.save && typeof RC.save.wallet === 'function' ? RC.save.wallet() : 0;
    var text = '$' + w.toLocaleString('en-US');
    if (text !== lastMoney) {
      lastMoney = text;
      moneyValueEl.textContent = text;
    }
  }

  /* What the stolen things he carries are worth. On foot only: there the
     speed and gear rows are away and leave the room for it. */
  function updateLoot(onFoot) {
    var worth = onFoot && RC.loot ? RC.loot.totalValue() : 0;
    lootEl.style.display = worth ? '' : 'none';
    var loot = '$' + worth.toLocaleString('en-US');
    if (worth && lootValueEl.textContent !== loot) lootValueEl.textContent = loot;
  }

  /* Action buttons (phone layout only): RELOAD and BUY AMMO drive the same
     input state the keyboard keys drive — RC.core.input.keys for the
     reload/interact codes — so the weapons module's edge-polled actions
     fire exactly as with R and E (startReload/tryShopRestock are not
     exported; the input state is the seam). A released key stays set
     through one extra update frame so a fast tap cannot fall between
     two frames. */
  function pressActionKey(code) {
    if (!RC.core || !RC.core.input || !RC.core.input.keys) return;
    RC.core.input.keys[code] = true;
    actionKeys[code] = { released: false, frame: actionFrame };
  }

  function releaseActionKey(code) {
    var k = actionKeys[code];
    if (k) k.released = true;
  }

  function clearActionKeys() {
    actionFrame++;
    for (var code in actionKeys) {
      var k = actionKeys[code];
      if (k.released && actionFrame > k.frame + 1) {
        if (RC.core && RC.core.input && RC.core.input.keys) {
          RC.core.input.keys[code] = false;
        }
        delete actionKeys[code];
      }
    }
  }

  function actionButton(id, label, ariaLabel, code) {
    var b = holdButton(id, el('span', 'pedal-label', label), function () {
      pressActionKey(code);
    }, function () {
      releaseActionKey(code);
    }, '');
    b.style.position = 'absolute';
    b.style.left = '14px';
    b.setAttribute('aria-label', ariaLabel);
    b.style.display = 'none';
    root.appendChild(b);
    return b;
  }

  /* Same height condition as the short-viewport block in css/style.css:
     a landscape phone cannot stack stars, these buttons, the banner and
     the dash in one left column, so the buttons sit smaller in the top
     left corner under the stars (the banner moves to the top center and
     the map shrinks there, both in css). */
  function shortLayout() {
    if (window.innerHeight > 500) return false;
    if (window.innerWidth < 761) return true;
    if (!window.matchMedia) return false;
    try { return window.matchMedia('(pointer: coarse)').matches; } catch (e) { return false; }
  }

  /* Bottom of the mission pill, recomputed only when its text,
     visibility or the viewport changed (getBoundingClientRect forces
     layout, so it is not read every frame). */
  function pillBottom() {
    var key = window.innerWidth + 'x' + window.innerHeight + '|' +
      (objectiveEl ? objectiveEl.textContent + '|' + objectiveEl.style.display : '');
    if (key !== lastPillKey) {
      lastPillKey = key;
      pillBottomCache = 0;
      if (objectiveEl && objectiveEl.style.display !== 'none') {
        var r = objectiveEl.getBoundingClientRect();
        if (r.height > 0) pillBottomCache = r.bottom;
      }
    }
    /* the satnav's strip hangs under the pill while it guides him */
    return Math.max(pillBottomCache, RC.satnavGuidance ? RC.satnavGuidance.bottom() : 0);
  }

  function placeActionButtons() {
    if (!reloadBtn || !buyBtn) return;
    var short = shortLayout();
    var sizePx = short ? 44 : 64;
    var gap = short ? 48 : 76;
    var sideBySide = false;
    var column = 0;           /* px from the left when they stand further right */
    var top = short ? 42 : Math.round(window.innerHeight * 0.34);
    /* on short portrait screens the mission pill (up to three lines)
       reaches into the 34% row: start the buttons below it */
    var pb = short ? 0 : pillBottom();
    if (pb + 10 > top) top = Math.round(pb + 10);
    if (!short) {
      /* Keep the stack clear of the Handbrake/Horn row (inputMap touch
         rects): at 360x640 the 34% row reaches into it and Buy used to
         lie over Handbrake. Shrink and stay above it - below that row are
         the dash and, on foot, Fire; when the pill leaves no stacked
         room, the two buttons share one row. */
      var touch = (RC.data && RC.data.inputMap && RC.data.inputMap.touch) || {};
      var hb = touch.handbrakeButton;
      if (hb) {
        var hbTop = hb.y * window.innerHeight;
        if (top + gap + sizePx > hbTop - 2) {
          sizePx = 44;
          gap = 48;
          var above = Math.round(hbTop - 8 - gap - sizePx);
          if (above >= pb + 10) {
            top = Math.max(Math.round(pb + 10), above);
          } else {
            /* A three-line pill leaves no room for a stacked pair above
               the Handbrake row: keep the 44px targets and put Reload and
               Buy side by side in one row under the pill. */
            top = Math.round(pb + 10);
            sideBySide = true;
            /* no room for that row either: beside the satnav's strip, or into
               the free place of the right column, between Pause and Exit */
            var pause = document.getElementById('btn-pause');
            var box = pause && pause.getBoundingClientRect();
            var free = box && touch.enterExitButton ?
              touch.enterExitButton.y * window.innerHeight - box.bottom : 0;
            var strip = document.getElementById('satnav-strip');
            var beside = strip && !strip.hidden ? strip.getBoundingClientRect() : null;
            if (top + sizePx <= hbTop - 2) {
              /* it fits */
            } else if (box && beside && beside.right + 2 * sizePx + 20 < box.left) {
              top = Math.round(beside.top);
              column = Math.round(beside.right + 8);
            } else if (free >= 2 * sizePx + 6) {
              sideBySide = false;
              gap = sizePx + 2;
              top = Math.round(box.bottom + (free - gap - sizePx) / 2);
              column = Math.round(box.left + (box.width - sizePx) / 2);
            }
          }
        }
      }
    }
    var size = sizePx + 'px';
    var key = window.innerWidth + 'x' + window.innerHeight + '|' + short + '|' + top + '|' + size +
      '|' + gap + '|' + (sideBySide ? 1 : 0) + '|' + column;
    /* on foot Kick and Reload share one place, among the combat buttons */
    var foot = !!(RC.player && RC.player.state && RC.player.state.mode === 'foot');
    key += '|' + foot;
    if (key === lastPlaceKey) return;
    lastPlaceKey = key;
    reloadBtn.style.borderRadius = foot ? '10px' : '';
    reloadBtn.style.top = top + 'px';
    buyBtn.style.top = (sideBySide ? top : top + gap) + 'px';
    /* side by side the pair ends at 100px, left of the car list (28vw) */
    reloadBtn.style.left = (column || (sideBySide ? 8 : 14)) + 'px';
    buyBtn.style.left = (sideBySide ? (column || 8) + sizePx + 4 : column || 14) + 'px';
    var btns = [reloadBtn, buyBtn];
    for (var i = 0; i < btns.length; i++) {
      btns[i].style.width = size;
      btns[i].style.height = size;
      btns[i].style.fontSize = sizePx === 44 ? '11px' : '13px';
    }
    reloadBtn.classList.toggle('foot-row', foot);
    if (foot) {
      /* css gives it a row of its own above Crouch and the weapon button */
      reloadBtn.style.left = reloadBtn.style.top = '';
      reloadBtn.style.width = reloadBtn.style.height = '';
      reloadBtn.style.fontSize = '16px';
    }
  }

  function buildActionButtons() {
    var keys = (RC.data && RC.data.inputMap && RC.data.inputMap.keys) || {};
    var reloadCode = (keys.reload && keys.reload[0]) || 'KeyR';
    interactCode = (keys.interact && keys.interact[0]) || 'KeyE';
    var price = 50;
    var tuning = RC.data && RC.data.tuning;
    var pistol = tuning && tuning.weapons && tuning.weapons.pistol;
    if (pistol && pistol.shop && typeof pistol.shop.price === 'number') price = pistol.shop.price;
    buyAmmoPrice = price;
    reloadBtn = actionButton('btn-reload', 'Reload', 'Reload (R)', reloadCode);
    buyBtn = actionButton('btn-buy', 'Buy $' + price, 'Buy ammo (E)', interactCode);
    /* brief reason when a buy attempt cannot go through (weapons.js
       stays silent on purpose; the input state is the seam) */
    shopMsgEl = el('div', 'shop-msg', '');
    shopMsgEl.style.display = 'none';
    root.appendChild(shopMsgEl);
    placeActionButtons();
  }

  /* Aim reticle: the crosshair at the road-view center, shown only
     while aiming on foot (body.aiming from update; style.css draws
     it). It lives in the hud root, so the menu hiding the HUD hides
     it too, and the root's pointer-events:none keeps it from eating
     drags or shot taps. The center is exactly the line fire() shoots
     down while aiming (weapons.js fireInput -> fire(0, 0)). */
  function buildReticle() {
    reticleEl = el('div', 'reticle');
    reticleEl.id = 'reticle';
    reticleEl.appendChild(el('div', 'ret-tick ret-t'));
    reticleEl.appendChild(el('div', 'ret-tick ret-b'));
    reticleEl.appendChild(el('div', 'ret-tick ret-l'));
    reticleEl.appendChild(el('div', 'ret-tick ret-r'));
    reticleEl.appendChild(el('div', 'ret-dot'));
    root.appendChild(reticleEl);
  }

  /* Why a corner-shop restock cannot go through right now, mirroring
     weapons.js tryShopRestock in the same order and from the same data
     (tuning pistol reserveCap/shop.price, pois questMarkers.belowKmh);
     '' when the buy would succeed. The caller checks shop range. */
  function shopBlockReason(carState) {
    var w = RC.weapons;
    if (!w || !w.state || !w.state.equipped || typeof w.ammoState !== 'function') return 'No weapon';
    var kmh = carState ? Math.abs(carState.speed) * 3.6 : 0;
    var qm = (RC.data && RC.data.pois && RC.data.pois.questMarkers) || {};
    var stopKmh = typeof qm.belowKmh === 'number' ? qm.belowKmh : 5;
    if (kmh >= stopKmh) return 'Stop to buy';
    if (RC.police && RC.police.state && RC.police.state.wanted > 0) return 'Lose the stars';
    var d = (RC.data && RC.data.tuning && RC.data.tuning.weapons && RC.data.tuning.weapons.pistol) || {};
    var cap = typeof d.reserveCap === 'number' ? d.reserveCap : 60;
    if (w.ammoState('pistol').reserve >= cap) return 'Ammo full';
    var price = d.shop && typeof d.shop.price === 'number' ? d.shop.price : 50;
    var wallet = RC.save && typeof RC.save.wallet === 'function' ? RC.save.wallet() : 0;
    if (wallet < price) return 'Need $' + price;
    return '';
  }

  /* Wallet + ammo signature, sampled every frame: when a press changes
     it, the buy (or another weapons action) already went through -
     weapons.js confirms by changing state - so no failure reason may
     show for that press, whatever the update order (weapons before or
     after the HUD). */
  function shopSig() {
    var w = RC.weapons;
    var a = w && typeof w.ammoState === 'function' ? w.ammoState() : null;
    var wallet = RC.save && typeof RC.save.wallet === 'function' ? RC.save.wallet() : 0;
    return wallet + '|' + (a ? a.mag + ',' + a.reserve + ',' + (a.reloading ? 1 : 0) : '');
  }

  function flashShopMsg(text, ms) {
    if (!shopMsgEl) return;
    if (RC.hudNotices && typeof RC.hudNotices.flash === 'function') {
      if (shopMsgTimer) {
        clearTimeout(shopMsgTimer);
        shopMsgTimer = null;
      }
      RC.hudNotices.flash(text, ms, shopMsgEl);
      return;
    }
    shopMsgEl.textContent = text;
    shopMsgEl.classList.toggle('notice', !!ms);     /* a long one wraps */
    shopMsgEl.style.display = '';
    if (shopMsgTimer) clearTimeout(shopMsgTimer);
    shopMsgTimer = setTimeout(function () {
      if (shopMsgEl) shopMsgEl.style.display = 'none';
      shopMsgTimer = null;
    }, ms || 1600);
  }

  function updateActionButtons(carState) {
    clearActionKeys();
    /* The quest card lets taps through and opens at the shop, right over
       these buttons: hide them, or a tap on its text buys ammo unseen. */
    var card = document.getElementById('quest-card');
    var phone = isPhone() && !(card && card.style.display !== 'none');
    var armed = !!(RC.weapons && RC.weapons.state && RC.weapons.state.equipped);
    if (reloadBtn) {
      var action = RC.combatInput.unarmed ? 'Kick' : 'Reload';
      if (reloadBtn.firstChild.textContent !== action) {
        reloadBtn.firstChild.textContent = action;
        reloadBtn.setAttribute('aria-label', action + ' (R)');
      }
      /* Reload only when there is something to put in the pistol */
      var ammo = RC.weapons && RC.weapons.ammoState();
      var useful = RC.combatInput.unarmed ||
        !!ammo && (ammo.reloading || ammo.reserve > 0 && ammo.mag < ammo.magSize);
      reloadBtn.style.display = phone && armed && useful && RC.weapons.canAct() ? '' : 'none';
    }
    var inRange = false;
    var shop = RC.data && RC.data.pois && RC.data.pois.shop;
    var ps = RC.player && RC.player.state;
    /* buying happens at the counter inside the corner shop, not from the street */
    if (RC.legacyShopRooms) inRange = RC.legacyShopRooms.atCounter('buildings.shop', shop, ps);
    /* the same button also sells a dealership display car: dealership.js
       owns the buy and the hint, the button only drives the interact key,
       labeled with the car's price while one is in reach */
    var dealer = RC.dealership && typeof RC.dealership.hint === 'function' ?
      RC.dealership.hint() : null;
    if (dealer) inRange = false;  /* The display car takes priority over the ammo shop. */
    /* ...and sells the stolen goods at the cash and carry (fence-shop.js) */
    var fence = RC.fenceShop && typeof RC.fenceShop.hint === 'function' ?
      RC.fenceShop.hint() : null;
    /* ...and takes the valuable in reach inside a house (burglary.js) */
    var take = RC.burglary ? RC.burglary.hint() : null;
    /* ...and robs the bank or the till (bank-robbery.js) */
    var rob = RC.bankRobbery ? RC.bankRobbery.hint() : null;
    if (rob) { take = rob; inRange = false; }
    /* ...and opens a garden gate (world/garden-boundaries.js) */
    if (!take && RC.gardenBoundaries) take = RC.gardenBoundaries.hint();
    /* ...and picks up a passenger or ends the ride (jobs.js) */
    var job = RC.jobs ? RC.jobs.prompt() : null;
    if (job && !job.button) job = null;
    /* ...and hears a giver's offer (js/missions.js) */
    var giver = RC.missions && typeof RC.missions.prompt === 'function' ?
      RC.missions.prompt() : null;
    if (!giver || typeof giver.text !== 'string' || typeof giver.button !== 'string') giver = null;
    /* one press does one thing: the owner is what the label below names */
    interactOwner = inRange ? 'ammo' : dealer ? 'dealer' : fence ? 'fence' :
      take ? 'take' : job ? 'job' : giver ? 'giver' : null;
    if (buyBtn) {
      var showBuy = phone && (inRange || !!dealer || !!fence || !!take || !!job || !!giver);
      buyBtn.style.display = showBuy ? '' : 'none';
      if (showBuy) {
        var label = buyBtn.querySelector('.pedal-label');
        if (label) {
          label.textContent = inRange ? 'Buy $' + buyAmmoPrice :
            (dealer ? 'Buy ' + RC.dealership.money(dealer.price) : (fence ? 'Sell all' :
              take ? take.label || 'Take' : job ? job.button : giver.button));
        }
        if (!inRange) {
          var extra = dealer || fence;
          buyBtn.style.opacity = extra && extra.reason ? '0.55' : '';
        }
      }
    }
    placeActionButtons();
    /* Buy feedback: weapons.js stays silent when a restock cannot go
       through; show a short reason on the attempt edge (E or the Buy
       button drive the same input state) and dim the button while
       blocked. */
    var blocked = phone && inRange ? shopBlockReason(carState) : '';
    if (buyBtn && phone && inRange) buyBtn.style.opacity = blocked ? '0.55' : '';
    var input = RC.core && RC.core.input;
    var down = !!(input && input.keys && input.keys[interactCode]);
    var sig = shopSig();
    var changedOnPress = lastShopSig !== null && sig !== lastShopSig;
    lastShopSig = sig;
    if (down && !prevInteractDown && inRange && !changedOnPress) {
      var reason = blocked || shopBlockReason(carState);
      if (reason) flashShopMsg(reason);
    }
    prevInteractDown = down;
  }

  function setStars(n) {
    n = RC.wantedLevels.clamp(n);
    for (var i = 0; i < starEls.length; i++) {
      starEls[i].setAttribute('class', i < n ? 'star on' : 'star');
    }
  }

  function setObjective(text) {
    if (text === lastObjective) return;
    lastObjective = text;
    if (objectiveEl) {
      objectiveEl.textContent = text;
      /* Hide the pill when there is no objective: the .panel
         background + .objective padding would otherwise leave an
         empty dark bar on screen. */
      objectiveEl.style.display = text ? '' : 'none';
    }
  }

  /* Story cards own the screen: the intro cards (#intro-card), the
     card-5 hospital vignette (#mission-card5) and the quest offer card
     (#quest-card) keep the HUD hidden while they are up. app.js
     setState raises the HUD for the 'intro' and 'play' states, so a
     pause + Resume cycle on a card would otherwise lay the speedometer,
     map, pedals and buttons over the card text. The intro and card-5
     dismiss paths remove their card element before re-showing the HUD;
     the quest card's close paths (Start, Not now, walking away) call no
     show at all, so a raise suppressed by a card is remembered and
     update() raises the HUD again on the first frame with no card up. */
  function storyCardUp() {
    var card = document.getElementById('intro-card');
    if (card && card.style.display !== 'none') return true;
    var c5 = document.getElementById('mission-card5');
    if (c5 && c5.style.display !== 'none') return true;
    var quest = document.getElementById('quest-card');
    return !!(quest && quest.style.display !== 'none');
  }

  function show(v) {
    if (!root) return;
    if (v && storyCardUp()) {
      cardSuppressed = true;
      v = false;
    } else if (v) {
      cardSuppressed = false;
    }
    if (!v) releaseTouches();
    root.style.display = v ? 'block' : 'none';
    /* Re-measure when the HUD comes back: a turn while paused ran the
       resize placement while the HUD was hidden (every rect zero), which
       left the dash at the viewport middle, under the map. */
    if (v && lastCockpit) applyDashPlacement(true);
    if (RC.hudNotices && typeof RC.hudNotices.show === 'function') RC.hudNotices.show(v);
  }

  function setMuted(m) {
    var text = m ? 'Unmute' : 'Mute';
    if (muteBtn) {
      muteBtn.textContent = text;
      muteBtn.setAttribute('aria-pressed', m ? 'true' : 'false');
    }
    if (pauseMuteBtn) {
      pauseMuteBtn.textContent = text;
      pauseMuteBtn.setAttribute('aria-pressed', m ? 'true' : 'false');
    }
  }

  return {
    clearInput: clearInput,
    init: init,
    update: update,
    /* what owns the interact key this frame, for modules that share it */
    ownsInteract: function () { return interactOwner; },
    setStars: setStars,
    setObjective: setObjective,
    flash: flashShopMsg,   /* a short notice in the shared edge area */
    show: show,
    setMuted: setMuted,
    togglePause: togglePause,
    openControls: openControls,
    closeControls: closeControls,
    showBusted: showBusted,
    hideBusted: hideBusted,
    drawMinimap: function (carState) {
      if (RC.minimap3d && RC.minimap3d.active()) {
        RC.minimap3d.update(carState || RC.car.state, true);
        return;
      }
      drawMinimap(carState || RC.car.state, true);
    }
  };
})();
