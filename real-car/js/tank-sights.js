/* Real Car — js/tank-sights.js: the two sights of a driven tank.
 *
 * RC.tankSights = { update(dt, view), show(on) }
 *   view = { aboard, camera, from, to } — from/to are where a shell fired
 *   now would leave the muzzle and burst; tank-drive.js feeds them.
 *
 * Two reticles, distinct and independent — nothing snaps to anything:
 * - the centre sight, a fixed crosshair at the screen centre: where the
 *   camera looks. Built here, shown by css while body.in-tank.
 * - the impact sight, a ring in the world where the gun currently points
 *   (the shell's predicted burst), plus an edge cue — an arrow at the
 *   screen edge pointing to it — whenever that point is off-screen.
 *
 * Classic script, self-registers on window.RC, touches THREE only inside
 * function bodies. One ring and two small elements: nothing per frame
 * but a projection and a style write while the impact is off-screen. */
window.RC = window.RC || {};
RC.tankSights = (function () {
  'use strict';

  var centre = null, cue = null, ring = null, shown = false;

  function build() {
    centre = document.createElement('div');
    centre.id = 'tank-centre';
    ['tank-tick tank-t', 'tank-tick tank-b', 'tank-tick tank-l', 'tank-tick tank-r',
      'tank-dot'].forEach(function (cls) {
      var tick = document.createElement('div');
      tick.className = cls;
      centre.appendChild(tick);
    });
    document.body.appendChild(centre);
    cue = document.createElement('div');
    cue.id = 'tank-cue';
    document.body.appendChild(cue);
    ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.2, 24),
      new THREE.MeshBasicMaterial({ color: 0xffb54a, transparent: true, opacity: 0.9,
        depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false,
        toneMapped: false }));
    ring.renderOrder = 10;
  }

  function show(on) {
    if (!centre) build();
    shown = on;
    if (on) RC.core.scene.add(ring);
    else {
      RC.core.scene.remove(ring);
      cue.classList.remove('on');
    }
  }

  /* where a world point projects on the screen: on it, or the way to it.
     Behind the eye the projection mirrors, so it is un-mirrored here. */
  function project(camera, to) {
    var local = to.clone().applyMatrix4(camera.matrixWorldInverse);
    var behind = local.z > -0.3;
    var ndc = to.clone().project(camera);
    var x = ndc.x, y = ndc.y;
    if (behind) { x = -x; y = -y; }
    return { x: x, y: y, on: !behind && Math.abs(x) <= 1 && Math.abs(y) <= 1 };
  }

  function update(dt, view) {
    if (!shown || !view || !view.to) return;
    var camera = view.camera;
    camera.updateMatrixWorld();
    ring.position.copy(view.to);
    ring.quaternion.copy(camera.quaternion);
    var at = project(camera, view.to);
    if (at.on) {
      cue.classList.remove('on');
      return;
    }
    /* to the edge of the screen, in the direction of the point */
    var m = Math.max(Math.abs(at.x), Math.abs(at.y)) || 1;
    var ex = at.x / m * 0.94, ey = at.y / m * 0.94;
    var w = window.innerWidth || 1, h = window.innerHeight || 1;
    cue.style.left = ((ex * 0.5 + 0.5) * 100) + '%';
    cue.style.top = ((0.5 - ey * 0.5) * 100) + '%';
    cue.style.transform = 'translate(-50%, -50%) rotate(' +
      (Math.atan2(-ey * h, ex * w) * 180 / Math.PI) + 'deg)';
    cue.classList.add('on');
  }

  return { update: update, show: show };
})();
