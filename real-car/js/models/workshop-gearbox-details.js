/* Real Car — the gearbox itself, drawn into the workshop visit's
 * builder by js/models/workshop-drivetrain.js: a contoured cast case
 * with its sides cut open, and the train inside it on matched shafts.
 *
 * A manual box carries two shafts one above the other, the input above
 * (it meets the bellhousing) and the output below (it leaves to the prop
 * shaft); each ratio is a pair of gears meshing between the shafts, so
 * the pair's radii sum to the shaft centres' distance and their quotient
 * is the box's ratio — first gear the biggest pair, top gear the
 * smallest. A CVT (gearbox.cvt) carries no gears at all: two variable
 * pulleys on axles across the case, facing the open side, with the drive
 * belt round them in the plane of the opening.
 *
 * RC.models.workshopGearboxDetails.layout(o)   the train's numbers, no THREE
 * RC.models.workshopGearboxDetails.build(b, o) draws case and train, returns the layout
 * o: { w, l, zc, bottom, top, skin, ratios, cvt } — the case envelope the
 * drivetrain measured, the material the case wears, and the box's ratios.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.workshopGearboxDetails = (function () {
  'use strict';

  var WALL = 0.02;        /* casing plate thickness */
  var GEAR_W = 0.024;     /* gear face width */
  var TOOTH_H = 0.007;    /* tooth height above the gear blank */
  var BELT_R = 0.007;     /* drive belt tube radius */
  var APART = 0.07;       /* open belt run between the two CVT pulleys */
  var CLEAR = 0.012;      /* running clearance inside the case plates */

  /* the belt round two pulleys, each [y, z, ride radius]: an arc round
     the far side of each and the two outer tangents between them;
     points are [x, y, z] */
  function beltLoop(p, q) {
    var dy = q[0] - p[0], dz = q[1] - p[1];
    var phi = Math.atan2(dy, dz), alpha = Math.acos((p[2] - q[2]) / Math.hypot(dy, dz));
    var pts = [], N = 8, RUN = 4;
    function at(c, t) { return [0, c[0] + Math.sin(t) * c[2], c[1] + Math.cos(t) * c[2]]; }
    function arc(c, from, to) {
      for (var i = 0; i <= N; i++) pts.push(at(c, from + (to - from) * i / N));
    }
    /* points along a straight run, so the curve through them stays flat */
    function run(a, b) {
      for (var i = 1; i < RUN; i++) {
        pts.push([0, a[1] + (b[1] - a[1]) * i / RUN, a[2] + (b[2] - a[2]) * i / RUN]);
      }
    }
    arc(p, phi + alpha, phi + 2 * Math.PI - alpha);
    run(at(p, phi - alpha), at(q, phi - alpha));
    arc(q, phi - alpha, phi + alpha);
    run(at(q, phi + alpha), at(p, phi + alpha));
    return { points: pts, rIn: p[2], rOut: q[2] };
  }

  /* where the shafts run and how big each gear is, from the case and the
     ratios alone; the tallest reach above the input shaft (top gear) and
     below the output shaft (first gear), plus the shaft distance, must
     fit the case height */
  function layout(o) {
    var h = o.top - o.bottom;
    if (o.cvt) {
      var R = Math.min(0.050, h * 0.25);
      var yIn = o.top - CLEAR - R, yOut = o.bottom + CLEAR + R;
      var d = Math.max(R, yIn - yOut);
      yOut = yIn - d;
      var rideIn = R * 0.55, rideOut = R * 0.85;
      /* apart along the case, or the two pulleys run into each other */
      var zIn = o.zc - R - APART / 2, zOut = o.zc + R + APART / 2;
      return { cvt: true, d: d, yIn: yIn, yOut: yOut, zIn: zIn, zOut: zOut, R: R,
        rideIn: rideIn, rideOut: rideOut,
        belt: beltLoop([yIn, zIn, rideIn + BELT_R], [yOut, zOut, rideOut + BELT_R]) };
    }
    var kMax = Math.max.apply(null, o.ratios), kMin = Math.min.apply(null, o.ratios);
    var aMax = kMax / (1 + kMax), bMin = 1 / (1 + kMin);
    var d = Math.max(0.02, (h - 0.02) / (1 + aMax + bMin) * 0.95);
    var yIn = o.top - 0.01 - bMin * d, yOut = yIn - d;
    var n = o.ratios.length;
    var z0 = o.zc - o.l * 0.32, z1 = o.zc + o.l * 0.30;
    var gears = o.ratios.map(function (k, i) {
      return { k: k, z: n > 1 ? z0 + (z1 - z0) * i / (n - 1) : o.zc,
        rIn: d / (1 + k), rOut: d * k / (1 + k) };
    });
    return { cvt: false, d: d, yIn: yIn, yOut: yOut, gears: gears };
  }

  function gearCount(r) {
    return Math.min(16, Math.max(6, Math.round(2 * Math.PI * r / 0.016)));
  }

  /* teeth round a gear blank; the count follows the radius so every pair
     shares one tooth size, and the phases interleave at the mesh point */
  function teeth(b, y, z, r, phase) {
    var count = gearCount(r), pitch = 2 * Math.PI / count;
    var w = pitch * (r + TOOTH_H / 2) * 0.55;
    for (var i = 0; i < count; i++) {
      var a = phase + i * pitch;
      b.box('steel', TOOTH_H, w, GEAR_W * 0.85,
        Math.cos(a) * (r + TOOTH_H / 2), y + Math.sin(a) * (r + TOOTH_H / 2), z, 0, 0, a);
    }
  }

  function gear(b, y, z, r, phase) {
    b.can('steel', r, GEAR_W, 0, y, z, Math.PI / 2, 0, r > 0.04 ? 20 : 12);
    teeth(b, y, z, r, phase);
  }

  /* a bolted flange where the bellhousing or the prop shaft joins */
  function flange(b, o, s, bolts) {
    var w = o.w, l = o.l, zc = o.zc;
    var mid = (o.bottom + o.top) / 2, h = o.top - o.bottom;
    var z = zc + s * (l / 2 + 0.013);
    b.box(o.skin, w * 0.92, h * 0.86, 0.010, 0, mid, z);
    for (var i = 0; i < bolts; i++) {
      var a = i * Math.PI * 2 / bolts;
      b.can('steel', 0.0065, 0.008, Math.cos(a) * w * 0.40, mid + Math.sin(a) * h * 0.36,
        zc + s * (l / 2 + 0.018), Math.PI / 2, 0, 6);
    }
  }

  /* the cast case round the train: floor pan, a tapered roof, both end
     walls with bearing bosses and ribs, bright machined strips on the
     cut edges and bolted flanges at the joins; the sides stay open —
     that opening is the cutaway */
  function casing(b, o, lay) {
    var w = o.w, l = o.l, zc = o.zc, skin = o.skin;
    var bottom = o.bottom, top = o.top, mid = (bottom + top) / 2, h = top - bottom;
    var edge = w / 2 + 0.0015;
    b.box(skin, w, WALL, l, 0, bottom, zc);
    b.box(skin, w * 0.66, WALL, l, 0, top, zc);
    [-1, 1].forEach(function (s) {
      b.box(skin, w * 0.24, WALL, l, s * w * 0.37, top - 0.022, zc, 0, 0, -s * 0.32);
      b.box(skin, w, h, WALL, 0, mid, zc + s * l / 2);
      /* bearing bosses only where a shaft actually passes through */
      var bosses = lay.cvt ? (s < 0 ? [lay.yIn] : [lay.yOut]) : [lay.yIn, lay.yOut];
      bosses.forEach(function (y) {
        b.can(skin, 0.030, 0.018, 0, y, zc + s * (l / 2 + 0.008), Math.PI / 2, 0, 16);
      });
      [-1, 1].forEach(function (t) {
        b.box(skin, 0.012, h * 0.8, 0.010, t * w * 0.30, mid, zc + s * (l / 2 + 0.014));
      });
      b.box('steel', 0.003, WALL, l, s * edge, bottom, zc);
      b.box('steel', 0.003, WALL, l, s * edge, top, zc);
      b.box('steel', 0.003, h, WALL, s * edge, mid, zc + s * l / 2);
      b.box(skin, 0.014, 0.016, l * 0.9, s * (w / 2 - 0.007), bottom + 0.018, zc);
    });
    flange(b, o, -1, 8);
    flange(b, o, 1, 6);
  }

  /* the manual train: both shafts the length of the case on bearings in
     the end walls, a meshing pair per ratio, synchro hubs between the
     pairs on the output shaft, and the final drive at the back */
  function train(b, o, lay) {
    var l = o.l, zc = o.zc;
    [[lay.yIn, 0.011], [lay.yOut, 0.013]].forEach(function (shaft) {
      var y = shaft[0];
      b.can('steel', shaft[1], l * 0.98, 0, y, zc, Math.PI / 2, 0, 10);
      [-1, 1].forEach(function (s) {
        b.can('alloy', 0.024, 0.030, 0, y, zc + s * l / 2, Math.PI / 2, 0, 16);
        b.can('brass', 0.016, 0.034, 0, y, zc + s * l / 2, Math.PI / 2, 0, 12);
      });
    });
    lay.gears.forEach(function (g) {
      gear(b, lay.yIn, g.z, g.rIn, -Math.PI / 2);
      gear(b, lay.yOut, g.z, g.rOut, Math.PI / 2 + Math.PI / gearCount(g.rOut));
    });
    for (var i = 0; i + 1 < lay.gears.length; i++) {
      b.can('brass', 0.017, 0.026, 0, lay.yOut,
        (lay.gears[i].z + lay.gears[i + 1].z) / 2, Math.PI / 2, 0, 12);
    }
    b.can('steel', 0.048, 0.028, 0, lay.yOut, zc + l * 0.40, Math.PI / 2, 0, 20);
    b.can('alloy', 0.030, 0.016, 0, lay.yOut, zc + l * 0.46, Math.PI / 2, 0, 16);
  }

  /* a CVT: two variable pulleys on axles across the case, each on a
     post, facing the open side, the belt round them in the plane of the
     opening; the input pulley runs small and the output large, so the
     belt sits deep in one V and high in the other */
  function cvt(b, o, lay) {
    var w = o.w, l = o.l, zc = o.zc, R = lay.R;
    var gap = 0.012, half = 0.020;      /* the V gap the belt rides in */
    var midY = (lay.yIn + lay.yOut) / 2;
    [[lay.yIn, lay.zIn, lay.rideIn], [lay.yOut, lay.zOut, lay.rideOut]].forEach(function (p) {
      var y = p[0], z = p[1], ride = p[2];
      b.box(o.skin, 0.012, lay.d + 2 * R, 0.014, -w * 0.21, midY, z);
      b.can('steel', 0.010, w * 0.42, -w * 0.02, y, z, 0, Math.PI / 2, 10);
      b.can('steel', ride, half, -(gap + half / 2), y, z, 0, Math.PI / 2, 24, R);
      b.can('steel', R, half, gap + half / 2, y, z, 0, Math.PI / 2, 24, ride);
    });
    /* the stubs that bring drive in at the input height and take it out
       at the output height, each from its pulley to a bearing in its end
       wall */
    [[lay.yIn, lay.zIn, -1, 0.011], [lay.yOut, lay.zOut, 1, 0.013]].forEach(function (p) {
      var end = zc + p[2] * l / 2;
      b.can('steel', p[3], Math.abs(end - p[1]), 0, p[0], (end + p[1]) / 2, Math.PI / 2, 0, 10);
      b.can('alloy', 0.024, 0.030, 0, p[0], end, Math.PI / 2, 0, 16);
    });
    var curve = new THREE.CatmullRomCurve3(lay.belt.points.map(function (p) {
      return new THREE.Vector3(p[0], p[1], p[2]);
    }), true);
    b.put('rubber', new THREE.TubeGeometry(curve, 64, BELT_R, 8, true), 0, 0, 0);
  }

  /* draw the case and its train into the visit's builder; returns the
     layout so the drivetrain can meet the shafts at their heights */
  function build(b, o) {
    var lay = layout(o);
    casing(b, o, lay);
    if (lay.cvt) cvt(b, o, lay); else train(b, o, lay);
    return lay;
  }

  return { build: build, layout: layout };
})();
