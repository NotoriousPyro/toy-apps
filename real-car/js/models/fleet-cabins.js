/* Real Car — lazy, family-fitted interiors for the actual road-car shells.
 * The packed body keeps its own glass, doors, damage and crew. Only the car
 * being driven or inspected pays for the shared cockpit parts and trim.
 *
 * RC.models.fleetCabins = { fit(root), of(root), family(root), place(root),
 *   point(root, frame, side), target(root, pos, look, yaw, pitch, up),
 *   update(root, steeringAngle, carState), dispose(root) }
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.fleetCabins = (function () {
  'use strict';

  var cabins = new WeakMap();
  var MIRROR_AHEAD = 0.70;  /* m before the eye: how big and high the mirror looks */
  var MIRROR_ROOM = 0.27;   /* of a metre ahead: half the mirror and a margin */
  var GLASS_GAP = 0.04;     /* m between the windscreen and the mirror */
  var FAMILIES = {
    sedan: { scale: 0.90, y: 0, z: 0, wheel: 1 },
    hatch: { scale: 0.88, y: 0.02, z: 0.02, wheel: 0.95 },
    coupe: { scale: 0.88, y: -0.08, z: 0.28, wheel: 0.85 },
    estate: { scale: 0.92, y: 0.02, z: 0.04, wheel: 1 },
    cruiser: { scale: 0.94, y: 0.01, z: -0.02, wheel: 0.95, eyeOffset: [0, 0, 0.12] },
    van: { scale: 1, y: 0.15, z: -0.35, wheel: 1.05,
      seatOffset: [0, 0, -0.15], wheelOffset: [0, -0.04, -0.10], eyeOffset: [0, 0, 0],
      clusterY: -0.025 },                  /* any higher and its dash hides the dials */
    ambulance: { scale: 0.95, y: 0.43, z: -0.45, wheel: 1,
      seatOffset: [0, 0, -0.35], wheelOffset: [0, 0, -0.15], eyeOffset: [0, -0.11, 0] }
  };

  function family(root) {
    if (!root) return null;
    var body = root.getObjectByName('body'), model = body && body.parent;
    return model && model.userData.cabinKind || root.userData.cabinKind || root.userData.variant || {
      'traffic-sedan': 'sedan', 'police-cruiser': 'cruiser', van: 'van', ambulance: 'ambulance'
    }[root.name] || null;
  }

  function lamp(colour) { return new THREE.MeshBasicMaterial({ color: colour }); }

  /* Small, named equipment groups. They use the shared cabin materials and
     are built only inside the active cab, never into the traffic fleet. */
  function equipment(kind) {
    return function (parts) {
      var m = RC.cabinMaterials(), c = RC.models.cockpit;
      function group(name, parent, x, y, z) {
        var g = new THREE.Group();
        g.name = name;
        /* the cockpit stands left of the car's middle, to put the wheel before
           the driver: what is fitted behind it goes back to the middle */
        if (parent === parts.group) x = -parent.position.x / parent.scale.x;
        g.position.set(x || 0, y || 0, z || 0);
        parent.add(g);
        return g;
      }
      function box(parent, name, w, h, d, material, x, y, z) {
        var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
        mesh.name = name;
        mesh.position.set(x || 0, y || 0, z || 0);
        parent.add(mesh);
        return mesh;
      }
      function finish(g) {
        if (c.weld) c.weld(g);
        g.traverse(function (o) {
          if (!o.isMesh) return;
          o.raycast = function () {};
          o.userData.noDent = true;
        });
      }
      function bench(g, name, z, width) {
        box(g, name + '-cushion', width, 0.16, 0.52, m.cloth, 0, 0.47, z);
        box(g, name + '-back', width, 0.55, 0.12, m.cloth, 0, 0.77, z + 0.27);
      }
      var g;
      if (kind === 'cruiser' || kind === 'ambulance') {
        g = group(kind + '-radio', parts.dash, 0.18, 0.73, -0.74);
        box(g, 'radio-body', 0.36, 0.18, 0.10, m.plastic, 0, 0, 0);
        box(g, 'radio-display', 0.17, 0.055, 0.012, lamp(0x78a891), -0.07, 0.035, 0.056);
        [0xff3828, 0x3989ff].forEach(function (colour, i) {
          box(g, 'radio-button-' + i, 0.055, 0.045, 0.018, lamp(colour), 0.07 + i * 0.07, 0.035, 0.059);
        });
        finish(g);
      }
      if (kind === 'cruiser') {
        g = group('cruiser-laptop', parts.dash, 0.55, 0.86, -0.55);
        var screen = box(g, 'laptop-screen', 0.34, 0.23, 0.025, m.rubber, 0, 0, 0);
        screen.rotation.x = -0.24;
        box(g, 'laptop-display', 0.29, 0.18, 0.008, lamp(0x31546e), 0, 0, 0.017).rotation.x = -0.24;
        box(g, 'laptop-keyboard', 0.34, 0.025, 0.24, m.satin, 0, -0.14, 0.09);
        finish(g);
        g = group('cruiser-partition', parts.group, 0, 0, 0);
        box(g, 'partition-screen', 1.40, 0.72, 0.025, m.rubber, 0, 0.93, 0.93);
        [-0.72, 0.72].forEach(function (x) { box(g, 'partition-post', 0.05, 1.10, 0.06, m.satin, x, 0.72, 0.93); });
        bench(g, 'cruiser-rear-seat', 1.34, 1.34);
        finish(g);
      } else if (kind === 'ambulance') {
        g = group('ambulance-warning-controls', parts.dash, 0.24, 0.84, -0.72);
        box(g, 'warning-panel', 0.38, 0.16, 0.08, m.plastic, 0, 0, 0);
        [0xff3828, 0xffb52e, 0x3989ff].forEach(function (colour, i) {
          box(g, 'warning-button-' + i, 0.07, 0.055, 0.022, lamp(colour), (i - 1) * 0.11, 0, 0.051);
        });
        finish(g);
        g = group('ambulance-bulkhead', parts.group, 0, 0, 0);
        box(g, 'bulkhead-lower', 1.55, 0.72, 0.08, m.plastic, 0, 0.40, 1.10);
        box(g, 'bulkhead-window', 0.72, 0.38, 0.025, m.rubber, 0, 1.03, 1.10);
        [-0.60, 0.60].forEach(function (x) { box(g, 'bulkhead-cabinet', 0.32, 0.64, 0.20, m.satin, x, 0.48, 1.18); });
        finish(g);
      } else if (kind === 'van') {
        g = group('van-clipboard', parts.dash, 0.48, 0.82, -0.70);
        box(g, 'clipboard-back', 0.28, 0.20, 0.025, m.rubber, 0, 0, 0);
        box(g, 'clipboard-paper', 0.23, 0.15, 0.008, m.headlining, 0, 0, 0.017);
        finish(g);
        g = group('van-cargo-fitments', parts.group, 0, 0, 0);
        /* a crew bench, with the load behind its bulkhead */
        bench(g, 'van-rear-seat', 1.35, 1.36);
        box(g, 'van-rear-seat-base', 1.28, 0.39, 0.40, m.plastic, 0, 0.195, 1.37);
        box(g, 'cargo-bulkhead', 1.56, 1.22, 0.08, m.plastic, 0, 0.73, 1.76);
        box(g, 'cargo-bulkhead-window', 0.64, 0.36, 0.025, m.rubber, 0, 1.10, 1.715);
        [0.40, 0.80].forEach(function (y) { box(g, 'cargo-shelf', 1.46, 0.08, 0.42, m.satin, 0, y, 2.10); });
        finish(g);
      } else {
        g = group(kind + '-rear-fitments', parts.group, 0, 0, 0);
        if (kind === 'coupe') {
          [-0.34, 0.34].forEach(function (x) {
            box(g, 'coupe-rear-cushion', 0.54, 0.14, 0.42, m.cloth, x, 0.40, 1.12);
            box(g, 'coupe-rear-back', 0.54, 0.42, 0.10, m.cloth, x, 0.66, 1.36);
          });
          g = group('coupe-drive-selector', parts.dash, 0.18, 0.73, -0.70);
          box(g, 'selector-base', 0.16, 0.07, 0.08, m.rubber, 0, 0, 0);
          box(g, 'selector-knob', 0.055, 0.055, 0.055, m.satin, 0, 0.055, 0);
          finish(g);
          g = parts.group.getObjectByName('coupe-rear-fitments');
        } else if (kind === 'hatch') {
          bench(g, 'hatch-rear-seat', 1.10, 1.30);
          box(g, 'hatch-parcel-shelf', 1.34, 0.06, 0.50, m.plastic, 0, 0.83, 1.62);
        } else if (kind === 'estate') {
          bench(g, 'estate-rear-seat', 1.36, 1.42);
          box(g, 'estate-cargo-cover', 1.44, 0.06, 0.72, m.plastic, 0, 0.74, 2.02);
        } else {
          bench(g, 'sedan-rear-seat', 1.18, 1.36);
        }
        finish(g);
      }
    };
  }

  function profile(kind, screen) {
    var f = FAMILIES[kind], scale = f.scale;
    var at = { x: -0.24 * scale, y: f.y, z: f.z };
    function point(x, y, z, offset) {
      offset = offset || [0, 0, 0];
      return { x: x * scale + at.x + offset[0], y: y + at.y + offset[1], z: z + at.z + offset[2] };
    }
    var anchors = {
      seat: point(-0.28, 0.5, 0.18, f.seatOffset),
      passengerSeat: point(0.76, 0.5, 0.18, f.seatOffset),
      eye: point(-0.28, 1.2, 0, f.eyeOffset),
      rim: point(-0.28, RC.models.cockpit.rim.y, RC.models.cockpit.rim.z, f.wheelOffset), pedals: point(-0.28, 0.12, -0.9),
      doorLeft: null, doorRight: null
    };
    return { name: 'fleet-cabin-' + kind, scale: scale, at: at, screen: screen, anchors: anchors,
      driver: false, wheelScale: f.wheel, dashOffset: f.dashOffset || [-at.x, 0, 0],
      clusterOffset: f.clusterOffset || [at.x, f.clusterY || 0, 0], wheelOffset: f.wheelOffset,
      seatOffset: f.seatOffset, pillarRadius: kind === 'van' || kind === 'ambulance' ? 0.025 : 0.022,
      equipment: equipment(kind) };
  }

  /* How far aside, per metre ahead, the driver's view still holds the mirror:
     an upright phone is narrow. */
  function viewSide() {
    var camera = RC.camera && RC.camera.camera;
    return camera ? Math.tan(camera.fov * Math.PI / 360) * camera.aspect - MIRROR_ROOM : Infinity;
  }

  /* The mirror looks as if it hung in the middle of the car, MIRROR_AHEAD of
     the eye, but no further aside than `side`. It is drawn nearer on that line
     of sight, and smaller to match, so that it is inside the windscreen, and
     its stalk runs up to the glass. */
  function hangMirror(cabin, side) {
    var model = cabin.model, mirror = model.getObjectByName('cockpit-mirror');
    var stalk = model.getObjectByName('cockpit-mirror-stalk');
    if (!mirror || !stalk) return;
    var eye = cabin.fitted.anchors.eye, post = model.userData.screen.post;
    var foot = post[0], head = post[1];
    var rake = (head[2] - foot[2]) / (head[1] - foot[1]);
    function glass(y) { return foot[2] + (y - foot[1]) * rake; }
    var aside = Math.min(-eye.x, side * MIRROR_AHEAD);
    var up = Math.min(0.22, head[1] - 0.08 - eye.y);
    var near = (eye.z - GLASS_GAP - glass(eye.y)) / (MIRROR_AHEAD + up * rake);
    var at = new THREE.Vector3(eye.x + aside * near, eye.y + up * near, eye.z - MIRROR_AHEAD * near);
    var size = 0.75 * near;
    var from = at.clone().setY(at.y + 0.04 * size);
    var top = Math.max(from.y + 0.02, head[1] - 0.02);
    var to = new THREE.Vector3(at.x, top, glass(top));
    model.updateWorldMatrix(true, true);
    [at, from, to].forEach(function (p) { mirror.parent.worldToLocal(model.localToWorld(p)); });
    mirror.position.copy(at);
    mirror.scale.setScalar(size);
    var run = to.clone().sub(from);
    stalk.position.copy(from).add(to).multiplyScalar(0.5);
    stalk.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), run.clone().normalize());
    stalk.scale.set(size, run.length() / stalk.geometry.parameters.height, size);
    cabin.mirrorSide = side;
  }

  function fit(root) {
    if (cabins.has(root)) return cabins.get(root);
    if (!root || root.name === 'fire-truck' || !RC.fittedCabin) return null;
    if (root.userData.unmerge) root.userData.unmerge();
    var kind = family(root);
    if (!FAMILIES[kind]) return null;
    if (RC.models.sedanParts) RC.models.sedanParts.attachRoad(root);
    var body = root.getObjectByName('body'), model = body && body.parent;
    var screen = model && model.userData.screen;
    if (!model || !screen) return null;
    var fitted = RC.fittedCabin.fit(model, profile(kind, screen));
    if (!fitted) return null;
    if (kind === 'ambulance' && RC.models.emergencySeats) {
      fitted.emergency = RC.models.emergencySeats.fit(root, model, kind);
    }
    fitted.group.userData.family = kind;
    ['doorLeft', 'doorRight'].forEach(function (name) {
      var door = model.getObjectByName(name);
      if (door) fitted.anchors[name] = { x: door.position.x, y: door.position.y, z: door.position.z };
    });
    var eye = new THREE.Object3D();
    eye.name = 'fleet-driver-eye';
    eye.position.set(fitted.anchors.eye.x, fitted.anchors.eye.y, fitted.anchors.eye.z);
    model.add(eye);
    var crew = (root.crew || []).map(function (one) {
      var state = { one: one, position: one.position.clone() };
      var at = root.crew.indexOf(one) === 1 ? fitted.anchors.passengerSeat : fitted.anchors.seat;
      if (one.parent && one.parent !== model) {
        model.updateWorldMatrix(true, false);
        one.parent.updateWorldMatrix(true, false);
        var world = model.localToWorld(new THREE.Vector3(at.x, at.y, at.z));
        one.position.copy(one.parent.worldToLocal(world));
      } else one.position.set(at.x, at.y, at.z);
      return state;
    });
    var cabin = { root: root, model: model, family: kind, fitted: fitted, eye: eye, crew: crew };
    hangMirror(cabin, viewSide());
    cabins.set(root, cabin);
    return cabin;
  }

  function of(root) { return root && cabins.get(root) || null; }

  function place(root) {
    var cabin = of(root);
    if (!cabin) return null;
    var a = cabin.fitted.anchors, wheelScale = FAMILIES[cabin.family].wheel;
    return { point: new THREE.Vector3(a.seat.x, a.seat.y, a.seat.z), frame: cabin.model,
      rim: { x: a.rim.x, y: a.rim.y, z: a.rim.z, r: RC.models.cockpit.rim.r * wheelScale, tilt: RC.models.cockpit.rim.tilt },
      pedals: a.pedals ? new THREE.Vector3(a.pedals.x, a.pedals.y, a.pedals.z) : null };
  }

  function point(root, frame, side) {
    var cabin = of(root);
    if (!cabin) return null;
    var anchors = cabin.fitted.anchors, a = side === 1 ? anchors.passengerSeat : anchors.seat;
    var at = new THREE.Vector3(a.x, a.y, a.z);
    if (frame && frame !== cabin.model) {
      root.updateWorldMatrix(true, true);
      cabin.model.localToWorld(at);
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
    var fitted = cabin.fitted;
    if (fitted.wheel) fitted.wheel.rotation.z = angle;
    if (fitted.gauges) fitted.gauges(state.speed, state.rpm, state.odometer, state.boost);
    var inside = RC.camera && RC.camera.getMode && RC.camera.getMode() === 'cockpit';
    RC.fittedCabin.view(fitted, inside);
    var side = inside ? viewSide() : cabin.mirrorSide;
    if (side !== cabin.mirrorSide) hangMirror(cabin, side);
  }

  function dispose(root) {
    var cabin = of(root);
    if (!cabin) return;
    cabin.crew.forEach(function (state) { state.one.position.copy(state.position); });
    if (cabin.eye.parent) cabin.eye.parent.remove(cabin.eye);
    if (cabin.fitted.emergency) cabin.fitted.emergency.dispose();
    RC.fittedCabin.dispose(cabin.model);
    if (RC.models.driveByArm && RC.models.driveByArm.forget) RC.models.driveByArm.forget(root);
    cabins.delete(root);
  }

  return { fit: fit, of: of, family: family, place: place, point: point,
    target: target, update: update, dispose: dispose };
})();
