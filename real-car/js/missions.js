/* Real Car — js/missions.js: the intro hospital run and driving and
 * on-foot quests with shared road-edge markers.
 *
 * RC.missions = { init(scene), startRound(), stopRound(),
 *   update(dt, carState), isActive(), getMarker(), getObjective(),
 *   restartActive() }
 *
 * Consumed by the shell (js/app.js): init at boot, startRound on every
 * round start, stopRound when the menu opens, update(dt, carState)
 * every play frame. Consumed by the HUD (js/hud.js): getMarker()
 * feeds the minimap mission dot, isActive() gates it, getObjective()
 * feeds the objective line. All three are polled, so this module never
 * pushes into the HUD and script order never matters.
 *
 * Player texts and flow rules: data in
 * RC.data.missions; spots and radii: data in
 * RC.data.pois; the ambulance route: node
 * ids resolved against RC.world.graph at runtime.
 *
 * Intro run: while the intro has not been seen and the player drives
 * (app state 'play'), the hospital marker shows and the objective line
 * reads the card-4 text. Entering the hospital radius at ANY speed
 * raises card 5 as a standalone vignette: the live world is hidden, a
 * vignette camera built from RC.data.introScenes looks at the hospital
 * prop on its own ground, and the card text shows over it. Dismissing
 * the card (click, tap, Space or Enter) marks the intro seen, saves,
 * unlocks the starter quests and returns to free roam. The card player
 * for cards 1-4 is js/intro.js.
 *
 * Quest cards: Next job switches between offers at the same stop;
 * after the intro is seen, the three giver markers show. Stopping
 * below 5 km/h with the car center inside a giver radius opens its
 * card (title, giver, objective); Start begins the quest and shows the
 * destination marker, Not now closes the card and keeps it closed
 * until the car has left the marker. One quest active at a time,
 * replayable, no fail state. Passing shows RC.app.showPassed with the
 * success text and saves completion (RC.save.markQuestCompleted);
 * Continue returns to free roam. restartActive() re-arms the active
 * quest for the pause menu Restart wiring. Card keys are ignored while
 * the game is paused.
 *
 * Ambulance Escort: on start, an ambulance (RC.models.vehicles.
 * ambulance) drives the fixed node route hospital -> clinic one way
 * (node ids from RC.data.routes.ambulanceRoute), kept in the right
 * lane with the same offset convention as traffic. If the player falls
 * more than 60 m behind, it waits at the next turn. Success is a
 * reach: the player and the ambulance both inside the clinic marker,
 * at any speed.
 *
 * Markers: a ground ring plus a tall light column at the POI, amber
 * for givers and the intro target, green for the active destination,
 * readable from a block away. The minimap dot and the HUD arrow
 * (RC.hud.setTarget) point at the current target: the hospital during
 * the intro run, the nearest giver, the open card's giver, the quest
 * destination — and during the escort, the ambulance itself until it
 * reaches the clinic, where the marker sits while it drives.
 * The racing finish gate of the old skeleton is gone: no laps, no
 * rounds counter, no RC.app.onRoundComplete call.
 *
 * Conventions: classic script, self-registers on window.RC, THREE and
 * DOM touched only inside function bodies, file:// safe, no external
 * assets. Meters, +Y up, north = -Z.
 */
