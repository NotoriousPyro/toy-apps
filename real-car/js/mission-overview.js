/* Real Car — the Missions list in the trip map: what is offered, what is
 * running and what is tracked, with Track and Stop tracking on every row
 * and on the map's mission card. Looking at a row or an icon starts and
 * routes nothing; only the buttons change the guidance.
 *
 * RC.missionOverview = {
 *   mount(container, { onLook, onChange })   the list inside the trip map;
 *                                            refresh() re-reads the missions
 *                                            and the tracking, destroy() empties
 *   actionRow(mission, onChange)             one mission with its Track or
 *                                            Stop tracking button, for the
 *                                            map's mission card
 * }
 *
 * The tracking itself lives in js/mission-guide.js and the targets in
 * js/missions.js (trackTarget); this module only shows them and presses
 * their buttons. */
window.RC = window.RC || {};
RC.missionOverview = (function () {
  'use strict';

  function guide() {
    return RC.missionGuide || null;
  }

  /* the button that tracks or untracks one mission; disabled when there
     is nothing to lead to (another mission is running, or it is done) */
  function trackButton(m, onChange) {
    var b = document.createElement('button');
    b.type = 'button';
    var g = guide();
    if (g && g.tracked() === m.id) {
      b.textContent = 'Stop tracking';
      b.className = 'mo-btn mo-stop';
      b.addEventListener('click', function () {
        g.untrack();
        onChange();
      });
    } else {
      b.textContent = 'Track';
      b.className = 'mo-btn mo-track';
      var target = RC.missions && typeof RC.missions.trackTarget === 'function' ?
        RC.missions.trackTarget(m.id) : null;
      b.disabled = !target;
      b.addEventListener('click', function () {
        if (g && g.track(m.id)) onChange();
      });
    }
    return b;
  }

  /* one mission with its button, for the map's mission card */
  function actionRow(m, onChange) {
    var row = document.createElement('div');
    row.className = 'mo-row';
    var label = document.createElement('span');
    label.className = 'mo-title';
    label.textContent = m.title;
    row.appendChild(label);
    row.appendChild(trackButton(m, onChange));
    return row;
  }

  /* status, giver and — for the running or tracked mission — its current
     objective, read even while tracking is switched off */
  function statusText(m, trackedId) {
    var parts = [m.status];
    if (m.giver) parts.push(m.giver);
    if (m.id === trackedId || m.status === 'Active') {
      var line = RC.missions && typeof RC.missions.objectiveLine === 'function' ?
        RC.missions.objectiveLine() : '';
      if (line) parts.push(line);
    }
    return parts.filter(Boolean).join(' \u00b7 ');
  }

  function mount(container, opts) {
    opts = opts || {};
    var onChange = opts.onChange || function () {};
    var head = document.createElement('div');
    head.className = 'mo-head';
    var title = document.createElement('strong');
    title.textContent = 'Missions';
    head.appendChild(title);
    var list = document.createElement('div');
    list.className = 'mo-list';
    container.appendChild(head);
    container.appendChild(list);

    function refresh() {
      var missions = RC.missionLocations.list();
      var g = guide();
      var trackedId = g ? g.tracked() : null;
      list.innerHTML = '';
      if (!missions.length) {
        var none = document.createElement('div');
        none.className = 'mo-none';
        none.textContent = 'No missions here yet';
        list.appendChild(none);
        return;
      }
      missions.forEach(function (m) {
        var row = document.createElement('div');
        row.className = 'mo-row' + (m.id === trackedId ? ' mo-tracked' : '');
        var main = document.createElement('button');
        main.type = 'button';
        main.className = 'mo-main';
        var name = document.createElement('span');
        name.className = 'mo-title';
        name.textContent = m.title;
        var status = document.createElement('span');
        status.className = 'mo-status';
        status.textContent = statusText(m, trackedId);
        main.appendChild(name);
        main.appendChild(status);
        /* reading a row starts and routes nothing */
        main.addEventListener('click', function () {
          if (opts.onLook) opts.onLook(m);
        });
        row.appendChild(main);
        row.appendChild(trackButton(m, onChange));
        list.appendChild(row);
      });
    }

    refresh();
    return { refresh: refresh, destroy: function () { container.innerHTML = ''; } };
  }

  return { mount: mount, actionRow: actionRow };
})();
