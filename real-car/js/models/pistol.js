/* First-person right hand, forearm and pistol. Mount at the cockpit eye
 * with the camera's orientation (-Z forward). Call userData.setAspect
 * on resize. userData.muzzle is the barrel tip; show userData.flash
 * only during the shot. Pass held=true for the bare pistol at the
 * rig attachment point. Set closedHand for a fully wrapped player grip. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.pistol = function (aspect, held, closedHand) {
  'use strict';

  var root = new THREE.Group();
  root.name = held ? 'held-pistol' : 'pistol-view';
  var pose = new THREE.Group();
  root.add(pose);
  /* Model in millimetres around the back of the slide. */
  pose.scale.setScalar(0.001);
  root.userData.setAspect = function (ratio) {
    var right = Math.min(0.125, 0.116 * ratio);
    pose.position.set(right, ratio < 1 ? -0.061 : -0.079, -0.36);
    pose.rotation.set(0.103, Math.atan2(right, 0.42), -0.065, 'YXZ');
  };
  if (!held) root.userData.setAspect(aspect || 1);

  /* Bake the small pieces into a single vertex-coloured draw. */
  var positions = [], normals = [], colors = [];
  function part(geo, tint, x, y, z, rx, ry, rz) {
    geo.rotateX(rx || 0);
    geo.rotateY(ry || 0);
    geo.rotateZ(rz || 0);
    geo.translate(x, y, z);
    var p = geo.attributes.position, n = geo.attributes.normal;
    var c = new THREE.Color(tint);
    var count = geo.index ? geo.index.count : p.count;
    for (var i = 0; i < count; i++) {
      var j = geo.index ? geo.index.getX(i) : i;
      positions.push(p.getX(j), p.getY(j), p.getZ(j));
      normals.push(n.getX(j), n.getY(j), n.getZ(j));
      colors.push(c.r, c.g, c.b);
    }
  }
  function box(tint, w, h, d, x, y, z, rx) {
    part(new THREE.BoxGeometry(w, h, d), tint, x, y, z, rx);
  }
  function oval(tint, w, h, d, x, y, z, rx, ry, rz) {
    var shape = new THREE.SphereGeometry(1, 12, 8);
    part(shape.scale(w, h, d), tint, x, y, z, rx, ry, rz);
  }

  /* Join rounded finger joints with tapered segments. */
  function joint(tint, a, b, r1, r2) {
    var start = new THREE.Vector3(a[0], a[1], a[2]);
    var end = new THREE.Vector3(b[0], b[1], b[2]);
    var axis = end.clone().sub(start);
    var tube = new THREE.CylinderGeometry(r2, r1, axis.length(), 12);
    tube.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), axis.normalize()));
    start.lerp(end, 0.5);
    part(tube, tint, start.x, start.y, start.z);
    oval(tint, r2, r2, r2, b[0], b[1], b[2]);
  }

  var steel = 0x495361, dark = 0x202731, grip = 0x303743;
  /* Match the exposed forearm in the player's packed pedestrian model. */
  var skin = 0xd79e8a, warm = 0xdda490;
  /* Bevelled slide, recessed back plate, serrations and open sights. */
  var profile = new THREE.Shape();
  profile.moveTo(-15, -14);
  profile.lineTo(15, -14);
  profile.lineTo(15, 8);
  profile.lineTo(10, 14);
  profile.lineTo(-10, 14);
  profile.lineTo(-15, 8);
  profile.closePath();
  part(new THREE.ExtrudeGeometry(profile, {
    depth: 174, bevelThickness: 1, bevelSize: 1, bevelSegments: 1
  }), steel, 0, 0, -174);
  box(dark, 23, 22, 2, 0, -2, 2);
  box(grip, 18, 17, 2, 0, -2, 3);
  box(dark, 11, 3, 1, 0, -4, 4.5);
  for (var side = -1; side <= 1; side += 2) {
    for (var i = 0; i < 7; i++) {
      box(dark, 1, 21, 2, side * 16, -3, -10 - i * 4, 0.21);
    }
  }
  root.userData.sights = RC.models.pistolSights(pose, box, part, dark);
  box(dark, 17, 1, 34, 2, 15, -68);
  box(0x818a94, 14, 1, 29, 2, 15.5, -68);
  part(new THREE.CylinderGeometry(9, 9, 8, 16), dark, 0, 0, -177, Math.PI / 2);
  part(new THREE.CircleGeometry(6, 16), 0x07090c, 0, 0, -181.2, Math.PI);

  /* Frame, grip and trigger guard. */
  box(grip, 30, 16, 156, 0, -23, -78);
  box(dark, 31, 105, 48, 0, -75, -15, -0.21);
  box(grip, 34, 9, 52, 0, -126, -4, -0.21);
  box(steel, 17, 34, 7, 0, -46, -94, 0.15);
  box(steel, 17, 7, 56, 0, -60, -66);
  box(0x87919e, 9, 22, 6, 0, -40, -66, -0.3);

  var gunCount = positions.length / 3;
  if (held && !closedHand) {
    /* The rig supplies the palm. Close the fingers around the grip. */
    for (var n = 0; n < 3; n++) {
      oval(skin, 26 - n, 10, 17, -5, -68 - n * 18, -28 + n * 4);
    }
    oval(skin, 10, 26, 20, -18, -78, -10, 0.42);
  } else {
    /* Right palm behind the grip, thumb down its left face, index
       extended along the frame and three fingers curled round the front. */
    // Extend the heel into the skinned wrist in third person.
    oval(skin, 32, 49, closedHand ? 42 : 31, 13, -77, 11, -0.25, 0, 0.18);
    oval(warm, 23, 42, 25, -9, -72, 11, -0.21, 0, -0.24);
    joint(warm, [-9, -67, 14], [-21, -42, -6], 18, 13);
    joint(warm, [-21, -42, -6], [-22, -28, -33], 13, 10);
    oval(0xe9b8a8, 1.6, 6, 9, -31, -28, -30, -0.19);
    joint(skin, [22, -59, 5], [24, -26, -38], 18, 11);
    joint(warm, [24, -26, -38], [20, -23, closedHand ? -88 : -99], 11, 8);
    for (var finger = 0; finger < 3; finger++) {
      var y = -70 - finger * 18, z = -32 + finger * 4;
      joint(skin, [22, y, 5], [21, y, z - 9], 14, 10);
      joint(warm, [21, y, z - 9], [-15, y, z - 13], 10, 10);
      joint(warm, [-15, y, z - 13], [-22, y, z + 8], 10, 9);
      joint(warm, [-22, y, z + 8], [-21, y + 2, z + 26], 9, 9);
    }
  }
  var handCount = positions.length / 3;
  if (!held || closedHand) {
    /* Bare wrist tapers into the palm and widens towards the elbow. */
    var profileArm = [
      new THREE.Vector2(51, -260), new THREE.Vector2(38, -120),
      new THREE.Vector2(30, -65), new THREE.Vector2(29, -44),
      new THREE.Vector2(30, -25), new THREE.Vector2(26, 0)
    ];
    part(new THREE.LatheGeometry(profileArm, 20), skin, 14, -82, 18, -1.1, 0.23);
  }

  var geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  /* The same weapon can rest in its holster without the gripping hand. */
  if (held) root.userData.showHand = function (show) {
    geometry.setDrawRange(0, show ? Infinity : gunCount);
  };
  // At close walls the camera hides the player's skin to avoid seeing
  // inside his head. Continue the grip to the wrist in that view.
  if (held && closedHand) {
    root.userData.showWrist = function (show) {
      geometry.setDrawRange(0, show ? Infinity : handCount);
    };
    root.userData.showWrist(false);
  }
  var model = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
  model.name = 'pistol-in-hand';
  model.userData.weaponEffect = true;
  pose.add(model);

  var muzzle = new THREE.Group();
  muzzle.name = 'muzzle';
  muzzle.position.z = -181.5;
  pose.add(muzzle);
  root.userData.muzzle = muzzle;
  /* A radial burst starts at the barrel opening. */
  var rays = [], shades = [];
  for (var k = 0; k < 12; k++) {
    var a = k * Math.PI / 6, b = a + Math.PI / 12;
    var length = k % 3 === 0 ? 54 : 27;
    rays.push(0, 0, 0, length * Math.cos(a), length * Math.sin(a), -57,
      16 * Math.cos(b), 16 * Math.sin(b), -75);
    shades.push(1, 1, 0.85, 1, 0.18, 0.01, 1, 0.61, 0.08);
  }
  var flame = new THREE.BufferGeometry();
  flame.setAttribute('position', new THREE.Float32BufferAttribute(rays, 3));
  flame.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
  var flash = new THREE.Mesh(flame, new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
  }));
  flash.visible = false;
  flash.userData.weaponEffect = true;
  muzzle.add(flash);
  root.userData.flash = flash;
  return root;
};
