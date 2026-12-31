/* Real Car — low clipped garden hedge.
 *
 * RC.models.gardenHedge = { hedge(length, variant) }
 *
 * hedge() returns a THREE.LOD named 'garden-hedge'. Meters, +Y up, origin at
 * ground center. It runs along X at rotation.y = 0, both long sides look the
 * same. length is 1 to 12 (default 4), in steps of half a meter; variant 0
 * to 2 changes the leaves, so neighbours do not repeat. It stands about
 * 0.9 high, below the front windows. userData.size = {x, z, height}.
 * For a closed corner let both runs end 0.3 m past the middle line of the other.
 *
 * Every band is one draw. Hedges of the same length and variant share their
 * geometry and all hedges share the materials and the leaf picture: do not
 * dispose or tint those of a single hedge. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.gardenHedge = (function () {
  'use strict';

  var STEP = 0.25;              /* m between two cross sections */
  var MIDDLE = 0.4;             /* m, height of the axis the rows run around */
  /* Cross section from the back foot over the top to the front foot: z, y.
     Clipped straight, a little wider below, with worn edges. */
  var SHAPE = [[-0.27, 0], [-0.28, 0.2], [-0.265, 0.45], [-0.235, 0.66], [-0.15, 0.735],
    [0, 0.75], [0.15, 0.735], [0.235, 0.66], [0.265, 0.45], [0.28, 0.2], [0.27, 0]];
  var GREENS = [0x55753a, 0x64853f, 0x466833, 0x71904a, 0x4d6f3e];
  var cache = {}, near = null, far = null;

  function random(seed) {
    return function () {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
  }

  /* Left half: a loose sprig on nothing. Right half: a wall of leaves.
     Pale, because the vertex colours give the green. */
  function leaves() {
    var canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    var g = canvas.getContext('2d'), rnd = random(4711);
    function leaf(x, y, size, angle, tone) {
      g.save();
      g.translate(x, y);
      g.rotate(angle);
      g.fillStyle = 'rgb(' + tone + ',' + tone + ',' + Math.round(tone * 0.9) + ')';
      g.beginPath();
      g.moveTo(0, -size);
      g.quadraticCurveTo(size * 0.85, -size * 0.1, 0, size);
      g.quadraticCurveTo(-size * 0.85, -size * 0.1, 0, -size);
      g.fill();
      g.strokeStyle = 'rgba(255,255,235,0.35)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(0, -size * 0.8);
      g.lineTo(0, size);
      g.stroke();
      g.restore();
    }
    var i;
    for (i = 0; i < 70; i++) {
      var a = rnd() * Math.PI * 2, r = 104 * Math.sqrt(rnd());
      leaf(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 15 + rnd() * 6,
        a + Math.PI / 2 + (rnd() - 0.5) * 1.6, Math.round(135 + 110 * i / 70));
    }
    g.save();
    g.beginPath();
    g.rect(256, 0, 256, 256);
    g.clip();
    g.fillStyle = '#3c3c36';
    g.fillRect(256, 0, 256, 256);
    for (i = 0; i < 800; i++) {
      leaf(256 + rnd() * 256, rnd() * 256, 9 + rnd() * 5, rnd() * Math.PI * 2,
        Math.round(70 + 150 * i / 800));
    }
    g.restore();
    var map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    return map;
  }

  function materials() {
    if (near) return;
    var look = { vertexColors: true,
      map: typeof document === 'undefined' ? null : leaves(), alphaTest: 0.4 };
    far = new THREE.MeshLambertMaterial(look);
    look.roughness = 0.9;
    near = new THREE.MeshStandardMaterial(look);
  }

  /* cards: sprigs on a square meter; size: half their width */
  function build(length, variant, cards, size) {
    var rnd = random(91 + variant * 977 + Math.round(length * 2) * 31);
    var position = [], normal = [], color = [], uv = [], index = [];
    var tint = new THREE.Color(), other = new THREE.Color();
    function green(y, light) {
      tint.setHex(GREENS[Math.floor(rnd() * GREENS.length)]);
      tint.lerp(other.setHex(GREENS[Math.floor(rnd() * GREENS.length)]), rnd());
      /* shaded towards the foot */
      return tint.multiplyScalar(light * (0.55 + 0.45 * Math.min(1, y / 0.5)));
    }
    var ab = new THREE.Vector3(), ac = new THREE.Vector3();
    /* a triangle that shows its front to the outside */
    function face3(a, b, c) {
      function at(i, to) { return to.fromArray(position, i * 3); }
      var from = at(a, new THREE.Vector3());
      at(b, ab).sub(from).cross(at(c, ac).sub(from));
      if (ab.dot(ac.fromArray(normal, b * 3)) < 0) index.push(a, c, b);
      else index.push(a, b, c);
    }
    function vertex(p, n, c, u, v) {
      position.push(p.x, p.y, p.z);
      normal.push(n.x, n.y, n.z);
      color.push(c.r, c.g, c.b);
      uv.push(u, v);
      return position.length / 3 - 1;
    }

    /* The body: rows of cross sections, pulled in and closed at both ends. */
    var count = Math.round(length / STEP), rows = [], i, j;
    var ends = [[0, 0], [0, 0.72], [0.07, 0.95]];
    function row(x, scale, push) {
      rows.push(SHAPE.map(function (s, k) {
        var foot = k === 0 || k === SHAPE.length - 1;
        var bump = foot || !scale ? 0 : (rnd() - 0.5) * 0.045;
        return {
          at: new THREE.Vector3(x + (foot || !scale ? 0 : (rnd() - 0.5) * 0.04),
            foot ? 0 : MIDDLE + (s[1] - MIDDLE) * scale + (s[1] > MIDDLE ? bump : 0),
            s[0] * scale + Math.sign(s[0]) * bump),
          out: new THREE.Vector3(push, (s[1] - MIDDLE) * (s[1] > 0.6 ? 3 : 0.4), s[0] * 3).normalize()
        };
      }));
    }
    ends.forEach(function (e) { row(-length / 2 + e[0], e[1], e[1] < 0.9 ? -2 : -0.7); });
    for (i = 1; i < count; i++) row(-length / 2 + i * STEP, 1, 0);
    ends.reverse().forEach(function (e) { row(length / 2 - e[0], e[1], e[1] < 0.9 ? 2 : 0.7); });
    var patches = [];
    for (i = 0; i + 1 < rows.length; i++) {
      for (j = 0; j + 1 < SHAPE.length; j++) {
        var q = [rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]];
        var area = new THREE.Vector3().subVectors(q[2].at, q[0].at)
          .cross(new THREE.Vector3().subVectors(q[3].at, q[1].at)).length() / 2;
        if (area < 1e-5) continue;
        patches.push({ q: q, area: area });
        var u = 0.51 + rnd() * 0.2, v = rnd() * 0.5, o = [];
        for (var k = 0; k < 4; k++) {
          o.push(vertex(q[k].at, q[k].out, green(q[k].at.y, cards ? 1.35 : 1.7),
            u + (k > 1 ? 0.27 : 0), v + (k === 1 || k === 2 ? 0.45 : 0)));
        }
        face3(o[0], o[1], o[2]);
        face3(o[0], o[2], o[3]);
      }
    }

    /* Sprigs over it, tilted this way and that; they make the outline. */
    patches.forEach(function (patch) {
      var many = patch.area * cards;
      many = Math.floor(many) + (rnd() < many % 1 ? 1 : 0);
      while (many-- > 0) {
        var s = rnd(), t = rnd(), a = patch.q;
        var at = a[0].at.clone().lerp(a[1].at, s)
          .lerp(a[3].at.clone().lerp(a[2].at, s), t);
        var out = a[0].out.clone().lerp(a[1].out, s)
          .lerp(a[3].out.clone().lerp(a[2].out, s), t).normalize();
        var face = out.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5)
          .multiplyScalar(1.5)).normalize();
        var half = size * (0.75 + rnd() * 0.5);
        at.addScaledVector(out, rnd() * 0.025);
        at.y = Math.max(at.y, half * 0.6);
        var right = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(face)
          .normalize().multiplyScalar(half);
        var up = face.clone().cross(right);
        var c = green(at.y, 1.5 + rnd() * 0.6).clone(), first = position.length / 3;
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (e) {
          vertex(at.clone().addScaledVector(right, e[0]).addScaledVector(up, e[1]), out, c,
            e[0] > 0 ? 0.49 : 0.01, e[1] > 0 ? 0.99 : 0.01);
        });
        face3(first, first + 1, first + 2);
        face3(first, first + 2, first + 3);
      }
    });

    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    geometry.computeBoundingBox();
    return geometry;
  }

  function hedge(length, variant) {
    length = Math.round(Math.min(12, Math.max(1, Number(length) || 4)) * 2) / 2;
    variant = Math.abs(Math.floor(Number(variant) || 0)) % 3;
    materials();
    var key = length + '/' + variant;
    var bands = cache[key] || (cache[key] = [
      build(length, variant, 75, 0.085), build(length, variant, 28, 0.13),
      build(length, variant, 0, 0)]);
    var lod = new THREE.LOD();
    lod.name = 'garden-hedge';
    bands.forEach(function (geometry, band) {
      var mesh = new THREE.Mesh(geometry, band === 2 ? far : near);
      mesh.castShadow = band < 2;
      mesh.receiveShadow = true;
      lod.addLevel(mesh, [0, 22, 65][band]);
    });
    var size = bands[0].boundingBox.getSize(new THREE.Vector3());
    lod.userData.size = { x: size.x, z: size.z, height: bands[0].boundingBox.max.y };
    return lod;
  }

  return { hedge: hedge };
})();
