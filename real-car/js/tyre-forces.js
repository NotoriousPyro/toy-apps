/* RC.tyreForces.create() owns wheel speeds, suspension load and brake
 * pressure for one car. reset() on vehicle change or respawn.
 *
 * step(seconds, input) reads the current speed (forward), lateral (right),
 * yawRate (left), road wheel steer (right, radians), signed drive request
 * (m/s²), brake and handbrake (0..1), mu and grass. Optional massKg,
 * wheelbaseM, cgHeightM, frontShare, radiusM, brakeScale and yawInertia
 * override the family sedan. frontMu/rearMu allow a split surface, and
 * frontBias, drag (a factor) and recovery (of a rear slide) the car's kind.
 * stiffness (a factor) is how soon the fitted tyres build cornering force.
 * rimMax (m/s) is the fastest the engine can turn a driven wheel.
 *
 * Returned speed, lateral and yawRate are ready for the next step. Move
 * heading by yaw radians. ax, ay are body accelerations from forces, not
 * including frame rotation. front/rear each represent two matching wheels:
 * loadN, fx and fy (body frame, N), omega (rad/s), angle (radians this
 * frame), slip ratio and slipAngle (radians). The result is reused.
 */
window.RC = window.RC || {};
RC.tyreForces = (function () {
  'use strict';

  /* a driven wheel may turn this much faster than the ground for SPIN_FREE
     seconds and longer; past that the excess dies away over SPIN_EASE */
  var SPIN_MPS = 1.5, SPIN_SHARE = 0.08, SPIN_FREE = 0.4, SPIN_EASE = 0.25, SPIN_FLARE = 12;

  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function resist(v, loss) { return Math.sign(v) * Math.max(0, Math.abs(v) - loss); }

  function pedal(curve, value) {
    for (var i = 1; i < curve.length; i++) {
      var a = curve[i - 1], b = curve[i];
      if (value <= b[0]) return a[1] + (b[1] - a[1]) * (value - a[0]) / (b[0] - a[0]);
    }
    return curve[curve.length - 1][1];
  }

  function axle() {
    return { loadN: 0, fx: 0, fy: 0, omega: 0, angle: 0, slip: 0, slipAngle: 0, spin: 0 };
  }

  function create() {
    var out, front, rear, transfer, fresh;
    function reset() {
      front = axle();
      rear = axle();
      transfer = 0;
      fresh = true;
      out = { front: front, rear: rear, pressure: 0 };
    }
    reset();

    function step(dt, input) {
      var tuning = RC.data.physicsTuning, car = tuning.vehicle;
      var loads = tuning.weightTransfer, brakes = tuning.brakes;
      var mass = input.massKg || car.massKg, length = input.wheelbaseM || car.wheelbaseM;
      var share = input.frontShare || loads.staticFrontLoadN / (loads.staticFrontLoadN + loads.staticRearLoadN);
      var transferGain = mass * (input.cgHeightM || car.cgHeightM) / length;
      var weight = mass * 9.81, radius = input.radiusM || 0.32;
      var inertia = input.yawInertia || mass * length * length * 0.23;
      var mu = input.mu == null ? (input.grass ? tuning.grip.grass : tuning.grip.asphaltDry) : input.mu;
      var service = clamp(+input.brake || 0, 0, 1);
      var hand = clamp(+input.handbrake || 0, 0, 1);
      var steer = input.steer || 0, c = Math.cos(steer), s = Math.sin(steer);
      var speed = input.speed, lateral = input.lateral || 0, yawRate = input.yawRate || 0;
      var drive = service ? 0 : (input.drive || 0) * mass;
      // Equivalent translational inertia I/r² of the wheels on each axle.
      var wheelMass = 2 * 1.15 / (radius * radius);
      var stopForce = car.massKg * brakes.maxDecelMps2 *
        (input.brakeScale == null ? 1 : input.brakeScale);
      var bias = input.frontBias || brakes.frontBias;
      var count = Math.max(1, Math.ceil(dt * 120)), h = dt / count;
      var yaw = 0, ax = 0, ay = 0;
      front.angle = rear.angle = 0;

      function contact(w, arm, normal, friction, cos, sin, motor, brake, lock) {
        var side = lateral - yawRate * arm;
        var along = speed * cos + side * sin, cross = side * cos - speed * sin;
        var rim = fresh ? along : w.omega * radius;
        var limit = Math.max(0, normal * friction);
        var reference = Math.max(1, Math.abs(along));
        // Solve the stiff wheel/ground speed difference implicitly. Torque
        // builds slip; the road force spins a coasting wheel back up.
        var stiffness = 12 * normal / reference;
        var brakeForce = Math.min(brake, limit * 0.96) + lock * weight;
        var torque = motor - Math.sign(along || rim) * brakeForce;
        var delta = rim - along + h * torque / wheelMass;
        var compliance = 1 / wheelMass + 1 / mass;
        var x = stiffness * delta / (1 + h * stiffness * compliance);
        // A brake caliper can hold a wheel, never propel it backwards.
        if (brakeForce) {
          var locked = -stiffness * along / (1 + h * stiffness / mass);
          x = along >= 0 ? Math.max(locked, x) : Math.min(locked, x);
        }
        x = clamp(x, -limit, limit);
        w.slipAngle = Math.atan2(cross, reference);

        // Lateral compliance includes rotation about the mass centre.
        // At combined slip, braking or wheelspin consumes cornering grip.
        // Rear tyres carry less weight per wheel and build lateral
        // force sooner, giving the sedan mild understeer.
        var corner = normal * (arm > 0 ? 11 : 17) * (input.stiffness || 1);
        var lateralMassInv = 1 / mass + arm * arm / inertia;
        var demand = -corner * w.slipAngle / (1 + h * corner * lateralMassInv / reference);
        /* A pulling wheel asks for both at once and shares the one limit
           below; any other leaves to cornering what braking has not taken. */
        var pulling = !lock && motor * x > 0;
        var available = pulling ? limit : Math.sqrt(Math.max(0, limit * limit - x * x));
        // The heavily loaded outside front tyre scrubs sooner. Let
        // force taper past peak slip instead of adding yaw indefinitely.
        var scrub = clamp((Math.abs(w.slipAngle) - 0.13) / 0.22, 0, 1);
        available *= 1 - (arm > 0 ? 0.16 : 0.04) * scrub;
        // As the rear breaks away, reserve more of the restoring
        // moment for it. Only ease front force that feeds the spin.
        // Countersteering and a deliberate rear lock retain full bite.
        if (arm > 0 && demand * yawRate < 0 && !hand) {
          var drift = clamp((Math.abs(rear.slipAngle) - 0.065) / 0.28, 0, 1);
          var help = 0.42 * (input.recovery || 1);
          available *= 1 - help * drift * Math.min(1, rear.loadN / (weight * (1 - share)));
        }
        var y = available ? available * Math.tanh(demand / available) : 0;
        if (pulling) {
          var over = Math.hypot(x, y) / (limit || 1);
          if (over > 1) { x /= over; y /= over; }
        }
        var next = resist(rim + h * (motor - x) / wheelMass, h * brakeForce / wheelMass);
        /* the limiter: the engine turns a wheel no faster than rimMax */
        var top = input.rimMax;
        if (motor && top) next = clamp(next, Math.min(-top, rim), Math.max(top, rim));
        /* A spin may flare, but one that goes on is reined in to where the
           tyre still pulls as hard, and the engine's revs with it. */
        var excess = motor ? (next - along) * Math.sign(motor) : 0;
        var grip = SPIN_MPS + SPIN_SHARE * Math.abs(along);
        w.spin = excess > grip * 0.99 ? w.spin + h : Math.max(0, w.spin - 2 * h);
        if (w.spin > SPIN_FREE) {
          var allowed = grip + SPIN_FLARE * Math.exp((SPIN_FREE - w.spin) / SPIN_EASE);
          if (excess > allowed) next = along + allowed * Math.sign(motor);
        }
        w.slip = (next - along) / reference;
        w.omega = next / radius;
        w.angle += (rim + next) * 0.5 * h / radius;
        // A locked wheel slides against its actual path. Even a rear
        // skid still opposes sideways motion as the car rotates.
        if (lock && next === 0) {
          var slide = Math.hypot(along, cross);
          var force = Math.min(limit * 0.85, slide * mass / Math.max(h, 0.001) * 0.25);
          if (slide) {
            x = -force * along / slide;
            y = -force * cross / slide;
          }
        }
        w.loadN = normal;
        w.fx = x * cos - y * sin;
        w.fy = x * sin + y * cos;
      }

      var a = length * (1 - share), b = length * share;
      for (var i = 0; i < count; i++) {
        var change = h / brakes.applyLagS;
        out.pressure += clamp(service - out.pressure, -2 * change, change);
        var braking = stopForce * pedal(brakes.pedalCurve, out.pressure);
        var load = clamp(weight * share + transfer, weight * 0.05, weight * 0.95);
        contact(front, a, load, input.frontMu == null ? mu : input.frontMu,
          c, s, drive, braking * bias, 0);
        contact(rear, -b, weight - load, input.rearMu == null ? mu : input.rearMu,
          1, 0, 0, braking * (1 - bias), hand);
        fresh = false;

        var x = (front.fx + rear.fx) / mass, y = (front.fy + rear.fy) / mass;
        var drag = 0.0009 * (input.drag || 1) * speed * speed + (drive ? 0.14 : 0.4);
        if (input.grass) drag += 0.55 + 0.025 * Math.abs(speed);
        var v = resist(speed + x * h, drag * h);
        if (!drive && v * speed < 0) v = 0;
        var accel = h ? (v - speed) / h : 0;
        transfer += (-accel * transferGain - transfer) * (1 - Math.exp(-h / 0.095));
        ax += accel / count;
        ay += y / count;

        var turn = (rear.fy * b - front.fy * a) / inertia * h;
        var angle = (yawRate + turn * 0.5) * h;
        yawRate += turn;
        yaw += angle;
        var side = lateral + y * h, cs = Math.cos(angle), sn = Math.sin(angle);
        var rotated = v * cs - side * sn;
        // A stopped car stays on the pedal until deliberately driven.
        if (service || (hand && !drive)) {
          speed = speed > 0 ? Math.max(0, rotated) : speed < 0 ? Math.min(0, rotated) : 0;
        } else speed = rotated;
        lateral = side * cs + v * sn;
      }
      out.speed = speed;
      out.lateral = lateral;
      out.yawRate = yawRate;
      out.yaw = yaw;
      out.ax = ax;
      out.ay = ay;
      return out;
    }
    return { reset: reset, step: step };
  }

  return { create: create };
})();
