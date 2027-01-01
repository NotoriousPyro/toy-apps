/* Real Car — what a passenger sees from his own seat: the cabin of the car
 * he rides in, with nobody's arms of his own on the wheel, and his own body
 * without the head he looks out of.
 *
 * RC.lanPassengerCamera = { eye(mesh, seat), cabin(mesh), head(rig, off) }
 *   eye    seat 1 front right, 2 rear left, 3 rear right -> where his eyes
 *          are, in the car's own coordinates
 *   cabin  shows the inside of this car instead of its outside, its dials at
 *          speed (m/s); null puts the outside back
 *   head   takes the head off a figure, or puts it back */
window.RC = window.RC || {};
RC.lanPassengerCamera = (function () {
  'use strict';

  var BACK = 0.85;     /* m the back seat is behind the front one */
  var LONG = 1.36;     /* the driver's cabin stretched to take a back seat */
  var NOSE = -1.38;    /* the foot of the windscreen, which stays put */

  var inside = null, shown = null, hidden = [];

  function wheel(mesh) {
    var door = RC.models.vehicleAccess.get(mesh, -1);
    return door ? door.seat : { x: -0.4, y: 0.6, z: -0.1 };
  }

  function eye(mesh, seat) {
    var w = wheel(mesh);
    /* in the back he sits a little inwards, to see past the headrest */
    return { x: (seat % 2 ? -1 : 1) * (seat > 1 ? w.x + 0.18 : w.x), y: w.y + (seat > 1 ? 0.7 : 0.62), z: w.z + (seat > 1 ? BACK : 0) };
  }

  function build() {
    var c = RC.models.cockpit, g = new THREE.Group();
    g.name = 'passenger-cabin';
    var dash = c.dashboard();
    g.userData = { gauges: dash.userData && dash.userData.updateGauges };
    g.add(dash, c.wheel());
    [0, BACK].forEach(function (z) {
      [0, 0.56].forEach(function (x) {
        var seat = c.seat();
        seat.position.set(x, 0, z);
        g.add(seat);
      });
    });
    var frame = c.frame();
    frame.scale.z = LONG;
    frame.position.z = NOSE * (1 - LONG);
    g.add(frame);
    return g;
  }

  function cabin(mesh, speed) {
    if (shown && shown !== mesh) {
      hidden.forEach(function (o) { o.visible = true; });
      hidden = [];
      shown.remove(inside);
      shown = null;
    }
    if (!mesh) return;
    if (!shown) {
      if (!inside) inside = build();
      var w = wheel(mesh);
      /* the driver's eye in the cabin is at height 1.2 */
      inside.position.set(0, w.y + 0.62 - 1.2, w.z);
      mesh.add(inside);
      shown = mesh;
    }
    var fast = Math.abs(speed || 0);
    if (inside.userData.gauges) inside.userData.gauges(speed || 0, Math.min(6500, 700 + fast % 12 * 380), 0);
    /* every frame: the car's own drawing may show a part again */
    mesh.children.forEach(function (o) {
      if (o === inside || !o.visible) return;
      o.visible = false;
      hidden.push(o);
    });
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
