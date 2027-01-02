/* Real Car — the turbo family's save repair. The parts themselves are
 * catalogued in js/tuning-parts.js with the other families; this file is
 * wired into the page after it (index.html) and keeps old paid builds
 * working under the ordering the workshop now teaches: conversion, then
 * intercooler, then stage.
 *
 * Saves from before cooling was required can hold a paid stage with no
 * intercooler under it. Left alone, the first fit or removal would settle
 * the stage off and the player would lose the boost he paid for. The repair
 * gives the cooler the stage needs, free: it joins the parts he owns and
 * goes on the car, the stage stays fitted, and the wallet is not touched. */
window.RC = window.RC || {};
(function () {
  'use strict';

  var tp = RC.tuningParts;
  if (!tp || typeof tp.onMigrate !== 'function') return;

  tp.onMigrate(function (data, kit) {
    var changed = false;
    Object.keys(data.carParts || {}).forEach(function (carId) {
      var r = kit.record(data, carId);
      var stage = kit.part(r.fitted.stage);
      if (!stage) return;
      var need = stage.needs.intercooler;
      if (!need) return;
      var have = kit.part(r.fitted.intercooler);
      if (have && have.level >= need) return;
      var want = kit.at('intercooler', need);
      if (!want) return;
      kit.give(r, want.id);
      changed = true;
    });
    return changed;
  });
})();
