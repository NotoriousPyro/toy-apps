/* Real Car — js/world/static-transforms.js: most of the town never moves, so
 * its matrices are not worked out again every frame.
 *
 * RC.staticTransforms = { adopt(root) }
 * adopt  from now on an object under root works out its matrices only when it
 *        has been moved, turned, scaled or put somewhere else. Nothing has to
 *        be told: a door swung or a wall knocked down is seen by itself, and
 *        what is added later is taken in as it is added.
 *
 * The engine visits every object as before, with one exception: a level of
 * detail that is not shown rests, all that is in it unvisited, and is brought
 * up to date as soon as it is shown. A damaged building wakes its hidden
 * levels when its damage stamp moves and rests between those mutations; it
 * also wakes for a move of the building or a child added to it. Who moves
 * something deeper in a level at rest and asks where it is at once, asks
 * updateWorldMatrix(), as Box3.setFromObject does. */
window.RC = window.RC || {};
RC.staticTransforms = (function () {
  'use strict';

  var compose = THREE.Object3D.prototype.updateMatrix;
  var descend = THREE.Object3D.prototype.updateMatrixWorld;

  /* what is broken is hit and measured in every level, shown or not */
  function broken(building) {
    return !!(RC.buildingDamage && RC.buildingDamage.harmed(building) ||
      RC.vehicleBreach && RC.vehicleBreach.breached(building));
  }

  /* the mutation mark of a building: damage bumps its stamp, and a hidden
   * level wakes for the move and then rests again */
  function stampOf(building) {
    return building && building.userData ? building.userData.damageStamp || 0 : 0;
  }

  function rest(force) {
    this.updateMatrix();
    var building = this.parent, isBroken = broken(building), stamp = stampOf(building);
    var wake = force || this.matrixWorldNeedsUpdate || this.children.length !== this.restedWith ||
      isBroken && (!this.restedBroken || stamp !== this.restedStamp);
    this.restedBroken = isBroken;
    if (wake) {
      this.restedWith = this.children.length;
      this.restedStamp = stamp;
      descend.call(this, force);
    }
  }

  /* THREE.LOD picks its level here, while the frame is drawn */
  function pick(camera) {
    THREE.LOD.prototype.update.call(this, camera);
    this.levels.forEach(function (level) {
      var shown = level.object.visible, resting = level.object.updateMatrixWorld === rest;
      if (!shown && !resting) {
        /* hidden just now: its matrices are current from being shown */
        level.object.restedWith = level.object.children.length;
        level.object.restedStamp = stampOf(level.object.parent);
        level.object.restedBroken = broken(level.object.parent);
        level.object.updateMatrixWorld = rest;
      } else if (shown && resting) {
        delete level.object.updateMatrixWorld;
        level.object.updateMatrixWorld();
      }
    });
  }

  /* Put under another parent (or back): where it stood last says nothing. */
  function forget() { this.poseKnown.fill(NaN); }

  function updateMatrix() {
    var p = this.position, q = this.quaternion, s = this.scale, was = this.poseKnown;
    if (p.x !== was[0] || p.y !== was[1] || p.z !== was[2] || q.x !== was[3] || q.y !== was[4] ||
        q.z !== was[5] || q.w !== was[6] || s.x !== was[7] || s.y !== was[8] || s.z !== was[9]) {
      was[0] = p.x; was[1] = p.y; was[2] = p.z; was[3] = q.x; was[4] = q.y;
      was[5] = q.z; was[6] = q.w; was[7] = s.x; was[8] = s.y; was[9] = s.z;
      compose.call(this);      /* which has the world matrix worked out too */
    }
  }

  /* Looking through the children for new ones every frame would cost more
     than the sums that are saved. */
  var join = THREE.Object3D.prototype.add;
  THREE.Object3D.prototype.add = function () {
    join.apply(this, arguments);
    if (this.poseKnown !== undefined) {
      for (var i = 0; i < arguments.length; i++) if (arguments[i].parent === this) adopt(arguments[i]);
    }
    return this;
  };

  function adopt(object) {
    /* taken in already: it may only have changed its parent */
    if (object.poseKnown !== undefined) return;
    /* one with sums of its own (the cockpit's hands) keeps them */
    object.poseKnown = null;
    if (object.isLOD) object.update = pick;
    if (object.updateMatrix === compose) {
      object.poseKnown = new Float64Array(10).fill(NaN);
      object.updateMatrix = updateMatrix;
      object.addEventListener('added', forget);
    }
    object.children.forEach(adopt);
  }

  return { adopt: adopt };
})();
