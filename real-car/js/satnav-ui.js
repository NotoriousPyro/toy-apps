/* Planning is a paused view. Only Start replaces a live route. */
RC.satnavUI = (function () {
  'use strict';

  function drawMini(ctx, project, width, height) {
    if (RC.satnav.state.status === 'driving') {
      RC.satnavRoute.draw(ctx, { project: project, width: width, height: height });
    }
  }

  function bind(panel, clearInput) {
    var launcher = document.createElement('button');
    launcher.className = 'minimap-title';
    launcher.textContent = 'Map';
    launcher.setAttribute('aria-label', 'Plan a trip');
    panel.appendChild(launcher);
    panel.addEventListener('click', function (e) {
      if (e.target === launcher || e.target.classList.contains('minimap-canvas')) open(clearInput);
    });
    window.addEventListener('keydown', function (e) {
      if (e.code === 'KeyN' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey &&
          e.target.tagName !== 'INPUT' && RC.app.getState() === 'play') {
        e.preventDefault();
        open(clearInput);
      }
    });
  }

  function open(clearInput) {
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
      '<div id="trip-pane"><div id="trip-search"></div>' +
      '<div id="trip-preview" class="satnav-pin" hidden>' +
      '<div class="satnav-pin-title"></div><div class="satnav-pin-text"></div>' +
      '<div class="satnav-pin-buttons"><button id="trip-start" class="satnav-pin-start">Start</button>' +
      '<button id="trip-back">Back</button></div></div></div>' +
      '<div id="trip-map"><span>Tap the map to drop a pin</span></div>';
    document.body.appendChild(dialog);
    dialog.showModal();

    var live = RC.satnav.state;
    var stop = dialog.querySelector('#trip-stop');
    var heading = dialog.querySelector('strong');
    var list = dialog.querySelector('#trip-search');
    var card = dialog.querySelector('#trip-preview');
    var go = card.querySelector('button');
    var selected, preview;
    var pin = RC.satnavPin.mount(list.parentNode, { onChange: refresh, onStart: start });
    var search = RC.satnavSearch.mount(list, select);
    var map = RC.satnavMap.mount(dialog.querySelector('#trip-map'), {
      draw: draw,
      onTap: function (world) {
        selected = preview = null;
        pin.tap(world);
      }
    });

    function draw(ctx, view) {
      var route = pin.route || preview;
      RC.policeRadar.draw(ctx, view.project);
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
    }

    function refresh() {
      list.hidden = !!(pin.target || selected);
      card.hidden = !selected;
      stop.hidden = live.status !== 'driving';
      heading.textContent = stop.hidden ? 'Plan a trip' : 'Guiding to ' + live.target.name;
      dialog.querySelector('#trip-map span').hidden = list.hidden || !stop.hidden;
      map.draw();
    }

    function select(id) {
      selected = RC.minimap3d.destinations().find(function (p) { return p.id === id; });
      var player = RC.player.state.pos ? RC.player.state : RC.car.state;
      var from = { x: player.pos.x, z: player.pos.z, heading: player.mode === 'foot' ? undefined : player.heading };
      var route = RC.satnav.route(from, id);
      preview = route.ok ? route : null;
      card.querySelector('.satnav-pin-title').textContent = (live.status === 'driving' ? 'Preview · ' : '') + selected.name;
      var metres = route.length + route.join;
      card.querySelector('.satnav-pin-text').textContent = route.ok ?
        (metres >= 1000 ? (metres / 1000).toFixed(1) + ' km' : Math.round(metres) + ' m') +
        ' to drive' : 'No road leads here';
      go.hidden = !route.ok;
      refresh();
      map.fit([from, selected].concat(route.points || []));
      (go.hidden ? dialog.querySelector('#trip-back') : go).focus();
    }

    function start(target) {
      RC.satnav.start(target);
      close();
    }

    function close() {
      map.destroy();
      search.destroy();
      pin.destroy();
      dialog.close();
      dialog.remove();
      clearInput();
      RC.app.setState('play');
    }

    go.onclick = function () { start(selected.id); };
    dialog.querySelector('#trip-back').onclick = function () {
      selected = preview = null;
      refresh();
      search.focus();
    };
    stop.onclick = function () {
      RC.satnav.stop();
      RC.satnavGuidance.dismiss();
      refresh();
    };
    dialog.querySelector('#trip-close').onclick = close;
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

  return { bind: bind, drawMini: drawMini };
})();
