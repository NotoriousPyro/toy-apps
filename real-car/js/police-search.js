/* What the police know of the one they are after, and where they look once
 * he is out of sight.
 *
 * RC.policeSearch = { report(car), observe(sighting), known(car), described(),
 *                     next(unit, world), ahead(nodes, spot), wide(), reset(), seat(n),
 *                     forget(n), clear() }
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
  var GRAND = 5;               /* stars: a search of the whole district */
  var STALL = 10, GAIN = 8;    /* s and m: getting no nearer, it gives up */
  var WIDEN = 2.5;             /* m a second the district search grows */
  var sweep = null;            /* that search, until the file is closed */
  var cars = new Set(), person = false, last = null, heading = null;
  var visits = new WeakMap(), round = 0, rounds = 0;
  var current = 1, shelf = {};   /* the files of the others */

  function reset() {
    cars = new Set();
    person = false;
    last = heading = null;
    visits = new WeakMap();
    round = ++rounds;
    sweep = null;
  }

  function seat(n) {
    if (n === current) return;
    shelf[current] = { cars: cars, person: person, last: last, heading: heading,
      visits: visits, round: round, sweep: sweep };
    current = n;
    var file = shelf[n];
    if (!file) return reset();
    cars = file.cars; person = file.person; last = file.last; heading = file.heading;
    visits = file.visits; round = file.round; sweep = file.sweep;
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
  function exits(nodes, spot, stars, wider) {
    var reach = 60 + 40 * stars + (wider || 0);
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
    if (world.stars >= GRAND || sweep) return district(unit, world);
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

  /* One car looks where he was seen. Every other takes a street of its own,
     and another when it has looked or cannot get there. */
  function district(unit, world) {
    var spot = world.spot;
    if (!sweep || sweep.from.x !== spot.x || sweep.from.z !== spot.z) {
      sweep = { from: { x: spot.x, z: spot.z }, began: world.time, held: new Map() };
    }
    var v = sweep.held.get(unit);
    function gap() { return Math.hypot(unit.x - v.goal.x, unit.z - v.goal.z); }
    function head(goal) { v.goal = goal; v.best = gap(); v.since = world.time; }
    function onward() {
      var taken = new Set();
      sweep.held.forEach(function (o, u) { if (u !== unit && !u.dead) taken.add(o.goal); });
      var list = exits(world.nodes, spot, GRAND, (world.time - sweep.began) * WIDEN)
        .map(function (id) { return world.nodes[id]; });
      function fresh(n) { return n !== v.goal && !taken.has(n) && !v.been.has(n); }
      var goal = list.find(fresh);
      if (!goal) {
        v.been.clear();
        goal = list.find(fresh);
      }
      if (goal) { v.been.add(goal); head(goal); }
    }
    if (!v) {
      v = { been: new Set() };
      sweep.held.set(unit, v);
      head(spot);
      if (world.index) onward();
    } else {
      var d = gap();
      if (d < v.best - GAIN) { v.best = d; v.since = world.time; }
      if (d <= ARRIVED || world.time - v.since > STALL) onward();
    }
    return v.goal;
  }

  /* the likeliest way he went, for sending more cars */
  function ahead(nodes, spot) {
    var id = exits(nodes, spot, GRAND)[0];
    return id ? nodes[id] : null;
  }

  return {
    ahead: ahead, wide: function () { return !!sweep; },
    report: report, observe: observe, known: known, next: next, reset: reset,
    seat: seat, forget: forget, clear: clear,
    described: function () { return person || cars.size > 0; }
  };
})();
