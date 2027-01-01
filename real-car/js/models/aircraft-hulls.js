/* Parked aircraft, in metres about the model origin, nose towards -Z.
   Keep the low gear separate from the body and the overhead surfaces. */
window.RC = window.RC || {};
RC.aircraftHulls = (function () {
  'use strict';

  var meshes = [], cache = new WeakMap();
  var plane = [], heli = [], jet = [];

  function box(parts, part, x, halfWidth, bottom, top, front, back) {
    parts.push({ part: part, x: x, y: (bottom + top) / 2, z: (front + back) / 2,
      hx: halfWidth, hy: (top - bottom) / 2, hz: (back - front) / 2 });
  }

  box(plane, 'spinner', 0, 0.16, 0.95, 1.29, -2.84, -2.35);
  box(plane, 'propeller', 0, 0.07, 0.11, 2.13, -2.51, -2.41);
  box(plane, 'nose', 0, 0.54, 0.56, 1.68, -2.36, -1);
  box(plane, 'cabin', 0, 0.68, 0.44, 2.26, -1.05, 0.84);
  box(plane, 'boom', 0, 0.59, 0.47, 1.8, 0.8, 1.85);
  box(plane, 'boom', 0, 0.41, 0.74, 1.73, 1.85, 2.95);
  box(plane, 'boom', 0, 0.22, 1.03, 1.65, 2.95, 4);
  box(plane, 'wing', 0, 5.48, 2.25, 2.39, -1.06, 0.65);
  box(plane, 'elevator', 0, 1.8, 1.44, 1.54, 3.13, 4.09);
  box(plane, 'fin', 0, 0.07, 1.49, 2.8, 3.15, 4.2);
  box(plane, 'nose wheel', 0, 0.07, 0, 0.93, -2.02, -1.62);

  box(jet, 'radome', 0, 0.3, 1.45, 2.1, -6.9, -5.3);
  box(jet, 'nose', 0, 0.62, 1.2, 2.2, -5.3, -3.5);
  box(jet, 'cockpit', 0, 0.78, 1.12, 3.1, -3.5, -0.7);
  box(jet, 'body', 0, 1.33, 0.96, 2.5, -0.7, 3.2);
  box(jet, 'nozzle', 0, 0.66, 1.15, 2.3, 3.2, 5.75);
  box(jet, 'nose wheel', 0, 0.1, 0, 1.25, -4.16, -3.64);
  box(jet, 'wing', 0, 4.7, 1.66, 1.8, 0.9, 2.9);
  box(jet, 'strake', 0, 2.4, 1.66, 1.8, -1.2, 0.9);
  box(jet, 'tailplane', 0, 2.75, 1.62, 1.72, 3.6, 5.75);
  [-1, 1].forEach(function (s) {
    box(jet, 'wheel', s * 1.25, 0.13, 0, 1.25, 0.99, 1.71);
    box(jet, 'tank', s * 2.4, 0.17, 1.13, 1.66, -0.05, 3.2);
    box(jet, 'fin', s * 0.95, 0.36, 2.1, 4, 3, 4.95);
  });

  box(heli, 'nose', 0, 0.4, 0.76, 1.56, -2.55, -2.15);
  box(heli, 'nose', 0, 0.72, 0.56, 1.99, -2.15, -1.7);
  box(heli, 'cabin', 0, 0.9, 0.48, 2.27, -1.7, 0.95);
  box(heli, 'body', 0, 0.66, 0.6, 2.14, 0.95, 1.5);
  box(heli, 'body', 0, 0.41, 0.81, 1.98, 1.5, 2.05);
  box(heli, 'boom', 0, 0.22, 1.14, 1.76, 2.05, 2.6);
  box(heli, 'boom', 0, 0.16, 1.3, 1.66, 2.6, 5.95);
  box(heli, 'stabiliser', 0, 1.05, 1.49, 1.55, 3.69, 4.11);
  box(heli, 'fin', 0, 0.06, 0.85, 2.8, 5.15, 6.05);
  box(heli, 'tail rotor', -0.22, 0.04, 0.68, 2.48, 4.7, 6.5);
  box(heli, 'mast', 0, 0.28, 2.2, 3.17, -0.28, 0.28);
  [-1, 1].forEach(function (s) {
    box(heli, 'skid', s * 1.05, 0.056, 0, 0.35, -2, 1.4);
    box(heli, 'step', s * 1.04, 0.1, 0.32, 0.39, -1.15, 0.35);
    box(heli, 'end plate', s * 1.05, 0.04, 1.32, 1.86, 3.72, 4.22);
    box(plane, 'wheel', s * 1.05, 0.08, 0, 0.52, 0.19, 0.71);
    box(plane, 'gear', s * 0.7, 0.36, 0.22, 0.96, 0.39, 0.51);
    for (var i = 0; i < 6; i++) {
      var x = 0.42 + i * 0.5, y = 0.79 + i * 1.52 / 6;
      box(plane, 'strut', s * (x + 0.25), 0.26, y - 0.04, y + 0.3,
        -(i + 1) * 0.35 / 6 - 0.04, -i * 0.35 / 6 + 0.04);
    }
  });

  function register(mesh) {
    for (var i = meshes.length - 1; i >= 0; i--) {
      if (!meshes[i].parent) meshes.splice(i, 1);
    }
    if (meshes.indexOf(mesh) < 0) meshes.push(mesh);
  }

  // World boxes use the same horizontal axes as car.solidsNear. Project
  // all three axes so a slope or a bank also changes vertical clearance.
  function volumes(mesh) {
    var data = cache.get(mesh);
    if (!data) {
      var parts = mesh.name === 'helicopter' ? heli : mesh.name === 'fighter-jet' ? jet : plane;
      data = { parts: parts, matrix: null, boxes: parts.map(function (p) { return { part: p.part }; }) };
      cache.set(mesh, data);
    }
    mesh.updateWorldMatrix(true, false);
    var m = mesh.matrixWorld;
    if (data.matrix && data.matrix.equals(m)) return data.boxes;
    if (!data.matrix) data.matrix = new THREE.Matrix4();
    data.matrix.copy(m);
    var e = m.elements, yaw = Math.atan2(e[8], e[10]), c = Math.cos(yaw), s = Math.sin(yaw);
    for (var i = 0; i < data.parts.length; i++) {
      var p = data.parts[i], b = data.boxes[i];
      b.cos = c;
      b.sin = s;
      b.x = e[12] + e[0] * p.x + e[4] * p.y + e[8] * p.z;
      b.z = e[14] + e[2] * p.x + e[6] * p.y + e[10] * p.z;
      var y = e[13] + e[1] * p.x + e[5] * p.y + e[9] * p.z;
      var h = Math.abs(e[1]) * p.hx + Math.abs(e[5]) * p.hy + Math.abs(e[9]) * p.hz;
      b.minY = y - h;
      b.maxY = y + h;
      b.hx = Math.abs(c * e[0] - s * e[2]) * p.hx + Math.abs(c * e[4] - s * e[6]) * p.hy +
        Math.abs(c * e[8] - s * e[10]) * p.hz;
      b.hz = Math.abs(s * e[0] + c * e[2]) * p.hx + Math.abs(s * e[4] + c * e[6]) * p.hy +
        Math.abs(s * e[8] + c * e[10]) * p.hz;
    }
    return data.boxes;
  }

  function walk(pos, feet, slide) {
    for (var i = 0; i < meshes.length; i++) {
      var mesh = meshes[i];
      if (!mesh.parent) continue;
      var boxes = volumes(mesh), e = mesh.matrixWorld.elements;
      if (Math.abs(pos.x - e[12]) > 8 || Math.abs(pos.z - e[14]) > 8) continue;
      for (var j = 0; j < boxes.length; j++) {
        var b = boxes[j];
        if (b.minY < feet + 1.82 && b.maxY > feet) slide(b.x, b.z, b.cos, b.sin, b.hx, b.hz);
      }
    }
  }

  // Clip a camera segment against the actual vertical span of each
  // part. The wing can block the camera even when feet pass below it.
  function cameraFraction(from, to) {
    var dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    var answer = 1, margin = 0.14;
    meshes.forEach(function (mesh) {
      if (!mesh.parent || !mesh.visible || mesh.userData.playerPilot ||
          Math.abs(from.x - mesh.position.x) > Math.abs(dx) + 8 ||
          Math.abs(from.z - mesh.position.z) > Math.abs(dz) + 8) return;
      volumes(mesh).forEach(function (b) {
        var x = from.x - b.x, z = from.z - b.z;
        var enter = 0, exit = answer;
        function clip(pos, step, lo, hi) {
          if (Math.abs(step) < 1e-7) return pos >= lo && pos <= hi;
          var a = (lo - pos) / step, c = (hi - pos) / step;
          enter = Math.max(enter, Math.min(a, c));
          exit = Math.min(exit, Math.max(a, c));
          return enter <= exit;
        }
        if (clip(x * b.cos - z * b.sin, dx * b.cos - dz * b.sin, -b.hx - margin, b.hx + margin) &&
            clip(x * b.sin + z * b.cos, dx * b.sin + dz * b.cos, -b.hz - margin, b.hz + margin) &&
            clip(from.y, dy, b.minY - margin, b.maxY + margin)) answer = enter;
      });
    });
    return answer;
  }

  return { register: register, meshes: meshes, volumes: volumes, walk: walk, cameraFraction: cameraFraction };
})();
