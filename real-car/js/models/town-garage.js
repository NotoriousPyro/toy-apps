/* Real Car — js/models/town-garage.js: the town repair shop. Classic
 * script; adds RC.models.buildings.townGarage(). Needs three.js and
 * js/models/buildings.js; the car on the lift comes from vehicles.js.
 *
 * Metres, +Y up, origin on the ground in the middle of the building, front
 * on +Z. Seen from the street, from left to right: the office, an open bay
 * that a car can drive into, a bay with a car on the lift, a closed bay.
 * The concrete yard in front belongs to the model (YARD deep).
 *
 * userData.size is the building without the yard. The root is hollow, so
 * whoever stops cars takes the groups named 'garage-wall' instead: one for
 * every wall, post and bench, each with its own userData.size.
 *
 * Light: the inside is lit by its own lamps, worked out once per vertex, so
 * it needs no light in the scene. By day some daylight falls in at the
 * doors. Signs and outside lamps follow the day cycle.
 */
(function () {
  'use strict';

  var RC = window.RC = window.RC || {};
  RC.models = RC.models || {};
  RC.models.buildings = RC.models.buildings || {};

  var W = 20, D = 10, H = 5.5;      /* outside */
  var YARD = 6;
  var T = 0.25;                     /* wall thickness */
  var DOOR = 3.7, CEIL = 4.65;
  var FLOOR = 0.03;
  var SPLIT = -5.6;                 /* wall between office and workshop */
  var BAYS = [[-5, -0.8], [0, 4.2], [5, 9.2]];
  var LIFT = { x: 2.1, z: -0.2, y: 1.85, post: 1.5 };
  var MID = 48, FAR = 140;          /* m from the camera */

  /* small things show in the near level only, the biggest in all three */
  var SMALL = 0, MIDDLE = 1, BIG = 2;

  var LAMPS = [[-2.9, -2.6], [-2.9, 1.9], [2.1, -3.6], [2.1, -0.2], [2.1, 3.4], [7.1, -2.6], [7.1, 1.9]];
  var OFFICE_LAMP = [-7.8, 0.8];

  /* ---- maps ---- */

  function weak() { return !!(RC.core && RC.core.weak); }

  function randoms(seed) {
    return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  }

  function paint(w, h, draw) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), randoms(w + h * 3 + 7));
    var t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = weak() ? 1 : 8;
    return t;
  }

  function speckle(g, rnd, n, w, h, alpha, size) {
    for (var i = 0; i < n; i++) {
      g.fillStyle = (rnd() < 0.55 ? 'rgba(0,0,0,' : 'rgba(255,255,255,') + (rnd() * alpha).toFixed(3) + ')';
      var s = 1 + rnd() * size;
      g.fillRect(rnd() * w, rnd() * h, s, s);
    }
  }

  /* soft round spots, repeated over the edges so that the tile fits itself */
  function blots(g, rnd, n, w, h, r0, r1, color, alpha) {
    for (var i = 0; i < n; i++) {
      var x = rnd() * w, y = rnd() * h, r = r0 + rnd() * (r1 - r0), a = alpha * (0.4 + rnd() * 0.6);
      for (var ox = -w; ox <= w; ox += w) {
        for (var oy = -h; oy <= h; oy += h) {
          if (x + ox + r < 0 || x + ox - r > w || y + oy + r < 0 || y + oy - r > h) continue;
          var f = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
          f.addColorStop(0, 'rgba(' + color + ',' + a + ')');
          f.addColorStop(1, 'rgba(' + color + ',0)');
          g.fillStyle = f;
          g.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r);
        }
      }
    }
  }

  /* 1.8 m by 1.8 m: 8 bricks by 24 rows */
  function brickMap() {
    return paint(512, 512, function (g, rnd) {
      g.fillStyle = '#8f8172';
      g.fillRect(0, 0, 512, 512);
      var tones = ['#a35a43', '#ab6248', '#b2694e', '#9c5540', '#a75f49', '#94503d', '#b56f55'];
      var rh = 512 / 24;
      for (var r = 0; r < 24; r++) {
        for (var c = 0; c < 8; c++) {
          var x = c * 64 + (r % 2) * 32, tone = tones[Math.floor(rnd() * tones.length)];
          [x, x - 512].forEach(function (at) {
            g.fillStyle = tone;
            g.fillRect(at + 2, r * rh + 2, 60, rh - 3.5);
            g.fillStyle = 'rgba(255,225,200,0.13)';
            g.fillRect(at + 2, r * rh + 2, 60, 2);
            g.fillStyle = 'rgba(0,0,0,0.2)';
            g.fillRect(at + 2, r * rh + rh - 3.5, 60, 2);
          });
        }
      }
      speckle(g, rnd, 5000, 512, 512, 0.16, 2);
      blots(g, rnd, 14, 512, 512, 40, 130, '30,20,15', 0.16);
    });
  }

  /* 1.2 m by 1.2 m of ribbed steel sheet */
  function sheetMap() {
    return paint(256, 256, function (g, rnd) {
      for (var i = 0; i < 6; i++) {
        var f = g.createLinearGradient(i * 256 / 6, 0, (i + 1) * 256 / 6, 0);
        f.addColorStop(0, '#8b8f92'); f.addColorStop(0.12, '#ffffff'); f.addColorStop(0.5, '#e6e8e9');
        f.addColorStop(0.62, '#a9adb0'); f.addColorStop(0.72, '#74787b'); f.addColorStop(1, '#8b8f92');
        g.fillStyle = f;
        g.fillRect(i * 256 / 6, 0, 256 / 6 + 1, 256);
      }
      blots(g, rnd, 8, 256, 256, 30, 80, '60,45,30', 0.12);
    });
  }

  /* 3 m by 3 m of worn concrete */
  function concreteMap() {
    return paint(512, 512, function (g, rnd) {
      g.fillStyle = '#d2d0c9';
      g.fillRect(0, 0, 512, 512);
      blots(g, rnd, 40, 512, 512, 30, 120, '90,88,80', 0.16);
      blots(g, rnd, 26, 512, 512, 20, 90, '255,255,250', 0.2);
      blots(g, rnd, 7, 512, 512, 8, 30, '25,22,20', 0.35);
      speckle(g, rnd, 9000, 512, 512, 0.12, 1.6);
      g.strokeStyle = 'rgba(60,58,52,0.55)';
      g.lineWidth = 2.5;
      g.strokeRect(0, 0, 512, 512);
    });
  }

  /* The floor of the two working bays, painted once into the halves of one
   * picture (ART.bayOpen, ART.bayLift): the mat a car parks on, saw-cut
   * seams, tire wear at the door, oil, and the strip lights reflected in
   * the concrete. Each half is 512 px across 4.2 m and 1024 px along the
   * 9.5 m of the bay, from the back wall (top) to the door (bottom). */
  function bayFloorMap() {
    return paint(1024, 1024, function (g, rnd) {
      function half(at, x0, lamps, parked) {
        g.save();
        g.translate(at[0], at[1]);
        g.beginPath(); g.rect(0, 0, 512, 1024); g.clip();
        var X = function (x) { return (x - x0) / 4.2 * 512; };
        var Y = function (z) { return (z + 4.75) / 9.5 * 1024; };
        g.fillStyle = '#d2d0c9'; g.fillRect(0, 0, 512, 1024);
        blots(g, rnd, 30, 512, 1024, 30, 110, '90,88,80', 0.14);
        blots(g, rnd, 20, 512, 1024, 20, 80, '255,255,250', 0.18);
        speckle(g, rnd, 6000, 512, 1024, 0.1, 1.6);
        /* saw-cut seams */
        g.strokeStyle = 'rgba(70,68,62,0.5)'; g.lineWidth = 3;
        [-1.6, 2.1].forEach(function (z) {
          g.beginPath(); g.moveTo(0, Y(z)); g.lineTo(512, Y(z)); g.stroke();
        });
        g.beginPath(); g.moveTo(X(x0 + 2.1), 0); g.lineTo(X(x0 + 2.1), 1024); g.stroke();
        /* a tube's reflection: a soft warm streak running along the bay */
        function streak(z, alpha) {
          g.save(); g.translate(X(x0 + 2.1), Y(z)); g.scale(1, 2.2);
          var f = g.createRadialGradient(0, 0, 0, 0, 0, 95);
          f.addColorStop(0, 'rgba(255,246,222,' + alpha + ')');
          f.addColorStop(0.5, 'rgba(255,244,216,' + (alpha * 0.45).toFixed(3) + ')');
          f.addColorStop(1, 'rgba(255,244,216,0)');
          g.fillStyle = f; g.fillRect(-95, -95, 190, 190);
          g.restore();
        }
        lamps.forEach(function (z) { streak(z, 0.32); });
        if (parked) {
          /* the mat the car parks on, and the faint sheen the tube leaves
             on its rubber */
          var mx0 = X(-4.5), mx1 = X(-1.3), my0 = Y(-1.0), my1 = Y(4.2);
          g.fillStyle = '#33363b';
          g.fillRect(mx0, my0, mx1 - mx0, my1 - my0);
          g.strokeStyle = '#4d5157'; g.lineWidth = 5;
          g.strokeRect(mx0 + 3, my0 + 3, mx1 - mx0 - 6, my1 - my0 - 6);
          for (var i = 0; i < 250; i++) {
            g.fillStyle = 'rgba(255,255,255,' + (rnd() * 0.05).toFixed(3) + ')';
            g.fillRect(mx0 + rnd() * (mx1 - mx0), my0 + rnd() * (my1 - my0), 2, 2);
          }
          streak(1.9, 0.10);
        } else {
          /* the oil pool under the car on the lift */
          var ox = X(2.1), oy = Y(-0.2);
          var f = g.createRadialGradient(ox, oy, 0, ox, oy, 95);
          f.addColorStop(0, 'rgba(28,26,22,0.32)');
          f.addColorStop(1, 'rgba(28,26,22,0)');
          g.fillStyle = f;
          g.fillRect(ox - 95, oy - 95, 190, 190);
        }
        /* tire wear where the cars roll in over the door end */
        (parked ? [[-3.85, -3.55], [-2.25, -1.95]] : [[1.3, 1.9], [2.3, 2.9]]).forEach(function (b) {
          var f = g.createLinearGradient(X(b[0]), 0, X(b[1]), 0);
          f.addColorStop(0, 'rgba(40,38,34,0)');
          f.addColorStop(0.5, 'rgba(40,38,34,0.20)');
          f.addColorStop(1, 'rgba(40,38,34,0)');
          g.fillStyle = f;
          g.fillRect(X(b[0]), Y(2.6), X(b[1]) - X(b[0]), Y(4.7) - Y(2.6));
        });
        /* drips */
        (parked ? [[-1.7, 0.3, 26], [-4.3, 2.6, 18], [-2.2, -0.6, 14]]
                : [[1.2, 1.4, 20], [3.1, -1.6, 16]]).forEach(function (p) {
          var f = g.createRadialGradient(X(p[0]), Y(p[1]), 0, X(p[0]), Y(p[1]), p[2]);
          f.addColorStop(0, 'rgba(28,26,22,0.30)');
          f.addColorStop(1, 'rgba(28,26,22,0)');
          g.fillStyle = f;
          g.fillRect(X(p[0]) - p[2], Y(p[1]) - p[2], p[2] * 2, p[2] * 2);
        });
        g.restore();
      }
      half(ART.bayOpen, -5, [-2.6, 1.9], true);
      half(ART.bayLift, 0, [-3.6, -0.2, 3.4], false);
    });
  }

  /* 1.6 m by 1.6 m of painted block wall, also the wear on painted metal */
  function blockMap() {
    return paint(256, 256, function (g, rnd) {
      g.fillStyle = '#f4f3ef';
      g.fillRect(0, 0, 256, 256);
      g.strokeStyle = 'rgba(70,70,64,0.3)';
      g.lineWidth = 2;
      for (var r = 0; r < 8; r++) {
        g.beginPath(); g.moveTo(0, r * 32); g.lineTo(256, r * 32); g.stroke();
        for (var c = 0; c < 4; c++) {
          var x = c * 64 + (r % 2) * 32;
          g.beginPath(); g.moveTo(x, r * 32); g.lineTo(x, r * 32 + 32); g.stroke();
        }
      }
      blots(g, rnd, 12, 256, 256, 20, 70, '90,84,70', 0.13);
      speckle(g, rnd, 1200, 256, 256, 0.07, 2);
    });
  }
  function wearMap() {
    return paint(256, 256, function (g, rnd) {
      g.fillStyle = '#f6f6f4';
      g.fillRect(0, 0, 256, 256);
      blots(g, rnd, 22, 256, 256, 12, 60, '70,60,48', 0.08);
      speckle(g, rnd, 1500, 256, 256, 0.13, 2);
      for (var i = 0; i < 26; i++) {
        g.strokeStyle = 'rgba(40,36,30,' + (0.05 + rnd() * 0.12) + ')';
        var x = rnd() * 256, y = rnd() * 256;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd() * 26 - 13, y + rnd() * 50 - 25); g.stroke();
      }
    });
  }

  /* All lettering and the tool board on one picture; ART gives the places
     in pixels [x, y, w, h] of 1024 by 1024. bayOpen and bayLift belong to
     bayFloorMap below, not to artMap. */
  var ART = {
    main: [0, 0, 1024, 124], pylon: [0, 130, 330, 460], office: [340, 130, 330, 80],
    open: [340, 220, 220, 100], n1: [690, 130, 90, 90], n2: [790, 130, 90, 90], n3: [890, 130, 90, 90],
    tools: [0, 600, 700, 400], hours: [570, 230, 150, 200], poster: [730, 230, 150, 200],
    clock: [890, 230, 120, 120], label: [720, 600, 290, 90], dials: [720, 700, 200, 100],
    drain: [340, 340, 200, 100], coil: [340, 450, 220, 140],
    bayOpen: [0, 0, 512, 1024], bayLift: [512, 0, 512, 1024]
  };

  function spanner(g, x, y, l, w) {
    g.lineWidth = w; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x, y + w); g.lineTo(x, y + l - w); g.stroke();
    g.lineWidth = w * 0.8;
    g.beginPath(); g.arc(x, y, w * 1.15, 0.9, Math.PI * 2 + 0.2 + Math.PI * 0.05 - 0.6); g.stroke();
    g.beginPath(); g.arc(x, y + l, w * 1.05, 0, Math.PI * 2); g.stroke();
  }

  function artMap() {
    return paint(1024, 1024, function (g, rnd) {
      function area(name, back, draw) {
        var a = ART[name];
        g.save();
        g.translate(a[0], a[1]);
        g.beginPath(); g.rect(0, 0, a[2], a[3]); g.clip();
        g.fillStyle = back; g.fillRect(0, 0, a[2], a[3]);
        draw(a[2], a[3]);
        g.restore();
      }
      function text(s, x, y, size, color, width) {
        g.fillStyle = color;
        g.font = '900 ' + size + 'px "Arial Black", Arial, sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(s, x, y, width);
      }
      function mark(x, y, s, color) {      /* a spanner across a wheel */
        g.save(); g.translate(x, y);
        g.strokeStyle = color; g.lineWidth = s * 0.17;
        g.beginPath(); g.arc(0, 0, s * 0.74, 0, 7); g.stroke();
        g.rotate(Math.PI / 4);
        spanner(g, 0, -s * 0.44, s * 0.88, s * 0.2);
        g.restore();
      }
      area('main', '#f7f3e6', function (w, h) {
        g.fillStyle = '#c4261d'; g.fillRect(0, h - 40, w, 40);
        mark(48, 42, 40, '#c4261d');
        text('TOWN GARAGE', w / 2 + 34, 45, 78, '#16283f', w - 130);
        text('REPAIRS   •   BRAKES   •   SERVICE', w / 2, h - 18, 29, '#ffffff', w - 60);
      });
      area('pylon', '#f7f3e6', function (w, h) {
        g.fillStyle = '#c4261d'; g.fillRect(0, 0, w, 190);
        mark(w / 2, 96, 76, '#ffffff');
        text('TOWN', w / 2, 236, 72, '#16283f', w - 30);
        text('GARAGE', w / 2, 306, 72, '#16283f', w - 30);
        g.fillStyle = '#16283f'; g.fillRect(0, 356, w, h - 356);
        text('CAR REPAIRS', w / 2, 409, 42, '#ffd45a', w - 36);
      });
      area('office', '#16283f', function (w, h) { text('OFFICE', w / 2, h / 2 + 3, 54, '#f7f3e6', w - 30); });
      area('open', '#1a1013', function (w, h) {
        g.strokeStyle = '#4aa8ff'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
        text('OPEN', w / 2, h / 2 + 3, 60, '#ff5a48', w - 40);
      });
      ['1', '2', '3'].forEach(function (n) {
        area('n' + n, '#f2c230', function (w, h) { text(n, w / 2, h / 2 + 5, 72, '#1c1c1c'); });
      });
      area('hours', '#f4f1e6', function (w, h) {
        text('OPENING', w / 2, 24, 22, '#16283f'); text('HOURS', w / 2, 48, 22, '#16283f');
        ['MON - FRI', '8 - 18', 'SATURDAY', '9 - 13'].forEach(function (s, i) {
          text(s, w / 2, 86 + i * 28, i % 2 ? 22 : 16, i % 2 ? '#c4261d' : '#333333');
        });
      });
      area('poster', '#ffd45a', function (w, h) {
        text('CHECK', w / 2, 28, 28, '#1c1c1c'); text('YOUR TIRES', w / 2, 58, 21, '#1c1c1c');
        g.strokeStyle = '#1c1c1c'; g.lineWidth = 17;
        g.beginPath(); g.arc(w / 2, 130, 42, 0, 7); g.stroke();
        g.lineWidth = 5; g.beginPath(); g.arc(w / 2, 130, 16, 0, 7); g.stroke();
      });
      area('clock', '#e9e6db', function (w) {
        g.fillStyle = '#20242a'; g.beginPath(); g.arc(w / 2, w / 2, 56, 0, 7); g.fill();
        g.fillStyle = '#fbfaf4'; g.beginPath(); g.arc(w / 2, w / 2, 49, 0, 7); g.fill();
        g.strokeStyle = '#20242a'; g.lineWidth = 4;
        for (var i = 0; i < 12; i++) {
          var a = i * Math.PI / 6;
          g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * 40, w / 2 + Math.sin(a) * 40);
          g.lineTo(w / 2 + Math.cos(a) * 46, w / 2 + Math.sin(a) * 46); g.stroke();
        }
        g.lineWidth = 6; g.beginPath(); g.moveTo(w / 2, w / 2); g.lineTo(w / 2 - 20, w / 2 - 14); g.stroke();
        g.lineWidth = 4; g.beginPath(); g.moveTo(w / 2, w / 2); g.lineTo(w / 2 + 14, w / 2 - 34); g.stroke();
      });
      area('label', '#16283f', function (w, h) {
        text('MOTOR OIL', w / 2, 32, 40, '#ffd45a', w - 20); text('5W-30', w / 2, 68, 30, '#ffffff');
      });
      area('dials', '#2a2f35', function (w, h) {
        [50, 150].forEach(function (x) {
          g.fillStyle = '#f4f1e6'; g.beginPath(); g.arc(x, 50, 36, 0, 7); g.fill();
          g.strokeStyle = '#c4261d'; g.lineWidth = 5;
          g.beginPath(); g.moveTo(x, 50); g.lineTo(x + 18, 28); g.stroke();
        });
      });
      area('drain', '#1d1e1f', function (w, h) {
        g.fillStyle = '#76797b';
        for (var i = 0; i < 14; i++) g.fillRect(4 + i * 14, 6, 7, h - 12);
        g.strokeStyle = '#76797b'; g.lineWidth = 8; g.strokeRect(2, 2, w - 4, h - 4);
      });
      area('coil', '#e9e6dc', function (w, h) {
        /* a coiled air line on its hook, and the coupler hanging off it */
        g.fillStyle = '#6b7076'; g.fillRect(w / 2 - 6, 4, 12, 24);
        g.strokeStyle = '#2b2f33'; g.lineWidth = 9;
        for (var i = 0; i < 4; i++) {
          g.beginPath(); g.ellipse(w / 2, h / 2 + 8, 30 + i * 15, 20 + i * 11, 0, 0, 7); g.stroke();
        }
        g.strokeStyle = '#8a8f94'; g.lineWidth = 6;
        g.beginPath(); g.moveTo(w / 2 + 72, h / 2 - 14); g.lineTo(w / 2 + 72, h / 2 + 26); g.stroke();
        g.fillStyle = '#c9a23a'; g.fillRect(w / 2 + 64, h / 2 + 26, 16, 20);
      });
      area('tools', '#b98f5c', function (w, h) {
        g.fillStyle = 'rgba(50,30,12,0.55)';
        for (var y = 12; y < h; y += 20) for (var x = 12; x < w; x += 20) g.fillRect(x, y, 4, 4);
        function each(shift, metal, red, blue, dark) {
          g.save(); g.translate(shift, shift);
          g.strokeStyle = metal;
          for (var i = 0; i < 9; i++) spanner(g, 44 + i * 30, 44, 150 - i * 11, 12 - i * 0.7);
          for (i = 0; i < 7; i++) {                       /* screwdrivers */
            var sx = 345 + i * 27;
            g.fillStyle = i % 2 ? red : blue; g.fillRect(sx - 7, 34, 14, 48);
            g.fillStyle = metal; g.fillRect(sx - 2.5, 82, 5, 62 - i * 4);
          }
          for (i = 0; i < 3; i++) {                       /* hammers */
            var hx = 570 + i * 48;
            g.fillStyle = dark; g.fillRect(hx - 20, 34, 40, 20);
            g.fillStyle = i === 1 ? red : '#8a5a2c'; if (shift) g.fillStyle = dark;
            g.fillRect(hx - 5, 54, 10, 116 - i * 12);
          }
          for (i = 0; i < 4; i++) {                       /* pliers */
            var px = 60 + i * 56;
            g.strokeStyle = dark; g.lineWidth = 9;
            g.beginPath(); g.moveTo(px - 5, 232); g.lineTo(px + 4, 268); g.moveTo(px + 5, 232); g.lineTo(px - 4, 268); g.stroke();
            g.strokeStyle = i % 2 ? blue : red; g.lineWidth = 10;
            g.beginPath(); g.moveTo(px + 4, 268); g.quadraticCurveTo(px + 20, 300, px + 9, 344);
            g.moveTo(px - 4, 268); g.quadraticCurveTo(px - 20, 300, px - 9, 344); g.stroke();
          }
          g.strokeStyle = metal; g.lineWidth = 9;          /* wheel brace, saw, belts */
          g.beginPath(); g.moveTo(330, 230); g.lineTo(330, 350); g.moveTo(270, 290); g.lineTo(390, 290); g.stroke();
          g.fillStyle = metal; g.fillRect(420, 250, 130, 26);
          g.fillStyle = red; g.fillRect(540, 238, 40, 56);
          g.strokeStyle = dark; g.lineWidth = 8;
          for (i = 0; i < 2; i++) { g.beginPath(); g.ellipse(620 + i * 36, 300, 15, 58, 0, 0, 7); g.stroke(); }
          g.restore();
        }
        var s = 'rgba(40,22,8,0.45)';
        each(5, s, s, s, s);
        each(0, '#c9ced2', '#c4261d', '#2563a8', '#2b2f33');
      });
    });
  }

  /* ---- light, shared by everything built here ---- */

  var glow = { night: { value: 0 } };
  function followDay() {
    var k = 0, p = RC.daycycle && RC.daycycle.phase;
    if (p) {
      if (p.from === p.to) k = p.name === 'night' ? 1 : 0;
      else k = p.from === 'night' ? 1 - p.blend : p.to === 'night' ? p.blend : 0;
    }
    glow.night.value = k;
    glow.sign.emissiveIntensity = 0.12 + 0.88 * k;
    glow.lens.color.setScalar(0.75 + 0.55 * k);
    glow.halo.opacity = 0.85 * k;
    glow.halo.visible = k > 0.01;
    glow.fill.forEach(function (m) { m.emissiveIntensity = 0.12 + 0.5 * k; });
  }

  /* like the other buildings: walls turn darker at night than flat ground */
  function wallShader(shader) {
    shader.uniforms.nightMix = glow.night;
    shader.fragmentShader = 'uniform float nightMix;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>',
      '#include <color_fragment>\n\tdiffuseColor.rgb *= mix(1.0, 0.5, nightMix);');
  }
  /* daylight reaches in from the doors at the front */
  function insideShader(shader) {
    shader.uniforms.nightMix = glow.night;
    shader.vertexShader = 'varying float vDeep;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n\tvDeep = position.z;');
    shader.fragmentShader = 'uniform float nightMix;\nvarying float vDeep;\n' +
      shader.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\n\tdiffuseColor.rgb *= mix(0.8 + 0.75 * smoothstep(-4.5, 5.0, vDeep), 0.78, nightMix);');
  }

  var materials = null;
  function makeMaterials() {
    if (materials) return materials;
    function outside(map, rough, metal) {
      var o = { map: map, vertexColors: true }, m;
      if (weak()) m = new THREE.MeshLambertMaterial(o);
      else {
        o.roughness = rough; o.metalness = metal;
        m = new THREE.MeshStandardMaterial(o);
      }
      m.onBeforeCompile = wallShader;
      return m;
    }
    function inside(map) {
      var m = new THREE.MeshBasicMaterial({ map: map, vertexColors: true });
      m.onBeforeCompile = insideShader;
      return m;
    }
    var art = artMap(), wear = wearMap(), concrete = concreteMap();
    glow.sign = new THREE.MeshLambertMaterial({ map: art, emissiveMap: art, emissive: 0xffffff });
    glow.lens = new THREE.MeshBasicMaterial({ color: 0xffffff });
    glow.halo = new THREE.MeshBasicMaterial({
      map: paint(128, 128, function (g) {
        var f = g.createRadialGradient(64, 64, 0, 64, 64, 64);
        f.addColorStop(0, '#ffdca0'); f.addColorStop(0.35, '#8a6c40'); f.addColorStop(0.7, '#2a1f10');
        f.addColorStop(1, '#000000');
        g.fillStyle = f; g.fillRect(0, 0, 128, 128);
      }),
      transparent: true, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0
    });
    glow.fill = [];
    var yard = new THREE.MeshLambertMaterial({ map: concrete, vertexColors: true });
    materials = {
      brick: outside(brickMap(), 0.92, 0), sheet: outside(sheetMap(), 0.5, 0.25),
      metal: outside(wear, 0.55, 0.1), yard: yard,
      art: outside(art, 0.7, 0),
      sign: glow.sign, lens: glow.lens, halo: glow.halo,
      glass: new THREE.MeshPhongMaterial({ color: 0x9db4bb, specular: 0x99aabb, shininess: 90,
        transparent: true, opacity: 0.22, depthWrite: false }),
      inWall: inside(blockMap()), inFloor: inside(concrete), inMetal: inside(wear), inArt: inside(art),
      inBay: inside(bayFloorMap()), inBack: inside(brickMap())
    };
    return materials;
  }
  /* metres that one tile covers */
  var TILE = { brick: 1.8, sheet: 1.2, metal: 1.5, yard: 3, inWall: 1.6, inFloor: 3, inMetal: 1.5, inBack: 1.8 };

  /* ---- light of the inside at one point ---- */

  function lit(x, y, z, nx, ny, nz) {
    var room = x < SPLIT, lamps = room ? [OFFICE_LAMP] : LAMPS, sum = 0.3;
    for (var i = 0; i < lamps.length; i++) {
      for (var k = -1; k <= 1; k++) {       /* a tube is a line, not a point */
        var dx = lamps[i][0] - x, dy = 4.4 - y, dz = lamps[i][1] + k * 0.6 - z;
        var d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2) || 1;
        sum += Math.max(0, (nx * dx + ny * dy + nz * dz) / d + 0.12) * (room ? 1.5 : 1) / (3 + d2 * 0.55);
      }
    }
    if (y < 0.1 && !room) {
      var wall = Math.min(x - SPLIT, W / 2 - T - x, z + D / 2 - T);
      sum *= 1 - 0.4 * Math.exp(-Math.max(0, wall) / 0.45);
      /* the shade under the raised car */
      var ux = Math.max(0, Math.abs(x - LIFT.x) - 0.6), uz = Math.max(0, Math.abs(z - LIFT.z) - 1.8);
      sum *= 1 - 0.45 * Math.exp(-(ux * ux + uz * uz) / 0.5);
      /* and under the service cart */
      var kx = Math.max(0, Math.abs(x + 1.45) - 0.35), kz = Math.max(0, Math.abs(z - 0.5) - 0.5);
      sum *= 1 - 0.3 * Math.exp(-(kx * kx + kz * kz) / 0.35);
    }
    return Math.min(1.25, sum);
  }

  /* ---- parts: collected first, then one mesh per material and level ---- */

  function collector() {
    var parts = [], size = BIG;
    var color = new THREE.Color();

    function add(mat, geo, tint, uv) {
      parts.push({ mat: mat, geo: geo, tint: tint, uv: uv, size: size });
    }
    function place(geo, x, y, z, rx, ry, rz) {
      if (rx || ry || rz) geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)));
      geo.translate(x, y, z);
      return geo;
    }
    return {
      size: function (s) { size = s; },
      box: function (mat, tint, w, h, d, x, y, z, rx, ry, rz) {
        add(mat, place(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz), tint);
      },
      /* x0..x1, y0..y1, z0..z1; omit drops one box face (0 +x, 1 -x, 2 +y,
         3 -y, 4 +z, 5 -z): the room side of a wall the fracture reads is
         left to the leaf behind it, so a breach cuts through */
      block: function (mat, tint, x0, x1, y0, y1, z0, z1, omit) {
        var geo = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
        if (omit !== undefined && geo.groups[omit]) {
          var g = geo.groups[omit], idx = geo.index.array, keep = [];
          for (var i = 0; i < idx.length; i++) {
            if (i < g.start || i >= g.start + g.count) keep.push(idx[i]);
          }
          geo.setIndex(keep);
          geo.clearGroups();
        }
        add(mat, place(geo, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), tint);
      },
      rod: function (mat, tint, r, l, x, y, z, rx, ry, rz, r2, n) {
        add(mat, place(new THREE.CylinderGeometry(r2 === undefined ? r : r2, r, l, n || 12), x, y, z, rx, ry, rz), tint);
      },
      tire: function (mat, r, x, y, z, rx, ry, rz) {
        var w = r * 0.6, pts = [[0.55, -0.42], [0.62, -0.5], [0.9, -0.5], [1, -0.36], [1, 0.36], [0.9, 0.5], [0.62, 0.5], [0.55, 0.42]]
          .map(function (p) { return new THREE.Vector2(p[0] * r, p[1] * w); });
        pts.push(pts[0].clone());
        add(mat, place(new THREE.LatheGeometry(pts, 20), x, y, z, rx, ry, rz), 0x26282a);
      },
      /* a sheet w by h facing +Z before it is turned; steps for baked light */
      sheet: function (mat, tint, w, h, x, y, z, rx, ry, steps, art) {
        var n = steps || 1;
        add(mat, place(new THREE.PlaneGeometry(w, h, Math.max(1, Math.round(w * n)), Math.max(1, Math.round(h * n))),
          x, y, z, rx, ry), tint, art ? ART[art] : null);
      },
      level: function (least, mats) {
        var group = new THREE.Group(), by = {};
        parts.forEach(function (p) {
          if (p.size >= least) (by[p.mat] = by[p.mat] || []).push(p);
        });
        Object.keys(by).forEach(function (name) {
          var pos = [], nor = [], uvs = [], col = [], idx = [];
          var baked = name.indexOf('in') === 0, tile = TILE[name];
          by[name].forEach(function (p) {
            var P = p.geo.attributes.position, N = p.geo.attributes.normal, U = p.geo.attributes.uv;
            var first = pos.length / 3;
            color.set(p.tint);
            for (var i = 0; i < P.count; i++) {
              var x = P.getX(i), y = P.getY(i), z = P.getZ(i);
              var nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i);
              pos.push(x, y, z); nor.push(nx, ny, nz);
              if (p.uv) {
                uvs.push((p.uv[0] + 1 + U.getX(i) * (p.uv[2] - 2)) / 1024,
                  1 - (p.uv[1] + 1 + (1 - U.getY(i)) * (p.uv[3] - 2)) / 1024);
              } else if (tile) {
                if (Math.abs(ny) > 0.7) uvs.push(x / tile, z / tile);
                else if (Math.abs(nx) > 0.7) uvs.push(z / tile, y / tile);
                else uvs.push(x / tile, y / tile);
              } else uvs.push(U.getX(i), U.getY(i));
              var l = baked ? lit(x, y, z, nx, ny, nz) : 1;
              col.push(color.r * l, color.g * l, color.b * l);
            }
            for (var k = 0; k < p.geo.index.count; k++) idx.push(first + p.geo.index.getX(k));
          });
          var geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
          geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
          geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
          geo.setIndex(idx);
          var mesh = new THREE.Mesh(geo, mats[name]);
          mesh.name = 'garage-' + name;
          var solid = name === 'brick' || name === 'sheet' || name === 'metal';
          mesh.castShadow = solid;
          mesh.receiveShadow = solid || name === 'yard' || name === 'art';
          if (name === 'halo' || name === 'glass') mesh.raycast = function () {};
          if (name === 'halo') mesh.renderOrder = 2;
          group.add(mesh);
        });
        return group;
      }
    };
  }

  /* ---- the building ---- */

  var WHITE = 0xffffff, SLATE = 0x3d4a57, DARK = 0x22272c, STEEL = 0x9aa1a6, YELLOW = 0xf0bd1f, RED = 0xb8261c;
  var FRONT = D / 2, BACK = -D / 2;

  function shell(c) {
    c.size(BIG);
    var L = -W / 2, R = W / 2, f = FRONT;
    /* brick up to the band of steel sheet, which hides a flat roof */
    c.block('brick', WHITE, L, L + T, 0, 4, BACK, f);
    c.block('brick', WHITE, R - T, R, 0, 4, BACK, f);
    /* the back wall: a skin one fracture deep, its room-side face left to the
       leaf behind, which is its own mesh so a breach cuts through to the room */
    var SKIN = 0.14;
    c.block('brick', WHITE, L + T, R - T, 0, 4, BACK, BACK + SKIN, 4);
    c.block('inBack', WHITE, L + T, R - T, 0, 4, BACK + SKIN, BACK + T);
    c.block('brick', WHITE, L + T, R - T, DOOR, 4, f - T, f);
    [[L + T, -9.55], [SPLIT - 0.1, -5], [-0.8, 0], [4.2, 5], [9.2, R - T]].forEach(function (p) {
      c.block('brick', WHITE, p[0], p[1], 0, DOOR, f - T, f);
    });
    c.block('brick', WHITE, -9.55, SPLIT - 0.1, 2.75, DOOR, f - T, f);
    c.block('brick', WHITE, -9.55, -7.25, 0, 0.75, f - T, f);
    c.block('sheet', SLATE, L - 0.06, R + 0.06, 4, H, f - T, f + 0.06);
    c.block('sheet', SLATE, L - 0.06, R + 0.06, 4, H, BACK - 0.06, BACK + T);
    c.block('sheet', SLATE, L - 0.06, L + T, 4, H, BACK + T, f - T);
    c.block('sheet', SLATE, R - T, R + 0.06, 4, H, BACK + T, f - T);
    c.block('metal', 0x7f8583, L + T, R - T, CEIL + 0.02, CEIL + 0.3, BACK + T, f - T);
    /* coping, plinth and the strip between brick and sheet */
    [[H, 0.1, 0.13], [3.95, 0.07, 0.1]].forEach(function (b) {
      c.block('metal', DARK, L - b[2], R + b[2], b[0], b[0] + b[1], f - T, f + b[2]);
      c.block('metal', DARK, L - b[2], R + b[2], b[0], b[0] + b[1], BACK - b[2], BACK + T);
      c.block('metal', DARK, L - b[2], L + T, b[0], b[0] + b[1], BACK + T, f - T);
      c.block('metal', DARK, R - T, R + b[2], b[0], b[0] + b[1], BACK + T, f - T);
    });
    c.size(MIDDLE);
    c.block('metal', 0x77756e, L - 0.04, L, 0, 0.3, BACK, f);
    c.block('metal', 0x77756e, R, R + 0.04, 0, 0.3, BACK, f);
    c.block('metal', 0x77756e, L, R, 0, 0.3, BACK - 0.04, BACK);
    /* on the roof */
    c.box('metal', 0xa9aeb0, 1.7, 1, 1.2, 6.2, 5.45, -1.6);
    c.rod('metal', DARK, 0.42, 0.06, 6.2, 5.98, -1.6);
    c.rod('metal', STEEL, 0.13, 1.5, -1.2, 5.6, -3.6);
    c.rod('metal', DARK, 0.2, 0.1, -1.2, 6.4, -3.6, 0, 0, 0, 0.05);
    /* side and back windows, with something behind them only at the office */
    [[-1, -2.6], [-1, 1.4], [1, -2.6], [1, 0.4]].forEach(function (w) {
      sideWindow(c, w[0], w[1], w[0] > 0 || w[1] < 0);
    });
    /* back door, vent and gutter pipes */
    c.box('metal', SLATE, 1, 2.1, 0.06, -3, 1.05, BACK - 0.02);
    c.box('metal', DARK, 1.16, 2.2, 0.04, -3, 1.1, BACK - 0.01);
    c.box('metal', STEEL, 0.05, 0.16, 0.08, -2.62, 1.05, BACK - 0.08);
    c.box('metal', DARK, 1.2, 0.8, 0.06, 5, 3, BACK - 0.02);
    for (var i = 0; i < 6; i++) c.box('metal', STEEL, 1.1, 0.07, 0.07, 5, 2.68 + i * 0.13, BACK - 0.06, 0.5);
    [[L - 0.08, 4.6], [R + 0.08, 4.6], [L - 0.08, -4.6], [R + 0.08, -4.6]].forEach(function (p) {
      c.rod('metal', DARK, 0.055, 4, p[0], 2, p[1], 0, 0, 0, undefined, 8);
      c.box('metal', DARK, 0.2, 0.24, 0.2, p[0], 4, p[1]);
    });
  }

  function sideWindow(c, side, z, blind) {
    var x = side * W / 2, turn = side * Math.PI / 2;
    c.box('metal', DARK, 0.06, 1.12, 1.7, x + side * 0.02, 2.3, z);
    if (blind) {
      c.sheet('metal', 0x93a5ad, 1.54, 0.96, x + side * 0.055, 2.3, z, 0, turn);
    } else {
      c.sheet('metal', 0xd9cda8, 1.54, 0.96, x + side * 0.055, 2.3, z, 0, turn);
    }
    [-0.27, 0.27].forEach(function (d) { c.box('metal', DARK, 0.05, 1, 0.045, x + side * 0.06, 2.3, z + d); });
    c.box('metal', DARK, 0.05, 0.045, 1.6, x + side * 0.06, 2.3, z);
    c.box('metal', 0xb9b4a6, 0.2, 0.08, 1.86, x + side * 0.08, 1.7, z);
  }

  function doors(c) {
    var f = FRONT;
    BAYS.forEach(function (b, n) {
      var mid = (b[0] + b[1]) / 2, w = b[1] - b[0];
      c.size(BIG);
      /* steel frame around the opening */
      c.block('metal', DARK, b[0] - 0.02, b[0] + 0.1, 0, DOOR, f - T - 0.02, f + 0.04);
      c.block('metal', DARK, b[1] - 0.1, b[1] + 0.02, 0, DOOR, f - T - 0.02, f + 0.04);
      c.block('metal', DARK, b[0], b[1], DOOR - 0.12, DOOR + 0.02, f - T - 0.02, f + 0.04);
      if (n !== 2) {
        /* the door hangs open under the roof: its lowest section still shows */
        c.box('metal', 0xd8d6cd, w - 0.2, 0.34, 0.06, mid, DOOR - 0.27, f - 0.2);
        c.box('metal', DARK, w - 0.2, 0.04, 0.08, mid, DOOR - 0.45, f - 0.2);
        for (var s = 0; s < 4; s++) {
          c.box('inMetal', 0xd8d6cd, w - 0.2, 0.05, 0.68, mid, DOOR + 0.18, f - 0.75 - s * 0.71);
        }
        c.size(MIDDLE);
        [-1, 1].forEach(function (k) {
          c.box('inMetal', STEEL, 0.06, 0.07, 3.1, mid + k * (w / 2 - 0.04), DOOR + 0.1, f - 1.9);
          c.box('inMetal', STEEL, 0.06, DOOR, 0.07, mid + k * (w / 2 + 0.05), DOOR / 2, f - T - 0.06);
          c.box('inMetal', STEEL, 0.03, 0.75, 0.03, mid + k * (w / 2 - 0.04), DOOR + 0.5, f - 3.3);
        });
        c.rod('inMetal', DARK, 0.06, w, mid, DOOR + 0.42, f - 0.42, 0, 0, Math.PI / 2);
        c.rod('inMetal', 0x4b5257, 0.1, 1, mid - 0.8, DOOR + 0.42, f - 0.42, 0, 0, Math.PI / 2);
        c.size(SMALL);
        c.box('metal', STEEL, 0.3, 0.05, 0.05, mid, DOOR - 0.36, f - 0.14);
      }
      c.size(MIDDLE);
      c.sheet('sign', WHITE, 0.46, 0.46, b[1] + 0.4, 3.2, f + 0.015, 0, 0, 0, 'n' + (n + 1));
      [b[0] - 0.14, b[1] + 0.14].forEach(function (x) { bollard(c, x); });
    });
  }

  function bollard(c, x) {
    c.rod('metal', YELLOW, 0.085, 0.95, x, 0.475, FRONT + 0.35);
    c.rod('metal', 0x222222, 0.088, 0.12, x, 0.62, FRONT + 0.35);
    c.rod('metal', YELLOW, 0.085, 0.05, x, 0.975, FRONT + 0.35, 0, 0, 0, 0.04);
  }

  /* five sections with pressed fields, the fourth with windows */
  function closedDoor(c, mid, w) {
    var z = FRONT - 0.17, h = (DOOR - 0.12) / 5, tone = 0xd8d6cd;
    for (var s = 0; s < 5; s++) {
      var y = h * (s + 0.5);
      c.size(BIG);
      c.box('metal', tone, w, h - 0.02, 0.06, mid, y, z);
      c.size(MIDDLE);
      for (var i = 0; i < 4; i++) {
        var x = mid + (i - 1.5) * w / 4, fw = w / 4 - 0.16;
        if (s === 3) {
          c.box('metal', DARK, fw, h - 0.2, 0.03, x, y, z + 0.03);
          c.sheet('metal', 0x8fa6b0, fw - 0.1, h - 0.3, x, y, z + 0.048);
        } else {
          c.box('metal', 0xbcbab1, fw, h - 0.2, 0.012, x, y, z + 0.03);
          c.box('metal', 0xe6e4db, fw - 0.08, h - 0.28, 0.026, x, y, z + 0.034);
        }
      }
    }
    c.size(MIDDLE);
    c.box('metal', DARK, w, 0.05, 0.08, mid, 0.03, z);
    c.box('metal', 0x44494d, w, 0.014, 0.05, mid, h, z + 0.01);
    c.size(SMALL);
    c.box('metal', DARK, 0.3, 0.05, 0.05, mid, 0.42, z + 0.09);
    [-0.13, 0.13].forEach(function (d) { c.box('metal', DARK, 0.03, 0.05, 0.07, mid + d, 0.42, z + 0.05); });
    c.rod('metal', STEEL, 0.045, 0.05, mid, 1.05, z + 0.05, Math.PI / 2);
    c.box('metal', STEEL, 0.16, 0.03, 0.03, mid, 1.05, z + 0.09);
  }

  /* shop window and glass door of the office */
  function officeFront(c) {
    var z = FRONT - 0.12;
    function frame(x0, x1, y0, y1, t) {
      c.block('metal', DARK, x0, x1, y1 - t, y1, z - 0.05, z + 0.05);
      c.block('metal', DARK, x0, x1, y0, y0 + t, z - 0.05, z + 0.05);
      c.block('metal', DARK, x0, x0 + t, y0 + t, y1 - t, z - 0.05, z + 0.05);
      c.block('metal', DARK, x1 - t, x1, y0 + t, y1 - t, z - 0.05, z + 0.05);
      c.sheet('glass', WHITE, x1 - x0 - 2 * t, y1 - y0 - 2 * t, (x0 + x1) / 2, (y0 + y1) / 2, z);
    }
    c.size(BIG);
    frame(-9.55, -7.25, 0.75, 2.75, 0.07);
    c.block('metal', DARK, -7.25, -7.05, 0, 2.75, z - 0.07, z + 0.07);
    frame(-7.05, -5.7, 2.2, 2.75, 0.06);
    /* posts either side of the door, whose leaf swings (officeDoor) */
    frame(-7.05, -6.84, 0.02, 2.2, 0.05);
    frame(-5.92, -5.7, 0.02, 2.2, 0.05);
    c.size(MIDDLE);
    c.box('metal', DARK, 0.05, 1.9, 0.06, -8.4, 1.75, z);
    c.box('metal', 0xb9b4a6, 2.5, 0.08, 0.26, -8.4, 0.75, FRONT + 0.06);
    c.box('metal', 0x5b5f60, 1.5, 0.03, 0.7, -6.38, 0.035, FRONT + 0.4);
    c.sheet('sign', WHITE, 1.6, 0.39, -6.38, 3.1, FRONT + 0.03, 0, 0, 0, 'office');
    c.box('metal', DARK, 1.7, 0.48, 0.03, -6.38, 3.1, FRONT + 0.01);
    c.size(SMALL);
    c.box('metal', STEEL, 0.4, 0.06, 0.06, -5.98, 2.13, z + 0.08);
    c.sheet('art', WHITE, 0.33, 0.44, -6.3, 1.45, z + 0.012, 0, 0, 0, 'hours');
    c.sheet('sign', WHITE, 0.8, 0.36, -8.95, 2.35, z - 0.06, 0, 0, 0, 'open');
  }

  function officeDoor() {
    var hinge = new THREE.Group(), frame = new THREE.MeshStandardMaterial({ color: DARK, roughness: 0.6 });
    var pane = new THREE.MeshStandardMaterial({ color: 0x8fb4c4, transparent: true, opacity: 0.25,
      depthWrite: false, roughness: 0.1 });
    var steel = new THREE.MeshStandardMaterial({ color: STEEL, roughness: 0.35, metalness: 0.6 });
    function part(w, h, d, m, x, y, z) {
      var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      hinge.add(mesh);
    }
    hinge.name = 'front-door';
    hinge.position.set(-6.841, FLOOR, FRONT - 0.12);
    [0.05, 0.872].forEach(function (x) { part(0.1, 2.16, 0.05, frame, x, 1.09, 0); });
    [0.08, 2.12].forEach(function (y) { part(0.92, 0.12, 0.05, frame, 0.461, y, 0); });
    part(0.74, 1.94, 0.012, pane, 0.461, 1.1, 0);
    [-0.06, 0.06].forEach(function (z) { part(0.04, 0.7, 0.04, steel, 0.78, 1.1, z); });
    return hinge;
  }

  /* The third bay's door rolls up for somebody who comes to it on foot. It
     still stops cars (walls), so only a person brings it up. */
  function rollerDoor(c) {
    var built = collector();
    closedDoor(built, (BAYS[2][0] + BAYS[2][1]) / 2, BAYS[2][1] - BAYS[2][0] - 0.2);
    var levels = [SMALL, MIDDLE, BIG].map(function (size) { return built.level(size, c); });
    var at = new THREE.Vector3(), open = 0, last = 0, TOP = DOOR - 0.12;
    return function () {
      var door = levels.shift();
      levels.push(door);
      door.name = 'garage-roller';
      door.children[0].onBeforeRender = function () {
        var now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        var ps = RC.player && RC.player.state;
        var who = RC.lanMotion ? RC.lanMotion.walkers() : [];
        if (ps && ps.mode === 'foot' && ps.pos) who.push(ps.pos);
        /* it comes up for a friend too */
        var near = !!door.parent && who.some(function (w) {
          door.parent.worldToLocal(at.set(w.x, w.y, w.z));
          return at.x > BAYS[2][0] - 0.5 && at.x < BAYS[2][1] + 0.5 && Math.abs(at.z - FRONT) < 3;
        });
        open = Math.max(0, Math.min(1, open + (near ? dt : -dt) / 0.8));
        var shut = 1 - 0.93 * open;
        if (door.scale.y === shut) return;
        door.scale.y = shut;
        door.position.y = TOP * (1 - shut);
        door.updateMatrixWorld(true);
      };
      return door;
    };
  }

  function signs(c) {
    var f = FRONT + 0.06;
    c.size(BIG);
    /* the lit box over the bays */
    c.box('metal', DARK, 10.5, 1.32, 0.24, 2.1, 4.77, f + 0.12);
    c.sheet('sign', WHITE, 10.3, 1.247, 2.1, 4.77, f + 0.245, 0, 0, 0, 'main');
    /* the sign at the road, read from both directions */
    var px = -9.2, pz = FRONT + 4.7;
    c.box('metal', DARK, 0.3, 2.45, 1.75, px, 3.4, pz);
    [-1, 1].forEach(function (s) {
      c.sheet('sign', WHITE, 1.63, 2.272, px + s * 0.155, 3.4, pz, 0, s * Math.PI / 2, 0, 'pylon');
    });
    c.box('metal', DARK, 0.18, 2.3, 0.18, px, 1.1, pz - 0.5);
    c.box('metal', DARK, 0.18, 2.3, 0.18, px, 1.1, pz + 0.5);
    c.size(MIDDLE);
    c.box('metal', 0x8b8a84, 0.6, 0.2, 1.6, px, 0.1, pz);
    /* lamps on bent arms over the doors */
    [-8.4, -2.9, 2.1, 7.1].forEach(function (x, i) {
      var y = i ? 3.86 : 4.35;
      c.rod('metal', DARK, 0.022, 0.5, x, y + 0.02, FRONT + 0.27, Math.PI / 2, 0, 0, undefined, 8);
      c.rod('metal', DARK, 0.17, 0.16, x, y - 0.08, FRONT + 0.52, 0, 0, 0, 0.05, 16);
      c.rod('lens', WHITE, 0.13, 0.03, x, y - 0.165, FRONT + 0.52, 0, 0, 0, undefined, 14);
      c.size(BIG);
      if (i === 0 || i === 3) c.sheet('halo', 0xc0c0c0, 4.4, 4.2, x, y - 1.2, FRONT + 0.08);
      c.size(MIDDLE);
    });
    c.size(BIG);
    c.sheet('halo', 0x909090, 20, 11, 0, 0.09, FRONT + 2.6, -Math.PI / 2);
    c.sheet('halo', 0x707070, 12, 11, 0.2, 0.1, FRONT + 1.6, -Math.PI / 2);
  }

  function yard(c) {
    var f = FRONT, y = 0.025;
    c.size(BIG);
    c.sheet('yard', 0xb4b2ab, W, YARD, 0, y, f + YARD / 2, -Math.PI / 2);
    c.size(MIDDLE);
    /* one marked place in front of each bay */
    BAYS.forEach(function (b) {
      [b[0] + 0.05, b[1] - 0.05].forEach(function (x) {
        c.sheet('yard', YELLOW, 0.1, 4.4, x, y + 0.012, f + 2.9, -Math.PI / 2);
      });
    });
    /* old tires and a bin at the closed bay */
    [0, 1, 2, 3].forEach(function (i) {
      c.tire('metal', 0.33, 9.62 + (i % 2) * 0.03, 0.12 + i * 0.2, f + 0.42 + (i % 3) * 0.02);
    });
  }

  function workshop(c) {
    var x0 = SPLIT + 0.1, x1 = W / 2 - T, z0 = BACK + T, z1 = FRONT - T, mid = (x0 + x1) / 2, w = x1 - x0, d = z1 - z0;
    var zm = (z0 + z1) / 2;
    c.size(BIG);
    c.sheet('inFloor', 0xb2b0a8, w, d, mid, FLOOR, zm, -Math.PI / 2, 0, 2);
    c.sheet('inFloor', 0xb2b0a8, w, T + 0.01, mid, FLOOR, FRONT - T / 2, -Math.PI / 2, 0, 2);
    /* the working floors: parking mat, seams, wear and the strip lights
       reflected in the concrete, painted into one picture per bay */
    c.sheet('inBay', WHITE, 4.2, 9.5, -2.9, FLOOR + 0.004, 0, -Math.PI / 2, 0, 3, 'bayOpen');
    c.sheet('inBay', WHITE, 4.2, 9.5, 2.1, FLOOR + 0.004, 0, -Math.PI / 2, 0, 3, 'bayLift');
    c.sheet('inMetal', 0xc9ccca, w, d, mid, CEIL, zm, Math.PI / 2, 0, 1);
    /* walls: a blue dado under white paint */
    function wall(len, x, z, turn, nx, nz) {
      c.sheet('inWall', 0x3f6486, len, 1.3, x, 0.65, z, 0, turn, 1.5);
      c.sheet('inWall', 0xe9e6dc, len, CEIL - 1.3, x, 1.3 + (CEIL - 1.3) / 2, z, 0, turn, 1.5);
      c.box('inMetal', YELLOW, nx ? 0.012 : len, 0.07, nx ? len : 0.012, x + nx * 0.006, 1.3, z + nz * 0.006);
    }
    wall(w, mid, z0 + 0.005, 0, 0, 1);
    wall(d, x0, zm, Math.PI / 2, 1, 0);
    wall(d, x1 - 0.005, zm, -Math.PI / 2, -1, 0);
    c.sheet('inWall', 0xe9e6dc, w, CEIL - DOOR, mid, (CEIL + DOOR) / 2, z1 - 0.005, 0, Math.PI, 1);
    [[x0, -5], [-0.8, 0], [4.2, 5], [9.2, x1]].forEach(function (p) {
      c.sheet('inWall', 0xe9e6dc, p[1] - p[0], DOOR, (p[0] + p[1]) / 2, DOOR / 2, z1 - 0.005, 0, Math.PI, 1);
    });
    c.sheet('inMetal', 0xbab8af, 4.2, DOOR, 7.1, DOOR / 2, z1 - 0.004, 0, Math.PI, 1);
    c.size(MIDDLE);
    /* roof beams, tubes */
    [-3.2, 0, 3.2].forEach(function (z) { c.box('inMetal', 0x5d666c, w, 0.26, 0.14, mid, CEIL - 0.13, z); });
    LAMPS.forEach(function (l) {
      c.box('inMetal', 0xe4e6e4, 0.3, 0.06, 1.7, l[0], CEIL - 0.3, l[1]);
      [-0.07, 0.07].forEach(function (k) {
        c.rod('lens', WHITE, 0.028, 1.6, l[0] + k, CEIL - 0.35, l[1], Math.PI / 2, 0, 0, undefined, 6);
      });
    });
    /* yellow lines of the open bay, and its drain */
    [-4.75, -1.05].forEach(function (x) { c.sheet('inFloor', YELLOW, 0.1, 6.6, x, FLOOR + 0.008, 1.4, -Math.PI / 2, 0, 1); });
    c.sheet('inFloor', YELLOW, 3.8, 0.1, -2.9, FLOOR + 0.008, -1.9, -Math.PI / 2, 0, 1);
    c.sheet('inArt', WHITE, 0.9, 0.35, -2.9, FLOOR + 0.009, 2.6, -Math.PI / 2, 0, 1, 'drain');
    /* the coiled air line on its hook above the bench, and the conduit
       that feeds the strip lights, along the back wall */
    c.size(MIDDLE);
    c.sheet('inArt', WHITE, 0.55, 0.35, -3.6, 3.4, z0 + 0.03, 0, 0, 1, 'coil');
    c.rod('inMetal', 0x6b7076, 0.02, 3.8, -2.9, 4.3, z0 + 0.06, 0, 0, Math.PI / 2);
    c.size(BIG);

    bench(c, z0);
    tireRack(c, x0);
    lift(c);
    corner(c, x1, z0);
    cart(c);
  }

  function bench(c, z0) {
    var x = -2.7, w = 3.9, z = z0 + 0.36;
    c.size(MIDDLE);
    c.box('inMetal', 0x8d6a42, w, 0.08, 0.72, x, 0.92, z);
    c.box('inMetal', 0x495157, w - 0.2, 0.05, 0.6, x, 0.3, z);
    [-1, 0, 1].forEach(function (k) {
      c.box('inMetal', 0x495157, 0.08, 0.88, 0.62, x + k * (w / 2 - 0.08), 0.44, z);
    });
    c.sheet('inArt', WHITE, 2.8, 1.6, x - 0.35, 1.95, z0 + 0.03, 0, 0, 1, 'tools');
    c.box('inMetal', 0x6b4a28, 2.9, 1.7, 0.02, x - 0.35, 1.95, z0 + 0.015);
    c.sheet('inArt', WHITE, 0.5, 0.5, -0.3, 3.2, z0 + 0.03, 0, 0, 1, 'clock');
    c.sheet('inArt', WHITE, 0.75, 1, -0.3, 2.2, z0 + 0.03, 0, 0, 1, 'poster');
    c.size(SMALL);
    /* vise */
    c.box('inMetal', 0x2f5b8a, 0.2, 0.12, 0.26, x + 1.3, 1.02, z + 0.12);
    c.box('inMetal', 0x2f5b8a, 0.24, 0.12, 0.07, x + 1.3, 1.14, z + 0.06);
    c.box('inMetal', 0x2f5b8a, 0.24, 0.12, 0.07, x + 1.3, 1.14, z + 0.2);
    c.rod('inMetal', STEEL, 0.015, 0.24, x + 1.3, 1.06, z + 0.34);
    c.rod('inMetal', STEEL, 0.02, 0.2, x + 1.3, 1.06, z + 0.28, Math.PI / 2);
    /* cans, a tool box and parts bins */
    [[-1.6, 0xb8261c], [-1.42, 0x2563a8], [-1.24, 0xd8b52c], [-1.02, 0x3f7f4b]].forEach(function (p, i) {
      c.rod('inMetal', p[1], 0.065, 0.2 + (i % 2) * 0.06, x + p[0], 1.07 + (i % 2) * 0.03, z - 0.18);
    });
    c.box('inMetal', RED, 0.5, 0.2, 0.24, x - 0.2, 1.06, z);
    c.rod('inMetal', DARK, 0.014, 0.4, x - 0.2, 1.22, z, 0, 0, Math.PI / 2);
    for (var i = 0; i < 5; i++) {
      c.box('inMetal', i % 2 ? 0x2563a8 : 0xd8b52c, 0.3, 0.22, 0.42, x - 1.5 + i * 0.7, 0.44, z + 0.05);
    }
    c.rod('inMetal', STEEL, 0.06, 0.34, x + 0.62, 1.03, z + 0.05, 0, 0, Math.PI / 2);
    c.rod('inMetal', 0x6d747a, 0.11, 0.05, x + 0.62, 1.03, z + 0.05, 0, 0, Math.PI / 2);

    /* red tool chest on wheels, beside the bench */
    var tx = 0.1, tz = z0 + 0.32;
    c.size(MIDDLE);
    c.box('inMetal', RED, 0.9, 0.85, 0.5, tx, 0.56, tz);
    c.box('inMetal', RED, 0.84, 0.36, 0.42, tx, 1.18, tz - 0.02);
    c.box('inMetal', DARK, 0.92, 0.03, 0.52, tx, 1, tz);
    c.size(SMALL);
    [0.24, 0.38, 0.52, 0.68, 0.86, 1.08, 1.2, 1.3].forEach(function (y, i) {
      c.box('inMetal', 0x7d150f, i > 4 ? 0.76 : 0.82, 0.012, 0.012, tx, y - 0.045, tz + (i > 4 ? 0.19 : 0.25));
      c.box('inMetal', 0xd4d8da, i > 4 ? 0.6 : 0.66, 0.022, 0.025, tx, y + 0.01, tz + (i > 4 ? 0.2 : 0.26));
    });
    [-1, 1].forEach(function (k) {
      [-0.16, 0.16].forEach(function (q) {
        c.rod('inMetal', 0x1c1d1e, 0.07, 0.05, tx + k * 0.36, 0.1, tz + q, 0, 0, Math.PI / 2);
      });
    });
  }

  /* on the wall towards the office: three rows of tires, and a hose reel */
  function tireRack(c, x0) {
    var x = x0 + 0.38, a = -4.2, b = -0.6;
    c.size(MIDDLE);
    [a, (a + b) / 2, b].forEach(function (z) {
      [-0.26, 0.26].forEach(function (k) { c.box('inMetal', 0xc06a1d, 0.05, 2.75, 0.05, x + k, 1.375, z); });
    });
    [0.3, 1.15, 2].forEach(function (y, row) {
      [-0.2, 0.2].forEach(function (k) { c.box('inMetal', 0xc06a1d, 0.05, 0.08, b - a, x + k, y, (a + b) / 2); });
      for (var i = 0; i < 12; i++) {
        if (row === 1 && i > 8) continue;
        c.tire('inMetal', 0.34, x, y + 0.31, a + 0.2 + i * 0.29, Math.PI / 2);
      }
    });
    c.rod('inMetal', RED, 0.28, 0.2, x0 + 0.16, 2.6, 1.2, 0, 0, Math.PI / 2, undefined, 18);
    c.rod('inMetal', 0x1c1d1e, 0.2, 0.24, x0 + 0.17, 2.6, 1.2, 0, 0, Math.PI / 2, undefined, 18);
    c.size(SMALL);
    c.rod('inMetal', 0xe07b1a, 0.018, 1.5, x0 + 0.2, 1.75, 1.42);
    c.box('inMetal', STEEL, 0.05, 0.16, 0.05, x0 + 0.2, 0.95, 1.42);
    /* fire extinguisher */
    c.rod('inMetal', RED, 0.085, 0.45, x0 + 0.13, 1, 2.6);
    c.rod('inMetal', DARK, 0.04, 0.1, x0 + 0.13, 1.27, 2.6);
  }

  /* two posts with arms under a car, a pump, and the oil drain below it */
  function lift(c) {
    var blue = 0x1f5fa6;
    c.size(BIG);
    [-1, 1].forEach(function (s) {
      var x = LIFT.x + s * LIFT.post;
      c.box('inMetal', blue, 0.16, 4.1, 0.34, x + s * 0.12, 2.05, LIFT.z);
      c.box('inMetal', blue, 0.2, 4.1, 0.06, x, 2.05, LIFT.z - 0.15);
      c.box('inMetal', blue, 0.2, 4.1, 0.06, x, 2.05, LIFT.z + 0.15);
      c.size(MIDDLE);
      c.box('inMetal', 0x363c41, 0.62, 0.03, 0.8, x + s * 0.05, FLOOR + 0.015, LIFT.z);
      c.box('inMetal', YELLOW, 0.24, 0.6, 0.3, x - s * 0.05, LIFT.y + 0.1, LIFT.z);
      [-1, 1].forEach(function (k) {
        var ax = x - s * 0.42, az = LIFT.z + k * 0.62, len = Math.hypot(0.7, 1.05);
        c.box('inMetal', 0xe0a91c, 0.12, 0.1, len, ax, LIFT.y - 0.02, az, 0, -s * k * Math.atan2(0.7, 1.05));
        c.rod('inMetal', DARK, 0.08, 0.2, x - s * 0.72, LIFT.y + 0.11, LIFT.z + k * 1.08);
      });
      c.size(SMALL);
      c.rod('inMetal', 0xc9ced2, 0.02, 4, x, 2, LIFT.z, 0, 0, 0, undefined, 8);
      c.size(BIG);
    });
    c.box('inMetal', blue, LIFT.post * 2 + 0.4, 0.16, 0.26, LIFT.x, 4.16, LIFT.z);
    c.size(MIDDLE);
    c.box('inMetal', 0x2d3338, 0.2, 0.42, 0.24, LIFT.x + LIFT.post + 0.3, 1.45, LIFT.z);
    c.rod('inMetal', 0x2d3338, 0.09, 0.3, LIFT.x + LIFT.post + 0.3, 1.8, LIFT.z);
    /* what is under the car: floor pan, axles, exhaust */
    c.box('inMetal', 0x2a2d30, 1.2, 0.03, 4.1, LIFT.x, LIFT.y + 0.27, LIFT.z);
    [-1.93, 1.93].forEach(function (z) { c.box('inMetal', 0x2a2d30, 1.5, 0.03, 0.42, LIFT.x, LIFT.y + 0.3, LIFT.z + z); });
    [-1.32, 1.32].forEach(function (z) { c.rod('inMetal', 0x565c61, 0.04, 1.4, LIFT.x, LIFT.y + 0.24, LIFT.z + z, 0, 0, Math.PI / 2); });
    c.rod('inMetal', 0x8d8178, 0.03, 3, LIFT.x + 0.2, LIFT.y + 0.22, LIFT.z + 0.4, Math.PI / 2);
    c.rod('inMetal', 0x8d8178, 0.09, 0.6, LIFT.x + 0.2, LIFT.y + 0.21, LIFT.z + 0.75, Math.PI / 2);
    /* oil drain: a tank on wheels with a wide funnel */
    c.rod('inMetal', RED, 0.24, 0.6, LIFT.x + 0.15, 0.4, LIFT.z + 0.9, 0, 0, 0, undefined, 16);
    c.rod('inMetal', STEEL, 0.03, 0.55, LIFT.x + 0.15, 0.95, LIFT.z + 0.9);
    c.rod('inMetal', DARK, 0.06, 0.12, LIFT.x + 0.15, 1.24, LIFT.z + 0.9, 0, 0, 0, 0.3, 18);
    c.rod('inMetal', 0x1c1d1e, 0.26, 0.05, LIFT.x + 0.15, 0.08, LIFT.z + 0.9);
  }

  /* the closed bay: engine on a crane, compressor, drums, shelves */
  function corner(c, x1, z0) {
    var i, x, y;
    c.size(MIDDLE);
    var sx = 6.9, sw = 3.4;
    [-1, 0, 1].forEach(function (k) {
      [0.05, 0.5].forEach(function (d) { c.box('inMetal', 0x495157, 0.05, 2.7, 0.05, sx + k * (sw / 2 - 0.03), 1.35, z0 + d); });
    });
    [0.25, 0.95, 1.65, 2.35].forEach(function (yy) { c.box('inMetal', 0x8a9196, sw, 0.04, 0.55, sx, yy, z0 + 0.28); });
    var tones = [0xb99058, 0x2563a8, 0xdaba80, 0xb8261c, 0x9f6140, 0xe4e0d2, 0x3f7f4b];
    [0.25, 0.95, 1.65, 2.35].forEach(function (yy, row) {
      for (i = 0; i < 7; i++) {
        var h = 0.22 + ((i * 5 + row * 3) % 4) * 0.08;
        c.box('inMetal', tones[(i * 3 + row * 2) % 7], 0.36, h, 0.36, sx - sw / 2 + 0.3 + i * 0.47, yy + 0.02 + h / 2, z0 + 0.3);
      }
    });
    /* drums with a label */
    [[x1 - 0.4, -2.6, 0x2a4f86], [x1 - 0.4, -1.9, 0x2a4f86], [x1 - 0.42, -1.2, 0x7d2018]].forEach(function (p) {
      c.rod('inMetal', p[2], 0.29, 0.88, p[0], 0.47, p[1], 0, 0, 0, undefined, 18);
      [0.05, 0.33, 0.61, 0.9].forEach(function (yy) { c.rod('inMetal', p[2], 0.302, 0.03, p[0], yy, p[1], 0, 0, 0, undefined, 18); });
    });
    c.size(SMALL);
    c.sheet('inArt', WHITE, 0.4, 0.13, x1 - 0.71, 0.47, -2.6, 0, -Math.PI / 2, 1, 'label');
    c.sheet('inArt', WHITE, 0.4, 0.13, x1 - 0.71, 0.47, -1.9, 0, -Math.PI / 2, 1, 'label');
    c.size(MIDDLE);
    /* compressor */
    c.rod('inMetal', 0x2563a8, 0.27, 1.2, x1 - 0.45, 0.45, 0.6, Math.PI / 2, 0, 0, undefined, 18);
    c.box('inMetal', 0x2d3338, 0.3, 0.3, 0.4, x1 - 0.45, 0.87, 0.35);
    c.rod('inMetal', DARK, 0.2, 0.06, x1 - 0.68, 0.9, 0.85, 0, 0, Math.PI / 2, undefined, 18);
    c.sheet('inArt', WHITE, 0.3, 0.15, x1 - 0.74, 0.72, 0.4, 0, -Math.PI / 2, 1, 'dials');
    /* crane with an engine on its chain */
    x = 6.2; y = -0.4;
    [-0.42, 0.42].forEach(function (k) { c.box('inMetal', YELLOW, 0.09, 0.09, 1.8, x + k, 0.14, y + 0.4); });
    c.box('inMetal', YELLOW, 0.95, 0.1, 0.12, x, 0.15, y - 0.45);
    c.box('inMetal', YELLOW, 0.11, 1.75, 0.11, x, 1.02, y - 0.45);
    c.box('inMetal', YELLOW, 0.09, 0.1, 1.55, x, 2, y + 0.24, -0.16);
    c.rod('inMetal', STEEL, 0.045, 1.05, x, 1.5, y - 0.12, 0.55);
    c.rod('inMetal', DARK, 0.018, 0.7, x, 1.72, y + 0.94, 0, 0, 0, undefined, 6);
    c.box('inMetal', 0x70777c, 0.46, 0.4, 0.6, x, 1.05, y + 0.94);
    c.box('inMetal', 0x34393d, 0.36, 0.14, 0.56, x, 1.32, y + 0.94);
    c.box('inMetal', 0x2b2e31, 0.36, 0.2, 0.5, x, 0.76, y + 0.94);
    c.size(SMALL);
    for (i = 0; i < 4; i++) {
      c.rod('inMetal', 0x8a5b3a, 0.03, 0.3, x - 0.3, 1.08, y + 0.74 + i * 0.14, 0, 0, 0.7);
    }
    c.rod('inMetal', DARK, 0.14, 0.05, x, 0.95, y + 1.27, Math.PI / 2, 0, 0, undefined, 16);
  }

  /* the mechanic's cart, pulled up in the open bay beside where the car
   * parks: drawers, a tray of tools and an impact wrench, on casters. It
   * stands clear of the drive path, and walls() stops cars and walkers
   * at it. */
  function cart(c) {
    var x = -1.45, z = 0.5, orange = 0xd2691e;
    c.size(MIDDLE);
    c.box('inMetal', orange, 0.6, 0.62, 0.85, x, 0.62, z);
    c.box('inMetal', 0x8a4a12, 0.64, 0.05, 0.89, x, 0.95, z);
    c.box('inMetal', 0x3a3d40, 0.56, 0.03, 0.8, x, 0.98, z);
    [0.38, 0.62, 0.86].forEach(function (y) {
      c.box('inMetal', 0xb5541a, 0.5, 0.16, 0.02, x, y, z + 0.43);
      c.box('inMetal', 0xd4d8da, 0.2, 0.025, 0.03, x, y + 0.04, z + 0.45);
    });
    /* on the tray: a socket rail, an impact wrench, a spray bottle, a rag */
    c.box('inMetal', 0x2b2f33, 0.3, 0.06, 0.2, x - 0.1, 1.02, z - 0.2);
    for (var i = 0; i < 4; i++) {
      c.rod('inMetal', 0xc9ced2, 0.022, 0.05, x - 0.2 + i * 0.07, 1.07, z - 0.2, 0, 0, 0, undefined, 8);
    }
    c.box('inMetal', 0x2b2f33, 0.1, 0.12, 0.26, x + 0.16, 1.05, z - 0.18, 0, 0.4);
    c.rod('inMetal', 0x8a8f94, 0.03, 0.16, x + 0.2, 1.0, z - 0.05, 0, 0, Math.PI / 2);
    c.rod('inMetal', 0x2563a8, 0.05, 0.2, x + 0.18, 1.09, z + 0.25, 0, 0, 0, undefined, 10);
    c.rod('inMetal', 0xd8d8d8, 0.02, 0.08, x + 0.18, 1.22, z + 0.25, 0, 0, 0, undefined, 8);
    c.box('inMetal', 0xb8b2a4, 0.18, 0.03, 0.24, x + 0.15, 1.0, z - 0.32, 0, 0.3);
    /* the handle and the casters */
    [-1, 1].forEach(function (k) {
      c.rod('inMetal', 0x8a8f94, 0.018, 0.5, x + k * 0.26, 1.2, z - 0.4, 0.35);
    });
    c.rod('inMetal', 0x8a8f94, 0.02, 0.54, x, 1.42, z - 0.47, 0, 0, Math.PI / 2);
    c.size(SMALL);
    [[-0.22, -0.32], [0.22, -0.32], [-0.22, 0.32], [0.22, 0.32]].forEach(function (p) {
      c.rod('inMetal', 0x1c1d1e, 0.05, 0.04, x + p[0], 0.05, z + p[1], 0, 0, Math.PI / 2, undefined, 8);
    });
  }

  function office(c) {
    var x0 = -W / 2 + T, x1 = SPLIT, z0 = -1.5, z1 = FRONT - T, mid = (x0 + x1) / 2, w = x1 - x0, d = z1 - z0;
    var zm = (z0 + z1) / 2, h = 2.9;
    c.size(BIG);
    c.sheet('inFloor', 0x8f8574, w, d + T, mid, FLOOR, zm + T / 2, -Math.PI / 2, 0, 2);
    c.sheet('inMetal', 0xe8e6de, w, d, mid, h, zm, Math.PI / 2, 0, 1);
    c.sheet('inMetal', 0xe3d3ac, w, h, mid, h / 2, z0, 0, 0, 1.5);
    c.sheet('inMetal', 0xe3d3ac, d, h, x0 + 0.005, h / 2, zm, 0, Math.PI / 2, 1.5);
    c.sheet('inMetal', 0xe3d3ac, d, h, x1 - 0.005, h / 2, zm, 0, -Math.PI / 2, 1.5);
    c.size(MIDDLE);
    /* counter with a till, chairs, a key board and a plant */
    c.box('inMetal', 0x35506b, 2.6, 1, 0.6, mid - 0.4, 0.53, 0.7);
    c.box('inMetal', 0x8d6a42, 2.75, 0.06, 0.75, mid - 0.4, 1.06, 0.7);
    c.box('inMetal', 0x24282c, 0.5, 0.34, 0.05, mid - 0.9, 1.34, 0.65, -0.15);
    c.box('inMetal', 0x24282c, 0.12, 0.1, 0.12, mid - 0.9, 1.14, 0.63);
    c.sheet('inArt', WHITE, 0.75, 1, mid + 0.9, 1.85, z0 + 0.02, 0, 0, 1, 'poster');
    c.sheet('inArt', WHITE, 0.5, 0.5, mid, 2.4, z0 + 0.02, 0, 0, 1, 'clock');
    c.box('inMetal', 0x6b4a28, 1.1, 0.7, 0.04, mid - 1, 1.8, z0 + 0.02);
    [2.2, 2.9].forEach(function (z) {
      c.box('inMetal', RED, 0.5, 0.06, 0.5, x0 + 0.42, 0.46, z);
      c.box('inMetal', RED, 0.06, 0.5, 0.5, x0 + 0.16, 0.78, z);
      [-0.2, 0.2].forEach(function (k) { c.box('inMetal', DARK, 0.4, 0.44, 0.04, x0 + 0.4, 0.23, z + k); });
    });
    c.box('lens', WHITE, 0.3, 0.04, 1.3, OFFICE_LAMP[0], h - 0.03, OFFICE_LAMP[1]);
    c.size(SMALL);
    for (var i = 0; i < 12; i++) {
      c.box('inMetal', i % 3 ? 0xd4d8da : 0xd8b52c, 0.03, 0.12, 0.02, mid - 1.38 + (i % 6) * 0.15, 1.95 - Math.floor(i / 6) * 0.28, z0 + 0.05);
    }
  }

  /* the car on the lift gets some of the lamplight around it */
  function raisedCar() {
    var vehicles = RC.models.vehicles;
    if (!vehicles || typeof vehicles.sedan !== 'function') return null;
    var car = vehicles.sedan(0x2f6b58), swapped = {};
    car.traverse(function (o) {
      o.userData = {};
      if (o.name === 'contact-shadow') o.visible = false;
      if (!o.isMesh) return;
      o.castShadow = false;
      var list = [].concat(o.material).map(function (m) {
        if (!m.emissive || m.emissive.getHex() || m.transparent) return m;
        if (swapped[m.uuid]) return swapped[m.uuid];
        var n = swapped[m.uuid] = m.clone();
        n.emissive.copy(m.color);
        n.emissiveMap = m.map;
        glow.fill.push(n);
        return n;
      });
      o.material = Array.isArray(o.material) ? list : list[0];
    });
    car.name = 'garage-lift-car';
    car.position.set(LIFT.x, LIFT.y, LIFT.z);
    return car;
  }

  /* [middle x, middle z, whole x, whole z] of what stops a car */
  var WALLS = 7;        /* the first of walls() are walls and piers */

  function walls() {
    var f = FRONT - T / 2;
    return [
      [(-W / 2 + SPLIT + 0.1) / 2, 0, SPLIT + 0.1 + W / 2, D],                  /* office */
      [0, BACK + T / 2, W, T],
      [W / 2 - T / 2, 0, T, D],
      [(SPLIT + 0.1 - 5) / 2, f, -5 - SPLIT - 0.1, T],
      [-0.4, f, 0.8, T], [4.6, f, 0.8, T], [7.1, f, 5.4, T],                    /* piers, closed door */
      [SPLIT + 0.45, -2.4, 0.7, 3.8],                                           /* tires */
      [-2.1, -4.39, 5.4, 0.72],                                                 /* bench and chest */
      [LIFT.x - LIFT.post - 0.05, LIFT.z, 0.35, 0.4],
      [LIFT.x + LIFT.post + 0.1, LIFT.z, 0.5, 0.4],
      [LIFT.x + 0.15, LIFT.z + 0.9, 0.5, 0.5],
      [6.9, -4.45, 3.4, 0.6], [6.2, 0, 1, 1.9], [W / 2 - 0.65, -0.8, 0.8, 4.2],
      [-1.45, 0.5, 0.7, 0.95],                                        /* service cart */
      [-9.2, FRONT + 4.7, 0.6, 1.6]                                             /* road sign */
    ];
  }

  RC.models.buildings.townGarage = function () {
    var mats = makeMaterials(), c = collector();
    shell(c); doors(c); officeFront(c); signs(c); yard(c); workshop(c); office(c);

    var root = new THREE.LOD();
    root.name = 'town-garage';
    var near = c.level(SMALL, mats), mid = c.level(MIDDLE, mats), far = c.level(BIG, mats);
    var car = raisedCar();
    if (car) {
      near.add(car);
      mid.add(car.clone());
    }
    var roller = rollerDoor(mats);
    [near, mid, far].forEach(function (g, i) {
      g.add(officeDoor());
      g.name = 'town-garage-' + ['near', 'mid', 'far'][i];
      g.children[0].onBeforeRender = followDay;
      root.addLevel(g, [0, MID, FAR][i]);
    });
    [near, mid, far].forEach(function (g) { g.add(roller()); });
    followDay();

    var stops = new THREE.Group();
    stops.name = 'garage-walls';
    walls().forEach(function (w, i) {
      var o = new THREE.Group();
      o.name = 'garage-wall';
      o.userData.fitting = i >= WALLS;           /* benches, posts, the sign */
      o.position.set(w[0], 0, w[1]);
      o.userData.size = { x: w[2], z: w[3], height: CEIL };
      o.levels = [{ object: near }];      /* what a crash leaves its mark on */
      stops.add(o);
    });
    root.add(stops);

    root.userData.size = { x: W, z: D, height: H };
    root.userData.doorSide = '+z';
    root.userData.floorY = FLOOR;
    root.userData.yard = YARD;
    /* the room side of the shell's own levels: the rectangle the rooms fill
       and the name its cuttable layers share, read by interior-damage.js */
    root.userData.roomSide = { x0: -W / 2 + T, x1: W / 2 - T, z0: -D / 2 + T, z1: D / 2 - T, inner: 'garage-in' };
    if (RC.businessParts) RC.businessParts.attach(root, 'town-garage');
    return root;
  };
})();
