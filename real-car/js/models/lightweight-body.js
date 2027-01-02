/* Real Car — the visible body work of the lightening stages
 * (js/parts/lightening.js): what each stage changes on the car itself, in
 * the workshop visit and on the road. Every change is reversible: hidden
 * trim comes back and added fittings come off on dispose, so refitting
 * stock restores the original shell exactly.
 *
 * RC.models.lightweightBody = {
 *   fit(root, level, host)   apply a stage (1 trim, 2 panels, 3 shell);
 *                            host is where the added group hangs (the
 *                            mesh itself when omitted)
 *   of(root)                 the record, or null
 *   dispose(root)            restore the original shell
 *   sync(mesh, carId)        apply whatever the save has fitted for the
 *                            car; no-op while nothing changed or
 *                            a visit is trying a stage on it
 * }
 * Seats, lights, cabin, damage and repairs are left alone: the changes
 * are trim hidden by name and fittings added in their own group. The
 * names are the own sedan's own (js/models/sedan-parts.js panels,
 * js/models/fitted-cabin.js linings, the nose decals); the glass is part
 * of the body skin's shader, so no pane is swapped and the glazing
 * saving rides in the kilograms. Door cards stay: the fitted cabin and
 * vehicle access switch those themselves.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.lightweightBody = (function () {
  'use strict';

  var V = THREE.Vector3;
  var records = new WeakMap();
  /* stage 1 takes the bolt-on trim off: the grille slats and lower intake
   * of the nose, the door handles (js/models/vehicle-access.js fittings) */
  var TRIM = /grille-slat|lower-intake|door-fittings/i;
  /* the cloth lining js/models/fitted-cabin.js lays over every paint skin:
   * stage 2 strips the panel backs, stage 3 the whole cabin */
  var LINING = /cabin-lining/i;

  function materials() {
    if (RC.cabinMaterials) return RC.cabinMaterials();
    if (!materials.local) {
      materials.local = { plastic: new THREE.MeshLambertMaterial({ color: 0x4a515c }),
        rubber: new THREE.MeshLambertMaterial({ color: 0x0e0f11 }) };
    }
    return materials.local;
  }

  function box(w, h, d, x, y, z, mat) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.raycast = function () {};
    mesh.userData.noDent = true;
    return mesh;
  }

  /* the group a named panel hangs in, whatever packs the car */
  function panel(root, pattern) {
    var found = null;
    root.traverse(function (o) {
      if (found || !o.name || !pattern.test(o.name)) return;
      if (/body|paint|trim|panel|hood|bonnet|trunk|boot/i.test(o.name)) found = o;
    });
    return found;
  }

  /* hide the topmost node a pattern names, so a named group takes its
   * unnamed meshes with it */
  function hideMatching(root, pattern, rec) {
    root.traverse(function (o) {
      if (!o.name || !pattern.test(o.name) || !o.visible) return;
      for (var a = o.parent; a && a !== root; a = a.parent) {
        if (a.name && pattern.test(a.name)) return;
      }
      o.visible = false;
      rec.hidden.push(o);
    });
  }

  function boxOf(root, o) {
    root.updateWorldMatrix(true, true);
    var b = new THREE.Box3().setFromObject(o);
    return b.applyMatrix4(new THREE.Matrix4().copy(root.matrixWorld).invert());
  }

  function fit(root, level, host) {
    if (!root || !level) return dispose(root);
    var seen = records.get(root);
    if (seen && seen.level === level && seen.group.parent === (host || root)) return seen;
    if (seen) dispose(root);
    var mats = materials();
    var group = new THREE.Group();
    group.name = 'lightweight-body';
    var rec = { root: root, level: level, group: group, hidden: [], added: [] };
    (host || root).add(group);

    /* stage 1: the bolt-on trim comes off */
    hideMatching(root, TRIM, rec);

    if (level >= 2) {
      /* stage 2: a louvred light bonnet, its liner and the boot liner off */
      var hood = panel(root, /hood|bonnet/i);
      if (hood) {
        var hb = boxOf(root, hood), midX = (hb.min.x + hb.max.x) / 2;
        var topY = hb.max.y, z0 = hb.min.z + (hb.max.z - hb.min.z) * 0.25;
        var span = (hb.max.z - hb.min.z) * 0.5, wide = (hb.max.x - hb.min.x) * 0.7;
        for (var i = 0; i < 4; i++) {
          var slat = box(wide, 0.012, 0.05, midX, topY + 0.008, z0 + span * i / 3, mats.plastic);
          group.add(slat);
          rec.added.push(slat);
        }
      }
      ['hood', 'trunk'].forEach(function (name) {
        var panelGroup = root.getObjectByName(name);
        if (panelGroup) hideMatching(panelGroup, LINING, rec);
      });
    }

    if (level >= 3) {
      /* stage 3: the whole cabin stripped, seam welds along the door
       * bottoms and a fuel cell in the boot */
      hideMatching(root, LINING, rec);
      ['doorLeft', 'doorRight'].forEach(function (name) {
        var door = root.getObjectByName(name);
        if (!door) return;
        var db = boxOf(root, door);
        /* the outer face of the door: the left door hangs at -x */
        var side = name === 'doorLeft' ? -1 : 1;
        var x = side < 0 ? db.min.x : db.max.x;
        var bead = box(0.02, 0.025, (db.max.z - db.min.z) * 0.8,
          x + side * 0.006, db.min.y + 0.03, (db.min.z + db.max.z) / 2, mats.rubber);
        group.add(bead);
        rec.added.push(bead);
      });
      var boot = panel(root, /trunk|boot/i);
      if (boot) {
        /* a low cell strapped over the boot lid, not a box floating on it */
        var tb = boxOf(root, boot);
        var cw = (tb.max.x - tb.min.x) * 0.42, cd = (tb.max.z - tb.min.z) * 0.34;
        var cx = (tb.min.x + tb.max.x) / 2, cz = tb.min.z + (tb.max.z - tb.min.z) * 0.6;
        var cell = box(cw, 0.12, cd, cx, tb.max.y + 0.05, cz, mats.plastic);
        group.add(cell);
        rec.added.push(cell);
        [-1, 1].forEach(function (s) {
          var strap = box(cw + 0.02, 0.135, 0.03,
            cx, tb.max.y + 0.05, cz + s * cd * 0.3, mats.rubber);
          group.add(strap);
          rec.added.push(strap);
        });
      }
    }
    records.set(root, rec);
    return rec;
  }

  function of(root) { return (root && records.get(root)) || null; }

  function dispose(root) {
    var rec = records.get(root);
    if (!rec) return;
    rec.hidden.forEach(function (o) { o.visible = true; });
    if (rec.group.parent) rec.group.parent.remove(rec.group);
    rec.group.traverse(function (o) {
      if (o.isMesh && o.geometry) o.geometry.dispose();
    });
    records.delete(root);
  }

  /* true while the fittings still hang on the mesh: a workshop visit
   * clears its hardware groups when it ends or the slot changes
   * (js/models/workshop-running-gear.js clearHardware) */
  function hangsOn(root, o) {
    for (var a = o; a; a = a.parent) if (a === root) return true;
    return false;
  }

  /* the level the save has fitted for this car, 0 for stock */
  function fittedLevel(carId) {
    if (!RC.tuningParts || !RC.tuningParts.fitted) return 0;
    var fitted = RC.tuningParts.fitted(carId || 'own') || {};
    var id = fitted.lightening;
    if (!id || !RC.tuningParts.part) return 0;
    var part = RC.tuningParts.part(id);
    return part ? part.level || 0 : 0;
  }

  function sync(mesh, carId) {
    if (!mesh) return null;
    /* a visit looking at this slot on this mesh dresses it itself
     * (js/parts/lightening.js hardware), stock included, so the road fit
     * makes way; on any other slot the car wears what the save has fitted */
    var visit = RC.workshop && typeof RC.workshop.state === 'function' ? RC.workshop.state() : null;
    if (visit && visit.open && visit.mesh === mesh && visit.slot === 'lightening') {
      var shown = records.get(mesh);
      if (shown && shown.group.parent === mesh) dispose(mesh);
      return of(mesh);
    }
    var level = fittedLevel(carId);
    var seen = records.get(mesh);
    if (seen && seen.level === level && hangsOn(mesh, seen.group)) return seen;
    if (!level) { dispose(mesh); return null; }
    return fit(mesh, level);
  }

  return { fit: fit, of: of, dispose: dispose, sync: sync };
})();
