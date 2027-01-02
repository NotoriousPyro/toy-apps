/* Real Car — js/world/building-placements.js: one thing of RC.data.placements
 * made, set down and made known.
 *
 * RC.buildingPlacements = { create(p), register(p, obj) }
 *
 * create    the object at its place, aged and dressed, or null when its
 *           model is not there
 * register  the one place where a permanent address is made known, so that
 *           its door opens: homes, shops, and the landmarks of
 *           js/building-access.js (the blue house among them) */
window.RC = window.RC || {};
RC.buildingPlacements = (function () {
  'use strict';

  function create(p) {
    var parts = String(p.model).split('.');
    var coll = RC.models[parts[0]];
    var fn = coll && coll[parts[1]];
    if (typeof fn !== 'function') return null; /* model file not merged */
    var obj, bay = p.dress && p.dress.bay;
    if (p.model === 'nature.fence') obj = fn(p.variant);       /* variant = length */
    else if (p.model === 'nature.tree') {
      obj = RC.models.trees ? RC.models.trees.node(p.variant, p.x, p.z) : fn(p.variant, p.x, p.z);
    }
    else if (p.model === 'buildings.house') obj = fn(p.variant, p.height, null, bay);
    else if (p.model === 'buildings.home') obj = fn(p.variant, p.paint, bay);
    else if (p.model === 'buildings.frontage') obj = fn(p.variant, p.corner, p.apron);
    else obj = fn();
    if (!obj) return null;
    obj.position.set(p.x, 0, p.z);
    obj.rotation.y = p.rotationY || 0;
    if (p.radius !== undefined) obj.userData.radius = p.radius;
    if (p.poi) obj.userData.poi = p.poi;
    /* age it before anything takes note of what it is made of */
    if (p.worn !== undefined && RC.models.outerSuburb) RC.models.outerSuburb.wear(obj, p);
    /* the neighbourhood's own forms: bays, awnings, garages, terrace bridges */
    if (p.dress && RC.models.neighbourhoodHouses) RC.models.neighbourhoodHouses.dress(obj, p);
    return obj;
  }

  function register(p, obj) {
    var id = p.x + ',' + p.z;
    if (p.model === 'buildings.home') {
      if (RC.homes) RC.homes.add(id, p.variant, obj);
    } else if (p.model === 'buildings.house' && !p.poi && obj.userData.plan && RC.homes) {
      RC.homes.add(id, obj.userData.plan.kind, obj);
    } else if (p.model === 'buildings.frontage' && RC.shopAccess) {
      RC.shopAccess.register('shop ' + id, obj, obj.userData.premises);
    } else if (RC.buildingAccess) RC.buildingAccess.register(p.model, obj);
  }

  return { create: create, register: register };
})();
