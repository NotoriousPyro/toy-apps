/* Real Car — the build identifier, filled in by Git, never by hand.
 * The .gitattributes of the app folder marks this file export-subst, so
 * when Git packs the files (git archive, a GitHub zip) the 2ddf352e
 * below becomes the short commit ID they were packed from. In a plain
 * checkout the placeholder stands unsubstituted, and the app shows
 * "dev". The version number itself lives in js/version.js. */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};
  var stamped = '2ddf352e';
  RC.build = stamped.charAt(0) === '$' ? 'dev' : stamped;
})();
