/* The bond and material of a residential wall, shared by fracture, breach
 * and the room side. Rows stay globally ordered for support; course and
 * storey say where the same bond starts again on the next floor. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.wallCourses = (function () {
  'use strict';

  var layouts = new Map(), depth = 0.14, GROUND_COURSES = 1.65;
  var HOME_TIMBER = { cottage: 1, bungalow: 1, farmhouse: 1 };

  function timber(body, fallback) {
    var data = body.userData || {}, finish = data.wallFinish;
    if (finish) return finish === 'lap' || finish === 'batten';
    if (data.construction) return data.construction.walls === 'timber';
    if (body.name === 'home') return !!HOME_TIMBER[data.kind];
    if (body.name === 'barn' || body.name === 'outbuilding') return true;
    return !!fallback;
  }

  /* Other buildings keep their original ground-course work. Homes and the
     residential finishes have real boards or brick courses up every floor. */
  function height(body) {
    var data = body.userData || {}, size = data.size || {};
    if (body.name !== 'home' && body.name !== 'house' && !data.wallFinish) return GROUND_COURSES;
    return size.height || (data.floorY || 0) + (data.wallHeight || 0) || GROUND_COURSES;
  }

  /* Use the same bond pattern for equal spans. Alternating courses run
     right through the corner in one direction and butt up in the other. */
  function courses(length, wall, alongX) {
    var timber = wall.timber, body = wall.body, data = body.userData;
    var batten = data.wallFinish === 'batten';
    var pitch = batten ? 1 / 3 : timber ? 1.12 : 0.25;
    var h = batten ? 0.82 : timber ? 1 / 7 : 1 / 12;
    var base = 0, top = height(body), storey = data.wallHeight || 3, per;
    if (body.name === 'house') {
      base = 0.28;
      storey = (top - base) / Math.max(1, Math.round(top / 3));
      per = timber ? 16 : 32;
      h = storey / per;
    } else per = Math.max(1, Math.round(storey / h));
    var key = [length, pitch, h, base, alongX, top, per, batten].join('/');
    if (layouts.has(key)) return layouts.get(key);
    var rows = [];
    for (var i = 0; base + i * h < top - 0.000001; i++) {
      var course = i % per, level = Math.floor(i / per);
      var thru = (course % 2 === 0) === alongX;
      var end = thru ? length : length - depth;
      var edges = [0];
      if (!thru) edges.push(depth);
      for (var u = thru ? pitch : depth + pitch / 2; u < end - pitch / 3; u += pitch) edges.push(u);
      edges.push(end);
      if (!thru) edges.push(length);
      rows.push({ y: base + i * h, top: Math.min(base + (i + 1) * h, top),
        edges: edges, thru: thru, row: i, course: course, storey: level });
    }
    layouts.set(key, rows);
    return rows;
  }

  return { timber: timber, height: height, courses: courses, depth: depth, groundCourses: GROUND_COURSES };
})();
