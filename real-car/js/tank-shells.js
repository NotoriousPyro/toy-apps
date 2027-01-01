/* Real Car — js/tank-shells.js: a tank shell in flight. It leaves the muzzle
 * straight and stops at the first solid thing on its way: ground, a wall, a
 * vehicle or a person. Only what it touches is harmed; what is behind cover
 * or beside its path is not.
 *
 * RC.tankShells.fire(from, dir, gun, byPlayer) -> shell
 *   from, dir   the muzzle and the way it points
 *   gun         the firing tank's group: the shell passes through it
 * shell.fly(dt) -> true once it has struck or is spent
 * shell.remove()
 *   remote      another player's shell: 'host' harms all but walls, 'shown' nothing
 * RC.tankShells.path(from, dir, gun) -> where such a shell would stop now */
window.RC = window.RC || {};
RC.tankShells = (function () {
  'use strict';

  var SPEED = 80, RANGE = 110, STEP = 0.6;
  var BARREL = 2.5;   /* a barrel poked through a wall does not fire past it */

  /* The first thing between from and from + step, or null. The ground is
     no one mesh: it is felt for in short steps. */
  function meets(from, step, gun) {
    var hit = RC.weapons.shellMeets(from, step, gun);
    var length = step.length(), far = hit ? hit.point.distanceTo(from) : length;
    var p = new THREE.Vector3();
    for (var i = 1, n = Math.ceil(far / STEP); i <= n; i++) {
      p.copy(from).addScaledVector(step, far * i / n / length);
      var floor = RC.car.groundHeight(p.x, p.z);
      if (p.y <= floor) return { point: p.setY(floor), object: null };
    }
    return hit;
  }

  function path(from, dir, gun) {
    var back = from.clone().addScaledVector(dir, -BARREL);
    var hit = meets(back, dir.clone().multiplyScalar(RANGE + BARREL), gun);
    return hit ? hit.point.clone() : from.clone().addScaledVector(dir, RANGE);
  }

  function fire(from, dir, gun, byPlayer, remote) {
    var way = dir.clone().normalize();
    var mesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd27a, toneMapped: false }));
    /* drawn out along its flight, so that it reads as a streak */
    mesh.scale.z = 9;
    mesh.position.copy(from);
    mesh.lookAt(from.clone().add(way));
    mesh.userData.weaponEffect = true;
    RC.core.scene.add(mesh);
    var at = from.clone().addScaledVector(way, -BARREL), left = RANGE + BARREL, first = true, gone = false;

    function remove() {
      if (gone) return;
      gone = true;
      RC.core.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }

    function fly(dt) {
      if (gone) return true;
      var length = Math.min(left, SPEED * Math.min(dt, 0.1) + (first ? BARREL : 0));
      first = false;
      var step = way.clone().multiplyScalar(length);
      var hit = meets(at, step, gun);
      if (hit) {
        var point = hit.point.clone();
        if (hit.object && remote !== 'shown') RC.weapons.shellStrike(hit, way, gun, byPlayer, remote === 'host');
        remove();
        /* to be seen and heard only: the shell has done its harm */
        RC.blast.detonate(point.addScaledVector(way, -0.3), { kind: 'rocket', ghost: true });
        return true;
      }
      at.add(step);
      mesh.position.copy(at);
      left -= length;
      if (left > 0.01) return false;
      remove();
      return true;
    }

    return { fly: fly, remove: remove };
  }

  return { fire: fire, path: path };
})();
