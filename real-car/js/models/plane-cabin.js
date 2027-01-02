/* Real Car — js/models/plane-cabin.js: the inside of the light aeroplane,
 * seen from the pilot's seat, built like the car's (cockpit.js) and with its
 * seats. In the aeroplane's own coordinates: nose -Z, pilot's eye at
 * (-0.29, 2.11, -0.14), wing underside at y 2.25.
 *
 * RC.models.planeCabin = { create() -> group with userData.update(state) } */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.planeCabin = (function () {
  'use strict';

  var PILOT = -0.29;

  /* the instruments about the three live dials, a thousand pixels a metre */
  function face() {
    var canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 400;
    var ctx = canvas.getContext('2d');
    function px(x) { return (x + 0.6) * 1000; }
    function py(y) { return (1.95 - y) * 1000; }
    ctx.fillStyle = '#2b3138';
    ctx.fillRect(0, 0, 1200, 400);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 15px sans-serif';
    function dial(x, y, r, label) {
      var cx = px(x), cy = py(y);
      ctx.fillStyle = '#aab4ba';
      ctx.beginPath(); ctx.arc(cx, cy, r + 7, 0, 7); ctx.fill();
      ctx.fillStyle = '#10151a';
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
      ctx.strokeStyle = ctx.fillStyle = '#e8eef2';
      ctx.lineWidth = 3;
      for (var i = 0; i < 12; i++) {
        var a = i * Math.PI / 6;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
        ctx.lineTo(cx + Math.cos(a) * r * 0.93, cy + Math.sin(a) * r * 0.93);
        ctx.stroke();
      }
      ctx.fillText(label, cx, cy + r * 0.45);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + r * 0.35, cy - r * 0.6); ctx.stroke();
    }
    /* the artificial horizon under the altimeter, and its neighbours */
    var hx = px(-0.2), hy = py(1.72);
    ctx.save();
    ctx.beginPath(); ctx.arc(hx, hy, 66, 0, 7); ctx.clip();
    ctx.fillStyle = '#3d8fd6'; ctx.fillRect(hx - 66, hy - 66, 132, 66);
    ctx.fillStyle = '#8a5a2b'; ctx.fillRect(hx - 66, hy, 132, 66);
    ctx.fillStyle = '#fff'; ctx.fillRect(hx - 40, hy - 2, 80, 4);
    ctx.fillStyle = '#ffbc27'; ctx.fillRect(hx - 30, hy + 4, 22, 5); ctx.fillRect(hx + 8, hy + 4, 22, 5);
    ctx.restore();
    ctx.strokeStyle = '#aab4ba'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(hx, hy, 69, 0, 7); ctx.stroke();
    dial(-0.39, 1.72, 66, 'TURN');
    dial(-0.01, 1.72, 66, 'HDG');
    dial(-0.545, 1.88, 38, 'FUEL');
    dial(-0.545, 1.76, 38, 'OIL');
    dial(0.48, 1.72, 45, 'EGT');
    dial(0.48, 1.86, 45, 'RPM');
    /* radios and a moving map */
    ctx.fillStyle = '#0c0f12';
    ctx.fillRect(px(0.14), py(1.93), 240, 280);
    ctx.font = 'bold 24px monospace';
    ['COM 118.30', 'NAV 110.90', 'SQK  7000'].forEach(function (text, i) {
      ctx.fillStyle = '#16251c';
      ctx.fillRect(px(0.155), py(1.915) + i * 44, 210, 36);
      ctx.fillStyle = '#63f08c';
      ctx.fillText(text, px(0.26), py(1.915) + i * 44 + 19);
    });
    ctx.fillStyle = '#17331f';
    ctx.fillRect(px(0.155), py(1.775), 210, 110);
    ctx.strokeStyle = '#e06fd0'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(px(0.26), py(1.68)); ctx.lineTo(px(0.24), py(1.72));
    ctx.lineTo(px(0.33), py(1.76)); ctx.stroke();
    /* switches along the bottom */
    ctx.font = 'bold 13px sans-serif';
    ['MAG', 'BAT', 'ALT', 'PUMP', 'BCN', 'LAND', 'TAXI', 'NAV', 'STRB', 'PITOT'].forEach(function (name, i) {
      var x = 30 + i * 52;
      ctx.fillStyle = '#d9dee2'; ctx.fillText(name, x, 382);
      ctx.fillStyle = i < 3 ? '#c23527' : '#e8e8e8';
      ctx.fillRect(x - 8, 328, 16, 36);
    });
    var map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    return map;
  }

  function glazing() {
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(170,205,225,0.07)';
    ctx.fillRect(0, 0, 128, 128);
    [[20, 22, 0.16], [52, 8, 0.1]].forEach(function (streak) {
      ctx.strokeStyle = 'rgba(255,255,255,' + streak[2] + ')';
      ctx.lineWidth = streak[1];
      ctx.beginPath(); ctx.moveTo(streak[0], 128); ctx.lineTo(streak[0] + 60, 0); ctx.stroke();
    });
    var map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map: map, transparent: true, depthWrite: false,
      side: THREE.DoubleSide });
  }

  function create() {
    var kit = RC.models.cockpit;
    var cabin = new THREE.Group();
    cabin.name = 'plane-cabin';
    var fixed = new THREE.Group();
    cabin.add(fixed);

    function soft(color, repeat, stitched) { return kit.upholstery(color, repeat, stitched); }
    var trim = soft(0x8d877c, 3, false), lining = soft(0xd8d0c4, 4, false);
    lining.emissiveIntensity = trim.emissiveIntensity = 0.5;     /* out of the grass's green light */
    var dark = soft(0x3a4048, 5, true), carpet = soft(0x34363b, 6, false);
    var black = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.8 });
    var metal = new THREE.MeshStandardMaterial({ color: 0xaab2b8, metalness: 0.6, roughness: 0.35,
      emissive: 0x20252a });
    var red = new THREE.MeshStandardMaterial({ color: 0xc23527, roughness: 0.45, emissive: 0x3a0b06 });

    function box(material, x, y, z, w, h, d, r) {
      var mesh = kit.rounded(w, h, d, r === undefined ? 0.012 : r, material, x, y, z);
      fixed.add(mesh);
      return mesh;
    }
    function bar(material, a, b, radius, parent) {
      var from = new THREE.Vector3(a[0], a[1], a[2]), axis = new THREE.Vector3(b[0], b[1], b[2]).sub(from);
      var mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, axis.length(), 10), material);
      mesh.position.copy(from).addScaledVector(axis, 0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize());
      (parent || fixed).add(mesh);
      return mesh;
    }

    box(carpet, 0, 0.98, 0.04, 1.3, 0.04, 2.06);
    box(black, 0, 1.4, -0.982, 1.3, 0.82, 0.03);            /* firewall */
    box(trim, 0, 1.4, 0.93, 1.3, 0.82, 0.04);               /* behind the back seat */
    box(dark, 0, 1.82, 0.85, 1.24, 0.05, 0.16);
    [-1, 1].forEach(function (s) {
      box(trim, s * 0.6, 1.39, -0.05, 0.04, 0.8, 1.96);
      box(lining, s * 0.63, 1.8, -0.05, 0.075, 0.05, 1.96, 0.022);   /* sill */
      box(dark, s * 0.565, 1.52, -0.05, 0.06, 0.07, 0.62, 0.028);     /* armrest */
      box(black, s * 0.57, 1.2, -0.4, 0.035, 0.2, 0.46);            /* map pocket */
      box(black, s * 0.578, 1.66, -0.28, 0.012, 0.07, 0.19);         /* door handle in its recess */
      box(metal, s * 0.566, 1.66, -0.28, 0.018, 0.022, 0.12);
      /* the door's edges in the lining */
      [-0.74, 0.14].forEach(function (z) { box(black, s * 0.579, 1.39, z, 0.004, 0.76, 0.008, 0.002); });
      box(black, s * 0.579, 1.06, -0.3, 0.004, 0.008, 0.89, 0.002);
      box(lining, s * 0.625, 2.235, 0.08, 0.06, 0.05, 1.7, 0.02);    /* over the door */
      bar(lining, [s * 0.625, 1.8, -1.0], [s * 0.6, 2.255, -0.7], 0.028);   /* windscreen post */
      box(lining, s * 0.63, 2.02, 0.16, 0.05, 0.44, 0.09, 0.02);
      box(lining, s * 0.63, 2.02, 0.88, 0.05, 0.44, 0.1, 0.02);
      /* the other pane's bead: a thin black seal round the opening */
      box(black, s * 0.622, 1.83, -0.38, 0.012, 0.012, 1.0, 0.004);
      box(black, s * 0.622, 2.207, -0.28, 0.012, 0.012, 0.82, 0.004);
    });
    /* headliner, with its seams and a lamp */
    box(lining, 0, 2.238, 0.12, 1.24, 0.024, 1.6);
    box(trim, 0, 2.225, -0.68, 1.22, 0.035, 0.04);
    box(trim, 0, 2.224, 0.16, 1.22, 0.008, 0.03, 0.003);
    box(trim, 0, 2.224, -0.24, 1.22, 0.008, 0.02, 0.003);
    box(trim, 0, 2.222, -0.16, 0.24, 0.012, 0.5, 0.005);           /* overhead console */
    [-1, 1].forEach(function (s) {
      box(trim, s * 0.31, 2.222, -0.55, 0.36, 0.012, 0.12, 0.005);   /* sun visors, up */
      bar(black, [s * 0.14, 2.22, -0.615], [s * 0.48, 2.22, -0.615], 0.005);
    });
    for (var slot = 0; slot < 5; slot++) box(black, 0, 2.214, -0.06 + slot * 0.03, 0.14, 0.006, 0.012, 0.002);
    box(new THREE.MeshStandardMaterial({ color: 0xfff2cc, emissive: 0x8a7a4a }), 0, 2.22, 0.02, 0.1, 0.018, 0.06);

    /* panel, its padded shade and the quadrant under it */
    box(dark, 0, 1.75, -0.838, 1.26, 0.44, 0.055);
    box(black, 0, 1.975, -0.885, 1.28, 0.028, 0.23, 0.013);
    var panel = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.4),
      new THREE.MeshBasicMaterial({ map: face() }));
    panel.position.set(0, 1.75, -0.808);
    fixed.add(panel);
    box(dark, 0.06, 1.43, -0.86, 0.3, 0.24, 0.14, 0.03);
    [[-0.02, black], [0.06, red], [0.14, new THREE.MeshStandardMaterial({ color: 0x2456b8, roughness: 0.45 })]]
      .forEach(function (k) {
        bar(metal, [k[0], 1.5, -0.8], [k[0], 1.53, -0.7], 0.008);
        var knob = new THREE.Mesh(new THREE.SphereGeometry(0.027, 12, 8), k[1]);
        knob.position.set(k[0], 1.535, -0.69);
        fixed.add(knob);
      });
    [PILOT, -PILOT].forEach(function (x) {
      [-0.1, 0.1].forEach(function (d) {
        bar(metal, [x + d, 1.0, -0.86], [x + d, 1.14, -0.93], 0.012);
        box(black, x + d, 1.16, -0.93, 0.08, 0.1, 0.025);
      });
    });

    /* the car's own seats, set so that its driver's eye is the pilot's */
    var seat = kit.seat();
    seat.position.set(PILOT + 0.28, 0.93, -0.16);
    cabin.add(seat);
    var mate = seat.clone();
    mate.position.x += 0.58;
    cabin.add(mate);
    box(dark, 0, 1.22, 0.68, 1.16, 0.16, 0.36, 0.06);
    box(dark, 0, 1.52, 0.85, 1.16, 0.5, 0.12, 0.05);

    /* the control columns turn with the ailerons and move with the elevator */
    var yokes = [PILOT, -PILOT].map(function (x) {
      var yoke = new THREE.Group();
      yoke.position.set(x, 1.66, -0.62);
      cabin.add(yoke);
      bar(black, [0, -0.04, -0.2], [0, -0.04, 0], 0.024, yoke);
      [-1, 1].forEach(function (s) {                                  /* the grips */
        bar(black, [s * 0.155, -0.01, 0.028], [s * 0.15, 0.1, 0.02], 0.027, yoke);
        bar(red, [s * 0.138, 0.085, 0.044], [s * 0.138, 0.085, 0.052], 0.008, yoke);
      });
      var horns = new THREE.CatmullRomCurve3([[-0.15, 0.06, 0.02], [-0.16, 0.0, 0.03], [-0.1, -0.05, 0.02],
        [0, -0.04, 0], [0.1, -0.05, 0.02], [0.16, 0, 0.03], [0.15, 0.06, 0.02]].map(function (p) {
        return new THREE.Vector3(p[0], p[1], p[2]);
      }));
      yoke.add(new THREE.Mesh(new THREE.TubeGeometry(horns, 40, 0.022, 8, false), black));
      return yoke;
    });
    kit.weld(fixed);

    /* the glazing: hardly there but for the sheen across it */
    var pane = glazing();
    function glass(points) {
      var geo = new THREE.BufferGeometry(), pos = [], uv = [];
      [0, 1, 2, 0, 2, 3].forEach(function (i) {
        pos.push.apply(pos, points[i]);
        uv.push(i === 1 || i === 2 ? 1 : 0, i > 1 ? 1 : 0);
      });
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      cabin.add(new THREE.Mesh(geo, pane));
    }
    [-1, 1].forEach(function (s) {
      var x = s * 0.625;
      glass([[x, 1.82, -0.98], [x, 1.82, 0.14], [x, 2.22, 0.14], [x, 2.22, -0.68]]);
      glass([[x, 1.82, 0.19], [x, 1.82, 0.86], [x, 2.22, 0.86], [x, 2.22, 0.19]]);
    });
    glass([[-0.6, 1.84, 0.93], [0.6, 1.84, 0.93], [0.6, 2.22, 0.93], [-0.6, 2.22, 0.93]]);
    glass([[-0.62, 1.98, -1.0], [0.62, 1.98, -1.0], [0.6, 2.23, -0.69], [-0.6, 2.23, -0.69]]);

    /* the artificial horizon stays level with the land, over the painted one */
    var sky = document.createElement('canvas');
    sky.width = 4;
    sky.height = 256;
    var ink = sky.getContext('2d');
    ink.fillStyle = '#3d8fd6'; ink.fillRect(0, 0, 4, 128);
    ink.fillStyle = '#8a5a2b'; ink.fillRect(0, 128, 4, 128);
    ink.fillStyle = '#fff'; ink.fillRect(0, 126, 4, 4);
    var land = new THREE.CanvasTexture(sky);
    land.colorSpace = THREE.SRGBColorSpace;
    var horizon = new THREE.Mesh(new THREE.CircleGeometry(0.066, 32), new THREE.MeshBasicMaterial({ map: land }));
    horizon.name = 'horizon';
    horizon.position.set(-0.2, 1.72, -0.806);
    cabin.add(horizon);
    var amber = new THREE.MeshBasicMaterial({ color: 0xffbc27 });
    [-0.019, 0.019].forEach(function (x) {
      var wing = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.005, 0.002), amber);
      wing.position.set(-0.2 + x, 1.7155, -0.803);
      cabin.add(wing);
    });

    cabin.userData.update = function (state) {
      horizon.rotation.z = -(state.roll || 0);
      land.offset.y = THREE.MathUtils.clamp(state.pitch || 0, -0.5, 0.5) * 0.5;
      yokes.forEach(function (yoke) {
        yoke.rotation.z = THREE.MathUtils.clamp((state.roll || 0) * 1.4, -0.6, 0.6);
        yoke.position.z = -0.62 + THREE.MathUtils.clamp(state.pitch || 0, -0.4, 0.4) * 0.15;
      });
    };
    return cabin;
  }

  return { create: create };
})();
