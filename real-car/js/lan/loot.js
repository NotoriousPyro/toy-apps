/* Real Car — one thing, one thief: in a LAN game the host (or the city
 * server) says who gets a valuable and tells everybody it is gone.
 *
 * RC.lanLoot = {
 *   init()
 *   claim(house, index, grant)  grant() once it is his; at once when alone
 * } */
window.RC = window.RC || {};
RC.lanLoot = (function () {
  'use strict';

  var waiting = {};          /* a guest's claims not yet answered */

  function valid(d) {
    return Array.isArray(d) && d.length === 2 && typeof d[0] === 'string' && d[0].length <= 48 &&
      Number.isInteger(d[1]) && d[1] >= 0 && d[1] < 64 ? d : null;
  }

  function shown() {
    if (RC.homes && RC.homes.looted) RC.homes.looted();
  }

  function claim(house, index, grant) {
    if (RC.lan && RC.lan.id && RC.lan.role === 'guest') {
      waiting[house + ':' + index] = grant;
      RC.lan.send('claim', [house, index]);
      return;
    }
    grant();
    if (RC.lan && RC.lan.id) RC.lan.send('looted', [house, index]);
  }

  /* the host's side of a guest's claim */
  function asked(d, from) {
    if (RC.lan.role !== 'host') return;
    if (RC.loot.gone(d[0], d[1], true)) {
      RC.lan.peers.forEach(function (id) {
        RC.lan.send(id === from ? 'claim' : 'looted', d, id);
      });
      shown();
    } else RC.lan.send('looted', d, from);
  }

  function init() {
    var lan = RC.lan;
    lan.define('claim', { valid: valid });
    lan.define('looted', { valid: valid });
    lan.on('claim', function (d, from) {
      if (lan.role === 'host') return asked(d, from);
      var key = d[0] + ':' + d[1], grant = waiting[key];
      delete waiting[key];
      if (grant) grant();
    });
    lan.on('looted', function (d) {
      if (lan.role === 'host') return;
      delete waiting[d[0] + ':' + d[1]];
      RC.loot.gone(d[0], d[1]);
      shown();
    });
    lan.on('join', function (id) {
      if (lan.role !== 'host') return;
      var all = RC.loot.all();
      Object.keys(all).forEach(function (house) {
        all[house].forEach(function (index) { lan.send('looted', [house, index], id); });
      });
    });
    lan.on('end', function () {
      waiting = {};
      RC.loot.forget();
      shown();
    });
  }

  return { init: init, claim: claim };
})();
