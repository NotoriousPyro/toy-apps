/* Real Car — the separate thermostatic oil cooler: its fin stack, end tanks,
 * fittings, mounts, the thermostat sandwich plate on the engine and the two
 * routed oil lines, in the same metres as models/workshop-engine.js. Original
 * geometry, sized like the small stacked-plate coolers real kits use; no
 * brand marks. The water side is the radiator's, none of it is here.
 *
 * RC.models.workshopOilCooler.build(k, level, engine, avoid)
 *   k       the caller's workshopEngine kit, the same one the charge cooler
 *           gets; the core and its mounts are tagged 'oilcooler' in its
 *           selection, the lines and the plate are not
 *   level   0 builds nothing, so stock cars never see it; 1 sports core,
 *           2 race core
 *   engine  [x, y, z] of the oil-filter boss the thermostat plate sandwiches
 *           onto, or null for the default on the block's left face, sized
 *           the way workshop-engine.js sizes the block
 *   avoid   THREE.Box3 of what already fills the nose pocket (the charge
 *           cooler's selection box), or null
 *   -> THREE.Vector3 the centre of the core, fitted or not. The core stands
 *           low in the pocket ahead of the radiator, back to the kit's
 *           front(x, y) skin limit like the charge cooler does; its lines
 *           rise outboard of it, over the radiator's top tank and down
 *           behind it to the thermostat plate on the engine. When no spot
 *           clears the skin, the floor, the radiator and `avoid`, nothing is
 *           built and no 'oilcooler' selection bounds exist: the caller
 *           reads that as "this core does not fit with this build". */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.workshopOilCooler = (function () {
  'use strict';

  /* core: width, height and depth in m and its plate rows; about an inch
     deep, as the small stacked-plate coolers are */
  var CORES = [null,
    { wide: 0.19, high: 0.06, deep: 0.026, rows: 5, cap: 'alloy' },
    { wide: 0.21, high: 0.075, deep: 0.026, rows: 7, cap: 'red' }];
  /* where the middle of the nose has no room: a shorter, ducted core that
     stands in the left front corner */
  var SIDE_CORES = [null,
    { wide: 0.1, high: 0.06, deep: 0.026, rows: 5, cap: 'alloy' },
    { wide: 0.12, high: 0.07, deep: 0.026, rows: 7, cap: 'red' }];
  var STEP = 0.02;     /* m between the corner spots tried */
  var TANK = 0.018;    /* m, radius of an end tank */
  var CLEAR = 0.004;   /* m kept clear of the skin, the floor and other parts */
  var CAP = 0.006;     /* m the end-tank caps reach above the core's top face */
  var BOLT = 0.049;    /* m the leg bolt's washer reaches back of the core centre */

  function build(k, level, engine, avoid) {
    var x = k.x, z = k.z, under = k.under, W = k.W, L = k.L;
    var front = k.front, bay = k.bay, core = CORES[level] || null;
    var floor = bay.floorY;
    if (floor === undefined) floor = Math.min(under(0, 0), under(0.5, 0), under(1, 0)) - 0.4;
    var radFront = bay.radiatorFront;
    /* the pocket's centre, returned whether or not anything is built */
    var home = new THREE.Vector3(0, floor + 0.03 + (core ? core.high / 2 : 0.03), z(0.93));
    if (!core) return home;

    var half = core.wide / 2, back = core.deep / 2, outer = half + TANK;
    var outerX = outer + 0.026;   /* the fittings reach this far outboard */
    /* the radiator's bottom tank reaches 0.0275 ahead of the face the bay
       records; a core low enough to meet it stands further forward */
    function zLimit(cy) {
      if (radFront === undefined) return z(0.9) - 0.05 - back - TANK;
      var tankTop = floor + 0.065;
      return radFront - (cy - core.high / 2 < tankTop ? 0.0325 : 0.012) - back - TANK;
    }
    /* how far back the front corners must move to clear the real skin */
    function setback(cz, cy, cx) {
      var set = 0;
      [-1, 1].forEach(function (s) {
        [cy - core.high / 2, cy, cy + core.high / 2].forEach(function (yy) {
          set = Math.max(set, front(cx + s * outer, yy) + TANK + CLEAR - (cz - back - TANK));
          set = Math.max(set, front(cx + s * half, yy) + back + CLEAR - (cz - back));
        });
      });
      return Math.max(0, set);
    }
    function hitsAvoid(cx, cy, cz) {
      if (!avoid) return false;
      return cx - outerX < avoid.max.x + CLEAR && cx + outerX > avoid.min.x - CLEAR &&
        cy - core.high / 2 < avoid.max.y + CLEAR && cy + core.high / 2 > avoid.min.y - CLEAR &&
        cz - back - TANK < avoid.max.z + CLEAR && cz + back + TANK > avoid.min.z - CLEAR;
    }
    /* the whole tagged assembly, not just the core: the fittings reach
       outerX outboard, the caps CAP over the top face, the leg bolts BOLT
       back of the centre and the legs down to the floor */
    function reach(cx, cy, cz) {
      return new THREE.Box3(new THREE.Vector3(cx - outerX, floor, cz - back - TANK),
        new THREE.Vector3(cx + outer + 0.002, cy + core.high / 2 + CAP, cz + BOLT));
    }
    /* with a charge cooler fitted the pocket is shared out strictly: the
       whole assembly clears both coolers' boxes, as the corner path does */
    function hitsBoxes(cx, cy, cz) {
      if (!avoid) return false;
      var box = reach(cx, cy, cz);
      return box.intersectsBox(avoid) ||
        (!!bay.radiatorBox && box.intersectsBox(bay.radiatorBox));
    }
    /* one candidate spot: hang left of centre inside the paint over the
       core's whole depth, stand back to the skin, never back into the
       radiator; the offset relaxes towards the centre until the rounded
       nose leaves the outer corners room; null when it cannot */
    function place(cz0, cy) {
      if (cy - core.high / 2 < floor + 0.006) return null;
      var full = 0, cz = cz0;
      for (var pass = 0; pass < 4; pass++) {
        var paint = Math.min(k.side(cz - back - TANK), k.side(cz + back + TANK)) + 0.015;
        full = -Math.max(0, paint - 0.025 - outerX);
        cz = Math.min(cz + setback(cz, cy, full), zLimit(cy));
      }
      /* the core hangs left of centre, where the lines have a column to
         rise in: a spot that only fits centred is no spot */
      if (full === 0) return null;
      for (var relax = 0; relax < 6; relax++) {
        var cx = full * (1 - relax / 6), czTry = cz0;
        for (var p = 0; p < 4; p++) czTry = Math.min(czTry + setback(czTry, cy, cx), zLimit(cy));
        var wide = Math.min(k.side(czTry - back - TANK), k.side(czTry + back + TANK)) + 0.015;
        if (Math.abs(cx) + outerX > wide - 0.005) continue;
        if (cy + core.high / 2 > k.top(czTry) - 0.01) continue;
        var ok = true;
        [-1, 1].forEach(function (s) {
          [cy - core.high / 2, cy + core.high / 2].forEach(function (yy) {
            if (front(cx + s * outer, yy) + TANK + CLEAR > czTry - back - TANK + 1e-9) ok = false;
            if (front(cx + s * half, yy) + back + CLEAR > czTry - back + 1e-9) ok = false;
          });
          [cy - 0.022, cy + 0.022].forEach(function (yy) {
            if (front(cx + s * outerX, yy) + 0.009 + CLEAR > czTry + 1e-9) ok = false;
          });
        });
        if (ok && !hitsAvoid(cx, cy, czTry) && !hitsBoxes(cx, cy, czTry)) return { cx: cx, cy: cy, cz: czTry };
      }
      return null;
    }

    /* the first spot in the left front corner that stays inside the skin and
       clear of both coolers' parts: as far forward, low and far out as it
       goes. It may stand beside the radiator, behind that one's face */
    function corner() {
      var taken = [avoid, bay.radiatorBox].filter(Boolean);
      for (var cz = bay.nose + back + TANK; cz <= bay.nose + 0.4; cz += STEP) {
        for (var cy = floor + 0.006 + core.high / 2; cy <= floor + 0.16; cy += STEP) {
          for (var cx = -k.side(cz) + outerX; cx <= -0.25; cx += STEP) {
            if (inside(cx, cy, cz) && !taken.some(function (box) { return box.intersectsBox(
              new THREE.Box3(new THREE.Vector3(cx - outerX, cy - core.high / 2, cz - back - TANK),
                new THREE.Vector3(cx + outer, cy + core.high / 2, cz + BOLT))
                .expandByScalar(CLEAR)); })) return { cx: cx, cy: cy, cz: cz };
          }
        }
      }
      return null;
    }
    function inside(cx, cy, cz) {
      return [cy - core.high / 2, cy, cy + core.high / 2].every(function (yy) {
        return [cx - outerX, cx, cx + outer].every(function (xx) {
          return front(xx, yy) + CLEAR <= cz - back - TANK && yy <= k.top(cz) - 0.01;
        }) && [cz - back - TANK, cz + back + TANK].every(function (zz) {
          return Math.abs(cx) + outerX <= k.sideAt(yy, zz) - CLEAR;
        });
      });
    }

    /* candidates, most favourable first: low at three stations, then below
       whatever fills the pocket, then ahead of it */
    var spots = [];
    [z(0.9), z(0.93), z(0.96)].forEach(function (cz0) {
      spots.push([cz0, floor + 0.03 + core.high / 2]);
    });
    if (avoid) {
      var below = avoid.min.y - CLEAR - 0.001 - core.high / 2;
      [z(0.9), z(0.93), z(0.96)].forEach(function (cz0) { spots.push([cz0, below]); });
      spots.push([avoid.min.z - CLEAR - BOLT, floor + 0.03 + core.high / 2]);
    }
    var at = null;
    for (var i = 0; i < spots.length && !at; i++) at = place(spots[i][0], spots[i][1]);
    var ducted = !at;
    if (ducted) {
      core = SIDE_CORES[level];
      half = core.wide / 2; outer = half + TANK; outerX = outer + 0.026;
      at = corner();
    }
    if (!at) return home;
    var cx = at.cx, cy = at.cy, cz = at.cz;

    k.select('oilcooler');
    /* mounts: a leg under each end tank to the bay floor, with a rubber
       isolator and a bolt, and a stay back to the radiator support when the
       core stands high enough above the radiator's bottom tank */
    var bottom = cy - core.high / 2;
    [-1, 1].forEach(function (s) {
      var lx = cx + s * (half - 0.025);
      var lh = Math.max(0.012, bottom - floor - 0.008);
      k.box('steel', 0.024, lh, 0.028, lx, floor + lh / 2, cz);
      k.can('rubber', 0.015, 0.01, lx, floor + lh + 0.005, cz);
      k.bolt(lx, floor + 0.012, cz + 0.032);
      var stay = radFront === undefined || bottom < floor + 0.065 ? 0 :
        radFront - 0.012 - (cz + back + TANK);
      if (stay > 0.015) {
        k.box('steel', 0.02, 0.024, stay, cx + s * half, cy, cz + back + TANK + stay / 2);
        k.bolt(cx + s * half, cy + 0.014, cz + back + TANK + stay - 0.01);
      }
    });
    /* the duct: a short shroud that leads the air from the skin onto the core */
    if (ducted) {
      var mid = cz - back - TANK / 2;
      [-1, 1].forEach(function (s) {
        k.box('black', core.wide, 0.004, TANK, cx, cy + s * core.high / 2, mid);
        k.box('black', 0.004, core.high, TANK, cx + s * half, cy, mid);
      });
    }
    /* the core: a black centre, alloy face plates, stacked plates with fins
       between, and an end tank at each side */
    k.box('black', half * 2, core.high, core.deep * 0.5, cx, cy, cz);
    [-1, 1].forEach(function (s) {
      k.box('alloy', half * 2, 0.012, core.deep + 0.004, cx, cy + s * (core.high / 2 - 0.006), cz);
      k.can('alloy', TANK, core.high, cx + s * half, cy, cz);
      k.can(core.cap, TANK + 0.002, 0.012, cx + s * half, cy + core.high / 2, cz);
      k.can(core.cap, TANK + 0.002, 0.012, cx + s * half, cy - core.high / 2, cz);
    });
    for (var r = 1; r < core.rows; r++) {
      k.box('alloy', half * 2, 0.005, core.deep, cx, cy - core.high / 2 + r * core.high / core.rows, cz);
    }
    for (var f = 1; f < 24; f++) {
      k.box('cast', 0.002, core.high - 0.016, core.deep * 0.8, cx - half + f * half / 12, cy, cz);
    }
    /* fittings: two hex nipples on the left tank's outer face, where the
       lines leave for the rise outboard of the core */
    var ox = cx - half - TANK - 0.024;
    [-1, 1].forEach(function (s) {
      k.can('brass', 0.009, 0.024, cx - half - TANK - 0.012, cy + s * 0.022, cz, 0, Math.PI / 2, 6);
    });
    k.select();

    /* the thermostat sandwich plate on the oil-filter boss, with its cover
       and the two ports the lines land on */
    var eW = Math.min(0.62, 1.05 * W), eD = Math.min(0.36, 0.44 * L);
    var E = engine || [x(-0.04) - eW / 2 - 0.012, floor + 0.16, z(0.45) - eD / 2 + 0.034];
    k.can('alloy', 0.04, 0.02, E[0], E[1], E[2], 0, Math.PI / 2, 20);
    k.can('brass', 0.013, 0.022, E[0], E[1] + 0.052, E[2], 0, 0, 12);
    [-1, 1].forEach(function (s) {
      k.can('brass', 0.01, 0.028, E[0] - 0.02, E[1] + s * 0.026, E[2], 0, Math.PI / 2, 6);
    });

    /* the two oil lines: out of the tank's outer face, up the free column
       between the core and the radiator's tanks, over its top tank, down
       behind it and back along the left side, outboard of the coolant hose
       and under the air box, to the plate's ports. The waypoints are dense
       and each stops at the real skin, so a line never cuts the nose or the
       bonnet; the ends stay on their fittings */
    var r = 0.011;
    var SLACK = 0.012;   /* m the curve may swing ahead of its waypoints */
    /* the hose and its clips must clear the paint over their whole cross-
       section, not just on the centre line: the nose tapers back by height
       and by side, so the skin furthest back over the reach rules */
    var REACH = r + 0.007 + CLEAR;   /* hose radius, clip ring, clearance */
    function route(points) {
      return points.map(function (p, i) {
        if (i === 0 || i === points.length - 1) return p;
        var px = Math.max(-k.side(p[2]) + r + 0.02, Math.min(k.side(p[2]) - r - 0.02, p[0]));
        var py = Math.max(floor + r + 0.008, Math.min(k.top(p[2]) - r - 0.01, p[1]));
        var skin = -Infinity;
        [-REACH, 0, REACH].forEach(function (dx) {
          [-REACH, 0, REACH].forEach(function (dy) {
            skin = Math.max(skin, front(px + dx, py + dy));
          });
        });
        var z = Math.max(p[2], skin + REACH + SLACK);
        /* the charge cooler's box: behind it where the line would cross it */
        if (avoid && px + REACH > avoid.min.x && px - REACH < avoid.max.x &&
            py + REACH > avoid.min.y && py - REACH < avoid.max.y &&
            z + REACH > avoid.min.z && z - REACH < avoid.max.z) {
          z = Math.max(z, avoid.max.z + REACH);
        }
        return [px, py, z];
      });
    }
    /* subdivide so the curve hugs the clamped polyline instead of
       overshooting it between sparse waypoints */
    function densify(points, n) {
      var out = [];
      for (var i = 0; i < points.length - 1; i++) {
        for (var j = 0; j < n; j++) {
          var t = j / n;
          out.push([points[i][0] + (points[i + 1][0] - points[i][0]) * t,
            points[i][1] + (points[i + 1][1] - points[i][1]) * t,
            points[i][2] + (points[i + 1][2] - points[i][2]) * t]);
        }
      }
      out.push(points[points.length - 1]);
      return out;
    }
    /* over the radiator's top tank, inboard of its filler cap */
    var over = under(0.93, 0.09) + 0.045;
    [-1, 1].forEach(function (s) {
      var rise = ox - 0.06 - (s > 0 ? 0 : 0.032);
      var low = E[0] + 0.05;
      var raw = [
        [ox, cy + s * 0.022, cz],
        [ox - 0.03, cy + s * 0.022, cz + 0.017],
        [rise, over, cz + 0.017],
        [rise + 0.06, over, z(0.86)],
        [rise + 0.07, over, z(0.80)],
        [low, floor + 0.2 + (s > 0 ? 0.035 : 0), z(0.74)],
        [low, floor + 0.09 + (s > 0 ? 0.035 : 0), z(0.66)],
        [E[0] - 0.05, floor + 0.05, E[2] - 0.06],
        [E[0] - 0.034, E[1] + s * 0.026, E[2]]];
      k.hose(r, route(densify(raw, 6)), 'rubber');
    });
    return new THREE.Vector3(cx, cy, cz);
  }

  return { build: build };
})();
