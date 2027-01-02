/* Real Car — js/ultra-lighting.js: the Ultra profile's lighting extras.
 *
 * Two things, both switched out and let go on every other profile, so
 * Laptop, Auto, High and Manual pay nothing and keep no allocations:
 *
 *   apply(detail)  called from core.js applyQuality with the effective
 *                  profile. When it has fineShadows (Ultra with shadows
 *                  high), the sun takes a tighter shadow normalBias — the
 *                  8192 map halves the texel, so less world bias still
 *                  clears acne and attaches contact closer at wheels,
 *                  kerbs and eaves — and a merged contact mesh is built:
 *                  restrained gradient darkening where each home's walls
 *                  meet the ground and the ground runs up to the wall. On
 *                  any other profile the bias goes back to the atmosphere's
 *                  own value and the mesh and its texture are disposed.
 *
 *   update()       called from core.js frame before the render, after the
 *                  world has moved the sun. While on, it re-asserts the
 *                  Ultra bias (the atmosphere re-applies its own on weather
 *                  changes), eases the contact darkening with the light so
 *                  night keeps its exposure, and snaps sun and target
 *                  together onto the shadow map's texel grid in the light's
 *                  own plane, so the map stops swimming as the player
 *                  moves. The light's direction is unchanged.
 *
 * Glass, smoke, sky, HUD and cockpit are never touched: the contact
 * shading is ground and wall-base gradient geometry rather than a screen
 * pass, so it cannot halo them, and it writes no depth. Classic script,
 * self-registers on window.RC; core.js calls apply and update guarded.
 */
