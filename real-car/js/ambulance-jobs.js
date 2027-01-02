/* Real Car — ambulance calls: somebody needs to get to the hospital.
 *
 * While he drives an ambulance, a call comes in with a Take call prompt.
 * Nothing points at it before he takes it: the interact key accepts, and
 * from that acceptance the satnav leads to the patient (js/mission-guide.js).
 * He pulls up beside or just past them. The two paramedics lift the patient
 * onto the cot and load it; he drives to the hospital, where they wheel the
 * patient to the entrance. It pays once, more for a longer way and most for
 * a smooth ride. The interact key ends a call at a standstill.
 *
 * Self-registers with RC.jobs; RC.ambulanceJobs.state is there to look at. */
window.RC = window.RC || {};
RC.ambulanceJobs = (function () {
  'use strict';

  var FIRST = 4, PAUSE = 20;             /* s before the first call, between two */
  var NEAR = 120, FAR = 1400;            /* m by road to the patient */
  var BEHIND = 4.4;                      /* m, cot behind the stop */
  var STOPPED = 1.5 / 3.6, ROLLED = 1.5; /* m/s */
  var DOOR_REACH = 30;                   /* m from the entrance */
  var BAY = 9;                           /* m out from the entrance to aim for */
  var ROOM = 3.5;                        /* m behind the bumper for doors and cot */
  var LIFT = 3, LOAD = 3.5;              /* s */
  var GENTLE = 6;                        /* m/s^2 a patient does not mind */

  /* phase: 'none', 'offer', 'going', 'lift', 'toDoors', 'load', 'carrying',
     'unload', 'wheel', 'paying' */
  var state = { phase: 'none', call: null, fare: 0, comfort: 1 };
  var wait = FIRST, t = 0, standing = 0, empty = 0, last = null, health = 0, warned = 0;
  var amb = null, cot = null, crew = null, way = [], metres = 0, lastId = '', api;

  function car() { return RC.player.state.car && RC.player.state.car.mesh; }
  function driving() { return RC.player.state.mode === 'driving'; }
  function pace() { return Math.max(Math.abs(RC.car.state.speed), RC.car.state.groundSpeed || 0); }

  function inAmbulance() {
    var c = RC.player.state.car, m = car();
    if (!driving() || !m || RC.car.health.state(m) !== 'ok') return false;
    return /^ambulance/.test(m.name) || /^ambulance/.test((c.entry && c.entry.model) || '');
  }

  function hospital() {
    var tent = RC.triageTent && RC.triageTent.door;
    if (tent) return tent;
    return RC.minimap3d.destinations().filter(function (d) { return d.id === 'hospital'; })[0];
  }

  /* which way the entrance faces: away from the middle of the building */
  function outward(door) {
    if (door.half) return { x: 0, z: 1 };    /* the tent opens to the street */
    var b = RC.data.pois.hospital.building;
    var x = door.x - b.x, z = door.z - b.z, far = Math.hypot(x, z) || 1;
    return { x: x / far, z: z / far };
  }

  function bay() {
    var door = hospital(), n = outward(door);
    return { x: door.x + n.x * BAY, z: door.z + n.z * BAY };
  }

  function atDoor() {
    var door = hospital(), c = RC.car.state.pos;
    return Math.hypot(c.x - door.x, c.z - door.z) < DOOR_REACH;
  }

  /* false where the rear doors or the cot would be in the hospital wall */
  function roomBehind() {
    var door = hospital(), n = outward(door), rear = amb.userData.size.z / 2;
    var half = RC.data.pois.hospital.building;
    var wide = door.half ? door.half + 1 : Math.abs((door.x - half.x) * n.x + (door.z - half.z) * n.z) + 6;
    return [-1.1, 1.1].every(function (x) {
      return [rear, rear + ROOM].every(function (z) {
        var p = around(x, z), dx = p.x - door.x, dz = p.z - door.z;
        return dx * n.x + dz * n.z > 0.1 || Math.abs(dz * n.x - dx * n.z) > wide;
      });
    });
  }

  /* ---- the crew and the cot ---- */

  function bringCrew() {
    cot = RC.models.patientStretcher.create(Math.floor(Math.random() * 4));
    crew = RC.models.ambulanceCrew.create(cot);
    RC.core.scene.add(cot.root, crew.root);
  }

  function sendCrewAway() {
    if (crew) crew.dispose();
    if (cot) cot.dispose();
    crew = cot = null;
  }

  /* the patient waits on the road behind where the ambulance is to stop */
  function layPatient(call) {
    bringCrew();
    var x = call.stop.x + Math.sin(call.heading) * BEHIND;
    var z = call.stop.z + Math.cos(call.heading) * BEHIND;
    cot.root.position.set(x, RC.car.groundHeight(x, z), z);
    cot.root.rotation.y = call.heading;
    crew.transfer(0);
  }

  /* a point in the ambulance's own frame, on the ground */
  function around(x, z) {
    amb.updateMatrixWorld(true);
    var p = amb.localToWorld(new THREE.Vector3(x, 0, z));
    return { x: p.x, z: p.z };
  }

  /* While they work behind the ambulance, the chase camera would have it in
     the way: look on from the side instead, for as long as he stands. */
  var watching = false, view = null;

  /* The kerb side first; another one where a tree or a wall is in the way. */
  function chooseView() {
    var meshes = [], at = cot.root.position, rear = amb.userData.size.z / 2;
    RC.core.scene.traverseVisible(function (o) {
      if (!o.isMesh) return;
      for (var p = o; p; p = p.parent) if (p === cot.root || p === crew.root || p === amb) return;
      meshes.push(o);
    });
    var ray = new THREE.Raycaster();
    /* the last two look from beside it: at the hospital the wall may be
       close behind */
    var spots = [[5.5, rear + 4.5], [-5.5, rear + 4.5], [3, rear + 6.5], [-3, rear + 6.5],
      [7.5, rear], [-7.5, rear]];
    var clear = spots.filter(function (spot) {
      var p = around(spot[0], spot[1]), from = new THREE.Vector3(p.x, at.y + 2.8, p.z);
      return [around(0, rear + 0.2), around(0, rear + 2.2), at].every(function (to) {
        var way = new THREE.Vector3(to.x, at.y + 1, to.z).sub(from), far = way.length();
        /* from him to the camera and back: leaves face either way */
        ray.set(from, way.divideScalar(far));
        ray.far = far - 0.3;
        if (ray.intersectObjects(meshes, false).length) return false;
        ray.set(from.clone().addScaledVector(way, ray.far), way.clone().negate());
        return !ray.intersectObjects(meshes, false).length;
      });
    });
    return clear[0] || spots[0];
  }

  function watch() {
    var on = !!crew && driving() && pace() < ROLLED &&
      /^(lift|toDoors|load|unload|wheel)$/.test(state.phase);
    if (!on) {
      if (watching && driving()) RC.camera.snap(RC.car.state);
      watching = false;
      return;
    }
    /* chosen once for the pickup and once for the hospital */
    var place = /^(unload|wheel)$/.test(state.phase) ? 'hospital' : 'pickup';
    if (!watching || view.place !== place) view = { place: place, spot: chooseView() };
    watching = true;
    var from = around(view.spot[0], view.spot[1]), at = cot.root.position;
    var camera = RC.camera.camera;
    camera.position.set(from.x, at.y + 2.8, from.z);
    camera.lookAt(at.x, at.y + 0.8, at.z);
  }

  /* While they work on the patient the brake stays on: a touch of the pedal
     must not move the ambulance away from under the cot. */
  var parked = null;
  function hold() {
    if (!driving() || car() !== amb) { parked = null; return; }
    var c = RC.car.state;
    if (!parked) parked = { x: c.pos.x, z: c.pos.z, heading: c.heading };
    c.pos.x = parked.x;
    c.pos.z = parked.z;
    c.heading = parked.heading;
    c.speed = c.groundSpeed = 0;
  }

  function roll(dt) {
    if (way.length && crew.wheelTo(way[0].x, way[0].z, dt)) way.shift();
    return !way.length;
  }

  /* ---- where to stop ---- */

  /* null when the paramedics can work from here, else what he should do */
  function pulledUp() {
    var c = RC.car.state, call = state.call, h = call.heading;
    var dx = c.pos.x - call.stop.x, dz = c.pos.z - call.stop.z;
    var along = -dx * Math.sin(h) - dz * Math.cos(h);
    var side = dx * Math.cos(h) - dz * Math.sin(h);
    var turned = Math.abs(Math.atan2(Math.sin(c.heading - h), Math.cos(c.heading - h)));
    if (Math.hypot(dx, dz) > 30) return '';
    if (turned > 0.55) return 'Turn round: stop with the patient behind you';
    if (along < -0.5) return 'Pull forward, past the patient';
    if (along > 7 || Math.abs(side) > 4.5) return 'Back up closer to the patient';
    return null;
  }

  /* ---- the call ---- */

  function choose() {
    var list = RC.data.ambulanceCalls, from = RC.car.state.pos;
    var start = Math.floor(Math.random() * list.length);
    for (var i = 0; i < list.length; i++) {
      var call = list[(start + i) % list.length];
      if (call.id === lastId) continue;
      var route = RC.satnav.route(from, call.stop);
      var back = RC.satnav.route(call.stop, 'hospital');
      if (route.ok && back.ok && route.length >= NEAR && route.length <= FAR) {
        metres = back.length;
        return call;
      }
    }
    return null;
  }

  function offer() {
    var call = choose();
    if (!call) { wait = 3; return; }
    state.phase = 'offer';
    state.call = call;
    state.fare = RC.missionRules.ambulanceFare(metres);
  }

  function accept() {
    RC.lanMissions.claim(['take', ['ambulance', state.call.id, metres]]);
    begin();
    layPatient(state.call);
  }

  function begin() {
    state.phase = 'going';
    state.comfort = 1;
    warned = empty = standing = 0;
    lastId = state.call.id;
    amb = car();
    RC.jobs.start(api, {
      objective: function () {
        var p = state.phase;
        return p === 'going' ? 'Patient down on ' + state.call.place + ': pull up just past them' :
          p === 'lift' || p === 'toDoors' || p === 'load' ? 'Brake held until the paramedics have loaded the patient' :
          p === 'carrying' ? 'Drive the patient to the ' +
            (hospital().half ? 'tent outside the ruined hospital' : 'hospital') + ', gently \u00b7 $' + state.fare :
          p === 'unload' ? 'Brake held until the patient is unloaded' :
          'Wait while the patient is taken in';
      },
      target: function () {
        if (state.phase === 'going') return { x: state.call.stop.x, z: state.call.stop.z, name: 'Patient' };
        if (state.phase !== 'carrying') return null;
        var door = bay();
        return { x: door.x, z: door.z, name: hospital().half ? 'Triage tent' : 'Hospital' };
      }
    });
  }

  /* the patient is aboard */
  function carry() {
    sendCrewAway();
    state.phase = 'carrying';
    health = RC.car.health.of(amb);
    last = null;
  }

  function over(text, finished) {
    if (!finished && state.phase !== 'offer') RC.lanMissions.claim(['drop']);
    sendCrewAway();
    state.phase = 'none';
    parked = null;
    watch();
    state.call = amb = last = null;
    way = [];
    wait = PAUSE;
    RC.jobs.finish(api);
    if (text) RC.jobs.say(text);
  }

  function pay() {
    if (RC.lanMissions.shared()) {      /* the city pays, and then says so */
      state.phase = 'paying';
      return;
    }
    var sum = RC.missionRules.ambulancePay(state.fare, state.comfort);
    RC.save.addWallet(sum);
    thank(sum);
  }

  function thank(sum) {
    var smooth = state.comfort > RC.missionRules.SMOOTH;
    over('', true);
    RC.jobs.say('+$' + sum + (smooth ? '. A smooth ride: the patient is doing well' :
      state.comfort > 0.5 ? '. The patient is in safe hands' : '. That was a rough ride for the patient'));
  }

  function feel(dt) {
    var c = RC.car.state, v = Math.abs(c.speed), now = RC.car.health.of(amb);
    var loss = Math.max(0, health - now) * 0.02;
    health = now;
    if (last && dt > 0) {
      var turn = Math.atan2(Math.sin(c.heading - last.heading), Math.cos(c.heading - last.heading));
      var force = Math.hypot((v - last.v) / dt, v * turn / dt);
      if (!loss) loss = Math.max(0, Math.min(force, 14) - GENTLE) * 0.012 * dt;
    }
    last = { v: v, heading: c.heading };
    state.comfort = Math.max(0, state.comfort - loss);
    var level = state.comfort < 0.35 ? 2 : state.comfort < 0.7 ? 1 : 0;
    if (level > warned) {
      warned = level;
      RC.jobs.say(level === 1 ? 'Paramedic: \u201cSteady, we\u2019re working back here!\u201d' :
        'Paramedic: \u201cSlow down, you\u2019re hurting them!\u201d');
    }
  }

  /* he is in his ambulance, or may still come back to it */
  function keeps(dt) {
    if (RC.car.health.state(amb) !== 'ok') { over('The ambulance is wrecked. Another crew takes the call'); return false; }
    if (driving() && car() !== amb) { over('You left the call. Another crew takes it'); return false; }
    empty = driving() ? 0 : empty + dt;
    if (empty > RC.missionRules.AWAY) { over('Another crew takes the call'); return false; }
    return true;
  }

  function job(dt) {
    var p = state.phase;
    if (!keeps(dt)) return;
    standing = driving() && pace() < STOPPED ? standing + dt : 0;
    if (!/^(lift|toDoors|load|unload)$/.test(p)) parked = null;
    if (p === 'going') {
      if (standing > 0.6 && pulledUp() === null) { state.phase = 'lift'; t = 0; }
    } else if (p === 'lift' || p === 'toDoors' || p === 'load' || p === 'unload') {
      hold();
      if (p === 'lift') {
        t += dt / LIFT;
        crew.transfer(Math.min(1, t));
        if (t >= 1.2) {
          var rear = amb.userData.size.z / 2 + 1.25;
          way = [around(0, rear + 1.5), around(0, rear)];
          var at = cot.root.position;
          if (Math.hypot(at.x - way[1].x, at.z - way[1].z) < 0.8) way.shift();
          state.phase = 'toDoors';
        }
      } else if (p === 'toDoors') {
        if (roll(dt) && crew.ready && pace() < STOPPED) { crew.dock(amb); t = 0; state.phase = 'load'; }
      } else if (p === 'load') {
        t += dt / LOAD;
        crew.load(Math.min(1, t));
        if (t >= 1.1) carry();
      } else {
        t += dt / LOAD;
        crew.handover(Math.min(1, t));
        if (t >= 1.1) wheelIn();
      }
    } else if (p === 'carrying') {
      if (!driving()) { last = null; return; }
      feel(dt);
      if (standing > 0.6 && atDoor() && roomBehind()) {
            bringCrew();
        crew.dock(amb);
        crew.handover(0);
        t = 0;
        state.phase = 'unload';
      }
    }
  }

  /* from behind the ambulance to the entrance, round it where it is in the way */
  function wheelIn() {
    var door = hospital(), size = amb.userData.size;
    var rear = size.z / 2;
    var local = amb.worldToLocal(new THREE.Vector3(door.x, 0, door.z));
    way = [around(0, rear + 2.4)];
    if (local.z < rear + 1) {
      var s = local.x < 0 ? -2.7 : 2.7;
      way.push(around(s, rear + 2.4), around(s, -rear - 1.5));
    }
    var from = way[way.length - 1];
    var dx = door.x - from.x, dz = door.z - from.z, far = Math.hypot(dx, dz) || 1;
    way.push({ x: door.x - dx / far * 1.2, z: door.z - dz / far * 1.2 });
    state.phase = 'wheel';
  }

  api = {
    name: 'ambulance',
    state: state,
    errand: function () {
      var p = state.phase;
      return { comfort: state.comfort, working: /^(lift|toDoors|load|unload|wheel)$/.test(p),
        level: p === 'paying' ? 2 : /^(carrying|unload|wheel)$/.test(p) ? 1 : 0 };
    },
    restore: function (job) {
      var call = RC.data.ambulanceCalls.filter(function (c) { return c.id === job.call; })[0];
      if (!call || !inAmbulance()) return false;
      state.call = call;
      state.fare = job.fare;
      begin();
      state.comfort = job.comfort;
      if (job.phase) carry();
      else layPatient(call);
      return true;
    },
    paid: thank,
    update: function (dt, free) {
      /* on an upright phone its banner stands clear of the ambulance */
      document.body.classList.toggle('ambulance-call', !/^(none|offer)$/.test(state.phase));
      if (state.phase === 'none' || state.phase === 'offer') {
        if (!free || !inAmbulance()) {
          state.phase = 'none';
          return;
        }
        if (state.phase === 'none') {
          wait -= dt;
          if (wait <= 0) offer();
        }
        return;
      }
      /* stopping at the hospital must not raise its story card */
      RC.missions.passBy('hospital');
      if (state.phase === 'wheel') {
        /* the patient is out: once the cot is clear, the ambulance is his */
        var at = cot.root.position, m = amb.position;
        if (Math.hypot(at.x - m.x, at.z - m.z) > amb.userData.size.z / 2 + 2 || pace() > ROLLED) cot.shut();
        if (roll(dt)) return pay();
      } else if (state.phase !== 'paying') job(dt);
      if (crew) crew.update(dt);
      watch();
    },
    prompt: function () {
      var p = state.phase;
      if (p === 'offer') {
        return { button: 'Take call', text: 'ambulance call, patient down on ' + state.call.place + ', $' + state.fare };
      }
      if ((p !== 'going' && p !== 'carrying') || !driving()) return null;
      var hint = p === 'going' ? pulledUp() : '';
      if (p === 'carrying' && pace() < ROLLED && atDoor() && !roomBehind()) {
        hint = 'Pull forward: leave room for the stretcher';
      }
      if (hint) return { text: hint };
      return standing > 2 ? { button: 'End call', text: 'hand the call to another crew', quiet: true } : null;
    },
    press: function () {
      if (state.phase === 'offer') accept();
      else over('Call ended. Another crew takes it');
    },
    end: function (why) {
      if (why === 'reset') {
        sendCrewAway();
        state.phase = 'none';
        state.call = amb = last = null;
        way = [];
        parked = null;
        wait = FIRST;
        RC.jobs.finish(api);
      } else if (state.phase !== 'none') over();
    }
  };
  RC.jobs.add(api);
  return api;
})();
