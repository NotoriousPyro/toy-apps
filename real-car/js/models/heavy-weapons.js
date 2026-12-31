/* Original heavy equipment: a shoulder launcher, a hand grenade, a bundle
 * of TNT and a secured military warhead case. Every marking is invented.
 *
 * RC.models.heavyWeapons = {
 *   kinds               'launcher', 'grenade', 'tnt', 'warhead'
 *   make(kind)          the bare prop. -Z is forward, the origin is where
 *                       the right hand holds it. userData: kind, name,
 *                       grips { right, left (or null) }, muzzle (launcher)
 *   pickup(kind)        it lies ready on the ground, origin on the floor,
 *                       on a marked stand with a ring round it
 *   icon(kind)          { src } for an <img> in a selector
 *   hold(body, prop, aiming, weight)
 *                       puts the prop on the figure and the hands on it.
 *                       body = RC.player.body; aiming = shouldered or wound
 *                       up to throw, else carried. Call after the walk has
 *                       posed the figure. The prop hangs on the spine.
 * }
 * Each prop is one vertex-coloured mesh (the case has a second for its
 * stencil), with geometry and material shared between copies. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.heavyWeapons = (function () {
  'use strict';

  var OLIVE = 0x56603a, DARK_OLIVE = 0x373f27, BLACK = 0x181b1d, STEEL = 0x8b9298,
    TAN = 0xb6a06a, RED = 0xa9291f, YELLOW = 0xe0b320, WOOD = 0x8a6a42, CREAM = 0xd8d2bd;
  var KINDS = ['launcher', 'grenade', 'tnt', 'warhead'];
  var NAMES = { launcher: 'Launcher', grenade: 'Grenade', tnt: 'TNT', warhead: 'Warhead' };
  /* where the hands go, in the prop's own frame */
  var GRIPS = {
    launcher: { right: [0, 0, 0], left: [0, 0.01, -0.18] },
    grenade: { right: [0, 0, 0], left: null },
    tnt: { right: [0, 0, 0], left: null },
    warhead: { right: [0.27, 0, 0], left: [-0.27, 0, 0] }
  };
  /* The grip's place from between the shoulders (x right, y up, z back). */
  var PLACES = {
    launcher: { carry: [0.36, -0.49, -0.07], aim: [0.23, 0.02, -0.21] },
    grenade: { carry: [0.27, -0.50, -0.04], aim: [0.34, 0.14, 0.05] },
    tnt: { carry: [0.27, -0.50, -0.04], aim: [0.34, 0.14, 0.05] },
    warhead: { carry: [0, -0.41, -0.36], aim: [0, -0.30, -0.38] }
  };

  var made = {}, paint = null, stencil = null;

  /* ---- building blocks, baked into one buffer ---- */

  function builder() {
    var positions = [], normals = [], colors = [];
    function part(geo, tint, x, y, z, rx, ry, rz) {
      var g = geo.index ? geo.toNonIndexed() : geo;
      g.rotateX(rx || 0);
      g.rotateY(ry || 0);
      g.rotateZ(rz || 0);
      g.translate(x || 0, y || 0, z || 0);
      var c = new THREE.Color(tint), p = g.attributes.position.array, n = g.attributes.normal.array;
      for (var i = 0; i < p.length; i += 3) {
        positions.push(p[i], p[i + 1], p[i + 2]);
        normals.push(n[i], n[i + 1], n[i + 2]);
        colors.push(c.r, c.g, c.b);
      }
    }
    return {
      box: function (tint, w, h, d, x, y, z, rx, ry, rz) {
        part(new THREE.BoxGeometry(w, h, d), tint, x, y, z, rx, ry, rz);
      },
      /* a tube along Z */
      tube: function (tint, front, back, length, x, y, z, open) {
        part(new THREE.CylinderGeometry(front, back, length, 14, 1, !!open),
          tint, x, y, z, -Math.PI / 2);
      },
      /* a rod along Y */
      rod: function (tint, r, length, x, y, z, rz) {
        part(new THREE.CylinderGeometry(r, r, length, 10), tint, x, y, z, 0, 0, rz);
      },
      ball: function (tint, w, h, d, x, y, z) {
        part(new THREE.SphereGeometry(1, 14, 10).scale(w, h, d), tint, x, y, z);
      },
      ring: function (tint, r, thick, x, y, z, rx, ry) {
        part(new THREE.TorusGeometry(r, thick, 6, 24), tint, x, y, z, rx, ry);
      },
      geometry: function () {
        var g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        g.computeBoundingSphere();
        return g;
      }
    };
  }

  var SHAPES = {
    launcher: function (b) {
      var y = 0.12;
      b.tube(OLIVE, 0.058, 0.058, 0.86, 0, y, -0.07);
      /* flared venturi behind, a warhead's nose in front */
      b.tube(DARK_OLIVE, 0.06, 0.092, 0.16, 0, y, 0.43, true);
      b.tube(BLACK, 0.05, 0.05, 0.01, 0, y, 0.37);
      b.tube(DARK_OLIVE, 0.07, 0.07, 0.07, 0, y, -0.50);
      b.tube(TAN, 0.045, 0.062, 0.09, 0, y, -0.575);
      b.tube(BLACK, 0.006, 0.045, 0.09, 0, y, -0.665);
      [-0.36, 0.20].forEach(function (z) { b.tube(BLACK, 0.064, 0.064, 0.035, 0, y, z); });
      b.tube(YELLOW, 0.0595, 0.0595, 0.025, 0, y, -0.43);
      b.box(BLACK, 0.034, 0.12, 0.048, 0, 0.005, 0.005, -0.22);
      b.box(BLACK, 0.012, 0.012, 0.075, 0, 0.022, -0.052);
      b.box(BLACK, 0.034, 0.11, 0.042, 0, 0.015, -0.18);
      /* the sight stands on the outer side, away from his face */
      b.box(BLACK, 0.035, 0.028, 0.06, 0.07, y + 0.03, -0.14);
      b.box(BLACK, 0.035, 0.065, 0.09, 0.095, y + 0.065, -0.14);
      b.box(STEEL, 0.028, 0.045, 0.006, 0.095, y + 0.07, -0.092);
    },
    grenade: function (b) {
      b.ball(OLIVE, 0.047, 0.058, 0.047, 0, 0, 0);
      [-0.025, 0.005, 0.032].forEach(function (y) {
        var r = 0.047 * Math.sqrt(1 - (y / 0.058) * (y / 0.058));
        b.ring(DARK_OLIVE, r, 0.004, 0, y, 0, Math.PI / 2);
      });
      b.rod(YELLOW, 0.026, 0.012, 0, 0.055, 0);
      b.rod(STEEL, 0.018, 0.034, 0, 0.074, 0);
      /* the lever down its side and the pull ring */
      b.box(STEEL, 0.018, 0.008, 0.052, 0, 0.092, 0.018, 0.25);
      b.box(STEEL, 0.018, 0.085, 0.007, 0, 0.042, 0.052, 0.14);
      b.ring(TAN, 0.022, 0.004, -0.035, 0.08, 0, 0, 0);
    },
    tnt: function (b) {
      [[-0.038, 0], [0.038, 0], [0, -0.055]].forEach(function (at) {
        b.rod(RED, 0.036, 0.25, at[0], 0.035, at[1]);
        b.rod(CREAM, 0.030, 0.012, at[0], 0.164, at[1]);
        b.rod(BLACK, 0.004, 0.05, at[0] * 0.55, 0.19, at[1] * 0.6, at[0] * 8);
      });
      [-0.045, 0.11].forEach(function (y) { b.box(BLACK, 0.156, 0.028, 0.13, 0, y, -0.018); });
      /* a timer on the near face */
      b.box(DARK_OLIVE, 0.085, 0.065, 0.03, 0, 0.033, 0.052);
      b.box(0x7fdc6a, 0.058, 0.026, 0.004, 0, 0.042, 0.069);
      b.ball(RED, 0.008, 0.008, 0.008, 0.024, 0.012, 0.068);
    },
    warhead: function (b) {
      b.box(DARK_OLIVE, 0.50, 0.22, 0.25, 0, 0, 0);
      b.box(OLIVE, 0.512, 0.05, 0.262, 0, 0.075, 0);
      /* steel corners, two straps, a lock and a handle at each end */
      [-1, 1].forEach(function (x) {
        [-1, 1].forEach(function (y) {
          [-1, 1].forEach(function (z) {
            b.box(STEEL, 0.05, 0.05, 0.05, x * 0.236, y * 0.095, z * 0.11);
          });
        });
        b.box(BLACK, 0.034, 0.232, 0.27, x * 0.15, 0, 0);
        b.box(STEEL, 0.05, 0.035, 0.014, x * 0.15, 0.052, 0.14);
        b.box(BLACK, 0.026, 0.028, 0.11, x * 0.27, 0, 0);
        [-0.048, 0.048].forEach(function (z) {
          b.box(STEEL, 0.035, 0.022, 0.016, x * 0.26, 0, z);
        });
      });
      for (var i = 0; i < 9; i++) {
        b.box(i % 2 ? BLACK : YELLOW, 0.028, 0.026, 0.006, -0.112 + i * 0.028, -0.082, 0.127);
      }
      b.box(BLACK, 0.085, 0.012, 0.085, 0.06, 0.106, 0);
      b.ball(RED, 0.014, 0.01, 0.014, -0.07, 0.106, 0);
    }
  };

  function stencilPlate() {
    if (!stencil) {
      var c = document.createElement('canvas');
      c.width = 256;
      c.height = 96;
      var g = c.getContext('2d');
      g.fillStyle = '#d8d2bd';
      g.fillRect(0, 0, 256, 96);
      g.fillStyle = '#1b1d18';
      g.textAlign = 'center';
      g.font = 'bold 34px system-ui, sans-serif';
      g.fillText('VX\u20110 ORCHARD', 128, 40);
      g.font = 'bold 22px system-ui, sans-serif';
      g.fillText('SECURED \u00b7 DEPOT 7', 128, 74);
      var map = new THREE.CanvasTexture(c);
      map.colorSpace = THREE.SRGBColorSpace;
      stencil = {
        geometry: new THREE.PlaneGeometry(0.22, 0.082),
        material: new THREE.MeshStandardMaterial({ map: map, roughness: 0.8 })
      };
    }
    var plate = new THREE.Mesh(stencil.geometry, stencil.material);
    plate.position.set(0, 0.005, 0.127);
    return plate;
  }

  function mesh(geometry) {
    if (!paint) {
      paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.25 });
    }
    var m = new THREE.Mesh(geometry, paint);
    m.castShadow = true;
    return m;
  }

  function make(kind) {
    if (!made[kind]) {
      var b = builder();
      SHAPES[kind](b);
      made[kind] = b.geometry();
    }
    var root = new THREE.Group();
    root.name = 'heavy-' + kind;
    root.add(mesh(made[kind]));
    if (kind === 'warhead') root.add(stencilPlate());
    var g = GRIPS[kind];
    root.userData = {
      kind: kind,
      name: NAMES[kind],
      grips: {
        right: new THREE.Vector3().fromArray(g.right),
        left: g.left && new THREE.Vector3().fromArray(g.left)
      },
      muzzle: kind === 'launcher' ? new THREE.Vector3(0, 0.12, -0.72) : null
    };
    return root;
  }

  /* ---- on the ground ---- */

  /* a crate top or mat for each, the prop's height on it, and its turn */
  var STANDS = {
    launcher: { size: [1.25, 0.10, 0.42], tint: DARK_OLIVE, lift: 0.075, turn: [0, Math.PI / 2, 0], shift: -0.09, scale: 1 },
    grenade: { size: [0.42, 0.20, 0.32], tint: WOOD, lift: 0.095, turn: [0, 0.5, 0], shift: 0, scale: 2 },
    tnt: { size: [0.52, 0.20, 0.38], tint: WOOD, lift: 0.135, turn: [0, 0.35, 0], shift: 0, scale: 1.5 },
    warhead: { size: [0.78, 0.10, 0.48], tint: BLACK, lift: 0.14, turn: [0, 0, 0], shift: 0, scale: 1.15 }
  };

  function pickup(kind) {
    var s = STANDS[kind], key = 'stand-' + kind;
    if (!made[key]) {
      var b = builder(), w = s.size[0], h = s.size[1], d = s.size[2];
      b.box(s.tint, w, h - 0.02, d, 0, (h - 0.02) / 2, 0);
      [-1, 1].forEach(function (side) {
        b.box(CREAM, w, 0.025, 0.025, 0, h - 0.012, side * (d / 2 - 0.012));
        b.box(CREAM, 0.025, 0.025, d, side * (w / 2 - 0.012), h - 0.012, 0);
      });
      b.ring(YELLOW, w / 2 + 0.16, 0.018, 0, 0.02, 0, Math.PI / 2);
      made[key] = b.geometry();
    }
    var root = new THREE.Group();
    root.name = 'heavy-pickup-' + kind;
    root.add(mesh(made[key]));
    var prop = make(kind);
    prop.scale.setScalar(s.scale);
    prop.rotation.fromArray(s.turn);
    /* the launcher lies on its side, centred on its mat */
    prop.position.set(s.shift, s.size[1] + s.lift - 0.02, 0);
    if (kind === 'launcher') {
      prop.rotation.set(0, Math.PI / 2, Math.PI / 2, 'YXZ');
      prop.position.set(0.1, s.size[1] + 0.06, 0.12);
    }
    root.add(prop);
    root.userData = { kind: kind, name: NAMES[kind] };
    return root;
  }

  /* ---- selector icons ---- */

  var ART = {
    launcher: '<path fill="#8d9a5c" d="M8 17h28v8H8z"/><path fill="#c9b47a" d="M36 16h4l6 5-6 5h-4z"/>' +
      '<path fill="#5d6840" d="M8 17 2 14v14l6-3z"/><path fill="#e8e8e4" d="M16 25h5l-2 10h-5zM28 25h4v8h-4zM22 10h9v7h-9z"/>',
    grenade: '<ellipse cx="23" cy="29" rx="11" ry="14" fill="#8d9a5c"/><path fill="#e0b320" d="M18 13h10v4H18z"/>' +
      '<path fill="#cfd4d8" d="M19 7h8v6h-8zM27 8l8 3 3 18-4 1-3-15-4-3z"/>' +
      '<circle cx="13" cy="10" r="5" fill="none" stroke="#e8e8e4" stroke-width="2.5"/>',
    tnt: '<path fill="#d0473b" d="M9 13h9v30H9zM19.5 13h9v30h-9zM30 13h9v30h-9z"/>' +
      '<path fill="#222" d="M7 19h34v5H7zM7 34h34v5H7z"/>' +
      '<path fill="none" stroke="#e8e8e4" stroke-width="2" d="M13 13c0-7 11-3 11-9M34 13c0-6-6-4-7-8"/>',
    warhead: '<path fill="#8d9a5c" d="M4 15h40v24H4z"/><path fill="#222" d="M11 15h4v24h-4zM33 15h4v24h-4z"/>' +
      '<path fill="#e8e8e4" d="M17 10h14v5h-3v-2h-8v2h-3z"/><path fill="#e0b320" d="m24 19 9 15H15z"/>' +
      '<path fill="#222" d="M22.7 24h2.6v5h-2.6zm0 6.5h2.6V33h-2.6z"/>'
  };

  function icon(kind) {
    return {
      src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 48 48">' +
        ART[kind] + '</svg>')
    };
  }

  /* ---- in his hands ---- */

  function hold(body, prop, aiming, weight) {
    var rig = body.rig, kind = prop.userData.kind, k = weight === undefined ? 1 : weight;
    if (prop.parent !== rig.spine) rig.spine.add(prop);
    var scale = 1 / body.figure.scale.x;
    prop.scale.setScalar(scale);
    var at = PLACES[kind][aiming ? 'aim' : 'carry'];
    var right = new THREE.Vector3().fromArray(at).multiplyScalar(scale);
    right.y += rig.armR.position.y;
    prop.quaternion.identity();
    /* a small thing sits upright in the fist, the launcher level */
    prop.position.copy(right).sub(prop.userData.grips.right.clone().multiplyScalar(scale));
    if (kind === 'warhead') prop.position.set(0, right.y, right.z);
    var reach = RC.models.characters.reachGrip;
    var hand = prop.userData.grips.right.clone().multiplyScalar(scale).add(prop.position);
    reach(rig.armR, rig.elbowR, rig.palmR, hand, 1, k);
    var other = prop.userData.grips.left;
    /* one hand is enough to carry the launcher; aiming takes both */
    if (other && (aiming || kind === 'warhead')) {
      var palm = rig.palmR.clone();
      palm.x *= -1;
      reach(rig.armL, rig.elbowL, palm, other.clone().multiplyScalar(scale).add(prop.position), -1, k);
    }
    /* a small thing goes where the palm really got to, not where it was sent */
    if (kind === 'grenade' || kind === 'tnt') {
      prop.position.copy(rig.palmR).sub(rig.elbowR.position).applyQuaternion(rig.elbowR.quaternion)
        .add(rig.elbowR.position).applyQuaternion(rig.armR.quaternion).add(rig.armR.position);
    }
    if (rig.grip) rig.grip(1, 0);
  }

  return { kinds: KINDS, make: make, pickup: pickup, icon: icon, hold: hold };
})();
