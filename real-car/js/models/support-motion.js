/* Real Car — js/models/support-motion.js: the movement of a support while it
 * bends, and handing it on: to the next bend when another blow lands, and to
 * the section that breaks loose (js/building-damage.js).
 *
 * A bent shape (`rec`) goes from `from` to `to` as its spring k runs 0..1,
 * each point after its own of `delays`; `push` is the movement it already had.
 *
 * RC.models.supportMotion = {
 *   eased(k, delay) how far along, 0..1, a point is that answers after delay
 *   shape(rec, k)   draw it at k
 *   carry(rec)      before from and to are set anew: keep how it is moving
 *   rate(rec)       movement of each point now, per second of spring
 *   fit(points, rates) -> { at, v, w }  the one linear and angular velocity
 *                   closest to that of all points (flat xyz arrays)
 *   release(step, s) -> { v, w }  how the slab s, posed by step(s, t), moves
 *                   as its joint lets go at s.delay
 * } */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.supportMotion = (function () {
  'use strict';

  var STEP = 1 / 60;      /* s, to see how a posed slab is moving */
  var SPRING = 1;         /* s of time that the spring takes, as flex() runs it */
  var SHOVE = 0.9;        /* m/s per unit of drift */
  var TUMBLE = 0.6;       /* rad/s per radian of the posed tumble */

  function along(k, delay) {
    return k < 1 ? Math.max(0, Math.min(1, (k - delay) / Math.max(0.05, 1 - delay))) : 1;
  }
  /* how far along its way a point is, 0..1 */
  function eased(k, delay) {
    var u = along(k, delay);
    return u * u * (3 - 2 * u);
  }

  /* movement carried in: starts at its speed, and is spent by the end */
  function coast(k) { return k < 1 ? k * (1 - k) * (1 - k) : 0; }

  function shape(rec, k) {
    var a = rec.geo.attributes.position.array, push = rec.push, on = coast(k);
    for (var i = 0; i < a.length; i += 3) {
      var ease = eased(k, rec.delays ? rec.delays[i / 3] : 0);
      for (var c = i; c < i + 3; c++) {
        a[c] = rec.from[c] + (rec.to[c] - rec.from[c]) * ease + (push ? push[c] * on : 0);
      }
    }
    rec.k = k;
    rec.geo.attributes.position.needsUpdate = true;
  }

  function rate(rec) {
    var out = new Float32Array(rec.from.length), k = rec.k == null ? 1 : rec.k;
    if (k >= 1) return out;
    var slope = 1 - 4 * k + 3 * k * k;          /* of coast() */
    for (var i = 0; i < out.length; i += 3) {
      var delay = rec.delays ? rec.delays[i / 3] : 0, u = along(k, delay);
      var ease = 6 * u * (1 - u) / Math.max(0.05, 1 - delay);
      for (var c = i; c < i + 3; c++) {
        out[c] = ((rec.to[c] - rec.from[c]) * ease + (rec.push ? rec.push[c] * slope : 0)) / SPRING;
      }
    }
    return out;
  }

  function carry(rec) {
    rec.push = rate(rec);
    rec.k = 0;
  }

  /* Least squares: v is the mean rate, and w solves I w = sum of r x (rate - v). */
  function fit(points, rates) {
    var n = points.length / 3, at = new THREE.Vector3(), v = new THREE.Vector3();
    var r = new THREE.Vector3(), d = new THREE.Vector3(), turning = new THREE.Vector3();
    var i, xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0;
    for (i = 0; i < n; i++) {
      at.add(r.fromArray(points, i * 3));
      v.add(d.fromArray(rates, i * 3));
    }
    at.divideScalar(n || 1);
    v.divideScalar(n || 1);
    for (i = 0; i < n; i++) {
      r.fromArray(points, i * 3).sub(at);
      d.fromArray(rates, i * 3).sub(v);
      turning.add(d.crossVectors(r, d));
      xx += r.y * r.y + r.z * r.z;
      yy += r.x * r.x + r.z * r.z;
      zz += r.x * r.x + r.y * r.y;
      xy -= r.x * r.y;
      xz -= r.x * r.z;
      yz -= r.y * r.z;
    }
    var inertia = new THREE.Matrix3().set(xx, xy, xz, xy, yy, yz, xz, yz, zz);
    /* points on one line say nothing about turning around it */
    var flat = Math.abs(inertia.determinant()) < 1e-9;
    return { at: at, v: v, w: flat ? new THREE.Vector3() : turning.applyMatrix3(inertia.invert()) };
  }

  function release(step, s) {
    step(s, s.delay - STEP);
    var from = s.g.position.clone(), turn = s.g.quaternion.clone().invert();
    step(s, s.delay);
    var d = s.g.quaternion.clone().multiply(turn);
    if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
    var sine = Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z);
    var spin = sine > 1e-9 ? 2 * Math.atan2(sine, d.w) / sine / STEP : 0;
    var v = s.g.position.clone().sub(from).divideScalar(STEP);
    var w = new THREE.Vector3(d.x, d.y, d.z).multiplyScalar(spin);
    /* the blow shoves it away as it goes, which no pose before shows */
    if (s.drift) {
      v.x += s.drift.x * SHOVE;
      v.z += s.drift.z * SHOVE;
    }
    /* a slab with no hinge holds still until it goes: it has what it brought,
       and turns over as it breaks off */
    if (!s.hinge) {
      if (s.tumble) w.addScaledVector(s.axis, s.tumble * TUMBLE);
      if (s.motion) {
        v.add(s.motion.v);
        w.add(s.motion.w);
      }
    }
    return { v: v, w: w };
  }

  return { eased: eased, shape: shape, carry: carry, rate: rate, fit: fit, release: release };
})();
