/* Real Car — cockpit interior model (asset file, see plan.md addendum 2).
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
 * top built into frame() (y = 0.04) is the visual floor the seat rails
 * rest on. Add the four returned groups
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
 * carpet slab at y 0..0.04, x +/-0.86, z -1.25..0.96, spanning the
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
  var DIAL_R = 0.065;
  var panel, steering, coveredUntil = 0;

  /* Keep the HUD fallback for short displays, looking away and a spoke
     passing between the driver's eye and the centre of the cluster. */
  function readable() {
    if (!panel || !panel.parent || !panel.parent.visible || !RC.camera || RC.camera.getMode() !== 'cockpit') return false;
    var camera = RC.camera.camera;
    if (!camera) return false;
    var look = RC.camera.look();
    if (look.aiming || Math.abs(look.yaw) > 0.25 || Math.abs(look.pitch) > 0.08) return false;
    var pixels = window.innerHeight * camera.projectionMatrix.elements[5] / 2;
    if (pixels * 0.104 / 0.672 < 60) return false;
    if (steering) {
      var angle = steering.rotation.z;
      /* Keep the fallback steady as successive spokes go by. */
      var now = performance.now();
      if (Math.abs(Math.sin(angle)) > 0.72 || Math.cos(angle) < -0.72) coveredUntil = now + 400;
      if (now < coveredUntil) return false;
    }
    return true;
  }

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
        ctx.fillStyle = i % 2 ? '#ffffff55' : '#28282822';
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
    return new THREE.MeshStandardMaterial({
      color: color, roughness: 0.78, map: map,
      emissive: color, emissiveMap: weak ? null : map, emissiveIntensity: 0.42
    });
  }

  function alloy() {
    return new THREE.MeshStandardMaterial({
      color: 0xb2bac2, metalness: 0.42, roughness: 0.41, emissive: 0x343b44
    });
  }

  function dashboard() {
    var g = new THREE.Group();
    g.name = 'cockpit-dashboard';

    var body = upholstery(0x474e59, 6, true);
    var lower = lambert(0x232629);
    var pad = upholstery(0x303741, 5, false);

    /* upper dash: y 0.76..0.98, driver-facing surface at z = -0.68 */
    g.add(box(1.72, 0.22, 0.58, body, 0, 0.87, -0.97));
    /* top pad */
    g.add(box(1.72, 0.035, 0.52, pad, 0, 0.997, -0.98));
    /* trim line across the face */
    g.add(box(1.72, 0.012, 0.012, alloy(), 0, 0.8, -0.676));
    /* lower panel, set back to leave footwell room: y 0.30..0.76 */
    g.add(box(1.72, 0.46, 0.27, lower, 0, 0.53, -1.095));

    /* instrument binnacle hood over the cluster, in front of the driver */
    var cluster = new THREE.Group();
    cluster.position.x = DRIVER_X;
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
      readout.position.set(0, 0.965, -0.672);
      cluster.add(readout);
      panel = g;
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
      [speedo, tach].forEach(function (dial) {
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
    g.userData.updateGauges = function (speedMps, rpm, odometerM) {
      if (brakeLamp) {
        var engaged = RC.car && RC.car.state && RC.car.state.handbrake;
        brakeLamp.color.setHex(engaged ? 0xff392e : 0x34383c);
      }
      if (mirrorSeen) updateMirror();
      backlight();
      var kmh = Math.abs(speedMps) * 3.6;
      if (g.parent && g.parent.visible && RC.car) {
        var speed = Math.round(kmh);
        digits(speed, speedMps < -0.2 ? 'R' : speed > 1 ? RC.car.state.gear : 'N');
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
    g.add(box(0.36, 0.18, 0.02, lambert(0x0b0d11), 0.44, 0.87, -0.69));
    g.add(box(0.32, 0.14, 0.006, lambert(0x0a1420, 0x1f4f7a, 0.7), 0.44, 0.87, -0.678));

    /* air vents: two in the center dash between cluster and screen, one
       on the passenger side with its airbag seam, plus demister strips
       on the top pad below the windshield */
    var ventDark = lambert(0x0b0d11);
    var slatMat = alloy();
    function vent(x) {
      g.add(box(0.11, 0.065, 0.012, ventDark, x, 0.90, -0.675));
      g.add(box(0.095, 0.010, 0.014, slatMat, x, 0.885, -0.6735));
      g.add(box(0.095, 0.010, 0.014, slatMat, x, 0.915, -0.6735));
    }
    vent(0.05);
    vent(0.19);
    vent(0.72);
    g.add(box(0.26, 0.005, 0.005, slatMat, 0.72, 0.845, -0.6765));
    g.add(box(0.34, 0.006, 0.05, ventDark, -0.45, 1.016, -1.12));
    g.add(box(0.34, 0.006, 0.05, ventDark, 0.45, 1.016, -1.12));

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
    var skin = lambert(0xa76c50, 0x503529, 0.64);
    var nail = lambert(0xc98b73, 0x58382f, 0.65);
    /* Shade the folds between the curled fingers, even in diffuse light. */
    var knuckle = skin.clone();
    knuckle.vertexColors = true;
    var oval = new THREE.SphereGeometry(1, 16, 12);
    var folded = oval.clone(), shades = [];
    for (var j = 0; j < folded.attributes.position.count; j++) {
      var d = folded.attributes.position.getY(j);
      var shade = 1 - 0.54 * Math.pow(d, 4);
      shades.push(shade, shade, shade);
    }
    folded.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
    [-1, 1].forEach(function (side) {
      var pivot = new THREE.Group();
      var grip = new THREE.Group();
      pivot.rotation.z = side * 0.2;
      pivot.add(grip);
      grip.position.x = side * 0.014;
      grip.scale.x = side;
      hands.add(pivot);

      /* Local +X points out from the wheel. Blend the forearm into the
         back of the hand with oval cross sections from elbow to knuckles. */
      var rings = [
        [0.078, -0.35, 0.183, 0.047, 0.045],
        [0.201, -0.085, 0.059, 0.029, 0.027],
        [0.207, -0.054, 0.044, 0.027, 0.022],
        [0.196, -0.034, 0.034, 0.031, 0.023],
        [0.192, 0.004, 0.026, 0.032, 0.025],
        [0.194, 0.029, 0.021, 0.029, 0.021],
        [0.196, 0.043, 0.017, 0.021, 0.017],
        [0.196, 0.048, 0.011, 0.001, 0.001]
      ];
      var points = [], triangles = [];
      rings.forEach(function (r, j) {
        for (var i = 0; i < 16; i++) {
          var a = i * Math.PI / 8;
          points.push(r[0] + Math.cos(a) * r[3], r[1], r[2] + Math.sin(a) * r[4]);
          var k = j * 16 + i, next = j * 16 + (i + 1) % 16;
          if (j) triangles.push(k - 16, k, next, k - 16, next, next - 16);
        }
      });
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      geo.setIndex(triangles);
      geo.computeVertexNormals();
      grip.add(new THREE.Mesh(geo, skin));

      function pad(mat, x, y, z, w, h, d, tilt) {
        var part = new THREE.Mesh(mat === knuckle ? folded : oval, mat);
        part.position.set(x, y, z);
        part.scale.set(w, h, d);
        part.rotation.z = tilt || 0;
        grip.add(part);
      }
      for (var f = 0; f < 4; f++) {
        var y = 0.038 - f * 0.021;
        var reach = 0.221 - 0.002 * Math.abs(f - 1);
        pad(knuckle, reach, y, 0.004, 0.012, 0.010, 0.032);
        pad(knuckle, reach - 0.007, y, 0.026, 0.019, 0.010, 0.016);
        pad(skin, 0.198, y, -0.024, 0.029, 0.01, 0.011);
      }
      pad(skin, 0.18, 0.002, 0.026, 0.018, 0.040, 0.018, 0.55);
      pad(skin, 0.165, 0.032, 0.019, 0.013, 0.024, 0.015, 0.08);
      pad(nail, 0.164, 0.043, 0.032, 0.007, 0.009, 0.002, 0.08);
    });
    return hands;
  }

  /* Steering wheel: rim, hub and three spokes on a spin group exposed as
     userData.wheel (rotate .rotation.z to steer), on a tilted column with
     a stalk towards the dash. Pre-offset to the driver side (DRIVER_X) so
     it sits in front of the driver seat, not the cabin center. Center at
     (DRIVER_X, 0.905, -0.52), low enough that the driver looks through the
     upper half of the rim at the whole cluster; spokes at 9, 3 and 6
     o'clock, below the dials. */
  function wheel() {
    var g = new THREE.Group();
    g.name = 'cockpit-wheel';

    var side = new THREE.Group();
    side.position.x = DRIVER_X;
    g.add(side);

    var column = new THREE.Group();
    column.position.set(0, 0.905, -0.52);
    column.rotation.x = -0.35;
    side.add(column);

    var spin = new THREE.Group();
    column.add(spin);

    var rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.204, 0.018, 12, 48),
      upholstery(0x353b44, 8, true)
    );
    spin.add(rim);

    var hubGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.03, 16);
    hubGeo.rotateX(Math.PI / 2);
    var hub = new THREE.Mesh(hubGeo, lambert(0x24262b));
    spin.add(hub);

    var spokeMat = alloy();
    [-1, 1].forEach(function (s) {
      var spoke = box(0.169, 0.028, 0.018, spokeMat, s * 0.119, 0.014, 0.004);
      spoke.rotation.z = s * 0.12;
      spin.add(spoke);
    });
    spin.add(box(0.028, 0.169, 0.018, spokeMat, 0, -0.119, 0.004));

    spin.add(disc(0.03, lambert(0x1c1e22), 0, 0, 0.017));

    /* column stalk from the dash to the wheel */
    var stalkGeo = new THREE.CylinderGeometry(0.024, 0.03, 0.17, 12);
    var stalk = new THREE.Mesh(stalkGeo, lambert(0x1d1f24));
    stalk.position.set(0, 0.87, -0.6);
    stalk.rotation.x = 1.05;
    side.add(stalk);

    /* The exposed steering column of a wreck uses this factory too. */
    g.addEventListener('added', function addDriver() {
      if (g.parent.name === 'car-interior') {
        steering = spin;
        column.add(driverHands(spin));
      }
      g.removeEventListener('added', addDriver);
    });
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

    var fabric = lambert(0x26282e);
    var bolster = lambert(0x1e2025);

    side.add(box(0.5, 0.11, 0.5, fabric, 0, 0.465, 0.18));
    side.add(box(0.06, 0.13, 0.48, bolster, -0.235, 0.48, 0.18));
    side.add(box(0.06, 0.13, 0.48, bolster, 0.235, 0.48, 0.18));

    var back = new THREE.Group();
    back.position.set(0, 0.5, 0.43);
    back.rotation.x = 0.16;
    side.add(back);
    back.add(box(0.5, 0.6, 0.1, fabric, 0, 0.3, 0.02));
    back.add(box(0.06, 0.58, 0.11, bolster, -0.235, 0.3, 0.02));
    back.add(box(0.06, 0.58, 0.11, bolster, 0.235, 0.3, 0.02));
    back.add(box(0.26, 0.16, 0.09, fabric, 0, 0.7, 0.03));

    var railMat = lambert(0x3a3d44);
    side.add(box(0.04, 0.04, 0.55, railMat, -0.18, 0.06, 0.18));
    side.add(box(0.04, 0.04, 0.55, railMat, 0.18, 0.06, 0.18));

    g.userData.size = { x: 0.53, z: 0.85, height: 1.3 };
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

  /* Draws into a corner of the canvas and copies it from there, just
     before the frame itself is drawn over it: a render target would need
     a second build of every shader in view. */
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
      mirrorMat = new THREE.ShaderMaterial({
        uniforms: { view: { value: mirrorTex } },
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
    /* from the rear window, looking back */
    mirrorCam.position.set(0, 1.35, 1.05);
    glass.userData.cabin.localToWorld(mirrorCam.position);
    glass.userData.cabin.getWorldQuaternion(mirrorCam.quaternion);
    mirrorCam.rotateY(Math.PI);

    var px = r.getPixelRatio(), shadows = r.shadowMap;
    var view = r.getViewport(new THREE.Vector4());
    var cut = r.getScissor(new THREE.Vector4()), cutOn = r.getScissorTest();
    var auto = shadows.autoUpdate, due = shadows.needsUpdate;
    var matrices = scene.matrixWorldAutoUpdate;
    shadows.autoUpdate = shadows.needsUpdate = false;
    scene.matrixWorldAutoUpdate = false;
    r.setViewport(0, 0, width / px, height / px);
    r.setScissor(0, 0, width / px, height / px);
    r.setScissorTest(true);
    r.render(scene, mirrorCam);
    r.copyFramebufferToTexture(new THREE.Vector2(0, 0), mirrorTex);
    r.setScissorTest(cutOn);
    r.setScissor(cut);
    r.setViewport(view);
    scene.matrixWorldAutoUpdate = matrices;
    shadows.autoUpdate = auto;
    shadows.needsUpdate = due;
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
  function frame() {
    var g = new THREE.Group();
    g.name = 'cockpit-frame';

    var trim = upholstery(0x494d56, 4, false);

    /* windshield ring, raked back 40 degrees from vertical */
    var ws = new THREE.Group();
    ws.position.set(0, 1.02, -1.38);
    ws.rotation.x = 0.7;
    g.add(ws);
    ws.add(box(1.74, 0.06, 0.07, trim, 0, 0.01, 0));
    ws.add(box(1.74, 0.07, 0.07, trim, 0, 0.615, 0));
    ws.add(box(0.07, 0.62, 0.07, trim, -0.835, 0.31, 0));
    ws.add(box(0.07, 0.62, 0.07, trim, 0.835, 0.31, 0));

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
    g.add(box(1.72, 0.05, 1.71, upholstery(0x505057, 9, false), 0, 1.55, 0.13));
    g.add(box(1.66, 0.06, 0.3, trim, 0, 1.52, -0.86));

    /* rear-view mirror hanging from the header */
    var stalkGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.09, 8);
    var stalk = new THREE.Mesh(stalkGeo, trim);
    stalk.position.set(0, 1.465, -0.8);
    g.add(stalk);
    var mirror = new THREE.Group();
    mirror.position.set(0, 1.4, -0.785);
    mirror.rotation.y = -0.18;            /* turned to the driver */
    g.add(mirror);
    mirror.add(box(0.27, 0.085, 0.03, lambert(0x2a2d33)));
    mirror.add(mirrorGlass(g));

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
      g.add(box(0.06, 0.96, 2.04, cardMat, s * 0.825, 0.52, -0.36));
      g.add(box(0.12, 0.07, 0.45, armMat, s * 0.74, 0.70, 0.12));
      g.add(box(0.025, 0.035, 0.14, handleMat, s * 0.785, 0.88, -0.25));
      g.add(box(0.10, 0.05, 2.04, trim, s * 0.825, 1.02, -0.36));
      g.add(box(0.06, 0.05, 1.84, trim, s * 0.83, 1.505, 0.04));
      g.add(box(0.06, 0.53, 0.10, trim, s * 0.83, 1.27, 0.61));
      g.add(box(0.06, 0.20, 0.18, trim, s * 0.83, 1.10, -1.29));
    });

    /* cabin floor pan: dark carpet from under the dash (z -1.25) to
       behind the rear bulkhead (z 0.96), full cabin width (x +/-0.86),
       top at y 0.04 so the seat rails (bottom y 0.04) rest on it
       instead of floating above bare ground */
    g.add(box(1.72, 0.04, 2.21, lambert(0x241f1a), 0, 0.02, -0.145));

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
    g.userData.size = { x: 1.74, z: 1.91, height: 0.56 };
    g.userData.overhang = { x: 0.01, y: 1.015, z: 0.455 };
    return g;
  }

  return {
    get digitalSpeedVisible() { return readable(); },
    setMirrorQuality: setMirrorQuality,
    dashboard: dashboard,
    wheel: wheel,
    seat: seat,
    frame: frame
  };
})();
