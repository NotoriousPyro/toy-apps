/* The fighter jet: a swept-wing twin-tail of our own. Local nose -Z, origin
   on the tyre contact plane, metres. Flight supplies the same state as for
   the aeroplane (models/aeroplane.js). */
(function () {
  'use strict';
  var T = THREE, V = T.Vector3, pi = Math.PI;
  var grey = 0x77838f, light = 0x9aa5ae, dark = 0x3d464f, black = 0x0d0f12;
  var steel = 0xb4bcc2, burnt = 0x5c534d, rubber = 0x17191c, red = 0xc4281c;
  var green = 0x1fae68, yellow = 0xffbc27;
  var paint = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.25 });

  function group(parent, x, y, z) {
    var g = new T.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  }

  /* one draw per rigid assembly */
  function batch(parent) {
    var positions = [], normals = [], colors = [];
    function add(geo, color, x, y, z, rx, ry, rz) {
      if (rx) geo.rotateX(rx);
      if (ry) geo.rotateY(ry);
      if (rz) geo.rotateZ(rz);
      geo.translate(x || 0, y || 0, z || 0);
      var c = new T.Color(color), a = geo.attributes;
      var count = geo.index ? geo.index.count : a.position.count;
      for (var i = 0; i < count; i++) {
        var k = geo.index ? geo.index.getX(i) : i;
        positions.push(a.position.getX(k), a.position.getY(k), a.position.getZ(k));
        normals.push(a.normal.getX(k), a.normal.getY(k), a.normal.getZ(k));
        colors.push(c.r, c.g, c.b);
      }
    }
    function box(c, x, y, z, w, h, d, rx, ry, rz) {
      add(new T.BoxGeometry(w, h, d), c, x, y, z, rx, ry, rz);
    }
    function rod(c, a, b, radius, end, open) {
      var axis = b.clone().sub(a), mid = a.clone().lerp(b, 0.5);
      var geo = new T.CylinderGeometry(end == null ? radius : end, radius, axis.length(), 20, 1, !!open);
      geo.applyQuaternion(new T.Quaternion().setFromUnitVectors(new V(0, 1, 0), axis.normalize()));
      add(geo, c, mid.x, mid.y, mid.z);
    }
    function finish() {
      var geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
      geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
      geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
      var mesh = new T.Mesh(geo, paint);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    }
    return { add: add, box: box, rod: rod, finish: finish };
  }

  /* A smooth hull through cross-sections [z, halfWidth, top, bottom]: the
     upper and lower half are ellipses that meet in a chine. `arc` limits it
     to the upper part (a canopy). */
  function loft(sections, x, round, arc) {
    var n = 24, position = [], index = [];
    var from = arc ? 0 : -pi, to = pi;
    sections.forEach(function (s) {
      for (var i = 0; i <= n; i++) {
        var a = from + (to - from) * i / n, c = Math.cos(a), d = Math.sin(a);
        var flat = function (v) { return Math.sign(v) * Math.pow(Math.abs(v), round || 1); };
        var mid = (s[2] + s[3]) / 2;
        var y = arc ? s[3] + flat(d) * (s[2] - s[3]) :
          d >= 0 ? mid + flat(d) * (s[2] - mid) : mid + flat(d) * (mid - s[3]);
        position.push((x || 0) + flat(c) * s[1], y, s[0]);
      }
    });
    for (var j = 0; j < sections.length - 1; j++) {
      for (var i = 0; i < n; i++) {
        var p = j * (n + 1) + i, q = p + n + 1;
        index.push(p, p + 1, q, p + 1, q + 1, q);
      }
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(position, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    return geo;
  }

  /* a flat surface from its outline, thickness about the middle */
  function slab(points, thick) {
    var shape = new T.Shape(points.map(function (p) { return new T.Vector2(p[0], p[1]); }));
    var geo = new T.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true,
      bevelThickness: thick * 0.3, bevelSize: 0.03, bevelSegments: 1 });
    geo.translate(0, 0, -thick / 2);
    return geo;
  }
  function wingSlab(points, thick) { return slab(points, thick).rotateX(pi / 2); }   /* (x, z) */
  function finSlab(points, thick) { return slab(points, thick).rotateY(-pi / 2); }   /* (z, y) */

  /* Roar and whine: noise through a band that opens with the throttle. */
  function sound() {
    var gain, noise, band, whine, whineGain;
    return function (on, power, far) {
      var master = RC.synth && RC.synth.outputNode();
      if (!on || !master) {
        if (gain) {
          noise.stop();
          whine.stop();
          gain.disconnect();
          gain = noise = band = whine = whineGain = null;
        }
        return;
      }
      var ctx = master.context, now = ctx.currentTime;
      if (!gain) {
        gain = ctx.createGain();
        gain.gain.value = 0;
        gain.connect(master);
        var buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        var data = buffer.getChannelData(0), last = 0;
        for (var i = 0; i < data.length; i++) {
          last = (last + 0.08 * (Math.random() * 2 - 1)) / 1.02;
          data[i] = last * 2.5 + (Math.random() * 2 - 1) * 0.18;
        }
        noise = ctx.createBufferSource();
        noise.buffer = buffer;
        noise.loop = true;
        band = ctx.createBiquadFilter();
        band.type = 'lowpass';
        noise.connect(band);
        band.connect(gain);
        whine = ctx.createOscillator();
        whine.type = 'sawtooth';
        whineGain = ctx.createGain();
        whineGain.gain.value = 0.05;
        whine.connect(whineGain);
        whineGain.connect(gain);
        noise.start();
        whine.start();
      }
      band.frequency.setTargetAtTime(350 + power * power * 2600, now, 0.25);
      whine.frequency.setTargetAtTime(420 + power * 1250, now, 0.4);
      whineGain.gain.setTargetAtTime(0.07 - power * 0.045, now, 0.3);
      gain.gain.setTargetAtTime((0.08 + power * 0.3) / (1 + (far || 0) / 70), now, 0.1);
    };
  }

  function instruments() {
    var face = document.createElement('canvas');
    face.width = 512;
    face.height = 160;
    var ctx = face.getContext('2d');
    ctx.fillStyle = '#20262c';
    ctx.fillRect(0, 0, 512, 160);
    [14, 188, 362].forEach(function (x, i) {
      ctx.fillStyle = '#05140c';
      ctx.fillRect(x, 10, 136, 140);
      ctx.strokeStyle = '#3dff9a';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 6, 16, 124, 128);
      ctx.beginPath();
      if (i === 1) {
        [22, 44].forEach(function (r) { ctx.moveTo(x + 68 + r, 88); ctx.arc(x + 68, 88, r, 0, 2 * pi); });
        ctx.moveTo(x + 68, 88);
        ctx.lineTo(x + 100, 56);
      } else {
        for (var y = 44; y < 140; y += 16) {
          ctx.moveTo(x + 20, y);
          ctx.lineTo(x + 40 + (y * (i + 3)) % 70, y);
        }
      }
      ctx.stroke();
      ctx.fillStyle = '#3dff9a';
      ctx.font = 'bold 18px monospace';
      ctx.fillText(['ENGINE', 'RADAR', 'STORES'][i], x + 12, 34);
    });
    return new T.MeshBasicMaterial({ map: new T.CanvasTexture(face) });
  }

  function create() {
    var jet = new T.Group();
    jet.name = 'fighter-jet';
    var body = batch(jet);

    /* fuselage, radome to nozzle; the spine dips where the pilot sits */
    body.add(loft([[-6.9, 0.01, 1.74, 1.72], [-6.2, 0.19, 1.94, 1.56], [-5.3, 0.38, 2.12, 1.42]]), dark);
    body.add(loft([[-5.3, 0.38, 2.12, 1.42], [-4.4, 0.54, 2.2, 1.3], [-3.5, 0.66, 2.17, 1.2],
      [-1.5, 0.78, 2.17, 1.12], [-0.7, 0.86, 2.5, 1.1], [1, 1.0, 2.42, 1.1], [3, 0.92, 2.28, 1.18],
      [4.9, 0.66, 2.16, 1.34]], 0, 0.85), grey);
    /* intakes under the leading-edge roots */
    [-1, 1].forEach(function (s) {
      body.add(loft([[-2.2, 0.34, 1.9, 1.04], [-0.9, 0.4, 1.94, 0.96], [1.6, 0.36, 1.9, 1.02],
        [3.2, 0.2, 1.8, 1.2]], s * 0.93, 0.6), light);
      body.add(new T.CircleGeometry(1, 24).scale(0.27, 0.34, 1), black, s * 0.93, 1.47, -2.21, 0, pi);
    });

    /* wings with their leading-edge strakes, and the tailplanes */
    [-1, 1].forEach(function (s) {
      function side(points) {
        var list = points.map(function (p) { return [s * p[0], p[1]]; });
        return s < 0 ? list.reverse() : list;
      }
      body.add(wingSlab(side([[0.55, -3.4], [1.35, -1.25], [4.5, 1.65], [4.5, 2.75],
        [1.2, 2.9], [0.7, 2.9]]), 0.11), grey, 0, 1.72, 0);
      body.add(wingSlab(side([[0.6, 3.2], [2.75, 5.0], [2.75, 5.75], [0.6, 5.35]]), 0.08), grey, 0, 1.66, 0);
      /* wingtip missiles */
      body.rod(light, new V(s * 4.6, 1.72, 0.75), new V(s * 4.6, 1.72, 3.05), 0.085);
      body.rod(dark, new V(s * 4.6, 1.72, 0.4), new V(s * 4.6, 1.72, 0.75), 0.01, 0.085);
      body.box(red, s * 4.6, 1.72, 2.8, 0.42, 0.025, 0.28);
      body.box(s < 0 ? red : green, s * 4.53, 1.8, 1.72, 0.08, 0.05, 0.16);
      /* a tank on a pylon under each wing */
      body.box(grey, s * 2.4, 1.53, 1.55, 0.09, 0.32, 0.9);
      body.rod(light, new V(s * 2.4, 1.3, 0.55), new V(s * 2.4, 1.3, 2.75), 0.17);
      body.rod(light, new V(s * 2.4, 1.3, -0.05), new V(s * 2.4, 1.3, 0.55), 0.01, 0.17);
      body.rod(light, new V(s * 2.4, 1.3, 2.75), new V(s * 2.4, 1.3, 3.2), 0.17, 0.04);
      /* canted tail fins */
      body.add(finSlab([[2.3, 0], [4.15, 1.9], [4.95, 1.9], [4.7, 0]], 0.09), grey,
        s * 0.62, 2.1, 0, 0, 0, -s * 0.34);
      body.add(finSlab([[3.86, 1.6], [4.15, 1.9], [4.95, 1.9], [4.91, 1.6]], 0.11), dark,
        s * 0.62, 2.1, 0, 0, 0, -s * 0.34);
      /* the roundel */
      body.add(new T.CircleGeometry(0.34, 24), 0x1d4b8f, s * 2.6, 1.79, 1.4, -pi / 2);
      body.add(new T.CircleGeometry(0.15, 24), 0xf4f1e6, s * 2.6, 1.792, 1.4, -pi / 2);
    });

    /* exhaust: petals around a dark throat */
    body.rod(burnt, new V(0, 1.75, 4.85), new V(0, 1.75, 5.75), 0.6, 0.47, true);
    body.rod(black, new V(0, 1.75, 5.72), new V(0, 1.75, 5.0), 0.45, 0.4, true);
    body.add(new T.CircleGeometry(0.55, 24), black, 0, 1.75, 4.98);
    for (var i = 0; i < 12; i++) {
      var a = i * pi / 6;
      body.box(steel, Math.cos(a) * 0.535, 1.75 + Math.sin(a) * 0.535, 5.33, 0.05, 0.025, 0.82,
        0, 0, a + pi / 2);
    }

    /* cockpit: tub, seat, stick, coaming */
    body.box(black, 0, 2.17, -2.4, 0.86, 0.03, 1.9);
    body.box(dark, 0, 2.42, -1.72, 0.44, 0.74, 0.16, -0.2);
    body.box(black, 0, 2.84, -1.6, 0.24, 0.2, 0.17);
    body.box(yellow, 0, 2.98, -1.6, 0.16, 0.05, 0.08);
    body.rod(black, new V(0, 2.17, -2.65), new V(0, 2.38, -2.6), 0.035);
    body.box(black, 0, 2.26, -3.22, 0.74, 0.2, 0.14);
    body.box(black, 0, 2.58, -3.2, 0.7, 0.035, 0.2);
    [-1, 1].forEach(function (s) {
      body.box(dark, s * 0.38, 2.21, -2.35, 0.14, 0.1, 1.5);
      /* canopy sill */
      body.rod(dark, new V(s * 0.56, 2.18, -3.45), new V(s * 0.6, 2.18, -1.35), 0.04);
    });
    /* windscreen bow and the canopy's rear frame */
    [[-3.38, 0.6, 0.72], [-1.42, 0.6, 0.76]].forEach(function (bow) {
      var arch = new T.TorusGeometry(1, 0.035, 6, 24, pi);
      arch.scale(bow[1], bow[2], 1);
      body.add(arch, dark, 0, 2.17, bow[0]);
    });
    /* panel lines: a pale stripe down the spine and a squadron flash */
    body.box(light, 0, 2.47, 0.9, 0.16, 0.03, 2.8);
    [-1, 1].forEach(function (s) { body.box(yellow, s * 0.93, 1.6, 0.2, 0.86, 0.06, 0.18); });

    var canopy = new T.Mesh(loft([[-4.05, 0.04, 2.2, 2.17], [-3.4, 0.6, 2.9, 2.17],
      [-2.4, 0.64, 3.2, 2.17], [-1.5, 0.6, 2.94, 2.17], [-0.75, 0.2, 2.52, 2.17]], 0, 1, true),
      new T.MeshStandardMaterial({ color: 0x8fc4dc, transparent: true, opacity: 0.4,
        roughness: 0.08, metalness: 0.4, depthWrite: false }));
    jet.add(canopy);

    var panel = new T.Mesh(new T.PlaneGeometry(0.66, 0.21), instruments());
    panel.position.set(0, 2.45, -3.11);
    panel.rotation.x = -0.25;
    jet.add(panel);
    /* head-up display: a pane and its marks */
    var hud = new T.Group();
    var mark = new T.MeshBasicMaterial({ color: 0x4dffa6, transparent: true, opacity: 0.85 });
    [[0, 0, 0.012, 0.012], [-0.04, 0, 0.035, 0.004], [0.04, 0, 0.035, 0.004],
      [-0.09, 0.05, 0.05, 0.003], [0.09, 0.05, 0.05, 0.003],
      [-0.09, -0.05, 0.05, 0.003], [0.09, -0.05, 0.05, 0.003]].forEach(function (m) {
      var line = new T.Mesh(new T.PlaneGeometry(m[2], m[3]), mark);
      line.position.set(m[0], m[1], 0);
      hud.add(line);
    });
    hud.position.set(0, 2.74, -3.2);
    jet.add(hud);
    body.finish();

    /* tricycle gear with doors; it folds away in flight */
    var gears = [], wheels = [];
    function gear(x, z, r, fold) {
      var leg = group(jet, x, 1.25, z), strut = batch(leg);
      strut.rod(steel, new V(0, 0, 0), new V(0, r - 1.25, 0), 0.07);
      strut.rod(steel, new V(0, -0.1, 0.35), new V(0, r - 0.85, 0), 0.035);
      strut.box(light, x ? Math.sign(x) * 0.14 : 0.18, -0.3, 0, 0.035, 0.5, 0.6);
      strut.finish();
      var pivot = group(leg, 0, r - 1.25, 0), wheel = batch(pivot);
      wheel.add(new T.TorusGeometry(r * 0.68, r * 0.32, 10, 20), rubber, 0, 0, 0, 0, pi / 2);
      wheel.rod(steel, new V(-0.09, 0, 0), new V(0.09, 0, 0), r * 0.45);
      wheel.box(dark, 0, 0, 0, 0.19, r * 0.7, 0.03);
      wheel.finish();
      wheels.push({ pivot: pivot, radius: r });
      gears.push({ leg: leg, fold: fold });
    }
    gear(0, -3.9, 0.26, 1.5);
    gear(-1.25, 1.35, 0.36, 1.5);
    gear(1.25, 1.35, 0.36, 1.5);

    /* boarding ladder, hung on the left sill while nobody is aboard */
    var ladder = group(jet, 0, 0, -2.4), rungs = batch(ladder);
    [-0.24, 0.24].forEach(function (z) {
      rungs.rod(yellow, new V(-1.18, 0.02, z), new V(-0.52, 2.24, z), 0.032);
      rungs.rod(yellow, new V(-0.52, 2.24, z), new V(-0.4, 2.2, z), 0.032);
    });
    for (var k = 1; k < 7; k++) rungs.box(yellow, -1.18 + k * 0.095, 0.02 + k * 0.32, 0, 0.1, 0.035, 0.5);
    rungs.finish();

    /* moving surfaces */
    var elevons = [-1, 1].map(function (s) {
      var hinge = group(jet, s * 2.6, 1.72, 2.85), flap = batch(hinge);
      flap.box(dark, 0, 0, 0.17, 2.4, 0.06, 0.34, 0, s * 0.045);
      flap.finish();
      return hinge;
    });
    var flame = new T.Group();
    [[0.38, 2.6, 0xff7a1e, 0.5], [0.24, 1.7, 0x9fc4ff, 0.75]].forEach(function (f) {
      var cone = new T.ConeGeometry(f[0], f[1], 20, 1, true);
      cone.rotateX(pi / 2);
      cone.translate(0, 0, f[1] / 2);
      var mesh = new T.Mesh(cone, new T.MeshBasicMaterial({ color: f[2], transparent: true,
        opacity: f[3], blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
      mesh.raycast = function () {};
      flame.add(mesh);
    });
    flame.position.set(0, 1.75, 5.5);
    flame.visible = false;
    jet.add(flame);

    var contact = batch(jet);
    [[0, -3.9], [-1.25, 1.35], [1.25, 1.35]].forEach(function (p) {
      contact.add(new T.CircleGeometry(0.3, 16).scale(0.62, 1, 1), rubber, p[0], 0.008, p[1], -pi / 2);
    });
    var shade = contact.finish();
    shade.material = new T.MeshBasicMaterial({ color: 0x171717, transparent: true, opacity: 0.48 });
    shade.castShadow = false;

    var audio = sound(), down = 1, clock = 0;
    jet.userData = {
      jet: true,
      size: { x: 9.4, z: 12.7, height: 4 },
      doorSide: '-x', mount: new V(-1.7, 0, -2.4), cockpit: new V(0, 2.8, -2.2),
      stopSound: function () { audio(false); },
      update: function (dt, state) {
        var power = state.power || 0, speed = state.speed || 0, grounded = state.grounded !== false;
        clock += dt;
        /* wheels up once well away, out again low down or slow */
        var out = grounded || (state.altitude || 0) < 25 || speed < 45 ? 1 : 0;
        down = dt ? T.MathUtils.clamp(down + (out ? dt : -dt) * 1.4, 0, 1) : out;
        gears.forEach(function (g) {
          g.leg.rotation.x = (1 - down) * g.fold;
          g.leg.visible = down > 0.02;
        });
        if (grounded) wheels.forEach(function (w) { w.pivot.rotation.x -= dt * speed / w.radius; });
        shade.visible = grounded;
        ladder.visible = grounded && !state.on && speed < 0.5;
        var burn = state.on ? Math.max(0, (power - 0.55) / 0.45) : 0;
        flame.visible = burn > 0.02;
        flame.scale.set(1, 1, burn * (1 + 0.07 * Math.sin(clock * 47) + 0.05 * Math.sin(clock * 31)));
        var pitch = T.MathUtils.clamp(state.pitch || 0, -0.35, 0.35);
        var roll = T.MathUtils.clamp(state.roll || 0, -0.4, 0.4);
        elevons[0].rotation.x = pitch - roll;
        elevons[1].rotation.x = pitch + roll;
        audio(!!state.on && !state.silent, power, state.far);
      }
    };
    jet.userData.update(0, {});
    return jet;
  }

  /* white letters on a colour, for a sign or (clear behind them) the ground */
  function lettering(text, back) {
    var cv = typeof document !== 'undefined' && document.createElement('canvas');
    if (!cv) return new T.MeshBasicMaterial({ color: back || yellow });
    cv.width = 512;
    cv.height = 128;
    var g = cv.getContext('2d');
    if (back) {
      g.fillStyle = back;
      g.fillRect(0, 0, 512, 128);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 8;
      g.strokeRect(8, 8, 496, 112);
    }
    g.fillStyle = back ? '#ffffff' : '#ffd21e';
    g.font = 'bold 60px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 256, 68, 470);
    var map = new T.CanvasTexture(cv);
    map.colorSpace = T.SRGBColorSpace;
    /* unlit: it reads at night too */
    return new T.MeshBasicMaterial({ map: map, transparent: !back });
  }

  /* A board on two posts. It faces +z before turning by `yaw`; each face in
     `texts` (front, back) reads the right way round. The posts stop a car. */
  function signBoard(name, texts, width, high, x, z, yaw) {
    var sign = new T.Group(), post = new T.MeshStandardMaterial({ color: 0x8d949b, roughness: 0.5 });
    var tall = width / 4;
    sign.name = name;
    [-1, 1].forEach(function (side) {
      var leg = new T.Mesh(new T.CylinderGeometry(0.09, 0.09, high, 8), post);
      leg.position.set(side * width * 0.4, high / 2, 0);
      leg.castShadow = true;
      sign.add(leg);
    });
    texts.forEach(function (text, k) {
      var face = new T.Mesh(new T.PlaneGeometry(width, tall), lettering(text, '#0b3d91'));
      face.position.set(0, high + tall / 2, k ? -0.1 : 0.1);
      face.rotation.y = k * pi;
      sign.add(face);
    });
    sign.position.set(x, 0, z);
    sign.rotation.y = yaw;
    sign.userData.solids = [-1, 1].map(function (side) {
      return { x: side * width * 0.4, z: 0, hx: 0.12, hz: 0.12 };
    });
    return sign;
  }

  /* From the end of the airport road to the stand: signs and paint. The
     hangar hides the jet from there. */
  function wayThere(root) {
    var paint = new T.MeshBasicMaterial({ color: yellow });
    function flat(w, d, material, x, z, y) {
      var m = new T.Mesh(new T.PlaneGeometry(w, d), material);
      m.rotation.x = -pi / 2;
      m.position.set(x, y || 0.08, z);
      root.add(m);
      return m;
    }
    /* the line to follow: south past the road's end, then west */
    flat(0.35, 49, paint, -8, 438.5);
    flat(82, 0.35, paint, -49, 463);
    /* the stand */
    flat(14, 0.3, paint, -99, 446.5);
    flat(0.3, 16.5, paint, -106, 454.75);
    flat(0.3, 16.5, paint, -92, 454.75);
    /* read by somebody coming from the east */
    flat(11, 2.75, lettering('FIGHTER JET'), -89.4, 454.5, 0.09).rotation.z = pi / 2;
    root.add(signBoard('jet-road-sign', ['FIGHTER JET \u27a1'], 6, 2, -12, 418, pi));
    root.add(signBoard('jet-stand-sign', ['FIGHTER JET', 'FIGHTER JET'], 6, 4.6, -90.5, 444, pi / 2));
  }

  function place(root) {
    var jet = create();
    jet.position.set(-99, 0.05, 455);
    jet.rotation.y = pi;
    root.add(jet);
    /* its stand: a yellow lead-in to the runway */
    var line = new T.Mesh(new T.PlaneGeometry(0.21, 15),
      new T.MeshBasicMaterial({ color: yellow }));
    line.rotation.x = -pi / 2;
    line.position.set(-99, 0.075, 468.5);
    root.add(line);
    RC.models.fighterJet.jet = jet;
    wayThere(root);
    /* Where the satnav takes him: the foot of the cockpit ladder, and the way
       there from the road along the painted line, round the nose. */
    var mount = jet.userData.mount, x = jet.position.x - mount.x, z = jet.position.z - mount.z;
    RC.models.fighterJet.stand = { x: x, z: z, lane: [{ x: -8, z: 430 }, { x: -8, z: 463 },
      { x: -94, z: 463 }, { x: -95.5, z: z }, { x: x, z: z }],
      /* what to walk round from close by, and where to come in at the ladder */
      around: { x0: -104.5, x1: -93.5, z0: 448, z1: 462, door: { x: -92.5, z: z } } };
  }

  RC.models.fighterJet = { create: create, place: place, jet: null, stand: null };
})();
