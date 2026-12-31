/* Corner shop in metres. The front faces +Z and the side display faces +X. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.shops = (function () {
  'use strict';

  function cashAndCarry() {
    var root = new THREE.Group();
    root.name = 'cash-and-carry';
    root.userData.size = { x: 10, z: 8, height: 4.8 };
    root.userData.doorSide = '+z';
    root.userData.entrance = new THREE.Vector3(3.35, 0, 4.12);

    function matte(color) { return new THREE.MeshLambertMaterial({ color: color }); }
    var trim = matte(0x214637), cream = matte(0xe0c89d), sill = matte(0x73746a);
    var roof = matte(0x414744), black = matte(0x242e29), brass = matte(0xbb9457);
    var glass = new THREE.MeshPhongMaterial({
      color: 0x9bbabb, transparent: true, opacity: 0.18, depthWrite: false
    });
    function box(parent, w, h, d, mat, x, y, z) {
      var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, z);
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    }
    function sign(parent, w, text, x, y) {
      var canvas = document.createElement('canvas');
      canvas.width = 768; canvas.height = 128;
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#234436';
      ctx.fillRect(0, 0, 768, 128);
      ctx.strokeStyle = '#dfb877';
      ctx.lineWidth = 3;
      ctx.strokeRect(9, 9, 750, 110);
      ctx.fillStyle = '#fff0ce';
      ctx.font = 'bold 65px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 384, 66, 714);
      var tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      var panel = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.73),
        new THREE.MeshLambertMaterial({ map: tex }));
      panel.position.set(x, y, 0.155);
      parent.add(panel);
    }
    function frontage(x, z, heading) {
      var group = new THREE.Group();
      group.position.set(x, 0, z);
      group.rotation.y = heading;
      root.add(group);
      return group;
    }
    function display(parent, x, w) {
      box(parent, w + 0.24, 2.36, 0.12, trim, x, 1.74, 0.075);
      box(parent, w, 2.13, 0.08, black, x, 1.74, 0.144);
      box(parent, w + 0.2, 0.11, 0.46, sill, x, 0.61, 0.22);
      var cartons = [matte(0xb99058), matte(0xdaba80), matte(0x9f6140)];
      for (var row = 0; row < 2; row++) {
        var y = 0.73 + row * 0.81;
        box(parent, w - 0.13, 0.055, 0.25, brass, x, y, 0.235);
        for (var i = 0; i < 6; i++) {
          var u = x + (i - 2.5) * w / 6.7;
          var h = 0.27 + ((i * 3 + row) % 5) * 0.08;
          var item = cartons[(i + row) % cartons.length];
          box(parent, w / 8.5, h, 0.15, item, u, y + 0.028 + h / 2, 0.27);
          box(parent, w / 14, 0.075, 0.006, cream, u, y + h * 0.7, 0.349);
        }
      }
      box(parent, w, 2.12, 0.025, glass, x, 1.74, 0.38);
      box(parent, 0.085, 2.24, 0.08, trim, x, 1.74, 0.401);
    }

    var brick = document.createElement('canvas');
    brick.width = 256;
    brick.height = 256;
    var paint = brick.getContext('2d');
    paint.fillStyle = '#b9a98d';
    paint.fillRect(0, 0, 256, 256);
    var shades = ['#d3bd96', '#dac49d', '#d9c4a3', '#cfb992', '#dec9a6'];
    for (var row = 0; row < 16; row++) {
      for (var col = -1; col < 8; col++) {
        paint.fillStyle = shades[((row * 17 + col * 11 + 11) % 19) % shades.length];
        paint.fillRect(col * 32 + (row % 2) * 16, row * 16, 31, 15);
      }
    }
    var masonry = new THREE.CanvasTexture(brick);
    masonry.colorSpace = THREE.SRGBColorSpace;
    masonry.wrapS = masonry.wrapT = THREE.RepeatWrapping;
    masonry.repeat.set(3, 2);
    var walls = box(root, 10, 4.35, 8,
      new THREE.MeshLambertMaterial({ map: masonry }), 0, 2.175, 0);
    walls.castShadow = true;
    box(root, 10.04, 0.45, 8.04, sill, 0, 0.225, 0);
    box(root, 10.26, 0.42, 8.26, roof, 0, 4.59, 0);
    box(root, 10.16, 0.1, 8.16, brass, 0, 4.29, 0);
    box(root, 1.35, 0.52, 0.91, sill, -2.7, 5.06, -2.3);

    var front = frontage(0, 4, 0);
    var side = frontage(5, 0, Math.PI / 2);
    display(front, -1.23, 5.9);
    display(side, 0.3, 4.9);
    box(front, 9.55, 0.9, 0.28, trim, 0, 3.66, 0);
    box(side, 6.9, 0.9, 0.28, trim, 0, 3.66, 0);
    sign(front, 9.3, 'CORNER CASH & CARRY', 0, 3.66);
    sign(side, 6.65, 'CASH & CARRY', 0, 3.66);
    var canopy = box(front, 9.45, 0.12, 0.94, trim, 0, 3.13, 0.49);
    canopy.rotation.x = 0.12;
    box(front, 9.36, 0.16, 0.12, brass, 0, 3.06, 0.95);

    box(front, 1.85, 2.9, 0.24, trim, 3.35, 1.45, 0.015);
    box(front, 1.39, 2.07, 0.05, black, 3.35, 1.55, 0.15);
    box(front, 1.26, 1.92, 0.023, glass, 3.35, 1.55, 0.19);
    box(front, 1.39, 0.095, 0.08, trim, 3.35, 1.16, 0.19);
    box(front, 0.062, 0.34, 0.13, brass, 3.84, 1.11, 0.25);
    box(front, 1.98, 0.076, 0.58, sill, 3.35, 0.038, 0.25);
    box(root, 2.08, 2.66, 0.09, sill, 2.7, 1.33, -4.015);
    box(root, 1.85, 2.47, 0.08, roof, 2.7, 1.29, -4.07);
    box(root, 2.15, 0.055, 0.44, sill, 2.7, 0.0275, -4.16);
    box(root, 0.25, 0.14, 0.18, brass, 2.7, 2.93, -4.08);
    box(root, 1.18, 0.59, 0.085, sill, -2.3, 3.06, -4.035);
    for (var slat = 0; slat < 5; slat++) {
      box(root, 1.02, 0.035, 0.045, roof, -2.3, 2.86 + slat * 0.1, -4.09);
    }
    box(root, 0.07, 0.23, 0.16, brass, 1.98, 1.1, -4.11);
    mergePlain(root);
    return root;
  }

  /* All untextured parts share one draw, and all glass another. */
  function mergePlain(root) {
    root.updateMatrixWorld(true);
    var inverse = root.matrixWorld.clone().invert();
    var solid = [], glass = [];
    root.traverse(function (part) {
      if (!part.isMesh || part.material.map) return;
      (part.material.transparent ? glass : solid).push(part);
    });
    [solid, glass].forEach(function (parts) {
      var position = [], normal = [], color = [], index = [];
      parts.forEach(function (part) {
        var geo = part.geometry, first = position.length / 3;
        geo.applyMatrix4(inverse.clone().multiply(part.matrixWorld));
        var p = geo.attributes.position, n = geo.attributes.normal, c = part.material.color;
        for (var i = 0; i < p.count; i++) {
          position.push(p.getX(i), p.getY(i), p.getZ(i));
          normal.push(n.getX(i), n.getY(i), n.getZ(i));
          color.push(c.r, c.g, c.b);
        }
        for (var k = 0; k < geo.index.count; k++) index.push(first + geo.index.getX(k));
        part.parent.remove(part);
        geo.dispose();
      });
      var merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      merged.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
      merged.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
      merged.setIndex(index);
      var material = parts === glass ? parts[0].material :
        new THREE.MeshLambertMaterial({ vertexColors: true });
      var mesh = new THREE.Mesh(merged, material);
      mesh.receiveShadow = true;
      root.add(mesh);
    });
  }

  return { cashAndCarry: cashAndCarry };
})();
