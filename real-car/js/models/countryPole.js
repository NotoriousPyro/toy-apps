/* Roadside distribution pole. Metres, base at the origin, line runs along Z.
 * Instances share a single draw's geometry and material. Transform a copy of
 * each userData.lineAnchors point by the pole matrix to string the wires. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.countryPole = (function () {
  'use strict';

  var geometry, material;
  var pins = [-1.12, 0, 1.12];

  /* Narrow longitudinal checks in faded timber. The last strip is white
     for hardware and porcelain, so they can use the same material. */
  function grain() {
    var data = new Uint8Array(64 * 256 * 4);
    var seed = 173;
    function random() {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    for (var x = 0; x < 64; x++) {
      var tone = 0.63 + random() * 0.36;
      var split = random() * 256;
      for (var y = 0; y < 256; y++) {
        var value = tone - 0.14 * random() - 0.32 * Math.max(0, 1 - Math.abs(y - split) / 21);
        var i = (y * 64 + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = x < 56 ? value * 255 : 255;
        data[i + 3] = 255;
      }
    }
    var map = new THREE.DataTexture(data, 64, 256);
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return map;
  }

  function build() {
    var positions = [], normals = [], colors = [], uvs = [], indices = [];
    var timber = new THREE.Color('#997959'), iron = new THREE.Color('#494747');
    var glaze = new THREE.Color('#bfd6ce');
    function add(part, color, x, y, z) {
      var a = part.attributes, start = positions.length / 3;
      part.translate(x, y, z);
      for (var i = 0; i < a.position.count; i++) {
        var shade = color === timber && a.position.getY(i) < 0.7 ? 0.46 : 1;
        colors.push(color.r * shade, color.g * shade, color.b * shade);
        if (color === timber) uvs.push(a.uv.getX(i) * 0.85, a.uv.getY(i));
        else uvs.push(0.94, 0.5);
      }
      positions.push.apply(positions, a.position.array);
      normals.push.apply(normals, a.normal.array);
      for (var j = 0; j < part.index.count; j++) indices.push(start + part.index.getX(j));
      part.dispose();
    }

    add(new THREE.CylinderGeometry(0.105, 0.17, 9.68, 10, 8), timber, 0, 4.84, 0);
    add(new THREE.BoxGeometry(0.18, 2.64, 0.14).rotateZ(Math.PI / 2), timber, 0, 9.06, 0.17);
    /* Steel straps and through bolts secure the crossarm to the post. */
    [-1, 1].forEach(function (side) {
      /* The brace runs from the face of the post to the outer face
         of the arm, so its upper bolt is 13 cm farther forward. */
      var brace = new THREE.BoxGeometry(0.055, 1.23, 0.025);
      brace.rotateZ(-side * 0.87);
      brace.rotateX(0.165);
      add(brace, iron, side * 0.46, 8.67, 0.19);
      add(new THREE.CylinderGeometry(0.041, 0.041, 0.2, 6).rotateX(Math.PI / 2),
        iron, side * 0.92, 9.06, 0.17);
    });
    add(new THREE.CylinderGeometry(0.047, 0.047, 0.30, 6).rotateX(Math.PI / 2),
      iron, 0, 8.28, 0);
    add(new THREE.CylinderGeometry(0.047, 0.047, 0.42, 6).rotateX(Math.PI / 2),
      iron, 0, 9.06, 0.07);

    /* Two rain skirts and a narrow tie groove under the cap. */
    var profile = [[0.03, 0.10], [0.118, 0.10], [0.11, 0.13], [0.063, 0.17],
      [0.11, 0.17], [0.105, 0.20], [0.06, 0.24], [0.06, 0.27],
      [0.085, 0.28], [0.067, 0.31], [0, 0.32]].map(function (p) {
      return new THREE.Vector2(p[0], p[1]);
    });
    pins.forEach(function (x) {
      var y = x ? 9.15 : 9.68, z = x ? 0.17 : 0;
      add(new THREE.CylinderGeometry(0.028, 0.042, 0.14, 6), iron, x, y + 0.06, z);
      add(new THREE.LatheGeometry(profile, 8), glaze, x, y, z);
    });

    geometry = new THREE.BufferGeometry();
    geometry.setIndex(indices);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    material = new THREE.MeshLambertMaterial({ map: grain(), vertexColors: true });
  }

  return function countryPole() {
    if (!geometry) build();
    var pole = new THREE.Mesh(geometry, material);
    pole.name = 'countryPole';
    pole.castShadow = pole.receiveShadow = true;
    pole.userData.size = { x: 0.34, z: 0.34, height: 10 };
    pole.userData.lineAnchors = pins.map(function (x) {
      return new THREE.Vector3(x + 0.06, x ? 9.405 : 9.935, x ? 0.17 : 0);
    });
    return pole;
  };
})();
