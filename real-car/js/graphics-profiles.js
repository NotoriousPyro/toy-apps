/* The one-click graphics profiles beside Auto and Manual: what each chooses
   in the Graphics page, before the player's own changes to it. */
window.RC = window.RC || {};
RC.graphicsProfiles = {
  /* real scenery, extra passes, shadow work and smoke go first; the picture
     stays as sharp */
  laptop: { shadows: 'low', mirrors: 'low', reflections: 'off', spill: 'low',
    particles: 'low', scenery: 'low', distance: 'low' },
  /* everything High has, and the extras of graphics-quality.js */
  ultra: {}
};
