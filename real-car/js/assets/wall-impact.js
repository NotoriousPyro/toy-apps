/* Original transparent wall damage maps. Draw at width x height metres
 * on a lit plane just outside the wall, tint 0xaaaaaa, depthWrite false.
 * Each embedded image is shared by all impacts on that material. */
window.RC = window.RC || {};
RC.wallImpact = (function () {
  'use strict';

  function artwork(brick) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="256" ' +
      'viewBox="0 0 512 256" stroke-linejoin="round" stroke-linecap="round">';
    svg += '<defs><linearGradient id="depth" x2="0" y2="1">' +
      '<stop stop-color="#190e0a" stop-opacity=".8"/>' +
      '<stop offset=".65" stop-color="#8f6046" stop-opacity=".2"/>' +
      '<stop offset="1" stop-color="#ffe4be" stop-opacity=".65"/></linearGradient></defs>';
    var seed = brick ? 81 : 49;
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    function stroke(path, color, width, opacity) {
      svg += '<path d="' + path + '" fill="none" stroke="' + color +
        '" stroke-width="' + width + '" opacity="' + opacity + '"/>';
    }
    function chip(path, color) {
      /* Break long straight edges into flakes of varying depth. */
      path = path.replace(/[l ](-?\d+) (-?\d+)/g, function (segment, dx, dy) {
        var steps = Math.ceil(Math.hypot(dx, dy) / 5);
        var lastX = 0, lastY = 0, result = '';
        for (var n = 1; n <= steps; n++) {
          var x = n === steps ? +dx : Math.round(dx * n / steps + random() * 5 - 2.5);
          var y = n === steps ? +dy : Math.round(dy * n / steps + random() * 5 - 2.5);
          result += 'l' + (x - lastX) + ' ' + (y - lastY);
          lastX = x;
          lastY = y;
        }
        return result;
      });
      /* Sunken edge: pale lower lip, dark overhang above the exposed core. */
      svg += '<g opacity=".82"><path d="' + path + '" fill="#fff3d9" transform="translate(0 3)"/>' +
        '<path d="' + path + '" fill="#302627"/>' +
        '<path d="' + path + '" fill="' + color + '" transform="translate(2 4) scale(.993 .99)"/>' +
        '<path d="' + path + '" fill="url(#depth)"/></g>';
    }
    function crack(path) {
      svg += '<g transform="translate(1 2)">';
      stroke(path, '#fff7df', 2, 0.8);
      svg += '</g>';
      stroke(path, '#312826', 1.8, 0.85);
    }

    /* Broken paint transfer, strongest near the bumper's contact line. */
    for (var i = 0; i < 85; i++) {
      var x = 38 + Math.floor(random() * 290);
      var y = Math.round(134 + (random() - random()) * 43);
      var length = Math.round(24 + random() * 129);
      var w = 1 + i % 5;
      svg += '<path opacity=".22" fill="' + (i % 4 ? '#282323' : '#f1dcc3') +
        '" d="M' + x + ' ' + y + 'l' + Math.floor(length / 3) + ' -' + w +
        ' L' + (x + length) + ' ' + (y - 3) + 'l-' + Math.floor(length / 2) + ' ' + w + 'z"/>';
    }
    if (brick) {
      /* Short stepped fractures and separate spalls on staggered courses. */
      crack('M82 154l30 -2 5 -23 38 -1 4 -29 47 -2M307 97l5 -26 50 -2 4 -17');
      crack('M316 145l23 10 29 -1 6 24 45 -1 4 12M204 150l-5 30 -39 2 -8 19');
      chip('M156 107l11 -8 29 3 13 11 -6 12 -35 -1z', '#c26a48');
      chip('M228 102l15 -10 42 8 4 16 -13 6 -47 -2z', '#e48a5f');
      chip('M302 113l14 -13 23 4 6 12 -8 6 -31 -2z', '#a4553b');
      chip('M117 140l12 -10 34 1 10 13 -15 9 -35 -2z', '#ce7451');
      chip('M182 136l15 -7 41 2 3 12 -10 14 -37 -6z', '#9f533f');
      chip('M253 131l44 -4 13 14 -13 9 -33 4 -15 -8z', '#d17b52');
      chip('M329 133l19 -6 35 4 6 10 -16 8 -34 -1z', '#d98760');
      chip('M223 163l30 -5 17 12 -9 11 -29 -2z', '#b86447');
    } else {
      svg += '<g transform="translate(0 50) scale(1 .62)">';
      crack('M25 81l40 4 16 13 27 -1 21 19 53 12M82 98l-6 -19 -21 -19');
      crack('M127 32l26 17 -2 15 29 12 10 24 33 24M179 76l21 -6 8 -22');
      crack('M281 17l-17 27 7 15 -14 18 6 17 -18 32M270 58l24 -5 16 -17');
      crack('M305 123l34 -25 4 -17 30 -6 17 -20 40 -5M373 75l12 10 45 -5');
      crack('M334 138l40 9 25 -13 13 6 27 -14 45 2M412 140l12 21 36 10');
      crack('M273 151l31 26 11 -4 11 22 27 8 15 22M326 195l-6 21');
      crack('M205 149l-19 25 -28 5 -8 25 -24 9M159 179l-17 -9 -47 10');
      crack('M249 149l-15 32 6 20 -18 34');
      chip('M126 134l36 -19 13 3 19 -18 31 9 18 -19 37 8 7 12 34 -5 12 17 39 8 -31 14 -17 -2 -24 21 -25 -6 -17 13 -37 -13 -17 8 -22 -18 -24 3z', '#a99a87');
      chip('M173 132l42 -15 17 5 22 -14 20 12 23 -4 26 17 -12 9 -38 1 -15 11 -33 -14 -22 6z', '#726355');
      svg += '</g>';
    }
    /* Aggregate and flecks of loose paint break up the exposed patches. */
    for (var j = 0; j < 500; j++) {
      var px = Math.round(253 + (random() - random()) * 236);
      var py = Math.round(132 + (random() - random()) * 74);
      var size = 1 + Math.floor(random() * 5);
      svg += '<path opacity=".66" fill="' + (j % 3 ? '#362a27' : '#fff3d5') +
        '" d="M' + px + ' ' + py + 'l' + size + ' -2 -1 ' + size + 'z"/>';
    }
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg + '</svg>');
  }

  function mark(brick) {
    var map;
    return {
      width: 1.8, height: 0.9,
      texture: function () {
        if (!map) {
          map = new THREE.TextureLoader().load(artwork(brick));
          map.colorSpace = THREE.SRGBColorSpace;
        }
        return map;
      }
    };
  }

  return { plaster: mark(false), brick: mark(true) };
})();
