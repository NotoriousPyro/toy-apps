/* Real Car — js/world/lot-resources.js: the graphics card holds the detailed
 * views of the buildings near the camera only. Once one is well past the
 * distance where a level is drawn, the meshes and pictures of that level
 * that no other building uses are freed there. The objects stay as they are,
 * with their damage, doors and collisions, and are sent to the card again
 * when next drawn.
 *
 * RC.lotResources = { add(building), update(camera), stats(), reset() }
 * add     a placed THREE.LOD building
 * update  each frame: looks at a few buildings in turn */
window.RC = window.RC || {};
RC.lotResources = (function () {
  'use strict';

  var MARGIN = 80;      /* m past the switch, so that backing away is free */
  var EACH = 6;         /* buildings looked at in a frame */
  var lots = [], uses = new Map(), next = 0, freed = 0;

  /* the meshes and pictures of one level */
  function held(level) {
    var out = new Set();
    level.traverse(function (o) {
      if (!o.geometry) return;
      out.add(o.geometry);
      [].concat(o.material || []).forEach(function (m) {
        for (var key in m) if (m[key] && m[key].isTexture) out.add(m[key]);
      });
    });
    return out;
  }

  function count(lot) {
    var all = new Set();
    lot.obj.levels.forEach(function (l) { held(l.object).forEach(function (r) { all.add(r); }); });
    all.forEach(function (r) { uses.set(r, (uses.get(r) || 0) + 1); });
  }

  function add(obj) {
    if (!obj.isLOD || obj.levels.length < 2) return;
    /* loaded: which levels may be on the card */
    lots.push({ obj: obj, loaded: [], counted: false });
  }

  /* one building's distant levels are all it keeps */
  function free(lot, i) {
    var level = lot.obj.levels[i].object;
    var kept = new Set();
    lot.obj.levels.forEach(function (l, j) {
      if (j !== i) held(l.object).forEach(function (r) { kept.add(r); });
    });
    held(level).forEach(function (r) {
      if (uses.get(r) !== 1 || kept.has(r)) return;
      r.dispose();
      freed++;
    });
  }

  function update(camera) {
    /* all are counted before any is freed, to know what is shared */
    for (var k = 0, n = Math.min(EACH, lots.length); k < n; k++) {
      var lot = lots[next++ % lots.length];
      if (!lot.counted) { count(lot); lot.counted = true; }
      var levels = lot.obj.levels;
      var d = camera.position.distanceTo(lot.obj.position) / (camera.zoom || 1);
      for (var i = 0; i < levels.length - 1; i++) {
        if (d < levels[i + 1].distance) lot.loaded[i] = true;
        else if (lot.loaded[i] && d > levels[i + 1].distance + MARGIN && next >= lots.length) {
          lot.loaded[i] = false;
          free(lot, i);
        }
      }
    }
  }

  return {
    add: add, update: update,
    stats: function () { return { buildings: lots.length, freed: freed }; },
    reset: function () { lots = []; uses = new Map(); next = freed = 0; }
  };
})();
