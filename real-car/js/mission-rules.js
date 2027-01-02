/* Real Car — the rules of missions and jobs that hold wherever they are run:
 * the browser plays a solo game by them, and a dedicated city judges its
 * players by them. No THREE, no DOM.
 *
 * RC.missionRules = {
 *   available(quest, foot)   may it be taken on foot / from a car
 *   step(quest, picked)      the trigger that is next
 *   reached(pois, quest, picked, who, escort)   is that trigger fulfilled:
 *                            who { pos, foot, kmh }, escort { x, z }
 *   escortRoute(pois, nodes, ids, lane)   waypoints of the escort ambulance
 *   clearStart(pts, car, room)   keep its start clear of a parked car
 *   face(a, target), drive(a, dt, car)    move it along them:
 *                            a = { x, z, heading, pts, idx, arrived, holding }
 *   taxiFits(model)          does this car take passengers
 *   taxiFare(metres), taxiPay(fare, comfort)
 *   ambulanceFare(metres), ambulancePay(fare, comfort)
 *   AWAY, WAITS              s a job waits for him to come back to the wheel
 * } */
window.RC = window.RC || {};
RC.missionRules = (function () {
  'use strict';

  var ESCORT_NODES = ['C33', 'C32', 'C31', 'C41', 'C51', 'C52', 'C53',
    'N9', 'N10', 'N20', 'N21', 'N22', 'N7', 'N6', 'N2'];
  var FOLLOW_M = 60;      /* ambulance escort follow distance */
  var AMB_SPEED = 11;     /* m/s, about 40 km/h */
  var AMB_TURN = 1.2;     /* rad/s, back to its route after a crash */
  var NO_SEAT = /motorbike|fire|ambulance|cruiser|police/;
  var SMOOTH = 0.85;      /* comfort above this earns a tip */

  function within(pos, poi, radius) {
    if (!pos || !poi || typeof poi.radius !== 'number') return false;
    var dx = pos.x - poi.x, dz = pos.z - poi.z;
    if (radius === undefined) radius = poi.radius;
    return dx * dx + dz * dz <= radius * radius;
  }

  function available(q, foot) { return q.triggers.success.type === 'foot' || !foot; }

  function step(q, picked) {
    var triggers = q.triggers;
    return !picked && triggers.pickup ? triggers.pickup : triggers.success;
  }

  function reached(pois, q, picked, who, escort) {
    var next = step(q, picked), dest = pois[next.poi];
    /* a reach: player and ambulance both at the goal, at any speed */
    if (next.type === 'reach-with-ambulance') return !who.foot && within(who.pos, dest) && within(escort, dest);
    if (next.type === 'foot') {
      var stop = picked ? pois.onFootQuest.dropOff : pois.onFootQuest.store;
      return who.foot && within(who.pos, dest, stop.radius);
    }
    return !who.foot && who.kmh < next.belowKmh && within(who.pos, dest);
  }

  /* Route waypoints in the RIGHT lane, same convention as traffic:
     right of travel = (-fz, fx), lane center one offset right of the
     road centre. Graph nodes sit on centre lines, so each interior
     node is shifted by the right of its averaged travel direction.
     The first leg runs from the hospital driveway toward C33;
     the final point holds the right lane of the last road segment,
     projected abreast of the clinic and kept inside its marker. */
  function escortRoute(p, graphNodes, ids, off) {
    ids = (ids && ids.length) ? ids : ESCORT_NODES;
    var nodes = [];
    for (var i = 0; i < ids.length; i++) {
      var n = graphNodes[ids[i]];
      if (!n) return null;
      nodes.push({ x: n.x, z: n.z });
    }
    var pts = [{ x: p.hospital.x, z: p.hospital.z }];
    for (var j = 0; j < nodes.length; j++) {
      var prev = j === 0 ? pts[0] : nodes[j - 1];
      var next = j === nodes.length - 1 ?
        { x: p.clinic.x, z: p.clinic.z } : nodes[j + 1];
      var ax = nodes[j].x - prev.x, az = nodes[j].z - prev.z;
      var bx = next.x - nodes[j].x, bz = next.z - nodes[j].z;
      var la = Math.sqrt(ax * ax + az * az) || 1;
      var lb = Math.sqrt(bx * bx + bz * bz) || 1;
      var fx = ax / la + bx / lb, fz = az / la + bz / lb;
      var lf = Math.sqrt(fx * fx + fz * fz) || 1;
      fx /= lf; fz /= lf;
      pts.push({ x: nodes[j].x - fz * off, z: nodes[j].z + fx * off });
    }
    var last = nodes[nodes.length - 1];
    var before = nodes.length > 1 ? nodes[nodes.length - 2] : pts[0];
    var dx = last.x - before.x, dz = last.z - before.z;
    var dl = Math.sqrt(dx * dx + dz * dz) || 1;
    dx /= dl; dz /= dl;
    var lx = last.x - dz * off, lz = last.z + dx * off;
    var along = (p.clinic.x - lx) * dx + (p.clinic.z - lz) * dz;
    var ex = lx + dx * along, ez = lz + dz * along;
    var cdx = ex - p.clinic.x, cdz = ez - p.clinic.z;
    if (cdx * cdx + cdz * cdz > p.clinic.radius * p.clinic.radius) {
      ex = p.clinic.x; ez = p.clinic.z;
    }
    pts.push({ x: ex, z: ez });
    return pts;
  }

  /* move the first point along the first leg until it is `room` m clear of
     a car that stands across the driveway */
  function clearStart(pts, car, room) {
    var start = pts[0];
    var dx = pts[1].x - start.x, dz = pts[1].z - start.z;
    var length = Math.sqrt(dx * dx + dz * dz) || 1;
    var along = ((car.x - start.x) * dx + (car.z - start.z) * dz) / length;
    var advance = Math.max(0, along + room);
    start.x += dx / length * advance;
    start.z += dz / length * advance;
  }

  function face(a, target) {
    var dx = target.x - a.x, dz = target.z - a.z;
    if (dx * dx + dz * dz <= 0.0001) return;
    /* models face -Z at rotationY 0; forward = (-sin h, -cos h) */
    var way = Math.atan2(-dx, -dz);
    var off = Math.atan2(Math.sin(way - a.heading), Math.cos(way - a.heading));
    /* after a crash it steers back, on the route it turns at the corner */
    if (a.shaken && Math.abs(off) > a.turn) {
      a.heading += Math.sign(off) * a.turn;
    } else {
      a.heading = way;
      a.shaken = false;
    }
  }

  function drive(a, dt, car) {
    if (a.arrived) return;
    a.turn = AMB_TURN * dt;
    var target = a.pts[a.idx];
    var dx = target.x - a.x, dz = target.z - a.z;
    var d = Math.sqrt(dx * dx + dz * dz);
    var step = AMB_SPEED * dt;
    var playerDist = car ?
      Math.sqrt((car.x - a.x) * (car.x - a.x) + (car.z - a.z) * (car.z - a.z)) : 0;
    /* the wait rule applies only when the player falls BEHIND: a player
       ahead of the ambulance never stalls the escort */
    var fx = -Math.sin(a.heading), fz = -Math.cos(a.heading);
    var behind = car ? (car.x - a.x) * fx + (car.z - a.z) * fz < 0 : false;
    var far = playerDist > FOLLOW_M && behind;

    if (a.holding) {
      /* waiting at the turn for the player to catch up */
      if (far) return;
      a.holding = false;
    }
    if (d <= step || d < 0.01) {
      a.x = target.x;
      a.z = target.z;
      a.idx++;
      if (a.idx >= a.pts.length) {
        a.arrived = true;
        return;
      }
      if (far) {
        /* reached the next turn while the player is far behind: wait here */
        a.holding = true;
        return;
      }
      face(a, a.pts[a.idx]);
      return;
    }
    a.x += dx / d * step;
    a.z += dz / d * step;
    face(a, target);
  }

  function smoothed(fare, comfort, tip) {
    var sum = fare * (0.5 + 0.5 * comfort);
    return Math.round(comfort > SMOOTH ? sum * (1 + tip) : sum);
  }

  return {
    SMOOTH: SMOOTH, AWAY: 90, WAITS: 25,
    LANE: 1.75,             /* m, right-lane offset where no world says one */
    clearStart: clearStart,
    within: within, available: available, step: step, reached: reached,
    escortRoute: escortRoute, face: face, drive: drive,
    taxiFits: function (model) { return !NO_SEAT.test(model); },
    taxiFare: function (metres) { return Math.round(10 + metres * 0.04); },
    taxiPay: function (fare, comfort) { return smoothed(fare, comfort, 0.2); },
    ambulanceFare: function (metres) { return Math.round(40 + metres * 0.05); },
    ambulancePay: function (fare, comfort) { return smoothed(fare, comfort, 0.25); }
  };
})();
