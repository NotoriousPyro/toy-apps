/* Render-only ranges for static scenery. The simulation still sees every
 * placement, including the full collision and damage hierarchies. */
window.RC = window.RC || {};
RC.sceneryQuality = (function () {
  'use strict';

  var ranges = {
    high: null,
    low: { buildings: 325, decoration: 185, mid: 48, far: 100 },
    off: { buildings: 240, decoration: 75, mid: 40, far: 75 }
  };
  var range = null, items = [], hidden = [], changed = [];

  RC.graphicsQuality.onChange(function (quality) {
    range = ranges[quality.scenery];
  });

  function add(obj, decoration) {
    var levels = obj.isLOD && obj.levels;
    var size = obj.userData.size;
    items.push({
      obj: obj, decoration: decoration,
      reach: size ? Math.hypot(size.x, size.z) / 2 : 8,
      levels: levels && levels.length === 3 ? levels : null,
      mid: levels && levels[1] && levels[1].distance,
      far: levels && levels[2] && levels[2].distance
    });
  }

  function before(camera) {
    if (!range) return;
    var p = camera.position, zoom = Math.max(1, camera.zoom || 1);
    for (var i = 0; i < items.length; i++) {
      var item = items[i], obj = item.obj;
      if (!obj.visible) continue;
      var dx = obj.position.x - p.x, dz = obj.position.z - p.z;
      var limit = (item.decoration ? range.decoration : range.buildings) * zoom + item.reach;
      if (dx * dx + dz * dz > limit * limit) {
        obj.visible = false;
        hidden.push(obj);
      } else if (item.levels) {
        /* Use the original levels, including the transparent glazing. */
        item.levels[1].distance = Math.min(item.mid, range.mid);
        item.levels[2].distance = Math.min(item.far, range.far);
        changed.push(item);
      }
    }
  }

  function after() {
    for (var i = 0; i < hidden.length; i++) hidden[i].visible = true;
    for (var j = 0; j < changed.length; j++) {
      var item = changed[j];
      item.levels[1].distance = item.mid;
      item.levels[2].distance = item.far;
    }
    hidden.length = changed.length = 0;
  }

  return {
    add: add, before: before, after: after,
    get decoration() { return range ? range.decoration : Infinity; },
    get off() { return range === ranges.off; }
  };
})();
