/* Real Car — whom the warhead's flash takes, all in one instant.
 *
 * RC.warheadImpact = { PEOPLE, add(source), strike(at, own), tick(dt),
 *   respawned(), life, spares(life, point) }
 * add     source(event) lists who it has now: { at, die(event) }. at is the
 *         middle of the body; die returns what it struck, or nothing.
 * strike  lists everybody first and only then lets those within PEOPLE die,
 *         so one death cannot move or remove the next. No cover counts in
 *         there. own: a LAN guest's share, himself only (the host has the
 *         rest). Returns the event { id, time, at, own, struck }.
 * tick    runs the game clock that events are dated with.
 * spares  whether point is at the car of somebody who has respawned since
 *         life was read: what is left of that blast must not reach him. */
window.RC = window.RC || {};
RC.warheadImpact = (function () {
  'use strict';

  var PEOPLE = 150;            /* m: nobody inside survives, unless invincible */
  var NEW_CAR = 3;             /* m round the car he respawned in */
  var sources = [], last = 0, life = 0, clock = 0;

  function strike(at, own) {
    var event = { id: ++last, time: clock, at: { x: at.x, y: at.y, z: at.z },
      own: !!own, struck: [] };
    var listed = [];
    sources.forEach(function (source) { listed = listed.concat(source(event)); });
    listed.forEach(function (one) {
      if (Math.hypot(one.at.x - at.x, one.at.y - at.y, one.at.z - at.z) >= PEOPLE) return;
      var struck = one.die(event);
      if (struck) event.struck.push(struck);
    });
    return event;
  }

  function spares(since, point) {
    return since !== life &&
      Math.hypot(point.x - RC.car.state.pos.x, point.z - RC.car.state.pos.z) < NEW_CAR;
  }

  return { PEOPLE: PEOPLE, add: function (source) { sources.push(source); }, strike: strike,
    tick: function (dt) { clock += dt; }, respawned: function () { life++; }, get life() { return life; }, spares: spares };
})();
