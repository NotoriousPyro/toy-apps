/* Call update(door, previousAngle) after moving an interior leaf. Rotation
 * zero is open. Only contact with the frame makes the bolt snap home. */
window.RC = window.RC || {};
RC.interiorDoorSound = (function () {
  'use strict';

  var swings = new WeakMap();

  function play(door, release, hinge, shut) {
    var synth = RC.synth, master = synth && synth.outputNode();
    if (!master || master.context.state !== 'running' || (RC.audio && RC.audio.isMuted()) ||
        (RC.app && RC.app.getState() !== 'play')) return;

    var source = door.object.getWorldPosition(new THREE.Vector3());
    var listener = RC.player.state.pos;
    var dx = source.x - listener.x, dz = source.z - listener.z;
    var distance = Math.hypot(dx, dz);
    if (distance >= 10) return;
    var level = 0.48 / (1 + 0.18 * distance * distance);
    var ctx = master.context, dest = master, now = ctx.currentTime;
    var camera = RC.camera.camera;
    if (ctx.createStereoPanner) {
      var right = camera.matrixWorld.elements;
      dest = ctx.createStereoPanner();
      dest.pan.value = 0.8 * (dx * right[0] + dz * right[2]) / Math.max(1, distance);
      dest.connect(master);
    }

    function sound(at, duration, peak, frequency, end, tone) {
      var voice = { dest: dest, when: now + at, dur: duration, peak: peak * level,
        attack: tone === 'sawtooth' ? 0.025 : 0.002, release: duration * 0.8 };
      if (tone) {
        voice.type = tone;
        voice.freq = frequency;
        voice.freqEnd = end;
        if (tone === 'sawtooth') voice.filter = { type: 'bandpass', freq: 570, q: 4 };
        synth.oscVoice(voice);
      } else {
        voice.filter = { type: 'bandpass', freq: frequency, freqEnd: end, q: 1.4 };
        synth.noiseVoice(voice);
      }
    }

    if (release) {
      sound(0, 0.035, 0.21, 1900, 1300);
      sound(0.035, 0.045, 0.17, 1250, 800);
    }
    if (hinge) {
      sound(0, 0.16, 0.045, 67, 79, 'sawtooth');
      sound(0.055, 0.13, 0.032, 82, 71, 'sawtooth');
    }
    if (shut) {
      sound(0, 0.15, 0.075, 152, 83, 'sine');
      sound(0, 0.09, 0.12, 590, 310);
      sound(0.035, 0.045, 0.17, 1600, 980);
    }
  }

  function update(door, previousAngle) {
    var angle = door.object.rotation.y;
    if (angle === previousAngle) return;
    var before = Math.abs(previousAngle - door.closed), gap = Math.abs(angle - door.closed);
    var opening = gap > before, swing = swings.get(door);
    if (!swing || swing.opening !== opening || swing.angle !== previousAngle) {
      swing = { opening: opening, start: previousAngle, creaked: false };
      swings.set(door, swing);
    }
    swing.angle = angle;
    var release = before === 0;
    var shut = gap === 0;
    // Small corrections against an obstruction aren't a fresh swing.
    var hinge = !shut && !swing.creaked && Math.abs(angle - swing.start) >= 0.12;
    if (hinge) swing.creaked = true;
    if (release || hinge || shut) play(door, release, hinge, shut);
  }

  return { update: update };
})();
