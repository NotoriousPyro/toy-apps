/* Real Car — a scorch mark on the ground after a car explosion, for a flat
 * patch under the wreck. The picture sits in this script, like those in
 * models.js: a page opened as a file may not load a PNG into WebGL.
 * Self-made, no licence.
 * texture() gives one shared canvas texture: a dark radial scorch with a
 * soft edge on a transparent background. Definition only — no scene or
 * update hooks; the wiring tasks place the decal and choose the material.
 * Use an unlit transparent material so the mark reads the same by day and
 * by night. */
window.RC = window.RC || {};
RC.scorchMark = (function () {
  'use strict';

  var map = null;

  function texture() {
    if (map) return map;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    var ctx = canvas.getContext('2d');

    /* Dark radial scorch with a soft edge; the background stays transparent. */
    var g = ctx.createRadialGradient(128, 128, 10, 128, 128, 92);
    g.addColorStop(0, 'rgba(16, 13, 11, 0.95)');
    g.addColorStop(0.4, 'rgba(26, 21, 17, 0.8)');
    g.addColorStop(0.7, 'rgba(40, 33, 26, 0.45)');
    g.addColorStop(1, 'rgba(40, 33, 26, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);

    /* Fixed soft lobes break the circle, so it reads as burnt ground
       rather than a painted disc. */
    function lobe(x, y, r, a) {
      var lg = ctx.createRadialGradient(x, y, 2, x, y, r);
      lg.addColorStop(0, 'rgba(22, 18, 14, ' + a + ')');
      lg.addColorStop(1, 'rgba(22, 18, 14, 0)');
      ctx.fillStyle = lg;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    lobe(198, 88, 38, 0.3);
    lobe(53, 158, 42, 0.28);
    lobe(158, 208, 36, 0.26);
    lobe(88, 53, 34, 0.24);
    lobe(213, 173, 28, 0.22);

    map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }

  return { texture: texture };
})();
