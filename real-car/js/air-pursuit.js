/* The police helicopter of a four or five star search.
 *
 * RC.airPursuit = { update(dt), units(), reset(), quiet(), craft, sees(),
 *                   flash() }
 *
 * A LAN guest flies none of its own: it draws the host's, from row().
 *
 * It flies the search (air-search-flight.js) round where the police last saw
 * him. What it sees, police-sight.js decides with the same rays as for any
 * officer, so a roof or a wall hides him. Its blades strike what they meet,
 * and without lift it comes down. So it does when shot, caught by a blast or
 * flown into: the host (or the lone player) alone counts that. */
window.RC = window.RC || {};
RC.airPursuit = (function () {
  'use strict';

  var FROM = 170;        /* m off it comes into the search */
  var GONE = 220;        /* m off a called-off one is taken away */
  var REPLACE = 60;      /* s after a crash before the next one */
  var HULL = 200;        /* what it takes: 17 pistol rounds, or one rocket */

  var hull = HULL;

  var mesh = null, unit = null, pose = null, clock = 0, wait = 0, fall = 0, heard = null;
  var dud = false;       /* taken by the warhead: silent, and no burst below */
  var told = null, toldRotor = null;  /* on a guest: the host's latest */

  function ground(x, z) { return RC.car.groundHeight(x, z); }

  function build() {
    if (!mesh) {
      mesh = RC.models.helicopter.create({ police: true });
      mesh.rotation.order = 'YXZ';
    }
    if (mesh.userData.resetRotors) mesh.userData.resetRotors();
    mesh.userData.weaponTarget = 'aircraft';
  }

  /* solid to whatever else flies, while it is up */
  function show() {
    RC.core.scene.add(mesh);
    if (RC.aircraftHulls) RC.aircraftHulls.register(mesh);
  }

  function come(at) {
    build();
    var x = at.x + FROM * (at.x > 0 ? -1 : 1), z = at.z;
    pose = { x: x, y: ground(x, z) + 45, z: z, heading: Math.atan2(x - at.x, 0) };
    mesh.position.set(pose.x, pose.y, pose.z);
    mesh.rotation.set(0, pose.heading, 0);
    show();
    hull = HULL;
    dud = false;
    unit = { air: true, mesh: mesh, aim: new THREE.Vector3(at.x, 0, at.z) };
    fall = 0;
  }

  function leave() {
    if (!unit) return;
    mesh.userData.stopSound();
    RC.core.scene.remove(mesh);
    var solid = RC.aircraftHulls ? RC.aircraftHulls.meshes.indexOf(mesh) : -1;
    if (solid >= 0) RC.aircraftHulls.meshes.splice(solid, 1);
    unit = null;
  }

  /* the searchlight: on him while it sees him, else feeling round the spot */
  function light(dt, at, seen) {
    var a = clock * 0.7, r = seen ? 0 : 9 + 6 * Math.sin(clock * 0.31);
    var x = at.x + Math.cos(a) * r, z = at.z + Math.sin(a) * r, k = 1 - Math.exp(-dt * 4);
    unit.aim.x += (x - unit.aim.x) * k;
    unit.aim.z += (z - unit.aim.z) * k;
    unit.aim.y = ground(unit.aim.x, unit.aim.z);
  }

  function sees() {
    return !!unit && !fall && RC.policeSight.detected(unit);
  }

  function crash() {
    var p = mesh.position;
    leave();
    wait = REPLACE;
    if (dud) return;
    RC.blast.detonate({ x: p.x, y: p.y + 1, z: p.z }, { kind: 'rocket' });
  }

  function animate(dt, aim) {
    mesh.userData.update(dt, {
      power: 1, aim: aim, remote: !!unit.remote, night: RC.daycycle.isNight(),
      ground: ground(mesh.position.x, mesh.position.z), listener: RC.camera.camera.position
    });
  }

  /* what a guest is told: [x, y, z (dm), heading, pitch, roll (mrad),
     searchlight x, z (dm)], the last two only while it searches; or [] */
  function row() {
    if (!unit) return [];
    var p = mesh.position, r = mesh.rotation;
    function mrad(v) { return Math.round(Math.atan2(Math.sin(v), Math.cos(v)) * 1000); }
    var out = [Math.round(p.x * 10), Math.round(p.y * 10), Math.round(p.z * 10),
      mrad(r.y), mrad(r.x), mrad(r.z)];
    if (!fall && RC.police.response().air) {
      out.push(Math.round(unit.aim.x * 10), Math.round(unit.aim.z * 10));
    }
    return out;
  }

  /* the blades, once any are hurt: [lift, yaw, imbalance (thousandths), failed,
     each blade's length (cm)], or null */
  function rotor() {
    var d = unit && mesh.userData.rotorDamage;
    if (!d || !(d.failed || d.lift < 1 || d.yaw < 1)) return null;
    var s = mesh.userData.rotorState();
    function milli(v) { return Math.round(v * 1000); }
    return [milli(s.lift), milli(s.yaw), milli(s.imbalance), s.failed ? 1 : 0]
      .concat(s.blades.map(function (v) { return Math.round(v * 100); }));
  }

  function mirror(said) {
    told = said.length ? said : null;
    if (!told) toldRotor = null;
  }

  function mirrorRotor(said) { toldRotor = said; }

  /* a guest's: one step towards where the host has it */
  function follow(dt) {
    if (!told) return leave();
    var x = told[0] / 10, y = told[1] / 10, z = told[2] / 10, k = 1 - Math.exp(-dt * 8);
    if (!unit) {
      build();
      mesh.position.set(x, y, z);
      mesh.rotation.set(told[4] / 1000, told[3] / 1000, told[5] / 1000);
      show();
      unit = { air: true, remote: true, mesh: mesh, aim: new THREE.Vector3(x, 0, z) };
    }
    var p = mesh.position, r = mesh.rotation;
    function turn(from, to) { return from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k; }
    p.set(p.x + (x - p.x) * k, p.y + (y - p.y) * k, p.z + (z - p.z) * k);
    r.set(turn(r.x, told[4] / 1000), turn(r.y, told[3] / 1000), turn(r.z, told[5] / 1000));
    var lit = told.length === 8;
    if (lit) {
      var a = unit.aim;
      a.x += (told[6] / 10 - a.x) * k;
      a.z += (told[7] / 10 - a.z) * k;
      a.y = ground(a.x, a.z);
    }
    if (toldRotor && mesh.userData.applyRotorState) {
      mesh.userData.applyRotorState({ lift: toldRotor[0] / 1000, yaw: toldRotor[1] / 1000,
        imbalance: toldRotor[2] / 1000, failed: !!toldRotor[3],
        blades: toldRotor.slice(4).map(function (v) { return v / 100; }) });
      toldRotor = null;
    }
    animate(dt, lit ? unit.aim : null);
  }

  /* shots and blasts; a guest's copy takes none, the host is told of his */
  function damage(amount) {
    if (!unit || unit.remote || fall) return;
    hull -= amount;
    if (hull <= 0) fall = 0.01;
  }

  /* The warhead's flash: it comes down at once, its engine dead. */
  function flash() {
    if (!unit || unit.remote || dud || RC.cheats && RC.cheats.protectsVehicle(mesh)) return false;
    dud = true;
    damage(HULL);
    mesh.userData.stopSound();
    return true;
  }

  /* one ring of an explosion, as blast-effects.js deals it out */
  function blast(at, radius, cars, reached) {
    if (!unit) return;
    var p = mesh.position, middle = { x: p.x, y: p.y + 1.5, z: p.z };
    if (!reached(middle)) return;
    var far = Math.hypot(middle.x - at.x, middle.y - at.y, middle.z - at.z);
    damage(2 * cars * (1 - far / radius));
  }

  /* two hull boxes as seen from above, each turned its own way */
  function meet(a, b) {
    var dx = b.x - a.x, dz = b.z - a.z;
    return [a, b].every(function (of) {
      var c = of.cos === undefined ? 1 : of.cos, s = of.sin || 0;
      return [[c, -s], [s, c]].every(function (n) {
        function span(v) {
          var vc = v.cos === undefined ? 1 : v.cos, vs = v.sin || 0;
          return v.hx * Math.abs(n[0] * vc - n[1] * vs) + v.hz * Math.abs(n[0] * vs + n[1] * vc);
        }
        return Math.abs(dx * n[0] + dz * n[1]) < span(a) + span(b) + 0.3;
      });
    });
  }

  /* one of the aircraft he or a friend flies has run into it */
  function rammed() {
    if (!RC.flight.crafts || !RC.aircraftHulls) return false;
    var own = RC.aircraftHulls.volumes(mesh);
    return RC.flight.crafts().some(function (c) {
      if (c.mesh.position.distanceTo(mesh.position) > 12) return false;
      return RC.aircraftHulls.volumes(c.mesh).some(function (a) {
        return own.some(function (b) {
          return a.minY < b.maxY + 0.3 && b.minY < a.maxY + 0.3 && meet(a, b);
        });
      });
    });
  }

  function update(dt) {
    if (dt <= 0) return;
    if (RC.lanPopulation && RC.lanPopulation.guest()) return follow(dt);
    clock += dt;
    wait = Math.max(0, wait - dt);
    var response = RC.police.response();
    /* its own pilot's flying says nothing about a friend on the run */
    var aloft = RC.flight.active() && !(response.seat > 1);
    var at = aloft ? RC.player.state.pos : response.lastSeen;
    if (response.air && !unit && !wait) come(at);
    if (!unit) return;

    if (!fall && rammed()) damage(HULL);
    var blades = mesh.userData.rotorDamage;
    if (fall || (blades && blades.failed)) {
      fall += 9.81 * dt;
      mesh.position.y -= fall * dt;
      mesh.rotation.y += 3 * dt;
      if (!dud) animate(dt, null);
      if (mesh.position.y <= ground(mesh.position.x, mesh.position.z)) crash();
      return;
    }

    if (response.air) {
      heard = { x: at.x, z: at.z };
      light(dt, at, aloft || sees());
    } else {
      /* called off: away to the side it is on */
      var p = RC.player.state.pos, dx = mesh.position.x - p.x, dz = mesh.position.z - p.z;
      var far = Math.hypot(dx, dz);
      if (far > GONE || !heard) return leave();
      heard = { x: p.x + dx / (far || 1) * 600, z: p.z + dz / (far || 1) * 600 };
    }
    pose = RC.airSearchFlight.step(heard, pose, clock);
    mesh.position.set(pose.x, pose.y, pose.z);
    mesh.rotation.set(pose.pitch, pose.heading, pose.roll);
    animate(dt, response.air ? unit.aim : null);
  }

  function reset() {
    leave();
    wait = fall = 0;
    heard = told = toldRotor = null;
  }

  return {
    update: update, reset: reset, sees: sees, damage: damage, blast: blast, row: row, mirror: mirror, rotor: rotor, mirrorRotor: mirrorRotor, flash: flash,
    /* a guest's copy sees nothing: the host's word on that comes by radar */
    units: function () {
      return unit && !unit.remote && !fall && RC.police.response().air ? [unit] : [];
    },
    quiet: function () { if (unit) mesh.userData.stopSound(); },
    get craft() { return unit && mesh; }
  };
})();
