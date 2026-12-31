/* Overhead wires for one run of country poles.
 *
 *   RC.models.countryWires(poles)  ->  THREE.Mesh
 *
 * poles is the run in order from end to end. Each entry is a
 * RC.models.countryPole() mesh, or the THREE.Matrix4 of an instanced one, in
 * world coordinates. Call it once per run: a call never links to another run,
 * and draws all its spans at once. A pole may face either way along the road.
 *
 * The mesh holds world coordinates, so add it to the scene or to a group that
 * is not moved. The material widens distant wires to a pixel and fades them
 * instead, so they do not break into dots: do not merge the geometry into one
 * with another material. All runs share the material.
 * userData.spans is the number of gaps between poles that are strung. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.countryWires = (function () {
  'use strict';

  var RADIUS = 0.009;        /* m */
  var SAG = 1 / 2600;        /* m of sag per square metre of span: 0.6 at 40 */
  var STEP = 2.5;            /* m of wire per straight piece */
  var material, pixel = { value: 0.002 }, view, modelAnchors;

  function wireMaterial() {
    var m = new THREE.MeshLambertMaterial({ color: 0x34373a, transparent: true, depthWrite: false });
    m.onBeforeCompile = function (shader) {
      shader.uniforms.wirePixel = pixel;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' +
          'attribute vec4 along;\n' +          /* direction, side */
          'uniform float wirePixel;\n' +       /* size of a pixel 1 m away */
          'varying vec3 vWire;')
        .replace('#include <project_vertex>', '#include <project_vertex>\n' +
          'float px = wirePixel * max(-mvPosition.z, 0.1);\n' +
          'float real = ' + RADIUS + ' / px;\n' +
          'float shown = max(real, 0.5);\n' +
          'vec3 across = cross(mvPosition.xyz, (modelViewMatrix * vec4(along.xyz, 0.0)).xyz);\n' +
          'across /= max(length(across), 1e-5);\n' +
          'vWire = vec3(along.w * (shown + 1.0), shown, pow(min(real / 0.5, 1.0), 0.6));\n' +
          'mvPosition.xyz += across * vWire.x * px;\n' +
          'gl_Position = projectionMatrix * mvPosition;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWire;')
        .replace('#include <map_fragment>', '#include <map_fragment>\n' +
          'diffuseColor.a *= vWire.z * clamp(vWire.y + 0.5 - abs(vWire.x), 0.0, 1.0);');
    };
    m.customProgramCacheKey = function () { return 'countryWires'; };
    return m;
  }

  function measurePixel(renderer, scene, camera) {
    view = renderer.getCurrentViewport(view || new THREE.Vector4());
    pixel.value = 2 / (camera.projectionMatrix.elements[5] * Math.max(view.w, 1));
  }

  /* World points of one pole, ordered by its own x. */
  function anchorsOf(pole) {
    var points, matrix = pole;
    if (pole.isObject3D) {
      pole.updateWorldMatrix(true, false);
      matrix = pole.matrixWorld;
      points = pole.userData.lineAnchors;
    } else {
      points = modelAnchors = modelAnchors || RC.models.countryPole().userData.lineAnchors;
    }
    return points.map(function (p) { return p.clone().applyMatrix4(matrix); });
  }

  return function countryWires(poles) {
    var positions = [], normals = [], along = [], indices = [];
    var ends = poles.map(anchorsOf), centre = new THREE.Vector3(), i;

    /* A pole that faces the other way has its pins mirrored: turn them
       round, or the outer wires would cross in the middle of the span. */
    for (i = 1; i < ends.length; i++) {
      var a = ends[i - 1], b = ends[i], last = a.length - 1;
      var dot = (a[last].x - a[0].x) * (b[last].x - b[0].x) +
        (a[last].z - a[0].z) * (b[last].z - b[0].z);
      if (dot < 0) b.reverse();
    }
    if (ends.length) {
      centre.addVectors(ends[0][0], ends[ends.length - 1][0]).multiplyScalar(0.5);
    }

    function string(from, to) {
      var dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
      var span = Math.sqrt(dx * dx + dz * dz), sag = span * span * SAG;
      var pieces = Math.max(4, Math.ceil(span / STEP)), start = positions.length / 3;
      for (var k = 0; k <= pieces; k++) {
        var t = k / pieces, slope = dy - 4 * sag * (1 - 2 * t);
        for (var side = -1; side <= 1; side += 2) {
          positions.push(from.x + dx * t - centre.x,
            from.y + dy * t - 4 * sag * t * (1 - t) - centre.y,
            from.z + dz * t - centre.z);
          normals.push(0, 1, 0);
          along.push(dx, slope, dz, side);
        }
        if (k < pieces) {
          var n = start + k * 2;
          indices.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
        }
      }
    }
    for (i = 1; i < ends.length; i++) {
      for (var w = 0; w < ends[i].length; w++) string(ends[i - 1][w], ends[i][w]);
    }

    var geometry = new THREE.BufferGeometry();
    geometry.setIndex(indices);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('along', new THREE.Float32BufferAttribute(along, 4));
    material = material || wireMaterial();
    var mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'countryWires';
    mesh.position.copy(centre);
    mesh.onBeforeRender = measurePixel;
    mesh.userData.spans = Math.max(0, ends.length - 1);
    return mesh;
  };
})();
