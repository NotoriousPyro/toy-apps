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
  /* How far detail extends, whatever its fineness: where it ends, how many
     let-go details are kept and the ms a frame spent building them. */
  var distances = {
    high: { keep: 24, ms: 3 },
    low: { buildings: 450, decoration: 130, keep: 16, ms: 2 },
    off: { buildings: 300, decoration: 85, keep: 8, ms: 1.5 }
  };
  var fineness, distance = distances.high;
  var range = null, items = [], hidden = [], changed = [];
  var ULTRA_REACH = 2;  /* how much farther Ultra keeps the fine levels */
  var reach = 1;
  /* a mesh with less than this radius on the screen, in half screen heights,
     is about two pixels across at 720 lines */
  var SPECK = 0.0028;
  var ball;               /* made at the first look: this file loads without THREE */
  /* looking for the specks walks the whole scene, so what was found holds
     for some frames of a camera that has not gone far */
  var SPECK_FRAMES = 6, SPECK_MOVE = 3;   /* frames, m */
  var looks = new WeakMap();
  var MARGIN = 12;     /* m either side of a limit, so nothing flickers there */

  /* Where trees gain and lose their detail (js/world/streaming.js): on full
     graphics too, where the stand-ins are trees to look at. */
  function streamReach() {
    if (!RC.streaming) return;
    var near = Math.min(180, range ? range.decoration : 180) * reach;
    RC.streaming.reach(near, near + 40, RC.core && RC.core.weak ? 8 : distance.keep, distance.ms);
    if (RC.distantScenery.detailed) RC.distantScenery.detailed(!range);
  }

  function nearer(a, b) { return Math.min(a || Infinity, b || Infinity); }

  /* where a finer level gives way to the next, in the mode that is on */
  function switchAt(own, which) {
    return Math.min(own * reach, range ? range[which] : Infinity);
  }

  RC.graphicsQuality.onChange(function (quality) {
    var was = fineness, reached = reach;
    reach = quality.longRange ? ULTRA_REACH : 1;
    fineness = quality.scenery;
    distance = distances[quality.distance] || distances.high;
    var fine = ranges[fineness];
    range = !fine && !distance.buildings ? null : {
      buildings: nearer(fine && fine.buildings, distance.buildings),
      decoration: nearer(fine && fine.decoration, distance.decoration),
      mid: nearer(fine && fine.mid), far: nearer(fine && fine.far)
    };
    if (!range) items.forEach(function (item) { stand(item, false); });
    streamReach();
    /* only another fineness needs what is there built again: a change of
       reach lets go and fetches as the camera's next look finds it */
    if ((was !== fineness || reached !== reach) && RC.streaming) RC.streaming.refresh();
  });

  function stream(node) {
    var stand_ = RC.distantScenery.add(node, true);
    RC.streaming.add({
      get x() { return node.position.x; },
      get z() { return node.position.z; },
      build: function () { return RC.models.trees.detail(node); },
      attach: function (levels) {
        levels.forEach(function (l, i) {
          var at = i ? switchAt(l.distance, i === 1 ? 'mid' : 'far') : l.distance;
          node.addLevel(l.object, at);
          if (RC.snowCover) l.object.traverse(function (o) { if (o.isMesh) RC.snowCover.patch(o.material); });
        });
        /* this frame's matrices are already done */
        node.updateMatrixWorld(true);
      },
      detach: function () {
        node.levels.forEach(function (l) { node.remove(l.object); });
        node.levels.length = 0;
      },
      dispose: function (levels) {
        levels.forEach(function (l) {
          l.object.geometry.dispose();   /* the material is all trees' */
        });
      },
      far: function (shown) { RC.distantScenery.show(stand_, shown); }
    });
  }

  /* the silhouette of distant-scenery.js, for buildings and trees */
  function stand(item, yes) {
    if (!item.stand || !RC.distantScenery) return;
    item.far_ = yes;
    RC.distantScenery.show(item.stand, yes);
  }

  function add(obj, decoration) {
    if (obj.userData.detail && RC.streaming && RC.distantScenery) return stream(obj);
    var levels = obj.isLOD && obj.levels;
    var size = obj.userData.size;
    var tree = /tree/.test(obj.name);
    items.push({
      stand: RC.distantScenery && (!decoration || tree) ? RC.distantScenery.add(obj, tree) : null,
      far_: false,
      obj: obj, decoration: decoration,
      reach: size ? Math.hypot(size.x, size.z) / 2 : 8,
      levels: levels && levels.length === 3 ? levels : null,
      mid: levels && levels[1] && levels[1].distance,
      far: levels && levels[2] && levels[2].distance
    });
  }

  /* Parts too small to be seen from here, such as what is inside a car across
     town, still cost a draw each. A lit lamp shows however small it is. */
  function specks(camera) {
    if (reach > 1 || !camera.isPerspectiveCamera || !RC.core || !RC.core.scene) return;
    var scale = camera.projectionMatrix.elements[5], look = looks.get(camera);
    if (!look || !--look.left || look.scale !== scale ||
        look.at.distanceToSquared(camera.position) > SPECK_MOVE * SPECK_MOVE) {
      look = { left: SPECK_FRAMES, scale: scale, at: camera.position.clone(), found: find(camera, scale) };
      looks.set(camera, look);
    }
    /* what the game has hidden since stays its own affair */
    look.found.forEach(function (o) {
      if (!o.visible) return;
      o.visible = false;
      hidden.push(o);
    });
  }

  function find(camera, scale) {
    var found = [];
    ball = ball || new THREE.Sphere();
    RC.core.scene.traverseVisible(function (o) {
      if (!o.isMesh || o.isInstancedMesh || o.children.length || !o.frustumCulled || lit(o.material)) return;
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      ball.copy(o.geometry.boundingSphere).applyMatrix4(o.matrixWorld);
      if (ball.radius * scale < SPECK * ball.center.distanceTo(camera.position)) found.push(o);
    });
    return found;
  }

  function lit(material) {
    if (Array.isArray(material)) return material.some(lit);
    var glow = material.emissive;
    return !!(material.isMeshBasicMaterial || glow && (glow.r || glow.g || glow.b));
  }

  function before(camera) {
    /* the player's camera alone says what is near: others would tug at it */
    if (RC.streaming && RC.camera && camera === RC.camera.camera) RC.streaming.update(camera);
    specks(camera);
    if (!range && reach === 1) return;
    var p = camera.position, zoom = Math.max(1, camera.zoom || 1);
    for (var i = 0; i < items.length; i++) {
      var item = items[i], obj = item.obj;
      if (!obj.visible || !obj.parent) {
        if (item.far_) stand(item, false);
        continue;
      }
      var dx = obj.position.x - p.x, dz = obj.position.z - p.z;
      var limit = !range ? Infinity :
        (item.decoration ? range.decoration : range.buildings) * zoom + item.reach;
      /* a ruin is drawn as it is: a silhouette would put it up again */
      var whole = item.stand && !(RC.buildingDamage && RC.buildingDamage.fallen(obj));
      if (item.stand) limit += item.far_ ? -MARGIN : MARGIN;
      var beyond = dx * dx + dz * dz > limit * limit && (!item.stand || whole);
      if (item.stand && item.far_ !== beyond) stand(item, beyond);
      if (beyond) {
        obj.visible = false;
        hidden.push(obj);
      } else if (item.levels) {
        /* Use the original levels, including the transparent glazing. */
        item.levels[1].distance = switchAt(item.mid, 'mid');
        item.levels[2].distance = switchAt(item.far, 'far');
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
    /* how far each thing is drawn in full, for whatever else comes and goes */
    get buildings() { return range ? range.buildings : Infinity; },
    get decoration() { return range ? range.decoration : Infinity; },
    get off() { return fineness === 'off'; }
  };
})();
