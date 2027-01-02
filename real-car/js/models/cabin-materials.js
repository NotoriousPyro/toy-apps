/* Real Car — js/models/cabin-materials.js: what the fitted cabin is made of.
 * Every material and texture is made once and worn by every car.
 *
 * RC.cabinMaterials() -> { headlining, plastic, cloth, rubber, satin, lamp } */
window.RC = window.RC || {};
RC.cabinMaterials = (function () {
  'use strict';
  var made = null;

  /* over and under: threads lighter and darker by turns */
  function weave() {
    if (typeof document === 'undefined') return null;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    var ctx = canvas.getContext('2d');
    for (var x = 0; x < 64; x += 4) {
      for (var y = 0; y < 64; y += 4) {
        ctx.fillStyle = (x + y) % 8 ? '#b8b8b8' : '#f4f4f4';
        ctx.fillRect(x, y, 4, 4);
      }
    }
    var texture = new THREE.CanvasTexture(canvas);
    if (THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(8, 6);
    return texture;
  }

  /* a little light of their own: the roof keeps the sun off them */
  function matt(color, emissive, map) {
    return new THREE.MeshLambertMaterial({ color: color, emissive: emissive, map: map || null });
  }

  return function () {
    if (made) return made;
    var grain = RC.models && RC.models.cockpit && RC.models.cockpit.upholstery;
    var plastic = grain ? grain(0x4a515c, 3, false) : matt(0x4a515c, 0x4a515c);
    plastic.emissiveIntensity = 0.65;  /* a door's face gets no sun at all */
    made = {
      headlining: matt(0x6a6972, 0x2a2a30),
      plastic: plastic,
      cloth: matt(0x8a8f9c, 0x3a3c46, weave()),
      rubber: matt(0x0e0f11, 0x000000),
      satin: new THREE.MeshStandardMaterial({ color: 0xbfc6cd, metalness: 0.6, roughness: 0.4, emissive: 0x20242a }),
      /* switch legends, lit day and night */
      lamp: new THREE.MeshBasicMaterial({ color: 0xffb454 })
    };
    return made;
  };
})();
