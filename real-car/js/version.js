/* Real Car — the single version source. The string is bumped
 * alone, after changes are merged. A diagnostics block
 * names the build it came from. */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};
  RC.version = '0.3';
})();
