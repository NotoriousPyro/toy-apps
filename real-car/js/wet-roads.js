/* Real Car — js/wet-roads.js: the look of a wet road.
 *
 * RC.wetRoads = { init(), update(dt), spray(pose, wheels, speed), clear() }
 *
 * The spray is one cloud of soft points, as many as the particle setting
 * allows (js/effects-quality.js), none with it off.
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
 *  - On Ultra (js/ultra-reflections.js) the wet asphalt also carries the
 *    city around the car as a rough shader reflection, fading as it dries;
 *    dry asphalt keeps none.
 *
 * init()         find the road materials and record their dry state
 * update(dt)     ease the materials toward the current wetness; advance spray
 * spray(pose, wheels, speed)  emit the fan behind a car's trailing tyres:
 *                pose { x, y, z, heading } with y the road it stands on,
 *                wheels [{ x, z }] in the car's own frame (-Z ahead), speed
 *                in m/s, negative backing up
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

  var MAX_SPRAY = 320;         /* droplets alive at once, over all cars */
  var SPRAY_LIFE = 0.45;       /* s each one lives */
  var SPRAY_FALL = 4;          /* m/s²: fine drops hang and fall slowly */
  var PER_TYRE = 14;           /* droplets a tyre throws at once, at most */
  var GAP = 0.08;              /* s between a car's bursts, to fill in */
  var SEEN = 70;               /* m from the camera: further off throws none */
  var SIZE = 0.4, SOFT_SIZE = 0.6;   /* m: a droplet puff, and the mist on Low */
  var ALPHA = 0.22;
  var CARRIED = 0.65;          /* share of the car's speed a drop leaves the tyre with */

  var roadMaterials = [];      /* { mat, dryColor, dryRough } */
  var drops = [];              /* { life, alpha, floor, x, y, z, vx, vy, vz } */
  var next = 0, live = 0;
  var cloud = null;
  var ready = false;
  var currentWet = 0;          /* eased toward the weather's wetness */

  /* a round drop that fades to its rim */
  function dotMap() {
    var n = 16, data = new Uint8Array(n * n * 4);
    for (var i = 0; i < n * n; i++) {
      var d = Math.hypot(i % n - (n - 1) / 2, Math.floor(i / n) - (n - 1) / 2) / (n / 2);
      data.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - d * d))], i * 4);
    }
    var map = new THREE.DataTexture(data, n, n);
    map.needsUpdate = true;
    return map;
  }

  function ensureSpray() {
    if (!cloud) {
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_SPRAY * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_SPRAY * 4), 4));
      cloud = new THREE.Points(geo, new THREE.PointsMaterial({
        color: 0xc3ccd4, size: SIZE, map: dotMap(), vertexColors: true,
        transparent: true, depthWrite: false
      }));
      cloud.name = 'wet-roads-spray';
      cloud.frustumCulled = false;   /* its drops are all over town */
      cloud.visible = false;
      for (var i = 0; i < MAX_SPRAY; i++) drops.push({ life: 0 });
    }
    if (!cloud.parent && RC.core && RC.core.scene) RC.core.scene.add(cloud);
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

  function particles(n) {
    return RC.effectsQuality ? RC.effectsQuality.count(n) : n;
  }

  function spray(pose, wheels, speed) {
    var weather = RC.weather && RC.weather.state;
    if (!weather) return;
    var snow = Math.max(0, Math.min(1, weather.snow || 0));
    var wet = (weather.wetness || 0) * (1 - snow);
    var fast = Math.abs(speed);
    if (wet < 0.15 || fast < 3) return;
    var eye = RC.camera && RC.camera.camera && RC.camera.camera.position;
    if (eye && Math.hypot(eye.x - pose.x, eye.z - pose.z) > SEEN) return;
    /* more when wetter, faster, and raining harder */
    var n = particles(Math.min(PER_TYRE,
      Math.ceil(fast * wet * (0.35 + (weather.intensity || 0) * 1.3))));
    if (!n) return;
    ensureSpray();

    var c = Math.cos(pose.heading), s = Math.sin(pose.heading);
    var way = speed < 0 ? -1 : 1;
    var tx = -s * way, tz = -c * way;        /* the way it is rolling */
    /* the fan shows behind the axle that comes last */
    var last = Math.max.apply(null, wheels.map(function (w) { return w.z * way; }));
    wheels.forEach(function (w) {
      if (w.z * way < last - 0.3) return;
      var x = pose.x + w.x * c + w.z * s, z = pose.z - w.x * s + w.z * c;
      for (var i = 0; i < n; i++) {
        var d = drops[next];
        next = (next + 1) % MAX_SPRAY;
        if (d.life <= 0) live++;
        d.life = SPRAY_LIFE * (0.6 + Math.random() * 0.4);
        d.alpha = ALPHA * wet;
        d.floor = pose.y;
        /* strung along the way rolled since the last burst */
        var back = Math.random() * fast * GAP;
        d.x = x - tx * back + (Math.random() - 0.5) * 0.25;
        d.y = pose.y + 0.05 + Math.random() * 0.12;
        d.z = z - tz * back + (Math.random() - 0.5) * 0.25;
        /* along the road still, so the car draws away from it slowly */
        var along = fast * CARRIED * (0.7 + Math.random() * 0.4), side = (Math.random() - 0.5) * 1.6;
        d.vx = tx * along + c * side;
        d.vy = 0.4 + Math.random() * fast * 0.07;
        d.vz = tz * along - s * side;
      }
    });
  }

  /* fall, drift with the wind, fade, and write what is left to the cloud */
  function fly(dt, wind, wet) {
    var off = !particles(1);
    var step = Math.min(dt, 0.05);
    var at = cloud.geometry.attributes.position, tint = cloud.geometry.attributes.color;
    var n = 0;
    for (var i = 0; i < MAX_SPRAY; i++) {
      var d = drops[i];
      if (d.life <= 0) continue;
      d.life -= step;
      d.vy -= SPRAY_FALL * step;
      d.x += (d.vx + wind.x * 0.35) * step;
      d.y += d.vy * step;
      d.z += (d.vz + wind.z * 0.35) * step;
      if (off || d.life <= 0 || d.y < d.floor) {
        d.life = 0;
        live--;
        continue;
      }
      at.setXYZ(n, d.x, d.y, d.z);
      tint.setXYZW(n, 1, 1, 1, d.alpha * Math.min(1, d.life / SPRAY_LIFE) * Math.min(1, wet * 2));
      n++;
    }
    cloud.geometry.setDrawRange(0, n);
    at.needsUpdate = tint.needsUpdate = true;
    cloud.visible = n > 0;
    cloud.material.size = RC.effectsQuality && RC.effectsQuality.particles < 2 ? SOFT_SIZE : SIZE;
  }

  /* Takes the city off a road. A wrapper put round the dress since keeps
     its chunk, so the strength goes to nothing too. */
  function shed(road) {
    road.city.value = 0;
    RC.ultraReflections.undress(road.mat);
    road.city = null;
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

    /* Ultra only (js/ultra-reflections.js): the wet asphalt picks up the
       city around the car, rougher the rougher the surface, and fades as
       it dries; dry asphalt keeps no reflection at all */
    var cube = RC.ultraReflections ? RC.ultraReflections.texture() : null;
    for (var k = 0; k < roadMaterials.length; k++) {
      var road = roadMaterials[k];
      var want = effectiveWet > 0.02
        ? effectiveWet * 0.9 * (1 - road.mat.roughness) : 0;
      if (cube && want > 0) {
        road.city = road.city || { value: 0 };
        /* every frame: a profile switch in the menu undresses the road
           without this module running, and dressing twice does nothing */
        RC.ultraReflections.dress(road.mat, road.city);
        road.city.value = want;
      } else if (road.city) {
        shed(road);
      }
    }

    if (live > 0) fly(dt, weather.wind || { x: 0, z: 0 }, effectiveWet);
  }

  function clear() {
    drops.forEach(function (d) { d.life = 0; });
    live = 0;
    if (cloud) cloud.visible = false;
    currentWet = 0;
    /* restore dry materials */
    for (var j = 0; j < roadMaterials.length; j++) {
      var r = roadMaterials[j];
      r.mat.color.copy(r.dryColor);
      r.mat.roughness = r.dryRough;
      if (r.city && RC.ultraReflections) shed(r);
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
