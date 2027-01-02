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
    { id: 'stage', name: 'Turbo stage', system: 'Turbo' },
    { id: 'intercooler', name: 'Intercooler', system: 'Turbo' },
    { id: 'tyres', name: 'Tyres', system: 'Chassis' },
    { id: 'suspension', name: 'Suspension', system: 'Chassis' },
    { id: 'transmission', name: 'Gearbox', system: 'Transmission' }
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
  add('intake-sports', 'intake', 1, 'Sports intake', 100, { accel: 0.04, speed: 0.04 });
  add('intake-race', 'intake', 2, 'Race intake', 220, { accel: 0.06, speed: 0.05 });
  add('filter-sports', 'filter', 1, 'Sports air filter', 40, { accel: 0.01 });
  add('filter-race', 'filter', 2, 'Race air filter', 90, { accel: 0.02, speed: 0.01 });
  add('manifold-sports', 'manifold', 1, 'Sports manifold', 110, { accel: 0.02, speed: 0.01 });
  add('manifold-race', 'manifold', 2, 'Race manifold', 230, { accel: 0.03, speed: 0.02 });
  add('exhaust-sports', 'exhaust', 1, 'Sports exhaust', 60, { accel: 0.04, speed: 0.04 });
  add('exhaust-race', 'exhaust', 2, 'Race exhaust', 200, { accel: 0.05, speed: 0.05 });
  add('ecu-sports', 'ecu', 1, 'Sports ECU', 90, { accel: 0.04, speed: 0.04 });
  add('ecu-race', 'ecu', 2, 'Race ECU', 250, { accel: 0.06, speed: 0.06 });
  add('cams-sports', 'cams', 1, 'Sports cams', 200, { accel: 0.04, speed: 0.04 });
  add('cams-race', 'cams', 2, 'Race cams', 340, { accel: 0.05, speed: 0.07 });
  add('pistons-sports', 'pistons', 1, 'Forged pistons', 180, { accel: 0.02 });
  add('pistons-race', 'pistons', 2, 'Race pistons', 320, { accel: 0.04, speed: 0.02 });
  add('balancing', 'balancing', 1, 'Engine balancing', 150, { accel: 0.02, speed: 0.01 });
  add('turbo-conversion', 'turbo', 1, 'Turbo conversion', 400, { accel: 0.04, speed: 0.02 });
  add('turbo-stage-1', 'stage', 1, 'Turbo stage 1', 250, { accel: 0.08, speed: 0.04 },
    { turbo: 1 });
  add('turbo-stage-2', 'stage', 2, 'Turbo stage 2', 450, { accel: 0.14, speed: 0.08 },
    { turbo: 1, intercooler: 1 });
  add('turbo-stage-3', 'stage', 3, 'Turbo stage 3', 700, { accel: 0.2, speed: 0.12 },
    { turbo: 1, intercooler: 2, pistons: 1 });
  add('intercooler-sports', 'intercooler', 1, 'Sports intercooler', 160, { accel: 0.02 },
    { turbo: 1 });
  add('intercooler-race', 'intercooler', 2, 'Race intercooler', 300,
    { accel: 0.04, speed: 0.02 }, { turbo: 1 });
  /* what tyres and suspension do is in js/tuning-chassis.js */
  add('tyres-road', 'tyres', 1, 'Road tyres', 70, {});
  add('tyres-sports', 'tyres', 2, 'Sports tyres', 120, {});
  add('tyres-race', 'tyres', 3, 'Race tyres', 320, {});
  add('suspension-sports', 'suspension', 1, 'Sports suspension', 240, {});
  add('suspension-race', 'suspension', 2, 'Race suspension', 420, {});

  var gearboxes = RC.data && RC.data.gearboxes || {};
  Object.keys(gearboxes).forEach(function (id) {
    add(id, 'transmission', 1, gearboxes[id].name, gearboxes[id].price, {});
  });
  /* the kind of gearbox each model takes; the rest take the sedan's */
  var TAKES = { 'vehicles.van': 'van', 'vehicles.hatch': 'compact', 'vehicles.coupe': 'sports' };
  var FITS = { van: 'vans', compact: 'hatchbacks', sports: 'coupes', sedan: 'sedans and estates' };

  var NOT_ON = { 'vehicles.van': ['tyres-race', 'suspension-race', 'cams-race'] };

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
    { key: 'antiRoll', name: 'Anti-roll bars', needs: 'suspension',
      min: 0.5, max: 1.8, step: 0.1, stock: 1 }
  ];

  /* The garage's two one-press kits: each step fits these parts. */
  var KITS = {
    engine: [['ecu-sports', 'exhaust-sports'], ['intake-sports', 'cams-sports']],
    handling: [['tyres-sports'], ['suspension-sports']]
  };

  function isObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }

  /* Engine and handling tiers of an older save were paid for once and
     worked in every car: his car and every car he owns keep them. */
  function migrate(data) {
    var g = data.garage;
    if (!g || !(g.engine > 0 || g.handling > 0)) return;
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
    RC.save.save();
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

  /* Why this part cannot go on this car now, or null. */
  function blocker(carId, partId) {
    var car = carOf(carId), p = byId[partId];
    if (!car) return 'Only your own cars can be tuned';
    if (!p) return 'No such part';
    if ((NOT_ON[car.model] || []).indexOf(partId) >= 0) return 'Not made for this car';
    var box = gearboxes[partId];
    if (box && box.kind !== (TAKES[car.model] || 'sedan')) return 'Made for ' + FITS[box.kind];
    var on = fitted(carId);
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
      var open = !!on[s.needs], v = r.settings[s.key];
      return { key: s.key, name: s.name, min: s.min, max: s.max, step: s.step,
        stock: s.stock, unlocked: open,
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
    if (before !== partId) drop(r);
    RC.save.save();
    return { ok: true, reason: null, cost: cost };
  }

  /* Take off whatever lost the part it stands on. It stays owned. */
  function drop(r) {
    var again = true;
    while (again) {
      again = false;
      Object.keys(r.fitted).forEach(function (slot) {
        var p = byId[r.fitted[slot]];
        var held = p && Object.keys(p.needs).every(function (n) {
          var have = byId[r.fitted[n]];
          return have && have.level >= p.needs[n];
        });
        if (!held) {
          delete r.fitted[slot];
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
    drop(r);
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
    cars: cars,
    current: current,
    owns: owns,
    fitted: fitted,
    blocker: blocker,
    view: view,
    fit: fit,
    remove: remove,
    settings: settings,
    set: set,
    performance: performance,
    kit: kit,
    fitKit: fitKit
  };
})();
