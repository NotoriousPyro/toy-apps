/* Real Car — js/traffic-parking.js: where a driver leaves the car. A stop by
 * a place (js/traffic-trips.js) is the kerb nearest to it; when a car stands
 * there, a drive opens there or the road is steep, he takes the nearest
 * space that is free. A space is his from the moment he chooses it for as
 * long as he drives on the road: it is read off the drivers themselves, so a
 * car wrecked, taken or gone gives it up at once.
 *
 * RC.trafficParking = { space(net, stop, self, others, min), clear(net, spot,
 *   self, others), signal(v, side) }
 * `net` is the road net of js/traffic-trips.js; a spot is a stop moved to
 * `at` metres along its road, and keeps the stop it was for as `base`. */
window.RC = window.RC || {};
RC.trafficParking = (function () {
  'use strict';

  var HEAD = 22, TAIL = 32;      /* m from the junctions, as the stops keep */
  var LANE = 1.75;
  var STEPS = [0, -7, 7, -14, 14, -21, 21, -28, 28];
  var LONG = 3, WIDE = 1;        /* m, half of a car and a little */
  var STEEP = 0.5;               /* m of rise over 6 m of road */
  var mouths = null, mouthsFor = null;

  function road(net, stop) {
    var e = stop.e, a = net.nodes[stop.dir > 0 ? e.a : e.b], b = net.nodes[stop.dir > 0 ? e.b : e.a];
    var len = Math.hypot(b.x - a.x, b.z - a.z);
    return { a: a, len: len, ux: (b.x - a.x) / len, uz: (b.z - a.z) / len };
  }

  function at(net, stop, along) {
    var r = road(net, stop), off = LANE + stop.curb;
    return { e: stop.e, dir: stop.dir, at: along, curb: stop.curb, name: stop.name,
      base: stop.base || stop, ux: r.ux, uz: r.uz,
      x: r.a.x + r.ux * along - r.uz * off, z: r.a.z + r.uz * along + r.ux * off };
  }

  /* drives and garage and emergency bays, where they meet the road */
  function driveMouths() {
    var rows = (RC.data && RC.data.serviceDrives) || [];
    var planner = RC.models && RC.models.serviceDrive;
    if (mouthsFor !== rows.length && planner) {
      mouthsFor = rows.length;
      mouths = rows.map(function (row) { return planner.plan(row); }).filter(Boolean);
    }
    return mouths || [];
  }

  /* is a thing at (x, z), so far to each side of itself, in the space? */
  function within(spot, x, z, half, wide) {
    var dx = x - spot.x, dz = z - spot.z;
    return Math.abs(dx * spot.ux + dz * spot.uz) < LONG + half &&
      Math.abs(dz * spot.ux - dx * spot.uz) < WIDE + wide;
  }

  function standsThere(spot, self) {
    var car = RC.car;
    var solid = car && car.solidsNear && car.solidsNear(spot.x, spot.z, 8).some(function (s) {
      return s.obj !== self.mesh && within(spot, s.x, s.z, Math.max(s.hx, s.hz), Math.min(s.hx, s.hz));
    });
    if (solid) return true;
    /* the player's car, those he has left, and wrecks */
    var cars = ((RC.player && RC.player.props) || []).map(function (p) { return p.mesh && p.mesh.position; })
      .concat(((RC.traffic && RC.traffic.wrecks) || []), car && car.state ? [car.state.pos] : []);
    return cars.some(function (p) { return p && within(spot, p.x, p.z, 2.3, 1); });
  }

  function clear(net, spot, self, others) {
    var taken = (others || []).some(function (o) {
      var g = o !== self && !o.dead && !o.driverOut && o.trip && o.trip.goal;
      return g && !g.through && within(spot, g.x, g.z, LONG, 1);
    });
    if (taken) return false;
    if (driveMouths().some(function (m) {
      return within(spot, m.x, m.z, m.width / 2, 3);
    })) return false;
    var height = RC.roadProfile && RC.roadProfile.heightAt;
    if (height && Math.abs(height(spot.x + spot.ux * LONG, spot.z + spot.uz * LONG) -
        height(spot.x - spot.ux * LONG, spot.z - spot.uz * LONG)) > STEEP) return false;
    return !standsThere(spot, self);
  }

  /* the free space nearest to the stop, no less than `min` m along; or null */
  function space(net, stop, self, others, min) {
    var base = stop.base || stop, len = road(net, base).len;
    for (var i = 0; i < STEPS.length; i++) {
      var along = base.at + STEPS[i];
      if (along < Math.max(HEAD, min || 0) || along > len - TAIL) continue;
      var spot = at(net, base, along);
      if (clear(net, spot, self, others)) return spot;
    }
    return null;
  }

  function signal(v, side) {
    var lamps = RC.models && RC.models.trafficIndicators;
    if (v.parkSignal === side) return;
    v.parkSignal = side;
    if (lamps) lamps.intend(v, side);
  }

  return { space: space, clear: clear, signal: signal };
})();
