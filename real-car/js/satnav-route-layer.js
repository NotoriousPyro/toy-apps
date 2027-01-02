/* Real Car — satnav route layer: the way he is guided, drawn over a map.
 *
 * RC.satnavRoute = {
 *   draw(ctx, map, options)   draws once, onto any 2D canvas. Call it after
 *                   the roads and before the player's marker. Returns true
 *                   when there was a route to draw
 *   drawAll(ctx, map, own)   both routes being driven: the mission's in
 *                   violet and his own in blue over it. Where they share
 *                   a street the violet shows as dashes on the blue. own:
 *                   options for a preview in place of his own route, false
 *                   for none of it
 * }
 *
 * map = { project({ x, z }) -> { x, y }, width, height }, in CSS pixels, as
 * RC.satnavMap has it. A map in perspective returns null for a place behind
 * its camera: the line then ends where the view ends.
 *
 * options, all of them optional. Without a route it draws RC.satnav.state:
 *   route       a route of RC.satnav.route(), for a preview
 *   target      { x, z }, where that route leads
 *   progress    m already driven along it, 0
 *   player      { x, z }: signs keep clear of his marker, and a dashed line
 *               joins him to the route when he stands beside the road.
 *               false = he is not on this map. Else where
 *               he is, on foot or in what carries him
 *   width       px of the blue line; chosen from the map's size without it
 *   state       a route's live state to draw instead of RC.satnav.state
 *   color       of the way to go, blue without it
 *   signs       false: no arrows, turns or arrival pin, as for a route whose
 *               instructions are not the ones shown
 *   pin         false: no arrival pin, where the place has a marker already
 *   dashes      true: only the way to go, dashed, over what is drawn
 *
 * Blue in white is the way still to go, with arrows along it, a dot on each
 * turn that is left and a white arrow through the next one. Thin and grey is
 * what lies behind him. A chequered pin marks where he arrives. The colours
 * do not change with the time of day: the dark rim keeps the line clear on a
 * light map, the white one on a dark map. */
