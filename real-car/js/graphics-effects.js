/* The rear camera and room reflections have separate render budgets. */
RC.graphicsQuality.onChange(function (detail) {
  RC.models.cockpit.setMirrorQuality(detail.mirrors);
  RC.models.interiors.setReflectionQuality(detail.reflections);
});
