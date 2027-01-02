/* Real Car — taxi fares: somebody at the kerb wants a ride.
 *
 * While he drives a car with a free seat, now and then one of the people on
 * the pavement ahead raises an arm. No beacon or notice points at them: he
 * sees the wave, stops beside them and takes them along with the interact
 * key — they walk to the right-hand door, get in, and from that acceptance
 * the satnav leads to their destination (js/mission-guide.js). There they
 * get out, pay once and walk on.
 *
 * The fare grows with the distance by road. Hard braking, fast bends and
 * above all crashes make it smaller, down to half; a smooth ride earns a tip.
 * When it gets too bad, or the police join in, the passenger wants out and
 * does not pay. The interact key ends the ride early at a standstill.
 *
 * Self-registers with RC.jobs; RC.taxi.state is there to look at. */
window.RC = window.RC || {};
RC.taxi = (function () {
  'use strict';

  var FIRST = 12, PAUSE = 30;            /* s before the first offer, between two */
  var NEAR = 45, FAR = 190, LOST = 230;  /* m from him to the one who waits */
  var KERB = 12;                        /* m to his right at most: his side of the street */
  var CLOSE = 60;                       /* m from the goal, where he only needs to stop better */
  var AHEAD = 5;                         /* m */
  var REACH = 11;                       /* m, near enough to get in */
  var STOPPED = 5 / 3.6;                 /* m/s */
  var ARRIVE = 14;                       /* m from the end of the road */
  var MIN_TRIP = 250, MAX_TRIP = 1500;   /* m by road */
  var GENTLE = 6.5;                      /* m/s^2 a passenger does not mind */
  /* Places without a story mission, and homes. */
  var PLACES = ['garage', 'dealership', 'clinic', 'airport', 'blueHouse'];
  var NAMES = ['Robin', 'Alex', 'Sam', 'Kim', 'Jo', 'Charlie', 'Noor', 'Max', 'Eli', 'Sasha'];

  /* phase: 'none', 'offer', 'boarding', 'riding', 'leaving' */
  var state = { phase: 'none', person: null, name: '', place: null, fare: 0, comfort: 1 };
  var wait = FIRST, trips = 0, look = null, t = 0;
  var carMesh = null, health = 0, last = null, warned = 0, empty = 0, standing = 0;
  var stood = null;                      /* where the passenger waits in an empty car */
  var arrived = false;                   /* there, and the city has yet to pay */
  var door = null, moved = false, api;

  function sound(name) {
    try { if (RC.synth && RC.synth[name]) RC.synth[name](); } catch (e) { /* never blocks */ }
  }

  function mesh() { return RC.player.state.car && RC.player.state.car.mesh; }
  function driving() { return RC.player.state.mode === 'driving'; }
  function pace() { return Math.max(Math.abs(RC.car.state.speed), RC.car.state.groundSpeed || 0); }

  function carFits() {
    var car = RC.player.state.car, m = mesh();
    if (!m) return false;
    var model = car.entry && car.entry.model || '';
    return RC.missionRules.taxiFits(m.name) && RC.missionRules.taxiFits(model) &&
      RC.car.health.state(m) === 'ok';
  }

  /* beside the front door on the right, or another spot by the car */
  function beside(right, ahead) {
    var c = stood || RC.car.state, at = c.pos, s = Math.sin(c.heading), k = Math.cos(c.heading);
    return { x: at.x + k * right - s * ahead, z: at.z - s * right - k * ahead };
  }

  function halfSize() {
    var m = carMesh || mesh(), size = m && m.userData.size;
    return { x: (size ? size.x : 1.85) / 2, z: (size ? size.z : 4.5) / 2 };
  }

  /* where a right front door is, one step out */
  function atDoor() { return beside(halfSize().x + 0.55, 0.25); }

  /* The way to it: from the left side, round the back. */
  function wayToDoor(from) {
    var c = RC.car.state, half = halfSize();
    var right = (from.x - c.pos.x) * Math.cos(c.heading) - (from.z - c.pos.z) * Math.sin(c.heading);
    var ahead = -(from.x - c.pos.x) * Math.sin(c.heading) - (from.z - c.pos.z) * Math.cos(c.heading);
    var way = [];
    if (right < half.x) {
      var end = ahead > half.z ? half.z + 0.7 : -half.z - 0.7;
      if (Math.abs(ahead) < half.z) way.push(beside(-half.x - 0.7, end));
      way.push(beside(half.x + 0.7, end));
    }
    way.push(atDoor());
    return way;
  }

  /* The own car's door swings; other cars are one piece. */
  function swingDoor(open) {
    if (open) {
      var d = carMesh === RC.car.mesh && RC.car.mesh.getObjectByName('doorRight');
      door = d && d.visible && Math.abs(d.rotation.y) < 0.01 ? { pivot: d, at: 0, to: 0.95 } : null;
      sound('doorOpen');
    } else {
      if (door) door.to = 0;
      sound('doorClose');
    }
  }

  function moveDoor(dt) {
    if (!door) return;
    var step = 2.4 * dt;
    door.at += Math.max(-step, Math.min(step, door.to - door.at));
    door.pivot.rotation.y = door.at;
    if (!door.to && door.at < 0.001) { door.pivot.rotation.y = 0; door = null; }
  }

  /* ---- the offer ---- */

  function choosePlace(from) {
    var list = RC.minimap3d.destinations().filter(function (d) {
      return d.kind === 'home' || PLACES.indexOf(d.id) >= 0;
    });
    for (var i = 0; i < list.length; i++) {
      var place = list[(trips * 5 + i * 4 + Math.floor(Math.random() * list.length)) % list.length];
      var route = RC.satnav.route(from, place.id);
      if (route.ok && route.length >= MIN_TRIP && route.length <= MAX_TRIP) {
        return { id: place.id, x: place.approach.x, z: place.approach.z, door: place, length: route.length,
          name: 'the ' + place.name.charAt(0).toLowerCase() + place.name.slice(1) };
      }
    }
    return null;
  }

  function offer() {
    var c = RC.car.state, fx = -Math.sin(c.heading), fz = -Math.cos(c.heading);
    var person = RC.pedestrians.hail(function (x, z) {
      var dx = x - c.pos.x, dz = z - c.pos.z, d = Math.hypot(dx, dz);
      var right = dz * fx - dx * fz;
      /* ahead at his own kerb, and away from places where a story mission starts */
      return d > NEAR && d < FAR && dx * fx + dz * fz > d * 0.88 && right > 0 && right < KERB &&
        ['shop', 'station', 'hospital'].every(function (id) {
          var p = RC.data.pois[id];
          return Math.hypot(p.x - x, p.z - z) > 30;
        }) && RC.world.nearestRoad({ x: x, z: z }).dist < 12;
    });
    if (!person) { wait = 0.5; return; }
    var place = choosePlace({ x: person.x, z: person.z });
    if (!place) { RC.pedestrians.release(person); wait = 10; return; }
    state.phase = 'offer';
    state.stepped = false;
    state.person = person;
    state.name = NAMES[trips++ % NAMES.length];
    state.place = place;
    state.fare = RC.missionRules.taxiFare(place.length);
  }

  function gap() {
    return Math.hypot(state.person.x - RC.car.state.pos.x, state.person.z - RC.car.state.pos.z);
  }

  /* Beside the car, a phone's buttons would cover whoever waits: once he
     has stopped there, they walk on a little ahead of the car. */
  function stepUp() {
    if (state.stepped || pace() >= STOPPED || gap() > REACH) return;
    var c = RC.car.state, dx = state.person.x - c.pos.x, dz = state.person.z - c.pos.z;
    var right = dx * Math.cos(c.heading) - dz * Math.sin(c.heading);
    var ahead = -dx * Math.sin(c.heading) - dz * Math.cos(c.heading);
    if (right < halfSize().x + 0.8 || ahead > AHEAD - 1) return;
    state.stepped = true;
    RC.pedestrians.walkTo(state.person, [beside(right, AHEAD)], true);
  }

  /* ---- the ride ---- */

  function payout() { return RC.missionRules.taxiPay(state.fare, state.comfort); }

  function accept() {
    var place = state.place;
    RC.lanMissions.claim(['take',
      ['taxi', [place.x, place.z], Math.round(place.length), state.name, place.name]]);
    state.phase = 'boarding';
    state.comfort = 1;
    warned = t = 0;
    carMesh = mesh();
    RC.pedestrians.walkTo(state.person, wayToDoor(state.person));
    start();
  }

  function start() {
    RC.jobs.start(api, {
      objective: function () {
        return state.phase === 'boarding' ? 'Wait for ' + state.name + ' to get in' :
          state.phase === 'riding' ? 'Take ' + state.name + ' to ' + state.place.name + ' \u00b7 fare $' +
            Math.round(state.fare * (0.5 + 0.5 * state.comfort)) : '';
      },
      target: function () { return state.phase === 'riding' ? state.place : null; }
    });
  }

  function seated() {
    look = RC.pedestrians.board(state.person);
    state.person = null;
    swingDoor(false);
    aboard();
  }

  /* the passenger is aboard */
  function aboard() {
    state.phase = 'riding';
    arrived = false;
    health = RC.car.health.of(carMesh);
    last = stood = null;
    feel(0);
    empty = standing = 0;
    moved = false;
  }

  /* No ride and no offer any more. The passenger inside gets out. */
  function over(text, finished) {
    var ride = state.phase === 'riding';
    if (!finished && state.phase !== 'offer') RC.lanMissions.claim(['drop']);
    if (ride) {
      var c = stood || RC.car.state, spot = atDoor();
      swingDoor(true);
      state.person = RC.pedestrians.alight(look, spot.x, spot.z, c.heading - Math.PI / 2);
      t = 0;
      state.phase = 'leaving';
    } else {
      if (state.person) RC.pedestrians.release(state.person);
      if (door) swingDoor(false);
      state.person = null;
      state.phase = 'none';
    }
    wait = PAUSE;
    stood = null;
    arrived = false;
    RC.jobs.finish(api);
    if (text) RC.jobs.say(text);
  }

  function arrive() {
    if (RC.lanMissions.shared()) {      /* the city pays, and then says so */
      arrived = true;
      return;
    }
    var sum = payout();
    RC.save.addWallet(sum);
    thank(sum);
  }

  function thank(pay) {
    var tip = state.comfort > RC.missionRules.SMOOTH;
    var name = state.name;
    over('', true);
    RC.jobs.say('+$' + pay + (tip ? ', with a tip. ' : '. ') + (tip ? name + ' liked the ride' :
      state.comfort > 0.5 ? name + ' has had smoother rides' : name + ' is glad to be out of here'));
  }

  function feel(dt) {
    var c = RC.car.state, v = Math.abs(c.speed), now = RC.car.health.of(carMesh);
    var loss = Math.max(0, health - now) * 0.02;
    health = now;
    if (last && dt > 0) {
      var turn = Math.atan2(Math.sin(c.heading - last.heading), Math.cos(c.heading - last.heading));
      var force = Math.hypot((v - last.v) / dt, v * turn / dt);
      /* a crash counts through the damage */
      if (!loss) loss = Math.max(0, Math.min(force, 14) - GENTLE) * 0.012 * dt;
    }
    last = { v: v, heading: c.heading, pos: { x: c.pos.x, z: c.pos.z } };
    if (RC.police.state.wanted > 0) loss += 0.03 * dt;
    state.comfort = Math.max(0, state.comfort - loss);
    var level = state.comfort < 0.35 ? 2 : state.comfort < 0.7 ? 1 : 0;
    if (level > warned) {
      warned = level;
      RC.jobs.say(state.name + (level === 1 ? ': \u201cEasy, please!\u201d' : ': \u201cYou\u2019ll get us killed!\u201d'));
    }
  }

  function ride(dt) {
    if (RC.car.health.state(carMesh) !== 'ok') return over(state.name + ' runs from the burning car');
    if (!driving() || mesh() !== carMesh) {
      if (!empty) {
        stood = { pos: last.pos, heading: last.heading };
        RC.jobs.say(state.name + ': \u201cAre you coming back?\u201d');
      }
      empty += dt;
      if (empty > RC.missionRules.WAITS || (driving() && mesh() !== carMesh)) over(state.name + ' did not want to wait');
      return;
    }
    empty = 0;
    stood = null;
    if (arrived) return;
    feel(dt);
    var stopped = pace() < STOPPED;
    if (!stopped) moved = true;
    standing = stopped ? standing + dt : 0;
    if (standing < 0.4) return;
    var c = RC.car.state.pos;
    if (Math.hypot(c.x - state.place.x, c.z - state.place.z) < ARRIVE) arrive();
    else if (!state.comfort) over(state.name + ' got out without paying');
  }

  /* ---- for RC.jobs ---- */

  api = {
    name: 'taxi',
    state: state,
    errand: function () {
      var riding = state.phase === 'riding';
      return { comfort: state.comfort, working: state.phase === 'boarding' && standing > 0 || arrived,
        level: arrived ? 2 : riding ? 1 : 0 };
    },
    restore: function (job) {
      /* who was still on the pavement has walked on */
      if (!job.phase) { RC.lanMissions.claim(['drop']); return false; }
      if (!driving() || !carFits()) return false;
      carMesh = mesh();
      state.name = job.name;
      state.place = { x: job.goal.x, z: job.goal.z, name: job.place };
      state.fare = job.fare;
      state.comfort = job.comfort;
      look = trips++;
      warned = 0;
      start();
      aboard();
      return true;
    },
    paid: thank,
    update: function (dt, free) {
      t += dt;
      moveDoor(dt);
      if (state.phase === 'none') {
        if (free && carFits()) {
          wait -= dt;
          if (wait <= 0) offer();
        }
      } else if (state.phase === 'offer') {
        if (!free || !carFits() || !RC.pedestrians.waiting(state.person) || gap() > LOST) return over();
        stepUp();
      } else if (state.phase === 'boarding') {
        if (!RC.pedestrians.waiting(state.person)) return over(state.name + ' changed plans');
        if (!driving() || pace() > 2 * STOPPED || gap() > REACH * 2) return over(state.name + ': \u201cHey! I wanted a ride!\u201d');
        if (!RC.pedestrians.there(state.person)) {
          if (t > 20) over();
          else { standing = 0; }
          return;
        }
        if (!standing) swingDoor(true);
        standing += dt;
        if (standing > 0.7) seated();
      } else if (state.phase === 'riding') ride(dt);
      else if (t > 0.9) {               /* out: shut the door, walk on */
        if (door) swingDoor(false); else sound('doorClose');
        if (state.person) RC.pedestrians.release(state.person);
        state.person = null;
        state.phase = 'none';
      }
    },
    pickup: function () {
      var p = state.phase === 'offer' && state.person;
      return p ? { x: p.x, z: p.z, name: state.name } : null;
    },
    prompt: function () {
      if (state.phase === 'offer' && gap() < REACH * 2) {
        if (pace() >= STOPPED || gap() > REACH) return { text: 'Stop beside ' + state.name + ' to give a ride' };
        return { button: 'Pick up', text: 'take ' + state.name + ' to ' + state.place.name + ', $' + state.fare };
      }
      if (state.phase === 'riding' && driving() && moved && standing > 2 && state.comfort > 0) {
        var c = RC.car.state.pos;
        if (Math.hypot(c.x - state.place.x, c.z - state.place.z) < CLOSE) return { text: 'Stop at the green light' };
        return { button: 'End ride', text: 'end the ride without pay', quiet: true };
      }
      if (state.phase === 'riding' && !state.comfort) return { text: state.name + ': \u201cStop! Let me out!\u201d' };
      return null;
    },
    press: function () {
      if (state.phase === 'offer') accept();
      else if (state.phase === 'riding') over('Ride ended. ' + state.name + ' walks');
    },
    end: function (why) {
      if (why === 'reset') {        /* a new round: the street is new as well */
        if (door) { door.pivot.rotation.y = 0; door = null; }
        state.phase = 'none';
        state.person = null;
        arrived = false;
        RC.jobs.finish(api);
        wait = FIRST;
      } else if (state.phase !== 'none' && state.phase !== 'leaving') {
        over(state.phase === 'riding' ? state.name + ' got out' : '');
      }
    }
  };
  RC.jobs.add(api);
  return api;
})();