window.RC = window.RC || {};
RC.satnavRoute = (function () {
  'use strict';

  var RIM = 'rgba(8, 18, 32, 0.85)', EDGE = '#ffffff', WAY = '#1769ff';
  var TRACKED = '#b388ff';   /* the tracked mission: as its diamond, unlike the yellow shop rings */
  var DRIVEN = '#8d99a6', PIN = '#d3202e', DARK = '#16202c';
  var ARROW_GAP = 64;         /* px between two arrows on the line */
  var MARKER = 16;            /* px round the player's marker without signs */
  var PIECE = 8;              /* m, how finely a line is cut at the edge of the view */
  var SLACK = 40;             /* px beyond the map that still count as on it */

  function between(a, b, t) {
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, at: a.at + (b.at - a.at) * t };
  }

  /* The part of the route from one distance to another. */
  function slice(points, from, to) {
    var out = [];
    for (var i = 1; i < points.length; i++) {
      var a = points[i - 1], b = points[i], len = b.at - a.at;
      if (b.at < from || a.at > to || len <= 0) continue;
      if (!out.length) out.push(from > a.at ? between(a, b, (from - a.at) / len) : a);
      out.push(to < b.at ? between(a, b, (to - a.at) / len) : b);
    }
    return out;
  }

  /* World points as lines on the map: more than one when a part is out of view. */
  function lines(map, points) {
    var out = [], run = null;
    function add(p) {
      var s = map.project(p);
      if (!s || !isFinite(s.x) || !isFinite(s.y)) { run = null; return false; }
      if (!run) out.push(run = []);
      run.push(s);
      return true;
    }
    var seen = points.length > 0 && add(points[0]);
    for (var i = 1; i < points.length; i++) {
      var a = points[i - 1], b = points[i], s = map.project(b);
      if (!seen || !s || !isFinite(s.x)) {
        var n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / PIECE);
        for (var k = 1; k < n; k++) add(between(a, b, k / n));
      }
      seen = add(b);
    }
    return out;
  }

  function stroke(ctx, runs, color, width, dash) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash || []);
    ctx.beginPath();
    runs.forEach(function (run) {
      run.forEach(function (p, i) { if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function onMap(map, p) {
    return p && p.x > -SLACK && p.y > -SLACK && p.x < map.width + SLACK && p.y < map.height + SLACK;
  }

  function near(p, q, d) { return !!q && Math.hypot(p.x - q.x, p.y - q.y) < d; }

  /* Small arrows along the line, at even steps on the screen. They lie on
     straight pieces only, where they fit inside the line. */
  function direction(ctx, map, runs, width, keepOff) {
    var s = width * 0.42;
    ctx.strokeStyle = EDGE;
    ctx.lineWidth = Math.max(1.5, width * 0.28);
    ctx.beginPath();
    runs.forEach(function (run) {
      var due = ARROW_GAP / 2;
      for (var i = 1; i < run.length; i++) {
        var a = run[i - 1], b = run[i], len = Math.hypot(b.x - a.x, b.y - a.y);
        if (!len) continue;
        var ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
        /* long pieces outside the map are passed over in one step */
        if (len > 4 * (map.width + map.height)) { due = ARROW_GAP / 2; continue; }
        for (; due <= len; due += ARROW_GAP) {
          var p = { x: a.x + ux * due, y: a.y + uy * due };
          if (!onMap(map, p) || due < s || len - due < s ||
              keepOff.some(function (k) { return near(p, k, k.room); })) continue;
          ctx.moveTo(p.x - ux * s - uy * s, p.y - uy * s + ux * s);
          ctx.lineTo(p.x + ux * s * 0.6, p.y + uy * s * 0.6);
          ctx.lineTo(p.x - ux * s + uy * s, p.y - uy * s - ux * s);
        }
        due -= len;
      }
    });
    ctx.stroke();
  }

  function dot(ctx, p, r) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = EDGE;
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, r * 0.45);
    ctx.strokeStyle = RIM;
    ctx.stroke();
  }

  /* The last px of a line, from its end backwards or from its start on. */
  function reach(run, px) {
    var out = [run[0]];
    for (var i = 1; i < run.length && px > 0; i++) {
      var a = run[i - 1], b = run[i], len = Math.hypot(b.x - a.x, b.y - a.y);
      if (!len) continue;
      var t = Math.min(1, px / len);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      px -= len;
    }
    return out;
  }

  /* A white arrow through the next turn, the same size at every zoom. */
  function turnArrow(ctx, map, points, at, from, width) {
    var before = lines(map, slice(points, from, at).reverse())[0];
    var after = lines(map, slice(points, at, Infinity))[0];
    if (!before || !after) return;
    var tail = reach(before, width * 2.6), tip = reach(after, width * 3);
    if (tip.length < 2) return;
    var path = tail.reverse().concat(tip.slice(1));
    var end = path[path.length - 1], back = path[path.length - 2];
    var angle = Math.atan2(end.y - back.y, end.x - back.x), s = width * 1.05;
    [[RIM, 3], [EDGE, 0]].forEach(function (coat) {
      stroke(ctx, [path], coat[0], width * 0.6 + coat[1]);
      ctx.save();
      ctx.translate(end.x, end.y);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(s * 1.2, 0);
      ctx.lineTo(-s * 0.3, -s);
      ctx.lineTo(-s * 0.3, s);
      ctx.closePath();
      if (coat[1]) { ctx.lineWidth = coat[1]; ctx.strokeStyle = coat[0]; ctx.stroke(); }
      ctx.fillStyle = coat[0];
      ctx.fill();
      ctx.restore();
    });
  }

  /* A pin with a chequered head; its point stands on the place. */
  function arrival(ctx, p, r) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.beginPath();
    ctx.arc(0, -r * 2.1, r, Math.PI * 0.84, Math.PI * 0.16);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.lineWidth = 5;
    ctx.strokeStyle = RIM;
    ctx.stroke();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = EDGE;
    ctx.stroke();
    ctx.fillStyle = PIN;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -r * 2.1, r * 0.68, 0, Math.PI * 2);
    ctx.fillStyle = EDGE;
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = DARK;
    var q = r * 0.46;
    for (var i = -2; i < 2; i++) {
      for (var k = -2; k < 2; k++) if ((i + k) % 2 === 0) ctx.fillRect(i * q, k * q - r * 2.1, q, q);
    }
    ctx.restore();
  }

  function playerPos() {
    return RC.satnavPosition.here();
  }

  function draw(ctx, map, options) {
    var o = options || {}, live = !o.route && (o.state || RC.satnav && RC.satnav.state);
    var route = o.route || (live && live.route);
    if (!route || !route.points || !route.points.length) return false;
    var target = live ? live.target : o.target;
    var done = Math.max(0, Math.min(route.length, (live ? live.progress : o.progress) || 0));
    var width = o.width || Math.max(4, Math.min(8, Math.min(map.width, map.height) / 70));
    var points = route.points, last = points[points.length - 1];
    var rest = slice(points, done, Infinity);
    var pos = o.player === false ? null : o.player || playerPos();
    var me = pos && map.project(pos);
    var here = rest[0] || last;

    ctx.save();
    if (o.dashes) {
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';
      stroke(ctx, lines(map, rest), o.color || WAY, width, [width * 1.6, width * 1.6]);
      ctx.restore();
      return true;
    }
    ctx.lineCap = ctx.lineJoin = 'round';

    var gone = lines(map, slice(points, 0, done));
    stroke(ctx, gone, RIM, width * 0.5 + 2);
    stroke(ctx, gone, DRIVEN, width * 0.5);

    /* on foot or over open ground: to the road, and from it to the door */
    var walks = [];
    var beside = pos ? Math.hypot(here.x - pos.x, here.z - pos.z) : 0;
    // Ease from the actual lane to the road centre on a close-up map.
    if (beside > 0 && beside <= 5 && rest.length > 1 && map.scale > 1) {
      var span = Math.hypot(rest[1].x - here.x, rest[1].z - here.z);
      if (span > 16) rest.splice(1, 0, between(here, rest[1], 16 / span));
      rest[0] = pos;
    }
    if (beside > 10 && !(route.blocked && done < 1)) walks.push([pos, here]);
    if (target && route.gap > 1) walks.push(route.leg || [last, target]);
    walks.forEach(function (ends) {
      var runs = lines(map, ends);
      stroke(ctx, runs, RIM, width * 0.6 + 2, [0.1, width * 1.5]);
      stroke(ctx, runs, EDGE, width * 0.6, [0.1, width * 1.5]);
    });

    var way = lines(map, rest);
    stroke(ctx, way, RIM, width + 6);
    stroke(ctx, way, EDGE, width + 3);
    stroke(ctx, way, o.color || WAY, width);
    if (o.signs === false) {
      ctx.restore();
      return true;
    }

    var keepOff = me ? [{ x: me.x, y: me.y, room: MARKER }] : [];
    var turns = (route.manoeuvres || []).filter(function (m) {
      return m.type !== 'arrive' && m.at > done;
    });
    var signs = turns.map(function (m) { return map.project(m); });
    signs.forEach(function (p, i) {
      if (p) keepOff.push({ x: p.x, y: p.y, room: i ? width * 1.5 : width * 5 });
    });
    direction(ctx, map, way, width, keepOff);
    signs.forEach(function (p, i) {
      if (i && onMap(map, p) && !near(p, me, MARKER)) dot(ctx, p, Math.max(4, width * 0.85));
    });
    if (onMap(map, signs[0]) && !near(signs[0], me, MARKER)) {
      turnArrow(ctx, map, points, turns[0].at, done, width);
    }
    var goal = map.project(target || last);
    if (o.pin !== false && onMap(map, goal)) arrival(ctx, goal, width * 1.6);
    ctx.restore();
    return true;
  }

  function drawAll(ctx, map, own) {
    var mission = RC.satnav.mission.state, guided = RC.missionGuide.guided().state;
    function look(state, more) {
      return Object.assign({ state: state, signs: state === guided }, more);
    }
    var tracked = mission.status === 'driving' && look(mission, { color: TRACKED, pin: false });
    if (tracked) draw(ctx, map, tracked);
    if (own) draw(ctx, map, own);
    else if (own !== false && RC.satnav.state.status === 'driving') draw(ctx, map, look(RC.satnav.state));
    else return;
    if (tracked) draw(ctx, map, Object.assign(tracked, { dashes: true }));
  }

  return { draw: draw, drawAll: drawAll };
})();
