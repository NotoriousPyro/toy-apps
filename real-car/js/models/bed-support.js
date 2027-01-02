/* Foot contacts on furnished beds. Make once per interior; whole(mesh), if
 * given, is the shape of a mesh before anything cut or bent it. All coordinates
 * are in the house frame, heights above the finished floor. update takes
 * seconds and planted feet [{x,z,load}] with load from 0 to 1. Use [] to
 * let the bedding rise, and reset on leaving the house. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.bedSupport = (function () {
  'use strict';

  function contains(b, x, z) {
    return x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;
  }

  function make(inside, whole) {
    var beds = inside.userData.supports;
    /* a damaged house draws a cut or bent copy, laid out otherwise: press the
       whole shape, where each bed is found */
    var mesh = inside.getObjectByName('home-fabric');
    var fabric = whole ? whole(mesh) : mesh.geometry;
    var pos = fabric.attributes.position, index = fabric.index;
    function corner(target, j) { target.fromBufferAttribute(pos, index ? index.getX(j) : j); }
    var ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    var point = new THREE.Vector3();
    var pads = beds.map(function (bed) {
      var rest = new Float32Array(bed.count);
      for (var i = 0; i < bed.count; i++) rest[i] = pos.getY(bed.first + i);
      return { bed: bed, rest: rest, active: false };
    });

    /* Sample the uppermost triangle, including the folds and pillows.
       The overhanging quilt never extends the walkable footprint. */
    function sample(x, z) {
      for (var i = 0; i < beds.length; i++) {
        var bed = beds[i];
        if (!contains(bed, x, z)) continue;
        ray.origin.set(x, bed.top + 1, z);
        var height = -Infinity, normal = new THREE.Vector3();
        for (var j = bed.start; j < bed.end; j += 3) {
          corner(a, j);
          corner(b, j + 1);
          corner(c, j + 2);
          if (ray.intersectTriangle(a, b, c, true, point) && point.y > height) {
            height = point.y;
            THREE.Triangle.getNormal(a, b, c, normal);
          }
        }
        if (height > -Infinity) return { height: height, normal: normal, bed: bed };
      }
      return null;
    }

    function update(dt, feet) {
      pads.forEach(function (pad) {
        var bed = pad.bed;
        var contacts = feet.filter(function (f) { return f.load > 0 && contains(bed, f.x, f.z); });
        if (!contacts.length && !pad.active) return;
        pad.active = false;
        var press = 1 - Math.exp(-22 * dt), release = 1 - Math.exp(-10 * dt);
        for (var i = 0; i < bed.count; i++) {
          var k = bed.first + i, load = 0;
          for (var j = 0; j < contacts.length; j++) {
            var f = contacts[j], dx = pos.getX(k) - f.x, dz = pos.getZ(k) - f.z;
            var weight = Math.max(0, 1 - (dx * dx + dz * dz) / (0.20 * 0.20));
            load += f.load * weight * weight;
          }
          /* Anchor the underside to the slats. The covers and pillows
             above the mattress follow the same displacement. */
          var rest = pad.rest[i], y = pos.getY(k);
          var target = rest - 0.04 * Math.min(1, load) * Math.min(1, Math.max(0, (rest - 0.3) / 0.2));
          y += (target - y) * (target < y ? press : release);
          if (rest - y < 0.00001) y = rest;
          else pad.active = true;
          pos.setY(k, y);
        }
        pos.needsUpdate = true;
      });
    }

    return { beds: beds, sample: sample, update: update, reset: function () { update(Infinity, []); } };
  }

  return { make: make };
})();
