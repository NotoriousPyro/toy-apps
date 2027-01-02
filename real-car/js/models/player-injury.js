/* One player. The walker solves knees and ankles after the load moves.
   Travel direction is world X/Z, severity is a fraction of full impact. */
RC.models.playerInjury = (function () {
  'use strict';
  var region, power, age, dx, dz, armSide, legPower, legAge;
  /* what a wound leaves until it is healed, beside the stagger of the blow */
  var held = { leg: 0, legSide: 0, arm: 0, armSide: 0, aim: 0 };
  var api = { hit: hit, update: update, pose: pose, ankle: ankle, reset: reset, lasting: lasting };

  function reset() {
    lasting(null);
    region = '';
    power = age = dx = dz = armSide = legPower = legAge = 0;
    api.side = api.limp = api.stagger = api.aim = 0;
    api.shift = api.drop = api.step = api.lift = api.forward = api.across = 0;
  }

  /* state: his wounds (js/wounds.js) or null; health as the ring shows it.
     It eases over the last of the healing. */
  function lasting(state, health) {
    held.leg = held.legSide = held.arm = held.armSide = held.aim = 0;
    if (!state) return;
    var ease = Math.max(0, Math.min(1, (100 - health) / 10));
    state.wounds.forEach(function (w) {
      if (w.armoured) return;
      var level = w.severity * ease, side = w.side === 'L' ? -1 : 1;
      if (w.part === 'leg') {
        if (level * 0.75 > held.leg) { held.leg = level * 0.75; held.legSide = side; }
      } else if (w.part === 'arm') {
        if (level * 0.8 > held.arm) { held.arm = level * 0.8; held.armSide = side; }
      } else held.aim = Math.max(held.aim, level * 0.3);
    });
    held.aim = Math.max(held.aim, held.arm);
  }

  function fade(t) {
    var u = Math.max(0, 1 - t);
    return u * u * (3 - 2 * u);
  }

  /* legL/R, armL/R, torso or head. An upper hit must not cure a limp.
     The caller owns collision-safe displacement and any transition to fall. */
  function hit(part, x, z, severity) {
    var unstable = api.stagger > 0.45 || api.limp > 0.65;
    var strength = Math.min(1, Math.max(0, severity));
    if (!strength) return false;
    var length = Math.hypot(x, z) || 1;
    dx = x / length;
    dz = z / length;
    region = part;
    power = strength;
    age = 0;
    armSide = part === 'armL' ? -1 : part === 'armR' ? 1 : 0;
    if (part === 'legL' || part === 'legR') {
      api.side = part === 'legL' ? -1 : 1;
      legPower = strength;
      legAge = 0;
    }
    return !armSide && strength >= 0.92 && (unstable || part === 'head');
  }

  function update(dt, yaw) {
    if (!power && !legPower && !held.leg && !held.aim) {
      api.side = api.limp = api.stagger = api.aim = 0;
      return null;
    }
    age += dt;
    legAge += dt;
    var attack = Math.min(1, age / 0.09);
    var recover = age / (0.42 + 0.6 * power);
    api.stagger = power * attack * fade(recover);
    api.aim = armSide ? power * fade(age / (0.6 + 2 * power)) : api.stagger * 0.4;
    api.limp = legPower * Math.min(1, legAge / 0.12) * fade(legAge / (1 + 5 * legPower));
    if (!api.limp && legAge > 0) legPower = api.side = 0;
    if (!api.aim && recover >= 1) power = 0;
    if (held.leg) {
      api.limp = Math.max(api.limp, held.leg);
      api.side = held.legSide;
    }
    api.aim = Math.max(api.aim, held.aim);
    var c = Math.cos(yaw), s = Math.sin(yaw);
    api.across = (dx * c - dz * s) * api.stagger;
    api.forward = (-dx * s - dz * c) * api.stagger;
    api.shift = 0.055 * api.across - 0.082 * api.side * api.limp;
    api.drop = 0.085 * api.stagger + 0.028 * api.limp;
    /* Catch the weight with one foot, then draw it back under the hip. */
    var phase = Math.min(1, recover);
    api.step = power * Math.sin(Math.PI * phase);
    api.lift = power * Math.abs(Math.sin(2 * Math.PI * phase));
    return power || legPower || held.leg || held.aim ? api : null;
  }

  /* Adjust the target before the two-bone solve. In motion the real
     stride catches the load, so never slide a planted shoe. */
  function ankle(leg, go) {
    var catchSide = api.side || (api.across < 0 ? -1 : 1);
    if (leg.side !== catchSide) return;
    var step = api.step * (1 - go);
    leg.ay += 0.055 * api.lift * (1 - go);
    leg.az -= 0.14 * step * api.forward;
    leg.ax += 0.08 * step * api.across;
  }

  /* Applied once after the walk and pistol grip have set the arms. */
  function pose(rig) {
    var spine = rig.spine.rotation;
    // Follow the blow first, then fold as he catches his weight.
    var chest = region === 'torso';
    var brace = Math.min(1, age / 0.36) * api.stagger;
    spine.x -= (chest ? 0.43 : 0.29) * api.forward + (chest ? 0.23 : 0.09) * brace;
    if (chest) {
      rig.armL.rotation.z -= 0.24 * api.stagger;
      rig.armR.rotation.z += 0.24 * api.stagger;
      rig.elbowL.rotation.x += 0.36 * brace;
    }
    spine.z += 0.13 * api.side * api.limp - 0.22 * api.across;
    spine.y += 0.27 * api.across + (region === 'torso' ? 0.18 * api.forward : 0) +
      armSide * (0.34 * api.forward - 0.2 * api.stagger);
    /* leaning to a hurt arm; the free one is kept bent to the body */
    spine.z += 0.09 * held.armSide * held.arm;
    if (held.armSide < 0) rig.elbowL.rotation.x += 0.8 * held.arm;
    if (armSide) {
      var arm = armSide < 0 ? rig.armL : rig.armR;
      var elbow = armSide < 0 ? rig.elbowL : rig.elbowR;
      arm.rotation.x -= (arm.rotation.x + 0.39) * api.stagger;
      arm.rotation.z += armSide * 0.16 * api.stagger;
      elbow.rotation.x += (1.22 - elbow.rotation.x) * api.stagger;
    }
  }

  reset();
  return api;
})();
