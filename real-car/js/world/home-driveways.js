/* Real Car — js/world/home-driveways.js: drives from the street to the
 * houses on the town's plots (city-lots.js), and the cars standing on some
 * of them. Same data in, same drives and cars out: saves and LAN machines
 * agree. Loads after city-lots.js and before the world is built.
 *
 * A drive is a row of RC.data.serviceDrives with home: true, so roads.js
 * drops the kerb for it and models/service-drive.js knows its place. A car
 * is an ordinary entry of RC.data.parkedCars (edgeId 'drive', t the plot's
 * id): it is entered, stolen, damaged and shared like any parked car.
 *
 * RC.homeDriveways.drives = [{ id, row, car }]  car: the entry, or null
 * RC.homeDriveways.build(root)  adds the drives, one mesh for each surface
 */
window.RC = window.RC || {};
RC.homeDriveways = (function () {
  'use strict';

  var LINES = [-500, -400, -300, -200, -100], ARTERIAL = -300;
  var SURFACES = ['concrete', 'asphalt', 'gravel', 'paving'];
  var MODELS = ['sedan', 'hatch', 'estate', 'coupe', 'sedan', 'van'];
  var COLOURS = [0x4f86c6, 0xb8bcc0, 0x2e3438, 0x8c3a3a, 0x3f6b4f, 0xd9d4c7, 0x6a4f8c];
  var drives = [];

  function hash(text) {
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    return (h ^ (h >>> 13)) >>> 0;
  }

  /* not across a corner or the zebra before it */
  function clearOfCorners(p) {
    var along = Math.abs(p.inX) > 0.5 ? p.z : p.x;
    return LINES.every(function (l) {
      return Math.abs(along - l) > (l === ARTERIAL ? 8 : 6) + 8 + p.width / 2;
    });
  }

  function plan(lot, h) {
    var d = lot.footprint.z1, drive = lot.drive;
    var row = { home: true, surface: SURFACES[h % 4], wear: true,
      width: (h >>> 2) % 3 ? 3.4 : 4.8 };
    /* against the far edge of a wide space there is no room to open a door */
    var across = (drive.x0 + drive.x1) / 2;
    row.lot = lot.toWorld(across, Math.max(drive.z0, d - 6));
    var p = RC.models.serviceDrive.plan(row);
    /* a corner plot's side street may be nearer: the drive goes to its own */
    var out = { x: lot.toWorld(0, 1).x - lot.x, z: lot.toWorld(0, 1).z - lot.z };
    if (!p || -(p.inX * out.x + p.inZ * out.z) < 0.99 || !clearOfCorners(p)) return null;
    return { row: row, plan: p, across: across, front: d };
  }

  function car(lot, made, h) {
    if ((h >>> 5) % 5 > 1) return null;          /* two drives in five */
    var at = lot.toWorld(made.across, made.front - 2.4);
    var model = MODELS[(h >>> 9) % MODELS.length];
    var face = lot.rotationY + ((h >>> 13) % 3 ? 0 : Math.PI);   /* mostly nose in */
    var entry = { edgeId: 'drive', t: lot.id, x: at.x, z: at.z,
      rotationY: Math.atan2(Math.sin(face), Math.cos(face)), model: 'vehicles.' + model };
    if (model !== 'van') entry.variant = COLOURS[(h >>> 17) % COLOURS.length];
    return entry;
  }

  /* a car at the kerb across the mouth of a drive */
  function inTheWay(entry, p) {
    var dx = entry.x - p.x, dz = entry.z - p.z;
    var inward = dx * p.inX + dz * p.inZ, side = Math.abs(dx * p.inZ - dz * p.inX);
    return inward > -3 && inward < 1 && side < p.width / 2 + 2.6;
  }

  function add() {
    var data = RC.data, lots = RC.cityLots && RC.cityLots.parcels;
    if (!lots || !data.parkedCars || !RC.models || !RC.models.serviceDrive) return;
    var mouths = [];
    data.serviceDrives = data.serviceDrives || [];
    lots.forEach(function (lot) {
      if (!lot.built || !lot.drive) return;
      var h = hash(lot.id), made = plan(lot, h);
      if (!made) return;
      data.serviceDrives.push(made.row);
      mouths.push(made.plan);
      drives.push({ id: lot.id, row: made.row, car: car(lot, made, h) });
    });
    /* in place: others hold this list */
    for (var i = data.parkedCars.length - 1; i >= 0; i--) {
      var e = data.parkedCars[i];
      if (mouths.some(function (p) { return inTheWay(e, p); })) data.parkedCars.splice(i, 1);
    }
    drives.forEach(function (d) { if (d.car) data.parkedCars.push(d.car); });
  }

  function build(root) {
    var bySurface = {};
    drives.forEach(function (d) {
      var group = RC.models.serviceDrive(d.row);
      if (!group) return;
      group.updateMatrixWorld(true);
      var mesh = group.children[0];
      mesh.geometry.applyMatrix4(mesh.matrixWorld);
      (bySurface[d.row.surface] = bySurface[d.row.surface] || []).push(mesh);
    });
    Object.keys(bySurface).forEach(function (surface) {
      var meshes = bySurface[surface], geo = new THREE.BufferGeometry();
      ['position', 'normal', 'uv', 'color'].forEach(function (name) {
        var size = meshes[0].geometry.attributes[name].itemSize, all = [];
        meshes.forEach(function (m) {
          var a = m.geometry.attributes[name].array;
          for (var i = 0; i < a.length; i++) all.push(a[i]);
        });
        geo.setAttribute(name, new THREE.Float32BufferAttribute(all, size));
      });
      var one = new THREE.Mesh(geo, meshes[0].material);
      one.name = 'home-drives-' + surface;
      one.userData.kind = 'sidewalk';            /* wheels and feet stand on it */
      one.receiveShadow = true;
      root.add(one);
      meshes.forEach(function (m) { m.geometry.dispose(); });
    });
  }

  add();
  return { drives: drives, build: build };
})();
