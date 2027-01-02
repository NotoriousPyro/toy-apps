/* Real Car — what the workshop camera looks at for the chosen work, measured
 * on the car itself. Metres from the car's middle: forward to its nose, side
 * towards the camera's side, up from the floor.
 *
 * RC.workshopFocus.of(mesh, state, frame) -> {
 *   min, max   [forward, side, up] of the box to fit into the picture
 *   az, el     degrees: 0 looks at the nose, 90 from the side, 180 at the tail
 *   fov }      degrees
 * frame(node) gives a node's place in the same metres. */
window.RC = window.RC || {};
RC.workshopFocus = (function () {
  'use strict';

  var STOCK = { x: 1.8, z: 4.5, height: 1.45 };
  /* a tuning slot or a system, by what has to be seen for it */
  var PLACE = { intake: 'engine', filter: 'engine', manifold: 'engine', ecu: 'engine',
    cams: 'engine', pistons: 'engine', balancing: 'engine', Engine: 'engine',
    exhaust: 'exhaust', turbo: 'turbo', stage: 'turbo', intercooler: 'turbo', Turbo: 'turbo',
    tyres: 'tyres', wheels: 'tyres', Chassis: 'tyres', suspension: 'suspension',
    transmission: 'transmission', gearbox: 'transmission', paint: 'body', body: 'body' };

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

  function view(box, az, el, fov) {
    return { min: box.min, max: box.max, az: az, el: el, fov: fov };
  }

  function of(mesh, state, frame) {
    var size = mesh.userData && mesh.userData.size || STOCK;
    var W = size.x, L = size.z, H = size.height || STOCK.height;
    var what = state && (PLACE[state.slot] || PLACE[state.system]);
    function box(f0, f1, s0, s1, u0, u1) {
      return { min: [f0 * L, s0 * W, u0 * H], max: [f1 * L, s1 * W, u1 * H] };
    }
    if (what === 'engine') return view(box(0.18, 0.5, -0.5, 0.5, 0.4, 0.72), 28, 34, 40);
    if (what === 'turbo') return view(box(0.22, 0.48, -0.15, 0.5, 0.38, 0.68), 55, 38, 38);
    if (what === 'transmission') return view(box(-0.08, 0.24, -0.3, 0.5, 0, 0.35), 88, 5, 40);
    if (what === 'body') return view(box(-0.5, 0.5, -0.5, 0.5, 0, 1), 64, 12, 42);
    if (what === 'exhaust') {
      var pipes = find(mesh, function (n) { return n.name === 'exhaust-outlet'; }).map(frame);
      return view(pipes.length ? around(pipes, 0.4) : box(-0.52, -0.4, -0.4, 0.4, 0.05, 0.4),
        156, 7, 40);
    }
    if (what === 'tyres' || what === 'suspension') {
      /* the front wheel on the camera's side */
      var wheel = null, at = null;
      find(mesh, function (n) { return n.userData && n.userData.spin && n.userData.radius; })
        .forEach(function (n) {
          var p = frame(n);
          if (!at || p[0] + p[1] > at[0] + at[1]) { wheel = n; at = p; }
        });
      var r = wheel ? wheel.userData.radius : 0.33;
      if (!at) at = [0.31 * L, 0.45 * W, r];
      return what === 'tyres' ? view(around([at], r * 1.15), 74, 6, 38) :
        view(around([at], r * 1.9), 52, 3, 38);
    }
    /* driving in: the near corner, both lamps, the roofline and a whole wheel */
    return view(box(-0.42, 0.5, -0.5, 0.5, 0, 1), 38, 9, 42);
  }

  return { of: of };
})();
