/* Real Car — js/world/shop-plan.js: the repeated details of the town's
 * shopfronts, planned once and shared. A trade's sign face is the same
 * wording on the same paint wherever the shop stands, so one material
 * serves every frontage that wears it, and a corner shop's two faces of
 * it merge into a single call. The plan owns what it hands out for the
 * life of the page; whoever frees a shopfront's look spares them. */
window.RC = window.RC || {};
RC.shopPlan = (function () {
  'use strict';

  var signMats = {};

  /* The material a sign face wears: one per wording, colour and band.
   * make() builds it the first time it is asked for; a null makes nothing
   * and is not kept, so the caller falls back to a plain colour. */
  function sign(text, bg, band, make) {
    var key = text + '|' + bg + '|' + band;
    if (!signMats[key]) {
      var mat = make();
      if (!mat) return null;
      mat.userData.shared = true;
      signMats[key] = mat;
    }
    return signMats[key];
  }

  return { sign: sign };
})();
