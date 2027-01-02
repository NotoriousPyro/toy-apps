/* Real Car — the differential, drawn into the workshop visit's builder by
 * js/models/workshop-drivetrain.js where the driveline meets the driven
 * axle: the pinion on the end of the shaft from the gearbox turns a ring
 * gear bolted to an open carrier, and in the carrier two pinions on a
 * cross pin couple the side gears of the two half shafts, so the wheels
 * may turn at different speeds. A limited-slip unit holds them together
 * through a stack of clutch plates behind each side gear. The axle runs
 * along x, the shaft comes in from -z.
 *
 * RC.models.workshopDifferential = {
 *   SLOT    'differential', the slot of the parts map that picks the unit
 *   UNITS   part id -> unit; any other id, or none, is the open one
 *   build(b, { y, z, part, trial }) -> { half, noseZ }
 * }
 * part: the id in that slot; trial: picked but not bought, its plates glow.
 * half: where the half shafts leave, metres either side of the middle;
 * noseZ: where the shaft from the gearbox joins the pinion. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.workshopDifferential = (function () {
  'use strict';

  /* pairs: a steel and a friction plate each, behind either side gear */
  var UNITS = {
    'differential-street': { pairs: 3, friction: 'brass' },
    'differential-race': { pairs: 5, friction: 'blue', preload: true }
  };
  var OPEN = { pairs: 0 };

  var RING = 0.090;          /* radius of the ring gear's teeth */
  /* its face, so the pinion meshes on the middle line; on the far side of
     the workshop camera, which then looks into the carrier */
  var RING_X = 0.045;
  var GEAR_BACK = 0.040;     /* the back of a side gear, from the middle */
  var PLATE = 0.0035, SPACE = 0.0015;    /* a plate and the gap drawn after it */

  /* teeth round an axis: 'x' or 'z' through (x, y, z) */
  function teeth(b, axis, x, y, z, r, count, long, high, wide) {
    for (var i = 0; i < count; i++) {
      var a = i * Math.PI * 2 / count;
      if (axis === 'x') {
        b.box('steel', long, high, wide, x, y + Math.cos(a) * r, z + Math.sin(a) * r, a, 0, 0);
      } else {
        b.box('steel', wide, high, long, x - Math.sin(a) * r, y + Math.cos(a) * r, z, 0, 0, a);
      }
    }
  }

  function ring(b, y, z) {
    b.put('steel', new THREE.TorusGeometry(RING - 0.012, 0.012, 6, 36), RING_X, y, z,
      0, Math.PI / 2, 0);
    teeth(b, 'x', RING_X - 0.014, y, z, RING, 30, 0.016, 0.018, 0.008);
    for (var i = 0; i < 8; i++) {
      var a = i * Math.PI / 4;
      b.can('black', 0.006, 0.010, RING_X + 0.013, y + Math.cos(a) * (RING - 0.015),
        z + Math.sin(a) * (RING - 0.015), 0, Math.PI / 2, 6);
    }
  }

  /* returns where its shaft ends, ahead of the ring */
  function pinion(b, y, z) {
    var at = z - RING + 0.004, noseZ = at - 0.075;
    b.can('steel', 0.028, 0.034, 0, y, at, Math.PI / 2, 0, 16, 0.020);
    teeth(b, 'z', 0, y, at, 0.025, 11, 0.032, 0.009, 0.006);
    b.can('steel', 0.014, 0.060, 0, y, at - 0.045, Math.PI / 2, 0, 12);
    b.can('alloy', 0.030, 0.020, 0, y, at - 0.035, Math.PI / 2, 0, 18);
    b.can('cast', 0.036, 0.012, 0, y, noseZ, Math.PI / 2, 0, 18);
    return noseZ;
  }

  /* the two side gears and the pinions on their cross pin */
  function gears(b, y, z) {
    [-1, 1].forEach(function (s) {
      /* the narrow face of each cone looks to the middle */
      b.can('steel', s < 0 ? 0.036 : 0.020, 0.018, s * (GEAR_BACK - 0.009), y, z,
        0, -Math.PI / 2, 14, s < 0 ? 0.020 : 0.036);
      teeth(b, 'x', s * (GEAR_BACK - 0.009), y, z, 0.029, 12, 0.017, 0.008, 0.007);
      b.can('brass', s < 0 ? 0.012 : 0.022, 0.018, 0, y + s * 0.031, z,
        0, 0, 12, s < 0 ? 0.022 : 0.012);
    });
    b.can('alloy', 0.006, 0.110, 0, y, z, 0, 0, 10);
  }

  /* alternating plates outward from each side gear; returns how far out
     from the middle the stack ends */
  function plates(b, y, z, unit, trial) {
    var at = GEAR_BACK;
    for (var i = 0; i < unit.pairs * 2; i++) {
      var friction = i % 2 === 1;
      var skin = trial ? 'proposed' : friction ? unit.friction : 'steel';
      [-1, 1].forEach(function (s) {
        b.can(skin, friction ? 0.047 : 0.049, PLATE, s * (at + PLATE / 2), y, z,
          0, Math.PI / 2, 24);
      });
      at += PLATE + SPACE;
    }
    return at;
  }

  /* the adjustable unit's preload springs, round each end of the carrier */
  function preload(b, y, z, end) {
    [-1, 1].forEach(function (s) {
      for (var i = 0; i < 6; i++) {
        var a = i * Math.PI / 3;
        b.can('yellow', 0.007, 0.016, s * (end + 0.014), y + Math.cos(a) * 0.043,
          z + Math.sin(a) * 0.043, 0, Math.PI / 2, 8);
      }
    });
  }

  function build(b, o) {
    var unit = UNITS[o.part] || OPEN, y = o.y, z = o.z;
    ring(b, y, z);
    var noseZ = pinion(b, y, z);
    gears(b, y, z);
    var end = plates(b, y, z, unit, o.trial) + 0.005;
    /* the carrier: an end ring each side and two bridges, open between */
    [-1, 1].forEach(function (s) {
      b.put('cast', new THREE.TorusGeometry(0.052, 0.007, 6, 28), s * end, y, z,
        0, Math.PI / 2, 0);
      b.box('cast', end * 2, 0.012, 0.030, 0, y + s * 0.058, z);
      /* its bearing, and the hoop of the axle housing cut away round it */
      b.can('alloy', 0.030, 0.018, s * (end + 0.016), y, z, 0, Math.PI / 2, 18);
      b.put('cast', new THREE.TorusGeometry(0.036, 0.006, 6, 20), s * (end + 0.028), y, z,
        0, Math.PI / 2, 0);
    });
    if (unit.preload) preload(b, y, z, end);
    return { half: end + 0.030, noseZ: noseZ };
  }

  return { SLOT: 'differential', UNITS: UNITS, build: build };
})();
