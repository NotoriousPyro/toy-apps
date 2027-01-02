/* Real Car — js/wet-roads.js: the look of a wet road.
 *
 * RC.wetRoads = { init(), update(dt), spray(x, y, z, speed), clear() }
 *
 * Rain changes how the road looks and how cars move through it:
 *  - Asphalt darkens with the weather's wetness (RC.weather.state.wetness),
 *    and dries progressively once the rain stops.
 *  - Passing tyres throw up spray whose amount follows the wetness and the
 *    car's speed; a storm visibly throws more than drizzle.
 *  - Water under cover (RC.precipitation.sheltered) dries more slowly, so
 *    the road under a bridge or a tree stays dark after the open road has
 *    dried.
 *  - Headlight reflections soften on a wet surface: the road material's
 *    roughness drops as wetness rises, widening the highlight.
 *
 * init()         find the road materials and record their dry state
 * update(dt)     ease the materials toward the current wetness; advance spray
 * spray(x,y,z, speed, heading)  emit tyre spray at a wheel contact
 * clear()        remove all spray (round reset)
 *
 * The wetness is read from RC.weather.state every frame, so a LAN guest
 * sees the same wet road as the host (the weather is a pure function of
 * the shared clock). Drying is local visual state: it eases toward the
 * weather's wetness rather than storing its own clock.
 *
 * Classic script, self-registers on window.RC. Needs THREE inside
 * function bodies.
 */
