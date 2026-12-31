/* Original, nonfunctional game props. -Z points forward and +Y up.
   Conventions match the other held assets: grips are local points and
   muzzle/sights are Object3D anchors. Copies share their render mesh. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.extraWeapons = (function () {
  'use strict';

  var kinds = ['shotgun', 'smg', 'rifle'];
  var palette = {
    graphite: 0x343a41, dark: 0x20262c, steel: 0x697780, rubber: 0x252728,
    wood: 0x946444, woodEdge: 0xb37a54, green: 0x616f58, glass: 0x528691,
    brass: 0xae9563
  };
  var data = {
    shotgun: { name: 'Pump Shotgun', support: -0.19, muzzle: -0.68, sight: 0.073, rear: 0.07 },
    smg: { name: 'Compact SMG', support: -0.16, muzzle: -0.36, sight: 0.099, rear: 0.12 },
    rifle: { name: 'Scoped Rifle', support: -0.195, muzzle: -0.74, sight: 0.131, rear: 0.115 }
  };
  var geometry = {}, icons = {};
  var material;

  // Each profile is traced in side view. The same contours are used
  // for the selector silhouettes so the stock, grip and optic agree.
  var profiles = {
    shotgun: [
      ['wood', 0.045, [[0.02,0.045],[0.31,0.029],[0.39,-0.038],[0.37,-0.12],[0.14,-0.068],[0.02,-0.061]]],
      ['rubber', 0.052, [[0.37,0.008],[0.402,-0.022],[0.397,-0.119],[0.37,-0.12]]],
      ['graphite', 0.067, [[0.12,0.059],[-0.18,0.059],[-0.22,0.03],[-0.19,-0.035],[0.08,-0.038]]],
      ['woodEdge', 0.066, [[-0.18,0.001],[-0.43,0.003],[-0.45,-0.018],[-0.42,-0.052],[-0.21,-0.056],[-0.18,-0.037]]]
    ],
    smg: [
      ['green', 0.064, [[0.194,0.047],[-0.235,0.063],[-0.28,0.025],[-0.25,-0.04],[0.13,-0.04],[0.194,-0.005]]],
      ['dark', 0.043, [[0.043,-0.028],[-0.036,-0.026],[-0.004,-0.162],[0.071,-0.154]]],
      ['graphite', 0.047, [[-0.13,-0.031],[-0.201,-0.033],[-0.19,-0.15],[-0.135,-0.18],[-0.091,-0.161]]],
      ['graphite', 0.032, [[0.16,0.026],[0.33,0.03],[0.362,0.005],[0.355,-0.065],[0.197,-0.047],[0.282,-0.018],[0.16,-0.011]]]
    ],
    rifle: [
      ['green', 0.055, [[0.407,0.033],[0.19,0.083],[-0.43,0.037],[-0.46,0.01],[-0.43,-0.043],[-0.11,-0.051],
        [0.01,-0.027],[0.07,-0.109],[0.135,-0.107],[0.137,-0.045],[0.394,-0.087]]],
      ['rubber', 0.064, [[0.392,0.034],[0.425,0.026],[0.414,-0.093],[0.39,-0.091]]],
      ['dark', 0.062, [[0.19,0.054],[-0.21,0.053],[-0.24,0.028],[-0.199,-0.02],[0.172,-0.018]]],
      ['graphite', 0.042, [[-0.07,-0.04],[-0.18,-0.04],[-0.17,-0.098],[-0.069,-0.092]]]
    ]
  };

  function tuning(kind) {
    if (!data[kind]) throw new RangeError('Unknown weapon prop: ' + kind);
    return data[kind];
  }

  function build(kind) {
    var pos = [], normals = [], colors = [];
    function bake(shape, tint) {
      var expanded = shape.index ? shape.toNonIndexed() : shape;
      var p = expanded.attributes.position.array, n = expanded.attributes.normal.array;
      var color = new THREE.Color(palette[tint]);
      for (var i = 0; i < p.length; i += 3) {
        pos.push(p[i], p[i + 1], p[i + 2]);
        normals.push(n[i], n[i + 1], n[i + 2]);
        colors.push(color.r, color.g, color.b);
      }
      if (expanded !== shape) expanded.dispose();
      shape.dispose();
    }

    function cube(tint, x, y, z, w, h, l) {
      bake(new THREE.BoxGeometry(w, h, l).translate(x, y, z), tint);
    }

    function round(tint, y, z, length, r, tail) {
      bake(new THREE.CylinderGeometry(tail || r, r, length, 10)
        .rotateX(Math.PI / 2).translate(0, y, z), tint);
    }

    profiles[kind].forEach(function (part) {
      var shape = new THREE.Shape();
      part[2].forEach(function (point, i) {
        if (i) shape.lineTo(point[0], point[1]);
        else shape.moveTo(point[0], point[1]);
      });
      shape.closePath();
      bake(new THREE.ExtrudeGeometry(shape, { depth: part[1], bevelEnabled: true,
        bevelSize: 0.004, bevelThickness: 0.003, bevelSegments: 1, steps: 1 })
        .rotateY(-Math.PI / 2).translate(part[1] / 2, 0, 0), part[0]);
    });

    if (kind === 'shotgun') {
      round('steel', 0.039, -0.426, 0.49, 0.016);
      round('dark', 0.009, -0.358, 0.36, 0.013);
      for (var i = 0; i < 7; i++) cube('wood', 0, -0.018, -0.219 - i * 0.028, 0.079, 0.042, 0.007);
      cube('brass', 0, 0.066, -0.647, 0.009, 0.014, 0.01);
      cube('steel', 0.035, 0.017, -0.062, 0.007, 0.022, 0.104);
    } else if (kind === 'smg') {
      round('steel', 0.03, -0.268, 0.18, 0.012);
      round('dark', 0.03, -0.34, 0.044, 0.022);
      for (var j = 0; j < 5; j++) cube('dark', 0, 0.067, -0.09 - j * 0.024, 0.042, 0.009, 0.011);
      cube('dark', 0, 0.08, -0.233, 0.026, 0.023, 0.015);
      cube('steel', 0.041, 0.035, 0.012, 0.018, 0.012, 0.077);
    } else {
      round('steel', 0.032, -0.47, 0.535, 0.013, 0.022);
      round('dark', 0.131, -0.052, 0.21, 0.021);
      round('graphite', 0.131, -0.185, 0.095, 0.035, 0.019);
      round('graphite', 0.131, 0.082, 0.054, 0.028);
      round('glass', 0.131, -0.232, 0.003, 0.027);
      round('glass', 0.131, 0.109, 0.003, 0.021);
      cube('dark', 0, 0.087, -0.013, 0.036, 0.07, 0.035);
      cube('dark', 0, 0.087, -0.11, 0.036, 0.07, 0.035);
      cube('steel', 0.043, 0.035, 0.09, 0.027, 0.02, 0.085);
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.computeBoundingBox();
    return g;
  }

  function make(kind) {
    var d = tuning(kind), root = new THREE.Group();
    root.name = 'weapon-' + kind;
    var g = geometry[kind] || (geometry[kind] = build(kind));
    if (!material) material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0.22 });
    root.add(new THREE.Mesh(g, material));
    function anchor(name, x, y, z) {
      var mark = new THREE.Object3D();
      mark.name = name;
      mark.position.set(x, y, z);
      root.add(mark);
      return mark;
    }
    root.userData = {
      kind: kind, name: d.name,
      grips: { right: new THREE.Vector3(0.016, -0.042, 0.022), left: new THREE.Vector3(-0.019, -0.03, d.support) },
      muzzle: anchor('muzzle', 0, kind === 'smg' ? 0.03 : 0.035, d.muzzle),
      sights: { rear: anchor('rear-sight', 0, d.sight, d.rear),
        front: anchor('front-sight', 0, d.sight, kind === 'rifle' ? -0.23 : d.muzzle + 0.03) }
    };
    return root;
  }

  function pickup(kind) {
    var root = new THREE.Group(), prop = make(kind);
    root.name = 'weapon-pickup-' + kind;
    root.userData = { kind: kind, name: tuning(kind).name };
    prop.rotation.set(0, Math.PI / 2, Math.PI / 2, 'YXZ');
    prop.updateMatrix();
    var box = prop.children[0].geometry.boundingBox.clone().applyMatrix4(prop.matrix);
    prop.position.set(-(box.max.x + box.min.x) / 2, -box.min.y + 0.018, 0);
    root.add(prop);
    return root;
  }

  function icon(kind) {
    var d = tuning(kind);
    if (icons[kind]) return icons[kind];
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    var ctx = canvas.getContext('2d');
    var span = 0.47 - d.muzzle, scale = 111 / span;
    function x(z) { return 8 + (z - d.muzzle) * scale; }
    function y(h) { return 63 - h * scale; }
    function line(z0, z1, h, weight, color) {
      ctx.strokeStyle = color;
      ctx.lineWidth = weight;
      ctx.beginPath();
      ctx.moveTo(x(z0), y(h)); ctx.lineTo(x(z1), y(h)); ctx.stroke();
    }
    line(d.muzzle, -0.09, 0.036, 5, '#94a1aa');
    profiles[kind].forEach(function (part) {
      ctx.beginPath();
      part[2].forEach(function (p, i) { if (i) ctx.lineTo(x(p[0]), y(p[1])); else ctx.moveTo(x(p[0]), y(p[1])); });
      ctx.closePath();
      ctx.strokeStyle = '#b5c5cb';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#' + palette[part[0]].toString(16);
      ctx.fill();
    });
    if (kind === 'rifle') {
      line(-0.24, 0.11, 0.131, 7, '#8798a4');
      line(-0.24, -0.17, 0.131, 10, '#659aa8');
    } else if (kind === 'smg') line(-0.24, -0.19, 0.09, 4, '#b5c5cb');
    return (icons[kind] = { src: canvas.toDataURL('image/png') });
  }

  /* aim: the raised gun's rotation as seen from the chest, up and down too */
  function hold(body, prop, aiming, weight, aim) {
    var rig = body.rig, k = weight === undefined ? 1 : weight;
    if (prop.parent !== rig.spine) rig.spine.add(prop);
    var scale = 1 / body.figure.scale.x, grips = prop.userData.grips;
    var right = new THREE.Vector3(aiming ? 0.14 : 0.24, aiming ? -0.025 : -0.24,
      aiming ? -0.18 : -0.15).multiplyScalar(scale);
    prop.scale.setScalar(scale);
    prop.rotation.set(aiming ? 0 : -0.3, aiming ? 0 : 0.8, aiming ? 0 : -0.12);
    if (aim) {
      prop.quaternion.copy(aim);
      right.set(0.11, -0.05, -0.25).multiplyScalar(scale).applyQuaternion(aim);
    }
    right.y += rig.armR.position.y;
    prop.position.copy(right).sub(grips.right.clone().applyQuaternion(prop.quaternion).multiplyScalar(scale));
    var left = grips.left.clone().applyQuaternion(prop.quaternion).multiplyScalar(scale).add(prop.position);
    var palm = rig.palmR.clone();
    palm.x *= -1;
    var reach = RC.models.characters.reachGrip;
    reach(rig.armR, rig.elbowR, rig.palmR, right, 1, k);
    reach(rig.armL, rig.elbowL, palm, left, -1, k);
    if (rig.grip) rig.grip(k, k);
    return prop;
  }

  return { kinds: kinds, make: make, pickup: pickup, icon: icon, hold: hold };
})();
