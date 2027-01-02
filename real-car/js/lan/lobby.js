/* Pause-menu exchange. Only one QR display or camera can run at a time. */
RC.lanLobby = (function () {
  'use strict';
  var lan = RC.lan, panel, box, status, menuButton, pause, clock;
  var code = '', joining = false, busy = '', message = '', stopQR, revision = 0;
  var mode = null;             /* 'lan' or 'qr'; null: he has not chosen yet */
  var playing = false;         /* a guest who is in somebody's game */
  var ended = '';              /* why that game ended, until the next one */
  var listed = false;          /* he is looking at the players */
  var NOTICE = 8000;           /* ms it stands on the screen: he is driving */

  function element(tagName, className, text) {
    var e = document.createElement(tagName);
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  }

  function button(id, text, look, run) {
    var b = element('button', 'big-btn' + (look ? ' ' + look : ''), text);
    b.id = id;
    b.type = 'button';
    b.addEventListener('click', function () {
      RC.audio.init();
      RC.audio.click();
      run(b);
    });
    return b;
  }

  function codeBox(id, placeholder, readOnly) {
    var t = element('textarea', 'lan-code');
    t.id = id;
    t.rows = 2;
    t.setAttribute('aria-label', placeholder);
    t.placeholder = placeholder;
    t.readOnly = readOnly;
    t.spellcheck = false;
    return t;
  }

  function copy(box, b) {
    box.select();
    var label = box.id === 'lan-offer' ? 'Copy invite' : 'Copy reply';
    function done() {
      b.textContent = 'Copied';
      setTimeout(function () { b.textContent = label; }, 1500);
    }
    function old() {
      box.select();
      if (document.execCommand && document.execCommand('copy')) done();
      else say('Copy the selected text using your device’s Copy command.');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(box.value).then(done, old);
    else old();
  }

  function stop() {
    if (stopQR) stopQR();
    stopQR = null;
  }

  function close() {
    listed = false;
    stop();
    clearInterval(clock);
    if (pause) pause.style.visibility = '';
    panel.style.display = 'none';
    if (menuButton) menuButton.focus({ preventScroll: true });
  }

  /* the game listed on the host program, or asked of it */
  function listing() { return !!(RC.lanLocal && RC.lanLocal.busy); }

  function open() {
    if (document.pointerLockElement) document.exitPointerLock();
    /* a game already begun is where he left it; else he chooses again */
    if (lan.role || busy) mode = mode || (lan.dedicated ? 'lan' : 'qr');
    else {
      mode = listing() ? 'lan' : null;
      joining = false;
      message = ended;
    }
    if (pause) pause.style.visibility = 'hidden';
    panel.style.display = 'flex';
    if (RC.lanLocal) RC.lanLocal.retry();
    draw();
  }

  function choose(which) {
    /* never two games at once: the other way's beginnings are given up */
    if (which === 'qr' && listing()) RC.lanLocal.stop();
    if (which === 'lan') {
      revision++;
      code = busy = '';
      receiving = false;
    }
    mode = which;
    joining = false;
    message = '';
    draw();
  }

  function back(parent) {
    parent.append(button('btn-lan-back', 'Back', 'secondary', function () { choose(null); }));
  }

  function say(text) {
    status.textContent = text;
    status.hidden = !text;
    if (text) box.scrollTop = 0;
  }

  function exchange(action, input) {
    var turn = ++revision;
    ended = '';
    busy = action === 'invite' ? 'Making invite…' :
      action === 'join' ? 'Making reply…' : 'Connecting…';
    if (action === 'invite') code = '';
    message = '';
    draw();
    lan[action](input).then(function (result) {
      if (turn !== revision) return;
      if (action === 'accept') return; // wait for the data channels to open
      busy = '';
      code = result;
      draw();
    }).catch(function (err) {
      if (turn !== revision) return;
      busy = '';
      message = err.name === 'Error' ? err.message : 'Could not use that code. Try a fresh invite.';
      draw();
    });
  }

  function makeInvite() { receiving = false; exchange('invite'); }

  function outgoing(reply) {
    var label = reply ? 'reply' : 'invite';
    var qr = element('div', 'lan-qr');
    var output = codeBox(reply ? 'lan-answer' : 'lan-offer', 'Your ' + label, true);
    output.value = code;
    var copyButton = button(reply ? 'btn-lan-copy-reply' : 'btn-lan-copy', 'Copy ' + label, 'secondary',
      function (b) { copy(output, b); });
    box.append(element('p', 'subtitle', reply ?
      'Show the host this reply QR or send the text. The frames repeat automatically.' :
      'Let one friend scan this QR or send them the text. The frames repeat automatically.'), qr,
      element('div', 'lan-row'));
    box.lastChild.append(output, copyButton);
    stopQR = RC.lanQR.show(qr, code, say);
  }

  function incoming(reply) {
    var label = reply ? 'reply' : 'invite';
    var input = codeBox(reply ? 'lan-reply' : 'lan-invite', 'Paste ' + label + ' here', false);
    var qr = element('div', 'lan-qr');
    function receive(text) { exchange(reply ? 'accept' : 'join', text); }
    var scan = button('btn-lan-scan', 'Scan ' + label, '', function () {
      stop();
      if (scan.textContent === 'Stop camera') return draw();
      say('');
      scan.textContent = 'Stop camera';
      stopQR = RC.lanQR.scan(qr, receive, function (reason) {
        scan.textContent = 'Scan ' + label;
        say(reason);
      });
    });
    var row = element('div', 'lan-row');
    row.append(input, button(reply ? 'btn-lan-accept' : 'btn-lan-join',
      reply ? 'Connect' : 'Make reply', 'secondary', function () { receive(input.value); }));
    box.append(element('p', 'subtitle', reply ? 'Get your friend’s reply' :
      'Scan the host’s invite or paste it below.'), qr, scan, row);
  }

  var receiving = false;
  var HOST_PAGE = 'https://notoriouspyro.github.io/toy-apps/real-car/play-together/';

  function playerName(id) { return RC.lanNames.of(id); }

  function draw() {
    stop();
    clearInterval(clock);
    var host = lan.role === 'host', peers = lan.peers;
    if (menuButton) menuButton.textContent = peers.length ?
      'Friends (' + (peers.length + 1) + ' playing)' : 'Multiplayer';
    if (panel.style.display === 'none') return;
    if (!lan.role) listed = false;
    var title = listed ? 'Players' : !mode ? 'Multiplayer' : host ? 'Host game' :
      mode === 'lan' ? 'LAN' : joining ? 'Join game' : 'QR code';
    var head = element('div', 'lan-row');
    head.append(element('h1', 'title', title), button('btn-lan-close', 'Close', 'secondary', close));
    box.replaceChildren(head, status);
    box.scrollTop = 0;
    say(message);
    if (listed) {
      box.append(element('p', 'subtitle', RC.lanPlayers.count()));
      RC.lanPlayers.fill(box);
      box.append(button('btn-lan-players-back', 'Back', 'secondary', function () { listed = false; draw(); }));
      head.lastChild.focus({ preventScroll: true });
      return;
    }
    if (!mode) {
      box.append(
        button('btn-lan-local', 'LAN', '', function () { choose('lan'); }),
        element('p', 'help', 'Same network, no codes: pick a game from a list.'),
        button('btn-lan-qr', 'QR code', '', function () { choose('qr'); }),
        element('p', 'help', 'Swap an invite and a reply by camera or by copying them.'));
      head.lastChild.focus({ preventScroll: true });
      return;
    }
    if (peers.length || lan.dedicated && lan.id) {
      box.append(button('btn-lan-players', 'Players (' + RC.lanPlayers.count().replace(' players', '') + ')', 'secondary', function () {
        listed = true;
        draw();
      }));
    } else if (!code && mode === 'qr') {
      box.append(element('p', 'help', 'Up to 4 players on the same Wi-Fi. Invites last 5 minutes.'));
    }
    if (mode === 'lan') {
      drawLocal(peers);
      return;
    }
    if (code && !busy) {
      var timer = element('p', 'help');
      var until = lan.expires;
      function tick() {
        var seconds = Math.ceil((until - Date.now()) / 1000);
        timer.textContent = seconds > 0 ? 'Invite expires in ' + Math.floor(seconds / 60) +
          ':' + String(seconds % 60).padStart(2, '0') : 'Invite expired. Ask for a new invite.';
      }
      box.appendChild(timer);
      tick();
      clock = setInterval(tick, 1000);
    }
    if (busy) {
      box.append(element('p', 'subtitle', busy));
    } else if (host) {
      if (peers.length >= 3) box.append(element('p', 'subtitle', 'Room full. All four players are connected.'));
      else if (code) {
        if (receiving) {
          incoming(true);
          box.append(button('btn-lan-show', 'Show invite again', 'secondary', function () {
            receiving = false;
            draw();
          }));
        } else {
          outgoing(false);
          box.append(button('btn-lan-next', 'My friend has a reply →', '', function () {
            receiving = true;
            draw();
          }));
        }
      }
      if (peers.length < 3) box.append(button('btn-lan-more',
        code ? 'Replace invite' : 'New invite', code ? 'secondary' : '', makeInvite));
    } else if (joining) {
      if (code) outgoing(true);
      else if (!lan.role) {
        nameBox();
        incoming(false);
      }
    } else {
      nameBox();
      box.append(button('btn-lan-host', 'Host a game', '', makeInvite),
        button('btn-lan-guest', 'Join a game', 'secondary', function () {
          joining = true;
          message = '';
          draw();
        }));
      back(box);
    }
    if (busy === 'Connecting…') {
      box.append(button('btn-lan-more', 'Retry with new invite', 'secondary', makeInvite));
    }
    if (!busy) {
      if (lan.role || joining) box.append(button('btn-lan-leave',
        peers.length ? (host ? 'End game for everyone' : 'Leave game') : 'Back',
        'secondary', function () {
          if (lan.role) lan.leave();
          else reset('');
        }));
    }
    if (peers.length && !code && !busy) box.append(element('p', 'help', 'Close and resume to play together.'));
    head.lastChild.focus({ preventScroll: true });
  }

  /* for the codes; the host program's list has its own */
  function nameBox() {
    var label = element('label', 'lan-row lan-name', 'Your name'), own = element('input');
    own.id = 'lan-name';
    own.maxLength = 24;
    own.value = RC.lanNames.mine();
    own.addEventListener('input', function () { RC.lanNames.keep(own.value); });
    label.appendChild(own);
    box.append(label);
  }

  function drawLocal(peers) {
    var local = RC.lanLocal, state = local ? local.state : 'absent';
    var none = state === 'absent' || state === 'none';
    if (none) {
      box.append(element('p', 'help', 'For LAN, one computer runs the Real Car host program. ' +
        'Open the address it shows on every device, then choose Multiplayer and LAN there.'));
      if (state === 'absent') box.append(button('btn-lan-retry', 'Try again', '', function () { local.retry(); }));
    } else local.view(box, button);
    if (!local || !local.served) {
      var get = element('a', 'lan-other', 'Get the host program and read the guide');
      get.href = HOST_PAGE;
      get.target = '_blank';        /* the game stays open */
      get.rel = 'noopener';
      box.append(get);
    }
    if (lan.role) {
      if (peers.length) box.append(element('p', 'help', 'Close and resume to play together.'));
      box.append(button('btn-lan-leave', lan.role === 'host' ? 'End game for everyone' : 'Leave game', 'secondary',
        function () { if (local) local.stop(); lan.leave(); draw(); }));
    } else back(box);
    box.firstChild.lastChild.focus({ preventScroll: true });
  }

  function reset(text, ms) {
    revision++;
    code = busy = '';
    receiving = false;
    joining = lan.role === 'guest';
    message = text;
    draw();
    if (text && panel.style.display === 'none') tell(text, ms);
  }

  /* A notice (ms) waits for play: paused, nothing of it is seen and its
     time would run out behind the menu. */
  function tell(text, ms) {
    if (ms && RC.app.getState() !== 'play') {
      return setTimeout(function () { if (ended === text) tell(text, ms); }, 500);
    }
    RC.hud.flash(text, ms);
  }

  function init() {
    panel = element('div', 'overlay lan-overlay');
    panel.id = 'lan-panel';
    panel.style.display = 'none';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Multiplayer');
    box = element('div', 'menu-box');
    status = element('p', 'lan-status');
    status.id = 'lan-status';
    status.setAttribute('role', 'status');
    panel.appendChild(box);
    document.body.appendChild(panel);
    panel.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.code === 'Escape') close();
      if (e.code === 'Tab') {
        var items = box.querySelectorAll('button, textarea, input, a');
        var first = items[0], last = items[items.length - 1];
        if (e.target === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    });
    if (RC.lanLocal) RC.lanLocal.start(function () {
      /* the codes do not depend on the list: a camera is left running */
      if (panel.style.display !== 'none' && mode !== 'qr') RC.lanLocal.held(draw);
    }, function (text) { if (panel.style.display === 'none') RC.hud.flash(text); });
    lan.on('inviteFailed', function (reason) {
      if (reason !== 'replaced') reset(reason);
    });
    lan.on('join', function (id) { reset(playerName(id) + ' joined.'); });
    lan.on('welcome', function () {
      playing = true;
      ended = '';
      reset('Connected as ' + playerName(lan.id) + '.');
    });
    /* a name arrives just after its seat does: say it again with the name */
    RC.lanNames.on(function (ids) {
      var told = message;
      ids.forEach(function (id) {
        var seat = RC.lanNames.seat(id);
        if (told === seat + ' joined.') reset(playerName(id) + ' joined.');
        if (told === 'Connected as ' + seat + '.') reset('Connected as ' + playerName(id) + '.');
      });
      draw();
    });
    lan.on('leave', function (id) {
      message = playerName(id) + ' left.';
      draw();
    });
    lan.on('owner', function () {
      RC.hud.flash(lan.owner ? 'You own this server: cheats are in Pause, Settings' : 'You no longer own this server');
    });
    lan.on('end', function (reason) {
      var was = playing;
      playing = false;
      if (reason === 'You left the game') return reset('');
      if (!was) return reset(reason);   /* a try to get in that came to nothing */
      ended = reason + (/[.?!]$/.test(reason) ? ' ' : '. ') + 'To join again: Pause, then Multiplayer' +
        (mode === 'qr' ? ', with a new invite.' : '.');
      reset(ended, NOTICE);
    });

    /* in the pause menu */
    pause = document.getElementById('pause-menu');
    var paused = pause && pause.querySelector('.menu-box');
    if (paused) {
      menuButton = button('btn-lan', 'Multiplayer', 'secondary', open);
      paused.insertBefore(menuButton, paused.children[2]);
      document.getElementById('btn-resume').addEventListener('click', close);
    }
    /* and on the main menu: a friend joins without playing alone first */
    var menu = document.querySelector('#menu .menu-box');
    if (menu) {
      menu.appendChild(button('btn-lan-menu', 'Multiplayer', 'secondary', function (b) {
        RC.app.whenBuilt(b, function () {
          RC.app.startRound();
          RC.hud.togglePause();
          open();
        });
      }));
    }
  }

  return { init: init };
})();
