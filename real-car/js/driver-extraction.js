/* Real Car — js/driver-extraction.js: taking a vehicle somebody sits in. He is
 * pulled out through his door before the player climbs in, and whoever rides
 * beside him leaves by the other one. Both are the very people who sat there
 * (models/vehicle-crew.js), on their own bones.
 *
 * RC.driverExtraction = {
 *   plan(vehicle, mesh)   null when nobody is there to pull out
 *   step(trip, dt, player) the player's part, before he climbs in: player =
 *                          { figure, rig, state, walk }. -> true until done
 *   update(dt)            every frame: those on their way out
 *   watch(mesh, side)     they get out with no player of ours at the door
 *   clear()               a new round
 * }
 * Who is out runs off through RC.player.flee(). */
window.RC = window.RC || {};
RC.driverExtraction = (function () {
  'use strict';
  var V = THREE.Vector3, Q = THREE.Quaternion, up = new V(0, 1, 0);

  /* s from the player's arrival at the door */
  var GRIP = 0.55;        /* the door is open and he has hold: the seat is left */
  var OUT = 1.15;         /* the driver's way from the seat to the ground */
  var FOLLOW = 0.5;       /* the passenger starts this long after him */
  var STUMBLE = 0.5;      /* knees give under him as he lands, and he comes up */
  var DONE = GRIP + OUT + 0.25;   /* the player may climb in */
  var ASIDE = 1.15;        /* m the player stands back along the car */
  var AWAY = 0.75;        /* m from the door's standing point where he lands */
  var BONES = ['leg', 'knee', 'foot', 'arm', 'elbow'];

  var leaving = [], following = [];   /* following: trips whose passenger is still to go */

  function ease(x, a, b) {
    var k = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return k * k * (3 - 2 * k);
  }

  function ground(p) { return p.setY(RC.car.groundHeight(p.x, p.z)); }

  /* the police have their own way out of a cruiser (police.takeCruiser) */
  function plan(vehicle, mesh) {
    var crew = mesh && mesh.crew;
    if (!vehicle || vehicle.parked || vehicle.dead || vehicle.driverOut || vehicle.type === 'cruiser') return null;
    if (!crew || !crew[0] || !crew[0].visible || crew[0].userData.gone) return null;
    return { vehicle: vehicle, mesh: mesh, crew: crew, age: 0, driver: null, grabbed: false };
  }

  /* Takes him off his seat, where and as he sat, and starts him towards the
     ground at `to`. */
  function leave(mesh, place, to, out, door, swing) {
    var who = RC.models.vehicleCrew.release(place);
    if (!who) return null;
    var figure = who.figure, rig = who.rig;
    RC.core.scene.add(figure);
    figure.updateMatrixWorld(true);
    var hips = rig.legL.getWorldPosition(new V()).add(rig.legR.getWorldPosition(new V())).multiplyScalar(0.5);
    var bones = [rig.armR.parent];
    BONES.forEach(function (name) { bones.push(rig[name + 'L'], rig[name + 'R']); });
    var actor = {
      car: mesh, figure: figure, rig: rig, t: 0, door: door, swing: swing,
      /* the hips within the figure, which stay there as the legs move */
      hip: hips.clone().sub(figure.position).applyQuaternion(figure.quaternion.clone().invert()),
      from: hips, to: ground(to.clone()),
      sill: door.sill.clone(),
      turn: figure.quaternion.clone(),
      face: new Q().setFromAxisAngle(up, Math.atan2(-out.x, -out.z)),
      out: out.clone(),
      bones: bones.map(function (bone) { return { bone: bone, sat: bone.quaternion.clone() }; })
    };
    leaving.push(actor);
    return actor;
  }

  /* k 0 on the seat, 1 standing on the road */
  function pose(actor, k) {
    var turn = ease(k, 0.05, 0.4), stand = ease(k, 0.45, 0.95);
    var tuck = Math.sin(Math.PI * ease(k, 0.08, 0.85));
    var figure = actor.figure, rig = actor.rig;
    figure.quaternion.copy(actor.turn).slerp(actor.face, turn);
    /* over the sill, then down */
    var edge = actor.car.localToWorld(actor.sill.clone());
    edge.y += 0.3;
    var land = actor.to.clone().addScaledVector(up, actor.hip.y);
    var hip = actor.from.clone().lerp(edge, ease(k, 0.15, 0.55)).lerp(land, stand);
    figure.position.copy(hip).sub(actor.hip.clone().applyQuaternion(figure.quaternion));
    var rest = new Q();
    actor.bones.forEach(function (b) { b.bone.quaternion.copy(b.sat).slerp(rest, stand); });
    /* knees up to clear the step, and doubled over as he is dragged */
    ['L', 'R'].forEach(function (side) {
      rig['leg' + side].rotation.x += 0.35 * tuck;
      rig['knee' + side].rotation.x -= 0.9 * tuck;
      rig['arm' + side].rotation.x += 0.9 * tuck;
    });
    rig.armR.parent.rotation.x -= 0.3 * Math.sin(Math.PI * ease(k, 0.3, 1.15));
    stumble(actor);
    figure.updateMatrixWorld(true);
  }

  /* carried on a little by the pull, knees buckling, arms out for balance */
  function stumble(actor) {
    var from = OUT * 0.75, s = Math.max(0, Math.min(1, (actor.t - from) / (OUT + STUMBLE - from)));
    var give = Math.sin(Math.PI * s), rig = actor.rig;
    actor.figure.position.addScaledVector(actor.out, 0.35 * ease(s, 0, 1));
    actor.figure.position.y -= 0.16 * give;
    ['L', 'R'].forEach(function (side, i) {
      rig['leg' + side].rotation.x += (i ? 0.75 : 0.35) * give;
      rig['knee' + side].rotation.x -= (i ? 1.1 : 0.75) * give;
      rig['arm' + side].rotation.x += 0.3 * give;
      rig['arm' + side].rotation.z += (i ? 0.6 : -0.6) * give;
    });
    rig.armR.parent.rotation.x -= 0.15 * give;
  }

  function update(dt) {
    /* the passenger goes whether or not the player sees the trip through */
    for (var j = following.length - 1; j >= 0; j--) {
      following[j].wait -= dt;
      if (following[j].wait <= 0) sendPassenger(following.splice(j, 1)[0].trip);
    }
    for (var i = leaving.length - 1; i >= 0; i--) {
      var actor = leaving[i];
      actor.t += dt;
      var k = Math.max(0, Math.min(1, actor.t / OUT));
      if (actor.swing) actor.door.swing(ease(actor.t, -0.2, 0.15));
      pose(actor, k);
      if (actor.t < OUT + STUMBLE) continue;
      leaving.splice(i, 1);
      if (actor.swing) actor.door.swing(0);
      run(actor);
    }
  }

  function run(actor) {
    actor.figure.position.copy(actor.to).addScaledVector(actor.out, 0.35);
    ground(actor.figure.position);
    actor.figure.rotation.set(0, Math.atan2(-actor.out.x, -actor.out.z), 0, 'YXZ');
    actor.bones.forEach(function (b) { b.bone.quaternion.identity(); });
    actor.rig.seated = false;
    RC.player.flee(actor.figure, actor.rig, actor.out);
  }

  /* the way a person runs from a door: away from the car and towards its tail */
  function away(trip, side) {
    return trip.right.clone().multiplyScalar(side).addScaledVector(trip.back, 0.6).normalize();
  }

  /* the driver leaves his seat, and whoever sits beside him follows */
  function dragOut(trip, swing) {
    var job = trip.extract, out = away(trip, trip.out);
    var to = trip.stand.clone().addScaledVector(trip.right, trip.out * AWAY);
    job.driver = leave(job.mesh, job.crew[0], to, out, trip.door, swing);
    following.push({ trip: trip, wait: FOLLOW });
  }

  /* the same, with no player here to open the door (lan/vehicle-crew.js) */
  function watch(mesh, side) {
    var trip = mesh.crew && RC.vehicleEntry.opening(mesh, side, null);
    if (!trip || mesh.crew[0].userData.gone) return;
    trip.extract = { mesh: mesh, crew: mesh.crew };
    dragOut(trip, !trip.door.missing);
  }

  function pullDriver(trip) {
    var job = trip.extract;
    job.grabbed = true;
    dragOut(trip);
    if (RC.lanVehicleCrew) RC.lanVehicleCrew.pulled(job.vehicle, trip.side);
    /* nobody drives it from now on, however the trip ends */
    job.vehicle.pulled = true;
    job.vehicle.speed = 0;
    RC.player.stolen(job.vehicle);
  }

  function sendPassenger(trip) {
    var job = trip.extract, place = job.crew[1];
    if (!place || !place.visible || place.userData.gone) return;
    var free = RC.vehicleEntry.opening(job.mesh, -trip.side, null);
    var across = free && free.side !== trip.side;
    var side = free ? free.out : trip.out;
    var stand = free ? free.stand : trip.stand;
    var door = free ? free.door : trip.door;
    leave(job.mesh, place, stand.clone().addScaledVector(trip.right, side * 0.3), away(trip, side),
      door, across && !door.missing);
  }

  function step(trip, dt, player) {
    var job = trip.extract, figure = player.figure, rig = player.rig;
    job.age += dt;
    var age = job.age;
    if (!trip.door.missing) {
      if (!trip.sound) { RC.audio.arrest('doorOpen'); trip.sound = true; }
      trip.door.swing(ease(age, 0.05, GRIP - 0.1) * (trip.open || 0));
    }
    /* back along the car to leave him room, and in again when he is out */
    var aside = ease(age, GRIP - 0.2, GRIP + 0.4) * (1 - ease(age, DONE - 0.45, DONE));
    var at = ground(trip.stand.clone().addScaledVector(trip.back, ASIDE * aside));
    figure.position.copy(at);
    player.state.pos.copy(at).setY(0);
    var look = job.mesh.localToWorld(trip.seat.clone());
    player.state.heading = Math.atan2(at.x - look.x, at.z - look.z);
    figure.rotation.set(0, player.state.heading, 0);
    if (job.moved === undefined) player.walk.rest();
    job.moved = at;
    /* both hands on his jacket, until he is over the sill */
    var hold = ease(age, 0.15, GRIP) * (1 - ease(age, GRIP + OUT * 0.25, GRIP + OUT * 0.5));
    rig.spine.rotation.set(-0.3 * hold, 0, 0);
    figure.updateMatrixWorld(true);
    var chest = job.driver ? job.driver.rig.armR.parent.getWorldPosition(new V()) : look.clone();
    chest.y += 0.2;
    [-1, 1].forEach(function (side) {
      var name = side < 0 ? 'L' : 'R';
      rig['arm' + name].rotation.set(0, 0, 0);
      rig['elbow' + name].rotation.set(0, 0, 0);
      if (!hold) return;
      var grip = chest.clone().addScaledVector(trip.back, side * 0.12);
      RC.models.characters.reachGrip(rig['arm' + name], rig['elbow' + name], rig['palm' + name],
        rig.spine.worldToLocal(grip), side, hold);
    });
    if (!job.grabbed && age >= GRIP) pullDriver(trip);
    return age < DONE;
  }

  /* A trip that breaks off needs nothing undone: before the grip nobody has
     moved, and after it both finish getting out on their own. */
  function clear() {
    leaving.forEach(function (actor) { actor.figure.removeFromParent(); });
    leaving = [];
    following = [];
  }

  return { plan: plan, step: step, update: update, watch: watch, clear: clear };
})();
