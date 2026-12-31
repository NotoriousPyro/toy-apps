/* Open sights on the pistol's millimetre-scale slide. Bake into the same
 * draw as the hand. Read pistol.userData.sights.rear and .front with
 * getWorldPosition() after posing the wrist, including during recoil. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.pistolSights = function (pose, box, part, dark) {
  'use strict';

  var rear = -10, front = -164, top = 22;
  /* The bevelled slide ends at y=15. A shallow foot joins the two
     shoulders below the notch. The pale dots face back at the eye. */
  box(dark, 24, 2, 12, 0, 16, rear);
  for (var side = -1; side <= 1; side += 2) {
    box(dark, 9, 5, 12, side * 7.5, top - 2.5, rear);
    part(new THREE.CircleGeometry(1.25, 16), 0xe3ecd9, side * 7.5, top - 2.5, rear + 6.05);
  }
  box(dark, 5, 7, 10, 0, top - 3.5, front);
  box(0xff872f, 3, 4, 0.6, 0, top - 2.5, front + 5.2);

  /* A sliver of daylight above the post keeps the centre pixel
     clear. Both points move with the slide and sight along local -Z. */
  function point(name, z) {
    var anchor = new THREE.Object3D();
    anchor.name = name;
    anchor.position.set(0, top + 0.1, z);
    pose.add(anchor);
    return anchor;
  }
  return { rear: point('rear-sight', rear), front: point('front-sight', front) };
};
