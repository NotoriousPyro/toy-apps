/* What the police know of the one they are after, and where they look once
 * he is out of sight.
 *
 * RC.policeSearch = { report(car), observe(sighting), known(car), described(),
 *                     next(unit, world), reset(), seat(n), forget(n), clear() }
 *
 * In a LAN game each player has a file of his own: seat(n) takes out the one
 * of seat n, and everything else is about the file that is out.
 *
 * A description is a car, a face, or both. car is the vehicle's mesh, or
 * null for somebody on foot. Only what was reported or seen goes in: a change
 * of car out of sight stays unknown. */
window.RC = window.RC || {};
RC.policeSearch = (function () {
  'use strict';

  var SWAP = 3, STEP = 8;      /* s and m: they watched him get out or in */
  var ARRIVED = 25;            /* m: a cruiser has looked at a place */
  var cars = new Set(), person = false, last = null, heading = null;
  var visits = new WeakMap(), round = 0, rounds = 0;
  var current = 1, shelf = {};   /* the files of the others */

  function reset() {
    cars = new Set();
    person = false;
    last = heading = null;
    visits = new WeakMap();
    round = ++rounds;
  }

  function seat(n) {
    if (n === current) return;
    shelf[current] = { cars: cars, person: person, last: last, heading: heading,
      visits: visits, round: round };
    current = n;
    var file = shelf[n];
    if (!file) return reset();
    cars = file.cars; person = file.person; last = file.last; heading = file.heading;
    visits = file.visits; round = file.round;
  }

  function forget(n) {
    if (n === current) reset();
    delete shelf[n];
  }

  function clear() {
    shelf = {};
    current = 1;
    reset();
  }

  function known(car) { return car ? cars.has(car) : person; }

  function report(car) {
    if (car) cars.add(car);
    else person = true;
  }

  /* s: { time, car, at {x,z}, obvious, faceSeen }. True when this sighting is
     of the suspect. obvious: shooting in view of them. faceSeen: an officer
     close by looks at the driver of a car that stands. */
  function observe(s) {
    var watched = !!last && s.time - last.time <= SWAP &&
      Math.hypot(s.at.x - last.at.x, s.at.z - last.at.z) <= STEP;
    if (!known(s.car) && !watched && !s.obvious) return false;
    report(s.car);
    if (s.faceSeen) person = true;
    if (last) {
      var dx = s.at.x - last.at.x, dz = s.at.z - last.at.z, d = Math.hypot(dx, dz);
      if (d > 0.5) heading = { x: dx / d, z: dz / d };
    }
    last = { time: s.time, at: { x: s.at.x, z: s.at.z } };
    return true;
  }

  /* The ways he can have gone: road nodes round the last sighting, those
     ahead of where he was going first. More stars search further out. */
  function exits(nodes, spot, stars) {
    var reach = 60 + 40 * stars;
    function score(id) {
      var dx = nodes[id].x - spot.x, dz = nodes[id].z - spot.z, d = Math.hypot(dx, dz);
      var ahead = heading && d ? (dx * heading.x + dz * heading.z) / d : 0;
      return d - ahead * reach;
    }
    return Object.keys(nodes).filter(function (id) {
      var d = Math.hypot(nodes[id].x - spot.x, nodes[id].z - spot.z);
      return id !== 'H1' && id !== 'H5' && d > ARRIVED && d <= reach;
    }).sort(function (a, b) { return score(a) - score(b); });
  }

  /* Where this unit looks now, {x,z}: first the last sighting itself, then
     one way out after another, each unit taking another. */
  function next(unit, world) {
    var v = visits.get(unit);
    if (!v || v.round !== round || v.from.x !== world.spot.x || v.from.z !== world.spot.z) {
      v = { round: round, from: { x: world.spot.x, z: world.spot.z }, goal: world.spot,
        turn: world.index };
      visits.set(unit, v);
    }
    if (Math.hypot(unit.x - v.goal.x, unit.z - v.goal.z) <= ARRIVED) {
      var list = exits(world.nodes, world.spot, world.stars);
      if (list.length) v.goal = world.nodes[list[v.turn++ % list.length]];
    }
    return v.goal;
  }

  return {
    report: report, observe: observe, known: known, next: next, reset: reset,
    seat: seat, forget: forget, clear: clear,
    described: function () { return person || cars.size > 0; }
  };
})();
