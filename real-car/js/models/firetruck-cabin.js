/* Real Car — the working driver's cab inside the actual fire engine.
 * Fitted lazily when somebody takes the truck, so traffic keeps its cheap
 * interior. The eye is an Object3D on the sprung chassis: camera.target
 * reads its world pose rather than applying the suspension a second time.
 *
 * RC.models.firetruckCabin = { fit(root), of(root), place(root),
 *   point(root, frame, side), target(root, pos, look, yaw, pitch, up),
 *   update(root, steeringAngle, carState), dispose(root) }
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.firetruckCabin = (function () {
  'use strict';

  var cabins = new WeakMap();

  /* The compact rear row needs the front cushions and their occupants a
     little nearer the windscreen. The wheel and cluster move with the eye so
     the driver keeps the same reach and instrument sight line. Returns where
     the crew stood before. */
  var FORWARD = 0.35;
  function makeRoomBehind(root, cabin) {
    var parent = cabin.group;
    parent.children.forEach(function (o) { if (o.name === 'cockpit-seat') o.position.z -= FORWARD; });
    cabin.eye.position.z -= FORWARD;
    cabin.point.z -= FORWARD;
    var wheel = parent.getObjectByName('cockpit-wheel');
    if (wheel) wheel.position.z -= FORWARD;
    var cluster = parent.getObjectByName('cockpit-cluster');
    if (cluster) { cluster.position.z -= FORWARD / 2; cluster.position.y += 0.10; }
    var bulkhead = parent.getObjectByName('rear-bulkhead');
    if (bulkhead) bulkhead.position.z = 0.93;
    return (root.crew || []).map(function (one) {
      var was = one.position.clone();
      one.position.z -= FORWARD;
      return { one: one, position: was };
    });
  }

  function fit(root) {
    if (!root || root.name !== 'fire-truck') return null;
    if (cabins.has(root)) return cabins.get(root);
    var c = RC.models.cockpit;
    if (!c) return null;
    var plain = root.getObjectByName('cab-interior'), packed = !!plain;
    var model = plain ? plain.parent : root;
    if (!model) return null;

    var group = new THREE.Group();
    group.name = 'firetruck-cabin';
    group.position.set(0, 0.74, -2.23);
    var dash = c.dashboard(), wheel = c.wheel(), seat = c.seat(), passenger = c.seat(), frame = c.frame(true);
    dash.name = 'cockpit-dashboard';
    dash.scale.x = 0.90;
    dash.position.set(-0.298, -0.25, packed ? 0.32 : -0.24);
    wheel.position.set(-0.27, packed ? -0.06 : -0.045, packed ? 0.07 : 0.27);
    if (packed) {
      /* Raise only the binnacle into the 20–30° band below the eye;
         the full dash body stays behind the packed windscreen. */
      var cluster = dash.getObjectByName('cockpit-cluster');
      if (cluster) {
        cluster.position.y = 0.18;
        cluster.position.z = -0.30;
      }
    }
    seat.position.x = -0.27;
    passenger.position.x = 0.83;
    frame.scale.set(1.15, packed ? 1 : 0.95, packed ? 0.68 : 1);
    frame.position.set(0, packed ? 0 : -0.05, packed ? 0 : -0.56);
    group.add(dash, wheel, seat, passenger, frame);

    var dark = c.upholstery(0x20262d, 4, false), trim = c.upholstery(0x4b535d, 3, false);
    function box(parent, name, w, h, d, material, x, y, z) {
      var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.name = name;
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    }

    var footwell = new THREE.Group();
    footwell.name = 'firetruck-footwell';
    /* The seat rails end at y = 0.04, so the pan meets them there. */
    box(footwell, 'floor-pan', 1.90, 0.04, 1.50, dark, 0, 0.02, -0.10);
    box(footwell, 'rear-bulkhead', 1.90, 0.67, 0.06, dark, 0, 0.335, 0.65);
    group.add(footwell);
    if (c.weld) c.weld(footwell);

    var radio = new THREE.Group();
    radio.name = 'firetruck-radio';
    radio.position.set(0.05, 0.48, -0.30);
    box(radio, 'radio-body', 0.28, 0.18, 0.12, dark, 0, 0, 0);
    box(radio, 'radio-display', 0.16, 0.055, 0.008,
      new THREE.MeshBasicMaterial({ color: 0x78a891 }), 0, 0.035, 0.064);
    [-0.09, 0.09].forEach(function (x) {
      var knob = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.018, 12), trim);
      knob.name = 'radio-knob';
      knob.rotation.x = Math.PI / 2;
      knob.position.set(x, -0.045, 0.069);
      radio.add(knob);
    });
    group.add(radio);

    var warning = new THREE.Group();
    warning.name = 'firetruck-warning-controls';
    warning.position.set(0.28, 0.83, -0.60);
    box(warning, 'warning-panel', 0.34, 0.16, 0.08, dark, 0, 0, 0);
    [0xff3828, 0xffb52e, 0x3989ff].forEach(function (colour, i) {
      box(warning, 'warning-button-' + i, 0.065, 0.055, 0.025,
        new THREE.MeshBasicMaterial({ color: colour }), (i - 1) * 0.09, 0, 0.052);
    });
    group.add(warning);

    if (c.weld) { c.weld(radio); c.weld(warning); }

    var eye = new THREE.Object3D();
    eye.name = 'firetruck-driver-eye';
    eye.position.set(-0.55, 1.2, 0);
    group.add(eye);
    model.add(group);
    if (plain) plain.visible = false;
    group.traverse(function (o) { if (o.isMesh) o.raycast = function () {}; });

    var cabin = { group: group, frame: model, eye: eye,
      point: new THREE.Vector3(-0.55, 0.52, 0.18).add(group.position),
      wheel: wheel.userData.wheel || null, gauges: dash.userData.updateGauges || null };
    if (RC.models.emergencySeats) {
      cabin.emergency = RC.models.emergencySeats.fit(root, model, 'firetruck');
      cabin.crew = makeRoomBehind(root, cabin);
    }
    cabins.set(root, cabin);
    return cabin;
  }

  function of(root) { return root && cabins.get(root) || null; }

  function place(root) {
    var cabin = of(root);
    return cabin ? { point: cabin.point.clone(), frame: cabin.frame } : null;
  }

  function point(root, frame, side) {
    var cabin = of(root);
    if (!cabin) return null;
    var at = cabin.point.clone();
    /* The passenger cushion mirrors the driver's across the cab centre. */
    if (side === 1) at.x = -at.x;
    if (frame && frame !== cabin.frame) {
      root.updateWorldMatrix(true, true);
      cabin.frame.localToWorld(at);
      frame.worldToLocal(at);
    }
    return at;
  }

  function target(root, outPos, outLook, yaw, pitch, up) {
    var cabin = of(root);
    if (!cabin) return false;
    root.updateWorldMatrix(true, true);
    cabin.eye.getWorldPosition(outPos);
    var q = cabin.eye.getWorldQuaternion(new THREE.Quaternion());
    if (up) up.set(0, 1, 0).applyQuaternion(q);
    var cp = Math.cos(pitch);
    outLook.set(Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp)
      .applyQuaternion(q).multiplyScalar(10).add(outPos);
    return true;
  }

  function update(root, angle, state) {
    var cabin = of(root);
    if (!cabin || !state) return;
    if (cabin.wheel) cabin.wheel.rotation.z = angle;
    if (cabin.gauges) cabin.gauges(state.speed, state.rpm, state.odometer, state.boost);
  }

  function dispose(root) {
    var cabin = of(root);
    if (!cabin) return;
    if (cabin.emergency) cabin.emergency.dispose();
    (cabin.crew || []).forEach(function (state) { state.one.position.copy(state.position); });
    var geometries = [], materials = [], maps = [];
    cabin.group.traverse(function (o) {
      if (o.geometry && geometries.indexOf(o.geometry) < 0) {
        geometries.push(o.geometry);
        if (o.geometry.dispose) o.geometry.dispose();
      }
      var ms = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      ms.forEach(function (m) {
        if (!m || materials.indexOf(m) >= 0) return;
        materials.push(m);
        /* These factories make their canvas maps per cab. The environment
           map and packed vehicle textures are shared and stay alive. */
        ['map', 'emissiveMap', 'bumpMap'].forEach(function (key) {
          var map = m[key];
          if (map && map.dispose && maps.indexOf(map) < 0) {
            maps.push(map);
            map.dispose();
          }
        });
        if (m.dispose) m.dispose();
      });
    });
    if (cabin.group.parent) cabin.group.parent.remove(cabin.group);
    var plain = root.getObjectByName('cab-interior');
    if (plain) plain.visible = true;
    cabins.delete(root);
  }

  return { fit: fit, of: of, place: place, point: point, target: target, update: update, dispose: dispose };
})();
