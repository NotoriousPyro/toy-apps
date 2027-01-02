/* Real Car — js/quality-schedule.js: expensive graphics changes wait for a
 * quiet frame. RC.qualitySchedule = { push(kind, value, cheap),
 * step(spanMs, apply), waiting(kind) }.
 *
 * A bigger shadow map, a new pixel ratio or Ultra's extra lighting each cost
 * a long frame on their own; applied all at once on a switch frame, stacked
 * on a loading frame, they can cost the driver its watchdog and with it the
 * GL context. push() records the latest value per kind (a newer choice
 * replaces an older pending one), and step() applies at most one pending
 * change per call, and only when the frame that just ended was quiet — so
 * the costs land spread out, each on a frame of its own. Where every frame
 * is slow there is no quiet one, so after a run of slow frames a change
 * pushed as cheap (it takes work away) goes anyway. core.js owns the
 * kinds and what applying them means; this module only orders them. */
window.RC = window.RC || {};
RC.qualitySchedule = (function () {
  'use strict';

  var QUIET_MS = 250;        /* a frame longer than this is not quiet;
                               * generous enough for a loaded machine's
                               * ordinary driving frames, tight enough to
                               * keep clear of loading and switch spikes */
  var SLOW_RUN = 3;          /* slow frames on end: the game is like this */
  var pending = {}, slow = 0;

  function push(kind, value, cheap) {
    pending[kind] = { value: value, cheap: !!cheap };
  }

  /* returns true when a change was applied */
  function step(spanMs, apply) {
    var quiet = spanMs <= QUIET_MS;
    slow = quiet ? 0 : slow + 1;
    for (var kind in pending) {
      if (!quiet && !(slow >= SLOW_RUN && pending[kind].cheap)) continue;
      var value = pending[kind].value;
      delete pending[kind];
      slow = 0;
      apply(kind, value);
      return true;
    }
    return false;
  }

  function waiting(kind) { return kind in pending; }

  return { push: push, step: step, waiting: waiting };
})();