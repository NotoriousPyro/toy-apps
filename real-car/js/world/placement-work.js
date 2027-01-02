/* Real Car — js/world/placement-work.js: many small placing jobs, done in
 * batches so the page can draw in between.
 *
 * RC.placementWork.run(jobs): jobs is a list of functions, done in order.
 *   Returns an iterator which yields { done, total } whenever a batch has
 *   taken SLICE ms. Quick jobs share a batch: no frame is waited for each. */
window.RC = window.RC || {};
RC.placementWork = (function () {
  'use strict';

  var SLICE = 60;

  function now() {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  function* run(jobs) {
    var since = now();
    for (var i = 0; i < jobs.length; i++) {
      jobs[i]();
      if (i + 1 < jobs.length && now() - since >= SLICE) {
        yield { done: i + 1, total: jobs.length };
        since = now();
      }
    }
  }

  return { run: run, SLICE: SLICE };
})();
