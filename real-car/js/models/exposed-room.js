/* Real Car — the rooms left open where part of a building has come down
 * (building-damage.js): floor slabs, walls with their torn thickness,
 * joists and furniture, in the building's own frame.
 *
 * RC.models.exposedRoom.create(opts) -> THREE.Mesh, or null if none is open
 *   opts.bays   [{ x0, x1, z0, z1, i, j, fallen }] all bays of the building
 *   opts.next   (bay, side) -> the bay beyond that side, if any
 *   opts.top    the eaves: the top ceiling, the same in every room
 *   opts.brick  '#..' what the walls are made of
 *   opts.boards '#..' the paint of a wall clad in boards: the break then shows
 *               board ends and splintered wood, no brick
 *   opts.base   the height of the ground floor
 *   opts.real   true where the ground floor is the house's own furnished one
 *   opts.storey the height from floor to floor, 2.7 unless given
 *   opts.laid   true where the building has real floors of its own: these
 *               lie under them, and only the top storey gets a ceiling
 *   opts.bare   floors and torn edges only: no paint, no furniture */
(function () {
  'use strict';
  window.RC = window.RC || {};
  RC.models = RC.models || {};

  var PAINT = ['#d9cdb2', '#bcc6b8', '#d3b9aa', '#c3ccd1', '#e2dccb'];
  var CLOTH = ['#8a5560', '#6d7f72', '#4b5c66', '#b08a4a'];
  var SIDES = [['x0', -1, 0], ['x1', 1, 0], ['z0', 0, -1], ['z1', 0, 1]];
  var material = null;

  function create(opts) {
    var STOREY = opts.storey || 2.7;
    var at = [], colour = [], up = [], paint = new THREE.Color(), seed = 1;
    function random() { seed = seed * 16807 % 2147483647; return seed / 2147483647; }
    var unit = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), v = new THREE.Vector3();
    var m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    var outside = null;        /* set for paint that faces the street */
    function box(x, y, z, w, h, d, css, shade, rx, ry, rz) {
      paint.set(css).convertSRGBToLinear().multiplyScalar(shade || 1);
      m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rx || 0, ry || 0, rz || 0)),
        new THREE.Vector3(w, h, d));
      var pos = unit.attributes.position, nor = unit.attributes.normal;
      for (var i = 0; i < pos.count; i++) {
        /* shaded here by the way the face looks: indoors no grass lights
           a ceiling green from below */
        var face = outside ? 1 :
          nor.getY(i) > 0.5 ? 1 : nor.getY(i) < -0.5 ? 0.6 : Math.abs(nor.getX(i)) > 0.5 ? 0.75 : 0.85;
        v.fromBufferAttribute(pos, i).applyMatrix4(m);
        at.push(v.x, v.y, v.z);
        colour.push(paint.r * face, paint.g * face, paint.b * face);
        /* lit as the wall it was part of, or as indoors: from above */
        if (outside) up.push(outside[0], 0, outside[1]);
        else up.push(0, 1, 0);
      }
    }

    opts.bays.forEach(function (bay) {
      if (bay.fallen) return;
      var open = SIDES.filter(function (side) {
        var other = opts.next(bay, side);
        return other && (other.fallen || other.top !== bay.top);
      });
      if (!open.length) return;
      seed = 23 + bay.i * 131 + bay.j * 1777;
      /* clear of the outer walls, right up to the break elsewhere */
      var x0 = bay.x0 + (opts.next(bay, SIDES[0]) ? 0 : 0.14), x1 = bay.x1 - (opts.next(bay, SIDES[1]) ? 0 : 0.14);
      var z0 = bay.z0 + (opts.next(bay, SIDES[2]) ? 0 : 0.14), z1 = bay.z1 - (opts.next(bay, SIDES[3]) ? 0 : 0.14);
      var cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
      var standing = bay.top == null ? Infinity : bay.top;
      for (var level = 0, y = opts.base; level < standing && y + 1.4 < opts.top; level++, y += STOREY) {
        var openAt = SIDES.filter(function (side) {
          var other = opts.next(bay, side);
          return other && (other.fallen || other.top != null && other.top <= level);
        }), isAt = {};
        openAt.forEach(function (side) { isAt[side[0]] = true; });
        var high = Math.min(STOREY - 0.22, opts.top - y), css = PAINT[(level + bay.i * 2 + bay.j) % PAINT.length];
        var own = opts.real && !level;        /* the real room is there */
        if (!own) {
          box(cx, y - 0.1, cz, w, 0.18, d, '#8d8578');
          box(cx, y + 0.005, cz, w, 0.03, d, level % 2 ? '#8b6540' : '#a27a4e');
          if (!opts.laid || y + STOREY + 1.4 >= opts.top) {
            box(cx, y + high + 0.02, cz, w, 0.04, d, '#dcd8ce', 1.5);
          }
          /* no paper left standing where the wall itself has gone */
          var lined = function (k) {
            var walls = level ? bay.upper && bay.upper[level - 1] : bay.walls;
            var wall = walls && walls[k];
            return !opts.bare && !isAt[k] && !(wall && wall.broken);
          };
          if (lined('x0')) box(x0 + 0.03, y + high / 2, cz, 0.06, high, d, css, 0.86);
          if (lined('x1')) box(x1 - 0.03, y + high / 2, cz, 0.06, high, d, css, 0.86);
          if (lined('z0')) box(cx, y + high / 2, z0 + 0.03, w, high, 0.06, css, 0.72);
          if (lined('z1')) box(cx, y + high / 2, z1 - 0.03, w, high, 0.06, css, 0.72);
        }
        openAt.forEach(function (side) { torn(side, y, high, own); });
        if (!own && !opts.bare && openAt.length) furnish(openAt[0], y, level);
      }

      /* the break: the wall's own thickness, ragged, and what carried it */
      function torn(side, y, high, own) {
        var alongZ = side[1] !== 0, line = bay[side[0]], out = side[1] + side[2];
        var from = alongZ ? z0 : x0, to = alongZ ? z1 : x1;
        function piece(a, py, deep, long, tall, thick, shade, tilt) {
          var off = line - out * (deep / 2 - 0.06);
          box(alongZ ? off : a, py, alongZ ? a : off, alongZ ? deep : long, tall, alongZ ? long : deep,
            thick, shade, alongZ ? tilt : 0, 0, alongZ ? 0 : tilt);
        }
        /* the slab overhead: uneven, never a ruled line */
        for (var a = from; a < to - 0.05;) {
          var long = Math.min(to - a, 0.18 + random() * 0.45);
          piece(a + long / 2, y + high + 0.11 - random() * 0.05, 0.14 + random() * random() * 0.34, long,
            0.14 + random() * 0.12, opts.boards ? '#b48c5c' : random() < 0.6 ? '#8d8578' : opts.brick, 0.8 + random() * 0.3,
            (random() - 0.5) * 0.12);
          a += long;
        }
        /* torn joists stick out of it, some hanging */
        for (var j = from + 0.3; j < to - 0.2; j += 0.55 + random() * 0.3) {
          var hang = random() < 0.3 ? 0.5 + random() * 0.4 : (random() - 0.5) * 0.15;
          var reach = 0.25 + random() * 0.35;
          box(alongZ ? line + out * reach * 0.3 : j, y + high + 0.03 - Math.abs(Math.sin(hang)) * reach / 2,
            alongZ ? j : line + out * reach * 0.3, alongZ ? reach : 0.07, 0.12, alongZ ? 0.07 : reach,
            '#8a6a45', 0.7 + random() * 0.4, alongZ ? 0 : out * hang, 0, alongZ ? -out * hang : 0);
        }
        /* brick by brick up the two jambs, thicker low down */
        [[from, 1], [to, -1]].forEach(function (end, k) {
          /* between two real rooms the house's own doorway may be here */
          if (own && opts.next(bay, SIDES[(alongZ ? 2 : 0) + k])) return;
          /* a clad wall breaks off only at the outside of the house: within
             it, boards would be columns of siding standing in a room */
          if (opts.boards) {
            if (!opts.next(bay, SIDES[(alongZ ? 2 : 0) + k])) boards(end[0], end[1]);
            return;
          }
          for (var py = y; py < y + high; py += 0.15) {
            var wide = 0.06 + random() * random() * 0.3 * (1.3 - (py - y) / high);
            piece(end[0] + end[1] * wide / 2, py + 0.07, 0.12 + random() * 0.12, wide,
              Math.min(0.14, y + high - py), random() < 0.75 ? opts.brick : '#d8d0c0', 0.75 + random() * 0.35, 0);
          }
        });

        /* A broken timber wall in section: each painted board snapped off at
           its own length, its pale end behind the paint, long splinters, and
           the plaster lath of the room. `dir` points into the opening. */
        function boards(edge, dir) {
          function layer(a, py, inset, deep, long, tall, css, shade, tilt) {
            var off = line - out * (inset + deep / 2 - 0.06);
            box(alongZ ? off : a, py, alongZ ? a : off, alongZ ? deep : long, tall, alongZ ? long : deep,
              css, shade, alongZ ? tilt : 0, 0, alongZ ? 0 : tilt);
          }
          for (var py = y; py < y + high - 0.01; py += 0.145) {
            var tall = Math.min(0.144, y + high - py), mid = py + tall / 2;
            var board = 0.05 + random() * random() * 0.22;
            outside = alongZ ? [out, 0] : [0, out];
            layer(edge + dir * board / 2, mid, -0.012, 0.035, board, tall, opts.boards, 1, 0);
            outside = null;
            /* the wood where it snapped, and behind the paint */
            var end = 0.03 + random() * 0.05;
            layer(edge + dir * (board + end / 2), mid - tall * 0.18, -0.008, 0.028, end, tall * 0.55,
              '#d3ae78', 0.85 + random() * 0.3, dir * (random() - 0.5) * 0.3);
            layer(edge + dir * 0.045, mid, 0.025, 0.09, 0.09, tall + 0.015, '#a98256', 0.75 + random() * 0.35, 0);
            if (random() < 0.45) {
              var sliver = 0.14 + random() * 0.3;
              layer(edge + dir * (board + sliver * 0.4), mid + (random() - 0.5) * 0.08, 0.005, 0.02, sliver,
                0.012 + random() * 0.022, '#e0c08c', 0.8 + random() * 0.35, (random() - 0.5) * 0.7);
            }
            layer(edge + dir * 0.06, mid, 0.14, 0.025, 0.09 + random() * 0.1, tall, '#d8d0c0', 1, 0);
          }
        }
      }

      /* a few things against the wall furthest from the break */
      function furnish(side, y, level) {
        var alongZ = side[1] !== 0, out = side[1] + side[2];
        var deep = alongZ ? w : d, wide = alongZ ? d : w;
        /* u along the back wall, o out from it toward the break */
        function thing(u, py, o, sw, sh, sd, css, shade) {
          var back = (alongZ ? (out > 0 ? x0 : x1) : (out > 0 ? z0 : z1)) + out * (o + 0.07);
          box(alongZ ? back : cx + u, y + py + sh / 2 + 0.02, alongZ ? cz + u : back,
            alongZ ? sd : sw, sh, alongZ ? sw : sd, css, shade);
        }
        var cloth = CLOTH[(level + bay.i + bay.j * 3) % CLOTH.length], half = wide / 2;
        if (deep < 2.3 || wide < 2.4) return;
        if ((level + bay.i + bay.j) % 2) {
          /* a bedroom: the bed, its pillows, a chest with a lamp */
          var bx = -half + 0.95;
          thing(bx, 0, 1.0, 1.45, 0.3, 2.0, '#6a4a32');
          thing(bx, 0.3, 1.0, 1.38, 0.18, 1.94, '#ece8de');
          thing(bx, 0.46, 1.25, 1.42, 0.07, 1.45, cloth);
          thing(bx, 0, 0.04, 1.5, 1.0, 0.08, '#6a4a32');
          [-0.33, 0.33].forEach(function (p) { thing(bx + p, 0.48, 0.32, 0.55, 0.11, 0.36, '#f3f0e8'); });
          thing(half - 0.5, 0, 0.26, 0.8, 0.75, 0.45, '#8a6642');
          [0.18, 0.43].forEach(function (p) { thing(half - 0.5, p, 0.49, 0.7, 0.02, 0.02, '#4a3726'); });
          thing(half - 0.66, 0.75, 0.26, 0.06, 0.25, 0.06, '#b9a15a');
          thing(half - 0.66, 1.0, 0.26, 0.26, 0.2, 0.26, '#efe3c2');
        } else {
          /* a study: shelves with books, a table and a chair */
          var sx = -half + 0.6;
          [-0.45, 0.45].forEach(function (p) { thing(sx + p, 0, 0.16, 0.04, 1.8, 0.3, '#6a4a32'); });
          thing(sx, 0, 0.02, 0.9, 1.8, 0.03, '#5a3c28');
          for (var s = 0; s < 4; s++) {
            thing(sx, 0.05 + s * 0.44, 0.16, 0.88, 0.03, 0.3, '#6a4a32');
            for (var u = -0.38; u < 0.34; u += 0.09) {
              thing(sx + u, 0.08 + s * 0.44, 0.16, 0.06, 0.22 + random() * 0.1, 0.2,
                CLOTH[Math.floor(random() * 4)], 0.8 + random() * 0.5);
            }
          }
          var tx = half - 0.75;
          thing(tx, 0.72, 0.4, 1.2, 0.04, 0.65, '#a97c4e');
          [-0.55, 0.55].forEach(function (p) { thing(tx + p, 0, 0.4, 0.05, 0.72, 0.6, '#5a3c28'); });
          thing(tx, 0.42, 0.95, 0.44, 0.06, 0.44, cloth);
          thing(tx, 0, 0.95, 0.06, 0.42, 0.06, '#3a3a3a');
          thing(tx, 0.48, 1.15, 0.44, 0.45, 0.05, cloth);
          thing(tx, 0.76, 0.28, 0.5, 0.32, 0.04, '#20242a');
        }
      }
    });
    unit.dispose();
    if (!at.length) return null;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(up, 3));
    /* a little light of its own: rooms are lit off their walls, not black */
    material = material || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94,
      metalness: 0 });
    var mesh = new THREE.Mesh(geo, material);
    mesh.name = 'exposed-room';
    mesh.receiveShadow = true;
    return mesh;
  }

  RC.models.exposedRoom = { create: create };
})();
