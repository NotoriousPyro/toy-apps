/* Real Car — js/ultra-reflections.js: the city around the player car,
 * reflected in its paint, its glass and (through js/wet-roads.js) the wet
 * road under it, on Ultra.
 *
 * One cube probe sits on the car and renders the real scene — buildings,
 * street lights, the headlights of passing traffic — into a small cube
 * target. Materials that should mirror the city are DRESSED with a shader
 * chunk that samples that cube live (js/models/road-cars.js mirrorSky
 * works the same way): the surroundings slide across paint and glass as
 * the car turns, and a five-tap cone widened by each material's roughness
 * keeps rough paint and wet asphalt soft and broken while glass stays
 * sharp. Dressing samples the cube directly instead of material.envMap,
 * whose PMREM conversion this three build caches per texture — a cube
 * re-rendered in place would keep reflecting its first, empty self.
 *
 * Bounded, on purpose:
 *  - Ultra only, and only while Reflections is not Off; anything lower
 *    dresses nothing, renders no extra pass and gives the target back.
 *  - At most ONE cube face per frame, and only when the car has moved,
 *    turned, or the parked scene has had time to change (traffic lights
 *    move), so a mirror render never repeats itself for nothing.
 *  - The probe sees only the nearby city (far plane 90 m).
 *  - A face is drawn into a corner of the canvas and copied into the cube
 *    (js/corner-view.js). Drawn into the cube itself, everything in town
 *    would need a second shader: half a minute of long frames.
 *  - The car is hidden while its own probe renders: no self-reflection.
 *    A probe that sits where the car sits also cannot reflect through
 *    walls — walls occlude exactly as they do for the driver.
 *
 * RC.ultraReflections = { setQuality(detail), update(dt), texture(),
 *                         dress(material, strength), undress(material), active }
 * setQuality  driven by js/graphics-effects.js on every graphics change
 * update      called once a frame from js/app.js; renders at most one face
 * texture     the cube texture, or null when inactive (the on/Ultra signal)
 * dress       wraps a Standard material's shader with the city chunk;
 *             strength is a { value } uniform the caller owns and drives
 * undress     gives the material its own shader back
 *
 * Classic script, self-registers on window.RC. Needs THREE inside
 * function bodies.
 */
