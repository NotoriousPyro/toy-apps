/* Real Car — js/models/army-tank.js: the army's main battle tank.
 *
 * RC.models.armyTank.create(options) -> tank
 *   options.pos, options.heading   where it starts
 *   options.ground(x, z)           height of the ground; RC.car.groundHeight left out
 *
 *   tank.group         add it to the scene
 *   tank.state         { pos, heading, speed } as a car has: forward is
 *                      (-sin heading, -cos heading), speed in m/s
 *   tank.drive(dt, { throttle, steer, brake })
 *                      moves the state as tracks do: throttle -1..1, steer
 *                      -1..1 (positive turns left, also on the spot); walls
 *                      are the caller's to check
 *   tank.update(dt)    follows the state (however it was moved) over the
 *                      ground; tracks, wheels, springs and lamps
 *   tank.aim(point, dt, rate)  turns turret and gun towards a world point at
 *                      `rate` rad/s (default 0.7, the AI's pace); returns how
 *                      far off they still point, rad
 *   tank.muzzle        Object3D at the mouth of the gun, -z along the bore
 *   tank.turret, tank.barrel   the two pivots
 *   tank.bounds        { halfWidth, halfLength, height } of the hull
 *   tank.hatch         { x, y, z } of the commander's hatch, in the turret's frame
 *   tank.corners()     the hull's four corners on the ground (world)
 *   tank.state.limp    0..1 of its speed that damage leaves (js/tank-damage.js)
 *   tank.plates        hull, turret and gun: what a hit can scar
 *   tank.throwTrack(side), tank.mendTracks(), tank.broken   side 0 left, 1 right
 *   tank.dispose() */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.armyTank = (function () {
  'use strict';

  var BOUNDS = { halfWidth: 1.75, halfLength: 3.45, height: 2.55 };
  var HATCH = { x: 0.55, y: 0.95, z: 0.35 };
  var TRACK_X = 1.38, TRACK_W = 0.56, LINK = 0.17, THICK = 0.055;
  var WHEELS = [-2.15, -1.29, -0.43, 0.43, 1.29, 2.15], WHEEL_R = 0.36, WHEEL_Y = 0.43;
  var IDLER = { z: -2.85, y: 0.6, r: 0.34 }, SPROCKET = { z: 2.8, y: 0.62, r: 0.36 };
  var TOP_SPEED = 14, BACK_SPEED = 5, TURN = 0.65;
  var FAR = 75;                    /* m: beyond, the plain model */
  var shared = null;

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  function camouflage() {
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    var g = canvas.getContext('2d'), seed = 41;
    function random() { seed = seed * 16807 % 2147483647; return seed / 2147483647; }
    g.fillStyle = '#69704a';
    g.fillRect(0, 0, 256, 256);
    ['#4d5636', '#7d7453', '#3f412f'].forEach(function (css) {
      g.fillStyle = css;
      for (var i = 0; i < 9; i++) {
        var x = random() * 256, y = random() * 256, r = 14 + random() * 26;
        /* drawn over every edge too, so that the tile has no seam */
        for (var dx = -256; dx <= 256; dx += 256) {
          for (var dy = -256; dy <= 256; dy += 256) {
            g.beginPath();
            for (var k = 0; k < 4; k++) {
              g.ellipse(x + dx + (k - 1.5) * r * 0.7, y + dy + ((k * 7) % 3 - 1) * r * 0.35,
                r * 0.65, r * 0.42, k, 0, Math.PI * 2);
            }
            g.fill();
          }
        }
      }
    });
    /* road dust and wear */
    for (var i = 0; i < 2600; i++) {
      g.fillStyle = i % 2 ? 'rgba(190,170,130,0.16)' : 'rgba(20,20,12,0.16)';
      g.fillRect(random() * 256, random() * 256, 1 + random() * 2, 1 + random() * 2);
    }
    var map = new THREE.CanvasTexture(canvas);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.encoding = THREE.sRGBEncoding;
    return map;
  }

  function resources() {
    if (shared) return shared;
    function metal(extra) {
      var o = { roughness: 0.82, metalness: 0.18 };
      for (var k in extra) o[k] = extra[k];
      return new THREE.MeshStandardMaterial(o);
    }
    shared = {
      paint: metal({ map: camouflage(), vertexColors: true }),
      steel: metal({ color: '#34332e', roughness: 0.68, metalness: 0.45 }),
      wheel: metal({ vertexColors: true }),
      link: null, wheelGeo: null
    };
    /* a track link: the shoe, its rubber pad and a guide horn */
    shared.link = merge([
      box(TRACK_W, THICK, LINK * 0.82, 0, 0, 0),
      box(TRACK_W * 0.7, 0.03, LINK * 0.5, 0, -0.035, 0),
      box(0.07, 0.09, LINK * 0.4, 0, 0.06, 0),
      box(TRACK_W * 1.04, 0.025, 0.03, 0, 0, LINK * 0.47)
    ]);
    var wheel = [];
    function disc(r, w, x, css) {
      var d = new THREE.CylinderGeometry(r, r, w, 18);
      d.rotateZ(Math.PI / 2);
      d.translate(x, 0, 0);
      wheel.push(tint(d, css));
    }
    [-0.14, 0.14].forEach(function (x) {
      disc(WHEEL_R, 0.13, x, '#1d1d1b');
      disc(WHEEL_R * 0.78, 0.15, x, '#8a9166');
    });
    disc(0.11, 0.48, 0, '#b4ba8c');
    for (var i = 0; i < 6; i++) {
      var a = i / 6 * Math.PI * 2;
      wheel.push(tint(box(0.47, 0.055, 0.055, 0, Math.cos(a) * 0.18, Math.sin(a) * 0.18), '#22241a'));
    }
    shared.wheelGeo = merge(wheel);
    var teeth = [];
    for (i = 0; i < 14; i++) {
      a = i / 14 * Math.PI * 2;
      [-0.22, 0.22].forEach(function (x) {
        teeth.push(tint(box(0.06, 0.09, 0.07, x, Math.cos(a) * 0.38, Math.sin(a) * 0.38, a), '#8d8b80'));
      });
    }
    shared.toothGeo = merge(teeth);
    return shared;
  }

  function box(w, h, d, x, y, z, rx, ry) {
    var g = new THREE.BoxGeometry(w, h, d);
    if (rx) g.rotateX(rx);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    return g;
  }

  function rod(r0, r1, length, x, y, z, along) {
    var g = new THREE.CylinderGeometry(r1, r0, length, 14);
    if (along === 'z') g.rotateX(-Math.PI / 2);
    else if (along === 'x') g.rotateZ(Math.PI / 2);
    g.translate(x, y, z);
    return g;
  }

  /* A side view [[z, y], ...] made solid across `width`. */
  function prism(profile, width, x) {
    var shape = new THREE.Shape(profile.map(function (p) { return new THREE.Vector2(-p[0], p[1]); }));
    var g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
    g.rotateY(Math.PI / 2);
    g.translate((x || 0) - width / 2, 0, 0);
    return g;
  }

  /* A plan view [[x, z], ...] from y0 to y1, its top drawn in by `slope`. */
  function slab(plan, y0, y1, slope) {
    var shape = new THREE.Shape(plan.map(function (p) { return new THREE.Vector2(p[0], -p[1]); }));
    var g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    g.translate(0, y0, 0);
    var p = g.attributes.position;
    for (var i = 0; i < p.count; i++) {
      if (p.getY(i) > y1 - 0.001) p.setXYZ(i, p.getX(i) * (1 - slope), p.getY(i), p.getZ(i) * (1 - slope * 0.6));
    }
    g.computeVertexNormals();
    return g;
  }

  function tint(g, css) {
    g.userData.tint = css;
    return g;
  }

  /* One geometry of many: tinted per part, the paint laid on from the side
     each face looks to, so that the blotches are one size all over. */
  function merge(parts) {
    var position = [], normal = [], uv = [], colour = [], paint = new THREE.Color();
    parts.forEach(function (part) {
      var g = part.index ? part.toNonIndexed() : part;
      if (!g.attributes.normal) g.computeVertexNormals();
      paint.set(part.userData.tint || '#ffffff').convertSRGBToLinear();
      var p = g.attributes.position, n = g.attributes.normal;
      for (var i = 0; i < p.count; i++) {
        var x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        var ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
        position.push(x, y, z);
        normal.push(n.getX(i), n.getY(i), n.getZ(i));
        if (ay >= ax && ay >= az) uv.push(x * 0.33, z * 0.33);
        else if (ax >= az) uv.push(z * 0.33, y * 0.33);
        else uv.push(x * 0.33, y * 0.33);
        colour.push(paint.r, paint.g, paint.b);
      }
      if (g !== part) g.dispose();
      part.dispose();
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    out.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    return out;
  }

  function hullParts() {
    var parts = [
      /* the tub between the tracks, then the deck over them */
      prism([[-2.55, 0.42], [2.75, 0.42], [3.1, 0.75], [3.1, 1.2], [-3.05, 1.2], [-3.2, 0.95]], 2.16),
      prism([[-3.35, 1.1], [3.3, 1.1], [3.3, 1.5], [-1.75, 1.6], [-3.35, 1.24]], 3.38)
    ];
    [-1, 1].forEach(function (s) {
      /* side skirts in separate plates, mud flaps, stowage along the deck */
      for (var i = 0; i < 6; i++) {
        parts.push(box(0.08, 0.46, 0.99, s * 1.72, 0.93, -2.55 + i * 1.02));
      }
      parts.push(tint(box(0.62, 0.3, 0.06, s * TRACK_X, 0.98, -3.34), '#55584a'));
      parts.push(tint(box(0.62, 0.42, 0.06, s * TRACK_X, 0.94, 3.33), '#55584a'));
      parts.push(box(0.42, 0.16, 1.3, s * 1.4, 1.6, 1.5));
      parts.push(tint(rod(0.03, 0.03, 1.5, s * 1.55, 1.57, -0.3, 'z'), '#3c3a30'));
      /* lamp guards and tow eyes */
      parts.push(tint(box(0.34, 0.2, 0.16, s * 1.3, 1.36, -3.02), '#8a8f70'));
      parts.push(tint(box(0.1, 0.16, 0.18, s * 0.75, 0.86, -3.22), '#3c3a30'));
    });
    /* driver's hatch and periscopes, engine grilles, exhausts */
    parts.push(rod(0.34, 0.32, 0.08, 0, 1.6, -1.55));
    for (var i = -1; i <= 1; i++) parts.push(tint(box(0.16, 0.08, 0.08, i * 0.2, 1.66, -1.85, 0, -i * 0.3), '#202830'));
    for (i = 0; i < 9; i++) parts.push(tint(box(2.3, 0.035, 0.07, 0, 1.52, 1.75 + i * 0.15), '#1c1d17'));
    parts.push(tint(box(2.4, 0.02, 1.5, 0, 1.5, 2.35), '#aab089'));
    [-0.7, 0.7].forEach(function (x) { parts.push(tint(box(0.6, 0.2, 0.14, x, 0.92, 3.14), '#2a2620')); });
    return parts;
  }

  /* in the frame of the turret pivot */
  function turretParts() {
    var parts = [
      tint(rod(1.05, 1.05, 0.14, 0, 0.02, 0), '#3c3a30'),
      slab([[-0.45, -1.55], [0.45, -1.55], [1.38, -0.55], [1.42, 1.0], [1.05, 1.75], [-1.05, 1.75], [-1.42, 1.0], [-1.38, -0.55]], 0.06, 0.72, 0.13),
      /* commander's cupola with its sight blocks, loader's hatch */
      rod(0.33, 0.3, 0.18, 0.55, 0.8, 0.35), rod(0.25, 0.24, 0.05, 0.55, 0.91, 0.35),
      rod(0.28, 0.27, 0.07, -0.55, 0.74, 0.45),
      /* gunner's sight */
      box(0.34, 0.24, 0.4, -0.55, 0.82, -0.55), tint(box(0.25, 0.14, 0.03, -0.55, 0.83, -0.76), '#1b2a35'),
      /* roof gun */
      tint(box(0.14, 0.14, 0.4, 0.55, 1.04, 0.1), '#2b2a26'), tint(rod(0.028, 0.028, 0.75, 0.55, 1.06, -0.45, 'z'), '#2b2a26'),
      tint(box(0.18, 0.14, 0.2, 0.76, 1.01, 0.12), '#4a4d34')
    ];
    [-1, 1].forEach(function (s) {
      for (var i = 0; i < 5; i++) {
        parts.push(tint(rod(0.055, 0.055, 0.26, s * (1.3 - i * 0.02), 0.56, -0.35 + i * 0.14, 'x'), '#4a4d34'));
      }
      /* rails of the rear basket */
      parts.push(tint(box(0.04, 0.04, 0.6, s * 0.98, 0.55, 2.0), '#3c3a30'));
      parts.push(tint(box(0.04, 0.3, 0.04, s * 0.98, 0.42, 2.28), '#3c3a30'));
      parts.push(tint(rod(0.012, 0.008, 1.5, s * 0.85, 1.42, 1.45), '#23231f'));
    });
    parts.push(tint(box(2.0, 0.04, 0.04, 0, 0.55, 2.3), '#3c3a30'));
    parts.push(tint(box(0.8, 0.28, 0.42, -0.4, 0.38, 2.0), '#8c805c'));
    parts.push(tint(rod(0.16, 0.16, 0.9, 0.45, 0.36, 2.0, 'x'), '#6c6a4c'));
    return parts;
  }

  /* in the frame of the gun's trunnion */
  function barrelParts() {
    return [
      box(0.62, 0.42, 0.45, 0, 0, -0.05),
      rod(0.15, 0.13, 0.6, 0, 0, -0.55, 'z'),
      rod(0.105, 0.095, 3.7, 0, 0, -2.6, 'z'),
      rod(0.15, 0.15, 0.55, 0, 0, -2.75, 'z'),
      rod(0.125, 0.125, 0.22, 0, 0, -4.45, 'z'),
      tint(rod(0.07, 0.07, 0.02, 0, 0, -4.565, 'z'), '#111111'),
      tint(box(0.09, 0.07, 0.12, 0, 0.16, -4.4), '#3c3a30')
    ];
  }

  function create(options) {
    options = options || {};
    var kit = resources();
    var ground = options.ground || function (x, z) { return RC.car.groundHeight(x, z) || 0; };
    var state = { pos: options.pos ? options.pos.clone() : new THREE.Vector3(),
      heading: options.heading || 0, speed: 0, limp: 1 };
    var group = new THREE.Group();
    group.name = 'army-tank';
    group.rotation.order = 'YXZ';

    var geometries = [], near = [], far = [];
    function part(parent, parts, list) {
      var geo = merge(parts);
      geometries.push(geo);
      var mesh = new THREE.Mesh(geo, kit.paint);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      list.push(mesh);
      return mesh;
    }

    var turret = new THREE.Group(), barrel = new THREE.Group(), muzzle = new THREE.Object3D();
    turret.position.set(0, 1.57, 0.15);
    barrel.position.set(0, 0.37, -1.5);
    muzzle.position.set(0, 0, -4.6);
    group.add(turret);
    turret.add(barrel);
    barrel.add(muzzle);
    var plates = [part(group, hullParts(), near), part(turret, turretParts(), near),
      part(barrel, barrelParts(), near)];
    var broken = [false, false], loose = [null, null];
    part(group, [prism([[-3.35, 1.0], [3.3, 1.0], [3.3, 1.55], [-1.75, 1.6], [-3.35, 1.25]], 3.4),
      tint(box(0.6, 0.95, 6.4, -TRACK_X, 0.55, 0), '#35352e'),
      tint(box(0.6, 0.95, 6.4, TRACK_X, 0.55, 0), '#35352e')], far);
    part(turret, [box(2.6, 0.66, 3.1, 0, 0.39, 0.15)], far);
    part(barrel, [rod(0.11, 0.11, 4.6, 0, 0, -2.3, 'z')], far);
    far.forEach(function (m) { m.visible = false; });

    /* lamps of its own, so that each tank brakes and lights by itself */
    function lamp(css, glow, w, h, x, y, z) {
      var material = new THREE.MeshStandardMaterial({ color: css, emissive: glow, emissiveIntensity: 0.1, roughness: 0.3 });
      [-x, x].forEach(function (at) {
        var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.04), material);
        geometries.push(mesh.geometry);
        mesh.position.set(at, y, z);
        group.add(mesh);
        near.push(mesh);
      });
      return material;
    }
    var head = lamp('#e8e4d2', '#fff1c8', 0.2, 0.11, 1.3, 1.35, -3.11);
    var tail = lamp('#8a1b14', '#ff2a1a', 0.22, 0.1, 1.45, 1.36, 3.32);

    /* idlers and sprockets turn with the road wheels */
    var perSide = WHEELS.length + 2;
    var wheels = new THREE.InstancedMesh(kit.wheelGeo, kit.wheel, perSide * 2);

    var sprockets = new THREE.InstancedMesh(shared.toothGeo, kit.wheel, 2);

    /* the track's way round: straight runs and the two end wheels */
    var first = WHEELS[0], last = WHEELS[WHEELS.length - 1];
    var low = WHEEL_Y - WHEEL_R - THICK / 2 + 0.005;
    var way = [[first, low], [last, low]];
    function arc(c, from, to) {
      for (var i = 0; i <= 8; i++) {
        var a = from + (to - from) * i / 8, r = c.r + THICK / 2;
        way.push([c.z + Math.sin(a) * r, c.y - Math.cos(a) * r]);
      }
    }
    arc(SPROCKET, 0.35, Math.PI);
    way.push([0, 0.93]);
    arc(IDLER, Math.PI, Math.PI * 2 - 0.35);
    var runs = [], round = 0;
    way.forEach(function (p, i) {
      var q = way[(i + 1) % way.length], length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (length < 0.001) return;
      runs.push({ at: round, length: length, a: p, b: q });
      round += length;
    });
    var count = Math.round(round / LINK), pitch = round / count;
    var links = new THREE.InstancedMesh(kit.link, kit.steel, count * 2);
    [wheels, links, sprockets].forEach(function (m) {
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      group.add(m);
      near.push(m);
    });

    var travel = [0, 0], sag = [[], []], pose = new THREE.Object3D();
    var last_ = { x: state.pos.x, z: state.pos.z, heading: state.heading, speed: 0 };
    var braking = 0, plain = false;

    /* how far the ground under a road wheel is off the hull's own plane */
    function springs(dt, fx, fz, pitchAngle, roll, height) {
      var ease = dt > 0 ? 1 - Math.exp(-dt * 14) : 1;
      [-1, 1].forEach(function (s, side) {
        WHEELS.forEach(function (z, i) {
          var x = s * TRACK_X;
          var wx = state.pos.x + fz * x + fx * -z, wz = state.pos.z - fx * x + fz * -z;
          var plane = height - z * Math.sin(pitchAngle) + x * Math.sin(roll);
          var off = clamp(ground(wx, wz) - plane, -0.14, 0.18);
          var was = sag[side][i] || 0;
          sag[side][i] = was + (off - was) * ease;
        });
      });
    }

    function sagAt(side, z) {
      var s = sag[side];
      if (z <= WHEELS[0]) return s[0] || 0;
      for (var i = 1; i < WHEELS.length; i++) {
        if (z <= WHEELS[i]) {
          var t = (z - WHEELS[i - 1]) / (WHEELS[i] - WHEELS[i - 1]);
          return (s[i - 1] || 0) * (1 - t) + (s[i] || 0) * t;
        }
      }
      return s[s.length - 1] || 0;
    }

    function running() {
      [-1, 1].forEach(function (s, side) {
        function wheel(slot, z, y, r) {
          pose.position.set(s * TRACK_X, y, z);
          pose.rotation.set(-travel[side] / r, 0, 0);
          pose.scale.set(1, r / WHEEL_R, r / WHEEL_R);
          pose.updateMatrix();
          wheels.setMatrixAt(side * perSide + slot, pose.matrix);
        }
        WHEELS.forEach(function (z, i) { wheel(i, z, WHEEL_Y + (sag[side][i] || 0), WHEEL_R); });
        wheel(WHEELS.length, IDLER.z, IDLER.y, IDLER.r);
        wheel(WHEELS.length + 1, SPROCKET.z, SPROCKET.y, SPROCKET.r);
        pose.position.set(s * TRACK_X, SPROCKET.y, SPROCKET.z);
        pose.rotation.set(-travel[side] / SPROCKET.r, 0, 0);
        pose.scale.set(1, 1, 1);
        pose.updateMatrix();
        sprockets.setMatrixAt(side, pose.matrix);
        var shift = ((travel[side] % pitch) + pitch) % pitch, run = 0;
        for (var i = 0; i < count; i++) {
          var at = i * pitch + shift;
          while (run < runs.length - 1 && at >= runs[run].at + runs[run].length) run++;
          var seg = runs[run], t = (at - seg.at) / seg.length;
          var z = seg.a[0] + (seg.b[0] - seg.a[0]) * t, y = seg.a[1] + (seg.b[1] - seg.a[1]) * t;
          /* only the run on the ground follows it */
          if (y < 0.4) y += sagAt(side, z);
          pose.position.set(s * TRACK_X, y, z);
          pose.rotation.set(-Math.atan2(seg.b[1] - seg.a[1], seg.b[0] - seg.a[0]), 0, 0);
          /* a thrown track: bare wheels, but for what hangs on the front one */
          if (broken[side] && (z > -2.5 || y < 0.3)) pose.scale.set(0, 0, 0);
          else pose.scale.set(1, 1, 1);
          pose.updateMatrix();
          links.setMatrixAt(side * count + i, pose.matrix);
        }
      });
      wheels.instanceMatrix.needsUpdate = links.instanceMatrix.needsUpdate = true;
      sprockets.instanceMatrix.needsUpdate = true;
    }

    /* the thrown links lie on the road beside the wheels that lost them */
    function throwTrack(side) {
      if (broken[side]) return;
      broken[side] = true;
      var s = side ? 1 : -1, lie = new THREE.InstancedMesh(kit.link, kit.steel, 40);
      lie.name = 'thrown-track';
      for (var i = 0; i < lie.count; i++) {
        /* slack and crooked, drifting out towards its tail */
        var along = i * LINK * 1.04, out = 0.5 + Math.sin(along * 1.3) * 0.14 + Math.max(0, along - 4) * 0.25;
        pose.position.set(s * (TRACK_X + out), 0.04 + (i % 7 === 3 ? 0.05 : 0), -2.4 + along);
        pose.rotation.set(0, s * (Math.cos(along * 1.3) * 0.18 + (along > 4 ? 0.24 : 0)), s * (i % 7 === 3 ? 0.3 : 0));
        pose.scale.set(1, 1, 1);
        pose.updateMatrix();
        lie.setMatrixAt(i, pose.matrix);
      }
      lie.castShadow = lie.receiveShadow = true;
      lie.frustumCulled = false;
      lie.userData.weaponEffect = true;
      lie.raycast = function () {};
      group.add(lie);
      loose[side] = lie;
      running();
    }

    function mendTracks() {
      loose.forEach(function (lie) {
        if (!lie) return;
        group.remove(lie);
        lie.dispose();
      });
      loose = [null, null];
      broken[0] = broken[1] = false;
    }

    function update(dt) {
      var h = state.heading, fx = -Math.sin(h), fz = -Math.cos(h);
      /* what each track ran, from how the state moved */
      var dx = state.pos.x - last_.x, dz = state.pos.z - last_.z;
      var turned = Math.atan2(Math.sin(h - last_.heading), Math.cos(h - last_.heading));
      var ran = dx * fx + dz * fz;
      if (Math.abs(ran) > 3) ran = turned = 0;          /* put somewhere else */
      travel[0] += ran - turned * TRACK_X;
      travel[1] += ran + turned * TRACK_X;

      /* the hull lies on the ground under the ends of both tracks */
      var at = [[-1, -2.3], [1, -2.3], [-1, 2.3], [1, 2.3]].map(function (c) {
        var x = c[0] * TRACK_X, z = c[1];
        return ground(state.pos.x + fz * x - fx * z, state.pos.z - fx * x - fz * z);
      });
      var height = (at[0] + at[1] + at[2] + at[3]) / 4;
      var lean = Math.atan2((at[0] + at[1] - at[2] - at[3]) / 2, 4.6);
      var roll = Math.atan2((at[1] + at[3] - at[0] - at[2]) / 2, TRACK_X * 2);
      /* it squats as it pulls away and dips as it brakes */
      var push = dt > 0 ? clamp((state.speed - last_.speed) / dt, -8, 8) : 0;
      braking += ((push * (state.speed >= 0 ? 1 : -1) < -1 ? 1 : 0) - braking) * clamp(dt * 12, 0, 1);
      var ease = dt > 0 ? 1 - Math.exp(-dt * 8) : 1;
      state.pos.y = height;
      group.position.set(state.pos.x, group.position.y + (height - group.position.y) * ease, state.pos.z);
      group.rotation.y = h;
      group.rotation.x += (lean + push * 0.004 - group.rotation.x) * ease;
      group.rotation.z += (roll - group.rotation.z) * ease;
      last_.x = state.pos.x; last_.z = state.pos.z; last_.heading = h; last_.speed = state.speed;

      var camera = RC.camera && RC.camera.camera;
      if (camera) {
        var away = camera.position.distanceTo(group.position);
        var now = plain ? away > FAR - 5 : away > FAR + 5;
        if (now !== plain) {
          plain = now;
          near.forEach(function (m) { m.visible = !plain; });
          far.forEach(function (m) { m.visible = plain; });
        }
      }
      var night = !!(RC.daycycle && RC.daycycle.isNight && RC.daycycle.isNight());
      head.emissiveIntensity = night ? 2.2 : 0.1;
      tail.emissiveIntensity = braking > 0.3 ? 2.4 : night ? 0.8 : 0.1;
      if (!plain) {
        springs(dt, fx, fz, lean, roll, height);
        running();
      }
    }

    function drive(dt, input) {
      var throttle = clamp(input.throttle || 0, -1, 1), steer = clamp(input.steer || 0, -1, 1);
      /* damage slows it; with a track thrown or the engine gone it stands */
      var limp = state.limp;
      if (!limp) steer = 0;
      var target = input.brake ? 0 : throttle * limp * (throttle > 0 ? TOP_SPEED : BACK_SPEED);
      /* a sharp turn costs speed */
      target *= 1 - 0.55 * Math.abs(steer);
      var slowing = Math.abs(target) < Math.abs(state.speed) || target * state.speed < 0;
      var most = (slowing ? (input.brake ? 7 : 4) : 2.5) * dt;
      state.speed += clamp(target - state.speed, -most, most);
      state.heading += steer * TURN * (1 - 0.4 * Math.abs(state.speed) / TOP_SPEED) * dt;
      state.pos.x -= Math.sin(state.heading) * state.speed * dt;
      state.pos.z -= Math.cos(state.heading) * state.speed * dt;
    }

    var mark = new THREE.Vector3();
    function aim(point, dt, rate) {
      /* rate is the turret's slew in rad/s; the AI keeps the old 0.7,
         the player's hand is brisker (js/tank-drive.js) */
      rate = rate || 0.7;
      group.updateMatrixWorld(true);
      group.worldToLocal(mark.copy(point)).sub(turret.position);
      var yaw = Math.atan2(-mark.x, -mark.z);
      var off = Math.atan2(Math.sin(yaw - turret.rotation.y), Math.cos(yaw - turret.rotation.y));
      var step = clamp(off, -rate * dt, rate * dt);
      turret.rotation.y += step;
      /* kept within half a turn: after a full one it still knows which way is aft */
      turret.rotation.y = Math.atan2(Math.sin(turret.rotation.y), Math.cos(turret.rotation.y));
      var rise = Math.atan2(mark.y - barrel.position.y, Math.max(0.1, Math.hypot(mark.x, mark.z) + barrel.position.z));
      /* low over the engine deck the gun cannot go */
      var floor = Math.abs(turret.rotation.y) > 2.2 ? 0.02 : -0.14;
      var wanted = clamp(rise, floor, 0.35);
      var lift = clamp(wanted - barrel.rotation.x, -rate * 0.5 * dt, rate * 0.5 * dt);
      barrel.rotation.x += lift;
      return Math.hypot(off - step, rise - barrel.rotation.x);
    }

    function corners() {
      var fx = -Math.sin(state.heading), fz = -Math.cos(state.heading);
      return [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(function (c) {
        var x = c[0] * BOUNDS.halfWidth, f = c[1] * BOUNDS.halfLength;
        var wx = state.pos.x - fz * x + fx * f, wz = state.pos.z + fx * x + fz * f;
        return new THREE.Vector3(wx, ground(wx, wz), wz);
      });
    }

    group.userData.size = { x: BOUNDS.halfWidth * 2, z: BOUNDS.halfLength * 2, height: BOUNDS.height };
    group.position.copy(state.pos);
    group.position.y = ground(state.pos.x, state.pos.z);
    update(0);

    var tank = {
      group: group, state: state, turret: turret, barrel: barrel, muzzle: muzzle, bounds: BOUNDS, hatch: HATCH,
      plates: plates, broken: broken, throwTrack: throwTrack, mendTracks: mendTracks,
      drive: drive, update: update, aim: aim, corners: corners,
      dispose: function () {
        if (group.parent) group.parent.remove(group);
        geometries.forEach(function (g) { g.dispose(); });
        head.dispose();
        tail.dispose();
        wheels.dispose();
        links.dispose();
        sprockets.dispose();
      }
    };
    if (RC.tankDamage) RC.tankDamage.attach(tank);
    return tank;
  }

  return { create: create };
})();
