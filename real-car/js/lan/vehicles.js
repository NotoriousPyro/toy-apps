/* Host-side seat ownership. A vehicle ID comes from the host's spawn
 * registry. A player ID comes from the session, never the request body. */
window.RC = window.RC || {};
RC.lanVehicleSeats = function () {
  'use strict';

  var vehicles = new Map();
  var riders = new Map();

  function register(id, mesh, count) {
    if (vehicles.has(id) || !Number.isInteger(count) || count < 1) return false;
    vehicles.set(id, { mesh: mesh, seats: new Array(count).fill(null) });
    return true;
  }

  function claim(player, id, seat, position) {
    var vehicle = vehicles.get(id);
    if (!vehicle || riders.has(player) || !Number.isInteger(seat) ||
        seat < 0 || seat >= vehicle.seats.length || vehicle.seats[seat] !== null ||
        !position) return false;

    var at = vehicle.mesh.position;
    if (!(Math.hypot(position.x - at.x, position.y - at.y, position.z - at.z) <= 4)) return false;
    vehicle.seats[seat] = player;
    riders.set(player, { id: id, seat: seat });
    return true;
  }

  function release(player) {
    var rider = riders.get(player);
    if (!rider) return null;
    vehicles.get(rider.id).seats[rider.seat] = null;
    riders.delete(player);
    return rider;
  }

  function remove(id) {
    var vehicle = vehicles.get(id);
    if (!vehicle) return [];
    var occupants = vehicle.seats.filter(function (player) { return player !== null; });
    occupants.forEach(release);
    vehicles.delete(id);
    return occupants;
  }

  return {
    register: register,
    claim: claim,
    release: release,
    remove: remove,
    seat: function (player) { return riders.get(player) || null; },
    driver: function (id) {
      var vehicle = vehicles.get(id);
      return vehicle ? vehicle.seats[0] : null;
    }
  };
};

/* Cars and who sits in them. Each driver's machine moves its own car and
 * says where it is; the host checks that, hands out the seats and tells
 * everybody. Another player's car is drawn here as a solid copy. A car
 * reaches the wire as [type, colour, x, y, z, heading, driven, traffic id,
 * driver's foot x, z] and what vehicle-visuals.js moves, lengths in
 * centimetres and headings in milliradians. Everybody also tells where the
 * cars he bought stand, as [stock number, type, colour, x, y, z, heading,
 * burnt]: ownership and the save stay his. */
