/* Tabletop valuables. Front faces +Z, origin on the supporting surface.
 * Build in millimetres and bake each prop into one mesh in metres.
 * Build-once-and-share: every model bakes once at module init and each
 * factory call returns a clone sharing the template's geometry and
 * material, never a rebuild per instance. three.min.js loads before
 * this file (index.html tag order), so init baking is safe. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.loot = (function () {
  'use strict';

  function model(name, build) {
    var positions = [], normals = [], colors = [];
    function part(g, tint, x, y, z, rx, ry) {
      if (rx) g.rotateX(rx);
      if (ry) g.rotateY(ry);
      g.translate(x, y, z);
      var p = g.attributes.position, n = g.attributes.normal;
      var c = new THREE.Color(tint);
      var count = g.index ? g.index.count : p.count;
      for (var i = 0; i < count; i++) {
        var j = g.index ? g.index.getX(i) : i;
        positions.push(p.getX(j), p.getY(j), p.getZ(j));
        normals.push(n.getX(j), n.getY(j), n.getZ(j));
        colors.push(c.r, c.g, c.b);
      }
      g.dispose();
    }
    function box(w, h, d, tint, x, y, z, rx, ry) {
      part(new THREE.BoxGeometry(w, h, d), tint, x, y, z, rx, ry);
    }
    function disc(r, h, tint, x, y, z, rx) {
      part(new THREE.CylinderGeometry(r, r, h, 24), tint, x, y, z, rx);
    }
    build(box, disc, part);
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.scale(0.001, 0.001, 0.001);
    var mesh = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({
      vertexColors: true, shininess: 45, specular: 0x282828
    }));
    mesh.name = 'loot-' + name;
    geo.computeBoundingBox();
    mesh.userData.size = geo.boundingBox.getSize(new THREE.Vector3());
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  var gold = 0xffc551, silver = 0xbcc3c8, black = 0x111419, graphite = 0x30353b;
  var front = Math.PI / 2;

  function buildJewellery() {
    return model('jewellery', function (box, disc, part) {
      var leather = 0x621d2b, velvet = 0x330f21;
      box(228, 53, 146, leather, 0, 26.5, 14);
      box(230, 3, 148, gold, 0, 49, 14);
      box(211, 4, 130, velvet, 0, 54, 14);
      box(28, 19, 5, gold, 0, 38, 90);
      disc(3, 2, velvet, 0, 39, 93, front);
      /* Hinged lid with a pearl necklace and a faceted pendant. */
      var tilt = -0.22;
      box(228, 144, 17, leather, 0, 121, -74, tilt);
      box(212, 130, 3, gold, 0, 123, -65, tilt);
      box(205, 122, 3, velvet, 0, 124, -63, tilt);
      for (var i = 0; i <= 24; i++) {
        var a = i * Math.PI / 24;
        var y = 166 - 74 * Math.sin(a);
        part(new THREE.SphereGeometry(5, 8, 6), 0xfff0d2,
          67 * Math.cos(a), y, -56 + (y - 124) * Math.tan(tilt));
      }
      disc(14, 5, gold, 0, 83, -46, front);
      part(new THREE.OctahedronGeometry(13), 0x14d4a5, 0, 83, -43);
      part(new THREE.TorusGeometry(43, 4, 8, 32), gold, -43, 60, 16, front);
      box(4, 9, 126, leather, 14, 60, 14);
      [-17, 41].forEach(function (z) {
        part(new THREE.TorusGeometry(14, 3, 8, 20), gold, 58, 59, z, front);
        part(new THREE.OctahedronGeometry(8), 0xa5ebff, 58, 65, z + 14);
      });
    });
  }

  function buildCash() {
    return model('cash', function (box, disc) {
      /* Stagger the bundles, with separate paper edges and bank straps. */
      function bundle(x, y, z) {
        box(156, 16, 66, 0xd3dbaf, x, y + 8, z);
        for (var i = 1; i <= 4; i++) {
          box(157, 0.7, 67, 0x73916c, x, y + i * 4, z);
        }
        box(148, 1, 58, 0x356249, x, y + 16, z);
        box(142, 1, 52, 0x98b98a, x, y + 16.6, z);
        disc(19, 1, 0x517d58, x, y + 17, z);
        [-59, 59].forEach(function (dx) {
          disc(8, 1, 0x356249, x + dx, y + 17, z);
        });
        box(28, 18, 69, 0xffedbc, x - 29, y + 9, z);
        box(6, 18.5, 70, 0xde952c, x - 29, y + 9.25, z);
      }
      bundle(-10, 0, 38);
      bundle(-5, 18.5, 40);
      bundle(12, 0, -38);
      bundle(7, 18.5, -42);
      bundle(-2, 37, 39);
    });
  }

  function buildTv() {
    return model('tv', function (box) {
      box(1000, 581, 34, black, 0, 371, 0);
      box(980, 552, 3, 0x192634, 0, 375, 18);
      box(998, 6, 4, 0x515861, 0, 85, 17);
      box(29, 6, 2, silver, 0, 93, 18);
      box(6, 4, 2, 0xff3922, 462, 92, 18);
      box(682, 308, 44, graphite, 0, 276, -38);
      for (var i = -12; i <= 12; i++) {
        box(9, 44, 2, black, i * 23, 385, -60);
      }
      [-340, 340].forEach(function (x) {
        box(24, 82, 28, graphite, x, 50, 0);
        box(34, 12, 230, black, x, 6, 0);
      });
    });
  }

  function buildElectronics() {
    return model('electronics', function (box, disc) {
      box(144, 70, 49, graphite, 0, 35, -39);
      box(146, 16, 50, silver, 0, 78, -39);
      box(34, 70, 66, black, -56, 35, -29);
      box(56, 18, 36, graphite, 9, 94, -40);
      box(34, 12, 12, black, 9, 95, -63);
      box(100, 61, 4, black, -15, 36, -65);
      box(93, 54, 2, 0x243e4a, -15, 36, -68);
      disc(14, 5, black, 53, 42, -65, front);
      disc(12, 9, black, 51, 90, -41);
      disc(9, 6, silver, -54, 89, -28);
      disc(40, 9, silver, 9, 43, -11, front);
      disc(37, 68, black, 9, 43, 26, front);
      for (var i = 0; i < 6; i++) {
        disc(38, 3, graphite, 9, 43, 4 + 6 * i, front);
      }
      disc(38, 3, 0xc63c26, 9, 43, 47, front);
      disc(35, 6, graphite, 9, 43, 62, front);
      disc(30, 2, black, 9, 43, 66, front);
      disc(24, 2, 0x164362, 9, 43, 68, front);
      disc(15, 1, 0x091626, 9, 43, 69, front);
      disc(5, 1, 0x8dcadb, 1, 53, 70, front);
    });
  }

  function buildLaptop() {
    return model('laptop', function (box, disc, part) {
      var aluminium = 0xc9ced4, keys = 0x1b1f24;
      /* Base with a recessed key deck and a trackpad. */
      box(330, 12, 230, aluminium, 0, 6, 0);
      box(310, 3, 140, graphite, 0, 13.5, -25);
      for (var r = 0; r < 4; r++) {
        for (var c = 0; c < 12; c++) {
          box(22, 2.5, 18, keys, -126 + c * 23, 15.5, -80 + r * 21);
        }
      }
      box(100, 2, 62, 0xaeb4ba, 0, 13, 80);
      box(60, 3, 2, silver, 0, 12, 113);
      box(330, 4, 8, black, 0, 12, -113);
      /* Lid hinged at the back edge: each geometry is pre-translated
         so the part rotation pivots on the hinge line. */
      var tilt = -0.24;
      part(new THREE.BoxGeometry(330, 225, 9).translate(0, 112.5, 0),
        aluminium, 0, 13, -111, tilt);
      part(new THREE.BoxGeometry(306, 198, 2).translate(0, 112.5, 6.5),
        0x16283a, 0, 13, -111, tilt);
      part(new THREE.BoxGeometry(288, 180, 1).translate(0, 112.5, 8),
        0x24445e, 0, 13, -111, tilt);
    });
  }

  function buildCamera() {
    return model('camera', function (box, disc) {
      box(130, 82, 55, black, 0, 41, 0);
      box(44, 22, 40, graphite, -10, 93, -4);
      box(30, 90, 62, 0x1d2024, 50, 45, 0);
      disc(34, 34, graphite, -12, 40, 43, front);
      disc(29, 10, silver, -12, 40, 62, front);
      disc(21, 4, 0x1c3a55, -12, 40, 68, front);
      disc(9, 8, silver, 44, 86, 6);
      box(26, 5, 14, silver, -44, 84, 0);
    });
  }

  function buildWristwatch() {
    return model('wristwatch', function (box, disc) {
      var leather = 0x5a3a22, steel = 0xc8cdd2, dial = 0xf2ecdc;
      /* Strap lying flat with keeper loops, buckle at the front. */
      box(22, 5, 95, leather, 0, 2.5, 62);
      box(22, 5, 95, leather, 0, 2.5, -62);
      box(26, 7, 4, 0x3d2717, 0, 3.5, 45);
      box(26, 7, 4, 0x3d2717, 0, 3.5, -45);
      box(26, 4, 14, silver, 0, 3, 108);
      disc(2, 16, silver, 0, 5.5, 108, front);
      /* Case with the dial up, hands and a crown nub. */
      disc(21, 7, steel, 0, 3.5, 0);
      disc(17, 1.5, dial, 0, 7.75, 0);
      box(2.5, 1, 12, black, 0, 8.8, 4);
      box(3, 1, 8, black, 1.5, 8.8, -2.5, 0, 0.5);
      disc(1.5, 1.5, gold, 0, 9, 0);
      [-11, 11].forEach(function (x) {
        [-20, 20].forEach(function (z) {
          box(5, 4, 10, steel, x, 4, z);
        });
      });
      box(6, 5, 5, gold, 23, 3.5, 0);
    });
  }

  function buildNecklace() {
    return model('necklace', function (box, disc, part) {
      /* Beaded chain lying in an oval, clasp at the back. */
      for (var i = 0; i < 44; i++) {
        var a = i * Math.PI * 2 / 44;
        part(new THREE.SphereGeometry(2.6, 6, 5), gold,
          68 * Math.cos(a), 2.6, 46 * Math.sin(a));
      }
      box(10, 5, 6, silver, 0, 3, -47);
      /* Pendant at the front: bail, medallion and a faceted stone. */
      disc(3, 6, gold, 0, 4, 50, front);
      disc(11, 3, gold, 0, 1.5, 60);
      part(new THREE.OctahedronGeometry(6), 0x14d4a5, 0, 7, 60);
    });
  }

  var templates = {
    jewellery: buildJewellery(), cash: buildCash(), tv: buildTv(),
    electronics: buildElectronics(), laptop: buildLaptop(),
    wristwatch: buildWristwatch(), necklace: buildNecklace(), camera: buildCamera()
  };
  function shared(name) { return templates[name].clone(); }

  function jewellery() { return shared('jewellery'); }
  function cash() { return shared('cash'); }
  function tv() { return shared('tv'); }
  function electronics() { return shared('electronics'); }
  function laptop() { return shared('laptop'); }
  function wristwatch() { return shared('wristwatch'); }
  function necklace() { return shared('necklace'); }
  function camera() { return shared('camera'); }

  return {
    jewellery: jewellery, cash: cash, tv: tv, electronics: electronics,
    laptop: laptop, wristwatch: wristwatch, necklace: necklace, camera: camera
  };
})();
