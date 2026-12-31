/* Make one RC.stingerContact.create(strip) per deployment. After moving
   the vehicles and updating the strip, call update() once per frame.
   It returns the number of new punctures. Drop it with the strip. */
RC.stingerContact = (function () {
  'use strict';

  function create(strip) {
    var tracks = new WeakMap(), line, length, lastLength, dx, dz, slope;
    var frame = 0, count = 0;
    var now = new THREE.Vector3();

    /* Clip the swept contact against all three axes at the SAME time.
       Along the strip the far edge moves while the officer lays or pulls
       it. Above it a raised wheel must clear the spikes, even on a slope. */
    function crosses(p, q) {
      var start = 0, end = 1;
      function inside(a, b) {
        if (a < 0 && b < 0) return false;
        if (a < 0) start = Math.max(start, a / (a - b));
        if (b < 0) end = Math.min(end, a / (a - b));
        return start <= end;
      }
      var px = p.x - line.a.x, pz = p.z - line.a.z;
      var qx = q.x - line.a.x, qz = q.z - line.a.z;
      var a = px * dx + pz * dz, b = qx * dx + qz * dz;
      var c = pz * dx - px * dz, d = qz * dx - qx * dz;
      var h = line.width / 2;
      var y = p.y - line.a.y - a * slope, z = q.y - line.a.y - b * slope;
      return inside(a, b) && inside(lastLength - a, length - b) &&
        inside(h - c, h - d) && inside(h + c, h + d) &&
        inside(line.height - y, line.height - z) && inside(y + 0.1, z + 0.1);
    }

    function sample(mesh) {
      if (!mesh || !mesh.parent) return;
      var track = tracks.get(mesh);
      if (track && track.frame === frame) return;
      /* Allow a long frame of approach. Still sweep a car leaving range. */
      var near = Math.hypot(mesh.position.x - line.a.x, mesh.position.z - line.a.z) < length + 40;
      if (!near && (!track || !track.near)) return;
      var nodes = RC.car.wheelNodes(mesh);
      if (!nodes || !nodes.length) return;
      if (!track) {
        track = { points: [], frame: -1 };
        tracks.set(mesh, track);
      }
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i], p = track.points[i];
        node.getWorldPosition(now);
        now.y -= node.userData.radius || 0.33;
        if (!p || track.frame !== frame - 1) p = track.points[i] = now.clone();
        if (crosses(p, now) && RC.car.puncture(mesh, i)) count++;
        p.copy(now);
      }
      track.frame = frame;
      track.near = near;
    }

    function update() {
      frame++;
      count = 0;
      line = strip.line();
      if (!line) { lastLength = 0; return 0; }
      dx = line.b.x - line.a.x;
      dz = line.b.z - line.a.z;
      length = Math.hypot(dx, dz);
      if (!length) return 0;
      if (lastLength === undefined) lastLength = length;
      dx /= length;
      dz /= length;
      slope = (line.b.y - line.a.y) / length;
      var player = RC.player.state;
      if (player.mode === 'driving') sample(player.car && player.car.mesh || RC.car.mesh);
      var fleet = RC.traffic.vehicles;
      for (var i = 0; i < fleet.length; i++) if (!fleet[i].dead) sample(fleet[i].mesh);
      var blocks = RC.police.roadblocks;
      for (i = 0; i < blocks.length; i++) sample(blocks[i].mesh);
      lastLength = length;
      return count;
    }

    return { update: update };
  }

  return { create: create };
})();
