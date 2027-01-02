/* Real Car — fitted parts as friends see and hear them on a LAN.
 *
 * A driven car's row (vehicles.js) ends with [front ride height mm, rear
 * ride height mm, sound parts, rpm, boost %, gear and throttle, exhaust
 * bursts, turbo rotor %]; a parked bought car's with the two heights. Only looks and sound
 * travel: what is owned and fitted stays in its owner's save.
 *
 * RC.lanTuning = {
 *   fields(mesh, driven)   his own car's eight numbers
 *   heights(carId)         [front mm, rear mm] of a car of his, [0, 0] stock
 *   valid(eight)           whether a guest's can be
 *   pose(mesh, front, rear)  set a copy's body at that height
 *   update(car, dt)        a friend's drawn car: stance and exhaust flames
 *   heard(car)             what a passenger in it hears, for js/audio.js:
 *                          { rpm, speed, throttle, gear, engine } or null
 * } */
window.RC = window.RC || {};
RC.lanTuning = (function () {
  'use strict';

  var COUNT = 8;
  var LIMITS = [[-80, 30], [-80, 30], [0, 71], [0, 8000], [0, 100], [0, 31], [0, 2000], [0, 100]];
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

  function heights(carId) {
    if (!carId || !RC.tuningChassis) return [0, 0];
    var c = RC.tuningChassis.forCar(carId);
    return [Math.round(c.front * 1000), Math.round(c.rear * 1000)];
  }

  function fields(mesh, driven) {
    /* whose car it is is only known while he sits in it */
    if (driven) {
      mesh.userData.tuneId = mesh === RC.car.mesh ? 'own' :
        RC.tuningParts ? RC.tuningParts.current() : null;
    }
    var h = heights(mesh.userData.tuneId || (mesh === RC.car.mesh ? 'own' : null));
    var e = driven && RC.tuningEngine && RC.tuningEngine.state;
    var flames = RC.models && RC.models.exhaustFlames;
    var bursts = flames && flames.bursts ? flames.bursts() : 0;
    return [h[0], h[1], e ? pack(e.parts || {}) : 0,
      e ? Math.max(0, Math.min(8000, Math.round(RC.car.state.rpm || 0))) : 0,
      e ? Math.round((e.boost || 0) * 100) : 0,
      e ? (RC.car.state.gear || 1) * 2 + (RC.car.state.throttle ? 1 : 0) : 0,
      bursts % 2001,
      e ? Math.round((e.rotor || 0) * 100) : 0];
  }

  function valid(a) {
    return a.length === COUNT && a.every(function (v, i) {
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
    if (r.length < 13 + COUNT || c.burnt) {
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

  function heard(c) {
    var r = c && c.row;
    if (!r || r.length < 13 + COUNT || !r[6]) { seen = null; return null; }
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
    return { rpm: r[16], speed: c.speed || 0, throttle: load, gear: gear,
      engine: { parts: parts, boost: boost, rotor: r[20] / 100, valve: valve, shifts: seen.shifts, shift: seen.shift,
        releases: seen.releases } };
  }

  return { fields: fields, heights: heights, valid: valid, pose: pose, update: update, heard: heard };
})();
