/* RC.tyreForces.create() owns wheel speeds, suspension load and brake
 * pressure for one car. reset() on vehicle change or respawn.
 *
 * step(seconds, input) reads the current speed (forward), lateral (right),
 * yawRate (left), road wheel steer (right, radians), signed drive request
 * (m/s²), brake and handbrake (0..1), mu and grass (true, or the share
 * of the tyres on it). Optional massKg,
 * wheelbaseM, cgHeightM, frontShare, radiusM, brakeScale and yawInertia
 * override the family sedan. frontMu/rearMu allow a split surface, and
 * frontBias, drag (a factor) and recovery (of a rear slide) the car's kind.
 * stiffness (a factor) is how soon the fitted tyres build cornering force.
 * rimMax (m/s) is the fastest the engine can turn a driven wheel.
 * driven is the axle the engine turns, 'front' (default) or 'rear'. diff is
 * its locking unit (js/parts/differential.js), none for an open one. sides
 * is each driven tyre's grip over their mean, [left, right], and trackM the
 * distance between them. setup is the chassis set-up (js/tuning-chassis.js):
 * anti-roll balance, camber and toe.
 * fade (a factor, 1 = stock) is how well the fitted pads and kits resist
 * brake fade on repeated stops (js/tuning-chassis.js).
 *
 * ABS works each axle's service brake by its wheel slip, above walking
 * speed; abs is the share of the asked force it lets through. The handbrake
 * is past it.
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

  /* Traction control holds a driven wheel about this much faster than the
     ground: TC_SLIP_MPS at rest, more by the share of the speed. Below it
     the engine may give TC_MARGIN over what the tyres hold, above it that
     much under. Torque is cut at once and comes back over TC_RISE s. */
  var TC_SLIP_MPS = 1, TC_SLIP_SHARE = 0.08, TC_MARGIN = 0.2, TC_RISE = 0.15;
  /* a wheel kept from spinning lets the tread dig into grass: this much
     more pull than its grip across it */
  var GRASS_BITE = 0.25;
  /* tyre force per unit of load and of slip ratio */
  var SLIP_STIFF = 12;
  /* ABS holds a braked wheel at the slip of full grip. A tyre that is also
     cornering (up to ABS_CORNER radians of slip angle) is eased by up to
     ABS_STEER of that grip, to steer with. Its valve lets go faster than it
     comes back (shares of the asked force a second). It hands over to the
     plain brake from ABS_FULL down to ABS_OFF (m/s). */
  var ABS_STEER = 0.15, ABS_CORNER = 0.08, ABS_RELEASE = 20, ABS_APPLY = 5, ABS_FULL = 2.5, ABS_OFF = 0.5;

  /* the pull a lifting engine can put through a locking unit, m/s² */
  var OVERRUN = 1.2;
  /* rad/s of yaw at which a locking unit resists with all it has */
  var LOCKED_YAW = 0.15;
  var EVEN = [1, 1];
  var SQUARE = { barShare: 0.5, roll: 1, camber: [0, 0], toe: [0, 0] };
  /* cornering grip at 1 g: lost per share of roll stiffness moved onto an
     axle, and gained by the camber that stands its loaded tyre flat */
  var BAR_GRIP = 0.3, CAMBER_GRIP = 0.06, BEST_CAMBER = -2.5;
  /* a leaning tyre puts less down in a straight line, per degree */
  var CAMBER_LOSS = 0.008;
  /* per degree of toe-in: change of cornering stiffness, and m/s² of scrub */
  var TOE_STIFF = 0.3, TOE_DRAG = 0.15;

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
    return { loadN: 0, fx: 0, fy: 0, omega: 0, angle: 0, slip: 0, slipAngle: 0, torque: 0, abs: 1 };
  }

  function create() {
    var out, front, rear, transfer, side2side, fresh;
    function reset() {
      front = axle();
      rear = axle();
      transfer = 0;
      side2side = 0;
      fresh = true;
      out = { front: front, rear: rear, pressure: 0, heat: 0 };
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
      var rearDrive = input.driven === 'rear';
      var diff = input.diff, sides = input.sides || EVEN;
      var track = input.trackM || 1.5;
      var setup = input.setup || SQUARE;
      var best = BEST_CAMBER * setup.roll;
      var cg = input.cgHeightM || car.cgHeightM;
      var count = Math.max(1, Math.ceil(dt * 120)), h = dt / count;
      var yaw = 0, ax = 0, ay = 0;
      front.angle = rear.angle = 0;
      out.driven = rearDrive ? rear : front;

      /* The drive force a pair of wheels can put down. An open unit gives
         both the torque of the one that grips less; a locking one moves
         some of it to the other, never past what the two tyres hold.
         Cornering takes weight off the inner wheel. */
      function traction(normal, friction, motor) {
        var moved = mass * side2side * cg / track * normal / weight;
        var left = friction * sides[0] * Math.max(0, normal / 2 + moved);
        var right = friction * sides[1] * Math.max(0, normal / 2 - moved);
        var across = diff ? diff.preload / radius + diff.power * Math.abs(motor) : 0;
        return Math.min(left + right, 2 * Math.min(left, right) + across);
      }

      /* The engine's force on a driven wheel as traction control lets it
         through; excess is how much faster than the ground the wheel turns. */
      function control(w, motor, hold, excess, along) {
        var target = TC_SLIP_MPS + TC_SLIP_SHARE * Math.abs(along);
        var allowed = hold * (1 + TC_MARGIN * clamp(1 - excess / target, -1, 1));
        w.torque = allowed < w.torque ? allowed :
          w.torque + (allowed - w.torque) * (1 - Math.exp(-h / TC_RISE));
        return Math.sign(motor) * Math.min(Math.abs(motor), w.torque);
      }

      /* The service force the valve passes on to a wheel rolling at
         `along`, from how much slower than the ground it turned. */
      function antilock(w, asked, along, target) {
        var error = 1 - -w.slip * Math.sign(along) / (target || 1);
        var rate = error < 0 ? Math.max(-1, error) * ABS_RELEASE : Math.min(1, error) * ABS_APPLY;
        w.abs = asked ? clamp(w.abs + h * rate, 0, 1) : 1;
        var working = clamp((Math.abs(along) - ABS_OFF) / (ABS_FULL - ABS_OFF), 0, 1);
        return asked * (1 - working * (1 - w.abs));
      }

      function contact(w, arm, normal, friction, cos, sin, motor, brake, lock) {
        var side = lateral - yawRate * arm;
        var along = speed * cos + side * sin, cross = side * cos - speed * sin;
        var rim = fresh ? along : w.omega * radius;
        var axleAt = arm > 0 ? 0 : 1, camber = setup.camber[axleAt];
        var limit = Math.max(0, normal * friction) * (1 - CAMBER_LOSS * Math.abs(camber));
        var reference = Math.max(1, Math.abs(along));
        // Solve the stiff wheel/ground speed difference implicitly. Torque
        // builds slip; the road force spins a coasting wheel back up.
        var stiffness = SLIP_STIFF * normal / reference;
        var held = 1 - ABS_STEER * clamp(Math.abs(Math.atan2(cross, reference)) / ABS_CORNER, 0, 1);
        var brakeForce = antilock(w, brake, along, held * limit / (SLIP_STIFF * normal)) +
          lock * weight;
        var torque = motor - Math.sign(along || rim) * brakeForce;
        var delta = rim - along + h * torque / wheelMass;
        var compliance = 1 / wheelMass + 1 / mass;
        var x = stiffness * delta / (1 + h * stiffness * compliance);
        // A brake caliper can hold a wheel, never propel it backwards.
        if (brakeForce) {
          var locked = -stiffness * along / (1 + h * stiffness / mass);
          x = along >= 0 ? Math.max(locked, x) : Math.min(locked, x);
        }
        /* a pulling wheel: the road takes what the tyre holds, and the
           controlled engine gives about that */
        var bite = motor ? 1 + GRASS_BITE * (+input.grass || 0) : 1;
        var hold = limit * bite;
        if (motor && motor * x > 0) hold = Math.min(hold, traction(normal, friction * bite, motor));
        if (motor) {
          motor = control(w, motor, hold, (rim - along) * Math.sign(motor), along);
          delta = rim - along + h * motor / wheelMass;
          x = stiffness * delta / (1 + h * stiffness * compliance);
        } else w.torque = 0;
        x = clamp(x, -hold, hold);
        w.slipAngle = Math.atan2(cross, reference);

        // Lateral compliance includes rotation about the mass centre.
        // At combined slip, braking or wheelspin consumes cornering grip.
        // Rear tyres carry less weight per wheel and build lateral
        // force sooner, giving the sedan mild understeer.
        var corner = normal * (arm > 0 ? 11 : 17) * (input.stiffness || 1) *
          (1 + TOE_STIFF * setup.toe[axleAt] * (arm > 0 ? -1 : 1));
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
        var cornering = Math.min(1, Math.abs(side2side) / 9.81);
        var off = (camber - best) / best;
        available *= 1 + cornering * (CAMBER_GRIP * Math.max(-1, 1 - off * off) -
          BAR_GRIP * (setup.barShare - 0.5) * (arm > 0 ? 1 : -1));
        var y = available ? available * Math.tanh(demand / available) : 0;
        if (pulling) {
          var over = Math.hypot(x / bite, y) / (limit || 1);
          if (over > 1) { x /= over; y /= over; }
        }
        var next = resist(rim + h * (motor - x) / wheelMass, h * brakeForce / wheelMass);
        /* the limiter: the engine turns a wheel no faster than rimMax */
        var top = input.rimMax;
        if (motor && top) next = clamp(next, Math.min(-top, rim), Math.max(top, rim));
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
      /* Brake heat: the energy a stop puts in raises it, airflow carries
         it away. Only past a threshold do the pads fade, and the fitted
         parts' resistance (input.fade) divides the loss, so ordinary
         stops are untouched and back-to-back ones tell the parts apart. */
      var fade = input.fade == null ? 1 : input.fade;
      for (var i = 0; i < count; i++) {
        var change = h / brakes.applyLagS;
        out.pressure += clamp(service - out.pressure, -2 * change, change);
        var fading = 0.3 * clamp((out.heat - 0.4) / 0.6, 0, 1) / fade;
        var braking = stopForce * pedal(brakes.pedalCurve, out.pressure) * (1 - fading);
        var load = clamp(weight * share + transfer, weight * 0.05, weight * 0.95);
        contact(front, a, load, input.frontMu == null ? mu : input.frontMu,
          c, s, rearDrive ? 0 : drive, braking * bias, 0);
        contact(rear, -b, weight - load, input.rearMu == null ? mu : input.rearMu,
          1, 0, rearDrive ? drive : 0, braking * (1 - bias), hand);
        fresh = false;

        var x = (front.fx + rear.fx) / mass, y = (front.fy + rear.fy) / mass;
        var drag = 0.0009 * (input.drag || 1) * speed * speed + (drive ? 0.14 : 0.4);
        drag += (+input.grass || 0) * (0.55 + 0.025 * Math.abs(speed));
        drag += TOE_DRAG * (Math.abs(setup.toe[0]) + Math.abs(setup.toe[1]));
        var v = resist(speed + x * h, drag * h);
        if (!drive && v * speed < 0) v = 0;
        out.heat = clamp(out.heat +
          h * (braking > 0 ? braking / mass * Math.abs(v) / 1600 : 0) -
          h * (0.03 + 0.002 * Math.abs(v)) * out.heat, 0, 1);
        var accel = h ? (v - speed) / h : 0;
        transfer += (-accel * transferGain - transfer) * (1 - Math.exp(-h / 0.095));
        ax += accel / count;
        ay += y / count;

        var turn = (rear.fy * b - front.fy * a) / inertia * h;
        /* A locking unit holds its two wheels to one speed, which a turn
           does not allow: it resists the yaw, and can only take from it. */
        if (diff) {
          var across = diff.preload / radius + (drive ? diff.power * Math.abs(drive) :
            diff.coast * mass * OVERRUN);
          var resisting = across * track / 2 / inertia * h *
            Math.min(1, Math.abs(yawRate + turn) / LOCKED_YAW);
          turn = resist(yawRate + turn, resisting) - yawRate;
        }
        var angle = (yawRate + turn * 0.5) * h;
        yawRate += turn;
        side2side += (y - side2side) * (1 - Math.exp(-h / 0.095));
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
