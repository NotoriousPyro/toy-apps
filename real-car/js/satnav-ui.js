/* Choosing a place starts guidance at once; the planner stays open until he closes it. */
RC.satnavUI = (function () {
  'use strict';

  function drawMini(ctx, project, width, height) {
    RC.satnavRoute.drawAll(ctx, { project: project, width: width, height: height });
  }

  var clearInput = null, shut = null;

  function bind(panel, clear) {
    clearInput = clear;
    var launcher = document.createElement('button');
    launcher.className = 'minimap-title';
    launcher.textContent = 'Map';
    launcher.setAttribute('aria-label', 'Plan a trip');
    panel.appendChild(launcher);
    panel.addEventListener('click', function (e) {
      if (launcher.contains(e.target) || e.target.classList.contains('minimap-canvas')) {
        launcher.blur();
        open();
      }
    });
    window.addEventListener('keydown', function (e) {
      if (e.code === 'KeyN' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey &&
          e.target.tagName !== 'INPUT' && RC.app.getState() === 'play') {
        e.preventDefault();
        open();
      }
    });
  }

  /* a new round starts without it */
  function close() { if (shut) shut(); }

  function open() {
    if (RC.app.getState() !== 'play' || RC.arrest.active ||
        document.getElementById('controls-overlay').offsetHeight) return;
    clearInput();
    RC.app.setState('pause');
    RC.audio.engine(0);
    var dialog = document.createElement('dialog');
    dialog.id = 'trip';
    dialog.setAttribute('aria-label', 'Plan a trip');
    dialog.innerHTML =
      '<header><strong>Plan a trip</strong><button id="trip-stop">Stop navigation</button>' +
      '<button id="trip-close">Close</button></header>' +
      '<div id="trip-pane">' +
      /* the Missions list: what is offered, running and tracked */
      '<div id="trip-missions"></div>' +
      /* the place for typing coordinates in, and what is selected */
      '<div id="trip-coords"></div><div id="trip-readout" role="status" hidden></div>' +
      '<div id="trip-search"></div>' +
      '<div id="trip-job" class="satnav-pin" role="status" hidden>' +
      '<div class="satnav-pin-title"></div><div class="satnav-pin-text" style="white-space:pre-line"></div>' +
      '<div class="satnav-pin-missions"></div>' +
      '<div class="satnav-pin-buttons"><button id="trip-job-close">Back</button></div></div>' +
      '<div id="trip-preview" class="satnav-pin" hidden>' +
      '<div class="satnav-pin-title"></div><div class="satnav-pin-text"></div>' +
      '<div class="satnav-pin-buttons"><button id="trip-back">Back</button></div></div></div>' +
      '<div id="trip-map"><span>Tap the map to drop a pin</span></div>';
    document.body.appendChild(dialog);
    dialog.showModal();
    /* the hud's hints and buttons keep out of sight round it */
    document.body.classList.add('map-open');

    var live = RC.satnav.state;
    var stop = dialog.querySelector('#trip-stop');
    var heading = dialog.querySelector('strong');
    var list = dialog.querySelector('#trip-search');
    var card = dialog.querySelector('#trip-preview');
    var back = dialog.querySelector('#trip-back');
    var selected, preview, places = [], symbols = [];
    var job = dialog.querySelector('#trip-job'), looked = null;    /* ids of the missions shown */
    var readout = dialog.querySelector('#trip-readout');
    var pin = RC.satnavPin.mount(list.parentNode, { onChange: refresh, onStart: start, onClear: unpin });
    var search = RC.satnavSearch.mount(list, select);
    /* the Missions list: tracking from the list, and browsing that
       starts nothing */
    var overview = RC.missionOverview.mount(dialog.querySelector('#trip-missions'), {
      onLook: function (m) { look([m]); },
      onChange: refresh
    });
    var map = RC.satnavMap.mount(dialog.querySelector('#trip-map'), {
      draw: draw,
      onTap: function (world, pixel) {
        var symbol = symbols.find(function (s) { return Math.hypot(s.x - pixel.x, s.y - pixel.y) < 18; });
        if (symbol) return look(symbol.missions);
        var hit = places.find(function (p) {
          return Math.hypot(p.x - pixel.x, p.y - pixel.y) < 16 ||
            p.label && Math.abs(p.label.x - pixel.x) < p.label.w && Math.abs(p.label.y - pixel.y) < 10;
        });
        if (!hit) return drop(world);
        pin.clear();
        selected = preview = looked = null;
        select(hit.place.id);
      }
    });
    var typed = RC.satnavCoordinates.mount(dialog.querySelector('#trip-coords'), { onPoint: function (world) {
      drop(world);
      var at = RC.satnavPosition.here();
      map.fit([at, world].concat(pin.route ? pin.route.points : []));
    } });

    /* reading about a mission leaves the drive and the pin as they are */
    function look(missions) {
      looked = missions.map(function (m) { return m.id; });
      selected = preview = null;
      RC.missionLocations.select(looked);
      refresh();
    }

    function showJob() {
      var missions = looked ? RC.missionLocations.list().filter(function (m) {
        return looked.indexOf(m.id) >= 0;
      }) : [];
      job.hidden = !missions.length;
      var actions = job.querySelector('.satnav-pin-missions');
      actions.innerHTML = '';
      if (job.hidden) return;
      var one = missions.length === 1;
      job.querySelector('.satnav-pin-title').textContent = one ? missions[0].title : missions.length + ' missions here';
      job.querySelector('.satnav-pin-text').textContent = one ?
        [missions[0].status, missions[0].giver].filter(Boolean).join('\n') :
        missions.map(function (m) { return m.title + ' \u00b7 ' + m.status; }).join('\n');
      /* tracking from the map too: the same buttons as the list */
      missions.forEach(function (m) {
        actions.appendChild(RC.missionOverview.actionRow(m, refresh));
      });
    }

    function drop(world) {
      selected = preview = looked = null;
      pin.tap(world);
    }

    /* Remove pin also ends a drive that is still running to it */
    function unpin(target) {
      var to = live.target;
      if (target && to && (to.id ? to.id === target.id : to.x === target.x && to.z === target.z)) {
        RC.satnav.stop();
        RC.satnavGuidance.dismiss();
      }
      refresh();
    }

    function draw(ctx, view) {
      var route = pin.route || preview;
      RC.policeRadar.draw(ctx, view.project);
      symbols = RC.missionLocations.group(RC.missionLocations.list(), view.project, 24);
      places = RC.minimap3d.streetPlaces(ctx, view, symbols);
      // Keep the current drive visible behind the candidate, with only
      // the candidate's flag and instructions in the foreground.
      if (live.status === 'driving' && (pin.target || selected)) {
        ctx.beginPath();
        live.route.points.forEach(function (p) {
          var at = view.project(p);
          ctx.lineTo(at.x, at.y);
        });
        ctx.strokeStyle = '#155047';
        ctx.lineWidth = 7;
        ctx.stroke();
        ctx.strokeStyle = '#75e7dc';
        ctx.lineWidth = 4;
        ctx.stroke();
      }
      /* a candidate stands in for his drive; the mission's route stays */
      RC.satnavRoute.drawAll(ctx, view, route ? { route: route, target: pin.target || selected } :
        pin.target || selected ? false : undefined);
      if (!route && pin.target) pin.draw(ctx, view);
      RC.missionGuide.draw(ctx, view.project, view.width, view.height);
      var trackedId = RC.missionGuide.tracked();
      symbols.forEach(function (s) {
        RC.satnavIcons.mission(ctx, s.x, s.y, s.missions.length,
          s.missions.some(function (m) { return m.status === 'Active'; }),
          !!looked && s.missions.some(function (m) { return looked.indexOf(m.id) >= 0; }));
        if (trackedId && s.missions.some(function (m) { return m.id === trackedId; })) {
          /* the tracked mission's symbol stands out from the place
             badges, with a dark rim so a route under it stays legible */
          ctx.beginPath();
          ctx.arc(s.x, s.y, 17, 0, Math.PI * 2);
          ctx.strokeStyle = '#071621';
          ctx.lineWidth = 5;
          ctx.stroke();
          ctx.strokeStyle = '#b388ff';
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }
      });
    }

    function refresh() {
      showJob();
      overview.refresh();
      list.hidden = !!(pin.target || selected || looked);
      card.hidden = !selected;
      stop.hidden = live.status !== 'driving';
      /* a pin's card says where it is itself */
      var at = selected;
      readout.hidden = !at;
      if (at) readout.textContent = at.name + ' · X ' + Math.round(at.x) + ', Z ' + Math.round(at.z);
      var guide = RC.missionGuide.guided().state;
      heading.textContent = guide.status !== 'driving' ? 'Plan a trip' : 'Guiding to ' + guide.target.name;
      dialog.querySelector('#trip-map span').hidden = list.hidden || !stop.hidden;
      map.draw();
    }

    function select(id) {
      looked = null;
      selected = RC.minimap3d.destinations().find(function (p) { return p.id === id; });
      var player = RC.satnavPosition.state();
      var from = { x: player.pos.x, z: player.pos.z, heading: player.mode === 'foot' ? undefined : player.heading };
      var route = RC.satnav.route(from, id);
      preview = route.ok ? route : null;
      card.querySelector('.satnav-pin-title').textContent = selected.name;
      var metres = route.length + route.join;
      card.querySelector('.satnav-pin-text').textContent = route.ok ?
        (metres >= 1000 ? (metres / 1000).toFixed(1) + ' km' : Math.round(metres) + ' m') +
        ' to drive' : 'No road leads here';
      refresh();
      map.fit([from, selected].concat(route.points || []));
      /* a place he can drive to goes at once; a bad pick leaves the drive alone */
      if (route.ok) start(id);
      back.focus();
    }

    function start(target) {
      RC.satnav.start(target);
      refresh();
    }

    function close() {
      shut = null;
      document.body.classList.remove('map-open');
      map.destroy();
      search.destroy();
      typed.destroy();
      pin.destroy();
      overview.destroy();
      dialog.close();
      dialog.remove();
      clearInput();
      if (RC.app.getState() === 'pause') RC.app.setState('play');
    }

    dialog.querySelector('#trip-job-close').onclick = function () {
      looked = null;
      refresh();
    };
    back.onclick = function () {
      selected = preview = null;
      refresh();
      search.focus();
    };
    stop.onclick = function () {
      RC.satnav.stop();
      RC.satnavGuidance.dismiss();
      refresh();
    };
    shut = close;
    dialog.querySelector('#trip-close').onclick = close;
    /* a click beside the window, on the game round it */
    dialog.onclick = function (e) {
      var box = dialog.getBoundingClientRect();
      if (e.target === dialog && (e.clientX < box.left || e.clientX > box.right ||
          e.clientY < box.top || e.clientY > box.bottom)) close();
    };
    dialog.oncancel = function (e) { e.preventDefault(); close(); };
    dialog.onkeydown = function (e) {
      e.stopPropagation();
      if (e.code === 'Escape' || (e.code === 'KeyN' && e.target.tagName !== 'INPUT' && !e.repeat)) {
        e.preventDefault();
        close();
      }
    };
    refresh();
    var guide = RC.missionGuide.guided().state;
    if (guide.status === 'driving') map.fit(guide.route.points);
    if (matchMedia('(pointer:fine)').matches) search.focus();
  }

  return { bind: bind, drawMini: drawMini, close: close };
})();
