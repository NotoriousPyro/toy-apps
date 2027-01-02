/* Real Car — js/models/residential-parts.js: the members a house wall is made
 * of, which of them a blow breaks and which then have nothing left to hold
 * them. No drawing: models/house-structure.js draws a member from its box.
 *
 * RC.models.residentialParts.register(plan) -> structure
 *   plan  { outline: [[x, z]], floor, storey: m from floor to floor, top: the
 *         eaves, timber: frame and boards, else brick, windows: [[x, z, w, h,
 *         sill]] of one floor, repeated on each, levels: such a list for each
 *         floor from the ground up, where they differ, door: { x, z, w, h } or
 *         none }
 *         Any house, wing or extension with straight walls along x or z.
 * structure { members, byId }; a member is
 *   id       'f<side>/s<floor>/<kind><n>'
 *   kind     'sill' | 'stud' | 'head' | 'lintel' | 'board' | 'course'
 *   box      [x0, x1, y0, y1, z0, z1] in the building's frame
 *   on       ids it rests on; by  ids that only hold it from beside or above
 *   anchored stands on the foundation;  harm  J taken;  gone  broken off
 * .strike(structure, box, joules, struck) -> { broke: [member], fell: [member] }
 *         the members reaching into box take the blow; broke are those it
 *         was too much for, fell those left without support. struck, when
 *         given, is a Set shared by the boxes of one blow: a member in it is
 *         passed over, and those reached are added */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.residentialParts = (function () {
  'use strict';

  var SPACING = 0.41;               /* m from stud to stud */
  var STUD = 0.06, DEEP = 0.12;     /* m, a stud's face and depth */
  var SET_IN = 0.14;                /* m from the face of the wall to the studs */
  var LENGTH = 0.75;                /* m, about what a stud breaks into */
  var SILL = 0.06, HEAD = 0.14;     /* m, the plates under and over the studs */
  var LINTEL = 0.14;                /* m deep over an opening */
  var BOARD = 0.14, THIN = 0.025;   /* m, a board with its lap, and its depth */
  var COURSE = 0.225, UNIT = 0.45;  /* m, three courses of brick, in lengths */
  var LEAF = 0.2, FACE = 0.02;      /* m, brickwork's depth; set back of skin */
  var ON = 0.6;                     /* m, an opening lies on its wall's line */
  var REACH = 3;                    /* members a joint carries past a support */

  /* J to break one; a light strike gets through boards and only harms the rest */
  var HOLDS = { board: 20000, stud: 150000, course: 150000, sill: 220000, head: 220000, lintel: 250000 };

  function sides(outline) {
    return outline.map(function (a, i) {
      var b = outline[(i + 1) % outline.length], alongX = a[1] === b[1], k = alongX ? 0 : 1;
      return { alongX: alongX, from: Math.min(a[k], b[k]), to: Math.max(a[k], b[k]), plane: a[1 - k],
        out: Math.sign(b[k] - a[k]) * (alongX ? 1 : -1) };
    });
  }

  /* the openings of this side on the floor whose floor is at y */
  function openings(plan, side, y, level) {
    var list = (plan.levels && plan.levels[level] || plan.windows || []).map(function (w) {
      return { x: w[0], z: w[1], w: w[2], y0: y + w[4], y1: y + w[4] + w[3] };
    });
    var door = plan.door;
    if (!level && door) list.push({ x: door.x, z: door.z, w: door.w, y0: y, y1: y + door.h });
    return list.filter(function (o) {
      var u = side.alongX ? o.x : o.z;
      return Math.abs((side.alongX ? o.z : o.x) - side.plane) < ON && u > side.from && u < side.to;
    }).map(function (o) {
      var u = side.alongX ? o.x : o.z;
      return { u0: u - o.w / 2, u1: u + o.w / 2, y0: o.y0, y1: o.y1 };
    });
  }

  /* [from, to] less the spans of `holes` */
  function clear(from, to, holes) {
    var spans = [[from, to]];
    holes.forEach(function (h) {
      var rest = [];
      spans.forEach(function (s) {
        if (h[0] > s[0]) rest.push([s[0], Math.min(s[1], h[0])]);
        if (h[1] < s[1]) rest.push([Math.max(s[0], h[1]), s[1]]);
      });
      spans = rest;
    });
    return spans.filter(function (s) { return s[1] - s[0] > 0.01; });
  }

  function overlap(a0, a1, b0, b1) { return a0 < b1 - 0.001 && a1 > b0 + 0.001; }

  /* One floor of one side. `add` makes a member from u along the wall, y and
     the depth in from its face; `under` are the heads of the floor below. */
  function frame(add, side, holes, y0, y1, under) {
    var studs = [], bays = [], heads = [], lintels = [];
    var inset = SET_IN;
    for (var at = side.from; at < side.to - 0.01; at += SPACING) {
      bays.push([at, Math.min(side.to, at + SPACING)]);
    }
    var across = function (y) {
      return holes.filter(function (h) { return overlap(y, y + 0.001, h.y0, h.y1); })
        .map(function (h) { return [h.u0, h.u1]; });
    };
    var sills = [];
    bays.forEach(function (b) {
      clear(b[0], b[1], across(y0 + SILL / 2)).forEach(function (s) {
        var sill = add('sill', s[0], s[1], y0, y0 + SILL, inset, DEEP);
        if (!under) sill.anchored = true;
        else under.forEach(function (h) { if (overlap(s[0], s[1], h.u0, h.u1)) sill.on.push(h.id); });
        sills.push(sill);
      });
    });
    holes.forEach(function (h) {
      var top = Math.min(h.y1 + LINTEL, y1 - HEAD);
      if (top - h.y1 < 0.01) return;
      lintels.push(add('lintel', h.u0 - STUD, h.u1 + STUD, h.y1, top, inset, DEEP));
    });

    /* at even spacing, at both ends and beside each opening */
    var places = [side.from + STUD / 2, side.to - STUD / 2];
    holes.forEach(function (h) { places.push(h.u0 - STUD / 2, h.u1 + STUD / 2); });
    for (var u = Math.ceil(side.from / SPACING) * SPACING; u < side.to; u += SPACING) {
      if (places.every(function (p) { return Math.abs(p - u) > STUD * 2; })) places.push(u);
    }
    places.sort(function (a, b) { return a - b; }).forEach(function (u) {
      var u0 = u - STUD / 2, u1 = u + STUD / 2;
      var cut = holes.filter(function (h) { return u > h.u0 && u < h.u1; })
        .map(function (h) { return [h.y0, h.y1 + LINTEL]; });
      /* jack studs stop under the lintel they carry */
      lintels.forEach(function (l) {
        if (overlap(u0, u1, l.u0, l.u1)) cut.push([l.y0, l.y1]);
      });
      clear(y0 + SILL, y1 - HEAD, cut).forEach(function (s) {
        var pieces = Math.max(1, Math.round((s[1] - s[0]) / LENGTH)), long = (s[1] - s[0]) / pieces, below = null;
        for (var n = 0; n < pieces; n++) {
          var stud = add('stud', u0, u1, s[0] + n * long, s[0] + (n + 1) * long, inset, DEEP);
          if (below) { stud.on.push(below.id); below.by.push(stud.id); }
          else {
            sills.concat(lintels).forEach(function (p) {
              if (overlap(u0, u1, p.u0, p.u1) && Math.abs(p.y1 - s[0]) < 0.01) stud.on.push(p.id);
            });
          }
          below = stud;
          studs.push(stud);
        }
      });
    });
    lintels.forEach(function (l) {
      studs.forEach(function (s) {
        if (Math.abs(s.y1 - l.y0) < 0.01 && overlap(s.u0, s.u1, l.u0, l.u1)) l.on.push(s.id);
      });
    });

    bays.forEach(function (b) {
      var head = add('head', b[0], b[1], y1 - HEAD, y1, inset, DEEP);
      if (heads.length) {
        head.by.push(heads[heads.length - 1].id);
        heads[heads.length - 1].by.push(head.id);
      }
      studs.forEach(function (s) {
        if (Math.abs(s.y1 - head.y0) > 0.01 || !overlap(s.u0, s.u1, b[0], b[1])) return;
        head.on.push(s.id);
        s.by.push(head.id);
      });
      heads.push(head);
    });

    /* boards are nailed to whatever timber is behind them */
    var nailed = studs.concat(sills, heads, lintels);
    for (var y = y0; y < y1 - 0.01; y += BOARD) {
      var high = Math.min(y1, y + BOARD);
      bays.forEach(function (b) {
        clear(b[0], b[1], across((y + high) / 2)).forEach(function (s) {
          var board = add('board', s[0], s[1], y, high, FACE, THIN);  /* behind the painted face */
          nailed.forEach(function (p) {
            if (overlap(p.u0, p.u1, s[0], s[1]) && overlap(p.y0, p.y1, y, high)) board.by.push(p.id);
          });
        });
      });
    }
    return heads;
  }

  /* Courses of brick on one floor, each bonded over two of the one below. */
  function courses(add, side, holes, y0, y1, under) {
    var below = under;
    for (var y = y0, row = 0; y < y1 - 0.01; y += COURSE, row++) {
      var high = Math.min(y1, y + COURSE), made = [], last = null;
      /* the row an opening closes under is where its lintel lies */
      var closing = holes.filter(function (h) { return h.y1 > y - 0.01 && h.y1 < high - 0.01; });
      var cut = holes.filter(function (h) { return overlap(y, high, h.y0, h.y1); })
        .map(function (h) { return [h.u0, h.u1]; })
        .concat(closing.map(function (h) { return [h.u0 - UNIT / 3, h.u1 + UNIT / 3]; }));
      for (var at = side.from - (row % 2) * UNIT / 2; at < side.to - 0.01; at += UNIT) {
        clear(Math.max(side.from, at), Math.min(side.to, at + UNIT), cut).forEach(function (s) {
          var unit = add('course', s[0], s[1], y, high, FACE, LEAF);
          if (!below) unit.anchored = true;
          else {
            below.forEach(function (b) {
              if (overlap(s[0], s[1], b.u0, b.u1) && Math.abs(b.y1 - y) < 0.01) unit.on.push(b.id);
            });
          }
          if (last && Math.abs(last.u1 - s[0]) < 0.01) { unit.by.push(last.id); last.by.push(unit.id); }
          made.push(unit);
          last = unit;
        });
      }
      closing.forEach(function (h) {
        var lintel = add('lintel', h.u0 - UNIT / 3, h.u1 + UNIT / 3, h.y1, high, FACE, LEAF);
        (below || []).concat(made).forEach(function (m) {
          if (overlap(m.u0, m.u1, lintel.u0, lintel.u1) && m.y0 < h.y1 - 0.01) lintel.on.push(m.id);
        });
        made.push(lintel);
      });
      below = made;
    }
    return below;
  }

  function register(plan) {
    var members = [], byId = {};
    sides(plan.outline).forEach(function (side, i) {
      var under = null;
      for (var s = 0, y = plan.floor; y < plan.top - 0.5; s++, y += plan.storey) {
        var count = {};
        var add = function (kind, u0, u1, y0, y1, inset, deep) {
          var near = side.plane - side.out * inset, far = near - side.out * deep;
          var d0 = Math.min(near, far), d1 = Math.max(near, far);
          var m = { id: 'f' + i + '/s' + s + '/' + kind + (count[kind] = (count[kind] || 0) + 1), kind: kind,
            box: side.alongX ? [u0, u1, y0, y1, d0, d1] : [d0, d1, y0, y1, u0, u1],
            u0: u0, u1: u1, y0: y0, y1: y1, on: [], by: [], anchored: false, harm: 0, gone: false };
          members.push(m);
          byId[m.id] = m;
          return m;
        };
        var high = Math.min(plan.top, y + plan.storey);
        under = (plan.timber ? frame : courses)(add, side, openings(plan, side, y, s), y, high, under);
      }
    });
    return { members: members, byId: byId };
  }

  /* The ids still held: what rests on a held member is as well held as it is,
     and each joint from beside or above is one step further from a support,
     of which there are only so many. */
  function held(structure) {
    var holding = {};    /* id -> [[id it holds, steps that costs]] */
    var steps = {}, rings = [[]];
    structure.members.forEach(function (m) {
      if (m.gone) return;
      if (m.anchored) { steps[m.id] = 0; rings[0].push(m.id); }
      m.on.forEach(function (id) { (holding[id] || (holding[id] = [])).push([m.id, 0]); });
      m.by.forEach(function (id) { (holding[id] || (holding[id] = [])).push([m.id, 1]); });
    });
    for (var ring = 0; ring <= REACH; ring++) {
      var queue = rings[ring] || [];
      for (var n = 0; n < queue.length; n++) {
        var id = queue[n];
        if (steps[id] !== ring) continue;
        (holding[id] || []).forEach(function (link) {
          var next = ring + link[1];
          if (next > REACH || structure.byId[link[0]].gone || steps[link[0]] <= next) return;
          steps[link[0]] = next;
          if (next === ring) queue.push(link[0]);
          else (rings[next] || (rings[next] = [])).push(link[0]);
        });
      }
    }
    return steps;
  }

  function strike(structure, box, joules, struck) {
    var broke = [];
    structure.members.forEach(function (m) {
      var b = m.box;
      if (m.gone || !overlap(b[0], b[1], box[0], box[1]) || !overlap(b[2], b[3], box[2], box[3]) ||
          !overlap(b[4], b[5], box[4], box[5])) return;
      if (struck) {
        if (struck.has(m.id)) return;
        struck.add(m.id);
      }
      m.harm += joules;
      if (m.harm < HOLDS[m.kind]) return;
      m.gone = true;
      broke.push(m);
    });
    var steps = held(structure), fell = [];
    structure.members.forEach(function (m) {
      if (m.gone || steps[m.id] !== undefined) return;
      m.gone = true;
      fell.push(m);
    });
    return { broke: broke, fell: fell };
  }

  return { register: register, strike: strike };
})();
