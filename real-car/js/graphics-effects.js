/* The rear camera, room reflections and the Ultra scene probe have
 * separate render budgets. */
RC.graphicsQuality.onChange(function (detail) {
  RC.models.cockpit.setMirrorQuality(detail.mirrors);
  RC.models.interiors.setReflectionQuality(detail.reflections);
  /* activating the Ultra scene probe allocates its target and renders six
     faces on the first update: schedule it like the other expensive changes
     so it does not stack onto the switch frame */
  if (RC.ultraReflections) {
    if (RC.qualitySchedule) RC.qualitySchedule.push('reflections', detail, detail.reflections === 'off');
    else RC.ultraReflections.setQuality(detail);
  }
});
