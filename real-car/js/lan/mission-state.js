/* A player's missions and jobs in a dedicated city, as the browser knows
 * them. The city holds them (lan-host/dedicated/missions.js): this says what
 * happened and keeps what the city answers.
 *
 * RC.lanMissions = {
 *   init()
 *   shared()     true in a dedicated city
 *   state()      { quest: [id, picked, [x, z, heading, arrived] | null] | null,
 *                  job: { kind, phase, call, goal, name, place, fare, comfort,
 *                  working, left } | null }
 *   claim([what, value])   tell the city; the same word again only after a while
 * } */
window.RC = window.RC || {};
RC.lanMissions = (function () {
  'use strict';

  var ASKS = 500;                  /* ms before saying the same again */
  var NOTHING = { quest: null, job: null };
  var record = NOTHING, asked = {};

  function shared() { return !!(RC.lan && RC.lan.dedicated && RC.lan.id); }

  function claim(word) {
    if (!shared()) return;
    var now = performance.now();
    if (now - asked[word[0]] < ASKS) return;
    asked[word[0]] = now;
    RC.lan.send('errand', word);
  }

  function init() {
    var lan = RC.lan;
    lan.define('errands', { valid: function (d) {
      return d && (d.quest === null || Array.isArray(d.quest)) && typeof d.job === 'object' ? d : null;
    } });
    lan.on('errands', function (d) { if (lan.dedicated) record = d; });
    lan.define('errandpaid', { valid: function (d) {
      return Array.isArray(d) && (d[0] === 'quest' && typeof d[1] === 'string' ||
        d[0] === 'job' && typeof d[1] === 'string' && d[2] > 0 && d[2] < 1000) ? d : null;
    } });
    lan.on('errandpaid', function (d) {
      if (!lan.dedicated) return;
      if (d[0] === 'quest') RC.missions.paid(d[1]);
      else RC.jobs.paid(d[1], d[2]);
    });
    function forget() { record = NOTHING; asked = {}; }
    lan.on('welcome', forget);
    lan.on('end', forget);
  }

  return { init: init, shared: shared, state: function () { return record; }, claim: claim };
})();
