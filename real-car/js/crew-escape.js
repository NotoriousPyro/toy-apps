/* The encounter owns activation. Only shots reaching its corner start a
 * stampede. Pedestrians finish their current escape after the crews leave. */
window.RC = window.RC || {};
RC.crewEscape = (function () {
  'use strict';

  var layout, cursor, front, lines = [];

  function activate(encounter) {
    layout = encounter;
    // Even a shot down the street must not send walkers between the crews.
    function centre(lanes) {
      var p = { x: 0, z: 0 };
      lanes.forEach(function (lane) {
        var end = lane.approach[lane.approach.length - 1];
        p.x += end.x / lanes.length;
        p.z += end.z / lanes.length;
      });
      return p;
    }
    front = layout && { from: centre(layout.herons), to: centre(layout.foxes) };
    cursor = RC.crewThreats.latest;
    lines.length = 0;
  }

  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.z - b.z);
  }

  function gap(p, shot) {
    var a = shot.from, b = shot.to, x = b.x - a.x, z = b.z - a.z;
    var t = ((p.x - a.x) * x + (p.z - a.z) * z) / (x * x + z * z || 1);
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - a.x - x * t, p.z - a.z - z * t);
  }

  // Do not cut across a firing lane to reach the pavement. A walker
  // already inside the lane must be able to move out of it.
  function safe(a, b) {
    var n = Math.ceil(distance(a, b) * 2);
    function clear(shot) {
      var limit = Math.min(1.6, gap(a, shot));
      for (var i = 1; i <= n; i++) {
        var p = { x: a.x + (b.x - a.x) * i / n, z: a.z + (b.z - a.z) * i / n };
        var d = gap(p, shot);
        if (d < limit - 0.01) return false;
        limit = Math.min(1.6, d);
      }
      return true;
    }
    return !lines.length || (clear(front) && lines.every(function (line) { return clear(line.shot); }));
  }

  function route(w, nearest) {
    var best = null, cost = Infinity;
    layout.escape.forEach(function (lane) {
      var end = lane[lane.length - 1];
      var join = nearest(end.x, end.z);
      if (!join || join.d2 > 9) return;
      // Join ahead of the walker, never rewind to the mouth of the lane.
      for (var i = 0; i < lane.length; i++) {
        var first = lane[i], length = distance(w, first);
        if (length >= cost || distance(first, layout.boundary) < distance(w, layout.boundary) - 1) continue;
        var pts = lane.slice(i).concat(join), a = w;
        if (!pts.every(function (b) {
          if (!safe(a, b) || !RC.crewCover.reachable(a, b)) return false;
          a = b;
          return true;
        })) continue;
        best = { pts: pts, seg: 0, join: join };
        cost = length;
      }
    });
    if (best) return best;
    // A vehicle may block a whole sidewalk. Leave the line of fire on
    // this side of the street and rejoin the nearest clear pavement.
    layout.escape.forEach(function (lane) {
      var a = lane[0], b = lane[1], scale = 7 / distance(a, b);
      var end = { x: w.x + (b.x - a.x) * scale, z: w.z + (b.z - a.z) * scale };
      if (distance(end, layout.boundary) < distance(w, layout.boundary) + 3 ||
          !safe(w, end) || !RC.crewCover.reachable(w, end)) return;
      var join = nearest(end.x, end.z);
      if (join && join.d2 < 9 && safe(end, join) && RC.crewCover.reachable(end, join)) {
        best = { pts: [end, join], seg: 0, join: join };
      }
    });
    return best;
  }

  function update(dt, walkers, nearest) {
    if (layout) {
      lines = lines.filter(function (line) { line.life -= dt; return line.life > 0; });
      if (cursor !== RC.crewThreats.latest) {
        RC.crewThreats.since(cursor).forEach(function (shot) {
          if (gap(layout.boundary, shot) < 14) lines.push({ shot: shot, life: 2 });
        });
        cursor = RC.crewThreats.latest;
      }
    }
    walkers.forEach(function (w) {
      if (w.down || w.officer || w.bailout || w.task || (w.balance && w.balance.owns)) return;
      var run = w.escape;
      if (!run) {
        if (!lines.length || distance(w, layout.boundary) > 19 ||
            !lines.some(function (line) { return gap(w, line.shot) < 14; })) return;
        run = route(w, nearest);
        if (!run) return;
        w.escape = run;
      }
      var next = run.pts[run.seg];
      if (!next) return;
      run.wait = !safe(w, next) || !RC.crewCover.reachable(w, next);
      if (!run.wait) return;
      if (lines.length) {
        w.escape = route(w, nearest) || run;
      } else {
        var join = nearest(w.x, w.z);
        // A walker already on the route can resume even if a lamppost
        // overlaps the extra clearance required to start a new segment.
        if (join && join.d2 < 0.01) w.escape = { pts: [], seg: 0, join: join };
        else if (join && RC.crewCover.reachable(w, join)) w.escape = { pts: [join], seg: 0, join: join };
      }
    });
  }

  return { activate: activate, stop: function () { activate(null); }, update: update };
})();
