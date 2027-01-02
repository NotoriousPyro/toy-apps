/* Real Car — the workshop's own artwork: original line drawings for the
 * category rail and navigation, shaded studio renders for the purchase
 * cards, the garage emblem and the car thumbnail. Everything is inline
 * SVG on a 48 by 48 field (renders use 64 by 64), drawn with currentColor
 * or its own gradients so the stylesheet tints the line art; no external
 * files, no emoji, nothing borrowed.
 *
 * RC.workshopArt = {
 *   icon(name)        a category or control icon (wrench, spray, engine,
 *                     turbo, chassis, plate, setup, transmission, compare,
 *                     close, wallet, gear)
 *   part(slot)        a compact line drawing of one catalogue slot, for
 *                     navigation chips
 *   render(slot, level, id)  a shaded studio render of the slot's part for
 *                     the purchase cards; level 0 is the stock part, higher
 *                     levels take the tier's finish, id varies data-driven
 *                     parts such as the gearboxes
 *   emblem()          the garage's roundel, in its own amber and steel
 *   carSide()         a compact side silhouette of the sedan
 *   iconNames(), partNames(), renderNames()
 * } */
window.RC = window.RC || {};
RC.workshopArt = (function () {
  'use strict';

  function wrap(inner) {
    return '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
      inner + '</svg>';
  }

  /* a soft filled shape under the lines, so parts read as objects */
  function shade(d, opacity) {
    return '<path d="' + d + '" fill="currentColor" stroke="none" opacity="' +
      (opacity == null ? 0.14 : opacity) + '"/>';
  }

  function P(d) {
    return '<path d="' + d + '"/>';
  }

  function dot(x, y, r) {
    return '<circle cx="' + x + '" cy="' + y + '" r="' + (r || 1.6) +
      '" fill="currentColor" stroke="none"/>';
  }

  /* the outline of a gear of n teeth: tips at radius r, roots `depth` inside */
  function cogPath(cx, cy, r, n, depth) {
    var d = '';
    for (var i = 0; i < n * 4; i++) {
      var a = (i / (n * 4)) * Math.PI * 2, out = i % 4 < 2 ? r : r - depth;
      d += (i ? 'L' : 'M') + (cx + Math.cos(a) * out).toFixed(2) + ' ' + (cy + Math.sin(a) * out).toFixed(2);
    }
    return d + 'z';
  }

  /* n points evenly round a circle, from the angle `turn` on */
  function around(cx, cy, r, n, turn) {
    var points = [];
    for (var i = 0; i < n; i++) {
      var a = (i / n) * Math.PI * 2 + (turn || 0);
      points.push({ x: +(cx + Math.cos(a) * r).toFixed(2), y: +(cy + Math.sin(a) * r).toFixed(2), a: a });
    }
    return points;
  }

  /* ---- category and control icons ---- */

  var ICONS = {
    wrench:
      P('M31 7a8 8 0 0 0-10.5 10.5L7 31a4.5 4.5 0 0 0 6.4 6.4L27 23.5A8 8 0 0 0 37.5 13l-6 6-5-5z') +
      dot(33, 11, 1.8),
    spray:
      P('M15 19h11v11H15zM17 30l-3 9h7l3-9M26 21h5v5h-5M18 19v-6h6v6') +
      P('M35 15l4-3M36 24h5M35 33l4 3') + dot(39, 12, 1.4) + dot(41, 24, 1.4) + dot(39, 36, 1.4),
    engine:
      P('M11 21h26v13H11zM15 21v-6h4v6M23 21v-6h4v6M31 21v-6h4v6') +
      P('M11 27H7a4 4 0 1 0 0 8h4M37 25h5M37 31h5M17 34v5h14v-5') +
      shade('M11 21h26v13H11z'),
    turbo:
      P('M24 11a13 13 0 1 0 13 13c0-5.5-4.5-9-9-9s-7.5 3.5-7.5 6.5 3 5.5 5.5 5.5') +
      P('M37 11h6v7M24 11V5M11 37l-5 5') +
      '<circle cx="24" cy="24" r="3.2"/>' + shade('M24 11a13 13 0 1 0 13 13c0-5.5-4.5-9-9-9s-7.5 3.5-7.5 6.5 3 5.5 5.5 5.5', 0.1),
    chassis:
      P('M15 7h18M24 7v7M16 14l16 4-16 4 16 4-16 4 16 4M24 30v9M15 41h18') +
      P('M19 30h10v7H19z') + shade('M19 30h10v7H19z'),
    plate:
      P('M7 13h34v22H7zM12 20h24M12 27h14') +
      dot(11, 17) + dot(37, 17) + dot(11, 31) + dot(37, 31),
    setup:
      P('M7 14h34M7 24h34M7 34h34') +
      '<circle cx="17" cy="14" r="3.4"/><circle cx="31" cy="24" r="3.4"/><circle cx="14" cy="34" r="3.4"/>',
    transmission:
      P('M24 15V9M12 29h24v11H12zM18 29v11M30 29v11M18 34h12') +
      '<circle cx="24" cy="6.5" r="3.4"/>' + shade('M12 29h24v11H12z'),
    compare:
      P('M8 17h24l-6-6M40 31H16l6 6'),
    close:
      P('M14 14l20 20M34 14L14 34'),
    wallet:
      P('M7 15h34v20H7zM7 15l4-6h26l4 6M15 25h10') +
      '<circle cx="34" cy="25" r="3.2"/>' + shade('M7 15h34v20H7z'),
    gear:
      P('M24 13a11 11 0 1 0 .1 0M24 4v5M24 39v5M4 24h5M39 24h5M10 10l3.5 3.5M34.5 34.5L38 38M38 10l-3.5 3.5M13.5 34.5L10 38') +
      '<circle cx="24" cy="24" r="3.4"/>'
  };

  /* ---- detailed part illustrations, one per catalogue slot ---- */

  var PARTS = {
    intake:
      P('M5 31h9c9 0 9-13 18-13h7M33 13v10M39 13v10M5 25v12') +
      '<circle cx="30" cy="24" r="4.5"/>' + dot(36, 15) + dot(36, 21) +
      shade('M5 31h9c9 0 9-13 18-13h7v10H19c-9 0-9 13-14 13z'),
    filter:
      P('M13 13h22v22H13zM18 13v22M23 13v22M28 13v22M33 13v22') +
      P('M13 13l-4 4v14l4 4M35 13l4 4v14l-4 4M24 8v5M24 35v5') +
      shade('M13 13h22v22H13z'),
    manifold:
      P('M5 11c9 0 9 9 17 9M5 19c9 0 9 5 17 5M5 29c9 0 9-5 17-5M5 37c9 0 9-9 17-9') +
      P('M22 11v26M30 8v32M36 8v32') + dot(33, 12) + dot(33, 36) +
      shade('M22 11h8v26h-8z'),
    exhaust:
      P('M5 15h8c7 0 7 9 14 9h3M30 17h11v14H30zM41 24h4M34 17v-5') +
      P('M33 21v6M37 21v6') + shade('M30 17h11v14H30z'),
    ecu:
      P('M10 13h28v22H10zM16 13V6M24 13V6M32 13V6') +
      P('M18 20h12v8H18zM14 31h5M29 31h5M24 28v3') +
      shade('M10 13h28v22H10z') + shade('M18 20h12v8H18z', 0.3),
    cams:
      P('M4 24h40M13 24a5 7.5 0 1 0 .1 0M25 24a5 9 0 1 0 .1 0M36 24a5 6.5 0 1 0 .1 0') +
      P('M8 24a4 4 0 1 0 .1 0M18 17v14M30 15v18') +
      shade('M13 24a5 7.5 0 1 0 .1 0M25 24a5 9 0 1 0 .1 0M36 24a5 6.5 0 1 0 .1 0', 0.22),
    pistons:
      P('M14 9h20v9H14zM14 13h20M14 16h20M16 18v9h16v-9') +
      '<circle cx="24" cy="22" r="2.6"/>' + P('M24 25l-7 13M24 25l7 13') +
      '<circle cx="24" cy="40" r="3.4"/>' + shade('M14 9h20v9H14z'),
    balancing:
      P('M5 24h38M12 24l9-11M12 24l9 11M36 24l-9-11M36 24l-9 11') +
      '<circle cx="12" cy="24" r="3.2"/><circle cx="36" cy="24" r="3.2"/>' +
      shade('M12 24a9 9 0 0 1 9-11v11zM36 24a9 9 0 0 0-9-11v11z', 0.25) +
      shade('M12 24a9 9 0 0 0 9 11V24zM36 24a9 9 0 0 1-9 11V24z', 0.25),
    turbo:
      P('M24 9a15 15 0 1 0 15 15c0-6.5-5-10.5-10.5-10.5S20 17.5 20 21s3.5 6.5 6.5 6.5') +
      P('M39 9h6v8M24 9V3M9 39l-5 5M14 14l4 4') +
      '<circle cx="24" cy="24" r="3.6"/>' +
      shade('M24 9a15 15 0 1 0 15 15c0-6.5-5-10.5-10.5-10.5S20 17.5 20 21s3.5 6.5 6.5 6.5', 0.1),
    stage:
      P('M6 38h36M11 38V29h7v9M22 38V20h7v18M33 38V11h7v27') +
      P('M36 15V6M31 11l5-5 5 5') +
      shade('M11 38V29h7v9M22 38V20h7v18M33 38V11h7v27', 0.2),
    intercooler:
      P('M13 13h22v22H13zM18 13v22M23 13v22M28 13v22M33 13v22') +
      P('M13 13l-5 4v14l5 4M35 13l5 4v14l-5 4M8 19H2M40 29h6') +
      shade('M13 13h22v22H13z'),
    tyres:
      P('M24 5a19 19 0 1 0 .1 0M24 15a9 9 0 1 0 .1 0') +
      P('M24 5v6M24 37v6M5 24h6M37 24h6M11 11l4 4M33 33l4 4M37 11l-4 4M15 33l-4 4') +
      P('M24 15l6 5M24 15l-6 5M24 15v9') +
      '<circle cx="24" cy="24" r="3"/>' +
      shade('M24 5a19 19 0 1 0 .1 0M24 15a9 9 0 1 1-.1 0', 0.12),
    suspension:
      P('M15 5h18M24 5v8M14 13l20 4-20 4 20 4-20 4 20 4M24 29v6') +
      P('M18 35h12v8H18zM15 43h18') + dot(24, 9) +
      shade('M18 35h12v8H18z'),
    stock:
      P('M9 19l15-9 15 9v17l-15 9-15-9zM9 19l15 9 15-9M24 28v17M9 19v17M39 19v17') +
      shade('M9 19l15 9 15-9v17l-15 9-15-9z', 0.1),
    flywheel:
      P(cogPath(24, 24, 20, 22, 3)) + '<circle cx="24" cy="24" r="12"/><circle cx="24" cy="24" r="4"/>' +
      around(24, 24, 8, 6).map(function (p) { return dot(p.x, p.y, 1.4); }).join(''),
    clutch:
      '<circle cx="24" cy="24" r="20"/><circle cx="24" cy="24" r="13.5"/><circle cx="24" cy="24" r="4"/>' +
      around(24, 24, 9, 4, Math.PI / 4).map(function (p) {
        return '<circle cx="' + p.x + '" cy="' + p.y + '" r="2.8"/>';
      }).join('') +
      P('M24 4v6.500M24 37.5V44M4 24h6.500M37.5 24H44'),
    pads:
      P('M5 12h16l-2 24H7zM27 12h16l-2 24H29z') + P('M9 17h8l-1 14h-6zM31 17h8l-1 14h-6z') +
      shade('M9 17h8l-1 14h-6zM31 17h8l-1 14h-6z', 0.35),
    brakes:
      '<circle cx="24" cy="24" r="19"/><circle cx="24" cy="24" r="8"/>' +
      around(24, 24, 13.5, 8).map(function (p) { return dot(p.x, p.y, 1.5); }).join('') +
      P('M31 6a22 22 0 0 1 12 14l-8 2a14 14 0 0 0-8-9z') +
      shade('M31 6a22 22 0 0 1 12 14l-8 2a14 14 0 0 0-8-9z', 0.3),
    transmission:
      P('M9 17h30v19H9zM24 17V8') +
      '<circle cx="24" cy="5.5" r="3.2"/><circle cx="17" cy="26" r="4.5"/><circle cx="31" cy="26" r="5.5"/>' +
      P('M17 21.5v9M31 20.5v11M12 36v4M36 36v4') +
      shade('M9 17h30v19H9z')
  };

  /* ---- shaded studio renders for the purchase cards ----
   * Original inline SVG, no external files: a soft spotlight, a ground
   * shadow and shaded primitives built from gradients, so every part
   * reads as an object with its own material, shape and scale at buying
   * size. render(slot, level, id): level 0 is the stock part of the slot,
   * higher levels take that tier's finish; id lets data-driven parts
   * (the gearboxes) vary by their kind. The line drawings above stay
   * for the compact navigation icons. */

  var renderUid = 0;

  function render(slot, level, id) {
    var uid = 'wr' + (++renderUid) + '-';
    var defs = [], gi = 0;
    function stops(list) {
      return list.map(function (s) {
        return '<stop offset="' + s[0] + '" stop-color="' + s[1] + '"' +
          (s[2] == null ? '' : ' stop-opacity="' + s[2] + '"') + '/>';
      }).join('');
    }
    function lin(list, horizontal) {
      var gid = uid + 'g' + (++gi);
      defs.push('<linearGradient id="' + gid + '" x1="0" y1="0" x2="' + (horizontal ? 1 : 0) +
        '" y2="' + (horizontal ? 0 : 1) + '">' + stops(list) + '</linearGradient>');
      return 'url(#' + gid + ')';
    }
    function rad(list) {
      var gid = uid + 'g' + (++gi);
      defs.push('<radialGradient id="' + gid + '">' + stops(list) + '</radialGradient>');
      return 'url(#' + gid + ')';
    }
    var M = {
      steel: lin([[0, '#f4f8fb'], [0.3, '#bcc6d0'], [0.55, '#7e8894'], [0.8, '#b3bdc8'], [1, '#e6edf3']]),
      chrome: lin([[0, '#ffffff'], [0.25, '#ccd8e2'], [0.5, '#4c5764'], [0.75, '#eaf2f8'], [1, '#8494a3']]),
      iron: lin([[0, '#8d9299'], [0.45, '#4e5258'], [1, '#26292e']]),
      rubber: lin([[0, '#585d65'], [0.35, '#26292e'], [1, '#0d0f12']]),
      titanium: lin([[0, '#bcc5da'], [0.4, '#68728e'], [0.75, '#3c4258'], [1, '#8d95ad']]),
      amber: lin([[0, '#ffeab8'], [0.45, '#f5b01e'], [1, '#7d4f0c']]),
      copper: lin([[0, '#f4c49e'], [0.5, '#c67c4a'], [1, '#6d3c1d']]),
      plastic: lin([[0, '#606670'], [0.5, '#2f3339'], [1, '#191b1f']]),
      red: lin([[0, '#f18d76'], [0.5, '#c23c2e'], [1, '#721d13']]),
      blue: lin([[0, '#8fc5f6'], [0.5, '#3b79c1'], [1, '#173f73']]),
      paper: lin([[0, '#f0e5ca'], [0.6, '#ccb78f'], [1, '#94814f']]),
      carbon: lin([[0, '#474d56'], [0.5, '#23272c'], [1, '#101214']], true),
      gold: lin([[0, '#fff2c8'], [0.5, '#e9ba3c'], [1, '#8b6514']])
    };
    function ell(cx, cy, rx, ry, fill, op) {
      return '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '" fill="' + fill + '"' +
        (op == null ? '' : ' opacity="' + op + '"') + '/>';
    }
    function boxRect(x, y, w, h, fill, op, r) {
      return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + (r || 0) +
        '" fill="' + fill + '"' + (op == null ? '' : ' opacity="' + op + '"') + '/>';
    }
    /* vertical cylinder: body, bottom curve, lit top cap, side highlight */
    function cylV(x, y, w, h, fill, capFill) {
      var rx = w / 2, ry = w * 0.17;
      return boxRect(x, y, w, h, fill) +
        ell(x + rx, y + h, rx, ry, fill) +
        ell(x + rx, y, rx, ry, capFill || fill) +
        boxRect(x + w * 0.16, y + ry * 0.6, w * 0.13, h - ry, '#ffffff', 0.22, w * 0.06);
    }
    /* horizontal cylinder: lit top, end caps, specular band */
    function cylH(x, y, w, h, fill, capFill) {
      var ry = h / 2, rx = h * 0.17;
      return boxRect(x, y, w, h, fill) +
        ell(x, y + ry, rx, ry, capFill || fill) +
        ell(x + w, y + ry, rx, ry, capFill || fill) +
        boxRect(x + rx * 0.5, y + h * 0.16, w - rx, h * 0.14, '#ffffff', 0.3, h * 0.07);
    }
    /* isometric box: front face, top face, side face in three shades */
    function box(x, y, w, h, d, front, top, side) {
      return '<path d="M' + x + ' ' + y + 'l' + d + ' ' + (-d * 0.8) + 'h' + w + 'l' + (-d) + ' ' + (d * 0.8) +
        'z" fill="' + top + '"/>' +
        '<path d="M' + (x + w) + ' ' + y + 'l' + d + ' ' + (-d * 0.8) + 'v' + h + 'l' + (-d) + ' ' + (d * 0.8) +
        'z" fill="' + side + '"/>' +
        boxRect(x, y, w, h, front, null, 1.5);
    }
    /* bent pipe: dark body stroke with a lit core line */
    function pipe(d, w, fill) {
      return '<path d="' + d + '" fill="none" stroke="' + fill + '" stroke-width="' + w +
        '" stroke-linecap="round"/>' +
        '<path d="' + d + '" fill="none" stroke="#ffffff" stroke-opacity="0.3" stroke-width="' +
        (w * 0.32) + '" stroke-linecap="round"/>';
    }
    /* a tyre: rubber disc, tread notches, sidewall ring, rim with spokes */
    function disc(cx, cy, r, rimFill, spokes) {
      var out = ell(cx, cy, r, r, M.rubber), i, a, c, s;
      for (i = 0; i < 16; i++) {
        a = (i / 16) * Math.PI * 2; c = Math.cos(a); s = Math.sin(a);
        out += '<line x1="' + (cx + c * r * 0.87).toFixed(2) + '" y1="' + (cy + s * r * 0.87).toFixed(2) +
          '" x2="' + (cx + c * r * 0.99).toFixed(2) + '" y2="' + (cy + s * r * 0.99).toFixed(2) +
          '" stroke="#0a0c0e" stroke-width="2.4"/>';
      }
      out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + (r * 0.8).toFixed(2) +
        '" fill="none" stroke="#ffffff" stroke-opacity="0.12" stroke-width="2.6"/>';
      out += ell(cx, cy, r * 0.56, r * 0.56, rimFill);
      for (i = 0; i < (spokes || 5); i++) {
        a = (i / (spokes || 5)) * Math.PI * 2 - Math.PI / 2;
        out += '<line x1="' + (cx + Math.cos(a) * r * 0.14).toFixed(2) + '" y1="' + (cy + Math.sin(a) * r * 0.14).toFixed(2) +
          '" x2="' + (cx + Math.cos(a) * r * 0.54).toFixed(2) + '" y2="' + (cy + Math.sin(a) * r * 0.54).toFixed(2) +
          '" stroke="#1c1f24" stroke-width="3.4" stroke-linecap="round"/>';
      }
      out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + (r * 0.56).toFixed(2) +
        '" fill="none" stroke="#ffffff" stroke-opacity="0.35" stroke-width="1.4"/>';
      out += ell(cx, cy, r * 0.17, r * 0.17, M.chrome);
      for (i = 0; i < 5; i++) {
        a = (i / 5) * Math.PI * 2;
        out += ell(cx + Math.cos(a) * r * 0.3, cy + Math.sin(a) * r * 0.3, 1.1, 1.1, '#14171c');
      }
      return out;
    }
    /* coil spring around a shock shaft */
    function coil(x, y, w, h, turns, fill) {
      var d = 'M' + x + ' ' + y, step = h / (turns * 2);
      for (var i = 1; i <= turns * 2; i++) {
        d += 'L' + (x + (i % 2 ? w : 0)) + ' ' + (y + step * i).toFixed(2);
      }
      return boxRect(x + w / 2 - 1.6, y - 5, 3.2, h + 10, M.steel, null, 1.6) +
        '<path d="' + d + '" fill="none" stroke="' + fill + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>';
    }
    /* intercooler core: end tanks and a finned middle */
    function fins(x, y, w, h, n, tankFill) {
      var out = boxRect(x, y, w, h * 0.16, tankFill, null, 2) +
        boxRect(x, y + h * 0.84, w, h * 0.16, tankFill, null, 2) +
        boxRect(x + w * 0.06, y + h * 0.16, w * 0.88, h * 0.68, M.iron);
      for (var i = 1; i < n; i++) {
        var fx = x + w * 0.06 + (w * 0.88 * i) / n;
        out += '<line x1="' + fx.toFixed(2) + '" y1="' + (y + h * 0.18) + '" x2="' + fx.toFixed(2) +
          '" y2="' + (y + h * 0.82) + '" stroke="#9aa4ae" stroke-width="1"/>';
      }
      return out;
    }
    function shadow(cx, rx) { return ell(cx, 55, rx, rx * 0.24, '#000000', 0.4); }
    function glow(cx, cy, r) {
      return ell(cx, cy, r, r, rad([[0, '#ffffff', 0.13], [0.6, '#ffffff', 0.05], [1, '#ffffff', 0]]));
    }
    function bolts(cx, cy, r, n) {
      var out = '';
      for (var i = 0; i < n; i++) {
        var a = (i / n) * Math.PI * 2;
        out += ell(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 1.3, 1.3, M.steel);
      }
      return out;
    }
    var gear = null;
    if (id && typeof RC !== 'undefined' && RC.data && RC.data.gearboxes) gear = RC.data.gearboxes[id] || null;

    var art = own(slot);
    var R = art ? art.render : RENDERS[slot] || RENDERS.stock;
    var body = R.call(null, level || 0, id, gear, {
      M: M, ell: ell, rect: boxRect, cylV: cylV, cylH: cylH, box: box, pipe: pipe,
      disc: disc, coil: coil, fins: fins, shadow: shadow, glow: glow, bolts: bolts, lin: lin
    });
    return '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><defs>' + defs.join('') +
      '</defs>' + body + '</svg>';
  }

  /* one composition per slot: (level, id, gear, ctx) -> inner svg.
   * level 0 is the stock part; higher levels take the tier's finish. */
  var RENDERS = {
    stock: function (L, id, gear, c) {
      return c.glow(32, 30, 24) + c.shadow(32, 16) +
        c.box(22, 24, 20, 16, 5, c.M.plastic, c.M.steel, c.M.iron);
    },
    intake: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 25) + c.shadow(32, 16);
      var bw = L === 0 ? 16 : 20, bh = L === 0 ? 12 : 15, bx = 34 - bw / 2 + 4, by = 30 - bh / 2;
      var pipeMat = L === 0 ? M.rubber : M.blue;
      out += c.pipe('M' + bx + ' ' + (by + bh * 0.6) + 'C' + (bx - 8) + ' ' + (by + bh * 0.6) + ' ' +
        (bx - 10) + ' 44 14 46', L === 0 ? 5 : 6.5, pipeMat);
      out += c.box(bx, by, bw, bh, 5, L > 1 ? c.M.carbon : M.plastic, M.steel, M.iron);
      out += c.rect(bx + 2, by + bh * 0.45, bw - 4, 1.6, '#14171c', 0.5, 0.8) +
        c.ell(bx + bw - 4, by + 3, 1.3, 1.3, M.chrome) + c.ell(bx + 4, by + 3, 1.3, 1.3, M.chrome);
      out += c.rect(bx - 7, by + bh * 0.6 - 2.4, 3, 4.8, M.chrome, null, 1.2);
      if (L > 1) out += '<path d="M14 46l-6 4 2-6z" fill="' + M.chrome + '"/>';
      return out;
    },
    filter: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 22) + c.shadow(32, 13);
      if (L === 0) {
        out += c.cylV(24, 22, 16, 22, M.paper, M.iron) + c.ell(32, 22, 8, 2.7, M.steel) +
          c.rect(24, 42, 16, 3, M.plastic, null, 1.5);
      } else if (L === 1) {
        out += c.cylV(22, 18, 20, 28, M.blue, M.steel) + c.ell(32, 18, 10, 3.4, M.chrome) +
          c.rect(22, 44, 20, 3.4, M.chrome, null, 1.7) + c.rect(25, 24, 14, 2, '#ffffff', 0.25, 1);
      } else {
        out += c.cylV(20, 14, 24, 34, M.blue, M.chrome) + c.ell(32, 14, 12, 4, M.red) +
          c.rect(20, 46, 24, 4, M.red, null, 2) + c.rect(24, 20, 16, 2.4, '#ffffff', 0.3, 1.2) +
          c.rect(24, 30, 16, 2.4, '#ffffff', 0.18, 1.2);
      }
      return out;
    },
    manifold: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 25) + c.shadow(32, 17), i, y;
      var mat = L === 0 ? M.iron : L === 1 ? M.steel : M.chrome;
      /* four runners sweeping from the head flange into one collector */
      out += c.rect(9, 13, 5, 38, mat, null, 2);
      for (i = 0; i < 4; i++) {
        y = 17 + i * 9;
        var drop = L === 2 ? 0 : (i - 1.5) * 3;
        out += c.pipe('M14 ' + y + 'C26 ' + y + ' 30 ' + (y + 6 + drop) + ' 40 ' + (36 + drop * 0.4), 4.4, mat);
        out += c.ell(11.5, y, 1.5, 1.5, M.chrome);
      }
      out += c.cylV(38, 30, 9, 16, mat, M.chrome) + c.pipe('M42.5 46v6', 5, mat) +
        c.ell(42.5, 53, 3.4, 1.6, M.iron);
      return out;
    },
    exhaust: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 25) + c.shadow(32, 14);
      var mat = L === 0 ? M.iron : L === 1 ? M.steel : M.titanium;
      var w = L === 0 ? 26 : L === 1 ? 32 : 36, x = 32 - w / 2;
      out += c.pipe('M8 26h' + (x - 8), 5, mat) + c.cylH(x, 20, w, 14, mat, M.chrome);
      if (L === 0) {
        out += c.pipe('M' + (x + w) + ' 27h8', 4.4, M.iron);
      } else if (L === 1) {
        out += c.pipe('M' + (x + w) + ' 27h7', 5, M.chrome) + c.ell(x + w + 7, 27, 2.6, 3.4, M.chrome);
      } else {
        out += c.pipe('M' + (x + w) + ' 24h8', 4.6, M.chrome) + c.pipe('M' + (x + w) + ' 31h8', 4.6, M.chrome) +
          c.ell(x + w + 8, 24, 2.4, 3.2, M.chrome) + c.ell(x + w + 8, 31, 2.4, 3.2, M.chrome);
      }
      return out;
    },
    ecu: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 23) + c.shadow(32, 15);
      var body = L === 0 ? M.plastic : L === 1 ? M.plastic : c.M.carbon;
      out += c.box(18, 24, 28, 18, 6, body, L === 0 ? M.steel : M.red, M.iron);
      for (var i = 0; i < (L === 0 ? 2 : 3); i++) {
        out += c.rect(22 + i * 8, 17, 5, 7, M.iron, null, 1.5) + c.rect(23 + i * 8, 18, 3, 2, M.gold);
      }
      if (L > 0) out += c.rect(22, 30, 20, 5, M.red, null, 1.5) + c.rect(24, 31.5, 16, 1.6, '#ffffff', 0.3, 0.8);
      if (L > 1) { out += c.ell(24, 40, 1.4, 1.4, M.amber) + c.ell(29, 40, 1.4, 1.4, M.red) + c.ell(34, 40, 1.4, 1.4, M.amber); }
      return out;
    },
    cams: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 24) + c.shadow(32, 14);
      var mat = L === 0 ? M.iron : L === 1 ? M.steel : M.titanium, r = L === 0 ? 5.5 : L === 1 ? 7 : 8.5;
      out += c.cylH(8, 30, 46, 6, mat, M.chrome);
      [19, 31, 43].forEach(function (x) {
        out += '<ellipse cx="' + x + '" cy="33" rx="' + (r * 0.62).toFixed(2) + '" ry="' + r +
          '" fill="' + mat + '" transform="rotate(-18 ' + x + ' 33)"/>' +
          c.ell(x - r * 0.2, 33 - r * 0.35, r * 0.26, r * 0.42, '#ffffff', 0.28);
      });
      if (L > 1) {
        out += c.ell(54, 33, 4.5, 4.5, M.steel) + c.bolts(54, 33, 2.6, 5) + c.ell(54, 33, 1.4, 1.4, '#14171c');
      }
      return out;
    },
    pistons: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 22) + c.shadow(32, 13);
      var mat = L === 0 ? M.iron : L === 1 ? M.steel : M.titanium;
      out += c.cylV(21, 13, 22, 11, mat, M.chrome) + c.rect(21, 23, 22, 8, mat, null, 2) +
        c.ell(23.5, 27, 2, 3, '#14171c', 0.7) + c.ell(40.5, 27, 2, 3, '#14171c', 0.7) +
        c.pipe('M32 31v9', 5, mat) + c.ell(32, 44, 4.6, 4.6, mat) + c.ell(32, 44, 1.9, 1.9, '#14171c');
      for (var i = 0; i < 3; i++) out += c.rect(22, 15.5 + i * 2.8, 20, 1.3, '#14171c', 0.55, 0.6);
      if (L > 0) { out += c.ell(27, 14.5, 2.8, 1.5, '#14171c', 0.85) + c.ell(37, 14.5, 2.8, 1.5, '#14171c', 0.85); }
      if (L > 1) out += c.ell(32, 12.5, 8, 2.4, mat);
      return out;
    },
    balancing: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 24) + c.shadow(32, 14);
      var mat = L === 0 ? M.iron : M.steel;
      out += c.cylH(8, 30, 48, 5, mat, M.chrome);
      if (L === 0) {
        out += c.ell(18, 32.5, 6, 9, mat) + c.ell(46, 32.5, 6, 9, mat);
      } else {
        out += '<path d="M17 23.5a7 9 0 0 0 0 18l5-9z" fill="' + mat + '"/>' +
          '<path d="M47 23.5a7 9 0 0 1 0 18l-5-9z" fill="' + mat + '"/>' +
          c.ell(19, 27, 2, 3, '#ffffff', 0.22) + c.ell(45, 27, 2, 3, '#ffffff', 0.22);
      }
      out += c.ell(32, 32.5, 3.4, 3.4, M.chrome) + c.ell(32, 32.5, 1.4, 1.4, '#14171c');
      return out;
    },
    turbo: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 24) + c.shadow(32, 15);
      if (L === 0) {
        out += c.rect(20, 22, 24, 20, M.iron, null, 4) + c.bolts(32, 32, 8, 4) +
          c.pipe('M20 32h-8', 5, M.iron);
        return out;
      }
      out += c.ell(26, 30, 13, 13, M.steel) + c.ell(26, 30, 9, 9, M.iron) +
        c.ell(26, 30, 4.5, 4.5, M.chrome) +
        c.cylV(36, 22, 10, 16, M.steel, M.chrome) + c.pipe('M41 22v-8h8', 4, M.steel) +
        c.pipe('M13 30H6', 5, M.iron) + c.pipe('M39 38v8h-8', 4.4, M.steel) +
        c.ell(47, 14, 3, 3, M.chrome);
      if (L > 1) out += c.ell(26, 30, 6.5, 6.5, M.titanium) + c.bolts(26, 30, 10.5, 6);
      return out;
    },
    stage: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 25) + c.shadow(32, 15);
      var r = L === 0 ? 7 : L === 1 ? 9 : L === 2 ? 11 : 13;
      out += c.ell(28, 30, r + 4, r + 4, L === 0 ? M.iron : L > 1 ? M.titanium : M.steel) +
        c.ell(28, 30, r, r, M.iron);
      for (var i = 0; i < 8; i++) {
        var a = (i / 8) * Math.PI * 2;
        out += '<line x1="28" y1="30" x2="' + (28 + Math.cos(a) * r * 0.85).toFixed(2) + '" y2="' +
          (30 + Math.sin(a) * r * 0.85).toFixed(2) + '" stroke="' + M.chrome + '" stroke-width="2"/>';
      }
      out += c.ell(28, 30, 3, 3, M.chrome) + c.cylV(40, 24, L === 0 ? 7 : 9, L === 0 ? 11 : 14, M.steel, M.chrome);
      if (L > 1) out += c.pipe('M44 38v8h-10', 4.4, M.steel);
      if (L > 2) out += c.pipe('M44 24V14h-8', 4.4, M.chrome) + c.cylV(12, 40, 7, 8, M.amber, M.gold);
      return out;
    },
    intercooler: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 25) + c.shadow(32, 15);
      if (L === 0) {
        out += c.pipe('M12 36h14c8 0 8-8 16-8h10', 6, M.rubber) + c.ell(52, 28, 3, 4, M.steel);
        return out;
      }
      var w = L === 1 ? 30 : 42, x = 32 - w / 2, h = L === 1 ? 18 : 24, y = 32 - h / 2;
      out += c.fins(x, y, w, h, L === 1 ? 7 : 11, L === 1 ? M.steel : M.titanium) +
        c.pipe('M' + x + ' ' + (y + h / 2) + 'h-8', 5, M.rubber) +
        c.pipe('M' + (x + w) + ' ' + (y + h / 2) + 'h8', 5, M.rubber);
      if (L > 1) out += c.rect(x + 3, y + 2, w - 6, 2, '#ffffff', 0.2, 1);
      return out;
    },
    tyres: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 32, 26) + c.shadow(32, 20);
      var r = L === 0 ? 15 : L === 1 ? 16.5 : L === 2 ? 18 : 19.5;
      var rim = L === 0 ? M.steel : L === 1 ? M.steel : L === 2 ? M.chrome : M.titanium;
      out += c.disc(32, 33, r, rim, L > 1 ? 6 : 5);
      if (L > 1) out += '<circle cx="32" cy="33" r="' + (r * 0.68).toFixed(2) +
        '" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="1.6"/>';
      return out;
    },
    suspension: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 22) + c.shadow(32, 12);
      var spring = L === 0 ? M.steel : L === 1 ? M.amber : M.red;
      out += c.rect(20, 8, 24, 5, M.steel, null, 2) + c.bolts(32, 10.5, 8, 2) +
        c.coil(23, 15, 18, L === 0 ? 20 : 26, L === 0 ? 3 : 4, spring) +
        c.cylV(28, 40, 8, 12, L > 1 ? M.titanium : M.steel, M.chrome) +
        c.ell(32, 53, 6, 2.6, M.iron);
      if (L > 0) out += c.ell(32, 15, 10, 2.6, M.gold);
      if (L > 1) out += c.cylH(40, 34, 12, 6, M.titanium, M.chrome) + c.pipe('M40 37h-6', 3, M.steel);
      return out;
    },
    /* lighter with each tier: thinner, then drilled, then cut down to spokes */
    flywheel: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 25) + c.shadow(32, 17);
      var face = L === 0 ? M.iron : L === 1 ? M.steel : M.titanium, depth = L === 0 ? 7 : L === 1 ? 4.5 : 2.5;
      for (var x = 32 - depth; x < 32; x += 0.5) out += c.ell(x, 31, 20.6, 20.6, '#4e5258');
      out += '<path d="' + cogPath(32, 31, 21, 52, 1.4) + '" fill="' + M.steel + '"/>' +
        c.ell(32, 31, 18, 18, face);
      if (L === 0) out += c.ell(32, 31, 11, 11, '#14171c', 0.3);
      if (L === 1) {
        around(32, 31, 11.5, 8).forEach(function (p) { out += c.ell(p.x, p.y, 2.6, 2.6, '#14171c'); });
      }
      if (L > 1) {
        around(32, 31, 10.5, 5).forEach(function (p) { out += c.ell(p.x, p.y, 4.4, 4.4, '#14171c'); });
      }
      out += c.ell(32, 31, 6, 6, L > 1 ? M.red : M.chrome) + c.ell(32, 31, 2.2, 2.2, '#14171c');
      around(32, 31, 4.2, 6).forEach(function (p) { out += c.ell(p.x, p.y, 0.8, 0.8, '#14171c'); });
      return out;
    },
    /* the driven plate: organic lining, then copper segments, then ceramic pucks */
    clutch: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 25) + c.shadow(32, 17);
      function band(r, w, fill, dash) {
        return '<circle cx="32" cy="31" r="' + r + '" fill="none" stroke="' + fill + '" stroke-width="' + w + '"' +
          (dash ? ' stroke-dasharray="' + dash + '"' : '') + '/>';
      }
      if (L === 0) {
        out += band(17.5, 8, M.paper) + band(17.5, 8, '#14171c', '0.8 12.9');
      } else if (L === 1) {
        out += band(17.5, 8, M.steel) + band(17.5, 7, M.copper, '11 2.74');
      } else {
        around(32, 31, 18, 4, Math.PI / 4).forEach(function (p) {
          out += '<path d="M32 31L' + p.x + ' ' + p.y + '" stroke="#8d95ad" stroke-width="8"/>' +
            '<rect x="-5" y="-6" width="10" height="12" rx="2.5" fill="' + M.gold + '" transform="translate(' +
            p.x + ' ' + p.y + ') rotate(' + (p.a * 180 / Math.PI).toFixed(1) + ')"/>' +
            c.ell(p.x, p.y, 1.4, 1.4, '#3c4258');
        });
      }
      out += c.ell(32, 31, 13.5, 13.5, L > 1 ? M.titanium : M.steel);
      /* the damper springs, each lying along the circle in its window */
      around(32, 31, 8.8, L === 0 ? 4 : 6).forEach(function (p) {
        out += '<g transform="translate(' + p.x + ' ' + p.y + ') rotate(' + (p.a * 180 / Math.PI + 90).toFixed(1) + ')">' +
          c.rect(-3.6, -2.4, 7.2, 4.8, '#14171c', null, 1) +
          '<path d="M-3 1.800l1.200-3.600 1.200 3.600 1.200-3.600 1.200 3.600 1.200-3.600" fill="none" stroke="' +
          (L === 0 ? '#e6edf3' : L === 1 ? '#f5b01e' : '#f0604a') + '" stroke-width="1.100"/></g>';
      });
      out += '<path d="' + cogPath(32, 31, 5.6, 10, 1.2) + '" fill="' + M.chrome + '"/>' +
        c.ell(32, 31, 2.6, 2.6, '#14171c');
      return out;
    },
    /* a pair of pads: plain, then red compound, then slotted racing blocks */
    pads: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 25) + c.shadow(32, 18);
      var plate = L > 1 ? M.titanium : M.steel;
      var lining = L === 0 ? M.iron : L === 1 ? M.red : M.gold;
      [[4, 13], [33, 28]].forEach(function (at) {
        var x = at[0], y = at[1];
        out += c.rect(x - 2.5, y + 9, 32, 5, plate, null, 1.5) +
          '<path d="M' + x + ' ' + (y + 4) + 'q13.5-8 27 0v13l-4 3h-19l-4-3z" fill="' + plate + '"/>' +
          '<path d="M' + (x + 4) + ' ' + (y + 7) + 'q9.500-5 19 0v7l-2 2h-15l-2-2z" fill="' + lining +
          '" stroke="#14171c" stroke-width="1"/>';
        if (L > 0) out += c.rect(x + 12.7, y + 5, 1.6, 11, '#14171c', 0.85);
        if (L > 1) out += c.rect(x + 7.8, y + 6, 1.4, 10, '#14171c', 0.85) + c.rect(x + 17.8, y + 6, 1.4, 10, '#14171c', 0.85);
      });
      return out;
    },
    /* rotor and caliper: solid disc, then vented and slotted, then drilled as well */
    brakes: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 25) + c.shadow(32, 17), depth = L === 0 ? 3 : L === 1 ? 7 : 9;
      out += c.ell(32 - depth, 31, 20, 20, L === 0 ? M.iron : M.steel);
      if (L > 0) {
        /* the cooling vents between the two faces, with the vanes across them */
        out += c.ell(32 - depth * 0.7, 31, 20, 20, '#14171c') + c.ell(32 - depth * 0.3, 31, 20, 20, M.iron);
        [150, 180, 210].forEach(function (deg) {
          var cos = Math.cos(deg * Math.PI / 180), y = (31 + Math.sin(deg * Math.PI / 180) * 20).toFixed(2);
          out += '<path d="M' + (32 - depth * 0.7 + cos * 20).toFixed(2) + ' ' + y + 'h' + (depth * 0.4).toFixed(2) +
            '" stroke="#b3bdc8" stroke-width="2"/>';
        });
      }
      out += c.ell(32, 31, 20, 20, M.steel) + c.ell(32, 31, 9, 9, M.iron) + c.ell(32, 31, 3, 3, M.chrome);
      around(32, 31, 6, 5).forEach(function (p) { out += c.ell(p.x, p.y, 1.1, 1.1, M.chrome); });
      if (L > 0) {
        around(32, 31, 10.5, 6).forEach(function (p) {
          out += '<line x1="' + p.x + '" y1="' + p.y + '" x2="' + (32 + Math.cos(p.a + 0.6) * 18.5).toFixed(2) +
            '" y2="' + (31 + Math.sin(p.a + 0.6) * 18.5).toFixed(2) + '" stroke="#3a4048" stroke-width="1.5"/>';
        });
      }
      if (L > 1) {
        around(32, 31, 15, 12, 0.1).forEach(function (p) { out += c.ell(p.x, p.y, 1.5, 1.5, '#14171c'); });
      }
      /* a solid body straddling the rim, longer on the racing one */
      out += '<path d="' + (L > 1 ? 'M33 6C46 6 57 17 57 30L45 31C45 24 40 18.5 33 18z' :
        'M39 8C48 11 54 18 55 27L44 29C43 24 40 21 35.500 19z') + '" fill="' +
        (L === 0 ? M.iron : L === 1 ? M.red : M.gold) + '" stroke="#14171c" stroke-width="1.200"/>' +
        c.ell(L > 1 ? 37 : 41, L > 1 ? 12 : 15, 1.7, 1.7, M.chrome) +
        c.ell(L > 1 ? 51 : 50, L > 1 ? 26 : 24, 1.7, 1.7, M.chrome);
      return out;
    },
    transmission: function (L, id, gear, c) {
      var M = c.M, out = c.glow(32, 30, 25) + c.shadow(32, 16);
      var kind = gear && gear.kind || 'sedan';
      var w = kind === 'van' ? 34 : kind === 'sports' ? 32 : kind === 'compact' ? 26 : 30;
      var h = kind === 'van' ? 20 : kind === 'sports' ? 15 : 17;
      var x = 32 - w / 2, y = 34 - h / 2;
      if (gear && gear.cvt) {
        out += c.ell(24, 30, 7, 9, M.steel) + c.ell(42, 30, 7, 9, M.steel) +
          c.pipe('M24 21c8-6 10-6 18 0M24 39c8 6 10 6 18 0', 3.4, M.rubber) +
          c.ell(24, 30, 2.4, 2.4, M.chrome) + c.ell(42, 30, 2.4, 2.4, M.chrome) +
          c.rect(18, 44, 30, 4, M.iron, null, 2);
        return out;
      }
      var mat = gear && gear.race ? M.titanium : L === 0 ? M.iron : M.steel;
      out += c.box(x, y, w, h, 6, mat, gear && gear.race ? M.steel : M.iron, M.iron) +
        c.cylH(x - 8, 30, 8, 6, M.steel, M.chrome) +
        c.cylH(x + w, 32, 7, 5, M.steel, M.chrome);
      if (gear && gear.race) {
        for (var i = 1; i < 4; i++) out += c.rect(x + 4, y + (h * i) / 4, w - 8, 1.6, '#14171c', 0.5, 0.8);
        out += c.bolts(x + w / 2, y + h / 2, Math.min(w, h) * 0.3, 6);
      } else {
        out += c.ell(x + w * 0.3, y + h * 0.55, 4, 4, M.iron) + c.ell(x + w * 0.7, y + h * 0.55, 5, 5, M.iron);
      }
      return out;
    }
  };

  function icon(name) {
    return wrap(ICONS[name] || ICONS.gear);
  }

  /* a part family brings its own drawings (js/parts/) */
  function own(slot) {
    var family = RC.tuningParts && RC.tuningParts.family(slot);
    return family && family.art;
  }

  function part(slot) {
    var art = own(slot);
    return wrap(art ? art.part : PARTS[slot] || PARTS.stock);
  }

  /* the garage's roundel: a toothed steel ring around an amber piston */
  function emblem() {
    return '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">' +
      '<circle cx="24" cy="24" r="19.5" fill="#14171c" stroke="#9aa3ad" stroke-width="2"/>' +
      '<g stroke="#9aa3ad" stroke-width="3.2" stroke-linecap="round">' +
      '<path d="M24 1.5v4M24 42.5v4M1.5 24h4M42.5 24h4M8.2 8.2l2.8 2.8M37 37l2.8 2.8M39.8 8.2L37 11M11 37l-2.8 2.8"/>' +
      '</g>' +
      '<path d="M16.5 13.5h15v6.5h-15z" fill="#f5b01e"/>' +
      '<path d="M18.5 20h11v6h-11z" fill="#f5b01e" opacity=".72"/>' +
      '<path d="M24 26v7.5" stroke="#f5b01e" stroke-width="3" stroke-linecap="round"/>' +
      '<circle cx="24" cy="36.5" r="3.2" fill="none" stroke="#f5b01e" stroke-width="2.4"/>' +
      '<path d="M33.5 10.5l1.6 2.6 2.9.4-2.1 2 .5 2.9-2.9-1.5-2.9 1.5.5-2.9-2.1-2 2.9-.4z" fill="#f5b01e"/>' +
      '</svg>';
  }

  /* a compact side silhouette for the model strip; wheels cut out */
  function carSide() {
    return '<svg viewBox="0 0 64 30" aria-hidden="true" focusable="false">' +
      '<path fill="currentColor" fill-rule="evenodd" d="' +
      'M3 21c0-3 2-5 5-5.5l5-1C15 9 19 6 25 6h9c6 0 10 3 12 8.5l5 1c3 .5 5 2.5 5 5.5v2.5H3z' +
      'M13 23.5a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0z' +
      'M42 23.5a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0z"/>' +
      '<circle cx="17.5" cy="23.5" r="1.8" fill="#14171c"/>' +
      '<circle cx="46.5" cy="23.5" r="1.8" fill="#14171c"/>' +
      '</svg>';
  }

  return {
    icon: icon,
    part: part,
    render: render,
    emblem: emblem,
    carSide: carSide,
    iconNames: function () { return Object.keys(ICONS); },
    partNames: function () { return Object.keys(PARTS); },
    renderNames: function () { return Object.keys(RENDERS); }
  };
})();
