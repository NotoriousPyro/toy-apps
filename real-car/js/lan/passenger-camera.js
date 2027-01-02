/* Real Car — what a passenger sees from his own seat: the car he rides in
 * with its own fitted cabin round him (js/models/cabin-occupants.js), the
 * driver drawn in his seat ahead of him, and his own body without the head
 * he looks out of.
 *
 * RC.lanPassengerCamera = { eye(mesh, seat), cabin(mesh, speed), head(rig, off) }
 *   eye    seat 1 front right, 2 rear left, 3 rear right -> where his eyes
 *          are, in the car's own coordinates, from the cabin's real seat
 *          anchors; only a seat without a drawn cushion keeps the old guessed
 *          offset from the driver's seat. A rear seat also leans inboard
 *          (and turns its sightline with it) so the road shows past the
 *          front seat; the yaw rides along as eye.yaw
 *   cabin  fits the car's own cabin (once) and keeps its dials at the car's
 *          speed (m/s); nothing of the car's outside is hidden or replaced
 *   head   takes the head off a figure, or puts it back */
window.RC = window.RC || {};
RC.lanPassengerCamera = (function () {
  'use strict';

  function wheel(mesh) {
    var door = RC.models.vehicleAccess.get(mesh, -1);
    return door ? door.seat : { x: -0.4, y: 0.6, z: -0.1 };
  }

  /* the guessed eye, for a seat the car draws no cushion for */
  function guessed(w, seat) {
    return { x: (seat % 2 ? -1 : 1) * (seat > 1 ? w.x + 0.18 : w.x),
      y: w.y + (seat > 1 ? 0.7 : 0.62), z: w.z + (seat > 1 ? 0.85 : 0) };
  }

  /* a rear passenger's lean: m inboard at most, m forward, and radians the
     sightline turns for each metre of it */
  var LEAN_MOST = 0.18, LEAN_AHEAD = 0.06, LEAN_TURN = 0.8;

  function eye(mesh, seat) {
    var occ = RC.models && RC.models.cabinOccupants;
    var at = occ && occ.eye(mesh, seat);
    var out = at || guessed(wheel(mesh), seat);
    /* A rear passenger leans inboard to see past the front seat, never as
       far as the middle, so both front seats stay in view; a little forward,
       and turned the way of the lean. A centre seat has nobody to lean past. */
    if (seat > 1 && out && out.x) {
      var outward = Math.sign(out.x);
      var lean = Math.min(LEAN_MOST, Math.abs(out.x) / 2);
      out.x -= outward * lean;
      out.z -= LEAN_AHEAD;
      out.yaw = (out.yaw || 0) - outward * lean * LEAN_TURN;
    }
    return out;
  }

  /* the car's own cabin, fitted once; its dials follow the car's speed */
  function cabin(mesh, speed) {
    var occ = RC.models && RC.models.cabinOccupants;
    if (!mesh || !occ) return;
    var rec = occ.of(mesh) || occ.fit(mesh);
    if (!rec || !rec.gauges) return;
    var fast = Math.abs(speed || 0);
    rec.gauges(speed || 0, Math.min(6500, 700 + fast % 12 * 380), 0);
  }

  function headless(solid) {
    var box = solid.geometry.boundingBox || (solid.geometry.computeBoundingBox(), solid.geometry.boundingBox);
    var neck = (box.min.y + (box.max.y - box.min.y) * 0.84).toFixed(4);
    var whole = solid.material, m = whole.clone();
    m.onBeforeCompile = function (shader, renderer) {
      if (whole.onBeforeCompile) whole.onBeforeCompile.call(m, shader, renderer);
      shader.vertexShader = 'varying float vHead;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\nvHead = step(' + neck + ', position.y);');
      shader.fragmentShader = 'varying float vHead;\n' + shader.fragmentShader.replace(
        'void main() {', 'void main() {\nif (vHead > 0.01) discard;');
    };
    var key = whole.customProgramCacheKey ? whole.customProgramCacheKey() : '';
    m.customProgramCacheKey = function () { return 'headless ' + key; };
    return m;
  }

  function head(rig, off) {
    var solid = rig.body, kept = solid.userData.heads;
    if (!off) {
      if (kept) solid.material = kept.on;
      return;
    }
    if (!kept) kept = solid.userData.heads = { on: solid.material, off: headless(solid) };
    solid.material = kept.off;
  }

  return { eye: eye, cabin: cabin, head: head };
})();
