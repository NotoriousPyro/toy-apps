/* Real Car — setting up a fitted race gearbox: the chart, then the ratios,
 * the final drive and when and how fast it changes. Nothing reaches the car
 * until he applies it.
 *
 * RC.workshopTransmission = {
 *   render(host, car, boxId, applied, live)   car: { id, mesh }; boxId: the
 *                     fitted box; applied(): after a change is saved; live: where
 *                     the chart and its buttons go, else over the rows in host.
 *                     True when there are gears to set.
 * } */
window.RC = window.RC || {};
RC.workshopTransmission = (function () {
  'use strict';

  var draft = null;            /* { key: car and box, values } not yet applied */

  function add(parent, tag, css, text) {
    var node = document.createElement(tag);
    if (css) node.className = css;
    if (text != null) node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  function button(parent, id, text, run, off, tone) {
    var b = add(parent, 'button', tone || 'ws-btn', text);
    b.id = id;
    b.type = 'button';
    b.disabled = !!off;
    b.addEventListener('click', function (e) {
      /* one worked from the keyboard keeps it, for the next step */
      if (b.blur && !(e && e.detail === 0)) b.blur();
      run();
    });
    return b;
  }

  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  function render(host, car, boxId, applied, live) {
    add(host, 'b', 'ws-sub', 'Gearing');
    var box = boxId && RC.data.gearboxes[boxId];
    if (box && box.cvt) {
      add(host, 'div', 'ws-caption', 'The CVT picks its own ratio: there are no gears to set');
      return;
    }
    /* a vehicle may keep its own gearbox whatever is fitted */
    if (!box || !box.race || RC.transmission.of(car.mesh, boxId) !== box) {
      add(host, 'div', 'ws-caption',
        'Fit a race gearbox to set ratios, final drive, shift points and shift time');
      return;
    }
    var section = add(host, 'div', 'wt-setup');
    section.id = 'gearing';
    var top = live ? add(live, 'div', 'wt-setup') : null;
    var setup = RC.transmissionSetup, key = car.id + ' ' + boxId;
    var saved = RC.tuningParts.gearing(car.id, boxId);
    var current = saved ? setup.apply(box, saved) : box;
    var now = setup.values(current), sold = setup.values(box);
    if (!draft || draft.key !== key) draft = { key: key, values: now };

    function paint() {
      var v = draft.values, selected = setup.apply(box, v);
      var radius = RC.transmission.wheelRadius(car.mesh);
      var height = host.scrollTop;
      var held = typeof document !== 'undefined' && document.activeElement && document.activeElement.id;
      section.textContent = '';
      if (top) top.textContent = '';
      var seen = top || section;
      var head = add(seen, 'div', 'wt-head');
      add(head, 'span', '', box.name);
      var fastest = RC.transmission.speed(selected, v.ratios.length, RC.transmission.REDLINE, radius);
      add(head, 'small', '', 'Top gear reaches ' + Math.round(fastest * 3.6) + ' km/h at the redline');
      RC.workshopGearingChart.draw(seen, current, selected, radius);

      function row(id, name, field, index, unit, digits) {
        var value = index == null ? v[field] : v[field][index];
        var range = setup.limits(box, v, field, index);
        var line = add(section, 'div', 'wt-row' +
          (value === (index == null ? now[field] : now[field][index]) ? '' : ' wt-changed'));
        add(line, 'span', 'wt-name', name);
        function step(way) {
          draft.values = setup.set(box, v, field, index, value + way * range.step);
          paint();
        }
        button(line, 'gear-less-' + id, '\u2212', function () { step(-1); }, value <= range.min);
        add(line, 'span', 'wt-value', value.toFixed(digits) + unit).id = 'gear-value-' + id;
        button(line, 'gear-more-' + id, '+', function () { step(1); }, value >= range.max);
      }

      v.ratios.forEach(function (r, i) { row('ratio' + (i + 1), 'Gear ' + (i + 1), 'ratios', i, '', 2); });
      row('final', 'Final drive', 'final', null, '', 1);
      row('up', 'Shift up at', 'upRpm', null, ' rpm', 0);
      row('down', 'Floored, shift down below', 'downRpm', null, ' rpm', 0);
      row('time', 'Each shift takes', 'shiftTime', null, ' s', 2);

      var drops = add(section, 'table', 'wg-table');
      drops.id = 'gearing-shifts';
      var titles = add(drops, 'tr');
      ['Full throttle', 'at km/h', 'Revs drop to'].forEach(function (t) { add(titles, 'th', '', t); });
      RC.workshopGearingChart.shifts(selected, radius).forEach(function (s) {
        var tr = add(drops, 'tr');
        add(tr, 'td', '', s.from + ' \u2192 ' + s.to);
        add(tr, 'td', '', String(Math.round(s.kmh)));
        add(tr, 'td', '', Math.round(s.lands) + ' rpm');
      });

      var buttons = add(seen, 'div', 'wt-buttons');
      function choose(values) { return function () { draft.values = values; paint(); }; }
      button(buttons, 'gear-reset', 'Reset to default', choose(sold), same(v, sold));
      button(buttons, 'gear-cancel', 'Cancel', choose(now), same(v, now));
      button(buttons, 'gear-apply', 'Apply', function () {
        if (!RC.tuningParts.setGearing(car.id, v)) return;
        draft = null;
        applied();
      }, same(v, now), 'ws-btn ws-go');
      host.scrollTop = height;
      var again = held && document.getElementById(held);
      if (again && again.focus) again.focus({ preventScroll: true });
    }

    paint();
    return true;
  }

  return { render: render };
})();
