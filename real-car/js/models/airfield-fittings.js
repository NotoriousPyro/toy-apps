/* Real Car — js/models/airfield-fittings.js: the glass and the stairs of the
 * airfield buildings as parts of the shared system — each pane and each
 * flight with a stable id, the actual level it stands at and the supports
 * that hold it, so a blow breaks the section it strikes and what loses its
 * support comes down. The shared machinery — the registry, the pane
 * reading, the carving, the clearing — is js/models/pane-fittings.js; this
 * module brings the airfield's own: the frame record turned with the model
 * inside its shell, the control tower's curved cab read as the sections
 * between its mullions, and the factories wrapped so every shell built
 * carries its panes.
 *
 * Wraps the factories of js/models/airport.js (load AFTER js/models/
 * airport-rooms.js, whose turn makes the shell the building, and AFTER
 * js/models/pane-fittings.js): every terminal and control tower built
 * carries its panes on userData.airfieldPanes (plain data, JSON-safe, so it
 * survives cloning, streaming and LAN), and its flights are read from the
 * premises plan js/shop-access.js sets, the same plan js/homes.js walks.
 *
 * RC.models.airfieldFittings
 *   .panes(shell)       the live pane records: { id, level, floor, supports,
 *                       shape, curved, mesh, gone }
 *   .struck(body, win, share)  the pane a blow landed on (win as
 *                       building-damage.js describes windows, share the part
 *                       of its glass the blow took) marked gone when glass
 *                       broke, its section cut out of the visible glass,
 *                       which keeps its material
 *   .clear(body)        every pane of body (all, when body is null) as built
 *   .owns(body)         whether the body is one of the two it registers —
 *                       the terminal and the control tower, whose flights
 *   .bears(f, wall, z0, z1, y)  the shaft wall still carries that stretch —
 *                       read by js/building-damage.js floorsGiveWay, which
 *                       drops the landings and flights that lose it
 *
 * The tower's cab is one curved sheet; its eight sections sit between the
 * mullions js/models/airport.js stands, and a section comes out by angle, so
 * the glazing that survives stays transparent and the cabin stays in sight.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.airfieldFittings = (function () {
  'use strict';

  var fit = RC.models.paneFittings;
  var CAB_R = 3.2, CAB_H = 2, CAB_Y = 10.25, SECTIONS = 8;  /* as airport.js draws the cab */
  /* what of each pane goes on the shell as plain data */
  var FIELDS = ['id', 'kind', 'curved', 'x', 'y', 'z', 'nx', 'nz', 'w', 'h',
    'level', 'floor', 'supports', 'shape'];

  /* the frame record in the shell's frame: airport-rooms.js turns the model
     a quarter inside its shell, and a model point (x, z) sits at (z, -x) */
  function turned(record, size) {
    if (!record || !record.outline || !size) return record;
    var xs = record.outline.map(function (p) { return p[0]; });
    var zs = record.outline.map(function (p) { return p[1]; });
    var wide = Math.max.apply(null, xs) - Math.min.apply(null, xs);
    var deep = Math.max.apply(null, zs) - Math.min.apply(null, zs);
    /* already the shell's frame: the extents agree with the size */
    if (Math.abs(wide - size.x) < 0.01 && Math.abs(deep - size.z) < 0.01) return record;
    var out = JSON.parse(JSON.stringify(record));
    out.outline = record.outline.map(function (p) { return [p[1], -p[0]]; });
    if (record.columns) {
      out.columns = { x: record.columns.z.slice(),
        z: record.columns.x.map(function (v) { return -v; }).sort(function (a, b) { return a - b; }) };
    }
    return out;
  }

  /* the cab: one curved sheet, read as the sections between its mullions.
     The model stands turned a quarter in its shell, so its mullion at angle
     a sits at a - PI/2 in the shell's frame and the sections start there. */
  function cabPanes(shell, level, mesh, frame, into) {
    var at = fit.levelOf(frame.floors, CAB_Y - CAB_H / 2);
    var step = Math.PI * 2 / SECTIONS, start = -Math.PI / 2;
    for (var k = 0; k < SECTIONS; k++) {
      var a0 = start + k * step, a1 = a0 + step, mid = (a0 + a1) / 2;
      var nx = Math.cos(mid), nz = Math.sin(mid);
      var xs = [0, CAB_R * Math.cos(a0), CAB_R * Math.cos(a1), CAB_R * nx];
      var zs = [0, CAB_R * Math.sin(a0), CAB_R * Math.sin(a1), CAB_R * nz];
      into.push({ id: shell.name + '/cab' + k, kind: 'pane', curved: true,
        x: nx * CAB_R, y: CAB_Y, z: nz * CAB_R, nx: nx, nz: nz,
        w: 2 * CAB_R * Math.sin(step / 2), h: CAB_H, level: at.level, floor: at.floor,
        supports: ['mullion' + k, 'mullion' + ((k + 1) % SECTIONS), 'cab-floor'],
        shape: [Math.min.apply(null, xs), Math.max.apply(null, xs),
          CAB_Y - CAB_H / 2, CAB_Y + CAB_H / 2,
          Math.min.apply(null, zs), Math.max.apply(null, zs)],
        mesh: mesh, root: level, a0: a0, a1: a1, gone: false });
    }
  }

  function isCab(mesh) {
    var p = mesh.geometry && mesh.geometry.parameters;
    return !!(p && p.radiusTop === CAB_R && p.radiusBottom === CAB_R && p.height === CAB_H &&
      mesh.material && mesh.material.transparent);
  }

  function register(shell) {
    var frame = RC.models.airfieldStructure && RC.models.airfieldStructure.frame(shell.name);
    if (!frame || !shell.levels || !shell.levels[0]) return null;
    /* the record turns with the model inside the shell, so the damage bays
       and the panes agree with the walls that are actually there */
    shell.userData.structure = turned(shell.userData.structure, shell.userData.size);
    frame = turned(frame, shell.userData.size);
    return fit.register(shell, frame, 'airfieldPanes', FIELDS, function (level, into) {
      level.traverse(function (mesh) {
        if (!mesh.isMesh || Array.isArray(mesh.material)) return;
        if (mesh.name === 'window-glass') fit.flatPanes(shell, level, mesh, frame, into);
        else if (isCab(mesh)) cabPanes(shell, level, mesh, frame, into);
      });
    });
  }

  /* the two shells this module registers panes on */
  function owns(body) {
    return !!body && (body.name === 'control-tower' || body.name === 'airport-terminal');
  }

  /* wrap the factories: every shell built carries its panes */
  var airport = RC.models.airport;
  ['terminal', 'controlTower'].forEach(function (name) {
    if (!airport || typeof airport[name] !== 'function') return;
    var make = airport[name];
    airport[name] = function () {
      var shell = make.apply(this, arguments);
      if (shell) register(shell);
      return shell;
    };
  });

  /* the cab's sections as the windows building-damage.js reads for the
     tower, in the shell's frame between the mullions */
  var landmark = RC.models.landmarkDamage;
  if (landmark && typeof landmark.windows === 'function') {
    var windows = landmark.windows;
    landmark.windows = function (name) {
      if (name !== 'control-tower') return windows.apply(this, arguments);
      var out = [], step = Math.PI * 2 / SECTIONS, start = -Math.PI / 2;
      for (var k = 0; k < SECTIONS; k++) {
        var mid = start + (k + 0.5) * step, nx = Math.cos(mid), nz = Math.sin(mid);
        out.push({ x: nx * CAB_R, y: CAB_Y, z: nz * CAB_R, nx: nx, nz: nz,
          w: 2 * CAB_R * Math.sin(step / 2), h: CAB_H, clear: true });
      }
      return out;
    };
  }

  return { panes: fit.panes, struck: fit.struck, clear: fit.clear, owns: owns,
    bears: fit.bears, register: register,
    CAB: { r: CAB_R, h: CAB_H, y: CAB_Y, sections: SECTIONS } };
})();
