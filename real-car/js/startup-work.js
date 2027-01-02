/* Real Car — js/startup-work.js: long setting up, done in pieces so the page
 * can draw and answer in between.
 *
 * RC.startupWork.stages(list): list is [what it says, work] pairs, done in
 *   order. Returns an iterator which yields { note, part } before each piece,
 *   part being how far along the whole list is, 0..1. Work may itself return
 *   an iterator that yields { done, total } as it goes.
 * RC.startupWork.run(iterator): all of it at once, for who cannot wait. */
window.RC = window.RC || {};
RC.startupWork = (function () {
  'use strict';

  function* stages(list) {
    for (var i = 0; i < list.length; i++) {
      var note = list[i][0], count = ' (' + (i + 1) + ' of ' + list.length + ')';
      yield { note: note + count, part: i / list.length };
      var more = list[i][1]();
      if (!more || !more.next) continue;
      for (var step = more.next(); !step.done; step = more.next()) {
        var at = step.value;
        yield { note: note + count + ' \u2013 ' + at.done + ' of ' + at.total,
          part: (i + at.done / at.total) / list.length };
      }
    }
  }

  function run(work) {
    while (!work.next().done) { /* nothing to show in between */ }
  }

  return { stages: stages, run: run };
})();
