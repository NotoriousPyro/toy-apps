/* Real Car — what the friends of a LAN game are called.
 *
 * RC.lanNames = { of(id), seat(id), mine(), keep(text), clean(text), on(fn(ids)), init() }
 *
 * A guest tells the host its name; the host settles all of them, so that no two
 * are alike, and tells everybody. Without a name a seat is 'Host' or 'Player 2'. */
window.RC = window.RC || {};
RC.lanNames = (function () {
  'use strict';

  var KEY = 'realcar.name', LONGEST = 24;
  var names = {};              /* id -> the settled name, of those who chose one */
  var listeners = [];

  function clean(text) {
    if (typeof text !== 'string') return '';
    var kept = text.slice(0, 100).replace(/[^\p{L}\p{M}\p{N} '_-]/gu, '').replace(/ +/g, ' ').trim();
    return Array.from(kept).slice(0, LONGEST).join('').trim();
  }

  function seat(id) { return id === 1 ? 'Host' : 'Player ' + id; }

  function of(id) { return names[id] || seat(id); }

  function mine() {
    try { return clean(localStorage.getItem(KEY)); } catch (e) { return ''; }
  }

  function keep(text) {
    try { localStorage.setItem(KEY, clean(text)); } catch (e) {}
  }

  /* host: the name for a seat, numbered when another has it */
  function settle(id, text) {
    var wanted = clean(text), name = wanted;
    delete names[id];
    /* 'Host' and 'Player 3' belong to the seats */
    if (!wanted || /^(host|player \d+)$/i.test(wanted)) return;
    var taken = [1].concat(RC.lan.peers).filter(function (other) { return other !== id; })
      .map(function (other) { return of(other).toLowerCase(); });
    for (var n = 2; taken.indexOf(name.toLowerCase()) >= 0; n++) name = wanted + ' ' + n;
    names[id] = name;
  }

  /* ids: whose names are not as they were */
  function changed(before) {
    var ids = Object.keys(Object.assign({}, before, names)).map(Number)
      .filter(function (id) { return names[id] !== before[id]; });
    if (ids.length) listeners.forEach(function (fn) { fn(ids); });
  }

  function tell() {
    var all = {};
    for (var id in names) all[id] = names[id];
    RC.lan.send('names', all);
  }

  function init() {
    var lan = RC.lan;
    lan.define('names', { valid: function (d) {
      return typeof d === 'string' || (d && typeof d === 'object') ? d : null;
    } });
    lan.on('names', function (d, from) {
      var before = Object.assign({}, names);
      if (lan.role === 'host') {
        settle(from, d);
        tell();
      } else if (typeof d === 'object') {
        names = {};
        Object.keys(d).map(Number).forEach(function (id) {
          if (!(Number.isInteger(id) && id >= 1 && id <= 65)) return;   /* a city's most */
          /* the host numbers a second "Ann" past the longest name */
          var name = typeof d[id] === 'string' ? d[id].slice(0, LONGEST + 2) : '';
          if (name) names[id] = name;
        });
      }
      changed(before);
    });
    lan.on('join', function () {
      if (lan.role !== 'host') return;
      var before = Object.assign({}, names);
      settle(1, mine());
      tell();
      changed(before);
    });
    lan.on('welcome', function () { lan.send('names', mine()); });
    /* a seat's next player starts without a name */
    lan.on('leave', function (id) {
      delete names[id];
      if (lan.role === 'host') tell();
    });
    lan.on('end', function () { names = {}; });
  }

  return { of: of, seat: seat, mine: mine, keep: keep, clean: clean, init: init,
    on: function (fn) { listeners.push(fn); } };
})();
