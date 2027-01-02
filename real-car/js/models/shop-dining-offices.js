/* Real Car — js/models/shop-dining-offices.js: the fitted rooms of the
 * cafés, tea rooms and high-street offices, each matching its sign.
 *
 * Registers through RC.shopInteriors.dress(trade, fn): the room comes with
 * its bounds, door, swing and the stair route kept clear for the upper
 * floors; put(w, h, d, colour, x, y, z, solid) stands a box on the floor,
 * solid ones cannot be walked through. Aisles, the door swing and the
 * stairs stay clear in the narrow variants too. Shelf and rack backing
 * panels are thin and their goods stand proud of them, so nothing hides
 * inside its own box.
 *
 * Load after models/shop-interiors.js. */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC;
  if (!RC || !RC.shopInteriors) return;

  var WOOD = '#8a6a4a', DARK = '#5a4a3a', CREAM = '#e4ded2', STEEL = '#a8b0b8';
  var INK = '#3a3a40', PAPER = '#f0ece0', BRASS = '#c8a84e', RED = '#8a3a3a';

  /* true when a box at (x, z) of half-size (hx, hz) would foul the swing */
  function inSwing(room, x, z, hx, hz) {
    var s = room.swing;
    return x + hx > s.x0 && x - hx < s.x1 && z + hz > s.z0 && z - hz < s.z1;
  }

  /* true when a box would foul the stair route */
  function inStairs(room, x, z, hx, hz) {
    var st = room.stairs;
    return x + hx > st.x0 && x - hx < st.x1 && z + hz > st.z0 && z - hz < st.z1;
  }

  /* a chair: seat and back */
  function chair(room, x, z, back, colour) {
    var c = colour || DARK;
    room.put(0.42, 0.44, 0.42, c, x, 0, z, true);
    room.put(0.42, 0.5, 0.06, c, x, 0.44, z + back * 0.18);
  }

  /* a café table with two chairs, cups and a menu, kept clear of swing and stairs */
  function cafeTable(room, x, z, cloth) {
    if (inSwing(room, x, z, 0.7, 0.7) || inStairs(room, x, z, 0.7, 0.7)) return false;
    room.put(0.08, 0.72, 0.08, STEEL, x, 0, z);
    room.put(0.7, 0.04, 0.7, cloth || CREAM, x, 0.72, z, true);
    room.put(0.08, 0.06, 0.08, PAPER, x + 0.15, 0.76, z - 0.1);   /* cup */
    room.put(0.06, 0.05, 0.06, PAPER, x - 0.15, 0.76, z + 0.1);   /* second cup */
    /* a standing menu card: light card with dark text lines */
    room.put(0.14, 0.2, 0.02, PAPER, x - 0.18, 0.76, z + 0.12);
    room.put(0.1, 0.02, 0.01, INK, x - 0.18, 0.88, z + 0.13);
    room.put(0.1, 0.02, 0.01, INK, x - 0.18, 0.83, z + 0.13);
    room.put(0.1, 0.02, 0.01, INK, x - 0.18, 0.78, z + 0.13);
    chair(room, x, z - 0.62, -1);
    chair(room, x, z + 0.62, 1);
    return true;
  }

  /* where the table columns stand: by the side walls, and in a wide room a
     second pair further in, never across the way from the door */
  function columns(room, inset) {
    var wide = room.x1 - room.x0;
    if (wide <= 7) return [(room.x0 + room.x1) / 2];
    var xs = [room.x0 + inset, room.x1 - inset];
    if (wide > 9) {
      [room.x0 + inset + 2, room.x1 - inset - 2].forEach(function (x) {
        if (Math.abs(x - room.door.x) > 1.5) xs.push(x);
      });
    }
    return xs;
  }

  /* the counter run along the back wall */
  function counter(room, long, cx, cz, top) {
    room.put(long, 0.98, 0.6, WOOD, cx, 0, cz, true);
    room.put(long + 0.08, 0.05, 0.68, top || '#d8d2c4', cx, 0.98, cz);
    room.put(long, 1.9, 0.35, WOOD, cx, 0, room.z0 + 0.18, true);
  }

  /* a framed menu board with ruled lines suggesting text */
  function menuBoard(room, x, y, z, w, h) {
    room.put(w, h, 0.04, INK, x, y, z);
    room.put(w + 0.06, h + 0.06, 0.02, WOOD, x, y, z - 0.02);  /* frame */
    var lines = Math.floor(h / 0.15);
    for (var i = 0; i < lines; i++) {
      var lw = w * (0.5 + ((i * 37) % 30) / 100);
      room.put(lw, 0.03, 0.01, PAPER, x - w / 2 + lw / 2 + 0.05, y - h / 2 + 0.1 + i * 0.15, z + 0.03);
    }
  }

  /* a framed picture on the wall */
  function picture(room, x, y, z, w, h, colour) {
    room.put(w, h, 0.03, colour || '#6a8a9a', x, y, z);
    room.put(w + 0.08, h + 0.08, 0.02, BRASS, x, y, z - 0.02);
  }

  /* ---------------- Café ---------------- */

  function cafe(room) {
    var wide = room.x1 - room.x0;
    var st = room.stairs, away = st.x0 === room.x0 ? 1 : -1;
    var long = Math.min(3.4, wide - 3.4);
    if (long < 1.2) long = Math.max(1.2, wide - 2.4);
    var near = away > 0 ? st.x1 + 0.3 : st.x0 - 0.3;
    var cx = near + away * long / 2, cz = room.z0 + 1.75;
    counter(room, long, cx, cz, '#c8b8a0');
    /* espresso machine with portafilter, grinder, cup stack, pastry case */
    room.put(0.55, 0.4, 0.4, STEEL, cx - long / 4, 1.03, cz);
    room.put(0.15, 0.08, 0.2, INK, cx - long / 4, 1.03, cz + 0.25);  /* portafilter */
    room.put(0.2, 0.35, 0.25, '#4a4a50', cx - long / 4 + 0.45, 1.03, cz);  /* grinder */
    room.put(0.1, 0.15, 0.1, BRASS, cx - long / 4 + 0.45, 1.38, cz);       /* grinder hopper */
    for (var c = 0; c < 4; c++) {
      room.put(0.07, 0.09, 0.07, PAPER, cx + long / 4 - 0.3 + c * 0.12, 1.03, cz + 0.15);
      room.put(0.07, 0.09, 0.07, PAPER, cx + long / 4 - 0.3 + c * 0.12, 1.12, cz + 0.15);
    }
    if (long > 2) {
      /* pastry case: glass box with visible trays of pastries */
      room.put(0.6, 0.04, 0.4, '#c8d8e0', cx + long / 2 - 0.5, 1.03, cz);
      room.put(0.5, 0.06, 0.3, '#c58b48', cx + long / 2 - 0.5, 1.08, cz);
      room.put(0.5, 0.06, 0.3, '#d8a85a', cx + long / 2 - 0.5, 1.16, cz);
      room.put(0.6, 0.3, 0.02, '#c8d8e0', cx + long / 2 - 0.5, 1.2, cz + 0.2);  /* glass front */
    }
    /* menu board with ruled text lines */
    menuBoard(room, cx, 1.6, room.z0 + 0.38, Math.min(1.6, long * 0.6), 0.9);
    /* pictures on the side walls */
    var sideX = away > 0 ? room.x1 - 0.05 : room.x0 + 0.05;
    if (!inStairs(room, sideX, room.z0 + 2, 0.1, 0.5)) {
      picture(room, sideX, 1.8, room.z0 + 2, 0.6, 0.45, '#7a9a8a');
      picture(room, sideX, 1.8, room.z0 + 3.2, 0.5, 0.6, '#9a7a6a');
    }
    /* tables down the room */
    var front = room.z1 - 1.9, back = cz + 1.4;
    var xs = columns(room, 1.2);
    for (var z = front - 0.3; z > back - 0.2; z -= 2.1) {
      xs.forEach(function (x) { cafeTable(room, x, z); });
    }
    /* a window bar with stools on the side away from the corner window */
    if (wide > 6) {
      var wx = room.corner > 0 ? room.x0 + 0.3 : room.x1 - 0.3;
      var wz0 = room.z0 + 2.5, wz1 = Math.min(room.z1 - 2.5, wz0 + 3);
      if (wz1 > wz0 + 1 && !inStairs(room, wx, (wz0 + wz1) / 2, 0.3, (wz1 - wz0) / 2)) {
        room.put(0.4, 0.04, wz1 - wz0, WOOD, wx, 1.0, (wz0 + wz1) / 2);
        for (var wz = wz0 + 0.5; wz < wz1; wz += 0.8) {
          var sx = wx + (room.corner > 0 ? 0.5 : -0.5);
          if (!inStairs(room, sx, wz, 0.2, 0.2)) {
            room.put(0.3, 0.65, 0.3, RED, sx, 0, wz, true);
          }
        }
      }
    }
    /* a rug in the middle of the floor */
    var rugX = (room.x0 + room.x1) / 2, rugZ = (cz + room.z1) / 2;
    if (!inSwing(room, rugX, rugZ, 1.0, 0.8) && !inStairs(room, rugX, rugZ, 1.0, 0.8)) {
      room.put(2.0, 0.02, 1.6, '#7a4a3a', rugX, 0.01, rugZ);
    }
  }

  /* ---------------- Bistro ---------------- */

  function bistro(room) {
    var wide = room.x1 - room.x0;
    var st = room.stairs, away = st.x0 === room.x0 ? 1 : -1;
    var long = Math.min(3.0, wide - 3.4);
    if (long < 1.2) long = Math.max(1.2, wide - 2.4);
    var near = away > 0 ? st.x1 + 0.3 : st.x0 - 0.3;
    var cx = near + away * long / 2, cz = room.z0 + 1.75;
    counter(room, long, cx, cz, '#b8a890');
    /* wine rack: thin back panel with bottles standing proud in front */
    var rackW = Math.min(1.2, long * 0.4);
    var rackX = cx - long / 4;
    if (!inStairs(room, rackX, room.z0 + 0.5, rackW / 2, 0.3)) {
      room.put(rackW, 1.2, 0.06, DARK, rackX, 1.05, room.z0 + 0.39);  /* back panel */
      for (var r = 0; r < 3; r++) {
        room.put(rackW, 0.04, 0.25, WOOD, rackX, 1.1 + r * 0.36, room.z0 + 0.52);  /* shelf */
        for (var b = 0; b < 4; b++) {
          room.put(0.07, 0.28, 0.07, '#5a2a3a', rackX - rackW / 2 + 0.15 + b * 0.25,
            1.14 + r * 0.36, room.z0 + 0.52);  /* bottle standing on shelf */
          room.put(0.05, 0.08, 0.05, '#3a1a2a', rackX - rackW / 2 + 0.15 + b * 0.25,
            1.42 + r * 0.36, room.z0 + 0.52);  /* neck */
        }
      }
    }
    /* chalkboard menu with chalk lines */
    menuBoard(room, cx + long / 4, 1.5, room.z0 + 0.38, Math.min(1.0, long * 0.35), 0.7);
    /* tables, closer set than a café */
    var front = room.z1 - 1.9, back = cz + 1.4;
    var xs = columns(room, 1.0);
    for (var z = front - 0.3; z > back - 0.2; z -= 1.8) {
      xs.forEach(function (x) { cafeTable(room, x, z); });
    }
    /* a picture and a wall lamp */
    var sideX = away > 0 ? room.x1 - 0.05 : room.x0 + 0.05;
    if (!inStairs(room, sideX, room.z0 + 2, 0.1, 0.5)) {
      picture(room, sideX, 1.7, room.z0 + 2.5, 0.5, 0.4, '#8a6a5a');
    }
  }

  /* ---------------- Tea Rooms ---------------- */

  function teaRooms(room) {
    var wide = room.x1 - room.x0;
    var st = room.stairs, away = st.x0 === room.x0 ? 1 : -1;
    var long = Math.min(3.2, wide - 3.4);
    if (long < 1.2) long = Math.max(1.2, wide - 2.4);
    var near = away > 0 ? st.x1 + 0.3 : st.x0 - 0.3;
    var cx = near + away * long / 2, cz = room.z0 + 1.75;
    counter(room, long, cx, cz, '#e8e0d0');
    /* tea urn, teapots, cake stand with dome */
    room.put(0.3, 0.45, 0.3, BRASS, cx - long / 4, 1.03, cz);
    room.put(0.08, 0.1, 0.08, BRASS, cx - long / 4, 1.48, cz);  /* urn lid */
    room.put(0.15, 0.2, 0.15, PAPER, cx - long / 4 + 0.35, 1.03, cz);
    room.put(0.05, 0.08, 0.12, PAPER, cx - long / 4 + 0.35, 1.15, cz);  /* spout */
    room.put(0.15, 0.2, 0.15, PAPER, cx - long / 4 + 0.55, 1.03, cz);
    room.put(0.25, 0.05, 0.25, BRASS, cx + long / 4, 1.03, cz);
    room.put(0.2, 0.15, 0.2, '#d8a8b8', cx + long / 4, 1.08, cz);  /* cake */
    room.put(0.22, 0.02, 0.22, '#c8d8e8', cx + long / 4, 1.24, cz); /* dome top */
    /* china cabinet: thin back, shelves and china standing proud */
    if (long > 2) {
      var cabX = cx + long / 2 - 0.6;
      if (!inStairs(room, cabX, room.z0 + 0.52, 0.4, 0.3)) {
        room.put(0.8, 1.8, 0.06, WOOD, cabX, 0, room.z0 + 0.39);  /* back panel */
        room.put(0.04, 1.8, 0.3, WOOD, cabX - 0.38, 0, room.z0 + 0.52);  /* left side */
        room.put(0.04, 1.8, 0.3, WOOD, cabX + 0.38, 0, room.z0 + 0.52);  /* right side */
        for (var s = 0; s < 3; s++) {
          room.put(0.72, 0.03, 0.28, CREAM, cabX, 0.4 + s * 0.5, room.z0 + 0.52);  /* shelf */
          /* plates and cups on each shelf */
          for (var p = 0; p < 3; p++) {
            room.put(0.12, 0.02, 0.12, PAPER, cabX - 0.25 + p * 0.25, 0.43 + s * 0.5, room.z0 + 0.52);
            room.put(0.06, 0.08, 0.06, PAPER, cabX - 0.25 + p * 0.25, 0.45 + s * 0.5, room.z0 + 0.52);
          }
        }
      }
    }
    /* tables with tablecloths, teapot and cups */
    var front = room.z1 - 1.9, back = cz + 1.4;
    var xs = columns(room, 1.2);
    for (var z = front - 0.3; z > back - 0.2; z -= 2.1) {
      xs.forEach(function (x) {
        if (inSwing(room, x, z, 0.7, 0.7) || inStairs(room, x, z, 0.7, 0.7)) return;
        room.put(0.08, 0.72, 0.08, WOOD, x, 0, z);
        room.put(0.8, 0.04, 0.8, PAPER, x, 0.72, z, true);  /* tablecloth */
        room.put(0.1, 0.12, 0.1, PAPER, x, 0.76, z);           /* teapot */
        room.put(0.04, 0.06, 0.1, PAPER, x + 0.08, 0.82, z);   /* spout */
        room.put(0.06, 0.05, 0.06, PAPER, x + 0.2, 0.76, z + 0.15);
        room.put(0.06, 0.05, 0.06, PAPER, x - 0.2, 0.76, z - 0.15);
        room.put(0.06, 0.05, 0.06, PAPER, x + 0.2, 0.76, z - 0.15);
        room.put(0.06, 0.05, 0.06, PAPER, x - 0.2, 0.76, z + 0.15);
        chair(room, x, z - 0.65, -1, WOOD);
        chair(room, x, z + 0.65, 1, WOOD);
      });
    }
    /* floral pictures on the walls */
    var sideX = away > 0 ? room.x1 - 0.05 : room.x0 + 0.05;
    if (!inStairs(room, sideX, room.z0 + 2, 0.1, 0.5)) {
      picture(room, sideX, 1.7, room.z0 + 2, 0.45, 0.55, '#c8a8b8');
      picture(room, sideX, 1.7, room.z0 + 3.0, 0.45, 0.55, '#a8c8b8');
    }
  }

  /* ---------------- Offices: solicitors, accountants, estate agent ---------------- */

  function office(room, kind) {
    var wide = room.x1 - room.x0;
    var st = room.stairs, away = st.x0 === room.x0 ? 1 : -1;
    var long = Math.min(3.0, wide - 3.4);
    if (long < 1.2) long = Math.max(1.2, wide - 2.4);
    var near = away > 0 ? st.x1 + 0.3 : st.x0 - 0.3;
    var cx = near + away * long / 2, cz = room.z0 + 1.75;
    counter(room, long, cx, cz, '#c8c0b0');
    room.put(0.36, 0.22, 0.3, INK, cx, 1.03, cz);   /* monitor on counter */
    room.put(0.3, 0.02, 0.2, PAPER, cx + 0.3, 1.03, cz + 0.1);  /* papers */
    /* waiting chairs by the door */
    var waitX = room.door.x > (room.x0 + room.x1) / 2 ? room.x0 + 0.8 : room.x1 - 0.8;
    for (var w = 0; w < 3; w++) {
      var wz = room.z1 - 2.5 - w * 0.7;
      if (!inSwing(room, waitX, wz, 0.3, 0.3) && !inStairs(room, waitX, wz, 0.3, 0.3)) {
        chair(room, waitX, wz, room.door.x > waitX ? 1 : -1, STEEL);
      }
    }
    /* a low table with magazines by the waiting chairs */
    var magX = waitX + (room.door.x > waitX ? 0.6 : -0.6);
    var magZ = room.z1 - 2.8;
    if (!inSwing(room, magX, magZ, 0.3, 0.3) && !inStairs(room, magX, magZ, 0.3, 0.3)) {
      room.put(0.5, 0.4, 0.4, WOOD, magX, 0, magZ, true);
      room.put(0.2, 0.03, 0.15, PAPER, magX, 0.41, magZ);
      room.put(0.2, 0.03, 0.15, '#c8d8e8', magX, 0.44, magZ);
    }
    /* desks with monitors, paper and task chairs */
    var front = room.z1 - 2.2, back = cz + 1.4;
    var deskXs = wide > 8 ? [room.x0 + 1.8, room.x1 - 1.8] : [(room.x0 + room.x1) / 2];
    deskXs.forEach(function (x) {
      var z = Math.min((back + front) / 2, front - 0.4);
      if (inSwing(room, x, z, 0.8, 0.5) || inStairs(room, x, z, 0.8, 0.5)) return;
      room.put(1.4, 0.04, 0.7, '#c8a87c', x, 0.72, z);
      room.put(1.3, 0.72, 0.6, '#6a5a4c', x, 0, z, true);
      room.put(0.5, 0.34, 0.05, INK, x, 0.76, z - 0.15);
      room.put(0.4, 0.25, 0.03, '#4a5a6a', x, 0.85, z - 0.17);  /* screen glow */
      room.put(0.3, 0.02, 0.22, PAPER, x + 0.4, 0.76, z + 0.1);
      room.put(0.25, 0.06, 0.18, PAPER, x - 0.35, 0.76, z + 0.05);  /* more papers */
      chair(room, x, z - 0.75, -1, INK);
    });
    /* filing cabinets along the side walls */
    var sides = [[room.x0, 1], [room.x1, -1]].filter(function (s) {
      return !(room.corner && (room.corner > 0) === (s[1] < 0));
    });
    sides.forEach(function (s) {
      var a = s[0] === (away > 0 ? room.x0 : room.x1) ? st.z1 + 0.2 : room.z0 + 0.6;
      for (var z = a; z + 0.6 < front; z += 0.65) {
        var fx = s[0] + s[1] * 0.23;
        if (inSwing(room, fx, z + 0.3, 0.25, 0.3) || inStairs(room, fx, z + 0.3, 0.25, 0.3)) continue;
        room.put(0.45, 1.3, 0.6, STEEL, fx, 0, z + 0.3, true);
        room.put(0.15, 0.05, 0.02, PAPER, s[0] + s[1] * 0.46, 0.9, z + 0.3);
        room.put(0.15, 0.05, 0.02, PAPER, s[0] + s[1] * 0.46, 0.5, z + 0.3);
        room.put(0.08, 0.03, 0.02, INK, s[0] + s[1] * 0.46, 0.7, z + 0.3);  /* handle */
      }
    });
    /* trade-specific details */
    if (kind === 'SOLICITORS') {
      /* law book shelf: thin back, books standing proud in front */
      var shelfX = cx + away * (long / 2 + 0.5);
      if (shelfX > room.x0 + 0.5 && shelfX < room.x1 - 0.5 &&
          !inStairs(room, shelfX, room.z0 + 0.2, 0.4, 0.3)) {
        room.put(0.8, 1.8, 0.06, WOOD, shelfX, 0, room.z0 + 0.05);  /* back */
        room.put(0.04, 1.8, 0.25, WOOD, shelfX - 0.38, 0, room.z0 + 0.18);  /* sides */
        room.put(0.04, 1.8, 0.25, WOOD, shelfX + 0.38, 0, room.z0 + 0.18);
        for (var s = 0; s < 3; s++) {
          room.put(0.72, 0.03, 0.22, WOOD, shelfX, 0.4 + s * 0.5, room.z0 + 0.18);
          for (var b = 0; b < 5; b++) {
            var bc = ['#7a3a3a', '#3a4a6a', '#4a5a3a', '#6a4a2a', '#4a3a5a'][b % 5];
            room.put(0.09, 0.28, 0.18, bc, shelfX - 0.28 + b * 0.14, 0.43 + s * 0.5, room.z0 + 0.18);
            room.put(0.07, 0.03, 0.16, PAPER, shelfX - 0.28 + b * 0.14, 0.58 + s * 0.5, room.z0 + 0.18);
          }
        }
      }
      /* scales of justice on the counter */
      room.put(0.04, 0.3, 0.04, BRASS, cx - 0.3, 1.03, cz);
      room.put(0.3, 0.03, 0.03, BRASS, cx - 0.3, 1.3, cz);
      room.put(0.08, 0.05, 0.08, BRASS, cx - 0.42, 1.22, cz);
      room.put(0.08, 0.05, 0.08, BRASS, cx - 0.18, 1.22, cz);
    } else if (kind === 'ACCOUNTANTS') {
      /* paper stacks, ledger, adding machine on the counter */
      room.put(0.25, 0.08, 0.3, PAPER, cx - 0.3, 1.03, cz);
      room.put(0.25, 0.12, 0.3, PAPER, cx - 0.3, 1.11, cz);
      room.put(0.25, 0.16, 0.3, PAPER, cx - 0.3, 1.23, cz);
      room.put(0.35, 0.04, 0.25, '#3a5a4a', cx + 0.3, 1.03, cz);  /* ledger */
      room.put(0.3, 0.02, 0.2, PAPER, cx + 0.3, 1.08, cz);          /* ledger pages */
      room.put(0.25, 0.15, 0.2, '#4a4a50', cx + 0.6, 1.03, cz);     /* adding machine */
      room.put(0.2, 0.05, 0.15, '#6a7a6a', cx + 0.6, 1.18, cz);     /* display */
      /* wall calendar with a grid of days */
      room.put(0.4, 0.5, 0.02, PAPER, cx, 1.6, room.z0 + 0.38);
      for (var d = 0; d < 5; d++) {
        room.put(0.35, 0.02, 0.01, '#8a8a8a', cx, 1.4 + d * 0.08, room.z0 + 0.4);
      }
      /* a framed certificate on the wall */
      var certX = away > 0 ? room.x1 - 0.05 : room.x0 + 0.05;
      if (!inStairs(room, certX, room.z0 + 2, 0.1, 0.4)) {
        picture(room, certX, 1.7, room.z0 + 2, 0.4, 0.3, '#e8e0c8');
      }
    } else if (kind === 'ESTATE AGENT') {
      /* property listing board with photo cards and text lines */
      var boardW = Math.min(1.8, wide * 0.3);
      var boardX = away > 0 ? room.x1 - boardW / 2 - 0.3 : room.x0 + boardW / 2 + 0.3;
      if (!inStairs(room, boardX, room.z0 + 0.4, boardW / 2, 0.1)) {
        room.put(boardW, 1.0, 0.04, WOOD, boardX, 1.2, room.z0 + 0.4);
        for (var p = 0; p < 4; p++) {
          var px = boardX - boardW / 2 + boardW / 8 + p * boardW / 4;
          /* photo */
          room.put(boardW / 4 - 0.08, 0.3, 0.02, '#8ab8d8', px, 1.45, room.z0 + 0.43);
          room.put(boardW / 4 - 0.12, 0.2, 0.01, '#6a98b8', px, 1.42, room.z0 + 0.44);
          /* price text lines */
          room.put(boardW / 4 - 0.12, 0.03, 0.01, INK, px, 1.22, room.z0 + 0.43);
          room.put(boardW / 4 - 0.16, 0.03, 0.01, INK, px, 1.16, room.z0 + 0.43);
          room.put(boardW / 4 - 0.1, 0.03, 0.01, RED, px, 1.08, room.z0 + 0.43);
        }
      }
      /* brochure stand by the door with visible leaflets */
      var bx = room.door.x > (room.x0 + room.x1) / 2 ? room.x0 + 0.6 : room.x1 - 0.6;
      var bz = room.z1 - 1.5;
      if (!inSwing(room, bx, bz, 0.2, 0.2) && !inStairs(room, bx, bz, 0.2, 0.2)) {
        room.put(0.3, 1.0, 0.3, WOOD, bx, 0, bz, true);
        room.put(0.22, 0.18, 0.02, PAPER, bx, 0.8, bz + 0.16);
        room.put(0.18, 0.03, 0.01, INK, bx, 0.85, bz + 0.17);
        room.put(0.22, 0.18, 0.02, '#d8e8f0', bx, 0.55, bz + 0.16);
        room.put(0.18, 0.03, 0.01, INK, bx, 0.6, bz + 0.17);
        room.put(0.22, 0.18, 0.02, PAPER, bx, 0.3, bz + 0.16);
      }
      /* a potted plant in the corner */
      var plantX = away > 0 ? room.x0 + 0.5 : room.x1 - 0.5;
      var plantZ = room.z1 - 0.8;
      if (!inSwing(room, plantX, plantZ, 0.3, 0.3) && !inStairs(room, plantX, plantZ, 0.3, 0.3)) {
        room.put(0.3, 0.35, 0.3, '#8a5a3a', plantX, 0, plantZ, true);  /* pot */
        room.put(0.4, 0.5, 0.4, '#3a6a3a', plantX, 0.35, plantZ);       /* foliage */
        room.put(0.3, 0.3, 0.3, '#4a7a4a', plantX, 0.7, plantZ);
      }
    }
  }

  /* ---------------- registration ---------------- */

  RC.shopInteriors.dress('CAFÉ', cafe);
  RC.shopInteriors.dress('BISTRO', bistro);
  RC.shopInteriors.dress('TEA ROOMS', teaRooms);
  RC.shopInteriors.dress('SOLICITORS', function (room) { office(room, 'SOLICITORS'); });
  RC.shopInteriors.dress('ACCOUNTANTS', function (room) { office(room, 'ACCOUNTANTS'); });
  RC.shopInteriors.dress('ESTATE AGENT', function (room) { office(room, 'ESTATE AGENT'); });
})();
