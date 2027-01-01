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

  /* What goes on the next plot of a street. */
  function choose(n, where, corner) {
    var h = hash(n);
    if (where === 'centre') {
      if (corner && h % 2 === 0) return { p: { model: 'buildings.shop' }, front: 2.5, sides: [1, 1], rear: 3 };
      return { p: { model: 'buildings.house', variant: h % 12, height: 9 + (h >>> 8) % 2 },
        front: 1.5, sides: [0.75, 0.75], rear: 4 };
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
    /* each block, street by street: north, south, west, east */
    for (var row = 0; row < 4; row++) {
      for (var col = 0; col < 4; col++) {
        for (var side = 0; side < 4; side++) fill(list, taken, row, col, side);
      }
    }
  }

  function fill(list, taken, row, col, side) {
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
      var pick = choose(n + k, where, k === 0 || t > end - 30);
      var size = sizeOf(pick.p);
      var width = size[0] + pick.sides[0] + pick.sides[1];
      /* +x of a plot runs this way along its street */
      var turn = alongX ? Math.round(Math.cos(r)) : -Math.round(Math.sin(r));
      var along = t + size[0] / 2 + pick.sides[turn > 0 ? 0 : 1];
      var back = edge + inward * (pick.front + size[1] / 2);
      var p = pick.p;
      p.x = Math.round((alongX ? along : back) * 10) / 10;
      p.z = Math.round((alongX ? back : along) * 10) / 10;
      var lot = plot(p, r, pick.front, pick.sides, pick.rear);
      /* rounding may move it a hair past the pavement */
      if (t + width > end + 0.1 || taken.some(function (b) { return overlap(lot.bounds, b); })) {
        t += 3;
        continue;
      }
      p.rotationY = p.model === 'buildings.shop' ? r + Math.PI / 2 : r;
      lot.built = true;
      lot.district = where;
      parcels.push(lot);
      taken.push(lot.bounds);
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
