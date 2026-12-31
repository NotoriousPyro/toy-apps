// The gallery's version. The number changes with a new milestone only.
var APP_VERSION = '0.1';
// Git fills this in when the files are packed (see .gitattributes).
var APP_BUILD = '$Format:%h$';

// "0.1 · build a1b2c3d". An unfilled build reads "dev", except on GitHub
// Pages, which serves the branch as it is: there the number stands alone.
function versionLabel(version, build, host) {
  if (build.charAt(0) === '$') {
    if (/\.github\.io$/.test(host)) return version;
    build = 'dev';
  }
  return version + ' \u00b7 build ' + build;
}

if (typeof module !== 'undefined') {
  module.exports = { version: APP_VERSION, build: APP_BUILD, label: versionLabel };
}
