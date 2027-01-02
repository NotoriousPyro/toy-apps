/* Real Car — js/models/vehicle-glass.js: see-through glass for every car
 * body, always on — parked, traffic, player and LAN cars alike. The glass
 * is part of the body's one skin, so the skin's material turns
 * transparent and its shader thins the pane areas, letting the cabin
 * fittings (sedan-parts.js) and any occupant show through. A light tint
 * and the sky reflection already in the body shaders give the glass its
 * look; this module only adds the see-through. It also rolls the driver's
 * window down for the drive-by (js/drive-by.js).
 *
 * RC.models.vehicleGlass = { apply(material, kind), lookingOut(model, on),
 *   roll(mesh, side, open), opened(object, point), SEEN }
 *
 * apply(material, kind) wraps the material's own onBeforeCompile (so the
 * paint, lamp and sky-reflection shaders keep working) and appends an
 * alpha reduction on the glass. kind selects how the pane is found:
 *   'atlas'    road cars: two corners of the body's texture atlas
 *   'position' the packed player sedan: the shader already carries a
 *              `glass` factor from sedan.js's glassShader
 * The material's customProgramCacheKey gains a prefix so the modified
 * program is not shared with unmodified copies of the same material.
 *
 * lookingOut(model, on) says the camera sits in this car. Its glazed skin
 * then draws after all other see-through things: the renderer would take a
 * skin whose middle is behind the camera for the farthest, and what it then
 * drew first would hide the other cars' bodies behind its windows.
 *
 * roll(mesh, side, open) lowers the front door window on `side`: open 0 is
 * shut, 1 all the way down. The glass is cut away from its top edge down by
 * the shader, so no geometry moves: the pane may be split between body and
 * door, dented, or shared with another car. It works on the packed sedan and
 * the atlas road cars alike, and js/drive-by.js ties it to the aim blend.
 * A cracked pane (vehicle-damage.js's crashDent star) stays shut.
 * opened(object, point) says whether a world point on that mesh is where the
 * window has been cut away, for what meets the car with a ray
 * (js/drive-by-clearance.js): the geometry there is still whole.
 *
 * Classic script, self-registers on window.RC. No THREE at load time.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.vehicleGlass = (function () {
  'use strict';

  /* How much of the pane is left over the cabin: 0.45 lets 55% of the
     light through, enough to read seats and occupants without the glass
     disappearing. */
  var SEEN = 0.45;
  /* and from a seat, where a tint would turn day into dusk */
  var SEEN_INSIDE = 0.1;

  /* Road cars keep their windows in two corners of the body atlas. */
  function atlasPane() {
    return '((vMapUv.x >= 0.328125 && vMapUv.x < 0.375 && vMapUv.y > 0.9375) || ' +
      '(vMapUv.x < 0.5 && vMapUv.y <= 0.46875 && vMapUv.y > 0.34375) ? 1.0 : 0.0)';
  }

  var windows = new WeakMap();     /* material -> the uniforms of its window */

  /* nothing is cut while shut: no height is above SHUT */
  function windowOf(material) {
    var uniforms = windows.get(material);
    if (!uniforms) windows.set(material, uniforms = {
      rollCut: { value: [SHUT, SHUT] },       /* left, right */
      rollEdge: { value: [0, 0, 0, 0] },      /* |x| from, front z at y, y, rake */
      rollEnd: { value: [0, 0] }              /* back z, top y */
    });
    return uniforms;
  }

  function apply(material, kind) {
    if (!material || material.userData.vehicleGlass) return material;
    material.transparent = true;
    material.userData.vehicleGlass = true;
    material.userData.vehicleGlassKind = kind;
    var prior = material.onBeforeCompile;
    var pane = kind === 'atlas' ? atlasPane() : 'glass';
    material.onBeforeCompile = function (shader, renderer) {
      /* `this` is the material compiled: a copy of a car's skin (parked and
         shared draws) has a window of its own */
      if (prior) prior.call(material, shader, renderer);
      Object.assign(shader.uniforms, windowOf(this));
      shader.vertexShader = 'varying vec3 vRollAt;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\nvRollAt = position;');
      shader.fragmentShader = 'varying vec3 vRollAt;\nuniform vec2 rollCut;\n' +
        'uniform vec4 rollEdge;\nuniform vec2 rollEnd;\n' + shader.fragmentShader.replace(
        '#include <output_fragment>',
        '#include <output_fragment>\n' +
        'if (' + pane + ' > 0.5 && abs(vRollAt.x) > rollEdge.x &&\n' +
        '    vRollAt.y > (vRollAt.x < 0.0 ? rollCut.x : rollCut.y) && vRollAt.y < rollEnd.y &&\n' +
        '    vRollAt.z > rollEdge.y + rollEdge.w * (vRollAt.y - rollEdge.z) && vRollAt.z < rollEnd.x) discard;\n' +
        /* a see-through body is drawn in two passes, and the one for its
           insides counts them as the front */
        '#ifdef FLIP_SIDED\nbool outside = !gl_FrontFacing;\n' +
        '#else\nbool outside = gl_FrontFacing;\n#endif\n' +
        'gl_FragColor.a *= mix(1.0, outside ? ' + SEEN.toFixed(2) + ' : ' + SEEN_INSIDE.toFixed(2) +
        ', ' + pane + ');');
    };
    var key = material.customProgramCacheKey ? material.customProgramCacheKey() : '';
    material.customProgramCacheKey = function () { return 'vehicle-glass|' + kind + '|' + key; };
    material.needsUpdate = true;
    return material;
  }

  var LAST = 1;                    /* renderOrder; all else has 0 */

  function lookingOut(model, on) {
    model.traverse(function (o) {
      if (o.isMesh && o.material && o.material.userData.vehicleGlass) o.renderOrder = on ? LAST : 0;
    });
  }

  /* ---- rolling the driver's window down ---- */

  var SHUT = 1e4;
  /* the packed sedan's window, beyond sedan.glassLine: how far in it leans,
     its head, and the middle of the B-pillar it stops short of */
  var LEANS_TO = 0.4, HEAD = 0.64, PILLAR_HALF = 0.05;

  /* where the front door windows of this car are, in its model's metres */
  function frame(mesh, kind) {
    if (kind === 'atlas') return RC.models.sedanParts.window(mesh);
    var line = RC.models.sedan.glassLine;
    return { x: LEANS_TO, front: line.screen, frontAt: line.belt, rake: line.rake,
      back: line.pillar - PILLAR_HALF, belt: line.belt, top: HEAD };
  }

  /* a cracked pane stays where it is. The crack star vehicle-damage.js
     adds is a LineSegments named crashDent; car.js's dent decals share
     the name but are Meshes, and a dent is not a broken window. */
  function cracked(mesh) {
    var found = false;
    mesh.traverse(function (o) { if (o.name === 'crashDent' && o.isLineSegments) found = true; });
    return found;
  }

  /* roll(mesh, side, open): side -1 left / +1 right, open 0 shuts the
     window and 1 rolls it fully down. */
  function roll(mesh, side, open) {
    if (!mesh || !mesh.traverse || (side !== -1 && side !== 1)) return;
    open = Math.max(0, Math.min(1, open || 0));
    if (open > 0 && cracked(mesh)) open = 0;
    mesh.traverse(function (o) {
      if (!o.isMesh || !o.material || !o.material.userData.vehicleGlass) return;
      var at = frame(mesh, o.material.userData.vehicleGlassKind);
      if (!at) return;
      var window_ = windowOf(o.material);
      window_.rollEdge.value = [at.x, at.front, at.frontAt, at.rake];
      window_.rollEnd.value = [at.back, at.top];
      window_.rollCut.value[side < 0 ? 0 : 1] = open ? at.top - open * (at.top - at.belt) : SHUT;
    });
  }

  /* the shader's cut again, for one point (but for which texels are glass:
     the cut's box holds only the window) */
  function opened(object, point) {
    var window_ = windows.get([].concat(object.material)[0]);
    if (!window_) return false;
    var p = object.worldToLocal(point.clone());
    var edge = window_.rollEdge.value, end = window_.rollEnd.value;
    return Math.abs(p.x) > edge[0] && p.y > window_.rollCut.value[p.x < 0 ? 0 : 1] && p.y < end[1] &&
      p.z > edge[1] + edge[3] * (p.y - edge[2]) && p.z < end[0];
  }

  return { apply: apply, lookingOut: lookingOut, roll: roll, opened: opened, SEEN: SEEN };
})();
