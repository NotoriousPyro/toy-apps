/* Real Car — js/world.js: the large connected map (city grid, country
 * farms, highway) and the RC.world interface its consumers use.
 *
 * This file holds sky, ground, sun, distance culling, the frame tick and
 * init, which calls the parts in their fixed order. The parts are in
 * js/world/, are loaded before this file and only use what shared.js
 * gives them, never each other:
 *   shared.js     state, road lookups and helpers used by several parts
 *   signals.js    traffic lights
 *   hills.js      tree line, hill ring, trees behind the menu
 *   placement.js  buildings, props, parked cars, driveways, crossings
 *   markings.js   road textures, lines, stop lines
 *   street.js     guardrails, gantries, barriers, streetlights
 *
 * Interface: RC.world = {
 *   init(scene), startPose(), nearestRoad(pos), pointAt(t),
 *   lightState(id, dir?, atMs?), stopLineDist(nodeId, fromNodeId),
 *   graph, points, halfWidth, laneOffset,
 *   sampleCount, length }
 *
 * Built from the data modules (classic scripts):
 *   RC.data.graph       road graph (62 nodes / 87 edges) — also
 *                       exported as RC.world.graph so the
 *                       HUD minimap draws the real map;
 *   RC.data.placements  every building/prop instance;
 *   RC.data.pois        start pose, quest markers, respawns;
 *   RC.data.atmosphere  sun/fog/ambient/sky values;
 *   RC.roads.build      road surface geometry (ribbons, intersection
 *                       patches, sidewalks, shoulders, ramp arcs);
 *   RC.textures         procedural canvas textures;
 *   RC.models.*         buildings, nature, street, vehicles factories.
 *
 * What they add on top of the data:
 *   - ground plane + gradient sky dome + tree-line backdrop beyond
 *     +/-550, with a gap where the highway passes; the low hill
 *     ring uses RC.models.backdrop.hillRidge when that model is loaded
 *     (fallback: simple stretched-sphere ridges), placed at +/-585 so
 *     the station and its tracks sit in front of the west line;
 *   - per-class road texturing of the RC.roads output (planar UVs baked
 *     per mesh; one material per road class per build — same-class meshes
 *     share it, so tinting one ribbon tints the whole class);
 *   - lane markings per road class and stop lines at city
 *     approaches, merged into two draw calls (white + yellow);
 *   - traffic lights at every city intersection, one head per approach
 *     (4 heads per intersection — corner intersections have
 *     fewer approaches, so they get fewer heads), with a deterministic
 *     36 s cycle; lightState(id, dir) answers per approach. Country
 *     approaches have only a 1 m gravel shoulder beside the surface,
 *     so their pole center is clamped 0.5 m into that shoulder (4.5 m
 *     from the centerline) and the base stays on the paved verge;
 *   - highway guardrails at x=400+/-8.5 except the west-side ramp merge
 *     zones, overhead sign gantries at z=-150/+150 with the
 *     pinned texts, highway light poles every 60 m,
 *     "road closed" barriers across the carriageway at z=+/-570;
 *   - parked cars in the street-class parking lanes: placed from
 *     RC.data.parkedCars when that data file is loaded (the police
 *     module reads the same list for the car-theft trigger, so positions
 *     must match), falling back to a derived 2 per street-edge side when it is not; cars within 12 m of the start pose are
 *     skipped either way;
 *   - placements from RC.data.placements, plus guarded placements for
 *     model files that are not merged yet (airport terminal/tower/plane,
 *     station rail tracks, ground decals): the code is in place and
 *     activates as soon as those RC.models.* exist — adding their
 *     <script> tags is all that is needed.
 *
 * Performance (bands: full <60 m, mid 60-150 m, far
 * >150 m, measured from the placed origin):
 *   - Distance LOD: building and nature factories (models/buildings.js,
 *     models/nature.js) return THREE.LOD with the pinned bands, so
 *     placements get LOD automatically. The backdrop treeline (hills.js)
 *     is batched instead (backdropTree descriptors + InstancedMesh per
 *     band, see buildBackdropBatch): same pinned bands, same
 *     trunk + two-cone silhouette per band, only segment counts drop
 *     (full 6/7, mid 4/5, far 3/4). The 60 m switch is
 *     below fog near, so mid keeps the full shape pixel-close; far
 *     starts without castShadow for driving, and the menu enables it
 *     for the backdrop view.
 *   - Menu nature batch (bounded experiment): in weak mode and only
 *     while the state is 'menu', the placed tree LODs swap to two
 *     vertex-color batches baked from their far levels (all trees stay
 *     in the far band for the whole menu orbit), cutting up to 64 menu
 *     draws to 2; a per-frame frustum test keeps tree-free angles at
 *     zero. Play, intro and the strong-GPU path are untouched.
 *   - Occlusion culling: three.js frustum-culls objects outside the
 *     view; distance culling covers the rest. Small props
 *     register in `cullables` at build time; the frame tick
 *     hides them beyond scene.fog.far + 20 m — fully fogged means
 *     invisible, so drawing them is pure waste. Throttled to ~5 Hz;
 *     the cull distance reads fog.far live so day-cycle and weather
 *     changes apply without re-registration. The 20 m margin keeps
 *     the switch hidden inside the fog ramp, never at a visible edge.
 *     Traffic-light heads and streetlight poles left `cullables` for
 *     per-frame InstancedMesh batches (makeTrafficLightBatch,
 *     makeStreetlightBatch) that apply the same fog + 20 m rule plus
 *     a per-part frustum test once per rendered frame.
 *   - Tree placement check: nature.tree
 *     placements are tested against roads (nearestRoad centerline
 *     distance vs class half-width + sidewalk + crown margin) and the
 *     two park-path decals before placement; trees on pavement are
 *     dropped. Guardrails (1,036 post meshes) are the largest
 *     remaining per-mesh cost — their length (1,140 m) makes
 *     center-based distance culling incorrect, so they are left to
 *     frustum culling; merging their post geometry is the follow-up.
 *
 * Consumer notes:
 *   - startPose() returns the START pose: right lane of 1st Ave at
 *     (-497,-150), heading 0 = north (-Z), matching the car heading
 *     convention forward = (-sin h, -cos h);
 *   - nearestRoad(pos) returns {dist, point, index, t, tangent, edge,
 *     class} over every edge centerline (ramp arcs sampled from the
 *     built arc geometry); car.js uses dist vs halfWidth for off-road
 *     drag — halfWidth is the WIDEST road half width (highway 8.5) so
 *     the check never false-positives on any pavement;
 *   - pointAt(t)/length/points are a compatibility shim for the
 *     skeleton consumers (traffic.js, missions.js, hud.js): t samples a
 *     depth-first walk of the whole graph by arc length. The walk jumps
 *     between disjoint branches — real traffic routing is the traffic
 *     belongs to the traffic module; this only keeps older consumers
 *     alive without errors;
 *   - lightState(id, dir, atMs?): id = intersection node id ("C33") or
 *     combined "C33:n"; dir = approach TRAVEL direction 'n'|'s'|'e'|'w'
 *     (n = -Z). Returns 'green'|'yellow'|'red'; 'green' for
 *     non-signalized nodes. atMs overrides the clock (tests). Cycle: 36 s, arterial-priority intersections green 0-18/yellow
 *     18-21/red 21-36 on the primary axis with the cross axis red
 *     0-21/green 21-33/yellow 33-36; non-arterial intersections
 *     alternate 15 s green + 3 s yellow per axis; phases offset by
 *     (node.x + node.z) mod 36. Cross traffic never gets green at the
 *     same time. The lamp materials (userData.lamps of each
 *     street.trafficLight) are switched by the frame tick below.
 *   - The sun (RC.core.sun) follows the player car so the shadow camera
 *     (±130 m) covers the area being driven; shadow.normalBias = 0.10
 *     (model convention); fog/sky/ambient from
 *     RC.data.atmosphere. The sun ANGLE is a shared input: when the day
 *     cycle module (RC.daycycle) is present, followSun reads its
 *     direction — an exposed direction member wins, otherwise the angle
 *     is derived from the module's phase and the same atmosphere
 *     presets — and places the sun from it, so the cycle's low evening
 *     sun is authoritative; without the module, or when it exposes
 *     nothing readable, the fixed daylight direction applies and
 *     behavior is unchanged.
 *
 * Conventions: classic script, self-registers on window.RC, touches
 * THREE only inside function bodies (script order never matters), meters,
 * +Y up, north = -Z, materials and textures created per call (no
 * module-level caches), all textures canvas-generated (file:// rule).
 */
