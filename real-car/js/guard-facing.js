/* Return a heading delta in radians. The camera owns applying it, including
 * any manual look motion. Pass only current attackers, never bystanders. */
window.RC = window.RC || {};
RC.guardFacing = (function () {
  'use strict';

  var focus = null, manualFor = 0;
  var RANGE = 6, TURN = 1.25;

  function reset() {
    focus = null;
    manualFor = 0;
  }

  function update(dt, manual, attackers) {
    var input = RC.combatInput;
    if (!input.unarmed || !input.guarding || RC.player.down || !input.available()) {
      reset();
      return 0;
    }
    if (manual) {
      focus = null;
      manualFor = 0.25;
      return 0;
    }
    manualFor = Math.max(0, manualFor - dt);
    if (manualFor || dt <= 0) return 0;

    var player = RC.player.state, p = player.pos, choices = [];
    function consider(root) {
      if (!root || root.userData.shotDown) return;
      var node = root;
      while (node && node.visible && node !== RC.core.scene) node = node.parent;
      if (node !== RC.core.scene) return;
      var at = root.getWorldPosition(new THREE.Vector3());
      var dx = p.x - at.x, dz = p.z - at.z;
      var distance = Math.hypot(dx, dz);
      if (distance < 0.2 || distance > RANGE || Math.abs(p.y - at.y) > 2) return;
      var angle = Math.atan2(dx, dz) - player.heading;
      angle = Math.atan2(Math.sin(angle), Math.cos(angle));
      if (Math.abs(angle) > 2.1) return;
      // A small distance advantage keeps two approaching opponents from
      // trading focus with every footstep.
      var score = distance + 0.5 * Math.abs(angle) - (focus === root ? 1 : 0);
      at.y += 1.25;
      choices.push({ root: root, at: at, angle: angle, score: score });
    }

    consider(RC.arrest.approachingOfficer);
    if (RC.police.state.wanted) RC.police.footOfficers.forEach(function (f) {
      if (!f.officerDown && !f.arresting) consider(f.root);
    });
    if (attackers) attackers.forEach(consider);
    choices.sort(function (a, b) { return a.score - b.score; });
    focus = null;
    if (!choices.length) return 0;
    var eye = p.clone();
    eye.y += 1.55;
    for (var i = 0; i < choices.length; i++) {
      var c = choices[i];
      if (RC.weapons.policeCover(eye, c.at, c.root)) continue;
      focus = c.root;
      var step = Math.min(dt, 0.05);
      var eased = c.angle * (1 - Math.exp(-4 * step));
      return Math.max(-TURN * step, Math.min(TURN * step, eased));
    }
    return 0;
  }

  return { update: update, reset: reset };
})();
