/* Real Car — js/models/house-structure.js: how the members of a house wall
 * look, standing in a hole or lying broken: timber with its split ends, and
 * courses as the bricks they are laid of.
 *
 * RC.models.houseStructure.draw(structure, members) -> BufferGeometry in the
 *   building's frame, coloured by vertex; structure and members as
 *   models/residential-parts.js has them
 *   A member with ends a and b ([x, y]) is a strut of its colour.
 * .material() -> the one material all of it is drawn with */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.houseStructure = (function () {
  'use strict';

  var TIMBER = 0xb48a56, BRICK = 0x9c4c37;
  var SPLINTER = 0.09;              /* m, how far a broken end is torn */
  var ROWS = 3;                     /* of bricks in a course */
  var JOINT = 0.012;                /* m of mortar */
  var shared = null;

  /* the same member always splits and is shaded the same way */
  function chance(n) {
    var s = Math.sin(n * 12.9898) * 43758.5453;
    return s - Math.floor(s);
  }

  function material() {
    return shared || (shared = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  }

  /* one box, its top or bottom torn where what joined it has gone */
  function block(pieces, box, colour, seed, torn) {
    var geo = new THREE.BoxGeometry(box[1] - box[0], box[3] - box[2], box[5] - box[4]).toNonIndexed();
    geo.translate((box[0] + box[1]) / 2, (box[2] + box[3]) / 2, (box[4] + box[5]) / 2);
    var at = geo.attributes.position, shade = 0.82 + 0.3 * chance(seed);
    var tint = new THREE.Color(colour).multiplyScalar(shade), colours = [];
    for (var i = 0; i < at.count; i++) {
      var y = at.getY(i), top = y > (box[2] + box[3]) / 2;
      if (torn && torn[top ? 1 : 0]) {
        var ragged = SPLINTER * chance(seed + at.getX(i) * 31 + at.getZ(i) * 17);
        at.setY(i, y + (top ? -ragged : ragged));
      }
      colours.push(tint.r, tint.g, tint.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
    pieces.push(geo);
  }

  /* a course is laid brick by brick, the joints of one row over the next */
  function bricks(pieces, m, seed) {
    var b = m.box, alongX = b[1] - b[0] > b[5] - b[4];
    var from = alongX ? b[0] : b[4], to = alongX ? b[1] : b[5];
    var high = (b[3] - b[2]) / ROWS, long = (to - from) / 2;
    for (var row = 0; row < ROWS; row++) {
      var joints = row % 2 ? [from, from + long / 2, from + long * 1.5, to] : [from, from + long, to];
      for (var n = 0; n + 1 < joints.length; n++) {
        var u0 = joints[n] + JOINT / 2, u1 = joints[n + 1] - JOINT / 2;
        var y0 = b[2] + row * high + JOINT / 2, y1 = b[2] + (row + 1) * high - JOINT / 2;
        if (u1 <= u0 || y1 <= y0) continue;
        block(pieces, alongX ? [u0, u1, y0, y1, b[4], b[5]] : [b[0], b[1], y0, y1, u0, u1], BRICK,
          seed + row * 7 + n);
      }
    }
  }

  /* a straight member from m.a to m.b, [x, y] each, as deep as its box */
  function strut(pieces, m, seed) {
    var dx = m.b[0] - m.a[0], dy = m.b[1] - m.a[1], long = Math.hypot(dx, dy);
    block(pieces, [-long / 2, long / 2, -m.thick / 2, m.thick / 2, m.box[4], m.box[5]], m.colour, seed);
    pieces[pieces.length - 1].rotateZ(Math.atan2(dy, dx))
      .translate((m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2, 0);
  }

  function seedOf(id) {
    var n = 0;
    for (var i = 0; i < id.length; i++) n = (n * 31 + id.charCodeAt(i)) % 9973;
    return n;
  }

  function draw(structure, members) {
    var pieces = [];
    function gone(ids) { return ids.some(function (id) { return structure.byId[id].gone; }); }
    members.forEach(function (m) {
      var seed = seedOf(m.id);
      if (m.a) strut(pieces, m, seed);
      else if (m.kind === 'course') bricks(pieces, m, seed);
      /* a stud broken off, or whose neighbour was, ends in splinters */
      else block(pieces, m.box, TIMBER, seed,
        m.kind === 'stud' && [m.gone || gone(m.on), m.gone || gone(m.by)]);
    });
    var merged = new THREE.BufferGeometry();
    ['position', 'normal', 'uv', 'color'].forEach(function (name) {
      var size = name === 'uv' ? 2 : 3, values = [];
      pieces.forEach(function (p) {
        var array = p.attributes[name].array;
        for (var i = 0; i < array.length; i++) values.push(array[i]);
      });
      merged.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
    });
    pieces.forEach(function (p) { p.dispose(); });
    return merged;
  }

  return { draw: draw, material: material };
})();
