/* Real Car — what the workshop camera looks at for the chosen work, measured
 * on the car itself. Metres from the car's middle: forward to its nose, side
 * towards the camera's side, up from the floor.
 *
 * RC.workshopFocus.of(mesh, state, frame) -> {
 *   min, max   [forward, side, up] of the box to fit into the picture
 *   az, el     degrees: 0 looks at the nose, 90 from the side, 180 at the tail
 *   fov }      degrees
 *   inside     true when the local cutaway lets the camera between the panels
 * frame(node, worldPoint) gives a node centre or world point in the same metres.
 * RC.workshopFocus.part(points, face) -> the same view, of one part: points
 *   round it and the way its visible side looks, [forward, side, up]. */
window.RC = window.RC || {};
RC.workshopFocus = (function () {
  'use strict';

  var STOCK = { x: 1.8, z: 4.5, height: 1.45 };
  /* a tuning slot or a system, by what has to be seen for it */
  var PLACE = { intake: 'engine', filter: 'engine', manifold: 'engine', ecu: 'engine',
    cams: 'engine', pistons: 'engine', balancing: 'engine', Engine: 'engine',
    exhaust: 'exhaust', turbo: 'turbo', stage: 'turbo', intercooler: 'turbo', Turbo: 'turbo',
    radiator: 'cooling', oilcooler: 'cooling',
    tyres: 'tyres', wheels: 'tyres', Chassis: 'tyres', suspension: 'suspension',
    pads: 'brakes', brakes: 'brakes',
    transmission: 'transmission', flywheel: 'bellhousing',
    clutch: 'bellhousing', differential: 'differential', gearbox: 'transmission', paint: 'body', body: 'body' };

  function find(mesh, test) {
    var out = [];
    if (mesh.traverse) mesh.traverse(function (n) { if (test(n)) out.push(n); });
    return out;
  }

  function around(points, pad) {
    var min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    points.forEach(function (p) {
      for (var i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], p[i] - pad);
        max[i] = Math.max(max[i], p[i] + pad);
      }
    });
    return { min: min, max: max };
  }

  function view(box, az, el, fov, inside) {
    return { min: box.min, max: box.max, az: az, el: el, fov: fov, inside: !!inside };
  }

  /* Measure world-box corners through the same car frame as a node centre.
     The padding keeps the mounts around a small part in the picture. */
  function measure(nodes, frame, pad) {
    var points = [];
    nodes.forEach(function (node) {
      var box = new THREE.Box3().setFromObject(node);
      if (box.isEmpty()) return;
      for (var i = 0; i < 8; i++) {
        var at = new THREE.Vector3(i & 1 ? box.max.x : box.min.x,
          i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
        points.push(frame(node, at));
      }
    });
    return points.length ? around(points, pad) : null;
  }

  /* a part's visible side, seen three-quarters: one that looks up from over
     the wing, one that looks ahead from low in front of the nose. From above
     it stays under the slope of the raised bonnet */
  var ABOVE = { az: 30, el: 40 }, AHEAD = { az: 25, el: 8 };
  var BESIDE = 0.04;       /* m round the part, for what it is mounted among */
  /* from in front a part smaller than this keeps as much in view each way, m: closer,
     and the camera is in the bumper with nothing to place it by */
  var SEEN = 0.55;

  function part(points, face) {
    var from = face[2] > Math.abs(face[0]) ? ABOVE : AHEAD;
    /* from in front it is looked at past where the nose skin was */
    var box = around(points, BESIDE);
    var small = box.max.every(function (high, k) { return high - box.min[k] < SEEN; });
    if (from === AHEAD && small) {
      box.min.forEach(function (low, k) {
        var short = Math.max(0, SEEN - (box.max[k] - low)) / 2;
        box.min[k] -= short;
        box.max[k] += short;
      });
    }
    return view(box, from.az, from.el, 40, from === AHEAD);
  }

  function of(mesh, state, frame) {
    var size = mesh.userData && mesh.userData.size || STOCK;
    var W = size.x, L = size.z, H = size.height || STOCK.height;
    var what = state && (PLACE[state.slot] || PLACE[state.system]);
    function box(f0, f1, s0, s1, u0, u1) {
      return { min: [f0 * L, s0 * W, u0 * H], max: [f1 * L, s1 * W, u1 * H] };
    }
    /* a part family says for itself where to look */
    var family = state && RC.tuningParts && RC.tuningParts.family(state.slot);
    var f = family && family.focus;
    /* or by what is picked, for a family whose parts sit in different places */
    if (typeof f === 'function') f = f(state.proposed || {});
    if (f) return view(box.apply(null, f.box), f.az, f.el, f.fov, true);
    if (what === 'engine') return view(box(0.18, 0.5, -0.5, 0.5, 0.4, 0.72), 28, 34, 40);
    if (what === 'turbo') return view(box(0.22, 0.48, -0.15, 0.5, 0.38, 0.68), 55, 38, 38);
    /* the coolers in the nose pocket, faced from low in front of the nose */
    if (what === 'cooling') return view(box(0.34, 0.5, -0.28, 0.28, 0.12, 0.42), 25, 8, 40, true);
    if (what === 'transmission') {
      var housings = find(mesh, function (n) { return n.name === 'workshop-gearbox'; });
      var gearBox = measure(housings, frame, 0.16);
      return gearBox ? view(gearBox, 88, 8, 38, true) :
        view(box(-0.08, 0.24, -0.3, 0.5, 0, 0.35), 88, 5, 40, true);
    }
    if (what === 'bellhousing') {
      var bells = measure(find(mesh, function (n) { return n.name === 'workshop-bellhousing'; }),
        frame, 0.1);
      /* a little ahead of the side, to see the faces of the discs */
      return view(bells || box(-0.02, 0.18, -0.2, 0.3, 0, 0.35), 70, 8, 34, true);
    }
    if (what === 'differential') {
      var units = measure(find(mesh, function (n) { return n.name === 'workshop-differential'; }),
        frame, 0);
      /* from behind the axle's near end: into the carrier, past the plates */
      return view(units || box(-0.36, -0.24, -0.15, 0.15, 0.1, 0.25), 148, 12, 32, true);
    }
    if (what === 'body') return view(box(-0.5, 0.5, -0.5, 0.5, 0, 1), 64, 12, 42);
    if (what === 'exhaust') {
      var pipes = find(mesh, function (n) { return n.name === 'exhaust-outlet'; })
        .map(function (n) { return frame(n); });
      return view(pipes.length ? around(pipes, 0.4) : box(-0.52, -0.4, -0.4, 0.4, 0.05, 0.4),
        156, 7, 40);
    }
    if (what === 'tyres' || what === 'suspension' || what === 'brakes') {
      if (what === 'suspension') {
        /* the front spring on the camera's side, with its hub and arch */
        var chosen = null, springAt = null;
        find(mesh, function (n) { return n.name === 'workshop-spring'; }).forEach(function (n) {
          var p = frame(n);
          if (!springAt || p[0] + p[1] > springAt[0] + springAt[1]) { chosen = n; springAt = p; }
        });
        var springBox = chosen && measure([chosen], frame, 0.02);
        if (springBox) return view(springBox, 52, 8, 32, true);
      }
      /* the front wheel on the camera's side */
      var wheel = null, at = null;
      find(mesh, function (n) { return n.userData && n.userData.radius &&
        (n.userData.spin || n.userData.front !== undefined); })
        .forEach(function (n) {
          var p = frame(n);
          if (!at || p[0] + p[1] > at[0] + at[1]) { wheel = n; at = p; }
        });
      var r = wheel ? wheel.userData.radius : 0.33;
      if (!at) at = [0.31 * L, 0.45 * W, r];
      if (what === 'brakes') return view(around([at], r * 1.0), 82, 5, 34);
      return what === 'tyres' ? view(around([at], r * 1.15), 74, 6, 38) :
        view(around([at], r * 1.9), 52, 3, 38, true);
    }
    /* driving in: mostly the nose, from just off it, with the near wheel and a
       little of the side; the tail may pass behind a panel */
    return view(box(-0.05, 0.5, -0.5, 0.5, 0, 1), 27, 13, 40);
  }

  return { of: of, part: part };
})();
