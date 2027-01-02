/* Real Car — the workshop's own artwork: original line drawings for the
 * category rail, the part cards, the garage emblem and the car thumbnail.
 * Everything is inline SVG on a 48 by 48 field, drawn with currentColor so
 * the stylesheet tints it; no external files, no emoji, nothing borrowed.
 *
 * RC.workshopArt = {
 *   icon(name)        a category or control icon (wrench, spray, engine,
 *                     turbo, chassis, plate, setup, transmission, compare,
 *                     close, wallet, gear)
 *   part(slot)        a detailed illustration of one catalogue slot
 *   emblem()          the garage's roundel, in its own amber and steel
 *   carSide()         a compact side silhouette of the sedan
 *   iconNames(), partNames()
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
    transmission:
      P('M9 17h30v19H9zM24 17V8') +
      '<circle cx="24" cy="5.5" r="3.2"/><circle cx="17" cy="26" r="4.5"/><circle cx="31" cy="26" r="5.5"/>' +
      P('M17 21.5v9M31 20.5v11M12 36v4M36 36v4') +
      shade('M9 17h30v19H9z')
  };

  function icon(name) {
    return wrap(ICONS[name] || ICONS.gear);
  }

  function part(slot) {
    return wrap(PARTS[slot] || PARTS.stock);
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
    emblem: emblem,
    carSide: carSide,
    iconNames: function () { return Object.keys(ICONS); },
    partNames: function () { return Object.keys(PARTS); }
  };
})();
