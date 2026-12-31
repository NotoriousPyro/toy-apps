/* Real Car — the single version source. The coordinator bumps this
 * string alone after merges to main; branches never edit this file,
 * so open pull requests never clash on it. A diagnostics block
 * names the build it came from. */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};
  RC.version = '0.3';
})();
