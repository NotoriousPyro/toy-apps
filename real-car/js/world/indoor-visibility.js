/* Real Car — js/world/indoor-visibility.js: from inside a building, with no
 * window, door or hole of it in view, the town is not drawn. With some in view,
 * buildings, trees and vehicles that neither they nor their shadows can be
 * seen through are left out.
 *
 * RC.indoorVisibility = { render(renderer, scene, camera) }
 * render  draw the frame; what is left out is back right after, so the game,
 *         its rays and its sounds never miss it.
 *
 * Buildings that can tell are asked by shelter(eye): RC.farm,
 * RC.hospitalFloors, RC.hospital (reception), RC.models.bank, RC.armyBunker
 * and RC.homes. It gives null, or { building, keep: [objects of it],
 * openings: [THREE.Box3 in the world], shade }. shade: what stands within
 * so many metres of it is drawn too, for the shadows it throws in. A damaged building is drawn with
 * everything round it. */
window.RC = window.RC || {};
RC.indoorVisibility = (function () {
  'use strict';

  var FLAT = 0.3;   /* m above a building's foot */
  var BENT = 0.5;   /* m, how far a dented wall may have carried a hole's edge */
  var SLACK = 1;    /* m round a thing, for what of it swings or sticks out */
  var LOW_SUN = 0.1; /* of the light's direction downward: under it, shadows reach anywhere */
  var lit = new WeakMap();       /* object -> has a light in it */
  var boxes = new WeakMap();     /* object -> where it is */

  function shelterAt(eye) {
    var spot = RC.farm && RC.farm.shelter(eye) ||
      RC.hospitalFloors && RC.hospitalFloors.shelter(eye) ||
      RC.hospital && RC.hospital.shelter(eye) ||
      RC.models && RC.models.bank && RC.models.bank.shelter(eye) ||
      RC.armyBunker && RC.armyBunker.shelter(eye) ||
      RC.homes && RC.homes.shelter(eye);
    if (!spot) return null;
    var building = spot.building;
    if (!(RC.buildingDamage && RC.buildingDamage.harmed(building) ||
        RC.vehicleBreach && RC.vehicleBreach.breached(building))) return spot;
    /* damaged: every hole is one more opening, asked anew each frame */
    var holes = RC.buildingDamage && RC.buildingDamage.sightHoles(building);
    if (!holes) return null;
    building.updateWorldMatrix(true, false);
    return { building: building, keep: spot.keep, shade: spot.shade,
      openings: spot.openings.concat(holes.map(function (h) {
        return new THREE.Box3(new THREE.Vector3(h[0], h[2], h[4]), new THREE.Vector3(h[1], h[3], h[5]))
          .applyMatrix4(building.matrixWorld).expandByScalar(BENT);
      })) };
  }

  /* Where on the screen a box of the world shows, as [x0, x1, y0, y1], or
     null. The part of it behind the eye is cut off first. */
  function onScreen(box, camera) {
    var corners = [], near = -camera.near, rect = [Infinity, -Infinity, Infinity, -Infinity];
    for (var i = 0; i < 8; i++) {
      corners.push(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y,
        i & 4 ? box.max.z : box.min.z).applyMatrix4(camera.matrixWorldInverse));
    }
    function take(v) {
      var p = v.clone().applyMatrix4(camera.projectionMatrix);
      rect[0] = Math.min(rect[0], p.x);
      rect[1] = Math.max(rect[1], p.x);
      rect[2] = Math.min(rect[2], p.y);
      rect[3] = Math.max(rect[3], p.y);
    }
    corners.forEach(function (a, i) {
      if (a.z <= near) take(a);
      [1, 2, 4].forEach(function (bit) {          /* the edges that cross the eye */
        var b = corners[i | bit];
        if (!(i & bit) && (a.z <= near) !== (b.z <= near)) take(a.clone().lerp(b, (near - a.z) / (b.z - a.z)));
      });
    });
    return overlap(rect, [-1, 1, -1, 1]) ? rect : null;
  }

  function overlap(a, b) { return a[0] <= b[1] && a[1] >= b[0] && a[2] <= b[3] && a[3] >= b[2]; }

  /* the way the light that throws shadows goes, if one does */
  function sunlight(scene) {
    var sun = scene.children.find(function (o) { return o.isDirectionalLight && o.castShadow; });
    return sun && sun.target.position.clone().sub(sun.position).normalize();
  }

  /* Where a thing outdoors is, or null where that cannot be told: a building
     or tree as measured, anything else of a known size round where it is now. */
  function extent(object) {
    var size = object.userData.size;
    if (object.isLOD) {
      if (RC.buildingDamage && RC.buildingDamage.harmed(object)) return null;
      var box = boxOf(object);
      return box.isEmpty() ? null : box.clone().expandByScalar(SLACK);
    }
    if (!size || !size.x) return null;
    var reach = Math.hypot(size.x, size.z, size.height || size.y || 0) + SLACK;
    var at = object.getWorldPosition(new THREE.Vector3());
    return new THREE.Box3().setFromCenterAndSize(at, new THREE.Vector3(reach, reach, reach).multiplyScalar(2));
  }

  /* neither it nor its shadow on the ground shows through any of the views */
  function unseen(object, views, camera, sun) {
    var box = extent(object);
    if (!box || sun && sun.y > -LOW_SUN) return false;
    if (sun) {
      var fall = Math.max(0, box.max.y) / -sun.y;
      box.union(box.clone().translate(sun.clone().multiplyScalar(fall)));
    }
    var rect = onScreen(box, camera);
    return !rect || !views.some(function (view) { return overlap(view, rect); });
  }

  /* A light that goes dark would have every shader built again. */
  function hasLight(object) {
    var known = lit.get(object);
    if (known === undefined) {
      known = !!object.isLight || object.children.some(hasLight);
      lit.set(object, known);
    }
    return known;
  }

  function hide(object, hidden) {
    if (!object.visible || object.isLight) return;
    if (hasLight(object)) {
      if (object.isMesh) return;
      object.children.forEach(function (child) { hide(child, hidden); });
      return;
    }
    object.visible = false;
    hidden.push(object);
  }

  /* The town is static, so each thing is measured once. */
  function boxOf(object) {
    var box = boxes.get(object);
    if (!box) {
      boxes.set(object, box = new THREE.Box3().setFromObject(object));
      var size = object.isLOD && object.userData.size;
      /* a shop far off wears only its front: its whole footprint counts */
      if (size) {
        box.union(new THREE.Box3(new THREE.Vector3(-size.x / 2, 0, -size.z / 2),
          new THREE.Vector3(size.x / 2, size.height || 0, size.z / 2)).applyMatrix4(object.matrixWorld));
      }
    }
    return box;
  }

  /* Lawn, drive and yard under the building are cheap, and show in the
     crack at the foot of a wall; a neighbour close by shades the floor. */
  function stays(object, footprint, around) {
    var box = boxOf(object);
    return box.max.y < footprint.min.y + FLAT && box.intersectsBox(footprint) ||
      !!around && box.intersectsBox(around);
  }

  /* the static town, and the vehicles that stand outside */
  function outdoors(scene, spot, camera, views) {
    var hidden = [], at = new THREE.Vector3(), sun = views.length && sunlight(scene);
    function leaveOut(object) {
      if (!views.length || unseen(object, views, camera, sun)) hide(object, hidden);
    }
    var footprint = new THREE.Box3().setFromObject(spot.building);
    var around = spot.shade && footprint.clone().expandByScalar(spot.shade);
    scene.children.forEach(function (object) {
      if (object.name === 'world') {
        object.children.forEach(function (child) {
          if (child !== spot.building && spot.keep.indexOf(child) < 0 && !stays(child, footprint, around)) leaveOut(child);
        });
      } else if (/-batch$/.test(object.name) ||
          object.userData.size && !footprint.containsPoint(object.getWorldPosition(at).setY(camera.position.y))) {
        leaveOut(object);
      }
    });
    return hidden;
  }

  function render(renderer, scene, camera) {
    var spot = shelterAt(camera.position);
    var hidden = [];
    if (spot) {
      camera.updateMatrixWorld();
      var views = spot.openings.map(function (box) { return onScreen(box, camera); }).filter(Boolean);
      hidden = outdoors(scene, spot, camera, views);
    }
    renderer.render(scene, camera);
    hidden.forEach(function (object) { object.visible = true; });
  }

  return { render: render };
})();
