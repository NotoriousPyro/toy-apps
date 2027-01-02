/* Real Car — js/lan/player-list.js: who is in the shared game, right now.
 *
 * RC.lanPlayers = { count(), fill(parent) }
 *   count()       '3 of 4 players'; a dedicated server is not one of them
 *   fill(parent)  appends the list as it stands
 *
 * Holding Tab in play shows it over the road, which goes on; the same list
 * is under Players in Multiplayer (lobby.js), for phones too. */
window.RC = window.RC || {};
RC.lanPlayers = (function () {
  'use strict';

  var held = null;             /* the overlay while Tab is down */
  var youRow = null;           /* his own row in the list, to scroll to */

  function element(tag, className, text) {
    var node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /* a guest has no seat until it is let in */
  function seats() {
    var lan = RC.lan;
    if (!lan.role || !lan.id) return [];
    return [lan.id].concat(lan.peers).sort(function (a, b) { return a - b; });
  }

  function count() {
    var n = seats().length;
    return n + ' of ' + RC.lan.capacity + ' players';
  }

  function fill(parent) {
    var lan = RC.lan, all = seats();
    youRow = null;
    if (lan.dedicated) parent.append(element('p', 'help', 'Dedicated server: ' + (lan.id ? 'connected' : 'connecting…')));
    if (!lan.role) return parent.append(element('p', 'help', 'You are not in a shared game. Pause, then Multiplayer.'));
    if (!all.length) return parent.append(element('p', 'help', 'Connecting…'));
    var list = element('ul', 'lan-players');
    all.forEach(function (seat) {
      var row = element('li', ''), marks = [];
      if (seat === lan.id) { marks.push('you'); youRow = row; }
      if (seat === 1 && !lan.dedicated) marks.push('host');
      row.append(element('span', '', RC.lanNames.of(seat)), element('small', '', marks.join(', ')));
      list.append(row);
    });
    parent.append(list);
    if (all.length === 1) parent.append(element('p', 'help', 'Nobody else is here yet.'));
  }

  function draw() {
    if (!held) return;
    var box = held.firstChild, at = box.scrollTop;
    box.replaceChildren(element('h2', 'subtitle', RC.lan.role ? count() : 'Players'));
    fill(box);
    box.scrollTop = at;
  }

  function show() {
    held = element('div', 'lan-players-held');
    held.id = 'lan-players-held';
    held.append(element('div', 'menu-box'));
    document.body.appendChild(held);
    draw();
    /* in a full city his own row may be below the fold: show it */
    if (!youRow) return;
    var box = held.firstChild;
    var top = youRow.offsetTop, bottom = top + youRow.offsetHeight;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
  }

  function hide() {
    if (!held) return;
    held.remove();
    held = null;
  }

  /* in menus Tab goes from button to button, as ever */
  function driving(target) {
    if (RC.app.getState() !== 'play') return false;
    return target === document.body || target.tagName === 'CANVAS' || !target.getClientRects().length;
  }

  function init() {
    /* a mouse or touch click on a HUD button must not keep the focus:
       Tab would then move inside the button instead of showing this list.
       Keyboard activation (detail 0) keeps its focus, and menus keep theirs. */
    window.addEventListener('click', function (e) {
      if (e.detail === 0 || !RC.app || RC.app.getState() !== 'play') return;
      var btn = e.target.closest && e.target.closest('button');
      if (btn && btn.getClientRects().length) btn.blur();
    }, true);
    window.addEventListener('keydown', function (e) {
      if (e.code === 'Escape') return hide();
      if (e.code !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return;
      if (!held && !driving(e.target)) return;
      e.preventDefault();
      if (!held) show();
    });
    window.addEventListener('keyup', function (e) { if (e.code === 'Tab') hide(); });
    window.addEventListener('blur', hide);
    /* a crowd is longer than the screen; the wheel is the list's meanwhile */
    window.addEventListener('wheel', function (e) {
      if (!held) return;
      e.preventDefault();
      e.stopPropagation();
      held.firstChild.scrollTop += e.deltaY;
    }, { capture: true, passive: false });
    ['join', 'leave', 'welcome', 'end'].forEach(function (type) { RC.lan.on(type, draw); });
    RC.lanNames.on(draw);
  }

  return { count: count, fill: fill, init: init };
})();
