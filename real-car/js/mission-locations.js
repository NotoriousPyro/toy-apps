/* Real Car — the missions that can be looked up, and where each starts: for
 * the trip map and any other list of them. Looking starts and routes nothing.
 *
 * RC.missionLocations = {
 *   list()         [{ id, title, giver, status, x, z }] from the story
 *                  (js/missions.js) and the jobs; the ids stay the same
 *   group(missions, project, reach)   those whose places are within `reach`
 *                  px on a map share one symbol: [{ x, y, missions }]
 *   select(ids)    he picked these: tells every listener
 *   onSelect(fn)   fn(ids) from now on
 * } */
window.RC = window.RC || {};
RC.missionLocations = (function () {
  'use strict';

  var listeners = [];

  function at(mission, spot) {
    mission.x = spot.x;
    mission.z = spot.z;
    return mission;
  }

  function list() {
    var story = RC.missions.listed();
    var found = story.missions.map(function (m) { return at(m, RC.data.pois[m.place]); });
    if (!story.jobs) return found;
    found.push(at({ id: 'ambulanceCalls', title: 'Ambulance calls', giver: 'Dispatch at the hospital',
      status: RC.jobs.active === RC.ambulanceJobs ? 'Active' : 'Take an ambulance to get calls' },
    RC.data.pois.hospital));
    var fare = RC.jobs.pickup();
    if (fare) {
      found.push(at({ id: 'taxiFare', title: 'Taxi fare', giver: fare.name, status: 'Waiting for a ride' }, fare));
    }
    return found;
  }

  function group(missions, project, reach) {
    var groups = [];
    missions.forEach(function (m) {
      var p = project(m);
      var near = groups.filter(function (g) { return Math.hypot(g.x - p.x, g.y - p.y) < reach; })[0];
      if (near) near.missions.push(m);
      else groups.push({ x: p.x, y: p.y, missions: [m] });
    });
    return groups;
  }

  return {
    list: list,
    group: group,
    select: function (ids) { listeners.forEach(function (fn) { fn(ids); }); },
    onSelect: function (fn) { listeners.push(fn); }
  };
})();
