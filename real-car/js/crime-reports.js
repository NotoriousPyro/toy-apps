/* Minor incidents reach dispatch through a sighting or a civilian call.
   Hearing a report gives police a scene, never a suspect identity. */
window.RC = window.RC || {};
RC.crimeReports = (function () {
  'use strict';
  var records = [], calls = [], speeding = { civilian: false, officer: false };

  function tuning() { return RC.data.police.evidence; }

  function observe(point, vehicle, local, hear) {
    var limits = tuning(), police = false, caller = null, heard = false;
    function nearby(eye, radius) { return eye.distanceToSquared(point) <= radius * radius; }
    RC.policeSight.cones.forEach(function (cone) {
      if (hear && nearby(cone.eye, limits.hearingM)) heard = true;
      if (local && nearby(cone.eye, limits.policeM) &&
          RC.policeSight.sees(cone, point, vehicle)) police = true;
    });
    if (!police) {
      var best = limits.civilianM * limits.civilianM;
      RC.pedestrians.walking().forEach(function (walker) {
        var root = walker.root, officer = root.userData.victimType === 'officer';
        if (walker.down || walker.dead || root.userData.shotDown || !root.parent || !root.visible) return;
        var dx = walker.x - point.x, dz = walker.z - point.z;
        var distance = dx * dx + dz * dz;
        if (hear && distance < limits.hearingM * limits.hearingM) heard = true;
        var range = officer ? limits.policeM : limits.civilianM;
        if (!local || police || distance >= (officer ? range * range : best) ||
            !RC.policeSight.witness(walker, point, vehicle, range)) return;
        if (officer) police = true;
        else {
          caller = walker;
          best = distance;
        }
      });
    }
    if (!police) RC.traffic.vehicles.some(function (patrol) {
      if (patrol.type !== 'cruiser' || patrol.dead || patrol.officerDown || patrol.driverOut ||
          !patrol.mesh || patrol.mesh === vehicle || !patrol.mesh.parent) return false;
      if (hear && nearby(patrol.mesh.position, limits.hearingM)) heard = true;
      police = local && nearby(patrol.mesh.position, limits.policeM) &&
        RC.policeSight.witness(patrol, point, vehicle, limits.policeM);
      return police;
    });
    return { police: police, caller: caller, heard: heard };
  }

  function record(entry) {
    records.push(entry);
    if (records.length > 48) records.shift();
  }

  function consider(event, seat, point, vehicle, now, source, eyewitness) {
    var limits = tuning(), gunfire = event === 'shooting';
    var seen = eyewitness ? {
      police: eyewitness.root.userData.victimType === 'officer', caller: eyewitness, heard: false
    } : observe(point, vehicle, source !== 'noise', gunfire);
    var speedWitness = seen.police ? 'officer' : 'civilian';
    if (event === 'speeding' && (speeding.officer || speeding[speedWitness])) return false;
    if (!(seen.police || seen.caller || seen.heard)) return false;
    var identified = seen.police || !!seen.caller;
    var entry = {
      event: event, time: now, scene: { x: point.x, y: point.y, z: point.z },
      evidence: seen.police ? 'officer' : seen.caller ? 'civilian' : 'heard'
    };
    // Only a visual report has an associated seat or visible description.
    if (identified) {
      entry.seat = seat;
      if (vehicle) {
        var paint = vehicle.userData.paint;
        entry.vehicle = { color: Array.isArray(paint) ? paint.slice(0, 3) : null };
        entry.car = vehicle;
      } else if (seat === 1) {
        entry.person = 'on foot';
      }
    }
    var suspicion = 0;
    for (var i = records.length - 1; i >= 0; i--) {
      var old = records[i], age = now - old.time;
      if (age > limits.memorySeconds) break;
      if (old.event !== event) continue;
      var dx = old.scene.x - point.x, dz = old.scene.z - point.z;
      if (dx * dx + dz * dz > limits.repeatM * limits.repeatM) continue;
      if (old.seat === entry.seat && old.evidence === entry.evidence && age < limits.duplicateSeconds) return false;
      if (old.seat === entry.seat) suspicion += 1 - age / limits.memorySeconds;
    }
    if (event === 'speeding' && identified) speeding[speedWitness] = true;
    entry.suspicion = suspicion;
    record(entry);
    if (!identified) return false;
    if (seen.police) return entry;
    // A bystander can't reliably judge one speeding pass. A second
    // observed pass nearby can corroborate it while the first is fresh.
    if (event === 'speeding' && suspicion < limits.speedingSuspicion) return false;
    calls.push({ entry: entry, caller: seen.caller,
      at: now + Math.max(limits.minimumDelay, limits.callDelay - suspicion) });
    return false;
  }

  function update(now, dispatch) {
    for (var i = calls.length - 1; i >= 0; i--) {
      var call = calls[i];
      if (call.at > now) continue;
      calls.splice(i, 1);
      if (!call.caller.down && !call.caller.dead && call.caller.root.parent &&
          !call.caller.root.userData.shotDown) dispatch(call.entry);
    }
  }

  function endSpeeding() {
    speeding.civilian = speeding.officer = false;
  }

  return {
    consider: consider, update: update,
    exceptional: function (event, detail, now) {
      if (!Number.isFinite(detail.x) || !Number.isFinite(detail.z)) return;
      record({ event: event, time: now, evidence: event === 'alarm' ? 'alarm' : 'injury',
        scene: { x: detail.x, z: detail.z } });
    },
    endSpeeding: endSpeeding,
    /* nothing more comes of what was reported of this seat */
    drop: function (seat) {
      function other(e) { return (e.entry || e).seat !== seat; }
      calls = calls.filter(other);
      records = records.filter(other);
      if (seat === 1) endSpeeding();
    },
    clear: function () { records.length = calls.length = 0; endSpeeding(); },
    get latest() { return records[records.length - 1]; },
    get records() { return records.slice(); }
  };
})();
