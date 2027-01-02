/* Bodies of the traffic and patrol vehicles, built in code: original work,
 * no scans. vehicles.js asks for one and adds siren lamps, shadow and size.
 *
 *   RC.models.roadCars.build(kind, color) -> THREE.Group
 *     kind   sedan, van, cruiser, ambulance, firetruck
 *     color  paint of the sedan
 *
 * Meters, +Y up, facing -Z, wheels on y = 0. Children: 'body' (all that is
 * not paint: glass, trim, lamps, livery), 'body-paint' (sedan only),
 * 'taillight', and four pivots 'wheel-front-left' ... 'wheel-back-right'.
 * userData.bar is where the light bar sits, [y, z], userData.beacon the same
 * for beacons, userData.width the width without mirrors, userData.paint the
 * paint as [r, g, b] in linear light, for the far view.
 *
 * How a body is made: its outline seen from above runs from the middle of the
 * nose along the side to the middle of the tail. Pulled up from the sill to
 * the shoulder and shaped by a profile it is the skin; wheel arches are cut
 * into its lower edge. Hood, deck and roof are filled in from their edges.
 * The cabin is a second skin of glass, with the painted pillars standing out
 * from it. Lamps, seams and lettering are patches that follow the skin.
 *
 * Every picture is in one atlas, with roughness, metalness and lamp glow in a
 * second one, so a body is one draw. Geometry is shared between cars of a
 * kind; materials are made per car. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.roadCars = (function () {
  'use strict';

  /* ---- atlas ---- */

  var SIZE = 1024;
  /* color, roughness, metalness */
  var SWATCH = {
    paint: ['#ffffff', 0.26, 0], black: ['#0d1013', 0.3, 0], white: ['#dfe4e4', 0.26, 0],
    navy: ['#3d5a80', 0.26, 0.1], red: ['#a8161a', 0.26, 0], trim: ['#17191b', 0.75, 0],
    gap: ['#050606', 0.95, 0], glass: ['#1b2830', 0.05, 0], chrome: ['#c9ced1', 0.16, 0.85],
    steel: ['#8b9196', 0.42, 0.6], rubber: ['#17181a', 0.93, 0], under: ['#08090a', 1, 0],
    amber: ['#d07a18', 0.2, 0], redLens: ['#a01218', 0.15, 0], silver: ['#b4b9bc', 0.4, 0.35],
    yellow: ['#e8c22a', 0.4, 0],
    /* panel gaps: the paint in shadow; pure black breaks into dots far away */
    gapPaint: ['#6e6e6e', 0.8, 0], gapWhite: ['#7d8486', 0.8, 0], gapNavy: ['#1c2b40', 0.8, 0],
    gapRed: ['#4a0a0c', 0.8, 0]
  };
  var SWATCHES = Object.keys(SWATCH);
  /* x, y, width, height in the atlas */
  var ART = {
    lampSedan: [0, 64, 256, 128], lampCruiser: [256, 64, 256, 128],
    lampVan: [512, 64, 256, 128], lampTruck: [768, 64, 256, 128],
    grilleSedan: [0, 192, 256, 96], grilleCruiser: [256, 192, 256, 96],
    grilleVan: [512, 192, 256, 96], grilleTruck: [768, 192, 256, 96],
    wheelSedan: [0, 288, 256, 256], wheelCruiser: [256, 288, 256, 256],
    wheelVan: [512, 288, 256, 256], wheelTruck: [768, 288, 256, 256],
    cabin: [0, 544, 512, 128], police: [512, 544, 512, 128],
    shutter: [0, 672, 256, 256], ambulance: [256, 672, 512, 96],
    star: [768, 672, 160, 160], fire: [256, 768, 256, 64],
    plate: [512, 768, 128, 64], gauges: [640, 768, 128, 64],
    tailSedan: [256, 832, 256, 96], tailCruiser: [512, 832, 256, 96],
    tailVan: [768, 832, 128, 192], tailTruck: [896, 832, 128, 192],
    unit: [256, 928, 256, 96], chevron: [512, 928, 256, 96]
  };
  var textures;

  function paintAtlas() {
    var color = document.createElement('canvas'), data = document.createElement('canvas');
    color.width = color.height = data.width = data.height = SIZE;
    var c = color.getContext('2d'), d = data.getContext('2d');
    var seed = 11;
    function rnd() { seed = seed * 16807 % 2147483647; return seed / 2147483647; }
    /* red: lamp glow, green: roughness, blue: metalness */
    function phys(rough, metal, glow) {
      return 'rgb(' + Math.round((glow || 0) * 255) + ',' + Math.round(rough * 255) + ',' +
        Math.round((metal || 0) * 255) + ')';
    }
    function rect(css, p, x, y, w, h) {
      c.fillStyle = css;
      c.fillRect(x, y, w, h);
      if (p) { d.fillStyle = p; d.fillRect(x, y, w, h); }
    }
    function disc(css, p, x, y, r) {
      [[c, css], [d, p]].forEach(function (a) {
        if (!a[1]) return;
        a[0].fillStyle = a[1];
        a[0].beginPath();
        a[0].arc(x, y, r, 0, Math.PI * 2);
        a[0].fill();
      });
    }
    function shade(x, y, w, h, stops, across) {
      var g = across ? c.createLinearGradient(x, 0, x + w, 0) : c.createLinearGradient(0, y, 0, y + h);
      stops.forEach(function (s) { g.addColorStop(s[0], s[1]); });
      c.fillStyle = g;
      c.fillRect(x, y, w, h);
    }
    function words(text, font, css, x, y, w) {
      c.font = font;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = css;
      c.fillText(text, x, y, w);
    }
    var BLACK = phys(0.6), CHROME = phys(0.15, 0.85), LENS = phys(0.08, 0);

    rect('#000', phys(1), 0, 0, SIZE, SIZE);
    SWATCHES.forEach(function (name, i) {
      var s = SWATCH[name];
      rect(s[0], phys(s[1], s[2]), i * 48, 0, 48, 64);
    });

    /* reflector lamps: a lens over chrome, bulbs in dark or bright bowls */
    function bowl(x, y, r) {
      disc('#50585c', CHROME, x, y, r);
      var g = c.createRadialGradient(x, y - r * 0.2, 1, x, y, r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.25, '#eef3f4');
      g.addColorStop(0.55, '#8d979c');
      g.addColorStop(0.85, '#dfe5e7');
      g.addColorStop(1, '#5b6468');
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
      disc(null, phys(0.1, 0.1, 1), x, y, r * 0.8);
    }
    function lamp(a, dark, amber) {
      rect('#1a1d1f', LENS, a[0], a[1], a[2], a[3]);
      shade(a[0] + 5, a[1] + 5, a[2] - 10, a[3] - 10, dark ? [[0, '#5c666b'], [0.5, '#2a3033'], [1, '#6d777b']] :
        [[0, '#dfe6e8'], [0.45, '#8f999e'], [1, '#e6ecee']]);
      if (amber) {
        shade(a[0] + a[2] - 48, a[1] + 5, 43, a[3] - 10, [[0, '#f0a348'], [0.5, '#c86a10'], [1, '#e08a24']]);
        for (var k = 0; k < 6; k++) rect('rgba(90,40,0,0.35)', null, a[0] + a[2] - 48 + k * 8, a[1] + 5, 2, a[3] - 10);
      }
    }
    lamp(ART.lampSedan, true, true);
    bowl(62, 128, 42); bowl(158, 128, 38);
    lamp(ART.lampCruiser, false, true);
    for (var i = 0; i < 24; i++) rect('rgba(70,80,85,0.35)', null, 262 + i * 8, 69, 2, 118);
    bowl(350, 128, 46);
    lamp(ART.lampVan, true, true);
    bowl(580, 128, 46); bowl(676, 128, 34);
    lamp(ART.lampTruck, true, false);
    bowl(836, 128, 50); bowl(956, 128, 50);

    /* grilles */
    var a = ART.grilleSedan;
    rect('#aeb4b8', CHROME, a[0], a[1], a[2], a[3]);
    rect('#0a0b0c', BLACK, a[0] + 7, a[1] + 8, a[2] - 14, a[3] - 16);
    for (i = 1; i < 6; i++) rect('#555c60', CHROME, a[0] + 7, a[1] + 6 + i * 14, a[2] - 14, 4);
    a = ART.grilleCruiser;
    rect('#25292c', BLACK, a[0], a[1], a[2], a[3]);
    rect('#070808', BLACK, a[0] + 8, a[1] + 8, a[2] - 16, a[3] - 16);
    for (i = 1; i < 16; i++) rect('#33383b', BLACK, a[0] + i * 16 - 2, a[1] + 8, 4, a[3] - 16);
    for (i = 1; i < 5; i++) rect('#33383b', BLACK, a[0] + 8, a[1] + i * 19 - 2, a[2] - 16, 4);
    a = ART.grilleVan;
    rect('#0a0b0c', BLACK, a[0], a[1], a[2], a[3]);
    rect('#c2c7ca', CHROME, a[0], a[1] + 4, a[2], 12);
    rect('#c2c7ca', CHROME, a[0], a[1] + 40, a[2], 14);
    rect('#c2c7ca', CHROME, a[0], a[1] + 80, a[2], 10);
    for (i = 0; i < 32; i++) rect('#1f2326', BLACK, a[0] + i * 8, a[1] + 18, 3, 20);
    a = ART.grilleTruck;
    rect('#c4c9cc', CHROME, a[0], a[1], a[2], a[3]);
    for (i = 0; i < 9; i++) rect('#15181a', BLACK, a[0] + 10, a[1] + 8 + i * 9, a[2] - 20, 5);

    /* wheels: the face inside the tyre */
    function wheel(box, draw) {
      var x = box[0] + 128, y = box[1] + 128;
      rect('#17181a', phys(0.93), box[0], box[1], 256, 256);
      draw(x, y);
    }
    function spokes(x, y, n, inner, outer, w0, w1, css, p) {
      for (var k = 0; k < n; k++) {
        [[c, css], [d, p]].forEach(function (o) {
          o[0].save();
          o[0].translate(x, y);
          o[0].rotate(k * Math.PI * 2 / n);
          o[0].fillStyle = o[1];
          o[0].beginPath();
          o[0].moveTo(-w0, -inner);
          o[0].lineTo(-w1, -outer);
          o[0].lineTo(w1, -outer);
          o[0].lineTo(w0, -inner);
          o[0].fill();
          o[0].restore();
        });
      }
    }
    function nuts(x, y, n, r, css) {
      for (var k = 0; k < n; k++) {
        var t = (k + 0.5) * Math.PI * 2 / n;
        disc(css, phys(0.4, 0.4), x + Math.sin(t) * r, y + Math.cos(t) * r, 5);
      }
    }
    var ALLOY = phys(0.3, 0.55);
    wheel(ART.wheelSedan, function (x, y) {
      disc('#aab0b4', ALLOY, x, y, 126);
      disc('#0c0d0e', phys(0.9), x, y, 112);
      disc('#3c4144', phys(0.5, 0.5), x, y, 70);
      spokes(x, y, 5, 16, 116, 25, 17, '#7e868b', ALLOY);
      spokes(x, y, 5, 16, 116, 19, 12, '#c3c9cc', ALLOY);
      disc('#aeb4b8', ALLOY, x, y, 34);
      nuts(x, y, 5, 24, '#1d2022');
      disc('#6f777c', CHROME, x, y, 14);
    });
    wheel(ART.wheelCruiser, function (x, y) {
      disc('#3a3f43', phys(0.45, 0.3), x, y, 126);
      disc('#16181a', phys(0.5, 0.2), x, y, 114);
      disc('#24282b', phys(0.45, 0.3), x, y, 96);
      for (var k = 0; k < 10; k++) {
        var t = k * Math.PI / 5;
        disc('#040505', phys(1), x + Math.sin(t) * 84, y + Math.cos(t) * 84, 12);
      }
      disc('#8b9297', CHROME, x, y, 46);
      disc('#d5dadc', CHROME, x, y, 40);
      disc('#7f878c', CHROME, x, y, 16);
    });
    wheel(ART.wheelVan, function (x, y) {
      disc('#a3a9ad', ALLOY, x, y, 126);
      disc('#101214', phys(0.9), x, y, 113);
      spokes(x, y, 10, 20, 117, 9, 13, '#757d82', ALLOY);
      spokes(x, y, 10, 20, 117, 6, 9, '#bcc2c5', ALLOY);
      disc('#a7adb1', ALLOY, x, y, 36);
      nuts(x, y, 5, 25, '#1d2022');
      disc('#565e63', CHROME, x, y, 15);
    });
    wheel(ART.wheelTruck, function (x, y) {
      disc('#c8cdd0', CHROME, x, y, 126);
      disc('#8b9297', phys(0.3, 0.7), x, y, 108);
      for (var k = 0; k < 8; k++) {
        var t = k * Math.PI / 4;
        disc('#08090a', phys(1), x + Math.sin(t) * 84, y + Math.cos(t) * 84, 14);
      }
      disc('#c0c6c9', CHROME, x, y, 58);
      nuts(x, y, 10, 47, '#59615f');
      disc('#8d9599', CHROME, x, y, 28);
    });

    /* dark glass with the seats showing behind it */
    a = ART.cabin;
    rect('#12191d', phys(0.06), a[0], a[1], a[2], a[3]);
    shade(a[0], a[1], a[2], a[3], [[0, '#0b1013'], [0.6, '#1b2529'], [1, '#0e1417']]);
    [150, 330].forEach(function (x) {
      c.fillStyle = '#070a0c';
      c.beginPath();
      c.roundRect(a[0] + x, a[1] + 26, 38, 30, 9);
      c.roundRect(a[0] + x - 10, a[1] + 62, 62, 80, 16);
      c.fill();
    });
    c.strokeStyle = '#070a0c';
    c.lineWidth = 7;
    c.beginPath();
    c.arc(a[0] + 62, a[1] + 122, 30, Math.PI, Math.PI * 1.75);
    c.stroke();

    /* lettering */
    function sheet(box, css, p) { rect(css, p, box[0], box[1], box[2], box[3]); }
    a = ART.police;
    sheet(a, SWATCH.white[0], phys(0.32));
    words('POLICE', 'bold italic 104px Arial, sans-serif', '#14181d', a[0] + 256, a[1] + 70, 480);
    a = ART.unit;
    sheet(a, SWATCH.black[0], phys(0.32));
    words('EMERGENCY 911', 'bold 34px Arial, sans-serif', '#d9dee0', a[0] + 128, a[1] + 50, 240);
    a = ART.ambulance;
    sheet(a, SWATCH.white[0], phys(0.32));
    words('AMBULANCE', 'bold 84px Arial, sans-serif', '#b3161b', a[0] + 256, a[1] + 51, 496);
    a = ART.fire;
    sheet(a, SWATCH.red[0], phys(0.3));
    words('FIRE RESCUE', 'bold 46px Arial, sans-serif', '#f0d774', a[0] + 128, a[1] + 34, 240);
    a = ART.plate;
    sheet(a, '#e9e8e0', phys(0.5));
    c.strokeStyle = '#28324a';
    c.lineWidth = 3;
    c.strokeRect(a[0] + 4, a[1] + 4, a[2] - 8, a[3] - 8);
    words('4KD 172', 'bold 30px Arial, sans-serif', '#223058', a[0] + 64, a[1] + 34, 108);
    a = ART.star;
    sheet(a, SWATCH.white[0], phys(0.32));
    c.save();
    c.translate(a[0] + 80, a[1] + 80);
    c.fillStyle = '#1d4f9c';
    for (i = 0; i < 3; i++) {
      c.fillRect(-17, -66, 34, 132);
      c.rotate(Math.PI / 3);
    }
    c.fillStyle = '#eef1f1';
    c.fillRect(-3, -44, 6, 88);
    c.restore();
    a = ART.gauges;
    sheet(a, '#9aa1a5', phys(0.35, 0.6));
    for (i = 0; i < 4; i++) {
      disc('#1c2022', phys(0.4), a[0] + 18 + i * 31, a[1] + 18, 12);
      disc('#eceeec', phys(0.4), a[0] + 18 + i * 31, a[1] + 18, 9);
      disc(i % 2 ? '#b3161b' : '#30363a', phys(0.4, 0.4), a[0] + 18 + i * 31, a[1] + 47, 10);
    }
    a = ART.shutter;
    sheet(a, '#a9afb2', phys(0.38, 0.45));
    for (i = 0; i < 16; i++) {
      shade(a[0], a[1] + i * 16, a[2], 16, [[0, '#c9ced1'], [0.7, '#9aa1a5'], [0.86, '#4d5356'], [1, '#6d7477']]);
    }
    rect('#3a4043', phys(0.4, 0.5), a[0] + 88, a[1] + 226, 80, 12);
    a = ART.chevron;
    sheet(a, SWATCH.red[0], phys(0.4));
    c.save();
    c.beginPath();
    c.rect(a[0], a[1], a[2], a[3]);
    c.clip();
    c.fillStyle = SWATCH.yellow[0];
    for (i = -1; i < 5; i++) {
      c.beginPath();
      c.moveTo(a[0] + i * 64, a[1] + 96);
      c.lineTo(a[0] + i * 64 + 32, a[1] + 96);
      c.lineTo(a[0] + i * 64 + 112, a[1]);
      c.lineTo(a[0] + i * 64 + 80, a[1]);
      c.fill();
    }
    c.restore();

    /* tail lamps: red, with a clear reversing lamp and an amber one */
    function tail(box, parts) {
      sheet(box, '#1a0608', LENS);
      parts.forEach(function (p) {
        var x = box[0] + p[1], y = box[1] + p[2];
        rect(p[0], LENS, x, y, p[3], p[4]);
        shade(x, y, p[3], p[4], [[0, 'rgba(255,255,255,0.28)'], [0.35, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.35)']]);
        for (var q = 0; q < p[3]; q += 8) rect('rgba(0,0,0,0.16)', null, x + q, y, 2, p[4]);
      });
    }
    tail(ART.tailSedan, [['#b30f16', 5, 5, 246, 50], ['#c9cfd1', 5, 59, 78, 32], ['#c26a14', 87, 59, 66, 32], ['#8f0c12', 157, 59, 94, 32]]);
    tail(ART.tailCruiser, [['#b30f16', 5, 5, 150, 86], ['#c9cfd1', 159, 5, 40, 86], ['#a30d14', 203, 5, 48, 86]]);
    tail(ART.tailVan, [['#b30f16', 5, 5, 118, 96], ['#c26a14', 5, 105, 118, 38], ['#c9cfd1', 5, 147, 118, 40]]);
    tail(ART.tailTruck, [['#b30f16', 5, 5, 118, 58], ['#c26a14', 5, 67, 118, 58], ['#c9cfd1', 5, 129, 118, 58]]);
    for (i = 0; i < 40; i++) rnd();

    function texture(canvas, srgb) {
      var t = new THREE.CanvasTexture(canvas);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    }
    return { color: texture(color, true), data: texture(data, false) };
  }

  /* ---- material ---- */

  /* The scene has no environment map. Paint, glass and chrome mirror a plain
     sky over a dark road; its colours follow the fog, so also the night. */
  var sky = {
    horizon: { get value() { return fogColor(); } }
  };
  var fallback;
  function fogColor() {
    var scene = RC.core && RC.core.scene;
    fallback = fallback || new THREE.Color(0xbfd3df);
    return scene && scene.fog ? scene.fog.color : fallback;
  }
  function mirrorSky(shader) {
    shader.uniforms.skyHorizon = sky.horizon;
    shader.fragmentShader = 'uniform vec3 skyHorizon;\n' + shader.fragmentShader
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      {
        vec3 eye = normalize(vViewPosition);
        vec3 ray = inverseTransformDirection(reflect(-eye, normal), viewMatrix);
        float gloss = 1.0 - roughnessFactor;
        gloss *= gloss;
        float rim = pow(1.0 - clamp(dot(eye, normal), 0.0, 1.0), 5.0);
        vec3 zenith = skyHorizon * vec3(0.42, 0.62, 0.92);
        vec3 seen = mix(skyHorizon, zenith, smoothstep(0.0, 0.7, ray.y));
        float blur = 0.03 + 0.5 * roughnessFactor;
        seen = mix(skyHorizon * vec3(0.20, 0.21, 0.20), seen, smoothstep(-blur, blur, ray.y));
        /* Smooth finishes — paint, glass, chrome — mirror the sky face-on as
           well as at the rim; rubber, trim and the underbody stay matte. */
        vec3 base = mix(vec3(0.16), diffuseColor.rgb, metalnessFactor);
        float face = sqrt(gloss);
        reflectedLight.indirectSpecular += seen * (base * face + (1.0 - base) * rim * 0.75 * gloss);
      }`)
      .replace('#include <emissivemap_fragment>', `#ifdef USE_ROUGHNESSMAP
      totalEmissiveRadiance *= texture2D(roughnessMap, vRoughnessMapUv).r;
      #endif`);
  }
  function mirrorKey() { return 'road-car'; }

  function material(tint) {
    textures = textures || paintAtlas();
    var m = new THREE.MeshStandardMaterial({
      map: textures.color, roughnessMap: textures.data, metalnessMap: textures.data,
      roughness: 1, metalness: 1, emissive: 0xfff0cf, emissiveIntensity: 0
    });
    if (tint !== undefined) m.color.set(tint);
    m.onBeforeCompile = mirrorSky;
    m.customProgramCacheKey = mirrorKey;
    return m;
  }
  function lampMaterial() {
    textures = textures || paintAtlas();
    var m = new THREE.MeshStandardMaterial({
      map: textures.color, roughness: 0.2, metalness: 0,
      emissive: 0xffffff, emissiveMap: textures.color, emissiveIntensity: 0.55
    });
    m.onBeforeCompile = redGlow;
    m.customProgramCacheKey = redGlowKey;
    /* parked cars and shared draws use copies: these keep the red glow */
    m.clone = function () { return lampMaterial().copy(m); };
    return m;
  }
  /* Only the red lens glows, not the reversing and amber ones. Braking
     triples the intensity: squared here, so that it stands out clearly from
     the tail lamps. */
  function redGlow(shader) {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n' +
      'totalEmissiveRadiance *= emissive.r * 1.3 * step(emissiveColor.g * 5.0, emissiveColor.r);');
  }
  function redGlowKey() { return 'roadCarRedGlow'; }

  /* ---- mesh building ---- */

  /* Look a smooth curve up in a table of [at, value]. */
  function curve(table) {
    return function (x) {
      var n = table.length;
      if (x <= table[0][0]) return table[0][1];
      if (x >= table[n - 1][0]) return table[n - 1][1];
      var i = 1;
      while (table[i][0] < x) i++;
      function slope(k) {
        if (k === 0 || k === n - 1) return 0;
        var l = (table[k][1] - table[k - 1][1]) / (table[k][0] - table[k - 1][0]);
        var r = (table[k + 1][1] - table[k][1]) / (table[k + 1][0] - table[k][0]);
        return l * r <= 0 ? 0 : 2 * l * r / (l + r);
      }
      var x0 = table[i - 1][0], h = table[i][0] - x0, t = (x - x0) / h;
      var a = slope(i - 1) * h, b = slope(i) * h, y0 = table[i - 1][1], y1 = table[i][1];
      return y0 + t * (a + t * (3 * (y1 - y0) - 2 * a - b + t * (2 * (y0 - y1) + a + b)));
    };
  }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function call(f, t) { return typeof f === 'function' ? f(t) : f; }

  function Part() { this.pos = []; this.nor = []; this.uv = []; }

  /* Four corners of a picture, or one spot of a swatch. */
  function artUv(name) {
    var a = ART[name];
    if (a) {
      return function (u, v) {
        return [(a[0] + 1 + u * (a[2] - 2)) / SIZE, 1 - (a[1] + 1 + (1 - v) * (a[3] - 2)) / SIZE];
      };
    }
    var i = SWATCHES.indexOf(name);
    if (i < 0) throw new Error('No such swatch: ' + name);
    return function () { return [(i * 48 + 24) / SIZE, 1 - 32 / SIZE]; };
  }

  /* A smooth sheet of points at(i, j), i in 0..cols, j in 0..rows. `out` is a
     point behind it; the sheet turns its face away from there. uvAt gives
     the place in the picture, from 0 to 1. */
  Part.prototype.sheet = function (cols, rows, at, art, out, uvAt) {
    var pts = [], nor = [], i, j, k, faces = 0;
    var uv = artUv(art), w = cols + 1;
    for (j = 0; j <= rows; j++) {
      for (i = 0; i <= cols; i++) {
        pts.push(at(i, j));
        nor.push([0, 0, 0]);
      }
    }
    function face(a, b, c) {
      var p = pts[a], q = pts[b], r = pts[c];
      var ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2];
      var vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
      var n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      [a, b, c].forEach(function (m) { for (var q = 0; q < 3; q++) nor[m][q] += n[q]; });
      faces += n[0] * (p[0] - out[0]) + n[1] * (p[1] - out[1]) + n[2] * (p[2] - out[2]);
    }
    var tris = [];
    for (j = 0; j < rows; j++) {
      for (i = 0; i < cols; i++) {
        k = j * w + i;
        tris.push([k, k + 1, k + w + 1], [k, k + w + 1, k + w]);
      }
    }
    tris.forEach(function (t) { face(t[0], t[1], t[2]); });
    var sign = faces < 0 ? -1 : 1, self = this;
    tris.forEach(function (t) {
      var p = pts[t[0]], q = pts[t[1]], r = pts[t[2]];
      /* the lower edge of the skin folds up into the arches: skip the folds */
      var ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2];
      var vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
      if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) < 1e-7) return;
      (sign > 0 ? t : [t[0], t[2], t[1]]).forEach(function (m) {
        var n = nor[m], l = Math.hypot(n[0], n[1], n[2]) || 1;
        self.pos.push(pts[m][0], pts[m][1], pts[m][2]);
        self.nor.push(sign * n[0] / l, sign * n[1] / l, sign * n[2] / l);
        var u = (m % w) / cols, v = Math.floor(m / w) / rows, s = uvAt ? uvAt(u, v) : [u, v];
        self.uv.push.apply(self.uv, uv(s[0], s[1]));
      });
    });
  };

  /* A box with bevelled edges, turned about its middle. `faces` can give a
     side its own picture: front, back, left, right, top. */
  Part.prototype.box = function (size, at, art, bevel, turn, faces) {
    var h = size.map(function (s) { return s / 2; });
    var b = Math.min(bevel === undefined ? 0.012 : bevel, h[0], h[1], h[2]);
    var m = new THREE.Matrix4();
    if (turn) m.makeRotationFromEuler(new THREE.Euler(turn[0], turn[1], turn[2]));
    m.setPosition(at[0], at[1], at[2]);
    var v = new THREE.Vector3(), nm = new THREE.Vector3(), self = this;
    function emit(points, art2, uvs) {
      var uv = artUv(art2);
      var a = new THREE.Vector3().fromArray(points[0]), e1 = new THREE.Vector3().fromArray(points[1]).sub(a);
      var e2 = new THREE.Vector3().fromArray(points[2]).sub(a);
      nm.crossVectors(e1, e2);
      var mid = points.reduce(function (s, p) { return s.add(v.fromArray(p)); }, new THREE.Vector3());
      var order = nm.dot(mid) < 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
      if (nm.dot(mid) < 0) nm.negate();
      nm.normalize().transformDirection(m);
      if (points.length === 3) order = order.slice(0, 3);
      order.forEach(function (o) {
        v.fromArray(points[o]).applyMatrix4(m);
        self.pos.push(v.x, v.y, v.z);
        self.nor.push(nm.x, nm.y, nm.z);
        self.uv.push.apply(self.uv, uv.apply(null, uvs ? uvs[o] : [0.5, 0.5]));
      });
    }
    var names = [['left', 'right'], ['bottom', 'top'], ['front', 'back']];
    [0, 1, 2].forEach(function (ax) {
      var p = (ax + 1) % 3, q = (ax + 2) % 3;
      [-1, 1].forEach(function (s) {
        var pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (c) {
          var o = [];
          o[ax] = s * h[ax];
          o[p] = c[0] * (h[p] - b);
          o[q] = c[1] * (h[q] - b);
          return o;
        });
        /* picture upright and readable from outside */
        var uvs = pts.map(function (o) {
          var x = o[0] / (h[0] - b || 1), y = o[1] / (h[1] - b || 1), z = o[2] / (h[2] - b || 1);
          var u = ax === 0 ? -s * z : ax === 2 ? s * x : x;
          return [(u + 1) / 2, ((ax === 1 ? -s * z : y) + 1) / 2];
        });
        emit(pts, faces && faces[names[ax][s > 0 ? 1 : 0]] || art, uvs);
        /* one bevel for each edge along p, each edge once */
        [-1, 1].forEach(function (t) {
          if (!b) return;
          var e = [-1, 1].map(function (c) {
            var o1 = [], o2 = [];
            o1[ax] = s * h[ax]; o1[p] = t * (h[p] - b); o1[q] = c * (h[q] - b);
            o2[ax] = s * (h[ax] - b); o2[p] = t * h[p]; o2[q] = c * (h[q] - b);
            return [o1, o2];
          });
          emit([e[0][0], e[0][1], e[1][1], e[1][0]], art);
        });
      });
    });
    if (b) {
      [-1, 1].forEach(function (x) { [-1, 1].forEach(function (y) { [-1, 1].forEach(function (z) {
        emit([[x * h[0], y * (h[1] - b), z * (h[2] - b)], [x * (h[0] - b), y * h[1], z * (h[2] - b)],
          [x * (h[0] - b), y * (h[1] - b), z * h[2]]], art);
      }); }); });
    }
  };

  /* A round bar between two points. */
  Part.prototype.rod = function (a, b, r, art, sides) {
    var from = new THREE.Vector3().fromArray(a), to = new THREE.Vector3().fromArray(b);
    var dir = to.clone().sub(from).normalize();
    var u = new THREE.Vector3(Math.abs(dir.y) > 0.9 ? 1 : 0, Math.abs(dir.y) > 0.9 ? 0 : 1, 0).cross(dir).normalize();
    var w = dir.clone().cross(u), n = sides || 8, self = this;
    var mid = from.clone().add(to).multiplyScalar(0.5);
    this.sheet(n, 1, function (i, j) {
      var t = i / n * Math.PI * 2, e = j ? to : from;
      return [0, 1, 2].map(function (k) {
        return e.getComponent(k) + r * (Math.cos(t) * u.getComponent(k) + Math.sin(t) * w.getComponent(k));
      });
    }, art, mid.toArray());
    [[from, -1], [to, 1]].forEach(function (e) {
      self.sheet(n, 1, function (i, j) {
        var t = i / n * Math.PI * 2;
        return [0, 1, 2].map(function (k) {
          return e[0].getComponent(k) + (j ? r : 0) * (Math.cos(t) * u.getComponent(k) + Math.sin(t) * w.getComponent(k));
        });
      }, art, mid.toArray());
    });
  };

  /* A rounded shell, such as a mirror housing. */
  Part.prototype.ball = function (at, r, art) {
    this.sheet(8, 5, function (i, j) {
      var a = i / 8 * Math.PI * 2, b = (j / 5 - 0.5) * Math.PI;
      function pow(v) { return Math.sign(v) * Math.pow(Math.abs(v), 0.7); }
      return [at[0] + r[0] * pow(Math.cos(a)) * Math.cos(b), at[1] + r[1] * pow(Math.sin(b)),
        at[2] + r[2] * pow(Math.sin(a)) * Math.cos(b)];
    }, art, at);
  };

  Part.prototype.geometry = function () {
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  };

  /* ---- the skin of a car ---- */

  var BOTH = [1, -1];

  function Skin(spec) {
    var self = this;
    this.spec = spec;
    var width = curve(spec.width), i, t;
    var top = curve(spec.shoulder), low = curve(spec.sill);
    var side = curve(spec.side), front = curve(spec.nose), rear = curve(spec.tail);
    var zf = spec.front, zr = spec.rear, rf = spec.cornerFront, rr = spec.cornerRear;
    var pts = [];

    var wf = width(zf + rf), wr = width(zr - rr);
    for (i = 0; i <= 6; i++) {
      t = i / 6;
      pts.push([t * (wf - rf), zf + spec.bowFront * (t * t - 1)]);
    }
    for (i = 1; i <= 7; i++) {
      t = (i / 8 - 1) * Math.PI / 2;
      pts.push([wf - rf + rf * Math.cos(t), zf + rf + rf * Math.sin(t)]);
    }
    this.sideFrom = pts.length;
    var zs = [];
    for (t = zf + rf; t < zr - rr; t += 0.16) zs.push(t);
    zs.push(zr - rr);
    spec.axles.forEach(function (z) {
      zs = zs.filter(function (q) { return Math.abs(q - z) > spec.arch + 0.03; });
      for (var k = 0; k <= 14; k++) zs.push(z - spec.arch * Math.cos(k / 14 * Math.PI));
      zs.push(z - spec.arch - 0.002, z + spec.arch + 0.002);
    });
    zs.sort(function (a, b) { return a - b; });
    zs.forEach(function (z) { pts.push([width(z), z]); });
    this.sideTo = pts.length - 1;
    for (i = 1; i <= 7; i++) {
      t = i / 8 * Math.PI / 2;
      pts.push([wr - rr + rr * Math.cos(t), zr - rr + rr * Math.sin(t)]);
    }
    for (i = 6; i >= 0; i--) {
      t = i / 6;
      pts.push([t * (wr - rr), zr - spec.bowRear * (t * t - 1)]);
    }
    this.pts = pts;
    var last = pts.length - 1;
    var normals = pts.map(function (p, k) {
      var a = pts[Math.max(0, k - 1)], b = pts[Math.min(last, k + 1)];
      var dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      if (k === 0) return [0, -1];
      if (k === last) return [0, 1];
      return [dz / l, -dx / l];
    });

    this.last = last;
    var run = [0];
    for (i = 1; i <= last; i++) run.push(run[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    /* between two places, by meters: points lie closer at the arches */
    this.between = function (s0, s1, u) {
      function meters(s) {
        var k = Math.min(last - 1, Math.floor(s));
        return lerp(run[k], run[k + 1], s - k);
      }
      var m = lerp(meters(s0), meters(s1), u), k = 0;
      while (k < last - 1 && run[k + 1] < m) k++;
      return k + (m - run[k]) / Math.max(1e-6, run[k + 1] - run[k]);
    };
    this.top = top;
    this.low = function (z) {
      var y = low(z);
      spec.axles.forEach(function (a) {
        var d = Math.abs(z - a);
        if (d <= spec.arch + 1e-6) y = spec.axleY + Math.sqrt(Math.max(0, spec.arch * spec.arch - d * d));
      });
      return y;
    };
    /* the point at place s along the outline, at height y, lifted off */
    this.at = function (s, y, lift) {
      s = Math.max(0, Math.min(last, s));
      var k = Math.min(last - 1, Math.floor(s)), f = s - k;
      var x = lerp(pts[k][0], pts[k + 1][0], f), z = lerp(pts[k][1], pts[k + 1][1], f);
      var nx = lerp(normals[k][0], normals[k + 1][0], f), nz = lerp(normals[k][1], normals[k + 1][1], f);
      var l = Math.hypot(nx, nz) || 1;
      nx /= l; nz /= l;
      var off = nx * nx * side(y) + nz * nz * (nz < 0 ? front(y) : rear(y)) + (lift || 0);
      if (nx > 0.7 && !spec.plain) {
        spec.axles.forEach(function (a) {
          var d = (Math.hypot(z - a, y - spec.axleY) - spec.arch) / 0.06;
          off += 0.02 * Math.exp(-d * d) * Math.max(0, Math.min(1, (y - spec.axleY) / 0.1));
        });
      }
      return [Math.max(0, x + nx * off), y, z + nz * off];
    };
    /* place on the outline beside z, or on nose and tail beside x */
    this.beside = function (z) {
      for (var k = self.sideFrom; k < self.sideTo; k++) {
        if (z <= pts[k + 1][1]) {
          return k + Math.max(0, (z - pts[k][1]) / Math.max(1e-6, pts[k + 1][1] - pts[k][1]));
        }
      }
      return self.sideTo;
    };
    this.nose = function (x) {
      for (var k = 0; k < self.sideFrom; k++) {
        if (x <= pts[k + 1][0]) return k + (x - pts[k][0]) / Math.max(1e-6, pts[k + 1][0] - pts[k][0]);
      }
      return self.sideFrom;
    };
    this.tail = function (x) {
      for (var k = last; k > self.sideTo; k--) {
        if (x <= pts[k - 1][0]) return k - (x - pts[k][0]) / Math.max(1e-6, pts[k - 1][0] - pts[k][0]);
      }
      return self.sideTo;
    };
  }

  function mirrored(p, side) { return [p[0] * side, p[1], p[2]]; }

  /* the skin itself, with the wheel wells behind the arches */
  Skin.prototype.draw = function (paint, trim, art) {
    var self = this, spec = this.spec, ROWS = 10;
    BOTH.forEach(function (side) {
      paint.sheet(self.last, ROWS, function (i, j) {
        var z = self.pts[i][1], bottom = self.low(z), base = curve(spec.sill)(z);
        var y = Math.max(bottom, lerp(base, self.top(z), j / ROWS));
        return mirrored(self.at(i, y), side);
      }, art, [0, 0.5, 0]);
      spec.axles.forEach(function (a) {
        trim.sheet(16, 1, function (i, j) {
          var t = i / 16 * Math.PI, z = a - spec.arch * Math.cos(t);
          var y = spec.axleY + spec.arch * Math.sin(t);
          var p = self.at(self.beside(z), y);
          return [side * (p[0] - (j ? 0.34 : 0)), y, z];
        }, 'under', [side * 0.6, 2, a]);
        trim.sheet(16, 1, function (i, j) {
          var t = i / 16 * Math.PI;
          var p = self.at(self.beside(a - spec.arch * Math.cos(t)), spec.axleY + spec.arch * Math.sin(t));
          return [side * (p[0] - 0.34), j ? spec.axleY + spec.arch * Math.sin(t) : 0.2, a - spec.arch * Math.cos(t)];
        }, 'under', [0, 0.3, a]);
      });
    });
    /* the underbody closure at the sill line. Where a fitted floor pan
       already closes the cabin from below (spec.floorCut: the pan's reach
       along z, wider than this plate across x), the plate is cut away over
       it: met from inside, the plate would otherwise show as the floor
       above the pan the soles rest on. */
    var z0 = spec.front + 0.1, z1 = spec.rear - 0.1, cut = spec.floorCut;
    var keep = cut ? [[z0, cut[0]], [cut[1], z1]] : [[z0, z1]];
    keep.forEach(function (span) {
      var a = Math.max(z0, span[0]), b = Math.min(z1, span[1]);
      if (b - a < 0.02) return;
      trim.sheet(1, 1, function (i, j) {
        return [(i ? 1 : -1) * 0.62, 0.2, j ? b : a];
      }, 'under', [0, 1, 0]);
    });
  };

  /* A patch between the places s0 and s1 and the heights y0 and y1. s may
     depend on the height (0 to 1), y on the way along. readable: do not
     mirror the picture on one side. sides: 1 right, -1 left. */
  Skin.prototype.patch = function (part, s0, s1, y0, y1, art, o) {
    var self = this;
    o = o || {};
    var cols = o.cols || 6, rows = o.rows || 2, lift = o.lift === undefined ? 0.005 : o.lift;
    (o.sides || BOTH).forEach(function (side) {
      part.sheet(cols, rows, function (i, j) {
        var u = i / cols, v = j / rows;
        var s = self.between(call(s0, v), call(s1, v), u);
        var y = lerp(call(y0, u), call(y1, u), v);
        /* lift may vary across the patch: a domed lens or a dished grille */
        return mirrored(self.at(s, y, typeof lift === 'function' ? lift(u, v) : lift), side);
      }, art, [0, 0.5, o.out || 0], o.readable && side > 0 ? function (u, v) { return [1 - u, v]; } : null);
    });
  };

  /* Lamps and grilles with close-range depth when road-detail.js is
   * loaded; the flat patch exactly as before without it. */
  function lampPatch(skin, lensPart, trimPart, s0, s1, y0, y1, art, o) {
    var d = RC.models.roadDetail;
    if (d) return d.lampUnit(skin, lensPart, trimPart, s0, s1, y0, y1, art, o);
    skin.patch(lensPart, s0, s1, y0, y1, art, o);
  }
  function grillePatch(skin, part, s0, s1, y0, y1, art, o) {
    var d = RC.models.roadDetail;
    if (d) return d.grilleUnit(skin, part, s0, s1, y0, y1, art, o);
    skin.patch(part, s0, s1, y0, y1, art, o);
  }

  /* Fill hood or deck from the outline to the middle line. */
  Skin.prototype.fill = function (part, s0, s1, z0, z1, middle, art, power) {
    var self = this, cols = 20, rows = 6;
    BOTH.forEach(function (side) {
      part.sheet(cols, rows, function (i, j) {
        var u = i / cols, s = lerp(s0, s1, u), v = j / rows;
        var k = Math.min(self.last - 1, Math.floor(s));
        var z = lerp(self.pts[k][1], self.pts[k + 1][1], s - k);
        var e = self.at(s, self.top(z));
        var zm = lerp(z0, z1, Math.pow(u, power || 1.7));
        var rise = 1 - Math.pow(1 - v, 2.2);
        return [side * e[0] * (1 - v), lerp(e[1], middle(zm), rise), lerp(e[2], zm, v)];
      }, art, [0, -1, 0]);
    });
  };

  /* ---- the cabin ---- */

  /* Runs from 0 (middle of the windscreen) over 1 (front pillar) and
     2 (rear pillar) to 3 (middle of the rear window); t from belt to roof. */
  function Cabin(spec, skin) {
    var roof = curve(spec.roofLine), belt = spec.belt || function (z) { return skin.top(z) - 0.005; };
    function ring(p, w, z0, z1, z2, z3) {
      if (p <= 1) return [w[0] * p, lerp(z0, z1, p * p)];
      if (p >= 2) return [w[1] * (3 - p), lerp(z3, z2, (3 - p) * (3 - p))];
      return [lerp(w[0], w[1], p - 1) + 0.02 * Math.sin((p - 1) * Math.PI), lerp(z1, z2, p - 1)];
    }
    this.at = function (p, t, lift) {
      var b = ring(p, spec.beltWidth, spec.beltZ[0], spec.beltZ[1], spec.beltZ[2], spec.beltZ[3]);
      var r = ring(p, spec.roofWidth, spec.roofZ[0], spec.roofZ[1], spec.roofZ[2], spec.roofZ[3]);
      var d = 0.035 * Math.sin(t * Math.PI) + (lift || 0);
      var x = lerp(b[0], r[0], t), z = lerp(b[1], r[1], t);
      var y = lerp(belt(b[1]), roof(r[1]) - (spec.drop || 0.03), t);
      if (p > 1 && p < 2 || (p === 1 || p === 2)) return [x + d * 0.95, y + d * 0.3, z];
      return [x, y + d * 0.55, z + (p < 1 ? -1 : 1) * d * 0.8];
    };
    this.roof = roof;
    this.spec = spec;
  }
  Cabin.prototype.patch = function (part, p0, p1, t0, t1, art, lift, cols, o) {
    var self = this;
    cols = cols || 4;
    var rows = 5;
    ((o && o.sides) || BOTH).forEach(function (side) {
      part.sheet(cols, rows, function (i, j) {
        var u = i / cols, v = j / rows, t = lerp(call(t0, u), call(t1, u), v);
        return mirrored(self.at(lerp(call(p0, t), call(p1, t), u), t, lift), side);
      }, art, [0, 0.9, (self.spec.beltZ[0] + self.spec.beltZ[3]) / 2]);
    });
  };
  /* Pillars and rails: `posts` are [from, to] along the cabin. */
  Cabin.prototype.draw = function (paint, glass, art, posts, o) {
    var self = this, spec = this.spec, L = 0.014;
    o = o || {};
    this.patch(glass, 0, 1, 0, 1, 'glass', 0, 10);
    this.patch(glass, 1, 2, 0, 1, 'cabin', 0, 14);
    this.patch(glass, 2, 3, 0, 1, 'glass', 0, 10);
    /* black seal, then the painted frame a step further out */
    function frame(p0, p1, t0, t1, cols) {
      self.patch(glass, p0, p1, t0, t1, 'gap', L - 0.006, cols);
    }
    posts.forEach(function (p) {
      frame(p[0] - 0.012, p[1] + 0.012, 0, 1);
      self.patch(p[2] ? glass : paint, p[0], p[1], 0, 1, p[2] || art, L, 5);
    });
    var rail = o.rail || 0.09;
    frame(1, 2, 1 - rail - 0.03, 1, 14);
    this.patch(paint, 1, 2, 1 - rail, 1, art, L, 14);
    frame(0, 1, 1 - 0.09, 1, 10);
    this.patch(paint, 0, 1, 1 - 0.06, 1, art, L, 10);
    frame(2, 3, 1 - 0.1, 1, 10);
    this.patch(paint, 2, 3, 1 - 0.07, 1, art, L, 10);
    this.patch(glass, 1, 2, 0, 0.05, 'trim', L + 0.002, 14);
    this.patch(glass, 0, 1, 0, 0.05, 'trim', 0.006, 10);
    this.patch(glass, 2, 3, 0, 0.05, 'trim', 0.006, 10);
    BOTH.forEach(function (side) {
      [[0, 1], [1, 2], [2, 3]].forEach(function (range, n) {
        var cols = n === 1 ? 16 : 8;
        paint.sheet(cols, 6, function (i, j) {
          var p = lerp(range[0], range[1], i / cols), v = j / 6, e = self.at(p, 1, L);
          var u = p / 3, zm = lerp(spec.roofZ[0], spec.roofZ[3], u * u * (3 - 2 * u));
          var full = Math.min(1, 5 * u * (1 - u));
          full *= full * (3 - 2 * full);
          var crown = self.roof(zm) + lerp(-(spec.drop || 0.03) + 0.008, spec.crown || 0.035, full);
          return [side * e[0] * (1 - v), lerp(e[1], crown, 1 - Math.pow(1 - v, 2.6)), lerp(e[2], zm, v)];
        }, o.roofArt || art, [0, 0, 0]);
      });
    });
  };

  /* The actual glass and front pillar, sampled for a fitted interior. Each
     sample is x, y, z at mid-glass and dz/dy towards the roof. */
  function screen(cabin) {
    var samples = [];
    for (var p = 0; p <= 1.0001; p += 0.25) {
      var a = cabin.at(p, 0.25), b = cabin.at(p, 0.75);
      samples.push([a[0], a[1], a[2], (b[2] - a[2]) / (b[1] - a[1]), b[0], b[1], b[2]]);
    }
    return { samples: samples, post: [cabin.at(1, 0), cabin.at(1, 1)] };
  }

  /* The ledge between the shoulder and the foot of the cabin. */
  function ledge(part, skin, cabin, art) {
    var a = cabin.spec.beltZ;
    BOTH.forEach(function (side) {
      part.sheet(22, 2, function (i, j) {
        var z = lerp(a[1] - 0.12, a[2] + 0.12, i / 22);
        var e = skin.at(skin.beside(z), skin.top(z));
        var p = Math.max(1, Math.min(2, 1 + (z - a[1]) / (a[2] - a[1])));
        var q = cabin.at(p, 0);
        return [side * lerp(e[0], q[0] - 0.02, j / 2), e[1] + 0.006 * j, e[2]];
      }, art, [0, -1, 0]);
    });
  }

  /* ---- wheels ---- */

  function wheelGeometry(radius, width, rim, art) {
    var p = new Part(), h = width / 2, N = 22;
    /* outside of the tyre, from bead to bead */
    var tyre = [[rim, h * 0.86], [rim + 0.02, h], [radius - 0.03, h * 0.96], [radius - 0.004, h * 0.76],
      [radius - 0.004, -h * 0.76], [radius - 0.03, -h * 0.96], [rim + 0.02, -h], [rim, -h * 0.86]];
    p.sheet(N, tyre.length - 1, function (i, j) {
      var t = i / N * Math.PI * 2;
      return [tyre[j][1], Math.cos(t) * tyre[j][0], Math.sin(t) * tyre[j][0]];
    }, 'rubber', [0, 0, 0]);
    BOTH.forEach(function (side) {
      /* polished lip, then the face, set in and dished: the face sits
       * deep enough that the lip throws a shadow across it up close */
      p.sheet(N, 1, function (i, j) {
        var t = i / N * Math.PI * 2, r = j ? rim * 0.94 : rim + 0.004;
        return [side * (j ? h * 0.60 : h * 0.9), Math.cos(t) * r, Math.sin(t) * r];
      }, art === 'wheelCruiser' ? 'trim' : 'silver', [-side * 3, 0, 0]);
      p.sheet(N, 2, function (i, j) {
        var t = i / N * Math.PI * 2, r = rim * 0.96 * j / 2;
        return [side * (h * 0.60 - (j === 0 ? -0.024 : j === 1 ? 0.006 : 0)), Math.cos(t) * r, Math.sin(t) * r];
      }, art, [-side * 3, 0, 0], function (u, v) {
        var t = u * Math.PI * 2;
        return [0.5 + Math.sin(t) * v * 0.49, 0.5 + Math.cos(t) * v * 0.49];
      });
    });
    return p.geometry();
  }

  function mirrors(part, at, art, size) {
    var s = size || 1;
    BOTH.forEach(function (side) {
      var x = side * (at[0] + 0.085 * s);
      part.trim.box([0.14 * s, 0.035, 0.05], [side * at[0], at[1] - 0.05, at[2] + 0.01], 'trim', 0.01);
      part[art === 'paint' ? 'paint' : 'trim'].ball([x + side * 0.02, at[1], at[2]], [0.105 * s, 0.07 * s, 0.055], art);
      part.trim.box([0.165 * s, 0.1 * s, 0.01], [x + side * 0.02, at[1], at[2] + 0.052], 'chrome', 0.003);
    });
  }

  /* A shut line beside z. */
  function seam(skin, part, z, y0, y1, art) {
    skin.patch(part, skin.beside(z - 0.008), skin.beside(z + 0.008), y0, y1, art, { cols: 1, rows: 10, lift: 0.010 });
  }
  function handle(skin, trim, z, y, art) {
    var s = skin.beside(z), p = skin.at(s, y);
    BOTH.forEach(function (side) {
      trim.box([0.03, 0.05, 0.2], [side * (p[0] + 0.001), y, z], 'gap', 0.012);
      trim.box([0.028, 0.026, 0.17], [side * (p[0] + 0.02), y + 0.004, z], art, 0.01);
    });
  }

  /* ---- the vehicles ---- */

  var KINDS = {};

  function saloon(o) {
    var part = { paint: o.tinted ? new Part() : null, trim: new Part(), tail: new Part() };
    part.paint = part.paint || part.trim;
    var skin = new Skin(o.skin), cabin = new Cabin(o.cabin, skin);
    var art = o.art, trim = part.trim, zf = o.skin.front, zr = o.skin.rear;
    var b = o.cabin.beltZ, hood = curve(o.hood), deck = curve(o.deck);
    skin.draw(part.paint, trim, art);
    skin.fill(part.paint, 0, skin.beside(b[1] + 0.08), zf - o.skin.bowFront, b[0] + 0.12, hood, art);
    skin.fill(part.paint, skin.last, skin.beside(b[2] - 0.08), zr + o.skin.bowRear, b[3] - 0.12, deck, art);
    ledge(part.paint, skin, cabin, art);
    cabin.draw(part.paint, trim, art, o.posts, { roofArt: o.roofArt, rail: o.rail });
    /* hood and boot lines */
    [-1, 1].forEach(function (side) {
      part.paint.sheet(10, 1, function (i, j) {
        var z = lerp(zf + 0.2, b[1] - 0.06, i / 10), e = skin.at(skin.beside(z), skin.top(z));
        var f = 0.13 + j * 0.018;
        return [side * e[0] * (1 - f), lerp(e[1], hood(z - 0.12), 1 - Math.pow(1 - f, 2.2)) + 0.004, z];
      }, o.gap, [0, -1, 0]);
    });
    return { part: part, skin: skin, cabin: cabin };
  }

  var SEDAN_SKIN = {
    front: -2.2, rear: 2.2, cornerFront: 0.34, cornerRear: 0.28, bowFront: 0.07, bowRear: 0.05,
    axles: [-1.36, 1.32], axleY: 0.325, arch: 0.375,
    width: [[-2.3, 0.80], [-1.5, 0.895], [-0.6, 0.915], [0.6, 0.915], [1.5, 0.90], [2.3, 0.82]],
    shoulder: [[-2.3, 0.66], [-2.0, 0.73], [-1.4, 0.83], [-0.8, 0.90], [0.5, 0.93], [1.4, 0.965], [2.3, 0.975]],
    sill: [[-2.3, 0.21], [-1.8, 0.2], [0, 0.2], [1.8, 0.22], [2.3, 0.27]],
    /* how far the skin stands out at a height: side, nose, tail */
    side: [[0.18, -0.05], [0.28, -0.012], [0.45, 0], [0.62, 0.004], [0.7, 0.014], [0.76, 0.002], [0.9, -0.035], [1, -0.07]],
    nose: [[0.18, -0.09], [0.3, -0.015], [0.42, 0], [0.5, -0.012], [0.6, -0.055], [0.7, -0.13], [0.8, -0.2]],
    tail: [[0.2, -0.09], [0.33, -0.01], [0.48, 0], [0.55, -0.02], [0.75, -0.05], [0.94, -0.03], [1, -0.05]]
  };

  KINDS.sedan = function () {
    var car = saloon({
      tinted: true, art: 'paint', gap: 'gapPaint', skin: SEDAN_SKIN,
      hood: [[-2.3, 0.70], [-1.9, 0.79], [-1.4, 0.90], [-0.7, 0.985]],
      deck: [[1.3, 1.035], [1.8, 1.03], [2.1, 1.015], [2.3, 0.985]],
      cabin: {
        beltWidth: [0.80, 0.78], roofWidth: [0.57, 0.56],
        beltZ: [-1.02, -0.80, 1.42, 1.62], roofZ: [-0.26, -0.16, 0.72, 0.86],
        roofLine: [[-0.3, 1.385], [0.05, 1.43], [0.5, 1.425], [0.9, 1.37]]
      },
      posts: [[0.945, 1], [1, 1.035], [1.435, 1.475, 'trim'], [1.86, 2], [2, 2.05]]
    });
    var s = car.skin, p = car.part, t = p.trim;
    lampPatch(s, t, t, s.nose(0.40), s.beside(-1.86), function (u) { return 0.575 + 0.045 * u; },
      function (u) { return 0.665 + 0.045 * u; }, 'lampSedan', { cols: 12 });
    grillePatch(s, t, 0, s.nose(0.35), 0.565, 0.665, 'grilleSedan', { cols: 6 });
    grillePatch(s, t, 0, s.nose(0.52), 0.27, 0.38, 'trim', { cols: 6 });
    lampPatch(s, t, t, s.nose(0.57), s.nose(0.69), 0.285, 0.365, 'lampTruck',
      { cols: 3, lift: 0.008, bow: 0.005 });
    s.patch(t, 0, s.nose(0.16), 0.43, 0.53, 'plate', { cols: 2, sides: [1], lift: 0.012 });
    return finishCar(car, {
      radius: 0.325, tyre: 0.215, rim: 0.215, wheel: 'wheelSedan', gap: 'gapPaint', track: 0.785,
      doors: [-0.82, 0.24, 1.02], doorTop: 0.9, trimArt: 'paint', tail: function () {
        lampPatch(s, p.tail, t, s.tail(0.40), s.beside(1.93), 0.69, 0.86, 'tailSedan',
          { cols: 12, rows: 4 });
        s.patch(t, s.last, s.tail(0.27), 0.55, 0.68, 'trim', { cols: 4 });
        s.patch(t, s.last, s.tail(0.44), 0.28, 0.37, 'trim', { cols: 4 });
      }, plate: [0.615, 0.012], mirror: 'paint'
    });
  };

  KINDS.cruiser = function () {
    var spec = Object.assign({}, SEDAN_SKIN, {
      front: -2.28, rear: 2.28, cornerFront: 0.22, cornerRear: 0.22, bowFront: 0.05, bowRear: 0.04,
      axles: [-1.42, 1.38], axleY: 0.335, arch: 0.385,
      width: [[-2.4, 0.87], [-1.5, 0.925], [-0.6, 0.94], [0.6, 0.94], [1.5, 0.93], [2.4, 0.88]],
      shoulder: [[-2.4, 0.75], [-2.1, 0.80], [-1.4, 0.87], [-0.8, 0.92], [0.5, 0.945], [1.4, 0.965], [2.4, 0.965]],
      side: [[0.18, -0.045], [0.28, -0.01], [0.45, 0], [0.66, 0.004], [0.73, 0.01], [0.8, -0.002], [0.92, -0.035], [1, -0.06]],
      nose: [[0.18, -0.08], [0.3, -0.01], [0.42, 0.02], [0.5, 0.012], [0.53, -0.03], [0.7, -0.05], [0.8, -0.11], [0.9, -0.16]],
      tail: [[0.2, -0.08], [0.33, 0], [0.48, 0.02], [0.53, -0.02], [0.75, -0.03], [0.94, -0.03], [1, -0.05]]
    });
    var car = saloon({
      art: 'black', gap: 'gap', roofArt: 'white', skin: spec,
      hood: [[-2.4, 0.785], [-2.0, 0.865], [-1.4, 0.94], [-0.7, 1.0]],
      deck: [[1.3, 1.035], [1.8, 1.03], [2.2, 1.01], [2.4, 0.99]],
      cabin: {
        beltWidth: [0.82, 0.81], roofWidth: [0.60, 0.59],
        beltZ: [-1.02, -0.84, 1.36, 1.56], roofZ: [-0.30, -0.22, 0.80, 0.92],
        roofLine: [[-0.3, 1.405], [0.1, 1.44], [0.6, 1.435], [0.95, 1.39]]
      },
      posts: [[0.945, 1, 'white'], [1, 1.035, 'white'], [1.44, 1.48, 'trim'], [1.84, 2, 'white'], [2, 2.05, 'white']]
    });
    var s = car.skin, p = car.part, t = p.trim;
    /* white doors, black below */
    s.patch(t, s.beside(-0.87), function (v) { return s.beside(lerp(0.965, 1.0, Math.pow(v, 1.5))); }, 0.30,
      function (u) { return s.top(lerp(-0.87, 1.0, u)) - 0.004; }, 'white', { cols: 12, rows: 10, lift: 0.007 });
    s.patch(t, s.beside(-0.80), s.beside(0.20), 0.46, 0.70, 'police', { cols: 6, readable: true, rows: 4, lift: 0.011 });
    s.patch(t, s.beside(1.80), s.beside(2.06), 0.60, 0.70, 'unit', { cols: 3, readable: true });
    lampPatch(s, t, t, s.nose(0.42), s.beside(-2.02), 0.585, function (u) { return 0.715 + 0.01 * u; },
      'lampCruiser', { cols: 12 });
    grillePatch(s, t, 0, s.nose(0.38), 0.575, 0.715, 'grilleCruiser', { cols: 6 });
    grillePatch(s, t, 0, s.nose(0.55), 0.27, 0.36, 'trim', { cols: 6 });
    /* push bar */
    BOTH.forEach(function (side) {
      t.box([0.075, 0.50, 0.05], [side * 0.27, 0.57, -2.44], 'trim', 0.015, [-0.06, 0, 0]);
      t.box([0.05, 0.07, 0.16], [side * 0.27, 0.42, -2.36], 'trim', 0.01);
      t.rod([side * 0.27, 0.77, -2.455], [side * 0.60, 0.71, -2.41], 0.024, 'trim');
      t.rod([side * 0.60, 0.71, -2.41], [side * 0.66, 0.46, -2.36], 0.024, 'trim');
      t.rod([side * 0.66, 0.46, -2.36], [side * 0.27, 0.42, -2.43], 0.024, 'trim');
    });
    t.rod([-0.27, 0.77, -2.455], [0.27, 0.77, -2.455], 0.026, 'trim');
    t.box([0.54, 0.07, 0.03], [0, 0.52, -2.445], 'trim', 0.01);
    /* spot lamp on the driver's pillar, aerials on the boot */
    t.ball([-0.86, 1.05, -0.72], [0.075, 0.075, 0.07], 'chrome');
    t.rod([-0.86, 1.05, -0.785], [-0.86, 1.05, -0.80], 0.062, 'glass', 12);
    t.rod([-0.80, 1.02, -0.70], [-0.74, 0.98, -0.66], 0.014, 'trim');
    t.rod([0.3, 1.0, 1.85], [0.3, 1.42, 1.93], 0.005, 'trim', 5);
    t.rod([-0.25, 1.0, 1.95], [-0.25, 1.30, 2.02], 0.005, 'trim', 5);
    var made = finishCar(car, {
      radius: 0.335, tyre: 0.225, rim: 0.215, wheel: 'wheelCruiser', gap: 'gapWhite', bootGap: 'gap', sill: false, track: 0.80,
      doors: [-0.88, 0.21, 1.01], doorTop: 0.92, trimArt: 'trim', tail: function () {
        lampPatch(s, p.tail, t, s.tail(0.42), s.beside(2.10), 0.66, 0.85, 'tailCruiser',
          { cols: 12, rows: 4 });
        s.patch(t, s.last, s.tail(0.40), 0.62, 0.86, 'trim', { cols: 4 });
        s.patch(t, s.last, s.tail(0.5), 0.28, 0.36, 'trim', { cols: 4 });
      }, mirror: 'trim'
    });
    made.bar = [1.462, 0.14];
    return made;
  };

  /* The inside of the load space. The skin is one surface facing out, so
   * from the seats the floor and the sides below the glass showed straight
   * through, and through a neighbouring car's window the van read as a
   * hollow shell. These few boxes close it: an opaque floor pan, lined
   * sides below the belt line around the real window and door openings,
   * wheel houses over the arches, and the panels under the windscreen and
   * the tailgate glass. sedan-parts.js cuts the front door's slice of the
   * lining out with the door panel and the tailgate's with the tailgate,
   * so they swing and dent with them; nothing is rebuilt per frame.
   * Heights and widths follow what is fitted around them, not guesses:
   * the pan top (0.16) lies under the soles of the driver planted at the
   * pedals anchor; the pan stays inboard of the tyres (inner faces at
   * 0.71), with floor strips out to the lining only where no wheel stands;
   * the front wheel houses stop ahead of his toes and the rear ones stay
   * inboard of the bulkhead and clear of the cargo shelves, while both
   * still roof the tyres. Every box starts 1 cm into the pan below it, so
   * no two faces are coplanar and no slit is left at a junction. */
  /* the floor pan: width, height, depth and its middle. Its top (0.16)
   * lies under the soles of the driver planted at the pedals anchor */
  var VAN_PAN = [1.40, 0.04, 3.63, 0, 0.14, 0.365];
  /* the pan's reach along z: the skin's underbody plate is cut away over
     it (KINDS.van floorCut), because the pan already closes the cabin from
     below and its top is the floor the soles rest on */
  var VAN_PAN_Z = [VAN_PAN[5] - VAN_PAN[2] / 2, VAN_PAN[5] + VAN_PAN[2] / 2];
  function vanInterior(t) {
    t.box([VAN_PAN[0], VAN_PAN[1], VAN_PAN[2]], [VAN_PAN[3], VAN_PAN[4], VAN_PAN[5]], 'under'); /* floor pan, top 0.16 */
    BOTH.forEach(function (side) {
      t.box([0.13, 0.04, 2.18], [side * 0.765, 0.14, 0], 'under');   /* floor strip between the wheels */
      t.box([0.13, 0.04, 0.43], [side * 0.765, 0.14, 1.965], 'under'); /* floor strip behind the rear wheel */
      t.box([0.05, 0.85, 3.58], [side * 0.825, 0.575, 0.39], 'trim'); /* lined side */
      t.box([0.34, 0.60, 0.59], [side * 0.67, 0.45, -1.545], 'trim'); /* front wheel house */
      t.box([0.22, 0.60, 0.78], [side * 0.73, 0.45, 1.45], 'trim');   /* rear wheel house */
    });
    t.box([1.72, 0.64, 0.04], [0, 0.47, -1.43], 'trim');            /* under the windscreen */
    t.box([1.72, 0.85, 0.04], [0, 0.575, 2.15], 'trim');            /* inside the tailgate */
  }

  KINDS.van = function () {
    var car = saloon({
      art: 'navy', gap: 'gapNavy', rail: 0.07,
      skin: {
        front: -2.2, rear: 2.24, cornerFront: 0.36, cornerRear: 0.24, bowFront: 0.09, bowRear: 0.05,
        axles: [-1.42, 1.42], axleY: 0.335, arch: 0.385,
        width: [[-2.3, 0.84], [-1.5, 0.935], [-0.6, 0.955], [1.0, 0.955], [1.8, 0.945], [2.3, 0.89]],
        shoulder: [[-2.3, 0.78], [-2.0, 0.86], [-1.5, 0.95], [-1.1, 0.99], [0.5, 1.01], [2.3, 1.03]],
        sill: [[-2.3, 0.21], [-1.8, 0.2], [0, 0.2], [1.8, 0.23], [2.3, 0.29]],
        side: [[0.18, -0.05], [0.28, -0.012], [0.45, 0], [0.72, 0.006], [0.80, 0.014], [0.86, 0.002], [1, -0.03], [1.1, -0.05]],
        nose: [[0.18, -0.09], [0.3, -0.01], [0.45, 0], [0.55, -0.015], [0.7, -0.07], [0.8, -0.13], [0.95, -0.2]],
        tail: [[0.2, -0.08], [0.34, 0], [0.52, 0.01], [0.58, -0.02], [0.8, -0.03], [1.05, -0.05]],
        floorCut: VAN_PAN_Z
      },
      hood: [[-2.3, 0.815], [-1.9, 0.92], [-1.5, 1.01], [-1.1, 1.075]],
      deck: [[1.9, 1.04], [2.3, 1.03]],
      cabin: {
        beltWidth: [0.84, 0.85], roofWidth: [0.66, 0.68],
        beltZ: [-1.42, -1.14, 2.10, 2.20], roofZ: [-0.50, -0.38, 1.80, 1.94],
        roofLine: [[-0.5, 1.63], [0, 1.70], [1.2, 1.70], [2, 1.65]], crown: 0.03
      },
      posts: [[0.95, 1], [1, 1.025], [1.115, 1.13], [1.40, 1.43, 'trim'], [1.725, 1.755, 'trim'], [1.945, 2], [2, 2.07]]
    });
    var s = car.skin, p = car.part, t = p.trim;
    lampPatch(s, t, t, s.nose(0.44), s.beside(-1.72), function (u) { return 0.62 + 0.07 * u; },
      function (u) { return 0.755 + 0.075 * u; }, 'lampVan', { cols: 12 });
    grillePatch(s, t, 0, s.nose(0.42), 0.60, 0.755, 'grilleVan', { cols: 6 });
    grillePatch(s, t, 0, s.nose(0.58), 0.27, 0.40, 'trim', { cols: 6 });
    lampPatch(s, t, t, s.nose(0.63), s.nose(0.75), 0.29, 0.38, 'lampTruck',
      { cols: 3, lift: 0.008, bow: 0.005 });
    s.patch(t, 0, s.nose(0.16), 0.45, 0.55, 'plate', { cols: 2, sides: [1], lift: 0.012 });
    /* sliding door rail, roof rails */
    s.patch(t, s.beside(1.10), s.beside(1.98), 0.885, 0.9, 'gap', { cols: 6, rows: 1 });
    BOTH.forEach(function (side) {
      t.rod([side * 0.60, 1.735, -0.2], [side * 0.62, 1.735, 1.65], 0.016, 'silver');
      [-0.2, 0.7, 1.65].forEach(function (z) {
        t.box([0.03, 0.05, 0.07], [side * 0.61, 1.713, z], 'trim', 0.006);
      });
    });
    vanInterior(t);
    return finishCar(car, {
      radius: 0.335, tyre: 0.22, rim: 0.22, wheel: 'wheelVan', gap: 'gapNavy', track: 0.82,
      doors: [-0.90, 0.20, 1.02], doorTop: 0.98, trimArt: 'navy', tail: function () {
        lampPatch(s, p.tail, t, s.tail(0.68), s.beside(1.97), 0.74, 1.01, 'tailVan',
          { cols: 10, rows: 7, lift: 0.008 });
        s.patch(t, s.last, s.tail(0.27), 0.62, 0.75, 'trim', { cols: 4 });
        s.patch(t, s.last, s.tail(0.52), 0.30, 0.42, 'trim', { cols: 4 });
        s.patch(t, s.last, s.tail(0.32), 0.765, 0.79, 'chrome', { cols: 4, lift: 0.01 });
      }, plate: [0.685, 0.012], mirror: 'navy'
    });
  };

  /* A box body made of the same skin: wheel arches, rounded edges, a roof. */
  function hull(skin, part, art, crown) {
    var spec = skin.spec, mid = lerp(skin.sideFrom, skin.sideTo, 0.5);
    var y = spec.shoulder[0][1] + (crown || 0.02);
    skin.draw(part, part, art);
    skin.fill(part, 0, mid, spec.front, (spec.front + spec.rear) / 2, function () { return y; }, art, 1.2);
    skin.fill(part, skin.last, mid, spec.rear, (spec.front + spec.rear) / 2, function () { return y; }, art, 1.2);
  }
  function boxSkin(front, rear, half, low, high, corner, axles, axleY, arch) {
    return new Skin({
      front: front, rear: rear, cornerFront: corner, cornerRear: corner, bowFront: 0.004, bowRear: 0.004,
      plain: true, axles: axles, axleY: axleY, arch: arch, width: [[front, half], [rear, half]],
      shoulder: [[front, high], [rear, high]], sill: [[front, low], [rear, low]],
      side: [[low, 0], [high - 0.07, 0], [high - 0.02, -0.02], [high, -0.05]],
      nose: [[low, 0], [high - 0.07, 0], [high - 0.02, -0.02], [high, -0.05]],
      tail: [[low, 0], [high - 0.07, 0], [high - 0.02, -0.02], [high, -0.05]]
    });
  }

  KINDS.ambulance = function () {
    var car = saloon({
      art: 'white', gap: 'gapWhite', rail: 0.08,
      skin: {
        front: -2.5, rear: -0.2, cornerFront: 0.30, cornerRear: 0.1, bowFront: 0.08, bowRear: 0.01,
        axles: [-1.66], axleY: 0.37, arch: 0.425,
        width: [[-2.6, 0.86], [-1.8, 0.95], [-0.2, 0.97]],
        shoulder: [[-2.6, 0.90], [-2.2, 1.0], [-1.5, 1.10], [-0.2, 1.13]],
        sill: [[-2.6, 0.30], [-0.2, 0.28]],
        side: [[0.28, -0.04], [0.4, 0], [0.8, 0.006], [0.9, 0], [1.13, -0.04]],
        nose: [[0.28, -0.05], [0.36, 0.03], [0.52, 0.03], [0.56, -0.02], [0.8, -0.05], [0.95, -0.15]],
        tail: [[0.28, 0], [1.13, 0]]
      },
      hood: [[-2.6, 0.93], [-2.2, 1.06], [-1.7, 1.18]],
      deck: [[-0.5, 1.13], [-0.2, 1.13]],
      cabin: {
        beltWidth: [0.86, 0.88], roofWidth: [0.74, 0.78],
        beltZ: [-1.72, -1.46, -0.45, -0.40], roofZ: [-0.98, -0.88, -0.45, -0.40],
        roofLine: [[-1, 1.93], [-0.4, 1.99]]
      },
      posts: [[0.95, 1], [1, 1.05], [1.80, 2], [2, 2.1]]
    });
    var s = car.skin, t = car.part.trim;
    lampPatch(s, t, t, s.nose(0.52), s.beside(-2.1), 0.68, 0.84, 'lampVan', { cols: 10 });
    grillePatch(s, t, 0, s.nose(0.50), 0.66, 0.84, 'grilleSedan', { cols: 5 });
    s.patch(t, 0, s.beside(-2.12), 0.36, 0.53, 'trim', { cols: 14, lift: 0.008 });
    s.patch(t, s.beside(-1.18), s.beside(-0.55), 0.84, 1.0, 'red', { cols: 3 });
    seam(s, t, -1.20, 0.40, 1.07, 'gapWhite');
    handle(s, t, -0.72, 0.96, 'trim');
    mirrors(car.part, [1.0, 1.32, -1.36], 'trim', 1.5);
    [[-0.66, -0.03], [0.04, 0.66]].forEach(function (w) {
      var p = car.cabin.at(Math.abs(w[0]) / 0.86, 0.05, 0.02), q = car.cabin.at(Math.abs(w[1]) / 0.86, 0.09, 0.02);
      t.rod([w[0], p[1], p[2]], [w[1], q[1], q[2]], 0.01, 'gap', 5);
    });

    var b = boxSkin(-0.52, 2.5, 1.05, 0.36, 2.42, 0.09, [1.42], 0.37, 0.43);
    hull(b, t, 'white');
    b.patch(t, b.beside(-0.42), b.tail(0.96), 0.86, 1.06, 'red', { cols: 14 });
    b.patch(t, b.beside(-0.42), b.tail(0.96), 1.09, 1.12, 'red', { cols: 14 });
    b.patch(t, b.beside(0.28), b.beside(2.2), 1.92, 2.28, 'ambulance', { cols: 2, readable: true });
    b.patch(t, b.beside(0.95), b.beside(1.45), 1.28, 1.78, 'star', { cols: 2 });
    b.patch(t, b.beside(-0.30), b.beside(0.08), 1.38, 1.86, 'gap', { cols: 2, lift: 0.004, sides: [1] });
    b.patch(t, b.beside(-0.27), b.beside(0.05), 1.41, 1.83, 'glass', { cols: 2, lift: 0.008, sides: [1] });
    [-0.36, 0.16].forEach(function (z) { seam(b, t, z, 0.42, 2.2, 'gapWhite'); });
    [2.0, 2.36].forEach(function (z) { seam(b, t, z, 0.55, 1.8, 'gapWhite'); });
    b.patch(t, b.beside(-0.45), b.beside(0.94), 0.37, 0.43, 'steel', { cols: 3 });
    handle(b, t, 0.06, 1.22, 'chrome');
    /* corner lamps, high up */
    [[b.beside(-0.40), b.beside(-0.18), 'redLens'], [b.beside(2.16), b.beside(2.38), 'redLens'],
      [b.nose(0.72), b.nose(0.92), 'redLens'], [b.tail(0.92), b.tail(0.72), 'redLens'],
      [b.tail(0.58), b.tail(0.42), 'amber']].forEach(function (l) {
      b.patch(t, l[0], l[1], 2.21, 2.33, 'chrome', { cols: 2, lift: 0.01 });
      b.patch(t, function () { return lerp(l[0], l[1], 0.08); }, function () { return lerp(l[0], l[1], 0.92); },
        2.222, 2.318, l[2], { cols: 2, lift: 0.018 });
    });
    /* rear doors */
    b.patch(t, b.last, b.tail(0.006), 0.50, 2.12, 'gapWhite', { cols: 1, lift: 0.006 });
    b.patch(t, b.tail(0.800), b.tail(0.812), 0.50, 2.12, 'gapWhite', { cols: 1, lift: 0.006 });
    b.patch(t, b.last, b.tail(0.81), 2.115, 2.127, 'gapWhite', { cols: 2, lift: 0.006 });
    b.patch(t, b.tail(0.12), b.tail(0.68), 1.36, 1.92, 'gap', { cols: 2, lift: 0.006 });
    b.patch(t, b.tail(0.15), b.tail(0.65), 1.39, 1.89, 'glass', { cols: 2, lift: 0.010 });
    BOTH.forEach(function (side) { t.box([0.03, 0.26, 0.035], [side * 0.075, 1.18, 2.52], 'chrome', 0.008); });
    lampPatch(b, car.part.tail, t, b.tail(0.84), b.tail(0.98), 0.56, 0.82, 'tailVan',
      { cols: 2, lift: 0.012, grow: [0.06, 0.008], bow: 0.006 });
    b.patch(t, b.last, b.tail(0.15), 0.52, 0.62, 'plate', { cols: 1, lift: 0.012, sides: [1] });
    b.patch(t, b.last, b.tail(0.15), 0.52, 0.62, 'plate', { cols: 1, lift: 0.012, sides: [-1] });
    t.box([1.96, 0.13, 0.22], [0, 0.40, 2.56], 'steel', 0.03);
    t.box([1.86, 0.012, 0.18], [0, 0.468, 2.56], 'trim', 0.004);
    return { part: car.part, screen: screen(car.cabin), axles: [-1.66, 1.42], track: 0.86, bar: [2.46, -0.30], barHalf: 0.72, width: 2.12,
      wheel: [0.37, 0.24, 0.225, 'wheelCruiser'] };
  };

  /* The inside of the fire engine's cab. The skin is one surface facing out,
   * so from the crew seats the sides below the glass, the pillars, the roof
   * and the front bulkhead showed straight through to the street, and the
   * exterior grab rail and mirror floated in mid air. This lines the cab
   * around the real glass and seats: side panels that follow the skin and
   * its wheel arch five centimeters inside it, inner faces on the pillars
   * and the rear wall, a headliner under the roof, a sill capping the belt
   * line, a floor edge strip out to the panels, and the bulkhead under the
   * windscreen. The door cut of sedan-parts.js takes the lining's slice
   * above y 1 with the door, so the card swings with the panel whenever the
   * door is fitted; below y 1 it stays with the body, as the outer skin
   * does. Every panel stays inside the outer skin and nothing covers the
   * glass, so the exterior and the windows are unchanged. */
  function cabLining(c, cabin, t) {
    var spec = cabin.spec, drop = spec.drop || 0.03;
    /* along the whole side outline, around the corner arcs as well */
    var s0 = c.sideFrom - 7, s1 = c.sideTo + 7, COLS = 28;
    function place(i) {
      var s = lerp(s0, s1, i / COLS);
      var k = Math.max(0, Math.min(c.last - 1, Math.floor(s)));
      return { s: s, z: lerp(c.pts[k][1], c.pts[k + 1][1], s - k) };
    }
    BOTH.forEach(function (side) {
      /* side panels, following the skin and its wheel arch */
      t.sheet(COLS, 6, function (i, j) {
        var at = place(i), low = Math.max(c.low(at.z) + 0.02, 0.78);
        return mirrored(c.at(at.s, lerp(low, 1.42, j / 6), -0.05), side);
      }, 'trim', [side * 5, 1.0, -2.2]);
      /* floor edge strip from the fitted pans out to the panels */
      t.sheet(COLS, 1, function (i, j) {
        var p = c.at(place(i).s, 0.80, -0.05);
        return mirrored([lerp(0.88, p[0], j), lerp(0.775, p[1], j), p[2]], side);
      }, 'trim', [0, -5, -2.2]);
      /* sill capping the belt line, under the glass */
      t.sheet(COLS, 1, function (i, j) {
        var s = place(i).s, inner = c.at(s, 1.42, -0.05), outer = c.at(s, 1.41, -0.03);
        return mirrored([lerp(inner[0], outer[0], j), lerp(inner[1], outer[1], j),
          lerp(inner[2], outer[2], j)], side);
      }, 'trim', [0, -5, -2.2]);
      /* inner faces of the pillars, following the glass house */
      [[0.94, 1.05], [1.45, 1.55], [1.93, 2]].forEach(function (post) {
        t.sheet(2, 4, function (i, j) {
          return mirrored(cabin.at(lerp(post[0], post[1], i / 2), j / 4, -0.05), side);
        }, 'trim', [side * 5, 1.8, -2.2]);
      });
      /* the rail above the glass, inside */
      t.box([0.05, 0.14, 1.40], [side * 0.985, 2.27, -2.15], 'trim');
      /* headliner, under the roof skin, its edge tucked inboard */
      t.sheet(24, 6, function (i, j) {
        var p = 3 * i / 24, v = j / 6, e = cabin.at(p, 1, 0);
        var u = p / 3, zm = lerp(spec.roofZ[0], spec.roofZ[3], u * u * (3 - 2 * u));
        var full = Math.min(1, 5 * u * (1 - u));
        full *= full * (3 - 2 * full);
        var crown = cabin.roof(zm) + lerp(-drop + 0.008, spec.crown || 0.035, full);
        var x = e[0] * (1 - v);
        return [side * (v ? x : Math.max(0, x - 0.06)),
          lerp(e[1], crown, 1 - Math.pow(1 - v, 2.6)) - 0.05, lerp(e[2], zm, v)];
      }, 'trim', [0, 5, -2.2]);
      /* inner face of the rear wall, above the pump bulkhead */
      t.sheet(8, 4, function (i, j) {
        return mirrored(cabin.at(lerp(2, 3, i / 8), lerp(0.45, 1, j / 4), -0.05), side);
      }, 'trim', [0, 1.8, 5]);
    });
    /* bulkhead under the windscreen */
    t.box([1.90, 0.65, 0.06], [0, 1.085, -3.09], 'trim');
  }

  KINDS.firetruck = function () {
    var part = { trim: new Part(), tail: new Part() }, t = part.trim;
    part.paint = t;
    /* cab */
    var c = boxSkin(-3.2, -1.30, 1.08, 0.50, 1.42, 0.17, [-2.36], 0.47, 0.55);
    c.draw(t, t, 'red');
    var cabin = new Cabin({
      beltWidth: [1.05, 1.07], roofWidth: [1.0, 1.05], beltZ: [-3.17, -3.03, -1.33, -1.31],
      roofZ: [-3.04, -2.92, -1.33, -1.31], roofLine: [[-3.1, 2.36], [-2.8, 2.42], [-1.3, 2.42]], crown: 0.03,
      belt: function () { return 1.41; }
    }, c);
    cabin.draw(t, t, 'red', [[0.94, 1], [1, 1.05], [1.45, 1.55], [1.93, 2], [2, 3]], { rail: 0.2 });
    c.patch(t, 0, 0.35, 1.2, 1.38, 'red', {});
    c.patch(t, 0, c.beside(-1.4), 1.05, 1.19, 'white', { cols: 16 });
    c.patch(t, c.beside(-1.95), c.beside(-1.36), 1.215, 1.355, 'fire', { cols: 2, readable: true });
    grillePatch(c, t, 0, c.nose(0.55), 0.66, 1.0, 'grilleTruck', { cols: 3, lift: 0.012 });
    c.patch(t, c.nose(0.60), c.nose(0.92), 0.68, 0.95, 'chrome', { cols: 2, lift: 0.010 });
    c.patch(t, c.nose(0.615), c.nose(0.905), 0.70, 0.93, 'lampTruck', { cols: 2, lift: 0.018 });
    c.patch(t, c.beside(-3.0), c.beside(-2.93), 0.74, 0.86, 'amber', { cols: 1, lift: 0.01 });
    seam(c, t, -2.98, 1.0, 1.42, 'gapRed');
    seam(c, t, -2.12, 0.98, 1.42, 'gapRed');
    seam(c, t, -1.78, 0.54, 1.42, 'gapRed');
    handle(c, t, -2.28, 1.30, 'chrome');
    handle(c, t, -1.45, 1.13, 'chrome');
    mirrors(part, [1.13, 1.78, -2.94], 'chrome', 1.5);
    t.box([2.2, 0.27, 0.32], [0, 0.55, -3.30], 'chrome', 0.05);
    t.box([1.1, 0.02, 0.24], [0, 0.69, -3.30], 'steel', 0.004);
    var step = [1.0, 0.42, -1.58], rail = [1.10, 1.75, -1.68];
    BOTH.forEach(function (side) {
      t.box([0.02, 0.9, 0.03], [side * rail[0], rail[1], rail[2]], 'chrome', 0.008);
      t.box([0.24, 0.05, 0.40], [side * step[0], step[1], step[2]], 'steel', 0.01);
      t.rod([side * 0.52, 1.45, -3.21], [side * 0.05, 1.50, -3.205], 0.011, 'gap', 5);
    });
    cabLining(c, cabin, t);

    /* body: pump panel, three lockers a side, hose bed */
    var b = boxSkin(-1.24, 3.2, 1.08, 0.46, 2.05, 0.06, [1.72], 0.47, 0.56);
    hull(b, t, 'red', 0.005);
    t.box([1.9, 1.7, 0.2], [0, 1.2, -1.28], 'trim', 0.01);
    b.patch(t, b.beside(-1.16), b.beside(-0.62), 0.52, 1.95, 'steel', { cols: 2 });
    b.patch(t, b.beside(-1.10), b.beside(-0.68), 1.45, 1.68, 'gauges', { cols: 2, lift: 0.01 });
    BOTH.forEach(function (side) {
      [[-1.0, 0.86], [-0.76, 0.86], [-0.88, 1.16]].forEach(function (p) {
        t.rod([side * 1.07, p[1], p[0]], [side * 1.16, p[1], p[0]], 0.065, 'chrome', 10);
      });
    });
    [[-0.52, 0.28, 0.56], [0.36, 1.04, 0.56], [1.13, 2.31, 1.12], [2.40, 3.08, 0.56]].forEach(function (d) {
      b.patch(t, b.beside(d[0]), b.beside(d[1]), d[2], 1.90, 'chrome', { cols: 3, lift: 0.006 });
      b.patch(t, b.beside(d[0] + 0.03), b.beside(d[1] - 0.03), d[2] + 0.03, 1.87, 'shutter', { cols: 3, lift: 0.012 });
    });
    b.patch(t, b.tail(0.42), b.tail(1.0), 0.6, 1.9, 'chevron', { cols: 2 });
    b.patch(t, b.last, b.tail(0.38), 0.6, 1.9, 'chrome', { cols: 2 });
    b.patch(t, b.last, b.tail(0.355), 0.63, 1.87, 'shutter', { cols: 2, lift: 0.012 });
    lampPatch(b, part.tail, t, b.tail(0.82), b.tail(1.0), 0.66, 1.02, 'tailTruck',
      { cols: 1, lift: 0.016, grow: [0.06, 0.008], bow: 0.006 });
    t.box([2.1, 0.07, 0.36], [0, 0.46, 3.36], 'steel', 0.015);
    b.patch(t, b.beside(-0.55), b.beside(3.1), 1.945, 1.985, 'white', { cols: 4 });
    /* side rails and the ladder on its cradle */
    BOTH.forEach(function (side) {
      t.box([0.05, 0.16, 4.2], [side * 1.0, 2.12, 1.0], 'red', 0.012);
      t.rod([side * 1.0, 2.26, -1.05], [side * 1.0, 2.26, 3.05], 0.018, 'chrome', 6);
      [-1.05, 0.3, 1.7, 3.05].forEach(function (z) { t.rod([side * 1.0, 2.05, z], [side * 1.0, 2.26, z], 0.014, 'chrome', 5); });
      t.box([0.05, 0.09, 4.5], [side * 0.27, 2.62, 0.55], 'silver', 0.012);
      t.box([0.045, 0.06, 4.0], [side * 0.20, 2.72, 0.75], 'silver', 0.01);
    });
    for (var i = 0; i < 14; i++) {
      t.rod([-0.27, 2.62, -1.6 + i * 0.33], [0.27, 2.62, -1.6 + i * 0.33], 0.016, 'silver', 5);
    }
    [-0.5, 2.3].forEach(function (z) { t.box([0.75, 0.5, 0.14], [0, 2.32, z], 'trim', 0.02); });
    t.rod([0, 2.05, 2.3], [0, 2.38, 2.3], 0.34, 'steel', 14);
    return { part: part, screen: screen(cabin), access: { step: step, handhold: [rail[0], rail[1] - 0.30, rail[2]] },
      axles: [-2.36, 1.72], track: 0.90, width: 2.18, beacon: [2.45, -2.72],
      wheel: [0.47, 0.30, 0.285, 'wheelTruck'] };
  };

  /* What every car has: seams, handles, mirrors, wipers, tail and plate. */
  function finishCar(car, o) {
    var s = car.skin, t = car.part.trim, line = car.part.paint, gap = o.gap, spec = s.spec, d = o.doors;
    seam(s, line, d[0], 0.29, o.doorTop, gap);
    seam(s, line, d[1], 0.29, o.doorTop, gap);
    /* the rear door goes round the wheel arch; a coupe has none */
    var z2 = spec.axles[1] - spec.arch - 0.03;
    if (!o.coupe) s.patch(line, function (v) { return s.beside(lerp(z2 - 0.013, d[2] - 0.008, Math.pow(v, 1.5))); },
      function (v) { return s.beside(lerp(z2 + 0.003, d[2] + 0.008, Math.pow(v, 1.5))); },
      0.29, o.doorTop, gap, { cols: 1, rows: 10, lift: 0.010 });
    if (o.sill !== false) s.patch(line, s.beside(d[0]), s.beside(z2), 0.28, 0.295, gap, { cols: 8, rows: 1, lift: 0.006 });
    handle(s, t, d[1] - 0.15, o.doorTop - 0.12, o.trimArt === 'paint' ? 'trim' : o.trimArt);
    if (!o.coupe) handle(s, t, d[2] - 0.17, o.doorTop - 0.11, o.trimArt === 'paint' ? 'trim' : o.trimArt);
    var b = car.cabin.spec.beltZ;
    var m = car.cabin.at(1.03, 0.12);
    mirrors(car.part, [m[0] + 0.02, m[1] + 0.02, m[2]], o.mirror);
    [[-0.62, -0.03], [0.04, 0.62]].forEach(function (w) {
      var p = car.cabin.at(Math.abs(w[0]) / car.cabin.spec.beltWidth[0], 0.05, 0.02);
      var q = car.cabin.at(Math.abs(w[1]) / car.cabin.spec.beltWidth[0], 0.09, 0.02);
      t.rod([w[0], p[1], p[2]], [w[1], q[1], q[2]], 0.008, 'gap', 5);
    });
    o.tail();
    /* boot or tailgate line */
    s.patch(line, s.last, s.tail(0.7), 0.54, 0.554, o.bootGap || gap, { cols: 8, rows: 1, lift: 0.004 });
    if (o.plate) {
      s.patch(t, s.last, s.tail(0.15), o.plate[0] - 0.05, o.plate[0] + 0.05, 'plate', { cols: 2, sides: [1], lift: 0.012 });
      s.patch(t, s.last, s.tail(0.15), o.plate[0] - 0.05, o.plate[0] + 0.05, 'plate', { cols: 2, sides: [-1], lift: 0.012 });
    }
    /* its end sits inside the tip of exhaust-tips.js */
    t.rod([0.52, 0.235, spec.rear - 0.16], [0.52, 0.235, spec.rear - 0.04], 0.028, 'chrome');
    return {
      part: car.part, paint: car.part.paint !== t, width: 2 * Math.max.apply(null, spec.width.map(function (w) { return w[1]; })) + 0.02,
      screen: screen(car.cabin), axles: spec.axles, track: o.track,
      wheel: [o.radius, o.tyre, o.rim, o.wheel]
    };
  }

  /* ---- putting it together ---- */

  var built = {};

  function geometries(kind) {
    if (built[kind]) return built[kind];
    var m = KINDS[kind]();
    if (RC.models.exhaustTips) RC.models.exhaustTips.bake(m.part.trim, kind, artUv);
    return (built[kind] = {
      body: m.part.trim.geometry(), paint: m.paint ? m.part.paint.geometry() : null,
      tail: m.part.tail.geometry(), wheel: wheelGeometry.apply(null, m.wheel),
      radius: m.wheel[0], axles: m.axles, track: m.track, bar: m.bar, barHalf: m.barHalf, beacon: m.beacon, width: m.width,
      screen: m.screen, access: m.access
    });
  }

  function build(kind, color) {
    var g = geometries(kind), group = new THREE.Group();
    function mesh(geometry, mat, name) {
      var o = new THREE.Mesh(geometry, mat);
      o.name = name;
      return o;
    }
    var body = material();
    /* see-through glass always, not only when somebody is inside:
       the cabin fittings show through the pane */
    if (RC.models.vehicleGlass) RC.models.vehicleGlass.apply(body, 'atlas');
    /* traffic.js switches the head lamps on at night; parked cars stay dark */
    body.userData.lampBase = 1.6;
    group.add(mesh(g.body, body, 'body'));
    if (g.paint) group.add(mesh(g.paint, material(color), 'body-paint'));
    group.add(mesh(g.tail, lampMaterial(), 'taillight'));
    var wheels = [], rubber = material();
    [['front-left', -1, 0], ['front-right', 1, 0], ['back-left', -1, 1], ['back-right', 1, 1]].forEach(function (w) {
      var pivot = new THREE.Group();
      pivot.name = 'pivot-' + w[0];
      pivot.position.set(w[1] * g.track, g.radius, g.axles[w[2]]);
      pivot.userData.front = w[2] === 0;
      pivot.userData.radius = g.radius;
      pivot.add(mesh(g.wheel, rubber, 'wheel-' + w[0]));
      group.add(pivot);
      wheels.push(pivot);
    });
    if (RC.models.exhaustTips) RC.models.exhaustTips.mark(group, kind);
    group.userData.wheels = wheels;
    group.userData.headlights = [group.children[0]];
    ['bar', 'barHalf', 'beacon', 'width', 'screen', 'access'].forEach(function (k) { group.userData[k] = g[k]; });
    var paint = new THREE.Color(g.paint ? color : SWATCH[{ van: 'navy', cruiser: 'black',
      ambulance: 'white', firetruck: 'red' }[kind]][0]);
    group.userData.paint = [paint.r, paint.g, paint.b];
    return group;
  }

  /* the parts another body is made from (street-variants.js) */
  return { build: build, ART: ART, SIZE: SIZE, kit: { KINDS: KINDS, saloon: saloon, finishCar: finishCar,
    SEDAN_SKIN: SEDAN_SKIN, BOTH: BOTH, lampPatch: lampPatch, grillePatch: grillePatch } };
})();
