/* Corner shop in metres. The front faces +Z and the side display faces +X. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.shops = (function () {
  'use strict';

  function cashAndCarry() {
    /* an LOD like the other buildings: shop-access.js reads shell.levels */
    var kit = RC.models.buildings && RC.models.buildings.kit;
    if (kit && kit.lod) return kit.lod('cash-and-carry', buildRoot);
    return buildRoot('full');
  }

  function buildRoot(band) {
    var root = new THREE.Group();
    root.name = 'cash-and-carry';
    root.userData.size = { x: 10, z: 8, height: 4.8 };
    root.userData.doorSide = '+z';
    root.userData.entrance = new THREE.Vector3(3.35, 0, 4.12);
    if (RC.businessParts) RC.businessParts.attach(root, 'cash-and-carry');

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
    /* the walls are hollow now: slabs around a room, with a real door
       opening and a window beside it */
    function slab(w, h, d, mat, x, yBottom, z) { return box(root, w, h, d, mat, x, yBottom + h / 2, z); }
    function wallMat(faceW, h) {
      var t = masonry.clone();
      t.needsUpdate = true;
      t.repeat.set(Math.max(1, Math.round(3 * faceW / 10)), Math.max(1, Math.round(2 * h / 4.35)));
      return new THREE.MeshLambertMaterial({ map: t });
    }
    function wall(w, h, d, x, yBottom, z, faceW) {
      var m = slab(w, h, d, wallMat(faceW || w, h), x, yBottom, z);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    }
    wall(0.3, 4.35, 8, -4.85, 0, 0, 8);              /* left */
    wall(0.3, 4.35, 8, 4.85, 0, 0, 8);               /* right */
    wall(9.4, 4.35, 0.3, 0, 0, -3.85, 9.4);          /* back */
    wall(7.87, 4.35, 0.15, -1.065, 0, 3.925, 7.87);  /* front, left of the door */
    wall(0.96, 2.19, 0.15, 3.35, 2.16, 3.925, 0.96); /* over the door */
    wall(1.17, 1.0, 0.15, 4.415, 0, 3.925, 1.17);    /* front right, under the window */
    wall(1.17, 2.05, 0.15, 4.415, 2.3, 3.925, 1.17); /* front right, over the window */
    wall(0.32, 1.3, 0.15, 3.99, 1.0, 3.925, 0.32);   /* window left post */
    wall(0.15, 1.3, 0.15, 4.925, 1.0, 3.925, 0.15);  /* window right post */
    /* the base course outside, interrupted at the door, and the floor inside */
    box(root, 7.89, 0.45, 0.06, sill, -1.065, 0.225, 4.03);
    box(root, 1.19, 0.45, 0.06, sill, 4.425, 0.225, 4.03);
    box(root, 10.04, 0.45, 0.06, sill, 0, 0.225, -4.03);
    box(root, 0.06, 0.45, 8, sill, -5.03, 0.225, 0);
    box(root, 0.06, 0.45, 8, sill, 5.03, 0.225, 0);
    box(root, 9.4, 0.08, 7.55, cream, 0, 0.04, 0.075);
    /* the window beside the door, glass both ways */
    box(root, 0.7, 1.3, 0.03, glass, 4.5, 1.65, 3.925);
    box(root, 0.8, 0.06, 0.3, sill, 4.5, 0.97, 3.9);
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

    /* plaster on the inside of the front wall: the brick stays outside */
    /* lit a little of its own: the sun never reaches it */
    var plaster = new THREE.MeshLambertMaterial({ color: 0xe2ded2, emissive: 0x55534c });
    slab(7.57, 3.9, 0.02, plaster, -0.915, 0, 3.84);
    slab(0.96, 1.74, 0.02, plaster, 3.35, 2.16, 3.84);
    slab(0.87, 1.0, 0.02, plaster, 4.265, 0, 3.84);
    slab(0.87, 1.6, 0.02, plaster, 4.265, 2.3, 3.84);
    slab(0.32, 1.3, 0.02, plaster, 3.99, 1.0, 3.84);

    /* the way in: a hinged leaf in the front wall, and the room behind it.
       The leaf is added after mergePlain so it stays free to swing. */
    var plan = { commercial: true, floorY: 0.08, front: { x: 3.35, z: 4 }, stairs: null, doors: [],
      windows: [[4.5, 4, 0.7, 1.3, 1.0]],
      outline: [[-5, 4], [5, 4], [5, -4], [-5, -4]] };
    var kit = RC.models.buildings && RC.models.buildings.kit;
    if (kit) {
      var hinge = kit.door(plan, { trim: '#e0c89d', door: '#214637', plain: true }, null, band,
        function (w, h, d, material, x, y, z) { root.add(kit.box(w, h, d, material, x, y, z)); });
      root.add(hinge);
    }
    root.userData.premises = {
      trade: 'CASH & CARRY',
      plan: plan,
      jambs: [
        { x0: -5, x1: -4.7, z0: -4, z1: 4 },
        { x0: 4.7, x1: 5, z0: -4, z1: 4 },
        { x0: -4.7, x1: 4.7, z0: -4, z1: -3.7 },
        { x0: -5, x1: 2.87, z0: 3.85, z1: 4 },
        { x0: 3.83, x1: 5, z0: 3.85, z1: 4 }
      ],
      room: { x0: -4.7, x1: 4.7, z0: -3.7, z1: 3.85, height: 3.9, corner: 0 }
    };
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
