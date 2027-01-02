/* Real Car — the parts workshop: browse a car's parts by system, see what one
 * would change before paying for it, buy, fit, take off and set up.
 *
 * RC.tuningMenu = {
 *   open(o)     o: { system: 'Engine'|'Turbo'|'Chassis'|'Transmission',
 *                 car() -> { id, name, model, mesh },
 *                 base: { maxSpeed, knots } the stock pull and top speed,
 *                 list, actions, detail: where the choices, what can be done
 *                 with the chosen one and the comparison go,
 *                 live: over detail, what stays in sight while it scrolls,
 *                 onChange, condition() -> 0..100, wear() -> wheel damage }
 *   close(), refresh() (every frame: redraws only after a change), isOpen
 *   propose(fitted, slot, partId or null)  the slot map that would result
 *   figures(car, base, parts, settings)    what such a car does
 * }
 * The figures use what driving uses: js/tuning-engine.js rev by rev,
 * js/tuning-chassis.js, the model's own handling and its weight. */
window.RC = window.RC || {};
RC.tuningMenu = (function () {
  'use strict';

  var SYSTEMS = ['Engine', 'Turbo', 'Chassis', 'Transmission'];
  /* the stock sedan's engine: what a factor of 1 reads as */
  var STOCK_NM = [[1000, 128], [2000, 175], [3000, 192], [4000, 196], [5000, 182], [6500, 142]];
  var SEDAN_KG = 1400;

  var el = {}, o = null, isOpen = false;
  var system = 'Engine', picked = null, drawn = '';

  /* ---- calculations ---- */

  function lerp(points, x) {
    if (x <= points[0][0]) return points[0][1];
    for (var i = 1; i < points.length; i++) {
      if (x <= points[i][0]) {
        var a = points[i - 1], b = points[i];
        return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
      }
    }
    return points[points.length - 1][1];
  }

  function propose(fitted, slot, partId) {
    var out = {}, k;
    for (k in fitted) out[k] = fitted[k];
    if (partId) out[slot] = partId;
    else delete out[slot];
    /* what stood on the part that went comes off with it */
    RC.tuningParts.settle(out);
    return out;
  }

  /* how this model differs from the sedan, as js/car.js takes it */
  function modelOf(car) {
    var mesh = car.mesh || { name: String(car.model || '').replace('vehicles.', '') };
    var kind = RC.vehicleHandling.of(car.id === 'own' ? null : mesh);
    var own = RC.data.physicsTuning && RC.data.physicsTuning.vehicle;
    var kg = car.id === 'own' || !car.mesh ? (own && own.massKg || SEDAN_KG) : RC.vehicleImpact.massOf(car.mesh);
    var scale = Math.pow(Math.min(1, (own && own.massKg || SEDAN_KG) / kg), 0.25);
    return { kind: kind, kg: kg, scale: scale };
  }

  /* wear: what damaged wheels do now (js/models/wheel-damage.js), or null */
  function figures(car, base, parts, settings, wear) {
    var m = modelOf(car);
    var factors = RC.tuningEngine.curve(parts).map(function (p) { return [p.rpm, p.torque]; });
    var perf = RC.tuningParts.performance(null, parts);
    var chassis = RC.tuningChassis.of(parts, settings);
    var engine = m.kind.accel * m.scale * m.kg / SEDAN_KG;
    /* the same pull has the weight fitted parts added to move as well */
    var weight = RC.tuningMass ? RC.tuningMass.of(parts, settings, { kg: m.kg }) : { kg: m.kg, turnIn: 1 };
    var burden = m.kg / weight.kg;
    var curve = factors.map(function (f) {
      return { rpm: f[0], nm: lerp(STOCK_NM, f[0]) * f[1] * engine };
    });
    var torque = 0, power = 0;
    curve.forEach(function (p) {
      torque = Math.max(torque, p.nm);
      power = Math.max(power, p.nm * p.rpm / 9549);
    });
    /* a full-throttle start through the gears: the limiter, or sooner the
       air and the road (js/tyre-forces.js), end it */
    var mesh = car.id === 'own' ? null : car.mesh || { name: String(car.model || '').replace('vehicles.', '') };
    var radius = RC.transmission.wheelRadius(car.mesh);
    var box = RC.transmission.of(mesh, parts.transmission,
      car.id && parts.transmission && RC.tuningParts.gearing(car.id, parts.transmission), parts);
    var run = RC.transmission.create(), v = 0, t = 0, sprint = null;
    var cap = base.maxSpeed * perf.speed * m.kind.top, dt = 0.02;
    while (v < cap && t < 120) {
      var pull = RC.transmission.step(run, box, dt,
        { road: v, wheel: v, throttle: 1, radius: radius });
      var gain = lerp(base.knots, v) * m.kind.accel * m.scale * lerp(factors, run.rpm) * pull *
        (wear ? wear.drive : 1) * burden - 0.0009 * m.kind.drag * v * v - 0.14;
      /* what the driven car loses to its wheels (js/car.js), at rest loads;
         wear.drag and a top-speed cap are for AI drivers only */
      if (wear) {
        var loads = RC.data.physicsTuning.weightTransfer;
        gain -= RC.models.wheelDamage.resistance(wear, v, loads.staticFrontLoadN, loads.staticRearLoadN);
      }
      if (gain < 0.005 && !run.shift) break;
      v += gain * dt;
      t += dt;
      if (sprint == null && v >= 100 / 3.6) sprint = t;
    }
    var top = Math.min(v, cap);
    return {
      parts: parts, box: box, radius: radius, mass: weight.kg,
      diff: RC.differential ? RC.differential.of(parts, settings) : null, frontKg: weight.frontKg, rearKg: weight.rearKg,
      curve: curve, torque: torque, power: power, top: top * 3.6, sprint: sprint,
      grip: chassis.grip * (wear ? (wear.muFront + wear.muRear) / 2 : 1),
      grass: chassis.grass * (wear ? (wear.muFront + wear.muRear) / 2 : 1), response: 1 / (chassis.turnIn * weight.turnIn),
      front: chassis.front, rear: chassis.rear, roll: chassis.roll, setup: chassis.setup,
      brake: perf.brake, fade: chassis.fade, bias: m.kind.bias + chassis.biasShift
    };
  }

  /* ---- the choices and the comparison ---- */

  function add(parent, tag, css, text) {
    var node = document.createElement(tag);
    if (css) node.className = css;
    if (text != null) node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  function button(parent, id, text, run, tone, art) {
    var b = add(parent, 'button', tone || 'ws-btn');
    b.id = id;
    b.type = 'button';
    if (art) {
      var ico = add(b, 'span', 'ws-ico');
      ico.innerHTML = art;
    }
    add(b, 'span', 'ws-btn-label', text);
    b.addEventListener('click', function (e) {
      /* one worked from the keyboard keeps it, for the next step */
      if (b.blur && !(e && e.detail === 0)) b.blur();
      run();
    });
    return b;
  }

  /* one line drawing a slot, on a 32 by 32 field */
  var ART = {
    intake: 'M4 10h10q6 0 6 6v10M4 18h6q2 0 2 2v6M10 28h14',
    filter: 'M5 9h22v14H5zM10 9v14M15 9v14M20 9v14M25 9v14',
    manifold: 'M4 6v8q0 8 12 8t12 6M12 6v8q0 6 8 8M20 6v8M28 6v8q0 6-6 8',
    exhaust: 'M3 12h5l3 5h9M20 12h8v10h-8zM28 17h3',
    ecu: 'M8 8h16v16H8zM12 8V4M20 8V4M12 28v-4M20 28v-4M4 12h4M4 20h4M24 12h4M24 20h4M13 13h6v6h-6z',
    cams: 'M2 16h28M6 18a4 4 0 0 0 8 0l-4-11zM18 14a4 4 0 0 1 8 0l-4 11z',
    pistons: 'M9 5h14v10H9zM9 9h14M16 15v8M16 23a3 3 0 1 0 .1 0',
    balancing: 'M16 4v22M6 9h20M6 9l-4 9h8zM26 9l-4 9h8zM10 28h12',
    turbo: 'M16 6a10 10 0 1 0 10 10h4V6zM16 12a4 4 0 1 0 .1 0',
    stage: 'M5 27v-7h6v7M13 27V13h6v14M21 27V5h6v22M3 27h26',
    intercooler: 'M7 8h18v16H7zM11 8v16M15 8v16M19 8v16M2 12h5M25 20h5',
    tyres: 'M16 3a13 13 0 1 0 .1 0M16 10a6 6 0 1 0 .1 0M16 3v7M16 22v7M3 16h7M22 16h7',
    suspension: 'M16 2v4M9 8l14 4-14 4 14 4-14 4M16 26v4'
  };
  function icon(parent, slot, level, id) {
    var span = add(parent, 'span', 'ws-art');
    if (RC.workshopArt) {
      /* the purchase cards show the shaded render of the actual part;
         the navigation chips keep the compact line drawings */
      span.innerHTML = RC.workshopArt.render ? RC.workshopArt.render(slot, level || 0, id) :
        RC.workshopArt.part(slot);
      return;
    }
    span.innerHTML = '<svg viewBox="0 0 32 32" width="30" height="30" fill="none" ' +
      'stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">' +
      '<path d="' + (ART[slot] || ART.stage) + '"/></svg>';
  }

  function card(parent, id, slot, name, note, on, run, dim, state, level, partId) {
    var b = button(parent, id, '', run, 'ws-card' + (on ? ' ws-on' : '') + (dim ? ' ws-dim' : ''));
    icon(b, slot, level, partId);
    add(b, 'span', 'ws-name', name);
    add(b, 'small', 'ws-state' + (state ? ' ws-' + state : ''), note);
    return b;
  }

  function done(r) {
    if (r === false) return;
    if (r && r.ok === false) {
      /* A failed buy is a cancel: show the hardware that is really fitted. */
      var fitted = RC.tuningParts.fitted(o.car().id);
      picked = { slot: picked.slot, id: fitted[picked.slot] || null };
      refresh();
      return;
    }
    o.onChange(r);
    refresh();
  }

  function detail(car, parts) {
    var tp = RC.tuningParts, slot = picked.slot;
    var category = tp.CATEGORIES.filter(function (c) { return c.id === slot; })[0];
    var part = picked.id ? tp.view(car.id).filter(function (p) { return p.id === picked.id; })[0] : null;
    var on = parts[slot], proposed = propose(parts, slot, picked.id);
    var settings = {};
    tp.settings(car.id).forEach(function (s) { settings[s.key] = s.value; });

    var about = add(el.actions, 'div', 'ws-about');
    add(about, 'b', '', part ? part.name : 'Stock ' + category.name.toLowerCase());
    var lost = Object.keys(parts).filter(function (s) { return s !== slot && !proposed[s]; });
    var note = part && part.reason && !part.fitted ? part.reason :
      lost.length ? 'Also takes off: ' + lost.map(function (s) { return tp.part(parts[s]).name; }).join(', ') :
      part ? (part.fitted ? 'Fitted now' : part.owned ? 'You own it: fitting is free' : 'Price $' + part.price) :
      on ? 'Back to stock, free. The part stays yours' : 'Fitted now';
    var why = add(about, 'div', part && part.reason && !part.fitted || lost.length ? 'ws-warn' : '', note);
    why.id = 'tuning-note';
    var label, run, off = false;
    if (part && part.fitted) {
      label = 'Remove';
      run = function () { done(tp.remove(car.id, slot)); };
    } else if (part) {
      var poor = part.cost > RC.save.wallet();
      off = !part.compatible || poor;
      label = part.owned ? 'Fit (owned)' : 'Buy and fit \u2014 $' + part.cost;
      if (poor && part.compatible) why.textContent = 'Need $' + part.cost;
      run = function () {
        var r = tp.fit(car.id, part.id);
        done(r);
      };
    } else if (on) {
      label = 'Refit stock';
      run = function () { done(tp.remove(car.id, slot)); };
    }
    if (label) {
      var act = button(el.actions, 'tuning-act', label, off ? function () {} : run, 'ws-btn ws-go');
      act.disabled = off;
    }
    if (system === 'Chassis') split(setup(car) && 'ws-split');
    else if (system === 'Transmission' && picked.slot === 'differential') {
      split(setup(car) && 'ws-split');
    } else if (system === 'Transmission') {
      /* with another box picked, its comparison matters more than this one's gears */
      var own = picked.id === (parts.transmission || null);
      var geared = RC.workshopTransmission.render(el.detail, car, parts.transmission,
        function () { done(true); }, own && el.live);
      split(geared && own && 'ws-split ws-gearing');
    } else split();
  }

  /* the pane in two: what stays in sight, and the set-up scrolling under it */
  function split(names) {
    var pane = el.detail.parentNode;
    if (!pane || !pane.classList) return;
    pane.classList.remove('ws-split', 'ws-gearing');
    if (names) names.split(' ').forEach(function (name) { pane.classList.add(name); });
  }

  function setup(car) {
    var slots = RC.tuningParts.CATEGORIES.filter(function (c) { return c.system === system; })
      .map(function (c) { return c.id; });
    var open = RC.tuningParts.settings(car.id).filter(function (s) {
      return s.unlocked && slots.indexOf(s.needs) >= 0;
    });
    add(el.detail, 'b', 'ws-sub', 'Set-up');
    if (!open.length) {
      add(el.detail, 'div', 'ws-caption', system === 'Transmission' ?
        'Fit the competition plate differential to set its preload and locking' :
        'Fit a suspension kit to adjust ride height, springs and bars, or a race brake kit to adjust brake balance');
      return false;
    }
    /* the bias reads as this car's own front share, not the sedan's */
    var kind = RC.vehicleHandling ?
      RC.vehicleHandling.of(car.id === 'own' ? null : car.mesh) : { bias: 0.8 };
    open.forEach(function (s) {
      var line = add(el.detail, 'div', 'ws-step');
      add(line, 'span', '', s.name);
      function step(way) { done(RC.tuningParts.set(car.id, s.key, s.value + way * s.step)); }
      button(line, 'tuning-less-' + s.key, '\u2212', function () { step(-1); });
      var shown = s.format ? s.format(s.value) : s.unit === 'bias' ? Math.round((kind.bias + s.value - s.stock) * 100) + ' %' :
        s.stock === 0 ? Math.round(s.value * 1000) + ' mm' : Math.round(s.value * 100) + ' %';
      add(line, 'span', 'ws-value', shown);
      button(line, 'tuning-more-' + s.key, '+', function () { step(1); });
    });
    return true;
  }

  /* the visit's own picture of what is chosen (js/workshop-session.js) */
  function share(car, parts) {
    if (!RC.workshop) return;
    var settings = {};
    RC.tuningParts.settings(car.id).forEach(function (s) { settings[s.key] = s.value; });
    /* the comparison is drawn again when the gearing changes */
    settings.gearing = gearingOf(car, parts);
    RC.workshop.set({ car: car, mesh: car.mesh, slot: picked.slot, candidate: picked.id,
      fitted: parts, proposed: propose(parts, picked.slot, picked.id), settings: settings,
      base: o.base, condition: o.condition ? o.condition() : 100,
      wear: o.wear ? o.wear() : null });
  }

  function gearingOf(car, parts) {
    return parts.transmission ? RC.tuningParts.gearing(car.id, parts.transmission) : null;
  }

  function render() {
    var tp = RC.tuningParts, car = o.car(), parts = tp.fitted(car.id), view = tp.view(car.id);
    var slots = tp.CATEGORIES.filter(function (c) { return c.system === system; });
    if (!picked || !slots.some(function (c) { return c.id === picked.slot; })) {
      picked = { slot: slots[0].id, id: parts[slots[0].id] || null };
    }
    var listAt = el.list.scrollLeft, slotsAt = el.slots ? el.slots.scrollLeft : 0;
    var detailAt = el.detail.scrollTop;
    /* before anything is cleared: a removed button is no longer the focused one */
    var held = typeof document !== 'undefined' && document.activeElement && document.activeElement.id;
    el.list.textContent = '';
    el.actions.textContent = '';
    el.detail.textContent = '';
    if (el.live) el.live.textContent = '';
    el.slots = add(el.list, 'div', 'ws-row');
    var choices = add(el.list, 'div', 'ws-row');
    function choose(slot, id) {
      return function () {
        picked = { slot: slot, id: id };
        el.detail.scrollTop = 0;
        refresh();
      };
    }
    slots.forEach(function (c) {
      button(el.slots, 'tuning-slot-' + c.id, c.name, choose(c.id, parts[c.id] || null),
        'ws-chip' + (c.id === picked.slot ? ' ws-on' : ''),
        RC.workshopArt ? RC.workshopArt.part(c.id) : null);
    });
    card(choices, 'tuning-part-stock-' + picked.slot, picked.slot, 'Stock',
      parts[picked.slot] ? 'Free' : 'Fitted', picked.id === null, choose(picked.slot, null),
      false, parts[picked.slot] && picked.id === null ? 'fitted' : '', 0);
    var offered = view.filter(function (p) { return p.slot === picked.slot; });
    /* what fits this car comes first */
    offered.sort(function (a, b) { return b.compatible - a.compatible; });
    offered.forEach(function (p) {
      var note = p.fitted ? 'Fitted' : !p.compatible ? p.reason :
        p.owned ? 'Owned' : '$' + p.price;
      var state = p.fitted ? 'fitted' : !p.compatible ? 'warn' : p.owned ? 'owned' : 'price';
      card(choices, 'tuning-part-' + p.id, p.slot, p.name, note, picked.id === p.id,
        choose(p.slot, p.id), !p.compatible, state, p.level, p.id);
    });
    share(car, parts);
    detail(car, parts);
    el.choices = choices;
    el.slots.scrollLeft = slotsAt;
    el.detail.scrollTop = detailAt;
    el.list.scrollLeft = listAt;
    var again = held && document.getElementById(held);
    if (again && again.focus) again.focus({ preventScroll: true });
  }

  function stamp() {
    var car = o.car();
    return JSON.stringify([car.id, !!car.mesh, system, picked, RC.save.wallet(),
      RC.tuningParts.fitted(car.id), RC.tuningParts.settings(car.id),
      gearingOf(car, RC.tuningParts.fitted(car.id)), o.condition && o.condition(),
      o.wear && o.wear()]);
  }

  function refresh() {
    if (!isOpen) return;
    if (stamp() === drawn) return;
    render();
    drawn = stamp();
  }

  /* one system's parts, into the hosts the garage's view gives */
  function open(options) {
    o = options;
    el = { list: o.list, actions: o.actions, detail: o.detail, live: o.live };
    system = o.system;
    isOpen = true;
    picked = null;
    drawn = '';
    el.detail.scrollTop = 0;
    refresh();
  }

  function close() {
    if (isOpen) {
      el.list.textContent = '';
      el.actions.textContent = '';
      el.detail.textContent = '';
      if (el.live) el.live.textContent = '';
      split();
    }
    isOpen = false;
  }

  return {
    open: open, close: close, refresh: refresh, propose: propose, figures: figures,
    get isOpen() { return isOpen; }
  };
})();
