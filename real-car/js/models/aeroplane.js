/* Light tourer. Local nose -Z, origin on the tyre contact plane.
   Flight supplies seconds, metres, m/s, angles in radians and power 0..1. */
(function () {
  'use strict';
  var T = THREE, V = T.Vector3, pi = Math.PI;
  var ivory = 0xf6f4e9, red = 0xcb3020, navy = 0x152840, steel = 0x939da6;
  var rubber = 0x17191c, yellow = 0xffbc27;
  var paint = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.48 });

  function group(parent, x, y, z) {
    var g = new T.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  }

  /* Bake rigid parts in pivot-local space, one draw per moving assembly. */
  function batch(parent) {
    var positions = [], normals = [], colors = [];
    function add(geo, color, x, y, z, rx, ry, rz) {
      geo.rotateX(rx || 0);
      geo.rotateY(ry || 0);
      geo.rotateZ(rz || 0);
      geo.translate(x, y, z);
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
    function rod(c, a, b, radius, end) {
      var axis = b.clone().sub(a), mid = a.clone().lerp(b, 0.5);
      var geo = new T.CylinderGeometry(end == null ? radius : end, radius, axis.length(), 12);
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

  function sound() {
    var gain, motor, blades;
    return function (power) {
      var master = RC.synth && RC.synth.outputNode();
      if (!power || !master) {
        if (gain) {
          motor.stop();
          blades.stop();
          gain.disconnect();
          gain = motor = blades = null;
        }
        return;
      }
      var ctx = master.context, now = ctx.currentTime;
      if (!gain) {
        gain = ctx.createGain();
        gain.gain.value = 0;
        gain.connect(master);
        motor = ctx.createOscillator();
        blades = ctx.createOscillator();
        motor.type = 'triangle';
        blades.type = 'sine';
        motor.connect(gain);
        blades.connect(gain);
        motor.start();
        blades.start();
      }
      var hz = 15 + power * 30;
      motor.frequency.setTargetAtTime(hz * 2, now, 0.15);
      blades.frequency.setTargetAtTime(hz * 3, now, 0.15);
      gain.gain.setTargetAtTime(0.025 + power * 0.055, now, 0.04);
    };
  }

  function create() {
    var plane = new T.Group(), body = batch(plane), box = body.box, rod = body.rod;
    plane.name = 'prop-plane';
    /* What of the body fills the cabin: out of the way in the pilot's view. */
    var shell = batch(plane);
    /* Rounded cowling and tapered tail boom. */
    rod(ivory, new V(0, 1.12, -2.35), new V(0, 1.12, -1), 0.44, 0.68);
    shell.rod(ivory, new V(0, 1.12, -1), new V(0, 1.12, 0.8), 0.68);
    rod(ivory, new V(0, 1.12, 0.8), new V(0, 1.43, 4), 0.68, 0.12);
    rod(red, new V(0, 1.12, -2.36), new V(0, 1.12, -2.13), 0.45, 0.49);
    rod(steel, new V(0, 1.12, -2.34), new V(0, 1.12, -2.53), 0.13);
    rod(red, new V(0, 1.12, -2.52), new V(0, 1.12, -2.84), 0.17, 0.02);
    var prop = group(plane, 0, 1.12, -2.46), blades = batch(prop);
    var wheels = [], ailerons = [], needles = [];
    /* the wing's white underside, which the grass would light plain green */
    var belly = new T.MeshStandardMaterial({ color: 0x8f9498, emissive: 0x808386, roughness: 0.55 });
    var glass = new T.Mesh(new T.BoxGeometry(1.24, 0.74, 1.86),
      new T.MeshStandardMaterial({ color: 0x548399, transparent: true, opacity: 0.28,
        roughness: 0.14, depthWrite: false, side: T.DoubleSide }));
    glass.position.set(0, 1.89, -0.1);
    plane.add(glass);
    shell.box(ivory, 0, 1.63, -0.1, 1.26, 0.36, 1.88);
    shell.box(navy, 0, 1.89, -0.93, 1.21, 0.23, 0.24);
    function gear(x, z, r) {
      rod(steel, new V(x * 0.32, 0.92, z), new V(x, r, z), 0.052);
      var pivot = group(plane, x, r, z), wheel = batch(pivot);
      wheel.add(new T.TorusGeometry(r * 0.71, r * 0.29, 8, 20), rubber, 0, 0, 0, 0, pi / 2);
      wheel.rod(steel, new V(-0.06, 0, 0), new V(0.06, 0, 0), r * 0.51);
      wheel.box(navy, 0, 0, 0, 0.124, r * 0.8, 0.022);
      wheel.finish();
      wheels.push({ pivot: pivot, radius: r });
    }
    gear(0, -1.82, 0.2);
    [-1, 1].forEach(function (s) {
      gear(s * 1.05, 0.45, 0.26);
      blades.box(rubber, 0, s * 0.52, 0, 0.125, 0.83, 0.04, 0, s * 0.23);
      blades.box(yellow, 0, s * 0.96, 0, 0.12, 0.09, 0.04);
      shell.box(navy, s * 0.32, 1.89, 0.32, 0.46, 0.55, 0.14, 0.12);
      [-1.03, 0.08, 0.83].forEach(function (z) {
        shell.box(ivory, s * 0.62, 1.92, z, 0.065, 0.78, 0.065);
      });
      box(red, s * 0.637, 1.53, -0.1, 0.025, 0.13, 1.9);
      box(navy, s * 0.644, 1.42, -0.1, 0.025, 0.045, 1.9);
      box(steel, s * 0.66, 1.71, -0.12, 0.035, 0.035, 0.17);
      rod(red, new V(s * 0.61, 1.51, 0.81), new V(s * 0.12, 1.45, 3.94), 0.071, 0.019);
      rod(ivory, new V(s * 0.42, 0.79, 0), new V(s * 3.42, 2.31, -0.35), 0.042);
      box(ivory, s * 2.94, 2.32, -0.34, 4.52, 0.135, 1.31);
      /* underneath: ribs, the spar's rivet line, the flap gap and hatches */
      [1.25, 1.95, 2.65, 3.35, 4.05, 4.75].forEach(function (x) {
        box(steel, s * x, 2.2515, -0.34, 0.018, 0.004, 1.31);
        box(navy, s * (x + 0.28), 2.251, -0.16, 0.13, 0.004, 0.13);
      });
      box(steel, s * 2.94, 2.2515, -0.5, 4.5, 0.004, 0.022);
      box(steel, s * 2.94, 2.2515, 0.05, 4.5, 0.004, 0.014);
      box(navy, s * 3.84, 2.2515, 0.3, 2.68, 0.005, 0.03);
      box(red, s * 2.94, 2.2505, -0.9, 4.5, 0.004, 0.1);
      rod(ivory, new V(s * 0.68, 2.32, -0.99), new V(s * 5.2, 2.32, -0.99), 0.068);
      box(ivory, s * 1.24, 2.31, 0.48, 2.48, 0.09, 0.33);
      var under = new T.Mesh(new T.PlaneGeometry(4.5, 1.3), belly);
      under.rotation.x = pi / 2;
      under.position.set(s * 2.94, 2.2518, -0.34);
      plane.add(under);
      box(red, s * 5.32, 2.32, -0.18, 0.25, 0.14, 1.64);
      box(red, s * 4.82, 2.32, -0.34, 0.15, 0.142, 1.31);
      box(s < 0 ? red : 0x18ab66, s * 5.46, 2.32, -0.8, 0.055, 0.07, 0.13);
      var hinge = group(plane, s * 3.84, 2.31, 0.33), flap = batch(hinge);
      flap.box(ivory, 0, 0, 0.16, 2.68, 0.072, 0.32);
      flap.finish();
      ailerons.push(hinge);
    });
    box(ivory, 0, 2.32, 0.03, 1.36, 0.135, 1.24);
    blades.finish();
    box(ivory, 0, 1.49, 3.47, 3.6, 0.09, 0.67);
    box(ivory, 0, 2.05, 3.52, 0.12, 1.47, 0.66, 0.27);
    box(red, 0, 2.68, 3.71, 0.13, 0.2, 0.68, 0.27);
    var rudder = group(plane, 0, 1.56, 3.75), fin = batch(rudder);
    fin.box(red, 0, 0.57, 0.16, 0.085, 1.18, 0.31, 0.27);
    fin.finish();
    var elevator = group(plane, 0, 1.49, 3.81), tail = batch(elevator);
    tail.box(red, 0, 0, 0.14, 3.58, 0.065, 0.28);
    tail.finish();

    /* One texture for all three fixed scales, with independent needles. */
    var face = document.createElement('canvas');
    face.width = 768;
    face.height = 256;
    var ctx = face.getContext('2d');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    [-0.39, -0.2, -0.01].forEach(function (x, index) {
      var cx = index * 256 + 128;
      ctx.beginPath();
      ctx.arc(cx, 128, 111, 0, 2 * pi);
      ctx.fillStyle = '#131a20';
      ctx.fill();
      ctx.strokeStyle = '#aebbc0';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.fillStyle = 'white';
      ctx.font = 'bold 23px sans-serif';
      ctx.fillText(['M/S', 'ALT M', 'PWR %'][index], cx, 92);
      for (var i = 0; i <= 10; i++) {
        var a = i * 0.5 - 2.5;
        var dx = Math.sin(a), dy = -Math.cos(a);
        ctx.fillRect(cx + dx * 98 - 3, 125 + dy * 98, 6, 6);
        if (!(i % 2)) ctx.fillText(i * [7, 30, 10][index], cx + dx * 73, 128 + dy * 73);
      }
      var dial = group(plane, x, 1.89, -0.787), needle = batch(dial);
      needle.box(yellow, 0, 0.026, 0, 0.007, 0.074, 0.005);
      needle.rod(rubber, new V(0, 0, -0.004), new V(0, 0, 0.006), 0.009);
      needle.finish();
      needles.push(dial);
    });
    var panel = new T.Mesh(new T.PlaneGeometry(0.57, 0.19),
      new T.MeshBasicMaterial({ map: new T.CanvasTexture(face), alphaTest: 0.5 }));
    panel.position.set(-0.2, 1.89, -0.8);
    plane.add(panel);
    body.finish();
    var solid = shell.finish(), cabin = null;
    /* Keep wheel contact legible even when dynamic shadows are off. */
    var contact = batch(plane);
    wheels.forEach(function (wheel) {
      var pos = wheel.pivot.position;
      contact.add(new T.CircleGeometry(0.21, 16).scale(0.62, 1, 1),
        rubber, pos.x, 0.008, pos.z, -pi / 2);
    });
    var shade = contact.finish();
    shade.material = new T.MeshBasicMaterial({ color: 0x171717, transparent: true, opacity: 0.48 });
    shade.castShadow = false;
    var audio = sound();
    plane.userData = {
      size: { x: 11, z: 7.2, height: 2.9 },
      doorSide: '-x', mount: new V(-1.48, 0, -0.62), cockpit: new V(-0.29, 2.11, -0.14),
      prop: prop,
      /* in the pilot's view, or not; the inside is built when first wanted */
      cabinView: function (inside) {
        if (inside && !cabin && RC.models.planeCabin) plane.add(cabin = RC.models.planeCabin.create());
        if (!cabin) return;
        cabin.visible = inside;
        solid.visible = glass.visible = !inside;
      },
      stopSound: function () { audio(0); },
      update: function (dt, state) {
        var power = state.power || 0, speed = state.speed || 0;
        if (power) prop.rotation.z -= dt * (15 + power * 30) * 2 * pi;
        shade.visible = state.grounded !== false;
        if (state.grounded) {
          for (var i = 0; i < wheels.length; i++) {
            wheels[i].pivot.rotation.x -= dt * speed / wheels[i].radius;
          }
        }
        elevator.rotation.x = T.MathUtils.clamp(state.pitch || 0, -0.45, 0.45);
        rudder.rotation.y = T.MathUtils.clamp(state.yaw || 0, -0.5, 0.5);
        ailerons[0].rotation.x = T.MathUtils.clamp(-state.roll || 0, -0.4, 0.4);
        ailerons[1].rotation.x = -ailerons[0].rotation.x;
        needles[0].rotation.z = 2.5 - Math.min(5, Math.abs(speed) / 14);
        needles[1].rotation.z = 2.5 - Math.min(5, (state.altitude || 0) / 60);
        needles[2].rotation.z = 2.5 - power * 5;
        belly.emissiveIntensity = RC.daycycle && RC.daycycle.isNight && RC.daycycle.isNight() ? 0.12 : 1;
        if (cabin && cabin.visible) cabin.userData.update(state);
        audio(state.silent ? 0 : power);
      }
    };
    plane.userData.update(0, {});
    return plane;
  }

  function place(root) {
    var plane = create();
    plane.position.set(-81, 0.05, 454);
    plane.rotation.y = pi;
    root.add(plane);
    RC.models.aeroplane.plane = plane;

    var apron = batch(root), box = apron.box;
    box(0x676969, -61, 0.03, 455, 94, 0.04, 18);
    box(0x676969, -81, 0.03, 466, 20, 0.04, 4);
    [-44, -26].forEach(function (x) {
      apron.add(new T.RingGeometry(5.65, 6, 48), yellow, x, 0.065, 455, -pi / 2);
      box(ivory, x - 1.8, 0.065, 455, 0.84, 0.01, 6);
      box(ivory, x + 1.8, 0.065, 455, 0.84, 0.01, 6);
      box(ivory, x, 0.065, 455, 2.8, 0.01, 0.84);
    });
    box(yellow, -81, 0.065, 458, 0.21, 0.01, 20);
    apron.add(new T.RingGeometry(11.89, 12.11, 32, 1, pi, pi / 2),
      yellow, -69, 0.07, 468, -pi / 2);
    box(yellow, -67, 0.05, 480, 4, 0.01, 0.21);
    [-1, 1].forEach(function (s) {
      box(yellow, -66, 0.05, 480 + s * 0.56, 2.45, 0.01, 0.23, 0, s * 0.5);
      box(ivory, 0, 0.04, 480 + s * 11.6, 239, 0.01, 0.2);
    });
    apron.rod(steel, new V(-72, 0, 462), new V(-72, 6, 462), 0.1, 0.06);
    for (var j = 0; j < 5; j++) {
      apron.rod(j % 2 ? ivory : 0xff4a10, new V(-72 + j * 0.7, 6 - j * 0.19, 462),
        new V(-72 + (j + 1) * 0.7, 6 - (j + 1) * 0.19, 462),
        0.52 - j * 0.073, 0.52 - (j + 1) * 0.073);
    }
    apron.finish().castShadow = false;
  }

  RC.models.aeroplane = { create: create, place: place, plane: null };
})();
