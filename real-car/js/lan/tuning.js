/* Real Car — fitted parts as friends see and hear them on a LAN.
 *
 * A driven car's row (vehicles.js) ends with [front ride height mm, rear
 * ride height mm, sound parts, rpm, boost %, gear and throttle, exhaust
 * bursts, turbo rotor %, driveline, added kg, front shift, chassis work]; a
 * parked bought car's with the two heights, the two weights and the chassis
 * work (chassis-parts.js). The weights are what fitted parts
 * add (js/tuning-mass.js) and the change of the share on the front axle in
 * thousandths, both signed, so that a collision with a friend's car feels it.
 * Gear 0 stands for a continuously variable box. The driveline is one number:
 * ratio, final drive (both x100) and the time a change takes (x100 s). Only looks and sound
 * travel: what is owned and fitted stays in its owner's save.
 *
 * RC.lanTuning = {
 *   fields(mesh, driven)   his own car's twelve numbers
 *   parked(mesh, carId)    the five of a car of his that is parked
 *   weigh(mesh, numbers)   give a car the [added kg, front shift] it was sent
 *   valid(numbers)         whether a guest's can be
 *   pose(mesh, front, rear)  set a copy's body at that height
 *   update(car, dt)        a friend's drawn car: stance and exhaust flames
 *   heard(car)             what a passenger in it hears, for js/audio.js:
 *                          { rpm, speed, throttle, gear, surface,
 *                            grassFraction, driveline, engine } or null
 *   read(car)              the same current driving numbers without the
 *                          passenger's shift history or a surface lookup
 * An older friend sends seven to nine, without rotor, driveline or weight.
 * } */
