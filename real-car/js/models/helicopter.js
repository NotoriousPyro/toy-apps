/* Real Car — js/models/helicopter.js: a light single-engine helicopter,
 * civilian or police. Classic script; needs window.THREE only (sound also
 * uses RC.synth when it is there).
 *
 *   RC.models.helicopter.create({police: true}) -> THREE.Group
 *
 * Origin on the ground under the rotor mast, nose -Z, metres. userData:
 *   size        {x, z, height} of the body and skids (what is solid)
 *   rotorRadius radius of the main rotor, for clearance in the air
 *   mount       {door, seat}: where a pilot stands and sits (local)
 *   cockpit     {eye, look}: the pilot's view (local)
 *   camera      {distance, height, lookHeight}: a chase view
 *   update(dt, state) -> rotor speed 0..1. state.power 0..1 is the engine
 *               (the rotor takes some seconds to follow), state.aim a world
 *               Vector3 for the searchlight (null: off), state.ground the
 *               ground height there, state.night, state.listener a world
 *               Vector3 for the loudness of the sound.
 *   stopSound() when it is removed
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};
  var models = RC.models = RC.models || {};

  var ROTOR = 5.2, FULL = 39;           /* m; rad/s at full speed */

  /* The body from nose to tail: z, half width, bottom, top. */
  var SECTIONS = [
    [-2.55, 0.04, 1.02, 1.10], [-2.45, 0.30, 0.84, 1.36], [-2.15, 0.60, 0.66, 1.68],
    [-1.70, 0.79, 0.56, 1.99], [-1.10, 0.88, 0.50, 2.20], [-0.40, 0.90, 0.48, 2.27],
    [0.35, 0.88, 0.50, 2.25], [0.95, 0.76, 0.58, 2.14], [1.50, 0.52, 0.80, 1.98],
    [2.05, 0.28, 1.14, 1.76], [2.60, 0.19, 1.30, 1.66], [3.80, 0.15, 1.38, 1.65],
    [5.30, 0.10, 1.46, 1.65], [5.95, 0.04, 1.52, 1.62]
  ];
  var NOSE = SECTIONS[0][0], TAIL = SECTIONS[SECTIONS.length - 1][0];
  var AROUND = 32;

  function section(z) {
    for (var i = 1; i < SECTIONS.length - 1 && SECTIONS[i][0] < z; i++);
    var a = SECTIONS[i - 1], b = SECTIONS[i], t = (z - a[0]) / (b[0] - a[0]);
    return a.map(function (v, k) { return v + (b[k] - v) * t; });
  }

  /* A point of the skin: angle 0 is the top, PI/2 the right side. The
     cabin is squarer than a plain ellipse. */
  function skin(z, angle, out) {
    var s = section(z), sn = Math.sin(angle), cs = Math.cos(angle);
    var p = z < 1.5 ? 0.82 : 1;
    var x = Math.sign(sn) * Math.pow(Math.abs(sn), p) * s[1];
    var y = (s[2] + s[3]) / 2 + Math.sign(cs) * Math.pow(Math.abs(cs), p) * (s[3] - s[2]) / 2;
    return (out || new THREE.Vector3()).set(x, y, z);
  }

  /* Where the windows are, by z and height above the belly (0..1). */
  function isGlass(z, angle) {
    var up = Math.cos(angle), side = Math.abs(Math.sin(angle));
    if (z > -2.42 && z < -1.3) return up > -0.3;                      /* windscreen and chin */
    if (z >= -1.3 && z < -0.3) return up > -0.12 && up < 0.9 && side > 0.3;   /* front doors */
    if (z >= -0.18 && z < 0.7) return up > 0.02 && up < 0.78;          /* rear windows */
    return false;
  }

  function hull() {
    var zs = [], i, j;
    for (i = 0; i < SECTIONS.length - 1; i++) {
      var a = SECTIONS[i][0], b = SECTIONS[i + 1][0], n = Math.max(2, Math.ceil((b - a) / 0.11));
      for (j = 0; j < n; j++) zs.push(a + (b - a) * j / n);
    }
    zs.push(TAIL);
    var pos = [], uv = [], paint = [], glass = [], p = new THREE.Vector3();
    zs.forEach(function (z) {
      for (var k = 0; k <= AROUND; k++) {
        skin(z, k / AROUND * Math.PI * 2, p);
        pos.push(p.x, p.y, p.z);
        uv.push((z - NOSE) / (TAIL - NOSE), k / AROUND);
      }
    });
    for (i = 0; i < zs.length - 1; i++) {
      for (j = 0; j < AROUND; j++) {
        var v = i * (AROUND + 1) + j, w = v + AROUND + 1;
        var mid = (zs[i] + zs[i + 1]) / 2, angle = (j + 0.5) / AROUND * Math.PI * 2;
        (isGlass(mid, angle) ? glass : paint).push(v, w, v + 1, v + 1, w, w + 1);
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(paint.concat(glass));
    g.addGroup(0, paint.length, 0);
    g.addGroup(paint.length, glass.length, 1);
    g.computeVertexNormals();
    return g;
  }

  /* The paint, wrapped round the body: u from nose to tail, v from the top
     down the right side, the belly and up the left side. */
  function livery(police) {
    var W = 1024, H = 512, c = document.createElement('canvas');
    c.width = W; c.height = H;
    var g = c.getContext('2d');
    function X(z) { return (z - NOSE) / (TAIL - NOSE) * W; }
    function Y(v) { return (1 - v) * H; }
    function band(v0, v1, z0, z1, color) {
      g.fillStyle = color;
      [[v0, v1], [1 - v1, 1 - v0]].forEach(function (r) {
        g.fillRect(X(z0), Y(r[1]), X(z1) - X(z0), Y(r[0]) - Y(r[1]));
      });
    }
    g.fillStyle = police ? '#14233f' : '#eceae4';
    g.fillRect(0, 0, W, H);
    if (police) {
      band(0.31, 0.37, -2.55, 1.9, '#f4d21f');
      for (var z = -2.55, i = 0; z < 1.9; z += 0.23, i++) {
        band(0.31 + (i % 2) * 0.03, 0.34 + (i % 2) * 0.03, z, z + 0.23, '#14233f');
      }
      band(0.39, 0.5, -2.0, TAIL, '#dfe3e8');
    } else {
      band(0.30, 0.345, -2.55, TAIL, '#b3202a');
      band(0.352, 0.366, -2.55, TAIL, '#1d2b45');
      band(0.40, 0.5, -2.0, TAIL, '#b9bcc0');
    }
    /* door seams and handles */
    g.strokeStyle = police ? '#05090f' : '#70757c';
    g.lineWidth = 2;
    [[-1.34, -0.24], [-0.22, 0.76]].forEach(function (d) {
      [[0.04, 0.42], [0.58, 0.96]].forEach(function (r) {
        g.strokeRect(X(d[0]), Y(r[1]), X(d[1]) - X(d[0]), Y(r[0]) - Y(r[1]));
      });
      g.fillStyle = '#2a2d31';
      g.fillRect(X(d[1]) - 16, Y(0.335), 11, 3);
      g.fillRect(X(d[1]) - 16, Y(0.665), 11, 3);
    });
    /* lettering on both sides; the canvas is stretched unevenly on the
       body, so it is squeezed here */
    function words(text, z, v, size, color) {
      g.font = 'bold ' + size + 'px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = color;
      /* right side: nose to the right seen from outside */
      g.save(); g.translate(X(z), Y(v)); g.scale(-0.8, -1); g.fillText(text, 0, 0); g.restore();
      g.save(); g.translate(X(z), Y(1 - v)); g.scale(0.8, 1); g.fillText(text, 0, 0); g.restore();
    }
    if (police) {
      words('POLICE', 1.36, 0.235, 50, '#ffffff');
      words('P-07', 2.95, 0.25, 40, '#ffffff');
    } else {
      words('RC-HLX', 2.9, 0.25, 32, '#1d2b45');
    }
    var t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  function mat(color, rough, metal) {
    return new THREE.MeshStandardMaterial({ color: color, roughness: rough, metalness: metal || 0 });
  }

  function mesh(parent, geometry, material, x, y, z) {
    var m = new THREE.Mesh(geometry, material);
    m.position.set(x || 0, y || 0, z || 0);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  function box(parent, w, h, d, material, x, y, z) {
    return mesh(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z);
  }

  function tube(parent, points, radius, material) {
    var curve = new THREE.CatmullRomCurve3(points.map(function (p) {
      return new THREE.Vector3(p[0], p[1], p[2]);
    }), false, 'catmullrom', 0.15);
    return mesh(parent, new THREE.TubeGeometry(curve, points.length * 8, radius, 8), material);
  }

  /* A flat surface in the y-z plane (a fin), 6 cm thick. */
  function fin(parent, outline, material, x) {
    var s = new THREE.Shape(outline.map(function (p) { return new THREE.Vector2(-p[0], p[1]); }));
    var g = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2 });
    g.rotateY(Math.PI / 2);
    g.translate(-0.015, 0, 0);
    return mesh(parent, g, material, x || 0, 0, 0);
  }

  /* One mesh for each material among the parts of a group that do not
     move against each other: a draw call each. */
  function weld(group, keep) {
    var sets = new Map();
    group.updateMatrixWorld(true);
    var back = group.matrixWorld.clone().invert(), parts = [];
    group.traverse(function (o) { if (o.isMesh && keep.indexOf(o) < 0) parts.push(o); });
    parts.forEach(function (o) {
      var geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      geo.applyMatrix4(back.clone().multiply(o.matrixWorld));
      var set = sets.get(o.material);
      if (!set) sets.set(o.material, set = { position: [], normal: [] });
      ['position', 'normal'].forEach(function (name) {
        var a = geo.attributes[name].array;
        for (var i = 0; i < a.length; i++) set[name].push(a[i]);
      });
      o.parent.remove(o);
      o.geometry.dispose();
      geo.dispose();
    });
    sets.forEach(function (set, material) {
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(set.position, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(set.normal, 3));
      mesh(group, geo, material);
    });
  }

  function lamp(parent, color, x, y, z, radius) {
    var m = new THREE.MeshStandardMaterial({ color: color, emissive: color, emissiveIntensity: 0.3, roughness: 0.3 });
    mesh(parent, new THREE.SphereGeometry(radius || 0.045, 10, 8), m, x, y, z);
    return m;
  }

  function meshesIn(group) {
    var all = [];
    group.traverse(function (o) { if (o.isMesh) all.push(o); });
    return all;
  }

  function create(options) {
    var police = !!(options && options.police);
    var g = new THREE.Group();
    g.name = 'helicopter';
    var paint = new THREE.MeshStandardMaterial({ map: livery(police), roughness: 0.32, metalness: 0.25 });
    var trim = mat(police ? '#14233f' : '#eceae4', 0.35, 0.25);
    var accent = mat(police ? '#f4d21f' : '#b3202a', 0.4, 0.2);
    var dark = mat('#1b1d21', 0.55, 0.4);
    var metal = mat('#8d949c', 0.35, 0.8);
    var cabin = mat('#2b2e33', 0.85);
    var glass = new THREE.MeshStandardMaterial({ color: '#1d3142', roughness: 0.06, metalness: 0.6,
      transparent: true, opacity: 0.62, depthWrite: false });

    mesh(g, hull(), [paint, glass]).receiveShadow = false;

    /* window frames along the edges of the glass */
    function frame(points) {
      tube(g, points.map(function (p) {
        var v = skin(p[0], p[1]);
        return [v.x * 1.004, v.y, v.z];
      }), 0.018, dark);
    }
    function ring(z, from, to) {
      var pts = [], i;
      for (i = 0; i <= 14; i++) pts.push([z, from + (to - from) * i / 14]);
      frame(pts);
    }
    function run(angle, z0, z1) {
      var pts = [], i;
      for (i = 0; i <= 10; i++) pts.push([z0 + (z1 - z0) * i / 10, angle]);
      frame(pts);
    }
    run(0, -2.42, -1.3);
    ring(-1.3, -1.9, 1.9);
    [1, -1].forEach(function (s) {
      run(s * 1.7, -1.3, -0.3);
      run(s * 0.45, -1.3, -0.3);
      ring(-0.3, s * 0.45, s * 1.7);
      run(s * 1.55, -0.18, 0.7);
      run(s * 0.68, -0.18, 0.7);
      ring(-0.18, s * 0.68, s * 1.55);
      ring(0.7, s * 0.68, s * 1.55);
    });

    /* inside: floor, seats, instrument panel and stick */
    box(g, 1.4, 0.06, 2.4, cabin, 0, 0.72, -0.5);
    [-0.4, 0.4].forEach(function (x) {
      box(g, 0.46, 0.12, 0.46, cabin, x, 0.98, -0.75);
      box(g, 0.46, 0.75, 0.1, cabin, x, 1.36, -0.48).rotation.x = 0.12;
      box(g, 0.24, 0.2, 0.09, cabin, x, 1.82, -0.44);
      tube(g, [[x, 0.75, -1.2], [x, 1.02, -1.16], [x, 1.14, -1.12]], 0.02, dark);
    });
    box(g, 0.9, 0.3, 0.16, dark, 0, 1.17, -1.72).rotation.x = -0.25;
    box(g, 0.2, 0.4, 0.3, dark, 0, 0.94, -1.55);
    var screen = new THREE.MeshStandardMaterial({ color: '#0b1a20', emissive: '#2c8f7a', emissiveIntensity: 0.5 });
    [-0.3, -0.08, 0.14].forEach(function (x) { box(g, 0.17, 0.13, 0.01, screen, x + 0.07, 1.2, -1.63).rotation.x = -0.25; });

    /* engine cowling, exhaust and mast */
    var cowl = mesh(g, new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), trim, 0, 2.12, 0.35);
    cowl.scale.set(0.52, 0.42, 1.25);
    [-0.2, 0.2].forEach(function (x) {
      var pipe = mesh(g, new THREE.CylinderGeometry(0.11, 0.12, 0.45, 14, 1, true), dark, x, 2.3, 1.45);
      pipe.rotation.x = 1.25;
      box(g, 0.02, 0.16, 0.55, dark, x * 2.45, 2.28, 0.25);       /* intake */
    });
    mesh(g, new THREE.CylinderGeometry(0.09, 0.13, 0.55, 14), metal, 0, 2.68, 0);

    /* skids, on two bowed cross tubes, with a step */
    [-1, 1].forEach(function (s) {
      tube(g, [[s * 1.05, 0.3, -1.95], [s * 1.05, 0.11, -1.65], [s * 1.05, 0.055, -1.2],
        [s * 1.05, 0.055, 0.2], [s * 1.05, 0.055, 1.35]], 0.055, dark);
      box(g, 0.2, 0.03, 1.5, metal, s * 1.04, 0.36, -0.4);
      tube(g, [[s * 1.05, 0.08, -0.95], [s * 1.04, 0.36, -0.95]], 0.02, dark);
      tube(g, [[s * 1.05, 0.08, 0.15], [s * 1.04, 0.36, 0.15]], 0.02, dark);
    });
    [-1.05, 0.65].forEach(function (z) {
      tube(g, [[-1.05, 0.06, z], [-0.92, 0.36, z], [-0.55, 0.58, z], [0.55, 0.58, z],
        [0.92, 0.36, z], [1.05, 0.06, z]], 0.045, dark);
    });

    /* tail: swept fins above and below, stabiliser with end plates */
    fin(g, [[4.9, 1.58], [5.55, 2.75], [6.0, 2.75], [5.95, 1.58]], trim);
    fin(g, [[5.05, 1.5], [5.6, 0.85], [5.9, 0.85], [5.9, 1.52]], accent);
    box(g, 2.1, 0.05, 0.42, trim, 0, 1.52, 3.9);
    [-1.05, 1.05].forEach(function (x) {
      fin(g, [[3.72, 1.32], [3.98, 1.86], [4.22, 1.86], [4.14, 1.32]], accent, x);
    });
    tube(g, [[0, 1.4, 5.3], [0, 0.95, 5.85], [0, 0.98, 6.05]], 0.025, metal);   /* tail guard */

    /* main rotor */
    var blades = [], rotor = new THREE.Group();
    rotor.position.set(0, 2.98, 0);
    g.add(rotor);
    var blade = mat('#23262b', 0.5, 0.35);
    var tip = mat('#f4d21f', 0.5);
    mesh(rotor, new THREE.CylinderGeometry(0.17, 0.17, 0.13, 16), metal);
    mesh(rotor, new THREE.SphereGeometry(0.1, 12, 8), dark, 0, 0.09, 0);
    for (var i = 0; i < 3; i++) {
      var arm = new THREE.Group();
      arm.rotation.y = i * Math.PI * 2 / 3 + 0.5;
      rotor.add(arm);
      box(arm, 0.5, 0.06, 0.12, metal, 0.36, 0, 0);
      var panel = box(arm, ROTOR - 0.9, 0.03, 0.24, blade, 0.6 + (ROTOR - 0.9) / 2, 0, 0);
      var cap = box(arm, 0.3, 0.032, 0.242, tip, ROTOR - 0.15, 0, 0);
      panel.rotation.x = cap.rotation.x = 0.07;
      blades.push({ panel: panel, tip: cap, angle: arm.rotation.y, sign: 1,
        tail: false, start: 0.6, end: ROTOR - 0.3, full: ROTOR });
    }
    var tailRotor = new THREE.Group();
    tailRotor.position.set(-0.22, 1.58, 5.6);
    g.add(tailRotor);
    mesh(tailRotor, new THREE.CylinderGeometry(0.07, 0.07, 0.14, 12), metal).rotation.z = Math.PI / 2;
    [-1, 1].forEach(function (s) {
      blades.push({ panel: box(tailRotor, 0.02, 0.85, 0.13, blade, 0, s * 0.46, 0),
        tip: box(tailRotor, 0.022, 0.13, 0.132, tip, 0, s * 0.83, 0),
        angle: s < 0 ? Math.PI : 0, sign: s, tail: true, start: 0.035, end: 0.885, full: 0.895 });
    });
    box(g, 0.2, 0.09, 0.09, metal, -0.13, 1.58, 5.6);

    /* the blur of a turning rotor */
    function disc(parent, radius) {
      var m = new THREE.MeshBasicMaterial({ color: '#30343a', transparent: true, opacity: 0,
        depthWrite: false, side: THREE.DoubleSide });
      var d = new THREE.Mesh(new THREE.RingGeometry(radius * 0.12, radius, 48), m);
      d.visible = false;
      parent.add(d);
      return d;
    }
    var blur = disc(g, ROTOR);
    blur.rotation.x = -Math.PI / 2;
    blur.position.set(0, 2.99, 0);
    var tailBlur = disc(g, 0.9);
    tailBlur.rotation.y = Math.PI / 2;
    tailBlur.position.copy(tailRotor.position);

    /* running lights: red left, green right, white tail, red beacon */
    var steady = [
      lamp(g, '#ff2a22', -1.09, 1.52, 3.88), lamp(g, '#20e060', 1.09, 1.52, 3.88),
      lamp(g, '#ffffff', 0, 1.57, 6.0)
    ];
    var beacon = lamp(g, '#ff3020', 0, 2.79, 5.78, 0.06);
    var belly = lamp(g, '#ff3020', 0, 0.46, 0.3, 0.06);

    /* searchlight under the nose (police) or landing light */
    var head = new THREE.Group();
    head.position.set(police ? 0.45 : 0, 0.55, -1.75);
    g.add(head);
    var can = mesh(head, new THREE.CylinderGeometry(0.15, 0.11, 0.24, 16), dark);
    can.rotation.x = Math.PI / 2;
    var lens = new THREE.MeshStandardMaterial({ color: '#dfe8ee', emissive: '#fff4d8', emissiveIntensity: 0.05, roughness: 0.15 });
    mesh(head, new THREE.CircleGeometry(0.13, 20), lens, 0, 0, -0.125).rotation.y = Math.PI;
    /* the beam and the pool of light are drawn, not lit: a real lamp more
       would cost every material in the town */
    var beam = null, pool = null;
    if (police) {
      var cone = new THREE.CylinderGeometry(0.12, 1, 1, 32, 1, true);
      cone.translate(0, -0.5, 0);
      cone.rotateX(Math.PI / 2);              /* from the lamp toward -Z */
      beam = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: '#cfe0ff', transparent: true,
        opacity: 0.09, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      beam.visible = false;
      beam.frustumCulled = false;
      head.add(beam);
      var round = document.createElement('canvas');
      round.width = round.height = 128;
      var cg = round.getContext('2d'), fade = cg.createRadialGradient(64, 64, 4, 64, 64, 64);
      fade.addColorStop(0, 'rgba(255,255,255,0.95)');
      fade.addColorStop(0.65, 'rgba(255,255,255,0.7)');
      fade.addColorStop(1, 'rgba(255,255,255,0)');
      cg.fillStyle = fade;
      cg.fillRect(0, 0, 128, 128);
      pool = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(round), color: '#aebfe0', transparent: true, opacity: 0.6,
        depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
        polygonOffset: true, polygonOffsetFactor: -4 }));
      pool.visible = false;
      pool.frustumCulled = false;
      pool.matrixAutoUpdate = false;
      g.add(pool);                            /* placed in world terms below */
    }

    var moving = [];
    blades.forEach(function (b) { moving.push(b.panel, b.tip); });
    weld(rotor, moving);
    weld(tailRotor, moving);
    var strike = RC.rotorStrike && RC.rotorStrike.create(g, blades, rotor, tailRotor);
    weld(g, [g.children[0], blur, tailBlur].concat(beam ? [pool] : [])
      .concat(meshesIn(rotor), meshesIn(tailRotor), meshesIn(head)));

    var speed = 0, sound = null;
    var from = new THREE.Vector3(), at = new THREE.Vector3(), place = new THREE.Matrix4();
    var flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

    function lights(night) {
      var on = night || speed > 0.01;
      var t = (typeof performance !== 'undefined' ? performance.now() : 0) / 1000;
      steady.forEach(function (m) { m.emissiveIntensity = on ? 2 : 0.25; });
      beacon.emissiveIntensity = belly.emissiveIntensity = on && t % 1.1 < 0.12 ? 3 : 0.15;
    }
    /* parked, nothing calls update: the lamps still go on at dusk */
    var hullMesh = g.children[0];
    hullMesh.onBeforeRender = function () {
      lights(RC.daycycle && RC.daycycle.isNight ? RC.daycycle.isNight() : false);
    };

    function update(dt, state) {
      state = state || {};
      var power = Math.max(0, Math.min(1, state.power || 0));
      /* about eight seconds to spin up, longer to run down */
      if (state.stopped) speed = 0;
      speed += Math.max(-dt / 14, Math.min(dt / 8, power - speed));
      rotor.rotation.y += speed * FULL * dt;
      tailRotor.rotation.x += speed * FULL * 4.3 * dt;
      if (strike) strike.update(state.remote ? 0 : dt, speed * FULL);
      /* the eye loses the blades: a faint disc takes over */
      var smear = Math.max(0, Math.min(1, (speed - 0.35) / 0.45));
      blur.visible = smear > 0 && (!strike || strike.damage.lift > 0);
      tailBlur.visible = smear > 0 && (!strike || strike.damage.yaw > 0);
      if (strike) {
        blur.scale.setScalar(Math.sqrt(strike.damage.lift));
        tailBlur.scale.setScalar(Math.sqrt(strike.damage.yaw));
      }
      blur.material.opacity = 0.16 * smear;
      tailBlur.material.opacity = 0.22 * smear;
      var night = !!state.night;
      lights(night);
      var aim = state.aim;
      lens.emissiveIntensity = aim ? 2.5 : 0.05;
      if (beam) beam.visible = pool.visible = !!aim;
      if (aim && beam) {
        g.updateWorldMatrix(true, false);
        head.updateWorldMatrix(false, false);
        head.getWorldPosition(from);
        head.lookAt(2 * from.x - aim.x, 2 * from.y - aim.y, 2 * from.z - aim.z);
        var far = from.distanceTo(aim), wide = Math.max(1.2, far * 0.09);
        beam.scale.set(wide, wide, far);
        beam.material.opacity = night ? 0.11 : 0.035;
        pool.material.opacity = night ? 0.65 : 0.15;
        /* stretched along the ground the flatter the beam comes down */
        var dx = aim.x - from.x, dz = aim.z - from.z;
        var long = Math.min(3, far / Math.max(1, from.y - aim.y));
        var q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-dx, -dz)).multiply(flat);
        at.set(aim.x, (state.ground || 0) + 0.08, aim.z);
        place.compose(at, q, new THREE.Vector3(wide, wide * long, 1));
        pool.matrix.copy(g.matrixWorld).invert().multiply(place);
        pool.matrixWorldNeedsUpdate = true;
      } else {
        head.rotation.set(0, 0, 0);
      }
      if (state.silent || state.stopped) stopSound();
      else noise(state.listener);
      return speed;
    }

    /* Blade slap (noise chopped at the blade rate) and the turbine. */
    function noise(listener) {
      var out = RC.synth && RC.synth.outputNode && RC.synth.outputNode();
      if (!out || (!sound && speed <= 0.01)) return;
      if (speed <= 0.01) { stopSound(); return; }
      var ctx = out.context, now = ctx.currentTime;
      if (!sound) {
        var buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        var data = buffer.getChannelData(0);
        for (var n = 0; n < data.length; n++) data[n] = Math.random() * 2 - 1;
        var hiss = ctx.createBufferSource(); hiss.buffer = buffer; hiss.loop = true;
        var low = ctx.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 260;
        var chop = ctx.createGain(); chop.gain.value = 0.55;
        var beat = ctx.createOscillator(); beat.type = 'sawtooth';
        var depth = ctx.createGain(); depth.gain.value = -0.45;
        var whine = ctx.createOscillator(); whine.type = 'triangle';
        var soft = ctx.createGain(); soft.gain.value = 0.05;
        var level = ctx.createGain(); level.gain.value = 0;
        beat.connect(depth); depth.connect(chop.gain);
        hiss.connect(low); low.connect(chop); chop.connect(level);
        whine.connect(soft); soft.connect(level);
        level.connect(out);
        hiss.start(); beat.start(); whine.start();
        sound = { level: level, beat: beat, whine: whine, nodes: [hiss, beat, whine] };
      }
      var near = 1;
      if (listener) {
        g.getWorldPosition(from);
        near = 1 / (1 + Math.pow(from.distanceTo(listener) / 35, 2));
      }
      sound.beat.frequency.setTargetAtTime(3 * speed * FULL / (Math.PI * 2), now, 0.05);
      sound.whine.frequency.setTargetAtTime(180 + 620 * speed, now, 0.05);
      sound.level.gain.setTargetAtTime(0.5 * speed * near, now, 0.08);
    }

    function stopSound() {
      if (!sound) return;
      sound.nodes.forEach(function (n) { n.stop(); });
      sound.level.disconnect();
      sound = null;
    }

    var seat = { x: -0.4, y: 1.04, z: -0.75 };
    g.userData.police = police;
    g.userData.size = { x: 2.2, z: 8.6, height: 3.1 };
    g.userData.solidZ = 1.75;   /* its middle lies behind the mast: the tail */
    [blur, tailBlur, beam, pool].forEach(function (o) { if (o) o.userData.lightOverlay = true; });
    g.userData.rotorRadius = ROTOR;
    g.userData.doorSide = '-x';
    g.userData.mount = { door: { x: -1.6, y: 0, z: -0.8 }, seat: seat };
    g.userData.cockpit = { eye: { x: seat.x, y: 1.74, z: -0.85 }, look: { x: seat.x, y: 1.45, z: -6 } };
    g.userData.camera = { distance: 13, height: 4.2, lookHeight: 1.8 };
    if (strike) {
      g.userData.rotorDamage = strike.damage;
      g.userData.rotorState = strike.state;
      g.userData.applyRotorState = strike.apply;
      g.userData.resetRotors = function () { speed = 0; strike.reset(); };
    }
    g.userData.update = update;
    g.userData.stopSound = stopSound;
    return g;
  }

  models.helicopter = { create: create };
})();
