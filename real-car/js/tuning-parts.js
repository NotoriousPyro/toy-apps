/* Real Car — tuning parts: the catalogue, and what each of the player's
 * cars owns, has fitted and is set to. His own car is 'own'; a car from
 * the dealership goes by its record id. Any other car stays stock.
 * A part is paid for once per car and refits free. Bought through
 * RC.save's wallet and kept in the save's carParts map:
 *   carParts[carId] = { owned: [partId], fitted: { slot: partId }, settings: {} }
 * No DOM, no THREE: the garage and the driving code read it. */
window.RC = window.RC || {};
RC.tuningParts = (function () {
  'use strict';

  /* Slots in catalogue order; each holds one part, or stock. */
  var CATEGORIES = [
    { id: 'intake', name: 'Intake', system: 'Engine' },
    { id: 'filter', name: 'Air filter', system: 'Engine' },
    { id: 'manifold', name: 'Manifold', system: 'Engine' },
    { id: 'exhaust', name: 'Exhaust', system: 'Engine' },
    { id: 'ecu', name: 'ECU', system: 'Engine' },
    { id: 'cams', name: 'Camshafts', system: 'Engine' },
    { id: 'pistons', name: 'Pistons', system: 'Engine' },
    { id: 'balancing', name: 'Engine balancing', system: 'Engine' },
    { id: 'turbo', name: 'Turbo conversion', system: 'Turbo' },
    { id: 'intercooler', name: 'Intercooler', system: 'Turbo' },
    { id: 'stage', name: 'Turbo stage', system: 'Turbo' },
    { id: 'tyres', name: 'Tyres', system: 'Chassis' },
    { id: 'suspension', name: 'Suspension', system: 'Chassis' },
    { id: 'pads', name: 'Brake pads', system: 'Chassis' },
    { id: 'brakes', name: 'Brakes', system: 'Chassis' },
    { id: 'transmission', name: 'Gearbox', system: 'Transmission' },
    { id: 'flywheel', name: 'Flywheel', system: 'Transmission' },
    { id: 'clutch', name: 'Clutch', system: 'Transmission' }
  ];

  var PARTS = [];
  var byId = {};
  /* effect: shares added to stock pull (accel) and top speed. needs: slots that must be filled first, with the least
     level each must have. */
  function add(id, slot, level, name, price, effect, needs) {
    var p = { id: id, slot: slot, level: level, name: name, price: price,
      effect: effect, needs: needs || {} };
    PARTS.push(p);
    byId[id] = p;
  }
  /* price: US dollars for the job, fitted: the hardware, a set where the car
     takes a set, what must be renewed with it, and labour. Rounded from
     US shop prices. A part another one needs is priced on its own and is
     not in that one's price. */
  add('intake-sports', 'intake', 1, 'Sports intake', 450, { accel: 0.04, speed: 0.04 });
  add('intake-race', 'intake', 2, 'Race intake', 950, { accel: 0.06, speed: 0.05 });
  add('filter-sports', 'filter', 1, 'Sports air filter', 90, { accel: 0.01 });
  add('filter-race', 'filter', 2, 'Race air filter', 180, { accel: 0.02, speed: 0.01 });
  add('manifold-sports', 'manifold', 1, 'Sports manifold', 1200, { accel: 0.02, speed: 0.01 });
  add('manifold-race', 'manifold', 2, 'Race manifold', 2400, { accel: 0.03, speed: 0.02 });
  add('exhaust-sports', 'exhaust', 1, 'Sports exhaust', 1100, { accel: 0.04, speed: 0.04 });
  add('exhaust-race', 'exhaust', 2, 'Race exhaust', 2200, { accel: 0.05, speed: 0.05 });
  add('ecu-sports', 'ecu', 1, 'Sports ECU', 600, { accel: 0.04, speed: 0.04 });
  add('ecu-race', 'ecu', 2, 'Race ECU', 1400, { accel: 0.06, speed: 0.06 });
  add('cams-sports', 'cams', 1, 'Sports cams', 2200, { accel: 0.04, speed: 0.04 });
  add('cams-race', 'cams', 2, 'Race cams', 3400, { accel: 0.05, speed: 0.07 });
  add('pistons-sports', 'pistons', 1, 'Forged pistons', 3800, { accel: 0.02 });
  add('pistons-race', 'pistons', 2, 'Race pistons', 4800, { accel: 0.04, speed: 0.02 });
  add('balancing', 'balancing', 1, 'Engine balancing', 700, { accel: 0.02, speed: 0.01 });
  add('turbo-conversion', 'turbo', 1, 'Turbo conversion', 5500, { accel: 0.04, speed: 0.02 });
  /* cooling comes before even the first stage: boost heats the intake air
     (js/tuning-engine.js), and an uncooled stage would cost more than it
     adds. The higher stages keep their own restrictions. */
  add('turbo-stage-1', 'stage', 1, 'Turbo stage 1', 800, { accel: 0.08, speed: 0.04 },
    { turbo: 1, intercooler: 1 });
  add('turbo-stage-2', 'stage', 2, 'Turbo stage 2', 2300, { accel: 0.14, speed: 0.08 },
    { turbo: 1, intercooler: 1 });
  add('turbo-stage-3', 'stage', 3, 'Turbo stage 3', 5000, { accel: 0.2, speed: 0.12 },
    { turbo: 1, intercooler: 2, pistons: 1 });
  add('intercooler-sports', 'intercooler', 1, 'Sports intercooler', 1150, { accel: 0.02 },
    { turbo: 1 });
  add('intercooler-race', 'intercooler', 2, 'Race intercooler', 1900,
    { accel: 0.04, speed: 0.02 }, { turbo: 1 });
  /* what tyres and suspension do is in js/tuning-chassis.js */
  add('tyres-road', 'tyres', 1, 'Road tyres', 600, {});
  add('tyres-sports', 'tyres', 2, 'Sports tyres', 900, {});
  add('tyres-race', 'tyres', 3, 'Race tyres', 1600, {});
  add('suspension-sports', 'suspension', 1, 'Sports suspension', 1800, {});
  add('suspension-race', 'suspension', 2, 'Race suspension', 3800, {});

  /* pads and kits: the torque they add reaches car.js's brakeScale through
     the brake effect above (js/garage.js applies it to brakeDecel); what
     repeated stops do to them is in js/tuning-chassis.js. The race kit's
     bigger caliper needs the wheel a sports tyre hangs on. */
  add('pads-sports', 'pads', 1, 'Sports brake pads', 180, { brake: 0.05 });
  add('pads-race', 'pads', 2, 'Race brake pads', 420, { brake: 0.09 });
  add('brakes-sports', 'brakes', 1, 'Sports brake kit', 1900, { brake: 0.07 });
  add('brakes-race', 'brakes', 2, 'Race brake kit', 4500, { brake: 0.13 }, { tyres: 2 });

  /* what these two do is in js/transmission.js */
  add('flywheel-sports', 'flywheel', 1, 'Sports flywheel', 900, {});
  add('flywheel-race', 'flywheel', 2, 'Race flywheel', 1400, {});
  add('clutch-sports', 'clutch', 1, 'Sports clutch', 1300, {});
  add('clutch-race', 'clutch', 2, 'Race clutch', 2500, {});

  /* A part family in a file of its own (js/parts/) adds its slot here:
       category  as in CATEGORIES
       parts     [{ id, level, name, price, effect?, needs? }]
       settings  as in SETTINGS; format(value) is what the set-up shows
     and, as far as it has them:
       mass(parts, settings)   weight it adds (js/tuning-mass.js)
       rows(a, b, row)         its comparison (js/workshop-graphs.js)
       art { part, render }    its drawings (js/workshop-art.js)
       focus                   where the camera looks (js/workshop-focus.js),
                               or a function of the candidate map giving that
       cutaway, hardware(settings, build, car, parts)
                               what shows on the car in the workshop
                               (js/models/workshop-running-gear.js); parts
                               is the candidate map, for families whose
                               hardware depends on the level picked */
  var families = {};
  function register(f) {
    families[f.category.id] = f;
    CATEGORIES.push(f.category);
    f.parts.forEach(function (p) {
      add(p.id, f.category.id, p.level, p.name, p.price, p.effect || {}, p.needs);
    });
    SETTINGS.push.apply(SETTINGS, f.settings || []);
  }

  var gearboxes = RC.data && RC.data.gearboxes || {};
  Object.keys(gearboxes).forEach(function (id) {
    add(id, 'transmission', 1, gearboxes[id].name, gearboxes[id].price, {});
  });
  /* the kind of gearbox each model takes; the rest take the sedan's */
  var TAKES = { 'vehicles.van': 'van', 'vehicles.hatch': 'compact', 'vehicles.coupe': 'sports' };
  var FITS = { van: 'vans', compact: 'hatchbacks', sports: 'coupes', sedan: 'sedans and estates' };

  /* a van or an ambulance has no cage or bracing made for its cab
   * (js/parts/cage.js; js/models/roll-cage.js lists the families that do) */
  var NOT_ON = { 'vehicles.van': ['tyres-race', 'suspension-race', 'cams-race', 'brakes-race',
      'brace-strut', 'brace-body', 'cage-hoop', 'cage-competition'],
    'vehicles.ambulance': ['brace-strut', 'brace-body', 'cage-hoop', 'cage-competition'] };

  /* Adjustable once a suspension kit is fitted; heights in metres from
     stock, the rest as shares of stock. */
  var SETTINGS = [
    { key: 'frontHeight', name: 'Front ride height', needs: 'suspension',
      min: -0.06, max: 0.03, step: 0.01, stock: 0 },
    { key: 'rearHeight', name: 'Rear ride height', needs: 'suspension',
      min: -0.06, max: 0.03, step: 0.01, stock: 0 },
    { key: 'spring', name: 'Spring stiffness', needs: 'suspension',
      min: 0.7, max: 1.6, step: 0.1, stock: 1 },
    { key: 'damping', name: 'Damping', needs: 'suspension',
      min: 0.7, max: 1.6, step: 0.1, stock: 1 },
    { key: 'antiRollFront', name: 'Front anti-roll bar', needs: 'suspension',
      min: 0.5, max: 1.8, step: 0.1, stock: 1 },
    { key: 'antiRollRear', name: 'Rear anti-roll bar', needs: 'suspension',
      min: 0.5, max: 1.8, step: 0.1, stock: 1 },
    /* the share of braking on the front axle, as the sedan's 0.8 stock
       reads; the race kit unlocks it, and each car's own stock bias
       (js/vehicle-handling.js) stays the centre it moves around */
    { key: 'brakeBias', name: 'Front brake bias', needs: 'brakes', level: 2,
      min: 0.65, max: 0.85, step: 0.01, stock: 0.8, unit: 'bias' }
  ];

  /* The garage's two one-press kits: each step fits these parts. */
  var KITS = {
    engine: [['ecu-sports', 'exhaust-sports'], ['intake-sports', 'cams-sports']],
    handling: [['tyres-sports'], ['suspension-sports']]
  };

  function isObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }

  /* Engine and handling tiers of an older save were paid for once and
     worked in every car: his car and every car he owns keep them. Part
     families (js/tuning-turbo.js and the ones after it) register their own
     old-save repairs through onMigrate; each gets the save, the catalogue
     and a free fit that bills nothing, and says whether it changed
     anything. */
  var migrations = [];
  function onMigrate(fn) { migrations.push(fn); }

  /* a save from when one setting did for both bars */
  onMigrate(function (data) {
    return Object.keys(data.carParts).filter(function (id) {
      var set = data.carParts[id] && data.carParts[id].settings;
      if (!set || typeof set.antiRoll !== 'number') return false;
      set.antiRollFront = set.antiRollRear = set.antiRoll;
      delete set.antiRoll;
      return true;
    }).length > 0;
  });

  var family = {
    record: record,
    part: function (id) { return byId[id] || null; },
    at: function (slot, level) {
      return PARTS.filter(function (x) { return x.slot === slot && x.level === level; })[0] || null;
    },
    give: function (r, partId) {
      var p = byId[partId];
      if (!p) return;
      if (r.owned.indexOf(partId) < 0) r.owned.push(partId);
      r.fitted[p.slot] = partId;
    }
  };

  function migrate(data) {
    var changed = false, g = data.garage;
    if (g && (g.engine > 0 || g.handling > 0)) {
      var ids = ['own'].concat((data.ownedCars || []).map(function (c) { return c.id; }));
      ids.forEach(function (id) {
        var r = record(data, id, true);
        Object.keys(KITS).forEach(function (kind) {
          var tier = Math.min(KITS[kind].length, Math.round(g[kind]) || 0);
          for (var i = 0; i < tier; i++) {
            KITS[kind][i].forEach(function (partId) {
              if (r.owned.indexOf(partId) < 0) r.owned.push(partId);
              r.fitted[byId[partId].slot] = partId;
            });
          }
        });
      });
      g.engine = 0;
      g.handling = 0;
      changed = true;
    }
    migrations.forEach(function (fn) { if (fn(data, family)) changed = true; });
    if (changed) RC.save.save();
  }

  function record(data, carId, create) {
    var all = data.carParts;
    var r = Object.prototype.hasOwnProperty.call(all, carId) ? all[carId] : null;
    if (!isObject(r)) {
      r = { owned: [], fitted: {}, settings: {} };
      if (create) all[carId] = r;
      return r;
    }
    if (!Array.isArray(r.owned)) r.owned = [];
    if (!isObject(r.fitted)) r.fitted = {};
    if (!isObject(r.settings)) r.settings = {};
    return r;
  }

  function store() {
    var data = RC.save.load();
    migrate(data);
    return data;
  }

  /* ---- vehicle identity ---- */

  function cars() {
    return [{ id: 'own', name: 'Your car', model: 'vehicles.sedan' }].concat(
      (store().ownedCars || []).map(function (c) {
        return { id: c.id, name: c.name || 'Car', model: c.model };
      }));
  }

  function carOf(carId) {
    var list = cars();
    for (var i = 0; i < list.length; i++) if (list[i].id === carId) return list[i];
    return null;
  }

  var lastMine = 'own';

  /* The id of the car he drives, null for one that is not his. On foot
     it is the car of his he drove last: the one he has just stepped out
     of at the garage. */
  function current() {
    var ps = RC.player && RC.player.state;
    if (!ps || ps.mode !== 'driving' || !ps.car) {
      return lastMine === 'own' || carOf(lastMine) ? lastMine : 'own';
    }
    var car = ps.car, e = car.entry;
    var id = car.kind === 'own' ? 'own' :
      e && e.edgeId === 'dealership' && e.owned ? String(e.t) : null;
    /* a bought car can outlive its record: a guest's purchase when the LAN
       game ends, or a new game started in another tab. It is not his then */
    if (id && !carOf(id)) id = null;
    if (id) lastMine = id;
    return id;
  }

  /* ---- reading ---- */

  function fitted(carId) {
    var r = record(store(), carId), out = {};
    CATEGORIES.forEach(function (c) {
      var p = byId[r.fitted[c.id]];
      if (p && p.slot === c.id) out[c.id] = p.id;
    });
    return out;
  }

  function owns(carId, partId) {
    return record(store(), carId).owned.indexOf(partId) >= 0;
  }

  function noClutch(on) { return !!(gearboxes[on.transmission] || {}).cvt; }

  /* Why this part cannot go on this car now, or null. */
  function blocker(carId, partId) {
    var car = carOf(carId), p = byId[partId];
    if (!car) return 'Only your own cars can be tuned';
    if (!p) return 'No such part';
    if ((NOT_ON[car.model] || []).indexOf(partId) >= 0) return 'Not made for this car';
    var box = gearboxes[partId];
    if (box && box.kind !== (TAKES[car.model] || 'sedan')) return 'Made for ' + FITS[box.kind];
    var on = fitted(carId);
    if (p.slot === 'clutch' && noClutch(on)) return 'A CVT has no clutch';
    for (var slot in p.needs) {
      var have = byId[on[slot]];
      if (have && have.level >= p.needs[slot]) continue;
      var want = PARTS.filter(function (x) {
        return x.slot === slot && x.level === p.needs[slot];
      })[0];
      return 'Fit ' + want.name.toLowerCase() + (p.needs[slot] > 1 ? '' : ' or better') + ' first';
    }
    return null;
  }

  /* The whole catalogue as it stands for one car. cost is what fitting
     it takes now: nothing for a part the car already owns. */
  function view(carId) {
    var on = fitted(carId);
    return PARTS.map(function (p) {
      var owned = owns(carId, p.id), reason = blocker(carId, p.id);
      return { id: p.id, slot: p.slot, level: p.level, name: p.name, price: p.price,
        cost: owned ? 0 : p.price, effect: p.effect, owned: owned,
        fitted: on[p.slot] === p.id, compatible: !reason, reason: reason };
    });
  }

  function settings(carId) {
    var r = record(store(), carId), on = fitted(carId);
    return SETTINGS.map(function (s) {
      var have = byId[on[s.needs]];
      var open = !!have && have.level >= (s.level || 1), v = r.settings[s.key];
      return { key: s.key, name: s.name, needs: s.needs, min: s.min, max: s.max, step: s.step,
        stock: s.stock, unit: s.unit, format: s.format, unlocked: open,
        value: open && typeof v === 'number' ? v : s.stock };
    });
  }

  /* What the fitted parts do, as factors of the stock car (1 = stock).
     Pass a slot map to preview parts that are not fitted yet. */
  function performance(carId, parts) {
    var on = parts || (carId ? fitted(carId) : {});
    var out = { accel: 1, speed: 1, steer: 1, brake: 1, parts: on, settings: {} };
    Object.keys(on).forEach(function (slot) {
      var p = byId[on[slot]];
      if (!p) return;
      for (var k in p.effect) out[k] += p.effect[k];
    });
    if (carId) {
      settings(carId).forEach(function (s) { out.settings[s.key] = s.value; });
    }
    return out;
  }

  /* ---- buying and fitting ---- */

  function fail(reason) { return { ok: false, reason: reason, cost: 0 }; }

  /* Fit a part, paying for it first if this car does not own it. */
  function fit(carId, partId) {
    var reason = blocker(carId, partId);
    if (reason) return fail(reason);
    var data = store(), r = record(data, carId, true), p = byId[partId];
    var cost = r.owned.indexOf(partId) >= 0 ? 0 : p.price;
    if (cost > RC.save.wallet()) return fail('Need $' + cost);
    var before = r.fitted[p.slot];
    r.fitted[p.slot] = partId;
    if (cost) {
      r.owned.push(partId);
      RC.save.spendWallet(cost);
    }
    if (before !== partId) settle(r.fitted);
    RC.save.save();
    return { ok: true, reason: null, cost: cost };
  }

  /* Take off whatever lost the part it stands on. It stays owned.
     fitted: { slot: partId }, changed in place */
  function settle(fitted) {
    if (noClutch(fitted)) delete fitted.clutch;
    var again = true;
    while (again) {
      again = false;
      Object.keys(fitted).forEach(function (slot) {
        var p = byId[fitted[slot]];
        var held = p && Object.keys(p.needs).every(function (n) {
          var have = byId[fitted[n]];
          return have && have.level >= p.needs[n];
        });
        if (!held) {
          delete fitted[slot];
          again = true;
        }
      });
    }
  }

  /* Back to stock in one slot. */
  function remove(carId, slot) {
    var data = store(), r = record(data, carId);
    if (!r.fitted[slot]) return false;
    delete r.fitted[slot];
    settle(r.fitted);
    RC.save.save();
    return true;
  }

  function set(carId, key, value) {
    var s = settings(carId).filter(function (x) { return x.key === key; })[0];
    if (!s || !s.unlocked || typeof value !== 'number' || !isFinite(value)) return false;
    var v = Math.max(s.min, Math.min(s.max, Math.round(value / s.step) * s.step));
    record(store(), carId, true).settings[key] = Math.round(v * 100) / 100;
    RC.save.save();
    return true;
  }

  /* How he set up a gearbox of this car (js/transmission-setup.js), or
     null for one as it is sold. Kept for each box, also while it is off. */
  function gearing(carId, boxId) {
    var all = record(store(), carId).settings.gearing;
    return isObject(all) && isObject(all[boxId]) ? all[boxId] : null;
  }

  function setGearing(carId, values) {
    var id = fitted(carId).transmission, box = gearboxes[id];
    if (!box || !box.race) return false;
    var r = record(store(), carId, true), setup = RC.transmissionSetup;
    if (!isObject(r.settings.gearing)) r.settings.gearing = {};
    var clean = values && setup.clean(box, values);
    if (clean && JSON.stringify(clean) !== JSON.stringify(setup.values(box))) r.settings.gearing[id] = clean;
    else delete r.settings.gearing[id];
    RC.save.save();
    return true;
  }

  /* The next step of a one-press kit: tier counts the steps on the car
     (a better part counts), parts and cost what the next one takes. */
  function kit(carId, kind) {
    var on = fitted(carId), steps = KITS[kind], tier = 0, missing = [];
    for (; tier < steps.length; tier++) {
      missing = steps[tier].filter(function (id) {
        var have = byId[on[byId[id].slot]];
        return !(have && have.level >= byId[id].level);
      });
      if (missing.length) break;
    }
    var cost = missing.reduce(function (sum, id) {
      return sum + (owns(carId, id) ? 0 : byId[id].price);
    }, 0);
    return { tier: tier, max: steps.length, parts: missing, cost: cost };
  }

  function fitKit(carId, kind) {
    if (!carOf(carId)) return fail('Only your own cars can be tuned');
    var k = kit(carId, kind);
    if (!k.parts.length) return fail('Already maxed');
    if (k.cost > RC.save.wallet()) return fail('Need $' + k.cost);
    k.parts.forEach(function (id) { fit(carId, id); });
    return { ok: true, reason: null, cost: k.cost, tier: k.tier + 1 };
  }

  return {
    CATEGORIES: CATEGORIES,
    catalogue: function () { return PARTS.slice(); },
    part: function (id) { return byId[id] || null; },
    register: register,
    family: function (slot) { return families[slot] || null; },
    families: function () { return Object.keys(families).map(function (k) { return families[k]; }); },
    onMigrate: onMigrate,
    cars: cars,
    current: current,
    owns: owns,
    fitted: fitted,
    gearing: gearing,
    setGearing: setGearing,
    blocker: blocker,
    view: view,
    fit: fit,
    remove: remove,
    settle: settle,
    settings: settings,
    set: set,
    performance: performance,
    kit: kit,
    fitKit: fitKit,
    /* the kind of gearbox a model takes; the rest take the sedan's */
    takes: function (model) { return TAKES[model] || 'sedan'; }
  };
})();
