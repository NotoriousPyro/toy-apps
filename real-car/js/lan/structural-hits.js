/* Real Car — when a building stands whole again, the host's list of blows
 * (state.js) forgets what broke it: a friend who joins or comes back is not
 * shown the damage only to see it undone.
 *
 * RC.lanStructural.forget(log, i, body, same)
 *   log    [[kind, data, only]], i the building's number in it
 *   same   n -> true when a blow on number n was on this building
 *   Entries keep their places, for a friend who is part way through. */
RC.lanStructural = (function () {
  'use strict';

  var ON_IT = { hit: 1, porch: 1, post: 1, rotor: 1, breach: 1, restore: 1 };
  var REACH = 1;                      /* m beyond its walls */

  /* a burst in or beside it */
  function at(body, x, y, z) {
    var p = body.worldToLocal(new THREE.Vector3(x, y, z)), size = body.userData.size;
    return Math.abs(p.x) < size.x / 2 + REACH && Math.abs(p.z) < size.z / 2 + REACH;
  }

  function forget(log, i, body, same) {
    log.forEach(function (op, n) {
      var kind = op[0], d = op[1], only = op[2], gone = false;
      if (ON_IT[kind]) gone = d[0] === i || !!same && same(d[0]);
      else if (kind === 'furniture') gone = at(body, d[0], d[1], d[2]);
      else if (kind === 'blast' && only && only.indexOf(i) >= 0) {
        var rest = only.filter(function (o) { return o !== i; });
        if (rest.length) log[n] = [kind, d, rest];
        else gone = true;
      }
      if (gone) log[n] = ['skip', []];
    });
  }

  return { forget: forget };
})();
