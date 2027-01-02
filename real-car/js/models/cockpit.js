/* Real Car — cockpit interior model (asset file).
 *
 * RC.models.cockpit = { dashboard(), wheel(), seat(), frame() }
 *
 * All parts are built in interior coordinates, in meters, +Y up, and the
 * driver looks towards -Z (north). The driver sits on the LEFT side of the
 * cabin: every driver-side part pre-offsets its geometry by DRIVER_X
 * inside its group, so the group origin stays the shared interior origin
 * (consumers place all parts at one point, and car.js shifts a seat clone
 * +0.56 to make the passenger seat, which lands at +0.28). The driver-eye
 * camera sits at about (DRIVER_X, 1.2, 0) looking -Z (tuning
 * camera.cockpitEye); the interior origin is y = 0 and the floor pan
 * top built into frame() (y = footwell + 0.04) is the visual floor the seat
 * rails rest on. Add the four returned groups
 * to one root placed at the car's interior origin and the interior lands
 * around that camera.
 *
 * Conventions: classic script, self-registers on window.RC, touches THREE
 * only inside function bodies (script order never matters), no external
 * images or audio. userData.size = {x, z, height} in meters (extents
 * along X, Z and Y). userData.doorSide is N/A (no entrance). frame()
 * also closes the cabin: door cards with armrests below the side
 * windows (sill caps, roof rails, B-pillars and vent fillers frame the
 * open window band, as in a real car) and a rear parcel shelf, bulkhead,
 * C-pillars and header behind the seats. The cabin floor pan is a dark
 * carpet slab 0.04 thick, footwell above y 0, x +/-0.86, z -1.25..0.96, spanning the
 * footwell under both seats so the seat rails rest on it; frame() keeps
 * its nominal ring size in userData.size and records the measured
 * excess per axis (Box3 span minus size) in userData.overhang.
 * Materials are created per call
 * (the lambert/glow helpers inside the factories), so tint/dispose
 * stays per instance.
 * wheel() exposes the spinning part as userData.wheel (rotate its
 * .rotation.z to steer).
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.cockpit = (function () {
  'use strict';

  /* Driver-side x offset: the left seat of the cabin (cab half width is
     0.85, seat width 0.53, so -0.28 leaves room for the passenger seat
     at +0.28 and both door sills). Driver-side parts pre-offset their
     geometry by this inside their group so the group origin stays the
     shared interior origin. */
  var DRIVER_X = -0.28;
  /* how far what stands on the floor (seat rails, mats, tunnel, the driver's
     feet and pedals) is raised, so that in the starter car none of it hangs
     out under the door sills */
  var FOOTWELL = 0.12;
  var SLEEVE = 0xe8e2d6;   /* his jacket's cream sleeves, as seen from outside */
  var DIAL_R = 0.065;
  function lambert(color, emissive, emissiveIntensity) {
    var m = new THREE.MeshLambertMaterial({ color: color });
    if (emissive) {
      m.emissive = new THREE.Color(emissive);
      m.emissiveIntensity = emissiveIntensity || 1;
    }
    return m;
  }

  function box(w, h, d, material, x, y, z) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x || 0, y || 0, z || 0);
    return mesh;
  }

  /* Still parts of one material become one mesh, so that the detail costs
     no more draw calls than it must. */
  /* deep: through unnamed groups too, for a set in which nothing turns */
  function weld(group, deep) {
    group.updateMatrixWorld(true);
    var home = new THREE.Matrix4().copy(group.matrixWorld).invert();
    var kept = [], parts = [];
    (function gather(node) {
      node.children.forEach(function (child) {
        if (child.isMesh && !child.name && !child.material.transparent) {
          parts.push(child);
          gather(child);
        } else if (deep && child.isGroup && !child.name) gather(child);
        else kept.push(child);
      });
    })(group);
    var by = new Map();
    parts.forEach(function (mesh) {
      var geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(home, mesh.matrixWorld));
      if (!by.has(mesh.material)) by.set(mesh.material, []);
      by.get(mesh.material).push(geo);
    });
    group.clear();
    by.forEach(function (list, material) {
      var merged = new THREE.BufferGeometry();
      ['position', 'normal', 'uv'].forEach(function (name) {
        var size = name === 'uv' ? 2 : 3, total = 0, offset = 0;
        list.forEach(function (geo) { total += geo.attributes.position.count * size; });
        var data = new Float32Array(total);
        list.forEach(function (geo) {
          if (geo.attributes[name]) data.set(geo.attributes[name].array, offset);
          offset += geo.attributes.position.count * size;
        });
        merged.setAttribute(name, new THREE.BufferAttribute(data, size));
      });
      group.add(new THREE.Mesh(merged, material));
    });
    kept.forEach(function (child) { group.add(child); });
  }

  /* A box with rounded edges: moulded trim catches the light along its
     curves. Each face keeps the 0..1 texture span of a plain box. */
  function rounded(w, h, d, r, material, x, y, z) {
    var size = [w, h, d], s = 3, n = 2 * s + 1;
    r = Math.min(r, w / 2, h / 2, d / 2);
    var geo = new THREE.BoxGeometry(w, h, d, n, n, n);
    var pos = geo.attributes.position, normal = geo.attributes.normal, uv = geo.attributes.uv;
    var p = new THREE.Vector3(), inner = new THREE.Vector3(), out = new THREE.Vector3();
    for (var i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      for (var k = 0; k < 3; k++) {
        var half = size[k] / 2, at = Math.round((p.getComponent(k) + half) / size[k] * n);
        var moved = at <= s ? -half + r * at / s : half - r * (n - at) / s;
        p.setComponent(k, moved);
        inner.setComponent(k, Math.max(r - half, Math.min(half - r, moved)));
      }
      out.subVectors(p, inner).normalize();
      p.copy(inner).addScaledVector(out, r);
      pos.setXYZ(i, p.x, p.y, p.z);
      var face = Math.floor(i / (pos.count / 6));  /* +x -x +y -y +z -z */
      if (face < 2) uv.setXY(i, 0.5 + (face ? p.z : -p.z) / d, 0.5 + p.y / h);
      else if (face < 4) uv.setXY(i, 0.5 + p.x / w, 0.5 + (face === 2 ? -p.z : p.z) / d);
      else uv.setXY(i, 0.5 + (face === 4 ? p.x : -p.x) / w, 0.5 + p.y / h);
      normal.setXYZ(i, out.x, out.y, out.z);
    }
    var mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x || 0, y || 0, z || 0);
    return mesh;
  }

  /* A smooth limb or finger along a path, its radius given at even steps. */
  function limb(points, radii, material) {
    var curve = new THREE.CatmullRomCurve3(points.map(function (p) {
      return new THREE.Vector3(p[0], p[1], p[2]);
    }));
    var along = 20, around = 12;
    var geo = new THREE.TubeGeometry(curve, along, 1, around, false);
    var pos = geo.attributes.position, v = new THREE.Vector3();
    for (var i = 0; i <= along; i++) {
      var t = i / along, c = curve.getPointAt(t), f = t * (radii.length - 1);
      var a = Math.min(radii.length - 2, Math.floor(f));
      var r = radii[a] + (radii[a + 1] - radii[a]) * (f - a);
      for (var j = 0; j <= around; j++) {
        var k = i * (around + 1) + j;
        v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
        pos.setXYZ(k, v.x, v.y, v.z);
      }
    }
    var mesh = new THREE.Mesh(geo, material);
    var tip = new THREE.Mesh(new THREE.SphereGeometry(radii[radii.length - 1], 12, 8), material);
    tip.position.copy(curve.getPointAt(1));
    mesh.add(tip);
    return mesh;
  }

  /* The sky above and the dark floor below, for a sheen on leather, paint
     and metal. Weak machines do without. */
  var cabinLight = null;
  function reflections() {
    if (RC.core && RC.core.weak) return null;
    if (cabinLight) return cabinLight;
    var canvas = makeCanvas(128, 64, function (ctx) {
      var sky = ctx.createLinearGradient(0, 0, 0, 64);
      sky.addColorStop(0, '#5d7896');
      sky.addColorStop(0.42, '#dce8f2');
      sky.addColorStop(0.52, '#55565a');
      sky.addColorStop(1, '#101113');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, 128, 64);
    });
    if (!canvas) return null;
    cabinLight = texFrom(canvas);
    cabinLight.mapping = THREE.EquirectangularReflectionMapping;
    return cabinLight;
  }

  /* Skin is not one colour: blotches and pores. */
  function skinMaterial(color) {
    var canvas = makeCanvas(128, 128, function (ctx) {
      ctx.fillStyle = '#ece6e2';
      ctx.fillRect(0, 0, 128, 128);
      var seed = 7;
      function next() {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed >>> 25;
      }
      for (var i = 0; i < 1400; i++) {
        var big = i < 90;
        ctx.fillStyle = i % 3 ? (big ? 'rgba(170,80,70,0.07)' : 'rgba(90,50,40,0.14)') : 'rgba(255,245,235,0.18)';
        ctx.beginPath();
        ctx.arc(next(), next(), big ? 7 : 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    return new THREE.MeshStandardMaterial({
      color: color, roughness: 0.62, map: canvas && texFrom(canvas),
      emissive: new THREE.Color(color).multiplyScalar(0.3)
    });
  }

  function disc(radius, material, x, y, z) {
    var mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 24), material);
    mesh.position.set(x || 0, y || 0, z || 0);
    return mesh;
  }

  /* Canvas-generated texture helpers (no external images - file:// rule),
     same idiom as js/models/street.js. */
  function makeCanvas(w, h, draw) {
    if (typeof document === 'undefined') return null;
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    return c;
  }

  function texFrom(canvas) {
    var t = new THREE.CanvasTexture(canvas);
    if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  /* Printed dial face: marks and numbers on the same sweep the needle
     uses (2.3 rad at 0, clockwise to -2.3 at max). */
  function dialFace(radius, max, step, sub, unit, redFrom) {
    var tex = makeCanvas(256, 256, function (ctx) {
      var glow = ctx.createRadialGradient(128, 128, 36, 128, 128, 127);
      glow.addColorStop(0, '#06111b');
      glow.addColorStop(0.8, '#103858');
      glow.addColorStop(1, '#081322');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 256, 256);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      var n = Math.round(max * sub / step);
      for (var i = 0; i <= n; i++) {
        var v = i * step / sub, a = 2.3 - v / max * 4.6;
        if (v > max) break;
        var x = -Math.sin(a), y = -Math.cos(a), big = i % sub === 0 || v === max;
        ctx.strokeStyle = redFrom !== undefined && v >= redFrom ? '#ff4a3c' : '#e8eef4';
        ctx.lineWidth = big ? 5 : 2.5;
        ctx.beginPath();
        ctx.moveTo(128 + x * 116, 128 + y * 116);
        ctx.lineTo(128 + x * (big ? 98 : 106), 128 + y * (big ? 98 : 106));
        ctx.stroke();
        if (big) {
          ctx.fillStyle = '#f6fdff';
          ctx.font = 'bold 26px sans-serif';
          ctx.fillText(String(v), 128 + x * 77, 128 + y * 77);
        }
      }
      ctx.fillStyle = '#b6e6ff';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText(unit, 128, 196);
    });
    if (!tex) return lambert(0x05070a);
    var t = texFrom(tex);
    return new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
  }

  /* One round gauge facing +Z (towards the driver): dark face, emissive
     ring, emissive needle on a pivot, center dot. */
  function gauge(radius, needleAngle, ringColor, face) {
    var g = new THREE.Group();
    g.add(disc(radius, face, 0, 0, 0));
    var ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, radius * 0.03, 8, 40),
      lambert(0x0a0d12, ringColor, 0.9)
    );
    ring.position.z = 0.002;
    g.add(ring);
    g.userData.ring = ring.material;
    g.userData.face = face;
    g.userData.radius = radius;
    var pivot = new THREE.Group();
    pivot.add(
      box(radius * 0.065, radius * 0.9, 0.004, new THREE.MeshBasicMaterial({ color: 0xff682f }), 0, radius * 0.42, 0.004)
    );
    pivot.rotation.z = needleAngle;
    g.add(pivot);
    g.add(disc(radius * 0.1, lambert(0x111111, 0xcccccc, 0.7), 0, 0, 0.005));
    g.userData.needle = pivot;   /* car.js drives it via updateGauges */
    return g;
  }

  /* Dashboard: full-width dash with a top pad, an instrument binnacle with
     two live emissive gauges (speedo, tach - needles driven every frame
     via userData.updateGauges) and a parking-brake telltale, plus a live canvas
     odometer between the dials (pre-offset to the driver side,
     DRIVER_X, so the cluster sits in front of the driver seat), a center
     stack with an emissive screen, air vents and a passenger airbag
     seam. The driver faces -Z, so the dash body sits at negative z and
     its faces look back towards +Z. Driver-facing surface at z = -0.68,
     about 0.68 m from the eye. */
  /* Fine leather grain and a double seam. Keep a little reflected cabin
     light even with the overhead sun blocked by the roof. */
  function upholstery(color, repeat, stitched) {
    var weak = !!(RC.core && RC.core.weak);
    var canvas = makeCanvas(256, 128, function (ctx) {
      ctx.fillStyle = '#e2e2e2';
      ctx.fillRect(0, 0, 256, 128);
      var seed = 82;
      for (var i = 0; i < 6500; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        ctx.fillStyle = i % 2 ? '#ffffff2e' : '#28282818';
        ctx.fillRect(seed & 255, seed >>> 25, 2, 1);
      }
      if (stitched) {
        ctx.fillStyle = '#6e6e6e';
        ctx.fillRect(0, 10, 256, 2);
        for (var x = 0; x < 256; x += 16) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x, 6, 11, 2);
          ctx.fillRect(x, 14, 11, 2);
        }
      }
    });
    var map = canvas && texFrom(canvas);
    if (map) {
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.repeat.x = repeat;
      /* The grain covers much of the view on small screens. */
      if (weak) map.anisotropy = 1;
    }
    var material = new THREE.MeshStandardMaterial({
      color: color, roughness: 0.68, map: map,
      emissive: color, emissiveMap: weak ? null : map, emissiveIntensity: 0.3
    });
    if (map && !weak) {
      material.bumpMap = map;
      material.bumpScale = 0.001;
      material.envMap = reflections();
      material.envMapIntensity = 0.35;
    }
    return material;
  }

  function alloy() {
    return new THREE.MeshStandardMaterial({
      color: 0xc4ccd4, metalness: 0.75, roughness: 0.28, emissive: 0x262c34,
      envMap: reflections()
    });
  }

  var CLUSTER_UP = 0.025;   /* m the dials sit above the dash face, over the rim */

  function dashboard() {
    var g = new THREE.Group();
    g.name = 'cockpit-dashboard';

    var body = upholstery(0x474e59, 6, true);
    var lower = lambert(0x232629);
    var pad = upholstery(0x303741, 5, false);

    /* upper dash: one moulding, the top rolling over into the face at
       z = -0.68 and tucking in below it */
    var side = new THREE.Shape();          /* (distance ahead, height) */
    side.moveTo(1.26, 0.76);
    side.lineTo(0.76, 0.76);
    side.quadraticCurveTo(0.68, 0.765, 0.68, 0.81);
    side.lineTo(0.68, 0.945);
    side.bezierCurveTo(0.68, 1.0, 0.72, 1.012, 0.82, 1.012);
    side.quadraticCurveTo(1.05, 1.022, 1.26, 0.99);
    side.lineTo(1.26, 0.76);
    var mould = new THREE.ExtrudeGeometry(side, { depth: 1.72, bevelEnabled: false, curveSegments: 10 });
    var at = mould.attributes.position, uv = mould.attributes.uv;
    for (var i = 0; i < at.count; i++) uv.setXY(i, at.getZ(i) / 1.72, (at.getX(i) + at.getY(i) - 1.44) * 1.9);
    mould.rotateY(Math.PI / 2);            /* ahead becomes -Z, depth becomes X */
    mould.translate(-0.86, 0, 0);
    g.add(new THREE.Mesh(mould, body));
    /* the soft top, set into it, and a second stitched roll under the face */
    g.add(rounded(1.7, 0.03, 0.4, 0.015, pad, 0, 1.003, -1.02));
    g.add(rounded(1.72, 0.05, 0.08, 0.025, pad, 0, 0.765, -0.725));
    /* trim line across the face */
    g.add(rounded(1.72, 0.014, 0.014, 0.006, alloy(), 0, 0.8, -0.676));
    /* lower panel, set back to leave footwell room: y 0.30..0.76 */
    g.add(rounded(1.72, 0.46, 0.27, 0.05, lower, 0, 0.53, -1.095));

    /* instrument binnacle hood over the cluster, in front of the driver */
    var cluster = new THREE.Group();
    cluster.name = 'cockpit-cluster';
    cluster.position.set(DRIVER_X, CLUSTER_UP, 0);
    g.add(cluster);
    var hood = new THREE.Shape();
    hood.moveTo(-0.21, 0.975);
    hood.quadraticCurveTo(-0.207, 1.055, -0.14, 1.057);
    hood.quadraticCurveTo(0, 1.07, 0.14, 1.057);
    hood.quadraticCurveTo(0.207, 1.055, 0.21, 0.975);
    hood.lineTo(-0.21, 0.975);
    var surround = new THREE.Mesh(new THREE.ExtrudeGeometry(hood, {
      depth: 0.12, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 3
    }), lambert(0x333a45, 0x171b24));
    surround.position.z = -0.81;
    cluster.add(surround);
    /* cluster face panel, slightly proud of the dash face */
    var fascia = lambert(0x0b0d11);
    cluster.add(box(0.38, 0.15, 0.045, fascia, 0, 0.951, -0.6975));
    cluster.add(box(0.134, 0.021, 0.045, fascia, 0, 1.0365, -0.6975));

    /* At least 220 km/h: with both engine tiers the car tops out near
       209 (tuning maxSpeed x1.16), and the cluster is built before any
       purchase, so the derived value alone would pin the needle at top
       speed. */
    var maxKmh = 220;
    if (RC.data && RC.data.tuning && RC.data.tuning.car &&
        RC.data.tuning.car.maxSpeed) {
      maxKmh = Math.max(220,
        Math.ceil(RC.data.tuning.car.maxSpeed * 3.6 / 20) * 20);
    }
    var speedo = gauge(DIAL_R, 2.3, 0x3fa9ff,
      dialFace(DIAL_R, maxKmh, maxKmh > 160 ? 40 : 20, 2, 'km/h'));
    speedo.position.set(-0.116, 0.946, -0.674);
    cluster.add(speedo);
    var tach = gauge(DIAL_R, 1.84, 0x3fa9ff,
      dialFace(DIAL_R, 7, 1, 2, 'x1000', 6));
    tach.position.set(0.116, 0.946, -0.674);
    cluster.add(tach);
    /* a turbo's gauge, right of the hood where the rim does not hide it,
       set back from the dash face: between the rim and the glass there is
       room for the whole dial only there (js/fitted-cabin.js seats it
       under the pane of each car) */
    var boost = null, boostGauge = null;
    if (RC.models.boostDial) {
      boostGauge = gauge(DIAL_R * 0.7, 2.3, 0x3fa9ff,
        dialFace(DIAL_R * 0.7, RC.models.boostDial.MAX, 0.5, 5, 'bar'));
      boost = RC.models.boostDial.create(boostGauge, lambert(0x14171c, 0x0a0d12));
      boost.position.set(0.39, 1.045, -0.68);
      cluster.add(boost);
    }

    /* Instrument light that falls on the panel and the dash around the
       dials. It fades out below the top of the hood. */
    var spill = null, spillFace = makeCanvas(128, 64, function (ctx) {
      [35, 93].forEach(function (x) {
        var light = ctx.createRadialGradient(x, 32, 8, x, 32, 32);
        light.addColorStop(0, 'rgba(70,150,235,0.3)');
        light.addColorStop(0.45, 'rgba(50,120,205,0.13)');
        light.addColorStop(1, 'rgba(30,80,160,0)');
        ctx.fillStyle = light;
        ctx.fillRect(0, 0, 128, 64);
      });
    });
    if (spillFace) {
      spill = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.26), new THREE.MeshBasicMaterial({
        map: texFrom(spillFace), transparent: true, depthWrite: false, fog: false,
        blending: THREE.AdditiveBlending
      }));
      spill.position.set(0, 0.945, -0.6745);
      spill.visible = false;
      cluster.add(spill);
    }

    /* The centre LCD sits between the needles, above the wheel hub.
       Upload a fresh texture only when a digit changes. */
    var screen = makeCanvas(256, 192, function () {});
    var display = screen && new THREE.MeshBasicMaterial({ map: texFrom(screen), toneMapped: false });
    var lastSpeed, lastGear;
    if (display) {
      var readout = new THREE.Mesh(new THREE.PlaneGeometry(0.104, 0.078), display);
      readout.name = 'cockpit-speed-panel';
      readout.position.set(0, 0.965, -0.672);
      cluster.add(readout);
    }
    function digits(speed, gear) {
      if (!display || (lastSpeed === speed && lastGear === gear)) return;
      lastSpeed = speed;
      lastGear = gear;
      var ctx = screen.getContext('2d');
      ctx.fillStyle = '#05121d';
      ctx.fillRect(0, 0, 256, 192);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f1fcff';
      ctx.shadowColor = '#38bcff';
      ctx.shadowBlur = 9;
      ctx.font = 'bold 123px sans-serif';
      ctx.fillText(speed, 128, 63);
      ctx.shadowBlur = 0;
      ctx.font = 'bold 52px sans-serif';
      ctx.fillStyle = '#a8e5ff';
      ctx.fillText('km/h', 81, 153);
      ctx.font = 'bold 72px sans-serif';
      ctx.fillStyle = '#ffd269';
      ctx.fillText(gear, 208, 153);
      display.map.needsUpdate = true;
    }

    /* A shaded instrument face is backlit even in daylight. Ease the
       brightness down at dusk as the surrounding trim picks up light. */
    var lit = -1;
    function level(name) { return name === 'night' ? 1 : name === 'evening' ? 0.55 : 0; }
    function backlight() {
      var phase = RC.daycycle && RC.daycycle.phase;
      var dark = phase ? level(phase.from) + (level(phase.to) - level(phase.from)) * phase.blend : 0;
      if (dark === lit) return;
      lit = dark;
      if (display) display.color.setScalar(1 - 0.24 * dark);
      [speedo, tach, boostGauge].filter(Boolean).forEach(function (dial) {
        dial.userData.face.color.setScalar(1 - 0.2 * dark);
        dial.userData.ring.emissiveIntensity = 0.65 - 0.17 * dark;
      });
      if (spill) {
        spill.visible = true;
        spill.material.opacity = 0.25 + 0.65 * dark;
      }
    }

    /* Parking brake below the speed display, just above the hub. */
    var brakeFace = makeCanvas(128, 128, function (ctx) {
      ctx.lineWidth = 8;
      ctx.strokeStyle = ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(64, 64, 40, 0, Math.PI * 2);
      ctx.stroke();
      for (var side = 0; side < 2; side++) {
        ctx.beginPath();
        ctx.arc(64, 64, 57, side * Math.PI - 0.75, side * Math.PI + 0.75);
        ctx.stroke();
      }
      ctx.font = 'bold 70px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('P', 64, 89);
    });
    var brakeLamp;
    if (brakeFace) {
      brakeLamp = new THREE.MeshBasicMaterial({
        map: texFrom(brakeFace), transparent: true, color: 0x34383c
      });
      var symbol = new THREE.Mesh(new THREE.PlaneGeometry(0.036, 0.036), brakeLamp);
      symbol.position.set(0, 0.906, -0.673);
      cluster.add(symbol);
    }

    /* odometer between the dials, above the brake lamp, where neither the
       hub nor the spokes reach: canvas digits on a dark backlit face, redrawn by updateGauges as the distance count changes */
    var odoCanvas = makeCanvas(224, 72, function () {});
    var odoCtx = odoCanvas ? odoCanvas.getContext('2d') : null;
    var odoTex = odoCanvas ? texFrom(odoCanvas) : null;
    var lastOdoInt = -1;
    function drawOdo(kmInt) {
      if (!odoCtx) return;
      odoCtx.fillStyle = '#05070a';
      odoCtx.fillRect(0, 0, 224, 72);
      odoCtx.fillStyle = '#ffb340';
      odoCtx.font = 'bold 58px monospace';
      odoCtx.textAlign = 'center';
      odoCtx.textBaseline = 'middle';
      odoCtx.fillText(('000000' + kmInt).slice(-6), 112, 25);
      odoCtx.font = 'bold 24px monospace';
      odoCtx.fillText('km', 112, 61);
      odoTex.needsUpdate = true;
    }
    drawOdo(0);
    lastOdoInt = 0;
    if (odoTex) {
      var odo = new THREE.Mesh(
        new THREE.PlaneGeometry(0.078, 0.025),
        new THREE.MeshLambertMaterial({
          map: odoTex,
          emissive: 0xffffff,
          emissiveMap: odoTex,
          emissiveIntensity: 0.55
        })
      );
      odo.position.set(0, 1.022, -0.674);
      cluster.add(odo);
    }

    /* Live instruments, called every frame from car.js update/reset
       (same idiom as the sedan's userData.updateLights): the needles
       track speed and rpm, the odometer tracks distance driven.
       Angles: rest positions are the build-time angles (speedo 2.3,
       tach 0.9 = idle); full scale sweeps clockwise to -2.3.
       RPM bounds mirror car.js IDLE_RPM/REDLINE_RPM (not exported). */
    var speedoNeedle = speedo.userData.needle;
    var tachNeedle = tach.userData.needle;
    g.userData.updateGauges = function (speedMps, rpm, odometerM, boostBar) {
      if (boost) boost.userData.show(boostBar);
      if (brakeLamp) {
        var engaged = RC.car && RC.car.state && RC.car.state.handbrake;
        brakeLamp.color.setHex(engaged ? 0xff392e : 0x34383c);
      }
      if (mirrorSeen) updateMirror();
      backlight();
      var kmh = Math.abs(speedMps) * 3.6;
      if (g.parent && g.parent.visible && RC.car) {
        var speed = Math.round(kmh);
        digits(speed, speedMps < -0.2 ? 'R' : speed > 1 ? (RC.car.state.cvt ? 'D' : RC.car.state.gear) : 'N');
      }
      speedoNeedle.rotation.z = 2.3 - Math.min(1, kmh / maxKmh) * 4.6;
      tachNeedle.rotation.z = 2.3 - Math.min(1, Math.max(0, rpm / 7000)) * 4.6;
      var kmInt = Math.floor(odometerM / 1000);
      if (kmInt !== lastOdoInt) {
        lastOdoInt = kmInt;
        drawOdo(kmInt);
      }
    };

    /* infotainment screen on the dash face, right of the wheel */
    var gloss = new THREE.MeshStandardMaterial({
      color: 0x0b0d11, roughness: 0.15, metalness: 0.3, envMap: reflections()
    });
    g.add(rounded(0.37, 0.19, 0.02, 0.009, gloss, 0.44, 0.87, -0.69));
    g.add(box(0.32, 0.14, 0.006, lambert(0x0a1420, 0x1f4f7a, 0.7), 0.44, 0.87, -0.678));

    /* air vents: two in the center dash between cluster and screen, one
       on the passenger side with its airbag seam, plus demister strips
       on the top pad below the windshield */
    var ventDark = lambert(0x0b0d11);
    var slatMat = alloy();
    function vent(x) {
      g.add(rounded(0.122, 0.076, 0.008, 0.004, slatMat, x, 0.90, -0.678));
      g.add(rounded(0.11, 0.065, 0.012, 0.005, ventDark, x, 0.90, -0.675));
      [0.882, 0.9, 0.918].forEach(function (y) {
        g.add(rounded(0.095, 0.006, 0.014, 0.003, gloss, x, y, -0.6735));
      });
      g.add(rounded(0.014, 0.018, 0.012, 0.004, slatMat, x + 0.01, 0.9, -0.668));
    }
    vent(0.05);
    vent(0.19);
    vent(0.72);
    g.add(box(0.26, 0.005, 0.005, slatMat, 0.72, 0.845, -0.6765));
    g.add(box(0.34, 0.006, 0.05, ventDark, -0.45, 1.016, -1.12));
    g.add(box(0.34, 0.006, 0.05, ventDark, 0.45, 1.016, -1.12));

    weld(g);
    g.userData.size = { x: 1.72, z: 0.62, height: 0.79 };
    return g;
  }

  /* The driver feeds the rim through the grip at large steering angles.
     Hands follow small corrections directly, without winding up the arms. */
  function driverHands(spin) {
    var hands = new THREE.Group();
    hands.name = 'driver-hands';
    hands.updateMatrix = function () {
      this.rotation.z = 0.27 * Math.tanh(spin.rotation.z / 0.27);
      THREE.Group.prototype.updateMatrix.call(this);
    };
    var skin = skinMaterial(0xa86e55);
    var nail = new THREE.MeshStandardMaterial({ color: 0xbd857a, roughness: 0.3, emissive: 0x33221e });
    var shirt = upholstery(SLEEVE, 2, false);
    var seam = upholstery(0x6f757e, 2, true);
    var steel = alloy();
    var strap = lambert(0x17181b);
    var oval = new THREE.SphereGeometry(1, 16, 12);
    [-1, 1].forEach(function (side) {
      var pivot = new THREE.Group();
      var grip = new THREE.Group();
      pivot.rotation.z = side * 0.2;
      pivot.add(grip);
      grip.position.x = side * 0.014;
      grip.scale.x = side;
      hands.add(pivot);

      /* Local +X points out from the wheel; the rim passes through
         x = 0.19, z = 0, the fingers closing round the leather. The back of the hand lies towards the driver. */
      var rings = [
        [0.176, -0.135, 0.086, 0.026, 0.022],
        [0.196, -0.07, 0.05, 0.03, 0.018],
        [0.197, -0.038, 0.037, 0.034, 0.019],
        [0.197, 0.002, 0.031, 0.027, 0.018],
        [0.198, 0.03, 0.027, 0.024, 0.016],
        [0.198, 0.044, 0.022, 0.014, 0.01],
        [0.198, 0.048, 0.02, 0.001, 0.001]
      ];
      var points = [], triangles = [], uvs = [];
      rings.forEach(function (r, j) {
        for (var i = 0; i < 16; i++) {
          var a = i * Math.PI / 8;
          points.push(r[0] + Math.cos(a) * r[3], r[1], r[2] + Math.sin(a) * r[4]);
          uvs.push(Math.abs(i / 8 - 1), j / 3);
          var k = j * 16 + i, next = j * 16 + (i + 1) % 16;
          if (j) triangles.push(k - 16, k, next, k - 16, next, next - 16);
        }
      });
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(triangles);
      geo.computeVertexNormals();
      grip.add(new THREE.Mesh(geo, skin));

      /* four fingers, each from its knuckle over the rim and behind it */
      for (var f = 0; f < 4; f++) {
        var y = 0.033 - f * 0.0205, thin = f === 3 ? 0.85 : 1;
        var out = 0.223 - 0.0015 * Math.abs(f - 1);
        grip.add(limb([
          [0.2, y - 0.004, 0.033], [out, y, 0.022], [out + 0.002, y + 0.001, -0.009],
          [0.202, y + 0.001, -0.029], [0.178, y, -0.025]
        ], [0.0108 * thin, 0.0104 * thin, 0.0097 * thin, 0.0086 * thin, 0.0072 * thin], skin));
      }
      /* the thumb lies up along the inner side of the rim */
      grip.add(limb([
        [0.19, -0.052, 0.036], [0.17, -0.022, 0.04], [0.163, 0.012, 0.033], [0.166, 0.042, 0.022]
      ], [0.017, 0.0135, 0.0108, 0.0085], skin));
      var tip = new THREE.Mesh(oval, nail);
      tip.position.set(0.165, 0.036, 0.0305);
      tip.scale.set(0.0062, 0.0095, 0.003);
      tip.rotation.x = -0.4;
      grip.add(tip);

      /* shirt sleeve from the elbow, with its cuff short of the wrist */
      grip.add(limb([[0.078, -0.35, 0.19], [0.132, -0.2, 0.12], [0.19, -0.078, 0.055]],
        [0.058, 0.045, 0.0335], shirt));
      grip.add(limb([[0.181, -0.097, 0.065], [0.194, -0.07, 0.05]], [0.037, 0.0355], seam));
      if (side < 0) {                      /* a watch on the left wrist */
        var watch = new THREE.Group();
        watch.position.set(0.197, -0.056, 0.044);
        watch.lookAt(new THREE.Vector3(0.196, -0.07, 0.05).sub(watch.position).add(watch.position));
        grip.add(watch);
        var band = new THREE.Mesh(new THREE.TorusGeometry(0.0285, 0.006, 8, 24), strap);
        band.scale.z = 1.6;
        watch.add(band);
        var body = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.01, 20), steel);
        body.position.y = 0.028;
        watch.add(body);
        var glass = new THREE.Mesh(new THREE.CircleGeometry(0.0155, 20),
          new THREE.MeshStandardMaterial({ color: 0x101820, roughness: 0.1, envMap: reflections() }));
        glass.rotation.x = -Math.PI / 2;
        glass.position.y = 0.0336;
        watch.add(glass);
      }
      weld(grip);
      /* where the sleeve ends: the upper arm goes on from here */
      var elbow = new THREE.Object3D();
      elbow.name = side < 0 ? 'driver-elbow-L' : 'driver-elbow-R';
      elbow.position.set(0.078, -0.35, 0.19);
      grip.add(elbow);
    });
    return hands;
  }

  /* Steering wheel: rim, hub and three spokes on a spin group exposed as
     userData.wheel (rotate .rotation.z to steer), on a tilted column with
     a stalk towards the dash. Pre-offset to the driver side (DRIVER_X) so
     it sits in front of the driver seat, not the cabin center. Center at
     (DRIVER_X, RIM.y, RIM.z), low enough that the driver looks through the
     upper half of the rim at the whole cluster; spokes at 9, 3 and 6
     o'clock, below the dials. */
  /* The rim the hands hold, in interior coordinates: its centre, the radius
     and thickness of the leather, and the rake of the column (rad). High and
     near enough that a driver sees his hands on it. */
  var RIM = { y: 0.945, z: -0.5, r: 0.204, tube: 0.023, tilt: -0.35 };

  function wheel() {
    var g = new THREE.Group();
    g.name = 'cockpit-wheel';

    var side = new THREE.Group();
    side.position.x = DRIVER_X;
    g.add(side);

    var column = new THREE.Group();
    column.position.set(0, RIM.y, RIM.z);
    column.rotation.x = RIM.tilt;
    side.add(column);

    var spin = new THREE.Group();
    column.add(spin);

    var leather = upholstery(0x2b2f36, 8, true);
    var rim = new THREE.Mesh(new THREE.TorusGeometry(RIM.r, RIM.tube, 18, 72), leather);
    spin.add(rim);
    /* the seam the leather is laced with, round the inside */
    var seam = new THREE.Mesh(new THREE.TorusGeometry(RIM.r - RIM.tube, 0.0022, 6, 96),
      lambert(0x8f949c));
    seam.position.z = 0.006;
    spin.add(seam);
    /* thicker where the thumbs rest */
    [0.5, Math.PI - 0.5].forEach(function (a) {
      var rest = new THREE.Mesh(new THREE.TorusGeometry(RIM.r - 0.004, RIM.tube + 0.002, 14, 12, 0.34), leather);
      rest.rotation.z = a - 0.17;
      spin.add(rest);
    });

    /* the padded hub over the airbag, with its badge */
    var pad = upholstery(0x2a2d33, 1, false);
    /* low in the wheel, clear of the dials seen over it */
    spin.add(rounded(0.135, 0.09, 0.046, 0.026, pad, 0, -0.022, 0.004));

    var spokeMat = alloy();
    var grips = upholstery(0x23262c, 1, false);
    [-1, 1].forEach(function (s) {
      var spoke = rounded(0.15, 0.036, 0.018, 0.008, grips, s * 0.125, 0.012, 0);
      spoke.rotation.z = s * 0.12;
      spoke.add(rounded(0.09, 0.009, 0.006, 0.003, spokeMat, -s * 0.01, -0.01, 0.009));
      /* it swells into the rim */
      spoke.add(rounded(0.045, 0.062, 0.026, 0.012, grips, s * 0.062, 0, 0));
      /* thumb switches */
      [-0.014, 0.014].forEach(function (x) {
        spoke.add(rounded(0.02, 0.013, 0.008, 0.004, pad, s * -0.028 + x, 0.008, 0.01));
      });
      spin.add(spoke);
    });
    [-0.017, 0.017].forEach(function (x) {
      spin.add(rounded(0.009, 0.16, 0.014, 0.004, spokeMat, x, -0.118, 0));
    });
    spin.add(rounded(0.04, 0.16, 0.01, 0.004, grips, 0, -0.118, -0.004));

    var badge = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.0025, 8, 28), spokeMat);
    badge.position.set(0, -0.018, 0.029);
    spin.add(badge);
    spin.add(disc(0.012, new THREE.MeshStandardMaterial({
      color: 0x1d4f8f, roughness: 0.25, metalness: 0.4, envMap: reflections()
    }), 0, -0.018, 0.0285));

    /* column stalk from the dash to the wheel */
    var stalkGeo = new THREE.CylinderGeometry(0.024, 0.03, 0.17, 12);
    var stalk = new THREE.Mesh(stalkGeo, lambert(0x1d1f24));
    stalk.position.set(0, RIM.y - 0.035, RIM.z - 0.08);
    stalk.rotation.x = 1.05;
    side.add(stalk);

    /* The exposed steering column of a wreck uses this factory too. */
    g.addEventListener('added', function addDriver() {
      if (g.parent.name === 'car-interior') {
        column.add(driverHands(spin));
      }
      g.removeEventListener('added', addDriver);
    });
    weld(spin);
    g.userData.wheel = spin;
    g.userData.size = { x: 0.45, z: 0.24, height: 0.42 };
    return g;
  }

  /* One seat, pre-offset to the driver side (DRIVER_X) with its origin on
     the floor: cushion, bolsters, reclined backrest with bolsters,
     headrest, rails. The group origin stays the shared interior origin, so
     car.js shifts a clone +0.56 in x to place the passenger seat (landing
     at +0.28). */
  function seat() {
    var g = new THREE.Group();
    g.name = 'cockpit-seat';

    var side = new THREE.Group();
    side.position.x = DRIVER_X;
    g.add(side);

    var leather = upholstery(0x4a4e57, 2, false);
    var bolster = upholstery(0x3c4049, 1, true);

    side.add(rounded(0.5, 0.11, 0.5, 0.05, leather, 0, 0.465, 0.18));
    side.add(rounded(0.09, 0.13, 0.48, 0.045, bolster, -0.225, 0.485, 0.18));
    side.add(rounded(0.09, 0.13, 0.48, 0.045, bolster, 0.225, 0.485, 0.18));

    var back = new THREE.Group();
    back.position.set(0, 0.5, 0.43);
    back.rotation.x = 0.16;
    side.add(back);
    back.add(rounded(0.46, 0.6, 0.1, 0.05, leather, 0, 0.3, 0.02));
    back.add(rounded(0.1, 0.56, 0.13, 0.05, bolster, -0.215, 0.29, 0.015));
    back.add(rounded(0.1, 0.56, 0.13, 0.05, bolster, 0.215, 0.29, 0.015));
    var post = lambert(0x9aa0a8);
    back.add(box(0.012, 0.08, 0.012, post, -0.06, 0.62, 0.03));
    back.add(box(0.012, 0.08, 0.012, post, 0.06, 0.62, 0.03));
    back.add(rounded(0.24, 0.14, 0.09, 0.043, leather, 0, 0.71, 0.03));

    var railMat = lambert(0x3a3d44);
    side.add(box(0.04, 0.04, 0.55, railMat, -0.18, FOOTWELL + 0.06, 0.18));
    side.add(box(0.04, 0.04, 0.55, railMat, 0.18, FOOTWELL + 0.06, 0.18));

    g.userData.size = { x: 0.53, z: 0.85, height: 1.3 };
    weld(g, true);
    return g;
  }

  /* Use dark glass while disabled so a painted road cannot suggest a clear lane. */
  var MIRROR_W = 256, MIRROR_H = 72;
  var mirrorQuality = 'off', liveGlass = null, darkGlass = null;
  var mirrorSeen = null;      /* glass drawn since the last update */
  var mirrorCam = null, mirrorTex = null, mirrorMat = null, mirrorAt = 0;

  function setMirrorQuality(level) {
    if (level === mirrorQuality) return;
    mirrorQuality = level;
    mirrorSeen = null;
    mirrorAt = -Infinity;
    if (liveGlass) liveGlass.material = darkGlass;
    liveGlass = darkGlass = null;
    if (mirrorTex) mirrorTex.dispose();
    if (mirrorMat) mirrorMat.dispose();
    mirrorTex = mirrorMat = mirrorCam = null;
  }

  function mirrorGlass(cabin) {
    var glass = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.07), lambert(0x35404c));
    glass.position.z = 0.0155;
    glass.userData.cabin = cabin;
    glass.onBeforeRender = function () { if (mirrorQuality !== 'off') mirrorSeen = glass; };
    return glass;
  }

  function mirrorMaterial(tex) {
    return new THREE.ShaderMaterial({
      uniforms: { view: { value: tex } },
      vertexShader: 'varying vec2 vUv; void main() {' +
        ' vUv = vec2(1.0 - uv.x, uv.y);' +
        ' gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D view; varying vec2 vUv; void main() {' +
        /* the dark edge of the rear window, wider at the top */
        ' vec2 p = abs(vec2((vUv.x - 0.5) * (2.0 + 0.18 * vUv.y), (vUv.y - 0.47) * 2.0));' +
        ' vec2 q = max(p - vec2(0.84, 0.56), 0.0) * vec2(3.5, 1.0);' +
        ' float edge = smoothstep(0.27, 0.31, length(q));' +
        ' gl_FragColor = vec4(mix(texture2D(view, vUv).rgb * 0.88, vec3(0.03), edge), 1.0); }'
      });
  }

  function updateMirror() {
    var glass = mirrorSeen;
    var r = RC.core && RC.core.renderer, scene = RC.core && RC.core.scene;
    if (!glass || !r || !scene) return;
    var low = mirrorQuality === 'low';
    var width = low ? MIRROR_W / 2 : MIRROR_W, height = low ? MIRROR_H / 2 : MIRROR_H;
    var now = performance.now();
    if (now - mirrorAt < 1000 / (low ? 5 : 15)) return;
    mirrorAt = now;
    mirrorSeen = null;
    if (!mirrorCam) {
      mirrorCam = new THREE.PerspectiveCamera(11, MIRROR_W / MIRROR_H, 0.3, 260);
      mirrorTex = new THREE.FramebufferTexture(
        width, height, THREE.RGBAFormat);
      mirrorTex.minFilter = mirrorTex.magFilter = THREE.LinearFilter;
      /* the copy holds finished screen colors: show them as they are,
         left and right swapped */
      mirrorMat = mirrorMaterial(mirrorTex);
    }
    /* from the rear window, looking back */
    mirrorCam.position.set(0, 1.35, 1.05);
    glass.userData.cabin.localToWorld(mirrorCam.position);
    glass.userData.cabin.getWorldQuaternion(mirrorCam.quaternion);
    mirrorCam.rotateY(Math.PI);

    RC.cornerView.draw(r, scene, mirrorCam, width, height, function () {
      r.copyFramebufferToTexture(new THREE.Vector2(0, 0), mirrorTex);
    });
    if (glass.material !== mirrorMat) {
      if (liveGlass) liveGlass.material = darkGlass;
      liveGlass = glass;
      darkGlass = glass.material;
      glass.material = mirrorMat;
    }
  }

  /* Windshield and pillar frame: a raked ring (sill, header, two
     A-pillars) with a faint glass pane, a roof panel with header filler,
     a rear-view mirror, door cards with armrests and handles closing the
     sides below the window line (sill caps, roof rails, B-pillars and
     vent fillers framing the open window band), a rear parcel shelf,
     bulkhead, C-pillars and header closing the back, and the cabin floor
     pan under both seats. Windshield base at z = -1.38, about 1.4 m from
     the eye. */
  /* bare: only what hangs from the roof, for a car whose own body closes the
     cabin (models/fitted-cabin.js) */
  function frame(bare) {
    var g = new THREE.Group();
    g.name = 'cockpit-frame';

    var trim = upholstery(0x494d56, 4, false);

    /* windshield ring, raked back 40 degrees from vertical */
    var ws = new THREE.Group();
    ws.position.set(0, 1.02, -1.38);
    ws.rotation.x = 0.7;
    g.add(ws);
    ws.add(rounded(1.74, 0.06, 0.07, 0.028, trim, 0, 0.01, 0));
    ws.add(rounded(1.74, 0.07, 0.07, 0.032, trim, 0, 0.615, 0));
    ws.add(rounded(0.075, 0.64, 0.085, 0.036, trim, -0.835, 0.31, 0));
    ws.add(rounded(0.075, 0.64, 0.085, 0.036, trim, 0.835, 0.31, 0));
    /* the black rubber round the glass, and the parked wipers beyond it */
    var rubber = lambert(0x0c0d0f);
    ws.add(rounded(1.6, 0.012, 0.012, 0.005, rubber, 0, 0.046, 0.022));
    ws.add(rounded(1.6, 0.012, 0.012, 0.005, rubber, 0, 0.576, 0.022));
    [-0.796, 0.796].forEach(function (x) { ws.add(rounded(0.012, 0.54, 0.012, 0.005, rubber, x, 0.31, 0.022)); });
    [-0.38, 0.24].forEach(function (x) {
      var wiper = rounded(0.52, 0.012, 0.012, 0.005, rubber, x, 0.036, -0.03);
      wiper.rotation.z = 0.02;
      ws.add(wiper);
    });

    var glass = new THREE.Mesh(
      new THREE.PlaneGeometry(1.58, 0.56),
      new THREE.MeshLambertMaterial({
        color: 0x9fc4e8,
        transparent: true,
        opacity: 0.1,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    );
    glass.position.set(0, 0.31, 0);
    ws.add(glass);

    /* roof panel and the filler between header and roof; the panel runs
       back to the rear header so no sky shows through a roof gap */
    /* the lining overhead: a pale woven cloth, not the green of the ground */
    var cloth = upholstery(0x8a8794, 9, false);
    cloth.roughness = 0.95;
    cloth.bumpScale = 0.0003;
    cloth.envMapIntensity = 0.05;
    cloth.color.setHex(0x55505f);
    cloth.emissive.setHex(0x726e78);
    cloth.emissiveIntensity = 0.3;
    if (!bare) {
      g.add(box(1.72, 0.05, 1.71, cloth, 0, 1.55, 0.13));
      g.add(rounded(1.66, 0.06, 0.3, 0.03, trim, 0, 1.52, -0.86));
    }
    /* sun visors folded up, and the cabin lamp between them */
    (bare ? [] : [-0.42, 0.42]).forEach(function (x) {
      g.add(rounded(0.46, 0.026, 0.17, 0.012, cloth, x, 1.485, -0.83));
      g.add(rounded(0.4, 0.012, 0.012, 0.005, trim, x, 1.475, -0.93));
    });
    if (!bare) g.add(rounded(0.11, 0.022, 0.08, 0.01, lambert(0xd9dde0, 0x55554e, 0.6), 0, 1.485, -0.9));

    /* rear-view mirror hanging from the header */
    var stalkGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.09, 8);
    var stalk = new THREE.Mesh(stalkGeo, trim);
    stalk.name = 'cockpit-mirror-stalk';
    stalk.position.set(0, 1.465, -0.8);
    g.add(stalk);
    var mirror = new THREE.Group();
    mirror.name = 'cockpit-mirror';
    mirror.position.set(0, 1.4, -0.785);
    mirror.rotation.y = -0.18;            /* turned to the driver */
    g.add(mirror);
    mirror.add(rounded(0.285, 0.098, 0.032, 0.015, lambert(0x17191d), 0, 0, -0.002));
    mirror.add(mirrorGlass(g));

    if (bare) {
      /* the windscreen ring and roof slab are the car's own */
      g.remove(ws);
      weld(g);
      return g;
    }

    /* door cards close the cabin sides below the window line: inner face
       at x +/-0.795, from the floor pan top (y 0.04) to the sill
       (y 1.00), running from the windshield base (z -1.38) to behind
       the seats (z 0.66), each with an armrest and a pull handle. The
       sill cap forms the window ledge along the card top, the roof rail
       the window top, and the B-pillar the window's rear edge; the vent
       filler closes the triangle between the sill front and the
       A-pillar. Above the sill the side window stays open, as in a real
       car. */
    var cardMat = upholstery(0x353b43, 5, true);
    var armMat = lambert(0x2a2d33);
    var handleMat = lambert(0x9aa0a8);
    [-1, 1].forEach(function (s) {
      g.add(rounded(0.06, 0.96, 2.04, 0.028, cardMat, s * 0.825, 0.52, -0.36));
      /* a padded roll below the window and a speaker low by the front */
      g.add(rounded(0.07, 0.085, 1.9, 0.034, trim, s * 0.795, 0.93, -0.36));
      g.add(rounded(0.12, 0.07, 0.45, 0.032, armMat, s * 0.74, 0.70, 0.12));
      var speaker = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.012, 8, 32), armMat);
      speaker.position.set(s * 0.792, 0.42, -0.85);
      speaker.rotation.y = Math.PI / 2;
      g.add(speaker);
      g.add(rounded(0.025, 0.035, 0.14, 0.012, handleMat, s * 0.785, 0.88, -0.25));
      g.add(rounded(0.10, 0.05, 2.04, 0.022, trim, s * 0.825, 1.02, -0.36));
      g.add(rounded(0.06, 0.05, 1.84, 0.024, trim, s * 0.83, 1.505, 0.04));
      g.add(rounded(0.06, 0.53, 0.10, 0.028, trim, s * 0.83, 1.27, 0.61));
      g.add(rounded(0.06, 0.20, 0.18, 0.028, trim, s * 0.83, 1.10, -1.29));
    });

    /* cabin floor pan: dark carpet from under the dash (z -1.25) to
       behind the rear bulkhead (z 0.96), full cabin width (x +/-0.86),
       its top where the seat rails start, so that they rest on it
       instead of floating above bare ground */
    g.add(box(1.72, 0.04, 2.21, lambert(0x241f1a), 0, FOOTWELL + 0.02, -0.145));

    /* rear closure: parcel shelf behind the seats, a bulkhead below it,
       and C-pillars with a header framing the rear window, so the cabin
       reads enclosed from the driver seat; the window opening between
       them stays open, as in a real car */
    var carpet = lambert(0x241f1a);
    g.add(box(1.72, 0.04, 0.32, carpet, 0, 0.98, 0.80));
    g.add(box(1.72, 0.94, 0.06, carpet, 0, 0.50, 0.93));
    g.add(box(1.72, 0.13, 0.08, trim, 0, 1.465, 0.92));
    [-1, 1].forEach(function (s) {
      g.add(box(0.06, 0.53, 0.08, trim, s * 0.83, 1.26, 0.92));
    });

    /* nominal ring size kept; overhang records the measured excess per
       axis (Box3 span minus size): x span 1.75 (sill caps), y span
       1.575 (floor to roof top), z span 2.365 (windshield base to roof
       rear) against the nominal ring */
    weld(ws);
    weld(g);
    g.userData.size = { x: 1.74, z: 1.91, height: 0.56 };
    g.userData.overhang = { x: 0.01, y: 1.015, z: 0.455 };
    return g;
  }

  return {
    setMirrorQuality: setMirrorQuality,
    dashboard: dashboard,
    wheel: wheel,
    rim: RIM,
    seat: seat,
    frame: frame,
    mirrorMaterial: mirrorMaterial,
    footwell: FOOTWELL,
    /* for other cabins (plane-cabin.js) */
    rounded: rounded,
    upholstery: upholstery,
    weld: weld,
    /* the rest of him, in the shirt the sleeves are of — and in the clothes
       he wears outside: the seat's jacket colour in a city, the college
       maroon on his own (js/lan/world.js dresses the figure outside) */
    driver: function () {
      if (!RC.models.cockpitDriver) return null;
      var team = null;
      if (RC.lan && RC.lan.id && RC.lanWorld && RC.lanWorld.colour) {
        team = new THREE.Color(RC.lanWorld.colour(RC.lan.id)).getHex();
      }
      return RC.models.cockpitDriver(upholstery(SLEEVE, 2, false), FOOTWELL, {
        trunk: team === null ? 0x7d3a3f : team,
        legs: 0x1c1c20, shoe: 0xd8d2c4, sole: 0x9a9484 });
    }
  };
})();
