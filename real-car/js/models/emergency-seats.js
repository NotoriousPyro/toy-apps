/* Real Car — rear crew and attendant seats in the emergency vehicles' own
 * compartments. Named objects on the drawn cushions are the single source of
 * the body, eye, foot and exit anchors used by cabin-occupants.js.
 *
 * RC.models.emergencySeats = { fit(root, model, kind), of(root) }
 * A fit record has anchors(model, seat), access(root, model, seat) and dispose().
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.emergencySeats = (function () {
  'use strict';

  var records = new WeakMap(), V = THREE.Vector3, UP = new THREE.Vector3(0, 1, 0);

  function object(parent, name, x, y, z) {
    var out = new THREE.Object3D();
    out.name = name;
    out.position.set(x, y, z);
    parent.add(out);
    return out;
  }

  function box(parent, part, size, material, x, y, z, yaw) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), material);
    mesh.userData.part = part;       /* unnamed: cockpit.weld batches it */
    mesh.position.set(x, y, z);
    if (yaw) mesh.rotation.y = yaw;
    parent.add(mesh);
    return mesh;
  }

  function tube(parent, part, radius, length, material, x, y, z) {
    var mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 10), material);
    mesh.userData.part = part;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function specification(kind, seat) {
    var side = seat === 2 ? -1 : 1;
    /* Each outer crew seat looks toward its own door, past the front occupant. */
    if (kind === 'firetruck') return { side: side, x: side * 0.72, y: 1.38, z: -1.43, yaw: -side * 0.35,
      eyeUp: 0.68, cushion: [0.46, 0.12, 0.24], back: [0.46, 0.56, 0.08, 0, 0.28, 0.09],
      head: [0.26, 0.14, 0.08, 0, 0.66, 0.09], base: [0.40, 0.60, 0.20, 0, -0.30, 0],
      pedals: { x: side * 0.72 + 0.07, y: 0.86, z: -1.75 },
      exit: { sill: [side, 1.0, -1.55], approach: [side * 1.55, 0, -1.58],
        step: [side, 0.42, -1.58], handhold: [side * 1.10, 1.45, -1.68] } };
    /* The same left bench, center cot and right equipment bay as
       patient-stretcher.js; these two places leave that center clear. */
    return { side: -1, x: -0.62, y: 0.98, z: seat === 2 ? 1.08 : 1.58, yaw: -Math.PI / 2,
      eyeUp: 0.68, cushion: [0.46, 0.12, 0.42], back: [0.46, 0.58, 0.10, 0, 0.30, 0.25],
      head: [0.28, 0.14, 0.09, 0, 0.68, 0.25], base: [0.40, 0.40, 0.34, 0, -0.20, 0],
      pedals: { x: -0.32, y: 0.70, z: seat === 2 ? 1.08 : 1.58 },
      exit: { sill: [-0.55, 0.50, 2.50], approach: [-0.65, 0, 3.05],
        step: [-0.55, 0.40, 2.56], handhold: [-0.075, 1.18, 2.52] } };
  }

  function seat(group, kind, number, materials, draw) {
    var s = specification(kind, number);
    var at = object(group, 'emergency-seat-' + number, s.x, s.y, s.z);
    at.rotation.y = s.yaw;
    if (draw) {
      box(group, 'cushion', s.cushion, materials.cloth, s.x, s.y - s.cushion[1] / 2, s.z, s.yaw);
      [['back', s.back, materials.cloth], ['head', s.head, materials.cloth],
        ['base', s.base, materials.plastic]].forEach(function (part) {
        var a = part[1], d = new V(a[3], a[4], a[5]).applyAxisAngle(UP, s.yaw);
        box(group, part[0], a, part[2], s.x + d.x, s.y + d.y, s.z + d.z, s.yaw);
      });
    }
    var eye = object(at, 'emergency-eye', 0, s.eyeUp, 0);
    var foot = new V(s.pedals.x - s.x, s.pedals.y - s.y, s.pedals.z - s.z).applyAxisAngle(UP, -s.yaw);
    var feet = object(at, 'emergency-feet', foot.x, foot.y, foot.z);
    feet.userData.aheadL = 0.02;
    feet.userData.aheadR = 0.01;
    var exit = { side: s.side };
    ['sill', 'approach', 'step', 'handhold'].forEach(function (name) {
      var p = s.exit[name];
      exit[name] = object(group, 'emergency-' + name + '-' + number, p[0], p[1], p[2]);
    });
    return { at: at, eye: eye, feet: feet, exit: exit };
  }

  /* A point in the frame that owns the fitted geometry, without walking and
     updating the whole vehicle every time a passenger camera asks for it. */
  function local(frame, at) {
    if (at.matrixAutoUpdate) at.updateMatrix();
    var out = new V().setFromMatrixPosition(at.matrix);
    for (var node = at.parent; node && node !== frame; node = node.parent) {
      if (node.matrixAutoUpdate) node.updateMatrix();
      out.applyMatrix4(node.matrix);
    }
    return out;
  }

  function inRoot(root, model, at) {
    var out = local(model, at);
    for (var node = model; node && node !== root; node = node.parent) {
      if (node.matrixAutoUpdate) node.updateMatrix();
      out.applyMatrix4(node.matrix);
    }
    return out;
  }

  function fit(root, model, kind) {
    if (records.has(root)) return records.get(root);
    if (!root || !model || kind !== 'ambulance' && kind !== 'firetruck') return null;
    var group = new THREE.Group();
    group.name = kind === 'firetruck' ? 'firetruck-crew-seats' : 'ambulance-attendant-seats';
    var materials = {
      cloth: new THREE.MeshLambertMaterial({ color: 0x46515e, emissive: 0x1c232c }),
      plastic: new THREE.MeshLambertMaterial({ color: 0x20262d, emissive: 0x101418 }),
      satin: new THREE.MeshLambertMaterial({ color: 0xaeb8bd, emissive: 0x2c3338 }),
      wall: new THREE.MeshLambertMaterial({ color: 0xe4e7e2, emissive: 0x3a3c3a }),
      screen: new THREE.MeshBasicMaterial({ color: 0x78a891 }),
      oxygen: new THREE.MeshLambertMaterial({ color: 0x2f7d55, emissive: 0x142c1e }),
      blanket: new THREE.MeshLambertMaterial({ color: 0xa8262c, emissive: 0x2a1012 })
    };
    model.add(group);
    var shared = kind === 'ambulance' && model.getObjectByName('patient-doorway'), seats = {};
    [2, 3].forEach(function (number) { seats[number] = seat(group, kind, number, materials, !shared); });
    var equipment = null;
    if (kind === 'firetruck') {
      box(group, 'crew-floor', [1.90, 0.04, 0.30], materials.plastic, 0, 0.76, -1.45);
    } else if (!shared) {
      /* The plinth meets the mission floor without overlapping it. This is
         the right wall patient-stretcher.js would draw when the cot docks;
         that code leaves it out when this fit is already present. */
      var rear = root.userData.size.z / 2 - 0.13, front = -0.35;
      var deep = rear - front, mid = (rear + front) / 2;
      box(group, 'compartment-wall', [0.03, 1.56, deep], materials.wall, 0.83, 1.38, mid);
      box(group, 'attendant-platform', [0.50, 0.22, 1.70], materials.plastic, -0.66, 0.47, 0.95);
      equipment = new THREE.Group();
      equipment.name = 'ambulance-equipment';
      group.add(equipment);
      box(equipment, 'lockers', [0.28, 0.30, 1.90], materials.satin, 0.67, 1.98, 0.90);
      [0.3, 0.9, 1.5].forEach(function (z) {
        box(equipment, 'locker-door', [0.012, 0.24, 0.02], materials.plastic, 0.524, 1.98, z);
        box(equipment, 'locker-handle', [0.018, 0.025, 0.12], materials.satin, 0.515, 1.94, z + 0.08);
      });
      box(equipment, 'monitor-shelf', [0.28, 0.04, 0.50], materials.satin, 0.67, 1.20, 1.15);
      box(equipment, 'monitor', [0.14, 0.28, 0.30], materials.plastic, 0.74, 1.36, 1.15);
      box(equipment, 'monitor-screen', [0.008, 0.18, 0.20], materials.screen, 0.664, 1.36, 1.15);
      box(equipment, 'blanket-shelf', [0.28, 0.04, 0.50], materials.satin, 0.67, 1.15, 0.55);
      box(equipment, 'blanket', [0.16, 0.34, 0.36], materials.blanket, 0.70, 1.34, 0.55);
      box(equipment, 'oxygen-bracket', [0.04, 0.08, 0.18], materials.satin, 0.80, 0.90, 0.10);
      tube(equipment, 'oxygen', 0.07, 0.50, materials.oxygen, 0.72, 0.90, 0.10);
      tube(equipment, 'oxygen-valve', 0.025, 0.08, materials.satin, 0.72, 1.18, 0.10);
    }
    var weld = RC.models.cockpit && RC.models.cockpit.weld;
    if (weld) {
      if (equipment) weld(equipment, true);
      weld(group, true);
    }
    group.traverse(function (o) {
      if (!o.isMesh) return;
      o.raycast = function () {};
      o.userData.noDent = true;
    });
    var record = { root: root, model: model, group: group, seats: seats,
      drawsCompartment: kind === 'ambulance' && !shared, disposed: false };
    record.anchors = function (frame, number) {
      var s = seats[number];
      if (!s) return null;
      var pedals = s.feet.position.clone();
      pedals.aheadL = s.feet.userData.aheadL;
      pedals.aheadR = s.feet.userData.aheadR;
      return { at: new V(), frame: s.at, eye: local(frame, s.eye), rim: null,
        pedals: pedals, yaw: s.at.rotation.y };
    };
    record.access = function (vehicle, frame, number) {
      var s = seats[number];
      if (!s) return null;
      var out = { missing: false, side: s.exit.side };
      ['sill', 'approach', 'step', 'handhold'].forEach(function (name) {
        out[name] = inRoot(vehicle, frame, s.exit[name]);
      });
      return out;
    };
    record.dispose = function () {
      if (record.disposed) return;
      record.disposed = true;
      if (group.parent) group.parent.remove(group);
      var geometries = [];
      group.traverse(function (o) {
        if (o.geometry && geometries.indexOf(o.geometry) < 0) geometries.push(o.geometry);
      });
      geometries.forEach(function (g) { if (g.dispose) g.dispose(); });
      Object.keys(materials).forEach(function (key) { materials[key].dispose(); });
      records.delete(root);
    };
    records.set(root, record);
    return record;
  }

  function of(root) { return root && records.get(root) || null; }

  return { fit: fit, of: of };
})();
