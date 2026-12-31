/* Small hit mark. Reuse the sprite or dispose its material on removal.
   The shared texture stays with the module. No scene or update hooks. */
window.RC = window.RC || {};
RC.bloodSplat = (function () {
  'use strict';

  var map;

  function texture() {
    if (map) return map;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    var ctx = canvas.getContext('2d');

    /* A compact uneven stain with a short spray to one side. */
    var ink = ctx.createRadialGradient(61, 68, 3, 64, 64, 30);
    ink.addColorStop(0, '#600d16');
    ink.addColorStop(0.7, '#951421');
    ink.addColorStop(1, '#ae1d28');
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.moveTo(44, 57);
    ctx.bezierCurveTo(50, 55, 48, 47, 59, 48);
    ctx.quadraticCurveTo(66, 50, 68, 37);
    ctx.quadraticCurveTo(67, 54, 83, 43);
    ctx.quadraticCurveTo(68, 57, 92, 52);
    ctx.bezierCurveTo(74, 60, 90, 65, 81, 71);
    ctx.quadraticCurveTo(73, 75, 81, 85);
    ctx.quadraticCurveTo(72, 77, 65, 83);
    ctx.bezierCurveTo(55, 88, 60, 76, 42, 84);
    ctx.quadraticCurveTo(53, 74, 42, 70);
    ctx.quadraticCurveTo(34, 65, 44, 57);
    ctx.fill();

    function drop(x, y, size, stretch) {
      var angle = Math.atan2(y - 65, x - 62);
      ctx.beginPath();
      ctx.ellipse(x, y, size * stretch, size, angle, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#96121e';
    drop(90, 38, 3, 1.8);
    drop(100, 29, 1.7, 1.3);
    drop(108, 46, 2, 1.8);
    drop(96, 55, 1.2, 1);
    drop(93, 78, 2.5, 1.3);
    drop(74, 94, 1.6, 1);
    drop(57, 90, 3, 1.2);
    drop(34, 59, 3.5, 1.2);
    drop(25, 54, 1.5, 1);
    drop(48, 41, 2, 1.5);

    map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }

  function create() {
    var sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture(), transparent: true, depthWrite: false, toneMapped: false
    }));
    sprite.name = 'blood-splat';
    sprite.scale.setScalar(0.28);
    sprite.userData.weaponEffect = true;
    sprite.raycast = function () {};
    /* A sprite takes no light: darken it with the day, or it glows at night. */
    sprite.onBeforeRender = function () {
      var day = RC.daycycle && RC.daycycle.phase;
      if (!day) return;
      var night = (day.from === 'night' ? 1 - day.blend : 0) +
        (day.to === 'night' ? day.blend : 0);
      this.material.color.setScalar(1 - 0.8 * Math.min(1, night));
    };
    return sprite;
  }

  return { create: create, texture: texture };
})();
