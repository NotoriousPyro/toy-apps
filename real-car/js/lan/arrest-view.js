/* Real Car — the host's arrest as the others in a LAN game see it. The
 * officer himself walks in their town rows (population.js); ten times a
 * second the host adds how the player under arrest holds himself and where
 * the handcuffs are. A guest lays that over his friend's walk.
 *
 * RC.lanArrest = { init(), update(dt), restore(avatar) }
 *
 * [player's bones or [], cuffs or []]: a bone is a quaternion in
 * thousandths, the cuffs a place in centimetres and a quaternion. Both
 * empty says it is over. */
window.RC = window.RC || {};
RC.lanArrest = (function () {
  'use strict';

  var PERIOD = 0.1;
  var PLAYER = ['spine', 'armL', 'armR', 'elbowL', 'elbowR', 'legL', 'legR', 'kneeL', 'kneeR'];
  var elapsed = 0, told = false, heard = null, cuffs = null, suspect = null;

  function host() { return RC.lan.role === 'host'; }

  /* ---- host ---- */

  function milli(list, v) {
    v.toArray().forEach(function (x) { list.push(Math.round(x * 1000)); });
  }

  function row() {
    var player = RC.arrest.posing && RC.player.body, held = RC.arrest.cuffs, bones = [], at = [];
    if (player) PLAYER.forEach(function (n) { milli(bones, player.rig[n].quaternion); });
    if (held) {
      at = held.position.toArray().map(function (x) { return Math.round(x * 100); });
      milli(at, held.quaternion);
    }
    return [bones, at];
  }

  /* ---- guest ---- */

  function numbers(a, n) {
    return Array.isArray(a) && (a.length === n || a.length === 0) &&
      a.every(function (v) { return Number.isInteger(v) && Math.abs(v) <= 1e6; });
  }

  function valid(d) {
    return Array.isArray(d) && d.length === 2 && numbers(d[0], PLAYER.length * 4) &&
      numbers(d[1], 7) ? d : null;
  }

  /* his bones eased towards what was last heard; `base` is what the walk had
     them at */
  function lay(held, rig, list, k) {
    var to = new THREE.Quaternion();
    held.base = [];
    PLAYER.forEach(function (n, i) {
      to.fromArray(list, i * 4);
      to.set(to.x / 1000, to.y / 1000, to.z / 1000, to.w / 1000).normalize();
      held.base.push(rig[n].quaternion.clone());
      var q = held.now[i] || (held.now[i] = to.clone());
      rig[n].quaternion.copy(q.slerp(to, k));
    });
  }

  /* back to the walk, before it (or a fall) moves him again */
  function restore(a) {
    if (!suspect || suspect.avatar !== a || !suspect.base) return;
    PLAYER.forEach(function (n, i) { a.rig[n].quaternion.copy(suspect.base[i]); });
    suspect.base = null;
  }

  function showSuspect(list, k) {
    var a = list.length && RC.lanWorld.avatar(1);
    if (!a || !a.root.visible || a.fall || a.in) {
      if (suspect) restore(suspect.avatar);
      suspect = null;
      return;
    }
    if (!suspect || suspect.avatar !== a) suspect = { avatar: a, now: [], base: null };
    restore(a);
    RC.lanArms.restore(a);       /* his hands are empty */
    lay(suspect, a.rig, list, k);
  }

  function showCuffs(at) {
    if (!at || !at.length) {
      if (cuffs) cuffs.visible = false;
      return;
    }
    if (!cuffs) {
      cuffs = RC.models.handcuffs();
      cuffs.scale.setScalar(1.2);
      RC.core.scene.add(cuffs);
    }
    cuffs.visible = true;
    cuffs.position.set(at[0] / 100, at[1] / 100, at[2] / 100);
    cuffs.quaternion.set(at[3] / 1000, at[4] / 1000, at[5] / 1000, at[6] / 1000).normalize();
  }

  /* ---- both ---- */

  function update(dt) {
    if (!RC.lan.id) return;
    if (host()) {
      elapsed += dt;
      if (elapsed < PERIOD || !RC.lan.peers.length) return;
      elapsed = 0;
      /* taken: he stays as the officer left him until the host starts over */
      if (RC.app.getState() === 'busted') return;
      var d = row(), on = !!(d[0].length || d[1].length);
      if (!on && !told) return;
      told = on;
      RC.lan.send('arrest', d);
      return;
    }
    var k = Math.min(1, dt * 15);
    showSuspect(heard ? heard[0] : [], k);
    showCuffs(heard && heard[1]);
  }

  function clear() {
    heard = suspect = null;
    told = false;
    showCuffs(null);
  }

  function init() {
    var lan = RC.lan;
    lan.define('arrest', { valid: valid });
    lan.on('arrest', function (d, from) {
      if (!host() && from === 1) heard = d;
    });
    lan.on('end', clear);
    lan.on('welcome', clear);
  }

  return { init: init, update: update, restore: restore };
})();
