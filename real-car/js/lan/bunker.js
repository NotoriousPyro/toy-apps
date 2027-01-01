/* Real Car — the army bunker in a LAN game: everybody's doors stand as the
 * host's do, since the host moves the guests, and there is one warhead.
 *
 * RC.lanBunker = { init() } */
window.RC = window.RC || {};
RC.lanBunker = (function () {
  'use strict';

  var DOORS = ['front', 'vault', 'back'];

  function init() {
    var lan = RC.lan, bunker = RC.armyBunker, warhead = RC.warhead;
    function host() { return lan.role === 'host' && !!lan.id; }

    lan.define('bunker', { valid: function (d) {
      return Array.isArray(d) && typeof d[0] === 'string' && d.length <= 3 ? d : null;
    } });
    warhead.net = function (msg, seat) { if (lan.id) lan.send('bunker', msg, seat); };
    bunker.onDoor = function (name, open) { if (lan.id) lan.send('bunker', ['door', name, open]); };

    lan.on('bunker', function (msg, from) {
      if (msg[0] !== 'door') return warhead.heard(msg, from);
      if (DOORS.indexOf(msg[1]) < 0) return;
      bunker.setDoor(msg[1], !!msg[2]);
      if (host()) lan.peers.forEach(function (seat) {
        if (seat !== from) lan.send('bunker', msg, seat);
      });
    });
    lan.on('join', function (seat) {
      if (!host()) return;
      DOORS.forEach(function (name) {
        lan.send('bunker', ['door', name, bunker.openDoors().indexOf(name) >= 0], seat);
      });
      warhead.tell(seat);
    });
    lan.on('end', function () { warhead.ended(); });
    lan.on('leave', function (seat) {
      if (!host()) return;
      warhead.left(seat);
      warhead.tell();
    });
  }

  return { init: init };
})();
