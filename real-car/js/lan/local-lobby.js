/* Games on the local network, when this page comes from the Real Car host
 * program (lan-host/): pick one from a list, the host lets you in, and the
 * two browsers swap the codes of session.js by themselves.
 *
 * RC.lanLocal = {
 *   start(redraw, tell)  look whether there is a host program; redraw() when
 *                        the list changes, tell(text) for news in the game
 *   state                'loading', 'unavailable' (no answer yet), 'absent'
 *                        (no host program), 'none' (a file), 'empty' or 'ready'
 *   served               true once one answered
 *   busy                 true while he lists a game or asks to join one
 *   retry()              look again now after no answer
 *   host()               list an own game
 *   view(box, button)    add its part to the lobby panel
 *   stop()               take the own game off the list, give up a request
 * } */
window.RC = window.RC || {};
RC.lanLocal = (function () {
  'use strict';

  var EVERY = 1500;            /* ms between two looks */
  var PATIENCE = 5000;         /* ms for an answer */
  var SILENT = 'The host computer does not answer. Is its window still open?';
  var found = 'none', probing = false, turn = 0, redraw = function () {}, tell = function () {};
  var games = [], others = [];
  var city = null;             /* the host program's own city */
  var word = '';               /* its password, as typed */
  var mine = null;             /* hosting: { game, key } */
  var waiting = [];            /* who asks to join my game */
  var letting = null;          /* the one being let in: { ask, name, until } */
  var asked = null;            /* joining: { ask, host, replied } */
  var note = '', shown = '', opening = false, timer = 0;

  function call(action, body) {
    var give = typeof AbortController === 'function' ? new AbortController() : null;
    var wait = give && setTimeout(function () { give.abort(); }, PATIENCE);
    return fetch('lobby/' + action, { method: 'POST', cache: 'no-store', signal: give ? give.signal : undefined,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) {
        /* a plain web server has no lobby */
        if (r.status === 404 || r.status === 405 || r.status === 501) throw { absent: true };
        return r.json();
      }).finally(function () { clearTimeout(wait); });
  }

  /* is there a host program? No answer is not a no: ask again */
  function probe() {
    if (probing) return;
    probing = true;
    clearTimeout(timer);
    call('list').then(function (r) {
      probing = false;
      if (!r || !Array.isArray(r.games)) { found = 'absent'; return changed(true); }
      found = 'ready';
      games = r.games;
      others = r.others || [];
      city = r.city || null;
      changed(true);
      timer = setTimeout(look, EVERY);
    }).catch(function (e) {
      probing = false;
      var was = found;
      found = e && e.absent ? 'absent' : 'unavailable';
      if (found === 'unavailable') timer = setTimeout(probe, EVERY);
      if (found !== was) changed(true);
    });
  }

  function retry() {
    if (found !== 'unavailable' && found !== 'absent' || probing) return;
    found = 'loading';
    changed(true);
    probe();
  }

  function myName() {
    var name = '';
    try { name = localStorage.getItem('realcar.name') || ''; } catch (e) { /* private window */ }
    if (!name) {
      name = 'Driver ' + (10 + Math.floor(Math.random() * 90));
      keep(name);
    }
    return name;
  }
  function keep(name) {
    try { localStorage.setItem('realcar.name', name.slice(0, 24)); } catch (e) { /* private window */ }
  }

  /* only a change is drawn anew: a button must not move under a finger */
  function changed(force) {
    var now = JSON.stringify([games, others, city, note, mine && mine.game, asked && asked.ask,
      letting && letting.ask, waiting.map(function (w) { return [w.ask, w.name]; })]);
    if (!force && now === shown) return;
    shown = now;
    redraw();
  }

  function say(text) { note = text; changed(); }

  function look() {
    clearTimeout(timer);
    var next = mine ? beat() : asked ? follow() : RC.lan.role ? Promise.resolve() :
      call('list').then(function (r) { games = r.games || []; others = r.others || []; city = r.city || null; });
    next.then(function () { if (note === SILENT) note = ''; }, function () {
      note = SILENT;
    }).then(function () {
      changed();
      clearTimeout(timer);
      timer = setTimeout(look, EVERY);
    });
  }

  /* ---- hosting ---- */

  function open() {
    if (opening || mine) return;
    opening = true;
    note = '';
    var now = turn;
    call('open', { name: myName() }).then(function (r) {
      if (now !== turn) {          /* given up meanwhile */
        if (!r.error) call('close', { game: r.game, key: r.key }).catch(function () {});
        return;
      }
      opening = false;
      if (r.error) return say(r.error);
      mine = r;
      look();
      changed(true);
    }).catch(function () {
      if (now !== turn) return;
      opening = false;
      say('Could not list your game.');
    });
  }

  function beat() {
    var game = mine;
    return call('beat', { game: game.game, key: game.key, players: RC.lan.peers.length + 1 }).then(function (r) {
      if (mine !== game) return;
      if (r.gone) { mine = null; return open(); }   /* the host program started again */
      var known = waiting.map(function (w) { return w.ask; });
      waiting = (r.asks || []).filter(function (a) { return a.state === 'waiting'; });
      waiting.forEach(function (w) {
        if (known.indexOf(w.ask) < 0) tell(w.name + ' wants to join: Pause, then Multiplayer');
      });
      if (!letting) return;
      var its = (r.asks || []).filter(function (a) { return a.ask === letting.ask; })[0];
      if (its && its.reply && !letting.accepted) {
        letting.accepted = true;
        return RC.lan.accept(its.reply).catch(function () { failed(); });
      }
      if (!its && !letting.accepted || Date.now() > letting.until) failed();
    });
  }

  function failed() {
    if (!letting) return;
    note = letting.name + ' could not connect. Are both on the same network?';
    letting = null;
    changed();
  }

  function letIn(who) {
    if (letting) return;
    letting = { ask: who.ask, name: who.name, until: Date.now() + 30000 };
    note = '';
    changed();
    var game = mine;
    RC.lan.invite().then(function (invite) {
      if (mine !== game) return {};
      return call('answer', { game: game.game, key: game.key, ask: who.ask, invite: invite });
    }).then(function (r) {
      if (r.error) { letting = null; say(r.error); }
    }).catch(function (e) {
      if (mine !== game) return;
      letting = null;
      say(e.name === 'Error' ? e.message : 'Could not let them in.');
    });
  }

  function refuse(who) {
    call('answer', { game: mine.game, key: mine.key, ask: who.ask });
    waiting = waiting.filter(function (w) { return w.ask !== who.ask; });
    changed();
  }

  /* ---- joining ---- */

  function join(game) {
    if (asked) return;
    var mineNow = asked = { ask: null, host: game.name, replied: false };
    note = '';
    changed();
    call('ask', { game: game.id, name: myName() }).then(function (r) {
      if (asked !== mineNow) return;
      if (r.error) { asked = null; return say(r.error); }
      mineNow.ask = r.ask;
      look();
    }).catch(function () { asked = null; say('Could not ask to join.'); });
  }

  function follow() {
    var mineNow = asked;
    if (!mineNow.ask) return Promise.resolve();
    return call('status', { ask: mineNow.ask }).then(function (r) {
      if (asked !== mineNow) return;
      if (r.state === 'refused' || r.state === 'gone') {
        asked = null;
        note = r.state === 'refused' ? mineNow.host + ' did not let you in.' : mineNow.host + '’s game has ended.';
      } else if (r.state === 'invited' && !mineNow.replied) {
        mineNow.replied = true;
        return RC.lan.join(r.invite).then(function (reply) {
          return call('reply', { ask: mineNow.ask, reply: reply });
        }).catch(function () {
          if (asked !== mineNow) return;
          asked = null;
          note = 'Could not connect. Ask again.';
        });
      }
    });
  }

  /* the host program's own city: nobody has to let you in */
  function enter() {
    note = '';
    try { RC.lan.enter('ws://' + location.host + '/city', city && city.locked ? word : ''); }
    catch (e) { return say(e.message); }
    changed(true);
  }

  function cancel() {
    if (asked && asked.ask) call('done', { ask: asked.ask }).catch(function () {});
    var replied = asked && asked.replied;
    asked = null;
    if (replied) RC.lan.leave();
    changed();
  }

  function stop() {
    if (mine) call('close', { game: mine.game, key: mine.key }).catch(function () {});
    mine = letting = null;
    turn++;
    opening = false;
    waiting = [];
    cancel();
    note = '';
  }

  /* ---- the panel ---- */

  /* draws anew and leaves the player where he was: on the same button, or in
     his name with what he has typed so far */
  function held(draw) {
    var was = document.activeElement, id = was && was.id;
    var typed = (id === 'lan-name' || id === 'lan-word') && [was.value, was.selectionStart, was.selectionEnd];
    draw();
    var next = id && document.getElementById(id);
    if (!next) return;
    if (typed) next.value = typed[0];
    next.focus({ preventScroll: true });
    if (typed) next.setSelectionRange(typed[1], typed[2]);
  }

  function view(box, button) {
    function line(cls, text) {
      var p = document.createElement('p');
      p.className = cls;
      p.textContent = text;
      box.appendChild(p);
      return p;
    }
    function row(text) {
      var div = document.createElement('div');
      div.className = 'lan-row lan-game';
      var label = document.createElement('span');
      label.textContent = text;
      div.appendChild(label);
      box.appendChild(div);
      return div;
    }
    if (found !== 'ready') {
      if (found === 'loading') line('subtitle', 'Looking for the host computer…');
      else {
        line('help', SILENT);
        box.appendChild(button('btn-lan-retry', 'Try again', '', retry));
      }
      return;
    }
    if (note) line('help', note);

    if (mine) {
      line('subtitle', 'Your game is listed as ' + myName() + '.');
      if (letting) line('help', 'Letting ' + letting.name + ' in…');
      waiting.forEach(function (who, i) {
        var r = row(who.name + ' wants to join');
        r.append(button('btn-lan-let' + i, 'Let in', '', function () { letIn(who); }),
          button('btn-lan-no' + i, 'No', 'secondary', function () { refuse(who); }));
      });
      if (!waiting.length && !letting && RC.lan.peers.length < 3) {
        line('help', 'Friends open the same address and pick your name. You then let them in.');
      }
      /* with friends in the game, the panel has its own button to end it */
      if (!RC.lan.peers.length) box.appendChild(button('btn-lan-unlist', 'Stop hosting', 'secondary', function () {
        stop();
        if (RC.lan.role) RC.lan.leave();
        changed(true);
      }));
      return;
    }
    if (RC.lan.role) {
      if (RC.lan.dedicated && !RC.lan.id) line('subtitle', 'Connecting…');
      return;
    }
    if (asked) {
      line('subtitle', asked.replied ? 'Connecting…' : 'Waiting for ' + asked.host + ' to let you in…');
      box.appendChild(button('btn-lan-cancel', 'Cancel', 'secondary', cancel));
      return;
    }
    var label = document.createElement('label');
    label.className = 'lan-row lan-name';
    label.textContent = 'Your name';
    var input = document.createElement('input');
    input.id = 'lan-name';
    input.maxLength = 24;
    input.value = myName();
    input.addEventListener('change', function () { if (input.value.trim()) keep(input.value.trim()); });
    label.appendChild(input);
    box.appendChild(label);
    if (city) {
      var full = city.players >= city.capacity;
      if (city.locked && !full) {
        var lock = document.createElement('label');
        lock.className = 'lan-row lan-name';
        lock.textContent = 'Server password';
        var secret = document.createElement('input');
        secret.id = 'lan-word';
        secret.type = 'password';
        secret.maxLength = 32;
        secret.value = word;
        secret.addEventListener('input', function () { word = secret.value; });
        lock.appendChild(secret);
        box.appendChild(lock);
      }
      var town = row('City “' + city.name + '” · ' + city.players + ' of ' + city.capacity + ' players' + (full ? ' · full' : ''));
      if (!full) town.appendChild(button('btn-lan-city', 'Join the city', '', enter));
    }
    line('subtitle', games.length ? 'Games on this network' :
      city ? 'No friends’ games yet.' : 'No games yet. Host one, or wait for a friend’s.');
    games.forEach(function (game, i) {
      var full = game.players >= 4;
      var r = row(game.name + ' · ' + game.players + ' of 4');
      if (!full) r.appendChild(button('btn-lan-join' + i, 'Join', '', function () { join(game); }));
    });
    if (others.length) line('help', 'Other host computers:');
    others.forEach(function (other) {
      var a = document.createElement('a');
      a.className = 'lan-other';
      a.href = other.url;
      a.textContent = other.name + ' — ' + other.url;
      box.appendChild(a);
    });
    box.appendChild(button('btn-lan-open', 'Host a game', games.length || city ? 'secondary' : '', open));
    box.appendChild(button('btn-lan-refresh', 'Refresh', 'secondary', look));
  }

  return {
    start: function (draw, news) {
      redraw = draw;
      tell = news;
      if (typeof fetch !== 'function' || !/^https?:$/.test(location.protocol)) return;
      found = 'loading';
      probe();
      window.addEventListener('pagehide', stop);
      RC.lan.on('join', function () {
        if (letting) {
          call('done', { ask: letting.ask }).catch(function () {});
          letting = null;
        }
        changed(true);
      });
      RC.lan.on('welcome', function () {
        if (asked) call('done', { ask: asked.ask }).catch(function () {});
        asked = null;
        note = '';
      });
      RC.lan.on('end', function () { asked = null; stop(); });
    },
    get state() { return found === 'ready' && !games.length ? 'empty' : found; },
    get served() { return found === 'ready'; },
    /* listing his own game, or asking to join one */
    get busy() { return !!(mine || asked || opening); },
    retry: retry,
    host: open,
    view: view,
    held: held,
    stop: stop
  };
})();
