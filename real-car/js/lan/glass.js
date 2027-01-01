/* Real Car — the windows of a car somebody of a LAN game sits in let him be
 * seen. The glass is part of the body's one skin, so that skin gets a
 * see-through twin for as long as somebody is inside.
 *
 * RC.lanGlass = { update(cars) }   the car meshes with somebody in them */
window.RC = window.RC || {};
RC.lanGlass = (function () {
  'use strict';

  var SEEN = '0.45';           /* how much of the pane is left over them */
  var twins = new WeakMap();   /* a body's material -> its see-through one */
  var open = [];               /* the cars that have them on */

  /* where the pane is: the player's sedan works it out itself (sedan.js), the
     town's cars keep their windows in two corners of their atlas */
  function pane(shader) {
    var glass = shader.fragmentShader.indexOf('float glass =') >= 0 ? 'glass' :
      '((vMapUv.x >= 0.328125 && vMapUv.x < 0.375 && vMapUv.y > 0.9375) || ' +
      '(vMapUv.x < 0.5 && vMapUv.y <= 0.46875 && vMapUv.y > 0.34375) ? 1.0 : 0.0)';
    shader.fragmentShader = shader.fragmentShader.replace('#include <output_fragment>',
      '#include <output_fragment>\ngl_FragColor.a *= mix(1.0, ' + SEEN + ', ' + glass + ');');
  }

  function twin(solid) {
    var m = twins.get(solid);
    if (!m) {
      m = solid.clone();
      m.transparent = true;
      m.onBeforeCompile = function (shader, renderer) {
        if (solid.onBeforeCompile) solid.onBeforeCompile.call(m, shader, renderer);
        pane(shader);
      };
      var key = solid.customProgramCacheKey ? solid.customProgramCacheKey() : '';
      m.customProgramCacheKey = function () { return 'lan-glass ' + key; };
      m.userData = { solid: solid };
      twins.set(solid, m);
    }
    /* the lamps in this skin go on and off with the evening */
    m.emissiveIntensity = solid.emissiveIntensity;
    return m;
  }

  /* not a material somebody else put there meanwhile, such as the charred one */
  function skins(car, change) {
    car.traverse(function (o) {
      if (o.isMesh && /(^|-)body$/.test(o.name)) change(o);
    });
  }
  function see(o) {
    var m = o.material;
    var solid = m.userData && m.userData.solid || m;
    if (solid.map) o.material = twin(solid);
  }
  function shut(o) {
    if (o.material.userData && o.material.userData.solid) o.material = o.material.userData.solid;
  }

  function update(cars) {
    open.forEach(function (car) { if (cars.indexOf(car) < 0) skins(car, shut); });
    open = cars.slice();
    open.forEach(function (car) { skins(car, see); });
  }

  return { update: update };
})();
