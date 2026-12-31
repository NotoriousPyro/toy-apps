/* Games on the local network, when this page comes from the Real Car host
 * program (lan-host/): pick one from a list, the host lets you in, and the
 * two browsers swap the codes of session.js by themselves.
 *
 * RC.lanLocal = {
 *   start(redraw, tell)  look whether there is a host program; redraw() when
 *                        the list changes, tell(text) for news in the game
 *   served               true once one answered
 *   view(box, button)    add its part to the lobby panel
 *   stop()               take the own game off the list, give up a request
 * } */
window.RC = window.RC || {};
RC.lanLocal = (function () {
  'use strict';

  var EVERY = 1500;            /* ms between two looks */
  var served = false, redraw = function () {}, tell = function () {};
  var games = [], others = [];
  var mine = null;             /* hosting: { game, key } */
  var waiting = [];            /* who asks to join my game */
  var letting = null;          /* the one being let in: { ask, name, until } */
  var asked = null;            /* joining: { ask, host, replied } */
  var note = '', shown = '', opening = false, timer = 0;

  function call(action, body) {
    return fetch('lobby/' + action, { method: 'POST', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json(); });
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
    var now = JSON.stringify([games, others, note, mine && mine.game, asked && asked.ask,
      letting && letting.ask, waiting.map(function (w) { return [w.ask, w.name]; })]);
    if (!force && now === shown) return;
    shown = now;
    redraw();
  }

  function say(text) { note = text; changed(); }

  function look() {
    clearTimeout(timer);
    var next = mine ? beat() : asked ? follow() : RC.lan.role ? Promise.resolve() :
      call('list').then(function (r) { games = r.games || []; others = r.others || []; });
    next.catch(function () {
      note = 'The host computer does not answer. Is its window still open?';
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
    call('open', { name: myName() }).then(function (r) {
      opening = false;
      if (r.error) return say(r.error);
      mine = r;
      look();
      changed(true);
    }).catch(function () { opening = false; say('Could not list your game.'); });
  }

  function beat() {
    var game = mine;
    return call('beat', { game: game.game, key: game.key, players: RC.lan.peers.length + 1 }).then(function (r) {
      if (mine !== game) return;
      if (r.gone) { mine = null; return open(); }   /* the host program started again */
      var known = waiting.map(function (w) { return w.ask; });
      waiting = (r.asks || []).filter(function (a) { return a.state === 'waiting'; });
      waiting.forEach(function (w) {
        if (known.indexOf(w.ask) < 0) tell(w.name + ' wants to join: Pause, then Play with friends');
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
      return call('answer', { game: game.game, key: game.key, ask: who.ask, invite: invite });
    }).then(function (r) {
      if (r.error) { letting = null; say(r.error); }
    }).catch(function (e) {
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
          asked = null;
          note = 'Could not connect. Ask again.';
        });
      }
    });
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
    waiting = [];
    cancel();
    note = '';
  }

  /* ---- the panel ---- */

  /* draws anew and leaves the player where he was: on the same button, or in
     his name with what he has typed so far */
  function held(draw) {
    var was = document.activeElement, id = was && was.id;
    var typed = id === 'lan-name' && [was.value, was.selectionStart, was.selectionEnd];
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
      if (!RC.lan.role) box.appendChild(button('btn-lan-unlist', 'Stop hosting', 'secondary', function () {
        stop();
        changed(true);
      }));
      return;
    }
    if (RC.lan.role) return;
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
    line('subtitle', games.length ? 'Games on this network' : 'No games yet. Host one, or wait for a friend’s.');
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
    box.appendChild(button('btn-lan-open', 'Host a game', games.length ? 'secondary' : '', open));
  }

  return {
    start: function (draw, news) {
      redraw = draw;
      tell = news;
      if (typeof fetch !== 'function' || !/^https?:$/.test(location.protocol)) return;
      call('list').then(function (r) {
        if (!r || !Array.isArray(r.games)) return;
        served = true;
        games = r.games;
        others = r.others || [];
        changed(true);
        timer = setTimeout(look, EVERY);
      }).catch(function () { /* no host program behind this page */ });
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
    get served() { return served; },
    view: view,
    held: held,
    stop: stop
  };
})();
