/* Real Car — a small burst of blood in the air, for the moment of a hit.
 * Drawn here on a canvas, so it loads from a file too. Self-made, no licence.
 * texture() gives one shared texture, the burst in its middle. For a sprite of
 * about 0.5 m that grows and fades within half a second. A sprite takes no
 * light: darken its color at night, as blood-splat.js does. */
window.RC = window.RC || {};
RC.bloodSpray = (function () {
  'use strict';
  var SIZE = 256, MID = SIZE / 2;
  var map = null;

  function draw(ctx) {
    /* Fixed seed: the same burst on every load. */
    var seed = 7;
    function rnd() {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    }

    var TAU = Math.PI * 2;
    var reds = ['#7d0f19', '#981521', '#b01c28'];
    var i, k, angle, far, r;

    function dot(angle, far, r) {
      ctx.beginPath();
      ctx.arc(MID + Math.cos(angle) * far, MID + Math.sin(angle) * far, r, 0, TAU);
      ctx.fill();
    }

    /* A drop flies outwards: a round head, a short tail towards the middle. */
    function drop(angle, far, r, tail) {
      ctx.save();
      ctx.translate(MID + Math.cos(angle) * far, MID + Math.sin(angle) * far);
      ctx.rotate(angle + (rnd() - 0.5) * 0.5);
      ctx.beginPath();
      ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
      ctx.bezierCurveTo(-r * 1.2, r, -tail * 0.6, r * 0.3, -tail, 0);
      ctx.bezierCurveTo(-tail * 0.6, -r * 0.3, -r * 1.2, -r, 0, -r);
      ctx.fill();
      ctx.restore();
    }

    /* Fine mist: many tiny specks, thinning outwards. */
    ctx.fillStyle = reds[1];
    for (i = 0; i < 900; i++) {
      ctx.globalAlpha = 0.12 + rnd() * 0.25;
      dot(rnd() * TAU, (rnd() + rnd()) * rnd() * 52, 0.6 + rnd() * 1.3);
    }

    /* The wet middle: one ragged mass of round lobes. */
    ctx.globalAlpha = 1;
    ctx.fillStyle = reds[0];
    for (i = 0; i < 70; i++) dot(rnd() * TAU, (rnd() + rnd()) * 13, 1.2 + rnd() * rnd() * 5);
    ctx.fillStyle = reds[1];
    for (i = 0; i < 30; i++) dot(rnd() * TAU, rnd() * 17, 0.8 + rnd() * 2);

    /* Jets with gaps between them, longer and fuller to the upper right. */
    var jets = [-0.75, -0.3, -1.25, 0.25, -2.1, 1.3, 2.4, 3.3];
    for (k = 0; k < jets.length; k++) {
      var reach = k < 4 ? 104 - k * 9 : 74 - (k - 4) * 6;
      for (i = 0; i < (k < 4 ? 15 : 9); i++) {
        far = 14 + rnd() * (reach - 14);
        angle = jets[k] + (rnd() + rnd() - 1) * 0.42;
        /* Large drops stay near the middle, small ones fly far. */
        r = 1.3 + rnd() * rnd() * 6.5 * (1 - far / 150);
        ctx.fillStyle = reds[Math.floor(rnd() * 3)];
        if (rnd() < 0.5) dot(angle, far, r);
        else drop(angle, far, r, r * (2 + rnd() * 3));
      }
    }
  }

  function texture() {
    if (map) return map;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    draw(canvas.getContext('2d'));
    map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }

  return { texture: texture };
})();
