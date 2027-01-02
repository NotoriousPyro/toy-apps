/* Real Car — js/models/shop-retail.js: what the bakery, chemist, bookshop,
 * grocer, hardware shop and greengrocer sell in their rooms, and what every
 * trade with a window ledge stands in its window — cafés, bistros and tea
 * rooms among them.
 *
 * Furnishes through RC.shopInteriors.dress (models/shop-interiors.js has the
 * room's shape). RC.shopRetail = { window(trade, wide, put) } stands goods in a
 * shop window: put(along, y, w, h, colour), false for a trade it does not know.
 * Load after shop-interiors.js. */
window.RC = window.RC || {};
RC.shopRetail = (function () {
  'use strict';

  var WOOD = '#8a6845', DARK = '#4d3a29', WHITE = '#e9e7df', STEEL = '#8d9499', BLACK = '#2a2d31';
  var RED = '#a83a30', BLUE = '#2f5d8a', GOLD = '#d1a43c', GREEN = '#3f7a3a', LEAF = '#79a33f';
  var ORANGE = '#d9701e', CRUST = '#b9762f', PALE = '#d9a65a';
  var round = {};

  /* one shape for all things round, and one for all things upright and round */
  function shaped(room, name, w, h, d, colour, x, y, z) {
    var m = room.put(w, h, d, colour, x, y, z);
    var base = round[name] || (round[name] = name === 'ball' ? new THREE.SphereGeometry(0.5, 6, 4) :
      new THREE.CylinderGeometry(0.5, 0.5, 1, 8));
    m.geometry.dispose();
    m.geometry = base.clone().scale(w, h, d);
    return m;
  }
  function ball(room, size, colour, x, y, z) { return shaped(room, 'ball', size, size, size, colour, x, y, z); }
  function tin(room, r, h, colour, x, y, z) { return shaped(room, 'tin', r * 2, h, r * 2, colour, x, y, z); }
  function loaf(room, len, colour, x, y, z, across) {
    shaped(room, 'ball', across ? len : 0.16, 0.12, across ? 0.16 : len, colour, x, y, z);
  }

  /* small signs, lettered in little blocks: 3 wide, 5 high, read from +z */
  var FONT = { A: '25755', B: '65656', C: '34443', D: '65556', E: '74647', F: '74644', H: '55755',
    I: '72227', L: '44447', M: '57755', N: '65555', O: '25552', P: '65644', R: '65655', S: '34216',
    T: '72222', Y: '55222', ' ': '00000' };
  function sign(room, text, x, y, z) {
    var p = 0.045, wide = (text.length * 4 - 1) * p;
    room.put(wide + 0.16, 5 * p + 0.14, 0.03, DARK, x, y, z);
    for (var i = 0; i < text.length; i++) {
      for (var row = 0; row < 5; row++) {
        for (var col = 0; col < 3; col++) {
          if (!(Number(FONT[text[i]][row]) & (4 >> col))) continue;
          room.put(p, p, 0.01, WHITE, x - wide / 2 + (i * 4 + col + 0.5) * p, y + 0.07 + (4 - row) * p, z + 0.021);
        }
      }
    }
  }
  function ticket(room, x, y, z) {
    room.put(0.13, 0.08, 0.015, WHITE, x, y, z);
    room.put(0.09, 0.015, 0.018, BLACK, x, y + 0.035, z);
  }

  /* each calls fn(i, z) along a run from a to b, a step apart */
  function run(a, b, step, fn) {
    var n = Math.max(0, Math.floor((b - a) / step));
    for (var i = 0; i < n; i++) fn(i, a + (b - a - n * step) / 2 + (i + 0.5) * step);
  }

  /* open shelving against a side wall; X(d) is d metres out from it */
  function shelves(room, X, a, b, frame, board, levels, high, stock) {
    var len = b - a, z = (a + b) / 2;
    room.put(0.05, high, len, frame, X(0.03), 0, z);
    for (var e = 0, n = Math.ceil(len / 1.4); e <= n; e++) {
      room.put(0.46, high, 0.04, frame, X(0.25), 0, a + 0.02 + e * (len - 0.04) / n);
    }
    for (var s = 0; s < levels; s++) {
      var y = 0.18 + s * (high - 0.3) / levels;
      room.put(0.44, 0.03, len, board, X(0.26), y, z);
      stock(s, y + 0.03);
    }
  }

  var SHOPS = {
    BAKERY: {
      sign: 'BREAD', counter: ['#9a6a3e', '#e6dcc6'],
      wall: function (room, X, a, b) {
        shelves(room, X, a, b, DARK, WOOD, 4, 2, function (s, y) {
          if (s === 3) run(a, b, 0.4, function (i, z) {      /* baguettes stood in baskets */
            room.put(0.3, 0.14, 0.3, PALE, X(0.27), y, z);
            [-1, 0, 1].forEach(function (k) { tin(room, 0.035, 0.42, CRUST, X(0.27 + k * 0.07), y + 0.08, z + k * 0.05); });
          });
          else run(a, b, 0.24, function (i, z) { loaf(room, 0.36, (i + s) % 3 ? CRUST : PALE, X(0.27), y, z, true); });
          ticket(room, X(0.49), y - 0.08, a + 0.4);
        });
      },
      island: function (room, x, a, b) {
        room.put(0.9, 0.72, b - a, WOOD, x, 0, (a + b) / 2, true);
        run(a, b, 0.34, function (i, z) {
          [-0.22, 0.22].forEach(function (k, j) {
            room.put(0.36, 0.07, 0.28, PALE, x + k, 0.72, z);
            [-0.09, 0.03].forEach(function (u) { ball(room, 0.11, (i + j) % 2 ? CRUST : '#c78b3e', x + k + u, 0.76, z); });
          });
        });
      },
      top: function (room, x0, x1, y, z) {                   /* the pastry case */
        room.put(x1 - x0, 0.03, 0.45, STEEL, (x0 + x1) / 2, y + 0.3, z);
        run(x0, x1, 0.2, function (i, x) {
          tin(room, 0.07, 0.07, ['#e7b9b0', '#6b3f28', PALE][i % 3], x, y, z - 0.08);
          loaf(room, 0.16, CRUST, x, y, z + 0.12, true);
          room.put(0.02, 0.3, 0.02, STEEL, x + 0.1, y, z + 0.21);
        });
      },
      back: function (room, s, x, y, z) { loaf(room, 0.25, s % 2 ? CRUST : PALE, x, y, z, true); }
    },
    CHEMIST: {
      sign: 'PHARMACY', counter: ['#e9e7df', '#2f8a5a'],
      wall: function (room, X, a, b) {
        shelves(room, X, a, b, WHITE, '#cfd6d8', 5, 2.1, function (s, y) {
          run(a, b, 0.17, function (i, z) {
            var c = [WHITE, '#3d8fae', '#e4b7c4', GREEN, '#7a4a2a'][(i >> 2) % 5 === s ? 0 : ((i >> 2) + s) % 5];
            if (s % 2) tin(room, 0.055, 0.2, c, X(0.3), y, z);
            else room.put(0.16, 0.13 + (s % 3) * 0.04, 0.12, c, X(0.3), y, z);
          });
          ticket(room, X(0.49), y - 0.07, (a + b) / 2);
        });
      },
      island: function (room, x, a, b) {
        var z = (a + b) / 2;
        room.put(0.9, 0.15, b - a, STEEL, x, 0, z, true);
        room.put(0.08, 1.25, b - a, WHITE, x, 0.15, z, true);
        [0.15, 0.55, 0.95].forEach(function (y, s) {
          [-1, 1].forEach(function (k) {
            room.put(0.34, 0.03, b - a, '#cfd6d8', x + k * 0.21, y, z);
            run(a, b, 0.2, function (i, at) {
              room.put(0.18, 0.2, 0.14, [BLUE, WHITE, '#d98aa0', GREEN][(i + s) % 4], x + k * 0.23, y + 0.03, at);
            });
          });
        });
      },
      top: function (room, x0, x1, y, z) {
        run(x0, x0 + 1, 0.16, function (i, x) { tin(room, 0.04, 0.15, i % 2 ? '#7a4a2a' : WHITE, x, y, z - 0.1); });
      },
      back: function (room, s, x, y, z) {                    /* the drawers of the dispensary */
        room.put(0.27, 0.4, 0.02, WHITE, x, y - 0.06, z - 0.02);
        room.put(0.1, 0.03, 0.02, BLACK, x, y + 0.18, z);
        ticket(room, x, y + 0.05, z);
      },
      extra: function (room) {                               /* the green cross */
        var x = (room.x0 + room.x1) / 2;
        room.put(0.14, 0.44, 0.03, '#1fa85a', x, 2.75, room.z0 + 0.05);
        room.put(0.44, 0.14, 0.03, '#1fa85a', x, 2.9, room.z0 + 0.05);
      }
    },
    BOOKS: {
      sign: 'FICTION', counter: ['#5a3f2c', '#2f5d3a'],
      wall: function (room, X, a, b) {
        shelves(room, X, a, b, DARK, DARK, 5, 2.4, function (s, y) {
          var z = a + 0.08, i = s * 7;
          while (z < b - 0.12) {
            var thick = 0.05 + (i * 5 % 4) * 0.012, h = 0.24 + (i * 3 % 5) * 0.028;
            if (i % 11 !== 10) room.put(0.2, h, thick - 0.006, [RED, BLUE, GOLD, GREEN, '#d8cfb8', '#6d3d6e'][i * 7 % 6],
              X(0.36), y, z + thick / 2);
            z += thick;
            i++;
          }
        });
      },
      island: function (room, x, a, b) {
        room.put(0.9, 0.06, b - a, WOOD, x, 0.68, (a + b) / 2, true);
        [a + 0.08, b - 0.08].forEach(function (z) { room.put(0.7, 0.68, 0.08, DARK, x, 0, z, true); });
        run(a, b, 0.32, function (i, z) {
          [-0.22, 0.22].forEach(function (k, j) {
            for (var n = 0; n <= (i * 3 + j) % 4; n++) {
              room.put(0.2 - n % 2 * 0.02, 0.045, 0.26, [RED, BLUE, GOLD, GREEN][(i + j + n) % 4], x + k, 0.74 + n * 0.045, z);
            }
          });
        });
      },
      top: function (room, x0, x1, y, z) {
        for (var n = 0; n < 4; n++) room.put(0.26, 0.05, 0.2, [BLUE, GOLD, RED, GREEN][n], x0 + 0.3, y + n * 0.05, z);
      },
      back: function (room, s, x, y, z) {
        [-0.09, -0.03, 0.03, 0.09].forEach(function (k, i) {
          room.put(0.05, 0.28 + (i + s) % 3 * 0.03, 0.08, [RED, BLUE, GOLD, GREEN][(i + s) % 4], x + k, y, z - 0.03);
        });
      }
    },
    GROCER: {
      sign: 'PAY HERE', counter: ['#7a5a3a', '#d8d2c4'],
      wall: function (room, X, a, b) {
        shelves(room, X, a, b, GREEN, WOOD, 4, 2.1, function (s, y) {
          run(a, b, s === 3 ? 0.24 : 0.16, function (i, z) {
            var c = [RED, GOLD, BLUE, LEAF, ORANGE][((i >> 2) + s) % 5];
            if (s === 3) room.put(0.12, 0.34, 0.2, c, X(0.33), y, z);          /* cereals */
            else {
              tin(room, 0.06, s === 1 ? 0.2 : 0.14, c, X(0.33), y, z);
              tin(room, 0.062, 0.05, WHITE, X(0.33), y + 0.045, z);
            }
          });
          ticket(room, X(0.49), y - 0.07, a + 0.5);
        });
      },
      island: function (room, x, a, b) {
        room.put(0.9, 0.22, b - a, WOOD, x, 0, (a + b) / 2, true);
        run(a, b, 0.48, function (i, z) {
          if (i % 2) {                                        /* crates of bottles */
            room.put(0.7, 0.3, 0.4, '#b9976c', x, 0.22, z);
            [-0.22, 0, 0.22].forEach(function (k) {
              tin(room, 0.045, 0.24, GREEN, x + k, 0.52, z - 0.08);
              tin(room, 0.045, 0.24, '#7a4a2a', x + k, 0.52, z + 0.08);
            });
          } else [-0.2, 0.2].forEach(function (k) {            /* sacks */
            shaped(room, 'tin', 0.36, 0.55, 0.36, '#c2a878', x + k, 0.22, z);
            ball(room, 0.3, k > 0 ? '#e8ddb8' : '#8a5a35', x + k, 0.66, z);
          });
        });
      },
      top: function (room, x0, x1, y, z) {
        run(x0, x0 + 1.2, 0.24, function (i, x) {             /* jars of sweets */
          tin(room, 0.08, 0.22, [RED, GOLD, LEAF, '#d98aa0', ORANGE][i % 5], x, y, z - 0.08);
          tin(room, 0.085, 0.03, STEEL, x, y + 0.22, z - 0.08);
        });
      },
      back: function (room, s, x, y, z) { tin(room, 0.08, 0.24, [RED, GOLD, BLUE][s % 3], x, y, z - 0.01); }
    },
    HARDWARE: {
      sign: 'TOOLS', counter: ['#3f4a52', '#b9976c'],
      wall: function (room, X, a, b) {
        var z = (a + b) / 2;
        room.put(0.05, 2.2, b - a, WOOD, X(0.03), 0, z);                   /* the pegboard */
        room.put(0.46, 0.5, b - a, STEEL, X(0.25), 0, z, true);
        run(a, b, 0.3, function (i, at) {
          tin(room, 0.1, 0.22, [WHITE, RED, BLUE, GREEN][i % 4], X(0.3), 0.5, at);
          tin(room, 0.102, 0.06, STEEL, X(0.3), 0.72, at);
        });
        run(a, b, 0.34, function (i, at) {
          var x = X(0.09);
          if (i % 3 === 0) {                                  /* hammers */
            room.put(0.04, 0.4, 0.04, WOOD, x, 1.15, at);
            room.put(0.08, 0.08, 0.2, BLACK, x, 1.55, at);
          } else if (i % 3 === 1) {                           /* saws */
            room.put(0.02, 0.15, 0.28, STEEL, x, 1.25, at);
            room.put(0.06, 0.18, 0.09, ORANGE, x, 1.24, at - 0.16);
          } else {                                            /* spades */
            room.put(0.04, 0.75, 0.04, WOOD, x, 1.05, at);
            room.put(0.03, 0.28, 0.2, '#55606a', x, 0.8, at);
            room.put(0.04, 0.04, 0.14, WOOD, x, 1.8, at);
          }
          shaped(room, 'tin', 0.22, 0.07, 0.22, i % 2 ? GOLD : BLACK, x, 2, at);   /* rolls of tape */
        });
      },
      island: function (room, x, a, b) {
        var z = (a + b) / 2;
        room.put(0.86, 0.9, b - a, '#55606a', x, 0, z, true);
        run(a, b, 0.24, function (i, at) {                    /* bins of nails and screws */
          [-0.22, 0.22].forEach(function (k, j) {
            room.put(0.4, 0.1, 0.21, [RED, GOLD, BLUE][(i + j) % 3], x + k, 0.9, at);
            room.put(0.32, 0.03, 0.15, STEEL, x + k, 0.99, at);
            ticket(room, x + k * 1.8, 0.84, at);
          });
        });
      },
      top: function (room, x0, x1, y, z) {
        room.put(0.4, 0.18, 0.2, RED, x0 + 0.4, y, z);
        room.put(0.24, 0.05, 0.04, BLACK, x0 + 0.4, y + 0.2, z);
      },
      back: function (room, s, x, y, z) {
        room.put(0.26, 0.2, 0.06, STEEL, x, y, z - 0.01);
        room.put(0.09, 0.03, 0.03, BLACK, x, y + 0.13, z + 0.03);
      }
    },
    GREENGROCER: {
      sign: 'FRESH', counter: ['#2f5d3a', '#b9976c'],
      wall: function (room, X, a, b) {
        var z = (a + b) / 2;
        room.put(0.06, 1.9, b - a, GREEN, X(0.03), 0, z);
        room.put(0.5, 0.5, b - a, WOOD, X(0.26), 0, z, true);
        [[0.36, 0.5], [0.16, 0.95], [0.12, 1.45]].forEach(function (step, s) {   /* stepped bins */
          room.put(s ? 0.22 : 0.3, 0.05, b - a, DARK, X(step[0]), step[1], z);
          run(a, b, 0.13, function (i, at) {
            var kind = (Math.floor(i / 4) + s * 2) % 5;
            var c = [ORANGE, RED, LEAF, GOLD, '#6d3d6e'][kind];
            ball(room, 0.12, c, X(step[0] - 0.06), step[1] + 0.05, at);
            ball(room, 0.12, c, X(step[0] + 0.06), step[1] + 0.05, at + 0.01);
            if (i % 4 === 2) ticket(room, X(step[0] + 0.15), step[1] - 0.02, at);
          });
        });
      },
      island: function (room, x, a, b) {
        room.put(0.9, 0.55, b - a, '#b9976c', x, 0, (a + b) / 2, true);
        run(a, b, 0.42, function (i, z) {
          room.put(0.86, 0.06, 0.03, DARK, x, 0.55, z + 0.2);
          [-0.28, -0.09, 0.1, 0.29].forEach(function (k, j) {
            [-0.09, 0.09].forEach(function (u) {
              ball(room, 0.18, ['#4f8a2f', '#c9b27a', RED, ORANGE][(i + (j >> 1)) % 4], x + k, 0.55, z + u);
            });
          });
        });
      },
      top: function (room, x0, x1, y, z) {                   /* the scales */
        room.put(0.3, 0.08, 0.26, WHITE, x0 + 0.4, y, z);
        tin(room, 0.14, 0.03, STEEL, x0 + 0.4, y + 0.1, z);
        run(x1 - 1, x1, 0.14, function (i, x) { ball(room, 0.13, GOLD, x, y, z + 0.1); });
      },
      back: function (room, s, x, y, z) { ball(room, 0.2, [ORANGE, LEAF, RED][s % 3], x, y, z - 0.02); }
    }
  };

  function furnish(shop, room) {
    var st = room.stairs, away = st.x0 === room.x0 ? 1 : -1;   /* +1: the stairs are on the left */
    var wide = room.x1 - room.x0, sw = room.swing;

    var long = Math.min(3.4, wide - 3.4), near = away > 0 ? st.x1 + 0.3 : st.x0 - 0.3;
    var cx = near + away * long / 2, cz = room.z0 + 1.75, x0 = cx - long / 2, x1 = cx + long / 2;
    room.put(long, 0.98, 0.6, shop.counter[0], cx, 0, cz, true);
    room.put(long + 0.08, 0.05, 0.68, shop.counter[1], cx, 0.98, cz);
    room.put(0.36, 0.06, 0.34, BLACK, x1 - 0.35, 1.03, cz);                   /* the till */
    room.put(0.3, 0.22, 0.05, BLACK, x1 - 0.35, 1.09, cz - 0.1);
    shop.top(room, x0 + 0.05, x1 - 0.6, 1.03, cz);
    room.put(long, 1.9, 0.35, DARK, cx, 0, room.z0 + 0.18, true);
    for (var s = 0; s < 3; s++) {
      room.put(long, 0.03, 0.1, WOOD, cx, 0.47 + s * 0.48, room.z0 + 0.4);
      run(x0 + 0.1, x1 - 0.1, 0.3, function (i, x) { shop.back(room, s + i, x, 0.5 + s * 0.48, room.z0 + 0.41); });
    }
    sign(room, shop.sign, cx, 2.15, room.z0 + 0.05);
    if (shop.extra) shop.extra(room);

    /* along the walls without windows */
    var edge = [room.x0 + 0.5, room.x1 - 0.5];
    [[room.x0, 1, -1], [room.x1, -1, 1]].forEach(function (w) {
      if (room.corner === w[2]) return;
      var a = (w[1] === away) ? st.z1 + 0.2 : room.z0 + 0.6;
      var b = room.z1 - 0.7;
      if (Math.min(w[0], w[0] + w[1] * 0.5) < sw.x1 && Math.max(w[0], w[0] + w[1] * 0.5) > sw.x0) b = sw.z0 - 0.1;
      if (b - a < 0.8) return;
      var X = function (d) { return w[0] + w[1] * d; };
      shop.wall(room, X, a, b);
      room.colliders.push({ x0: Math.min(w[0], X(0.52)), x1: Math.max(w[0], X(0.52)), z0: a, z1: b, top: 2 });
    });

    /* a display each side of the way in, where an aisle stays round it */
    var back = cz + 1.35, front = room.z1 - 1.5;
    if (front - back < 0.9) return;
    [[edge[0] + 0.85, room.door.x - 1.05], [room.door.x + 1.05, edge[1] - 0.85]].forEach(function (gap) {
      if (gap[1] - gap[0] >= 0.9) shop.island(room, (gap[0] + gap[1]) / 2, back, front);
    });
  }

  Object.keys(SHOPS).forEach(function (trade) {
    RC.shopInteriors.dress(trade, function (room) { furnish(SHOPS[trade], room); });
  });

  /* what stands in a window: a row of [width, height, colours, tiers], or a
     function (wide, put) that stands its own goods on the ledge */
  var SHOWN = {
    BAKERY: [0.34, 0.12, [CRUST, PALE], 3], CHEMIST: [0.14, 0.26, [WHITE, '#3d8fae', '#e4b7c4', GREEN], 2],
    BOOKS: [0.09, 0.32, [RED, BLUE, GOLD, GREEN], 1], GROCER: [0.16, 0.18, [RED, GOLD, BLUE, LEAF], 2],
    HARDWARE: [0.24, 0.26, [STEEL, RED, BLACK, GOLD], 1], GREENGROCER: [0.17, 0.15, [ORANGE, RED, LEAF, GOLD], 2]
  };
  /* cafés, bistros and tea rooms had no entry here, so their windows fell
     back to plain coloured blocks. Each stands its trade's goods on the
     ledge (its top is y 0.63), each in its own stretch of the one plane of
     glass, so nothing overlaps */
  function saucerCup(put, u, drink) {
    put(u, 0.63, 0.14, 0.015, WHITE);              /* the saucer */
    put(u, 0.645, 0.08, 0.07, WHITE);               /* the cup */
    put(u, 0.703, 0.06, 0.012, drink);              /* what is in it */
  }
  SHOWN.CAFÉ = function (wide, put) {
    var end = wide / 2 - 0.1;
    [-end, end].forEach(function (u, i) {           /* the coffee pots */
      put(u, 0.63, 0.13, 0.18, DARK);
      put(u, 0.81, 0.07, 0.03, BLACK);              /* the lid */
      put(u + (i ? -0.09 : 0.09), 0.71, 0.05, 0.05, DARK);   /* the spout */
    });
    [-wide / 4 - 0.1, -wide / 4 + 0.12, wide / 4 - 0.12, wide / 4 + 0.1].forEach(function (u) {
      saucerCup(put, u, '#6b3f28');
    });
    put(0, 0.63, 0.05, 0.2, STEEL);                 /* the cake stand */
    put(0, 0.83, 0.34, 0.02, WHITE);
    [-0.1, 0, 0.1].forEach(function (k, i) {
      put(k, 0.85, 0.08, 0.07, ['#e7b9b0', CRUST, PALE][i]);
    });
  };
  SHOWN.BISTRO = function (wide, put) {
    run(-wide / 2 + 0.15, wide / 2 - 0.15, 0.24, function (i, u) {
      if (i % 2) { put(u, 0.63, 0.05, 0.1, '#c8d4dc'); return; }   /* a glass */
      var c = [GREEN, '#4a2a3a', '#2f4a2a'][(i >> 1) % 3];          /* a bottle */
      put(u, 0.63, 0.07, 0.24, c);
      put(u, 0.87, 0.03, 0.08, c);                                 /* the neck */
      put(u, 0.71, 0.072, 0.07, '#d8cfb8');                         /* the label */
    });
  };
  SHOWN['TEA ROOMS'] = function (wide, put) {
    var end = wide / 2 - 0.12;
    [-end, end].forEach(function (u, i) {           /* the teapots */
      put(u, 0.63, 0.16, 0.13, WHITE);
      put(u, 0.76, 0.08, 0.03, WHITE);              /* the lid */
      put(u + (i ? -0.1 : 0.1), 0.68, 0.06, 0.035, WHITE);   /* the spout */
    });
    [[-wide / 2 + 0.35, -0.25], [0.25, wide / 2 - 0.35]].forEach(function (seg) {
      run(seg[0], seg[1], 0.28, function (i, u) { saucerCup(put, u, '#a9713d'); });
    });
    put(0, 0.63, 0.3, 0.02, WHITE);                 /* a plate of scones */
    [-0.08, 0.08].forEach(function (k) { put(k, 0.65, 0.11, 0.06, PALE); });
  };
  function display(trade, wide, put) {
    var s = SHOWN[trade];
    if (!s) return false;
    if (typeof s === 'function') { s(wide, put); return true; }
    for (var tier = 0; tier < s[3]; tier++) {
      run(-wide / 2 + 0.15 + tier * 0.22, wide / 2 - 0.15 - tier * 0.22, s[0] + 0.08, function (i, u) {
        put(u, 0.63 + tier * (s[1] + 0.02), s[0], s[1] * (trade === 'BOOKS' ? 1 - (i % 3) * 0.12 : 1),
          s[2][(i + tier) % s[2].length]);
      });
    }
    return true;
  }

  return { window: display };
})();
