/* Shared screen-space hit vignette. Fade the overlay material's opacity
 * to animate a hit without redrawing the texture. */
window.RC = window.RC || {};
RC.damageVignette = (function () {
  'use strict';
  var map = null;

  function texture() {
    if (map) return map;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    var ctx = canvas.getContext('2d');

    /* Cross two soft edge gradients so the corners deepen naturally
       and the middle stays clear at any screen aspect ratio. */
    var edge = ctx.createLinearGradient(0, -128, 0, 0);
    edge.addColorStop(0, 'rgba(133, 0, 5, 0.58)');
    edge.addColorStop(0.14, 'rgba(133, 0, 5, 0.28)');
    edge.addColorStop(0.32, 'rgba(133, 0, 5, 0.08)');
    edge.addColorStop(0.55, 'rgba(133, 0, 5, 0)');
    ctx.translate(128, 128);
    ctx.fillStyle = edge;
    for (var i = 0; i < 4; i++) {
      ctx.fillRect(-128, -128, 256, 128);
      ctx.rotate(Math.PI / 2);
    }

    map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }

  return { texture: texture };
})();
