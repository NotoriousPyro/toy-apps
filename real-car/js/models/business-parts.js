/* Real Car — js/models/business-parts.js: the town's businesses in the shared
 * connected-parts structure (js/models/building-parts.js).
 *
 * A generator opts its building in with one line, before it returns:
 *   if (RC.businessParts) RC.businessParts.attach(root, name);
 * attach writes the userData.plan, userData.construction, wallHeight and
 * doorSize the shared structure reads, so the glazing, piers, roller doors
 * and roof spans of the shops, the bank, the showroom and the town garage
 * are parts like a house's. Display glazing is shopfront; what carries the
 * building is masonry or steel, so a car breaks the glass and is stopped by
 * the piers, and the roof span comes down only when its supports fail.
 * Collision children (the garage's 'garage-wall' groups, a bank's solids)
 * are tied to their shell with userData.shell, so a hit on one lands on the
 * visible part of the whole, and a repaired shell mends as one.
 *
 * Plans are metres in the building's frame, front on +z, outline counter-
 * clockwise seen from above: windows [x, z, w, h, sill], front {x, z},
 * doors [x, z, w, h, material?], openings [x, z, w, h] that stay open.
 */
window.RC = window.RC || {};
RC.businessParts = (function () {
  'use strict';

  var PLANS = {
    /* the cash-and-carry: 10 by 8, hollow brick, display glass on the front
       and the +x side, the way in at x 3.35 */
    'cash-and-carry': {
      construction: { walls: 'masonry', windows: 'shopfront', doors: 'timber' },
      wallHeight: 4.35,
      plan: {
        outline: [[-5, 4], [5, 4], [5, -4], [-5, -4]],
        windows: [[-1.23, 4, 5.9, 2.12, 0.68], [4.5, 4, 0.7, 1.3, 1.0],
          [5, -0.3, 4.9, 2.12, 0.68]],
        front: { x: 3.35, z: 4 }
      }
    },
    /* the bank: 14 by 11 of stone, two display windows between stone piers,
       a wide glass way in under a stone head */
    bank: {
      construction: { walls: 'masonry', windows: 'shopfront', doors: 'shopfront' },
      wallHeight: 4.4,
      doorSize: { w: 2.4, h: 2.75 },
      plan: {
        outline: [[-7, 5.5], [7, 5.5], [7, -5.5], [-7, -5.5]],
        windows: [[-4.1, 5.5, 3.8, 2.4, 0.8], [4.1, 5.5, 3.8, 2.4, 0.8]],
        front: { x: 0, z: 5.5 }
      }
    },
    /* the dealer showroom: 30 by 12, a steel frame glazed all round; the
       mullions between the panes are its piers, the back has a service
       shutter and a pedestrian door */
    showroom: {
      construction: { walls: 'steel', windows: 'shopfront', doors: 'shopfront' },
      wallHeight: 4.75,
      doorSize: { w: 0.9, h: 2.66 },
      plan: {
        outline: [[-15, 6], [15, 6], [15, -6], [-15, -6]],
        windows: (function () {
          /* panes 2.6 wide on a 2.7 pitch: the 0.1 between them is a mullion,
             a steel pier of its own */
          var w = [];
          for (var i = -5; i <= 5; i++) if (i) w.push([i * 2.7, 6, 2.6, 4.5, 0.18]);
          w.push([-0.875, 6, 0.85, 4.5, 0.16], [0.875, 6, 0.85, 4.5, 0.16]);
          w.push([15, 2, 8, 4.55, 0.17], [-15, 2, 8, 4.55, 0.17]);
          return w;
        })(),
        front: { x: 0, z: 6 },
        doors: [[-8, -6, 5, 3.8, 'steel'], [8, -6, 1.34, 2.44, 'steel']]
      }
    },
    /* the town garage: 20 by 10, steel piers between the bays carrying the
       roof; the office window and glass door at the left, two drive-in bays
       that stay open under their headers, the roller door of the closed bay */
    'town-garage': {
      construction: { walls: 'steel', windows: 'shopfront', doors: 'shopfront' },
      wallHeight: 4.65,
      doorSize: { w: 0.92, h: 2.2 },
      plan: {
        outline: [[-10, 5], [10, 5], [10, -5], [-10, -5]],
        windows: [[-8.4, 5, 2.16, 1.86, 0.82]],
        front: { x: -6.38, z: 5 },
        doors: [[7.1, 5, 4.0, 3.7, 'steel']],
        openings: [[-2.9, 5, 4.2, 4.65], [2.1, 5, 4.2, 4.65]]
      }
    }
  };

  /* the frontage blocks already keep a plan for their premises, in the same
     shape: opt them in by moving it onto the shell */
  function frontage(root) {
    var premises = root.userData.premises, plan = premises && premises.plan;
    if (!plan || root.userData.plan) return;
    root.userData.plan = plan;
    root.userData.construction = { walls: 'masonry', windows: 'shopfront', doors: 'timber' };
    if (premises.room && !root.userData.wallHeight) {
      root.userData.wallHeight = premises.room.height + 0.1;
    }
  }

  function attach(root, name) {
    if (!root || !root.userData) return root;
    var spec = PLANS[name];
    if (spec) {
      if (!root.userData.construction) root.userData.construction = spec.construction;
      if (!root.userData.plan) root.userData.plan = spec.plan;
      /* the premises put their own plan on the shell when it is set down */
      root.userData.partsPlan = spec.plan;
      if (spec.wallHeight && !root.userData.wallHeight) root.userData.wallHeight = spec.wallHeight;
      if (spec.doorSize && !root.userData.doorSize) root.userData.doorSize = spec.doorSize;
    } else if (name === 'frontage') {
      frontage(root);
    }
    /* collision children stand for this shell */
    function tie(o) {
      if (o !== root && o.userData && !o.userData.shell) o.userData.shell = root;
    }
    if (root.traverse) {
      root.traverse(function (o) { if (o.name === 'garage-wall') tie(o); });
    }
    (root.userData.solids || []).forEach(function (o) { if (o && o.userData) tie(o); });
    return root;
  }

  return { attach: attach, plans: PLANS };
})();
