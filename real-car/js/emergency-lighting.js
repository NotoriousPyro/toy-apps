/* Roof lamps illuminate real surface materials. Reserve the lights before
   shader warm-up so a passing car never changes the light count. */
RC.emergencyLighting = (function () {
  'use strict';
  var beams = [], mounts = new WeakMap(), range = 19, budget = 2;
  var nearest, second, nearD, nextD;
  var lent = false;           /* the second lamp is someone else's for now */
  var forward = new THREE.Vector3(), side = new THREE.Vector3();

  function init(scene) {
    var count = RC.core.weak ? 1 : 2;
    for (var i = 0; i < count; i++) {
      var lamp = new THREE.SpotLight(0xffffff, 0, range, 1.34, 0.95, 1.55);
      lamp.name = 'emergency-spill';
      // Bound the beams against nearby solids without rendering the
      // city again for every moving light.
      lamp.castShadow = false;
      scene.add(lamp, lamp.target);
      beams.push(lamp);
    }
    /* A hidden lamp costs no lighting pass at all, but a change in their
       number needs other shaders for all that is lit, and what has joined
       the town since loading may not have them yet: the game would stand
       still while they are built. So in play a lamp over the budget only
       goes dark; lamps leave and return while he is not driving. */
    if (RC.effectsQuality) RC.effectsQuality.onChange(function (q) {
      budget = q.spill === 2 ? beams.length : q.spill;
      if (!RC.app || RC.app.getState() !== 'play') show(budget);
    });
  }

  function show(count) {
    beams.forEach(function (lamp, n) { lamp.visible = n < count; });
  }

  /* Run work() with the scene lit as by each number of lamps that is not
     the present one, for compiling its shaders. */
  function eachCount(work) {
    var was = beams.map(function (lamp) { return lamp.visible; });
    var now = was.filter(Boolean).length;
    for (var count = 0; count <= beams.length; count++) {
      if (count === now) continue;
      beams.forEach(function (lamp, n) { lamp.visible = n < count; });
      work(count);
    }
    beams.forEach(function (lamp, n) { lamp.visible = was[n]; });
  }

  function withCount(count, work) {
    var was = beams.map(function (lamp) { return lamp.visible; });
    beams.forEach(function (lamp, n) { lamp.visible = n < count; });
    work();
    beams.forEach(function (lamp, n) { lamp.visible = was[n]; });
  }

  function clear() {
    for (var i = 0; i < beams.length; i++) if (!lent || i !== 1) beams[i].intensity = 0;
  }

  /* The second lamp for another light (warhead-light.js), which sets all of
     it but its place in the scene; null where there is none to spare. The
     roof lamps set theirs afresh every frame they use it. */
  function borrow() {
    if (budget < 2 || beams.length < 2) return null;
    lent = true;
    var lamp = beams[1];
    lamp.userData.own = lamp.userData.own || { angle: lamp.angle, penumbra: lamp.penumbra, decay: lamp.decay };
    return lamp;
  }

  function giveBack() {
    if (!lent) return;
    lent = false;
    Object.assign(beams[1], beams[1].userData.own);
  }

  /* Play stops: the lamps go out, and what the budget took or gave back
     while he drove is done now. */
  function rest() {
    clear();
    show(budget);
  }

  /* The packed vehicle and its distant twin share the same lamp materials. */
  function emitter(mesh) {
    var pair = mounts.get(mesh);
    if (!pair) {
      pair = [mesh.getObjectByName('lightbar-red') || mesh.getObjectByName('red-beacon'),
        mesh.getObjectByName('lightbar-blue') || mesh.getObjectByName('amber-beacon')];
      mounts.set(mesh, pair);
    }
    for (var i = 0; i < pair.length; i++) {
      if (pair[i] && pair[i].material.emissiveIntensity > 1) return pair[i];
    }
    return null;
  }

  function consider(mesh) {
    if (!mesh || !mesh.parent || !mesh.userData.sirenActive) return;
    var d = mesh.position.distanceToSquared(RC.camera.camera.position);
    if (d >= nextD || !emitter(mesh)) return;
    if (d < nearD) {
      second = nearest; nextD = nearD;
      nearest = mesh; nearD = d;
    } else {
      second = mesh; nextD = d;
    }
  }

  /* Stop the cone at the nearest solid facade on that side. */
  function reach(lamp, mesh, sign) {
    var p = lamp.position, dist = range;
    var solids = RC.car.solidsNear(p.x, p.z, range);
    for (var i = 0; i < solids.length; i++) {
      var o = solids[i];
      if (o.obj === mesh || Math.max(o.hx, o.hz) < 1) continue;
      var x = p.x - o.x, z = p.z - o.z;
      var u = x * o.cos - z * o.sin, v = x * o.sin + z * o.cos;
      var du = Math.max(-o.hx, Math.min(o.hx, u)) - u;
      var dv = Math.max(-o.hz, Math.min(o.hz, v)) - v;
      if (((du * o.cos + dv * o.sin) * side.x + (dv * o.cos - du * o.sin) * side.z) * sign < 0) continue;
      dist = Math.min(dist, Math.hypot(du, dv) + 1.2);
    }
    return dist;
  }

  function cast(lamp, mesh, sign, dark) {
    var lens = emitter(mesh);
    var size = mesh.userData.size;
    lens.getWorldPosition(lamp.position);
    side.set(1, 0, 0).applyQuaternion(mesh.quaternion);
    forward.set(0, 0, -1).applyQuaternion(mesh.quaternion);
    /* Project from the outside lip of the bar, clear of the roof. */
    lamp.position.addScaledVector(side, sign * (size.x * 0.5 + 0.03) -
      side.dot(lamp.position) + side.dot(mesh.position));
    lamp.target.position.copy(lamp.position).addScaledVector(side, sign * 5).addScaledVector(forward, -1.05);
    lamp.target.position.y -= 2.8;
    lamp.color.copy(lens.material.emissive);
    lamp.distance = reach(lamp, mesh, sign);
    lamp.intensity = (3 + 13 * dark) * lens.material.emissiveIntensity;
  }

  function update() {
    clear();
    if (!budget) return;
    nearest = second = null;
    nearD = nextD = 46 * 46;
    var p = RC.player.state, fleet = RC.traffic.vehicles, blocks = RC.police.roadblocks;
    if (p.mode === 'driving' && p.car) consider(p.car.mesh);
    var i;
    for (i = 0; i < fleet.length; i++) if (!fleet[i].dead) consider(fleet[i].mesh);
    for (i = 0; i < blocks.length; i++) consider(blocks[i].mesh);
    if (RC.lanVehicles) RC.lanVehicles.meshes(consider);
    if (!nearest) return;
    var phase = RC.daycycle.phase;
    var dark = (phase.from === 'night' ? 1 - phase.blend : 0) +
      (phase.to === 'night' ? phase.blend : 0);
    var two = beams.length > 1 && budget > 1 && !lent;
    var split = second && nextD < nearD + 180;
    var sign = two && !split ? -1 :
      emitter(nearest).name.indexOf('red') >= 0 ? -1 : 1;
    cast(beams[0], nearest, sign, dark);
    if (two) {
      if (split) {
        cast(beams[1], second, emitter(second).name.indexOf('red') >= 0 ? -1 : 1, dark);
      } else cast(beams[1], nearest, -sign, dark);
    }
  }

  return { init: init, borrow: borrow, giveBack: giveBack, rest: rest, update: update, eachCount: eachCount, withCount: withCount,
    get count() { return beams.length; } };
})();
