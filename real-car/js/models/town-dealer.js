/* Showroom faces local +Z. Only the forecourt knows the stock positions. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.townDealer = (function () {
  'use strict';

  var steel = 0x263442, trim = 0xb7c2ca, white = 0xf4f3ec, red = 0xc82e20;

  /* One draw per finish, including the narrow curtain wall sections. */
  function structure(root) {
    var parts = [[], [], []];
    function box(x, y, z, w, h, d, colour, finish) {
      parts[finish || 0].push([new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z),
        new THREE.Color(colour)]);
    }
    function build() {
      parts.forEach(function (items, i) {
        if (!items.length) return;
        var mat = i === 1 ? new THREE.MeshBasicMaterial({ toneMapped: false }) :
          new THREE.MeshStandardMaterial(i === 2 ?
            { transparent: true, opacity: 0.22, depthWrite: false, roughness: 0.12 } :
            { roughness: 0.64, metalness: 0.13 });
        var batch = new THREE.InstancedMesh(new THREE.BoxGeometry(), mat, items.length);
        items.forEach(function (part, j) {
          batch.setMatrixAt(j, part[0]);
          batch.setColorAt(j, part[1]);
        });
        batch.castShadow = batch.receiveShadow = !i;
        root.add(batch);
      });
    }
    return { box: box, build: build };
  }

  function paint(w, h, draw) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  function lettering(root, text, w, h, x, y, z, yaw) {
    var map = paint(1024, 128, function (ctx) {
      ctx.fillStyle = '#162534';
      ctx.fillRect(0, 0, 1024, 128);
      ctx.fillStyle = '#ff4435';
      for (var i = 0; i < 3; i++) {
        ctx.beginPath();
        var u = 20 + 35 * i;
        ctx.moveTo(u, 101); ctx.lineTo(u + 37, 27);
        ctx.lineTo(u + 61, 27); ctx.lineTo(u + 24, 101); ctx.fill();
      }
      ctx.fillStyle = '#fffdf3';
      ctx.font = 'bold 90px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(text, 584, 96, 835);
    });
    var panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: map, toneMapped: false }));
    panel.position.set(x, y, z);
    panel.rotation.y = yaw || 0;
    root.add(panel);
  }

  function showroom() {
    /* one level: js/shop-access.js takes a building by its levels of detail */
    var root = new THREE.LOD(), inner = new THREE.Group(), frame = structure(inner), box = frame.box;
    root.addLevel(inner, 0);
    root.name = 'shop';  /* solid shell for the vehicle and walking colliders */
    root.userData.size = { x: 30, z: 12, height: 6.6 };
    box(0, 0.08, 0, 30, 0.16, 12, 0x888e91);
    box(0, 2.45, -5.88, 30, 4.9, 0.24, 0xbfc4c5);
    box(0, 5.57, 0, 30.5, 1.66, 12.5, steel);
    box(0, 6.43, 0, 30.7, 0.12, 12.7, trim);
    box(0, 4.77, 6.27, 30.6, 0.1, 0.08, red, 1);
    box(0, 4.73, 0, 29.8, 0.08, 11.9, 0x545c65, 1);
    /* Ribbed service shutter, pedestrian exit and weather hood at the back. */
    box(-8, 1.9, -6.12, 5, 3.8, 0.21, steel);
    for (var rib = 1; rib <= 18; rib++) {
      box(-8, rib * 0.19, -6.24, 4.7, 0.17, 0.06, trim);
    }
    box(8, 1.22, -6.12, 1.34, 2.44, 0.21, steel);
    box(8, 1.3, -6.25, 1, 0.055, 0.07, trim);
    box(8, 2.66, -6.54, 2, 0.12, 1.2, steel);
    box(8, 2.58, -6.7, 1, 0.04, 0.15, white, 1);
    box(0, 5.58, 6.33, 13.6, 1.46, 0.2, 0x152334);
    lettering(inner, 'FAIRVIEW MOTORS', 13.4, 1.38, 0, 5.58, 6.44);
    /* A glass door between two fixed panes, header track, safety stripes and steel pulls. */
    box(0, 3.15, 6.53, 2.82, 0.22, 2.5, steel);
    box(0, 3.02, 7.5, 2.6, 0.04, 0.12, white, 1);
    [-1, 1].forEach(function (s) {
      box(s * 0.91, 2.43, 5.91, 0.86, 4.5, 0.045, 0x5793ac, 2);
      box(s * 0.52, 1.07, 5.93, 0.08, 2.14, 0.16, steel);
    });
    box(0, 2.12, 5.93, 1.12, 0.08, 0.16, steel);
    box(0, 3.42, 5.91, 0.96, 2.5, 0.045, 0x5793ac, 2);
    for (var i = -5; i <= 5; i++) {
      var x = i * 2.7;
      if (i) box(x, 2.43, 5.91, 2.68, 4.5, 0.045, 0x5793ac, 2);
      box(x - 1.35, 2.43, 5.95, 0.105, 4.64, 0.16, steel);
      box(x, 3.76, 5.97, 2.7, 0.08, 0.1, steel);
      if (i) box(x, 0.21, 5.95, 2.7, 0.12, 0.15, steel);
      box(x, 5.56, -6.26, 0.035, 1.52, 0.035, trim);
      box(x, 2.43, -6.02, 0.14, 4.7, 0.1, 0x929ca0);
      if (Math.abs(i) >= 3) box(x, 5.58, 6.26, 0.032, 1.5, 0.035, 0x536475);
    }
    [-1, 1].forEach(function (s) {
      box(s * 15.27, 4.77, 0, 0.08, 0.1, 12.5, red, 1);
      box(s * 14.85, 2.44, 5.95, 0.17, 4.7, 0.2, steel);
      box(s * 14.85, 2.44, -4, 0.26, 4.7, 4, 0xbfc4c5);
      box(s * 14.85, 2.44, 2, 0.04, 4.55, 8, 0x5793ac, 2);
      box(s * 14.85, 3.76, 2, 0.15, 0.08, 8, steel);
      for (var j = -2; j <= 4; j += 2) box(s * 14.85, 2.44, j, 0.2, 4.7, 0.12, steel);
      /* Lit wall panels and recessed linear fixtures. */
      for (var k = 0; k < 4; k++) {
        box(s * (3 + 3 * k), 4.66, 0, 0.18, 0.06, 9, white, 1);
        box(s * (4 + 2.6 * k), 2.55, -5.71, 2.53, 3.75, 0.06, 0xb6c7ce, 1);
      }
      var car = RC.models.vehicles.sedan(s < 0 ? 0xe34023 : 0xd7e0e8);
      delete car.userData.wheels;
      car.position.set(7.6 * s, 0.18, 2.35);
      car.rotation.y = Math.PI - s * 0.92;
      inner.add(car);
    });
    /* Reception island and walnut slats behind it. */
    box(0, 0.7, -2.7, 4.4, 1.1, 1.15, steel);
    box(0, 1.28, -2.7, 4.6, 0.1, 1.3, white, 1);
    for (var n = -12; n <= 12; n++) box(n * 0.2, 2.42, -5.64, 0.14, 4.5, 0.17, 0x97552c);
    var floor = paint(1024, 410, function (ctx, w, h) {
      ctx.fillStyle = '#737779'; ctx.fillRect(0, 0, w, h);
      [252, 772].forEach(function (cx) {
        var pool = ctx.createRadialGradient(cx, 285, 40, cx, 285, 220);
        pool.addColorStop(0, '#fef5db'); pool.addColorStop(1, '#77777700');
        ctx.fillStyle = pool; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#393631'; ctx.beginPath();
        ctx.ellipse(cx, 285, 85, 43, 0, 0, 2 * Math.PI); ctx.fill();
      });
      ctx.fillStyle = '#00000022';
      for (var i = 0; i < w; i += 42) {
        ctx.fillRect(i, 0, 1, h); ctx.fillRect(0, i, w, 1);
      }
    });
    var tile = new THREE.Mesh(new THREE.PlaneGeometry(29.7, 11.8),
      new THREE.MeshBasicMaterial({ map: floor }));
    tile.rotation.x = -Math.PI / 2;
    tile.position.y = 0.17;
    inner.add(tile);
    frame.build();
    inner.add(door());
    if (RC.businessParts) RC.businessParts.attach(root, 'showroom');
    return root;
  }

  /* the hinge js/shop-access.js swings: a steel frame round one pane */
  function door() {
    var hinge = new THREE.Group(), frame = structure(hinge), box = frame.box;
    hinge.name = 'front-door';
    hinge.position.set(-0.461, 0.16, 5.92);
    [0.035, 0.887].forEach(function (x) { box(x, 0.98, 0, 0.07, 1.92, 0.05, steel); });
    [0.07, 1.91].forEach(function (y) { box(0.461, y, 0, 0.92, 0.1, 0.05, steel); });
    box(0.461, 0.99, 0, 0.8, 1.76, 0.02, 0x5793ac, 2);
    [-0.06, 0.06].forEach(function (z) { box(0.8, 1.05, z, 0.04, 0.5, 0.04, white); });
    frame.build();
    return hinge;
  }

  function forecourt(lot, stock) {
    var root = new THREE.Group(), frame = structure(root), box = frame.box;
    root.name = 'dealership-forecourt';
    root.position.set(lot.x, 0, lot.z);
    var w = lot.w, d = lot.d, edge = -w / 2;
    var paving = paint(1024, 1024, function (ctx, width, height) {
      var pixels = ctx.createImageData(width, height), seed = 31;
      for (var i = 0; i < pixels.data.length; i += 4) {
        seed = Math.imul(seed, 1664525) + 1013904223;
        var v = 58 + (seed >>> 27);
        pixels.data.set([v, v + 1, v + 3, 255], i);
      }
      ctx.putImageData(pixels, 0, 0);
      ctx.scale(width / w, height / d);
      ctx.translate(w / 2, d / 2);
      ctx.strokeStyle = '#e2dfcf'; ctx.lineWidth = 0.12;
      stock.forEach(function (s) {
        var x = s.x - lot.x, z = s.z - lot.z;
        ctx.beginPath();
        ctx.moveTo(x - 3, z - 1.8); ctx.lineTo(x + 3, z - 1.8);
        ctx.lineTo(x + 3, z + 1.8); ctx.lineTo(x - 3, z + 1.8); ctx.stroke();
        box(x + 2.55, 0.09, z, 0.18, 0.14, 1.8, 0xb2afa7);
      });
    });
    var slab = new THREE.Mesh(new THREE.PlaneGeometry(w, d),
      new THREE.MeshLambertMaterial({ map: paving }));
    slab.rotation.x = -Math.PI / 2;
    slab.position.y = 0.02;
    slab.receiveShadow = true;
    /* Soft falloff under the two lot lamps, without extra scene lights. */
    var halo = paint(128, 128, function (ctx) {
      var g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, '#ffefbc68'); g.addColorStop(1, '#ffefbc00');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    });
    var spill = new THREE.MeshBasicMaterial({ map: halo, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false });
    [-12, 12].forEach(function (z) {
      var light = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), spill);
      light.rotation.x = -Math.PI / 2;
      light.position.set(0, 0.027, z);
      light.onBeforeRender = function () {
        spill.opacity = RC.daycycle && RC.daycycle.isNight() ? 0.58 : 0;
      };
      root.add(light);
    });
    root.add(slab);
    /* Aisle to the central doors, concrete apron and short steel bollards. */
    box(7.5, 0.085, 0, 3, 0.13, 32, 0xb5b4ab);
    for (var i = -7; i <= 7; i++) {
      box(7.5, 0.151, i * 2, 3, 0.006, 0.028, 0x747672);
      if (i % 2) {
        box(6.36, 0.58, i * 2, 0.14, 0.88, 0.14, steel);
        box(6.36, 0.95, i * 2, 0.15, 0.08, 0.15, white, 1);
      }
    }
    [-1, 1].forEach(function (s) {
      box(0, 0.09, s * (d / 2 - 0.12), w, 0.14, 0.24, 0xb4aea4);
      box(3.5, 0.08, s * 12, 4.8, 0.12, 1.4, trim);
      box(3.5, 2.5, s * 12, 0.14, 5, 0.14, steel);
      box(2.5, 5, s * 12, 2.2, 0.16, 0.5, steel);
      box(1.9, 4.9, s * 12, 0.9, 0.06, 0.4, white, 1);
    });
    /* The central aisle continues across the narrow verge to the road. */
    box(edge - 1, 0.013, 0, 2, 0.026, 8, 0x858585);
    var px = edge + 3.5, pz = 11.5;
    root.userData.poles = [
      { x: lot.x + px, z: lot.z + pz },
      { x: lot.x + 3.5, z: lot.z - 12 },
      { x: lot.x + 3.5, z: lot.z + 12 }
    ];
    box(px, 2.1, pz, 0.62, 4.2, 0.48, steel);
    box(px, 4.4, pz, 5.6, 1.4, 0.45, steel);
    box(px, 3.72, pz, 5.65, 0.1, 0.48, red, 1);
    lettering(root, 'CAR SALES', 5.5, 1.12, px, 4.42, pz + 0.24);
    lettering(root, 'CAR SALES', 5.5, 1.12, px, 4.42, pz - 0.24, Math.PI);
    frame.build();
    return root;
  }

  return { showroom: showroom, forecourt: forecourt };
})();
