/* Closed handcuffs in metres, stretched out along X with the chain's
 * middle at the origin. The wrists pass through along Z: userData.left
 * (-X) and userData.right (+X) are groups in the middle of the two
 * openings, to line up with them. One mesh, no scene or update hooks. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.handcuffs = function () {
  'use strict';

  var root = new THREE.Group();
  root.name = 'handcuffs';
  /* Model in millimetres. */
  var body = new THREE.Group();
  body.scale.setScalar(0.001);
  root.add(body);

  /* Bake the small pieces into a single vertex-coloured draw. */
  var positions = [], normals = [], colors = [];
  var place = new THREE.Matrix4();
  function part(geo, tint, x, y, z) {
    geo.translate(x || 0, y || 0, z || 0);
    geo.applyMatrix4(place);
    var p = geo.attributes.position, n = geo.attributes.normal;
    var c = new THREE.Color(tint);
    var count = geo.index ? geo.index.count : p.count;
    for (var i = 0; i < count; i++) {
      var j = geo.index ? geo.index.getX(i) : i;
      positions.push(p.getX(j), p.getY(j), p.getZ(j));
      normals.push(n.getX(j), n.getY(j), n.getZ(j));
      colors.push(c.r, c.g, c.b);
    }
    geo.dispose();
  }
  var steel = 0x464d57, light = 0x616a75, shade = 0x31373f, hole = 0x0b0d10;

  /* A plate lying in XY, its thickness centred on z. */
  function plate(shape, tint, thick, z) {
    var bevel = 0.5;
    part(new THREE.ExtrudeGeometry(shape, {
      depth: thick - bevel * 2, bevelThickness: bevel, bevelSize: bevel,
      bevelSegments: 1, curveSegments: 20
    }), tint, 0, 0, z - thick / 2 + bevel);
  }
  function disc(tint, r, thick, x, y, z) {
    part(new THREE.CylinderGeometry(r, r, thick, 14).rotateX(Math.PI / 2), tint, x, y, z);
  }

  /* The opening is an oval, wider along the chain. */
  var W = 30, H = 26;
  function band(from, to, inner, outer, teeth) {
    var points = [], i, a, r, n = teeth || 20;
    for (i = 0; i <= n; i++) {
      a = from + (to - from) * i / n;
      points.push(new THREE.Vector2(Math.cos(a) * (W + inner), Math.sin(a) * (H + inner)));
    }
    for (i = n; i >= 0; i--) {
      a = from + (to - from) * i / n;
      r = outer + (teeth && i % 2 ? 1.3 : 0);
      points.push(new THREE.Vector2(Math.cos(a) * (W + r), Math.sin(a) * (H + r)));
    }
    return new THREE.Shape(points);
  }

  /* One cuff around the origin, its lock towards -X. */
  function cuff() {
    var deg = Math.PI / 180;
    /* Two cheek plates run from the lock over the top to the hinge. */
    for (var side = -1; side <= 1; side += 2) {
      plate(band(5 * deg, 160 * deg, 0, 7.5), steel, 2.6, side * 3.6);
    }
    /* The single arm swings between them; its end carries the ratchet. */
    plate(band(-120 * deg, 14 * deg, 0.8, 6.8), light, 3.6, 0);
    plate(band(-176 * deg, -119 * deg, 0.8, 6, 34), light, 3.6, 0);
    disc(shade, 3.4, 11.4, W + 3.6, 3.6, 0);
    disc(light, 2, 12.2, W + 3.6, 3.6, 0);

    /* Lock case: follows the opening, squared off at the chain. */
    var lock = new THREE.Shape();
    var a, i;
    for (i = 0; i <= 10; i++) {
      a = (142 + i * 6.6) * deg;
      if (i) lock.lineTo(Math.cos(a) * W, Math.sin(a) * H);
      else lock.moveTo(Math.cos(a) * W, Math.sin(a) * H);
    }
    lock.lineTo(-33, -21);
    lock.quadraticCurveTo(-45, -17, -46, -7);
    lock.lineTo(-46, 7);
    lock.quadraticCurveTo(-44, 19, -29, 24);
    lock.closePath();
    plate(lock, steel, 10.4, 0);
    for (side = -1; side <= 1; side += 2) {
      /* Keyhole with its slot, and the rivets of the case. */
      disc(shade, 3.5, 0.5, -38, -3, side * 5.3);
      disc(hole, 2.1, 0.5, -38, -3, side * 5.45);
      part(new THREE.BoxGeometry(1.5, 4, 0.5), hole, -38, -5.4, side * 5.45);
      disc(light, 1.7, 0.8, -39, 9, side * 5.4);
      disc(light, 1.7, 0.8, -32, 17, side * 5.4);
      disc(light, 1.7, 0.8, -35, -14, side * 5.4);
    }
    /* Swivel post for the chain. */
    part(new THREE.CylinderGeometry(4.4, 4.4, 3, 14).rotateZ(Math.PI / 2), shade, -47.5);
    part(new THREE.CylinderGeometry(2.8, 2.8, 4, 12).rotateZ(Math.PI / 2), light, -50);
  }

  var REACH = 81;
  place.makeTranslation(REACH, 0, 0);
  cuff();
  place.makeRotationZ(Math.PI).setPosition(-REACH, 0, 0);
  cuff();

  /* Five links pulled straight, each a quarter turn from the last. */
  var loop = new THREE.CurvePath(), wire = 1.5, half = 3.2, arm = 3.8;
  loop.getPoint = function (t) {
    /* Two straight sides joined by half circles. */
    var round = Math.PI * half, all = 2 * round + 4 * arm;
    var d = (t - Math.floor(t)) * all, a;
    if (d < 2 * arm) return new THREE.Vector3(arm - d, half, 0);
    d -= 2 * arm;
    if (d < round) {
      a = Math.PI / 2 + d / half;
      return new THREE.Vector3(-arm + Math.cos(a) * half, Math.sin(a) * half, 0);
    }
    d -= round;
    if (d < 2 * arm) return new THREE.Vector3(-arm + d, -half, 0);
    a = -Math.PI / 2 + (d - 2 * arm) / half;
    return new THREE.Vector3(arm + Math.cos(a) * half, Math.sin(a) * half, 0);
  };
  loop.getPointAt = loop.getPoint;
  loop.getTangentAt = function (t) {
    return loop.getPoint(t + 0.002).sub(loop.getPoint(t - 0.002)).normalize();
  };
  for (var k = -2; k <= 2; k++) {
    place.makeRotationX(k % 2 ? Math.PI / 2 : 0).setPosition(k * 11, 0, 0);
    part(new THREE.TubeGeometry(loop, 20, wire, 6, true), k % 2 ? light : steel);
  }

  var geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  /* Phong shines without an environment map. */
  var model = new THREE.Mesh(geometry, new THREE.MeshPhongMaterial({
    vertexColors: true, specular: 0x9aa4b0, shininess: 45
  }));
  model.name = 'handcuffs-steel';
  model.castShadow = true;
  /* Shots pass through, as with the pistol. */
  model.userData.weaponEffect = true;
  body.add(model);

  ['left', 'right'].forEach(function (name, i) {
    var wrist = new THREE.Group();
    wrist.name = 'handcuffs-' + name;
    wrist.position.x = (i ? REACH : -REACH) / 1000;
    root.add(wrist);
    root.userData[name] = wrist;
  });
  return root;
};
