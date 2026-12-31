/* Real Car — low-draw motorbike model.
 * Classic script; meters, +Y up, forward -Z at rotation.y = 0.
 * The body is merged by material. Two wheel pivots remain independent,
 * and the contact shadow stays outside the leaning assembly, replacing
 * per-part shadow-pass draws.
 * Materials and geometries are created per call; only the small radial
 * shadow texture is shared. No external files are needed.
 */
window.RC = window.RC || {};
window.RC.models = window.RC.models || {};

RC.models.motorbike = (function () {
  'use strict';

  function material(color, roughness, metalness, emissive, intensity) {
    var opts = {
      color: color,
      roughness: roughness === undefined ? 0.55 : roughness,
      metalness: metalness === undefined ? 0.05 : metalness
    };
    if (emissive !== undefined) {
      optionsEmissive(opts, emissive, intensity);
    }
    return new THREE.MeshStandardMaterial(opts);
  }

  function optionsEmissive(opts, emissive, intensity) {
    opts.emissive = emissive;
    opts.emissiveIntensity = intensity === undefined ? 1 : intensity;
  }

  function palette() {
    return {
      paint: material(0x8c3a3a, 0.38, 0.22),
      dark: material(0x252b31, 0.72, 0.08),
      rubber: material(0x111418, 0.96, 0),
      chrome: material(0xb8c1c5, 0.28, 0.75),
      headlight: material(0xfff1bd, 0.25, 0.10, 0xfff1bd, 1.1),
      taillight: material(0x9e1720, 0.30, 0.10, 0xff1b24, 0.85)
    };
  }

  /* Handlebar at the steering head (top of the fork, just behind the
     headlight). The centre tube clamps at the fork and the ends sweep
     back to the grips, so the seated rider's hands reach them with a
     bent elbow instead of a full-stretch arm. The grips sit above the
     tank rear, where this rider's short arms can hold them with the
     palm resting on the bar. Note the model is re-centred by finish(),
     which shifts every part 0.14 m forward, so these construction
     coordinates sit 0.14 behind the grip's final place. The front
     wheel, fork, fender and headlight sit back from the original long
     front end so the bar stays within reach. */
  var BAR_Y = 0.90, BAR_Z = -0.26;
  var GRIP_X = 0.19, GRIP_Y = 0.85, GRIP_Z = -0.05;

  function ellipsoid(parent, sx, sy, sz, mat, x, y, z, name) {
    var mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), mat);
    mesh.scale.set(sx, sy, sz);
    mesh.position.set(x || 0, y || 0, z || 0);
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  function rod(parent, radius, a, b, mat, name, segments) {
    var av = new THREE.Vector3(a[0], a[1], a[2]);
    var bv = new THREE.Vector3(b[0], b[1], b[2]);
    var direction = bv.clone().sub(av);
    var mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, direction.length(), segments || 8), mat);
    mesh.position.copy(av).add(bv).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  function fender(parent, radius, tubeRadius, mat, x, y, z, name) {
    var mesh = new THREE.Mesh(
      new THREE.TorusGeometry(radius, tubeRadius, 6, 20, Math.PI), mat);
    mesh.rotation.y = Math.PI / 2;
    mesh.scale.z = 2.4;
    mesh.position.set(x || 0, y || 0, z || 0);
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  function tank(parent, mat, x, y, z, name) {
    var geo = new THREE.SphereGeometry(1, 20, 12);
    var p = geo.attributes.position;
    for (var i = 0; i < p.count; i++) {
      var rear = Math.max(0, p.getZ(i));
      p.setX(i, p.getX(i) * (1 - 0.22 * rear));
      p.setY(i, p.getY(i) * (1 - 0.10 * rear));
    }
    geo.computeVertexNormals();
    var mesh = new THREE.Mesh(geo, mat);
    mesh.scale.set(0.23, 0.13, 0.36);
    mesh.position.set(x || 0, y || 0, z || 0);
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  function box(parent, width, height, depth, mat, x, bottom, z, name) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
    mesh.position.set(x || 0, (bottom || 0) + height / 2, z || 0);
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  function tube(parent, radius, length, mat, x, y, z, name, segments) {
    var mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, length, segments || 10), mat);
    mesh.position.set(x || 0, y || 0, z || 0);
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  function mergedGeometry(meshes) {
    var positions = [], normals = [], uvs = [], indices = [];
    var offset = 0;
    meshes.forEach(function (mesh) {
      mesh.updateMatrix();
      var geo = mesh.geometry.clone();
      geo.applyMatrix4(mesh.matrix);
      var p = geo.attributes.position;
      var n = geo.attributes.normal;
      var uv = geo.attributes.uv;
      var i;
      for (i = 0; i < p.count; i++) {
        positions.push(p.getX(i), p.getY(i), p.getZ(i));
        normals.push(n.getX(i), n.getY(i), n.getZ(i));
        uvs.push(uv.getX(i), uv.getY(i));
      }
      if (geo.index) {
        for (i = 0; i < geo.index.count; i++) indices.push(geo.index.getX(i) + offset);
      } else {
        for (i = 0; i < p.count; i++) indices.push(i + offset);
      }
      offset += p.count;
      geo.dispose();
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    out.setIndex(indices);
    return out;
  }

  function mergeBody(body, lean, m, specs) {
    specs = specs || [
      [m.paint, 'motorbike-paint'],
      [m.dark, 'motorbike-dark'],
      [m.chrome, 'motorbike-chrome'],
      [m.headlight, 'headlight'],
      [m.taillight, 'taillight']
    ];
    specs.forEach(function (spec) {
      var meshes = body.children.filter(function (o) {
        return o.isMesh && o.material === spec[0];
      });
      if (!meshes.length) return;
      var mesh = new THREE.Mesh(mergedGeometry(meshes), spec[0]);
      mesh.name = spec[1];
      lean.add(mesh);
      meshes.forEach(function (old) {
        body.remove(old);
        old.geometry.dispose();
      });
    });
  }

  function wheel(lean, m, z, front) {
    var radius = 0.34, width = 0.14;
    var pivot = new THREE.Group();
    pivot.name = front ? 'front-wheel' : 'rear-wheel';
    pivot.position.set(0, radius, z);
    pivot.userData.front = !!front;
    pivot.userData.radius = radius;
    var tire = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.06, 8, 24), m.rubber);
    tire.name = 'tire';
    tire.rotation.y = Math.PI / 2;
    pivot.add(tire);
    var rim = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.018, 6, 20), m.chrome);
    rim.name = 'rim';
    rim.rotation.y = Math.PI / 2;
    pivot.add(rim);
    var hub = tube(pivot, 0.055, width + 0.018, m.chrome, 0, 0, 0, 'hub', 12);
    hub.rotation.z = Math.PI / 2;
    for (var i = 0; i < 6; i++) {
      var angle = i * Math.PI / 3;
      var spoke = tube(pivot, 0.012, 0.18, m.chrome,
        0, Math.cos(angle) * 0.135, Math.sin(angle) * 0.135, 'spoke', 6);
      spoke.rotation.x = angle;
    }
    mergeBody(pivot, pivot, m, [[m.rubber, 'tire'], [m.chrome, 'rim']]);
    lean.add(pivot);
    return pivot;
  }

  var shadowTexture = null;
  function contactTexture() {
    if (shadowTexture) return shadowTexture;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    var ctx = canvas.getContext('2d');
    var gradient = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(0,0,0,0.55)');
    gradient.addColorStop(0.6, 'rgba(0,0,0,0.32)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
    shadowTexture = new THREE.CanvasTexture(canvas);
    shadowTexture.colorSpace = THREE.SRGBColorSpace;
    return shadowTexture;
  }

  function addContactShadow(root, length) {
    var mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.25, length || 2.35),
      new THREE.MeshBasicMaterial({
        map: contactTexture(), transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8
      }));
    mesh.name = 'contact-shadow';
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.04;
    mesh.renderOrder = 1;
    mesh.raycast = function () {};
    root.add(mesh);
  }

  function finish(root, lean, wheels, kickstand) {
    root.name = 'motorbike';
    root.add(lean);
    root.updateMatrixWorld(true);
    var bounds = new THREE.Box3().setFromObject(root);
    var center = bounds.getCenter(new THREE.Vector3());
    var groundY = bounds.min.y;
    lean.children.forEach(function (child) {
      child.position.x -= center.x;
      child.position.y -= groundY;
      child.position.z -= center.z;
    });
    root.updateMatrixWorld(true);
    bounds.setFromObject(root);
    var size = bounds.getSize(new THREE.Vector3());
    root.userData.size = { x: size.x, z: size.z, height: size.y };
    root.userData.wheels = wheels;
    root.userData.lean = lean;
    root.userData.kickstand = kickstand;
    root.traverse(function (o) {
      if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; }
    });
    addContactShadow(root, size.z + 0.3);
    return root;
  }

  function vehicle() {
    var m = palette();
    var root = new THREE.Group();
    var lean = new THREE.Group();
    lean.name = 'motorbike-lean';
    var body = new THREE.Group();

    ellipsoid(body, 0.19, 0.14, 0.24, m.dark, 0, 0.40, 0.06, 'engine');
    ellipsoid(body, 0.16, 0.08, 0.18, m.chrome, 0, 0.40, 0.20, 'engine-cover');
    [-1, 1].forEach(function (side) {
      tube(body, 0.075, 0.22, m.dark, side * 0.10, 0.52, -0.08, 'cylinder', 12);
      for (var fin = 0; fin < 4; fin++) {
        tube(body, 0.11, 0.012, m.chrome, side * 0.10, 0.43 + fin * 0.055, -0.08, 'fin', 12);
      }
      var rail = tube(body, 0.025, 0.95, m.dark, side * 0.13, 0.55, 0.10, 'frame-rail', 8);
      rail.rotation.x = Math.PI / 2;
      var fork = tube(body, 0.025, 0.72, m.chrome, side * 0.07, 0.66, -0.42, 'fork', 8);
      fork.rotation.x = 0.20;
      var grip = tube(body, 0.032, 0.13, m.dark, side * GRIP_X, GRIP_Y, GRIP_Z, 'grip', 8);
      grip.rotation.z = Math.PI / 2;
      rod(body, 0.015,
        [side * 0.10, BAR_Y - 0.02, BAR_Z + 0.06],
        [side * 0.22, BAR_Y + 0.12, BAR_Z - 0.04], m.dark, 'mirror-stem', 6);
      ellipsoid(body, 0.055, 0.035, 0.025, m.chrome,
        side * 0.23, BAR_Y + 0.13, BAR_Z - 0.05, 'mirror');
      rod(body, 0.025, [side * 0.13, 0.30, -0.08], [side * 0.25, 0.30, -0.08], m.chrome, 'footrest', 8);
    });
    tank(body, m.paint, 0, 0.70, -0.18, 'fuel-tank');
    ellipsoid(body, 0.17, 0.065, 0.30, m.dark, 0, 0.64, 0.36, 'seat');
    ellipsoid(body, 0.15, 0.08, 0.14, m.dark, 0, 0.69, 0.58, 'seat-hump');
    fender(body, 0.39, 0.025, m.paint, 0, 0.34, 0.78, 'rear-fender');
    fender(body, 0.39, 0.025, m.paint, 0, 0.34, -0.50, 'front-fender');
    rod(body, 0.025, [0, 0.72, -0.42], [0, BAR_Y, BAR_Z], m.chrome, 'steering-stem', 8);
    var handlebar = tube(body, 0.022, 0.16, m.chrome, 0, BAR_Y, BAR_Z, 'handlebar', 8);
    handlebar.rotation.z = Math.PI / 2;
    [-1, 1].forEach(function (side) {
      rod(body, 0.022, [side * 0.08, BAR_Y, BAR_Z],
        [side * (GRIP_X - 0.05), GRIP_Y + 0.01, GRIP_Z + 0.015], m.chrome, 'handlebar-end', 8);
    });
    var headShell = tube(body, 0.11, 0.10, m.chrome, 0, 0.90, -0.44, 'headlight-shell', 12);
    headShell.rotation.x = Math.PI / 2;
    var headLens = tube(body, 0.085, 0.02, m.headlight, 0, 0.90, -0.50, 'headlight-lens', 12);
    headLens.rotation.x = Math.PI / 2;
    box(body, 0.16, 0.10, 0.04, m.taillight, 0, 0.62, 0.99, 'taillight-lens');
    var exhaust = tube(body, 0.038, 0.64, m.chrome, 0.20, 0.34, 0.34, 'exhaust', 10);
    exhaust.rotation.x = Math.PI / 2;
    rod(body, 0.030, [0.10, 0.43, -0.08], [0.20, 0.34, 0.02], m.chrome, 'exhaust-header', 8);
    rod(body, 0.018, [0.20, 0.34, 0.56], [0.13, 0.55, 0.56], m.dark, 'exhaust-bracket', 6);

    mergeBody(body, lean, m);
    var wheels = [wheel(lean, m, -0.50, true), wheel(lean, m, 0.78, false)];
    var kickstand = box(lean, 0.04, 0.34, 0.04, m.dark, -0.20, 0.02, 0.28, 'kickstand');
    kickstand.rotation.z = -0.45;
    return finish(root, lean, wheels, kickstand);
  }

  if (RC.models.vehicles) RC.models.vehicles.motorbike = vehicle;
  return { vehicle: vehicle };
})();
