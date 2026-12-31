/* Two paramedics who work the ambulance cot (models/patient-stretcher.js).
 *
 *   var cot = RC.models.patientStretcher.create(n);
 *   var crew = RC.models.ambulanceCrew.create(cot);
 *   scene.add(cot.root, crew.root);
 *
 * Drive the cot through the crew, and call update every frame:
 *   crew.transfer(t)     they lift the board from the road onto the cot
 *   crew.wheelTo(x, z)   they roll the cot there, head end first; true once
 *                        it has arrived (call it each frame, before update)
 *   crew.dock(ambulance) as cot.dock: stands the cot behind the ambulance
 *   crew.load(t)         one pushes it in, the other stands by
 *   crew.handover(t)     at the hospital: load backwards; then wheelTo the door
 *   crew.update(dt)
 *   crew.dispose()       takes the crew away (the cot is the caller's)
 *
 * They walk to their places with the planted feet of gait.js, so a pose is
 * reached a moment after it is asked for; crew.ready says both are in place.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.ambulanceCrew = (function () {
  'use strict';

  var PACE = 1.3;        /* m/s to their places */
  var ROLL = 1.1;        /* m/s with the cot */
  var LOOK = { coat: 0xd9e021, trousers: 0x1d2a44 };
  var ARMS = [['armL', 'elbowL', -1], ['armR', 'elbowR', 1]];

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function wrap(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

  function person(n) {
    var figure = RC.models.characters.pedestrian(n);
    RC.pedestrians.dress(figure, LOOK);
    var rig = RC.pedestrians.rigWalker(figure);
    var m = { figure: figure, rig: rig, walk: rig && RC.gait.make(rig, figure),
      yaw: 0, crouch: 0, reach: 0, hands: null, placed: false, there: false };
    if (rig) {
      /* as they hang at rest, from the shoulder and from the elbow */
      m.arms = ARMS.map(function (a) {
        var upper = rig[a[1]].position.clone();
        var palm = rig.palmR.clone();
        palm.x *= a[2];
        return { shoulder: rig[a[0]], elbow: rig[a[1]], side: a[2], upper: upper, fore: palm.sub(upper) };
      });
    }
    return m;
  }

  /* Two bones from the shoulder to a place in the world, elbow out and back. */
  function reach(m, arm, target, k) {
    var parent = arm.shoulder.parent;
    parent.updateWorldMatrix(true, false);
    var to = parent.worldToLocal(target.clone()).sub(arm.shoulder.position);
    var a = arm.upper.length(), b = arm.fore.length();
    var d = clamp(to.length(), Math.abs(a - b) + 0.01, (a + b) * 0.999);
    to.setLength(d);
    var along = to.clone().normalize();
    var pole = new THREE.Vector3(arm.side * 0.6, -0.2, 1);
    pole.addScaledVector(along, -pole.dot(along)).normalize();
    var x = (a * a - b * b + d * d) / (2 * d);
    var elbow = along.clone().multiplyScalar(x).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - x * x)));
    var q = new THREE.Quaternion().setFromUnitVectors(arm.upper.clone().normalize(), elbow.clone().normalize());
    var fore = to.sub(elbow).normalize().applyQuaternion(q.clone().invert());
    var bend = new THREE.Quaternion().setFromUnitVectors(arm.fore.clone().normalize(), fore);
    arm.shoulder.quaternion.slerp(q, k);
    arm.elbow.quaternion.slerp(bend, k);
  }

  var KNEE = 1.35, LEAN = 1.2;     /* rad at a full crouch */

  /* How deep to go so that the arms, hanging nearly straight, get down to
     hands this far above the ground. */
  function depthFor(m, y) {
    var r = m.rig;
    var leg = Math.abs(r.kneeL.position.y) + Math.abs(r.footL.position.y);
    var trunk = m.arms[0].shoulder.position.y;
    var hips = (leg + 0.08) * m.scale;      /* above the soles */
    var arm = (m.arms[0].upper.length() + m.arms[0].fore.length()) * m.scale;
    var lo = 0, hi = 1;
    for (var i = 0; i < 12; i++) {
      var k = (lo + hi) / 2;
      var shoulder = hips - leg * m.scale * (1 - Math.cos(KNEE * k)) + trunk * m.scale * Math.cos(LEAN * k);
      if (shoulder > y + arm * 0.9) lo = k; else hi = k;
    }
    return hi;
  }

  /* Knees forward, seat down and back bent, the soles where the walk has them. */
  function stoop(m, k) {
    if (k < 0.001) return;
    var r = m.rig, knee = KNEE * k;
    var leg = Math.abs(r.kneeL.position.y) + Math.abs(r.footL.position.y);
    var drop = leg * (1 - Math.cos(knee));
    r.spine.position.y -= drop;
    r.spine.rotation.x -= LEAN * k;
    [['legL', 'kneeL', 'footL'], ['legR', 'kneeR', 'footR']].forEach(function (n) {
      r[n[0]].position.y -= drop;
      r[n[0]].rotation.x += knee;
      r[n[1]].rotation.x -= 2 * knee;
      r[n[2]].rotation.x += knee;
    });
  }

  /* escort: for the story arrival, one at each end with both hands on the
     handles, facing along the cot and staying put to it as it turns. */
  function create(cot, escort) {
    var root = new THREE.Group();
    root.name = 'ambulance-crew';
    var lead = person(0), push = person(1);
    var crew = [lead, push];
    crew.forEach(function (m) {
      root.add(m.figure);
      if (!m.walk) return;
      m.figure.updateMatrixWorld(true);
      m.scale = m.rig.spine.parent.getWorldScale(new THREE.Vector3()).y;
    });
    var mode = 'lift';

    /* a place in the cot's own frame, in the world */
    function at(x, y, z) {
      cot.root.updateMatrixWorld(true);
      return cot.root.localToWorld(new THREE.Vector3(x, y, z));
    }

    /* where each should stand, which way to face and what to hold */
    function plan() {
      var w = cot.where(), head = cot.root.rotation.y;
      if (mode === 'lift') {
        return [-1, 1].map(function (end, i) {
          var m = crew[i], low = m.walk ? depthFor(m, w.under + 0.03) : 0;
          /* bent low he stands further off: the knees stay clear of the board */
          return { x: w.board, z: end * (1.16 + 0.36 * low), yaw: head + (end < 0 ? Math.PI : 0), crouch: low,
            hands: [-end * 0.19, end * 0.19].map(function (x) { return [w.board + x, w.under + 0.03, end * 0.9]; }) };
        });
      }
      var y = w.frame + 0.02, z = w.travel;
      var foot = Math.max(1.3 + z, w.bumper + 0.55);
      var holds = w.shown && foot - (0.98 + z) < 0.55;
      var rear = { x: 0, z: foot, yaw: head, crouch: 0,
        hands: holds ? [[-0.24, y, 0.96 + z], [0.24, y, 0.96 + z]] : null };
      if (escort && mode === 'roll') {
        /* the one at the head walks backwards and faces the patient */
        return [{ x: 0, z: -foot, yaw: head + Math.PI, crouch: 0,
          hands: [[0.24, y, -0.96 + z], [-0.24, y, -0.96 + z]] }, rear];
      }
      var rail = mode === 'load' ? [-0.31, y + 0.16, clamp(-0.5 + z, -0.5, 0.3)] : [-0.31, y + 0.16, -0.45];
      return [
        /* beside the front half, a hand on the rail while it is there */
        { x: -0.62, z: -0.55, yaw: head - (mode === 'load' ? Math.PI / 2 : 0), crouch: 0,
          hands: mode === 'load' && (z < -0.6 || !w.shown) ? null : [null, rail] },
        rear
      ];
    }

    function update(dt) {
      if (!(dt > 0)) return;
      var want = plan();
      /* the one turning to the side looks across the cot */
      if (mode === 'load') want[0].yaw = cot.root.rotation.y - Math.PI / 2;
      crew.forEach(function (m, i) {
        var w = want[i], p = m.figure.position;
        var goal = at(w.x, 0, w.z);
        var held = escort && mode === 'roll';
        if (held) m.reach = 1;
        if (!m.placed || held) {
          p.copy(goal);
          m.yaw = w.yaw;
          m.placed = true;
        }
        /* round the end of the cot, not through it */
        cot.root.updateMatrixWorld(true);
        var now = cot.root.worldToLocal(p.clone());
        if (mode !== 'lift' && !held && i === 0 && now.x > -0.5 && Math.abs(now.z) > 0.9) goal = at(-0.66, 0, now.z);
        var dx = goal.x - p.x, dz = goal.z - p.z, far = Math.hypot(dx, dz);
        var step = Math.min(far, (mode === 'lift' ? PACE : PACE * 1.2) * dt);
        if (far > 1e-4) {
          p.x += dx / far * step;
          p.z += dz / far * step;
        }
        m.there = far < 0.12;
        p.y = RC.car && RC.car.groundHeight ? RC.car.groundHeight(p.x, p.z) : 0;
        /* faces the way he goes while there is far to go */
        var face = far > 0.5 ? Math.atan2(-dx, -dz) : w.yaw;
        m.yaw += clamp(wrap(face - m.yaw), -5 * dt, 5 * dt);
        m.figure.rotation.y = m.yaw;
        if (!m.walk) return;
        m.walk.step(dt, p.x, p.y, p.z, m.yaw);
        var k = 1 - Math.exp(-8 * dt);
        m.crouch += ((m.there ? w.crouch : 0) - m.crouch) * k;
        m.reach += ((w.hands && far < 0.35 ? 1 : 0) - m.reach) * k;
        if (w.hands) m.hands = w.hands;
        stoop(m, m.crouch);
        m.figure.updateMatrixWorld(true);
        if (m.hands && m.reach > 0.01) {
          m.arms.forEach(function (arm, side) {
            var h = m.hands[side];
            if (h) reach(m, arm, at(h[0], h[1], h[2]), m.reach);
          });
        }
      });
    }

    var moved = 0;
    function wheelTo(x, z, dt) {
      mode = 'roll';
      var p = cot.root.position, dx = x - p.x, dz = z - p.z, far = Math.hypot(dx, dz);
      if (far < 0.02) return true;
      /* they take hold first */
      if (!escort && !crew[0].there || !crew[1].there) return false;
      var now = performance.now();
      var step = dt !== undefined ? dt : Math.min(0.05, (now - moved) / 1000);
      moved = now;
      var turn = wrap(Math.atan2(-dx, -dz) - cot.root.rotation.y);
      cot.root.rotation.y += clamp(turn, -1.4 * step, 1.4 * step);
      var go = Math.min(far, ROLL * step * Math.max(0, Math.cos(turn)));
      p.x += dx / far * go;
      p.z += dz / far * go;
      /* up and down kerbs, as the crew does */
      if (RC.car && RC.car.groundHeight) {
        p.y += clamp(RC.car.groundHeight(p.x, p.z) - p.y, -0.6 * step, 0.6 * step);
      }
      return false;
    }

    function transfer(t) { mode = 'lift'; cot.transfer(t); }
    function dock(ambulance) { mode = 'load'; cot.dock(ambulance); }
    function load(t) { mode = 'load'; cot.load(t); }

    function dispose() {
      if (root.parent) root.parent.remove(root);
      crew.forEach(function (m) {
        m.figure.traverse(function (o) {
          if (!o.isMesh) return;
          o.geometry.dispose();
          [].concat(o.material).forEach(function (mat) { mat.dispose(); });
        });
      });
    }

    return {
      root: root,
      update: update,
      transfer: transfer,
      wheelTo: wheelTo,
      dock: dock,
      load: load,
      handover: function (t) { load(1 - clamp(t, 0, 1)); },
      dispose: dispose,
      get ready() { return crew[0].there && crew[1].there; }
    };
  }

  return { create: create };
})();
