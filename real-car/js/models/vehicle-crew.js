/* Real Car — js/models/vehicle-crew.js: the people on the seats of traffic
 * and service vehicles: the street's own characters, dressed for the job and
 * posed sitting.
 *
 * RC.models.vehicleCrew = {
 *   seat(role, variant, driving)  a place, origin on its cushion, facing -Z;
 *                          role 'firefighter', 'officer', 'paramedic',
 *                          'courier' or 'civilian'
 *   show(seat, on)         who is on it is made the first time he shows
 *   figure(seat)           a rigged copy of him, sitting: { figure, rig },
 *                          figure at the seat's origin. Null without assets
 *   release(seat)          takes him out for good: figure(seat) placed in the
 *                          world where he sat, and the seat stays empty
 *   vacate(seat)           gone for good, with nobody to put anywhere
 * }
 * Seats of one role and variant share their posed meshes: coarser from MID
 * metres, not drawn from further than FAR. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.vehicleCrew = (function () {
  'use strict';

  /* metres: a coarser figure from MID, none from FAR */
  var MID = 14, FAR = 60;
  /* what is merged into one point of the coarser figure: a cube of this side
     and a patch of the texture this part of it across */
  var CELL = 0.065, PATCH = 1 / 8;
  var LOOKS = {
    paramedic: { coat: 0xd9e021, trousers: 0x1d2a44 },
    courier: { coat: 0x4a6072, trousers: 0x252a33 }
  };
  var posed = {};

  function dress(figure, role, variant) {
    var look = role === 'firefighter' ? RC.models.firefighter.LOOK : LOOKS[role];
    var palettes = RC.data && RC.data.pedestrianPalettes;
    if (role === 'civilian' && palettes && palettes.length) look = palettes[variant % palettes.length];
    if (look) RC.pedestrians.dress(figure, look);
  }

  /* somebody rigged and sitting at the origin, or null */
  function person(role, variant, driving) {
    var characters = RC.models.characters;
    var figure = characters && (role === 'officer' ? characters.officer() : characters.pedestrian(variant));
    if (!figure) return null;
    var src = null;
    figure.traverse(function (o) { if (o.isMesh && !src) src = o; });
    if (!src || !src.geometry.getIndex()) return null;
    var made = characters.skin(src, figure.name);
    if (!made) return null;
    made.skinned.name = 'cabin-crew';
    made.pivot.position.copy(src.position);
    made.pivot.quaternion.copy(src.quaternion);
    made.pivot.scale.copy(src.scale);
    src.parent.add(made.pivot);
    src.parent.remove(src);
    src.geometry.dispose();
    dress(figure, role, variant);
    if (role === 'firefighter') RC.models.firefighter.wear(figure, made);
    figure.rotation.order = 'YXZ';
    RC.models.driveByArm.sit(figure, made.rig, new THREE.Object3D(), new THREE.Vector3(), driving ? 0 : null);
    return { figure: figure, rig: made.rig };
  }

  /* the sitting figure as plain meshes: no bones to move, cheap to draw */
  function bake(figure) {
    var out = new THREE.Group(), v = new THREE.Vector3(), meshes = [];
    figure.updateMatrixWorld(true);
    figure.traverse(function (o) { if (o.isMesh) meshes.push(o); });
    meshes.forEach(function (o) {
      var geometry = o.geometry.clone();
      var from = o.geometry.getAttribute('position'), to = geometry.getAttribute('position');
      var body = o.isSkinnedMesh;
      if (body) {
        o.skeleton.update();
        for (var i = 0; i < from.count; i++) {
          o.applyBoneTransform(i, v.fromBufferAttribute(from, i));
          to.setXYZ(i, v.x, v.y, v.z);
        }
        geometry.deleteAttribute('skinIndex');
        geometry.deleteAttribute('skinWeight');
        geometry.morphAttributes = {};
        geometry.computeVertexNormals();
      }
      geometry.applyMatrix4(o.matrixWorld);
      var mesh = new THREE.Mesh(geometry, o.material);
      mesh.name = 'cabin-crew';      /* a parked car leaves these out */
      mesh.receiveShadow = true;
      mesh.userData.body = body;     /* not his helmet */
      out.add(mesh);
    });
    return out;
  }

  /* The same shape from fewer points: those close together on the body and
     on the texture become the first of them. */
  function coarse(geometry) {
    var at = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
    var index = geometry.getIndex().array, kept = {}, to = [], out = [];
    for (var i = 0; i < at.count; i++) {
      var key = [Math.round(at.getX(i) / CELL), Math.round(at.getY(i) / CELL), Math.round(at.getZ(i) / CELL),
        uv ? Math.round(uv.getX(i) / PATCH) : 0, uv ? Math.round(uv.getY(i) / PATCH) : 0].join();
      if (kept[key] === undefined) kept[key] = i;
      to.push(kept[key]);
    }
    for (var t = 0; t < index.length; t += 3) {
      var a = to[index[t]], b = to[index[t + 1]], c = to[index[t + 2]];
      if (a !== b && b !== c && a !== c) out.push(a, b, c);
    }
    var made = new THREE.BufferGeometry();
    Object.keys(geometry.attributes).forEach(function (name) { made.setAttribute(name, geometry.attributes[name]); });
    made.setIndex(out);
    return made;
  }

  /* the posed figure for near, and the one for further off */
  function levels(figure) {
    var near = bake(figure), mid = near.clone();
    mid.children.forEach(function (mesh) {
      if (mesh.userData.body) mesh.geometry = coarse(mesh.geometry);
    });
    return { near: near, mid: mid };
  }

  function seat(role, variant, driving) {
    var place = new THREE.Group();
    place.name = 'cabin-seat';
    place.visible = false;
    /* victimType: who a shared event reports when this seat is struck */
    place.userData = { role: role, variant: variant, driving: !!driving, gone: false,
      victimType: role === 'officer' ? 'officer' : null };
    return place;
  }

  /* somebody seated, singly and as car-lod.js batches them: for the shaders */
  function sample() {
    var place = seat('civilian', 0, true), group = new THREE.Group();
    show(place, true);
    group.add(place);
    place.traverse(function (o) {
      if (!o.isMesh) return;
      var batch = new THREE.InstancedMesh(o.geometry, o.material, 1);
      batch.receiveShadow = o.receiveShadow;
      group.add(batch);
    });
    return group;
  }

  function fill(place) {
    var who = place.userData;
    if (place.children.length) return;
    var key = [who.role, who.variant, who.driving].join();
    if (!posed[key]) {
      var made = person(who.role, who.variant, who.driving);
      if (!made) return;
      posed[key] = levels(made.figure);
    }
    var lod = new THREE.LOD();
    lod.addLevel(posed[key].near.clone(), 0);     /* clones share geometry and material */
    lod.addLevel(posed[key].mid.clone(), MID);
    lod.addLevel(new THREE.Object3D(), FAR);
    place.add(lod);
  }

  function show(place, on) {
    on = on && !place.userData.gone;
    var built = !!on && !place.children.length;
    if (on) fill(place);
    place.visible = on;
    return built;
  }

  function vacate(place) {
    place.userData.gone = true;
    place.visible = false;
  }

  function figure(place) {
    var who = place.userData;
    return person(who.role, who.variant, who.driving);
  }

  function release(place) {
    if (place.userData.gone || !place.visible) return null;
    var out = figure(place);
    if (out) {
      place.updateWorldMatrix(true, false);
      var at = out.figure.position.clone().applyMatrix4(place.matrixWorld);
      out.figure.quaternion.premultiply(place.getWorldQuaternion(new THREE.Quaternion()));
      out.figure.position.copy(at);
    }
    vacate(place);
    return out;
  }

  return { seat: seat, show: show, figure: figure, release: release, vacate: vacate, sample: sample };
})();
