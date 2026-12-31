/* Wanted-level policy shared by dispatch and the replicated HUD. */
window.RC = window.RC || {};
RC.wantedLevels = (function () {
  'use strict';
  function rules() { return RC.data.police; }

  function clamp(value) {
    return Number.isFinite(value) ? Math.max(0, Math.min(rules().maxStars, Math.floor(value))) : 0;
  }

  function ordinary(level, extra) {
    return Math.max(level, Math.min(rules().ordinaryStars, clamp(level + extra)));
  }

  function exceptional(event, level, count) {
    var response = rules().response;
    if (event === 'warhead') return Math.max(level, response.military);
    if (event === 'officerAssault' && count >= response.assaults) return Math.max(level, response.tactical);
    return level;
  }

  return { clamp: clamp, ordinary: ordinary, exceptional: exceptional };
})();
