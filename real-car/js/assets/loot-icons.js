/* Original inventory artwork. Each loot model name, and each electronic
 * item of the houses, supplies an embedded image src for the HUD and a
 * lazily shared sRGB texture for WebGL. */
window.RC = window.RC || {};
RC.lootIcons = (function () {
  'use strict';

  function icon(art) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 48 48" ' +
      'stroke-linejoin="round" stroke-linecap="round">' + art + '</svg>';
    var src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    var map;
    return {
      src: src,
      texture: function () {
        if (!map) {
          map = new THREE.TextureLoader().load(src);
          map.colorSpace = THREE.SRGBColorSpace;
        }
        return map;
      }
    };
  }

  var pendant =
    '<path fill="#70e2ff" stroke="#fff2bf" stroke-width="2" d="M15 28l5-6h8l5 6-9 11z"/>' +
    '<path fill="#247bb6" d="M16 28h16l-8 9z"/>' +
    '<path fill="#fff" d="M16 28l5-5h4l-3 5z"/>' +
    '<path fill="#92efff" d="M22 28h5l-3 9z"/>';
  var screen =
    '<rect x="6" y="10" width="36" height="22" rx="1" fill="#276690"/>' +
    '<path fill="#62bde3" d="M6 10h23L9 32H6z"/>' +
    '<path fill="#b8edff" d="M6 10h9l-9 10z"/>' +
    '<path fill="#164066" d="M42 17v15H28z"/>';

  return {
    jewellery: icon(
      '<rect x="6" y="5" width="36" height="31" rx="5" fill="#86243b" stroke="#ffa6a1" stroke-width="2"/>' +
      '<rect x="10" y="9" width="28" height="23" rx="3" fill="#470e29"/>' +
      '<path d="M13 12Q24 33 35 12" fill="none" stroke="#fff3cb" stroke-width="3" stroke-dasharray="1 4"/>' +
      '<path fill="#bb364b" stroke="#ffce76" stroke-width="2" d="M7 30h34l3 6v6H4v-6z"/>' +
      '<path fill="#6f192a" d="M5 36h38v5H5z"/><path fill="#ffe194" d="M20 35h8v6h-8z"/>' +
      '<g transform="translate(0 -3)">' + pendant + '</g>'),

    cash: icon(
      '<g transform="rotate(-14 24 24)">' +
      '<rect x="5" y="17" width="38" height="21" rx="2" fill="#93b88e" stroke="#dceccb" stroke-width="2"/>' +
      '<path stroke="#376449" stroke-width="2" d="M6 34h36"/>' +
      '<rect x="5" y="10" width="38" height="21" rx="2" fill="#36734d" stroke="#dcf3bf" stroke-width="2"/>' +
      '<path fill="#98d395" d="M12 13h24q0 4 4 4v7q-4 0-4 4H12q0-4-4-4v-7q4 0 4-4"/>' +
      '<circle cx="26" cy="20.5" r="6" fill="#34704b"/><circle cx="36" cy="20" r="2" fill="#34704b"/>' +
      '<path fill="#ffe0a1" d="M13 9h7v30h-7z"/><path fill="#ed9931" d="M15 9h3v30h-3z"/></g>'),

    tv: icon(
      '<path d="M13 33l-5 6m27-6 5 6" stroke="#c5d6e2" stroke-width="4"/>' +
      '<g transform="translate(-1 3) scale(1.042 .88)"><rect x="3" y="7" width="42" height="28" rx="2" fill="#101a25" stroke="#c5d6e2" stroke-width="2"/>' +
      screen + '<circle cx="40" cy="34" r="1.2" fill="#80ffac"/></g>'),

    electronics: icon(
      '<path fill="#e1eaf2" d="M5 12h10l4-6h12l4 6h8v8H5z"/>' +
      '<rect x="3" y="14" width="42" height="26" rx="4" fill="#354658" stroke="#c9d9e4" stroke-width="2"/>' +
      '<path d="M8 16v21" stroke="#17212b" stroke-width="5"/>' +
      '<circle cx="26" cy="26" r="13" fill="#101824" stroke="#e1eaf2" stroke-width="2"/>' +
      '<circle cx="26" cy="26" r="9" fill="#25638a" stroke="#ff714e" stroke-width="2"/>' +
      '<circle cx="27" cy="27" r="5" fill="#15283f"/><circle cx="23" cy="22" r="3" fill="#c0faff"/>'),

    laptop: icon(
      '<rect x="6" y="6" width="36" height="26" rx="2" fill="#172637" stroke="#deeaf1" stroke-width="2"/>' +
      '<g transform="translate(4 0) scale(.833 .9)">' + screen + '</g>' +
      '<path fill="#c1ccd8" stroke="#e8f4ff" stroke-width="2" d="M6 32h36l4 9H2z"/>' +
      '<path fill="#384854" d="M9 33h30l2 4H7zM20 38h8v2h-8z"/>'),

    wristwatch: icon(
      '<rect x="17" y="2" width="14" height="44" rx="3" fill="#bc7730" stroke="#ffd378" stroke-width="2"/>' +
      '<circle cx="24" cy="24" r="14" fill="#25334b" stroke="#ffdb85" stroke-width="4"/>' +
      '<path d="M24 15v9l7 4" stroke="#fff5d8" stroke-width="3" fill="none"/>' +
      '<circle cx="24" cy="24" r="2" fill="#ffbf51"/>'),

    necklace: icon(
      '<path d="M7 6Q8 21 24 25Q40 21 41 6" stroke="#ffd26a" stroke-width="4" fill="none"/>' +
      '<path d="M7 6Q8 21 24 25Q40 21 41 6" stroke="#fff6cb" stroke-dasharray="1 5" stroke-width="3" fill="none"/>' +
      '<g transform="translate(-6 -3) scale(1.25)">' + pendant + '</g>'),

    /* The electronics the houses hold, by item instead of by kind:
       'Microwave', 'Game console', 'Phone' and 'Radio' in interiors.js. */
    microwave: icon(
      '<path d="M10 40v2m28-2v2" stroke="#8797a5" stroke-width="4"/>' +
      '<rect x="3" y="9" width="42" height="30" rx="3" fill="#b9c6d0" stroke="#eef5fa" stroke-width="2"/>' +
      '<rect x="7" y="13" width="24" height="22" rx="2" fill="#141d28"/>' +
      '<rect x="10" y="16" width="18" height="16" rx="1" fill="#e79a34"/>' +
      '<path fill="#ffd67e" d="M10 16h11l-9 16h-2z"/>' +
      '<path fill="#8a3f16" stroke="#5c260c" d="M14 28c0-7 10-7 10 0z"/><rect x="11.5" y="27.5" width="15" height="2.5" rx="1.2" fill="#fff"/>' +
      '<rect x="34" y="13" width="8" height="22" rx="1" fill="#2b3a49"/>' +
      '<rect x="35.5" y="15" width="5" height="4" fill="#7dffb0"/>' +
      '<path d="M36.5 24h.1m3 0h.1m-3.2 4h.1m3 0h.1m-3.2 4h.1m3 0h.1" stroke="#dfeaf2" stroke-width="2"/>'),

    console: icon(
      '<path fill="#3f5468" stroke="#d3e1ec" stroke-width="2" d="M13 13h22c7 0 9 9 10 18 .5 6-6 8-9 3l-4-6H16l-4 6c-3 5-9.5 3-9-3 1-9 3-18 10-18z"/>' +
      '<path fill="#5f7c95" d="M14 15h20c3 0 5 2 6 4H8c1-2 3-4 6-4z"/>' +
      '<path d="M14 18v8m-4-4h8" stroke="#f2f8fc" stroke-width="3.5"/>' +
      '<circle cx="34" cy="17.5" r="2.3" fill="#ffd64f"/><circle cx="34" cy="26.5" r="2.3" fill="#5fe08a"/>' +
      '<circle cx="29.5" cy="22" r="2.3" fill="#57b8ff"/><circle cx="38.5" cy="22" r="2.3" fill="#ff6a5e"/>'),

    camera: icon(
      '<rect x="4" y="13" width="40" height="27" rx="4" fill="#101a25" stroke="#dbe7f0" stroke-width="2"/>' +
      '<path fill="#30353b" stroke="#dbe7f0" stroke-width="2" d="M15 13l3-6h12l3 6z"/>' +
      '<circle cx="24" cy="27" r="10" fill="#bcc3c8"/><circle cx="24" cy="27" r="7" fill="#1c3a55"/>' +
      '<circle cx="21" cy="24" r="2" fill="#b8edff"/><circle cx="39" cy="19" r="2" fill="#ff6a5e"/>'),

    phone: icon(
      '<rect x="12" y="2" width="24" height="44" rx="5" fill="#101a25" stroke="#dbe7f0" stroke-width="2"/>' +
      '<rect x="15" y="7" width="18" height="33" rx="1" fill="#276690"/>' +
      '<path fill="#62bde3" d="M15 7h18L15 34z"/><path fill="#b8edff" d="M15 7h8l-8 12z"/>' +
      '<g stroke="#fff" stroke-width=".6"><rect x="17" y="28" width="6" height="6" rx="1.5" fill="#5fe08a"/>' +
      '<rect x="25" y="28" width="6" height="6" rx="1.5" fill="#ff8a5c"/></g>' +
      '<path d="M21 43h6" stroke="#dbe7f0" stroke-width="1.5"/>'),

    radio: icon(
      '<path d="M32 13L41 2" stroke="#dbe7f0" stroke-width="2.5"/>' +
      '<rect x="3" y="13" width="42" height="28" rx="4" fill="#a35a2c" stroke="#ffc58a" stroke-width="2"/>' +
      '<circle cx="15" cy="27" r="9" fill="#2a1a14" stroke="#ffdcae" stroke-width="2"/>' +
      '<circle cx="15" cy="27" r="3.5" fill="#8d7363"/>' +
      '<rect x="27" y="17" width="15" height="8" rx="1" fill="#ffe9b0"/>' +
      '<path d="M37 18v6" stroke="#e0412f" stroke-width="2"/>' +
      '<circle cx="31" cy="33" r="3.5" fill="#ffd378"/><circle cx="39" cy="33" r="3.5" fill="#ffd378"/>')
  };
})();
