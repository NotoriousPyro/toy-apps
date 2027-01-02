/* Real Car — attach settings after the app has built the pause menu. */
window.addEventListener('DOMContentLoaded', function () {
  'use strict';

  var pause = document.getElementById('pause-menu');
  if (!pause) return;   /* no 3D graphics, so no menus */
  var menu = pause.querySelector('.menu-box');
  var panel = document.createElement('div');
  panel.className = 'menu-box';
  panel.style.display = 'none';
  var title = document.createElement('h1');
  title.className = 'title';
  title.textContent = 'Settings';
  panel.appendChild(title);
  pause.appendChild(panel);
  panel.id = 'settings-panel';

  function button(id, label, action) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'big-btn secondary';
    b.id = id;
    b.textContent = label;
    b.addEventListener('click', function () {
      RC.audio.init();
      RC.audio.click();
      action();
    });
    return b;
  }

  var open = button('btn-settings', 'Settings', function () {
    menu.style.display = 'none';
    panel.style.display = 'flex';
    syncAim();                 /* New game or another tab may have written */
    toggle.focus();
  });
  menu.classList.add('controls-box');
  document.getElementById('btn-resume').after(open);

  function back() {
    if (!spawnList.hidden) showSpawn(false);
    cheatPanel.hidden = true;
    panel.style.display = 'none';
    menu.style.display = '';
    open.focus();
  }

  /* Graphics, reached from the start menu and from pause settings. */
  (function () {
    var graphics = RC.graphicsQuality;
    var overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.id = 'graphics';
    overlay.style.display = 'none';
    var box = document.createElement('div');
    box.className = 'menu-box';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-labelledby', 'graphics-title');
    overlay.appendChild(box);
    document.body.appendChild(overlay);

    function add(tag, id, text, parent) {
      var e = document.createElement(tag);
      if (id) e.id = id;
      if (text) e.textContent = text;
      (parent || box).appendChild(e);
      return e;
    }
    add('h2', 'graphics-title', 'Graphics');
    var rate = add('div', 'graphics-fps');
    var note = add('p', 'graphics-note');

    function row(name, text, control) {
      var label = add('label', null, null);
      label.className = 'graphics-row';
      add('span', null, text, label);
      control.id = 'graphics-' + name;
      label.appendChild(control);
      var now = add('small', 'graphics-now-' + name, '', label);
      return { name: name, control: control, now: now };
    }
    function select(options) {
      var control = document.createElement('select');
      options.forEach(function (o) { add('option', null, o[1], control).value = o[0]; });
      return control;
    }
    function title(value) { return value.charAt(0).toUpperCase() + value.slice(1); }
    function percent(value) { return Math.round(value * 100) + '%'; }

    /* one click each */
    var modes = add('div', 'graphics-mode');
    modes.setAttribute('role', 'group');
    modes.setAttribute('aria-label', 'Quality');
    var picks = [['auto', 'Auto'], ['laptop', 'Laptop'], ['ultra', 'Ultra'], ['manual', 'Manual']].map(function (m) {
      var pick = button('graphics-mode-' + m[0], m[1], function () { graphics.set({ mode: m[0] }); });
      modes.appendChild(pick);
      return { mode: m[0], control: pick };
    });
    var NOTES = {
      laptop: 'Less scenery, smoke and shadow work. Changes here are kept for Laptop.',
      ultra: 'Fine detail farther off, crisper surfaces and shadows. Changes here are kept for Ultra.',
      manual: 'These settings stay as chosen.'
    };
    var range = document.createElement('input');
    range.type = 'range';
    range.min = 50;
    range.max = 100;
    range.step = 5;
    var scale = row('scale', 'Render scale', range);
    var effects = [['shadows', 'Shadows'], ['mirrors', 'Mirrors'], ['reflections', 'Reflections'],
      ['spill', 'Light spill'], ['particles', 'Particles'], ['scenery', 'Scenery detail'], ['distance', 'Detail distance']].map(function (e) {
      return row(e[0], e[1], select(e[0] === 'distance' ? [['off', 'Near'], ['low', 'Medium'], ['high', 'Far']] :
        [['off', 'Off'], ['low', 'Low'], ['high', 'High']]));
    });

    function patch(name, value) {
      var p = {};
      p[name] = value;
      graphics.set(p);
    }
    effects.forEach(function (r) {
      r.control.addEventListener('change', function () { patch(r.name, r.control.value); });
    });
    range.addEventListener('input', function () { scale.now.textContent = percent(range.value / 100); });
    range.addEventListener('change', function () { patch('scale', range.value / 100); });

    var foot = add('div', 'graphics-foot');
    foot.appendChild(button('btn-graphics-reset', 'Reset to Auto', function () { graphics.reset(); }));
    var done = button('btn-graphics-back', 'Back', close);
    done.className = 'big-btn';
    foot.appendChild(done);

    function sync() {
      var saved = graphics.settings, live = graphics.effective;
      var auto = saved.mode === 'auto';
      picks.forEach(function (p) { p.control.setAttribute('aria-pressed', String(p.mode === saved.mode)); });
      range.value = Math.round(saved.scale * 100);
      scale.now.textContent = percent(saved.scale) +
        (live.scale < saved.scale ? ' · Auto uses ' + percent(live.scale) : '');
      effects.forEach(function (r) {
        r.control.value = saved[r.name];
        r.now.textContent = live[r.name] === saved[r.name] ? '' : 'Auto uses ' + r.control.querySelector('[value=' + live[r.name] + ']').textContent;
      });
      var fps = graphics.fps;
      rate.textContent = fps === null ? 'Frame rate: measuring…' :
        (RC.app.getState() === 'play' ? 'Frame rate: ' : 'Last gameplay: ') + Math.round(fps) + ' FPS';
      note.textContent = graphics.preset ? 'Set by the page address for this visit.' :
        !auto ? NOTES[saved.mode] :
        graphics.atFloor && fps !== null && fps < 45 ? 'Below 45 FPS even at the lowest detail.' :
        'Auto lowers detail below your choices to keep 45 FPS.';
    }
    graphics.onChange(function () { if (overlay.style.display !== 'none') sync(); });

    var from, behind, timer;
    function show(opener) {
      from = opener;
      behind = opener.closest('.overlay');
      behind.style.visibility = 'hidden';
      overlay.style.display = 'flex';
      sync();
      timer = setInterval(sync, 500);
      picks.filter(function (p) { return p.mode === graphics.settings.mode; })[0].control.focus();
    }
    function close() {
      clearInterval(timer);
      overlay.style.display = 'none';
      behind.style.visibility = '';
      from.focus();
    }
    /* Keys meant for the panel never reach the game, and Escape only
       closes the panel. */
    window.addEventListener('keydown', function (event) {
      if (overlay.style.display === 'none') return;
      event.stopImmediatePropagation();
      if (event.code !== 'Escape') return;
      event.preventDefault();
      close();
    }, true);

    var start = button('btn-graphics', 'Graphics', function () { show(start); });
    var mainMenu = document.querySelector('#menu .menu-box');
    if (mainMenu) mainMenu.appendChild(start);
    var paused = button('btn-settings-graphics', 'Graphics', function () { show(paused); });
    panel.appendChild(paused);
  })();

  /* small rubble, apart from how the picture looks */
  (function () {
    var label = document.createElement('label');
    label.className = 'graphics-row';
    var name = document.createElement('span');
    name.textContent = 'Physics detail';
    var pick = document.createElement('select');
    pick.id = 'physics-detail';
    [['auto', 'Auto'], ['reduced', 'Reduced'], ['full', 'Full']].forEach(function (mode) {
      var option = document.createElement('option');
      option.value = mode[0];
      option.textContent = mode[1];
      pick.appendChild(option);
    });
    var note = document.createElement('small');
    note.textContent = 'Reduced groups small rubble and rests it sooner. Damage and obstacles stay the same.';
    pick.addEventListener('change', function () { RC.physicsDetail.set(pick.value); });
    /* arrows change the list, not the car */
    pick.addEventListener('keydown', function (event) {
      if (event.code !== 'Escape') event.stopPropagation();
    });
    label.appendChild(name);
    label.appendChild(pick);
    label.appendChild(note);
    panel.appendChild(label);
    open.addEventListener('click', function () { pick.value = RC.physicsDetail.mode; });
  })();

  var cheatPanel = document.createElement('div');
  cheatPanel.style.display = 'none';
  cheatPanel.id = 'cheats-panel';
  cheatPanel.className = 'menu-box controls-box';
  cheatPanel.hidden = true;
  cheatPanel.setAttribute('role', 'dialog');
  cheatPanel.setAttribute('aria-labelledby', 'cheats-title');
  var cheatTitle = document.createElement('h2');
  cheatTitle.id = 'cheats-title';
  cheatTitle.className = 'title';
  cheatTitle.textContent = 'Cheats';
  cheatPanel.appendChild(cheatTitle);
  var cheatNote = document.createElement('p');
  cheatPanel.appendChild(cheatNote);
  var choices = [['invincible', 'Invincibility'], ['infiniteAmmo', 'Infinite ammo'],
    ['vehicleDamage', 'Vehicle damage']].map(function (choice) {
    var key = choice[0], text = choice[1];
    var control = button('cheat-' + key, text, function () {
      RC.cheats.set(key, !RC.cheats[key]);
      syncCheats();
    });
    control.setAttribute('role', 'switch');
    control.setAttribute('aria-label', text);
    cheatPanel.appendChild(control);
    return { key: key, label: text, control: control };
  });
  var grantWeapons = button('cheat-grant', 'Grant all weapons', function () {
    RC.cheats.grant();
    cheatNote.textContent = 'Weapons added for this round.';
  });
  cheatPanel.appendChild(grantWeapons);
  var grantCash = button('cheat-cash', 'Add $1,000,000', function () {
    var added = RC.cheats.addCash();
    syncCheats();
    if (!added) cheatNote.textContent = 'Your wallet cannot hold more.';
    grantCash.focus();
  });
  /* a held Enter would press it again and again */
  grantCash.addEventListener('keydown', function (event) { if (event.repeat) event.preventDefault(); });
  cheatPanel.appendChild(grantCash);
  var balance = document.createElement('p');
  balance.id = 'cheat-balance';
  balance.style.whiteSpace = 'pre-line';
  balance.setAttribute('role', 'status');
  cheatPanel.appendChild(balance);
  /* the sky, applied as it is picked */
  var weatherRow = document.createElement('label');
  weatherRow.className = 'graphics-row';
  var weatherName = document.createElement('span');
  weatherName.textContent = 'Weather';
  var weatherPick = document.createElement('select');
  weatherPick.id = 'cheat-weather';
  [['auto', 'Auto'], ['clear', 'Clear'], ['rain', 'Rain'], ['storm', 'Thunderstorm'], ['fog', 'Fog'],
    ['snow', 'Snow']].forEach(function (mode) {
    var option = document.createElement('option');
    option.value = mode[0];
    option.textContent = mode[1];
    weatherPick.appendChild(option);
  });
  weatherPick.addEventListener('change', function () { RC.weatherChoice.set(weatherPick.value); });
  /* arrows change the list, not the car */
  weatherPick.addEventListener('keydown', function (event) {
    if (event.code !== 'Escape') event.stopPropagation();
  });
  weatherRow.appendChild(weatherName);
  weatherRow.appendChild(weatherPick);
  cheatPanel.appendChild(weatherRow);
  /* the picker takes the switches' place inside the same card */
  var spawnOpen = button('cheat-spawn', 'Spawn…', function () { showSpawn(true); });
  cheatPanel.appendChild(spawnOpen);
  var spawnList = document.createElement('div');
  spawnList.id = 'spawn-list';
  spawnList.hidden = true;
  cheatPanel.appendChild(spawnList);
  var cheatBack = button('btn-cheats-back', 'Back', closeCheats);
  cheatPanel.appendChild(cheatBack);
  pause.appendChild(cheatPanel);
  var cheats = button('btn-settings-cheats', 'Cheats', function () {
    panel.style.display = 'none';
    cheatPanel.hidden = false;
    cheatPanel.style.display = 'flex';
    syncCheats();
    (RC.cheats.editable() ? choices[0].control : cheatBack).focus();
  });
  panel.appendChild(cheats);

  function syncCheats() {
    var editable = RC.cheats.editable();
    choices.forEach(function (choice) {
      var on = RC.cheats[choice.key];
      choice.control.disabled = !editable;
      choice.control.setAttribute('aria-checked', String(on));
      choice.control.textContent = choice.label + ' · ' + (on ? 'On' : 'Off');
    });
    grantWeapons.disabled = !editable;
    weatherPick.disabled = !editable;
    weatherPick.value = RC.weatherChoice.mode();
    spawnOpen.disabled = !editable;
    grantCash.disabled = !editable;
    balance.textContent = 'Your money: $' + RC.save.wallet().toLocaleString('en-US') +
      (RC.save.held() ? '\nNot kept after you leave this town.' : '\nAdded money is saved.');
    cheatNote.textContent = editable ? 'Cheat switches apply to this session.' :
      RC.lan.dedicated ? 'Only the server’s owner can change cheats.' : 'Only the LAN host can change cheats.';
  }

  function showSpawn(on) {
    spawnList.hidden = !on;
    cheatTitle.textContent = on ? 'Spawn' : 'Cheats';
    choices.forEach(function (choice) { choice.control.hidden = on; });
    grantWeapons.hidden = spawnOpen.hidden = grantCash.hidden = balance.hidden = on;
    weatherRow.style.display = on ? 'none' : '';
    if (!on) {
      syncCheats();
      return;
    }
    cheatNote.textContent = 'It is put down in front of you.';
    spawnList.textContent = '';
    RC.hostSpawn.items().forEach(function (item) {
      spawnList.appendChild(button('spawn-' + item.key, item.name, function () {
        var done = RC.hostSpawn.spawn(item.key);
        cheatNote.textContent = done.ok ? 'Put down in front of you: ' + item.name + '.' : done.reason;
      }));
    });
    spawnList.firstChild.focus();
  }

  function closeCheats() {
    if (!spawnList.hidden) {
      showSpawn(false);
      spawnOpen.focus();
      return;
    }
    cheatPanel.hidden = true;
    cheatPanel.style.display = 'none';
    panel.style.display = 'flex';
    cheats.focus();
  }

  /* Escape returns one level before the HUD can resume driving. */
  window.addEventListener('keydown', function (event) {
    if (event.code !== 'Escape' || (panel.style.display === 'none' && cheatPanel.hidden)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!cheatPanel.hidden) closeCheats();
    else back();
  }, true);

  var save = RC.save.load();
  var toggle = button('btn-show-fps', 'Show FPS', function () {
    save.showFPS = !save.showFPS;
    RC.save.save();
    sync();
  });
  toggle.setAttribute('role', 'switch');
  toggle.setAttribute('aria-label', 'Show FPS');
  var status = document.createElement('span');
  status.style.cssText = 'float:right;text-align:center;min-width:3em;font-size:14px;line-height:22px;border-radius:12px';
  toggle.style.textAlign = 'left';
  toggle.appendChild(status);
  panel.appendChild(toggle);

  /* How he aims on foot; the camera reads RC.save.load().aimView. */
  var aim = document.createElement('div');
  aim.id = 'aim-view';
  aim.setAttribute('role', 'group');
  aim.setAttribute('aria-labelledby', 'aim-view-label');
  var label = document.createElement('div');
  label.id = 'aim-view-label';
  label.textContent = 'Aim view';
  aim.appendChild(label);
  var views = [['first', 'First person'], ['shoulder', 'Over shoulder']].map(function (v) {
    var b = button('btn-aim-' + v[0], v[1], function () {
      save.aimView = v[0];
      RC.save.save();
      syncAim();
    });
    aim.appendChild(b);
    return { value: v[0], button: b };
  });
  panel.appendChild(aim);

  function syncAim() {
    var chosen = save.aimView === 'shoulder' ? 'shoulder' : 'first';
    views.forEach(function (v) {
      var on = v.value === chosen;
      v.button.setAttribute('aria-pressed', String(on));
      v.button.classList.toggle('secondary', !on);
    });
  }
  var close = button('btn-settings-back', 'Back', back);
  close.className = 'big-btn';
  panel.appendChild(close);

  var counter = document.createElement('span');
  counter.id = 'fps-counter';
  counter.style.cssText = 'font:bold 12px monospace;padding-right:6px;border-right:1px solid #667581';
  document.querySelector('#hud .stars').prepend(counter);
  var request, start, frames;

  /* the version rides along so it is readable at a glance in play,
     with or without the FPS part (both were otherwise only
     findable by digging through Settings) */
  function versionTag() {
    return (RC.version || 'unknown') + ' · build ' + (RC.build || 'dev');
  }

  function measure(now) {
    if (RC.app.getState() !== 'play' || document.hidden) {
      start = null;
      counter.hidden = true;
    } else if (start === null) {
      start = now;
      frames = 0;
    } else {
      frames++;
      if (now - start >= 500) {
        counter.textContent = versionTag() + ' · ' + Math.round(frames * 1000 / (now - start)) + ' FPS';
        counter.hidden = false;
        start = now;
        frames = 0;
      }
    }
    request = requestAnimationFrame(measure);
  }

  function sync() {
    var enabled = save.showFPS === true;
    toggle.setAttribute('aria-checked', String(enabled));
    status.textContent = enabled ? 'On' : 'Off';
    status.style.background = enabled ? '#2364bd' : '#101c28';
    if (enabled) {
      counter.hidden = true;   /* measure() reveals it on the next play tick */
      start = null;
      request = requestAnimationFrame(measure);
    } else {
      if (request !== undefined) cancelAnimationFrame(request);
      counter.textContent = versionTag();   /* version stays readable */
      counter.hidden = false;
    }
  }
  sync();
});