window.RC = window.RC || {};
RC.world = (function () {
  'use strict';

  var W = RC.worldParts.shared();
  var signals = RC.worldParts.signals(W), hills = RC.worldParts.hills(W);
  var placement = RC.worldParts.placement(W), markings = RC.worldParts.markings(W);
  var street = RC.worldParts.street(W);
  var grass = RC.worldParts.grass(W);
  var LANE_OFFSET = W.LANE_OFFSET, buildSegments = W.buildSegments,
    buildWalk = W.buildWalk, canvasTexture = W.canvasTexture,
    computeStart = W.computeStart, cullables = W.cullables,
    nearestRoad = W.nearestRoad, nowMs = W.nowMs, pointAt = W.pointAt,
    prepGraph = W.prepGraph, startPose = W.startPose;

  var HALF_WIDTH = 8.5;   /* widest road half width (highway) */
  var SUN_DIST = 140;     /* sun distance from its target */
  var SKY_R = 600;        /* sky dome radius (< camera far 700) */
  var built = false;
  var sun = null;
  var sunDir = null;
  var skyDome = null;
  var lastCullMs = 0;

  /* ---------------- builders ---------------- */

  function buildSky() {
    var atmo = RC.data && RC.data.atmosphere;
    var top = (atmo && atmo.sky && atmo.sky.topColor) || '#72a7d8';
    var horizon = (atmo && atmo.sky && atmo.sky.horizonColor) || '#9ec4e4';
    var tex = canvasTexture(4, 256, function (g, w, h) {
      var grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, top);
      /* pure horizon color from just above the equator down, so
         fog-saturated distant geometry blends into the sky band */
      grad.addColorStop(0.45, horizon);
      grad.addColorStop(1, horizon);
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
    });
    var mat = new THREE.MeshBasicMaterial({
      side: THREE.BackSide, fog: false, depthWrite: false
    });
    if (tex) mat.map = tex; else mat.color = new THREE.Color(horizon);
    skyDome = new THREE.Mesh(new THREE.SphereGeometry(SKY_R, 24, 16), mat);
    skyDome.name = 'sky';
    skyDome.renderOrder = -1000;
    skyDome.frustumCulled = false;
    W.root.add(skyDome);
  }

  /* One mipmapped survey of the playable ground, in addition to the
     fine grass tile. Paint in world metres, with north at the top. */
  function lawnMap() {
    var map = document.createElement('canvas');
    map.width = map.height = 1024;
    var ctx = map.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 1024, 1024);
    ctx.globalCompositeOperation = 'lighter';

    /* Green: moisture variation at field, garden and patch scales. */
    var layer = document.createElement('canvas');
    [37, 149, 503].forEach(function (n) {
      layer.width = layer.height = n;
      var c = layer.getContext('2d'), pixels = c.createImageData(n, n);
      for (var i = 0; i < n * n; i++) {
        pixels.data[i * 4 + 1] = W.hash01(n * n + i) * 85;
        pixels.data[i * 4 + 3] = 255;
      }
      c.putImageData(pixels, 0, 0);
      ctx.drawImage(layer, 0, 0, 1024, 1024);
    });

    /* Red: worn turf just outside the pavement or gravel shoulder.
       The ramp segments follow the actual curves. */
    ctx.translate(512, 512);
    ctx.scale(0.8, 0.8);
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#f00';
    W.roadSegments.forEach(function (s) {
      var walk = s.cls === 'street' || s.cls === 'arterial';
      var edge = walk ? 3 : s.cls === 'country' ? 1 : 0;
      ctx.lineWidth = W.widthOf(s.cls) + 2 * (edge + 0.65);
      ctx.beginPath();
      ctx.moveTo(s.ax, s.az);
      ctx.lineTo(s.bx, s.bz);
      ctx.stroke();
    });

    /* Blue: soft contact shade beyond the walls, even without shadows. */
    W.root.children.forEach(function (o) {
      var size = o.userData.size;
      if (!size || !(size.height > 3 && Math.min(size.x, size.z) > 5)) return;
      ctx.save();
      ctx.translate(o.position.x, o.position.z);
      ctx.rotate(-o.rotation.y);
      ctx.fillStyle = '#000054';
      [0.3, 1, 2].forEach(function (pad) {
        var w = size.x + 2 * pad, d = size.z + 2 * pad;
        ctx.fillRect(-w / 2, -d / 2, w, d);
      });
      ctx.restore();
    });
    return new THREE.CanvasTexture(map);
  }

  var GROUND_TILE = 600;   /* m, what of the ground is drawn or left out together */

  function buildGround() {
    var mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    if (RC.textures && RC.textures.grass) {
      var tex = RC.textures.grass();
      tex.repeat.set(600, 600); /* 8 m tiles over 4800 m */
      mat.map = tex;
    } else {
      mat.color = new THREE.Color(0x4a7c3a);
    }
    /* SwiftShader can draw grass over the road and dashboard when a
       grid vertex lies exactly in the eye plane (clip w = 0). Nudge
       only those vertices, still well behind the 0.1 m near plane. */
    var survey;
    W.lawnSurvey = function () { return survey || (survey = lawnMap()); };
    /* Lush to dry, worn to earth by the road, darker where paved over: one
       colouring for the ground and the blades that stand on it. Needs the
       survey's texel in `turf`. */
    W.lawnTint = [
      'float dry = smoothstep(0.26, 0.75, turf.g);',
      'float wear = turf.r * (0.28 + 0.55 * dry);',
      'vec3 tint = mix(vec3(0.62,0.50,0.72), vec3(1.25,0.70,0.90), dry);',
      'diffuseColor.rgb *= mix(tint, vec3(1.80,0.45,0.66), wear) * (1.0 - 0.52 * turf.b);'
    ].join('\n');
    mat.onBeforeCompile = function (shader) {
      if (RC.core && RC.core.renderer && !RC.core.renderer.shadowMap.enabled) {
        shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>',
          '#include <project_vertex>\n' +
          'if (abs(gl_Position.w) < 0.0001) gl_Position = projectionMatrix * vec4(mvPosition.xy, -0.001, 1.0);');
      }
      if (RC.gardenPools) RC.gardenPools.cut(shader);
      if (!mat.map) return;
      /* First compile follows road and house placement. The plane spans
         4800 m, past what a pilot at the edge of the flight area sees,
         and the survey covers the central 1280 m. */
      shader.uniforms.lawn = { value: W.lawnSurvey() };
      shader.vertexShader = 'varying vec2 lawnUV;\n' + shader.vertexShader.replace(
        '#include <uv_vertex>', '#include <uv_vertex>\nlawnUV = (uv - 0.5) * 3.75 + 0.5;');
      shader.fragmentShader = 'varying vec2 lawnUV; uniform sampler2D lawn;\n' +
        shader.fragmentShader.replace('#include <map_fragment>', [
          '#include <map_fragment>',
          'vec3 turf = texture2D(lawn, lawnUV).rgb;',
          /* Don't stretch the outermost texels across the backdrop. */
          'vec2 border = abs(lawnUV - 0.5);',
          'turf = mix(turf, vec3(0.0, 0.5, 0.0), smoothstep(0.46, 0.5, max(border.x, border.y)));',
          W.lawnTint
        ].join('\n'));
    };
    var shape = RC.roadMesh && RC.roadProfile && RC.roadProfile.init(W.graph) ?
      RC.roadMesh.terrain(4800, 128) : new THREE.PlaneGeometry(4800, 4800, 128, 128);
    var ground = new THREE.Mesh(shape, mat);
    /* Tessellated: a single 2-triangle quad interpolates depth across its
       whole span, which beats the road ribbons (y=0.02) at grazing
       angles and flickers grass through the asphalt in the distance. */
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    ground.name = 'ground';
    if (RC.roadMesh) RC.roadMesh.tiles(ground, GROUND_TILE);
    W.root.add(ground);
  }

  /* ---------------- atmosphere + per-frame tick ---------------- */

  function applyAtmosphere() {
    var atmo = RC.data && RC.data.atmosphere;
    if (!atmo) return;
    sun = RC.core && RC.core.sun;
    if (sun) {
      if (atmo.sun) {
        if (atmo.sun.color) sun.color = new THREE.Color(atmo.sun.color);
        if (atmo.sun.intensity !== undefined) sun.intensity = atmo.sun.intensity;
        var az = (atmo.sun.azimuthDeg || 0) * Math.PI / 180;
        var el = (atmo.sun.elevationDeg || 0) * Math.PI / 180;
        /* azimuth clockwise from north (-Z), east (+X) at 90 deg */
        sunDir = new THREE.Vector3(
          Math.sin(az) * Math.cos(el),
          Math.sin(el),
          -Math.cos(az) * Math.cos(el)
        ).normalize();
        if (atmo.sun.shadowNormalBias !== undefined) {
          sun.shadow.normalBias = atmo.sun.shadowNormalBias;
        }
        var sc = atmo.sun.shadowCamera;
        if (sc) {
          sun.shadow.camera.left = sc.left;
          sun.shadow.camera.right = sc.right;
          sun.shadow.camera.top = sc.top;
          sun.shadow.camera.bottom = sc.bottom;
          sun.shadow.camera.near = sc.near;
          sun.shadow.camera.far = sc.far;
          sun.shadow.camera.updateProjectionMatrix();
        }
      }
    }
    if (W.scene) {
      if (W.scene.fog && atmo.fog) {
        if (atmo.fog.color) W.scene.fog.color = new THREE.Color(atmo.fog.color);
        if (atmo.fog.near !== undefined) W.scene.fog.near = atmo.fog.near;
        if (atmo.fog.far !== undefined) W.scene.fog.far = atmo.fog.far;
      }
      if (atmo.sky && atmo.sky.horizonColor) {
        W.scene.background = new THREE.Color(atmo.sky.horizonColor);
      }
      if (atmo.ambient) {
        W.scene.traverse(function (o) {
          if (o.isHemisphereLight) {
            if (atmo.ambient.color) o.color = new THREE.Color(atmo.ambient.color);
            if (atmo.ambient.intensity !== undefined) o.intensity = atmo.ambient.intensity;
          }
        });
      }
    }
  }

  /* Unit vector from sun angles; azimuth clockwise from north (-Z),
     east (+X) at 90 deg — same convention as applyAtmosphere. */
  function dirFromAngles(azimuthDeg, elevationDeg) {
    var az = azimuthDeg * Math.PI / 180;
    var el = elevationDeg * Math.PI / 180;
    return new THREE.Vector3(
      Math.sin(az) * Math.cos(el),
      Math.sin(el),
      -Math.cos(az) * Math.cos(el)
    ).normalize();
  }

  /* The atmosphere preset a cycle phase name refers to: 'day' is the
     flat keys, 'evening' the .dusk preset, 'night' the .night preset. */
  function sunPreset(atmo, name) {
    var preset = name === 'evening' ? atmo.dusk : name === 'night' ? atmo.night : atmo;
    return preset && preset.sun ? preset.sun : null;
  }

  /* Shared sun-direction input. When the day cycle module is present,
     read its direction: an exposed member (sunDirection/direction, as
     angles, a vector, or a function returning either) wins; otherwise
     the angle is derived from the module's phase (or stateAt(time))
     blended over the shared atmosphere presets. Returns null when the
     module is absent or exposes nothing readable — the caller then uses
     the fixed daylight direction, so behavior without the module is
     unchanged. Read lazily every frame: script order never matters. */
  function cycleSunDir() {
    var dc = RC.daycycle;
    if (!dc) return null;
    var d = dc.sunDirection;
    if (typeof d === 'function') d = d();
    if (!d) d = dc.direction;
    if (typeof d === 'function') d = d();
    if (d && typeof d.azimuthDeg === 'number' && typeof d.elevationDeg === 'number') {
      return dirFromAngles(d.azimuthDeg, d.elevationDeg);
    }
    if (d && typeof d.x === 'number' && typeof d.y === 'number' && typeof d.z === 'number') {
      return new THREE.Vector3(d.x, d.y, d.z).normalize();
    }
    var ph = dc.phase;
    if (!ph && typeof dc.stateAt === 'function' && typeof dc.time === 'function') {
      ph = dc.stateAt(dc.time());
    }
    var atmo = RC.data && RC.data.atmosphere;
    if (ph && atmo && atmo.sun) {
      var a = sunPreset(atmo, ph.from), b = sunPreset(atmo, ph.to);
      if (a && b) {
        var k = ph.blend || 0;
        return dirFromAngles(
          a.azimuthDeg + (b.azimuthDeg - a.azimuthDeg) * k,
          a.elevationDeg + (b.elevationDeg - a.elevationDeg) * k
        );
      }
    }
    return null;
  }

  function followSun() {
    if (!sun || !sunDir || !W.startPos) return;
    /* The cycle's direction when the module presents one, else the
       fixed daylight direction — the sun always follows the player. */
    var dir = cycleSunDir() || sunDir;
    var p = RC.tankDrive && RC.tankDrive.active() ? RC.tankDrive.tank.state.pos :
      (RC.car && RC.car.state && RC.car.state.pos) || W.startPos;
    sun.position.set(
      p.x + dir.x * SUN_DIST,
      p.y + dir.y * SUN_DIST,
      p.z + dir.z * SUN_DIST
    );
    sun.target.position.set(p.x, 0, p.z);
    sun.target.updateMatrixWorld();
    /* On low the map is redrawn only every third draw (core.js frame),
       so an unsnapped light re-quantizes every shadow edge at each
       redraw and they swim; hold the light on the texel grid
       (shadow-stability.js). High redraws every frame and Ultra snaps
       in ultra-lighting.js, so neither needs it here. */
    if (RC.shadowStability && RC.graphicsQuality && RC.graphicsQuality.effective &&
        RC.graphicsQuality.effective.shadows === 'low') RC.shadowStability.snap(sun);
  }

  function followSky() {
    if (!skyDome) return;
    var cam = RC.camera && RC.camera.camera;
    if (cam) skyDome.position.set(cam.position.x, 0, cam.position.z);
  }

  /* Distance culling (occlusion culling): props
     beyond the current fog far are fully fogged — invisible — so skip
     drawing them. three.js already frustum-culls objects outside the
     view; this catches the rest (in-frustum but beyond fog). Runs
     throttled (~5 Hz): distances change slowly at driving speed. The
     cull distance reads scene.fog.far live, so day-cycle and weather
     fog changes apply without re-registration. A 20 m margin keeps
     the switch hidden inside the fog ramp, never at a visible edge. */
  function cullDistantProps() {
    var cam = RC.camera && RC.camera.camera;
    if (!cam || !W.scene || !W.scene.fog) return;
    var far = Math.min(W.scene.fog.far, 700);
    if (typeof far !== 'number' || far <= 0) return;
    var cx = cam.position.x, cz = cam.position.z;
    for (var i = 0; i < cullables.length; i++) {
      var c = cullables[i];
      var dx = c.x - cx, dz = c.z - cz;
      /* reach: half length of a long prop, so its near end counts */
      var limit = far + 20 + (c.reach || 0);
      c.obj.visible = (dx * dx + dz * dz) < limit * limit;
    }
  }

  function tick() {
    if (!built) return;
    signals.updateLamps();
    placement.updateParkedBatchParts();
    followSun();
    followSky();
    var now = nowMs();
    if (now - lastCullMs > 200) {
      lastCullMs = now;
      cullDistantProps();
    }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(tick);
  }

  /* ---------------- init ---------------- */

  var pending = null;   /* what is left of a town half built */

  /* The town in stages, in the order they depend on each other. */
  function stages() {
    var roadsGroup = null, roaded = false;
    function roads(fn) { return function () { if (roaded) return fn(); }; }
    return RC.startupWork.stages([
      ['Shaping the land', function () {
        W.root = new THREE.Group();
        W.root.name = 'world';
        W.graph = (RC.data && RC.data.graph) || null;
        computeStart();
        applyAtmosphere();
        buildSky();
        buildGround();
        roaded = !!(W.graph && RC.roads && typeof RC.roads.build === 'function');
      }],
      ['Laying the roads', roads(function () {
        prepGraph();
        roadsGroup = RC.roads.build(W.graph);
      })],
      /* the pavements, before they are merged, onto the sloping land */
      ['Fitting the roads to the land', roads(function () {
        if (RC.roadMesh) return RC.roadMesh.drapeWork(roadsGroup);
      })],
      ['Surfacing the roads', roads(function () {
        markings.textureRoads(roadsGroup);
        W.root.add(roadsGroup);
        buildSegments(roadsGroup);
        buildWalk();
      })],
      ['Painting road markings', roads(function () {
        if (RC.models && RC.models.decals &&
            typeof RC.models.decals.intersectionMarkings === 'function') {
          W.intersectionMarks = RC.models.decals.intersectionMarkings();
        }
        markings.buildMarkings(roadsGroup);
        markings.batchRoads(roadsGroup);
      })],
      ['Putting up lights, rails and signs', roads(function () {
        signals.buildTrafficLights();
        street.buildGuardrails();
        street.buildGantries();
        street.buildBarriers();
        street.buildStreetlights();
      })],
      ['Parking cars', roads(function () { return placement.buildParkedCars(); })],
      ['Raising the hills', function () { hills.buildBackdrop(); }],
      ['Building houses, shops and gardens', function () { return placement.buildPlacements(); }],
      ['Building the airport and landmarks', function () { return placement.buildGuardedExtras(); }],
      ['Settling the town onto the land', function () {
        if (RC.roadMesh) return RC.roadMesh.drapeWork(W.root, roadsGroup);
      }],
      ['Opening the town', open]
    ]);
  }

  function open() {
    placement.settleParked();
    if (W.scene) {
      W.scene.add(W.root);
      /* Band assignment rides the render itself: once per rendered
         frame, with the exact camera the renderer is about to use. */
      W.scene.onBeforeRender = function (renderer, sc, camera) {
        hills.updateBackdropBatch(camera);
        grass.update(sc, camera);
        signals.updateTrafficLightBatches(camera);
        street.updateStreetlightBatch(camera);
        RC.sceneryQuality.before(camera);
        RC.blockBatches.before(camera);
        RC.windowBatches.before(camera);
        if (camera === RC.camera.camera) RC.lotResources.update(camera);
      };
      W.scene.onAfterRender = function () {
        RC.blockBatches.after();
        RC.windowBatches.after();
        RC.sceneryQuality.after();
      };
    }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(tick);
  }

  /* The town built a piece at each call of next(); the same work whoever asks
     again, so that it is built once. */
  function initWork(s) {
    if (!built) {
      built = true;
      W.scene = s;
      pending = stages();
    }
    return pending;
  }

  /* all of it now, or what is left of it */
  function init(s) {
    RC.startupWork.run(initWork(s));
  }

  return {
    init: init,
    initWork: initWork,
    startPose: startPose,
    nearestRoad: nearestRoad,
    /* the drawn centre lines, [{ ax, az, bx, bz, cls, edge: [a, b] }] */
    roadSegments: W.roadSegments,
    pointAt: pointAt,
    lightState: signals.lightState,
    lampExposure: street.lampExposure,
    tipPole: function (x, z) { return street.tipPole(x, z) || signals.tipPole(x, z); },
    standPoles: function () { street.standPoles(); signals.standPoles(); },
    stopLineDist: markings.stopLineDist,
    /* Re-runs the distance culling from the current camera. Exported so
       the app's play-view warm-up can cull from the play pose before it
       renders; the regular tick re-culls from the live camera. */
    grassSample: grass.sample,
    cullDistantProps: cullDistantProps,
    get graph() { return W.graph; },
    get points() { return W.walkPts; },
    get sampleCount() { return W.walkPts.length; },
    get length() { return W.walkTotal; },
    halfWidth: HALF_WIDTH,
    laneOffset: LANE_OFFSET
  };
})();
