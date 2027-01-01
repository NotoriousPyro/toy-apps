/* Real Car — the friends of a LAN game on the satnav: a disc each in the
 * colour of the name tag, on the rim with a point outward when off the map,
 * side by side when several are in one spot.
 *
 * RC.minimapFriends = { layout(friends, map), draw(ctx, marks) }
 *
 * friends: [{ id, letter, colour, pos: { x, z } }]
 * map: { width, height, round, r, center: { x, z }, heading,
 *        project(pos) -> { x, y } or null, taken: [{ x, y, w }] } */
window.RC = window.RC || {};
RC.minimapFriends = (function () {
  'use strict';

  var POINT = 4;               /* how far the rim marker's point sticks out */

  function layout(friends, map) {
    var r = map.r, cx = map.width / 2, cy = map.height / 2, marks = [];
    var taken = map.taken.slice();
    var rim = Math.min(cx, cy) - r - POINT - 1;

    function free(x, y) {
      return taken.every(function (t) { return Math.hypot(x - t.x, y - t.y) >= r + t.w; });
    }

    friends.forEach(function (f) {
      var p = map.project(f.pos);
      var out = !p || (map.round ? Math.hypot(p.x - cx, p.y - cy) > rim :
        p.x < r || p.y < r || p.x > map.width - r || p.y > map.height - r);
      var angle = null, x, y, i, step, a;
      if (!out) {
        x = p.x;
        y = p.y;
        /* beside the spot, in rings, until it covers nobody */
        for (i = 0; !free(x, y) && i < 64; i++) {
          a = (i % 8) * Math.PI / 4;
          step = (2 * r + 1) * (1 + Math.floor(i / 8));
          x = p.x + Math.cos(a) * step;
          y = p.y + Math.sin(a) * step;
        }
      } else if (map.round) {
        /* by the bearing on the ground: behind the camera has no picture */
        var bearing = Math.atan2(f.pos.z - map.center.z, f.pos.x - map.center.x) + map.heading;
        /* along the rim, and when that is full, a circle further in */
        for (var ring = rim, found = false; !found && ring > r; ring -= 2 * r + 1) {
          var places = Math.max(1, Math.floor(2 * Math.PI * ring / (2 * r + 1)));
          for (i = 0; !found && i < places; i++) {
            /* 0, one to the right, one to the left, two... */
            angle = bearing + Math.ceil(i / 2) * (i % 2 ? 1 : -1) * (2 * r + 1) / ring;
            x = cx + Math.cos(angle) * ring;
            y = cy + Math.sin(angle) * ring;
            found = free(x, y);
          }
        }
      } else {
        var dx = p ? p.x - cx : 0, dy = p ? p.y - cy : 1;
        var k = Math.min((cx - r - POINT) / Math.abs(dx || 1e-6), (cy - r - POINT) / Math.abs(dy || 1e-6));
        x = cx + dx * k;
        y = cy + dy * k;
        angle = Math.atan2(dy, dx);
        var alongX = cy - Math.abs(y - cy) < r + POINT + 1;
        var x0 = x, y0 = y;
        for (i = 1; !free(x, y) && i < 16; i++) {
          step = Math.ceil(i / 2) * (i % 2 ? 1 : -1) * (2 * r + 1);
          if (alongX) x = x0 + step;
          else y = y0 + step;
        }
      }
      taken.push({ x: x, y: y, w: r });
      marks.push({ id: f.id, letter: f.letter, colour: f.colour, x: x, y: y, r: r, angle: angle });
    });
    return marks;
  }

  function draw(ctx, marks) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    marks.forEach(function (m) {
      ctx.fillStyle = m.colour;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      if (m.angle !== null) {
        ctx.beginPath();
        ctx.moveTo(m.x + Math.cos(m.angle) * (m.r + POINT), m.y + Math.sin(m.angle) * (m.r + POINT));
        ctx.lineTo(m.x + Math.cos(m.angle + 0.8) * m.r, m.y + Math.sin(m.angle + 0.8) * m.r);
        ctx.lineTo(m.x + Math.cos(m.angle - 0.8) * m.r, m.y + Math.sin(m.angle - 0.8) * m.r);
        ctx.closePath();
        ctx.stroke();
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold ' + Math.round(m.r * 1.5) + 'px sans-serif';
      ctx.fillText(m.letter, m.x, m.y + 0.5);
    });
    ctx.restore();
  }

  return { layout: layout, draw: draw };
})();
