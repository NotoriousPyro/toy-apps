/* Real Car — satnav manoeuvre icons: a bold white arrow on a blue plate,
 * the same by day and night.
 *
 * RC.satnavIcons = {
 *   draw(ctx, manoeuvre, x, y, size)   draws the icon on a 2D canvas, x, y is
 *                its top left corner, size its side in the canvas's units
 *   show(canvas, manoeuvre, size)      fills a canvas element with it, sharp
 *                on every screen. size in CSS px. Cheap to call every frame:
 *                it draws again only when something changed. Null empties it
 *   label(manoeuvre)                   the same in words, 'Turn left'
 *   mission(ctx, x, y, count, active, picked)  a mission symbol on a map, centred on
 *                x, y: '!' or how many missions share the place, green while
 *                one of them is on, edged white while he reads about it
 * }
 *
 * A manoeuvre is one of RC.satnav.state.route.manoeuvres (or state.next), or
 * just its type: 'left', 'right', 'slight-left', 'slight-right', 'straight',
 * 'ramp-left', 'ramp-right', 'u-turn', 'arrive'. An unknown type is drawn as
 * 'straight'. 24 px is the smallest size that still reads well. */
window.RC = window.RC || {};
RC.satnavIcons = (function () {
  'use strict';

  var PLATE = '#0b4fae', EDGE = '#ffffff', ARROW = '#ffffff';
  var ROAD = '#7fb0ee';       /* the road he does not take */
  var UNIT = 64;              /* the shapes below are drawn on 64 x 64 */
  var STEM = 10;              /* width of the arrow's stem */

  var WORDS = {
    left: 'Turn left', right: 'Turn right', straight: 'Go straight on',
    'slight-left': 'Bear left', 'slight-right': 'Bear right',
    'ramp-left': 'Take the ramp on the left', 'ramp-right': 'Take the ramp on the right',
    'u-turn': 'Make a U-turn'
  };

  function typeOf(m) {
    var type = m && typeof m === 'object' ? m.type : m;
    return type === 'arrive' || WORDS.hasOwnProperty(type) ? type : 'straight';
  }

  function sideOf(m) { return (m && typeof m === 'object' && m.side) || 'ahead'; }

  function label(m) {
    var type = typeOf(m), side = sideOf(m);
    if (type !== 'arrive') return WORDS[type];
    return side === 'ahead' ? 'Arrive at your destination' : 'Your destination is on the ' + side;
  }

  function line(ctx, color, path) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    path();
    ctx.stroke();
  }

  /* The arrowhead: its base is at x, y, and it points along angle, which is
     0 for up and grows to the right. */
  function head(ctx, x, y, angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = ARROW;
    ctx.beginPath();
    ctx.moveTo(-14, 1);
    ctx.lineTo(0, -18);
    ctx.lineTo(14, 1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /* All that bend are drawn to the right; the left ones are mirrored. */
  var SHAPES = {
    straight: function (ctx) {
      line(ctx, ARROW, function () { ctx.moveTo(32, 56); ctx.lineTo(32, 26); });
      head(ctx, 32, 27, 0);
    },
    turn: function (ctx) {
      line(ctx, ARROW, function () {
        ctx.moveTo(20, 56);
        ctx.arcTo(20, 25, 40, 25, 9);
        ctx.lineTo(40, 25);
      });
      head(ctx, 39, 25, Math.PI / 2);
    },
    slight: function (ctx) {
      line(ctx, ARROW, function () {
        ctx.moveTo(23, 56);
        ctx.arcTo(23, 36, 38, 21, 8);
        ctx.lineTo(38, 21);
      });
      head(ctx, 37, 22, Math.PI / 4);
    },
    /* the road goes on, he leaves it */
    ramp: function (ctx) {
      line(ctx, ROAD, function () { ctx.moveTo(18, 56); ctx.lineTo(18, 8); });
      line(ctx, ARROW, function () {
        ctx.moveTo(18, 56);
        ctx.lineTo(18, 49);
        ctx.arcTo(18, 40, 39, 23, 8);
        ctx.lineTo(39, 23);
      });
      head(ctx, 38, 24, Math.PI / 4);
    },
    /* he drives on the right, so he turns round to the left */
    'u-turn': function (ctx) {
      line(ctx, ARROW, function () {
        ctx.moveTo(46, 56);
        ctx.lineTo(46, 24);
        ctx.arc(33, 24, 13, 0, Math.PI, true);
        ctx.lineTo(20, 37);
      });
      head(ctx, 20, 36, Math.PI);
    },
    arrive: function (ctx, side) {
      var x = side === 'ahead' ? 32 : 40;
      if (side !== 'ahead') {
        line(ctx, ROAD, function () { ctx.moveTo(15, 56); ctx.lineTo(15, 8); });
      }
      ctx.fillStyle = ARROW;
      ctx.beginPath();
      ctx.arc(x, 24, 15, Math.PI * 0.85, Math.PI * 0.15);
      ctx.lineTo(x, 56);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = PLATE;
      ctx.beginPath();
      ctx.arc(x, 24, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  function plate(ctx, inset, r) {
    var a = inset, b = UNIT - inset;
    ctx.beginPath();
    ctx.moveTo(a + r, a);
    ctx.arcTo(b, a, b, b, r);
    ctx.arcTo(b, b, a, b, r);
    ctx.arcTo(a, b, a, a, r);
    ctx.arcTo(a, a, b, a, r);
    ctx.closePath();
    ctx.fill();
  }

  function draw(ctx, m, x, y, size) {
    var type = typeOf(m), side = sideOf(m);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / UNIT, size / UNIT);
    ctx.globalAlpha = 1;
    ctx.fillStyle = EDGE;
    plate(ctx, 0, 11);
    ctx.fillStyle = PLATE;
    plate(ctx, 2.5, 8.5);
    ctx.lineWidth = STEM;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    ctx.setLineDash([]);
    if (/left$/.test(type) || (type === 'arrive' && side === 'left')) {
      ctx.translate(UNIT, 0);
      ctx.scale(-1, 1);
    }
    var shape = type === 'left' || type === 'right' ? 'turn' : type.replace(/-(left|right)$/, '');
    SHAPES[shape](ctx, side);
    ctx.restore();
  }

  function mission(ctx, x, y, count, active, picked) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, y - 13);
    ctx.lineTo(x + 13, y);
    ctx.lineTo(x, y + 13);
    ctx.lineTo(x - 13, y);
    ctx.closePath();
    ctx.fillStyle = active ? '#7ddf7d' : '#ffb84d';
    ctx.strokeStyle = picked ? '#ffffff' : '#071621';
    ctx.lineWidth = picked ? 4 : 2;
    ctx.lineJoin = 'round';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#071621';
    ctx.font = 'bold 13px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(count > 1 ? String(count) : '!', x, y + 0.5);
    ctx.restore();
  }

  function show(canvas, m, size) {
    var px = Math.round(size * Math.max(1, window.devicePixelRatio || 1));
    var key = m ? typeOf(m) + ' ' + sideOf(m) + ' ' + size + ' ' + px : '';
    if (canvas.satnavIcon === key) return;
    canvas.satnavIcon = key;
    canvas.width = canvas.height = px;      /* this empties it too */
    canvas.style.width = canvas.style.height = size + 'px';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', m ? label(m) : '');
    if (m) draw(canvas.getContext('2d'), m, 0, 0, px);
  }

  return { draw: draw, show: show, mission: mission, label: label };
})();
