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
 * Quest cards: Next job switches between offers at the same stop.
 * The interact key inside a giver radius, stopped below 5 km/h,
 * opens its card (title, giver, objective); stopping alone opens
 * nothing, and another control owns the key when it shows one. While
 * an offer waits here, prompt() feeds the HUD's action button and a
 * Press E line (showGiverLine), so a phone player can open the card
 * too. Start begins the quest and
 * shows the destination marker, Not now closes the card and keeps it
 * closed until the car has left the marker. One quest active at a
 * time, replayable, no fail state. Passing shows RC.app.showPassed
 * with the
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
 * reach: the player and the ambulance both inside the clinic radius,
 * at any speed.
 *
 * Markers: a ground ring plus a tall light column at the POI, in the
 * tracked violet (js/mission-guide.js) so no shop ring or landmark wears
 * it, readable from a block away. The minimap dot and the HUD arrow
 * (RC.hud.setTarget) point at the current target: the hospital during
 * the intro run, an accepted quest's destination or an accepted
 * job's target — and during the escort, the ambulance itself until it
 * reaches the clinic, where the marker sits while it drives. Unaccepted
 * work points nowhere: no nearest giver, no browsed card, no offer
 * waiting to be taken.
 *
 * Tracking: one mission is tracked at a time, chosen in the trip map's
 * Missions list (js/mission-overview.js) and held in js/mission-guide.js.
 * While tracking is switched off, the markers, the minimap dot, the HUD
 * arrow and the objective line clear (trackedOff()), but the mission
 * itself runs on: reaching its trigger still passes it. objectiveLine()
 * stays readable for the list. objectiveTarget() carries the stable
 * mission id (.mission) that route, compass, marker, HUD and turn
 * guidance share across the mission's steps; trackTarget() says where
 * tracking a listed mission leads.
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

  var STOP_KMH = 5;        /* a giver card wants him stopped */
  var MARKER_Y = 0.06;    /* above road paint (0.03) and ribbons (0.02) */
  /* the tracked objective's violet: unlike any shop ring, badge or landmark */
  var COLOR_TRACKED = 0xb388ff;

  var PLACE_NAMES = { hospital: 'Hospital', clinic: 'Clinic', blueHouse: 'Blue house',
    airport: 'Airport', station: 'Station', shop: 'Corner shop' };

  var scene = null;
  var wasHeld = false;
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
  var interactPressed = RC.interactPrompt.watch(function () { return appState() === 'play'; });
  var giverLine = RC.interactPrompt.line('giver-line');

  function data() {
    return (RC.data && RC.data.missions) || null;
  }

  function pois() {
    return (RC.data && RC.data.pois) || null;
  }

  function introSeen() {
    return !!(RC.save && RC.save.load && RC.save.load().introSeen);
  }

  /* the opening story is told in a game of his own only */
  function storyDue() {
    return !held() && !introSeen();
  }

  function appState() {
    return (RC.app && typeof RC.app.getState === 'function') ?
      RC.app.getState() : null;
  }

  /* The story and the jobs are his own: in a game of his own, and in a
     dedicated city, which holds them for him. In a browser's shared game
     they freeze and pick up where they were when he leaves. */
  function held() {
    return !!(RC.lanMissions && RC.lanMissions.shared());
  }

  function solo() {
    return !(RC.lan && RC.lan.role) || held();
  }

  /* tracking switched off in js/mission-guide.js: no marker, dot, arrow
     or objective line, while the mission itself runs on */
  function trackedOff() {
    return !!(RC.missionGuide && typeof RC.missionGuide.off === 'function' &&
      RC.missionGuide.off());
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
    return playerReady() && RC.missionRules.available(q, onFoot());
  }

  function currentStep() {
    return RC.missionRules.step(activeQuest, pickedUp);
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

  function inside(pos, poi) {
    return RC.missionRules.within(pos, poi);
  }

  function kmh(carState) {
    return Math.abs(carState.speed || 0) * 3.6;
  }

  /* ---------- giver offers ---------- */

  /* the quest whose giver is here and offering, or null: inside the
     radius, available, and he is on foot or stopped */
  function offerHere() {
    var p = pois();
    var ps = RC.player && RC.player.state;
    if (!p || !ps || !ps.pos) return null;
    var foot = onFoot();
    var pos = foot ? ps.pos : RC.car && RC.car.state ? RC.car.state.pos : null;
    if (!pos) return null;
    var speed = foot || !RC.car || !RC.car.state ? 0 : kmh(RC.car.state);
    var list = quests();
    for (var i = 0; i < list.length; i++) {
      var q = list[i];
      if (q.giver === dismissedPoi || !inside(pos, p[q.giver])) continue;
      if (available(q) && (foot || speed < STOP_KMH)) return q;
    }
    return null;
  }

  /* one press does one thing: another control owns the interact key
     when it shows one. The HUD names the owner every frame; without a
     HUD (tests, early boot) ask the job prompt and the ammo counter
     directly. */
  function keyTaken() {
    var job = RC.jobs && typeof RC.jobs.prompt === 'function' ? RC.jobs.prompt() : null;
    if (job && job.button) return true;
    var ps = RC.player && RC.player.state;
    if (RC.legacyShopRooms && RC.data && RC.data.pois && ps &&
        RC.legacyShopRooms.atCounter('buildings.shop', RC.data.pois.shop, ps)) return true;
    if (RC.hud && typeof RC.hud.ownsInteract === 'function') {
      var owner = RC.hud.ownsInteract();
      return !!owner && owner !== 'giver';
    }
    return false;
  }

  /* what the interact key would open here, for the HUD's action button
     and the Press E line: a giver's card, or null */
  function prompt() {
    if (!solo() || appState() !== 'play' || storyDue() || card5 ||
        activeQuest || cardQuest || keyTaken()) return null;
    return offerHere() ? { text: 'hear the job offer', button: 'Offer' } : null;
  }

  /* the line that says the interact key opens the card */
  function showGiverLine() {
    var p = prompt();
    giverLine(p ? RC.interactPrompt.words(p) : '');
  }

  /* What can be looked up on a map, and how each stands. The jobs are
     there once the opening story is told, and not in a browser's shared
     game, where nothing of either runs. */
  function listed() {
    if (!solo()) return { missions: [], jobs: false };
    if (storyDue()) {
      return { missions: [{ id: 'hospitalDrive', title: data().intro.cards[3].title, giver: '',
        place: 'hospital', status: 'Active' }], jobs: false };
    }
    return { jobs: true, missions: quests().map(function (q) {
      var status = activeQuest === q ? 'Active' :
        activeQuest ? 'Finish your current mission first' :
        !available(q) ? 'Come by car' :
        RC.save.isQuestCompleted(q.id) ? 'Done, can be played again' : 'Available';
      return { id: q.id, title: q.title, giver: q.giverName, place: q.giver, status: status };
    }) };
  }

  /* ---------- markers ---------- */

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
    var g = makeMarkerGroup(COLOR_TRACKED);
    g.position.set(p.x, 0, p.z);
    g.visible = false;
    scene.add(g);
    return g;
  }

  /* The escort target marker rides the ambulance while it drives, so
     the player always has something to steer by. */
  function buildEscortMarker() {
    if (escortMarker || !scene) return;
    escortMarker = makeMarkerGroup(COLOR_TRACKED);
    escortMarker.name = 'escort-marker';
    escortMarker.visible = false;
    scene.add(escortMarker);
  }

  function syncEscortMarker() {
    var on = !!(solo() && !trackedOff() && activeQuest && activeQuest.id === 'ambulanceEscort' &&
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
    marker.children.forEach(function (part) { part.material.color.setHex(COLOR_TRACKED); });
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
    if (!solo() || trackedOff()) return [];
    var st = appState();
    if (card5) return [];
    if (storyDue()) {
      return st === 'play' ? ['hospital'] : [];
    }
    if (activeQuest) {
      if (activeQuest.id === 'ambulanceEscort' && ambulance &&
          !ambulance.arrived) {
        return [];
      }
      return [currentStep().poi];
    }
    /* a browsed card and free roam are not acceptance: no marker */
    return [];
  }

  function refreshMarkers() {
    hideAllMarkers();
    var list = visiblePois();
    for (var i = 0; i < list.length; i++) showMarker(list[i]);
    syncEscortMarker();
    syncHudArrow();
  }

  /* ---------- HUD polls ---------- */

  /* the running mission's text, for the HUD and the Missions list */
  function objectiveLine() {
    if (!solo()) return '';
    if (card5) return '';
    if (storyDue()) return cardText(3);
    if (activeQuest) return pickedUp ? activeQuest.afterPickupText : activeQuest.objectiveText;
    return RC.jobs ? RC.jobs.objective() : '';
  }

  function getObjective() {
    if (trackedOff()) return '';
    /* the story's line waits for play, as the HUD is hidden in the intro */
    if (storyDue() && appState() !== 'play') return '';
    return objectiveLine();
  }

  /* The one target everything points at: the minimap dot, the HUD
     arrow and, during the escort, the moving marker. */
  function currentTarget() {
    if (!solo() || trackedOff()) return null;
    var p = pois();
    if (!p || card5) return null;
    var st = appState();
    if (storyDue()) {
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
    /* an accepted job points at its own target; a browsed card, an
       offer and free roam point nowhere */
    var job = RC.jobs && RC.jobs.target();
    if (job) return { x: job.x, z: job.z };
    return null;
  }

  function getMarker() {
    return currentTarget();
  }

  /* Where a running mission or job wants him, for the satnav to lead there
     (js/mission-guide.js): { key, x, z, name, radius, mission }, or null
     while he is free to choose. mission is the stable id the route,
     compass, marker, HUD and turn guidance share across its steps. */
  function objectiveTarget() {
    if (!solo()) return null;
    var p = pois();
    if (!p || card5 || cardQuest) return null;
    function at(id, name, mission) {
      var q = p[id];
      return q ? { key: id, x: q.x, z: q.z, name: name, radius: q.radius, mission: mission } : null;
    }
    if (storyDue()) {
      return appState() === 'intro' ? null : at('hospital', 'Hospital', 'hospitalDrive');
    }
    if (activeQuest) {
      if (activeQuest.id === 'ambulanceEscort' && ambulance && !ambulance.arrived) {
        return { key: 'escort', x: ambulance.x, z: ambulance.z, name: 'Ambulance', radius: 12,
          mission: activeQuest.id };
      }
      var id = currentStep().poi;
      return at(id, PLACE_NAMES[id] || activeQuest.title, activeQuest.id);
    }
    /* an accepted job leads; an offer waiting to be taken (pickup)
       never feeds the route */
    var job = RC.jobs && RC.jobs.target();
    return job ? { key: job.x + ',' + job.z, x: job.x, z: job.z, name: job.name || 'Objective',
      radius: 6, mission: jobMission() } : null;
  }

  /* the stable id of an accepted job, as the map's list names it */
  function jobMission() {
    var active = RC.jobs && RC.jobs.active;
    if (active && active === RC.ambulanceJobs) return 'ambulanceCalls';
    if (active && active === RC.taxi) return 'taxiFare';
    return 'job';
  }

  /* Where tracking a mission from the Missions list or the map leads:
     the running mission at its current step, an available one to its
     giver (giver: true) without starting it. Null when there is nothing
     to lead to — another mission is running, or it cannot be taken. */
  function trackTarget(id) {
    if (!solo()) return null;
    var p = pois();
    if (!p) return null;
    function at(poiId, name, mission, giver) {
      var q = p[poiId];
      return q ? { key: poiId, x: q.x, z: q.z, name: name, radius: q.radius,
        mission: mission, giver: !!giver } : null;
    }
    var running = objectiveTarget();
    var runningId = running && (running.mission || running.key);
    if (runningId && runningId !== id) return null;   /* one mission at a time */
    if (id === 'hospitalDrive') {
      return storyDue() ? at('hospital', 'Hospital', 'hospitalDrive') : null;
    }
    var q = questById(id);
    if (q) {
      if (activeQuest === q) return running;         /* its current step */
      if (activeQuest || card5 || cardQuest || !available(q)) return null;
      return at(q.giver, q.giverName || q.title, q.id, true);
    }
    if (id === 'ambulanceCalls' || id === 'taxiFare') {
      if (runningId === id) return running;          /* the job is running */
      if (runningId) return null;
      if (id === 'ambulanceCalls') {
        return at('hospital', 'Dispatch at the hospital', id, true);
      }
      var fare = RC.jobs && typeof RC.jobs.pickup === 'function' ? RC.jobs.pickup() : null;
      return fare ? { key: 'fare', x: fare.x, z: fare.z, name: fare.name || 'Taxi fare',
        radius: 6, mission: id, giver: true } : null;
    }
    return null;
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
    if (st.cockpit) {
      RC.camera.setMode('chase', true);
      RC.car.setCockpitView(false);
    }
    RC.car.reset({ x: park.x, y: 0, z: park.z }, Math.atan2(-side.x, -side.z));
    RC.player.update(0);       /* nobody else takes him along while this plays */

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
    if (st.cockpit) {
      RC.camera.setMode('cockpit', true);
      RC.car.setCockpitView(true);
    }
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

  function laneOffset() {
    var v = RC.world && RC.world.laneOffset;
    return (typeof v === 'number' && v > 0) ? v : RC.missionRules.LANE;
  }

  function escortWaypoints() {
    var p = pois();
    var graph = RC.world && RC.world.graph;
    if (!p || !graph || !graph.nodes) return null;
    var routes = RC.data && RC.data.routes;
    return RC.missionRules.escortRoute(p, graph.nodes, routes && routes.ambulanceRoute, laneOffset());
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
      var camera = RC.data.tuning && RC.data.tuning.camera;
      RC.missionRules.clearStart(pts, car,
        (camera ? camera.chaseDistance : 8) + mesh.userData.size.z / 2 + 1);
    }
    mesh.name = 'quest-ambulance';
    if (RC.vehicleCabins) RC.vehicleCabins.board(mesh);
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
    if (target) RC.missionRules.face(ambulance, target);
    ambulance.mesh.position.set(ambulance.x, 0, ambulance.z);
    ambulance.mesh.rotation.y = ambulance.heading;
  }

  /* Lightbar: alternate the red and blue lamps the way traffic.js
     flashLights does for dispatched siren units, so the escort reads
     as an emergency vehicle while it drives. */
  function flash(dt) {
    ambFlashT += dt;
    var flashOn = (ambFlashT * 3) % 1 < 0.5;
    var bar = ambulance.mesh.userData && ambulance.mesh.userData.lightbar;
    if (bar && bar.red && bar.blue) {
      bar.red.emissiveIntensity = flashOn ? 1.5 : 0.05;
      bar.blue.emissiveIntensity = flashOn ? 0.05 : 1.5;
    }
  }

  function updateAmbulance(dt, car) {
    var a = ambulance;
    if (!a || a.arrived) return;
    flash(dt);
    if (RC.car && RC.car.sliding && RC.car.sliding(a.mesh)) {
      /* hit: it goes on from where it comes to stand */
      a.x = a.mesh.position.x;
      a.z = a.mesh.position.z;
      a.heading = a.mesh.rotation.y;
      a.shaken = true;
      return;
    }
    RC.missionRules.drive(a, dt, car);
    syncAmbulance(null);
  }

  /* a dedicated city drives the escort and says where it is */
  function followAmbulance(dt, said) {
    var a = ambulance;
    if (!a || !said) return;
    flash(dt);
    a.x = said[0];
    a.z = said[1];
    a.heading = said[2];
    a.arrived = said[3];
    syncAmbulance(null);
  }

  /* ---------- quest flow ---------- */

  function questById(id) {
    return quests().filter(function (q) { return q.id === id; })[0] || null;
  }

  function begin(quest) {
    closeCard();
    pickedUp = false;
    activeQuest = quest;
    /* starting a mission tracks it, whatever was switched off */
    if (RC.missionGuide && typeof RC.missionGuide.follow === 'function') {
      RC.missionGuide.follow();
    }
    if (quest.id === 'ambulanceEscort') spawnAmbulance();
  }

  function startQuest(quest) {
    if (held()) {
      /* it starts when the city says so; meanwhile the card stays away */
      dismissedPoi = quest.giver;
      closeCard();
      RC.lanMissions.claim(['start', quest.id]);
    } else begin(quest);
    refreshMarkers();
  }

  /* what the dedicated city holds for him is what is on */
  function adopt() {
    var said = RC.lanMissions.state().quest;
    var quest = said && questById(said[0]);
    if (!quest) {
      if (!activeQuest) return;
      activeQuest = null;
      despawnAmbulance();
    } else {
      if (activeQuest === quest && pickedUp === said[1]) return;
      if (activeQuest !== quest) begin(quest);
      pickedUp = said[1];
    }
    refreshMarkers();
  }

  /* the dedicated city says he has done it */
  function paid(id) {
    activeQuest = questById(id);
    passQuest();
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
    if (held()) RC.lanMissions.claim(['start', activeQuest.id]);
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
    var interact = interactPressed();
    showGiverLine();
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
    if (held() !== wasHeld) {
      /* the city's mission stays with the city when he goes */
      if (wasHeld) { activeQuest = null; despawnAmbulance(); refreshMarkers(); }
      wasHeld = held();
    }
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
    if (storyDue()) {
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

    if (held()) adopt();
    if (activeQuest) {
      if (activeQuest.id === 'ambulanceEscort') {
        if (held()) followAmbulance(dt, RC.lanMissions.state().quest[2]);
        else updateAmbulance(dt, car);
        syncEscortMarker();
        if (ambulance && ambulance.arrived !== escortArrived) {
          /* it reached the clinic endpoint: swap the moving marker
             for the static clinic column and retarget map and arrow */
          escortArrived = ambulance.arrived;
          refreshMarkers();
        }
      }
      var who = { pos: pos, foot: foot, kmh: speed };
      if (!RC.missionRules.reached(p, activeQuest, pickedUp, who, ambulance)) return;
      if (held()) RC.lanMissions.claim(['step']);
      else if (currentStep() === activeQuest.triggers.pickup) {
        pickedUp = true;
        refreshMarkers();
      } else passQuest();
      return;
    }

    /* givers: the interact key inside one opens its card; stopping
       alone opens nothing, and another control owns the key when it
       shows one. A card closed with Not now stays closed until the
       car leaves that marker. */
    var offer = offerHere();
    if (offer && interact && !keyTaken()) {
      openCard(offer);
      return;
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
    trackTarget: trackTarget,
    getObjective: getObjective,
    objectiveLine: objectiveLine,
    /* markers, dot and arrow follow a tracking change at once */
    refresh: refreshMarkers,
    listed: listed,
    /* for a job that stops at a giver: its card waits until he has left */
    passBy: function (id) { dismissedPoi = id; },
    /* for the optional jobs (js/jobs.js), which make way for a mission */
    active: function () { return !!activeQuest; },
    busy: function () { return !!(activeQuest || cardQuest || card5) || storyDue(); },
    paid: paid,
    makeMarker: makeMarkerGroup,
    /* what the interact key would open here, for the HUD button */
    prompt: prompt,
    restartActive: restartActive
  };
})();
