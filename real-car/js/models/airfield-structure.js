/* Real Car — js/models/airfield-structure.js: the airfield buildings as the
 * frame they are put together from — their actual floor elevations,
 * footprint, column lines and clear spans — registered on every built
 * instance, for whatever breaks them. js/building-damage.js reads
 * userData.structure when it cuts a building into bays and storeys.
 *
 * Classic script; defines window.RC.models.airfieldStructure. Needs no
 * other RC file to load: it wraps the factories of js/models/buildings.js
 * (the hangar) and js/models/airport.js (terminal, control tower), so load
 * it AFTER those files (the same pattern js/models/civic-detail.js uses).
 * The record is plain data — JSON-safe, so it survives cloning, streaming
 * and LAN — and adds no geometry and no draw calls. The civic buildings
 * (hospital, clinic, station) are js/models/civic-structure.js's own.
 *
 *   userData.structure = {
 *     floors: [y, ...]              the actual slab elevations, roof last
 *     top: y                        the eaves, where the walls end
 *     outline: [[x, z], ...]        the actual footprint; a curve as its
 *                                   polygon (the tower's shaft)
 *     columns: { x: [...], z: [...] }  the actual grid lines, the
 *                                   footprint's extents first and last
 *   }
 *
 * The numbers are the generators' own. The hangar is one room to its 7 m
 * eaves with a 25 m clear span between the side walls — its column lines
 * are those two walls and the facade bays along them, and the barrel roof
 * above the eaves comes down with a bay whose supports are gone, not from
 * one local hit. The terminal is one 6 m hall whose column lines are the
 * piers between its real ribbon openings. The tower is a round shaft —
 * its footprint a 16-sided polygon of radius 3 — up to the cab floor at
 * 9.25 m; the glazed cab and roof disc above are the overhang
 * userData.overhang already documents.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.airfieldStructure = (function () {
  'use strict';

  /* the control tower's shaft: r = 3 as airport.js draws it, as a polygon */
  function shaft(sides, r) {
    var points = [];
    for (var i = 0; i < sides; i++) {
      var a = (i / sides) * Math.PI * 2;
      points.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    return points;
  }

  /* name -> the frame, in the building's own frame (metres) */
  var FRAMES = {
    airportHangar: {
      floors: [0, 7],
      top: 7,
      outline: [[-12.5, 9], [12.5, 9], [12.5, -9], [-12.5, -9]],
      /* the two side walls and the facade bays along them: nothing stands
         inside, so the roof trusses span the full 25 m between the lines */
      columns: { x: [-12.5, 12.5], z: [-9, -4.5, 0, 4.5, 9] }
    },
    'airport-terminal': {
      floors: [0, 6],
      top: 6,
      outline: [[-10, 7.5], [10, 7.5], [10, -7.5], [-10, -7.5]],
      /* the piers between the ribbon openings airport.js cuts */
      columns: { x: [-10, -5, 0, 5, 10], z: [-7.5, -2.5, 2.5, 7.5] }
    },
    'control-tower': {
      floors: [0, 9.25],
      top: 9.25,
      outline: shaft(16, 3)
    }
  };

  /* Wrap a factory so everything it builds carries its frame. The plain
     building still stands where a factory is missing. Each instance gets
     its own copy: the record is plain data and nothing shares a mutation. */
  function wrap(owner, key, name) {
    if (!owner || typeof owner[key] !== 'function' || !FRAMES[name]) return false;
    var orig = owner[key];
    owner[key] = function () {
      var obj = orig.apply(this, arguments);
      if (obj) {
        try { obj.userData.structure = JSON.parse(JSON.stringify(FRAMES[name])); } catch (e) { /* frozen data */ }
      }
      return obj;
    };
    return true;
  }

  var wrapped = [];
  if (RC.models.buildings && wrap(RC.models.buildings, 'airportHangar', 'airportHangar')) {
    wrapped.push('buildings.airportHangar');
  }
  if (RC.models.airport) {
    if (wrap(RC.models.airport, 'terminal', 'airport-terminal')) wrapped.push('airport.terminal');
    if (wrap(RC.models.airport, 'controlTower', 'control-tower')) wrapped.push('airport.controlTower');
  }

  return {
    wrapped: wrapped,
    /* the frame of a name, for whoever asks before a building exists */
    frame: function (name) { return FRAMES[name] || null; }
  };
})();
