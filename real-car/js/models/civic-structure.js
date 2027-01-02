/* Real Car — js/models/civic-structure.js: the civic buildings as the frame
 * they are put together from — their actual floor elevations, footprint,
 * column lines and core — registered on every built instance, for whatever
 * breaks them. js/building-damage.js reads userData.structure when it cuts
 * a building into bays and storeys, so a wall gives at the floor it really
 * stands on and a bay spans between the columns that really carry it.
 *
 * Classic script; defines window.RC.models.civicStructure. Needs no other
 * RC file to load: it wraps the factories of js/models/buildings.js, so
 * load it AFTER that file and the world gets the registered version of
 * every civic building (the same pattern js/models/civic-detail.js uses
 * for detail). The record is plain data — JSON-safe, so it survives
 * cloning, streaming and LAN — and adds no geometry and no draw calls.
 *
 *   userData.structure = {
 *     floors: [y, ...]              the actual slab elevations, roof last
 *     top: y                        the eaves, where the walls end
 *     outline: [[x, z], ...]        the actual footprint
 *     columns: { x: [...], z: [...] }  the actual grid lines, the
 *                                   footprint's extents first and last
 *     core: { x0, x1, z0, z1 }      the stiff stair and lift core, if any
 *   }
 *
 * The numbers are the generators' own: the hospital's floors are the
 * walkable ones of js/hospital-floors.js (floor k at y = 4k, six floors
 * under the 24 m roof) and its column lines its room grid; the clinic's
 * 3.5 m storeys are the spec of js/models/clinic-rooms.js; the station's
 * three floors sit under its 9 m walls. Slab spans are what the storey
 * model itself spans between the column lines; the canopies (the ER
 * canopy, the platform canopy) stand outside the walls as userData.canopy
 * already documents, and their own columns, beams and overhangs are
 * registered here as structure.canopy — the same numbers the generators
 * build from (js/models/buildings.js emergencyEntrance and stationLevel),
 * so whatever breaks them works on the geometry that is really drawn.
 *
 *   structure.canopy = {
 *     side, face, depth|width     which wall it stands off, and how far
 *     columnsMaterial, roofMaterial  what they are built of (building-parts)
 *     columns: [{ x, z, r, y0, y1 }]   the posts that hold its outer edge,
 *                                   listed along the span
 *     roof: [{ id, box: [x0, x1, y0, y1, z0, z1], columns: [i, ...] }]
 *                                   each span (the cantilever and its
 *                                   overhang), the name of its drawn piece,
 *                                   and the columns that carry it
 *     hinge: [at, y]               where the spans meet the wall: the face
 *                                   coordinate (z on a +/-z side, x on a
 *                                   +/-x side) and the height of the root
 *     columnJ, roofJ              the joules that break one column, or
 *                                   bring one span down in one blast
 *     debris                      what the falling pieces raise as dust
 *     colours: { column, span: [a, b], trim? }  what the rubble is painted
 *     roof spans may carry trim: true — a fascia strip along their outer
 *                                   edge, in colours.trim, that comes away
 *                                   with the span
 *     extras: [{ id, kind, x, y, z, ... }]  what hangs from the spans and
 *                                   goes with the first span that falls;
 *                                   an extra with j (joules) can also be
 *                                   blasted down on its own
 *   }
 *
 * The frame is the one the building's own userData speaks (size, doorSide,
 * premises): js/models/clinic-rooms.js open() turns the clinic and the
 * station so the door faces the shell's +z — their levels sit in an inner
 * group turned -PI/2 and userData.size is swapped — so their records below
 * are in that turned frame, which is also where the drawn pieces land.
 * The hospital is not turned; its record is the generator's own frame.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.civicStructure = (function () {
  'use strict';

  /* name -> the frame, in the building's own frame (metres) */
  var FRAMES = {
    hospital: {
      floors: [0, 4, 8, 12, 16, 20, 24],
      top: 24,
      outline: [[-30, 25], [30, 25], [30, -25], [-30, -25]],
      /* the room grid of js/hospital-floors.js: dividers every 12 m on the
         60 m faces, the ring corridor and room rows on the 50 m faces */
      columns: { x: [-30, -18, -6, 6, 18, 30], z: [-25, -19.2, -6.4, 6.4, 19.2, 25] },
      /* stairs and lifts: the central block hospital-floors.js walled off */
      core: { x0: -19.2, x1: 19.2, z0: -16.4, z1: 16.4 },
      /* the ER canopy of buildings.js emergencyEntrance, on the +z wall:
         four posts at x = +/-11 (0.35 m shafts on 0.36 m bases, so the
         frame's r is the base) hold the outer edge of two roof halves,
         and the sign and lamps hang from them */
      canopy: {
        side: '+z', face: 25, depth: 9,
        columnJ: 90000, roofJ: 220000,
        debris: 'masonry',
        colours: { column: '#dfded7', span: ['#dfded7', '#b4b8b6'], trim: '#a9202b' },
        columnsMaterial: 'masonry', roofMaterial: 'masonry',
        columns: [
          { x: -11, z: 26, r: 0.36, y0: 0, y1: 5.5 },
          { x: -11, z: 33, r: 0.36, y0: 0, y1: 5.5 },
          { x: 11, z: 26, r: 0.36, y0: 0, y1: 5.5 },
          { x: 11, z: 33, r: 0.36, y0: 0, y1: 5.5 }
        ],
        roof: [
          { id: 'roofL', box: [-13, 0, 5.5, 6, 25, 34], columns: [0, 1], trim: true },
          { id: 'roofR', box: [0, 13, 5.5, 6, 25, 34], columns: [2, 3], trim: true }
        ],
        hinge: [25, 5.5],
        extras: [
          /* the emergency sign over the entrance: blasted down on its own
             or gone with the first roof half, breaks across its middle */
          { id: 'sign', kind: 'sign', x: 0, y: 6.1, z: 34, w: 8.1,
            colour: '#b21727', j: 15000 },
          /* the light panels under the roof: no blast of their own, their
             glass dust rises when a span comes down */
          { id: 'lamps', kind: 'lamps', x: 0, y: 5.4, z: 29.5, debris: 'glass' }
        ]
      }
    },
    clinic: {
      floors: [0, 3.5, 7],
      top: 7,
      outline: [[-7, 9], [7, 9], [7, -9], [-7, -9]]
    },
    station: {
      floors: [0, 3, 6, 9],
      top: 9,
      outline: [[-11, 14], [11, 14], [11, -14], [-11, -14]],
      /* the platform canopy of buildings.js stationLevel — written in the
         turned frame open() leaves the station in (see the header): the
         generator builds it on +x at x = 14..19, z = -9..9 with posts at
         (18.5, -8/0/8); turned (-z, x) that is the +z wall at z = 14..19
         with posts at (8/0/-8, 18.5), which is where the drawn pieces land */
      canopy: {
        side: '+z', face: 14, depth: 5,
        columnJ: 60000, roofJ: 200000,
        debris: 'timber',
        colours: { column: '#5a4a3a', span: ['#7a6a4a', '#8a7a5a'] },
        columnsMaterial: 'steel', roofMaterial: 'timber',
        columns: [
          { x: 8, z: 18.5, r: 0.35, y0: 0.3, y1: 4.5 },
          { x: 0, z: 18.5, r: 0.35, y0: 0.3, y1: 4.5 },
          { x: -8, z: 18.5, r: 0.35, y0: 0.3, y1: 4.5 }
        ],
        roof: [
          { id: 'roof0', box: [0, 9, 4.5, 4.9, 14, 19], columns: [0, 1] },
          { id: 'roof1', box: [-9, 0, 4.5, 4.9, 14, 19], columns: [1, 2] }
        ],
        hinge: [14, 4.5]
      }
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
  if (RC.models.buildings) {
    [['hospital', 'hospital'], ['clinic', 'clinic'], ['station', 'station']].forEach(function (pair) {
      if (wrap(RC.models.buildings, pair[0], pair[1])) wrapped.push('buildings.' + pair[0]);
    });
  }

  return {
    wrapped: wrapped,
    /* the frame of a name, for whoever asks before a building exists */
    frame: function (name) { return FRAMES[name] || null; }
  };
})();