window.RC = window.RC || {};
RC.ultraReflections = (function () {
  'use strict';

  var SIZE = 128;              /* pixels per cube face */
  var NEAR = 0.4, FAR = 90;    /* m: the nearby city only */
  var MOVE = 1.2;              /* m driven before another face is due */
  var TURN = 0.06;             /* rad turned before another face is due */
  var IDLE = 250;              /* ms between faces while parked */
  var PAINT = 0.2, GLASS = 0.45;

  /* The cube holds finished screen colors, which are turned back to light. */
  var PARS = [
    'uniform samplerCube uCityMap;',
    'uniform float uCityStrength;',
    'vec3 cityLight( vec3 dir ) { return pow( textureCube( uCityMap, dir ).rgb, vec3( 2.2 ) ); }',
    ''
  ].join('\n');

  /* Sampled at lights_fragment_end, where normal, vViewPosition,
   * roughnessFactor and reflectedLight are all in scope. The cube a
   * render target holds is x-flipped against a loaded one, hence -ray.x.
   * Five taps: a cone widened by roughness, so rough surfaces break the
   * city up and glass keeps it sharp — no texture-lod extension needed. */
  var CHUNK = [
    '{',
    '  vec3 eye = normalize( vViewPosition );',
    '  vec3 ray = inverseTransformDirection( reflect( -eye, normal ), viewMatrix );',
    '  vec3 dir = vec3( -ray.x, ray.y, ray.z );',
    '  vec3 side = normalize( cross( dir, vec3( 0.0, 1.0, 0.0 ) ) + vec3( 0.001, 0.0, 0.0 ) );',
    '  vec3 up = cross( dir, side );',
    '  float spread = roughnessFactor * 0.35;',
    '  vec3 city = cityLight( dir ) * 0.4;',
    '  city += cityLight( normalize( dir + side * spread ) ) * 0.15;',
    '  city += cityLight( normalize( dir - side * spread ) ) * 0.15;',
    '  city += cityLight( normalize( dir + up * spread ) ) * 0.15;',
    '  city += cityLight( normalize( dir - up * spread ) ) * 0.15;',
    '  reflectedLight.indirectSpecular += city * uCityStrength;',
    '}'
  ].join('\n');

  var cityMap = { value: null };   /* the shared samplerCube uniform */
  var target = null, probe = null;
  var face = 0, lastAt = -Infinity, lastX = 0, lastZ = 0, lastH = 0;
  var active = false;
  var root = null;                 /* the car mesh last scanned */
  var dressed = [];                /* [{ m, prior, priorKey, strength, wrapper, mine }] */
  var dressSeq = 0;                /* every dress gets its own program key */
  var watched = null;              /* the canvas whose restore we rebuild for */

  /* A fresh program compile can cost a frame on a slow machine, so the
     dresses of one scan are spread over several updates. */
  var DRESS_PER_UPDATE = 2;

  function ensure() {
    if (target) return;
    target = new THREE.WebGLCubeRenderTarget(SIZE, {
      generateMipmaps: false,
      minFilter: THREE.LinearFilter
    });
    probe = new THREE.CubeCamera(NEAR, FAR, target);
    cityMap.value = target.texture;
    watchContext();
  }

  /* the target's GL texture dies with the context: build a new one when
     the driver gives the context back (three re-initialises itself; the
     dressed materials keep their wrappers and sample the shared uniform,
     which ensure() points at the new texture) */
  function watchContext() {
    var r = RC.core && RC.core.renderer;
    if (!r || !r.domElement || watched === r.domElement) return;
    watched = r.domElement;
    watched.addEventListener('webglcontextrestored', function () {
      if (!active) return;
      if (target) { target.dispose(); target = null; probe = null; }
      face = 0;
      lastAt = -Infinity;
      ensure();
    });
  }

  function release() {
    undressAll(false);
    root = null;
    if (target) { target.dispose(); target = null; probe = null; }
    cityMap.value = null;
    face = 0;
    lastAt = -Infinity;
  }

  function setQuality(detail) {
    var want = !!detail && detail.mode === 'ultra' && detail.reflections !== 'off';
    if (want === active) return;
    active = want;
    if (active) ensure(); else release();
  }

  /* Wrap a Standard material so its shader adds the city reflection.
   * strength is a { value } uniform the caller owns: the car keeps a
   * fixed one, js/wet-roads.js drives its road materials' with wetness.
   * mine marks the car's own dresses: a new car undresses only those,
   * never a road js/wet-roads.js dressed in the same frame.
   *
   * Every dress takes a fresh program cache key. Reusing the key of an
   * earlier dress lets three reuse the program while keeping the uniform
   * list of whatever ran in between (a lower profile's), which renders
   * the car broken after a Laptop and back switch; a fresh key always
   * rebuilds program and uniforms together. */
  function dress(m, strength, mine) {
    if (!m || !m.isMeshStandardMaterial) return;
    var prior = m.onBeforeCompile, priorKey = m.customProgramCacheKey;
    for (var i = 0; i < dressed.length; i++) {
      if (dressed[i].m !== m) continue;
      if (m.onBeforeCompile === dressed[i].wrapper) return;   /* still mine */
      /* the wrapper was replaced from outside (the colormap swap): keep
         the foreign wrapper as the prior and drop the stale entry
         without restoring, so nothing of the foreign wrap is lost */
      if (priorKey && priorKey._cityReflect) priorKey = undefined;
      dressed.splice(i, 1);
      break;
    }
    /* the cache key must keep the prior wrapper's distinction: three's
       default is the onBeforeCompile source, which my wrap would hide.
       A key function of ours carries no distinction of its own, so fall
       back to the wrapper source then. */
    var priorSrc = (priorKey && !priorKey._cityReflect) ? priorKey.call(m)
      : (prior ? prior.toString() : '');
    var key = 'cityReflect|' + (++dressSeq) + '|' + priorSrc;
    m.onBeforeCompile = function (shader, renderer) {
      if (prior) prior.call(m, shader, renderer);
      shader.uniforms.uCityMap = cityMap;
      shader.uniforms.uCityStrength = strength;
      /* a dress under a later wrapper has put the chunk in already */
      if (shader.fragmentShader.indexOf('uCityMap') >= 0) return;
      shader.fragmentShader = PARS +
        shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          '#include <lights_fragment_end>\n' + CHUNK);
    };
    var wrapper = m.onBeforeCompile;
    var keyFn = function () { return key; };
    keyFn._cityReflect = true;
    m.customProgramCacheKey = keyFn;
    m.needsUpdate = true;
    dressed.push({ m: m, prior: prior, priorKey: priorKey, strength: strength,
      wrapper: wrapper, mine: !!mine });
  }

  function undress(m) {
    for (var i = 0; i < dressed.length; i++) {
      if (dressed[i].m !== m) continue;
      var w = dressed[i];
      m.onBeforeCompile = w.prior;
      m.customProgramCacheKey = w.priorKey;
      m.needsUpdate = true;
      dressed.splice(i, 1);
      return;
    }
  }

  function undressAll(mineOnly) {
    dressed.slice().forEach(function (w) {
      if (!mineOnly || w.mine) undress(w.m);
    });
  }

  /* The driven car's paint and glass are dressed with a fixed strength.
   * Runs on every due update, so a material the colormap swaps in later,
   * or a different car driven into, is picked up without a hook of its own. */
  function isDressed(m) {
    for (var i = 0; i < dressed.length; i++) {
      if (dressed[i].m === m && m.onBeforeCompile === dressed[i].wrapper) return true;
    }
    return false;
  }

  function scan() {
    var car = RC.car && RC.car.mesh;
    if (!car) return;
    if (car !== root) { undressAll(true); root = car; }
    var budget = DRESS_PER_UPDATE;
    car.traverse(function (o) {
      if (budget <= 0 || !o.isMesh || !o.material) return;
      var mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(function (m) {
        if (budget <= 0 || !m || !m.isMeshStandardMaterial) return;
        var paint = /(^|-)body-paint$/.test(o.name || '');
        var glass = !!(m.userData && m.userData.vehicleGlass);
        if ((!paint && !glass) || isDressed(m)) return;
        dress(m, { value: paint ? PAINT : GLASS }, true);
        budget--;
      });
    });
  }

  function due(now) {
    var st = RC.car && RC.car.state;
    if (!st || !st.pos) return false;
    var dx = st.pos.x - lastX, dz = st.pos.z - lastZ;
    var dh = Math.abs((st.heading || 0) - lastH);
    if (dh > Math.PI) dh = Math.PI * 2 - dh;
    return dx * dx + dz * dz > MOVE * MOVE || dh > TURN || now - lastAt > IDLE;
  }

  function update() {
    if (!active || !target) return;
    var core = RC.core, car = RC.car;
    var renderer = core && core.renderer, scene = core && core.scene;
    var st = car && car.state, mesh = car && car.mesh;
    if (!renderer || !scene || !st || !st.pos || !mesh) return;
    /* while the driver has dropped the context every GL call is a no-op;
       rendering into the dead target would only waste the frame */
    var gl = renderer.getContext && renderer.getContext();
    if (gl && gl.isContextLost && gl.isContextLost()) return;
    var now = performance.now();
    if (!due(now)) return;
    scan();
    /* One face per due update. The car is hidden while its own probe
     * renders. */
    var shown = mesh.visible;
    mesh.visible = false;
    probe.position.set(st.pos.x, st.pos.y + 1.2, st.pos.z);
    probe.updateMatrixWorld(true);
    RC.cornerView.draw(renderer, scene, probe.children[face], SIZE, SIZE, copyFace);
    mesh.visible = shown;
    face = (face + 1) % 6;
    lastAt = now;
    lastX = st.pos.x; lastZ = st.pos.z; lastH = st.heading || 0;
  }

  /* the corner of the canvas becomes the cube's current face */
  function copyFace(renderer) {
    var gl = renderer.getContext();
    var held = renderer.properties.get(target.texture);
    if (!held.__webglTexture) {
      /* three makes a target's texture when it is first drawn into */
      renderer.setRenderTarget(target);
      renderer.setRenderTarget(null);
    }
    renderer.state.bindTexture(gl.TEXTURE_CUBE_MAP, held.__webglTexture);
    gl.copyTexSubImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, 0, 0, 0, 0, 0, SIZE, SIZE);
    renderer.state.unbindTexture();
  }

  return {
    setQuality: setQuality,
    update: update,
    texture: function () { return active ? cityMap.value : null; },
    dress: dress,
    undress: undress,
    get active() { return active; }
  };
})();