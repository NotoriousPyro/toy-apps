/* The emergency tent put up outside a hospital that has come down: patients
 * are taken in here instead. It stands on the forecourt, or nearer the street
 * where rubble lies. */
RC.triageTent = (function () {
  'use strict';
  var WIDE = 5, DEEP = 4, EAVE = 2.2, RIDGE = 3.2;
  /* where its middle may stand: [along the front, out from the entrance],
     past the canopy and what a falling front scatters */
  var PLACES = [[-8, 12], [8, 12], [-17, 12], [17, 12], [-8, 17], [8, 17]];
  var mesh = null, at = null;

  /* neither on the tent nor on the way up to it */
  function free(door, i, boxes) {
    var x = door.x + PLACES[i][0], z = door.z + PLACES[i][1];
    return !boxes.some(function (b) {
      return Math.abs(b.x - x) < b.hx + WIDE / 2 + 0.8 &&
        b.z + b.hz > z - DEEP / 2 - 0.5 && b.z - b.hz < z + DEEP / 2 + 9;
    });
  }

  /* the first place that is free */
  function choose(door, boxes) {
    for (var i = 0; i < PLACES.length; i++) {
      if (free(door, i, boxes)) return i;
    }
    return PLACES.length - 1;
  }

  /* what stands about, and the player's own car: none may end up inside */
  function vehicles(door) {
    var car = RC.car.state.pos;
    /* the small solids: vehicles, parked or moving, and street furniture */
    return RC.car.solidsNear(door.x, door.z + 15, 26).filter(function (o) { return o.hx < 3.5 && o.hz < 3.5; })
      .map(function (o) {
        var c = Math.abs(o.cos), s = Math.abs(o.sin);
        return { x: o.x, z: o.z, hx: c * o.hx + s * o.hz, hz: s * o.hx + c * o.hz };
      }).concat({ x: car.x, z: car.z, hx: 2, hz: 2 });
  }

  function canvasSheet(w, h, material, x, y, z) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.06), material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    return m;
  }

  function build() {
    var g = new THREE.Group();
    g.name = 'triage-tent';
    function paint(color, rough) { return new THREE.MeshStandardMaterial({ color: color, roughness: rough || 0.9 }); }
    var cloth = paint(0xe9e8e1), red = paint(0xb3202a), steel = paint(0x8f979b, 0.5), green = paint(0x2f6b62);
    function add(w, h, d, material, x, y, z) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      return m;
    }
    var half = WIDE / 2, back = -DEEP / 2, front = DEEP / 2;
    add(WIDE, 0.04, DEEP, paint(0x4d5457), 0, 0.02, 0);
    g.add(canvasSheet(WIDE, EAVE, cloth, 0, EAVE / 2, back));
    [-1, 1].forEach(function (s) {
      add(0.06, EAVE, DEEP, cloth, s * half, EAVE / 2, 0);
      /* the flaps tied back at the open front */
      add(0.5, EAVE, 0.1, cloth, s * (half - 0.25), EAVE / 2, front);
      [back, front].forEach(function (z) { add(0.08, EAVE, 0.08, steel, s * half, EAVE / 2, z); });
      var slope = Math.atan2(RIDGE - EAVE, half);
      var roof = add(Math.hypot(half, RIDGE - EAVE) + 0.15, 0.06, DEEP + 0.3, cloth,
        s * half / 2, (EAVE + RIDGE) / 2, 0);
      roof.rotation.z = -s * slope;
      /* a cross on each side of the roof, for those looking down */
      [[1.1, 0.34], [0.34, 1.1]].forEach(function (size) {
        var bar = add(size[0], 0.02, size[1], red, s * half / 2, (EAVE + RIDGE) / 2 + 0.05, 0);
        bar.rotation.z = -s * slope;
      });
    });
    var gable = new THREE.Shape();
    gable.moveTo(-half, 0);
    gable.lineTo(half, 0);
    gable.lineTo(0, RIDGE - EAVE);
    [back, front].forEach(function (z) {
      var m = new THREE.Mesh(new THREE.ShapeGeometry(gable), cloth.clone());
      m.material.side = THREE.DoubleSide;
      m.position.set(0, EAVE, z);
      g.add(m);
    });
    add(0.52, 0.16, 0.02, red, 0, EAVE + 0.4, front + 0.03);
    add(0.16, 0.52, 0.02, red, 0, EAVE + 0.4, front + 0.03);
    add(WIDE, 0.12, 0.08, red, 0, EAVE - 0.02, front);
    /* inside: a treatment couch, a drip stand, a cabinet and a lamp */
    add(0.75, 0.12, 1.9, green, -1.4, 0.72, -0.6);
    add(0.7, 0.1, 0.4, cloth, -1.4, 0.83, -1.35);
    [-1.7, -1.1].forEach(function (x) { [-1.45, 0.25].forEach(function (z) { add(0.05, 0.66, 0.05, steel, x, 0.33, z); }); });
    add(0.04, 1.8, 0.04, steel, -2.05, 0.9, -1.3);
    add(0.16, 0.26, 0.05, paint(0xbcd8e0, 0.3), -2.05, 1.62, -1.3);
    add(0.9, 1.1, 0.5, paint(0xd5d9da), 1.6, 0.55, -1.6);
    add(0.5, 0.05, 0.25, new THREE.MeshBasicMaterial({ color: 0xfff6dd }), 0, RIDGE - 0.16, 0);
    return g;
  }

  /* asked every frame, so it is looked for only when it is not there */
  var found = null;
  function hospital() {
    if (found && found.parent && found.parent.parent === RC.core.scene) return found;
    var world = RC.core.scene.getObjectByName('world');
    return (found = world && world.getObjectByName('hospital'));
  }

  function fallen() {
    var building = hospital();
    var damage = RC.buildingDamage;
    return building && damage && damage.fallen(building) && entranceDown(building) ? building : null;
  }

  /* the front of reception, the way in; a wing coming down leaves it open */
  function entranceDown(building) {
    var p = building.position, front = p.z + building.userData.size.z / 2;
    return [-6, 0, 6].some(function (x) { return RC.buildingDamage.fallenAt(building, p.x + x, front - 1); });
  }

  /* what has come down, in the world; the hospital stands unturned */
  function rubble(building) {
    return (RC.buildingDamage.footprint(building) || []).map(function (b) {
      return { x: building.position.x + b.x, z: building.position.z + b.z, hx: b.hx, hz: b.hz };
    });
  }

  function remove() {
    if (!mesh) return;
    RC.car.removeDynamicStatic(mesh);
    mesh.parent.remove(mesh);
    mesh = at = null;
  }

  /* Puts the tent up, moves it off fresh rubble or takes it down again.
     `door` is the hospital's entrance; `hold` keeps it where patients are
     being carried in. Returns the tent's open front, or null. */
  function update(door, hold) {
    var building = fallen();
    if (!building) { remove(); return null; }
    if (mesh && hold) return at;
    var lies = rubble(building);
    /* once up, only fresh rubble moves it: not a car that pulls up */
    if (mesh && free(door, at.place, lies)) return at;
    remove();
    var i = choose(door, lies.concat(vehicles(door)));
    mesh = build();
    mesh.position.set(door.x + PLACES[i][0], RC.car.groundHeight(door.x + PLACES[i][0], door.z + PLACES[i][1]),
      door.z + PLACES[i][1]);
    mesh.userData.size = { x: WIDE, z: DEEP, height: RIDGE };
    RC.core.scene.add(mesh);
    RC.car.addDynamicStatic(mesh);
    at = { x: mesh.position.x, z: mesh.position.z + DEEP / 2, place: i, half: WIDE / 2 };
    return at;
  }

  return {
    choose: choose,
    update: update,
    get door() { return at; }
  };
})();
