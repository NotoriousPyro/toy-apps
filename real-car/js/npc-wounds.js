/* Real Car — js/npc-wounds.js: what a gunshot leaves of somebody who is not
 * the player. Not every hit fells him: one who is only wounded goes on, slower
 * on a hurt leg, slower and wilder with a hurt arm. One who is down or dead
 * has fallen (root.userData.shotDown, as ever); root.userData.downed tells
 * the two apart while he still lives. He bleeds, and may go down or die of it.
 *
 * RC.npcWounds = { strike(root, report), update(dt), aid(root), heal(root), reset(),
 *   slow(root), delay(root), sway(root), hurt(root) }
 * strike() takes the report weapons.js got from the wound rules and returns
 * true when this hit felled him. */
window.RC = window.RC || {};
RC.npcWounds = (function () {
  'use strict';

  var bleeding = new Set();

  function wounds(root) { return root && root.userData.wounds; }

  function has(root, part) {
    var state = wounds(root);
    return !!state && state.wounds.some(function (w) {
      return !w.armoured && (w.part === part || part === 'torso' && w.part === 'heart');
    });
  }

  function hurt(root) {
    var state = wounds(root);
    return !!state && state.outcome !== 'unhurt';
  }

  /* share of his usual pace */
  function slow(root) { return has(root, 'leg') ? 0.5 : has(root, 'torso') ? 0.75 : 1; }
  /* times as long between shots */
  function delay(root) { return has(root, 'arm') ? 2 : has(root, 'torso') ? 1.4 : 1; }
  /* m, how far his aim wanders */
  function sway(root) { return has(root, 'arm') ? 0.45 : has(root, 'torso') || has(root, 'head') ? 0.2 : 0; }

  function fall(root, dir, report) {
    if (!RC.weapons.fell(root, dir, report)) return false;
    root.userData.downed = wounds(root).outcome === 'down';
    return true;
  }

  function strike(root, report) {
    bleeding.add(root);
    var dir = report.dir;
    root.userData.woundWay = { x: dir.x, z: dir.z };
    if (report.outcome === 'dead') root.userData.downed = false;
    if (report.outcome === 'wounded' || root.userData.shotDown) return false;
    return fall(root, dir, report);
  }

  function update(dt) {
    bleeding.forEach(function (root) {
      var state = wounds(root);
      /* gone, or on his feet again as somebody new */
      if (!root.parent || !state || root.userData.woundsFell && !root.userData.shotDown) {
        bleeding.delete(root);
        return;
      }
      var now = RC.wounds.advance(state, dt);
      if (now && !root.userData.shotDown) {
        var way = root.userData.woundWay;
        fall(root, new THREE.Vector3(way.x, 0, way.z), { wound: null, outcome: now, state: state });
      }
      if (state.outcome === 'dead') {
        root.userData.downed = false;
        bleeding.delete(root);
      }
    });
  }

  /* somebody has seen to him: the bleeding ends */
  function aid(root) {
    if (wounds(root)) RC.wounds.stop(wounds(root));
  }

  /* A figure the game puts away and brings out again is somebody new. */
  function heal(root) {
    if (!root) return;
    var data = root.userData;
    bleeding.delete(root);
    delete data.wounds;
    delete data.harmReported;
    delete data.downed;
    data.woundsFell = false;
  }

  function reset() { bleeding.clear(); }

  return { strike: strike, update: update, aid: aid, heal: heal, reset: reset,
    slow: slow, delay: delay, sway: sway, hurt: hurt };
})();
