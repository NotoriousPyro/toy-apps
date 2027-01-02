/* Real Car — js/workshop-lighting.js: lamplight on the car in the drive-in
 * bay while the workshop is open. The bay itself is lit once per vertex by
 * js/models/town-garage.js and needs no light in the scene; this gives the
 * driven car's paint the treatment the car on the lift gets — its own
 * colour as a soft fill, weighted to dark paint — so dark paint stays
 * readable day and night without washing out, and without a single extra
 * light for the renderer to pay for.
 *
 * Two kinds of paint, two paths. Plain paint takes the fill as its own
 * emissive, restored when the visit ends. Paint with its own shader takes it
 * through the uPaintFill uniform instead: the starter car's, and
 * lamp-sharing paint (sedan.js shareLampPaint: the tail lamps wear the
 * body's material), whose emissive the lamps and the brake signal own. Only
 * the paint panels are filled, named as js/garage-paint.js names them;
 * wheels, glass and fittings keep their own shading.
 *
 * js/garage.js calls update(driven) every frame the workshop is open and
 * close() when it closes. Classic script, self-registers on window.RC. */
window.RC = window.RC || {};
RC.workshopLighting = (function () {
  'use strict';

  /* { mesh, mats } while a car is filled. A mat is either
   *   { m, fill }   lamp-sharing paint: fill is its uPaintFill uniform
   *   { m, e, i }   plain paint: e/i are the original emissive and
   *                 intensity, restored when the visit ends
   * e === null marks a plain material that gained the lamp shader
   * mid-visit: its emissive belongs to the lamps from then on. */
  var lit = null;

  /* 0 by day, 1 at night, blended through the transitions */
  function night() {
    var k = 0, p = RC.daycycle && RC.daycycle.phase;
    if (p) {
      if (p.from === p.to) k = p.name === 'night' ? 1 : 0;
      else k = p.from === 'night' ? 1 - p.blend : p.to === 'night' ? p.blend : 0;
    }
    return k;
  }

  /* dark paint needs the most fill and light paint the least, so a pale
     car never washes out; the shader weighs its fragments the same way */
  function base(m) {
    var c = m.color, lum = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
    return Math.max(0.3, Math.min(0.7, 0.7 - 0.4 * lum));
  }

  function restore() {
    if (!lit) return;
    lit.mats.forEach(function (s) {
      if (s.fill) { s.fill.value = 0; return; }
      if (s.e === null) return;                /* the lamps own it now */
      s.m.emissive.setHex(s.e);
      s.m.emissiveIntensity = s.i;
    });
    lit = null;
  }

  function collect(mesh) {
    var mats = [];
    mesh.traverse(function (o) {
      /* the paint panels only, named as js/garage-paint.js names them */
      if (!o.isMesh || o.isInstancedMesh || !/(^|-)body-paint$/.test(o.name)) return;
      [].concat(o.material).forEach(function (m) {
        if (!m || mats.some(function (s) { return s.m === m; })) return;
        /* lamp-sharing paint: the fill rides its shader uniform and the
           emissive is never written, not even read as a skip signal */
        if (m.userData && m.userData.paintFill) {
          mats.push({ m: m, fill: m.userData.paintFill });
          return;
        }
        if (!m.emissive || m.transparent || m.emissiveMap) return;
        if (m.emissive.getHex() !== 0) return;     /* lamps keep their own light */
        mats.push({ m: m, e: m.emissive.getHex(), i: m.emissiveIntensity });
        m.emissive.copy(m.color);
      });
    });
    lit = { mesh: mesh, mats: mats };
  }

  /* every frame the workshop is open: the driven car wears the fill, and
     it follows resprays (colour) and the hour (intensity) */
  function update(driven) {
    var mesh = driven && driven.mesh;
    if (!mesh) { restore(); return; }
    if (!lit || lit.mesh !== mesh) { restore(); collect(mesh); }
    if (!lit) return;
    var k = 0.8 + 0.5 * night();
    lit.mats.forEach(function (s) {
      if (s.fill) { s.fill.value = k; return; }
      /* the paint gained the lamp shader since it was collected (the
         colormap arrived mid-visit): hand over to its uniform, give the
         lamps back their own strength, and never write the emissive again */
      if (s.m.userData && s.m.userData.paintFill) {
        s.fill = s.m.userData.paintFill;
        s.m.emissiveIntensity = s.i;
        s.e = null;
        s.fill.value = k;
        return;
      }
      s.m.emissive.copy(s.m.color);
      s.m.emissiveIntensity = base(s.m) * k;
    });
  }

  return { update: update, close: restore };
})();
