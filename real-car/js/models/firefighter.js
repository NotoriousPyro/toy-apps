/* Real Car — js/models/firefighter.js: turnout gear on a skinned figure:
 * tan coat and trousers with reflective bands, black boots, dark gloves and
 * a helmet.
 *
 * RC.models.firefighter = { LOOK, wear(figure, made) }
 *   LOOK            coat and trouser colours for RC.pedestrians.dress
 *   wear(figure, made)  after dress(); made is characters.skin() of it.
 *                   The shader reads the attribute 'bind', the standing pose,
 *                   so the bands stay put however the figure is bent. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.firefighter = (function () {
  'use strict';

  var LOOK = { coat: 0xb08d4f, trousers: 0x8f7443 };
  /* parts of his height, from the soles up */
  var BOOT = 0.12, BANDS = [0.14, 0.53, 0.71], BAND = 0.016, GLOVE = 0.065;

  function f(n) { return n.toFixed(4); }

  function gear(material, made) {
    var rig = made.rig, H = made.size.height;
    var hands = [['armL', 'palmL'], ['armR', 'palmR']].map(function (n) {
      var at = rig[n[0]].position.clone().add(rig.spine.position).add(rig[n[1]]);
      return 'distance(vBind, vec3(' + f(at.x) + ', ' + f(at.y) + ', ' + f(at.z) + ')) < ' + f(GLOVE * H);
    });
    var bands = BANDS.map(function (b) { return 'abs(up - ' + f(b) + ') < ' + f(BAND); });
    var dressed = material.onBeforeCompile;
    var key = material.customProgramCacheKey();
    material.onBeforeCompile = function (shader, renderer) {
      dressed.call(material, shader, renderer);
      shader.vertexShader = 'attribute vec3 bind;\nvarying vec3 vBind;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = bind;');
      shader.fragmentShader = 'varying vec3 vBind;\n' +
        shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' +
          'float up = (vBind.y - (' + f(made.minY) + ')) / ' + f(H) + ';\n' +
          'if (up < ' + f(BOOT) + ') diffuseColor.rgb = vec3(0.012);\n' +
          'if (' + hands.join(' || ') + ') diffuseColor.rgb = vec3(0.03, 0.022, 0.015);\n' +
          'else if (' + bands.join(' || ') + ') {\n' +
          '  diffuseColor.rgb = vec3(0.72, 0.8, 0.25);\n' +
          '  totalEmissiveRadiance += vec3(0.07, 0.08, 0.025);\n}');
    };
    material.customProgramCacheKey = function () { return key + '|turnout'; };
    material.needsUpdate = true;
  }

  function helmet(made) {
    var shell = new THREE.MeshStandardMaterial({ color: 0xd9a514, roughness: 0.35 });
    var crown = new THREE.Mesh(new THREE.SphereGeometry(0.135, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), shell);
    var brim = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.165, 0.018, 20), shell);
    var hat = new THREE.Group();
    hat.name = 'helmet';
    hat.add(crown, brim);
    /* on the spine bone, round the top of his head */
    hat.position.set(0, made.minY + made.size.height - 0.095 - made.rig.spine.position.y, 0);
    hat.scale.set(1, 1, 1.12);
    made.rig.spine.add(hat);
  }

  function wear(figure, made) {
    made.skinned.geometry.setAttribute('bind', made.skinned.geometry.getAttribute('position').clone());
    gear(made.skinned.material, made);
    helmet(made);
  }

  return { LOOK: LOOK, wear: wear };
})();
