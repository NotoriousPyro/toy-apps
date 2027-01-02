/* Choosing a place starts guidance at once; the planner stays open until he closes it. */
RC.satnavUI = (function () {
  'use strict';

  function drawMini(ctx, project, width, height) {
    if (RC.satnav.state.status === 'driving') {
      RC.satnavRoute.draw(ctx, { project: project, width: width, height: height });
    }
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
      '<header><strong>Plan a trip</strong><button id="trip-mission">To mission</button><button id="trip-stop">Stop navigation</button>' +
      '<button id="trip-close">Close</button></header>' +
      '<div id="trip-pane">' +
      /* the place for typing coordinates in, and what is selected */
      '<div id="trip-coords"></div><div id="trip-readout" role="status" hidden></div>' +
      '<div id="trip-search"></div>' +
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
    var mission = dialog.querySelector('#trip-mission');
    var heading = dialog.querySelector('strong');
    var list = dialog.querySelector('#trip-search');
    var card = dialog.querySelector('#trip-preview');
    var back = dialog.querySelector('#trip-back');
    var selected, preview, places = [];
    var readout = dialog.querySelector('#trip-readout');
    var pin = RC.satnavPin.mount(list.parentNode, { onChange: refresh, onStart: start, onClear: unpin });
    var search = RC.satnavSearch.mount(list, select);
    var map = RC.satnavMap.mount(dialog.querySelector('#trip-map'), {
      draw: draw,
      onTap: function (world, pixel) {
        var hit = places.find(function (p) {
          return Math.hypot(p.x - pixel.x, p.y - pixel.y) < 16 ||
            p.label && Math.abs(p.label.x - pixel.x) < p.label.w && Math.abs(p.label.y - pixel.y) < 10;
        });
        if (!hit) return drop(world);
        pin.clear();
        selected = preview = null;
        select(hit.place.id);
      }
    });
    var typed = RC.satnavCoordinates.mount(dialog.querySelector('#trip-coords'), { onPoint: function (world) {
      drop(world);
      var at = RC.satnavPosition.here();
      map.fit([at, world].concat(pin.route ? pin.route.points : []));
    } });

    function drop(world) {
      selected = preview = null;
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
      places = RC.minimap3d.streetPlaces(ctx, view);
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
      if (route) {
        RC.satnavRoute.draw(ctx, view, { route: route, target: pin.target || selected });
      } else if (pin.target) pin.draw(ctx, view);
      else if (!selected && live.status === 'driving') RC.satnavRoute.draw(ctx, view);
      RC.missionGuide.draw(ctx, view.project, view.width, view.height);
    }

    function refresh() {
      list.hidden = !!(pin.target || selected);
      card.hidden = !selected;
      stop.hidden = live.status !== 'driving';
      mission.hidden = !RC.missionGuide.canResume();
      /* a pin's card says where it is itself */
      var at = selected;
      readout.hidden = !at;
      if (at) readout.textContent = at.name + ' · X ' + Math.round(at.x) + ', Z ' + Math.round(at.z);
      heading.textContent = stop.hidden ? 'Plan a trip' : 'Guiding to ' + live.target.name;
      dialog.querySelector('#trip-map span').hidden = list.hidden || !stop.hidden;
      map.draw();
    }

    function select(id) {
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
      dialog.close();
      dialog.remove();
      clearInput();
      if (RC.app.getState() === 'pause') RC.app.setState('play');
    }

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
    mission.onclick = function () {
      RC.missionGuide.resume();
      close();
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
    if (live.status === 'driving') map.fit(live.route.points);
    if (matchMedia('(pointer:fine)').matches) search.focus();
  }

  return { bind: bind, drawMini: drawMini, close: close };
})();
