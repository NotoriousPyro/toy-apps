/* Real Car — js/world/streaming.js: detail that is there only near the
 * camera. A thing is a small descriptor in a grid of cells; its detail is
 * built when the camera, or the place it is heading for, comes near, a
 * little each frame, and let go when both are well away. A few let-go
 * details are kept for a quick return; older ones free what is their own.
 * Only drawing is concerned: whoever registers keeps collisions, aim and
 * state on something that stays.
 *
 * RC.streaming = { add(item), update(camera, ms), reach(near, far, keep, ms),
 *                  refresh(), stats() }
 * item = { x, z,
 *   build() -> detail,    make it (the costly part); or a generator of it,
 *                         which is then made a step at a time
 *   attach(detail), detach(detail),
 *   dispose(detail),      free what no other thing uses
 *   far(shown) }          its stand-in, shown while the detail is not */
window.RC = window.RC || {};
RC.streaming = (function () {
  'use strict';

  var CELL = 64;
  var BUDGET = 3;          /* ms of building a frame */
  var PRIME = 40;          /* ms, on the first look and after a jump, out of play */
  var URGENT = 8;          /* ms asked for in play while something this near */
  var NEAR = 60;           /* m is still a stand-in */
  var AHEAD = 1.5;         /* s of travel looked ahead */
  var MOST_AHEAD = 150;    /* m */
  var JUMP = 60;           /* m in one frame: placed elsewhere, not travelling */

  var cells = new Map(), fresh = [], resident = [], cache = [];
  var near = 180, far = 220, keep = 24, budget = BUDGET;
  var last = null, vx = 0, vz = 0, built = 0, freed = 0;

  function clock() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }

  function file(item) {
    var key = Math.floor(item.x / CELL) + ',' + Math.floor(item.z / CELL);
    var list = cells.get(key);
    if (!list) cells.set(key, list = []);
    list.push(item);
  }

  /* filed into its cell on the next look, when it is where it will stay */
  function add(item) {
    item.detail = null;
    item.on = false;
    fresh.push(item);
  }

  function trim() {
    while (cache.length > keep) {
      var old = cache.shift();
      old.dispose(old.detail);
      old.detail = null;
      freed++;
    }
  }

  function leave(item) {
    item.detach(item.detail);
    item.on = false;
    item.far(true);
    cache.push(item);
  }

  /* false while a detail made in steps is not finished by `until` */
  function make(item, until) {
    var made = item.job || item.build();
    if (made && typeof made.next === 'function') {
      var step;
      do step = made.next(); while (!step.done && clock() < until);
      if (!step.done) { item.job = made; return false; }
      item.job = null;
      made = step.value;
    }
    item.detail = made;
    built++;
    return true;
  }

  function enter(item, until) {
    var at = cache.indexOf(item);
    if (at >= 0) cache.splice(at, 1);
    if (!item.detail && !make(item, until)) return;
    item.attach(item.detail);
    item.on = true;
    item.far(false);
    resident.push(item);
  }

  function update(camera, ms) {
    var p = camera.position, zoom = Math.max(1, camera.zoom || 1);
    var at = ms === undefined ? clock() : ms;
    /* the stand-ins first: the things are where they will stay by now */
    fresh.forEach(function (item) { file(item); if (!item.on) item.far(true); });
    fresh.length = 0;

    var dt = last ? Math.max(0.001, (at - last.at) / 1000) : 0;
    var jumped = !last || Math.hypot(p.x - last.x, p.z - last.z) > Math.max(JUMP, 150 * dt);
    if (jumped) vx = vz = 0;
    else {
      var k = Math.min(1, dt * 4);
      vx += ((p.x - last.x) / dt - vx) * k;
      vz += ((p.z - last.z) / dt - vz) * k;
    }
    last = { x: p.x, z: p.z, at: at };
    var lead = Math.min(AHEAD, MOST_AHEAD / (Math.hypot(vx, vz) || 1));
    var ax = p.x + vx * lead, az = p.z + vz * lead;
    var y = p.y || 0;

    /* height counts: from high up the stand-ins do */
    function distance(item, x, z) { return Math.hypot(item.x - x, y, item.z - z); }
    function closest(item) { return Math.min(distance(item, p.x, p.z), distance(item, ax, az)); }

    for (var i = resident.length - 1; i >= 0; i--) {
      if (closest(resident[i]) > far * zoom) leave(resident.splice(i, 1)[0]);
    }

    var r = near * zoom, wanted = [];
    var x0 = Math.floor((Math.min(p.x, ax) - r) / CELL), x1 = Math.floor((Math.max(p.x, ax) + r) / CELL);
    var z0 = Math.floor((Math.min(p.z, az) - r) / CELL), z1 = Math.floor((Math.max(p.z, az) + r) / CELL);
    if (y <= r) {
      for (var cx = x0; cx <= x1; cx++) {
        for (var cz = z0; cz <= z1; cz++) {
          (cells.get(cx + ',' + cz) || []).forEach(function (item) {
            if (!item.on && closest(item) <= r) wanted.push(item);
          });
        }
      }
    }
    wanted.sort(function (a, b) { return distance(a, p.x, p.z) - distance(b, p.x, p.z); });
    var pool = RC.frameBudget;
    /* one step is made however late it is: the nearest always gets on */
    function work(until) {
      for (var j = 0; j < wanted.length; j++) {
        enter(wanted[j], until);
        if (clock() >= until) break;
      }
    }
    if (wanted.length) {
      /* in play the frame's shared allowance holds, jump or not */
      if (pool && pool.live()) {
        pool.run(distance(wanted[0], p.x, p.z) < NEAR ? Math.max(URGENT, budget) : budget, work);
      } else work(clock() + (jumped ? PRIME : budget));
    }
    trim();
  }

  function reach(n, f, cached, ms) {
    near = n;
    far = f;
    if (cached !== undefined) keep = cached;
    if (ms !== undefined) budget = ms;
  }

  /* the look has changed: everything near is put together anew */
  function refresh() {
    while (resident.length) leave(resident.pop());
    trim();
    last = null;
  }

  return {
    add: add, update: update, reach: reach, refresh: refresh,
    stats: function () {
      return { resident: resident.length, cached: cache.length, built: built, freed: freed };
    }
  };
})();
