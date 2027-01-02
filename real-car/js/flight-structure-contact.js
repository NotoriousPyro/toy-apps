/* Real Car — a helicopter's body against a building as it now stands: the
 * drawn walls, glass and roof that are left (so an opening lets it through)
 * and, in the hospital, the floor slabs that are left.
 *
 * RC.flightStructure.contact(mesh, body) -> null while it is clear, else
 *   { point, normal (out of the structure, toward the aircraft),
 *     depth (how far to back out, m) }
 */
RC.flightStructure = (function () {
  'use strict';

  /* the cabin and the tail boom in the helicopter's own frame, m */
  var SIDE = 0.9, BELLY = 0.3, TOP = 2.2, NOSE = -2.4, REAR = 1.6;
  var BOOM_LOW = 1.2, BOOM_HIGH = 1.8, TAIL = 5.8;
  var REACH = 6.5;         /* from the mast to past the tail */
  var DEEPEST = 0.5;       /* m backed out of one contact at most */

  function v(x, y, z) { return new THREE.Vector3(x, y, z); }

  var corners = [];
  [-SIDE, SIDE].forEach(function (x) {
    [BELLY, TOP].forEach(function (y) {
      [NOSE, REAR].forEach(function (z) { corners.push(v(x, y, z)); });
    });
  });
  /* the six faces of the cabin, by corner, and the boom as one upright sheet */
  var panels = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]]
    .map(function (face) { return face.map(function (i) { return corners[i]; }); });
  panels.push([v(0, BOOM_LOW, REAR), v(0, BOOM_HIGH, REAR), v(0, BOOM_HIGH, TAIL), v(0, BOOM_LOW, TAIL)]);

  /* upright lines through the body, to find a floor slab that cuts it */
  var posts = [];
  [-SIDE, 0, SIDE].forEach(function (x) {
    [NOSE, -1, 0.4, REAR].forEach(function (z) { posts.push([v(x, BELLY, z), v(x, TOP, z)]); });
  });
  [3.7, TAIL].forEach(function (z) { posts.push([v(0, BOOM_LOW, z), v(0, BOOM_HIGH, z)]); });

  /* a drawn surface across the body */
  function skin(mesh, body, centre) {
    var world = panels.map(function (panel) {
      return panel.map(function (p) { return mesh.localToWorld(p.clone()); });
    });
    var area = new THREE.Box3();
    world.forEach(function (panel) { panel.forEach(function (p) { area.expandByPoint(p); }); });
    var faces = RC.rotorStrike.surfaces([body], area, centre, REACH);
    for (var i = 0; faces.length && i < world.length; i++) {
      var q = world[i], hit = RC.rotorStrike.contact(q[0], q[1], q[2], q[3], faces);
      if (hit) return { point: hit.point, normal: hit.normal };
    }
    return null;
  }

  /* the hospital's floors are not part of its shell */
  function slab(mesh, body) {
    if (body.name !== 'hospital' || !RC.hospitalFloors) return null;
    for (var i = 0; i < posts.length; i++) {
      var low = body.worldToLocal(mesh.localToWorld(posts[i][0].clone()));
      var high = body.worldToLocal(mesh.localToWorld(posts[i][1].clone()));
      var floors = RC.hospitalFloors.surfaces(low.x, low.z);
      for (var k = 0; k < floors.length; k++) {
        var y = floors[k];
        if (y <= low.y || y >= high.y) continue;
        var point = body.localToWorld(low.clone().lerp(high, (y - low.y) / (high.y - low.y)));
        return { point: point, normal: v(0, 1, 0) };
      }
    }
    return null;
  }

  function contact(mesh, body) {
    mesh.updateMatrixWorld();
    var centre = mesh.localToWorld(v(0, (BELLY + TOP) / 2, 0));
    var hit = skin(mesh, body, centre) || slab(mesh, body);
    if (!hit) return null;
    var n = hit.normal;
    if (n.dot(centre.clone().sub(hit.point)) < 0) n.negate();
    /* a floor or roof stops the climb; a wall the way over the ground */
    if (Math.abs(n.y) > 0.7) n.set(0, Math.sign(n.y), 0);
    else n.setY(0).normalize();
    var past = 0;
    corners.forEach(function (p) {
      past = Math.max(past, -mesh.localToWorld(p.clone()).sub(hit.point).dot(n));
    });
    hit.depth = Math.min(DEEPEST, past);
    return hit;
  }

  return { contact: contact };
})();
