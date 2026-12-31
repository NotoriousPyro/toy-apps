/* A civilian's response to a direct challenge. Call decide(w, time, facts)
 * each tick with walker time in seconds, distance and punch reach in metres,
 * visible, armed, canEscape and ready (free to start a blow). Set provocation
 * once per directed 'challenge' or 'hit', never for a brush or a witness.
 * 'counter' requests one punch. Movement, posing and contact belong to the
 * caller. Encounter memory lives only as long as the walker. */
window.RC = window.RC || {};
RC.pedestrianDefence = (function () {
  'use strict';

  function courage(id) {
    var key = id + '|defence', h = 2166136261;
    for (var i = 0; i < key.length; i++) {
      h ^= key.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) / 4294967296;
  }

  function decide(w, time, facts) {
    var balance = w.balance;
    if (w.dead || w.down || w.officer || w.hands || w.threat || time < w.fleeUntil ||
        (balance && balance.owns) || !facts.visible || !(facts.distance <= 4)) {
      w.defence = null;
      return 'disengage';
    }
    var d = w.defence;
    if (d && (time >= d.until || (d.armed && !facts.armed))) d = w.defence = null;
    var hit = facts.provocation === 'hit';
    if (facts.armed) {
      if (!d && !hit && facts.provocation !== 'challenge') return 'disengage';
      if (!d || !d.armed) w.defence = { armed: true, until: time + 3 };
      return facts.canEscape ? 'retreat' : 'disengage';
    }
    if (hit || facts.provocation === 'challenge') {
      if (!d) d = w.defence = { courage: courage(w.id), next: time, answer: false };
      d.until = time + 3;
      if (hit) {
        d.answer = true;
        d.react = time + 0.6 - 0.3 * d.courage;
        d.expires = time + 1.6;
      }
    }
    if (!d) return 'disengage';

    /* The wary back away when there is room. Cornered, they cover up.
       A fresh blow can draw one reply once both feet are planted. */
    if (balance && balance.state.phase !== 'steady') return 'guard';
    if (d.courage < 0.5 && facts.canEscape) return 'retreat';
    if (d.courage >= 0.7 && d.answer && time >= d.react && time < d.expires &&
        time >= d.next && facts.ready && facts.distance <= facts.reach) {
      d.answer = false;
      d.next = time + 1.1;
      return 'counter';
    }
    return 'guard';
  }

  return { decide: decide };
})();
