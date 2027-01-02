/* Real Car — the alignment kit: camber and toe of each axle, set up in the
 * workshop. What the angles do on the road is js/tyre-forces.js's. */
(function () {
  'use strict';

  var KIT = 'alignment-kit';

  function degrees(v) { return v.toFixed(1) + '\u00b0'; }
  function toe(v) {
    return Math.abs(v) < 0.05 ? degrees(0) : degrees(Math.abs(v)) + (v > 0 ? ' in' : ' out');
  }

  function setting(key, name, min, max, step, format) {
    return { key: key, name: name, needs: 'alignment', min: min, max: max, step: step,
      stock: 0, format: format };
  }

  /* a wheel leaning on its hub, upright until the kit is on */
  function render(level, id, gear, c) {
    var lean = level ? 5 : 0;
    var out = c.glow(32, 30, 24) + c.shadow(32, 22);
    for (var i = 0; i < 6; i++) {
      out += c.box(26 + lean * (1 - i / 3), 14 + i * 5, 12, 5, 4, c.M.iron, c.M.steel, c.M.plastic);
    }
    return out + c.bolts(32, 29, 5, 4);
  }

  /* how the workshop stands a wheel; side is -1 left, 1 right, z < 0 front */
  function stance(setup, wheel) {
    var axle = wheel.z < 0 ? 0 : 1, side = wheel.x < 0 ? -1 : 1;
    var rad = Math.PI / 180;
    return { lean: -setup.camber[axle] * side * rad, turn: setup.toe[axle] * side * rad };
  }

  /* a wheel that rolls on its own pivot gets a part to roll, so that the
     lean stays outside the spin and does not turn round with it */
  function ownSpin(w) {
    var spin = new THREE.Group();
    w.children.slice().forEach(function (c) { spin.add(c); });
    w.add(spin);
    w.rotation.reorder('YXZ');
    spin.rotation.x = w.rotation.x;
    w.rotation.x = 0;
    w.userData.spin = spin;
  }

  /* the camber as it shows on a car on the road; toe is too fine to see */
  function lean(mesh, camber) {
    (mesh.userData.wheels || []).forEach(function (w) {
      var z = stance({ camber: camber, toe: [0, 0] }, w.position).lean;
      /* a bent wheel (models/wheel-damage.js) leans on from this one */
      w.userData.camber = z;
      var shown = z + (w.userData.bent || 0);
      if (w.rotation.z === shown) return;
      if (shown && w.isObject3D && !w.userData.spin) ownSpin(w);
      w.rotation.order = 'YXZ';
      w.rotation.z = shown;
    });
  }
  /* the workshop stands the wheels at a setting he is trying: the road must
     not put the fitted one back over it */
  function previewing(mesh) {
    var st = RC.workshop && RC.workshop.state ? RC.workshop.state() : null;
    if (!st || !st.open || st.slot !== 'alignment') return false;
    /* his own sedan is a part of what the workshop visits */
    for (var node = mesh; node; node = node.parent) if (node === st.mesh) return true;
    return !st.mesh;
  }

  /* per frame for a car of his own: it stands on what is fitted to it */
  function show(mesh, carId) {
    if (mesh && carId && !previewing(mesh)) lean(mesh, RC.tuningChassis.forCar(carId).setup.camber);
  }

  RC.alignment = { lean: lean, show: show };

  RC.tuningParts.register({
    category: { id: 'alignment', name: 'Alignment', system: 'Chassis' },
    parts: [{ id: KIT, level: 1, name: 'Alignment kit', price: 350 }],
    settings: [
      setting('camberFront', 'Front camber', -4, 0, 0.5, degrees),
      setting('camberRear', 'Rear camber', -4, 0, 0.5, degrees),
      setting('toeFront', 'Front toe', -0.4, 0.4, 0.1, toe),
      setting('toeRear', 'Rear toe', -0.4, 0.4, 0.1, toe)
    ],
    rows: function (a, b, row) {
      function of(name, key, axle) {
        return row(name, '\u00b0', a.setup[key][axle], b.setup[key][axle], 0, 1);
      }
      return [of('Front camber', 'camber', 0), of('Rear camber', 'camber', 1),
        of('Front toe-in', 'toe', 0), of('Rear toe-in', 'toe', 1)];
    },
    art: {
      part: '<path d="M8 40h32M18 38l4-30h10l-4 30zM38 8v30" fill="none" ' +
        'stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>',
      render: render
    },
    /* from ahead and low, where camber and toe show */
    focus: { box: [0.2, 0.5, -0.5, 0.5, 0, 0.35], az: 8, el: 8, fov: 40 },
    cutaway: 'body',
    stance: stance
  });
})();
