/* Sprung chassis. Forward is -Z, right is +X. Positive pitch lifts
 * the nose and positive roll lifts the right wheels' arches. */
window.RC = window.RC || {};
RC.bodyAttitude = (function () {
  'use strict';

  var heading = 0, forward = 0, lateral = 0;
  var pitch = 0, pitchVel = 0, roll = 0, rollVel = 0;

  function limit(x, max) { return Math.max(-max, Math.min(max, x)); }

  /* susp (optional): { spring, damping, roll } as factors of stock */
  function update(dt, snap, state, latVel, body, wheels, roadPitch, roadRoll, rollDegrees, hitF, hitR,
    susp) {
    var spring = susp ? susp.spring : 1;
    var damping = (susp ? susp.damping : 1) * Math.sqrt(spring);
    if (snap) {
      pitch = pitchVel = roll = rollVel = 0;
    } else if (dt > 0) {
      /* Rotate last frame's velocity into today's axes. Remove the
         contact impulse before computing sustained tyre loads. */
      var yaw = state.heading - heading;
      var c = Math.cos(yaw), s = Math.sin(yaw);
      var longitudinal = (state.speed - (forward * c - lateral * s) - hitF) / dt;
      var sideways = (latVel - (lateral * c + forward * s) - hitR) / dt;
      var targetPitch = limit(longitudinal * 0.0065, 0.055) / spring;
      var targetRoll = limit(sideways / 10, 1) * rollDegrees * Math.PI / 180 * (susp ? susp.roll : 1);

      /* A contact changes the angular velocity once, independently of
         frame duration. Damped springs settle against the new load. */
      pitchVel += limit(hitF * 0.085, 1.25);
      rollVel += limit(hitR * 0.14, 1.8);
      var steps = Math.ceil(dt * 120), h = dt / steps;
      for (var j = 0; j < steps; j++) {
        pitchVel += ((targetPitch - pitch) * 85 * spring - pitchVel * 8 * damping) * h;
        rollVel += ((targetRoll - roll) * 110 * spring - rollVel * 10 * damping) * h;
        pitch += pitchVel * h;
        roll += rollVel * h;
        /* Shared bump stops: a loaded front corner has less roll travel. */
        var travel = 1.35 * Math.abs(pitch) + 0.85 * Math.abs(roll);
        if (travel > 0.13) {
          pitch *= 0.13 / travel;
          roll *= 0.13 / travel;
          if (pitch * pitchVel > 0) pitchVel = 0;
          if (roll * rollVel > 0) rollVel = 0;
        }
      }
    }
    heading = state.heading;
    forward = state.speed;
    lateral = latVel;
    state.bodyPitch = roadPitch + pitch;
    state.bodyRoll = roadRoll + roll;
    body.rotation.set(state.bodyPitch, 0, state.bodyRoll);

    /* Solve the rotated wheel centre's height back to its road sample.
       The second row of Rx * Rz gives its height in the chassis frame. */
    var cp = Math.cos(state.bodyPitch), sp = Math.sin(state.bodyPitch);
    var cr = Math.cos(state.bodyRoll), sr = Math.sin(state.bodyRoll);
    for (var i = 0; i < wheels.length; i++) {
      var w = wheels[i];
      if (w.node) w.node.position.y = (w.restY + w.ground - cp * sr * w.x + sp * w.z) / (cp * cr);
    }
  }

  return { update: update };
})();
