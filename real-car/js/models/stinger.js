/* A tyre strip for a police roadblock, and the officer who lays it out and
 * takes it in again. Original prop: an accordion of black links with yellow
 * rails, steel spikes, reflective bars and an amber lamp on the pack.
 *
 * var s = RC.models.stinger.create(scene, {
 *   x, z        the kerb end of the strip
 *   dx, dz      direction from that end across the lane (need not be unit).
 *               A car driving along the road crosses the strip.
 *   length      metres (default 3.6, about a lane)
 *   from        { x, z } where the officer walks up from and back to, e.g.
 *               beside a cruiser (default: 1.6 m behind the kerb end)
 *   officer     optional { root, rig } to use an officer already in the
 *               scene; otherwise one is made (and removed by dispose)
 * });
 *
 * s.deploy()      walk up, kneel, run the strip out, stand holding the cord
 * s.retrieve()    kneel, pull it in, walk back with the pack
 * s.update(dt)    call once a frame
 * s.state         'ready', 'walking', 'laying', 'deployed', 'pulling',
 *                 'returning' or 'recovered'
 * s.line()        what is on the road now, or null:
 *                 { a: Vector3, b: Vector3, width, height } (world metres)
 * s.crosses(p, q) did a wheel contact moving from p to q ({x,z}) run over
 *                 the strip? Test every wheel each frame. Tyre damage is the
 *                 caller's business.
 * s.officer       { root, rig }
 * s.dispose()     take everything out of the scene
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.stinger = (function () {
  'use strict';

  var LINK = 0.2, WIDTH = 0.42, HEIGHT = 0.1, RUN = 0.8, PULL = 1.3, WALK = 1.4;
  var links = null, packGeo = null, paint = null, shine = null, lampMat = null, cordMat = null, glowMap = null;

  /* boxes and cones, painted by vertex, in one geometry */
  function merge(parts) {
    var position = [], normal = [], color = [], c = new THREE.Color();
    parts.forEach(function (p) {
      var g = p[0].index ? p[0].toNonIndexed() : p[0];
      c.setHex(p[1]).convertSRGBToLinear();
      var at = g.attributes.position, n = g.attributes.normal;
      for (var i = 0; i < at.count; i++) {
        position.push(at.getX(i), at.getY(i), at.getZ(i));
        normal.push(n.getX(i), n.getY(i), n.getZ(i));
        color.push(c.r, c.g, c.b);
      }
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    return out;
  }
  function box(w, h, d, x, y, z) { return new THREE.BoxGeometry(w, h, d).translate(x, y, z); }

  function assets() {
    if (links) return;
    var body = [box(LINK * 0.96, 0.03, WIDTH * 0.8, 0, 0.015, 0)].map(function (g) { return [g, 0x17191b]; });
    [-1, 1].forEach(function (side) {
      body.push([box(LINK * 0.96, 0.045, 0.06, 0, 0.0225, side * WIDTH * 0.44), 0xf2c314]);
    });
    [[-0.05, -0.1], [0.05, 0], [-0.05, 0.1]].forEach(function (p) {
      body.push([new THREE.ConeGeometry(0.022, HEIGHT - 0.02, 5)
        .translate(p[0], 0.02 + (HEIGHT - 0.02) / 2, p[1]), 0xdfe5ea]);
    });
    /* the reflective bars glow of their own, so it reads at night */
    var bars = [-1, 1].map(function (side) {
      return [box(LINK * 0.6, 0.032, 0.05, 0, 0.058, side * WIDTH * 0.45), side < 0 ? 0xfff6c0 : 0xff9a30];
    });
    links = { body: merge(body), bars: merge(bars) };
    packGeo = merge([
      [box(0.2, 0.16, 0.46, 0, 0.08, 0), 0xf2c314],
      [box(0.205, 0.035, 0.465, 0, 0.055, 0), 0x17191b],
      [box(0.04, 0.035, 0.16, 0, 0.19, 0), 0x17191b],
      [box(0.03, 0.04, 0.03, 0, 0.17, -0.07), 0x17191b],
      [box(0.03, 0.04, 0.03, 0, 0.17, 0.07), 0x17191b]
    ]);
    paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35 });
    shine = new THREE.MeshBasicMaterial({ vertexColors: true });
    /* Match the depth bias of the road markings on the links and reflectors.
       Keep depth testing against cars and the physical contact plane. */
    paint.polygonOffset = shine.polygonOffset = true;
    paint.polygonOffsetFactor = shine.polygonOffsetFactor = -4;
    paint.polygonOffsetUnits = shine.polygonOffsetUnits = -4;
    lampMat = new THREE.MeshBasicMaterial({ color: 0xffa21f });
    cordMat = new THREE.MeshStandardMaterial({ color: 0xc8341f, roughness: 0.8 });
    var c = document.createElement('canvas');
    c.width = c.height = 64;
    var x = c.getContext('2d'), fade = x.createRadialGradient(32, 32, 2, 32, 32, 32);
    fade.addColorStop(0, 'rgba(255,190,80,0.9)');
    fade.addColorStop(1, 'rgba(255,150,30,0)');
    x.fillStyle = fade;
    x.fillRect(0, 0, 64, 64);
    glowMap = new THREE.CanvasTexture(c);
  }

  function ground(x, z) {
    return RC.car && RC.car.groundHeight ? RC.car.groundHeight(x, z) : 0;
  }

  function lamp() {
    var g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), lampMat));
    var glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(0.55, 0.55, 1);
    g.add(glow);
    return g;
  }

  function makeOfficer() {
    var C = RC.models.characters;
    var root = C.officer() || C.pedestrian(0);
    return { root: root, rig: RC.pedestrians.rigWalker(root) };
  }

  function create(scene, opts) {
    assets();
    var len = Math.hypot(opts.dx, opts.dz) || 1;
    var dx = opts.dx / len, dz = opts.dz / len;
    var length = opts.length || 3.6, n = Math.ceil(length / LINK);
    var ax = opts.x, az = opts.z;
    /* a strip across the whole road takes longer to run out and pull in */
    var run = Math.max(RUN, length * 0.12), pull = Math.max(PULL, length * 0.18);
    var kneel = { x: ax - dx * 0.74, z: az - dz * 0.74 };
    var home = opts.from || { x: ax - dx * 1.6, z: az - dz * 1.6 };
    var facing = Math.atan2(-dx, -dz);
    var made = !opts.officer, officer = opts.officer || makeOfficer();
    var root = officer.root, rig = officer.rig;
    var cover = RC.models.officerCover(root, rig), gait = RC.gait.make(rig, root);
    var at = made ? { x: home.x, z: home.z } : { x: root.position.x, z: root.position.z };
    var yaw = made ? facing : root.rotation.y;
    if (made) { root.position.set(at.x, ground(at.x, at.z), at.z); root.rotation.y = yaw; scene.add(root); }

    var group = new THREE.Group();
    group.name = 'stinger';
    scene.add(group);
    var body = new THREE.InstancedMesh(links.body, paint, n);
    var bars = new THREE.InstancedMesh(links.bars, shine, n);
    body.castShadow = body.receiveShadow = true;
    body.frustumCulled = bars.frustumCulled = false;
    group.add(body, bars);
    var pack = new THREE.Mesh(packGeo, paint);
    pack.castShadow = true;
    var beacon = lamp();
    beacon.position.set(0, 0.24, 0);
    pack.add(beacon);
    group.add(pack);
    var tail = lamp();
    group.add(tail);
    var cord = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 1, 5), cordMat);
    cord.frustumCulled = false;
    group.add(cord);

    var out = 0, clock = 0, phase = 'ready', held = null;
    var dummy = new THREE.Object3D(), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    var palmL = rig.palmR.clone();
    palmL.x *= -1;

    function end(s) { var x = ax + dx * s, z = az + dz * s; return new THREE.Vector3(x, ground(x, z), z); }

    /* the links zigzag open from the pack and follow the road under them */
    function lay() {
      var reach = out * length, step = reach / n, fold = Math.acos(Math.min(1, step / LINK));
      for (var i = 0; i < n; i++) {
        var a = end(i * step), b = end((i + 1) * step);
        var slope = Math.atan2(b.y - a.y, Math.max(step, 0.02));
        dummy.position.copy(a).add(b).multiplyScalar(0.5);
        dummy.position.y += 0.004 + Math.sin(fold) * LINK * 0.5;
        dummy.rotation.set(0, Math.atan2(-dz, dx), slope + (i % 2 ? -fold : fold) * 0.8, 'YZX');
        dummy.scale.setScalar(out > 0.001 ? 1 : 0);
        dummy.updateMatrix();
        body.setMatrixAt(i, dummy.matrix);
        bars.setMatrixAt(i, dummy.matrix);
      }
      body.instanceMatrix.needsUpdate = bars.instanceMatrix.needsUpdate = true;
      tail.visible = out > 0.05;
      tail.position.copy(end(reach + 0.04));
      tail.position.y += 0.1;
    }

    function walkTo(goal, dt) {
      var gx = goal.x - at.x, gz = goal.z - at.z, d = Math.hypot(gx, gz);
      var step = Math.min(d, WALK * dt);
      if (d > 0.001) {
        at.x += gx / d * step;
        at.z += gz / d * step;
        turn(d > 0.15 ? Math.atan2(-gx, -gz) : facing, dt);
      }
      return d - step < 0.01;
    }
    function turn(want, dt) {
      var off = Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw));
      yaw += Math.max(-6 * dt, Math.min(6 * dt, off));
    }

    function go(next) { phase = next; clock = 0; }

    function update(dt) {
      dt = Math.min(0.05, Math.max(0, dt || 0));
      clock += dt;
      var down = false, hands = null;
      if (held) {
        rig.armL.quaternion.copy(held[0]); rig.elbowL.quaternion.copy(held[1]);
        rig.armR.quaternion.copy(held[2]); rig.elbowR.quaternion.copy(held[3]);
        held = null;
      }
      cover.restore();
      if (phase === 'walking') { if (walkTo(kneel, dt)) go('laying'); }
      else if (phase === 'laying') {
        turn(facing, dt);
        down = clock < 0.75 + run + 0.25;
        if (clock > 0.75) out = Math.max(out, 1 - Math.pow(1 - Math.min(1, (clock - 0.75) / run), 2));
        if (clock > 0.75 + run + 0.75) go('deployed');
      } else if (phase === 'pulling') {
        turn(facing, dt);
        down = clock < 0.6 + pull + 0.2;
        if (clock > 0.6) out = Math.min(out, 1 - Math.min(1, (clock - 0.6) / pull));
        if (clock > 0.6 + pull + 0.7) go('returning');
      } else if (phase === 'returning') { if (walkTo(home, dt)) go('recovered'); }

      gait.step(dt, at.x, ground(at.x, at.z), at.z, yaw);
      root.position.set(at.x, ground(at.x, at.z), at.z);
      root.rotation.y = yaw;
      cover.update(dt, down, 0);
      root.updateMatrixWorld(true);

      var carried = phase === 'ready' || phase === 'returning' || phase === 'recovered' ||
        phase === 'walking' || (phase === 'laying' && clock < 0.45) ||
        (phase === 'pulling' && clock > 0.6 + pull + 0.2);
      held = [rig.armL.quaternion.clone(), rig.elbowL.quaternion.clone(),
        rig.armR.quaternion.clone(), rig.elbowR.quaternion.clone()];
      var home0 = end(-0.1);
      /* both hands to the pack while kneeling, the right on the cord after */
      if (phase === 'laying' || phase === 'pulling') {
        var bend = phase === 'laying' ? Math.min(1, clock / 0.5) * Math.min(1, Math.max(0, (0.75 + run + 0.6 - clock) / 0.4))
          : Math.min(1, clock / 0.5) * Math.min(1, Math.max(0, (0.6 + pull + 0.6 - clock) / 0.4));
        var tug = phase === 'pulling' && clock > 0.6 && clock < 0.6 + pull ? Math.sin(clock * 11) * 0.09 : 0;
        hands = home0.clone();
        hands.y += 0.14;
        hands.x -= dx * (0.12 + tug);
        hands.z -= dz * (0.12 + tug);
        /* bent well over, so that the hands get down to the pack */
        if (cover.active) rig.spine.rotation.x -= 0.38 * bend;
        reach(rig.armL, rig.elbowL, palmL, hands, -1, bend, phase === 'pulling' ? tug : 0);
        reach(rig.armR, rig.elbowR, rig.palmR, hands, 1, bend, phase === 'pulling' ? -tug : 0);
        root.updateMatrixWorld(true);
      }
      /* holding the cord out in front, clear of the leg */
      if (phase === 'deployed') {
        rig.armR.rotation.x += 0.25;
        rig.elbowR.rotation.x += 0.6;
        root.updateMatrixWorld(true);
      }
      /* where the hand shows: the palm point lies beyond it on this figure */
      var fist = rig.elbowR.localToWorld(v.copy(rig.palmR).multiplyScalar(0.62)).clone();

      pack.visible = phase !== 'recovered';
      if (carried) {
        pack.position.copy(fist);
        pack.position.y -= 0.2;
        pack.rotation.set(0, yaw, 0);
      } else {
        pack.position.copy(home0);
        pack.rotation.set(0, Math.atan2(-dz, dx), 0);
      }
      cord.visible = !carried && out > 0.001;
      if (cord.visible) {
        var from = home0.clone();
        from.y += 0.1;
        var span = fist.clone().sub(from), l = span.length();
        cord.position.copy(from).addScaledVector(span, 0.5);
        cord.quaternion.setFromUnitVectors(up, span.normalize());
        cord.scale.set(1, l, 1);
      }
      lampMat.color.setHex(Math.floor(performance.now() / 260) % 2 ? 0xffc04a : 0xa85c00);
      beacon.children[1].visible = tail.children[1].visible = lampMat.color.r > 0.9;
      lay();
    }

    function reach(arm, elbow, palm, target, side, weight, along) {
      var to = target.clone();
      to.x += -dz * side * -0.09 + dx * along;
      to.z += dx * side * -0.09 + dz * along;
      rig.spine.updateWorldMatrix(true, false);
      RC.models.characters.reachGrip(arm, elbow, palm, rig.spine.worldToLocal(to), side, weight);
    }

    function line() {
      if (out < 0.05) return null;
      return { a: end(0), b: end(out * length), width: WIDTH, height: HEIGHT };
    }

    /* in the strip's own frame: s along it, t across it */
    function crosses(p, q) {
      if (out < 0.05) return false;
      var s0 = (p.x - ax) * dx + (p.z - az) * dz, t0 = (p.z - az) * dx - (p.x - ax) * dz;
      var s1 = (q.x - ax) * dx + (q.z - az) * dz, t1 = (q.z - az) * dx - (q.x - ax) * dz;
      var half = WIDTH / 2, u = 0, w = 1, d = t1 - t0;
      if (Math.abs(d) < 1e-6) { if (Math.abs(t0) > half) return false; }
      else {
        var e = (-half - t0) / d, f = (half - t0) / d;
        u = Math.max(0, Math.min(e, f));
        w = Math.min(1, Math.max(e, f));
        if (u > w) return false;
      }
      var lo = s0 + (s1 - s0) * u, hi = s0 + (s1 - s0) * w;
      return Math.max(lo, hi) >= 0 && Math.min(lo, hi) <= out * length;
    }

    var api = {
      group: group, officer: officer,
      get state() { return phase; },
      deploy: function () { if (phase === 'ready' || phase === 'recovered') go('walking'); },
      retrieve: function () {
        if (phase === 'deployed' || phase === 'laying') go('pulling');
        else if (phase === 'walking') go('returning');
      },
      update: update,
      line: line,
      crosses: crosses,
      dispose: function () {
        scene.remove(group);
        if (made) scene.remove(root);
        cord.geometry.dispose();
        body.dispose(); bars.dispose();
      }
    };
    update(0.001);
    return api;
  }

  return { create: create };
})();