window.RC = window.RC || {};
RC.missions = (function () {
  'use strict';

  var STOP_KMH = 5;        /* quest markers trigger on stop */
  var FOLLOW_M = 60;      /* ambulance escort follow distance */
  var AMB_SPEED = 11;     /* m/s, about 40 km/h */
  var AMB_TURN = 1.2;     /* rad/s, back to its route after a crash */
  var MARKER_Y = 0.06;    /* above road paint (0.03) and ribbons (0.02) */
  var LANE_FALLBACK = 1.75; /* right-lane offset when world data is absent */
  var COLOR_GIVER = 0xffb84d;
  var COLOR_DEST = 0x7ddf7d;

  /* Ambulance Escort route: hospital marker,
     then these graph nodes in order, then the clinic marker. Fallback
     for when RC.data.routes.ambulanceRoute is absent. */
  var ESCORT_NODES = ['C33', 'C32', 'C31', 'C41', 'C51', 'C52', 'C53',
    'N9', 'N10', 'N20', 'N21', 'N22', 'N7', 'N6', 'N2'];

  var PLACE_NAMES = { hospital: 'Hospital', clinic: 'Clinic', blueHouse: 'Blue house',
    airport: 'Airport', station: 'Station', shop: 'Corner shop' };

  var scene = null;
  var markers = {};        /* poiId -> THREE.Group, built lazily */
  var escortMarker = null; /* moving marker that rides the ambulance */
  var cardEl = null;       /* quest card overlay */
  var cardTitle = null;
  var cardGiver = null;
  var cardObjective = null;
  var nextJob = null;
  var offers = [];
  var pickedUp = false;
  var wasOnFoot = false;
  var activeQuest = null;  /* quest data while a quest runs */
  var cardQuest = null;    /* quest whose card is open */
  var card5 = null;        /* card-5 vignette state while it shows */
  var lastState = null;    /* app state at the last update, for refreshes */
  var wasSolo = true;      /* alone at the last update, for marker refreshes */
  var ambulance = null;    /* { mesh, pts, idx, x, z, heading, arrived } */
  var ambFlashT = 0;       /* lightbar flash clock for the escort */
  var escortArrived = false; /* ambulance reached the clinic endpoint */
  var dismissedPoi = null; /* re-arm after leaving the marker */
  var lastArrowKey = null; /* last HUD arrow target, to avoid reset spam */

  function data() {
    return (RC.data && RC.data.missions) || null;
  }

  function pois() {
    return (RC.data && RC.data.pois) || null;
  }

  function introSeen() {
    return !!(RC.save && RC.save.load && RC.save.load().introSeen);
  }

  function appState() {
    return (RC.app && typeof RC.app.getState === 'function') ?
      RC.app.getState() : null;
  }

  /* solo story and jobs stay out of a shared game: the state freezes
     while he is in one and picks up where it was when he leaves */
  function solo() {
    return !(RC.lan && RC.lan.role);
  }

  function playerReady() {
    return !!(RC.player && RC.player.state && RC.player.state.pos);
  }

  function onFoot() {
    return playerReady() && RC.player.state.mode === 'foot';
  }

  /* Drivers can accept the parcel before stepping out. Walkers at
     the shop go straight to that offer. */
  function available(q) {
    return q.triggers.success.type === 'foot' ? playerReady() : !onFoot();
  }

  function currentStep() {
    var triggers = activeQuest.triggers;
    return !pickedUp && triggers.pickup ? triggers.pickup : triggers.success;
  }

  function carPos() {
    return (RC.car && RC.car.state && RC.car.state.pos) || null;
  }

  function cardText(i) {
    var d = data();
    var cards = d && d.intro && d.intro.cards;
    return cards && cards[i] ? cards[i].text : '';
  }

  function quests() {
    var d = data();
    return (d && d.quests) || [];
  }

  function inside(pos, poi, radius) {
    if (!pos || !poi || typeof poi.radius !== 'number') return false;
    var dx = pos.x - poi.x, dz = pos.z - poi.z;
    if (radius === undefined) radius = poi.radius;
    return dx * dx + dz * dz <= radius * radius;
  }

  function kmh(carState) {
    return Math.abs(carState.speed || 0) * 3.6;
  }

  /* ---------- markers ---------- */

  function markerColor(poiId) {
    return (poiId === 'blueHouse' || poiId === 'airport' || poiId === 'clinic') ?
      COLOR_DEST : COLOR_GIVER;
  }

  /* Ring plus light column in the given color. The column is tall and
     wide enough to read from a block away (about 100 m), where the old
     thin faint beam vanished against the road. */
  function makeMarkerGroup(color) {
    var g = new THREE.Group();
    var ring = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.5, 32),
      new THREE.MeshBasicMaterial({
        color: color, transparent: true, opacity: 0.9, side: THREE.DoubleSide
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = MARKER_Y;
    g.add(ring);
    var beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.5, 18, 10),
      new THREE.MeshBasicMaterial({
        color: color, transparent: true, opacity: 0.5
      })
    );
    beam.name = 'marker-beam';
    beam.position.y = 9;
    g.add(beam);
    return g;
  }

  function buildMarker(poiId) {
    var p = pois() && pois()[poiId];
    if (!p || !scene) return null;
    var g = makeMarkerGroup(markerColor(poiId));
    g.position.set(p.x, 0, p.z);
    g.visible = false;
    scene.add(g);
    return g;
  }

  /* The escort target marker rides the ambulance while it drives, so
     the player always has something to steer by. */
  function buildEscortMarker() {
    if (escortMarker || !scene) return;
    escortMarker = makeMarkerGroup(COLOR_DEST);
    escortMarker.name = 'escort-marker';
    escortMarker.visible = false;
    scene.add(escortMarker);
  }

  function syncEscortMarker() {
    var on = !!(solo() && activeQuest && activeQuest.id === 'ambulanceEscort' &&
      ambulance && !ambulance.arrived && appState() === 'play');
    if (on) {
      buildEscortMarker();
      if (escortMarker) {
        escortMarker.position.set(ambulance.x, 0, ambulance.z);
        escortMarker.visible = true;
      }
    } else if (escortMarker) {
      escortMarker.visible = false;
    }
  }

  function showMarker(poiId) {
    if (!markers[poiId]) markers[poiId] = buildMarker(poiId);
    var marker = markers[poiId];
    if (!marker) return;
    var color = activeQuest ? COLOR_DEST : markerColor(poiId);
    marker.children.forEach(function (part) { part.material.color.setHex(color); });
    /* A beam through the camera obscures the view behind the card. */
    marker.getObjectByName('marker-beam').visible = !cardQuest;
    marker.visible = true;
  }

  function hideAllMarkers() {
    for (var id in markers) {
      if (markers[id]) markers[id].visible = false;
    }
  }

  /* Which static markers show right now, as poi ids. During the escort
     follow phase the moving marker rides the ambulance instead, so no
     static column shows until it reaches the clinic. */
  function visiblePois() {
    if (!solo()) return [];
    var st = appState();
    if (card5) return [];
    if (!introSeen()) {
      return st === 'play' ? ['hospital'] : [];
    }
    if (activeQuest) {
      if (activeQuest.id === 'ambulanceEscort' && ambulance &&
          !ambulance.arrived) {
        return [];
      }
      return [currentStep().poi];
    }
    if (cardQuest) return [cardQuest.giver];
    return onFoot() ? ['shop'] : ['shop', 'station', 'hospital'];
  }

  function refreshMarkers() {
    hideAllMarkers();
    var list = visiblePois();
    for (var i = 0; i < list.length; i++) showMarker(list[i]);
    syncEscortMarker();
    syncHudArrow();
  }

  /* ---------- HUD polls ---------- */

  function getObjective() {
    if (!solo()) return '';
    if (card5) return '';
    if (!introSeen()) {
      return appState() === 'play' ? cardText(3) : '';
    }
    if (activeQuest) return pickedUp ? activeQuest.afterPickupText : activeQuest.objectiveText;
    return RC.jobs ? RC.jobs.objective() : '';
  }

  /* The one target everything points at: the minimap dot, the HUD
     arrow and, during the escort, the moving marker. */
  function currentTarget() {
    if (!solo()) return null;
    var p = pois();
    if (!p || card5) return null;
    var st = appState();
    if (!introSeen()) {
      return st === 'play' ? { x: p.hospital.x, z: p.hospital.z } : null;
    }
    if (activeQuest) {
      if (activeQuest.id === 'ambulanceEscort' && ambulance &&
          !ambulance.arrived) {
        return { x: ambulance.x, z: ambulance.z };
      }
      var d = p[currentStep().poi];
      return d ? { x: d.x, z: d.z } : null;
    }
    if (cardQuest) {
      var g = p[cardQuest.giver];
      return g ? { x: g.x, z: g.z } : null;
    }
    var job = RC.jobs && RC.jobs.target();
    if (job) return { x: job.x, z: job.z };
    if (onFoot()) return { x: p.shop.x, z: p.shop.z };
    /* givers: nearest to the car */
    var car = carPos();
    var best = null, bestD = Infinity;
    var list = ['shop', 'station', 'hospital'];
    for (var i = 0; i < list.length; i++) {
      var q = p[list[i]];
      if (!q) continue;
      var dx = q.x - (car ? car.x : 0), dz = q.z - (car ? car.z : 0);
      var d2 = dx * dx + dz * dz;
      if (d2 < bestD) { bestD = d2; best = q; }
    }
    return best ? { x: best.x, z: best.z } : null;
  }

  function getMarker() {
    return currentTarget();
  }

  /* Where a running mission or job wants him, for the satnav to lead there
     (js/mission-guide.js): { key, x, z, name, radius }, or null while he is
     free to choose. */
  function objectiveTarget() {
    if (!solo()) return null;
    var p = pois();
    if (!p || card5 || cardQuest) return null;
    function at(id, name) {
      var q = p[id];
      return q ? { key: id, x: q.x, z: q.z, name: name, radius: q.radius } : null;
    }
    if (!introSeen()) return appState() === 'intro' ? null : at('hospital', 'Hospital');
    if (activeQuest) {
      if (activeQuest.id === 'ambulanceEscort' && ambulance && !ambulance.arrived) {
        return { key: 'escort', x: ambulance.x, z: ambulance.z, name: 'Ambulance', radius: 12 };
      }
      var id = currentStep().poi;
      return at(id, PLACE_NAMES[id] || activeQuest.title);
    }
    var job = RC.jobs && (RC.jobs.target() || RC.jobs.pickup());
    return job ? { key: job.x + ',' + job.z, x: job.x, z: job.z, name: job.name || 'Objective',
      radius: 6 } : null;
  }

  function isActive() {
    return !!currentTarget();
  }

  /* Push the current target to the HUD arrow; the arrow hides itself
     when the target is near or already on screen. Set only during
     play, so overlays never keep a stale arrow underneath. */
  function syncHudArrow() {
    if (!RC.hud) return;
    var t = appState() === 'play' ? currentTarget() : null;
    var key = t ? t.x.toFixed(1) + ',' + t.z.toFixed(1) : null;
    if (key === lastArrowKey) return;
    lastArrowKey = key;
    if (t && typeof RC.hud.setTarget === 'function') {
      RC.hud.setTarget(t.x, t.z);
    } else if (typeof RC.hud.clearTarget === 'function') {
      RC.hud.clearTarget();
    }
  }

  /* ---------- quest card overlay ---------- */

  function buildCard() {
    if (cardEl || typeof document === 'undefined') return;
    cardEl = document.createElement('div');
    cardEl.className = 'overlay';
    cardEl.id = 'quest-card';
    cardEl.style.display = 'none';
    /* Keep the touch controls outside the card usable. */
    cardEl.style.pointerEvents = 'none';
    var box = document.createElement('div');
    box.className = 'menu-box controls-box';
    box.style.pointerEvents = 'auto';
    cardTitle = document.createElement('h1');
    cardTitle.className = 'title';
    cardTitle.setAttribute('aria-live', 'polite');
    cardGiver = document.createElement('p');
    cardGiver.className = 'help';
    cardObjective = document.createElement('p');
    cardObjective.className = 'subtitle';
    var btn = document.createElement('button');
    btn.className = 'big-btn';
    btn.id = 'quest-start';
    btn.type = 'button';
    btn.textContent = 'Start';
    btn.addEventListener('click', function () {
      if (cardQuest) startQuest(cardQuest);
    });
    var noBtn = document.createElement('button');
    noBtn.className = 'big-btn secondary';
    noBtn.id = 'quest-not-now';
    noBtn.type = 'button';
    noBtn.textContent = 'Not now';
    noBtn.addEventListener('click', function () {
      declineCard();
    });
    nextJob = document.createElement('button');
    nextJob.id = 'quest-next';
    nextJob.textContent = 'Next job';
    nextJob.type = 'button';
    nextJob.className = 'big-btn secondary';
    nextJob.addEventListener('click', function () {
      if (cardQuest) selectOffer((offers.indexOf(cardQuest) + 1) % offers.length);
    });
    box.appendChild(cardTitle);
    box.appendChild(cardGiver);
    box.appendChild(cardObjective);
    box.appendChild(btn);
    box.appendChild(nextJob);
    box.appendChild(noBtn);
    cardEl.appendChild(box);
    document.body.appendChild(cardEl);
    window.addEventListener('keydown', function (e) {
      if (!cardQuest) return;
      /* never act behind the pause menu or any other overlay */
      if (appState() !== 'play') return;
      if (e.target === nextJob || e.target === noBtn) return;
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        startQuest(cardQuest);
      }
    });
  }

  function selectOffer(index) {
    var quest = offers[index];
    cardQuest = quest;
    nextJob.style.display = offers.length > 1 ? '' : 'none';
    var count = offers.length > 1 ? 'Job ' + (index + 1) + ' of ' + offers.length + ' · ' : '';
    cardTitle.textContent = quest.title;
    cardGiver.textContent = count + quest.giverName;
    cardObjective.textContent = quest.objectiveText;
    if (quest.drivingHint && !onFoot()) cardObjective.textContent += ' ' + quest.drivingHint;
  }

  function openCard(quest) {
    buildCard();
    if (!cardEl) return;
    offers = quests().filter(function (q) {
      return q.giver === quest.giver && available(q);
    });
    selectOffer(0);
    cardEl.style.display = 'flex';
    refreshMarkers();
  }

  function closeCard() {
    cardQuest = null;
    if (cardEl) cardEl.style.display = 'none';
  }

  /* Not now: close the card and keep it closed while the car stays
     inside the giver marker; leaving the marker re-arms it. */
  function declineCard() {
    if (!cardQuest) return;
    dismissedPoi = cardQuest.giver;
    closeCard();
    refreshMarkers();
  }

  /* ---------- card 5: the arrival ---------- */

  /* Card 5 shows the arrival where it happens: his car at the entrance in
     the town, and Dad carried in by two paramedics. The app is put in the
     intro state so nothing in the live world updates underneath.
     Dismissed by input (click, tap, Space, Enter). */
  /* a hospital that has come down takes its patients in at a tent outside */
  function tent(hold) {
    if (!RC.triageTent || !RC.minimap3d) return null;
    var door = RC.minimap3d.destinations().filter(function (d) { return d.id === 'hospital'; })[0];
    var job = RC.ambulanceJobs && RC.ambulanceJobs.state;
    return door ? RC.triageTent.update(door, hold || !!card5 || !!job && /^(unload|wheel)$/.test(job.phase)) : null;
  }

  function showCard5() {
    if (card5 || !scene || typeof THREE === 'undefined' ||
        typeof document === 'undefined') return;
    var door = RC.minimap3d.destinations().filter(function (d) { return d.id === 'hospital'; })[0];
    if (!door) return;
    var outside = tent();
    if (outside) door = outside;
    var st = { cot: null, crew: null, vigCamera: null, savedCamera: null, cardEl: null, listeners: [] };
    card5 = st;

    if (RC.app && typeof RC.app.setState === 'function') {
      try { RC.app.setState('intro'); } catch (e) {}
    }
    if (RC.hud && typeof RC.hud.show === 'function') RC.hud.show(false);
    refreshMarkers();

    /* out from the entrance, and along the front */
    var b = RC.data.pois.hospital.building;
    var far = Math.hypot(door.x - b.x, door.z - b.z) || 1;
    var out = outside ? { x: 0, z: 1 } : { x: (door.x - b.x) / far, z: (door.z - b.z) / far };
    var side = { x: out.z, z: -out.x };
    function at(o, s) {
      return { x: door.x + out.x * o + side.x * s, z: door.z + out.z * o + side.z * s };
    }
    /* a tall screen is narrow: there the car is in front, the cot behind */
    var el = RC.core && RC.core.renderer && RC.core.renderer.domElement;
    var tall = !!el && el.clientHeight > el.clientWidth;
    var park = tall ? at(9.5, -1.6) : at(outside ? 6.5 : 9, -3);
    /* from outside he sees a whole car, also if he drove from inside it */
    st.cockpit = RC.camera.getMode() === 'cockpit';
    if (st.cockpit) RC.car.setCockpitView(false);
    RC.car.reset({ x: park.x, y: 0, z: park.z }, Math.atan2(-side.x, -side.z));

    var bed = tall ? at(5, 3) : at(6, 4.5);
    st.cot = RC.models.patientStretcher.create('dad');
    st.cot.root.position.set(bed.x, RC.car.groundHeight(bed.x, bed.z), bed.z);
    st.cot.root.rotation.y = Math.atan2(out.x, out.z);     /* head first to the door */
    st.crew = RC.models.ambulanceCrew.create(st.cot, true);
    scene.add(st.cot.root, st.crew.root);
    st.cot.transfer(1);
    if (RC.hospital && !outside) RC.hospital.handover(scene);
    var inside = tall ? at(3, 0.5) : at(3.5, 1), i;
    /* they take hold and set off, then hold the picture */
    for (i = 0; i < 235; i++) {
      st.crew.wheelTo(i < 200 ? bed.x : inside.x, i < 200 ? bed.z : inside.z, 1 / 30);
      st.crew.update(1 / 30);
    }

    var renderer = RC.core && RC.core.renderer;
    function aspect() {
      var el = renderer && renderer.domElement;
      return ((el && el.clientWidth) || window.innerWidth || 1) /
        ((el && el.clientHeight) || window.innerHeight || 1);
    }
    st.vigCamera = new THREE.PerspectiveCamera(50, aspect(), 0.1, 700);
    function frame() {
      /* further back on a tall screen, so that car and cot both fit */
      var narrow = st.vigCamera.aspect < 1;
      var look = narrow ? at(6, 0) : at(5.5, -0.1), from = narrow ? at(21, 2) : at(14, 3.2);
      st.vigCamera.position.set(from.x, narrow ? 4.6 : 3.4, from.z);
      st.vigCamera.lookAt(look.x, narrow ? 0.4 : 1, look.z);
      st.vigCamera.updateProjectionMatrix();
    }
    frame();
    st.savedCamera = RC.camera ? RC.camera.camera : null;
    if (RC.camera) RC.camera.camera = st.vigCamera;
    if (RC.core && typeof RC.core.onResize === 'function') {
      RC.core.onResize(function () {
        if (!card5 || !card5.vigCamera) return;
        card5.vigCamera.aspect = aspect();
        frame();
      });
    }

    var cards = data() && data().intro && data().intro.cards;
    var c5 = cards && cards[4] ? cards[4] : { title: '', text: '' };
    var el = document.createElement('div');
    el.id = 'mission-card5';
    el.style.cssText = 'position:fixed;left:0;right:0;bottom:2%;margin:0 auto;' +
      'width:fit-content;box-sizing:border-box;max-width:calc(100% - 16px);' +
      'background:rgba(10,12,16,0.72);color:#f2f2ee;padding:14px 20px;' +
      'border-radius:10px;text-align:center;z-index:40;pointer-events:none';
    var title = document.createElement('div');
    title.style.cssText = 'font:bold 20px sans-serif;margin-bottom:6px';
    title.textContent = c5.title || '';
    var body = document.createElement('div');
    body.style.cssText = 'font:15px sans-serif;line-height:1.45';
    body.textContent = rewardText(outside ?
      'The hospital is down. The doctors take Dad in at their tent outside. Mission passed.' : c5.text || '');
    var hint = document.createElement('div');
    hint.style.cssText = 'font:italic 12px sans-serif;opacity:0.75;margin-top:10px';
    hint.textContent = 'Click, tap, Space or Enter to continue';
    el.appendChild(title);
    el.appendChild(body);
    el.appendChild(hint);
    document.body.appendChild(el);
    st.cardEl = el;

    var onInput = function (e) {
      if (!card5) return;
      /* never dismiss behind the pause menu */
      if (appState() === 'pause') return;
      /* a click inside any overlay is UI interaction, not a continue
         gesture: the Resume click bubbles to window after closePause
         has already restored the state, so the state check above
         cannot catch it — keys are guarded by the state check alone */
      if (e && e.type === 'click' && e.target &&
          e.target.closest && e.target.closest('.overlay')) return;
      if (e && e.type === 'keydown') {
        if (e.code !== 'Space' && e.code !== 'Enter' &&
            e.key !== ' ' && e.key !== 'Enter') return;
        if (e.preventDefault) e.preventDefault();
      }
      dismissCard5();
    };
    window.addEventListener('click', onInput);
    window.addEventListener('keydown', onInput);
    st.listeners.push(['click', onInput], ['keydown', onInput]);
  }

  /* Restores the live world and camera; no save side effects. */
  function cleanupCard5() {
    var st = card5;
    if (!st) return;
    card5 = null;
    for (var i = 0; i < st.listeners.length; i++) {
      window.removeEventListener(st.listeners[i][0], st.listeners[i][1]);
    }
    if (st.cardEl && st.cardEl.parentNode) {
      st.cardEl.parentNode.removeChild(st.cardEl);
    }
    st.crew.dispose();
    st.cot.dispose();
    if (RC.camera && st.savedCamera) RC.camera.camera = st.savedCamera;
    if (st.cockpit) RC.car.setCockpitView(true);
  }

  function rewardText(text) {
    return RC.save && RC.save.missionReward ? text + '  +$' + RC.save.missionReward : text;
  }

  /* Card-5 dismiss: save the intro as seen, unlock the givers, resume. */
  function dismissCard5() {
    if (!card5) return;
    cleanupCard5();
    if (RC.save && typeof RC.save.markIntroSeen === 'function') {
      RC.save.markIntroSeen();
    }
    refreshMarkers();
    if (RC.app && typeof RC.app.setState === 'function') {
      try { RC.app.setState('play'); } catch (e) {}
    }
  }

  /* ---------- ambulance escort ---------- */

  function escortNodeIds() {
    var r = RC.data && RC.data.routes;
    var ids = r && r.ambulanceRoute;
    return (ids && ids.length) ? ids : ESCORT_NODES;
  }

  function laneOffset() {
    var v = RC.world && RC.world.laneOffset;
    return (typeof v === 'number' && v > 0) ? v : LANE_FALLBACK;
  }

  /* Route waypoints in the RIGHT lane, same convention as traffic:
     right of travel = (-fz, fx), lane center one offset right of the
     road centre. Graph nodes sit on centre lines, so each interior
     node is shifted by the right of its averaged travel direction.
     The first leg runs from the hospital driveway toward C33;
     the final point holds the right lane of the last road segment,
     projected abreast of the clinic and kept inside its marker. */
  function escortWaypoints() {
    var p = pois();
    var graph = RC.world && RC.world.graph;
    if (!p || !graph || !graph.nodes) return null;
    var ids = escortNodeIds();
    var nodes = [];
    for (var i = 0; i < ids.length; i++) {
      var n = graph.nodes[ids[i]];
      if (!n) return null;
      nodes.push({ x: n.x, z: n.z });
    }
    if (!nodes.length) return null;
    var off = laneOffset();
    var pts = [{ x: p.hospital.x, z: p.hospital.z }];
    for (var j = 0; j < nodes.length; j++) {
      var prev = j === 0 ? pts[0] : nodes[j - 1];
      var next = j === nodes.length - 1 ?
        { x: p.clinic.x, z: p.clinic.z } : nodes[j + 1];
      var ax = nodes[j].x - prev.x, az = nodes[j].z - prev.z;
      var bx = next.x - nodes[j].x, bz = next.z - nodes[j].z;
      var la = Math.sqrt(ax * ax + az * az) || 1;
      var lb = Math.sqrt(bx * bx + bz * bz) || 1;
      var fx = ax / la + bx / lb, fz = az / la + bz / lb;
      var lf = Math.sqrt(fx * fx + fz * fz) || 1;
      fx /= lf; fz /= lf;
      pts.push({ x: nodes[j].x - fz * off, z: nodes[j].z + fx * off });
    }
    var last = nodes[nodes.length - 1];
    var before = nodes.length > 1 ? nodes[nodes.length - 2] : pts[0];
    var dx = last.x - before.x, dz = last.z - before.z;
    var dl = Math.sqrt(dx * dx + dz * dz) || 1;
    dx /= dl; dz /= dl;
    var lx = last.x - dz * off, lz = last.z + dx * off;
    var along = (p.clinic.x - lx) * dx + (p.clinic.z - lz) * dz;
    var ex = lx + dx * along, ez = lz + dz * along;
    var cdx = ex - p.clinic.x, cdz = ez - p.clinic.z;
    if (cdx * cdx + cdz * cdz > p.clinic.radius * p.clinic.radius) {
      ex = p.clinic.x; ez = p.clinic.z;
    }
    pts.push({ x: ex, z: ez });
    return pts;
  }

  function spawnAmbulance() {
    despawnAmbulance();
    escortArrived = false;
    var pts = escortWaypoints();
    if (!pts || !scene || !RC.models || !RC.models.vehicles ||
        typeof RC.models.vehicles.ambulance !== 'function') return;
    var mesh = RC.models.vehicles.ambulance();
    /* The player can park anywhere in Dispatch, including across the
       driveway. Start along the first leg beyond their whole camera
       orbit, keeping the rear bumper clear even when facing east. */
    var car = RC.car && RC.car.state && RC.car.state.pos;
    if (inside(car, pois().hospital)) {
      var start = pts[0];
      var dx = pts[1].x - start.x, dz = pts[1].z - start.z;
      var length = Math.sqrt(dx * dx + dz * dz) || 1;
      var along = ((car.x - start.x) * dx + (car.z - start.z) * dz) / length;
      var camera = RC.data.tuning && RC.data.tuning.camera;
      var clearance = (camera ? camera.chaseDistance : 8) + mesh.userData.size.z / 2 + 1;
      var advance = Math.max(0, along + clearance);
      start.x += dx / length * advance;
      start.z += dz / length * advance;
    }
    mesh.name = 'quest-ambulance';
    if (mesh.crew) mesh.crew.forEach(function (one) { one.visible = true; });
    mesh.position.set(pts[0].x, 0, pts[0].z);
    scene.add(mesh);
    /* Solid to the player's car while it exists: registered as a movable
       static, tested per frame from its live pose (it drives the route). */
    if (RC.car && typeof RC.car.addDynamicStatic === 'function') {
      RC.car.addDynamicStatic(mesh);
    }
    ambulance = {
      mesh: mesh, pts: pts, idx: 1,
      x: pts[0].x, z: pts[0].z, heading: 0, arrived: false, holding: false
    };
    syncAmbulance(pts[1]);
  }

  /* the escort ambulance is his own: neither seen nor solid in a shared game */
  function parkEscort(here) {
    if (!ambulance) return;
    ambulance.mesh.visible = here;
    if (!RC.car) return;
    var solid = here ? RC.car.addDynamicStatic : RC.car.removeDynamicStatic;
    if (solid) solid(ambulance.mesh);
  }

  function despawnAmbulance() {
    if (ambulance && ambulance.mesh && scene) {
      if (RC.car && typeof RC.car.removeDynamicStatic === 'function') {
        RC.car.removeDynamicStatic(ambulance.mesh);
      }
      scene.remove(ambulance.mesh);
    }
    ambulance = null;
  }

  function syncAmbulance(target) {
    if (!ambulance) return;
    if (target) {
      var dx = target.x - ambulance.x, dz = target.z - ambulance.z;
      if (dx * dx + dz * dz > 0.0001) {
        /* models face -Z at rotationY 0; forward = (-sin h, -cos h) */
        var way = Math.atan2(-dx, -dz);
        var off = Math.atan2(Math.sin(way - ambulance.heading), Math.cos(way - ambulance.heading));
        /* after a crash it steers back, on the route it turns at the corner */
        if (ambulance.shaken && Math.abs(off) > ambulance.turn) {
          ambulance.heading += Math.sign(off) * ambulance.turn;
        } else {
          ambulance.heading = way;
          ambulance.shaken = false;
        }
      }
    }
    ambulance.mesh.position.set(ambulance.x, 0, ambulance.z);
    ambulance.mesh.rotation.y = ambulance.heading;
  }

  function updateAmbulance(dt, car) {
    var a = ambulance;
    if (!a || a.arrived) return;
    /* Lightbar: alternate the red and blue lamps the way traffic.js
       flashLights does for dispatched siren units, so the escort reads
       as an emergency vehicle while it drives. */
    ambFlashT += dt;
    var flashOn = (ambFlashT * 3) % 1 < 0.5;
    var bar = a.mesh.userData && a.mesh.userData.lightbar;
    if (bar && bar.red && bar.blue) {
      bar.red.emissiveIntensity = flashOn ? 1.5 : 0.05;
      bar.blue.emissiveIntensity = flashOn ? 0.05 : 1.5;
    }
    if (RC.car && RC.car.sliding && RC.car.sliding(a.mesh)) {
      /* hit: it goes on from where it comes to stand */
      a.x = a.mesh.position.x;
      a.z = a.mesh.position.z;
      a.heading = a.mesh.rotation.y;
      a.shaken = true;
      return;
    }
    a.turn = AMB_TURN * dt;
    var target = a.pts[a.idx];
    var dx = target.x - a.x, dz = target.z - a.z;
    var d = Math.sqrt(dx * dx + dz * dz);
    var step = AMB_SPEED * dt;
    var playerDist = car ?
      Math.sqrt((car.x - a.x) * (car.x - a.x) + (car.z - a.z) * (car.z - a.z)) : 0;
    /* the wait rule applies only when the player falls BEHIND: a player
       ahead of the ambulance never stalls the escort */
    var fx = -Math.sin(a.heading), fz = -Math.cos(a.heading);
    var behind = car ? (car.x - a.x) * fx + (car.z - a.z) * fz < 0 : false;
    var far = playerDist > FOLLOW_M && behind;

    if (a.holding) {
      /* waiting at the turn for the player to catch up */
      if (far) return;
      a.holding = false;
    }
    if (d <= step || d < 0.01) {
      a.x = target.x;
      a.z = target.z;
      a.idx++;
      if (a.idx >= a.pts.length) {
        a.arrived = true;
        syncAmbulance(null);
        return;
      }
      if (far) {
        /* reached the next turn while the player is far behind: wait here */
        a.holding = true;
        syncAmbulance(null);
        return;
      }
      syncAmbulance(a.pts[a.idx]);
      return;
    }
    a.x += dx / d * step;
    a.z += dz / d * step;
    syncAmbulance(target);
  }

  function ambulanceInside(poi) {
    if (!ambulance || !poi) return false;
    var dx = ambulance.x - poi.x, dz = ambulance.z - poi.z;
    return dx * dx + dz * dz <= poi.radius * poi.radius;
  }

  /* ---------- quest flow ---------- */

  function startQuest(quest) {
    closeCard();
    pickedUp = false;
    activeQuest = quest;
    if (quest.id === 'ambulanceEscort') spawnAmbulance();
    refreshMarkers();
  }

  function passQuest() {
    var quest = activeQuest;
    if (!quest) return;
    /* Continue at a delivery point that also offers jobs should leave
       the player in free roam until they leave and return. */
    dismissedPoi = quest.destination;
    activeQuest = null;
    despawnAmbulance();
    if (RC.save && typeof RC.save.markQuestCompleted === 'function') {
      RC.save.markQuestCompleted(quest.id);
    }
    /* the pass screen first, then the marker refresh, so the HUD
       arrow clears instead of pointing at a giver behind the overlay */
    if (RC.app && typeof RC.app.showPassed === 'function') {
      RC.app.showPassed(rewardText(quest.successText));
    }
    refreshMarkers();
  }

  function restartActive() {
    if (cardQuest) {
      closeCard();
      refreshMarkers();
      return true;
    }
    if (!activeQuest) return false;
    pickedUp = false;
    if (activeQuest.id === 'ambulanceEscort') spawnAmbulance();
    refreshMarkers();
    return true;
  }

  /* ---------- shell lifecycle ---------- */

  function init(sc) {
    scene = sc || null;
    buildCard();
  }

  function startRound() {
    activeQuest = null;
    cardQuest = null;
    cleanupCard5();
    lastState = null;
    escortArrived = false;
    dismissedPoi = null;
    despawnAmbulance();
    closeCard();
    refreshMarkers();
  }

  function stopRound() {
    activeQuest = null;
    cardQuest = null;
    cleanupCard5();
    lastState = null;
    escortArrived = false;
    dismissedPoi = null;
    despawnAmbulance();
    closeCard();
    hideAllMarkers();
    syncEscortMarker();
    syncHudArrow();
  }

  function update(dt, carState) {
    if (!scene || !carState) return;
    var st = appState();
    if (st !== 'play') return;
    var isSolo = solo();
    if (isSolo !== wasSolo) {
      /* joining or leaving a shared game: the markers and the arrow change */
      wasSolo = isSolo;
      closeCard();           /* an open offer does not follow him */
      parkEscort(isSolo);
      refreshMarkers();
      syncHudArrow();
    }
    if (!isSolo) return;   /* the solo story freezes in a shared game */
    var foot = onFoot();
    if (foot !== wasOnFoot) {
      wasOnFoot = foot;
      closeCard();
      refreshMarkers();
    }
    if (st !== lastState) {
      /* the play state was entered outside this module (round start,
         intro handoff, pass dismissal): re-evaluate the markers */
      lastState = st;
      refreshMarkers();
    }
    syncHudArrow();
    tent();
    var car = carState.pos;
    var speed = kmh(carState);
    var p = pois();
    if (!p) return;

    /* intro hospital run: entering the radius at any speed raises the
       card-5 vignette (reach trigger); the vignette puts the app in
       the intro state, so this loop stops running until dismissal */
    if (!introSeen()) {
      if (!card5 && inside(car, p.hospital)) showCard5();
      return;
    }

    var pos = foot ? RC.player.state.pos : car;
    if (dismissedPoi && !inside(pos, p[dismissedPoi])) dismissedPoi = null;
    /* Walking or driving away without choosing closes the offer. */
    if (cardQuest) {
      var gp = p[cardQuest.giver];
      if (!inside(pos, gp)) {
        closeCard();
        refreshMarkers();
      }
      return;
    }

    if (activeQuest) {
      var step = currentStep();
      var dest = p[step.poi];
      if (activeQuest.id === 'ambulanceEscort') {
        updateAmbulance(dt, car);
        syncEscortMarker();
        if (ambulance && ambulance.arrived !== escortArrived) {
          /* it reached the clinic endpoint: swap the moving marker
             for the static clinic column and retarget map and arrow */
          escortArrived = ambulance.arrived;
          refreshMarkers();
        }
        /* success is a reach: player and ambulance both inside the
           clinic marker, at any speed */
        if (inside(car, dest) && ambulanceInside(dest)) passQuest();
        return;
      }
      if (step.type === 'foot') {
        var stop = pickedUp ? p.onFootQuest.dropOff : p.onFootQuest.store;
        if (!foot || !inside(pos, dest, stop.radius)) return;
      } else if (foot || speed >= step.belowKmh || !inside(car, dest)) {
        return;
      }
      if (step === activeQuest.triggers.pickup) {
        pickedUp = true;
        refreshMarkers();
      } else {
        passQuest();
      }
      return;
    }

    /* givers: stop inside one to open its card; a card closed with
       Not now stays closed until the car leaves that marker */
    var list = quests();
    for (var i = 0; i < list.length; i++) {
      var q = list[i];
      if (q.giver === dismissedPoi || !inside(pos, p[q.giver])) continue;
      if (available(q) && (foot || speed < STOP_KMH)) {
        openCard(q);
        return;
      }
    }
  }

  return {
    init: init,
    startRound: startRound,
    stopRound: stopRound,
    update: update,
    isActive: isActive,
    getMarker: getMarker,
    objectiveTarget: objectiveTarget,
    getObjective: getObjective,
    /* for a job that stops at a giver: its card waits until he has left */
    passBy: function (id) { dismissedPoi = id; },
    /* for the optional jobs (js/jobs.js), which make way for a mission */
    active: function () { return !!activeQuest; },
    busy: function () { return !!(activeQuest || cardQuest || card5) || !introSeen(); },
    makeMarker: makeMarkerGroup,
    restartActive: restartActive
  };
})();
