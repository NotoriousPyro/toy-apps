/* Real Car — js/models/fall-load.js: what of a building a falling section can
 * meet, and what its blow does there. js/building-damage.js keeps the frames
 * and what gives way; js/structural-debris.js moves the sections.
 *
 * RC.models.fallLoad = {
 *   solids(f, at, reach, stands) -> [{ f, part, at, q, half,
 *                             points }] the walls and
 *                             columns of frame f within reach of `at` that
 *                             stands(part) still holds for, as boxes
 *   site(f, game)             what js/structural-debris.js asks of a section
 *                             that came off frame f
 *   bear(solid, energy)       the blow goes into the one that was touched
 *   floor(f, point, energy, seen, stands, framed) -> true when the floor at
 *                             `point` gives way, false when it holds and its
 *                             supports take the load, null when no floor is
 *                             loaded. seen: a Set of the falling section's,
 *                             so that it loads a floor only once
 *   frames(helpers)           for the loads that no contact shows. helpers:
 *                             building-damage.js's { wallsAt(bay, level),
 *                             columnsAt(bay, level), live(wall),
 *                             upright(column), next(f, bay, side), sides,
 *                             framed(body) } -> {
 *     level(bay, from)        the storey that takes a blow from above `from`:
 *                             a floor that gave way lets it through
 *     struck(part)            true once for each actual contact: that support
 *                             has had the blow already
 *     secondary(f, bay, level, drop) -> true when the floor landing at
 *                             `level` loaded what carries it
 *     floorUnder(f)           (x, z, y) -> the height a piece comes down on
 *   }
 * }
 * Energies are in joules, as `holds` and `taken` of the frame's supports. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.fallLoad = (function () {
  'use strict';

  var EVERY = 0.6;              /* m between the points of a wall or column */
  var THICK = 0.15, SQUARE = 0.2; /* m, half a wall and half a column */
  var MOST_SHARE = 0.4;         /* of what a support holds, from one blow */
  var AT_COLUMN = 1.5;          /* m: a landing this near is on the column */
  var COLUMN_SHARE = 0.6;       /* of the load, to the column it lands on */
  var FLOOR_HOLDS = 120000;     /* J a house floor carried on four sides takes */
  var CONCRETE = 3;             /* times that: the floors of a large building */
  var NEAR_FLOOR = 0.6;         /* m above or below a floor that lands on it */

  /* a support as a box in the world: { at, q, half }, and points over it for
     what is too wide to reach in with a corner */
  function boxOf(f, part) {
    var wall = part.ax !== undefined, y = part.level * f.storey;
    var x = wall ? (part.ax + part.bx) / 2 : part.x, z = wall ? (part.az + part.bz) / 2 : part.z;
    var half = new THREE.Vector3(wall ? Math.max(THICK, Math.abs(part.bx - part.ax) / 2) : SQUARE,
      f.storey / 2, wall ? Math.max(THICK, Math.abs(part.bz - part.az) / 2) : SQUARE);
    var long = half.x > half.z ? 'x' : 'z', across = Math.max(1, Math.round(2 * half[long] / EVERY));
    var up = Math.round(f.storey / EVERY), points = [];
    for (var i = 0; i <= (wall ? across : 0); i++) {
      for (var k = 1; k <= up; k++) {
        var p = new THREE.Vector3(x, y + f.storey * k / up - 0.05, z);
        if (wall) p[long] += half[long] * (2 * i / across - 1);
        points.push(f.body.localToWorld(p));
      }
    }
    return { at: f.body.localToWorld(new THREE.Vector3(x, y + f.storey / 2, z)),
      q: f.body.getWorldQuaternion(new THREE.Quaternion()), half: half, points: points };
  }

  function solids(f, at, reach, stands) {
    var local = f.body.worldToLocal(at.clone()), found = [];
    f.walls.concat(f.columns).forEach(function (part) {
      if (!stands(part)) return;
      var wall = part.ax !== undefined;
      var dx = wall ? Math.max(0, Math.min(part.ax, part.bx) - local.x, local.x - Math.max(part.ax, part.bx)) :
        local.x - part.x;
      var dz = wall ? Math.max(0, Math.min(part.az, part.bz) - local.z, local.z - Math.max(part.az, part.bz)) :
        local.z - part.z;
      if (Math.hypot(dx, dz) > reach) return;
      /* a building does not move: worked out once */
      if (!part.box) part.box = boxOf(f, part);
      found.push(Object.assign({ f: f, part: part }, part.box));
    });
    return found;
  }

  function load(part, energy) {
    part.taken += Math.min(energy, part.holds * MOST_SHARE);
    part.contact = true;
  }

  function bear(solid, energy) { load(solid.part, energy); }

  function floor(f, point, energy, seen, stands, framed) {
    var at = f.body.worldToLocal(point.clone()), base = f.body.userData.floorY || 0;
    var level = Math.round((at.y - base) / f.rise);
    var bay = f.bays.find(function (b) { return at.x >= b.x0 && at.x <= b.x1 && at.z >= b.z0 && at.z <= b.z1; });
    if (!bay || level < 1 || level >= Math.min(bay.top, bay.smashed || bay.top) ||
        Math.abs(at.y - base - level * f.rise) > NEAR_FLOOR) return null;
    var key = f.body.uuid + '/' + bay.i + ',' + bay.j + '/' + level;
    if (seen.has(key)) return null;
    seen.add(key);
    var walls = bay.walls, below = level - 1;
    if (below) walls = bay.upper[below - 1] || {};
    var columns = (bay.columns && bay.columns[below] || []).filter(stands);
    /* a side is carried by its own wall, or through the bay beside it */
    var sides = [['x0', -1, 0], ['x1', 1, 0], ['z0', 0, -1], ['z1', 0, 1]].filter(function (side) {
      if (walls[side[0]]) return stands(walls[side[0]]);
      var other = f.grid[(bay.i + side[1]) + ',' + (bay.j + side[2])];
      return !!other && other.top > level && !(other.smashed <= level);
    }).length;
    if (energy > FLOOR_HOLDS * (framed ? CONCRETE : 1) * sides / 4) {
      bay.smashed = level;
      return true;
    }
    var under = columns.find(function (c) { return Math.hypot(at.x - c.x, at.z - c.z) < AT_COLUMN; });
    if (under) {
      load(under, energy * COLUMN_SHARE);
      energy *= 1 - COLUMN_SHARE;
    }
    var bearers = Object.keys(walls).map(function (k) { return walls[k]; }).filter(stands)
      .concat(columns.filter(function (c) { return c !== under; }));
    bearers.forEach(function (part) { load(part, energy / bearers.length); });
    return false;
  }

  /* What a falling section of frame f meets: its own building and any beside
     it, as a garage next to its house. game: { near(at, reach) -> frames,
     stands(part), framed(), weigh(f) once a frame is loaded } */
  function site(f, game) {
    return {
      around: function (b) {
        var reach = b.half.length() + 1, frames = game.near(b.at, reach);
        if (frames.indexOf(f) < 0) frames.push(f);
        return [].concat.apply([], frames.map(function (n) { return solids(n, b.at, reach, game.stands); }));
      },
      bear: function (solid, energy) {
        bear(solid, energy);
        game.weigh(solid.f);
      },
      floor: function (point, energy, seen) {
        var gave = floor(f, point, energy, seen, game.stands, game.framed());
        if (gave !== null) game.weigh(f);
        return gave === true;
      }
    };
  }

  var ESTIMATE_MOST = 55000;    /* J a landing floor passes on, at most */
  var ESTIMATE_SHARE = 0.2;     /* of what a support holds, from one landing */

  function struck(part) {
    var was = !!part.contact;
    part.contact = false;
    return was;
  }

  function frames(game) {
    function level(bay, from) {
      return Math.max(0, Math.min(from, bay.smashed || from) - 1);
    }

    function supportsAt(bay, at) {
      return Object.values(game.wallsAt(bay, at)).filter(game.live)
        .concat(game.columnsAt(bay, at).filter(game.upright));
    }

    /* Framed landmarks share most of the blow with the surviving frame; a bay
       with nothing of its own left hands it to the walls beside it. */
    function secondary(f, bay, from, drop) {
      if (!game.framed(f.body) || !bay) return false;
      var at = level(bay, from), supports = supportsAt(bay, at);
      if (!supports.length) {
        game.sides.forEach(function (side) {
          var other = game.next(f, bay, side);
          if (other) supports.push.apply(supports, Object.values(game.wallsAt(other, at)).filter(game.live));
        });
      }
      if (!supports.length) return false;       /* bare ground */
      var area = (bay.x1 - bay.x0) * (bay.z1 - bay.z0);
      var energy = Math.min(ESTIMATE_MOST, area * 135 * 9.81 * drop * drop * 0.035);
      supports.forEach(function (w) {
        if (!struck(w)) w.taken += Math.min(w.holds * ESTIMATE_SHARE, energy / supports.length);
      });
      return true;
    }

    function floorUnder(f) {
      var body = f.body, at = new THREE.Vector3();
      return function (x, z, y) {
        at.set(x, y, z);
        body.worldToLocal(at);
        var base = body.userData.floorY || 0, height = null;
        var bay = f.bays.find(function (b) { return at.x >= b.x0 && at.x <= b.x1 && at.z >= b.z0 && at.z <= b.z1; });
        var root = y - at.y;
        if (bay) {
          var top = Math.min(bay.top, bay.smashed || bay.top);
          height = root + base;
          for (var n = 1; n < top && base + n * f.rise <= at.y + 0.3; n++) height = root + base + n * f.rise;
        }
        if (height === null) height = RC.car && RC.car.groundHeight ? RC.car.groundHeight(x, z) : root;
        return height;
      };
    }

    return { level: level, struck: struck, secondary: secondary, floorUnder: floorUnder };
  }

  return { solids: solids, bear: bear, floor: floor, site: site, frames: frames };
})();
