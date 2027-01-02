/* Real Car — one town for a LAN game. The host alone runs traffic,
 * passers-by and police, around every player; guests draw what it sends
 * and report their own crimes to it.
 *
 * RC.lanPopulation = { init(), update(dt), guest(), watchers(),
 *                      groups(), suspect(seat), busted(seat) }
 *
 * Ten times a second each guest gets what stands near that guest, cut into
 * messages small enough for the session: [kind, ...rows]. Distances are
 * decimetres, headings milliradians. The police helicopter goes to all of
 * them, however far off, as air-pursuit.js writes it. */
window.RC = window.RC || {};
RC.lanPopulation = (function () {
  'use strict';

  var PERIOD = 0.1, ROWS = 9, NEAR_CARS = 180, NEAR_PEOPLE = 110;
  var TYPES = ['sedan', 'van', 'ambulance', 'firetruck', 'cruiser'];
  var MOODS = ['', 'investigate', 'chase', 'search'], VIEW = 53;
  var elapsed = 0, tick = 0, serial = 0, incoming = null, town = null, trail = {};
  var walkersSeen = {};
  var JOINTS = ['spine', 'armL', 'armR', 'elbowL', 'elbowR', 'legL', 'legR', 'kneeL', 'kneeR'];

  function guest() { return !!(RC.lan && RC.lan.role === 'guest' && RC.lan.id); }
  function host() { return !!(RC.lan && RC.lan.role === 'host'); }

  /* where the others are, for the host */
  function watchers() {
    if (!host()) return [];
    return RC.lan.peers.map(function (id) { return RC.lanMotion.player(id); })
      .filter(Boolean);
  }

  /* how many friends are far from the host and from each other: each such
     party needs a town of its own round it */
  function groups() {
    var seen = host() ? [RC.car.state.pos] : [];
    return watchers().filter(function (w) {
      var apart = seen.every(function (s) { return Math.hypot(s.x - w.x, s.z - w.z) > 200; });
      if (apart) seen.push(w);
      return apart;
    }).length;
  }

  /* a friend as the police see him */
  function suspect(seat) {
    var w = host() && RC.lan.peers.indexOf(seat) >= 0 && RC.lanMotion.player(seat);
    if (!w) return null;
    var t = trail[seat] || (trail[seat] = { pos: new THREE.Vector3(), speed: 0, x: w.x, z: w.z, at: 0 });
    var now = performance.now();
    if (now - t.at >= 200) {
      t.speed = t.at ? Math.hypot(w.x - t.x, w.z - t.z) / ((now - t.at) / 1000) : 0;
      t.x = w.x; t.z = w.z; t.at = now;
    }
    t.pos.set(w.x, w.y, w.z);
    return { pos: t.pos, speed: t.speed, heading: w.h, foot: !!w.m, crouch: !!(w.pose & 2) };
  }

  function busted(seat) { RC.lan.send('busted', 1, seat); }

  /* ---- host ---- */

  function dm(v) { return Math.round(v * 10); }
  function mrad(v) { return Math.round(Math.atan2(Math.sin(v), Math.cos(v)) * 1000); }

  function netId(o) { return o.net || (o.net = ++serial); }

  /* how he stands: height in cm, gun drawn, then each joint's turn */
  function stance(cop) {
    var out = [Math.round(cop.root.position.y * 100), cop.gun ? 1 : 0];
    JOINTS.forEach(function (name) {
      var r = cop.rig[name] && cop.rig[name].rotation;
      out.push(r ? mrad(r.x) : 0, r ? mrad(r.y) : 0, r ? mrad(r.z) : 0);
    });
    return out;
  }

  /* one the warhead put over is sent where it stood, with the side */
  function carRow(v, burnt) {
    var mesh = v.mesh, over = RC.vehicleRoll && RC.vehicleRoll.base(mesh);
    var at = over || { x: mesh.position.x, z: mesh.position.z, h: mesh.rotation.y };
    var lamps = RC.models && RC.models.trafficIndicators;
    var signal = !burnt && lamps ? lamps.side(v) : null;
    return [netId(v), Math.max(0, TYPES.indexOf(v.type || 'cruiser')), mesh.userData.colour || 0,
      dm(at.x), dm(at.z), mrad(at.h),
      (mesh.userData.sirenActive ? 1 : 0) | (burnt ? 2 : 0) |
      (over ? (over.side > 0 ? 4 : 8) : 0) |
      /* the indicator and brake lamps as the host's car shows them */
      (signal === 'left' ? 16 : signal === 'right' ? 32 : 0) |
      (v.braking && !burnt ? 64 : 0) | (RC.lanVehicleCrew ? RC.lanVehicleCrew.bits(mesh) : 0),
      mrad(v.steerVis || 0)];            /* where the front wheels point */
  }

  function near(x, z, at, far) { return Math.hypot(x - at.x, z - at.z) < far; }

  function send(to, at) {
    var cars = [], blocks = [], people = [];
    function car(list, burnt) {
      return function (v) {
        if (!v.dead || burnt) {
          if (v.mesh && near(v.mesh.position.x, v.mesh.position.z, at, NEAR_CARS)) list.push(carRow(v, burnt));
        }
      };
    }
    /* players' cars go their own way (vehicles.js) */
    RC.traffic.vehicles.forEach(car(cars));
    RC.traffic.wrecks.forEach(car(cars, true));
    /* road blocks are few and stand far ahead: all of them */
    RC.police.roadblocks.forEach(function (rb) { blocks.push(carRow(rb)); });
    RC.pedestrians.walking().forEach(function (w) {
      if (near(w.x, w.z, at, NEAR_PEOPLE)) {
        people.push([netId(w), String(w.id).slice(0, 24), dm(w.x), dm(w.z), mrad(w.root.rotation.y),
          (w.down ? 1 : 0) | (w.officer ? 2 : 0)]);
      }
    });
    /* officers out of their cruisers walk here too, and their bodies lie
       where they fell while the host keeps them: the same rows, the same
       stable id on the root through standing and lying */
    (RC.police.footOfficers || []).forEach(function (f) {
      var root = f.root;
      if (!root || !root.parent || !root.visible) return;
      if (near(f.x, f.z, at, NEAR_PEOPLE)) {
        people.push([netId(root), ('foot' + netId(root)).slice(0, 24), dm(f.x), dm(f.z),
          mrad(root.rotation.y), 2]);
      }
    });
    (RC.police.fallenOfficers || []).forEach(function (b) {
      var root = b.root, p = root.position;
      if (!root.parent) return;
      if (near(p.x, p.z, at, NEAR_PEOPLE)) {
        people.push([netId(root), ('foot' + netId(root)).slice(0, 24), dm(p.x), dm(p.z),
          mrad(root.rotation.y), 3]);
      }
    });
    /* the one who has come to arrest the host is on neither list */
    var cop = RC.arrest && RC.arrest.figure;
    if (cop && near(cop.root.position.x, cop.root.position.z, at, NEAR_PEOPLE)) {
      var where = cop.root.position;
      people.push([netId(cop.root), ('arrest' + netId(cop.root)).slice(0, 24), dm(where.x), dm(where.z),
        mrad(cop.root.rotation.y), 2, stance(cop)]);
    }
    var stars = RC.police.wantedOf(to);
    var mood = Math.max(0, MOODS.indexOf(RC.police.mood(to)));
    var views = stars ? RC.policeRadar.share(at, NEAR_CARS, RC.police.response().seat === to) : [];
    RC.lan.send('heli', RC.airPursuit.row(), to);
    var blades = RC.airPursuit.rotor();
    if (blades) RC.lan.send('helirotor', blades, to);
    var parts = [];
    [cars, blocks, people, views].forEach(function (rows, kind) {
      for (var i = 0; i < rows.length; i += ROWS) parts.push([kind, rows.slice(i, i + ROWS)]);
    });
    if (!parts.length) parts.push([0, []]);
    parts.forEach(function (p, i) {
      RC.lan.send('town', [tick, i, parts.length, stars, p[0], p[1], mood], to);
    });
  }

  /* ---- guest ---- */

  function whole(a, length) {
    return Array.isArray(a) && a.length === length && a.every(function (v) {
      return Number.isInteger(v) && Math.abs(v) <= 1e6;
    });
  }

  function valid(d) {
    var ok = Array.isArray(d) && d.length === 7 && [0, 1, 2, 3, 4, 6].every(function (i) {
      return Number.isSafeInteger(d[i]) && d[i] >= 0;
    }) && d[2] <= 40 && d[1] < d[2] && d[4] <= 3 && d[6] < MOODS.length && Array.isArray(d[5]) && d[5].length <= ROWS &&
      d[5].every(function (r) {
        var long = d[4] === 3 ? Array.isArray(r) && r.length >= 3 && r.length <= VIEW && r.length % 2 === 1 :
          Array.isArray(r) && (d[4] === 2 ? r.length === 6 || r.length === 7 : r.length === 8);
        return long && r.every(function (v, i) {
          if (d[4] === 2 && i === 1) return typeof v === 'string' && v.length <= 24;
          if (d[4] === 2 && i === 6) return whole(v, 2 + JOINTS.length * 3);
          return Number.isInteger(v) && Math.abs(v) <= 1e9;
        });
      });
    return ok ? d : null;
  }

  function pose(s) {
    var joints = {};
    JOINTS.forEach(function (name, i) {
      joints[name] = [s[2 + i * 3] / 1000, s[3 + i * 3] / 1000, s[4 + i * 3] / 1000];
    });
    return { y: s[0] / 100, gun: !!s[1], joints: joints };
  }

  function receive(d) {
    if (!guest()) return;
    if (!incoming || incoming.tick !== d[0]) incoming = { tick: d[0], got: 0, rows: [[], [], [], []] };
    incoming.rows[d[4]] = incoming.rows[d[4]].concat(d[5]);
    if (++incoming.got !== d[2]) return;
    function car(r) {
      return { id: r[0], type: TYPES[r[1]] || 'sedan', colour: r[2], x: r[3] / 10, z: r[4] / 10,
        h: r[5] / 1000, siren: !!(r[6] & 1), burnt: !!(r[6] & 2),
        over: r[6] & 4 ? 1 : r[6] & 8 ? -1 : 0,
        signal: r[6] & 16 ? 'left' : r[6] & 32 ? 'right' : null,
        braking: !!(r[6] & 64), wheel: r[7] / 1000, crew: r[6] };
    }
    town = { cars: incoming.rows[0].map(car), blocks: incoming.rows[1].map(car),
      people: incoming.rows[2].map(function (r) {
        return { id: r[0], slot: r[1], x: r[2] / 10, z: r[3] / 10, h: r[4] / 1000,
          down: !!(r[5] & 1), officer: !!(r[5] & 2), stance: r[6] && pose(r[6]) };
      }) };
    RC.police.state.wanted = RC.wantedLevels.clamp(d[3]);
    RC.policeRadar.remote(incoming.rows[3], MOODS[d[6]]);
  }

  /* one step of the drawn town towards what the host last said */
  function draw(dt) {
    RC.traffic.mirror(town.cars, dt);
    RC.police.mirrorRoadblocks(town.blocks);
    RC.pedestrians.mirror(town.people, dt);
  }

  /* ---- both ---- */

  function update(dt) {
    if (!RC.lan.id) return;
    if (guest()) {
      if (town) draw(dt);
      return;
    }
    elapsed += dt;
    if (elapsed < PERIOD) return;
    elapsed = 0;
    tick++;
    RC.lan.peers.forEach(function (id) {
      var w = RC.lanMotion.player(id);
      if (w) send(id, w);
    });
  }

  /* leaving or joining: what was drawn or run here goes */
  function clear() {
    incoming = town = null;
    trail = {};
    RC.policeRadar.remote([], '');
    RC.traffic.reset();
    RC.pedestrians.reset();
    RC.police.reset();
  }

  function init() {
    var lan = RC.lan;
    lan.define('town', { valid: valid });
    lan.define('heli', { valid: function (d) {
      return Array.isArray(d) && (d.length === 0 || d.length === 6 || d.length === 8) &&
        d.every(function (v) { return Number.isInteger(v) && Math.abs(v) <= 1e6; }) ? d : null;
    } });
    lan.on('heli', function (d) { if (guest()) RC.airPursuit.mirror(d); });
    lan.define('helirotor', { valid: function (d) {
      return Array.isArray(d) && d.length > 4 && d.length <= 20 &&
        d.every(function (v) { return Number.isInteger(v) && v >= 0 && v <= 1e4; }) ? d : null;
    } });
    lan.on('helirotor', function (d) { if (guest()) RC.airPursuit.mirrorRotor(d); });
    lan.define('busted', { valid: function (d) { return d === 1 ? d : null; } });
    lan.define('crime', { valid: function (d) {
      if (!Array.isArray(d) || d.length !== 2 || typeof d[0] !== 'string' || d[0].length > 20 ||
          !d[1] || typeof d[1] !== 'object') return null;
      var out = {};
      ['victim', 'policeNear', 'witnessCount', 'parkedCar', 'movingCar', 'x', 'z', 'impactKmh']
        .forEach(function (k) {
          var v = d[1][k];
          if (typeof v === 'boolean' || (typeof v === 'number' && Math.abs(v) <= 1e4) ||
              (typeof v === 'string' && v.length <= 16)) out[k] = v;
        });
      return [d[0], out];
    } });
    lan.on('welcome', clear);
    lan.on('end', function () { if (town) clear(); });
    lan.on('leave', function (id) {
      delete trail[id];
      RC.police.forget(id);
    });
    lan.on('town', receive);
    lan.on('busted', function (d, from) {
      if (guest() && from === 1) RC.app.setState('busted');
    });
    lan.on('crime', function (d, from) {
      if (!host()) return;
      d[1].seat = from;
      RC.police.report(d[0], d[1]);
    });
  }

  return { init: init, update: update, guest: guest, watchers: watchers, groups: groups,
    suspect: suspect, busted: busted, netId: netId };
})();