RC.lanVehicles = (function () {
  'use strict';

  /* 'own' is a player's own sedan, red unless he had it resprayed */
  var TYPES = ['sedan', 'van', 'ambulance', 'firetruck', 'cruiser', 'own', 'motorbike'];
  var CODES = 28 * 17;      /* paint: 28 factory, by up to 16 resprays over it */
  var PERIOD = 0.1, FASTEST = 90, SLACK = 6, REACH = 3.6, DOOR = 8;

  var cars = {};            /* by driver: another player's { row, mesh, at, speed, burst, burnt } */
  var said = {};            /* host: by driver, the last row it accepted and when */
  var riding = null;        /* the driver whose car I sit in */
  var riders = [];          /* [rider, driver, seat] as the host has them */
  var seats = null;         /* host: the registry */
  var mine = null, boomed = false, elapsed = 0;
  var latest = null;        /* my car the others have a copy of */
  var mySeat = 0, leaving = false;   /* my seat; out, the host not yet told */
  var QUIET = 500;          /* ms without word of a car: it counts as standing */
  var STANDBY = -1;         /* the net number of the one standby ambulance */
  var BOUGHT = 0.5, SAME = 2.5;    /* s between tellings; m: that very car */
  var bought = {}, told = 0;       /* by owner: { stock number: { row, mesh, burnt } } */

  function lan() { return RC.lan; }
  function host() { return lan().role === 'host'; }
  function cm(v) { return Math.round(v * 100); }
  function mrad(v) { return Math.round(Math.atan2(Math.sin(v), Math.cos(v)) * 1000); }

  function row(mesh, pos, heading, driven) {
    var ps = RC.player.state;
    return [Math.max(0, TYPES.indexOf(typeOf(mesh))), mesh.userData.colour || 0,
      cm(pos.x), cm(pos.y || 0), cm(pos.z), mrad(heading), driven ? 1 : 0,
      mesh.userData.net || 0, cm(ps.pos.x), cm(ps.pos.z)]
      .concat(RC.lanVehicleVisuals.fields(mesh, driven, RC.car.state.speed))
      .concat(RC.lanTuning ? RC.lanTuning.fields(mesh, driven) : []);
  }

  function typeOf(mesh) {
    if (mesh === RC.car.mesh) return 'own';
    for (var i = 1; i < TYPES.length; i++) {
      if (String(mesh.name).replace('-', '').indexOf(TYPES[i]) >= 0) return TYPES[i];
    }
    return 'sedan';
  }

  /* ---- drawing the others ---- */

  /* the copy of one car, out of the town */
  function discard(c) {
    RC.car.removeDynamicStatic(c.mesh);
    RC.core.scene.remove(c.mesh);
    /* the fitted cabin goes with the car */
    if (RC.models && RC.models.cabinOccupants) RC.models.cabinOccupants.dispose(c.mesh);
    /* the wreck first: it gives the copy its own paint back to be freed */
    if (c.burnt) RC.carFirefx.remove(c.burnt);
    if (c.burst) RC.carFirefx.remove(c.burst);
  }

  function drop(driver) {
    var c = cars[driver];
    if (!c) return;
    delete cars[driver];
    discard(c);
  }

  /* the copy of a friend's car a browser draws, out of the town */
  function copy(type, colour) {
    var mesh;
    if (TYPES[type] === 'own') {
      mesh = RC.models.sedan({});
      RC.models.sedanParts.attach(mesh);
      /* the headlamps would light the town twice over */
      mesh.traverse(function (o) { if (o.isLight) o.visible = false; });
    } else if (TYPES[type] === 'motorbike') mesh = RC.models.motorbike.vehicle();
    else mesh = RC.traffic.build(TYPES[type], colour % 28);
    if (RC.garagePaint) RC.garagePaint.decode(mesh, colour);
    return mesh;
  }

  /* a solid copy of a friend's car */
  function make(type, colour, owner) {
    var mesh = copy(type, colour);
    mesh.userData.lanGhost = owner;
    RC.core.scene.add(mesh);
    return mesh;
  }

  /* The size a shot is judged by for this car: the copy's own, measured once
     per kind of car. A city with no host player draws no copies, so its town
     asks here rather than guessing one size for every car (dedicated/combat.js). */
  var sizes = {};
  function sizeOf(type, colour) {
    var key = type + ':' + (colour % 28);
    if (!(key in sizes)) sizes[key] = copy(type, colour).userData.size || null;
    return sizes[key];
  }

  /* ---- the cars they bought ---- */

  function dropBought(owner, stock) {
    var list = bought[owner];
    if (!list) return;
    (stock === undefined ? Object.keys(list) : [stock]).forEach(function (k) {
      if (list[k]) discard(list[k]);
      delete list[k];
    });
  }

  /* not drawn a second time: the car he drives or has just left is drawn
     from his driving, and one still on the lot here stands there already */
  function drawnAlready(owner, r) {
    var x = r[3] / 100, z = r[5] / 100, c = cars[owner];
    if (c && Math.hypot(c.row[2] / 100 - x, c.row[4] / 100 - z) < SAME) return true;
    var s = RC.dealership.stock[r[0]], here = s && s.mesh;
    return !!here && Math.hypot(here.position.x - x, here.position.z - z) < 0.75;
  }

  function showBought(owner, rows) {
    var list = bought[owner] || (bought[owner] = {}), kept = {};
    rows.forEach(function (r) {
      if (drawnAlready(owner, r)) return;
      var k = r[0], c = list[k];
      kept[k] = true;
      if (c && String(c.row) === String(r)) return;
      if (c) dropBought(owner, k);
      var mesh = make(r[1], r[2], owner);
      if (r.length > 8 && RC.lanTuning) {
        RC.lanTuning.pose(mesh, r[8], r[9]);
        RC.lanTuning.weigh(mesh, r.slice(10));
      }
      if (RC.lanChassis) RC.lanChassis.dress(mesh, r[12]);
      mesh.position.set(r[3] / 100, r[4] / 100, r[5] / 100);
      mesh.rotation.y = r[6] / 1000;
      if (RC.parkedGround) RC.parkedGround.pose(mesh);
      RC.car.addDynamicStatic(mesh);
      c = list[k] = { mesh: mesh, row: r };
      if (r[7]) {
        c.burnt = RC.carFirefx.burnt(mesh);
        if (c.burnt) RC.core.scene.add(c.burnt.group);
      }
    });
    Object.keys(list).forEach(function (k) { if (!kept[k]) dropBought(owner, k); });
  }

  function tellBought() {
    lan().send('bought', RC.dealership.parked().map(function (o) {
      var m = o.mesh, at = RC.vehicleRoll.base(m) || { x: m.position.x, z: m.position.z, h: m.rotation.y };
      return [o.index, Math.max(0, TYPES.indexOf(typeOf(m))), m.userData.colour || 0,
        cm(at.x), cm(RC.car.groundHeight(at.x, at.z)), cm(at.z), mrad(at.h),
        RC.car.health.state(m) === 'burnt' ? 1 : 0]
        .concat(RC.lanTuning ? RC.lanTuning.parked(m, o.id) : []);
    }));
  }

  function show(driver, r) {
    var c = cars[driver], now = performance.now();
    var x = r[2] / 100, y = r[3] / 100, z = r[4] / 100;
    if (c && (c.row[0] !== r[0] || c.row[1] !== r[1] || c.burnt && r[6])) { drop(driver); c = null; }
    if (!c) {
      var mesh = make(r[0], r[1], driver);
      if (r[7] > 0) {
        /* one of the town's: as knocked about as it was there */
        mesh.userData.net = r[7];
        if (RC.lanVehicleCondition) RC.lanVehicleCondition.dress(mesh);
      }
      mesh.position.set(x, y, z);
      mesh.rotation.y = r[5] / 1000;
      RC.car.addDynamicStatic(mesh);
      c = cars[driver] = { mesh: mesh, at: now, speed: 0, row: r, from: { x: x, z: z, at: now } };
    } else {
      /* over a stretch of time: words that arrive bunched up would
         otherwise make a fast car look slow */
      var span = (now - c.from.at) / 1000;
      if (span >= 0.15) {
        c.vx = (x - c.from.x) / span;
        c.vz = (z - c.from.z) / span;
        c.from = { x: x, z: z, at: now };
        c.speed = Math.hypot(c.vx, c.vz);
      }
      c.at = now;
      c.row = r;
    }
    if (!r[6]) c.speed = 0;
    /* every row says it, so a refit or an older friend's row clears it */
    if (RC.lanTuning) RC.lanTuning.weigh(c.mesh, r.slice(22));
    if (RC.lanChassis) RC.lanChassis.dress(c.mesh, r[24]);
  }

  function glide(c, dt) {
    if (performance.now() - c.at > QUIET) c.speed = 0;
    var m = c.mesh, r = c.row, k = Math.min(1, dt * 12);
    var x = r[2] / 100, z = r[4] / 100;
    if (RC.aircraftContact) RC.aircraftContact.unload(m);
    if (Math.hypot(x - m.position.x, z - m.position.z) > 8) k = 1;
    m.position.x += (x - m.position.x) * k;
    m.position.y += (r[3] / 100 - m.position.y) * k;
    m.position.z += (z - m.position.z) * k;
    var turn = r[5] / 1000 - m.rotation.y;
    m.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
    /* a row has no tilt: the road here gives it, as under the driver */
    if (RC.parkedGround) RC.parkedGround.pose(m, RC.car.groundHeight);
  }

  /* ---- the host decides ---- */

  function publishSeats() {
    lan().send('seats', riders);
    applySeats(riders);
  }

  /* everybody out of this driver's car */
  function empty(driver) {
    seats.remove(driver);
    var before = riders.length;
    var from = said[driver] && said[driver].row;
    riders.forEach(function (r) {
      if (r[1] !== driver || r[0] === 1 || !from) return;
      var h = from[5] / 1000, at = doorOf(from[2] / 100, from[4] / 100, h, r[2]);
      RC.lanMotion.place(r[0], at.x, at.z, h);
    });
    riders = riders.filter(function (r) { return r[1] !== driver; });
    if (riders.length !== before) publishSeats();
  }

  function footOf(id) { return RC.lanMotion.player(id); }

  /* host: a guest at the wheel, as the garage follows him, or null. colour
     is the code of the paint his car has now (garage-paint.js). */
  function driven(id) {
    var car = said[id];
    if (!car || !car.row[6]) return null;
    var r = car.row;
    return { car: id + ':' + r[0] + ':' + r[7], mesh: cars[id] && cars[id].mesh, colour: r[1],
      own: TYPES[r[0]] === 'own', pos: { x: r[2] / 100, y: r[3] / 100, z: r[4] / 100 } };
  }

  /* A driver says where his car is. Returns false when it cannot be. */
  function accept(driver, r) {
    var old = said[driver], now = performance.now();
    var x = r[2] / 100, z = r[4] / 100;
    /* Every driver keeps the movement check. Another car may be far from
       the last only beside where they stood, including the host. */
    if (old && (r[6] || old.row[6])) {
      var far = Math.hypot(x - old.row[2] / 100, z - old.row[4] / 100);
      var most = FASTEST * Math.min(1, (now - old.at) / 1000) + SLACK;
      /* or another car, one the driver walked to */
      var foot = !old.row[6] && footOf(driver);
      if (far > most && !(foot && Math.hypot(x - foot.x, z - foot.z) <= DOOR)) {
        if (driver !== 1) lan().send('fix', [old.row[2], old.row[4], old.row[5]], driver);
        return false;
      }
    }
    said[driver] = { row: r, at: now, seatAt: old && old.seatAt };
    if (r[6]) {
      if (r[7] && RC.lanTrafficEntry) RC.lanTrafficEntry.driven(r[7]);
      var list = RC.traffic.vehicles;
      for (var i = list.length - 1; i >= 0; i--) {
        if (r[7] && list[i].net === r[7]) {
          RC.traffic.removeVehicle(list[i]);
          list.splice(i, 1);
        }
      }
      if (driver !== 1) RC.lanMotion.ride(driver, x, z, r[5] / 1000);
      /* the town goes along with those aboard, too */
      riders.forEach(function (rider) {
        if (rider[1] === driver && rider[0] !== 1) RC.lanMotion.ride(rider[0], x, z, r[5] / 1000);
      });
      if (!old || !old.row[6]) {
        var at = new THREE.Vector3(x, r[3] / 100, z);
        said[driver].seatAt = at;
        seats.register(driver, { position: at }, 4);
        seats.claim(driver, driver, 0, { x: x, y: r[3] / 100, z: z });
      }
      said[driver].seatAt.set(x, r[3] / 100, z);
    } else {
      /* he has just stepped out; a car only reported parked moves nobody */
      if (old && old.row[6]) {
        empty(driver);
        if (driver !== 1) out(driver, r[8] / 100, r[9] / 100, x, z, r[5] / 1000);
      }
    }
    lan().send('drive', [driver].concat(r));
    if (driver !== 1) show(driver, r);
    return true;
  }

  /* host: this driver started again elsewhere; where his car was no longer
     bounds where it may be */
  function startedAgain(driver) {
    if (!said[driver]) return;
    if (said[driver].row[6]) empty(driver);
    delete said[driver];
  }

  /* a guest on foot again, never far from the car he left */
  function out(id, fx, fz, x, z, h) {
    if (Math.hypot(fx - x, fz - z) > DOOR) { fx = x + Math.cos(h) * 1.6; fz = z - Math.sin(h) * 1.6; }
    RC.lanMotion.place(id, fx, fz, h);
  }

  /* id asks for a seat in the driver's car, or with 0 to get out */
  function ask(id, driver, fx, fz) {
    var had = seats.seat(id);
    if (!driver) {
      /* already out, his driver having left first: where he says, if near */
      if (!had) {
        var w0 = id !== 1 && footOf(id);
        if (w0 && Math.hypot(fx - w0.x, fz - w0.z) <= DOOR) RC.lanMotion.place(id, fx, fz, w0.h);
        return;
      }
      if (had.seat === 0) return;
      var from = said[had.id].row;
      seats.release(id);
      riders = riders.filter(function (r) { return r[0] !== id; });
      if (id !== 1) out(id, fx, fz, from[2] / 100, from[4] / 100, from[5] / 1000);
      return publishSeats();
    }
    var car = said[driver], w = id === 1 ? RC.player.state.pos : footOf(id);
    if (!car || !car.row[6] || !w || had) return;
    for (var seat = 1; seat < 4; seat++) {
      if (seats.claim(id, driver, seat, { x: w.x, y: car.row[3] / 100, z: w.z })) {
        riders.push([id, driver, seat]);
        return publishSeats();
      }
    }
  }

  /* ---- sitting in another's car ---- */

  function seatOf(id) { return riders.find(function (r) { return r[0] === id; }); }

  function applySeats(list) {
    riders = list;
    var me = seatOf(lan().id);
    if (!me) leaving = false;
    if (me && riding === null && !leaving) {
      if (RC.player.state.mode !== 'foot' || !cars[me[1]]) return request(0);
      riding = me[1];
      mySeat = me[2];
      /* the car's own cabin, so his seat and the driver's have real anchors */
      if (RC.models && RC.models.cabinOccupants) RC.models.cabinOccupants.fit(cars[riding].mesh);
      /* or the camera takes his car for a thing in its way (camera.js) */
      cars[riding].mesh.userData.ownPlayer = true;
      RC.player.ride();
      RC.camera.setMode('chase');
      RC.camera.snap(view());
      var whose = 'Riding with ' + RC.lanNames.of(me[1]) + '. ';
      RC.hud.flash(whose + (RC.player.touch() ? 'Tap Exit to get out.' : 'Press F to get out.'));
    } else if (!me && riding !== null) stepOut();
  }

  /* the camera's carry through the door: root-frame points of a quadratic
   * from where the eye is, through the open door, to the seat (or back) */
  var carry = null;

  function carryPoint() {
    var k = Math.min(1, carry.t / carry.dur), e = k * k * (3 - 2 * k), u = 1 - e;
    var a = carry.from, b = carry.via, c = carry.to;
    return { x: u * u * a.x + 2 * u * e * b.x + e * e * c.x,
      y: u * u * a.y + 2 * u * e * b.y + e * e * c.y,
      z: u * u * a.z + 2 * u * e * b.z + e * e * c.z,
      yaw: (carry.fromYaw || 0) + ((carry.toYaw || 0) - (carry.fromYaw || 0)) * e };
  }

  /* start the carry; false when there is no door to carry through */
  function carryTo(mesh, seat, leaving, done) {
    var occ = RC.models && RC.models.cabinOccupants;
    if (!RC.models || !RC.models.vehicleAccess || !RC.lanPassengerCamera) return false;
    var eye = RC.lanPassengerCamera.eye(mesh, seat);
    var side = occ ? occ.side(seat) : (seat === 2 ? -1 : 1);
    var door = occ && occ.access && occ.access(mesh, seat) || RC.models.vehicleAccess.get(mesh, side);
    if (!eye || !door || door.missing) return false;
    var via = door.sill.clone();
    via.y += 1.05;                       /* mid-opening, in the car's frame */
    var from, to;
    if (leaving) {
      from = eye;
      var at = beside(mesh, seat);
      to = mesh.worldToLocal(new THREE.Vector3(at.x,
        RC.car.groundHeight(at.x, at.z) + 1.6, at.z));
    } else {
      from = mesh.worldToLocal(RC.camera.camera.position.clone());
      to = eye;
    }
    carry = { t: 0, dur: 0.9, from: from, via: via, to: to, done: done,
      fromYaw: leaving ? eye.yaw || 0 : 0, toYaw: leaving ? 0 : eye.yaw || 0 };
    return true;
  }

  function view() {
    var c = cars[riding], eye = carry ? carryPoint() : RC.lanPassengerCamera.eye(c.mesh, mySeat);
    return { pos: c.mesh.position, heading: c.mesh.rotation.y, speed: c.speed,
      bodyPitch: c.mesh.rotation.x, bodyRoll: c.mesh.rotation.z,
      eye: eye, eyeYaw: eye.yaw || 0 };
  }

  /* a passenger's camera key: behind the car, or from his own seat. It is
     his alone, and leaves his own car and saved choice as they are. Into the
     seat the eye is carried through the door instead of snapped */
  function toggleView() {
    /* on the way out through the door the key waits: the carry ends the ride */
    if (riding === null || carry && carry.done) return;
    var seated = RC.camera.getMode() !== 'cockpit';
    RC.camera.setMode(seated ? 'cockpit' : 'chase', true);
    if (seated) {
      RC.lanPassengerCamera.cabin(cars[riding].mesh, cars[riding].speed);
      if (!carryTo(cars[riding].mesh, mySeat, false)) RC.camera.snap(view());
    } else {
      carry = null;
      RC.camera.snap(view());
    }
  }

  function outside() {
    RC.lanPassengerCamera.cabin(null);
    RC.camera.setMode('chase', true);
  }

  /* outside the door of a seat: 1 front right, 2 rear left, 3 rear right */
  function doorOf(x, z, h, seat, other) {
    var side = (seat === 2 ? -1.7 : 1.7) * (other ? -1 : 1), back = seat === 1 ? -0.1 : 0.9;
    return { x: x + Math.cos(h) * side + Math.sin(h) * back,
      z: z - Math.sin(h) * side + Math.cos(h) * back };
  }

  /* by his own door, or across the car when a wall is there */
  function beside(mesh, seat) {
    var h = mesh.rotation.y, at = mesh.position, best = null;
    var occ = RC.models && RC.models.cabinOccupants;
    var side = occ ? occ.side(seat) : (seat === 2 ? -1 : 1);
    [false, true].forEach(function (other) {
      var door = occ && occ.access && occ.access(mesh, seat);
      if (!door && RC.models && RC.models.vehicleAccess) {
        door = RC.models.vehicleAccess.get(mesh, other ? -side : side);
      }
      var spot = door && !door.missing && door.approach
        ? (function () { var w = mesh.localToWorld(door.approach.clone()); return { x: w.x, z: w.z }; })()
        : doorOf(at.x, at.z, h, seat, other);
      var want = { x: spot.x, z: spot.z };
      RC.player.stopAtWalls({ x: at.x, z: at.z }, want);
      want.off = Math.hypot(want.x - spot.x, want.z - spot.z);
      if (!best || want.off < best.off - 0.3) best = want;
    });
    return best;
  }

  function stepOut(immediate) {
    var c = cars[riding];
    if (carry) immediate = true;         /* a carry in flight ends at once */
    /* in first person the eye is carried out through the door first */
    if (!immediate && c && RC.camera.getMode() === 'cockpit' &&
        carryTo(c.mesh, mySeat, true, function () { stepOut(true); })) {
      leaving = true;
      return;
    }
    carry = null;
    riding = null;
    outside();
    if (c) c.mesh.userData.ownPlayer = false;
    var at = c ? beside(c.mesh, mySeat) : RC.player.state.pos;
    /* not when the host has put him out already */
    leaving = !!seatOf(lan().id);
    RC.player.unride(at, c ? c.mesh.rotation.y : RC.player.state.heading);
    request(0);
  }

  function request(driver) {
    var p = RC.player.state.pos;
    if (host()) ask(1, driver, p.x, p.z);
    else lan().send('ride', [driver, cm(p.x), cm(p.z)]);
  }

  /* what the Enter button and key do about another's car, or null */
  function reach(pos) {
    if (!RC.lan || !lan().id || riding !== null) return null;
    for (var id in cars) {
      var c = cars[id], driver = Number(id);
      if (!c.row[6] || c.speed > 2 || c.burnt || TYPES[c.row[0]] === 'motorbike') continue;
      if (Math.hypot(pos.x - c.mesh.position.x, pos.z - c.mesh.position.z) > REACH) continue;
      if (riders.filter(function (r) { return r[1] === driver; }).length >= 3) {
        return { text: 'Full', run: function () { RC.hud.flash('That car is full'); } };
      }
      return { text: 'Ride', run: request.bind(null, driver) };
    }
    return null;
  }

  function leave() {
    if (riding === null || cars[riding] && cars[riding].speed > 2) return false;
    stepOut();
    return true;
  }

  /* ---- a car blown up ---- */

  /* charred and smoking, as its owner sees it (car.js) */
  function char(c) {
    c.burnt = RC.carFirefx.burnt(c.mesh);
    if (c.burnt) RC.core.scene.add(c.burnt.group);
    c.row = c.row.slice();
    c.row[6] = 0;
  }

  function explode(driver) {
    var c = cars[driver];
    var rode = riding === driver;
    var at = c && c.mesh.position.clone();
    if (rode) stepOut(true);
    if (c && !c.burnt) {
      var burst = RC.carFirefx.explode(c.mesh);
      if (burst && burst.group) { RC.core.scene.add(burst.group); c.burst = burst; }
      char(c);
      RC.audio.explosion(Math.hypot(at.x - RC.player.state.pos.x, at.z - RC.player.state.pos.z));
    }
    if (rode) RC.app.die(at || RC.player.state.pos);
  }

  function destroyed(driver) {
    /* for a friend who joins later */
    if (said[driver]) said[driver].burnt = true;
    lan().send('boom', driver);
    /* the blast first: whoever still sits there dies of it */
    if (driver !== 1) explode(driver);
    empty(driver);
    if (said[driver]) {
      said[driver].row = said[driver].row.slice();
      said[driver].row[6] = 0;
    }
  }

  /* ---- each frame ---- */

  function report(r) {
    if (host()) accept(1, r);
    else lan().send('car', r);
  }

  /* my own car: driven, or left standing */
  function update(dt) {
    if (!lan().id) return;
    var now = performance.now();
    for (var id in cars) {
      glide(cars[id], dt);
      RC.lanVehicleVisuals.update(cars[id], Number(id), dt, now);
      if (RC.lanTuning) RC.lanTuning.update(cars[id], dt);
    }
    var ps = RC.player.state, playing = RC.app.getState() === 'play';
    if (riding !== null) {
      if (carry) {
        carry.t += dt;
        if (carry.t >= carry.dur) {
          var finished = carry.done;
          carry = null;
          if (finished) finished();
        }
      }
      if (riding !== null) {
        var v = view();
        ps.pos.copy(v.pos);
        ps.heading = v.heading;
        if (RC.camera.getMode() === 'cockpit') RC.lanPassengerCamera.cabin(cars[riding].mesh, cars[riding].speed);
        if (playing) RC.camera.update(dt, v);
      }
    }
    if (RC.dealership && (told += dt) >= BOUGHT) { told = 0; tellBought(); }
    elapsed += dt;
    if (elapsed < PERIOD) return;
    elapsed = 0;
    if (playing && ps.mode === 'driving' && ps.car) {
      var mesh = ps.car.mesh || RC.car.mesh;
      mine = { mesh: mesh, pos: RC.car.state.pos.clone(), heading: RC.car.state.heading };
      latest = mesh;
      if (!boomed) report(row(mesh, mine.pos, mine.heading, true));
    } else if (mine && (ps.mode !== 'driving' || RC.app.getState() === 'dead' || RC.app.getState() === 'busted')) {
      if (!boomed) report(row(mine.mesh, mine.pos, mine.heading, false));
      mine = null;
      boomed = false;
    }
  }

  /* a guest's own car stands behind the host's, one place for each seat */
  function park() {
    var h = RC.car.state.heading, back = 16 + (lan().id - 2) * 7, p = RC.car.state.pos;
    RC.car.reset({ x: p.x + Math.sin(h) * back, y: p.y, z: p.z + Math.cos(h) * back }, h);
    mine = { mesh: RC.car.mesh, pos: RC.car.state.pos.clone(), heading: h };
  }

  /* friends' cars that stand here with nobody in them */
  function abandoned() {
    return Object.keys(cars).filter(function (id) {
      /* a player's own sedan is never cleared */
      return !cars[id].row[6] && TYPES[cars[id].row[0]] !== 'own' && !riders.some(function (r) { return r[1] === Number(id); });
    }).map(function (id) { return { driver: id, mesh: cars[id].mesh }; });
  }

  function retire(driver) {
    drop(driver);
    delete said[driver];
  }

  function clear() {
    Object.keys(cars).forEach(drop);
    Object.keys(bought).forEach(function (owner) { dropBought(owner); });
    bought = {};
    carry = null;
    if (riding !== null) {
      riding = null;
      outside();
      RC.player.unride(RC.player.state.pos, RC.player.state.heading);
    }
    said = {}; riders = []; mine = latest = null; boomed = false; leaving = false;
    seats = RC.lanVehicleSeats();
  }

  function whole(a, length) {
    return Array.isArray(a) && a.length === length && a.every(function (v) {
      return Number.isInteger(v) && Math.abs(v) <= 1e9;
    });
  }

  function validRow(r) {
    var tuned = Array.isArray(r) && r.length >= 20 && r.length <= 25;
    return whole(r, tuned ? r.length : 13) && (!tuned || !!RC.lanTuning && RC.lanTuning.valid(r.slice(13))) && r[0] >= 0 && r[0] < TYPES.length && r[1] >= 0 && r[1] < CODES &&
      Math.abs(r[2]) <= 150000 && Math.abs(r[4]) <= 150000 ? r : null;
  }

  /* A browser room has seats 1 to 4. A city numbers its players from 2, as
     many as it holds, and the cars of those who have left from 1000. */
  function highest() { return lan().dedicated ? lan().capacity + 1 : 4; }
  function player(d) { return Number.isInteger(d) && d >= 1 && d <= highest(); }
  function owner(d) {
    return player(d) || !!lan().dedicated && Number.isInteger(d) && d >= 1000 && d <= 1e9;
  }

  /* the cars somebody drives, mine too, for a friend's gun (combat.js) */
  function occupied() {
    var list = [], ps = RC.player.state;
    for (var id in cars) if (cars[id].row[6]) {
      list.push({ driver: Number(id), mesh: cars[id].mesh, vx: cars[id].vx, vz: cars[id].vz });
    }
    if (ps.mode === 'driving' && ps.car) list.push({ driver: lan().id, mesh: ps.car.mesh || RC.car.mesh });
    return list;
  }

  /* the friends' motorbikes, ridden or left (bikes.js) */
  function bikes() {
    var list = [];
    for (var id in cars) {
      var c = cars[id];
      if (TYPES[c.row[0]] === 'motorbike') {
        list.push({ driver: Number(id), mesh: c.mesh, driven: !!c.row[6], burnt: !!c.burnt });
      }
    }
    return list;
  }

  /* the standby ambulance, driven or left by a friend (standby-ambulance.js) */
  function standby() {
    var list = [];
    for (var id in cars) {
      var c = cars[id], r = c.row;
      if (r[7] !== STANDBY) continue;
      list.push({ driver: Number(id), mesh: c.mesh, driven: !!r[6], burnt: !!c.burnt,
        at: { x: r[2] / 100, z: r[4] / 100, h: r[5] / 1000 } });
    }
    return list;
  }

  /* the drawn cars, for their emergency lamps' light (emergency-lighting.js) */
  function meshes(fn) { for (var id in cars) fn(cars[id].mesh); }

  /* driven friends' cars and their current engine numbers, for other listeners */
  function engines(fn) {
    for (var id in cars) {
      var c = cars[id];
      if (!c.row[6] || c.burnt) continue;
      fn(c.mesh, RC.lanTuning && RC.lanTuning.read ? RC.lanTuning.read(c) : null, c);
    }
  }

  /* the friends' cars on the move, for who stands in their way (player.js) */
  function moving(fn) {
    for (var id in cars) {
      var c = cars[id];
      if (c.row[6] && c.speed) fn(c.mesh, { skid: { vx: c.vx, vz: c.vz } });
    }
  }

  /* the town's number of what that friend drives or last drove, or 0 */
  function netOf(seat) { return said[seat] && said[seat].row[7] || 0; }

  /* whose car that seat rides in, or null */
  function carOf(id) { var r = seatOf(id); return r ? r[1] : null; }

  /* the car that seat drives or rides in, as drawn here, or null */
  function meshOf(id) {
    var r = seatOf(id), driver = r ? r[1] : id;
    if (driver === lan().id) {
      var ps = RC.player.state;
      return r ? ps.car && ps.car.mesh || RC.car.mesh : null;
    }
    var c = cars[driver];
    return c && c.row[6] ? c.mesh : null;
  }

  /* where another player sits, to draw him there: { mesh, seat }, 0 the wheel */
  function sitting(id) {
    var r = seatOf(id), driver = r ? r[1] : id;
    var c = cars[driver], ps = RC.player.state;
    var mesh = driver === lan().id ? ps.mode === 'driving' && ps.car && (ps.car.mesh || RC.car.mesh) :
      c && c.row[6] && TYPES[c.row[0]] !== 'motorbike' && c.mesh;
    return mesh ? { mesh: mesh, seat: r ? r[2] : 0 } : null;
  }

  function init() {
    var net = lan();
    seats = RC.lanVehicleSeats();
    net.define('car', { valid: validRow });
    net.define('horn', { relay: true, valid: function (d) { return whole(d, 2) ? d : null; } });
    net.on('horn', function (d) { RC.audio.farHorn(d[0] / 10, d[1] / 10); });
    net.define('drive', { valid: function (d) {
      return Array.isArray(d) && owner(d[0]) && validRow(d.slice(1)) ? d : null;
    } });
    net.define('fix', { valid: function (d) { return whole(d, 3) ? d : null; } });
    net.define('ride', { valid: function (d) {
      return whole(d, 3) && (d[0] === 0 || player(d[0])) ? d : null;
    } });
    net.define('seats', { valid: function (d) {
      return Array.isArray(d) && d.length < highest() && d.every(function (r) {
        return whole(r, 3) && player(r[0]) && player(r[1]);
      }) ? d : null;
    } });
    net.define('bought', { relay: true, valid: function (d) {
      return Array.isArray(d) && d.length <= 7 && d.every(function (r) {
        var tuned = Array.isArray(r) && (r.length === 10 || r.length === 12 || r.length === 13);
        return whole(r, tuned ? r.length : 8) && (!tuned || Math.abs(r[8]) <= 80 && Math.abs(r[9]) <= 80) &&
          (r.length < 12 || Math.abs(r[10]) <= 500 && Math.abs(r[11]) <= 500) &&
          (r.length < 13 || r[12] >= 0 && r[12] <= 1619) && r[0] >= 0 && r[0] < 7 && r[1] >= 0 && r[1] < TYPES.length &&
          r[2] >= 0 && r[2] < CODES && Math.abs(r[3]) <= 150000 && Math.abs(r[5]) <= 150000;
      }) ? d : null;
    } });
    net.on('bought', function (rows, from) { if (from !== net.id && RC.dealership) showBought(from, rows); });
    net.define('boom', { valid: function (d) { return player(d) ? d : null; } });
    net.on('car', function (r, from) { if (host()) accept(from, r); });
    net.on('drive', function (d, from) {
      if (!host() && from === 1 && d[0] !== net.id) show(d[0], d.slice(1));
    });
    net.on('fix', function (d, from) {
      if (!host() && from === 1 && RC.player.state.mode === 'driving') {
        RC.car.reset({ x: d[0] / 100, y: RC.car.state.pos.y, z: d[1] / 100 }, d[2] / 1000);
      }
    });
    net.on('ride', function (d, from) { if (host()) ask(from, d[0], d[1] / 100, d[2] / 100); });
    net.on('seats', function (list, from) { if (!host() && from === 1) applySeats(list); });
    /* it blew up before this friend came: the wreck, without the blast */
    net.define('wreck', { valid: function (d) { return owner(d) ? d : null; } });
    net.on('wreck', function (driver, from) {
      var c = cars[driver];
      if (!host() && from === 1 && c && !c.burnt) char(c);
    });
    net.on('boom', function (driver, from) {
      if (host()) {
        /* a guest speaks of his own car only */
        if (said[from] && said[from].row[6]) destroyed(from);
      } else if (from === 1 && driver !== net.id) explode(driver);
    });
    net.on('join', function (id) {
      Object.keys(said).forEach(function (driver) {
        var row = said[driver].row;
        /* a motorbike somebody got off is told by bikes.js, where it stands now */
        if ((TYPES[row[0]] === 'motorbike' || row[7] === STANDBY) && !row[6]) return;
        net.send('drive', [Number(driver)].concat(said[driver].row), id);
        if (said[driver].burnt) net.send('wreck', Number(driver), id);
      });
      net.send('seats', riders, id);
    });
    net.on('welcome', clear);
    net.on('end', clear);
    net.on('leave', function (id) {
      drop(id);
      dropBought(id);
      if (!host()) { delete said[id]; return; }
      empty(id);
      delete said[id];
      if (seats.release(id)) {
        riders = riders.filter(function (r) { return r[0] !== id; });
        publishSeats();
      }
    });
    window.addEventListener('rc:vehicle-destroyed', function (e) {
      var ps = RC.player.state;
      if (!net.id || boomed || ps.mode !== 'driving' || !ps.car ||
          e.detail.mesh !== (ps.car.mesh || RC.car.mesh)) return;
      boomed = true;
      if (host()) destroyed(1);
      else net.send('boom', net.id);
    });
  }

  return { netOf: netOf, startedAgain: startedAgain, init: init, update: update, park: park, reach: reach, leave: leave,
    occupied: occupied, moving: moving, carOf: carOf, meshOf: meshOf, meshes: meshes, engines: engines, sitting: sitting,
    TYPES: TYPES, bikes: bikes, driven: driven, standby: standby, forget: drop, abandoned: abandoned, retire: retire,
    sizeOf: sizeOf,
    last: function () { return latest; },
    get riding() { return riding; },
    /* the car a passenger sits in, for what he hears (tuning.js) */
    ridden: function () { return riding === null ? null : cars[riding] || null; },
    toggleView: toggleView,
    /* what the dials and the map show a passenger */
    dials: function (own) {
      return riding === null ? own : Object.assign({}, own, view());
    } };
})();
