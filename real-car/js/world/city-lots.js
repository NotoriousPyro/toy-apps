/* Real Car — js/world/city-lots.js: the town's blocks cut into street-facing
 * plots. The houses already on the map get a plot each, the empty frontage
 * is filled with more, and every new building joins RC.data.placements, so
 * the world gives it what it gives any other house. Same data in, same
 * plots out: saves and LAN machines agree. Loads after the map's data and
 * models/buildings.js, before the world is built.
 *
 * RC.cityLots.parcels = [{ id, built, district, model, kind, x, z,
 *   rotationY, footprint, bounds, frontage, path, side, drive, yard, pool,
 *   toWorld(lx, lz) }]
 *   A plot's own frame has its origin at the middle of the building and +z
 *   towards the street. footprint, path, side, drive, yard and pool (null
 *   where there is no room) are rectangles { x0, x1, z0, z1 } in that frame;
 *   bounds is the whole plot in the world's x and z, frontage its edge on
 *   the pavement. id is the building's "x,z", as homes.js knows it.
 * RC.cityLots.rundown = the same shape, district 'rundown', model and kind
 *   null: empty ground kept for a run-down suburb, fronting the country
 *   roads at z = 100, z = 300 and x = 100. RC.cityLots.suburb is that area. */
window.RC = window.RC || {};
RC.cityLots = (function () {
  'use strict';

  /* the streets run every 100 m; z = -300 and x = -300 are the wider ones */
  var LINES = [-500, -400, -300, -200, -100];
  var ARTERIAL = -300, PAVEMENT = 3;
  var CENTRE = { x: -300, z: -300, r: 125 };
  /* the businesses already there: their neighbours trade too */
  var TRADE = [[-380, -120], [-319, -150], [-182, -126]], NEAR_TRADE = 70;
  /* the shops' sizes, as models/city-frontages.js builds them by variant % 4 */
  var FRONTAGES = [[11, 10], [12, 10], [13, 11], [14, 11]];
  var NARROW = [8.4, 9];            /* variant 12 on: fits a tight corner */
  var DRIVE = 3.4;

  /* kept as they are: the park, the hospital and its forecourt, and the
     ground the other places and their ways in stand on */
  var KEPT = [
    [-500, -400, -200, -100],             /* the park */
    [-292, -208, -394, -304],             /* hospital */
    [-170, -130, -500, -432],             /* the blue house and its drive */
    [-549, -505, -475, -425],             /* station */
    [-396, -362, -136, -104],             /* corner shop */
    [-335, -303, -166, -134],             /* cash and carry */
    [-198, -166, -142, -110]              /* bank */
  ];

  var HOME_SIZE = { cottage: [9.4, 8], bungalow: [11, 11], farmhouse: [12.2, 9.4], ranch: [14.6, 9] };
  var HOMES = ['cottage', 'bungalow', 'farmhouse', 'ranch'];

  function hash(n) {
    n = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d);
    n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
    return (n ^ (n >>> 13)) >>> 0;
  }

  /* the footprint buildings.house() gives a numbered variant */
  function houseSize(variant) {
    var s = String(variant), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return [10 + (h % 3) * 2, 8 + ((h >> 3) % 3) * 2];
  }

  /* outside town, facing three country roads; west of it is farmland */
  var SUBURB = { x0: -42, x1: 90, z0: 110, z1: 290 };

  function rundownPlots() {
    var out = [];
    function add(x, z, r, sides) {
      var lot = plot({ model: '', size: [12, 10], x: x, z: z }, r, 6, sides, 14);
      lot.model = lot.kind = null;
      lot.built = false;
      lot.district = 'rundown';
      out.push(lot);
    }
    for (var i = 0; i < 7; i++) {
      add(SUBURB.x0 + 8 + i * 18, SUBURB.z0 + 11, Math.PI, [4, 2]);
      add(SUBURB.x0 + 8 + i * 18, SUBURB.z1 - 11, 0, [2, 4]);
    }
    for (var j = 0; j < 6; j++) add(SUBURB.x1 - 11, 154 + j * 18, Math.PI / 2, [4, 2]);
    return out;
  }

  function sizeOf(p) {
    if (p.size) return p.size;
    if (p.model === 'buildings.home') return HOME_SIZE[p.variant] || HOME_SIZE.cottage;
    if (p.model === 'buildings.shop') return [10, 12];   /* its door is on a side */
    if (p.model === 'buildings.frontage') return p.variant < 12 ? FRONTAGES[p.variant % 4] : NARROW;
    return houseSize(p.variant);
  }

  function halfRoad(line) { return line === ARTERIAL ? 8 : 6; }

  /* A plot round a building facing r (0: +z, a quarter turn: +x), whose
     front wall is `front` m back from the pavement. */
  function plot(p, r, front, sides, rear) {
    var size = sizeOf(p), w = size[0] / 2, d = size[1] / 2;
    var door = 0;
    var plans = RC.models && RC.models.buildings && RC.models.buildings.homePlans;
    if (p.model === 'buildings.home' && plans && plans[p.variant]) door = plans[p.variant].front.x;
    var x0 = -w - sides[0], x1 = w + sides[1], z0 = -d - rear, z1 = d + front;
    var s = Math.round(Math.sin(r)), c = Math.round(Math.cos(r));
    function toWorld(lx, lz) {
      return { x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c };
    }
    var a = toWorld(x0, z0), b = toWorld(x1, z1), e = toWorld(x0, z1), f = toWorld(x1, z1);
    function rect(ax, bx, az, bz) { return { x0: ax, x1: bx, z0: az, z1: bz }; }
    return {
      id: p.x + ',' + p.z,
      model: p.model,
      kind: p.model === 'buildings.home' ? p.variant : p.model.split('.')[1],
      x: p.x, z: p.z, rotationY: r,
      footprint: rect(-w, w, -d, d),
      bounds: rect(Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.z, b.z), Math.max(a.z, b.z)),
      frontage: { x0: e.x, z0: e.z, x1: f.x, z1: f.z },
      path: rect(door - 0.8, door + 0.8, d, z1),
      side: sides[0] >= 1 ? rect(x0, -w, -d, d) : null,
      drive: sides[1] >= DRIVE ? rect(w + 0.2, x1, -d, z1) : null,
      yard: rear > 0 ? rect(x0, x1, z0, -d) : null,
      pool: rear >= 7 && x1 - x0 >= 14 ? rect(x0 + 1, x0 + 7, z0 + 1, z0 + 5) : null,
      toWorld: toWorld
    };
  }

  function overlap(a, b) {
    return a.x0 < b.x1 - 0.01 && a.x1 > b.x0 + 0.01 && a.z0 < b.z1 - 0.01 && a.z1 > b.z0 + 0.01;
  }

  /* every spot the other data names: places, missions, calls, encounters */
  function spots(data) {
    var out = [], seen = [];
    (function walk(o, depth) {
      if (!o || typeof o !== 'object' || depth > 5 || seen.indexOf(o) >= 0) return;
      seen.push(o);
      if (typeof o.x === 'number' && typeof o.z === 'number') {
        var r = Math.min(12, o.radius > 0 ? o.radius + 2 : 3);
        out.push({ x0: o.x - r, x1: o.x + r, z0: o.z - r, z1: o.z + r });
      }
      for (var k in o) walk(o[k], depth + 1);
    })({ pois: data.pois, missions: data.missions, calls: data.ambulanceCalls,
      crews: data.crewEncounters }, 0);
    return out;
  }

  /* The way from a standing house's front to its street. */
  function standing(p) {
    var r = p.rotationY || 0, s = Math.round(Math.sin(r)), c = Math.round(Math.cos(r));
    var along = s ? p.x : p.z, sign = s || c;
    var line = LINES.filter(function (l) { return (l - along) * sign > 0; })
      .sort(function (a, b) { return Math.abs(a - along) - Math.abs(b - along); })[0];
    if (line === undefined) return null;
    var front = Math.abs(line - along) - halfRoad(line) - PAVEMENT - sizeOf(p)[1] / 2;
    return front < 0 || front > 40 ? null : plot(p, r, front, [1.5, 1.5], 6);
  }

  function district(x, z) {
    return Math.hypot(x - CENTRE.x, z - CENTRE.z) < CENTRE.r ? 'centre' : 'outer';
  }

  function trades(x, z) {
    return district(x, z) === 'centre' || TRADE.some(function (t) {
      return Math.hypot(x - t[0], z - t[1]) < NEAR_TRADE;
    });
  }

  /* What goes on the next plot of a street. */
  function choose(n, trade) {
    var h = hash(n);
    if (trade) {
      /* the four forms take turns along a street, so no two neighbours match */
      return { p: { model: 'buildings.frontage', variant: (n & 3) + 4 * (h % 3) },
        front: [1.5, 2.5, 1.8, 3.2][(h >>> 6) % 4], sides: [0.15, 0.15], rear: 3.5 };
    }
    var p = h % 3 === 0 ?
      { model: 'buildings.house', variant: (h >>> 4) % 12, height: 5 + (h >>> 8) % 2 } :
      { model: 'buildings.home', variant: HOMES[(h >>> 4) % 4], paint: (h >>> 8) % 3 };
    return { p: p, front: 4 + (h >>> 12) % 5, sides: [3, DRIVE + 2], rear: 7 };
  }

  var parcels = [];

  function build() {
    var data = RC.data, list = data && data.placements;
    if (!list) return;
    var taken = KEPT.map(function (k) { return { x0: k[0], x1: k[1], z0: k[2], z1: k[3] }; })
      .concat(spots(data));
    list.forEach(function (p) {
      if (p.x < LINES[0] || p.x > LINES[4] || p.z < LINES[0] || p.z > LINES[4]) return;
      if (p.model === 'buildings.house' || p.model === 'buildings.home') {
        var lot = standing(p);
        if (!lot) return;
        lot.built = false;
        lot.district = district(p.x, p.z);
        parcels.push(lot);
        taken.push(lot.bounds);
      } else if (p.model === 'nature.tree') {
        taken.push({ x0: p.x - 3, x1: p.x + 3, z0: p.z - 3, z1: p.z + 3 });
      }
    });
    var parked = (data.parkedCars || []).map(function (c) {
      return { x0: c.x - 3, x1: c.x + 3, z0: c.z - 3, z1: c.z + 3 };
    });
    /* business corners first, before the streets' rows close them off. A
       neighbour's garden may give way to one, his house and its path not */
    var solid = taken.filter(function (b) {
      return !parcels.some(function (l) { return l.bounds === b; });
    }).concat(parked);
    parcels.forEach(function (l) {
      [l.footprint, l.path].forEach(function (r) {
        var a = l.toWorld(r.x0, r.z0), b = l.toWorld(r.x1, r.z1);
        solid.push({ x0: Math.min(a.x, b.x) - 0.5, x1: Math.max(a.x, b.x) + 0.5,
          z0: Math.min(a.z, b.z) - 0.5, z1: Math.max(a.z, b.z) + 0.5 });
      });
    });
    for (var cr = 0; cr < 4; cr++) {
      for (var cc = 0; cc < 4; cc++) {
        for (var i = 0; i < 4; i++) turnCorner(list, taken, solid, cr, cc, i & 1, i >> 1);
      }
    }
    /* each block, street by street: north, south, west, east */
    for (var row = 0; row < 4; row++) {
      for (var col = 0; col < 4; col++) {
        for (var side = 0; side < 4; side++) fill(list, taken, parked, row, col, side);
      }
    }
  }

  /* A block that faces both streets: on the north (south 0) or south side of
     the block, at its west (east 0) or east end. */
  function turnCorner(list, taken, solid, row, col, east, south) {
    var cross = LINES[col + east], street = LINES[row + south];
    var inX = east ? -1 : 1, inZ = south ? -1 : 1;
    var ex = cross + inX * (halfRoad(cross) + PAVEMENT), ez = street + inZ * (halfRoad(street) + PAVEMENT);
    if (!trades(ex + inX * 7, ez + inZ * 7)) return;
    var r = south ? 0 : Math.PI, h = hash(row * 64 + col * 16 + east * 4 + south);
    for (var k = 0; k < 8; k++) {
      /* the full size if it fits, else the narrow one */
      var p = { model: 'buildings.frontage', variant: ((h + k) & 3) + (k < 4 ? 4 * ((h >>> 2) % 3) : 12) };
      var size = sizeOf(p), front = 1.5 + (h >>> 5) % 2 * 0.5;
      p.x = Math.round((ex + inX * (1.2 + size[0] / 2)) * 10) / 10;
      p.z = Math.round((ez + inZ * (front + size[1] / 2)) * 10) / 10;
      var lot = plot(p, r, front, [0.15, 0.15], 1);
      if (solid.some(function (b) { return overlap(lot.bounds, b); })) continue;
      p.rotationY = r;
      p.corner = -inX * Math.round(Math.cos(r));
      p.apron = front;
      lot.built = true;
      lot.district = district(p.x, p.z);
      parcels.push(lot);
      taken.push(lot.bounds);
      solid.push(lot.bounds);
      list.push(p);
      return;
    }
  }

  function fill(list, taken, parked, row, col, side) {
    var alongX = side < 2;
    var r = [Math.PI, 0, -Math.PI / 2, Math.PI / 2][side];
    var street = alongX ? LINES[row + side] : LINES[col + side - 2];
    var first = alongX ? LINES[col] : LINES[row], last = first + 100;
    var t = first + halfRoad(first) + PAVEMENT, end = last - halfRoad(last) - PAVEMENT;
    var inward = side === 0 || side === 2 ? 1 : -1;
    var edge = street + inward * (halfRoad(street) + PAVEMENT);
    var n = (row * 4 + col) * 256 + side * 64, k = 0;
    while (t < end - 8) {
      var mid = { x: alongX ? t + 10 : edge, z: alongX ? edge : t + 10 };
      var where = district(mid.x, mid.z);
      var pick = choose(n + k, trades(mid.x, mid.z));
      var shop = pick.p.model === 'buildings.frontage';
      var p = pick.p, size, width, lot, clear = false;
      /* a business too wide for the gap is built narrow */
      for (var slim = 0; slim < (shop ? 2 : 1) && !clear; slim++) {
        if (slim) p.variant = p.variant % 4 + 12;
        size = sizeOf(p);
        width = size[0] + pick.sides[0] + pick.sides[1];
        /* +x of a plot runs this way along its street */
        var turn = alongX ? Math.round(Math.cos(r)) : -Math.round(Math.sin(r));
        var along = t + size[0] / 2 + pick.sides[turn > 0 ? 0 : 1];
        var back = edge + inward * (pick.front + size[1] / 2);
        p.x = Math.round((alongX ? along : back) * 10) / 10;
        p.z = Math.round((alongX ? back : along) * 10) / 10;
        lot = plot(p, r, pick.front, pick.sides, pick.rear);
        /* rounding may move it a hair past the pavement */
        clear = t + width <= end + 0.1 &&
          !taken.concat(shop ? parked : []).some(function (b) { return overlap(lot.bounds, b); });
      }
      if (!clear) {
        t += 3;
        continue;
      }
      p.rotationY = p.model === 'buildings.shop' ? r + Math.PI / 2 : r;
      lot.built = true;
      lot.district = where;
      parcels.push(lot);
      taken.push(lot.bounds);
      if (shop) {
        p.corner = 0;
        p.apron = pick.front;
      }
      list.push(p);
      t += width + 0.2;
      k++;
    }
  }

  build();
  return { parcels: parcels, rundown: rundownPlots(), suburb: SUBURB,
    /* where places, missions and people stand, which nothing may be put on */
    spots: function () { return RC.data ? spots(RC.data) : []; } };
})();
