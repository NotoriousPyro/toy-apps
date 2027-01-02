/* Real Car — the rest of the driver in the seat, below his eye: upper arms
 * from the sleeves to the shoulders, trunk, legs and shoes, and the two
 * pedals of an automatic. As in a real one the right foot works both and
 * the left one rests.
 *
*   var driver = RC.models.cockpitDriver(shirtMaterial, floor, outfit);
 *                              interior coordinates; floor: how far his
 *                              footwell is raised; feet and pedals are as
 *                              much further ahead, so that his knees stay
 *                              under his arms
 *   driver.userData.update(dt, gas, brake);               every frame
 *
 * outfit — { trunk, legs, shoe, sole } colours, so the body wears
 * what the driver wears outside (js/lan/world.js jackets him by seat);
 * without it he keeps the plain grey shirt.
 *
 * The elbows are taken from the marks "driver-elbow-L" / "-R" that the hands
 * on the wheel carry (cockpit.js), so the arms stay joined while he steers. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.cockpitDriver = function (shirt, floor, outfit) {
  'use strict';
  var X = -0.28;                           /* the driver's side */
  var THIGH = 0.48, SHIN = 0.5;
  var g = new THREE.Group();
  g.name = 'cockpit-driver';
  outfit = outfit || {};

  function cloth(color, rough) {
    return new THREE.MeshStandardMaterial({ color: color, roughness: rough || 0.9,
      emissive: color, emissiveIntensity: 0.16 });
  }
  var sleeve = shirt || cloth(0x8d939c);
  var trunk = outfit.trunk === undefined ? sleeve : cloth(outfit.trunk);
  var jeans = cloth(outfit.legs === undefined ? 0x2e3d55 : outfit.legs);
  var shoe = cloth(outfit.shoe === undefined ? 0x2a1d15 : outfit.shoe, 0.5);
  var sole = cloth(outfit.sole === undefined ? 0x15100c : outfit.sole);
  var metal = new THREE.MeshStandardMaterial({ color: 0x8a9098, roughness: 0.35, metalness: 0.7 });
  var rubber = cloth(0x17181b);
  var ball = new THREE.SphereGeometry(1, 14, 10), up = new THREE.Vector3(0, 1, 0);

  function part(geo, material, parent) {
    var m = new THREE.Mesh(geo, material);
    (parent || g).add(m);
    return m;
  }
  function v(x, y, z) { return new THREE.Vector3(x, y, z); }

  /* a rounded, tapered length that can be laid between two points */
  function bone(r1, r2, material) {
    var b = new THREE.Group();
    g.add(b);
    var tube = part(new THREE.CylinderGeometry(r2, r1, 1, 14, 1, true), material, b);
    var ends = [part(ball, material, b), part(ball, material, b)];
    ends[0].scale.setScalar(r1);
    ends[1].scale.setScalar(r2);
    return function (from, to) {
      var way = to.clone().sub(from), long = way.length() || 0.001;
      b.position.copy(from);
      b.quaternion.setFromUnitVectors(up, way.divideScalar(long));
      tube.scale.y = long;
      tube.position.y = long / 2;
      ends[1].position.y = long;
    };
  }

  /* trunk: from the hips on the cushion to the shoulders */
  var belly = bone(0.125, 0.11, trunk), chest = bone(0.11, 0.125, trunk);
  belly(v(X, 0.63, 0.24), v(X, 0.76, 0.24));
  chest(v(X, 0.76, 0.24), v(X, 0.9, 0.25));
  bone(0.062, 0.062, trunk)(v(X - 0.33, 0.8, 0.3), v(X + 0.33, 0.8, 0.3));
  bone(0.105, 0.105, jeans)(v(X - 0.08, 0.61, 0.2), v(X + 0.08, 0.61, 0.2));
  bone(0.129, 0.129, rubber)(v(X, 0.66, 0.24), v(X, 0.672, 0.24));   /* belt */

  var arms = [-1, 1].map(function (side) {
    return { name: side < 0 ? 'driver-elbow-L' : 'driver-elbow-R',
      shoulder: v(X + side * 0.34, 0.8, 0.3), lay: bone(0.048, 0.054, sleeve),
      elbow: v(X + side * 0.24, 0.66, -0.08), mark: null };
  });

  var legs = [-1, 1].map(function (side) {
    var foot = new THREE.Group();
    g.add(foot);
    var upper = part(ball, shoe, foot);
    upper.scale.set(0.058, 0.052, 0.12);
    upper.position.set(0, -0.018, -0.05);
    var flat = part(ball, sole, foot);
    flat.scale.set(0.057, 0.016, 0.125);
    flat.position.set(0, -0.062, -0.05);
    return { side: side, hip: v(X + side * 0.095, 0.61, 0.17), foot: foot,
      thigh: bone(0.092, 0.066, jeans), shin: bone(0.064, 0.047, jeans) };
  });

  function pedal(x, wide, tall) {
    var p = new THREE.Group();
    p.position.set(x, floor + 0.05, -floor - 0.68);
    g.add(p);
    var pad = part(new THREE.BoxGeometry(wide, tall, 0.018), metal, p);
    pad.position.y = tall / 2;
    [-0.25, 0.05, 0.35].forEach(function (at) {
      part(new THREE.BoxGeometry(wide * 0.86, 0.012, 0.006), rubber, pad).position.set(0, at * tall, 0.012);
    });
    return p;
  }
  var gasPedal = pedal(X + 0.13, 0.07, 0.22), brakePedal = pedal(X - 0.005, 0.12, 0.2);

  /* the knee stands up from the line of hip and ankle */
  function walkLeg(leg, ankle) {
    var way = ankle.clone().sub(leg.hip), d = Math.min(way.length(), THIGH + SHIN - 0.001);
    way.normalize();
    var along = (THIGH * THIGH - SHIN * SHIN + d * d) / (2 * d);
    var off = up.clone().addScaledVector(way, -way.y).normalize();
    var knee = leg.hip.clone().addScaledVector(way, along)
      .addScaledVector(off, Math.sqrt(Math.max(0, THIGH * THIGH - along * along)));
    knee.x += leg.side * 0.04;
    leg.thigh(leg.hip, knee);
    leg.shin(knee, ankle);
    leg.foot.position.copy(ankle);
  }

  var over = 0, gasDown = 0, brakeDown = 0;
  function towards(a, b, step) { return a + Math.max(-step, Math.min(step, b - a)); }

  g.userData.update = function (dt, gas, brake) {
    /* the foot crosses over before it presses */
    over = towards(over, brake ? 1 : 0, dt * 7);
    gasDown = towards(gasDown, gas && !brake && over === 0 ? 1 : 0, dt * 6);
    brakeDown = towards(brakeDown, brake && over === 1 ? 1 : 0, dt * 9);
    var press = gasDown + brakeDown;
    var x = gasPedal.position.x + (brakePedal.position.x - gasPedal.position.x) * over;
    walkLeg(legs[1], v(x, floor + 0.17 - 0.02 * press + 0.04 * Math.sin(Math.PI * over), -floor - 0.49 - 0.055 * press));
    legs[1].foot.rotation.x = 0.25 - 0.3 * press;
    gasPedal.rotation.x = -0.6 - 0.3 * gasDown;
    brakePedal.rotation.x = -0.45 - 0.35 * brakeDown;
    arms.forEach(function (a) {
      if (!a.mark && g.parent) a.mark = g.parent.getObjectByName(a.name);
      if (a.mark) g.worldToLocal(a.mark.getWorldPosition(a.elbow));
      a.lay(a.shoulder, a.elbow);
    });
  };

  walkLeg(legs[0], v(X - 0.17, floor + 0.16, -floor - 0.54));
  legs[0].foot.rotation.x = 0.2;
  g.userData.update(0, false, false);
  return g;
};