window.RC = window.RC || {};
RC.lanTuning = (function () {
  'use strict';

  var COUNT = 12, OLD = 7;     /* OLD: before the rotor was sent */
  var LIMITS = [[-80, 30], [-80, 30], [0, 71], [0, 8000], [0, 100], [0, 31], [0, 2000], [0, 100],
    [0, 199999999], [-500, 500], [-500, 500],
    [0, 1619]];            /* the highest number of chassis-parts.js */
  var FINAL = 1000, SHIFT = 1000000, RACE = 100000000;  /* places in the driveline number */
  var seen = null;          /* what the passenger heard last */

  function level(id) { return !id ? 0 : /-race$/.test(id) ? 2 : 1; }

  /* exhaust 0..2, intake 0..2, turbo 0..1, stage 0..3 in one number */
  function pack(p) {
    return level(p.exhaust) + 3 * Math.max(level(p.intake), level(p.filter)) +
      9 * (p.turbo ? 1 : 0) + 18 * (p.turbo && +(/\d$/.exec(p.stage || '') || [0])[0] || 0);
  }

  function unpack(n) {
    var kind = ['', '-sports', '-race'];
    var e = n % 3, i = Math.floor(n / 3) % 3, turbo = Math.floor(n / 9) % 2, stage = Math.floor(n / 18);
    var parts = {};
    if (e) parts.exhaust = 'exhaust' + kind[e];
    if (i) parts.intake = 'intake' + kind[i];
    if (turbo) parts.turbo = 'turbo-conversion';
    if (turbo && stage) parts.stage = 'turbo-stage-' + stage;
    return parts;
  }

  function packLine(d) {
    return d ? Math.round(d.ratio * 100) + FINAL * Math.round(d.final * 100) +
      SHIFT * Math.round(d.shiftTime * 100) + (d.race ? RACE : 0) : 0;
  }

  function unpackLine(n, mesh, cvt) {
    if (!n) return undefined;
    return { ratio: n % FINAL / 100, final: Math.floor(n % SHIFT / FINAL) / 100,
      shiftTime: Math.floor(n % RACE / SHIFT) / 100, cvt: cvt, race: n >= RACE,
      radius: RC.transmission.wheelRadius(mesh) };
  }

  function heights(carId) {
    if (!carId || !RC.tuningChassis) return [0, 0];
    var c = RC.tuningChassis.forCar(carId);
    return [Math.round(c.front * 1000), Math.round(c.rear * 1000)];
  }

  /* A car of his weighs the same on his own screen as he tells the others,
     also one he has not driven since the page opened. */
  function weights(mesh, carId) {
    if (!carId || !RC.tuningMass) return [0, 0];
    var car = { kg: RC.vehicleImpact.massOf(mesh) };
    var load = RC.tuningMass.forCar(carId, car);
    var sent = [Math.round(load.added),
      Math.round((load.front - RC.tuningMass.forCar(null, car).front) * 1000)];
    weigh(mesh, sent);
    return sent;
  }

  function weigh(mesh, sent) {
    mesh.userData.addedKg = sent[0] || 0;
    mesh.userData.frontShift = (sent[1] || 0) / 1000;
  }

  function chassis(carId) {
    return RC.lanChassis ? RC.lanChassis.code(carId) : 0;
  }

  function parked(mesh, carId) {
    return heights(carId).concat(weights(mesh, carId), chassis(carId));
  }

  function fields(mesh, driven) {
    /* whose car it is is only known while he sits in it */
    if (driven) {
      mesh.userData.tuneId = mesh === RC.car.mesh ? 'own' :
        RC.tuningParts ? RC.tuningParts.current() : null;
    }
    var carId = mesh.userData.tuneId || (mesh === RC.car.mesh ? 'own' : null);
    var h = heights(carId), w = weights(mesh, carId);
    var e = driven && RC.tuningEngine && RC.tuningEngine.state;
    var flames = RC.models && RC.models.exhaustFlames;
    var bursts = flames && flames.bursts ? flames.bursts() : 0;
    return [h[0], h[1], e ? pack(e.parts || {}) : 0,
      e ? Math.max(0, Math.min(8000, Math.round(RC.car.state.rpm || 0))) : 0,
      e ? Math.round((e.boost || 0) * 100) : 0,
      e ? (RC.car.state.cvt ? 0 : RC.car.state.gear || 1) * 2 + (RC.car.state.throttle ? 1 : 0) : 0,
      bursts % 2001,
      e ? Math.round((e.rotor || 0) * 100) : 0,
      e ? packLine(RC.car.state.driveline) : 0,
      w[0], w[1], chassis(carId)];
  }

  function valid(a) {
    return a.length >= OLD && a.length <= COUNT && a.every(function (v, i) {
      return Number.isInteger(v) && v >= LIMITS[i][0] && v <= LIMITS[i][1];
    });
  }

  function wheelIn(node, wheels) {
    return node.children.some(function (c) { return wheels.indexOf(c) >= 0 || wheelIn(c, wheels); });
  }

  /* Everything but the wheels and the shadow goes into a group of its own
     beside them, once; that group is what sits lower. */
  function bodies(mesh) {
    if (mesh.userData.stance) return mesh.userData.stance;
    var wheels = mesh.userData.wheels || [], list = [];
    (function split(node) {
      var loose = [];
      node.children.forEach(function (c) {
        if (wheels.indexOf(c) >= 0 || c.name === 'contact-shadow') return;
        if (wheelIn(c, wheels)) split(c);
        else loose.push(c);
      });
      if (!loose.length) return;
      var group = new THREE.Group();
      group.name = 'stance';
      node.add(group);
      loose.forEach(function (c) { group.add(c); });
      list.push(group);
    })(mesh);
    return (mesh.userData.stance = list);
  }

  function pose(mesh, front, rear) {
    var wheels = mesh.userData.wheels;
    if (!wheels || !wheels.length || !front && !rear && !mesh.userData.stance) return;
    var key = front + ',' + rear;
    if (mesh.userData.stanceKey === key) return;
    mesh.userData.stanceKey = key;
    var z = wheels.map(function (w) { return w.position.z; });
    var base = Math.max.apply(null, z) - Math.min.apply(null, z) || 2.6;
    bodies(mesh).forEach(function (group) {
      group.position.y = (front + rear) / 2000;
      group.rotation.x = Math.atan((front - rear) / 1000 / base);
    });
  }

  function update(c, dt) {
    var r = c.row, mesh = c.mesh;
    if (r.length < 13 + OLD || c.burnt) {
      if (c.flames) c.flames.clear();
      return;
    }
    pose(mesh, r[13], r[14]);
    var flames = RC.models && RC.models.exhaustFlames;
    if (!flames || !flames.on) return;
    var bursts = r[19];
    /* the first word of a car says how many it has had, not that one shows now */
    if (c.bursts !== undefined && bursts !== c.bursts && r[6]) {
      (c.flames || (c.flames = flames.on(mesh))).pop();
    }
    c.bursts = bursts;
    if (c.flames) c.flames.update(dt);
  }

  /* what the car stands on, as js/car.js tells it for the driver's own */
  function ground(mesh) {
    var wheels = mesh.userData.wheels || [], surfaceAt = RC.car.surfaceAt;
    var sin = Math.sin(mesh.rotation.y), cos = Math.cos(mesh.rotation.y);
    var grass = wheels.filter(function (w) {
      return surfaceAt({ x: mesh.position.x + w.position.x * cos + w.position.z * sin,
        z: mesh.position.z - w.position.x * sin + w.position.z * cos }) === 'grass';
    }).length;
    return { surface: surfaceAt(mesh.position), grassFraction: wheels.length ? grass / wheels.length : undefined };
  }

  /* Current engine numbers for another listener. Unlike heard(), this has
     no shift history to disturb and does not inspect the car's surroundings. */
  function read(c) {
    var r = c && c.row;
    if (!r || r.length < 13 + OLD || !r[6] || c.burnt) return null;
    var boost = r[17] / 100, gear = r[18] >> 1;
    return { rpm: r[16], speed: c.speed || 0, throttle: r[18] & 1, gear: gear,
      driveline: unpackLine(r[21], c.mesh, !gear),
      engine: { parts: unpack(r[15]), boost: boost,
        rotor: r.length < 21 ? boost : r[20] / 100 } };
  }

  function heard(c) {
    var r = c && c.row;
    if (!r || r.length < 13 + OLD || !r[6]) { seen = null; return null; }
    var parts = unpack(r[15]), gear = r[18] >> 1, load = r[18] & 1, boost = r[17] / 100, valve;
    if (!seen || seen.car !== c) {
      seen = { car: c, gear: gear, load: load, boost: boost, shifts: 0, shift: null, releases: 0 };
    }
    if (gear !== seen.gear) { seen.shifts++; seen.shift = gear > seen.gear ? 'up' : 'down'; }
    valve = seen.boost;       /* what the pipes held before this closing */
    if (seen.load && !load && valve > 0.3) seen.releases++;
    seen.gear = gear;
    seen.load = load;
    seen.boost = boost;
    /* without the rotor's own speed it is taken to spin as the pressure says */
    var rotor = r.length < 21 ? boost : r[20] / 100, under = ground(c.mesh);
    return { rpm: r[16], speed: c.speed || 0, throttle: load, gear: gear,
      surface: under.surface, grassFraction: under.grassFraction,
      driveline: unpackLine(r[21], c.mesh, !gear),
      engine: { parts: parts, boost: boost, rotor: rotor, valve: valve, shifts: seen.shifts, shift: seen.shift,
        releases: seen.releases } };
  }

  return { fields: fields, parked: parked, weigh: weigh, valid: valid, pose: pose, update: update, heard: heard, read: read };
})();
