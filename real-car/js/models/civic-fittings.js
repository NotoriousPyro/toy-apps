/* Real Car — js/models/civic-fittings.js: the glass and the stairs of the
 * civic buildings — hospital, clinic, station — as parts of the shared
 * system: each pane and each flight with a stable id, the actual level it
 * stands at and the supports that hold it, so a blow breaks the section it
 * strikes and what loses its support comes down. The shared machinery — the
 * registry, the pane reading, the carving, the clearing — is
 * js/models/pane-fittings.js; this module brings the civic buildings' own:
 * their frame records, and the hospital's flights and landings, which
 * js/hospital-floors.js draws and walks.
 *
 * Wraps the factories of js/models/buildings.js (load AFTER
 * js/models/clinic-rooms.js, js/models/station-rooms.js and
 * js/models/hospital-rooms.js, whose turns make the shell the building, and
 * AFTER js/models/pane-fittings.js). Every building built carries its panes
 * on userData.civicPanes (plain data, JSON-safe, so it survives cloning,
 * streaming and LAN); the clinic and the station read their flights from the
 * premises plan js/models/clinic-rooms.js lays out, the same plan
 * js/homes.js walks, and the hospital's own flights and landings
 * (js/hospital-floors.js) are registered on the damage frame for whoever
 * asks.
 *
 * RC.models.civicFittings
 *   .panes(shell)       the live pane records: { id, level, floor, supports,
 *                       shape, mesh, gone }
 *   .struck(body, win, share)  the pane a blow landed on (win as
 *                       building-damage.js describes windows, share the part
 *                       of its glass the blow took) marked gone when glass
 *                       broke, its section cut out of the visible glass,
 *                       which keeps its material
 *   .clear(body)        every pane of body (all, when body is null) as built
 *   .owns(body)         whether the body is one of the three
 *   .bears(f, wall, z0, z1, y)  the wall still carries that stretch — read
 *                       by js/building-damage.js floorsGiveWay for the
 *                       clinic and the station
 *   .giveWay(f)         the hospital's own evaluator: landings and flights
 *                       that lost their storey, their slab or their landing
 *   .fallen(body)       the hospital's flights and landings that have come
 *                       down, as boxes in its frame — read by
 *                       js/hospital-floors.js so they are not drawn either
 *   .surfaceGone(body, x, z, s)  whether the walkable surface at (x, z, s)
 *                       in the hospital's frame has fallen — read by
 *                       js/hospital-floors.js surfaces()
 *
 * The glazing of the three is flat pane quads (js/models/civic-detail.js
 * emits them named 'window-glass'); a struck pane comes out by the box it
 * owns, so the glazing that survives keeps its transparency.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.civicFittings = (function () {
  'use strict';

  var fit = RC.models.paneFittings;
  var NAMES = { hospital: 1, clinic: 1, station: 1 };
  /* the hospital's stairwell, as js/hospital-floors.js lays it out */
  var H_HIGH = 4, H_FLOORS = 6, H_FRONT = 19.2, H_TOP = 16.4, H_BACK = 12.9, H_END = 11;
  /* what of each pane goes on the shell as plain data */
  var FIELDS = ['id', 'kind', 'x', 'y', 'z', 'nx', 'nz', 'w', 'h',
    'level', 'floor', 'supports', 'shape'];
  var byBody = new WeakMap();    /* hospital shell -> its flights and landings */
  /* a window as js/models/civic-detail.js windowUnit builds it, in metres:
     the glass stands SET proud of the wall, and its frame, sill and lintel
     reach this far beside, below, above and out from the glass */
  var SET = 0.05, FRAME = 0.14, BESIDE = 0.2, BELOW = 0.25, ABOVE = 0.28, PROUD = 0.3;

  function frameOf(shell) {
    return RC.models.civicStructure && RC.models.civicStructure.frame(shell.name);
  }

  function register(shell) {
    var frame = frameOf(shell);
    if (!frame || !shell.levels || !shell.levels[0]) return null;
    return fit.register(shell, frame, 'civicPanes', FIELDS, function (level, into) {
      level.traverse(function (mesh) {
        if (!mesh.isMesh || Array.isArray(mesh.material)) return;
        if (mesh.name === 'window-glass') fit.flatPanes(shell, level, mesh, frame, into);
      });
    });
  }

  function owns(body) { return !!body && !!NAMES[body.name]; }

  /* ---- the hospital's own flights and landings ---- */

  function hospitalUp(f, k) {
    /* is storey k still standing at the stairwell? the same question
       js/hospital-floors.js asks of storeysAt */
    var damage = RC.buildingDamage;
    if (!damage || !damage.storeysAt || !f.body) return true;
    var b = f.body;
    b.updateWorldMatrix(true, false);
    var at = b.localToWorld(new THREE.Vector3(0, 0, (H_BACK + H_TOP) / 2));
    var top = damage.storeysAt(b, at.x, at.z);
    return top === null || k < top;
  }

  /* does a blow's box take the landing's slab? landing boxes are
     [x0, x1, z0, z1] at height y, blow boxes [x0, x1, y0, y1, z0, z1] */
  function slabHit(s, b) {
    return s.box[0] < b[1] && s.box[1] > b[0] && s.box[2] < b[5] && s.box[3] > b[4] &&
      s.y > b[2] - 0.4 && s.y < b[3] + 0.4;
  }

  /* the hospital's flights and landings on the damage frame: flights
     indexed 2k (left, climbs from floor k) and 2k+1 (right, from the half
     landing), landings as sections floorGone reads. y0 and y1 span what
     js/hospital-floors.js draws of each, so a fallen one is not drawn. */
  function hospitalRecords(f) {
    if (f.civicHospital) return f.civicHospital;
    var flights = [], spans = f.spans || (f.spans = []);
    for (var k = 0; k < H_FLOORS - 1; k++) {
      /* at the ground the storey's own floor slab lies under the flight and
         hides all below it, so the box starts above that slab */
      flights[2 * k] = { id: 'hospital/flightL' + k, level: 2 * k, wall: -3,
        y: k * H_HIGH + H_HIGH / 2, y0: k ? k * H_HIGH - 0.5 : 0.02, y1: k * H_HIGH + 3.1,
        box: [-3, -0.15, H_BACK, H_TOP],
        foot: 'floor' + k, head: 'half' + k, gone: false };
      flights[2 * k + 1] = { id: 'hospital/flightR' + k, level: 2 * k + 1, wall: 3,
        y: (k + 1) * H_HIGH, y0: k * H_HIGH + 1.5, y1: k * H_HIGH + 5.1,
        box: [0.15, 3, H_BACK, H_TOP],
        foot: 'half' + k, head: 'floor' + (k + 1), gone: false };
      spans.push({ id: 'hospital/half' + k, level: k, wall: 0,
        y: k * H_HIGH + H_HIGH / 2, y0: k * H_HIGH + 1.7, y1: k * H_HIGH + 2.1,
        box: [-3, 3, H_END, H_BACK], gone: false, kind: 'half' + k });
      if (k) spans.push({ id: 'hospital/floor' + k, level: k, wall: 0,
        y: k * H_HIGH, y0: k * H_HIGH - 0.15, y1: k * H_HIGH + 0.05,
        box: [-3, 3, H_TOP, H_FRONT + 1], gone: false, kind: 'floor' + k });
    }
    var rec = (f.civicHospital = { flights: flights, spans: spans });
    byBody.set(f.body, rec);
    return rec;
  }

  /* what of the hospital's stairs has lost what held it: a landing whose
     storey came down or whose slab a blow took, and the flights stranded
     on a landing that went */
  function giveWay(f) {
    if (!owns(f.body) || f.body.name !== 'hospital') return;
    var rec = hospitalRecords(f), byKind = {};
    rec.spans.forEach(function (s) { if (s.kind) byKind[s.kind] = s; });
    var boxes = (f.notches || []).concat(f.exposed || []);
    function slabGone(s) {
      if (s.gone) return true;
      if (!hospitalUp(f, s.level)) return (s.gone = true);
      for (var i = 0; i < boxes.length; i++) {
        if (slabHit(s, boxes[i])) return (s.gone = true);
      }
      return false;
    }
    rec.spans.forEach(function (s) { if (s.kind) slabGone(s); });
    for (var pass = 0; pass < 2; pass++) {
      rec.flights.forEach(function (fl) {
        if (!fl || fl.gone) return;
        var foot = byKind[fl.foot], head = byKind[fl.head];
        if (!hospitalUp(f, Math.floor(fl.y / H_HIGH)) ||
            (foot && foot.gone) || (head && head.gone)) fl.gone = true;
      });
    }
    f.flights = rec.flights;
  }

  /* the flights and landings that have come down, as boxes in the
     building's frame [x0, x1, y0, y1, z0, z1] over what js/hospital-floors.js
     draws of each, so the floor that draws them takes them out. Asked
     through the public accessors building-damage.js gives, the same ones
     the walk reads, so a restored building shows its stairs again. */
  function fallen(body) {
    var rec = byBody.get(body), damage = RC.buildingDamage, out = [];
    if (!rec || !damage) return out;
    rec.flights.forEach(function (fl, i) {
      if (fl && damage.flightGone(body, i)) {
        out.push([fl.box[0], fl.box[1], fl.y0, fl.y1, fl.box[2], fl.box[3]]);
      }
    });
    rec.spans.forEach(function (s) {
      if (s.kind && damage.floorGone(body, s.level,
          (s.box[0] + s.box[1]) / 2, (s.box[2] + s.box[3]) / 2)) {
        out.push([s.box[0], s.box[1], s.y0, s.y1, s.box[2], s.box[3]]);
      }
    });
    return out;
  }

  /* whether the walkable surface at (x, z, s) in the hospital's own frame
     has fallen: the flight or landing it lies on, asked through the public
     accessors building-damage.js gives */
  function surfaceGone(body, x, z, s) {
    if (!body || body.name !== 'hospital') return false;
    if (Math.abs(x) >= 3 || z <= H_END || z >= H_FRONT + 1) return false;
    if (z >= H_TOP) {
      var k = Math.round(s / H_HIGH);
      return !!RC.buildingDamage.floorGone(body, k, x, z);
    }
    if (z < H_BACK) {
      var h = Math.round((s - H_HIGH / 2) / H_HIGH);
      return !!RC.buildingDamage.floorGone(body, h, x, z);
    }
    var left = x < 0;
    var k2 = left ? Math.floor(s / H_HIGH) : Math.floor((s - H_HIGH / 2) / H_HIGH);
    return !!RC.buildingDamage.flightGone(body, left ? 2 * k2 : 2 * k2 + 1);
  }

  /* whether most of the masonry a window is fixed to has been cut away:
     the corners and the middles of the edges of its frame, on the wall */
  function unsupported(p, cuts) {
    var s = p.shape, side = Math.abs(p.nx) > 0.5;
    var at = (side ? p.x : p.z) - (side ? p.nx : p.nz) * SET;
    var us = [(side ? s[4] : s[0]) - FRAME / 2, (side ? p.z : p.x), (side ? s[5] : s[1]) + FRAME / 2];
    var ys = [s[2] - FRAME / 2, p.y, s[3] + FRAME / 2];
    var gone = 0;
    us.forEach(function (u, i) {
      ys.forEach(function (y, j) {
        if (i === 1 && j === 1) return;
        var x = side ? at : u, z = side ? u : at;
        if (cuts.some(function (b) {
          return x > b[0] && x < b[1] && y > b[2] && y < b[3] && z > b[4] && z < b[5];
        })) gone++;
      });
    });
    return gone >= 4;
  }

  /* what stands proud of the wall of one window, to be cut off with it */
  function unit(p) {
    var s = p.shape, side = Math.abs(p.nx) > 0.5, out = side ? p.nx : p.nz;
    var wall = (side ? p.x : p.z) - out * SET;
    /* from just outside the wall's face, which stays or goes by itself */
    var deep = [wall + out * 0.005, wall + out * PROUD].sort(function (a, b) { return a - b; });
    var wide = side ? [s[4] - BESIDE, s[5] + BESIDE] : [s[0] - BESIDE, s[1] + BESIDE];
    var box = (side ? deep : wide).concat(s[2] - BELOW, s[3] + ABOVE, side ? wide : deep);
    box.debris = true;
    box.out = { x: p.nx, z: p.nz };
    return box;
  }

  /* The windows that `cuts`, boxes in the building's frame, have left with
     too little to hang on, each once: a box round what of it still stands,
     so that frame, sill and glass come away together. */
  function unseated(body, cuts) {
    return fit.panes(body).filter(function (p) {
      if (p.fallen || !unsupported(p, cuts)) return false;
      p.fallen = p.gone = true;
      return true;
    }).map(unit);
  }

  /* wrap the factories: every shell built carries its panes */
  var buildings = RC.models.buildings;
  ['hospital', 'clinic', 'station'].forEach(function (name) {
    if (!buildings || typeof buildings[name] !== 'function') return;
    var make = buildings[name];
    buildings[name] = function () {
      var shell = make.apply(this, arguments);
      if (shell) register(shell);
      return shell;
    };
  });

  return { panes: fit.panes, struck: fit.struck, clear: fit.clear, owns: owns, unseated: unseated,
    bears: fit.bears, giveWay: giveWay, fallen: fallen, surfaceGone: surfaceGone,
    register: register };
})();