window.RC = window.RC || {};
RC.wetRoads = (function () {
  'use strict';

  var MAX_SPRAY = 60;          /* spray particles alive at once */
  var SPRAY_LIFE = 0.8;        /* s each particle lives */
  var G = 9.81;

  var roadMaterials = [];      /* { mat, dryColor, dryRough } */
  var sprayPool = [];
  var sprayLive = 0;
  var sprayGroup = null;
  var sprayMat = null;
  var ready = false;
  var currentWet = 0;          /* eased toward the weather's wetness */

  function ensureSpray() {
    if (sprayGroup) return;
    sprayGroup = new THREE.Group();
    sprayGroup.name = 'wet-roads-spray';
    var scene = RC.core && RC.core.scene;
    if (scene) scene.add(sprayGroup);
    sprayMat = new THREE.MeshBasicMaterial({
      color: 0xd5ecff, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false
    });
    var geo = new THREE.SphereGeometry(0.08, 6, 4);
    for (var i = 0; i < MAX_SPRAY; i++) {
      var mesh = new THREE.Mesh(geo, sprayMat.clone());
      mesh.visible = false;
      sprayGroup.add(mesh);
      sprayPool.push({ mesh: mesh, vel: new THREE.Vector3(), life: 0, active: false });
    }
  }

  /* Find the road surface materials once, and remember their dry state. */
  function init() {
    if (ready) return;
    var scene = RC.core && RC.core.scene;
    if (!scene) return;
    var seen = {};
    scene.traverse(function (o) {
      if (!o.isMesh || !o.material) return;
      var mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(function (m) {
        if (!m || seen[m.uuid]) return;
        /* road asphalt: dark grey, rough, on a mesh named for the road */
        var name = (o.name || '') + ' ' + (o.parent && o.parent.name || '');
        if (!/road|asphalt|street|junction|ribbon/i.test(name)) return;
        if (m.color === undefined || m.roughness === undefined) return;
        seen[m.uuid] = true;
        roadMaterials.push({
          mat: m,
          dryColor: m.color.clone(),
          dryRough: m.roughness
        });
      });
    });
    ensureSpray();
    ready = true;
  }

  /* Emit spray at a wheel contact. `speed` is the car's speed in m/s. */
  function spray(x, y, z, speed, heading) {
    var weather = RC.weather && RC.weather.state;
    if (!weather) return;
    var snow = Math.max(0, Math.min(1, weather.snow || 0));
    var wet = (weather.wetness || 0) * (1 - snow);
    if (wet < 0.15 || speed < 3) return;
    ensureSpray();
    if (!sprayGroup.parent && RC.core && RC.core.scene) RC.core.scene.add(sprayGroup);

    var intensity = weather.intensity || 0;
    /* how many particles: more when wetter, faster, and raining harder */
    var n = Math.min(4, Math.ceil(speed * 0.08 * wet * (0.35 + intensity * 1.3)));
    var c = Math.cos(heading || 0), s = Math.sin(heading || 0);
    for (var i = 0; i < n; i++) {
      var p = null;
      for (var j = 0; j < sprayPool.length; j++) {
        if (!sprayPool[j].active) { p = sprayPool[j]; break; }
      }
      if (!p) break;
      p.active = true;
      p.life = SPRAY_LIFE * (0.6 + Math.random() * 0.4);
      sprayLive++;
      /* spray flies up and back from the wheel */
      var back = 1 + Math.random() * speed * 0.15;
      var side = (Math.random() - 0.5) * 2;
      p.vel.set(
        s * back + c * side,
        1.5 + Math.random() * speed * 0.08,
        c * back - s * side
      );
      p.mesh.position.set(
        x + (Math.random() - 0.5) * 0.3,
        y + 0.1,
        z + (Math.random() - 0.5) * 0.3
      );
      p.mesh.visible = true;
      p.mesh.material.opacity = 0.5 * wet;
      p.mesh.scale.setScalar(0.5 + Math.random() * 0.8);
    }
  }

  function update(dt) {
    var weather = RC.weather && RC.weather.state;
    if (!weather) return;
    if (!ready) init();

    var snow = Math.max(0, Math.min(1, weather.snow || 0));
    var target = (weather.wetness || 0) * (1 - snow);
    /* shelter: under cover the road stays wetter longer */
    var sheltered = 0;
    if (RC.precipitation && RC.precipitation.sheltered && RC.camera && RC.camera.camera) {
      var cp = RC.camera.camera.position;
      var sh = RC.precipitation.sheltered(cp.x, cp.y, cp.z);
      if (sh === true) sheltered = 1;
    }
    /* ease toward the target: wetting is fast, drying is slow under cover */
    var rate = target > currentWet ? 2.0 : (sheltered ? 0.05 : 0.15);
    currentWet += (target - currentWet) * Math.min(1, rate * dt);
    if (Math.abs(currentWet - target) < 0.01) currentWet = target;
    var effectiveWet = currentWet;

    /* darken the asphalt and lower its roughness (softens reflections) */
    for (var i = 0; i < roadMaterials.length; i++) {
      var r = roadMaterials[i];
      var darken = 1 - effectiveWet * 0.35;
      r.mat.color.copy(r.dryColor).multiplyScalar(darken);
      r.mat.roughness = r.dryRough * (1 - effectiveWet * 0.5);
    }

    /* advance spray particles and carry them with the shared wind */
    if (sprayLive > 0) {
      var step = Math.min(dt, 0.05);
      var wind = weather.wind || { x: 0, z: 0 };
      for (var j = 0; j < sprayPool.length; j++) {
        var p = sprayPool[j];
        if (!p.active) continue;
        p.life -= step;
        if (p.life <= 0) {
          p.active = false;
          p.mesh.visible = false;
          sprayLive--;
          continue;
        }
        p.vel.y -= G * step;
        p.mesh.position.x += (p.vel.x + wind.x * 0.35) * step;
        p.mesh.position.y += p.vel.y * step;
        p.mesh.position.z += (p.vel.z + wind.z * 0.35) * step;
        var ground = RC.car && RC.car.groundHeight
          ? RC.car.groundHeight(p.mesh.position.x, p.mesh.position.z) : 0;
        if (p.mesh.position.y < ground + 0.02) {
          p.active = false;
          p.mesh.visible = false;
          sprayLive--;
          continue;
        }
        /* fade out */
        var k = p.life / SPRAY_LIFE;
        p.mesh.material.opacity = 0.5 * k * effectiveWet;
      }
    }
  }

  function clear() {
    for (var i = 0; i < sprayPool.length; i++) {
      sprayPool[i].active = false;
      sprayPool[i].mesh.visible = false;
    }
    sprayLive = 0;
    currentWet = 0;
    /* restore dry materials */
    for (var j = 0; j < roadMaterials.length; j++) {
      var r = roadMaterials[j];
      r.mat.color.copy(r.dryColor);
      r.mat.roughness = r.dryRough;
    }
  }

  return {
    init: init,
    update: update,
    spray: spray,
    clear: clear,
    get wetness() { return currentWet; }
  };
})();