window.RC = window.RC || {};
RC.ultraLighting = (function () {
  'use strict';

  var ULTRA_BIAS = 0.06;    /* High keeps data/atmosphere.js's 0.10; at 8192
                               the texel is half the size, so 0.06 still
                               clears acne and attaches contact closer */
  var WALL_RISE = 0.55;     /* m up a wall the contact gradient reaches */
  var GROUND_REACH = 0.7;   /* m out from the wall the ground gradient reaches */
  var WALL_DARK = 0.30;     /* alpha at the contact line: restrained */
  var GROUND_DARK = 0.26;
  var LIFT = 0.02;          /* m off the surface, against z-fighting */
  var DOOR_HALF = 0.55;     /* m either side of a front door left unshaded */
  var REBUILD_FRAMES = 30;  /* frames between looks at the homes */
  var NIGHT_FLOOR = 0.35;   /* contact keeps this share of its alpha at night */

  var on = false, mesh = null, tex = null, fallbackBias = null, built = '', frame = 0;

  /* one shared gradient: black at v=0, clear at v=1. flipY is off, so v=0
     is the canvas's top row — the dark end is drawn there. */
  function gradient() {
    var canvas = document.createElement('canvas');
    canvas.width = 4; canvas.height = 64;
    var c = canvas.getContext('2d');
    var g = c.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 4, 64);
    var t = new THREE.CanvasTexture(canvas);
    t.flipY = false;
    return t;
  }

  /* the outward side of each outline edge, in the home's own frame. The
     outline winding decides it: with the signed area negative (the way
     js/models/buildings.js winds them, front left first going right),
     outward is (-ez, ex) per edge. */
  function outward(line) {
    var area = 0;
    for (var i = 0; i < line.length; i++) {
      var a = line[i], b = line[(i + 1) % line.length];
      area += a[0] * b[1] - b[0] * a[1];
    }
    var flip = area < 0 ? 1 : -1;
    return line.map(function (a, i) {
      var b = line[(i + 1) % line.length];
      var ex = b[0] - a[0], ez = b[1] - a[1];
      var len = Math.hypot(ex, ez) || 1;
      return { ax: a[0], az: a[1], bx: b[0], bz: b[1],
        nx: flip * -ez / len, nz: flip * ex / len };
    });
  }

  function groundAt(x, z, fallback) {
    return RC.car && typeof RC.car.groundHeight === 'function'
      ? RC.car.groundHeight(x, z) : fallback;
  }

  /* a home with a wall gone: fallen, shot open or rammed */
  function damaged(h) {
    var d = RC.buildingDamage;
    if (d && (d.fallen(h.shell) || d.openings(h.shell))) return true;
    return !!(RC.vehicleBreach && RC.vehicleBreach.gaps(h).length);
  }

  /* which homes there are and which of them are damaged */
  function state() {
    return ((RC.homes && RC.homes.list) || []).map(function (h) { return damaged(h) ? '1' : '0'; }).join('');
  }

  /* an edge's stretches either side of the front door, so no strip hangs
     across an open doorway */
  function besideDoor(e, front) {
    var ex = e.bx - e.ax, ez = e.bz - e.az, len = Math.hypot(ex, ez);
    if (!front || !len) return [e];
    var dx = front.x - e.ax, dz = front.z - e.az;
    var at = (dx * ex + dz * ez) / len;
    if (Math.abs(dx * ez - dz * ex) / len > 0.05 || at < 0 || at > len) return [e];
    var part = function (from, to) {
      return { ax: e.ax + ex * from / len, az: e.az + ez * from / len,
        bx: e.ax + ex * to / len, bz: e.az + ez * to / len, nx: e.nx, nz: e.nz };
    };
    var out = [];
    if (at - DOOR_HALF > 0) out.push(part(0, at - DOOR_HALF));
    if (at + DOOR_HALF < len) out.push(part(at + DOOR_HALF, len));
    return out;
  }

  /* one merged geometry for every whole home: per outline edge a wall quad (dark at
     the ground, clear at WALL_RISE) and a ground quad reaching GROUND_REACH
     out from the wall (dark at the wall, clear at the far edge). Corners
     sit on the real ground height when the game can say it, so sloped lots
     keep the strip on the ground. Wall quads are group 0, ground quads
     group 1, so each keeps its own restrained opacity. */
  function build() {
    var wall = { pos: [], uv: [], idx: [] }, ground = { pos: [], uv: [], idx: [] };
    var wn = 0, gn = 0;   /* vertex counts, for the quad indices */
    var homes = (RC.homes && RC.homes.list) || [];
    var v = new THREE.Vector3(), nWorld = new THREE.Vector3(), origin = new THREE.Vector3();
    homes.forEach(function (h) {
      var shell = h.shell, ud = shell && shell.userData, plan = ud && ud.plan;
      if (!plan || !plan.outline || plan.outline.length < 3 || damaged(h)) return;
      shell.updateWorldMatrix(true, false);
      shell.getWorldPosition(origin);
      var edges = [];
      outward(plan.outline).forEach(function (e) {
        edges.push.apply(edges, besideDoor(e, plan.front));
      });
      var toWorld = function (x, z) {
        v.set(x, 0, z);
        return shell.localToWorld(v).clone();
      };
      edges.forEach(function (e) {
        var a = toWorld(e.ax, e.az), b = toWorld(e.bx, e.bz);
        nWorld.set(e.nx, 0, e.nz).transformDirection(shell.matrixWorld);
        var ox = nWorld.x, oz = nWorld.z;
        var ga = groundAt(a.x, a.z, origin.y), gb = groundAt(b.x, b.z, origin.y);
        /* wall quad: bottom edge on the ground line, top edge WALL_RISE up,
           the whole quad pushed LIFT out along the outward normal */
        var ax = a.x + ox * LIFT, az = a.z + oz * LIFT;
        var bx = b.x + ox * LIFT, bz = b.z + oz * LIFT;
        wall.pos.push(ax, ga + LIFT, az, bx, gb + LIFT, bz,
          bx, gb + WALL_RISE, bz, ax, ga + WALL_RISE, az);
        wall.uv.push(0, 0, 1, 0, 1, 1, 0, 1);
        wall.idx.push(wn, wn + 1, wn + 2, wn, wn + 2, wn + 3);
        wn += 4;
        /* ground quad: from the wall line out along the normal, each corner
           on the ground height at that spot */
        var a2x = a.x + ox * GROUND_REACH, a2z = a.z + oz * GROUND_REACH;
        var b2x = b.x + ox * GROUND_REACH, b2z = b.z + oz * GROUND_REACH;
        var ga2 = groundAt(a2x, a2z, ga), gb2 = groundAt(b2x, b2z, gb);
        ground.pos.push(ax, ga + LIFT, az, bx, gb + LIFT, bz,
          b2x, gb2 + LIFT, b2z, a2x, ga2 + LIFT, a2z);
        ground.uv.push(0, 0, 1, 0, 1, 1, 0, 1);
        ground.idx.push(gn, gn + 1, gn + 2, gn, gn + 2, gn + 3);
        gn += 4;
      });
    });
    if (!wall.idx.length) return null;
    /* both groups share one vertex pool: wall vertices first */
    var pos = wall.pos.concat(ground.pos), uv = wall.uv.concat(ground.uv);
    var idx = wall.idx.concat(ground.idx.map(function (i) { return i + wall.pos.length / 3; }));
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.addGroup(0, wall.idx.length, 0);
    g.addGroup(wall.idx.length, ground.idx.length, 1);
    return g;
  }

  /* the mesh is made once; later builds only swap its geometry, so its
     materials and their shader stay */
  function rebuild(scene) {
    built = state();
    var g = build();
    if (mesh) {
      mesh.geometry.dispose();
      mesh.visible = !!g;
      if (g) mesh.geometry = g;
    } else if (g) mesh = contact(g, scene);
  }

  function contact(g, scene) {
    if (!tex) tex = gradient();
    var material = function (opacity) {
      return new THREE.MeshBasicMaterial({
        map: tex, transparent: true, depthWrite: false, opacity: opacity,
        side: THREE.DoubleSide, fog: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4
      });
    };
    var m = new THREE.Mesh(g, [material(WALL_DARK), material(GROUND_DARK)]);
    m.name = 'ultra-contact';
    m.renderOrder = 0;
    m.matrixAutoUpdate = false;
    scene.add(m);
    return m;
  }

  function dispose() {
    if (mesh) {
      var scene = RC.core && RC.core.scene;
      if (scene) scene.remove(mesh);
      mesh.geometry.dispose();
      [].concat(mesh.material).forEach(function (m) { m.dispose(); });
      mesh = null;
    }
    if (tex) { tex.dispose(); tex = null; }
    built = '';
  }

  function enable(sun, scene) {
    fallbackBias = sun.shadow.normalBias;
    sun.shadow.normalBias = ULTRA_BIAS;
    on = true;
    rebuild(scene);
  }

  function disable(sun) {
    /* back to the atmosphere's own value when it has one (it re-applies
       on weather changes, so it is the authority), else to what was there
       before Ultra took over */
    var atmo = RC.data && RC.data.atmosphere;
    var bias = atmo && atmo.sun && atmo.sun.shadowNormalBias;
    if (typeof bias === 'number') sun.shadow.normalBias = bias;
    else if (typeof fallbackBias === 'number') sun.shadow.normalBias = fallbackBias;
    fallbackBias = null;
    dispose();
    on = false;
  }

  /* called from core.js applyQuality with the effective profile */
  function apply(detail) {
    var core = RC.core, sun = core && core.sun, scene = core && core.scene;
    if (!sun || !scene) return;
    var ultra = !!(detail && detail.fineShadows);
    if (ultra && !on) enable(sun, scene);
    else if (!ultra && on) disable(sun);
  }

  /* called from core.js frame before the render, after the world has moved
     the sun: keep Ultra's bias against atmosphere re-applies, ease the
     contact darkening with the light, and snap sun and target together onto
     the shadow texel grid in the light's own plane (shadow-stability.js),
     so the map stops swimming as the player moves. Both move by the same
     offset, so the light's direction is unchanged. */
  function update() {
    if (!on) return;
    var core = RC.core, sun = core && core.sun;
    if (!sun || !sun.target) return;
    sun.shadow.normalBias = ULTRA_BIAS;
    var k = Math.max(NIGHT_FLOOR, Math.min(1, (sun.intensity || 0) / 3));
    if (mesh) {
      mesh.material[0].opacity = WALL_DARK * k;
      mesh.material[1].opacity = GROUND_DARK * k;
    }
    /* homes can stream in, be broken open or be repaired: look twice a
       second and rebuild when that has changed */
    if ((++frame % REBUILD_FRAMES) === 0 && state() !== built) rebuild(core.scene);
    if (RC.shadowStability) RC.shadowStability.snap(sun);
  }

  return { apply: apply, update: update, get on() { return on; } };
})();
