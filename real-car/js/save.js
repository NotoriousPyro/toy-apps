/* Real Car — save: progress, settings, wallet, garage, owned cars, loot
 * and sales of loot in localStorage.
 * The wallet (starting cash) pays corner-shop restocks, dealership stock,
 * garage work and the busted fine; owned-car records keep model and last
 * parked pose; it all persists across reloads like the other fields. */
window.RC = window.RC || {};
RC.save = (function () {
  'use strict';

  var KEY = 'real-car-v1';
  var defaults = {
    roundsCompleted: 0,
    muted: false,
    showFPS: true,
    fpsOnByDefault: true, /* saves without it are from when FPS was off by default */
    cameraMode: 'chase',
    physicsDetail: 'auto', /* small rubble: js/physics-detail.js */
    cameraDistance: null, /* m behind the car he chose with V or the wheel; null: tuning default */
    ammoCaches: null,     /* { seed } of js/ammo-caches.js */
    aimView: 'first',     /* on foot: 'first' person sights or over the 'shoulder' */
    introSeen: false,
    /* the mission whose tracking is switched off (js/mission-guide.js) */
    trackingOff: null,
    controlsSeen: false,
    wallet: 200,          /* starting cash; restocks and fines draw from it */
    ownedCars: [],        /* dealership records: id, model, variant and pose */
    loot: [],             /* the stolen things carried - used by js/loot.js */
    robbed: {},           /* by house, the indexes of its things that are gone - js/loot.js */
    bunkerFound: false,   /* he has been in the army bunker - js/army-bunker.js */
    warhead: 0,           /* s until the bunker cradle has one again - js/warhead.js */
    fenced: [],           /* records of sold loot - used by js/fence.js */
    heist: 0,             /* stolen cash not yet got away with - js/bank-robbery.js */
    garage: null,         /* garage state (damage, upgrades, plate) - owned by js/garage.js */
    carParts: {},         /* by car, its tuning parts - js/tuning-parts.js */
    quests: {}
  };
  var data = null;

  /* a fresh save: the defaults, with fresh maps so marking a quest or
     buying a car never mutates the exported defaults object */
  function freshData() {
    var d = {};
    for (var k in defaults) {
      if (k === 'quests' || k === 'ownedCars' || k === 'loot' ||
          k === 'robbed' || k === 'fenced' || k === 'garage' || k === 'carParts') continue;
      d[k] = defaults[k];
    }
    d.quests = {};
    d.ownedCars = [];
    d.loot = [];
    d.robbed = {};
    d.fenced = [];
    d.garage = null;
    d.carParts = {};
    return d;
  }

  /* merge a parsed save into the live data IN PLACE: app.js,
     settings.js and garage.js hold the load() result (and
     data.garage) across the session, so replacing the object would
     strand their writes. A wallet that is not a number falls back to
     the starting cash. */
  function absorb(parsed) {
    if (!data || !parsed || typeof parsed !== 'object') return;
    for (var k in defaults) {
      if (k === 'quests' || k === 'ownedCars' || k === 'loot' ||
          k === 'robbed' || k === 'fenced' || k === 'garage' || k === 'carParts') continue;
      if (typeof parsed[k] === 'undefined') continue;
      if (k === 'wallet' &&
          (typeof parsed[k] !== 'number' || !isFinite(parsed[k]))) continue;
      data[k] = parsed[k];
    }
    /* carry a stored quests map through, but only when it is a plain
       object - a string, number, null or array in that slot is ignored */
    var pq = parsed.quests;
    if (pq && typeof pq === 'object' && !Array.isArray(pq)) {
      for (var q in data.quests) {
        if (Object.prototype.hasOwnProperty.call(data.quests, q)) {
          delete data.quests[q];
        }
      }
      for (var q2 in pq) {
        if (Object.prototype.hasOwnProperty.call(pq, q2)) {
          data.quests[q2] = pq[q2];
        }
      }
    }
    /* Owned cars are records, not shared defaults. Ignore malformed
       slots here; dealership.init validates each record's fields. */
    var po = parsed.ownedCars;
    if (Array.isArray(po)) {
      data.ownedCars.length = 0;
      for (var oi = 0; oi < po.length; oi++) {
        if (po[oi] && typeof po[oi] === 'object' && !Array.isArray(po[oi])) {
          data.ownedCars.push(po[oi]);
        }
      }
    }
    var pl = parsed.loot;
    if (Array.isArray(pl)) {
      data.loot.length = 0;
      pl.forEach(function (kind) {
        if (typeof kind === 'string') data.loot.push(kind);
      });
    }
    var pr = parsed.robbed;
    if (pr && typeof pr === 'object' && !Array.isArray(pr)) {
      Object.keys(data.robbed).forEach(function (house) { delete data.robbed[house]; });
      Object.keys(pr).forEach(function (house) {
        if (Array.isArray(pr[house])) data.robbed[house] = pr[house].filter(Number.isInteger);
      });
    }
    var pf = parsed.fenced;
    if (Array.isArray(pf)) {
      data.fenced.length = 0;
      pf.forEach(function (sale) {
        if (sale && typeof sale === 'object' && !Array.isArray(sale)) data.fenced.push(sale);
      });
    }
    var pp = parsed.carParts;
    Object.keys(data.carParts).forEach(function (car) { delete data.carParts[car]; });
    if (pp && typeof pp === 'object' && !Array.isArray(pp)) {
      Object.keys(pp).forEach(function (car) { data.carParts[car] = pp[car]; });
    }
    var pg = parsed.garage;
    if (pg && typeof pg === 'object' && !Array.isArray(pg)) {
      if (data.garage && typeof data.garage === 'object') {
        /* garage.js holds this object: mutate it, never replace it */
        if (typeof pg.damage === 'number') data.garage.damage = pg.damage;
        if (typeof pg.engine === 'number') data.garage.engine = pg.engine;
        if (typeof pg.handling === 'number') data.garage.handling = pg.handling;
        if (typeof pg.plate === 'string') data.garage.plate = pg.plate;
        if (typeof pg.paint === 'number') data.garage.paint = pg.paint;
        else delete data.garage.paint;
      } else {
        data.garage = pg;
      }
    } else if (data.garage && typeof data.garage === 'object') {
      /* the other tab has no garage yet: zero this one in place */
      data.garage.damage = 0;
      data.garage.engine = 0;
      data.garage.handling = 0;
      data.garage.plate = '';
      delete data.garage.paint;
    }
  }

  function load() {
    if (data) return data;
    data = freshData();
    try {
      var raw = window.localStorage.getItem(KEY);
      if (raw) {
        var stored = JSON.parse(raw);
        absorb(stored);
        /* an old save holds the old default, not a choice: show it once */
        if (stored && stored.fpsOnByDefault !== true) data.showFPS = true;
      }
    } catch (e) {
      /* storage unavailable: play without saving */
    }
    return data;
  }

  /* A guest in another's town: nothing he does there is kept, but how he
     likes the game set is his own wherever he plays. */
  var SETTINGS = ['muted', 'showFPS', 'fpsOnByDefault', 'cameraMode', 'cameraDistance', 'aimView', 'controlsSeen'];
  var held = false;
  function release() {
    if (!held) return;
    held = false;
    try { absorb(JSON.parse(window.localStorage.getItem(KEY)) || defaults); }
    catch (e) { absorb(defaults); }
  }

  function save() {
    if (!data) return;
    try {
      var out = data;
      if (held) {
        out = JSON.parse(window.localStorage.getItem(KEY)) || {};
        SETTINGS.forEach(function (k) { out[k] = data[k]; });
      }
      window.localStorage.setItem(KEY, JSON.stringify(out));
    } catch (e) {
      /* ignore */
    }
  }

  /* New game starts from clean defaults (cards 1-5, fresh
     progress). The button belongs to app.js; the reset happens here on
     its click, in the capture phase, so the app's own handler already
     reads the fresh state and the intro cards play. Continue does not
     reset - it resumes the stored session. */
  function reset() {
    load();
    /* Sound, FPS and views are the player's settings, not progress. */
    var keep = { muted: data.muted, showFPS: data.showFPS, cameraMode: data.cameraMode,
      cameraDistance: data.cameraDistance, aimView: data.aimView };
    absorb(defaults);
    for (var k in keep) data[k] = keep[k];
    save();
  }

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('click', function (e) {
      if (e && e.target && e.target.id === 'btn-new') reset();
    }, true);
  }

  /* another tab wrote the save: converge in place so every holder of
     the load() result sees the same state. The event never fires in
     the tab that wrote, so this cannot loop. */
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('storage', function (e) {
      if (!e || e.key !== KEY || !data) return;
      try {
        if (e.newValue) absorb(JSON.parse(e.newValue));
        else reset();
      } catch (err) {
        /* ignore malformed input from the other tab */
      }
    });
  }

  function hasProgress() {
    var current = load();
    var g = current.garage;
    /* any stored data counts as a session to continue: purchases and
       upgrades move the wallet and the garage, settings move their
       flags - a player who skipped the intro still keeps his data.
       controlsSeen stays out: progress is saved at the hospital card.
       showFPS stays out too: it defaults on, so counting it would mark
       every fresh session as progress and force the Continue button. */
    return current.roundsCompleted > 0 || current.introSeen === true ||
      current.ownedCars.length > 0 || current.loot.length > 0 ||
      current.fenced.length > 0 || Object.keys(current.robbed).length > 0 ||
      Object.keys(current.quests).length > 0 ||
      Object.keys(current.carParts).length > 0 ||
      current.wallet !== defaults.wallet ||
      current.muted === true ||
      current.cameraMode !== defaults.cameraMode ||
      current.cameraDistance !== defaults.cameraDistance ||
      !!(g && (g.damage > 0 || g.engine > 0 || g.handling > 0 || !!g.plate));
  }

  /* Store the reward and completion together. The hospital run is
     one-time, while a new successful run of a job earns another fare. */
  var missionReward = 100;

  function markIntroSeen() {
    var current = load();
    if (current.introSeen) return;
    current.introSeen = true;
    current.wallet += missionReward;
    save();
  }

  function markControlsSeen() {
    load().controlsSeen = true;
    save();
  }

  function markQuestCompleted(questId) {
    if (!questId) return;
    var current = load();
    current.quests[questId] = true;
    current.wallet += missionReward;
    save();
  }

  function isQuestCompleted(questId) {
    var q = load().quests;
    return !!(q && Object.prototype.hasOwnProperty.call(q, questId) && q[questId]);
  }

  function wallet() {
    return load().wallet;
  }

  function addWallet(n) {
    if (!(n > 0)) return wallet();
    load().wallet += n;
    save();
    return load().wallet;
  }

  /* Console shortcut for testing purchases in the current save. */
  window.giveCash = function (amount) {
    if (!Number.isSafeInteger(amount) || amount <= 0 ||
        wallet() + amount > Number.MAX_SAFE_INTEGER) {
      throw new RangeError('Use a positive whole dollar amount within the wallet limit.');
    }
    return addWallet(amount);
  };

  function spendWallet(n) {
    var w = load();
    if (!(n > 0) || w.wallet < n) return false;
    w.wallet -= n;
    save();
    return true;
  }

  function saveOwnedCar(record) {
    if (!record || typeof record.id !== 'string' || !record.id) return false;
    var list = load().ownedCars;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === record.id) {
        list[i] = record;
        save();
        return true;
      }
    }
    list.push(record);
    save();
    return true;
  }

  return {
    key: KEY,
    defaults: defaults,
    load: load,
    save: save,
    hold: function () { load(); save(); held = true; },
    release: release,
    held: function () { return held; },
    hasProgress: hasProgress,
    missionReward: missionReward,
    markIntroSeen: markIntroSeen,
    markControlsSeen: markControlsSeen,
    markQuestCompleted: markQuestCompleted,
    isQuestCompleted: isQuestCompleted,
    wallet: wallet,
    addWallet: addWallet,
    spendWallet: spendWallet,
    saveOwnedCar: saveOwnedCar
  };
})();
