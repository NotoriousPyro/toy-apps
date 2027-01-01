/* Real Car — the parts workshop: browse a car's parts by system, see what one
 * would change before paying for it, buy, fit, take off and set up.
 *
 * RC.tuningMenu = {
 *   open(o)     o: { car() -> { id, name, model, mesh },
 *                 base: { maxSpeed, knots } the stock pull and top speed,
 *                 repair() -> { text, idle }, onRepair, onChange, onBack, onClose }
 *   close(), refresh() (every frame: redraws only after a change), isOpen
 *   propose(fitted, slot, partId or null)  the slot map that would result
 *   figures(car, base, parts, settings)    what such a car does
 * }
 * The figures use what driving uses: js/tuning-engine.js rev by rev,
 * js/tuning-chassis.js, the model's own handling and its weight. */
window.RC = window.RC || {};
RC.tuningMenu = (function () {
  'use strict';

  var SYSTEMS = ['Engine', 'Turbo', 'Chassis'];
  /* the stock sedan's engine: what a factor of 1 reads as */
  var STOCK_NM = [[1000, 128], [2000, 175], [3000, 192], [4000, 196], [5000, 182], [6500, 142]];
  var SEDAN_KG = 1400;

  var root = null, el = {}, o = null, isOpen = false;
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
    var again = true;
    while (again) {
      again = false;
      Object.keys(out).forEach(function (s) {
        var needs = RC.tuningParts.part(out[s]).needs;
        var held = Object.keys(needs).every(function (n) {
          var have = out[n] && RC.tuningParts.part(out[n]);
          return have && have.level >= needs[n];
        });
        if (!held) {
          delete out[s];
          again = true;
        }
      });
    }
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

  function figures(car, base, parts, settings) {
    var m = modelOf(car);
    var factors = RC.tuningEngine.curve(parts).map(function (p) { return [p.rpm, p.torque]; });
    var perf = RC.tuningParts.performance(null, parts);
    var chassis = RC.tuningChassis.of(parts, settings);
    var engine = m.kind.accel * m.scale * m.kg / SEDAN_KG;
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
    var gears = RC.data.tuning.car.gears, gear = 1, v = 0, t = 0, sprint = null;
    var cap = base.maxSpeed * perf.speed * m.kind.top, dt = 0.02;
    while (v < cap && t < 120) {
      while (gear < gears.length && v > gears[gear - 1].upAt * m.kind.gear) gear++;
      var rpm = Math.min(6500, 700 + v * gears[gear - 1].ratio * 140);
      var gain = lerp(base.knots, v) * m.kind.accel * m.scale * lerp(factors, rpm) -
        0.0009 * m.kind.drag * v * v - 0.14;
      if (gain < 0.005) break;
      v += gain * dt;
      t += dt;
      if (sprint == null && v >= 100 / 3.6) sprint = t;
    }
    var top = Math.min(v, cap);
    return {
      curve: curve, torque: torque, power: power, top: top * 3.6, sprint: sprint,
      grip: chassis.grip, grass: chassis.grass, response: 1 / chassis.turnIn,
      front: chassis.front, rear: chassis.rear, roll: chassis.roll
    };
  }

  /* ---- the panel ---- */

  function add(parent, tag, css, text) {
    var node = document.createElement(tag);
    if (css) node.style.cssText = css;
    if (text != null) node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  function button(parent, id, text, run, tone) {
    var b = add(parent, 'button', 'min-height:38px;padding:6px 12px;border:0;border-radius:8px;' +
      'color:#fff;font:inherit;cursor:pointer;background:' + (tone || '#444a52'), text);
    b.id = id;
    b.type = 'button';
    b.addEventListener('click', function () {
      if (b.blur) b.blur();
      run();
    });
    return b;
  }

  function build() {
    root = document.createElement('div');
    root.id = 'tuning-menu';
    root.className = 'overlay';
    root.style.cssText = 'position:fixed;display:none;flex-direction:column;box-sizing:border-box;' +
      'background:rgba(20,22,26,0.96);color:#eee;border-radius:10px;font:14px sans-serif;' +
      'z-index:30;padding:10px;gap:8px';
    var head = add(root, 'div', 'flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:6px');
    button(head, 'tuning-back', '\u2039 Back', function () { close(); o.onBack(); });
    el.title = add(head, 'b', 'flex:1;min-width:90px;font-size:16px');
    el.wallet = add(head, 'b', 'color:#ffd479;white-space:nowrap');
    el.wallet.id = 'tuning-wallet';
    el.repair = button(head, 'tuning-repair', '', function () { o.onRepair(); refresh(); }, '#2f6fed');
    button(head, 'tuning-close', 'Close', function () { o.onClose(); });
    el.tabs = add(root, 'div', 'flex:none;display:flex;gap:6px');
    el.body = add(root, 'div', 'flex:1;min-height:0;display:flex;gap:10px');
    el.list = add(el.body, 'div', 'overflow-y:auto;min-height:0');
    el.list.id = 'tuning-list';
    el.detail = add(el.body, 'div', 'overflow-y:auto;min-height:0;flex:1');
    el.detail.id = 'tuning-detail';
    document.body.appendChild(root);
    window.addEventListener('resize', function () { if (isOpen) layout(); });
  }

  function layout() {
    var w = window.innerWidth, h = window.innerHeight;
    var tight = h < 560 || w < 600, upright = w < 600;
    var width = tight ? w - 8 : Math.min(760, w - 32);
    root.style.left = (w - width) / 2 + 'px';
    root.style.width = width + 'px';
    root.style.top = tight ? '4px' : '72px';
    root.style.height = (tight ? h - 8 : Math.min(620, h - 100)) + 'px';
    el.body.style.flexDirection = upright ? 'column' : 'row';
    el.list.style.flex = upright ? '0 0 38%' : '0 0 ' + Math.min(270, width * 0.4) + 'px';
  }

  function row(text, note, on, run, dim) {
    var b = button(el.list, '', '', run, on ? '#2f6fed' : '#30353d');
    b.style.cssText += ';display:flex;justify-content:space-between;gap:8px;width:100%;' +
      'text-align:left;margin:0 0 4px;opacity:' + (dim ? '0.6' : '1');
    b.removeAttribute('id');
    add(b, 'span', '', text);
    add(b, 'span', 'white-space:nowrap;opacity:0.85', note);
    return b;
  }

  function fmt(f) {
    return [
      ['Power', Math.round(f.power) + ' kW'],
      ['Torque', Math.round(f.torque) + ' Nm'],
      ['Top speed', Math.round(f.top) + ' km/h'],
      ['0\u2013100 km/h', f.sprint == null ? '\u2013' : f.sprint.toFixed(1) + ' s'],
      ['Road grip', Math.round(f.grip * 100) + ' %'],
      ['Grass grip', Math.round(f.grass * 100) + ' %'],
      ['Turn-in', Math.round(f.response * 100) + ' %'],
      ['Ride height', Math.round(f.front * 1000) + ' / ' + Math.round(f.rear * 1000) + ' mm'],
      ['Body roll', Math.round(f.roll * 100) + ' %']
    ];
  }

  function table(columns) {
    var t = add(el.detail, 'table', 'width:100%;border-collapse:collapse;font-size:13px');
    var head = add(t, 'tr');
    add(head, 'th');
    columns.forEach(function (c) { add(head, 'th', 'text-align:right;color:' + c.color, c.name); });
    var rows = columns.map(function (c) { return fmt(c.figures); });
    rows[0].forEach(function (line, i) {
      var tr = add(t, 'tr', 'border-top:1px solid #333a44');
      add(tr, 'td', 'opacity:0.75;padding:2px 0', line[0]);
      columns.forEach(function (c, n) {
        var value = rows[n][i][1];
        /* what the part would change stands out */
        add(tr, 'td', 'text-align:right;white-space:nowrap' +
          (n === 2 && value !== rows[1][i][1] ? ';color:#ffd479;font-weight:bold' : ''), value);
      });
    });
  }

  function graph(columns) {
    add(el.detail, 'div', 'margin:8px 0 2px;opacity:0.75', 'Torque (Nm) by engine speed (rpm)');
    var c = add(el.detail, 'canvas', 'width:100%;max-width:440px;display:block');
    c.id = 'tuning-curve';
    c.width = 440;
    c.height = 170;
    var g = c.getContext('2d');
    var most = 50;
    columns.forEach(function (col) { most = Math.max(most, col.figures.torque); });
    most = Math.ceil(most * 1.05 / 50) * 50;
    function x(rpm) { return 34 + (rpm - 1000) / 5500 * 398; }
    function y(nm) { return 150 - nm / most * 142; }
    g.font = '11px sans-serif';
    g.strokeStyle = '#333a44';
    g.fillStyle = '#9aa0a8';
    g.lineWidth = 1;
    for (var nm = 0; nm <= most; nm += 50) {
      g.beginPath(); g.moveTo(34, y(nm)); g.lineTo(432, y(nm)); g.stroke();
      if (nm % 100 === 0) g.fillText(nm, 6, y(nm) + 4);
    }
    for (var rpm = 1000; rpm <= 6000; rpm += 1000) g.fillText(rpm, x(rpm) - 12, 165);
    columns.forEach(function (col, n) {
      g.strokeStyle = col.color;
      g.lineWidth = n === 2 ? 3 : 2;
      g.setLineDash(n === 2 ? [7, 4] : []);
      g.beginPath();
      col.figures.curve.forEach(function (p, i) {
        if (i) g.lineTo(x(p.rpm), y(p.nm));
        else g.moveTo(x(p.rpm), y(p.nm));
      });
      g.stroke();
    });
    g.setLineDash([]);
  }

  function done(r) {
    if (r === false) return;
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

    add(el.detail, 'b', 'display:block;font-size:15px', part ? part.name : 'Stock ' + category.name.toLowerCase());
    var lost = Object.keys(parts).filter(function (s) { return s !== slot && !proposed[s]; });
    var note = part && part.reason && !part.fitted ? part.reason :
      lost.length ? 'Also takes off: ' + lost.map(function (s) { return tp.part(parts[s]).name; }).join(', ') :
      part ? (part.fitted ? 'Fitted now' : part.owned ? 'You own it: fitting is free' : 'Price $' + part.price) :
      on ? 'Back to stock, free. The part stays yours' : 'Fitted now';
    var why = add(el.detail, 'div', 'margin:2px 0 6px;color:' +
      (part && part.reason && !part.fitted || lost.length ? '#ff9c7a' : '#b8c0ca'), note);
    why.id = 'tuning-note';

    var actions = add(el.detail, 'div', 'display:flex;gap:6px;margin-bottom:8px');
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
        done(r.ok ? r : false);
      };
    } else if (on) {
      label = 'Refit stock';
      run = function () { done(tp.remove(car.id, slot)); };
    }
    if (label) {
      var act = button(actions, 'tuning-act', label, off ? function () {} : run, off ? '#5a6069' : '#2f9e57');
      act.disabled = off;
    }

    /* what the parts that were never fitted are measured against */
    var columns = [
      { name: 'Stock', color: '#8d939c', figures: figures(car, o.base, {}, settings) },
      { name: 'Fitted', color: '#e8e8e8', figures: figures(car, o.base, parts, settings) },
      { name: 'Proposed', color: '#ffd479', figures: figures(car, o.base, proposed, settings) }
    ];
    table(columns);
    graph(columns);
    if (system === 'Chassis') setup(car);
  }

  function setup(car) {
    var list = RC.tuningParts.settings(car.id);
    add(el.detail, 'b', 'display:block;margin:10px 0 4px', 'Set-up');
    if (!list[0].unlocked) {
      add(el.detail, 'div', 'opacity:0.7', 'Fit a suspension kit to adjust ride height, springs and bars');
      return;
    }
    list.forEach(function (s) {
      var line = add(el.detail, 'div', 'display:flex;align-items:center;gap:8px;margin:2px 0');
      add(line, 'span', 'flex:1', s.name);
      function step(way) { done(RC.tuningParts.set(car.id, s.key, s.value + way * s.step)); }
      button(line, 'tuning-less-' + s.key, '\u2212', function () { step(-1); });
      add(line, 'span', 'width:62px;text-align:center', s.stock === 0 ?
        Math.round(s.value * 1000) + ' mm' : Math.round(s.value * 100) + ' %');
      button(line, 'tuning-more-' + s.key, '+', function () { step(1); });
    });
  }

  function render() {
    var tp = RC.tuningParts, car = o.car(), parts = tp.fitted(car.id), view = tp.view(car.id);
    var slots = tp.CATEGORIES.filter(function (c) { return c.system === system; });
    if (!picked || !slots.some(function (c) { return c.id === picked.slot; })) {
      picked = { slot: slots[0].id, id: parts[slots[0].id] || null };
    }
    var repair = o.repair();
    el.title.textContent = car.name;
    el.wallet.textContent = 'Wallet: $' + RC.save.wallet();
    el.repair.textContent = repair.text;
    el.repair.style.display = repair.idle ? 'none' : '';

    el.tabs.textContent = '';
    SYSTEMS.forEach(function (name) {
      button(el.tabs, 'tuning-tab-' + name.toLowerCase(), name, function () {
        system = name;
        picked = null;
        el.list.scrollTop = el.detail.scrollTop = 0;
        refresh();
      }, name === system ? '#2f6fed' : '#30353d').style.flex = '1';
    });

    var listAt = el.list.scrollTop, detailAt = el.detail.scrollTop;
    el.list.textContent = '';
    el.detail.textContent = '';
    slots.forEach(function (c) {
      add(el.list, 'div', 'margin:6px 0 3px;opacity:0.7;font-size:12px', c.name);
      function choose(id) {
        return function () {
          picked = { slot: c.id, id: id };
          el.detail.scrollTop = 0;
          refresh();
        };
      }
      function chosen(id) { return picked.slot === c.id && picked.id === id; }
      row('Stock', parts[c.id] ? '' : 'Fitted', chosen(null), choose(null)).id = 'tuning-part-stock-' + c.id;
      view.filter(function (p) { return p.slot === c.id; }).forEach(function (p) {
        row(p.name, p.fitted ? 'Fitted' : !p.compatible ? 'Locked' : p.owned ? 'Owned' : '$' + p.price,
          chosen(p.id), choose(p.id), !p.compatible).id = 'tuning-part-' + p.id;
      });
    });
    detail(car, parts);
    el.list.scrollTop = listAt;
    el.detail.scrollTop = detailAt;
  }

  function refresh() {
    if (!isOpen) return;
    var car = o.car();
    var now = JSON.stringify([car.id, system, picked, RC.save.wallet(), o.repair().text,
      RC.tuningParts.fitted(car.id), RC.tuningParts.settings(car.id)]);
    if (now === drawn) return;
    render();
    drawn = JSON.stringify([car.id, system, picked, RC.save.wallet(), o.repair().text,
      RC.tuningParts.fitted(car.id), RC.tuningParts.settings(car.id)]);
  }

  function open(options) {
    if (!root) build();
    o = options;
    isOpen = true;
    picked = null;
    drawn = '';
    root.style.display = 'flex';
    layout();
    refresh();
  }

  function close() {
    isOpen = false;
    if (root) root.style.display = 'none';
  }

  return {
    open: open, close: close, refresh: refresh, propose: propose, figures: figures,
    get isOpen() { return isOpen; }
  };
})();
