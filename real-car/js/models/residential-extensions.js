/* Real Car — js/models/residential-extensions.js: what stands out from a house
 * wall and can be knocked off it on its own. So far the bay windows: a hard
 * enough blow at one takes it off in one piece, as it was built, glass and
 * all, and leaves the wall and the rest of the house standing. What comes off
 * falls as a solid body (js/structural-debris.js, which building-damage steps
 * once a frame): it turns about what it hits first and lies on the ground, on
 * a car or on the pieces already down, and falls on when what held it goes.
 *
 * RC.residentialExtensions.hit(home, contact, joules)  a blow at the world
 *   point { x, z }; true if something came off
 * .blast(home, point, radius, joules)  an explosion at a world point
 * .update(dt)  what has come to rest is settled into its house's heap
 * .clear(home)  forgets it, or all
 *   (building-damage puts the drawn geometry back itself and clears the
 *   house's debris) */
window.RC = window.RC || {};
RC.residentialExtensions = (function () {
  'use strict';

  var BAY_J = 40000;                /* a car at about 8 m/s */
  var REACH = 0.9;                  /* m, how near a car's contact point counts */
  var UNDER = 0.55, OVER = 0.3;     /* m, its brackets below and roof above */
  var SIDE = 0.25;                  /* m, sill and roof past the window's sides */
  var OUT = 1.5;                    /* m/s, the way it comes off the wall */
  var fallen = new Map();           /* home -> { piece, body, settled } */

  function bayOf(home) { return home && home.userData.bayAt; }

  function world(home, x, y, z) {
    home.updateWorldMatrix(true, false);
    return home.localToWorld(new THREE.Vector3(x, y, z));
  }

  function detach(home) {
    var bay = bayOf(home);
    if (!bay || fallen.has(home)) return false;
    var half = bay.w / 2 + SIDE, low = bay.y0 - UNDER;
    /* from a hair behind the wall's face: the backs of its boards lie on it */
    var taken = RC.buildingDamage.fold(home, 'bay',
      [bay.x - half, bay.x + half, low, bay.y1 + OVER, bay.z - 0.005, bay.z + bay.out + SIDE]);
    if (!taken) return false;
    var piece = new THREE.Group();
    taken.meshes.forEach(function (m) {
      m.geometry.translate(-bay.x, -low, -bay.z);
      var mesh = new THREE.Mesh(m.geometry, m.material);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.weaponEffect = true;
      piece.add(mesh);
    });
    piece.position.copy(world(home, bay.x, low, bay.z));
    var turn = home.getWorldQuaternion(new THREE.Quaternion());
    piece.quaternion.copy(turn);
    RC.core.scene.add(piece);
    /* off the wall outwards, to fall as the debris system falls things */
    var face = new THREE.Vector3(0, 0, 1).applyQuaternion(turn);
    var body = RC.structuralDebris && RC.structuralDebris.body(piece, { v: face.clone().multiplyScalar(OUT) });
    fallen.set(home, { piece: piece, body: body, settled: false });
    if (RC.impactDebris) {
      RC.impactDebris.emit('timber', world(home, bay.x, bay.y0, bay.z + bay.out), face, 14);
    }
    return true;
  }

  function hit(home, contact, joules) {
    var bay = bayOf(home);
    if (!bay || joules < BAY_J) return false;
    home.updateWorldMatrix(true, false);
    var at = home.worldToLocal(new THREE.Vector3(contact.x, home.position.y, contact.z));
    if (Math.abs(at.x - bay.x) > bay.w / 2 + REACH || Math.abs(at.z - bay.z) > bay.out + REACH) return false;
    return detach(home);
  }

  function blast(home, point, radius, joules) {
    var bay = bayOf(home);
    if (!bay) return false;
    var away = world(home, bay.x, (bay.y0 + bay.y1) / 2, bay.z + bay.out).distanceTo(point);
    var near = Math.max(0, 1 - away / radius);
    return joules * near * near >= BAY_J && detach(home);
  }

  /* The shared step moves what is off; here only what has come to rest is
     settled into the heap of its house, so that what falls after lies on it
     and it falls on when what holds it goes. */
  function update(dt) {
    fallen.forEach(function (f, home) {
      if (!f.body || f.settled || !f.body.asleep) return;
      f.settled = true;
      RC.structuralDebris.settle(f.body, home, {
        block: RC.car.groundHeight(f.body.at.x, f.body.at.z)
      });
    });
  }

  function clear(only) {
    fallen.forEach(function (f, home) {
      if (only && home !== only) return;
      fallen.delete(home);
      if (f.piece.parent) f.piece.parent.remove(f.piece);
      f.piece.children.forEach(function (m) { m.geometry.dispose(); });
    });
  }

  return { hit: hit, blast: blast, update: update, clear: clear };
})();
