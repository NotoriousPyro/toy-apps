/* Real Car — the workshop's comparison: the car as it is against the car with
 * the chosen part, in numbers and curves. Only what the part's system can
 * change is shown. Figures come from RC.tuningMenu.figures.
 *
 * RC.workshopGraphs = {
 *   mount(host)   draws into host what the visit (RC.workshop) has chosen
 *   compare(host, { system, slot, current, selected, condition, wear })
 *   rows(system, slot, current, selected) -> [{ name, unit, from, to, change, better }]
 *   ranges(current, selected) -> { gain: [[rpm, rpm]], loss: [[rpm, rpm]] }
 *   chart(host, { id, title, x: { unit, ticks }, series: [{ points: [[x, y]] }, ...],
 *                 unit, cursor }) -> canvas, for other comparisons (gear lines
 *                 against road speed): series[0] is the car now, [1] the
 *                 choice, further ones keep their own color. Move or tap over
 *                 it to read the values.
 * } */
window.RC = window.RC || {};
RC.workshopGraphs = (function () {
  'use strict';

  var NOW = '#6fc3ff', NEXT = '#ffc54d';
  var at = {};                 /* chart id -> where he last pointed */

  function power(p) { return p.nm * p.rpm / 9549; }

  function peak(curve, value) {
    return curve.reduce(function (best, p) { return value(p) > value(best) ? p : best; }, curve[0]);
  }

  /* more: +1 a larger figure is better, -1 worse, 0 neither */
  function row(name, unit, from, to, more, digits) {
    var k = Math.pow(10, digits || 0);
    var a = from == null ? null : Math.round(from * k) / k, b = to == null ? null : Math.round(to * k) / k;
    var change = a == null || b == null ? 0 : Math.round((b - a) * k) / k;
    return { name: name, unit: unit, from: a, to: b, change: change,
      better: change * more > 0 ? 1 : change * more < 0 ? -1 : 0 };
  }

  function rows(system, slot, a, b) {
    function pct(name, key, more) { return row(name, '%', a[key] * 100, b[key] * 100, more); }
    var family = RC.tuningParts && RC.tuningParts.family(slot);
    if (family && family.rows) return family.rows(a, b, row);
    if (system === 'Chassis') {
      var list = [pct('Road grip', 'grip', 1), pct('Grass grip', 'grass', 1), pct('Turn-in', 'response', 1)];
      if (slot === 'suspension') {
        list.push(row('Front height', 'mm', a.front * 1000, b.front * 1000, 0),
          row('Rear height', 'mm', a.rear * 1000, b.rear * 1000, 0), pct('Body roll', 'roll', -1));
      }
      if (slot === 'pads' || slot === 'brakes') {
        list.push(pct('Brake torque', 'brake', 1), pct('Fade resistance', 'fade', 1),
          pct('Front bias', 'bias', 0));
      }
      return list;
    }
    if (system === 'Transmission') {
      /* a cvt has no gears to count and no change to time */
      function stepped(f, key) { return f.box.cvt ? null : key(f.box); }
      function gears(box) { return box.ratios.length; }
      function change(box) { return box.shiftTime; }
      function revUp(box) {
        var engine = RC.transmission.engine(box);
        return (engine.redline - RC.transmission.IDLE) / engine.spinUp;
      }
      function launch(box) { return RC.transmission.IDLE + RC.transmission.engine(box).stall; }
      return [
        row('Gears', '', stepped(a, gears), stepped(b, gears), 0),
        row('Final drive', '', a.box.final, b.box.final, 0, 1),
        row('Gear change', 's', stepped(a, change), stepped(b, change), -1, 2),
        row('Free revs, idle to limit', 's', revUp(a.box), revUp(b.box), -1, 2),
        row('Launch revs', 'rpm', launch(a.box), launch(b.box), 0),
        row('Top speed', 'km/h', a.top, b.top, 1),
        row('0\u2013100 km/h', 's', a.sprint, b.sprint, -1, 1)
      ];
    }
    return [
      row('Peak power', 'kW', a.power, b.power, 1),
      row('Peak torque', 'Nm', a.torque, b.torque, 1),
      row('Top speed', 'km/h', a.top, b.top, 1),
      row('0\u2013100 km/h', 's', a.sprint, b.sprint, -1, 1)
    ];
  }

  /* where in the revs the choice pulls harder or weaker than now (1 Nm on) */
  function ranges(a, b) {
    var out = { gain: [], loss: [] }, last = null;
    b.curve.forEach(function (p, i) {
      var d = p.nm - a.curve[i].nm, way = d >= 1 ? 'gain' : d <= -1 ? 'loss' : null;
      if (way) {
        if (way === last) out[way][out[way].length - 1][1] = p.rpm;
        else out[way].push([p.rpm, p.rpm]);
      }
      last = way;
    });
    return out;
  }

  function add(parent, tag, css, text) {
    var node = document.createElement(tag);
    if (css) node.className = css;
    if (text != null) node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  function shown(n) { return n == null ? '\u2013' : String(n).replace('-', '\u2212'); }

  function signed(n) { return (n > 0 ? '+' : n < 0 ? '\u2212' : '\u00b1') + Math.abs(n); }

  function nice(span) {
    var step = Math.pow(10, Math.floor(Math.log10(span / 3 || 1)));
    while (span / step > 4) step *= span / step > 8 ? 5 : 2;
    return step;
  }

  function valueAt(points, x) {
    if (x < points[0][0] || x > points[points.length - 1][0]) return null;
    for (var i = 1; i < points.length; i++) {
      if (x <= points[i][0]) {
        var a = points[i - 1], b = points[i];
        return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0] || 1);
      }
    }
    return points[points.length - 1][1];
  }

  function chart(host, o) {
    add(host, 'div', 'wg-title', o.title);
    var canvas = add(host, 'canvas', 'wg-chart');
    canvas.id = o.id;
    var read = add(host, 'div', 'wg-read');
    read.id = o.id + '-read';
    var w = Math.max(200, host.clientWidth ? host.clientWidth - 2 : 300), h = 132, dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    var ticks = o.x.ticks, low = ticks[0], high = o.x.max || ticks[ticks.length - 1];
    var most = 0;
    o.series.forEach(function (s) { s.points.forEach(function (p) { most = Math.max(most, p[1]); }); });
    var step = nice(most || 1);
    most = Math.ceil((most || 1) * 1.04 / step) * step;
    var left = 36, right = w - 8, top = 8, bottom = h - 20;
    function px(x) { return left + (x - low) / (high - low) * (right - left); }
    function py(y) { return bottom - y / most * (bottom - top); }

    function draw() {
      var g = canvas.getContext('2d'), x = at[o.id] === undefined ? o.cursor : at[o.id];
      x = Math.max(low, Math.min(high, x === undefined ? high : x));
      if (g.setTransform) g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      g.font = '12px sans-serif';
      g.lineWidth = 1;
      g.strokeStyle = '#333a44';
      g.fillStyle = '#aab2bd';
      g.textAlign = 'right';
      for (var y = 0; y <= most + 1e-9; y += step) {
        g.beginPath(); g.moveTo(left, py(y)); g.lineTo(right, py(y)); g.stroke();
        g.fillText(String(Math.round(y * 10) / 10), left - 5, py(y) + 4);
      }
      g.textAlign = 'center';
      ticks.forEach(function (t) { g.fillText(String(t), Math.min(px(t), right - 14), h - 5); });
      /* the gap between now and the choice: green gained, red lost */
      if (o.series.length === 2 && o.series[0].points.length === o.series[1].points.length) {
        var a = o.series[0].points, b = o.series[1].points;
        for (var i = 1; i < a.length; i++) {
          var d = b[i][1] + b[i - 1][1] - a[i][1] - a[i - 1][1];
          if (Math.abs(d) < 2) continue;
          g.fillStyle = d > 0 ? 'rgba(110,220,130,0.28)' : 'rgba(255,100,90,0.38)';
          g.beginPath();
          g.moveTo(px(a[i - 1][0]), py(a[i - 1][1]));
          g.lineTo(px(a[i][0]), py(a[i][1]));
          g.lineTo(px(b[i][0]), py(b[i][1]));
          g.lineTo(px(b[i - 1][0]), py(b[i - 1][1]));
          g.fill();
        }
      }
      o.series.forEach(function (s, n) {
        g.strokeStyle = s.color || (n ? NEXT : NOW);
        g.lineWidth = n ? 2.5 : 2;
        g.setLineDash(n === 1 ? [7, 4] : []);
        g.beginPath();
        s.points.forEach(function (p, i) {
          if (i) g.lineTo(px(p[0]), py(p[1]));
          else g.moveTo(px(p[0]), py(p[1]));
        });
        g.stroke();
      });
      g.setLineDash([]);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(px(x), top); g.lineTo(px(x), bottom); g.stroke();
      var values = o.series.map(function (s) {
        var v = valueAt(s.points, x);
        return v == null ? null : Math.round(v);
      });
      var line = Math.round(x) + ' ' + o.x.unit + ':  ' +
        values.map(function (v) { return v == null ? '\u2013' : v; }).join(' \u2192 ') + ' ' + o.unit;
      if (values.length === 2 && values[0] != null && values[1] != null) {
        line += '  (' + signed(values[1] - values[0]) + ')';
      }
      read.textContent = line;
    }

    function point(e) {
      var box = canvas.getBoundingClientRect();
      var x = low + ((e.clientX - box.left) * w / box.width - left) / (right - left) * (high - low);
      at[o.id] = Math.round(Math.max(low, Math.min(high, x)) / (o.x.snap || 1)) * (o.x.snap || 1);
      draw();
    }
    canvas.addEventListener('pointerdown', point);
    canvas.addEventListener('pointermove', point);
    draw();
    return canvas;
  }

  function table(host, list) {
    var t = add(host, 'table', 'wg-table');
    var head = add(t, 'tr');
    add(head, 'th');
    add(head, 'th', 'wg-now', 'Now');
    add(head, 'th', 'wg-next', 'Selected');
    add(head, 'th', '', 'Change');
    list.forEach(function (r) {
      var tr = add(t, 'tr');
      var name = add(tr, 'td', '', r.name);
      add(name, 'small', '', ' ' + r.unit);
      add(tr, 'td', 'wg-now', shown(r.from));
      add(tr, 'td', 'wg-next', shown(r.to));
      add(tr, 'td', r.better > 0 ? 'wg-up' : r.better < 0 ? 'wg-down' : 'wg-same',
        r.change ? signed(r.change) : '\u2013');
    });
  }

  function spans(list) {
    return list.map(function (r) { return r[0] === r[1] ? r[0] : r[0] + '\u2013' + r[1]; }).join(', ') + ' rpm';
  }

  function compare(host, o) {
    var a = o.current, b = o.selected;
    /* damaged wheels change how it drives; dents and scratches do not */
    if (o.wear) {
      add(host, 'div', 'wg-note wg-down', 'Wheel damage: top speed, 0\u2013100 and grip are as it drives now');
    }
    if (o.condition < 100) {
      add(host, 'div', 'wg-note', 'Condition ' + o.condition + '%: dents and scratches do not slow the car');
    }
    table(host, rows(o.system, o.slot, a, b));
    if (o.system === 'Transmission' && (a.box.cvt || b.box.cvt)) {
      add(host, 'div', 'wg-title', 'Engine speed (rpm) by road speed');
      RC.workshopGearingChart.draw(host, a.box, b.box, b.radius);
    }
    /* neither changes the engine's pull */
    if (o.system === 'Chassis' || o.system === 'Transmission') return;
    var r = ranges(a, b), words = add(host, 'div', 'wg-note');
    words.id = 'workshop-ranges';
    if (r.gain.length) add(words, 'div', 'wg-up', 'Pulls harder at ' + spans(r.gain));
    if (r.loss.length) add(words, 'div', 'wg-down', 'Pulls weaker at ' + spans(r.loss));
    if (!r.gain.length && !r.loss.length) add(words, 'div', 'wg-same', 'Same pull as now');
    var cursor = peak(b.curve, power).rpm;
    [['torque', 'Torque (Nm) by RPM', 'Nm', function (p) { return p.nm; }],
      ['power', 'Power (kW) by RPM', 'kW', power]].forEach(function (c) {
      function line(f) { return { points: f.curve.map(function (p) { return [p.rpm, c[3](p)]; }) }; }
      chart(host, { id: 'workshop-' + c[0], title: c[1], unit: c[2], cursor: cursor,
        x: { unit: 'rpm', ticks: [1000, 2000, 3000, 4000, 5000, 6000], max: 6500, snap: 250 },
        series: [line(a), line(b)] });
    });
  }

  /* the comparison follows the visit (js/workshop-session.js) */
  function render(host, state) {
    var car = state.car, slot = state.slot;
    host.textContent = '';
    if (!state.open || !car || !slot || !state.base || !RC.tuningParts) return;
    var category = RC.tuningParts.CATEGORIES.filter(function (c) { return c.id === slot; })[0];
    if (!category || category.system !== state.system) return;
    function figures(parts) {
      return RC.tuningMenu.figures(car, state.base, parts, state.settings, state.wear);
    }
    compare(host, { system: state.system, slot: slot, current: figures(state.fitted),
      selected: figures(state.proposed), condition: state.condition, wear: state.wear });
  }

  /* host: its place in the right slot, made once with the view */
  function mount(host) {
    return RC.workshop.subscribe(function (state) { render(host, state); });
  }

  return { mount: mount, compare: compare, rows: rows, ranges: ranges, chart: chart };
})();
