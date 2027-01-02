/* Real Car — js/warhead-actors.js: the special people the warhead's flash
 * takes at once, beyond the player and the passers-by: the police on foot
 * and in their cars, the officer making an arrest, the army's units and
 * the crews seated in the vehicles of the street.
 *
 * RC.warheadActors = { list(event) }   the entries one flash strikes
 * Each entry is { at, die(event) }: at is the middle of the body, die puts
 * him down through his own module's lifecycle and returns what it struck.
 * Everyone is listed before anybody falls, so one death cannot move or
 * remove the next, and each is listed once: a downed officer leaves the
 * force's list, a vacated seat is gone for good, a struck unit never
 * answers again. A guest's own share lists none of them (the host has
 * the rest). Needs warhead-impact.js, police.js, arrest.js,
 * army-response.js and models/vehicle-crew.js. */
window.RC = window.RC || {};
RC.warheadActors = (function () {
  'use strict';

  var MID = 1;          /* m: the middle of a standing body above its feet */
  var SEAT_MID = 0.55;  /* m: the middle of a seated body above its cushion */
  var HULL_MID = 1.2;   /* m: the middle of a tank above the ground */

  function away(from, at) { return { x: from.x - at.x, z: from.z - at.z }; }

  function groundAt(x, z) {
    return RC.car && typeof RC.car.groundHeight === 'function' ? RC.car.groundHeight(x, z) : 0;
  }

  /* Every seat in the world that holds somebody now: shown and not gone
     for good. The seats hang on their vehicle's mesh, so the meshes of
     the scene and of the traffic lists are asked — a mission vehicle is
     in the scene alone, a traffic one in both, and each seat is taken
     once. */
  function seated() {
    var out = [], seen = [];
    function take(mesh) {
      var crew = mesh && mesh.crew;
      if (!crew) return;
      for (var i = 0; i < crew.length; i++) {
        var place = crew[i];
        if (seen.indexOf(place) >= 0) continue;
        seen.push(place);
        if (place.visible && !place.userData.gone) out.push(place);
      }
    }
    var scene = RC.core && RC.core.scene;
    if (scene) scene.children.forEach(take);
    var traffic = RC.traffic;
    if (traffic) {
      (traffic.vehicles || []).forEach(function (v) { take(v.mesh); });
      (traffic.wrecks || []).forEach(function (v) { take(v.mesh); });
    }
    return out;
  }

  function list(event) {
    var out = [];
    if (event.own) return out;       /* a guest's share is himself only */
    var at = event.at, police = RC.police;

    if (police) {
      /* officers on foot: each falls as a shot would, away from the flash */
      (police.footOfficers || []).forEach(function (f) {
        if (f.officerDown || !f.root) return;
        var dir = away(f, at), y = f.root.position.y + MID;
        out.push({ at: { x: f.x, y: y, z: f.z }, die: function () {
          if (police.footOfficers.indexOf(f) < 0) return;   /* already down */
          police.strikeOfficer(f, dir.x, dir.z);
          return f;
        } });
      });
      /* the officer covering an arrest with return fire */
      var fire = typeof police.fireOfficerRoot === 'function' && police.fireOfficerRoot();
      if (fire) {
        var fdir = away(fire.position, at), fx = fire.position.x, fz = fire.position.z;
        out.push({ at: { x: fx, y: fire.position.y + MID, z: fz }, die: function () {
          police.downFireOfficer(fdir.x, fdir.z);
          return { root: fire, x: fx, z: fz };
        } });
      }
      /* the cars still answering: their crew is dead, so they stop acting */
      (police.cruisers || []).forEach(function (v) {
        if (v.dead || v.officerDown) return;
        out.push({ at: { x: v.x, y: groundAt(v.x, v.z) + MID, z: v.z }, die: function () {
          v.officerDown = true;
        } });
      });
    }

    /* the officer making an arrest: the same fall a shot gives him, and
       the arrest ends with him */
    var figure = RC.arrest && RC.arrest.figure;
    if (figure && figure.root && figure.root.userData.onShot) {
      var root = figure.root, pos = root.position, adir = away(pos, at);
      var ax = pos.x, ay = pos.y + MID, az = pos.z;
      out.push({ at: { x: ax, y: ay, z: az }, die: function () {
        root.userData.onShot({ x: adir.x, z: adir.z });
        return { root: root, x: ax, z: az };
      } });
    }

    /* the army's units: a struck crew stops where it stands */
    var army = RC.armyResponse;
    if (army && typeof army.struck === 'function') {
      (army.units || []).forEach(function (u) {
        if (!u.tank) return;
        var pos = u.tank.state.pos, dir = away(pos, at);
        var x = pos.x, y = pos.y + HULL_MID, z = pos.z;
        out.push({ at: { x: x, y: y, z: z }, die: function () {
          army.struck(u);
          return { root: u.tank.group, x: x, z: z };
        } });
      });
    }

    /* the crews on the seats: gone for good, so nobody rides on or is
       pulled out of a burnt vehicle later */
    var crew = RC.models && RC.models.vehicleCrew;
    if (crew) {
      seated().forEach(function (place) {
        place.updateWorldMatrix(true, false);
        var v = new THREE.Vector3().setFromMatrixPosition(place.matrixWorld);
        var x = v.x, y = v.y + SEAT_MID, z = v.z;
        out.push({ at: { x: x, y: y, z: z }, die: function () {
          crew.vacate(place);
          return { root: place, x: x, z: z };
        } });
      });
    }

    return out;
  }

  if (RC.warheadImpact) RC.warheadImpact.add(list);

  return { list: list };
})();
