/* Real Car — js/models/fitted-cabin.js: the cockpit of models/cockpit.js
 * fitted into the starter car's own body, so that it is the same car from
 * outside, through an open door and from the seat behind its wheel.
 *
 * RC.fittedCabin = { fit(model), of(model), view(cabin, on), anchors }
 * fit      build the set into a packed player sedan (models/sedan-parts.js):
 *          -> { group, wheel, gauges(speed, rpm, odometer), driver, pose }
 * view     on: the driver's own eyes are in it (hands and legs, no head)
 * anchors  points in the car model's metres (-Z ahead): seat, eye, rim,
 *          pedals, doorLeft, doorRight */
window.RC = window.RC || {};
RC.fittedCabin = (function () {
  'use strict';

  /* where cockpit coordinates lie in the model: its floor on the car's floor,
     narrowed to fit between its doors */
  var SCALE = 0.86, AT = { x: -0.06, y: -0.72, z: -0.08 };
  var cabins = new WeakMap(), cloth = null, trim = null;
  var SLEEVE = 0.006;      /* the post's trim stands this far clear of its paint */

  function place(x, y, z) { return { x: x * SCALE + AT.x, y: y + AT.y, z: z + AT.z }; }

  var anchors = {
    seat: place(-0.28, 0.5, 0.18), eye: place(-0.28, 1.2, 0), rim: place(-0.28, 0.905, -0.52),
    pedals: place(-0.28, 0.12, -0.9), doorLeft: { x: -0.78, y: -0.1, z: -0.2 },
    doorRight: { x: 0.78, y: -0.1, z: -0.2 }
  };

  /* Trim on the inside of every painted panel: the back of the car's own
     skin, so pillars, roof and door frames meet the glass exactly. It goes
     with a door that opens and follows a dent. */
  function line(model) {
    if (!cloth) cloth = new THREE.MeshLambertMaterial({ color: 0x34363d, emissive: 0x101114, side: THREE.BackSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });   /* over a two-faced paint */
    var skins = [];
    model.traverse(function (o) { if (o.isMesh && /body-paint$/.test(o.name)) skins.push(o); });
    skins.forEach(function (skin) {
      var lining = new THREE.Mesh(skin.geometry, cloth);
      lining.name = 'cabin-lining';
      lining.raycast = function () {};
      lining.onBeforeRender = function () {
        if (this.geometry !== this.parent.geometry) this.geometry = this.parent.geometry;
      };
      skin.add(lining);
    });
  }

  /* A round post has no back face for the lining to show on, so each
     windscreen post gets a sleeve, worn only from inside: painted outside.
     It belongs to its door and goes where that goes. */
  function sleeves(model) {
    var post = RC.models.sedan && RC.models.sedan.windscreenPost;
    if (!post) return [];
    if (!trim) trim = new THREE.MeshLambertMaterial({ color: 0x34363d, emissive: 0x101114 });
    return [['doorLeft', -1], ['doorRight', 1]].map(function (side) {
      var ends = post.ends.map(function (p) { return new THREE.Vector3(side[1] * p[0], p[1], p[2]); });
      var along = ends[1].clone().sub(ends[0]);
      var sleeve = new THREE.Mesh(new THREE.CylinderGeometry(post.radius + SLEEVE, post.radius + SLEEVE,
        along.length(), 12), trim);
      sleeve.name = 'cabin-post';
      sleeve.raycast = function () {};
      sleeve.position.copy(ends[0]).addScaledVector(along, 0.5);
      sleeve.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize());
      var door = model.getObjectByName(side[0]);
      if (door) sleeve.position.sub(door.position);
      (door || model).add(sleeve);
      return sleeve;
    });
  }

  function fit(model) {
    if (cabins.has(model)) return cabins.get(model);
    var c = RC.models && RC.models.cockpit;
    if (!c) return null;
    var group = new THREE.Group();
    group.name = 'car-interior';          /* the wheel takes hands in this one */
    var dash = c.dashboard(), wheel = c.wheel(), seat = c.seat(), passenger = c.seat();
    var roof = c.frame(true);
    group.add(dash, wheel, seat, passenger, roof);
    /* the mirror inside this raked windscreen, which meets its roof further back */
    roof.position.set(0, -0.11, 0.3);
    group.name = 'fitted-cabin';
    passenger.position.x = 0.76;
    var driver = c.driver && c.driver();
    if (driver) group.add(driver);
    group.scale.x = SCALE;
    group.position.set(AT.x, AT.y, AT.z);
    /* nothing here stops a bullet or takes a dent: the skin round it does */
    group.traverse(function (o) { if (o.isMesh) o.raycast = function () {}; });
    model.add(group);
    /* the plain seats and dash it takes the place of */
    var plain = model.getObjectByName('front-furniture');
    if (plain) plain.visible = false;
    line(model);
    var cabin = { group: group, sleeves: sleeves(model), wheel: wheel.userData.wheel || null,
      gauges: dash.userData.updateGauges || null, driver: driver || null,
      pose: driver && driver.userData.update || null,
      hands: group.getObjectByName('driver-hands') || null };
    cabins.set(model, cabin);
    view(cabin, false);
    return cabin;
  }

  function view(cabin, on) {
    if (cabin.driver) cabin.driver.visible = on;
    if (cabin.hands) cabin.hands.visible = on;
    cabin.sleeves.forEach(function (sleeve) { sleeve.visible = on; });
  }

  return { fit: fit, view: view, anchors: anchors, of: function (model) { return cabins.get(model) || null; } };
})();
