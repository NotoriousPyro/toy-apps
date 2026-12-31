/* RC.models.bendSign('left' | 'right') — direction as seen from -Z.
 * Metres, origin at the foot of the post. Clones share geometry and
 * materials, so do not dispose or repaint them individually. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.bendSign = (function () {
  'use strict';

  var width = 0.75, height = 0.90, centre = 1.5;
  var templates;

  function build() {
    var sign = new THREE.Group();
    sign.name = 'bendSign';
    sign.userData.face = '-z';
    sign.userData.size = { x: width, z: 0.12, height: centre + height / 2 };

    /* One steel mesh for the rolled plate, rear rails, collars and post. */
    var positions = [], normals = [], colors = [];
    function steel(geometry, y, z, shade) {
      geometry.translate(0, y, z);
      var a = geometry.attributes, index = geometry.index;
      for (var i = 0; i < (index ? index.count : a.position.count); i++) {
        var j = index ? index.getX(i) : i;
        positions.push(a.position.getX(j), a.position.getY(j), a.position.getZ(j));
        normals.push(a.normal.getX(j), a.normal.getY(j), a.normal.getZ(j));
        colors.push(shade, shade, shade);
      }
    }
    var panel = new THREE.Shape();
    var x = width / 2, y = height / 2, r = 0.045;
    panel.moveTo(-x + r, -y);
    panel.lineTo(x - r, -y);
    panel.quadraticCurveTo(x, -y, x, -y + r);
    panel.lineTo(x, y - r);
    panel.quadraticCurveTo(x, y, x - r, y);
    panel.lineTo(-x + r, y);
    panel.quadraticCurveTo(-x, y, -x, y - r);
    panel.lineTo(-x, -y + r);
    panel.quadraticCurveTo(-x, -y, -x + r, -y);
    steel(new THREE.ExtrudeGeometry(panel, {
      depth: 0.015, bevelEnabled: false, curveSegments: 3
    }), centre, -0.07, 1);
    steel(new THREE.CylinderGeometry(0.038, 0.038, 1.85, 10), 0.925, 0, 0.78);
    [-0.25, 0.25].forEach(function (offset) {
      steel(new THREE.BoxGeometry(0.58, 0.042, 0.022), centre + offset, -0.045, 0.65);
      steel(new THREE.CylinderGeometry(0.048, 0.048, 0.056, 10), centre + offset, 0, 0.38);
    });
    var body = new THREE.BufferGeometry();
    body.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    body.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    body.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    var metal = new THREE.Mesh(body, new THREE.MeshStandardMaterial({
      vertexColors: true, color: 0x949a9e, metalness: 0.38, roughness: 0.74
    }));
    metal.name = 'signPost';
    metal.castShadow = metal.receiveShadow = true;
    sign.add(metal);

    /* A small emissive contribution keeps the reflective film readable
       in shade without lighting the black ink or the back of the sign. */
    var canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 384;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffca08';
    ctx.fillRect(0, 0, 320, 384);
    ctx.strokeStyle = ctx.fillStyle = '#101317';
    ctx.lineWidth = 7;
    ctx.lineJoin = 'round';
    ctx.strokeRect(13, 13, 294, 358);
    ctx.beginPath();
    ctx.moveTo(41, 34);
    ctx.lineTo(152, 34);
    ctx.lineTo(285, 192);
    ctx.lineTo(152, 350);
    ctx.lineTo(41, 350);
    ctx.lineTo(174, 192);
    ctx.fill();
    var film = new THREE.CanvasTexture(canvas);
    film.colorSpace = THREE.SRGBColorSpace;
    var face = new THREE.ShapeGeometry(panel, 3);
    var uv = face.attributes.uv;
    for (var i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) / width + 0.5, uv.getY(i) / height + 0.5);
    }
    var front = new THREE.Mesh(face, new THREE.MeshStandardMaterial({
      map: film, emissiveMap: film, emissive: 0xffffff, emissiveIntensity: 0.24,
      roughness: 0.48
    }));
    front.name = 'signFace';
    front.rotation.y = Math.PI;
    front.position.set(0, centre, -0.071);
    sign.add(front);
    var left = sign.clone();
    left.getObjectByName('signFace').rotateZ(Math.PI);
    templates = { left: left, right: sign };
  }

  return function bendSign(direction) {
    if (!templates) build();
    return (direction === 'left' ? templates.left : templates.right).clone();
  };
})();
