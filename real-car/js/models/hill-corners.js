/* Rounded ends for the perimeter hills. Load after models/backdrop.js.
 * Add corner(sx, sz) to the world for each pair of signs (+1 or -1).
 * The straight ridges run to 560 m on a 585 m centre line. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.hillCorners = (function () {
  'use strict';

  function buildCorner() {
    var radius = 25;
    var halfArc = radius * Math.PI / 4;
    /* About 20 m of straight overlap at each end hides the taper.
       Bend all three detail levels alike, keeping the original colours,
       materials and hill-ridge name used by the terrain sampler. */
    /* Sample a longer ridge for finer facets on the outside of the turn. */
    var ridge = RC.models.backdrop.hillRidge(180, 12);
    ridge.traverse(function (mesh) {
      if (!mesh.isMesh) return;
      var geometry = mesh.geometry;
      var p = geometry.attributes.position;
      var crest;
      for (var i = 0; i < p.count; i++) {
        /* Each unindexed triangle has at least one crest vertex. */
        if (i % 3 === 0) {
          var top = p.getY(i) > 0 ? i : (p.getY(i + 1) > 0 ? i + 1 : i + 2);
          crest = p.getZ(top);
        }
        var x = p.getX(i) * 80 / 180, z = p.getZ(i);
        /* Bring adjacent feet together through the bend, blending back
           to the meandering edge of the straight sections at the ends. */
        if (p.getY(i) === 0) {
          var side = z > crest ? 1 : -1;
          if (Math.abs(crest) < 1 || side * crest < 0) {
            var blend = Math.min(1, (40 - Math.abs(x)) / 20);
            z += (crest + side * 4.6 - z) * blend;
          }
        }
        var r = radius + z;
        var angle = Math.PI / 4 - x / radius;
        if (x < -halfArc) p.setXYZ(i, x + halfArc, p.getY(i), r);
        else if (x > halfArc) p.setXYZ(i, r, p.getY(i), halfArc - x);
        else p.setXYZ(i, r * Math.cos(angle), p.getY(i), r * Math.sin(angle));
      }
      geometry.computeVertexNormals();
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
    });
    var size = new THREE.Box3().setFromObject(ridge).getSize(new THREE.Vector3());
    ridge.userData.size = { x: size.x, z: size.z, height: size.y };
    return ridge;
  }

  var template = buildCorner();

  function corner(sx, sz) {
    var ridge = template.clone();
    ridge.position.set(560 * sx, 0, 560 * sz);
    ridge.rotation.y = Math.PI / 4 - Math.atan2(sz, sx);
    return ridge;
  }

  return { corner: corner };
})();
