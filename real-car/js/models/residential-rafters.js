/* Real Car — js/models/residential-rafters.js: the pitched roof of a house as
 * the rafter sections it is built in, and which of them still have a wall to
 * rest on. Each eaves wall is cut into strips along it; a strip's section is
 * read off the drawn roof by walking inward from the wall to the top of the
 * slope, so offset ridges, L plans, hips and dormers are covered as drawn.
 *
 * RC.models.residentialRafters.register(plan) -> [section]
 *   plan  { outline: [[x, z]], eaves: y of the wall top, high: the roof's
 *         highest surface (chimneys excluded), heightAt: (x, z) -> the drawn
 *         roof's height or null }
 *   section { id, wall: { axis, at, out, from, to } the eaves wall it bears
 *         on, ends: [{ axis, at }] the walls under the ridge ends, eaves,
 *         high, ridgeAt, box: [x0, x1, z0, z1] footprint, parts: [{ id, kind:
 *         'rafter' | 'ridge' | 'board', box, tilt, axis }], gone }
 * .bears(structure, section)  whether its eaves wall and ridge ends still
 *   carry it, as models/residential-parts.js has them
 * .fallen(sections, structure)  the sections that lost their support, marked
 *   gone */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.residentialRafters = (function () {
  'use strict';

  var STRIP = 1.2;                  /* m of roof that gives way together */
  var RAFTER = 0.6;                 /* m between rafters */
  var NEAR = 0.4;                   /* m, a wall's members stand this near its line */
  var BOARD = 0.14;                 /* m, roof boarding and its depth */
  var STEP = 0.25;                  /* m, how finely a slope is walked inward */
  var OVER = 0.8;                   /* m, the eaves overhang a notch must take */

  function register(plan) {
    var outline = plan.outline, heightAt = plan.heightAt;
    var xs = outline.map(function (p) { return p[0]; }),
        zs = outline.map(function (p) { return p[1]; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs),
        z0 = Math.min.apply(null, zs), z1 = Math.max.apply(null, zs);
    var cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    var reach = Math.max(x1 - x0, z1 - z0) + 1;
    var cap = (plan.high || Infinity) + 0.05;   /* chimneys are not ridge */
    /* outward is read off the winding, not the middle: an L plan has walls
       whose outward side the bounding box gets wrong */
    var area2 = 0;
    outline.forEach(function (p, i) {
      var q = outline[(i + 1) % outline.length];
      area2 += p[0] * q[1] - q[0] * p[1];
    });
    var wind = area2 < 0 ? 1 : -1;
    var sections = [];

    outline.forEach(function (a, si) {
      var b = outline[(si + 1) % outline.length];
      var alongX = a[1] === b[1];       /* the wall runs along x, at a constant z */
      var axis = alongX ? 'z' : 'x';    /* the axis the wall is at */
      var at = alongX ? a[1] : a[0];
      var dx = b[0] - a[0], dz = b[1] - a[1];
      var out = alongX ? (wind * dx > 0 ? 1 : -1) : (wind * -dz > 0 ? 1 : -1);
      var u0 = alongX ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]),
          u1 = alongX ? Math.max(a[0], b[0]) : Math.max(a[1], b[1]);
      var len = u1 - u0;
      if (len < 0.6) return;
      var strips = Math.max(1, Math.round(len / STRIP)), deep = len / strips;
      /* the walls under the ridge ends: the sides across this one */
      var ends = [];
      outline.forEach(function (p, ki) {
        var q = outline[(ki + 1) % outline.length];
        if ((p[1] === q[1]) === alongX) return;   /* parallel sides carry no ridge end */
        ends.push({ axis: p[1] === q[1] ? 'z' : 'x', at: p[1] === q[1] ? p[1] : p[0] });
      });
      for (var n = 0; n < strips; n++) {
        var s0 = u0 + n * deep, s1 = s0 + deep, mid = (s0 + s1) / 2;
        /* walk from beyond the eaves overhang inward, reading the drawn slope */
        var first = null, dFirst = 0, high = -Infinity, dHigh = 0, gap = 0, d,
            near05 = null, near025 = null, low = Infinity;
        for (d = -OVER; d <= reach; d += STEP) {
          var px = alongX ? mid : at - out * d, pz = alongX ? at - out * d : mid;
          var h = heightAt(px, pz);
          if (h === null || h === undefined) {
            if (first !== null && d > 0 && ++gap * STEP > 1) break;   /* the roof ended */
            continue;
          }
          gap = 0;
          if (h > cap) h = cap;
          if (d <= 1.2 && h < low) low = h;   /* the eave edge dips below the wall top */
          if (d < STEP) continue;              /* overhang: only for the notch bottom */
          if (first === null) {
            if (d > 1.2) break;         /* no roof over this strip */
            first = h; dFirst = d;
          }
          if (h > high) { high = h; dHigh = d; }
          if (near05 === null && d >= dFirst + 0.5) near05 = h;
          if (near025 === null && d >= dFirst + 0.25) near025 = h;
          /* down the far side only after a real rise, not on flat foreground */
          if (high - first >= 0.3 && h < high - 0.3 && d > dHigh) break;
        }
        if (near05 === null) near05 = high;
        if (near025 === null) near025 = near05;
        if (first === null || high - first < 0.3) continue;   /* no slope here */
        if (first > cap - 0.3) continue;                     /* a gable end, not eaves */
        /* a wall across the ridge carries no eaves: skip it when its walk
           shows no rise at the wall (a dormer further in is not eaves either) */
        var parallel = alongX === (plan.ridge === 'x');
        if (!parallel && near025 < first + 0.1) continue;
        if (low === Infinity) low = first;
        var id = 'r' + si + '/' + n;
        var ridgeAt = at - out * dHigh;   /* the ridge line's coordinate */
        var eaveC = at + out * OVER;      /* the eave edge, out over the wall */
        var span = Math.abs(ridgeAt - eaveC);
        /* the tilt that lays a board from the eave edge up to the ridge */
        var tilt = Math.atan2(high - low, span) * (alongX ? out : -out);
        var lo = Math.min(eaveC, ridgeAt), hi = Math.max(eaveC, ridgeAt);
        var box = alongX ? [s0 - 0.3, s1 + 0.3, lo, hi] : [lo, hi, s0 - 0.3, s1 + 0.3];
        var parts = [];
        for (var u = s0 + RAFTER / 2; u < s1; u += RAFTER) {
          var rb = alongX
            ? [u - 0.045, u + 0.045, Math.min(low, high), Math.max(low, high), lo, hi]
            : [lo, hi, Math.min(low, high), Math.max(low, high), u - 0.045, u + 0.045];
          parts.push({ id: id + '/rafter' + parts.length, kind: 'rafter', box: rb,
            tilt: tilt, axis: alongX ? 'x' : 'z' });
        }
        parts.push({ id: id + '/ridge', kind: 'ridge',
          box: alongX ? [s0, s1, high - 0.12, high, ridgeAt - 0.06, ridgeAt + 0.06]
            : [ridgeAt - 0.06, ridgeAt + 0.06, high - 0.12, high, s0, s1],
          tilt: 0, axis: alongX ? 'x' : 'z' });
        parts.push({ id: id + '/boards', kind: 'board',
          box: alongX ? [s0, s1, low, high, lo, hi] : [lo, hi, low, high, s0, s1],
          tilt: tilt, axis: alongX ? 'x' : 'z', thick: BOARD });
        sections.push({ id: id, side: si, wall: { axis: axis, at: at, out: out,
          from: s0, to: s1 }, ends: ends, eaves: first, low: low, high: high,
          ridgeAt: ridgeAt, box: box, parts: parts, gone: false });
      }
    });
    return sections;
  }

  /* Wall members near a line, within a stretch of it, below a height. */
  function wallMembers(structure, axis, at, from, to, y, kinds) {
    var list = [];
    structure.members.forEach(function (m) {
      if (kinds.indexOf(m.kind) < 0) return;
      var b = m.box;
      var c = axis === 'x' ? (b[0] + b[1]) / 2 : (b[4] + b[5]) / 2;
      var u0 = axis === 'x' ? b[4] : b[0], u1 = axis === 'x' ? b[5] : b[1];
      if (Math.abs(c - at) > NEAR || u1 <= from || u0 >= to || b[2] > y + 0.1) return;
      list.push(m);
    });
    return list;
  }

  function bears(structure, section) {
    var wall = section.wall;
    /* the eaves wall carries while half its columns are whole, storey by storey */
    var groups = {};
    wallMembers(structure, wall.axis, wall.at, wall.from, wall.to, section.eaves,
      ['stud', 'course']).forEach(function (m) {
      var b = m.box;
      var key = m.id.split('/')[1] + (m.kind === 'stud' ? '' : '/' + b[2].toFixed(2));
      var column = (wall.axis === 'x' ? b[4] : b[0]).toFixed(2);
      var group = groups[key] || (groups[key] = {});
      group[column] = group[column] || m.gone;
    });
    var eaves = Object.keys(groups).every(function (key) {
      var lost = Object.keys(groups[key]).map(function (c) { return groups[key][c]; });
      return lost.length === 0 || lost.filter(Boolean).length * 2 < lost.length;
    });
    if (!eaves) return false;
    if (!section.ends.length) return true;
    /* the ridge end rests on a gable wall's head plate, under the ridge line */
    return section.ends.some(function (end) {
      var heads = structure.members.filter(function (m) {
        if (m.kind !== 'head' && m.kind !== 'lintel') return false;
        var b = m.box;
        var c = end.axis === 'x' ? (b[0] + b[1]) / 2 : (b[4] + b[5]) / 2;
        var u0 = end.axis === 'x' ? b[4] : b[0], u1 = end.axis === 'x' ? b[5] : b[1];
        return Math.abs(c - end.at) <= NEAR + 0.3 &&
          u0 < section.ridgeAt + 0.3 && u1 > section.ridgeAt - 0.3 &&
          b[2] <= section.eaves + 0.3;
      });
      return heads.length === 0 || heads.some(function (m) { return !m.gone; });
    });
  }

  function fallen(sections, structure) {
    var lost = [];
    sections.forEach(function (s) {
      if (s.gone || bears(structure, s)) return;
      s.gone = true;
      lost.push(s);
    });
    return lost;
  }

  return { register: register, bears: bears, fallen: fallen };
})();
